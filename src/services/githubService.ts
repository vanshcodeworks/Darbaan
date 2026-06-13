import { Octokit } from "@octokit/rest";
import { Webhooks } from "@octokit/webhooks";
import { env } from "../config/env";

export const octokit = new Octokit({ auth: env.githubToken });
export const webhooks = new Webhooks({ secret: env.githubWebhookSecret });

export const parseRepoFullName = (fullName: string) => {
  const [owner, repo] = fullName.split("/");
  return { owner, repo };
};

export const getPRDiff = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  client?: Octokit
): Promise<string> => {
  const api = client || octokit;
  const response = await api.rest.pulls.get({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
    mediaType: { format: "diff" },
  });
  return response.data as unknown as string;
};

export const createPRReview = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  comments: { path: string; line: number; body: string }[],
  client?: Octokit
) => {
  const api = client || octokit;
  return api.rest.pulls.createReview({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
    event: "REQUEST_CHANGES",
    comments,
  });
};

export const postPRComment = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  body: string,
  client?: Octokit
) => {
  const api = client || octokit;
  return api.rest.issues.createComment({
    owner: repoOwner,
    repo: repoName,
    issue_number: prNumber,
    body,
  });
};

export const mergePR = async (
  repoOwner: string,
  repoName: string,
  prNumber: number,
  client?: Octokit
) => {
  const api = client || octokit;
  return api.rest.pulls.merge({
    owner: repoOwner,
    repo: repoName,
    pull_number: prNumber,
  });
};

export const getRepoContent = async (
  repoOwner: string,
  repoName: string,
  path: string,
  client?: Octokit
) => {
  const api = client || octokit;
  return api.rest.repos.getContent({ owner: repoOwner, repo: repoName, path });
};
