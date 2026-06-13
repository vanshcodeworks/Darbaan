import { Request, Response } from "express";
import * as prService from "../services/prService";
import { getTuningStats as getFeedbackTuningStats, getFalsePositives as getFeedbackFalsePositives } from "../services/feedbackLoop";

function getInstallationId(req: Request): number | undefined {
  const fromQuery = parseInt(req.query.installationId as string);
  if (!isNaN(fromQuery)) return fromQuery;
  const fromHeader = parseInt(req.headers["x-installation-id"] as string);
  if (!isNaN(fromHeader)) return fromHeader;
  return undefined;
}

export const list = async (req: Request, res: Response) => {
  const installationId = getInstallationId(req);
  try {
    const prs = await prService.getAllPullRequests(installationId);
    res.json(prs);
  } catch (err) {
    if (err instanceof prService.UnauthorizedError) {
      res.status(400).json({ error: "installationId is required (query param `?installationId=` or `X-Installation-Id` header)" });
      return;
    }
    throw err;
  }
};

export const getById = async (req: Request, res: Response) => {
  const installationId = getInstallationId(req);
  try {
    const pr = await prService.getPullRequestById(req.params.id as string, installationId);
    if (!pr) {
      res.status(404).json({ error: "Pull request not found" });
      return;
    }
    res.json(pr);
  } catch (err) {
    if (err instanceof prService.UnauthorizedError) {
      res.status(400).json({ error: "installationId is required" });
      return;
    }
    throw err;
  }
};

export const create = async (req: Request, res: Response) => {
  const { repoName, prNumber, author } = req.body;
  if (!repoName || !prNumber || !author) {
    res.status(400).json({ error: "repoName, prNumber, and author are required" });
    return;
  }
  const pr = await prService.createPullRequest({ repoName, prNumber, author });
  res.status(201).json(pr);
};

export const updateStatus = async (req: Request, res: Response) => {
  const { status, aiDecision } = req.body;
  if (!status) {
    res.status(400).json({ error: "status is required" });
    return;
  }
  const pr = await prService.updatePullRequestStatus(req.params.id as string, status, aiDecision);
  res.json(pr);
};

export const getStats = async (req: Request, res: Response) => {
  const installationId = getInstallationId(req);
  try {
    const stats = await prService.getStats(installationId);
    res.json(stats);
  } catch (err) {
    if (err instanceof prService.UnauthorizedError) {
      res.status(400).json({ error: "installationId is required" });
      return;
    }
    throw err;
  }
};

export const getFeedback = async (req: Request, res: Response) => {
  const days = parseInt(req.query.days as string) || 30;
  const installationId = getInstallationId(req);
  try {
    const feedback = await prService.getFeedback(days, installationId);
    res.json(feedback);
  } catch (err) {
    if (err instanceof prService.UnauthorizedError) {
      res.status(400).json({ error: "installationId is required" });
      return;
    }
    throw err;
  }
};

export const submitFeedback = async (req: Request, res: Response) => {
  const { repoId, findingId, reviewId, feedback, comment } = req.body;
  if (!repoId || !feedback) {
    res.status(400).json({ error: "repoId and feedback are required" });
    return;
  }
  const result = await prService.submitFeedback({ repoId, findingId, reviewId, feedback, comment });
  res.status(201).json(result);
};

export const getTuningStats = async (req: Request, res: Response) => {
  const repoId = req.query.repoId as string | undefined;
  const stats = await getFeedbackTuningStats(repoId);
  res.json(stats);
};

export const getFalsePositives = async (req: Request, res: Response) => {
  const repoId = req.query.repoId as string | undefined;
  const limit = parseInt(req.query.limit as string) || 50;
  const fps = await getFeedbackFalsePositives(repoId, limit);
  res.json(fps);
};