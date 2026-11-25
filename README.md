# PostCairn

PostCairn is a self-hosted webmail and mail operations project. Stalwart manages mail storage, routing and mailbox credentials. The web app uses Chartaab design tokens and Alexandria for Persian and English.

## Features

- Persian and English composition with independent text direction, alignment, font selection, drafts, attachments, inline images, Cc and Bcc.
- Search, folders, conversations, spam reporting, message actions, personal and shared contacts, signatures, templates and incoming mail filters.
- Domain and mailbox administration, storage quotas, aliases, delegated roles, temporary passwords, DNS guidance and delivery queue management.
- Multiple OpenID Connect sign-in providers with configurable button names and logos.
- Mail API keys, sending policies, structured logs, encrypted message storage in MinIO and encrypted application data.
- Chartaab design tokens, Alexandria typography, responsive layouts and light and dark themes.

Public deployment verification and the features listed under [Architecture items still open](#architecture-items-still-open) remain outstanding. The default installation is intended for local evaluation.

## Download

Clone the repository with HTTPS or SSH, then enter its directory.

```sh
git clone https://github.com/Parsahaqiqat/PostCairn.git
cd PostCairn
```

With SSH, use `git clone git@github.com:Parsahaqiqat/PostCairn.git` instead. Access requires permission to the repository.

## Run locally

Install Docker with the Compose plugin and start the Docker engine. Git and Docker are enough for the standard installation. Run this from the project root.

```sh
./postcairn up
```

Open [PostCairn](http://127.0.0.1:8088/). The default installation uses the `example.test` domain, loopback port bindings and delivery to configured local domains. Docker builds the app, provisions secrets, creates the mail store and runs migrations. The command waits for the mail and database readiness checks, including a greeting through the SMTP proxy.

For first sign-in, run the following on the Docker host in a private terminal. It displays the owner address, initial password and one-time enrollment code.

```sh
./postcairn owner
```

Sign in and select **Owner setup**. Enter the enrollment code to activate **Administration**. Use `./postcairn status` to check the containers and `./postcairn stop` to stop them while keeping the data. `docker compose up --build -d` is also supported. On startup failure, use `docker compose ps -a` and `docker compose logs init-secrets mail-bootstrap db-migrate` to find which setup step needs attention.

To check a new installation, open **Administration → Mailboxes** and create a test mailbox on the default domain. Sign in to it in a separate browser session, complete the temporary password change, and send a message to the owner. Confirm the message appears in the owner's inbox and open **Administration → Domains → DNS setup** to see the records for a public deployment. If a default port is in use, copy `.env.example` to `.env` and adjust the affected bindings. For the web port, update both site URLs, `EDGE_HTTP_PUBLISH` and `EDGE_LOCAL_PORT` together.

For a personal or evaluation installation, start with the loopback defaults and set your mailbox name, signature, default message font and appearance in the UI. For a team, add owned domains, delegate mailbox administration, configure quotas and sending policies, and publish approved templates and shared contacts. The [.env template](.env.example) lists host-level settings for both setups.

## Mailboxes and passwords

Open **Administration → Mailboxes** to see each account’s storage use and quota. Use **Edit quota** to set the limit in MiB. Clear the field to use Stalwart’s default.

Use **Edit aliases** to add alternate addresses in the mailbox's domain. The installation owner can grant and remove installation or domain roles through **Manage roles**. Removing a role signs out the affected user’s PostCairn sessions.

Use **Suspend access** to block sign-in and end the user's active PostCairn sessions. The confirmation shows the affected address and asks for a reason, which appears in **Administration → Audit log**. Use **Restore access** to allow sign-in again.

While creating a mailbox or resetting its password, enable **Require password change at next sign-in** to issue a temporary password. The password expires after 24 hours. PostCairn opens the password-change page before granting access to its mailbox and administration routes. After the user sets a new password, Stalwart revokes previous sign-in grants and the user signs in with the new password. The reset workflow also supports setting a permanent password.

### Storage rules and scheduled changes

Open **Administration → Storage rules** to schedule a mailbox quota change or deactivation. Choose a mailbox and time, enter an audit reason, and preview the action before confirming. Domain administrators can schedule changes for eligible mailboxes within their domains. A deactivated mailbox keeps its mail and can be reopened from **Mailboxes → Restore access**. The task list shows scheduled changes and their outcomes. Cancel a pending task there. PostCairn rechecks permissions and the target mailbox when a task runs. A quota task fails if the current limit differs from both its preview and its requested limit.

An installation owner can set how many days messages stay in **Trash and Junk**, or disable automatic cleanup. This affects every mailbox in the installation. The mail engine removes eligible messages and their attachments on its own schedule. Use `365` for a one-year period in these folders. Images and attachments inside saved mail follow the message’s retention period. JMAP does not support removing one part from a stored message in place. [Mail retention](https://stalw.art/docs/email/mailboxes/retention/)

When upgrading from an earlier build, run `./postcairn stop` before `./postcairn up` so the mail bootstrap can update the management permissions while the mail store is offline. Pending tasks stay in the database and resume when the worker starts.

## Single sign-on

1. As the installation owner, open **Administration → Single sign-on → Add provider**. Choose a provider ID, then copy the **Redirect URI** shown in the form.
2. Register a web client at your identity provider and add that exact redirect URI. Use the provider's exact OIDC issuer, client ID, and client authentication method. Supply the client secret if the provider uses one. PostCairn uses Authorization Code with S256 PKCE and a signed ID token.
3. Enter the name to show on the button. You can upload a PNG up to 256 × 256 pixels and 64 KiB. Select **Show on sign-in page** and save. Repeat for each provider.

Use a tenant specific issuer for Microsoft Entra ID. Google, Okta, Keycloak, Authentik, and other services can be configured through their OIDC interfaces. A SAML-only identity provider needs a broker that exposes an OIDC interface. Public discovery, token, and signing-key endpoints require HTTPS. For a privately hosted provider, add its exact HTTPS origins to `POSTCAIRN_SSO_PRIVATE_ORIGINS` in `.env`, separated by commas, and restart the stack.

On first use, a user chooses the provider, then signs into an existing PostCairn mailbox once to link it. Later sign-ins use the linked identity. PostCairn binds the issuer's stable subject to that mailbox and does not provision accounts or grant roles from identity-provider claims. Users can disconnect a provider under **Appearance → Connected sign-ins**. Keep native mailbox sign-in available for first use and recovery.

The edit form can change the button branding or rotate the write-only client secret. Disabling a provider hides its button and ends its PostCairn sessions. Removing it also removes its mailbox links. To offboard an individual, suspend their PostCairn mailbox as well as removing their identity-provider access. PostCairn sign-out ends its browser session. Manage the provider session through the provider.

## Domains and DNS

Before the first `up`, copy `.env.example` to `.env` and set `MAIL_DOMAIN` if you want a different primary domain. In an existing installation, select **Administration → Domains → Add domain** to add another domain. [Local configuration template](.env.example)

Open **DNS setup** for a domain for a step-by-step guide to address records, ownership verification, MX, SPF, DKIM, DMARC and reverse DNS. `POSTCAIRN_PUBLIC_IPV4` and `POSTCAIRN_PUBLIC_IPV6` populate the server address records. The loopback installation shows a planning view. A public deployment checks records for its configured hostnames.

Keep one SPF record per hostname. The suggested domain policy assumes the MX servers are the only senders. The separate SMTP hostname policy assumes its A and AAAA records contain the actual outbound IPs. If you use a relay or another sending service, merge its authorization into your existing policy and verify it against a received message. A custom SPF policy is marked **Review** so you can check its sending sources. Publish every DKIM selector listed by PostCairn. Keep chunks of a long key together in one TXT record. [Stalwart DNS records](https://stalw.art/docs/install/dns/)

### Public deployment

On a fresh production installation, set `POSTCAIRN_MODE=production` and choose an owned `MAIL_DOMAIN`, `MAIL_HOST` and two distinct HTTPS origins in `.env`. `MAIL_HTTP_SITE` must use `MAIL_HOST`. Set `EDGE_PUBLIC_HTTP_PUBLISH=0.0.0.0:80` and `EDGE_HTTPS_PUBLISH=0.0.0.0:443` for Caddy's public HTTPS setup. Publish the DNS address records for both names before certificate issuance.

Use the DNS setup page to verify the ownership challenge, MX, SPF, DKIM, DMARC and PTR. Before enabling public mail ports and outbound SMTP, configure Stalwart's mail certificates and validate them independently of Caddy's web certificates. Preserve the connecting client's IP address in the public SMTP path so Stalwart can apply sender authentication and connection limits correctly. Enable outbound mail networking with `POSTCAIRN_ISOLATE_MAIL_NETWORK=false` when the host can reach external SMTP. The raw Stalwart JMAP endpoint is available on the internal mail network.

Under **Mail transport**, refresh the installation's HTTPS, SMTP STARTTLS, SMTPS and IMAPS probes after changing listeners or certificates. These probes check the configured names and certificate trust from the installation. Verify public port reachability from an external network. A production mail host needs a stable outbound IP with matching forward DNS and PTR, a permitted outbound route on TCP 25, and aligned SPF or DKIM for the visible From domain.

Start DMARC with `p=none` and add a `rua` address you monitor for aggregate reports. Review legitimate sending sources before tightening enforcement. Send a small test to inboxes you own and check the original message headers for SPF, DKIM and DMARC passes, SMTP TLS, and the actual outbound IP. Monitor bounces and spam complaints. Bulk marketing and subscribed mail have additional provider requirements for one-click unsubscribe and complaint rates. Receiving providers decide inbox placement. [Gmail sender requirements](https://support.google.com/a/answer/81126), [Yahoo sender requirements](https://senders.yahooinc.com/best-practices/)

The verified workflow uses loopback. Public certificate issuance and renewal, Internet mail flow and backup restoration are pending release checks. [Architecture and release gates](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md)

## Compose and appearance

In **Compose**, use **Direction** to choose Auto, LTR or RTL. **Align** controls the writing edge independently. Use **Font** to choose Alexandria, Arial, Tahoma, Georgia or Monospace for the message. Set your default in **Appearance → Writing preferences**. Drafts keep the per-message choices. The sent message includes a plain-text alternative and an HTML body with direction, alignment and a fallback font stack. The recipient's own mail client controls which fonts are available. The PostCairn reader defaults to plain text and loads the formatted view on demand.

Closing a changed draft offers to save, keep editing or discard the pending changes. An unconfirmed send can be retried with the same content in the open composer. PostCairn reuses the original submission key so the retry can recover the result. Check **Sent** before starting a separate copy.

Use **Appearance** to choose System, Light or Dark on sign-in, in the mailbox, and in Administration. Formatted mail uses the active Chartaab colors and reads the bundled Alexandria font. The surrounding application requests the Latin and Arabic subsets from Google Fonts and can fall back to the bundled font. The current Specimen export supplies light and dark palettes. The browser’s forced-colors mode supplies system high-contrast colors and focus indicators.

The Compose build uses the authenticated Chartaab snapshot from Specimen. To update the tokens, edit them in Specimen, then run the following with Node.js 24, pnpm and the dependencies installed. Enter the read-only key at the hidden prompt.

```sh
printf 'Specimen key: '
read -rs SPECIMEN_API_KEY
printf '\n'
export SPECIMEN_API_KEY
pnpm design:sync --snapshot
pnpm design:sync --check
unset SPECIMEN_API_KEY
./postcairn up
```

The sync records the brand and export revisions, ETags and SHA-256 hashes. It uses `If-None-Match` for verified cached responses. The API key stays in the sync process environment. Builds use the snapshot and run without a Specimen credential. [Bundled Chartaab provenance](packages/ui/src/chartaab/metadata.json)

PostCairn uses the official Chartaab symbol, favicon and icon sprite from Specimen. The build checks each asset against its published hash. The sign-in and device verification pages share these assets with the inbox and administration. [Asset provenance](packages/specimen/brands/chartaab-assets.json)

## Images, recipients and contacts

In a live mailbox, **Insert image** adds a PNG, JPEG, GIF or WebP to the email body. The composer accepts up to 4 MiB per embedded image and 12 MiB of embedded images per message. Use **Attach** for a downloadable file. **Show formatted text** displays embedded images in received mail. The formatted view accepts inline images from authenticated message parts and blocks remote image requests.

Open **Cc** and **Bcc** from the recipient row, then type an address or pick from **Contacts**. Each account has a personal list. Every signed-in account can read and use the shared directory. The owner and security administrators can edit it.

Use **Import CSV** with `Name` and `Email` columns to import up to 200 contacts per file. Duplicate addresses in the selected list are skipped. Set a personal signature or a scheduled automatic reply under **Appearance**. Use **Conversation** in the reader to open related messages. Replies preserve the original message references. Forwarding keeps supported files within the current attachment limits and indicates when files were skipped.

## Finding and organizing mail

Start typing in **Search mail**, then select **This folder** or **All folders**. Use **Manage folder** to rename a custom folder or delete it once it is empty. Use **Mark as junk** or **Mark as not junk** to report a classification to the mail engine. **Restore message** moves mail from Trash to Inbox. **Delete permanently** requires confirmation and only applies to messages in Trash.

Open **Appearance → Mail filters** to move incoming mail to a custom folder or Archive when its sender address or subject contains specified text. PostCairn validates the filters before activation and applies the first match. The mail engine runs one active personal script, so turn off automatic replies or an externally managed active filter before enabling PostCairn filters. Disabling PostCairn filters preserves the rules for later use. [Stalwart user filters](https://stalw.art/docs/sieve/jmap/)

## Mail storage and encryption

New Compose installations store mail blobs in a private MinIO bucket using a dedicated Stalwart account. The bucket is reachable only on the internal object storage network. Stalwart applies AES-256-GCM before uploading message bodies, embedded images and attachments. PostgreSQL stores encrypted contact entries, OAuth tokens and queued submission payloads. The corresponding credentials and keys live in the runtime secrets volume.

For an installation from before encrypted storage was added, run `./postcairn stop` before upgrading with `./postcairn up`. Bootstrap enables encryption in the existing blob backend and schedules Stalwart to encrypt previously stored, committed user blobs. Moving an existing store to MinIO requires an offline migration, a verified backup and a test restore before switching the live datastore. Back up the original runtime secrets separately from the bucket. [Stalwart storage migration](https://stalw.art/docs/storage/migration/)

Use encrypted host volumes for the databases, indexes, logs and backups. A public deployment also needs trusted HTTPS and mail TLS. External SMTP uses transport encryption where supported. End-to-end message encryption requires clients configured with S/MIME or OpenPGP keys.

## Mail API and sending policies

Open **Administration → API keys** to issue, rotate or revoke a sending key. A key belongs to the installation’s notification identity. Optional approved networks accept IPv4, IPv6 and CIDR ranges. Optional recipient domains match exact domains across To, Cc and Bcc. Rotation invalidates the old secret while keeping the key's quotas and job history. The current secret is displayed once. The [OpenAPI endpoint](http://127.0.0.1:8088/api/v1/openapi.json) describes the local installation’s public message and key endpoints.

The Mail API accepts plain text and optional HTML. The server keeps allowlisted formatting and HTTPS links and strips active content and remote images before handing the message to the mail engine. A submitted status means the mail engine accepted the job. Final delivery depends on the recipient’s server.

**Administration → Sending policies** sets recipient-count limits and blocked recipient domains for webmail and the Mail API. Installation rules apply alongside domain rules. Preview a revision with test recipients, then save it with a reason. Revision history lets you load earlier values and restore them in a new revision. Native SMTP policy is configured separately in Stalwart.

Under **Administration → Message templates**, an installation owner or security administrator can publish templates for the whole installation. Domain administrators can manage templates within their assigned domains. Users can insert available templates from **Compose → Templates**. A template can supply a subject, message, direction, alignment and font.

## Operations and logs

Use `./postcairn logs api`, `./postcairn logs worker` or `./postcairn logs --follow` from the Docker host. API responses return an `X-Request-ID` you can use to find the matching structured request log. Worker events include submission job identifiers and outcomes. API and worker logs are designed to exclude mail content, request headers, query values and credentials. Use the administration audit view for privileged changes and the mail queue for SMTP delivery details.

The Compose application, edge and mail services use the local Docker logging driver with rotation. Configure `POSTCAIRN_LOG_MAX_SIZE` and `POSTCAIRN_LOG_MAX_FILES` in `.env`. Set `POSTCAIRN_LOG_LEVEL=warn` to suppress informational app events. Restrict Docker access and include log retention in your deployment policy.

Plan backups around the Compose volumes `postgres_data`, `stalwart_etc`, `stalwart_data`, `minio_data`, `runtime_secrets`, `caddy_data` and `caddy_config`, along with your private deployment configuration. Keep the original runtime secrets in encrypted backups with separately controlled access. Stop the stack for a coordinated offline snapshot, or follow supported database and mail backup procedures. Verify restoration in an isolated deployment before upgrading the live stack. `./postcairn stop` preserves volumes. `docker compose down --volumes` deletes them. [Backup and recovery requirements](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md#152-backups)

Keep `.env`, certificate keys and credentials out of Git and Docker build contexts. Runtime secrets are generated on the host. Store issued sending keys in an application secret store and supply a read-only Specimen token only when refreshing the design snapshot. If a secret is shared or committed, revoke and replace it at the issuer.

## Development and verification

With Node.js 24, pnpm and Docker available, install the dependencies and run the full verification suite.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

`pnpm verify` runs type checks, builds the web app, scans the bundle for embedded API keys, and runs browser workflows in both light and dark mode. It brings up a disposable Compose project on temporary loopback ports to test owner enrollment, DNS and SMTP diagnostics, mailbox suspension and restoration, aliases and role scoping, bilingual composing, draft and send retries, folder management, search, attachment forwarding, incoming filters, queue operations, the Mail API, sending policies, SMTP-to-inbox delivery, anonymous relay rejection, MinIO encryption, request-log redaction and restart persistence. It removes the test installation at the end. Run `pnpm test:live` for the live suite, or `pnpm dev` to open the sample mailbox without Docker.

GitHub Actions runs verification on Linux and scans Git history with Gitleaks, including rules for Specimen and PostCairn API keys. To repeat the history scan locally with Gitleaks installed, run `gitleaks git --redact=100 --log-opts=--all .`.

The suite uses Playwright Chromium or an installed Google Chrome. It installs Playwright Chromium when a browser is needed. Some Linux systems need Chromium's system dependencies installed first. [Playwright browser setup](https://playwright.dev/docs/browsers#install-system-dependencies)

## Architecture items still open

Prioritize a backup and restore drill, public mail and certificate renewal on an owned domain, and stronger admin controls for MFA and failed submission jobs. The release contract also calls for distribution groups, broader mail policy controls, selection-level rich-text formatting, API attachments, approved HTML templates for service identities, generated SDKs and optional webhooks. Native Linux images still need release validation on both supported architectures. [Implementation status and release criteria](PostCairn_Webmail_Architecture_and_Implementation_v1.1.md#implementation-status)
