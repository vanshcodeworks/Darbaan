import prisma from "../config/database";

const MODEL_COST_PER_1M_INPUT: Record<string, number> = {
  "gemini-2.0-flash": 1.50,
  "gemini-2.0-flash-lite": 0.10,
  "gemini-3.1-pro": 10.00,
  "meta/llama-3.3-nemotron-super-49b": 0.50,
  "moonshotai/kimi-k2.6": 1.20,
};

const MODEL_COST_PER_1M_OUTPUT: Record<string, number> = {
  "gemini-2.0-flash": 9.00,
  "gemini-2.0-flash-lite": 0.40,
  "gemini-3.1-pro": 40.00,
  "meta/llama-3.3-nemotron-super-49b": 2.00,
  "moonshotai/kimi-k2.6": 5.00,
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

export const getTotalUsage = (days: number = 30) => {
  const since = new Date();
  since.setDate(since.getDate() - days);

  return prisma.usage.findMany({
    where: { date: { gte: since } },
    orderBy: { date: "asc" },
  });
};
