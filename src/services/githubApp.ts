import crypto from "crypto";
import { env, useGitHubApp } from "../config/env";

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<number, TokenCacheEntry>();

function generateJWT(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = { iat: now - 60, exp: now + 600, iss: appId };

  const b64 = (obj: any) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const message = `${b64(header)}.${b64(payload)}`;
  const sig = crypto.sign("sha256", Buffer.from(message), privateKey);
  return `${message}.${sig.toString("base64url")}`;
}

export async function getInstallationToken(installationId: number, repositoryIds?: number[]): Promise<string> {
  const cached = tokenCache.get(installationId);
  if (cached && Date.now() < cached.expiresAt - 120_000) return cached.token;

  const jwt = generateJWT(env.githubAppId, env.githubAppPrivateKey);
  const body = repositoryIds && repositoryIds.length > 0
    ? JSON.stringify({ repository_ids: repositoryIds })
    : undefined;

  const res = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/vnd.github.v3+json",
      },
      body,
    }
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to get installation token: ${res.status} ${body}`);
  }

  const data: any = await res.json();
  const expiresAt = Date.now() + 55 * 60 * 1000;
  tokenCache.set(installationId, { token: data.token, expiresAt });
  return data.token;
}

export function getManifestJson(): Record<string, any> {
  const url = env.publicUrl.replace(/\/+$/, "");
  return {
    name: "Darbaan",
    url,
    hook_attributes: { url: `${url}/api/webhooks/github`, active: true },
    redirect_url: `${url}/api/github/app/callback`,
    callback_urls: [`${url}/api/github/app/callback`],
    setup_url: `${url}/app#/setup`,
    description: "AI-powered PR gatekeeper — automatically reviews code, detects secrets, and enforces policies.",
    public: true,
    default_events: ["pull_request", "pull_request_review", "installation", "installation_repositories"],
    default_permissions: {
      pull_requests: "write",
      issues: "write",
      contents: "read",
      metadata: "read",
      checks: "read",
    },
  };
}

export async function exchangeCodeForCredentials(code: string): Promise<any> {
  const res = await fetch(
    `https://api.github.com/app-manifests/${code}/conversions`,
    { method: "POST", headers: { Accept: "application/vnd.github.v3+json" } }
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Code exchange failed: ${res.status} ${body}`);
  }

  return res.json();
}

export function getDefaultOctokit() {
  const { Octokit } = require("@octokit/rest");
  return new Octokit({ auth: env.githubToken });
}

export async function getInstallationOctokit(installationId?: number, repositoryIds?: number[]) {
  const { Octokit } = require("@octokit/rest");

  if (useGitHubApp() && installationId) {
    const token = await getInstallationToken(installationId, repositoryIds);
    return new Octokit({ auth: token });
  }

  return new Octokit({ auth: env.githubToken });
}

export async function getRepoGithubId(owner: string, repo: string): Promise<number> {
  const octokit = getDefaultOctokit();
  const response = await octokit.rest.repos.get({ owner, repo });
  return response.data.id;
}
