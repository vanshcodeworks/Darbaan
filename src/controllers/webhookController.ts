import { Request, Response } from "express";
import { webhooks, getPRDiff, parseRepoFullName, createPRReview, postPRComment, mergePR } from "../services/githubService";
import { createPullRequest, updatePullRequestStatus } from "../services/prService";
import { analyzeCodeDiff } from "../services/AiService";

export const handleGitHubWebhook = async (req: Request, res: Response) => {
  const signature = req.headers["x-hub-signature-256"] as string;
  const id = req.headers["x-github-delivery"] as string;
  const event = req.headers["x-github-event"] as string;

  if (!signature || !id || !event) {
    res.status(400).json({ error: "Missing required webhook headers" });
    return;
  }

  try {
    await webhooks.verifyAndReceive({
      id,
      name: event,
      payload: (req as any).rawBody,
      signature,
    });

    res.status(200).send("OK");
  } catch (err) {
    console.error("Webhook verification failed:", err);
    res.status(401).json({ error: "Invalid signature" });
  }
};

webhooks.on("pull_request.opened", handlePREvent);
webhooks.on("pull_request.synchronize", handlePREvent);

async function handlePREvent({ payload }: { payload: any }) {
  const { pull_request, repository } = payload;
  const { owner, repo } = parseRepoFullName(repository.full_name);

  console.log(`PR ${pull_request.number} in ${owner}/${repo} — fetching diff...`);

  const diff = await getPRDiff(owner, repo, pull_request.number);

  const prRecord = await createPullRequest({
    repoName: repository.full_name,
    prNumber: pull_request.number,
    author: pull_request.user.login,
  });

  console.log(`PR ${pull_request.number} saved as PENDING (diff length: ${diff.length} chars)`);

  try {
    const analysis = await analyzeCodeDiff(diff);
    console.log(`AI decision for PR ${pull_request.number}: ${analysis.status}`);

    if (analysis.status === "REJECT") {
      if (analysis.comments.length > 0) {
        await createPRReview(owner, repo, pull_request.number, analysis.comments);
      } else {
        await postPRComment(
          owner,
          repo,
          pull_request.number,
          "Darbaan has reviewed this PR and found issues. Please address them before merging."
        );
      }

      await updatePullRequestStatus(prRecord.id, "REJECTED", analysis.comments.length > 0
        ? JSON.stringify(analysis.comments)
        : "Issues found — review required"
      );
    } else {
      await mergePR(owner, repo, pull_request.number);
      await postPRComment(
        owner,
        repo,
        pull_request.number,
        "Darbaan has verified and merged this PR."
      );

      await updatePullRequestStatus(prRecord.id, "MERGED");
    }
  } catch (err) {
    console.error(`AI/GitHub workflow failed for PR ${pull_request.number}:`, err);
    await updatePullRequestStatus(prRecord.id, "PENDING", `Error during processing: ${err}`);
  }
}
