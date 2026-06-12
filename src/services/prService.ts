import prisma from "../config/database";

export const getAllPullRequests = () => {
  return prisma.pullRequest.findMany({ orderBy: { createdAt: "desc" } });
};

export const getPullRequestById = (id: string) => {
  return prisma.pullRequest.findUnique({ where: { id } });
};

export const createPullRequest = (data: {
  repoName: string;
  prNumber: number;
  author: string;
}) => {
  return prisma.pullRequest.create({ data });
};

export const updatePullRequestStatus = (
  id: string,
  status: "PENDING" | "REVIEWED" | "MERGED" | "REJECTED",
  aiDecision?: string
) => {
  return prisma.pullRequest.update({
    where: { id },
    data: { status, aiDecision },
  });
};
