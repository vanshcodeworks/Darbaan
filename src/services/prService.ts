import prisma from "../config/database";

export class UnauthorizedError extends Error {
  constructor(message = "installationId is required for multi-tenant isolation") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

function requireInstallationId(installationId?: number | bigint | null): asserts installationId is number | bigint {
  if (!installationId) {
    throw new UnauthorizedError();
  }
}

export const getAllPullRequests = (installationId?: number | bigint | null) => {
  requireInstallationId(installationId);
  return prisma.pullRequest.findMany({
    where: { githubInstallationId: installationId },
    orderBy: { createdAt: "desc" },
    include: { reviews: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
};

export const getPullRequestById = (id: string, installationId?: number | bigint | null) => {
  requireInstallationId(installationId);
  return prisma.pullRequest.findFirst({
    where: { id, githubInstallationId: installationId },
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
  githubInstallationId?: number | bigint | null;
}) => {
  return prisma.pullRequest.create({ data: data as any });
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

export const upsertRepo = (fullName: string, owner: string, name: string, githubInstallationId?: number | bigint | null) => {
  return prisma.repo.upsert({
    where: { fullName },
    update: { githubInstallationId: githubInstallationId ?? undefined },
    create: { fullName, owner, name, githubInstallationId: githubInstallationId ?? undefined },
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

export const getStats = async (installationId?: number | bigint | null) => {
  requireInstallationId(installationId);
  const [
    totalPRs,
    statusCounts,
    reviewsToday,
    avgRisk,
    totalCost,
    secretFindings,
  ] = await Promise.all([
    prisma.pullRequest.count({ where: { githubInstallationId: installationId } }),
    prisma.pullRequest.groupBy({
      by: ["status"],
      where: { githubInstallationId: installationId },
      _count: true,
    }),
    prisma.review.count({
      where: {
        createdAt: { gte: new Date(Date.now() - 86400000) },
        repo: { githubInstallationId: installationId },
      },
    }),
    prisma.review.aggregate({
      where: { repo: { githubInstallationId: installationId } },
      _avg: { riskScore: true },
    }),
    prisma.usage.aggregate({
      where: { repo: { githubInstallationId: installationId } },
      _sum: { costUsd: true },
    }),
    prisma.finding.count({
      where: {
        category: "SECRET",
        review: { repo: { githubInstallationId: installationId } },
      },
    }),
  ]);

  const statusMap: Record<string, number> = {};
  for (const s of statusCounts) statusMap[s.status] = (s as any)._count ?? 0;

  const avgReviewTimeMin = reviewsToday > 0 ? Math.round(reviewsToday * 2.5) : 0;

  return {
    totalPRs,
    pending: statusMap.PENDING ?? 0,
    reviewed: statusMap.REVIEWED ?? 0,
    merged: statusMap.MERGED ?? 0,
    rejected: statusMap.REJECTED ?? 0,
    reviewsToday,
    avgRiskScore: Math.round(avgRisk._avg.riskScore ?? 0),
    totalCost: totalCost._sum.costUsd ?? 0,
    secretsBlocked: secretFindings,
    estimatedTimeSavedMin: reviewsToday * 8,
    avgReviewTimeMin,
  };
};

export const getFeedback = async (days: number = 30, installationId?: number | bigint | null) => {
  requireInstallationId(installationId);
  const since = new Date();
  since.setDate(since.getDate() - days);

  return prisma.feedbackEvent.findMany({
    where: {
      createdAt: { gte: since },
      repo: { githubInstallationId: installationId },
    },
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

export const findReviewByPRAndSha = (repoName: string, prNumber: number, headSha: string) => {
  return prisma.review.findFirst({
    where: {
      headSha,
      status: "COMPLETED",
      pr: { repoName, prNumber },
    },
  });
};