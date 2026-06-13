import prisma from "../config/database";
import { UnauthorizedError } from "./prService";

const MODEL_COST_PER_1M_INPUT: Record<string, number> = {
  "gemini-2.0-flash": 1.50,
  "gemini-2.0-flash-lite": 0.10,
  "gemini-3.1-pro": 10.00,
  "meta/llama-3.3-nemotron-super-49b": 0.50,
  "nvidia/llama-3.3-nemotron-super-49b-v1": 0.50,
  "moonshotai/kimi-k2.6": 1.20,
  "gpt-4o-mini": 0.15,
  "gpt-4o": 2.50,
  "claude-haiku-3-5-20241022": 0.80,
  "claude-sonnet-4-20250514": 3.00,
  "llama3": 0,
};

const MODEL_COST_PER_1M_OUTPUT: Record<string, number> = {
  "gemini-2.0-flash": 9.00,
  "gemini-2.0-flash-lite": 0.40,
  "gemini-3.1-pro": 40.00,
  "meta/llama-3.3-nemotron-super-49b": 2.00,
  "nvidia/llama-3.3-nemotron-super-49b-v1": 2.00,
  "moonshotai/kimi-k2.6": 5.00,
  "gpt-4o-mini": 0.60,
  "gpt-4o": 10.00,
  "claude-haiku-3-5-20241022": 4.00,
  "claude-sonnet-4-20250514": 15.00,
  "llama3": 0,
};

export const calculateCost = (
  model: string,
  tokensIn: number,
  tokensOut: number
): number => {
  const inputCost = (tokensIn / 1_000_000) * (MODEL_COST_PER_1M_INPUT[model] ?? 1.50);
  const outputCost = (tokensOut / 1_000_000) * (MODEL_COST_PER_1M_OUTPUT[model] ?? 9.00);
  return parseFloat((inputCost + outputCost).toFixed(6));
};

export const recordUsage = async (
  repoId: string,
  model: string,
  tokensIn: number,
  tokensOut: number,
  costUsd: number
): Promise<void> => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const existing = await prisma.usage.findUnique({
    where: { repoId_date_model: { repoId, date: today, model } },
  });

  if (existing) {
    await prisma.usage.update({
      where: { id: existing.id },
      data: {
        tokensIn: existing.tokensIn + tokensIn,
        tokensOut: existing.tokensOut + tokensOut,
        costUsd: existing.costUsd + costUsd,
        count: existing.count + 1,
      },
    });
  } else {
    await prisma.usage.create({
      data: { repoId, date: today, model, tokensIn, tokensOut, costUsd, count: 1 },
    });
  }
};

export const getUsage = (repoId: string, days: number = 30) => {
  const since = new Date();
  since.setDate(since.getDate() - days);

  return prisma.usage.findMany({
    where: { repoId, date: { gte: since } },
    orderBy: { date: "asc" },
  });
};

export const getTotalUsage = async (days: number = 30, installationId?: number | bigint | null) => {
  if (!installationId) throw new UnauthorizedError();
  const since = new Date();
  since.setDate(since.getDate() - days);

  const repoIds = await prisma.repo.findMany({
    where: { githubInstallationId: installationId },
    select: { id: true },
  });

  return prisma.usage.findMany({
    where: { repoId: { in: repoIds.map((r) => r.id) }, date: { gte: since } },
    orderBy: { date: "asc" },
  });
};
