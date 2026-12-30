FROM node:22-alpine AS base
RUN apk add --no-cache tzdata
ENV TZ=Pacific/Auckland
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate
WORKDIR /app

FROM base AS builder
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --filter @fatigue/shared --filter @fatigue/api

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN pnpm --filter @fatigue/shared build && pnpm --filter @fatigue/api build

FROM node:22-alpine AS runner
RUN apk add --no-cache tzdata
ENV TZ=Pacific/Auckland
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --prod --filter @fatigue/shared --filter @fatigue/api

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist

EXPOSE 3001
CMD ["node", "apps/api/dist/server.js"]
