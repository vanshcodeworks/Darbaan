import type { DarbaanConfig } from "./darbaanConfig";
import type { Finding } from "./AiService";

export interface PolicyDecision {
  action: "approve" | "request_changes" | "comment_only" | "escalate_to_human";
  reason: string;
}

export const evaluate = (
  riskScore: number,
  findings: Finding[],
  changedFiles: string[],
  config: DarbaanConfig,
  ciGreen: boolean
): PolicyDecision => {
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

  if (config.actions.autoMerge.enabled) {
    if (config.actions.autoMerge.requireCiGreen && !ciGreen) {
      return { action: "comment_only", reason: "CI not green — skipping auto-merge" };
    }
    if (riskScore <= config.actions.autoMerge.maxRiskScore && findings.length === 0) {
      return { action: "approve", reason: "Low risk, clean PR — auto-merging" };
    }
  }

  if (findings.length === 0 && riskScore < 30) {
    return { action: "approve", reason: "No issues found, low risk" };
  }

  if (riskScore >= 60) {
    return { action: "escalate_to_human", reason: `Risk score ${riskScore} — human review recommended` };
  }

  return { action: "comment_only", reason: `${findings.length} finding(s) — review recommended` };
};
