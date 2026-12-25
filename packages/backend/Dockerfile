FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/backend/package.json ./packages/backend/
COPY packages/frontend/package.json ./packages/frontend/
RUN pnpm install --frozen-lockfile --filter backend

FROM base AS prod-deps
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/backend/package.json ./packages/backend/
COPY packages/frontend/package.json ./packages/frontend/
RUN pnpm install --prod --frozen-lockfile --filter backend

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/backend/node_modules ./packages/backend/node_modules
COPY packages/backend ./packages/backend
COPY package.json pnpm-workspace.yaml ./
WORKDIR /app/packages/backend
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/packages/backend/node_modules ./packages/backend/node_modules
COPY --from=builder --chown=node:node /app/packages/backend/dist ./packages/backend/dist
COPY --chown=node:node packages/backend/package.json ./packages/backend/
COPY --chown=node:node packages/backend/drizzle ./packages/backend/drizzle
WORKDIR /app/packages/backend
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health/live > /dev/null || exit 1
CMD ["sh", "-c", "node dist/infrastructure/adapters/persistence/drizzle/migrate.js && exec node dist/main.js"]
