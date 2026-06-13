import prisma from "../config/database";

export const getAllPullRequests = () => {
  return prisma.pullRequest.findMany({
    orderBy: { createdAt: "desc" },
    include: { reviews: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
};

export const getPullRequestById = (id: string) => {
  return prisma.pullRequest.findUnique({
    where: { id },
    include: {
      reviews: {
        orderBy: { createdAt: "desc" },
        include: { findings: true },
      },
    },
  });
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

export const upsertRepo = (fullName: string, owner: string, name: string) => {
  return prisma.repo.upsert({
    where: { fullName },
    update: {},
    create: { fullName, owner, name },
  });
};

export const createReview = (data: {
  prId: string;
  repoId: string;
  prNumber: number;
  headSha?: string;
  author: string;
  status?: string;
  riskScore?: number;
  action?: string;
  modelUsed?: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  summary?: string;
}) => {
  return prisma.review.create({ data: data as any });
};

export const createFindings = (reviewId: string, findings: any[]) => {
  if (findings.length === 0) return;
  return prisma.finding.createMany({
    data: findings.map((f) => ({
      reviewId,
      file: f.file,
      line: f.line,
      severity: f.severity,
      category: f.category,
      message: f.message,
      suggestion: f.suggestion,
    })),
  });
};

export const getStats = async () => {
  const [
    totalPRs,
    statusCounts,
    reviewsToday,
    avgRisk,
    totalCost,
  ] = await Promise.all([
    prisma.pullRequest.count(),
    prisma.pullRequest.groupBy({
      by: ["status"],
      _count: true,
    }),
    prisma.review.count({
      where: { createdAt: { gte: new Date(Date.now() - 86400000) } },
    }),
    prisma.review.aggregate({ _avg: { riskScore: true } }),
    prisma.usage.aggregate({ _sum: { costUsd: true } }),
  ]);

  const statusMap: Record<string, number> = {};
  for (const s of statusCounts) statusMap[s.status] = s._count;

  return {
    totalPRs,
    pending: statusMap.PENDING ?? 0,
    reviewed: statusMap.REVIEWED ?? 0,
    merged: statusMap.MERGED ?? 0,
    rejected: statusMap.REJECTED ?? 0,
    reviewsToday,
    avgRiskScore: Math.round(avgRisk._avg.riskScore ?? 0),
    totalCost: totalCost._sum.costUsd ?? 0,
  };
};

export const getFeedback = async (days: number = 30) => {
  const since = new Date();
  since.setDate(since.getDate() - days);

  return prisma.feedbackEvent.findMany({
    where: { createdAt: { gte: since } },
    include: { finding: true },
    orderBy: { createdAt: "desc" },
  });
};

export const submitFeedback = (data: {
  repoId: string;
  findingId?: string;
  reviewId?: string;
  feedback: string;
  comment?: string;
}) => {
  return prisma.feedbackEvent.create({ data });
};
