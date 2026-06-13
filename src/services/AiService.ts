import OpenAI from "openai";
import { env } from "../config/env";
import type { FindingSeverity, FindingCategory } from "@prisma/client";

const NIM_BASE_URL = "https://integrate.api.nvidia.com/v1";

process.env.OPENAI_API_KEY = env.nvidiaApiKey;

const client = new OpenAI({
  baseURL: NIM_BASE_URL,
});

const TRIAGE_MODEL = "nvidia/llama-3.3-nemotron-super-49b-v1";
const DEEP_MODEL = "moonshotai/kimi-k2.6";

const TRIAGE_SYSTEM = `You are a PR triage classifier. Given the diff metadata below, determine if this PR needs a deep expert review or is simple enough for a quick scan.

Output ONLY valid JSON — no markdown fences, no extra text:
{
  "needsDeepReview": boolean,
  "reason": "brief one-line justification"
}

A PR needs deep review if it:
- Touches more than 3 files
- Modifies core logic, auth, database, CI/CD, or security-critical code
- Has a large diff (>300 lines)
- Changes API contracts or data models
- Modifies infrastructure configs

A PR is simple if it's:
- Typo fixes, README/docs updates, dependency bumps
- Single-file refactors with no logic changes
- CSS/style-only changes
- Small bug fixes with clear scope`;

const SIMPLE_REVIEW_SYSTEM = `You are Darbaan, an AI code reviewer. Review the PR diff and output a complete review in JSON. Focus on bugs, security issues, style, and correctness.

Output ONLY valid JSON — no markdown fences:
{
  "summary": "2-3 sentence review summary",
  "riskScore": 0-100,
  "recommendation": "approve" | "changes_requested" | "escalate",
  "findings": [
    {
      "file": "path/to/file",
      "line": number,
      "severity": "critical" | "high" | "medium" | "low" | "info",
      "category": "bug" | "security" | "performance" | "style",
      "message": "description of the issue",
      "suggestion": "how to fix it"
    }
  ]
}

Risk score guide:
- 0-10: Trivial (typos, docs, formatting)
- 11-30: Low risk (minor style, small changes)
- 31-60: Moderate (bugs, logic concerns)
- 61-85: High (security issues, data integrity)
- 86-100: Critical (auth bypass, exposed secrets)`;

const DEEP_REVIEW_SYSTEM = `You are Darbaan, an elite senior engineering manager reviewing a complex PR. Ingest the entire diff and produce a thorough, authoritative review covering ALL aspects: security vulnerabilities, correctness bugs, performance issues, and style/maintainability concerns.

Output ONLY valid JSON — no markdown fences:
{
  "summary": "Detailed 3-4 sentence review covering overall quality, major risks, and final verdict",
  "riskScore": 0-100,
  "recommendation": "approve" | "changes_requested" | "escalate",
  "findings": [
    {
      "file": "path/to/file",
      "line": number,
      "severity": "critical" | "high" | "medium" | "low" | "info",
      "category": "bug" | "security" | "performance" | "style",
      "message": "precise description of the issue",
      "suggestion": "specific, actionable fix recommendation"
    }
  ]
}

Risk score guide:
- 0-10: Trivial (typos, docs, formatting)
- 11-30: Low risk (minor style, small changes)
- 31-60: Moderate (bugs, logic concerns)
- 61-85: High (security issues, data integrity)
- 86-100: Critical (auth bypass, exposed secrets)

Be strict but constructive. Every finding must include a file path and line number when possible.`;

export interface Finding {
  file: string;
  line: number;
  severity: FindingSeverity;
  category: FindingCategory;
  message: string;
  suggestion?: string;
}

export interface ReviewResult {
  summary: string;
  riskScore: number;
  recommendation: "approve" | "changes_requested" | "escalate";
  findings: Finding[];
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  costUsd: number;
  modelUsed: string;
}

export interface TriageResult {
  needsDeepReview: boolean;
  reason: string;
}

