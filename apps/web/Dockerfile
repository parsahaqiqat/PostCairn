FROM node:24-bookworm-slim AS build
WORKDIR /postcairn
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
RUN --mount=type=cache,id=postcairn-pnpm,target=/pnpm/store,sharing=locked pnpm --filter @postcairn/web install --frozen-lockfile --store-dir /pnpm/store
COPY Alexandria/Alexandria-VariableFont_wght.ttf Alexandria/OFL.txt Alexandria/
COPY ["brand/fonts-src/Vazirmatn-Variable.ttf", "brand/fonts-src/Vazirmatn-OFL.txt", "brand/fonts-src/"]
COPY packages/ui/src/chartaab packages/ui/src/chartaab
COPY packages/mail-format packages/mail-format
COPY apps/web apps/web
ENV VITE_POSTCAIRN_MODE=live
RUN pnpm build

FROM nginx:1.30.7-alpine@sha256:caf4e1e032a20f9c3c5e28fc7f25ffd768ad8677b4975c54193075997b3a97e3
COPY apps/web/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /postcairn/apps/web/dist /srv/postcairn
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
