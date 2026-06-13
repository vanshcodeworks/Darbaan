import type { DarbaanConfig } from "./darbaanConfig";

export interface PolicyDecision {
  action: "approve" | "request_changes" | "comment_only" | "escalate_to_human";
  reason: string;
}

export type PRCategory = "docs" | "config" | "deps" | "bugfix" | "feature" | "refactor" | "architecture" | "other";

export interface Finding {
  file: string;
  line?: number;
  severity: string;
  category: string;
  message: string;
  suggestion?: string;
  confidence?: number;
}

export interface PolicyInput {
  riskScore: number;
  findings: Finding[];
  changedFiles: string[];
  config: DarbaanConfig;
  ciGreen: boolean;
  prCategory?: PRCategory;
}

const CATEGORY_RISK_THRESHOLDS: Record<string, { autoMerge: number; escalate: number }> = {
  docs: { autoMerge: 50, escalate: 80 },
  config: { autoMerge: 40, escalate: 75 },
  deps: { autoMerge: 30, escalate: 70 },
  bugfix: { autoMerge: 20, escalate: 60 },
  refactor: { autoMerge: 25, escalate: 65 },
  feature: { autoMerge: 15, escalate: 55 },
  architecture: { autoMerge: 5, escalate: 40 },
  other: { autoMerge: 25, escalate: 60 },
};

const CATEGORY_AUTO_APPROVE_CLEAN: Record<string, boolean> = {
  docs: true,
  config: true,
  deps: true,
  bugfix: false,
  refactor: false,
  feature: false,
  architecture: false,
  other: false,
};

export const evaluate = (input: PolicyInput): PolicyDecision => {
  const { riskScore, findings, changedFiles, config, ciGreen, prCategory = "other" } = input;

  const secrets = findings.filter((f) => f.category === "SECRET");
  if (secrets.length > 0) {
    return { action: "request_changes", reason: `Secret detected: ${secrets[0].message}` };
  }

  const criticalFindings = findings.filter(
    (f) => f.severity === "CRITICAL" || f.severity === "HIGH"
  );
  const highSeverity = findings.some(
    (f) => f.severity === "CRITICAL" || f.severity === "HIGH"
  );

  if (highSeverity) {
    return {
      action: "request_changes",
      reason: `${criticalFindings.length} high/critical issue(s) found`,
    };
  }

  const touchesSensitive = changedFiles.some((f) =>
    config.risk.sensitivePaths.some((p) => {
      const regex = new RegExp(
        "^" + p.replace(/\*\*/g, "(.+)").replace(/\*/g, "([^/]+)").replace(/\?/g, ".")
      );
      return regex.test(f);
    })
  );

  if (touchesSensitive) {
    return {
      action: "escalate_to_human",
      reason: "PR modifies sensitive paths — human review required",
    };
  }

  const thresholds = CATEGORY_RISK_THRESHOLDS[prCategory] || CATEGORY_RISK_THRESHOLDS.other;

  const neverMergePaths = config.risk.neverMergePaths || [];
  const touchesNeverMerge = changedFiles.some((f) =>
    neverMergePaths.some((p) => {
      const regex = new RegExp(
        "^" + p.replace(/\*\*/g, "(.+)").replace(/\*/g, "([^/]+)").replace(/\?/g, ".")
      );
      return regex.test(f);
    })
  );

  if (touchesNeverMerge) {
    return { action: "escalate_to_human", reason: "PR touches never-merge paths" };
  }

  const autoMergeEnabled = config.actions.autoMerge.enabled;

  if (autoMergeEnabled) {
    if (config.actions.autoMerge.requireCiGreen && !ciGreen) {
      return { action: "comment_only", reason: "CI not green — skipping auto-merge" };
    }

    const maxRisk = config.actions.autoMerge.maxRiskScore;
    const effectiveThreshold = Math.min(maxRisk, thresholds.autoMerge);

    if (riskScore <= effectiveThreshold && findings.length === 0) {
      return { action: "approve", reason: `${prCategory} PR — low risk, clean, auto-merging` };
    }
  }

  const cleanAndLowRisk = findings.length === 0 && riskScore < 30;
  const docOrConfigClean = (prCategory === "docs" || prCategory === "config" || prCategory === "deps") &&
    findings.length === 0 && riskScore < 50;

  if (cleanAndLowRisk || docOrConfigClean) {
    return { action: "approve", reason: `Clean ${prCategory} PR — approving` };
  }

  if (riskScore >= thresholds.escalate) {
    return { action: "escalate_to_human", reason: `${prCategory} PR risk score ${riskScore} — human review recommended` };
  }

  if (findings.length > 0) {
    if (riskScore >= 40) {
      return { action: "request_changes", reason: `${findings.length} finding(s) — changes requested` };
    }
    return { action: "comment_only", reason: `${findings.length} minor finding(s) — review recommended` };
  }

  return { action: "comment_only", reason: `${prCategory} PR — needs human review` };
};
