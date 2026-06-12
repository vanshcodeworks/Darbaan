import { Octokit } from "@octokit/rest";
import { Webhooks } from "@octokit/webhooks";
import { env } from "../config/env";
import type { InlineComment } from "./AiService";

const octokit = new Octokit({ auth: env.githubToken });

export const webhooks = new Webhooks({
  secret: env.githubWebhookSecret,
});

export const getPRDiff = async (
  repoOwner: string,
  repoName: string,
  prNumber: number
): Promise<string> => {
  const response = await octokit.rest.pulls.get({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
    mediaType: { format: "diff" },
  });

  return response.data as unknown as string;
};

export const parseRepoFullName = (fullName: string) => {
  const [owner, repo] = fullName.split("/");
  return { owner, repo };
};

export const createPRReview = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  comments: InlineComment[]
) => {
  return octokit.rest.pulls.createReview({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
    event: "REQUEST_CHANGES",
    comments: comments.map((c) => ({
      path: c.path,
      line: c.line,
      body: c.body,
    })),
  });
};

export const postPRComment = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  body: string
) => {
  return octokit.rest.issues.createComment({
    owner: repoOwner,
    repo: repoName,
    issue_number: prNumber,
    body,
  });
};

export const mergePR = async (
  repoOwner: string,
  repoName: string,
  prNumber: number
) => {
  return octokit.rest.pulls.merge({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
  });
};
