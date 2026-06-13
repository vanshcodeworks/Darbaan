interface SecretResult {
  file: string;
  line: number;
  type: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  contextHash?: string;
}

const SECRET_PATTERNS: { name: string; pattern: RegExp; severity: "CRITICAL" | "HIGH" | "MEDIUM" }[] = [
  { name: "AWS Access Key", pattern: /AKIA[0-9A-Z]{16}/g, severity: "HIGH" },
  { name: "AWS Secret Key", pattern: /aws(.{0,20})['\"][0-9a-zA-Z\/+]{40}['\"]/gi, severity: "CRITICAL" },
  { name: "GitHub Token (classic)", pattern: /ghp_[A-Za-z0-9_]{36,}/g, severity: "CRITICAL" },
  { name: "GitHub Token (OAuth)", pattern: /gho_[A-Za-z0-9_]{36,}/g, severity: "CRITICAL" },
  { name: "GitHub Token (user-to-server)", pattern: /ghu_[A-Za-z0-9_]{36,}/g, severity: "CRITICAL" },
  { name: "GitHub Token (server-to-server)", pattern: /ghs_[A-Za-z0-9_]{36,}/g, severity: "CRITICAL" },
  { name: "GitHub Refresh Token", pattern: /ghr_[A-Za-z0-9_]{36,}/g, severity: "CRITICAL" },
  { name: "GitHub PAT (fine-grained)", pattern: /github_pat_[A-Za-z0-9_]{82,}/g, severity: "CRITICAL" },
  { name: "Slack Bot Token", pattern: /xoxb-[0-9a-zA-Z-]{10,}/g, severity: "CRITICAL" },
  { name: "Slack User Token", pattern: /xoxp-[0-9a-zA-Z-]{10,}/g, severity: "CRITICAL" },
  { name: "Slack Webhook URL", pattern: /hooks\.slack\.com\/services\/[A-Za-z0-9\/]{20,}/g, severity: "HIGH" },
  { name: "OpenAI API Key", pattern: /sk-[A-Za-z0-9]{20,}/g, severity: "CRITICAL" },
  { name: "Discord Bot Token", pattern: /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}/g, severity: "CRITICAL" },
  { name: "Telegram Bot Token", pattern: /[0-9]{8,10}:[A-Za-z0-9_-]{35,}/g, severity: "CRITICAL" },
  { name: "NPM Token", pattern: /npm_[a-zA-Z0-9]{36,}/g, severity: "HIGH" },
  { name: "Heroku API Key", pattern: /heroku.{0,20}['\"][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}['\"]/gi, severity: "HIGH" },
  { name: "Google API Key", pattern: /AIza[0-9A-Za-z\-_]{35}/g, severity: "HIGH" },
  { name: "Google Service Account", pattern: /"type":\s*"service_account"/g, severity: "CRITICAL" },
  { name: "Azure Connection String", pattern: /DefaultEndpointsProtocol=https;AccountName=[A-Za-z0-9]+;AccountKey=[A-Za-z0-9\/+=]{40,}/g, severity: "CRITICAL" },
  { name: "Azure Storage Key", pattern: /AccountKey=[A-Za-z0-9\/+=]{40,}/g, severity: "HIGH" },
  { name: "Azure DevOps PAT", pattern: /[A-Za-z0-9]{52}==/g, severity: "HIGH" },
  { name: "JWT Token", pattern: /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g, severity: "HIGH" },
  { name: "Private Key Header", pattern: /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g, severity: "CRITICAL" },
  { name: "Generic API Key", pattern: /(api[_-]?key|apikey|secret|token|password)['\"]?\s*[:=]\s*['\"][0-9a-zA-Z_\-!@#$%^&*+=]{16,}['\"]/gi, severity: "MEDIUM" },
  { name: "Docker Auth Config", pattern: /"auths":\s*\{/g, severity: "MEDIUM" },
  { name: ".env File", pattern: /^\+\+\+\s+b\/\.env$/gm, severity: "HIGH" },
  { name: "SSH Key Pattern", pattern: /ssh-(rsa|dss|ed25519|ecdsa)\s+[A-Za-z0-9\/+]{50,}/g, severity: "HIGH" },
  { name: "PG Connection String", pattern: /postgres(ql)?:\/\/[A-Za-z0-9_]+:[^@\s]{5,}@/g, severity: "HIGH" },
  { name: "Redis Connection String", pattern: /redis:\/\/:[^@\s]{5,}@/g, severity: "HIGH" },
  { name: "MongoDB Connection String", pattern: /mongodb(?:\+srv)?:\/\/[A-Za-z0-9_]+:[^@\s]{5,}@/g, severity: "HIGH" },
  { name: "MySQL Connection String", pattern: /mysql:\/\/[A-Za-z0-9_]+:[^@\s]{5,}@/g, severity: "HIGH" },
  { name: "Stripe Key (live)", pattern: /sk_live_[A-Za-z0-9]{20,}/g, severity: "CRITICAL" },
  { name: "Stripe Key (test)", pattern: /sk_test_[A-Za-z0-9]{20,}/g, severity: "MEDIUM" },
  { name: "Twilio Credentials", pattern: /AC[a-f0-9]{32}/g, severity: "HIGH" },
  { name: "SendGrid API Key", pattern: /SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/g, severity: "HIGH" },
  { name: "PEM File", pattern: /\.pem['\"]/g, severity: "MEDIUM" },
];

const HIGH_ENTROPY_THRESHOLD = 4.0;

const shannonEntropy = (s: string): number => {
  const freq: Record<string, number> = {};
  for (const ch of s) freq[ch] = (freq[ch] || 0) + 1;
  return Object.values(freq).reduce((sum, f) => {
    const p = f / s.length;
    return sum - p * Math.log2(p);
  }, 0);
};

export const scanDiff = (diffText: string): SecretResult[] => {
  const results: SecretResult[] = [];
  const lines = diffText.split("\n");
  let currentFile = "unknown";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fileMatch = line.match(/^\+\+\+\s+b\/(.+)/);
    if (fileMatch) {
      currentFile = fileMatch[1];
      continue;
    }

    if (!line.startsWith("+")) continue;

    const added = line.slice(1).trim();
    if (!added) continue;

    for (const { name, pattern, severity } of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      const match = pattern.exec(added);
      if (match) {
        results.push({
          file: currentFile,
          line: i + 1,
          type: name,
          severity,
          contextHash: `${name}:${currentFile}:${i + 1}`,
        });
      }
    }

    const tokens = added.split(/[\s"',;:=()\[\]{}]+/).filter((t) => t.length >= 16);
    for (const token of tokens) {
      const lineAlreadyFlagged = results.some((r) => r.file === currentFile && r.line === i + 1);
      if (
        !lineAlreadyFlagged &&
        shannonEntropy(token) > HIGH_ENTROPY_THRESHOLD &&
        /[A-Z]/.test(token) &&
        /\d/.test(token)
      ) {
        results.push({
          file: currentFile,
          line: i + 1,
          type: "High-Entropy Secret",
          severity: "MEDIUM",
          contextHash: `High-Entropy:${currentFile}:${i + 1}`,
        });
      }
    }
  }

  return results;
};

export const countSecretsBySeverity = (secrets: SecretResult[]) => ({
  critical: secrets.filter((s) => s.severity === "CRITICAL").length,
  high: secrets.filter((s) => s.severity === "HIGH").length,
  medium: secrets.filter((s) => s.severity === "MEDIUM").length,
  total: secrets.length,
});

export const hasBlockingSecrets = (secrets: SecretResult[]): boolean =>
  secrets.some((s) => s.severity === "CRITICAL" || s.severity === "HIGH");
