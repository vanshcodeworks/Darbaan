import { Request, Response } from "express";
import prisma from "../config/database";
import { webhooks, parseRepoFullName } from "../services/githubService";
import { enqueueReview } from "../services/queue";
import { findReviewByPRAndSha } from "../services/prService";
import { recordFalsePositive, wasCodeChangedSinceReview } from "../services/feedbackLoop";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_EVENTS = 20;

const processedEvents = new Map<string, number>();
const rateLimitBuckets = new Map<number, { count: number; windowStart: number }>();

function isReplay(deliveryId: string): boolean {
  if (processedEvents.has(deliveryId)) {
    const age = Date.now() - (processedEvents.get(deliveryId) ?? 0);
    if (age < 600_000) return true;
    processedEvents.delete(deliveryId);
  }
  return false;
}

function markProcessed(deliveryId: string): void {
  processedEvents.set(deliveryId, Date.now());
  if (processedEvents.size > 10_000) {
    const cutoff = Date.now() - 600_000;
    for (const [key, ts] of processedEvents) {
      if (ts < cutoff) processedEvents.delete(key);
    }
  }
}

function checkRateLimit(installationId: number): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(installationId);
  if (!bucket || now - bucket.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitBuckets.set(installationId, { count: 1, windowStart: now });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_EVENTS) return false;
  bucket.count++;
  return true;
}

export const handleGitHubWebhook = async (req: Request, res: Response) => {
  const signature = req.headers["x-hub-signature-256"] as string;
  const id = req.headers["x-github-delivery"] as string;
  const event = req.headers["x-github-event"] as string;

  if (!signature || !id || !event) {
    res.status(400).json({ error: "Missing required webhook headers" });
    return;
  }

  if (isReplay(id)) {
    console.warn(`[Webhook] Replay attack blocked — delivery ID ${id} already processed`);
    res.status(409).json({ error: "Duplicate webhook event (possible replay attack)" });
    return;
  }

  try {
    await webhooks.verifyAndReceive({
      id,
      name: event,
      payload: (req as any).rawBody,
      signature,
    });

    markProcessed(id);
    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook verification failed:", err);
    res.status(401).json({ error: "Invalid signature" });
  }
};

webhooks.on("pull_request.opened", handlePREvent);
webhooks.on("pull_request.synchronize", handlePREvent);
webhooks.on("installation.created", handleInstallationEvent);
webhooks.on("installation_repositories.added", handleInstallationEvent);
webhooks.on("pull_request_review_comment", handleReviewCommentEvent);
webhooks.on("pull_request_review", handleReviewEvent);

async function handlePREvent({ payload }: { payload: any }) {
  const { pull_request, repository, installation } = payload;
  const { owner, repo } = parseRepoFullName(repository.full_name);
  const headSha = pull_request.head.sha;
  const installationId = installation?.id;

  if (installationId && !checkRateLimit(installationId)) {
    console.warn(`[Webhook] Rate limit exceeded for installation ${installationId} — dropping event`);
    return;
  }

  const existing = await findReviewByPRAndSha(repository.full_name, pull_request.number, headSha);
  if (existing) {
    console.log(`PR #${pull_request.number} in ${owner}/${repo} — head SHA ${headSha.slice(0, 7)} already reviewed, skipping`);
    return;
  }

  console.log(`PR #${pull_request.number} in ${owner}/${repo} @ ${headSha.slice(0, 7)} — enqueuing...`);

  await enqueueReview({
    repoFullName: repository.full_name,
    prNumber: pull_request.number,
    headSha,
    author: pull_request.user.login,
    installationId,
  });
}

