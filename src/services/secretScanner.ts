interface SecretResult {
  file: string;
  line: number;
  type: string;
  match: string;
}

const SECRET_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: "AWS Access Key", pattern: /AKIA[0-9A-Z]{16}/g },
  { name: "AWS Secret Key", pattern: /aws(.{0,20})['\"][0-9a-zA-Z\/+]{40}['\"]/gi },
  { name: "GitHub Token", pattern: /gh[pousr]_[A-Za-z0-9_]{36,}/g },
  { name: "GitHub PAT", pattern: /github_pat_[A-Za-z0-9_]{82,}/g },
  { name: "Slack Token", pattern: /xox[baprs]-[0-9a-zA-Z-]{10,}/g },
  { name: "Generic API Key", pattern: /(api[_-]?key|apikey|secret|token|password)['\"]?\s*[:=]\s*['\"][0-9a-zA-Z_\-!@#$%^&*+=]{16,}['\"]/gi },
  { name: "Private Key", pattern: /-----BEGIN (RSA |EC )?PRIVATE KEY-----/g },
  { name: "JWT Token", pattern: /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g },
  { name: "Heroku API Key", pattern: /heroku.{0,20}['\"][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}['\"]/gi },
  { name: "Google Service Account", pattern: /"type":\s*"service_account"/g },
  { name: "npm Token", pattern: /npm_[a-zA-Z0-9]{36,}/g },
  { name: "Docker Config", pattern: /"auths":\s*\{/g },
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

    for (const { name, pattern } of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      const match = pattern.exec(added);
      if (match) {
        results.push({ file: currentFile, line: i + 1, type: name, match: match[0].slice(0, 40) });
      }
    }

    const tokens = added.split(/[\s"',;:=()\[\]{}]+/).filter((t) => t.length >= 16);
    for (const token of tokens) {
      if (shannonEntropy(token) > HIGH_ENTROPY_THRESHOLD && /[A-Z]/.test(token) && /\d/.test(token)) {
        results.push({ file: currentFile, line: i + 1, type: "High-Entropy String", match: token.slice(0, 40) });
      }
    }
  }

  return results;
};