const parseJsonResponse = (text: string): any => {
  const cleaned = text.replace(/```(?:json)?\s*/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const braceStart = cleaned.indexOf("{");
    const braceEnd = cleaned.lastIndexOf("}");
    if (braceStart !== -1 && braceEnd !== -1) {
      try {
        return JSON.parse(cleaned.slice(braceStart, braceEnd + 1));
      } catch {}
    }
    return null;
  }
};

const callNIM = async (
  model: string,
  system: string,
  prompt: string
): Promise<string> => {
  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    temperature: 0,
  });

  return response.choices[0]?.message?.content || "";
};

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export const triagePR = async (
  diffText: string,
  changedFiles: string[],
  diffSize: number
): Promise<TriageResult> => {
  const metadata = {
    fileCount: changedFiles.length,
    diffLines: diffSize,
    files: changedFiles,
  };

  const prompt = JSON.stringify(metadata);
  const text = await callNIM(TRIAGE_MODEL, TRIAGE_SYSTEM, prompt);
  const parsed = parseJsonResponse(text);

  return {
    needsDeepReview: parsed?.needsDeepReview ?? true,
    reason: parsed?.reason ?? "Defaulting to deep review",
  };
};

export const analyzeCodeDiff = async (
  diffText: string,
  rules: string[] = [],
  diffMetadata?: { changedFiles: string[]; diffSize: number }
): Promise<ReviewResult> => {
  const startTime = Date.now();
  const rulesBlock = rules.length > 0
    ? `\n\nTeam rules to enforce:\n${rules.map((r) => `- ${r}`).join("\n")}`
    : "";

  const model = DEEP_MODEL;
  const system = DEEP_REVIEW_SYSTEM;
  const prompt = `Review this PR diff:\n\n${diffText}${rulesBlock}`;

  const text = await callNIM(model, system, prompt);
  const parsed = parseJsonResponse(text);

  const findings: Finding[] = parsed?.findings
    ? parsed.findings
        .filter((f: any) => f.file && f.message)
        .map((f: any) => ({
          file: f.file,
          line: f.line ?? 0,
          severity: f.severity?.toUpperCase?.() ?? "INFO",
          category: f.category?.toUpperCase?.() ?? "BUG",
          message: f.message,
          suggestion: f.suggestion,
        }))
    : [];

  const tokensIn = estimateTokens(diffText) + estimateTokens(rulesBlock);
  const tokensOut = estimateTokens(JSON.stringify(parsed ?? {}));

  return {
    summary: parsed?.summary ?? "Review complete.",
    riskScore: parsed?.riskScore ?? 50,
    recommendation: parsed?.recommendation ?? "changes_requested",
    findings,
    tokensIn,
    tokensOut,
    latencyMs: Date.now() - startTime,
    costUsd: 0,
    modelUsed: model,
  };
};

export const analyzeCodeDiffSimple = async (
  diffText: string,
  rules: string[] = []
): Promise<ReviewResult> => {
  const startTime = Date.now();
  const rulesBlock = rules.length > 0
    ? `\n\nTeam rules to enforce:\n${rules.map((r) => `- ${r}`).join("\n")}`
    : "";

  const prompt = `Review this PR diff:\n\n${diffText}${rulesBlock}`;
  const text = await callNIM(TRIAGE_MODEL, SIMPLE_REVIEW_SYSTEM, prompt);
  const parsed = parseJsonResponse(text);

  const findings: Finding[] = parsed?.findings
    ? parsed.findings
        .filter((f: any) => f.file && f.message)
        .map((f: any) => ({
          file: f.file,
          line: f.line ?? 0,
          severity: f.severity?.toUpperCase?.() ?? "INFO",
          category: f.category?.toUpperCase?.() ?? "BUG",
          message: f.message,
          suggestion: f.suggestion,
        }))
    : [];

  const tokensIn = estimateTokens(diffText) + estimateTokens(rulesBlock);
  const tokensOut = estimateTokens(JSON.stringify(parsed ?? {}));

  return {
    summary: parsed?.summary ?? "Review complete.",
    riskScore: parsed?.riskScore ?? 50,
    recommendation: parsed?.recommendation ?? "changes_requested",
    findings,
    tokensIn,
    tokensOut,
    latencyMs: Date.now() - startTime,
    costUsd: 0,
    modelUsed: TRIAGE_MODEL,
  };
};

export const analyzeCodeDiffRouter = async (
  diffText: string,
  rules: string[] = [],
  changedFiles: string[] = []
): Promise<ReviewResult> => {
  const diffLines = diffText.split("\n").length;

  const needsDeep = changedFiles.length > 3 || diffLines > 300 ||
    changedFiles.some((f) =>
      /auth|security|payment|migration|ci|cd|infra|config/i.test(f)
    );

  if (needsDeep) {
    console.log(`[AiService] ${changedFiles.length} files, ${diffLines} lines — routing to ${DEEP_MODEL}`);
    return analyzeCodeDiff(diffText, rules, { changedFiles, diffSize: diffLines });
  }

  console.log(`[AiService] Simple PR — routing to ${TRIAGE_MODEL}`);
  return analyzeCodeDiffSimple(diffText, rules);
};
