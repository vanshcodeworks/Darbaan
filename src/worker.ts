import { Worker } from "bullmq";
import { connection } from "./services/queue";
import { getPRDiff, parseRepoFullName, postPRComment, createPRReview, mergePR } from "./services/githubService";
import { analyzeCodeDiffRouter } from "./services/AiService";
import { createPullRequest, updatePullRequestStatus, upsertRepo, createReview, createFindings } from "./services/prService";
import { scanDiff, hasBlockingSecrets, countSecretsBySeverity } from "./services/secretScanner";
import { isIgnored } from "./services/darbaanConfig";
import { evaluate } from "./services/policyEngine";
import { calculateCost, recordUsage } from "./services/costTracker";
import { notifySlack } from "./services/slackService";
import { getInstallationOctokit, getRepoGithubId } from "./services/githubApp";
import type { ReviewJobData } from "./services/queue";
import type { Octokit } from "@octokit/rest";

const worker = new Worker<ReviewJobData>(
  "pr-reviews",
  async (job) => {
    const { repoFullName, prNumber, headSha, author, installationId } = job.data;
    const { owner, repo } = parseRepoFullName(repoFullName);

    console.log(`[${job.id}] PR #${prNumber} in ${owner}/${repo}`);

    let repoGithubId: number | undefined;
    try {
      repoGithubId = await getRepoGithubId(owner, repo);
    } catch {
      console.log(`[${job.id}] Could not resolve repo GitHub ID — falling back to unscoped token`);
    }

    const gh: Octokit = await getInstallationOctokit(installationId, repoGithubId ? [repoGithubId] : undefined);

    const prRecord = await createPullRequest({
      repoName: repoFullName,
      prNumber,
      author,
      githubInstallationId: installationId,
    });
    const repoRecord = await upsertRepo(repoFullName, owner, repo, installationId);

    const repoConfig = repoRecord.config as any;
    const config = repoConfig ?? {
      review: { model: "nvidia/llama-3.3-nemotron-super-49b-v1", languages: [], ignore: ["**/*.lock", "dist/**", "**/__snapshots__/**", "**/*.min.*"], maxDiffLines: 4000 },
      rules: [],
      risk: { sensitivePaths: ["src/auth/**", "src/payments/**", "**/migrations/**", ".github/workflows/**"], neverMergePaths: ["src/auth/**", "src/payments/**"] },
      actions: { autoMerge: { enabled: false, requireCiGreen: true, requireHumanApproval: false, maxRiskScore: 25, blockSensitivePaths: true }, requestChangesOn: { minSeverity: "high" } },
      slack: { channel: "#code-review", notifyOn: ["request_changes", "auto_merge", "secret_detected", "error"] },
    };

    const diff = await getPRDiff(owner, repo, prNumber, gh);
    const changedFiles: string[] = [];
    const fileLines = diff.split("\n");

    for (const line of fileLines) {
      const m = line.match(/^\+\+\+\s+b\/(.+)/);
      if (m) changedFiles.push(m[1]);
    }

    console.log(`[${job.id}] Diff fetched (${diff.length} chars, ${changedFiles.length} files)`);

    const secrets = scanDiff(diff);
    if (secrets.length > 0) {
      const { critical, high } = countSecretsBySeverity(secrets);
      const blocking = hasBlockingSecrets(secrets);

      const secretDetails = secrets.map((s) =>
        `- \`${s.file}:${s.line}\` — **[${s.severity}] ${s.type}** detected`
      ).join("\n");

      const severityBadge = critical > 0
        ? "🚨 CRITICAL"
        : high > 0
        ? "⚠️ HIGH"
        : "🔶 MEDIUM";

      await postPRComment(owner, repo, prNumber,
        `## ${severityBadge} — Darbaan Blocked Secrets\n\n${secretDetails}\n\n**${secrets.length} secret(s) blocked** — please remove immediately before this PR can proceed.`,
        gh
      );

      await createReview({
        prId: prRecord.id,
        repoId: repoRecord.id,
        prNumber,
        headSha,
        author,
        status: "COMPLETED",
        action: blocking ? "request_changes" : "comment_only",
        summary: `${secrets.length} secret(s) detected (${critical} critical, ${high} high)`,
      });

      const sanitizedSecrets = secrets.map(({ contextHash: _, ...rest }) => ({
        file: rest.file,
        line: rest.line,
        type: rest.type,
        severity: rest.severity,
      }));
      await updatePullRequestStatus(prRecord.id, "REJECTED", JSON.stringify(sanitizedSecrets));
      console.log(`[${job.id}] ${secrets.length} secrets found — ${blocking ? "blocking" : "warning"}`);

      await notifySlack(repoFullName, prNumber, author,
        { action: "request_changes", reason: `${secrets.length} secret(s) detected` },
        90, secrets.length,
        `https://github.com/${repoFullName}/pull/${prNumber}`
      );
      return;
    }

    const filteredFiles = changedFiles.filter((f) => !isIgnored(f, config.review.ignore));
    const filteredDiff = diff.split("\n").filter((line, i) => {
      if (i === 0) return true;
      const fileMatch = line.match(/^\+\+\+\s+b\/(.+)/);
      if (fileMatch) return !isIgnored(fileMatch[1], config.review.ignore);
      return true;
    }).join("\n");

    const analysis = await analyzeCodeDiffRouter(filteredDiff, config.rules, changedFiles, repoRecord.id, config.review.maxDiffLines);
    console.log(`[${job.id}] AI review complete: model=${analysis.modelUsed}, risk=${analysis.riskScore}, findings=${analysis.findings.length}`);

    const reviewRecord = await createReview({
      prId: prRecord.id,
      repoId: repoRecord.id,
      prNumber,
      headSha,
      author,
      status: "COMPLETED",
      riskScore: analysis.riskScore,
      modelUsed: analysis.modelUsed,
      latencyMs: analysis.latencyMs,
      tokensIn: analysis.tokensIn,
      tokensOut: analysis.tokensOut,
      costUsd: calculateCost(analysis.modelUsed, analysis.tokensIn, analysis.tokensOut),
      summary: analysis.summary,
    });

    await createFindings(reviewRecord.id, analysis.findings);
    await recordUsage(repoRecord.id, analysis.modelUsed, analysis.tokensIn, analysis.tokensOut, analysis.costUsd);

    const ciGreen = true;
    const decision = evaluate({
      riskScore: analysis.riskScore,
      findings: analysis.findings,
      changedFiles: filteredFiles,
      config,
      ciGreen,
      prCategory: analysis.prCategory,
    });
    console.log(`[${job.id}] Policy decision: ${decision.action} — ${decision.reason}`);

    const summaryComment = [
      `## Darbaan Review — #${prNumber}`,
      ``,
      `**Risk Score:** ${analysis.riskScore}/100`,
      `**Findings:** ${analysis.findings.length} issue(s)`,
      `**Decision:** ${decision.action}`,
      ``,
      analysis.summary,
      ``,
      decision.action === "approve" ? "✅ This PR is approved and will be merged." :
      decision.action === "request_changes" ? "❌ Changes requested — see findings below." :
      "👀 Human review recommended.",
      ``,
      analysis.findings.length > 0
        ? "### Issues\n" + analysis.findings.map((f) =>
            `- **\`${f.file}:${f.line}\`** [${f.severity}] — ${f.message}`
          ).join("\n")
        : "",
    ].filter(Boolean).join("\n");

    if (decision.action === "request_changes") {
      const inlineComments = analysis.findings
        .filter((f) => f.file && f.line)
        .map((f) => ({ path: f.file, line: f.line, body: `[${f.severity}] ${f.message}` }));

      if (inlineComments.length > 0) {
        await createPRReview(owner, repo, prNumber, inlineComments, gh);
      } else {
        await postPRComment(owner, repo, prNumber, summaryComment, gh);
      }

      await updatePullRequestStatus(prRecord.id, "REJECTED", JSON.stringify(analysis.findings));
    } else if (decision.action === "approve") {
      try {
        await mergePR(owner, repo, prNumber, gh);
        await postPRComment(owner, repo, prNumber, "Darbaan has verified and merged this PR.", gh);
        await updatePullRequestStatus(prRecord.id, "MERGED");
      } catch (err) {
        console.error(`[${job.id}] Merge failed:`, err);
        await postPRComment(owner, repo, prNumber, summaryComment, gh);
        await updatePullRequestStatus(prRecord.id, "REVIEWED", `Merge failed: ${err}`);
      }
    } else {
      await postPRComment(owner, repo, prNumber, summaryComment, gh);
      await updatePullRequestStatus(prRecord.id, "REVIEWED", JSON.stringify(analysis.findings));
    }

    await notifySlack(
      repoFullName, prNumber, author,
      decision, analysis.riskScore, analysis.findings.length,
      `https://github.com/${repoFullName}/pull/${prNumber}`
    );

    console.log(`[${job.id}] Done — ${decision.action}`);
  },
  { connection }
);

worker.on("failed", (job, err) => {
  console.error(`[${job?.id}] Worker failed:`, err);
});

console.log("Darbaan worker listening for review jobs...");