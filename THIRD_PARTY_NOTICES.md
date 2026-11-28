# Third-party notices

PostCairn’s original software and Chartaab branding remain under the project’s current private terms. The components below retain their own licenses.

## Bundled fonts

| Font | Copyright and license |
|---|---|
| Alexandria | The Alexandria Project Authors, SIL Open Font License 1.1. [License and copyright notice](Alexandria/OFL.txt) |
| Vazirmatn | The Vazirmatn Project Authors, SIL Open Font License 1.1. [License and copyright notice](brand/fonts-src/Vazirmatn-OFL.txt) |

The web build ships both font notices with the app. The brand kit also includes its [Alexandria notice](brand/fonts-src/Alexandria-OFL.txt).

The web build generates `third-party-licenses.txt` for bundled JavaScript dependencies and copies Tailwind CSS’s MIT license to `Tailwind-LICENSE.txt`. The web container includes these files alongside the font notices.

## Upstream software

- Stalwart Community handles mailbox storage and mail transport. Its community code is distributed under the GNU Affero General Public License v3. [Stalwart Community Edition](https://www.stalw.art/open-source/)
- MinIO and the MinIO Client supply object storage and bucket setup. Both upstream projects provide GNU Affero General Public License v3 texts. [MinIO license](https://github.com/minio/minio/blob/master/LICENSE) · [MinIO Client license](https://github.com/minio/mc/blob/master/LICENSE)
- PostgreSQL stores application state under the PostgreSQL License. [PostgreSQL license](https://www.postgresql.org/about/licence/)
- The Caddy edge and nginx web server follow their respective upstream terms. [Caddy license](https://github.com/caddyserver/caddy/blob/master/LICENSE) · [nginx license](https://nginx.org/LICENSE)
- The Model Context Protocol TypeScript SDK is distributed under the MIT License. Its package ships the license in the API container. [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- The running stack also uses HAProxy, Node.js and JavaScript packages. Use the [Compose file](compose.yaml), [build definitions](infra/Dockerfile), and [lockfile](pnpm-lock.yaml) to identify the images and package versions, then consult their own license files and notices.

The standard local setup uses the community software. If you distribute built container images, including the bootstrap images that copy Stalwart or the MinIO Client, review the obligations for the exact components and versions in those images. Keep the applicable licenses, notices and corresponding source information with the distribution.
