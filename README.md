# PostCairn

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/github/readme-header-dark.png">
  <img alt="PostCairn" src="brand/github/readme-header-light.png">
</picture>

PostCairn is self-hosted Persian and English webmail for individuals and teams, created by [CharTaab](https://chartaab.ir). Users read and send mail in a browser. Administrators manage domains, mailboxes and delivery from the same app. Software teams can submit transactional email through the Mail API and track each submission.

Stalwart handles mail storage, delivery and mailbox authentication. The PostCairn interface uses Vazirmatn for UI text and Alexandria for headings and the default compose font.

[Run locally](#run-locally) · [Use webmail](#use-webmail) · [Administration](#administration) · [Public deployment](#public-deployment) · [Mail API](#mail-api-and-sending-policies) · [Mailbox MCP](docs/mcp.md) · [Development](#development-and-verification) · [License and notices](#license-and-notices)

## Features

| Area | What you can do |
|---|---|
| Write and send | Compose in Persian and English with independent RTL or LTR direction, left or right alignment and font selection. Save drafts, add Cc and Bcc, embed images, attach files, and reply or forward. |
| Read and organize | Search a folder or the whole mailbox, read conversations, use custom folders, undo moves, report junk, and manage personal contacts and a shared directory. |
| Personalize | Set a signature, default message font, automatic reply, incoming mail filters and light, dark or system appearance. |
| Secure sign-in | Optionally protect mailbox password sign-in with an authenticator app. Users manage their own setup under Settings. |
| Administer | Add domains, check DNS and mail transport, create mailboxes, manage quotas and aliases, issue temporary passwords, delegate roles and schedule access or quota changes. |
| Operate | Inspect the SMTP queue and API submissions, review audit events, publish templates and apply sending policies. Configure OpenID Connect providers with custom sign-in labels and logos. |
| Connect AI clients | Approve mailbox permissions per client, review send and permanent deletion requests, and revoke access in Settings. [MCP setup](docs/mcp.md) |
| Integrate | Submit transactional mail with a scoped sending credential, track delivery handoff, and cancel jobs before processing. |

The default setup is a single-node, loopback-only evaluation. A public deployment requires owned DNS, trusted TLS and working Internet mail transport. See [Release status](#release-status) for the remaining checks.

## Run locally

### Download and start

Download a Docker installation archive from [GitHub Releases](https://github.com/parsahaqiqat/PostCairn/releases). Extract it and open a terminal in the `PostCairn` folder. Linux and macOS users can use the `.tar.gz` archive. Windows users can extract the `.zip` and use a WSL 2 Linux shell with Docker Desktop integration enabled. In WSL, run `chmod +x postcairn` if the extracted file is not executable. Then run `./postcairn up`. The same source package builds Linux containers for supported amd64 and arm64 hosts. Release automation verifies both architectures on Linux.

To clone the repository instead, use the commands below.

Install Git and Docker with the Compose plugin, start Docker, and use a shell with access to the repository. The local Docker build installs the application dependencies.

```sh
git clone https://github.com/parsahaqiqat/PostCairn.git
cd PostCairn
./postcairn up
```

With GitHub SSH access, use `git clone git@github.com:parsahaqiqat/PostCairn.git` for the first command.

Open [PostCairn](http://127.0.0.1:8088/) on the Docker host. The default setup uses `example.test` and delivers mail between configured local domains. The startup command builds the app, generates credentials, provisions the mail store, runs migrations and waits for readiness. Use [the configuration template](.env.example) to customize the setup before the first start.

### Sign in for the first time

Run the following on the Docker host in a private terminal to display this installation’s owner address, initial password and one-time enrollment code.

```sh
./postcairn owner
```

Enter the full owner address and password in the sign-in form. In the mailbox, select **Activate owner access** and enter the enrollment code. The **Administration** link appears after activation.

### Send a test message

1. Open **Administration → Mailboxes → Create mailbox** and select the default domain. Leave **Require password change at next sign-in** enabled to test enrollment.
2. Open PostCairn in a separate browser profile or private window. Sign in with the new mailbox address and complete the password change.
3. Open **Compose**, send a message to the owner address, and confirm it arrives in the owner’s inbox.
4. Open **Administration → Domains → DNS setup** to review the records and transport checks you would use for a public domain.

| Command | When to use it |
|---|---|
| `./postcairn setup` | Prepare public hostnames and HTTPS bindings for a fresh installation. |
| `./postcairn up` | Build or start the stack and wait for readiness. |
| `./postcairn owner` | Retrieve the initial installation owner details in a private terminal. |
| `./postcairn status` | Inspect container state and mail readiness. |
| `./postcairn logs api` | View recent API logs. Replace `api` with `worker` or another service as needed. |
| `./postcairn stop` | Stop the stack and preserve its volumes. |

## Use webmail

### Compose and appearance

In **Compose**, use **Direction** to choose Auto, LTR or RTL. **Align** controls the writing edge independently. Use **Font** to choose Alexandria, Arial, Tahoma, Georgia or Monospace for the message. Set your default in **Settings → Writing**. Drafts keep the per-message choices. The sent message includes a plain-text alternative and an HTML body with direction, alignment and a fallback font stack. The recipient's own mail client controls which fonts are available. The PostCairn reader defaults to plain text and loads the formatted view on demand.

Closing a changed draft offers to save, keep editing or discard the pending changes. An unconfirmed send can be retried with the same content in the open composer. PostCairn reuses the original submission key so the retry can recover the result. Check **Sent** before starting a separate copy.

Choose System, Light or Dark under **Settings → Appearance** in the mailbox, or use **Appearance** on sign-in and administration pages. The application loads Vazirmatn and Alexandria through Google Fonts and includes local fallback files. The formatted message view uses the active PostCairn colors and bundled Alexandria. The browser’s forced-colors mode supplies system high-contrast colors and focus indicators.

The build checks the bundled PostCairn theme, symbol, icon sprite, sign-in artwork and web app icons against the local manifest. Sign-in, device verification, the mailbox and administration share the theme. [Theme manifest](packages/ui/src/chartaab/metadata.json) · [Brand kit and guidelines](brand/guidelines/15-hand-off.md)

### Images, recipients and contacts

In a live mailbox, **Insert image** adds a PNG, JPEG, GIF or WebP to the email body. Each embedded image can be up to 4 MiB, with up to 12 MiB of embedded images per message. Use **Attach** for downloadable files up to 15 MiB each. A message accepts up to eight attachments and embedded images combined. **Show formatted text** displays images attached to the message and blocks remote image requests.

Open **Cc** and **Bcc** from the recipient row, then type an address or pick from **Contacts**. Each account has a personal list. Every signed-in account can read and use the shared directory. The owner and security administrators can edit it.

Use **Import CSV** with `Name` and `Email` columns to import up to 200 contacts per file. Duplicate addresses in the selected list are skipped. Set your signature under **Settings → Writing** or schedule a vacation responder under **Settings → Automatic reply**. Use **Conversation** in the reader to open related messages. Replies preserve the original message references. Forwarding keeps supported files within the current attachment limits and indicates when files were skipped.

### Finding and organizing mail

Start typing in **Search mail**, then select **This folder** or **All folders**. Use **Manage folder** to rename a custom folder or delete it once it is empty. Use **Mark as junk** or **Mark as not junk** to report a classification to the mail engine. Use **Undo** after a move to return the message to its previous folders. **Restore message** moves mail from Trash to Inbox. **Delete permanently** requires confirmation and only applies to messages in Trash.

Open **Settings → Mail filters** to move incoming mail to a custom folder or Archive when its sender address or subject contains specified text. PostCairn validates the filters before activation and applies the first match. The mail engine runs one active personal script, so turn off automatic replies or an externally managed active filter before enabling PostCairn filters. Disabling PostCairn filters preserves the rules for later use. [Stalwart user filters](https://stalw.art/docs/sieve/jmap/)

### Optional authenticator app

Open **Settings → Security → Set up authenticator**. Open your authenticator app from the setup page or enter the displayed key as a time-based account. Enter your current mailbox password and a six-digit code to finish. Future mailbox password sign-ins will ask for a code. Keep the setup key in a secure place if you need to restore it on another device. To turn this off, return to **Settings → Security** and confirm with your current mailbox password and a code.

After upgrading an existing installation, sign out and sign back in with your mailbox password before opening the authenticator settings. Connected SSO providers continue to apply their own authentication policies.

## Administration

Grant roles under **Administration → Mailboxes → Manage roles**. The installation owner can grant access. The app checks role scope when serving administration requests.

| Role | Scope and main responsibilities |
|---|---|
| Installation owner | Installation settings, delegation, domain creation, retention, SSO, sending credentials and operations. |
| Security administrator | Installation-wide mailbox security and selected mail operations, policies and audit controls. |
| Domain administrator | Eligible mailboxes, aliases, quotas, storage tasks, DNS, templates and policies for assigned domains. |
| Mail operator | SMTP queue inspection and eligible retry actions for assigned domains. |
| Compliance reviewer | Read access to the audit log. |

### Mailboxes and passwords

Open **Administration → Mailboxes** to see each account’s storage use and quota. Use **Edit quota** to set the limit in MiB. Clear the field to use Stalwart’s default.

Use **Edit aliases** to add alternate addresses in the mailbox's domain. The installation owner can grant and remove installation or domain roles through **Manage roles**. Removing a role signs out the affected user’s PostCairn sessions.

Use **Suspend access** to block sign-in and end the user's active PostCairn sessions. The confirmation shows the affected address and asks for a reason, which appears in **Administration → Audit log**. Use **Restore access** to allow sign-in again.

While creating a mailbox or resetting its password, enable **Require password change at next sign-in** to issue a temporary password. The password expires after 24 hours. PostCairn opens the password-change page before granting access to its mailbox and administration routes. After the user sets a new password, Stalwart revokes previous sign-in grants and the user signs in with the new password. The reset workflow also supports setting a permanent password.

### Storage rules and scheduled changes

Open **Administration → Storage rules** to schedule a mailbox quota change or deactivation. Choose a mailbox and time, enter an audit reason, and preview the action before confirming. Domain administrators can schedule changes for eligible mailboxes within their domains. A deactivated mailbox keeps its mail and can be reopened from **Mailboxes → Restore access**. The task list shows scheduled changes and their outcomes. Cancel a pending task there. PostCairn rechecks permissions and the target mailbox when a task runs. A quota task fails if the current limit differs from both its preview and its requested limit.

An installation owner can set how many days messages stay in **Trash and Junk**, or disable automatic cleanup. This affects every mailbox in the installation. The mail engine removes eligible messages and their attachments on its own schedule. Use `365` for a one-year period in these folders. Images and attachments inside saved mail follow the message’s retention period. JMAP does not support removing one part from a stored message in place. [Mail retention](https://stalw.art/docs/email/mailboxes/retention/)

When upgrading from an earlier build, run `./postcairn stop` before `./postcairn up` so the mail bootstrap can update management permissions and the webmail sign-in client while the mail store is offline. Pending tasks stay in the database and resume when the worker starts.

### Single sign-on

1. As the installation owner, open **Administration → Single sign-on → Add provider**. Choose a provider ID, then copy the **Redirect URI** shown in the form.
2. Register a web client at your identity provider and add that exact redirect URI. Use the provider's exact OIDC issuer, client ID, and client authentication method. Supply the client secret if the provider uses one. PostCairn uses Authorization Code with S256 PKCE and a signed ID token.
3. Enter the name to show on the button. You can upload a PNG up to 256 × 256 pixels and 64 KiB. Select **Show on sign-in page** and save. Repeat for each provider.

Use a tenant specific issuer for Microsoft Entra ID. Google, Okta, Keycloak, Authentik, and other services can be configured through their OIDC interfaces. A SAML-only identity provider needs a broker that exposes an OIDC interface. Public discovery, token, and signing-key endpoints require HTTPS. For a privately hosted provider, add its exact HTTPS origins to `POSTCAIRN_SSO_PRIVATE_ORIGINS` in `.env`, separated by commas, and restart the stack.

On first use, a user chooses the provider, then signs into an existing PostCairn mailbox once to link it. Later sign-ins use the linked identity. PostCairn binds the issuer's stable subject to that mailbox and does not provision accounts or grant roles from identity-provider claims. Users can disconnect a provider under **Settings → Connected sign-ins**. Keep native mailbox sign-in available for first use and recovery.

The edit form can change the button branding or rotate the write-only client secret. Disabling a provider hides its button and ends its PostCairn sessions. Removing it also removes its mailbox links. To offboard an individual, suspend their PostCairn mailbox as well as removing their identity-provider access. PostCairn sign-out ends its browser session. Manage the provider session through the provider.

### Domains and DNS

Before the first `up`, copy `.env.example` to `.env` and set `MAIL_DOMAIN` if you want a different primary domain. In an existing installation, select **Administration → Domains → Add domain** to add another domain. [Local configuration template](.env.example)

Open **DNS setup** for a domain to see progress through the address records, ownership verification, MX, SPF, DKIM, DMARC and reverse DNS. Select a record in the checklist to find its values and verification status. `POSTCAIRN_PUBLIC_IPV4` and `POSTCAIRN_PUBLIC_IPV6` populate the server address records. The loopback installation shows a planning view. A public deployment checks records for its configured hostnames.

Keep one SPF record per hostname. The suggested domain policy assumes the MX servers are the only senders. The separate SMTP hostname policy assumes its A and AAAA records contain the actual outbound IPs. If you use a relay or another sending service, merge its authorization into your existing policy and verify it against a received message. A custom SPF policy is marked **Review** so you can check its sending sources. Publish every DKIM selector listed by PostCairn. Keep chunks of a long key together in one TXT record. [Stalwart DNS records](https://stalw.art/docs/install/dns/)

### Public deployment

On a fresh Linux host, prepare an owned domain, stable public IP, reverse DNS and access to the required ports. Run `./postcairn setup` and enter the email domain and webmail and mail hostnames. The command creates `.env` with HTTPS URLs and public web bindings. Point both hostnames to the server and open ports 80 and 443 before running `./postcairn up`. Run `./postcairn owner` to get the first sign-in details, then open the DNS setup page in administration.

For manual configuration, copy [`.env.example`](.env.example) to `.env`, set `POSTCAIRN_MODE=production` and fill in the values below. The setup command is for fresh installations and does not overwrite an existing `.env` or reconfigure existing data.

| Setting | Value to configure |
|---|---|
| `MAIL_DOMAIN` | Primary domain for mailbox addresses. |
| `MAIL_HOST` | Public mail hostname for the mail listeners and MX target. |
| `PUBLIC_SITE` | HTTPS origin for the browser mailbox and administration. |
| `MAIL_HTTP_SITE` | HTTPS origin for sign-in on `MAIL_HOST`, distinct from `PUBLIC_SITE`. |
| `EDGE_PUBLIC_HTTP_PUBLISH`, `EDGE_HTTPS_PUBLISH` | Public Caddy HTTP and HTTPS bindings, typically `0.0.0.0:80` and `0.0.0.0:443`. |
| `POSTCAIRN_PUBLIC_IPV4`, `POSTCAIRN_PUBLIC_IPV6` | Public addresses used in the DNS plan. |

Publish the address records for both hostnames before certificate issuance. Keep the original hostnames and secrets with the existing volumes. A hostname or primary-domain change on an existing installation needs a migration.

Use the DNS setup page to verify the ownership challenge, MX, SPF, DKIM, DMARC and PTR. Before enabling public mail ports and outbound SMTP, configure Stalwart's mail certificates and validate them independently of Caddy's web certificates. Preserve the connecting client's IP address in the public SMTP path so Stalwart can apply sender authentication and connection limits correctly. Enable outbound mail networking with `POSTCAIRN_ISOLATE_MAIL_NETWORK=false` when the host can reach external SMTP. The raw Stalwart JMAP endpoint is available on the internal mail network.

Once the mail listeners are configured, set `SMTP_25_PUBLISH=0.0.0.0:25` for public inbound mail over IPv4. If users need native mail clients, publish `SMTPS_465_PUBLISH=0.0.0.0:465` and `IMAPS_993_PUBLISH=0.0.0.0:993` for authenticated submission and IMAP.

Under **Mail transport**, refresh the installation's HTTPS, SMTP STARTTLS, SMTPS and IMAPS probes after changing listeners or certificates. These probes check the configured names and certificate trust from the installation. Verify public port reachability from an external network. A production mail host needs a stable outbound IP with matching forward DNS and PTR, a permitted outbound route on TCP 25, and aligned SPF or DKIM for the visible From domain.

Start DMARC with `p=none` and add a `rua` address you monitor for aggregate reports. Review legitimate sending sources before tightening enforcement. Send a small test to inboxes you own and check the original message headers for SPF, DKIM and DMARC passes, SMTP TLS, and the actual outbound IP. Monitor bounces and spam complaints. Bulk marketing and subscribed mail have additional provider requirements for one-click unsubscribe and complaint rates. Receiving providers decide inbox placement. [Gmail sender requirements](https://support.google.com/a/answer/81126), [Yahoo sender requirements](https://senders.yahooinc.com/best-practices/)

The verified workflow uses loopback. Public certificate issuance and renewal, Internet mail flow and backup restoration are pending release checks. [Architecture and release gates](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md#18-acceptance-criteria-and-adversarial-test-matrix)

## Mail storage and encryption

New Compose installations store mail blobs in a private MinIO bucket using a dedicated Stalwart account. The bucket is reachable only on the internal object storage network. Stalwart applies AES-256-GCM before uploading message bodies, embedded images and attachments. PostgreSQL stores encrypted contact entries, OAuth tokens and queued submission payloads. The corresponding credentials and keys live in the runtime secrets volume.

For an installation from before encrypted storage was added, run `./postcairn stop` before upgrading with `./postcairn up`. Bootstrap enables encryption in the existing blob backend and schedules Stalwart to encrypt previously stored, committed user blobs. Moving an existing store to MinIO requires an offline migration, a verified backup and a test restore before switching the live datastore. Back up the original runtime secrets separately from the bucket. [Stalwart storage migration](https://stalw.art/docs/storage/migration/)

Use encrypted host volumes for the databases, indexes, logs and backups. A public deployment also needs trusted HTTPS and mail TLS. External SMTP uses transport encryption where supported. End-to-end message encryption requires clients configured with S/MIME or OpenPGP keys.

## Mailbox MCP server

PostCairn includes a Dockerized [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server at `/mcp` so compatible AI clients can work with a user's mailbox. The server runs in the API container and uses OAuth authorization with PKCE. Each person signs in with their PostCairn account and approves a separate connection for each client.

Users choose the mailbox capabilities to grant, from reading folders and searching mail to managing drafts, contacts, preferences and rules. Permissions start unchecked, can be changed or revoked in **Settings → AI connections**, and do not include administration or Mail API credentials. Sending a message or permanently deleting one from Trash creates a pending request; the user reviews and approves it in PostCairn before the operation proceeds.

The integration is enabled by default and can be disabled for the whole installation with `POSTCAIRN_MCP_ENABLED=false` in `.env`. Local clients can connect to `http://127.0.0.1:8088/mcp`; remote clients need a public webmail hostname with trusted HTTPS. See the [MCP connection guide](docs/mcp.md) for client setup, permissions, approval steps, model instructions and troubleshooting.

## Mail API and sending policies

Use the Mail API for notifications and other transactional messages. In **Administration → API keys**, issue a sending credential for the installation’s notification identity. Set its per-minute and daily limits, expiry, and optional source networks and recipient domains. The secret is displayed once. Store it in your application’s secret store, then use it for bearer authentication. Rotate or revoke it from the same page.

| Endpoint | Use |
|---|---|
| `POST /api/v1/messages` | Submit a message with an `Idempotency-Key` and store the returned job ID. |
| `GET /api/v1/messages/{id}` | Look up a job submitted by this credential. |
| `POST /api/v1/messages/{id}/cancel` | Cancel a job while it is still awaiting processing. |
| `GET /api/v1/me/key`, `GET /api/v1/limits` | Check the assigned sender, expiry and quota usage. |

Use the sender shown when you issue the credential. Reuse the same idempotency value and payload when retrying a timed-out submission. A new message needs a new idempotency value. The schema includes request fields, limits and errors. [Local OpenAPI schema](http://127.0.0.1:8088/api/v1/openapi.json)

The Mail API accepts plain text and optional HTML. The server keeps allowlisted formatting and HTTPS links and strips active content and remote images before handing the message to the mail engine. **Submitted** records the handoff to Stalwart. Use **Administration → SMTP delivery queue** to inspect deferred deliveries and per-recipient responses, and retry or cancel eligible entries. Final delivery depends on the receiving server.

**Administration → Sending policies** sets recipient-count limits and blocked recipient domains for webmail and the Mail API. Installation rules apply alongside domain rules. Preview a revision with test recipients, then save it with a reason. Revision history lets you load earlier values and restore them in a new revision. Native SMTP policy is configured separately in Stalwart.

Under **Administration → Message templates**, an installation owner or security administrator can publish templates for the whole installation. Domain administrators can manage templates within their assigned domains. Users can insert available templates from **Compose → Templates**. A template can supply a subject, message, direction, alignment and font.

## Operations and logs

Use `./postcairn logs api`, `./postcairn logs worker` or `./postcairn logs --follow` from the Docker host. API responses return an `X-Request-ID` you can use to find the matching structured request log. Worker events include submission job identifiers and outcomes. API and worker logs are designed to exclude mail content, request headers, query values and credentials. Use the administration audit view for privileged changes and the mail queue for SMTP delivery details.

The Compose application, edge and mail services use the local Docker logging driver with rotation. Configure `POSTCAIRN_LOG_MAX_SIZE` and `POSTCAIRN_LOG_MAX_FILES` in `.env`. Set `POSTCAIRN_LOG_LEVEL=warn` to suppress informational app events. Restrict Docker access and include log retention in your deployment policy.

Plan backups around the Compose volumes `postgres_data`, `stalwart_etc`, `stalwart_data`, `minio_data`, `runtime_secrets`, `caddy_data` and `caddy_config`, along with your private deployment configuration. Keep the original runtime secrets in encrypted backups with separately controlled access. Stop the stack for a coordinated offline snapshot, or follow supported database and mail backup procedures. Verify restoration in an isolated deployment before upgrading the live stack. `./postcairn stop` preserves volumes. `docker compose down --volumes` deletes them. [Backup and recovery requirements](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md#152-backups)

Keep `.env`, certificate keys and credentials out of Git and Docker build contexts. Runtime secrets are generated on the host. Store sending credentials in an application secret store. If a secret is shared or committed, revoke and replace it at the issuer.

### Troubleshooting

| Symptom | What to check |
|---|---|
| Startup fails | Confirm Docker is running, then run `docker compose ps -a` and `docker compose logs init-secrets object-store-init mail-bootstrap db-migrate`. |
| The default web port is in use | Copy `.env.example` to `.env` before first start. Change the port in `PUBLIC_SITE`, `MAIL_HTTP_SITE`, `EDGE_HTTP_PUBLISH` and `EDGE_LOCAL_PORT` together. |
| Sign-in expired or a demo password fails | Open the address printed by `./postcairn up`, allow cookies and select **Start a new sign-in** if prompted. Use the full mailbox address and credentials from this installation. Its initial owner details are available through `./postcairn owner`. |
| The browser reaches webmail, but public mail is deferred | Check DNS and the mail TLS probes under **Administration → Domains → DNS setup**. Review the recipient’s last SMTP response in the delivery queue. |

## Development and verification

Use Node.js 24 and Docker for development. Install the pinned pnpm version and build the browser app from the repository root.

```sh
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm build
```

`pnpm build` writes the browser bundle to `apps/web/dist/`. Use `./postcairn up` for the API and mail services, or `pnpm dev` for the sample mailbox preview.

`pnpm verify` runs type checks, builds the web app, checks the bundle for embedded credentials, and runs browser workflows in both light and dark mode. It brings up a disposable Compose project on temporary loopback ports to test owner enrollment, DNS and SMTP diagnostics, mailbox suspension and restoration, aliases and role scoping, bilingual composing, draft and send retries, folder management, search, attachment forwarding, incoming filters, queue operations, the Mail API, sending policies, SMTP-to-inbox delivery, anonymous relay rejection, MinIO encryption, request-log redaction and restart persistence. It removes the test installation at the end. Run `pnpm test:live` for the live suite, or `pnpm dev` to open the sample mailbox without Docker.

GitHub Actions runs verification on Linux and scans Git history for secrets with Gitleaks. To repeat the history scan locally with Gitleaks installed, run `gitleaks git --redact=100 --log-opts=--all .`.

The suite uses Playwright Chromium or an installed Google Chrome. It installs Playwright Chromium when a browser is needed. Some Linux systems need Chromium's system dependencies installed first. [Playwright browser setup](https://playwright.dev/docs/browsers#install-system-dependencies)

| Location | Contents |
|---|---|
| [`apps/web`](apps/web) | React webmail, sign-in and administration, built with Vite. |
| [`apps/api`](apps/api) | NestJS and Fastify routes, background jobs and PostgreSQL migrations. The backend uses JMAP to talk to Stalwart. |
| [`infra`](infra) and [`compose.yaml`](compose.yaml) | Container setup, Caddy and HAProxy, secret initialization and the private object store. |
| [`brand`](brand) and [`packages/ui`](packages/ui) | Chartaab design assets and the bundled token stylesheet. |
| [`tests`](tests) | Browser tests, DNS tests and a disposable Compose verification harness. |

## Release status

Local verification covers setup, browser workflows in both themes and a restart with preserved data. Before a stable public release, the project still needs Internet mail and certificate renewal checks on an owned domain, a backup restore drill, and native Linux validation on `amd64` and `arm64`.

Planned features include distribution groups, richer compose formatting, API attachments, service templates, generated SDKs, webhooks, and additional admin controls for MFA and failed jobs. [Implementation status and release criteria](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md#implementation-status)

## License and notices

PostCairn is licensed under the GNU Affero General Public License, version 3 or any later version. Bundled fonts and upstream software retain their respective licenses. [License text](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
