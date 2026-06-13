import prisma from "../config/database";
import { getInstallationOctokit } from "./githubApp";
import { getPRDiff } from "./githubService";
import { countSecretsBySeverity } from "./secretScanner";

const FALSE_POSITIVE_THRESHOLD = 3;

function buildModifier(category: string, message: string, file: string): string {
  const filePattern = file.includes("/") ? file.split("/").slice(-2).join("/") : file;
  return `[Auto-tuned] Do not flag "${message.slice(0, 80)}" in files matching "${filePattern}". The maintainers have consistently rejected this finding.`;
}

export async function recordFalsePositive(params: {
  repoId: string;
  reviewId?: string;
  findingId?: string;
  prNumber: number;
  file: string;
  line?: number;
  category: string;
  message: string;
  reason: "resolved_no_change" | "dismissed" | "feedback";
}): Promise<void> {
  const repo = await prisma.repo.findUnique({ where: { id: params.repoId } });
  if (!repo) return;

  const existing = await prisma.falsePositive.findFirst({
    where: {
      repoId: params.repoId,
      file: params.file,
      line: params.line,
      message: params.message,
    },
  });
  if (existing) return;

  await prisma.falsePositive.create({
    data: {
      repoId: params.repoId,
      reviewId: params.reviewId,
      findingId: params.findingId,
      prNumber: params.prNumber,
      file: params.file,
      line: params.line,
      category: params.category,
      message: params.message,
      reason: params.reason,
    },
  });

  const framework = detectFrameworkFromFiles([params.file]);
  const tuningKey = { repoId: params.repoId, framework };

  const tuning = await prisma.repoTuning.upsert({
    where: { repoId_framework: tuningKey },
    update: {
      falsePositiveCount: { increment: 1 },
      totalFindings: { increment: 1 },
    },
    create: {
      repoId: params.repoId,
      framework,
      falsePositiveCount: 1,
      totalFindings: 1,
      contextModifiers: [],
    },
  });

  const categoryModifier = `${params.category}:${params.message.slice(0, 40)}`;

  if (
    tuning.falsePositiveCount >= FALSE_POSITIVE_THRESHOLD &&
    !tuning.contextModifiers.some((m) => m.includes(categoryModifier))
  ) {
    const modifier = buildModifier(params.category, params.message, params.file);
    await prisma.repoTuning.update({
      where: { id: tuning.id },
      data: { contextModifiers: { push: modifier } },
    });
    console.log(`[FeedbackLoop] Auto-tuned for ${repo.fullName} (${framework}): ${modifier}`);
  }
}

export async function wasCodeChangedSinceReview(
  owner: string,
  repo: string,
  prNumber: number,
  originalReviewSha: string | null | undefined,
  file: string,
  line?: number,
  installationId?: number
): Promise<boolean> {
  if (!originalReviewSha) return true;

  try {
    const gh = await getInstallationOctokit(installationId);
    const currentDiff = await getPRDiff(owner, repo, prNumber, gh);

    if (currentDiff.includes(originalReviewSha.slice(0, 8))) return true;

    const diffLines = currentDiff.split("\n");
    let currentFile = "";

    for (const dl of diffLines) {
      const fileMatch = dl.match(/^\+\+\+\s+b\/(.+)/);
      if (fileMatch) {
        currentFile = fileMatch[1];
        continue;
      }

      if (currentFile !== file) continue;
      if (!dl.startsWith("+") && !dl.startsWith("-")) continue;

      if (line) {
        const lineMatch = dl.match(/^@@ -\d+,\d+ \+(\d+),/);
        if (lineMatch) {
          const hunksStart = parseInt(lineMatch[1], 10);
          if (hunksStart <= line && line < hunksStart + 20) return true;
        }
      }

      if (dl.startsWith("-") && !dl.startsWith("---")) return true;
    }

    return false;
  } catch {
    return true;
  }
}

export async function getContextModifiers(repoId: string, framework?: string): Promise<string[]> {
  const modifiers: string[] = [];

  if (framework) {
    const tuning = await prisma.repoTuning.findUnique({
      where: { repoId_framework: { repoId, framework } },
    });
    if (tuning) modifiers.push(...tuning.contextModifiers);
  }

  const allTuning = await prisma.repoTuning.findMany({
    where: { repoId, contextModifiers: { isEmpty: false } },
  });

  for (const t of allTuning) {
    if (!framework || t.framework !== framework) {
      modifiers.push(...t.contextModifiers);
    }
  }

  return modifiers;
}

export async function getTuningStats(repoId?: string) {
  const where = repoId ? { repoId } : {};
  const tunings = await prisma.repoTuning.findMany({
    where,
    include: { repo: { select: { fullName: true } } },
    orderBy: { falsePositiveCount: "desc" },
  });

  const totalFalsePositives = tunings.reduce((s, t) => s + t.falsePositiveCount, 0);
  const totalFindings = tunings.reduce((s, t) => s + t.totalFindings, 0);
  const activeModifiers = tunings.filter((t) => t.contextModifiers.length > 0).length;

  return {
    totalFalsePositives,
    totalFindings,
    accuracyRate: totalFindings > 0
      ? ((totalFindings - totalFalsePositives) / totalFindings * 100).toFixed(1)
      : "100.0",
    reposWithTuning: tunings.length,
    reposWithActiveModifiers: activeModifiers,
    tunings,
  };
}

function detectFrameworkFromFiles(files: string[]): string {
  const f = files.map((x) => x.toLowerCase());
  if (f.some((x) => x.endsWith(".jsx") || x.endsWith(".tsx"))) return "react";
  if (f.some((x) => x === "package.json" || x.endsWith(".js") || x.endsWith(".ts"))) return "node";
  if (f.some((x) => x === "requirements.txt" || x.endsWith(".py"))) return "python";
  if (f.some((x) => x === "Cargo.toml" || x.endsWith(".rs"))) return "rust";
  if (f.some((x) => x === "go.mod" || x.endsWith(".go"))) return "go";
  if (f.some((x) => x === "pom.xml" || x.endsWith(".java"))) return "java";
  if (f.some((x) => x.endsWith(".rb"))) return "ruby";
  if (f.some((x) => x.endsWith(".cs"))) return "dotnet";
  return "other";
}

export const getFalsePositives = (repoId?: string, limit: number = 50) => {
  const where = repoId ? { repoId } : {};
  return prisma.falsePositive.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { repo: { select: { fullName: true } } },
  });
};
