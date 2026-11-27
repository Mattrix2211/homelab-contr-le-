# Build context is the repository root (see docker-compose.yml): the image
# also carries the isolated finance engine worker.
FROM node:22.23.5-alpine AS build
WORKDIR /app
COPY backend/package.json backend/package-lock.json* ./
RUN npm ci --include=dev
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:22.23.5-alpine AS worker-build
WORKDIR /worker
# better-sqlite3 (pulled in by the Actual SDK) has no prebuilt musl binary for this
# Node version: compile it here. Build tools stay in this stage only.
RUN apk add --no-cache python3 make g++
COPY finance-worker/package.json finance-worker/package-lock.json* ./
RUN npm ci --include=dev
COPY finance-worker/tsconfig.json ./
COPY finance-worker/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22.23.5-alpine
ENV NODE_ENV=production
WORKDIR /app
RUN apk add --no-cache tini
COPY backend/package.json backend/package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY backend/src/db/migrations ./dist/db/migrations
COPY --from=worker-build /worker/dist ./finance-worker/dist
COPY --from=worker-build /worker/node_modules ./finance-worker/node_modules
COPY finance-worker/package.json ./finance-worker/package.json

RUN mkdir -p /data && addgroup -S homelab && adduser -S homelab -G homelab \
    && chown -R homelab:homelab /data /app

# No Docker socket in this container (L1-D): Docker goes through docker-agent.
USER homelab
VOLUME ["/data"]
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
