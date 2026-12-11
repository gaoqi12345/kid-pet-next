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
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/dist-scripts ./dist-scripts
COPY --from=builder /app/scripts ./scripts

EXPOSE 3000

# 每次启动自动执行幂等建表迁移；仅当 SEED_DEMO=true 时写入演示账号
CMD ["sh", "-c", "node dist-scripts/migrate.mjs && ([ \"$SEED_DEMO\" = \"true\" ] && node dist-scripts/seed.mjs || true) && exec node server.js"]
