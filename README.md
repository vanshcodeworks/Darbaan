# Darbaan (दरबान)

AI-powered CI/CD agent. Reviews every PR via NVIDIA NIM, leaves inline comments, computes risk scores, and merges clean PRs or requests changes.

## Quick Start

```bash
cp .env.example .env
# Edit .env — fill in GITHUB_TOKEN, GITHUB_WEBHOOK_SECRET, NVIDIA_API_KEY
docker compose up --build
```

Open **http://localhost:3000** to see the dashboard.

## Setup Steps

### 1. Environment Variables

Create a `.env` file (copy from `.env.example`) and fill in:

| Variable | Required | Description |
|---|---|---|
| `GITHUB_TOKEN` | ✅ | Personal access token with `repo` scope |
| `GITHUB_WEBHOOK_SECRET` | ✅ | Any secret string — must match your GitHub webhook config |
| `NVIDIA_API_KEY` | ✅ | From [NVIDIA NIM](https://build.nvidia.com/) (or set as `OS_KEY`) |
| `SLACK_BOT_TOKEN` | ❌ | Slack bot token for notifications |
| `SLACK_SIGNING_SECRET` | ❌ | Slack signing secret for interactivity |

### 2. Configure a GitHub Webhook

1. Go to your repo → **Settings** → **Webhooks** → **Add webhook**
2. **Payload URL:** `https://<your-public-url>/api/webhooks/github`
3. **Content type:** `application/json`
4. **Secret:** the same value as `GITHUB_WEBHOOK_SECRET`
5. **Events:** Select "Let me select individual events" → check **Pull requests**
6. Save

### 3. Expose Localhost to GitHub

If running on your local machine, GitHub can't reach `localhost`. Use **ngrok**:

```bash
# Install ngrok (https://ngrok.com/download)
ngrok http 3000
```

Use the generated `https://xxxx.ngrok-free.app` URL as the webhook's Payload URL.

## Running Without Docker

```bash
# Terminal 1 — Redis
docker run -p 6379:6379 redis:7-alpine

# Terminal 2 — PostgreSQL
docker run -p 5432:5432 -e POSTGRES_USER=darbaan -e POSTGRES_PASSWORD=darbaan -e POSTGRES_DB=darbaan postgres:16-alpine

# Terminal 3 — Database migrations
npx prisma generate && npx prisma db push

# Terminal 4 — Web server
npm run dev

# Terminal 5 — Worker
npm run worker
```

Open **http://localhost:3000** for the dashboard.

## Project Structure

```
src/
├── config/           env.ts, database.ts
├── controllers/      webhookController.ts, prController.ts
├── routes/           index.ts
├── services/
│   ├── AiService.ts         NVIDIA NIM (router: llama-3.3 / kimi-k2.6)
│   ├── githubService.ts     Octokit GitHub API
│   ├── prService.ts         Prisma database operations
│   ├── queue.ts             BullMQ job queue
│   ├── policyEngine.ts      Deterministic policy rules
│   ├── secretScanner.ts     Regex + entropy secret detection
│   ├── slackService.ts      Slack notifications + interactivity
│   ├── costTracker.ts       Token/cost tracking
│   └── darbaanConfig.ts     .darbaan.yml parser
├── public/           Dashboard (HTML/CSS/JS)
├── worker.ts         Standalone worker process
└── index.ts          Express server

prisma/
└── schema.prisma     PostgreSQL schema (7 models)
```

## API

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/pull-requests` | List PRs with latest review |
| `GET` | `/api/pull-requests/:id` | PR detail with findings |
| `POST` | `/api/webhooks/github` | GitHub webhook receiver |
| `GET` | `/api/stats` | Summary stats |
| `GET` | `/api/feedback` | Feedback events |
| `POST` | `/api/feedback` | Submit feedback |
| `GET` | `/api/health` | Health check |

## Per-Repo Config (`.darbaan.yml`)

Place this in your repo root to customize Darbaan's behavior:

```yaml
darbaan:
  review:
    ignore:
      - "**/*.lock"
      - "dist/**"
    max_diff_lines: 4000
  rules:
    - "All SQL queries must be parameterized."
  risk:
    sensitive_paths:
      - "src/auth/**"
      - "src/payments/**"
  actions:
    auto_merge:
      enabled: false
```

## License

MIT
