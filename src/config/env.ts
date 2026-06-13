import dotenv from "dotenv";

dotenv.config();

export type AIProviderType = "openai" | "gemini" | "anthropic" | "nvidia" | "ollama";

function resolvePrivateKey(): string {
  const raw = process.env.GITHUB_APP_PRIVATE_KEY || "";
  if (!raw) return "";
  if (raw.includes("BEGIN")) return raw;
  return Buffer.from(raw, "base64").toString("utf-8");
}

function resolveAIProvider(): AIProviderType {
  const val = (process.env.AI_PROVIDER || "nvidia").toLowerCase();
  if (["openai", "gemini", "anthropic", "nvidia", "ollama"].includes(val)) {
    return val as AIProviderType;
  }
  console.warn(`Unknown AI_PROVIDER "${val}" — falling back to "nvidia"`);
  return "nvidia";
}

function resolveAIApiKey(provider: AIProviderType): string {
  const key = process.env.AI_API_KEY || "";
  if (key) return key;
  const fallbacks: Record<AIProviderType, string | undefined> = {
    openai: process.env.OPENAI_API_KEY,
    gemini: process.env.GEMINI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
    nvidia: process.env.NVIDIA_API_KEY || process.env.OS_KEY,
    ollama: "ollama",
  };
  return fallbacks[provider] || "";
}

const aiProvider = resolveAIProvider();

export const env = {
  port: parseInt(process.env.PORT || "3000", 10),
  databaseUrl: process.env.DATABASE_URL || "",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  githubToken: process.env.GITHUB_TOKEN || "",
  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET || "",
  nvidiaApiKey: process.env.NVIDIA_API_KEY || process.env.OS_KEY || "",
  slackBotToken: process.env.SLACK_BOT_TOKEN || "",
  slackSigningSecret: process.env.SLACK_SIGNING_SECRET || "",
  githubAppId: process.env.GITHUB_APP_ID || "",
  githubAppPrivateKey: resolvePrivateKey(),
  githubAppClientId: process.env.GITHUB_APP_CLIENT_ID || "",
  githubAppClientSecret: process.env.GITHUB_APP_CLIENT_SECRET || "",
  githubAppInstallationId: process.env.GITHUB_APP_INSTALLATION_ID || "",
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || "3000"}`,
  aiProvider,
  aiApiKey: resolveAIApiKey(aiProvider),
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1",
  aiDefaultModel: process.env.AI_MODEL || defaultModelForProvider(aiProvider),
};

function defaultModelForProvider(provider: AIProviderType): string {
  switch (provider) {
    case "openai": return "gpt-4o";
    case "gemini": return "gemini-2.0-flash";
    case "anthropic": return "claude-sonnet-4-20250514";
    case "nvidia": return "nvidia/llama-3.3-nemotron-super-49b-v1";
    case "ollama": return "llama3";
  }
}

export const useGitHubApp = (): boolean =>
  !!(env.githubAppId && env.githubAppPrivateKey);
