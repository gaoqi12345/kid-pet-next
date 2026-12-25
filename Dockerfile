FROM node:22-bookworm-slim AS builder

WORKDIR /app

# better-sqlite3 在部分平台需要编译工具（仅构建阶段安装，不进入最终运行镜像）
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
ARG NEXT_PUBLIC_DEMO_MODE=false
ENV NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# 将迁移与可选种子脚本打包为轻量 ESM，仅外部依赖原生插件 better-sqlite3
RUN npx esbuild src/server/db/migrate.ts --bundle --platform=node --format=esm --external:better-sqlite3 --outfile=dist-scripts/migrate.mjs \
  && npx esbuild src/server/db/seed.ts --bundle --platform=node --format=esm --external:better-sqlite3 --outfile=dist-scripts/seed.mjs

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# 适配 384MB 内存上限（systemd MemoryMax=384M / 小内存容器），提前触发 V8 Major GC 防 OOM
ENV NODE_OPTIONS="--max-old-space-size=224"
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/drizzle ./drizzle
COPY --from=builder --chown=node:node /app/dist-scripts ./dist-scripts
COPY --from=builder --chown=node:node /app/scripts ./scripts

# 准备数据目录并生成启动入口：同步静态产物给 Caddy 共享卷、修复宿主机挂载卷权限后降权至非特权 node 用户运行
RUN mkdir -p /app/data && chown -R node:node /app/data \
  && printf '%s\n' \
    '#!/bin/sh' \
    'set -e' \
    'if [ -d /srv/_next/static ] && [ -w /srv/_next/static ]; then' \
    '  rm -rf /srv/_next/static/* 2>/dev/null || true' \
    '  cp -a /app/.next/static/. /srv/_next/static/ 2>/dev/null || true' \
    'fi' \
    'RUN_APP='\''node dist-scripts/migrate.mjs && ([ "$SEED_DEMO" = "true" ] && node dist-scripts/seed.mjs || true) && exec node server.js'\''' \
    'if [ "$(id -u)" = "0" ]; then' \
    '  mkdir -p /app/data' \
    '  chown -R node:node /app/data 2>/dev/null || true' \
    '  if command -v setpriv >/dev/null 2>&1; then' \
    '    exec setpriv --reuid=node --regid=node --init-groups sh -c "$RUN_APP"' \
    '  fi' \
    'fi' \
    'exec sh -c "$RUN_APP"' \
    > /usr/local/bin/docker-entrypoint.sh \
  && chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD NODE_OPTIONS="" node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["/usr/local/bin/docker-entrypoint.sh"]
