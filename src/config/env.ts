import dotenv from "dotenv";

dotenv.config();

export const env = {
  port: parseInt(process.env.PORT || "3000", 10),
  databaseUrl: process.env.DATABASE_URL || "",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  githubToken: process.env.GITHUB_TOKEN || "",
  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET || "",
  nvidiaApiKey: process.env.NVIDIA_API_KEY || process.env.OS_KEY || "",
  slackBotToken: process.env.SLACK_BOT_TOKEN || "",
  slackSigningSecret: process.env.SLACK_SIGNING_SECRET || "",
};
