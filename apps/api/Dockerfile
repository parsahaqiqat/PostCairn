FROM node:24-bookworm-slim AS manifests
WORKDIR /postcairn
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json

FROM manifests AS production-dependencies
RUN --mount=type=cache,id=postcairn-pnpm,target=/pnpm/store,sharing=locked \
    pnpm --filter @postcairn/api install --prod --frozen-lockfile --store-dir /pnpm/store

FROM manifests AS build
RUN --mount=type=cache,id=postcairn-pnpm,target=/pnpm/store,sharing=locked \
    pnpm --filter @postcairn/api install --frozen-lockfile --store-dir /pnpm/store
COPY apps/api apps/api
COPY packages/jmap packages/jmap
COPY packages/mail-format packages/mail-format
RUN pnpm --filter @postcairn/api build

FROM node:24-alpine AS runtime
WORKDIR /postcairn
ENV NODE_ENV=production
COPY --from=production-dependencies /postcairn/node_modules node_modules
COPY --from=production-dependencies /postcairn/apps/api/node_modules apps/api/node_modules
COPY --from=build /postcairn/apps/api/dist apps/api/dist
COPY --from=build /postcairn/apps/api/migrations apps/api/migrations
COPY --from=build /postcairn/apps/api/package.json apps/api/package.json
COPY packages/jmap packages/jmap
COPY packages/mail-format packages/mail-format
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/main.js"]