async function handleInstallationEvent({ payload }: { payload: any }) {
  const { installation, repositories } = payload;
  const installationId = installation?.id;

  if (!repositories) return;

  console.log(`Installation ${installationId} — ${repositories.length} repo(s)`);

  for (const repo of repositories) {
    const fullName = repo.full_name;
    const { owner, repo: name } = parseRepoFullName(fullName);

    try {
      await prisma.repo.upsert({
        where: { fullName },
        update: { githubInstallationId: installationId, enabled: true },
        create: {
          fullName,
          owner,
          name,
          githubInstallationId: installationId,
          enabled: true,
          config: {
            review: {
              model: "nvidia/llama-3.3-nemotron-super-49b-v1",
              languages: [],
              ignore: ["**/*.lock", "dist/**", "**/__snapshots__/**", "**/*.min.*"],
              maxDiffLines: 4000,
            },
            rules: [],
            risk: {
              sensitivePaths: ["src/auth/**", "src/payments/**", "**/migrations/**", ".github/workflows/**"],
              neverMergePaths: [],
            },
            actions: {
              autoMerge: { enabled: false, requireCiGreen: true, requireHumanApproval: false, maxRiskScore: 25, blockSensitivePaths: true },
              requestChangesOn: { minSeverity: "high" },
            },
            slack: { channel: "#code-review", notifyOn: ["request_changes", "auto_merge", "secret_detected", "error"] },
          },
        },
      });
      console.log(`  → Registered ${fullName}`);
    } catch (err) {
      console.error(`  → Failed to register ${fullName}:`, err);
    }
  }
}

async function handleReviewCommentEvent({ payload }: { payload: any }) {
  const { action, comment, pull_request, repository, installation } = payload;
  const installationId = installation?.id;
  if (action !== "resolved") return;
  if (!comment?.body?.includes("[") || !comment?.body?.includes("]")) return;
  if (!comment?.path || !comment?.line) return;

  const fullName = repository.full_name;
  const prNumber = pull_request.number;
  const { owner, repo } = parseRepoFullName(fullName);

  const severityMatch = comment.body.match(/\[(\w+)\]/);
  const severity = severityMatch?.[1]?.toUpperCase() || "INFO";

  const repoRecord = await prisma.repo.findUnique({ where: { fullName } });
  if (!repoRecord) return;

  const lastReview = await prisma.review.findFirst({
    where: {
      repoId: repoRecord.id,
      prNumber,
      status: "COMPLETED",
    },
    orderBy: { createdAt: "desc" },
    include: { findings: { where: { file: comment.path, line: comment.line } } },
  });

  if (!lastReview) return;

  const matchingFinding = lastReview.findings.find(
    (f) => comment.body.includes(f.message.slice(0, 30)) || f.severity === severity
  );

  const codeChanged = await wasCodeChangedSinceReview(
    owner, repo, prNumber, lastReview.headSha, comment.path, comment.line, installationId
  );

  if (!codeChanged && matchingFinding) {
    console.log(`[Feedback] Resolved without change — ${fullName} #${prNumber} ${comment.path}:${comment.line}`);
    await recordFalsePositive({
      repoId: repoRecord.id,
      reviewId: lastReview.id,
      findingId: matchingFinding.id,
      prNumber,
      file: comment.path,
      line: comment.line,
      category: matchingFinding.category,
      message: matchingFinding.message,
      reason: "resolved_no_change",
    });
  }
}

async function handleReviewEvent({ payload }: { payload: any }) {
  const { action, review, pull_request, repository, installation } = payload;
  const installationId = installation?.id;
  if (action !== "dismissed") return;

  const fullName = repository.full_name;
  const prNumber = pull_request.number;
  const { owner, repo } = parseRepoFullName(fullName);

  const repoRecord = await prisma.repo.findUnique({ where: { fullName } });
  if (!repoRecord) return;

  const lastReview = await prisma.review.findFirst({
    where: {
      repoId: repoRecord.id,
      prNumber,
      status: "COMPLETED",
    },
    orderBy: { createdAt: "desc" },
    include: { findings: true },
  });

  if (!lastReview || lastReview.findings.length === 0) return;

  const codeChanged = await wasCodeChangedSinceReview(
    owner, repo, prNumber, lastReview.headSha, lastReview.findings[0].file, undefined, installationId
  );

  if (!codeChanged) {
    for (const finding of lastReview.findings) {
      console.log(`[Feedback] Dismissed without change — ${fullName} #${prNumber} ${finding.file}:${finding.line}`);
      await recordFalsePositive({
        repoId: repoRecord.id,
        reviewId: lastReview.id,
        findingId: finding.id,
        prNumber,
        file: finding.file,
        line: finding.line || undefined,
        category: finding.category,
        message: finding.message,
        reason: "dismissed",
      });
    }
  }
}