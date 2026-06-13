import { Request, Response } from "express";
import * as prService from "../services/prService";

export const list = async (_req: Request, res: Response) => {
  const prs = await prService.getAllPullRequests();
  res.json(prs);
};

export const getById = async (req: Request, res: Response) => {
  const pr = await prService.getPullRequestById(req.params.id as string);
  if (!pr) {
    res.status(404).json({ error: "Pull request not found" });
    return;
  }
  res.json(pr);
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

export const getStats = async (_req: Request, res: Response) => {
  const stats = await prService.getStats();
  res.json(stats);
};

export const getFeedback = async (req: Request, res: Response) => {
  const days = parseInt(req.query.days as string) || 30;
  const feedback = await prService.getFeedback(days);
  res.json(feedback);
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
