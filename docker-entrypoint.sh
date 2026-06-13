#!/bin/sh
set -e

echo "[entrypoint] Generating Prisma client..."
npx prisma generate

echo "[entrypoint] Running database migrations..."
for i in $(seq 1 5); do
  if npx prisma db push 2>/dev/null; then
    echo "[entrypoint] Database is in sync."
    break
  fi
  echo "[entrypoint] Migration attempt $i failed, retrying in 2s..."
  sleep 2
done

echo "[entrypoint] Starting: $@"
exec "$@"
