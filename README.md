# Darbaan

AI-powered CI/CD agent that reviews pull requests using Gemini and takes automated actions (merge or request changes) via the GitHub API.

## Quick Start

### Prerequisites
- Docker and Docker Compose installed.

### Setup

1. Clone the repo and enter the directory:
   ```bash
   cd darbaan
   ```

2. Create a `.env` file from the example:
   ```bash
   cp .env.example .env
   ```

3. Fill in your secrets in `.env`:
   - `GITHUB_TOKEN` — a personal access token with `repo` scope.
   - `GITHUB_WEBHOOK_SECRET` — a secret you configure in your GitHub webhook settings.
   - `GEMINI_API_KEY` — an API key from Google AI Studio.

4. Start everything:
   ```bash
   docker compose up --build
   ```

   This spins up:
   - **PostgreSQL 16** on port `5432`
   - **Darbaan** on port `3000`

5. Configure a GitHub webhook pointing to `http://<your-host>:3000/api/webhooks/github` with:
   - **Content type:** `application/json`
   - **Events:** Pull requests (opened, synchronize)
   - **Secret:** the same value as `GITHUB_WEBHOOK_SECRET`

Darbaan will now automatically review every opened/updated PR and either merge it or leave inline review feedback.

## Project Structure

```
src/
  config/        Environment and database client setup
  controllers/   Express route handlers & webhook logic
  routes/        API route definitions
  services/      Business logic (GitHub, AI, PR database)
prisma/
  schema.prisma  Database schema
```
