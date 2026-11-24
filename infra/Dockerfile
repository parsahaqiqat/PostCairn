ARG STALWART_IMAGE=stalwartlabs/stalwart@sha256:f772aa6ef8cd8018969fa491640f1436b0270eb14e2c219b5f37f1a77020837e
FROM ${STALWART_IMAGE} AS upstream

FROM cgr.dev/chainguard/minio-client@sha256:328ad584835c07ff4b28418aa54d9d9a83893b86bc543436c910359cca76ce19 AS minio-client

FROM node:24-bookworm-slim AS scripts
WORKDIR /postcairn
COPY infra/scripts infra/scripts
COPY packages/jmap packages/jmap

FROM scripts AS bootstrap
COPY --from=upstream /usr/local/bin/stalwart /usr/local/bin/stalwart
COPY --from=upstream /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
ENV NODE_ENV=production
CMD ["flock", "-x", "/etc/stalwart/.bootstrap-lock", "node", "infra/scripts/bootstrap.mjs"]

FROM scripts AS objects
COPY --from=minio-client /usr/bin/mc /usr/local/bin/mc
CMD ["sh", "infra/scripts/objects.sh"]
