import { Request, Response } from "express";
import prisma from "../config/database";
import { getManifestJson, exchangeCodeForCredentials } from "../services/githubApp";

export const manifest = (_req: Request, res: Response) => {
  const json = getManifestJson();
  const encoded = Buffer.from(JSON.stringify(json)).toString("base64");
  res.redirect(`https://github.com/settings/apps/new?manifest=${encoded}`);
};

export const manifestJson = (_req: Request, res: Response) => {
  res.json(getManifestJson());
};

export const callback = async (req: Request, res: Response) => {
  const { code } = req.body;
  if (!code) {
    res.status(400).json({ error: "Missing code parameter" });
    return;
  }

  try {
    const credentials = await exchangeCodeForCredentials(code);

    const envPath = ".env";
    const fs = await import("fs");
    const envContent = fs.readFileSync(envPath, "utf-8");
    const updates: Record<string, string> = {
      GITHUB_APP_ID: String(credentials.id),
      GITHUB_APP_PRIVATE_KEY: Buffer.from(credentials.pem).toString("base64"),
      GITHUB_APP_CLIENT_ID: credentials.client_id,
      GITHUB_APP_CLIENT_SECRET: credentials.client_secret,
      GITHUB_WEBHOOK_SECRET: credentials.webhook_secret,
    };

    let newEnv = envContent;
    for (const [key, value] of Object.entries(updates)) {
      const re = new RegExp(`^${key}=.*`, "m");
      if (re.test(newEnv)) {
        newEnv = newEnv.replace(re, `${key}=${value}`);
      } else {
        newEnv += `\n${key}=${value}`;
      }
    }
    fs.writeFileSync(envPath, newEnv);

    res.json({
      success: true,
      message: "GitHub App credentials saved. Please restart Darbaan to apply changes.",
      appId: credentials.id,
      slug: credentials.slug,
      htmlUrl: credentials.html_url,
    });
  } catch (err: any) {
    console.error("App callback failed:", err);
    res.status(500).json({ error: err.message });
  }
};

export const saveCredentials = async (req: Request, res: Response) => {
  const { appId, privateKey, clientId, clientSecret, webhookSecret } = req.body;
  if (!appId || !privateKey) {
    res.status(400).json({ error: "appId and privateKey are required" });
    return;
  }

  try {
    const envPath = ".env";
    const fs = await import("fs");
    const envContent = fs.readFileSync(envPath, "utf-8");
    const updates: Record<string, string> = {
      GITHUB_APP_ID: String(appId),
      GITHUB_APP_PRIVATE_KEY: privateKey.includes("BEGIN") ? Buffer.from(privateKey).toString("base64") : privateKey,
      GITHUB_APP_CLIENT_ID: clientId || "",
      GITHUB_APP_CLIENT_SECRET: clientSecret || "",
      GITHUB_WEBHOOK_SECRET: webhookSecret || "",
    };

    let newEnv = envContent;
    for (const [key, value] of Object.entries(updates)) {
      const re = new RegExp(`^${key}=.*`, "m");
      if (re.test(newEnv)) {
        newEnv = newEnv.replace(re, `${key}=${value}`);
      } else {
        newEnv += `\n${key}=${value}`;
      }
    }
    fs.writeFileSync(envPath, newEnv);

    res.json({ success: true, message: "Credentials saved to .env. Restart Darbaan to apply." });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};
