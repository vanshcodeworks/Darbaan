import { Request, Response } from "express";
import { webhooks, parseRepoFullName } from "../services/githubService";
import { enqueueReview } from "../services/queue";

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

  console.log(`PR #${pull_request.number} in ${owner}/${repo} — enqueuing...`);

  await enqueueReview({
    repoFullName: repository.full_name,
    prNumber: pull_request.number,
    author: pull_request.user.login,
  });
}
