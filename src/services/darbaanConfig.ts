import yaml from "js-yaml";

export interface DarbaanConfig {
  review: {
    model: string;
    languages: string[];
    ignore: string[];
    maxDiffLines: number;
  };
  rules: string[];
  risk: {
    sensitivePaths: string[];
    neverMergePaths: string[];
  };
  actions: {
    autoMerge: {
      enabled: boolean;
      requireCiGreen: boolean;
      requireHumanApproval: boolean;
      maxRiskScore: number;
      blockSensitivePaths: boolean;
    };
    requestChangesOn: {
      minSeverity: string;
    };
  };
  slack: {
    channel: string;
    notifyOn: string[];
  };
}

const DEFAULTS: DarbaanConfig = {
  review: {
    model: "gemini-2.0-flash",
    languages: [],
    ignore: ["**/*.lock", "dist/**", "**/__snapshots__/**"],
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

export const parseConfig = (raw: string): DarbaanConfig => {
  const doc = yaml.load(raw) as any;
  const cfg = doc?.darbaan;
  if (!cfg) return { ...DEFAULTS };

  return {
    review: { ...DEFAULTS.review, ...cfg.review },
    rules: cfg.rules ?? DEFAULTS.rules,
    risk: { ...DEFAULTS.risk, ...cfg.risk },
    actions: {
      autoMerge: { ...DEFAULTS.actions.autoMerge, ...cfg.actions?.autoMerge },
      requestChangesOn: { ...DEFAULTS.actions.requestChangesOn, ...cfg.actions?.requestChangesOn },
    },
    slack: { ...DEFAULTS.slack, ...cfg.slack },
  };
};

export const matchesGlob = (filepath: string, pattern: string): boolean => {
  const regex = new RegExp(
    "^" + pattern.replace(/\*\*/g, "(.+)").replace(/\*/g, "([^/]+)").replace(/\?/g, ".") + "$"
  );
  return regex.test(filepath);
};

export const isIgnored = (filepath: string, ignore: string[]): boolean =>
  ignore.some((p) => matchesGlob(filepath, p));

export const isSensitive = (filepath: string, sensitivePaths: string[]): boolean =>
  sensitivePaths.some((p) => matchesGlob(filepath, p));
