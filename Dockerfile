# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Install dependencies & ensure native better-sqlite3 bindings
# Uses Debian Bookworm slim (glibc) for seamless arm64 (Apple Silicon) & amd64
# compatibility without Alpine musl native-compilation issues.
# ==============================================================================
FROM node:22-bookworm-slim AS deps

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

RUN npm ci && npm rebuild better-sqlite3

# ==============================================================================
# Stage 2: Build Next.js standalone production bundle
# ==============================================================================
FROM node:22-bookworm-slim AS builder

WORKDIR /app

ARG NEXT_PUBLIC_BASE_PATH=/littlehours
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_BASE_PATH=${NEXT_PUBLIC_BASE_PATH}

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# ==============================================================================
# Stage 3: Minimal production runtime
# ==============================================================================
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ARG GIT_SHA=dev
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=4370
ENV DATABASE_PATH=/app/data/littlehours.db
ENV GIT_SHA=${GIT_SHA}

# Create non-root user and persistent SQLite data directory
RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs \
  && mkdir -p /app/data \
  && chown -R nextjs:nodejs /app/data

# Copy Next.js standalone output, static assets, public files, and native SQLite bindings
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3

USER nextjs

EXPOSE 4370

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4370/littlehours/api/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1));"

CMD ["node", "server.js"]
