FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g pnpm@12.22.0 && pnpm install --frozen-lockfile
COPY tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
COPY docs/brand ./docs/brand
# Nitro traces better-sqlite3's prebuilt binaries for both target architectures.
RUN pnpm build && mkdir /data && \
    test -f .output/server/node_modules/better-sqlite3/prebuilds/linux-arm64.node && \
    test -f .output/server/node_modules/better-sqlite3/prebuilds/linux-x64.node

FROM gcr.io/distroless/nodejs26-debian13:nonroot
LABEL org.opencontainers.image.licenses="MIT"
COPY LICENSE /app/LICENSE
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 TSUMIKI_DATA_DIR=/data
COPY --from=build /app/.output ./.output
COPY scripts/database.mjs ./.output/server/database.mjs
COPY --from=build /app/src/server/db/migrations ./src/server/db/migrations
COPY --from=build --chown=nonroot:nonroot /data /data
USER nonroot
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=2s \
    CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD [".output/server/index.mjs"]
