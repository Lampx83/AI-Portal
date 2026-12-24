# Frontend Next.js (standalone)
FROM node:20-alpine AS base

FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --legacy-peer-deps
# libc6-compat làm npm tưởng là glibc nên chỉ cài @next/swc-linux-x64-gnu (không chạy được trên Alpine ở stage builder)
# → cài thêm bản musl đúng phiên bản Next đang dùng, nếu không next build rơi về wasm và lỗi turbo.createProject.
RUN npm install --no-save --legacy-peer-deps --force "@next/swc-linux-x64-musl@$(node -p "require('next/package.json').version")"

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1

# Build-time: rewrites và NEXT_PUBLIC_* (runtime override qua docker-compose env)
ARG BACKEND_URL=http://backend:3001
ARG APP_URL=
ARG NEXT_PUBLIC_API_BASE_URL=
ARG BASE_PATH=
ARG AZURE_AD_CLIENT_ID=
ARG AZURE_AD_TENANT_ID=
ARG NEXT_PUBLIC_APP_VERSION=0.1.0
ARG NEXT_PUBLIC_BUILD_TIME=
ARG NEXT_PUBLIC_MINIO_BROWSER_ORIGIN=
ARG NEXT_PUBLIC_LEGACY_STORAGE_PUBLIC_PREFIX=
# GA4: rỗng = tắt (mặc định). Tuyển sinh truyền ID qua docker-compose.basepath.yml.
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID=
# Bộ hình ngày lễ (lib/holiday-decor.ts). Cần đặt cả lúc chạy; ở đây chỉ để trang dựng sẵn đúng ngay từ đầu.
ARG PORTAL_HOLIDAY_SET=
ENV BACKEND_URL=$BACKEND_URL
ENV APP_URL=$APP_URL
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
ENV NEXT_PUBLIC_MINIO_BROWSER_ORIGIN=$NEXT_PUBLIC_MINIO_BROWSER_ORIGIN
ENV NEXT_PUBLIC_LEGACY_STORAGE_PUBLIC_PREFIX=$NEXT_PUBLIC_LEGACY_STORAGE_PUBLIC_PREFIX
ENV NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID
ENV PORTAL_HOLIDAY_SET=$PORTAL_HOLIDAY_SET
ENV BASE_PATH=$BASE_PATH
ENV AZURE_AD_CLIENT_ID=$AZURE_AD_CLIENT_ID
ENV AZURE_AD_TENANT_ID=$AZURE_AD_TENANT_ID
ENV NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION
ENV NEXT_PUBLIC_BUILD_TIME=$NEXT_PUBLIC_BUILD_TIME

# Avoid SIGBUS/OOM during next build in Docker (increase Node heap)
ENV NODE_OPTIONS="--max-old-space-size=4096"

RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN apk add --no-cache curl wget
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/server-cluster.cjs ./server-cluster.cjs
RUN chown -R nextjs:nodejs /app

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Heap cho Next SSR. 2048 quá thấp khi tải cao (GC thrashing → CPU cao, event loop nghẽn).
# Nâng lên 4096 (server prod nhiều RAM). Override qua env NODE_OPTIONS nếu môi trường ít RAM.
ENV NODE_OPTIONS="--max-old-space-size=4096"
# Cluster nhiều worker (WEB_CONCURRENCY) — 1 process Next nghẽn 1 core khi tải cao
CMD ["node", "server-cluster.cjs"]
