FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma/ prisma/
RUN npx prisma generate

COPY tsconfig.json ./
COPY src/ src/
RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY prisma/ prisma/
COPY --from=builder /app/node_modules/.prisma node_modules/.prisma
COPY --from=builder /app/dist dist/

EXPOSE 3000

CMD ["sh", "-c", "npx prisma generate && npx prisma db push && node dist/index.js"]
