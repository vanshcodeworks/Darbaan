import { Request, Response } from "express";
import prisma from "../config/database";
import { parseRepoFullName, getRepoContent } from "../services/githubService";
import { getInstallationOctokit } from "../services/githubApp";

const DEFAULT_CONFIG = {
  review: {
    model: "nvidia/llama-3.3-nemotron-super-49b-v1",
    languages: [],
    ignore: ["**/*.lock", "dist/**", "**/__snapshots__/**", "**/*.min.*"],
    maxDiffLines: 4000,
  },
  rules: [],
  risk: {
    sensitivePaths: ["src/auth/**", "src/payments/**", "**/migrations/**", ".github/workflows/**"],
    neverMergePaths: ["src/auth/**", "src/payments/**"],
  },
  actions: {
    autoMerge: {
      enabled: false,
      requireCiGreen: true,
      requireHumanApproval: false,
      maxRiskScore: 25,
      blockSensitivePaths: true,
    },
    requestChangesOn: {
      minSeverity: "high",
    },
  },
  slack: {
    channel: "#code-review",
    notifyOn: ["request_changes", "auto_merge", "secret_detected", "error"],
  },
};

export const list = async (_req: Request, res: Response) => {
  const repos = await prisma.repo.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { reviews: true } } },
  });
  res.json(repos);
};

export const getById = async (req: Request, res: Response) => {
  const repo = await prisma.repo.findUnique({
    where: { id: req.params.id as string },
    include: { _count: { select: { reviews: true } } },
  });
  if (!repo) { res.status(404).json({ error: "Repo not found" }); return; }
  res.json(repo);
};

export const create = async (req: Request, res: Response) => {
  const { fullName } = req.body;
  if (!fullName) { res.status(400).json({ error: "fullName is required" }); return; }

  const { owner, repo: name } = parseRepoFullName(fullName);

  const existing = await prisma.repo.findUnique({ where: { fullName } });
  if (existing) { res.status(409).json({ error: "Repo already registered", repo: existing }); return; }

  let config = { ...DEFAULT_CONFIG };
  try {
    const gh = await getInstallationOctokit(undefined);
    const { data } = await getRepoContent(owner, name, ".darbaan.yml", gh);
    if (!Array.isArray(data) && "content" in data) {
      const raw = Buffer.from(data.content, "base64").toString("utf-8");
      const parsed = parseYamlConfig(raw);
      if (parsed) config = parsed;
    }
  } catch { }

  const repo = await prisma.repo.create({
    data: { fullName, owner, name, config: config as any },
  });

  res.status(201).json(repo);
};

export const updateConfig = async (req: Request, res: Response) => {
  const repo = await prisma.repo.findUnique({ where: { id: req.params.id as string } });
  if (!repo) { res.status(404).json({ error: "Repo not found" }); return; }

  const updated = await prisma.repo.update({
    where: { id: req.params.id as string },
    data: { config: req.body.config },
  });

  res.json(updated);
};

export const fetchConfigFromGitHub = async (req: Request, res: Response) => {
  const repo = await prisma.repo.findUnique({ where: { id: req.params.id as string } });
  if (!repo) { res.status(404).json({ error: "Repo not found" }); return; }

  try {
    const gh = await getInstallationOctokit(Number(repo.githubInstallationId) || undefined);
    const { data } = await getRepoContent(repo.owner, repo.name, ".darbaan.yml", gh);
    if (Array.isArray(data) || !("content" in data)) {
      res.json({ content: null });
      return;
    }
    const content = Buffer.from(data.content, "base64").toString("utf-8");
    res.json({ content });
  } catch (err: any) {
    if (err.status === 404) {
      res.json({ content: null });
    } else {
      res.status(500).json({ error: "Failed to fetch config from GitHub" });
    }
  }
};

export const remove = async (req: Request, res: Response) => {
  const repo = await prisma.repo.findUnique({ where: { id: req.params.id as string } });
  if (!repo) { res.status(404).json({ error: "Repo not found" }); return; }

  await prisma.repo.delete({ where: { id: req.params.id as string } });
  res.json({ deleted: true });
};

function parseYamlConfig(raw: string): any {
  try {
    const yaml = require("js-yaml");
    const doc = yaml.load(raw);
    if (doc?.darbaan) return doc.darbaan;
  } catch { }
  return null;
}
