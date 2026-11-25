# PostCairn

**An open-source, self-hosted webmail and mail-automation platform for teams and enterprises**

> **Document:** Product requirements, technical architecture, infrastructure, design system, API, security and deployment specification  
> **Status:** Complete implementation specification and release acceptance contract — not an existing, tested release  
> **Version:** 1.1 — one-command Compose installation and operations console  
> **Prepared:** 23 November 2026  
> **Working project name:** **PostCairn** (`postcairn`)  
> **Tagline:** *Your mail. Your infrastructure. Your rules.*

---

## Implementation status

Use the [README](README.md#run-locally) to install the current checkout. The version 1.1 sections below define the target architecture and release contract.

| Area | Current implementation | Next verification or improvement |
|---|---|---|
| Installation | Compose provisions secrets, database migrations, Stalwart, MinIO and the web service. The verification suite exercises clean loopback setup, owner enrollment and restart with preserved data. | Run native Linux release checks on `amd64` and `arm64`, and rehearse a complete restore before a release. |
| Administration | Domain and DNS setup, mailboxes, aliases, quotas, scoped delegation, password resets, suspension, audit, SMTP queue controls and a separate API submission view. | Add server-side mailbox search and pagination. The current directory reads up to 200 upstream accounts before role filtering. Add admin MFA posture and safe failed-submission recovery. Verify suspension across native mail clients. |
| Webmail and design | Bilingual direction, alignment and font controls, incoming mail, drafts, folders, filters, contacts, and inline images. Builds verify the bundled Specimen Chartaab stylesheet and brand asset hashes. Browser checks cover light and dark appearance. | Add selection-level rich-text formatting and distribution groups. |
| Delivery | Local inbound SMTP and anonymous relay rejection have automated checks. The admin DNS guide and transport probes expose required records and TLS checks. | Verify external delivery, SPF/DKIM/DMARC alignment and certificate renewal on an owned deployment. |
| Security and recovery | Runtime generated secrets, an encrypted private mail blob store, selected encrypted database fields, redacted application logs and repository credential scanning. | Automate encrypted off-host backups and verify recovery of data and encryption material together. |

Confirm the project license before public distribution. Complete the release checks in [§18](#18-acceptance-criteria-and-adversarial-test-matrix) before publishing a stable release.

---

## 0. Important decisions and boundaries

1. **Do not write a mail-transfer agent from scratch.** Use **Stalwart Community** for SMTP, IMAP, JMAP, mailbox storage, mail routing, spam filtering and DKIM. Build PostCairn's own webmail, management experience and developer-facing API on top.
2. **One-command Docker Compose deployment is a P0 release requirement.** After a user configures optional public-domain parameters, the sole installation/start command is **`docker compose up --build -d`** from the repository root. All secret generation, database creation, schema migrations, Stalwart first-run setup, service identity provisioning, and application startup run automatically as idempotent Compose dependencies. With no `.env`, the system boots in a **loopback-bound, local-only evaluation mode**. Real Internet email necessarily requires DNS, reachable SMTP ports, public hostnames and certificate validation, which Compose cannot supply for an external domain. This is a **single-node** system, not HA.
3. **Single organization with multiple domains** is the supported open-source baseline. Do not claim arbitrary mutually isolated tenant hosting without testing the selected Stalwart edition and isolation guarantees. Offer separate deployments for organizations requiring strict isolation; add true multi-tenancy only when the upstream capabilities and security model are validated.
4. **API key sending is a first-class feature:** an admin can create a key belonging to a *service identity*, with constrained sender addresses, scopes, quotas and a revocation switch. A developer calls an HTTPS REST API; the key never grants arbitrary access to other users' mailboxes.
5. **Separate human sessions, application API keys, mail-engine service credentials and the Specimen design-system credential.** These are four distinct trust domains. Never reuse one secret for another purpose.
6. **Encryption is specific:** TLS for transport, disk/backup encryption for data at rest, and *optional* user-managed S/MIME/OpenPGP for message confidentiality. Ordinary SMTP email is **not inherently end-to-end encrypted**.
7. **Public source code contains no real tokens.** The Specimen API key provided by the project owner has already been exposed in a conversation and should be **rotated**. Its literal value is deliberately not inserted into this public-repository-ready file. The precise environment-variable interface and authenticated download of real design tokens are included below.
8. **The bundled design tokens come from an authenticated Chartaab export.** The sync workflow validates Specimen's exports and records SHA-256 hashes, revisions and supported appearance modes. [Chartaab provenance](packages/ui/src/chartaab/metadata.json)
9. **Mail operations and observability are first-class:** the admin console shows both the application job queue and Stalwart SMTP delivery queue, including per-recipient diagnostics, failed attempts, rescheduling, controlled retry, cancellation, queue pause/resume and audit trails. **Deliverability is not guaranteed by software installation.** Public IP reputation, outbound port 25, correct reverse DNS, DNS authentication and recipients' policies all matter.
10. **Design target:** straightforward to install and operate, strong defaults, and documented extension points—without claiming that Docker Compose alone makes an email server secure.

### Name and positioning

**PostCairn** evokes a reliable marker or waypoint for communication. CLI name: `postcairn`; Docker project name: `postcairn`; API examples use `api.postcairn.example` only as a documentation placeholder. A preliminary web search did not reveal an obvious prominent software product with this exact name, **but trademark, domain and GitHub namespace clearance still need to be done before launch**.

**Audience:** SMB IT administrators, software teams, organizations seeking data sovereignty, and developers needing auditable programmatic email sending.

**Not in scope for v1:** mass-marketing campaigns, inbox AI reading, cross-enterprise SaaS hosting, generic catch-all HTTP relaying, E2EE by default, or replacing enterprise eDiscovery and legal-hold systems without a separate compliance design.

---

## 1. Product experience and functional requirements

### 1.1 User-facing webmail

| Capability | v1 priority | Detailed behavior |
|---|---|---|
| Sign in/out | P0 | OAuth 2.0 Authorization Code + PKCE via Stalwart; secure server-side session; no mailbox passwords held by the browser |
| Mail folders | P0 | Inbox, sent, drafts, spam, trash, custom folders; counters and unread state |
| Message list | P0 | Pagination/virtualized rows, threaded conversations where supported, flags, labels/folders, sorting |
| Read message | P0 | Plain text by default where possible; sanitized HTML; safe attachment previews and downloads |
| Compose/send | P0 | To/Cc/Bcc, subject, plain text and rich text, attachments, Reply/Reply All/Forward, drafts |
| Search | P0 | JMAP server-backed search over current account; no bulk mailbox replication into app database |
| Message actions | P0 | Read/unread, archive/move, star/flag, delete and restore, mark spam/not spam |
| Contacts | P1 | Address book, autocomplete, imports where supported; no external contact harvesting |
| Signatures/templates | P1 | Per-user signatures and optional approved company templates |
| Out-of-office | P1 | Vacation reply through supported mail/Sieve capability; prevent reply loops |
| Filtering rules | P1 | User-facing rule builder mapped to supported Sieve capabilities; validated before deployment |
| Accessibility | P0 | WCAG 2.2 AA target, usable keyboard navigation, screen reader semantics |
| Responsiveness | P0 | Desktop 3-pane layout; mobile 1-pane responsive flow |
| Localization | P1 | i18n groundwork, RTL-safe layout and internationalized addresses where supported |
| Themes | P0 | Light/dark/high contrast from Specimen semantic tokens; system preference |

**HTML-email handling is a security boundary.** Do not insert message HTML with unrestricted `innerHTML`, do not allow scripts/iframes/forms, block remote images by default or fetch through an audited privacy proxy, and do not expose users' access tokens to message content. Sanitize and sandbox HTML using a carefully tested approach; consider a sandboxed iframe with a restrictive CSP and no same-origin privilege. Treat links and attachments as hostile content.

### 1.2 Administration portal

A separate route and permission domain, for example `https://webmail.example.com/admin`, provides:

- **Overview:** separate API submission backlog and MTA delivery queue, per-recipient retries/failures, inbound/outbound volume, spam trend, disk/quota consumption, certificate expiration and active alerts.
- **Domains:** add, verify, suspend and remove mail domains; display exact DNS records; DKIM selector/key status, SPF/DMARC and PTR diagnostics. Require ownership verification before enabling sending.
- **Users:** create/invite users, disable sign-in, suspend outbound sending, unblock, reset credentials through the upstream-supported flow, set mailbox size quota and aliases, list active sessions and revoke them where supported.
- **Groups and aliases:** distribution aliases, shared addresses, group membership; distinguish an alias from a shared mailbox and from an authorized `From` identity.
- **Service identities and API keys:** issue/rotate/revoke keys, bind to authorized mailboxes, define allowed `From` domains, IP allowlists, expiry, daily/hourly quotas and per-key audit trails.
- **Mail policy:** permitted/blocked sender domains, attachment restrictions, spam action thresholds, outbound rate limits, size limits, routing/smart-host rules, quarantine review, approved lists and per-domain overrides.
- **Security:** role assignment, MFA policy status, login events, active API credentials, suspicious use, emergency suspension, key age, encryption and backups status.
- **Transport and DNS:** SMTP listener health, TLS versions/cipher policy, ACME certificates, DNS auth, **fully searchable mail queue**, status/error details, manual retry/reschedule/cancel, per-recipient controls, safe pause/resume, and a diagnostics-and-remediation panel.
- **Appearance:** brand name, favicon, logos, theme preference, links and optional customization within the Specimen semantic-token surface.
- **Backups and operations:** health checks, retention summary, last successful backup, restore-drill history and current upgrade version.
- **Audit log:** immutable-append-minded events for privileged changes (who, what, target, old/new *nonsecret* metadata, request ID, time, source IP, outcome).

Do **not** create duplicate user passwords or two independent mailbox account databases. Stalwart remains the authoritative source for mailbox identities and permissions. PostCairn stores application-specific metadata and references upstream account IDs.

### 1.3 Roles and permission model

| Role | Scope | Examples |
|---|---|---|
| Platform owner | Installation | Initialize system, configure infrastructure integration, manage admins |
| Security admin | Installation | MFA policies, suspensions, audit review, key revocation; restricted from reading other users' mail by default |
| Domain admin | Assigned domains only | Manage users, aliases, quotas and domain policies |
| Mail operator | Assigned domains | Queue troubleshooting, anti-spam/transport diagnostics; no mailbox-body access by default |
| Compliance reviewer | Explicitly delegated | Access scoped audit metadata; **not** automatic mailbox access |
| User | Own mailbox | Mail, own filter rules and settings |
| Service identity | Key-scoped only | Send from explicitly bound address; no sign-in or mailbox-read permissions by default |

All authorization is **server-enforced**. A hidden UI action is not access control. Every request must bind to an authenticated identity, role, resource and domain. Avoid permission unions that silently let a domain admin act on a sibling domain.

### 1.4 Admin workflows

**Create an account:** admin selects a verified domain → enters address/display name/quota → backend checks uniqueness and domain authorization → creates `Account/User` using Stalwart management JMAP → optionally issues enrollment invitation using an approved bootstrap mechanism → records audit event → verifies state from Stalwart.

**Block a user:** admin selects `Disable authentication`, `Disable outbound`, `Disable inbound` or `Suspend all` → confirms impact → backend updates upstream permissions and revokes sessions/keys where supported → immediately disables PostCairn API keys bound to the identity → records audit event. Never equate a disabled UI account with revoked SMTP/API credentials; verify every access path.

**Change a rule:** authorized admin edits a typed policy → client-side preview → backend validation, permission check and conflict analysis → dry-run if possible → versioned configuration update → explicit reload (if required) → verification check → audit event. Record rollback instructions and previous revision.

**Create an application key:** admin creates a service identity or chooses one → binds approved sender address → checks `send:mail` scope, quotas, duration and optional IP restriction → server generates 256-bit random secret and stores only a keyed verifier → displays secret **once** → test request → revoke at any time.

---

## 2. Technical architecture

### 2.1 Component decisions

| Layer | Technology | Why |
|---|---|---|
| Mail engine | **Stalwart Community**, pinned compatible version | Mature mail protocols, message store, JMAP, spam and MTA rules, management JMAP; do not rebuild security-critical mail infrastructure |
| Webmail/admin UI | **React + TypeScript + Vite**, TanStack Query/Router, React Hook Form + Zod | Lightweight static deployment, straightforward admin and mailbox UI, strong typing |
| Styling | CSS custom properties + Tailwind CSS, accessible headless components | Consume **Specimen** tokens through generated CSS, avoid hard-coded brand styling |
| Backend/control plane | **NestJS with Fastify adapter**, TypeScript, OpenAPI | Typed APIs, modules, guards, structured validation, fit for administrative workflows |
| Mail protocol adapter | Custom typed **JMAP client** (RFC 8620/8621) | User mailbox operations via JMAP; Stalwart admin via `urn:stalwart:jmap` methods |
| App database | **PostgreSQL** | API keys, service accounts, jobs, policy revisions and audit metadata only |
| Deferred sends/jobs | PostgreSQL transactional outbox + `pg-boss` (or equivalent, benchmarked) | Durable retry and idempotency without adding RabbitMQ for v1 |
| Ingress / TLS | **Caddy** for HTTPS web routes | Minimal reverse-proxy footprint and certificate automation for browser endpoints |
| Mail TLS | Stalwart certificates, ACME DNS-01 or managed certificate files | SMTP/IMAP terminate TLS inside Stalwart; not at Caddy's HTTP proxy |
| Monitoring | OpenTelemetry-compatible metrics/logs, Prometheus/Grafana optional profile | Opt-in observability; minimal default stack |
| Container runtime | Docker Engine + Compose v2 | Replicable on Ubuntu/Debian and other supported Linux hosts |
| API documentation | OpenAPI 3.1 + generated SDK | Stable developer integration, contract testing |
| Security testing | Semgrep/CodeQL, dependency audit, Trivy/Grype, OWASP ZAP, mail interoperability tests | Prevent common application and supply-chain defects |

**Why no separate Postfix/Dovecot/Redis stack?** Stalwart already includes the core protocol/service roles. Adding traditional mail components without a requirement would add duplicated configuration, attack surface and backup complexity. Redis is not essential for a correct v1. For a multi-node enterprise deployment, re-evaluate stores and coordination after measured requirements.

### 2.2 Trust and data-flow diagram

```mermaid
flowchart TD
    Browser[Human browser] -->|HTTPS 443| Edge[Caddy ingress]
    Client[Service application] -->|HTTPS + scoped API key| Edge
    Edge --> Web[Static React webmail/admin]
    Edge --> API[NestJS / Fastify control and mail BFF]
    Edge -->|HTTPS reverse proxy to internal HTTP| Mail[Stalwart JMAP + management]
    API -->|private admin JMAP| Mail
    API -->|user-scoped JMAP only| Mail
    API --> DB[(PostgreSQL app metadata/jobs)]
    API --> Worker[Transactional job worker]
    Worker -->|authorized JMAP submission| Mail
    RemoteMTA[Other mail servers] <-->|SMTP 25 + TLS when available| Mail
    Desktop[IMAP/SMTP clients] <-->|IMAPS 993 / submissions 465| Mail
    Mail --> MailStore[(Stalwart private mailbox volume)]
    Operator[Administrator] -->|SSH/VPN| Host[Linux host + Docker Compose]
```

**Boundaries:** `mail` persists raw messages; `db` never duplicates mailbox bodies; `api` cannot act as a generic SMTP open relay; `web` never receives upstream privileged admin credentials. A separate *human-session* path and *service-key* path must be implemented and tested.

### 2.3 Authentication and mail access

**Human:** OIDC/OAuth authorization-code flow with PKCE; prefer Stalwart's own OAuth provider in v1. The backend handles callbacks and stores encrypted upstream access/refresh tokens server-side in a restricted session store. The browser holds only an `HttpOnly`, `Secure`, `SameSite=Lax` session cookie. Validate `state`, PKCE, redirect URI and issuer. Enforce CSRF protection for state-changing cookie-authenticated routes. Sessions have idle and absolute limits, logout and revocation.

**Browser-to-mail:** browser calls a *restricted backend-for-frontend (BFF)* which forwards allowed user JMAP operations under that user's own token. Allow mail methods only; **reject `x:` management methods** on the user proxy, bound request sizes, allowed URLs and attachment types. Do not let a client choose an arbitrary JMAP target (SSRF risk); derive upstream URLs from fixed configuration or validated discovery. Stream large attachments; avoid buffering whole messages.

**Admin:** separate permissions and session requirement. Backend uses a narrowly privileged Stalwart management identity, held server-side in secret storage. Never pass this credential to the browser. For administrative changes, re-check operator authorization, enforce a narrow method allowlist, validate object ownership and audit the result.

**Service API:** `Authorization: Bearer pc_live_...` identifies one service identity and its key record, not a human session. Reject human session cookies as API-key substitutes. Authentication against the PostCairn gateway is independent from optional native Stalwart API keys.

**Corporate SSO:** the installation owner can configure multiple external OpenID Connect providers with branded sign-in buttons. The backend verifies the signed ID token, PKCE, browser-bound state, and nonce. It links the provider subject only after a native mailbox sign-in and stores a dedicated encrypted Stalwart mail grant. Existing mailbox roles and offboarding rules continue to apply. Native LDAP and group provisioning are separate integrations. [SSO setup](README.md#single-sign-on)

### 2.4 Version and licensing policy

- Pin Stalwart to a tested immutable image digest for releases (`stalwartlabs/stalwart@sha256:...`); the Compose examples use `v1` as an **illustration**, not a fixed immutable digest.
- Stalwart Community is **AGPL-3.0**, while its Enterprise features have separate commercial terms. Review the current comparison and verify that every advertised baseline feature works without an Enterprise license. **Do not silently make PostCairn open-source functionality depend on proprietary multi-tenant, SCIM or other Enterprise-only functionality.**
- Proposed PostCairn repository license: **AGPL-3.0-or-later** subject to contributor/legal approval. This is a product licensing choice, not a claim that merely calling Stalwart's API legally requires the same license. Preserve upstream notices and complete SBOMs.
- Validate pinned `v1` Stalwart management schemas during each release; the current management operations use JMAP, **not** the older management REST API from prior versions.

---

## 3. Services and repository structure

```text
postcairn/
├── apps/
│   ├── web/                        # React/Vite: webmail + administration
│   └── api/                        # NestJS/Fastify HTTP API + authenticated JMAP BFF
├── packages/
│   ├── ui/                         # Specimen-token-based components
│   ├── contracts/                  # OpenAPI, Zod schemas, events, error codes
│   ├── jmap/                       # typed JMAP transport/client with per-user context
│   ├── specimen/                   # design-token sync, validation, caching
│   └── config/                     # TS, lint, test configuration
├── services/
│   └── worker/                     # Postgres outbox consumers, submission and status reconciliation
├── infra/
│   ├── compose.yaml                # default full-stack, zero-manual-init topology
│   ├── compose.dev.yaml
│   ├── Caddyfile
│   ├── .env.example
│   ├── secrets/                     # optional operator-provided secrets; never tracked
│   ├── mail-engine/                 # tested declarative plan, recovery-mode provisioning adapter
│   └── scripts/
│       ├── initialize-secrets.sh   # idempotent runtime volume seeding, no leaked keys
│       ├── mail-bootstrap.sh       # recovery-mode plan application + identity provisioning
│       ├── preflight.sh            # PTR/port checks/disk/DNS
│       ├── verify-dns.sh           # SPF/DKIM/DMARC/MX verification
│       ├── backup.sh               # app+mail consistent backup wrapper
│       ├── restore-drill.sh
│       └── upgrade.sh
├── docs/
│   ├── architecture.md
│   ├── administrator-guide.md
│   ├── dns-and-deliverability.md
│   ├── api-keys.md
│   ├── api-reference.md
│   ├── threat-model.md
│   ├── disaster-recovery.md
│   ├── mail-engine-version-matrix.md
│   └── design-system.md
├── tests/
│   ├── e2e/
│   ├── security/
│   ├── mail-integration/
│   └── compatibility/
├── .github/workflows/
│   ├── ci.yml
│   ├── security.yml
│   └── publish.yml
├── .gitignore
├── LICENSE
├── SECURITY.md
├── CONTRIBUTING.md
└── README.md
```

**Bounded backend modules:** `AuthModule`, `MailboxBffModule`, `DomainsModule`, `UsersModule`, `GroupsModule`, `PoliciesModule`, `ServiceIdentitiesModule`, `ApiKeysModule`, `SendingModule`, `SubmissionQueueModule`, `MtaQueueModule`, `MailDiagnosticsModule`, `AuditModule`, `DnsDiagnosticsModule`, `OperationsModule`, `SpecimenTokensModule`. Each exposes services behind interfaces; no direct UI dependency on mail-engine-specific raw configuration objects.

**Background worker** is a separate process using the same compiled backend packages. Avoid running overlapping cron workers in all API replicas. Durable queue lease, retries and failover must be tested.

---

## 4. Mail handling: core behavior

### 4.1 Inbound

Remote MTA → SMTP port 25 → Stalwart anti-abuse and spam rules → DKIM/SPF/DMARC evaluation → accepted recipient lookup → mailbox store → JMAP state change → PostCairn webmail refresh/push. Use server-side filtering, blocklists and quota enforcement. An unknown recipient must not create a mailbox automatically unless catch-all is explicitly enabled.

### 4.2 Outbound by a human

Compose → save draft via JMAP → upload validated attachments → `Email/set` creation or update → `EmailSubmission/set` through authorized user's mail account → Stalwart queue → remote MTA. Persist a message ID and submission state so a browser retry does not accidentally send two copies. A successful submission means *accepted into the sending system*, **not delivered to the recipient**.

### 4.3 Outbound via public REST API

Application → API key authentication → scoped `From` validation → content/recipient validation → quotas and anti-abuse check → transactional job + idempotency row → authenticated service-mailbox submission via JMAP → queue correlation → asynchronous delivery status as known. Use per-sender identities instead of one root SMTP account.

### 4.4 Attachments

- Default per-attachment and per-message caps configured centrally (initial proposal: 15 MiB attachment; 25 MiB total *encoded* message). Actual mail-engine settings must be aligned and tested.
- MIME allow/deny rules, extension and magic-byte checks, attachment filename normalization and safe display.
- Optional malware scanner plug-in; fail-closed or quarantine behavior defined per tenant/domain policy. Do not claim every attachment is virus-scanned until an actual scanner is installed and validated.
- Avoid decompressing untrusted archive bombs; cap nested archive complexity.
- Stream uploads via backend; no unrestricted file-system access, no static-public attachment URLs.

### 4.5 Search and performance

Use JMAP pagination and server-side queries; avoid fetching entire inboxes. Browser query-cache must be scoped per authenticated identity and cleared on logout. Tune mailbox list virtualization, request batching, text rendering and lazy attachment downloads. Full-text search capability depends on upstream configuration and whether encrypted messages can be indexed—document the trade-off explicitly.

### 4.6 Mail-queue management — mandatory first-release feature

**There are two different durable queues. They must not be conflated:**

1. **PostCairn application submission queue** (PostgreSQL): API request accepted → validation, quota checks and durable job record → worker attempts JMAP submission → submitted or failed. This queue exists *before* Stalwart accepts the message. Show `pending`, `processing`, `backoff`, `submission_unknown`, `dead_letter`, `submitted`, `cancelled` and timestamps. Its retry controls repeat the **submission** only when it is safe to do so.
2. **Stalwart MTA delivery queue**: after submission, each envelope recipient may be waiting for an SMTP handoff, temporarily rejected, permanently failed or completed. Stalwart's `QueuedMessage` management objects are authoritative for *in-flight delivery*. **Do not copy this queue into Postgres as the system of record.** Query it through restricted Stalwart management JMAP; optionally maintain a short-lived read cache and immutable operation audit.

An HTTP `202` means the API submission job was durably accepted. JMAP submission acceptance does **not** prove SMTP handoff; remote SMTP acceptance does **not** prove placement in the recipient's inbox. One message can have mixed outcomes across recipients. Messages successfully delivered and removed from Stalwart's live queue need a separate history/telemetry view, not a fabricated live-queue record. See [official Stalwart queue management](https://stalw.art/docs/mta/management/), [QueuedMessage](https://stalw.art/docs/ref/object/queued-message/) and [queue design](https://stalw.art/docs/mta/outbound/queue/).

#### Operations UI: `/admin/operations/mail-queue`

| View/interaction | Requirements |
|---|---|
| Summary | Total queued, oldest age, retry-due now, deferred/temporary failure count, permanent failures, processing pause state if observable, queue-to-delivery trend, API backlog, stale workers |
| Search | Queue ID, PostCairn job ID, `Message-ID`, sender, recipient, domain, submission source, error family, age and next due time; server-side pagination and filters |
| Message detail | Envelope sender, safe metadata, size, queue, created-at, attempt history/most recent response, per-recipient status, last SMTP response, retry count, `nextRetry`, expiry; content visible only to explicitly authorized roles |
| Retry now | For an eligible MTA message, set `QueuedMessage.nextRetry` to current UTC time; show upstream confirmation and refresh details; avoid indiscriminate resubmission of email body |
| Retry recipient | Change recipient-specific `recipients/<address>/retryDue` only for an eligible recipient; permanently failed recipients need explicit escalation/confirmation before reclassifying status and retrying |
| Reschedule | Validated future timestamp, concurrency check, affected recipients preview, audit reason |
| Cancel recipient / message | Danger action; confirmation and reason; delete recipient from queue or destroy entire queued message as appropriate; cannot undo remote acceptance already completed |
| Pause/resume | Installation-wide privileged actions with reason, warning and incident banner; note paused state is in-memory upstream and may be lost on restart |
| Troubleshoot | SMTP enhanced status code, DNS/TLS/routing diagnostics, likely root cause, links to corresponding configuration, safe suggested steps; never automatically weaken TLS or spam controls |
| Audit | Actor, role, target queue message/recipient, operation, reason, request ID, before/after metadata, upstream result, timestamp; log no credentials or full message body |
| Access control | `mail_operator` may read and retry, domain-scoped admins constrained by sender/recipient ownership, only `security_admin`/`platform_owner` may bulk cancel or pause/resume; verify scope server-side |

**Required management bindings:** `x:QueuedMessage/query`, `x:QueuedMessage/get`, `x:QueuedMessage/set` update/destroy in the `urn:stalwart:jmap` capability. Permission names include `sysQueuedMessageGet`, `sysQueuedMessageUpdate` and `sysQueuedMessageDestroy` (and query-specific authorization as defined by the pinned upstream schema). `Action/PauseMtaQueue` and `Action/ResumeMtaQueue` are privileged server actions; use the exact action permissions on the pinned version. Do not grant arbitrary `x:` object or `Action` creation through a general proxy. CI must verify each mapping against the bundled Stalwart release.

**Retry policy:** default SMTP transient-error retries are owned by Stalwart with exponential/backoff parameters. PostCairn does **not** add a second SMTP-level retry scheduler. For API jobs that have *not* reached Stalwart, use bounded worker retries. For `submission_unknown`, reconcile by durable IDs and telemetry before any operator may choose an explicit **resubmit as new message** action, warning about duplicate delivery. `5xx` permanent recipient failures must never be auto-retried indefinitely. All bulk actions use a maximum target count, dry-run preview and elevated confirmation.

#### Mail-queue API (human admin session only; not public service API keys)

```http
GET    /api/v1/admin/mail-queue?state=deferred&limit=50&cursor=...
GET    /api/v1/admin/mail-queue/{queueId}
POST   /api/v1/admin/mail-queue/{queueId}/retry
POST   /api/v1/admin/mail-queue/{queueId}/reschedule
POST   /api/v1/admin/mail-queue/{queueId}/recipients/{recipientId}/retry
POST   /api/v1/admin/mail-queue/{queueId}/recipients/{recipientId}/cancel
POST   /api/v1/admin/mail-queue/{queueId}/cancel
POST   /api/v1/admin/mail-queue/pause
POST   /api/v1/admin/mail-queue/resume
GET    /api/v1/admin/send-jobs?status=dead_letter&limit=50
GET    /api/v1/admin/send-jobs/{jobId}
POST   /api/v1/admin/send-jobs/{jobId}/retry
GET    /api/v1/admin/mail-diagnostics?recipientDomain=example.net
```

Mutations require admin cookie + CSRF, a narrowly granted policy permission, `If-Match` or equivalent optimistic conflict check when supported, optional step-up MFA for destructive changes, `reason`, idempotency key for retry controls, and audit record. Return `409` when message was delivered/removed or already being changed. Use 404 for invisible resources to prevent enumerating other domains. Never permit an ordinary sending API key to call these paths.

**Example JMAP call** (privileged backend only; queue ID from `x:QueuedMessage/query`):

```json
{
  "using": ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
  "methodCalls": [["x:QueuedMessage/set", {
    "update": {"QUEUE_ID": {"nextRetry": "2026-11-23T13:00:00Z"}}
  }, "retry-1"]]
}
```

`nextRetry` must be generated from the **current server clock**, not reused from the example. The same queue view can link to Stalwart's own built-in **Management → Emails → Queued** console as a restricted break-glass fallback, but PostCairn must provide the integrated experience and operation audit itself. If a queue entry is already gone, ask for logs/delivery history; do not pretend the old message can be retried in place.

#### Diagnosable failure taxonomy

| Symptom | What to inspect | Safe remediation |
|---|---|---|
| `4xx` remote deferral / greylisting | Recipient status, response, next retry, sending rate | Verify destination; leave adaptive retry in place or manually reschedule after resolution |
| DNS lookup / MX errors | Resolver, MX, DNSSEC, egress port 53 | Correct records and resolver; rerun DNS check, then retry |
| Network timeout / port 25 blocked | Host provider SMTP policy, outbound firewall, traceroute, relay settings | Unblock SMTP or configure approved relay; never bypass by insecure endpoints |
| TLS negotiation/certificate failure | Remote TLS policy, MTA-STS, STARTTLS, trust roots | Repair the trust/hostname or policy mismatch; avoid insecure downgrade |
| `550` invalid recipient | Address, alias/account status, upstream SMTP response | Fix recipient and **submit a corrected message** when permanent; don't loop retry |
| `5.7.1` policy rejection | SPF/DKIM/DMARC alignment, sending reputation, sender permissions | Fix policy/authentication and sender identity, then new submission or controlled retry if upstream status permits |
| API backlog growing, MTA empty | Worker state, DB locks, quotas, JMAP authorization | Fix app-side worker; use **submission-job** retry, not MTA retry |
| MTA backlog growing, API empty | DNS/remote deferrals/transport errors, Stalwart queue and quotas | Fix underlying transport; use **MTA** reschedule/retry |
| Mail accepted by remote but bounced later | DSNs/return-path mailbox and correlation | Surface bounce evidence; do not mark inbox delivery as guaranteed |

---

## 5. REST API: external developer contract

**Base URL:** `https://webmail.example.com/api/v1`  
**Media type:** `application/json` (attachments via signed upload or streaming endpoints)  
**Authorization:** `Authorization: Bearer pc_live_<opaque-random-secret>`  
**Accept:** `application/json`  
**Mutation idempotency:** `Idempotency-Key: <client-generated-UUID>` for message submission.

### 5.1 API key contract

Each key has: ID, owner organization, service identity, permitted sender(s), allowed scopes, expiry, IP restrictions (optional), recipient-domain restrictions (optional), allowed hours (optional), throughput ceilings, outstanding-job count, status, created/revoked timestamps and last used timestamp.

Scopes for v1:

- `mail.send`: send mail using bound identities;
- `mail.status.read`: inspect only messages submitted by that key/service identity;
- `mail.templates.read` and `mail.templates.use`: optional if templates are implemented.

**No `admin:*`, `users:*`, `mailbox.read` or cross-user identity impersonation on public send API keys.** Administrative automation uses a separate admin-specific authorization protocol and scope model, disabled until independently reviewed.

**Key issuance:** CSPRNG 32 random bytes minimum, base64url encoding, fixed `pc_live_` prefix, show plaintext once. Store a key ID and server-side HMAC-SHA256 verifier using a rotation-managed pepper, **not** plaintext. Use constant-time verifier comparison. A hash is sufficient for high-entropy keys, but a keyed verifier gives defense against a read-only DB compromise. Protect the pepper in a non-database secret store. Support a limited grace period with dual verifiers during pepper rotation and avoid storing full tokens in logs. Rotation should support overlapping keys, explicit cutover and revocation.

### 5.2 Endpoints

| Method | Path | Authentication | Purpose |
|---|---|---|---|
| `GET` | `/health/live` | public (minimal) | Process liveness only; no operational secrets |
| `GET` | `/health/ready` | internal/admin | Dependency readiness |
| `POST` | `/messages` | `mail.send` | Submit a new email job |
| `GET` | `/messages/{id}` | `mail.status.read` | View accepted/queued/failed state for own job |
| `POST` | `/messages/{id}/cancel` | `mail.send` | Best-effort cancel **before handoff**, when possible |
| `GET` | `/me/key` | valid key | Return nonsecret key scopes/limits/owner |
| `GET` | `/limits` | valid key | Key quotas and current usage |
| `POST` | `/webhooks/test` | privileged admin session | Test configured outbound status webhook |
| `POST` | `/admin/api-keys` | admin session + CSRF | Create scoped key; return secret one time |
| `POST` | `/admin/api-keys/{id}/revoke` | admin session + CSRF | Immediate revoke |
| `POST` | `/admin/users` | domain admin session | Provision mailbox upstream |
| `PATCH` | `/admin/users/{id}` | domain admin session | Update quotas/permissions, disable/enable |
| `GET` | `/admin/domains/{id}/dns` | domain admin session | Display DNS diagnostics |
| `PUT` | `/admin/policies/{id}` | scoped admin session | Versioned policy change |

All external endpoints have OpenAPI schemas and stable machine-readable error codes. HTML browser sessions must not be accepted by application-key endpoints.

### 5.3 Example: programmatic email

```bash
read -rsp 'PostCairn sending key: ' POSTCAIRN_API_KEY
printf '\n'
idempotency_key=$(openssl rand -hex 16)

curl --fail-with-body -X POST \
  'https://webmail.example.com/api/v1/messages' \
  -H "Authorization: Bearer ${POSTCAIRN_API_KEY}" \
  -H 'Content-Type: application/json' \
  -H "Idempotency-Key: ${idempotency_key}" \
  --data '{
    "from": "notifications@example.com",
    "to": [{"email": "recipient@example.net", "name": "Recipient"}],
    "subject": "Your report is ready",
    "text": "The report is available in your account.",
    "html": "<p>The report is available in your account.</p>",
    "tags": {"application": "reports", "event": "report.ready"}
  }'
unset POSTCAIRN_API_KEY
```

Reuse the same idempotency key when retrying the same logical send.

Example accepted response (not proof of final delivery):

```json
{
  "data": {
    "id": "msg_01J_EXAMPLE",
    "status": "accepted",
    "created_at": "2026-11-23T10:00:00Z"
  },
  "request_id": "req_01J_EXAMPLE"
}
```

**HTTP semantics:** `202 Accepted` is a durable job acceptance with an authoritative ID; `400` invalid shape, `401` invalid/revoked key, `403` sender not permitted, `409` idempotency-key reuse with mismatched payload, `413` size violation, `422` policy denial, `429` quota/rate exhausted and `503` temporarily unavailable. Use `Retry-After` when applicable. A retry with the same idempotency key and exact payload returns the original job; do not submit twice.

### 5.4 Delivery statuses

`accepted → validating → queued → handed_off` with failure branches `rejected`, `failed_permanent`, `retrying`, `cancelled`. Distinguish upstream `submitted`/`handed_off` from **recipient delivered**. Remote recipient delivery is not always observable; a bounce can arrive later and status may remain unknown. Use null/unknown statuses rather than falsely claiming delivery. Do not promise tracking pixels or read receipts by default.

### 5.5 Abuse prevention

- **Never allow unauthenticated HTTP-to-email submission** or use `From` fields without identity binding.
- Enforce maximum recipients, max messages/minute, daily usage, global egress caps, per-domain caps and sane MIME sizes.
- Require approval or cooldown for large sending volumes; optionally disable external recipients for service keys.
- Detect burst anomalies, bounce spikes, compromised keys and excessive rejected destinations.
- Treat public REST send API as an email-delivery service and document acceptable use. No bulk marketing in default deployment.
- Provision sender identity in Stalwart and use proper per-identity permissions. Do **not** use a root administrative API key to submit user mail.
- Support SMTP submission for compatibility, but prefer the scoped HTTP gateway for automation.

### 5.6 Outgoing webhooks (P1)

Webhooks for `mail.accepted`, `mail.handed_off`, `mail.failed`, `key.revoked`; delivery events only when upstream evidence is available. Sign requests with HMAC-SHA256 over `timestamp + '.' + raw_body`, include a key ID, reject replay beyond configured clock skew, retries with exponential backoff and a dead-letter state. Do not expose full email bodies in webhook payloads. Webhook URLs require SSRF controls (block internal/reserved ranges including DNS rebinding, constrain redirects, egress policies) and explicit administrator approval.

---

## 6. PostgreSQL data model and consistency

**Primary tables:** `mail_queue_actions`, `mail_queue_audit`, `send_job_attempts`, `organizations`, `domains_shadow`, `users_shadow`, `service_identities`, `service_identity_senders`, `api_keys`, `api_key_scopes`, `api_key_usage_buckets`, `send_jobs`, `send_job_events`, `idempotency_records`, `policy_revisions`, `policy_bindings`, `audit_events`, `oauth_sessions`, `integration_secrets`, `delivery_webhooks`, `webhook_attempts`, `schema_migrations`.

- `*_shadow` tables hold **references and metadata**, not credentials or mail bodies. Upstream remains source of truth; reconcile through a background process.
- `mail_queue_actions`/`mail_queue_audit`: metadata-only operator action ledger; **not** an independent durable duplicate of Stalwart queued mail. Record upstream ID, permissible operator intent, idempotency key, timestamps and scoped result.
- `send_jobs`: UUID/ULID, owner, service identity, key ID, normalized sender, recipient count, encrypted or minimized payload reference, payload digest, state, queue ID, upstream submission ID, attempts, `next_attempt_at`, `expires_at`, `created_at`, `updated_at`.
- `idempotency_records`: `(key_id, idempotency_key)` unique, canonical-request digest, response/job ID, expiration policy; check in one serializable transaction or atomic unique-insert flow.
- `api_keys`: opaque ID, HMAC verifier, key prefix preview (nonsecret), scope records, expiry, revocation, quotas. Do not store plaintext value.
- `policy_revisions`: resource, scope, revision number, author, approved timestamp, typed rule JSON, upstream mapping, validation result, effective revision.
- `audit_events`: UTC timestamp, actor, action, target resource, correlation ID, source address, authorized/denied, redacted changes, cryptographic integrity strategy and retention class.

**Concurrency/invariants:** key revocation checked on every request; limits enforced atomically or conservatively with DB row locks/advisory locking. Jobs use `FOR UPDATE SKIP LOCKED`/queue leases with fencing or equivalent. Exactly-once email delivery **cannot be guaranteed** across app DB ↔ mail submission boundary without an upstream idempotent transaction; design for at-least-once retries and minimize duplicate risk using deterministic submission IDs and reconciliation. If upstream submission succeeded but client timed out, enter `submission_unknown`, reconcile rather than blind replay.

Use SQL migrations with forward/backward compatibility for rolling application upgrades, backups before destructive changes and a documented restore strategy.

---

## 7. Security and privacy requirements

### 7.1 Threat model

| Threat | Mandatory mitigation |
|---|---|
| Stolen API key | Per-service/sender scopes, rate limits, expiry, immediate revocation, anomaly alert, key verifier not plaintext |
| Open relay | Authentication required at submission, disable anonymous relaying, sender authorization, independent SMTP relay tests |
| Cross-account read | Upstream user-scoped JMAP tokens, method allowlists, BFF tenant/account checks, integration tests |
| XSS from malicious email | HTML sanitization, restrictive iframe/CSP, block remote content, no DOM access to tokens |
| CSRF on admin actions | SameSite cookies plus anti-CSRF token/origin checks and no GET mutations |
| Password spray | Per-account/IP throttling, MFA, lockout strategy, deny invalid user enumeration |
| Privilege escalation | Narrow RBAC, deny by default, security review for admin method mapping, audit |
| SMTP spoofing | SPF/DKIM/DMARC, aligned envelope/header identities, DKIM key rotation |
| TLS downgrade / interception | TLS 1.2+ (prefer 1.3) for submission and HTTPS; MTA-STS or DANE where configured; monitor TLS reports |
| Data theft from volumes | Encrypt host disks, encrypted offsite backups, restrict Docker/operator access |
| SSRF and exfiltration | Fixed upstream hosts, webhook URL validation, egress firewall, no arbitrary fetch URLs |
| Credential leakage | Docker secrets or dedicated files/secret manager, never stdout, git secret scanning, short retention |
| Malicious attachment | Size/content restrictions, quarantine, optional malware scanner, no executable preview |
| Supply chain | Pin images/digests, SBOM, signed release provenance, dependency scans, update procedure |
| Data loss | 3-2-1 backups, restore drills, write consistency, recovery point objectives |
| Stale offboarded accounts | Disable at mail engine, revoke sessions and service keys, reconcile external IdP changes |

### 7.2 Network, host and container hardening

- Dedicated Linux host/VM, static public IPv4, correct FQDN, mail ports unblocked by provider; create separate non-root operations account.
- SSH keys, fail2ban or equivalent where appropriate, host firewall, unattended security patch policy, trusted NTP, monitoring.
- Docker socket is privileged: never mount it into web/API containers; protect Compose operator access.
- Run app containers as non-root, read-only filesystem when compatible, `no-new-privileges`, reduced capabilities, controlled writable volumes, PID/memory constraints, least-privilege networks.
- Database stays private and **must not** publish `5432`. The Stalwart 8080 HTTP listener must stay internal or loopback-only during setup.
- Only port `25` for inbound SMTP, `465` for secure SMTP submission and `993` for IMAPS are part of baseline mail exposure; `587` STARTTLS is optional after listener configuration. Web `80/443` served by Caddy; only open `80` for redirect/ACME.
- Do not expose POP3 (`995`) or ManageSieve (`4190`) unless the organization explicitly needs them.
- Verify IPv6 support end-to-end before publishing an `AAAA` record or enabling IPv6 routes; otherwise senders will attempt broken IPv6 paths.
- Hard-limit logs and rotate; scrub authentication headers, reset links and message content.

### 7.3 Encryption and key custody

**Transport:** HTTPS TLS for UI/API/JMAP; SMTPS/IMAPS with valid certs; opportunistic STARTTLS for inter-domain SMTP (cannot guarantee E2EE); enforce stronger transport policy where supported (DANE with DNSSEC and/or MTA-STS). MTA-STS is an inbound transport-policy mechanism, not a blanket encryption guarantee.

**At rest:** encrypted disk/volume and encrypted backup repositories with keys separate from backup data; database field encryption for service-account upstream credentials; never store inbound email bodies in PostgreSQL app tables. Stalwart supports optional OpenPGP/S/MIME user-key encryption at rest, which affects search/preview/client interoperability and **requires user key management**; treat as an opt-in documented mode, not a universal default.

**E2EE:** no blanket claims. S/MIME/OpenPGP can provide message-level protection to recipients whose clients support it and whose keys are trusted. The standard REST send API is server-processed by default and cannot promise that PostCairn operators can never read message content.

### 7.4 Enterprise controls

SSO (OIDC), hardware-key/MFA enforcement strategy, domain-admin segregation, optional immutable audit export, retention and deletion policy, DLP hooks, mailbox legal-hold requirements, regional processing controls, named security contacts and vulnerability disclosure. Features needing upstream Enterprise licensing or specialized compliance systems **must be flagged as integrations, not shipped promises**.

**Compliance:** GDPR/data-processing and retention obligations are deployment-specific. A self-hosted product is not automatically compliant with GDPR, HIPAA, SOC 2 or ISO 27001. Provide templates and controls but do not advertise certification without independent assessment.

---

## 8. DNS and mail deliverability: administrator tutorial

Examples use `example.com` with host `mail.example.com` and web app `webmail.example.com`. Substitute a domain the operator controls. Real DNS records must be copied from the configured mail engine after DKIM generation.

### 8.1 Host prerequisites

1. Acquire a VPS or dedicated host with a **dedicated static public IPv4** and explicit inbound/outbound TCP 25 permission. Some clouds block outbound 25—check **before** deployment.
2. Set reverse DNS (PTR) at the **IP provider**, not merely the ordinary DNS zone: `203.0.113.10 → mail.example.com`. Ensure forward A points to the same address. `203.0.113.10` is documentation-only and must not be deployed.
3. Create `mail.example.com` A record, validate IPv6 before AAAA, set stable host time and an FQDN identity.
4. Create the MX to the hostname **not an IP address**. Set one active SPF TXT record for the sending domain (include all authorized sender sources).
5. Generate DKIM private keys in Stalwart; publish **only the public DNS record** returned by Stalwart.
6. Begin DMARC at `p=none` for monitoring, review reports, progress to `quarantine`, then `reject` after verifying every legitimate sender.
7. Test external inbound/outbound, sender reputation, remote policy rejection, missing PTR and IPv6.

### 8.2 Example zone records

```dns
; Example values only — do not publish as-is.
mail.example.com.       3600 IN A      203.0.113.10
webmail.example.com.    3600 IN A      203.0.113.10
example.com.            3600 IN MX 10  mail.example.com.
example.com.            3600 IN TXT    "v=spf1 mx -all"
_dmarc.example.com.     3600 IN TXT    "v=DMARC1; p=none; rua=mailto:dmarc-reports@example.com; adkim=r; aspf=r"
selector1._domainkey.example.com. 3600 IN TXT "v=DKIM1; k=rsa; p=PASTE_PUBLIC_KEY_GENERATED_BY_STALWART"
; PTR is configured at the IP hoster, not in this normal domain zone.
; Web and ACME aliases below depend on the chosen certificate/proxy topology.
```

- SPF example assumes the MX host is the only authorized sender. If using a smart-host, update SPF carefully; avoid multiple SPF TXT records for the same name and excessive DNS lookups.
- For DKIM, the `selector1` value must match the selector actually generated by Stalwart; do **not** fabricate key material. Stalwart's setup wizard and domain management view should be the source of truth.
- DMARC `rua` must be able to receive report mail (using a valid mailbox or external authorized report endpoint). Check alignment, not just SPF/DKIM pass.
- Avoid enabling `p=reject` before evaluating forwarding, mailing lists, all service senders and report data.
- If mail goes out through an external relay, configure provider-specific SPF, DKIM, bounce domain and alignment based on the relay's documented requirements.

### 8.3 Optional MTA-STS and reporting

```dns
_mta-sts.example.com.  3600 IN TXT "v=STSv1; id=20261123-01"
_smtp._tls.example.com. 3600 IN TXT "v=TLSRPTv1; rua=mailto:tls-reports@example.com"
mta-sts.example.com.   3600 IN CNAME mail.example.com.
```

Serve **`https://mta-sts.example.com/.well-known/mta-sts.txt`** over valid HTTPS, e.g.:

```text
version: STSv1
mode: testing
mx: mail.example.com
max_age: 86400
```

Move to `enforce` after successful TLS/certificate monitoring and validation; increase `max_age` later. MTA-STS has stricter hostname/certificate expectations, and incorrect settings can interrupt inbound mail from compliant senders. If using Stalwart's built-in generated MTA-STS handling, verify its endpoint and DNS automation before writing custom proxy routing. TLS reporting aggregates require a working reporting address/service.

**Optional DANE:** only after DNSSEC correctness is verified and certificate lifecycle planning is complete. Publishing an incorrect TLSA record can break remote delivery.

### 8.4 Diagnostic commands

```bash
# Replace example.com, IP and mailbox with your actual values.
dig +short A mail.example.com
dig +short MX example.com
dig +short TXT example.com
dig +short TXT _dmarc.example.com
dig +short TXT selector1._domainkey.example.com
dig +short -x 203.0.113.10

# Verify encrypted mail submission; this does not imply successful delivery.
openssl s_client -connect mail.example.com:465 -servername mail.example.com -brief
openssl s_client -connect mail.example.com:993 -servername mail.example.com -brief

# Check that the SMTP banner and remote handshake are reachable.
nc -vz mail.example.com 25
```

### 8.5 DNS verification panel requirements

Present each record with exact hostname/type/expected value/current observed value/status (`correct`, `missing`, `mismatch`, `pending propagation`, `cannot determine`) and authoritative-server lookup context. One-click **copy**, never one-click write to DNS unless a provider-specific authorized integration is installed. Include a separate warning for incorrect PTR and blocked outbound 25, which application DNS APIs cannot fix.

### 8.6 Deliverability checklist

- Mail from the deployment to Gmail, Microsoft/Outlook and at least one independent provider with authenticated sender checks.
- Send plain text and HTML, then with attachments, and validate DKIM signature and DMARC alignment in message headers.
- Test inbound replies and bounces, queue retry, unreachable MX, rate limits, blacklists/false positives.
- Monitor complaint/abuse reputation, hard bounces and changes in external receiving policy. **Passing SPF/DKIM/DMARC does not guarantee inbox placement.**

---
## 9. Docker Compose: one-command installation, automatic initialization and operations

> **Non-negotiable release contract:** A fresh checkout must install/start PostCairn with **one command from the repository root**: `docker compose up --build -d`. The system must create and initialize its internal dependencies automatically: generated secrets, database/user, migrations, Stalwart datastore, declarative mail configuration, initial privileged identity, frontend, backend, worker and queue dashboards. No human executes `docker compose up db`, database migrations, Stalwart's setup wizard or separate provisioning scripts. Re-running the same command must not reset passwords, modify users, purge the queue or destroy persisted messages. The repository must ship and test **all** referenced Dockerfiles, scripts and plan templates before claiming this command works.

### 9.1 One-command means automated *software* setup, not automatic external DNS

The product has two explicitly supported operational modes:

| Mode | Invoked by | Boot outcome | Internet mail readiness |
|---|---|---|---|
| **Local evaluation** | `docker compose up --build -d` with no `.env` | Entire stack runs; UI available only at `http://127.0.0.1:8088`; automatic local secrets, Stalwart, DB, jobs, admin onboarding and demo domain `example.invalid`; mail ports bound to loopback/high ports | **Disabled** until a controlled domain, DNS, certs and reachable SMTP are configured. No unsafe fallback relay. |
| **Production** | Same command, after operator supplies `.env` or host environment with a real domain and public bindings | Same fully automatic service initialization; HTTPS and mail listeners configured; web UI, admin queue, API and worker ready | Readiness panel checks real external conditions (MX, PTR, SPF, DKIM, DMARC, TLS, port 25 and IP reputation) and reports `action_required` until they pass. |

**Why this distinction matters:** first-time domain ownership, upstream DNS-provider delegation, reverse DNS controlled by a hosting provider and opening TCP 25 require operator/provider authority. No Docker command can legitimately complete these steps for an arbitrary domain. A real sender should be held in *DNS/transport not ready* state until those checks pass, while local mail UI, queue monitoring and settings still function. An environment-free deployment must never expose a guessed public SMTP server on port 25.

**Operator's entire install command:**

```bash
docker compose up --build -d
```

The caller must have Docker Engine and Docker Compose v2 already installed and must be in the checkout root. No prior `.env` copy, secret generation, migration, manual account creation, `docker build` or `docker compose restart` is necessary. Domain/DNS edits and the first **owner enrollment** are post-install configuration, not prerequisite shell setup. The admin enrollment flow must be safe against first-visitor takeover; see §9.8.

### 9.2 Target topology, health dependencies and state ownership

```mermaid
flowchart TD
    CMD["docker compose up --build -d"] --> SEED[init-secrets: one-shot, idempotent]
    SEED --> DB[(PostgreSQL: own persistent volume)]
    SEED --> MB[mail-bootstrap: one-shot recovery-mode plan]
    DB --> MIG[db-migrate: one-shot, advisory-lock protected]
    MB --> MAIL[Stalwart: persistent mailbox and MTA queue]
    MIG --> API[PostCairn NestJS API]
    MAIL --> API
    MIG --> WORKER[Durable outbox worker]
    MAIL --> WORKER
    API --> EDGE[Caddy: browser HTTPS and API]
    WEB[React UI] --> EDGE
    EDGE --> USERS[Users / admin / developer API]
    MAIL --> INTERNET[SMTP delivery to external MTAs]
```

**Persistent data:** `runtime_secrets` (random service secrets and owner enrollment record, protected access), `postgres_data` (PostCairn metadata, send jobs, audit), `stalwart_etc` (datastore pointer/config), `stalwart_data` (RocksDB mail/accounts/settings/SMTP queue), `caddy_data` (ACME and TLS state), `caddy_config`. Mail data and queues must never be stored in temporary container layers. Do not mount PostgreSQL and RocksDB over the same writable filesystem directory.

**No Redis, RabbitMQ, Postfix or Dovecot by default.** Postgres owns API submission jobs; Stalwart owns SMTP delivery. Adding RabbitMQ would create yet another distinct queue and unnecessary duplicate failure semantics. A remote SMTP relay is a configurable **transport backend**, not a queue implementation.

**Dependencies and acceptance:** Compose `depends_on: {condition: service_healthy}` for running dependencies and `service_completed_successfully` for one-shot jobs. Every service must expose a meaningful health check. Compose orders startup; it does not eliminate runtime failures, so API/worker connections need bounded retry and readiness probes on subsequent dependency restarts. If migrations fail, API/worker remain unready. If mail provisioning fails, do not expose a fake healthy MTA. **A green Docker container is not proof that external email can be delivered.**

### 9.3 Release build matrix and resource sizing

| Item | Required |
|---|---|
| Server OS | Linux with Docker Engine/Compose v2; Ubuntu LTS/Debian stable are initial CI targets |
| Architectures | `linux/amd64`, `linux/arm64`: build/test application images and verify matching upstream images |
| Evaluation sizing | 2–4 vCPU, 4–8 GiB RAM, ~40 GiB SSD; no production promises |
| Small corporate instance | 4 vCPU, 8–16 GiB RAM, mailbox storage sized to quotas/retention + offsite backups; measure I/O |
| Images | Multi-stage build, non-root runtime for apps, pinned tested base images/digests in release lock manifest; SBOM and security scan |
| Persistent data | Named volumes, fsync/transaction durability, backup plan, no anonymous data mounts |
| Restart | `restart: unless-stopped` for steady-state services; one-shot init jobs should complete successfully and exit |
| Observability | Minimal health and mail-queue dashboard always included; Prometheus/Grafana optional, not mandatory |

### 9.4 Configuration interface and safe defaults

`.env` is **optional for local evaluation**. For production, the operator can create it from `.env.example` **before running the same command**, or enter the settings through a first-run secure admin workflow after a loopback install. Repository must not contain a real password, externally valid sender domain or bearer token.

File: `.env.example` (not secret; the variables below are **public configuration**, all actual secrets are generated automatically inside an inaccessible named Docker volume):

```dotenv
# Local-only defaults apply when this file is absent.
COMPOSE_PROJECT_NAME=postcairn
POSTCAIRN_MODE=production
MAIL_DOMAIN=example.com
MAIL_HOST=mail.example.com
WEBMAIL_HOST=webmail.example.com
PUBLIC_SITE=webmail.example.com
MAIL_HTTP_SITE=mail.example.com

# Set public bindings explicitly after your domain/DNS are prepared.
EDGE_HTTP_PUBLISH=0.0.0.0:80
EDGE_HTTPS_PUBLISH=0.0.0.0:443
SMTP_25_PUBLISH=0.0.0.0:25
SMTPS_465_PUBLISH=0.0.0.0:465
IMAPS_993_PUBLISH=0.0.0.0:993

# Pin against the tested image digest in an actual tagged release.
STALWART_IMAGE=stalwartlabs/stalwart:v1
POSTGRES_IMAGE=postgres:17-alpine
CADDY_IMAGE=caddy:2.10

# Optional integration. An empty value means manual DNS configuration.
DNS_PROVIDER=
DNS_PROVIDER_TOKEN_FILE=

# Build-time theme pipeline only; API credential must not enter frontend bundles.
SPECIMEN_BRAND_SLUG=
```

All values have safe local fallbacks in `compose.yaml`. **Example `MAIL_DOMAIN=example.com` is a placeholder, not a domain to publish.** Production readiness rejects `example.com`, `example.invalid`, test/demo hostnames, wildcard guesses and absent PTR. Operators who deliberately choose a private RFC 2606 domain remain in local-only mode even if `POSTCAIRN_MODE=production` is incorrectly set. In production mode, reject `HTTP` as the public session origin. The mail hostname must be FQDN and certificate-matchable; Caddy and Stalwart certificates have independent ACME paths.

**Three unrelated API-key classes:** `SPECIMEN_API_KEY` is a developer-only build/CI credential; `pc_live_*` are admin-issued PostCairn external sending keys; Stalwart management identities authenticate internal JMAP operations. None may be inferred from, or reused as, another. The previously pasted Specimen token must be rotated; its actual characters are excluded from this public file. An offline, versioned theme fallback must allow `docker compose up --build -d` without Specimen network access.

### 9.5 Reference root-level `compose.yaml` (implementation contract)

This is a **target topology**: application Dockerfiles, seed/migration/mail-bootstrap images, health probes and scripts must be implemented in the repository. Pin each image digest and validate the full compose config during CI. Commands using `${VAR:-fallback}` permit a deployment without an `.env`.

```yaml
name: postcairn

services:
  init-secrets:
    build:
      context: .
      dockerfile: infra/docker/init-secrets.Dockerfile
    restart: "no"
    volumes:
      - runtime_secrets:/run/postcairn-secrets
    command: ["/usr/local/bin/init-secrets"]
    security_opt: ["no-new-privileges:true"]

  db:
    image: ${POSTGRES_IMAGE:-postgres:17-alpine}
    restart: unless-stopped
    environment:
      POSTGRES_DB: postcairn
      POSTGRES_USER: postcairn
      POSTGRES_PASSWORD_FILE: /run/postcairn-secrets/postgres_password
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - runtime_secrets:/run/postcairn-secrets:ro
    depends_on:
      init-secrets: { condition: service_completed_successfully }
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postcairn -d postcairn"]
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 20s
    networks: [backend]
    security_opt: ["no-new-privileges:true"]

  db-migrate:
    build:
      context: .
      dockerfile: apps/api/Dockerfile
      target: migration
    restart: "no"
    environment:
      POSTGRES_HOST: db
      POSTGRES_DB: postcairn
      POSTGRES_USER: postcairn
      POSTGRES_PASSWORD_FILE: /run/postcairn-secrets/postgres_password
    volumes:
      - runtime_secrets:/run/postcairn-secrets:ro
    group_add: ["10001"]
    command: ["node", "dist/cli/migrate.js"]
    depends_on:
      db: { condition: service_healthy }
    networks: [backend]
    security_opt: ["no-new-privileges:true"]

  mail-bootstrap:
    build:
      context: .
      dockerfile: infra/docker/mail-bootstrap.Dockerfile
    restart: "no"
    environment:
      MAIL_DOMAIN: ${MAIL_DOMAIN:-example.invalid}
      MAIL_HOST: ${MAIL_HOST:-mail.localhost}
      POSTCAIRN_MODE: ${POSTCAIRN_MODE:-local}
    volumes:
      - stalwart_etc:/etc/stalwart
      - stalwart_data:/var/lib/stalwart
      - runtime_secrets:/run/postcairn-secrets:ro
    group_add: ["10001"]
    command: ["/usr/local/bin/mail-bootstrap"]
    depends_on:
      init-secrets: { condition: service_completed_successfully }
    networks: [bootstrap]
    security_opt: ["no-new-privileges:true"]

  stalwart:
    image: ${STALWART_IMAGE:-stalwartlabs/stalwart:v1}
    init: true
    restart: unless-stopped
    ports:
      - "${SMTP_25_PUBLISH:-127.0.0.1:2525}:25/tcp"
      - "${SMTPS_465_PUBLISH:-127.0.0.1:2465}:465/tcp"
      - "${IMAPS_993_PUBLISH:-127.0.0.1:2993}:993/tcp"
    volumes:
      - stalwart_etc:/etc/stalwart
      - stalwart_data:/var/lib/stalwart
    depends_on:
      mail-bootstrap: { condition: service_completed_successfully }
    networks: [mailnet, backend]
    # Use the upstream image's validated native healthcheck; CI verifies it.
    security_opt: ["no-new-privileges:true"]

  api:
    build:
      context: .
      dockerfile: apps/api/Dockerfile
      target: runtime
    restart: unless-stopped
    environment:
      NODE_ENV: production
      POSTCAIRN_MODE: ${POSTCAIRN_MODE:-local}
      MAIL_DOMAIN: ${MAIL_DOMAIN:-example.invalid}
      MAIL_HOST: ${MAIL_HOST:-mail.localhost}
      POSTGRES_HOST: db
      POSTGRES_DB: postcairn
      POSTGRES_USER: postcairn
      POSTGRES_PASSWORD_FILE: /run/postcairn-secrets/postgres_password
      POSTCAIRN_SESSION_SECRET_FILE: /run/postcairn-secrets/session_secret
      POSTCAIRN_API_KEY_PEPPER_FILE: /run/postcairn-secrets/api_key_pepper
      POSTCAIRN_ENCRYPTION_KEY_FILE: /run/postcairn-secrets/encryption_key
      STALWART_INTERNAL_URL: http://stalwart:8080
    volumes:
      - runtime_secrets:/run/postcairn-secrets:ro
    group_add: ["10001"]
    depends_on:
      db-migrate: { condition: service_completed_successfully }
      stalwart: { condition: service_healthy }
    expose: ["3000"]
    networks: [backend, edge]
    read_only: true
    tmpfs: ["/tmp"]
    security_opt: ["no-new-privileges:true"]
    healthcheck:
      test: ["CMD", "node", "dist/cli/healthcheck.js"]
      interval: 10s
      timeout: 5s
      retries: 12
      start_period: 20s

  worker:
    build:
      context: .
      dockerfile: services/worker/Dockerfile
    restart: unless-stopped
    environment:
      NODE_ENV: production
      POSTCAIRN_MODE: ${POSTCAIRN_MODE:-local}
      POSTGRES_HOST: db
      POSTGRES_DB: postcairn
      POSTGRES_USER: postcairn
      POSTGRES_PASSWORD_FILE: /run/postcairn-secrets/postgres_password
      POSTCAIRN_ENCRYPTION_KEY_FILE: /run/postcairn-secrets/encryption_key
      STALWART_INTERNAL_URL: http://stalwart:8080
    volumes:
      - runtime_secrets:/run/postcairn-secrets:ro
    group_add: ["10001"]
    depends_on:
      db-migrate: { condition: service_completed_successfully }
      stalwart: { condition: service_healthy }
    networks: [backend]
    read_only: true
    tmpfs: ["/tmp"]
    security_opt: ["no-new-privileges:true"]

  web:
    build:
      context: .
      dockerfile: apps/web/Dockerfile
    restart: unless-stopped
    networks: [edge]
    read_only: true
    tmpfs: ["/var/cache/nginx", "/var/run"]
    healthcheck:
      test: ["CMD", "/usr/local/bin/web-healthcheck"]
      interval: 10s
      timeout: 5s
      retries: 10

  edge:
    image: ${CADDY_IMAGE:-caddy:2.10}
    restart: unless-stopped
    environment:
      PUBLIC_SITE: ${PUBLIC_SITE:-http://localhost}
      MAIL_HTTP_SITE: ${MAIL_HTTP_SITE:-http://mail.localhost}
    ports:
      - "${EDGE_HTTP_PUBLISH:-127.0.0.1:8088}:80/tcp"
      - "${EDGE_HTTPS_PUBLISH:-127.0.0.1:8443}:443/tcp"
    volumes:
      - ./infra/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      api: { condition: service_healthy }
      web: { condition: service_healthy }
    networks: [edge, mailnet]
    security_opt: ["no-new-privileges:true"]

networks:
  edge: {}
  mailnet: {}
  backend: { internal: true }
  bootstrap: { internal: true }

volumes:
  runtime_secrets: {}
  postgres_data: {}
  stalwart_etc: {}
  stalwart_data: {}
  caddy_data: {}
  caddy_config: {}
```

**Compose-review notes:** (a) `mail-bootstrap` must run the recovery management listener **inside its own private process/container** and never publish port 8080; (b) application healthcheck executables must exist inside final images (not rely on `curl` if the image omits it); (c) the official Stalwart image healthcheck must be verified against the pinned tag, or a compatible probe explicitly configured; (d) the app's non-root uid/gid must have group-read access to `runtime_secrets`; (e) `backend: internal` may prevent worker/ API from reaching external OAuth/JWKS and webhook destinations—grant minimal controlled egress through a dedicated bridge/egress gateway when these integrations are enabled; (f) the web image must provide the specified server, temp files and executable health check; (g) avoid putting a dynamic/speculative Stalwart variable into the runtime container; all server configuration is applied through its supported plan/API.

**Caddyfile** (`infra/Caddyfile`) must be bundled and validated against both local-only and production hosts:

```caddyfile
{$PUBLIC_SITE} {
    encode zstd gzip
    @api path /api/*
    handle @api {
        reverse_proxy api:3000
    }
    handle {
        reverse_proxy web:80
    }
}

{$MAIL_HTTP_SITE} {
    encode zstd gzip
    reverse_proxy stalwart:8080
}
```

`MAIL_HTTP_SITE` must not advertise a public administration endpoint accidentally. For production, restrict `/admin` through VPN/access rules or use separated management hosts; preserve JMAP/OAuth public discovery paths needed by clients. The Caddy mail-vhost certificate **does not automatically provision SMTP/IMAP certificates** for Stalwart.

### 9.6 Required idempotent `init-secrets` implementation

1. Entrypoint obtains exclusive file lock in the secrets volume (atomic `flock` or compare-and-create) so two Compose invocations cannot race; creates a pending marker and atomic final files (`write tmp → fsync → chmod → rename`).
2. Generate 32–64 CSPRNG bytes separately for `postgres_password`, `session_secret`, `api_key_pepper`, `encryption_key`, `mail_recovery_bootstrap_password`, `mail_admin_initial_password`, `owner_enrollment_token`, and any OAuth/client secret actually required. No default/baked password and no `openssl rand` shell dependency outside the container.
3. All files survive restart/recreate; *do not regenerate* after first successful install. `init-secrets` exits nonzero if volume permissions, generation or integrity checks fail. Never print secret values to stdout or logs; print only success marker and paths/ownership.
4. Set file permissions for known runtime UIDs/GIDs: for example `root:10001` with `0440` and app containers in supplemental group `10001`; database init must be able to read its password. Validate on both amd64 and arm64 images. No shared `0777` volumes, no Docker socket mounts.
5. The initial owner is not registered via unrestricted public `/register`. An owner enrolls using an **operator-only** token, bound to a host-local first-run flow or retrieved through an authenticated shell to the host. Token is one-use, short-lived after first redemption, hashed in persistence, and permanently disabled once owner activation succeeds. Freshly exposed public domains must never permit first-visitor takeover.
6. On state recovery: secret volume lost + populated PostgreSQL/Stalwart volumes = **hard fail** and restoration instructions; NEVER silently reset all secrets. An incomplete deployment can rerun and resume from verified safe checkpoints.

**Reference runtime secret files** (internal only):

```text
/run/postcairn-secrets/
  postgres_password
  session_secret
  api_key_pepper
  encryption_key
  mail_recovery_bootstrap_password
  mail_admin_initial_password
  owner_enrollment_token
  version.json
```

For high-assurance corporate installation, allow mounting externally generated secret files or a secret-manager integration, without requiring the simple installer to use a separate secrets product.

### 9.7 Required `mail-bootstrap` implementation: Stalwart declarative recovery mode

Stalwart 1.x officially supports **recovery-mode declarative deployment**, which is the correct mechanism to remove the manual wizard. References: [declarative deployments](https://stalw.art/docs/configuration/declarative-deployments/), [recovery mode](https://stalw.art/docs/configuration/recovery-mode/), [configuration file](https://stalw.art/docs/configuration/).

**Bootstrap sequence executed automatically by the one-shot `mail-bootstrap` container (implementation pseudocode, not a published executable):**

```text
1  acquire exclusive bootstrap lock; examine stalwart_etc + stalwart_data state
2  if already provisioned with verified compatible version:
       check config.json integrity, account/policy marker and permissions; exit 0
3  if datastore exists but config pointer/secret missing:
       FAIL CLOSED; never overwrite existing mail
4  atomically create /etc/stalwart/config.json:
       {"@type":"RocksDb","path":"/var/lib/stalwart/"}
5  render validated NDJSON plan from POSTCAIRN_MODE / MAIL_DOMAIN / MAIL_HOST
6  start a *temporary Stalwart process in recovery mode* inside container;
       expose HTTP admin only on its isolated Docker network/namespace;
       read recovery password from secret file; DO NOT publish to host
7  wait for recovery JMAP readiness; validate management schema/version
8  run pinned `stalwart-cli apply --file generated-plan.ndjson` using
       recovery credential; inspect exit status and errors
9  provision permanent admin principal, dedicated limited management identity,
       approved service-sending identity, OAuth client (where supported),
       DKIM signing configuration, appropriately scoped policy defaults
10 verify mail settings and identities; stop recovery process, wait for exit;
       write atomic bootstrap-complete marker with schema/image version
11 exit 0; Compose then launches ordinary Stalwart container with NO
       STALWART_RECOVERY_MODE or STALWART_RECOVERY_ADMIN variables
```

**Approved minimal declarative plan shape from Stalwart documentation** (illustrative nonsecret domain; full release plan must include admin and listener objects generated from pinned schema):

```ndjson
{"@type":"upsert","object":"Domain","matchOn":["name"],"value":{"dom-a":{"name":"example.com","certificateManagement":{"@type":"Manual"},"dkimManagement":{"@type":"Automatic"},"dnsManagement":{"@type":"Manual"},"subAddressing":{"@type":"Enabled"}}}}
{"@type":"update","object":"SystemSettings","value":{"defaultHostname":"mail.example.com","defaultDomainId":"#dom-a"}}
```

Do not copy `example.com` into the deployed plan! Renderer escapes fields as JSON (never shell substitution inside NDJSON) and rejects invalid hostnames. For local evaluation choose `example.invalid`; generate safe local config with no outgoing public relay. `stalwart-cli` must be present in the built bootstrap image at a **matching pinned release**; CI should build the image and apply the plan on an empty volume. The bootstrap process must run without permanently enabling recovery administrator credentials: Stalwart documents that `STALWART_RECOVERY_ADMIN`, if left in normal runtime environment, functions as a full-privilege master login. A `mail-bootstrap` completion marker alone is insufficient—verify the actual Stalwart config/store state.

**Upgrades:** Do not reapply an initial plan that resets admin changes. Separate `initial-plan.ndjson` (first-run only) from `managed-policy-plan.ndjson` (declarative operator-approved changes), and guard Stalwart version/schema migrations with compatibility verification and snapshots. A renewed Docker build should never regenerate DKIM keys unconditionally. Database/data-version upgrade is gated by backup and explicit migration compatibility.

### 9.8 First-owner enrollment and initial admin UI

At first successful startup, `/setup` is available **only through an operator-authorized channel**. Two acceptable concrete designs:

- **Preferred:** require an authenticated shell on the Docker host to retrieve a one-time enrollment token via a packaged CLI, e.g. `docker compose exec api node dist/cli/admin.js enrollment-token`. This is a *first-login security operation*, not an installation/bootstrap step. It never starts or configures a service. The token itself must not be logged by daemon/container standard output.
- **Local evaluation:** provide enrollment at `http://127.0.0.1:8088/setup` while the entire web entrypoint remains bound to host loopback. No public browser can claim the initial owner. To administer remotely, use an SSH tunnel, not an unauthenticated world-reachable claim endpoint.

After activation, delete/expire the bootstrap token, configure/require MFA for admins, create a role-scoped operational user for routine queue management and display **Infrastructure Readiness**. The UI must identify whether the system is `locally_operational`, `dns_action_required`, `transport_action_required`, `tls_action_required` or `public_mail_ready`. **Only the last state means it has passed operational send/receive checks, not that every recipient will accept messages.**

### 9.9 Automatic database migrations and worker startup

The `db-migrate` container is mandatory and automatically invoked by Compose; it waits for PostgreSQL readiness and exits 0 only when current schema is validated. No interactive database prompt.

Migration job requirements:

- Run checksum-verified ordered migrations; acquire DB advisory lock; report current/target version without secrets.
- Migrations are idempotent and rerunnable. Guard incompatible/downgrade schemas and require a backup for destructive transformations; do not silently drop data or reset the database.
- On transient DB outage, retry with deadline/backoff; on checksum mismatch fail visibly and prevent API startup.
- DB container creates PostCairn database/user from first-run environment and generated password; the app's migration user should be separate from runtime user when practical, with documented permissions.
- Worker begins only after schema and mail-engine readiness; its `SKIP LOCKED`/leases and idempotency rows preserve work after restart. On uncertain Stalwart handoff it records `submission_unknown` rather than blindly resending.
- Resource exhaustion, database lock contention, or blocked network must not create a second parallel SMTP queue or duplicate-send storm.

`docker compose ps` should eventually show long-running `db`, `stalwart`, `api`, `worker`, `web`, `edge` as running/healthy; `init-secrets`, `db-migrate`, `mail-bootstrap` exit 0 and remain successfully completed. **`docker compose up -d` returning is not proof of full readiness**—readiness is confirmed by live health endpoints and release e2e tests. An appropriate README shows `docker compose ps` as an *optional* diagnostic, not an installation prerequisite.

### 9.10 Public port configuration and mail TLS

| Port | Local evaluation default | Production binding | Notes |
|---|---|---|---|
| 80/tcp HTTP | `127.0.0.1:8088 → edge:80` | `0.0.0.0:80` | HTTP redirect/ACME and local HTTP UI |
| 443/tcp HTTPS | `127.0.0.1:8443 → edge:443` | `0.0.0.0:443` | Public UI/API/JMAP reverse proxy |
| 25/tcp SMTP | `127.0.0.1:2525 → stalwart:25` | `0.0.0.0:25` | Inbound/outbound SMTP (outbound port 25 also needed in host network) |
| 465/tcp SMTPS | `127.0.0.1:2465 → stalwart:465` | `0.0.0.0:465` | Authenticated client submission |
| 993/tcp IMAPS | `127.0.0.1:2993 → stalwart:993` | `0.0.0.0:993` | Conventional client access |
| 587/tcp | Off until configured | Optional | STARTTLS submission |
| 8080/tcp | Private Docker network only | Never public | Stalwart HTTP/JMAP internal and recovery/bootstrap exposure prevention |
| 3000/tcp | Docker edge/backend only | Never public | NestJS API |
| 5432/tcp | Internal Docker backend only | Never public | PostgreSQL |

**TLS is separate:** Caddy's ACME covers browser/API HTTPS. Mail submission/IMAP TLS must be configured in Stalwart using DNS-01 (recommended for one public IP and Caddy owning 443) or an explicit cert-export/reload mechanism. The release bootstrap must not mark SMTPS/IMAPS production ready while presenting the wrong/untrusted certificate. Provider's DNS API integration is optional and must be least-privilege; if absent, UI shows copyable DKIM/MX/SPF/DMARC/MTA-STS/PTR records and a failing readiness checklist until configured.

For queue management specifically, Stalwart's own JMAP management endpoint is internal-only from PostCairn API and the mail-engine management identity has minimal `QueuedMessage`/action permissions. Never expose full recovery credentials to browser or frontend images.

### 9.11 Admin tutorial: DNS and deliverability readiness

1. Enter the verified sender domain and public mail hostname in **Settings → Infrastructure → Domains**. The UI generates or retrieves from Stalwart the authoritative DKIM selector and public value, not a fake sample key.
2. Configure `A` (`mail.<domain>`), `MX` (at the root), SPF TXT with correct senders, DKIM TXT, DMARC TXT, server `PTR` matching SMTP HELO hostname, and appropriate HTTPS records for `webmail`.
3. Verify the VPS has static public IP, inbound and outbound TCP 25 access, forward-confirmed reverse DNS, IPv6 consistency, and an acceptable initial reputation. Prefer fresh dedicated IP rather than shared/contaminated outbound ranges.
4. Set TLS policy (Stalwart certificate + Caddy) and optionally MTA-STS/TLS-RPT, DNSSEC/DANE where operationally supported. Never claim opportunistic SMTP STARTTLS is end-to-end encryption.
5. Run dashboard's **Check DNS & Transport** (automated `dig`, DNS resolver, TLS handshake, remote SMTP self-tests). It must distinguish `record_missing`, `record_mismatch`, `pending_propagation`, `outbound_port_blocked`, `untrusted_certificate`, and `policy_rejected`.
6. Test mail **externally in both directions** with different providers, monitor SMTP queue/logs and `mail_queue_actions`; verify no open relay.

If `POSTCAIRN_MODE=production` is chosen but DNS is not yet ready, do not misrepresent service health: `web_ready=true`, `db_ready=true`, `mail_engine_ready=true`, `public_mail_ready=false`. Queue worker must apply an explicit configured policy to hold outbound API sends or allow a controlled test sender, never silently issue unlimited retries to unreachable destinations.

### 9.12 Queue operator runbook and first-line troubleshooting

**Dashboard:** Admin → Operations → Mail Queue. The summary tiles report `API jobs awaiting submission`, `SMTP queued`, `deferred`, `permanent failures`, `oldest queued age`, `queue processing state`, and `last successful handoff` with a UTC time. Each item is clickable/filterable and never reports a null metric as zero.

**Typical workflow:** open queued message → inspect per-recipient `lastError`, `attempts`, `nextRetry` → click **Diagnose** → fix DNS/SMTP credentials/relay policies/TLS/recipient address → **Retry now** (only eligible messages) → wait for next status or clear error → audit. If the message is permanently rejected, show “correct recipient and submit a new message” rather than endless retries.

**Emergency controls:** `Pause queue` and `Resume queue` require elevated role, confirmation and reason; these change an in-memory upstream state, **which does not survive Stalwart restart**. They are not a substitute for transport configuration or egress firewall controls during critical incidents. Batch cancel/retry must have a max batch size, rate limits and dry-run display. Scoped operators cannot list mail of unrelated domains, regardless of whether Stalwart itself exposes cross-domain queue metadata to the backend service.

**Useful upstream CLI fallback** (inside a trusted operational environment with delegated credentials, **not** commands that must be run during installation):

```bash
# Illustrative operational commands for a pinned Stalwart 1.x CLI.
stalwart-cli query QueuedMessage --where 'recipient@example.net'
stalwart-cli get QueuedMessage QUEUE_ID
stalwart-cli update QueuedMessage QUEUE_ID --field nextRetry=2026-11-23T13:00:00Z
stalwart-cli delete QueuedMessage --ids QUEUE_ID
stalwart-cli create Action/PauseMtaQueue
stalwart-cli create Action/ResumeMtaQueue
```

`nextRetry` timestamp above is illustrative; API must use **current UTC time**. All CLI/API operations need a permissioned mail-engine identity. A queue item deleted after completed delivery cannot be “retried” by updating its former ID. For history, query retained telemetry and delivery logs. Errors and root-cause suggestions in the UI must be explanatory and based on actual SMTP/transport evidence, not guessed from a generic status.

### 9.13 Installation and upgrade command policy

**New installation or ordinary restart:**

```bash
docker compose up --build -d
```

**Optional inspection and diagnostics (not prerequisites to installation):**

```bash
docker compose ps
docker compose logs --tail=100 api worker stalwart
```

**Version upgrades:** pin/test images, back up data before schema or Stalwart upgrades, then use the same `docker compose up --build -d` path. Upgrade logic must detect incompatible schema and **refuse to start without a documented supported migration**; one-command never implies unsafe automatic mail-store conversion. Provide explicit `docker compose down` and `docker compose down -v` data-loss warnings—never recommend the latter in normal runbooks. `docker compose up --build -d` must be repeatable without data loss across container recreation and Docker restarts.

### 9.14 One-command installation automated test plan

CI must provision a new disposable Linux VM with only Docker installed, check out the repository, and run **exactly** `docker compose up --build -d`. The test may execute observation/assertion commands after starting, but must not secretly run a manual initializer or database migration. Verify both amd64 and arm64 in native or correctly emulated integration runners.

| Test | Pass condition |
|---|---|
| Empty checkout, no `.env` | One command builds all custom images and starts complete loopback-bound stack |
| Compose dependency order | Secret init, Postgres, migration, Stalwart bootstrap complete before API/worker readiness |
| First-run admin | No public claim takeover; generated admin/owner credentials are available only through authorized local workflow |
| Database | Schema current, migrations checksum correct, no manual SQL command |
| Stalwart | Datastore + domain + admin + JMAP management identity configured without setup wizard and without persistent recovery variable |
| No existing mail data | All services health/reachability pass; local mailbox/queue test succeeds |
| Production preconfigured domain | Same command; correct HTTP/MTA hostnames and port bindings; certificate/DNS readiness accurately reported |
| Repeat identical command | Data, passwords, user accounts, queue and policy records unchanged |
| DB/migration failure | API not falsely ready; `db-migrate` exits nonzero; clear remediation in logs/dashboard |
| Interrupted secret bootstrap | Re-run resumes idempotently; no partial file reuse or secret regeneration |
| Missing secret volume but existing DB | Fail closed, no silent rotation |
| Restore snapshot | Mailboxes, SMTP queue, app DB, secrets and TLS/ACME state coherent after restore |
| API send and queue trace | One idempotent HTTP send has correlated job/submission/queue records |
| Deferred remote SMTP | Message appears in **Stalwart** queue with accurate last error and next retry |
| Retry/cancel/pause/resume | Permission checks, actual upstream changes, audit and race handling verified |
| Restart while paused | UI reflects paused-state limitations; does not assume pause persists |
| Invalid/public API key | Cannot read or manipulate queue or other tenants' mail |
| No open relay | Anonymous SMTP remote-to-remote denied under all public listeners |
| Internet DNS blocked | Local services still work; public-mail readiness shows actionable failure, not success |

**Release criterion:** It is unacceptable to publish a README that claims one-command installation unless this entire clean-host workflow has been executed against built release artifacts. This file describes what **must be implemented and tested**, not what is already operational today.

---

## 10. Specimen design system and authenticated token sync

### 10.1 Source of truth

**Service:** Specimen  
**Base URL:** `https://specimen.ariaashrafi.com/api/v1`  
**MCP:** `https://specimen.ariaashrafi.com/api/mcp`  
**Authentication:** `Authorization: Bearer ${SPECIMEN_API_KEY}`  
**Response:** documented success envelope `{ "data": ... }`, error envelope `{ "error": {"code": ..., "message": ...} }`  
**Conditional caching:** server returns `ETag` and `X-Content-Version`; use `If-None-Match` for `304`.

Relevant documented endpoints:

| Purpose | Endpoint |
|---|---|
| Test access | `GET /me` |
| Discover brands | `GET /brands` |
| Read brand metadata | `GET /brands/{slug}` |
| Semantic and component tokens | `GET /brands/{slug}/tokens` |
| Token by path | `GET /brands/{slug}/tokens/{path}` |
| Raw machine-readable tokens | `GET /brands/{slug}/tokens.json` |
| CSS custom properties | `GET /brands/{slug}/tokens.css` |
| Tailwind-compatible CSS | `GET /brands/{slug}/tokens.tailwind.css` |
| JS and typings | `GET /brands/{slug}/tokens.js`, `GET /brands/{slug}/tokens.d.ts` |
| Brand usage guidance | `GET /brands/{slug}/guidelines`, `GET /brands/{slug}/guidelines/{page}` |
| Asset metadata | `GET /brands/{slug}/assets` and specific collection/asset paths |
| Token version inventory | `GET /brands/{slug}/token-versions` |
| OpenAPI schemas | `GET /openapi.json` |

PostCairn uses the authenticated `chartaab` exports. The bundled snapshot records the Specimen source, token revision, export hashes and supported appearance modes. [Chartaab provenance](packages/ui/src/chartaab/metadata.json)

### 10.2 Credential policy: three different API keys

| Credential | Owner | Used for | Storage | Public repo? |
|---|---|---|---|---|
| `SPECIMEN_API_KEY` (`dsp_...`) | Design system service account | Fetch styles/assets | Developer environment/CI secret; build-time only | **Never** |
| `pc_live_...` | PostCairn service identity | Send mail via PostCairn REST API | Developer's private application secret store | **Never** |
| Restricted Stalwart credential | Mail-engine service principal | JMAP administrative actions | Docker secret/secret manager | **Never** |

The owner supplied a concrete `dsp_` key in an earlier message. Because it has been shared outside its secure secret store, **rotate it using [Specimen Settings → API tokens](https://specimen.ariaashrafi.com/settings/tokens)** before deployment. The replacement should be **read-only** for ordinary token builds. A public Markdown specification or committed `.env` containing a real bearer key would make the open-source project materially less safe.

Enter the read-only key at the hidden prompt and verify the bundled snapshot against Specimen.

```bash
printf 'Specimen key: '
read -rs SPECIMEN_API_KEY
printf '\n'
export SPECIMEN_API_KEY
pnpm design:sync --check
unset SPECIMEN_API_KEY
```

Before a public release, **remove all CLI shell-history leaks, CI log exposure and leaked token copies**. Use a CI secret named `SPECIMEN_API_KEY`; never prefix it with `VITE_`, `NEXT_PUBLIC_`, or any browser-exposed environment-variable convention.

### 10.3 Token integration principles

- **Specimen is authoritative** for colors, typography, spacing, radii, borders, shadows, semantic statuses and interactive component states.
- Design-token values are **not hard-coded** in React components or Tailwind config.
- Pull tokens at build time with an allowlisted HTTPS endpoint, authenticate only server-side, write generated style assets to an explicit generated directory, and verify required semantic contracts before compiling.
- Record `ETag`, `X-Content-Version` and pinned brand/version metadata in build provenance, **not** the token value.
- Support **light, dark, high contrast and reduced motion** only if compatible tokens/variants are available; if the design system does not define one, document missing coverage and require design approval instead of inventing official values.
- Follow Specimen brand guidelines for typography, iconography, components, logos, tone and accessibility. Store images as authorized assets and verify their license for inclusion in an open-source repository.

Proposed semantic contract that the real Specimen brand should supply or be explicitly mapped to:

```text
color.background.canvas
color.background.surface
color.background.elevated
color.text.primary
color.text.secondary
color.text.inverse
color.border.default
color.border.focus
color.action.primary.background
color.action.primary.text
color.status.success
color.status.warning
color.status.danger
font.family.body
font.family.mono
font.size.body
font.size.heading
space.1 ... space.n
radius.sm / radius.md / radius.lg
shadow.popover
motion.duration.short / motion.duration.medium
```

**These paths are a target integration contract, not asserted to exist in Specimen today.** Add a mapping layer when actual token names differ; never silently fill missing required semantics with guessed brand values.

### 10.4 Build-time token-sync script

Implement `packages/specimen/scripts/sync.mjs`. This practical reference fetches the real CSS and JSON and preserves `ETag`. It **fails closed** on unexpected formats instead of writing HTML/error payloads into the UI bundle.

```js
// packages/specimen/scripts/sync.mjs (Node >= 20)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const base = process.env.SPECIMEN_BASE_URL ??
  'https://specimen.ariaashrafi.com/api/v1';
const key = process.env.SPECIMEN_API_KEY;
const slug = process.env.SPECIMEN_BRAND_SLUG;
const out = join(process.cwd(), 'packages/ui/src/generated');

if (!key || !slug || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) {
  throw new Error('Set SPECIMEN_API_KEY and a valid SPECIMEN_BRAND_SLUG');
}

await mkdir(out, { recursive: true });

async function sync(ext, filename) {
  const target = join(out, filename);
  const etagPath = `${target}.etag`;
  const priorTag = await readFile(etagPath, 'utf8').catch(() => null);
  const priorData = await readFile(target).catch(() => null);
  const headers = { Authorization: `Bearer ${key}` };
  if (priorTag && priorData) headers['If-None-Match'] = priorTag;

  const response = await fetch(
    `${base}/brands/${encodeURIComponent(slug)}/tokens.${ext}`,
    { headers, redirect: 'error', signal: AbortSignal.timeout(20000) }
  );
  if (response.status === 304 && priorData) return;
  if (!response.ok) throw new Error(`Specimen ${ext}: HTTP ${response.status}`);

  const type = response.headers.get('content-type') ?? '';
  const body = await response.text();
  if (body.length > 5_000_000) throw new Error('Token response exceeds limit');

  let content = body;
  if (type.includes('json')) {
    const parsed = JSON.parse(body);
    if (parsed?.error) throw new Error(`Specimen API error: ${parsed.error.code}`);
    const data = Object.hasOwn(parsed, 'data') ? parsed.data : parsed;
    if (ext === 'css') {
      if (typeof data === 'string') content = data;
      else if (typeof data?.css === 'string') content = data.css;
      else throw new Error('Unexpected Specimen CSS response schema');
    } else {
      content = JSON.stringify(data, null, 2) + '\n';
    }
  } else if (ext === 'json') {
    // A json-designated endpoint must not silently return HTML or CSS.
    JSON.parse(body);
  } else if (!type.includes('css') && !body.includes(':root')) {
    throw new Error(`Unexpected CSS content type: ${type}`);
  }

  await writeFile(target, content, { mode: 0o644 });
  const tag = response.headers.get('etag');
  if (tag) await writeFile(etagPath, tag, { mode: 0o644 });
  const version = response.headers.get('x-content-version');
  process.stdout.write(`${filename}: synced (${version ?? 'version not supplied'})\n`);
}

await sync('css', 'specimen.tokens.css');
await sync('json', 'specimen.tokens.json');
```

**Implementation review required:** check actual `tokens.css` response serialization from the authenticated OpenAPI/spec and adjust envelope handling as necessary. Validate CSS using a parser (not only the simplistic content heuristic above); ensure the JSON structure satisfies the typed schema. Avoid trusting the response merely because it is authenticated—tokens and assets can still contain unsafe CSS URLs or unintended dependencies. For stronger content integrity, maintain an allowlisted brand, endpoint, artifact hash and approval workflow.

Invoke it with:

```bash
SPECIMEN_BRAND_SLUG=your-brand-slug npm run design:sync
# The package script should execute:
# node packages/specimen/scripts/sync.mjs
```

UI entrypoint:

```ts
// apps/web/src/main.tsx
import '@postcairn/ui/generated/specimen.tokens.css';
import './app.css';
```

Map actual exported CSS variables into component slots through a small typed **token adapter** once their real names are known. A component should refer to semantic variables, never to copied hexadecimal colors from a screenshot. Preview all critical states in Storybook and test contrast. Use automated screenshot diffs for light/dark themes.

### 10.5 Layout and visual language

**Information architecture:**

```text
Sign in
├── Mail
│   ├── Inbox / Sent / Drafts / Junk / Trash / custom folders
│   ├── Search / filters
│   └── Compose / attachments / signature
├── Contacts (P1)
├── Settings
│   ├── Identity / signatures
│   ├── Security / sessions / MFA information
│   └── Filters / forwarding / vacation replies
└── Admin (permissioned)
    ├── Overview
    ├── Domains + DNS checks
    ├── Users / groups / aliases
    ├── Service identities + API keys
    ├── Policies + spam / transport
    ├── Queues + delivery diagnostics
    ├── Audit + security
    └── System / backup / appearance
```

**Webmail desktop:** utility rail + folder column + list + reading pane; compose in modal or dedicated route. **Mobile:** folders drawer, message list and message detail as separate views. All keyboard shortcuts optional with a discoverable cheat sheet and conflict avoidance. Show critical destructive actions with confirmation/undo where possible.

**Admin:** compact data-dense tables, search, filters, bulk actions with explicit confirmation, permissions-aware buttons, status explanations with contextual help; never make DNS failure appear as a green success just because a record was copied.

**Component package:** `Button`, `Input`, `Select`, `TextArea`, `Dialog`, `Drawer`, `Tabs`, `Table`, `DataGrid`, `DropdownMenu`, `Toast`, `Badge`, `Tooltip`, `EmptyState`, `LoadingSkeleton`, `CodeSnippet`, `SecretRevealOnce`, `DnsRecord`, `MessageRow`, `MessageViewer`, `ComposeEditor`, `PolicyBuilder`, `AuditEvent`. Design accessibility and error states from day one.

### 10.6 Design-token release policy

- CI fetches with a **read-only** Specimen token, pins/records the content version and validates mandatory semantic variables.
- If CI must run without network/Specimen access, support a **previously approved, committed generated-token artifact** only when its redistribution is authorized and its hash is pinned. Never silently substitute a guessed fallback.
- Design-token changes produce a preview environment, visual regression report and approval gate.
- Do not ship the bearer token, its prefix/suffix, account metadata, private design guidelines or internal brand assets in the browser bundle.
- For agent workflows, prefer a read-only Specimen MCP session at `https://specimen.ariaashrafi.com/api/mcp`, but do not permit arbitrary write access in CI. Follow the provider's review/approval rules.

---

## 11. Backend implementation tutorial

### 11.1 Bootstrap backend

**Stack:** NestJS + Fastify adapter, TypeScript `strict: true`, PostgreSQL via Prisma/Drizzle (choose one), `pg-boss` or equivalent jobs, OpenAPI plugin, Zod or class-validator consistently (avoid schema drift). Enforce endpoint-scoped DTO schemas and central exception mapping.

**Initial modules and implementation order:**

1. `ConfigModule`: parse env + read `*_FILE` secrets; schema validation; forbid unknown staging/production flags.
2. `HealthModule`: live, ready, upstream version, DB migration status; no credentials or system details on public endpoint.
3. `AuthModule`: OAuth discovery, state/PKCE, session cookies, CSRF and logout/revocation.
4. `StalwartJmapModule`: transport over fixed upstream URL, auth context (user vs operator), timeouts, schema validations, error normalization, telemetry.
5. `MailboxBffModule`: authenticated user JMAP methods; server-side allowlist; stream attachments; no management namespace.
6. `DomainsModule` and `UsersModule`: domain/user CRUD through current `x:Domain`/`x:Account` management interfaces; authorization and audit.
7. `PolicyModule`: typed policy schema, revision history, dry-run and reconciler; no arbitrary raw expression injection from browser.
8. `ApiKeyModule`: CSPRNG, HMAC verifier, limits, scoped authorization, rotation/revocation.
9. `SendModule`: validate → idempotency transaction → durable queue → JMAP send with service identity.
10. `OpsModule`: DNS test, queue status, TLS checks, metrics and diagnostic reporting.

**Service abstractions:**

```ts
export interface MailboxProvider {
  listMailboxes(user: UserContext): Promise<Mailbox[]>;
  listMessages(user: UserContext, query: MessageQuery): Promise<MessagePage>;
  getMessage(user: UserContext, id: string): Promise<MailMessage>;
  submitMessage(user: UserContext, input: SubmitInput): Promise<SubmissionResult>;
}

export interface MailAdministrationProvider {
  createUser(ctx: AdminContext, input: CreateUserInput): Promise<UserRef>;
  updateUser(ctx: AdminContext, id: string, patch: UserPatch): Promise<void>;
  listDomains(ctx: AdminContext): Promise<DomainRef[]>;
  applyPolicy(ctx: AdminContext, change: ValidatedPolicyChange): Promise<PolicyResult>;
}

export interface EmailSendingProvider {
  submitAuthorizedServiceMail(
    service: ServiceContext,
    message: ValidatedServiceMessage
  ): Promise<SubmissionResult>;
}
```

A Stalwart adapter implements the above; REST API contracts do not expose raw JMAP objects except an expressly named compatibility endpoint. Use the current Stalwart **JMAP management API**, not legacy `/api` admin calls from older examples.

### 11.2 JMAP integration

1. Fetch and validate the session resource (`/.well-known/jmap` or configured URL); follow only a **trusted allowlist** of advertised hosts/paths.
2. Declare capabilities needed for operations (`urn:ietf:params:jmap:core`, `urn:ietf:params:jmap:mail`, and for admin only `urn:stalwart:jmap` as published by current upstream docs).
3. Implement mailbox/message operations (`Mailbox/get`, `Mailbox/query`, `Email/get`, `Email/query`, `Email/set`, `EmailSubmission/set`) against current RFC and Stalwart versions; validate limits and error objects.
4. Implement attachment upload/download using session-advertised upload/download URLs, again host allowlisted and identity-scoped.
5. Use JMAP change state and push/websocket features when available; polling with exponential backoff otherwise.
6. Implement retries only for safe/idempotent operations; non-idempotent email submission requires reconciliation.
7. Detect and surface protocol capability/permission mismatches rather than silently falling back to privileged credentials.

**Security:** user JMAP forwarding must reject management namespace methods even if the upstream server would deny them. The admin adapter should explicitly list permitted management object types and methods; never expose a generic `POST /admin/jmap` accepting arbitrary caller-supplied JSON.

### 11.3 Admin operations and optimistic concurrency

For a user-disable operation, check admin role/domain → read current upstream object → calculate typed patch → update through management JMAP → verify resulting `disabledPermissions` → revoke associated PostCairn sessions/keys → append audit event. If one side fails, show a **partial state** and reconcile; do not report success for a half-applied ban. Use version/revision tokens when upstream supports them.

### 11.4 API key guard pseudocode

```ts
async function authenticateApplicationKey(raw: string, sourceIp: string) {
  // `pc_live_` identifies PostCairn, not a Stalwart or Specimen credential.
  if (!raw.startsWith('pc_live_')) throw unauthorized();
  const { keyId, secret } = parseKeyFormat(raw); // constant-time verification follows
  const record = await keys.findByPublicId(keyId);
  if (!record || record.revokedAt || isExpired(record.expiresAt)) throw unauthorized();

  const pepper = await secrets.read('api-key-pepper');
  const candidate = hmacSha256(pepper, secret);
  if (!timingSafeEqualFixedLength(candidate, record.verifier)) throw unauthorized();
  if (!ipPolicyAllows(record, sourceIp)) throw forbidden();
  await enforceAtomicQuotasAndConcurrency(record);
  return { serviceIdentityId: record.serviceIdentityId, scopes: record.scopes,
           allowedFrom: record.allowedFrom, keyId: record.id };
}
```

The exact key encoding must contain a nonsecret identifier and unpredictable secret material and be regression-tested. Rate-limit **invalid** key guesses by IP/source before full database work, and avoid timing-based existence leaks where practical. Never log `raw`.

### 11.5 Background processing

- `accepted` jobs entered transactionally with the idempotency record.
- Worker validates key/identity status **again at send time** so a revoked key prevents not-yet-submitted jobs (policy: queued jobs for revoked keys are cancelled by default).
- Worker uses bounded retries with jitter and dead-letter finalization, backpressure under upstream failure.
- Store sent-message reference, upstream correlation and timestamps; retry on `429`/temporaries as documented.
- Incoming bounces may be parsed only through a safe separate mailbox/workflow. No guarantees that all remote delivery events are available.
- Queue monitor supports privileged pause, resume, retry and quarantine. Manual retries must be audited.

### 11.6 Error handling and telemetry

Standard application errors:

```json
{
  "error": {
    "code": "SENDER_NOT_ALLOWED",
    "message": "The API key cannot send from this address.",
    "details": {"from": "alerts@example.com"}
  },
  "request_id": "req_01J_EXAMPLE"
}
```

Metrics: HTTP latency/status by route (not recipient), authorized send rate, key rejection count, queue depth, oldest-job age, upstream JMAP error categories, token refresh failures, database connection pool, DNS health, SMTP delivery outcomes, TLS expiry, disk space and failed backup age. **No mail subject/body/recipient address in default metric labels.** Logs use structured JSON, redaction and trace IDs; allow a support diagnostic bundle with explicit admin confirmation and automatic scrubbing.

---

## 12. Frontend implementation tutorial

### 12.1 Technology choices

React + Vite for a static SPA; TanStack Router for role-bound routes; TanStack Query for cache invalidation; Zod for runtime schemas; Tailwind CSS backed by **actual** generated Specimen CSS variables; accessible headless primitives; Lexical or TipTap as a compose editor **only after** defining safe HTML serialization and sanitization. Prefer a simpler plain-text composer for the first end-to-end security slice.

The UI does not receive the API key pepper, upstream service-management token or Specimen API key. A webmail user's OAuth tokens live in server-side session storage when using the selected BFF design.

### 12.2 Feature slices

**Slice 1: auth + shell.** Login, callback, session check, roles, navigation, loading/error states, 401 recovery and logout. Visual tokens are applied before designing custom components.

**Slice 2: read mail.** Folders and unread counts → message list → read plaintext/sanitized HTML → attachment streaming → mark read/unread. Prove that users cannot request others' message IDs.

**Slice 3: compose.** Address chips, validation, draft autosave, file attachment streaming, send status with optimistic UI only after server confirmation, server-side idempotency and clear feedback on uncertain submissions.

**Slice 4: admin.** Domain table, DNS wizard, user management, disable and quotas, aliases, invite flows, service-account and key creation with *show-once* dialog, audit page.

**Slice 5: policy editor.** Type-safe rules as structured forms, approval and dry-run display, limitations when upstream rules are not expressible, rollback and conflict errors.

### 12.3 UI security and performance

- Do not embed raw untrusted message HTML in a privileged application DOM.
- Do not render external images on message open by default; user approval per message/sender can be supported.
- Configure CSP and restrictive attachment downloads; sanitize file names.
- Clear caches and revoke tokens on logout, user switch, privilege reduction and key recovery.
- Store preferences (theme, density, pane split) locally only when not sensitive; never cache mail bodies indefinitely without explicit offline-mode design.
- Virtualize large inboxes; server-side search; demand-driven attachment fetch; limit concurrent JMAP calls.
- Keyboard/screen reader QA, RTL layout tests and theme contrast validation.

### 12.4 UI examples to build and test

**Admin DNS setup wizard:** domain input → domain ownership proof → DNS table with copy buttons → test in authoritative DNS → enable inbound/outbound → verified status. Clearly identify actions outside application's control such as PTR and firewall changes.

**API key modal:** label + service mailbox + scopes + quota + expiry + IP allowlist → confirmation → reveal `pc_live_...` exactly once → example `curl` with placeholder only → audit event → always-visible revoke button. Key strings must not appear in analytics events.

**Mail policy screen:** typed sections for inbound and outbound, explain how policy maps to Stalwart object fields, warn if a feature is unavailable in selected edition, offer compare/revision history and rollback.

---

## 13. Customizable rules and policy engine

**Guiding principle:** PostCairn does **not** invent a second mail-delivery decision engine. The UI stores declarative rules and translates supported ones into Stalwart configuration objects or user Sieve scripts. Unsupported features appear as **not available** rather than being accepted but ignored.

### 13.1 Policy groups

| Area | Examples | Enforcement point |
|---|---|---|
| Authentication | Login throttling, allowed networks, session expiry | PostCairn + Stalwart security controls |
| Inbound anti-spam | Spam score thresholds, quarantine policy, safe/deny lists | Stalwart spam filter |
| Outbound | Permitted senders, max recipients, message rate, domains, smart host | PostCairn API + Stalwart MTA |
| User limits | Mailbox size, max message, max attachment, quotas | Stalwart + API pre-validation |
| Message processing | Vacation response, forwarding, folder classification | Sieve where available |
| API sending | Scopes, quotas, IP restrictions, key lifetime | PostCairn gateway |
| Encryption | TLS policy, user encryption-at-rest option | Stalwart; deployment certificates |
| Retention | Trash and Junk cleanup, logs, backup retention | PostCairn exposes the installation's Stalwart Trash and Junk retention period. Saved messages and their attachments share a retention period. Log and backup retention are managed separately. |
| Scheduled mailbox actions | Apply a quota change or deactivate a mailbox at a specified time | PostCairn checks scope and mailbox eligibility at execution, records the result, and allows cancellation while pending. |
| Security events | Alert thresholds, lockout, disable sending | PostCairn + mail engine |

### 13.2 Type-safe rule schema

```json
{
  "id": "pol_outbound_recipients",
  "scope": {"type": "domain", "value": "example.com"},
  "version": 4,
  "enabled": true,
  "priority": 100,
  "when": {
    "type": "sender_in_group",
    "group_id": "grp_automation"
  },
  "then": {
    "type": "limit_external_recipients",
    "max_per_message": 10
  }
}
```

This is **PostCairn's own API schema**, not a claim that Stalwart accepts it verbatim. Implement an adapter with an explicit mapping table, static validation, unit tests and a capability matrix. Do not allow arbitrary administrator-provided JavaScript execution, SQL, regular expressions without safe bounds, or unreviewed MTA expression injection.

### 13.3 Precedence and safety

Order of evaluation: legal/security minimums → installation policy → domain policy → group policy → user preferences. A narrower rule cannot weaken mandatory TLS, authentication or sender restrictions. Document collision resolution, priority, audit and rollback. Add a safe preview with sample message metadata (redacted) before a rule becomes active. Keep revision-aware admin writes and a list of pending drift/conflicts with upstream settings.

---

## 14. Corporate integrations and extension points

1. **LDAP/Active Directory:** supported where upstream directory capabilities permit; separate identity reference from mailbox data. Define user lifecycle mapping and account disable semantics.
2. **OIDC/SSO:** integrate existing identity providers using standards; verify upstream group→role mapping and enforce admin MFA upstream/app-side.
3. **Webhooks:** allowed notification events via signed payloads and retriable delivery, without mail content by default.
4. **SMTP relay:** outbound smart host per domain or deployment with clear delivery/privacy implications.
5. **DNS provider adapters:** optional Cloudflare/Route 53/etc. via tightly scoped API keys; no hard requirement on a particular DNS vendor.
6. **SIEM:** structured security audit export to syslog/HTTP under explicit authorization and retention controls.
7. **Malware scanning:** optional engine with measured performance, timeout and quarantine behavior.
8. **Storage:** Stalwart's supported stores can be considered for scale; migration from embedded RocksDB requires a separately tested plan.
9. **Configuration as code:** `postcairn admin export-policy`/`import-policy` tooling in a later phase; exports must redact secrets and use schema versioning.
10. **Email templates:** restricted approved HTML/text templates for service identities and per-domain sender management (P1).

**Anti-feature-creep:** Calendars, contacts, groupware, archiving and CRM plugins should not delay the core deliverability, security and REST send API. Reuse upstream protocol support when adding them, rather than duplicating all data.

---

## 15. Observability, maintenance, backup and recovery

### 15.1 Minimum operational signals

- HTTP/API availability and latency, OIDC failures, DB migrations and worker leases.
- SMTP connectivity, queue age, retry/failure rate, transient bounce spikes, anti-spam activity, DMARC and TLS-RPT report trends.
- Mail volume growth, PostgreSQL disk, mailbox disk, process restarts, certificate expiry and backup freshness.
- Key issuance/revocation, suspicious volumes, role changes, disabled-user login attempts and policy drift.

**Alerts:** mail queue blocked > threshold, TLS cert expires soon, disk free below threshold, DB unavailable, last verified backup older than policy, outbound error spike, unexpected successful use of revoked credentials (should be impossible). Thresholds are configurable and backed by realistic baselines.

### 15.2 Backups

Required datasets: Stalwart configuration volume, Stalwart mail database/blob volume, PostgreSQL database, application configuration (without embedding secrets into public snapshots), necessary encryption material and DNS/ACME records where appropriate.

- Treat hot-copying live RocksDB files with `tar` as **unsafe without a documented consistent snapshot mechanism**. Follow supported Stalwart backup/export instructions or use coordinated quiesce/snapshot operations.
- PostgreSQL backup with `pg_dump` or managed physical backup/WAL archival depending on RPO/RTO needs.
- Use encrypted off-host backup repositories (e.g., restic/borg), separate credentials, lifecycle policy and immutable/offline copies where possible.
- Specify actual RPO/RTO with each operator; planning targets could be **RPO 24 h** and **RTO 4–8 h** for a small business, but they are not guarantees until restore drills demonstrate them.
- Run scheduled **restore to isolated disposable infrastructure**. Verify message count, sample messages, account authorization, DKIM keys, certs, sending policies, app API key verifiers and audit continuity.
- Maintain a separate disaster recovery credential recovery plan so encrypted backups remain accessible if the main host is lost.

### 15.3 Upgrades

No unreviewed auto-updates of core mail components. Upgrade procedure: read release notes → stage a copy/fixture dataset → check upstream JMAP compatibility → backup/snapshot → apply schema migrations → pull pinned image digests → restart in controlled order → smoke tests → monitor rollback window. Stalwart major/feature releases may change schemas; maintain compatibility fixtures. Rollbacks involving mailbox data format changes may require **restoration**, not simply old image tags.

### 15.4 Runbooks

Document standard response to: inbound 25 blocked, missing PTR, failing DNS, stolen API key, over-quota mailbox, TLS renewal failure, compromised user, malicious attachment, spam outbreak, queued mail backlog, database corruption, lost root credential, expired backup and external relay reputation failure. Each runbook should contain detection, immediate containment, forensics/log retention, recovery and customer notification requirements.

---

## 16. Build, CI/CD, artifacts and GitHub release discipline

### 16.1 Platforms

Server deployments target **Linux x86_64 and Linux ARM64** where all pinned image architectures exist and pass tests. The web app itself works in modern desktop/mobile browsers; no native Windows/macOS installers are required for a browser webmail service. Administrative development can take place on macOS/Windows via Docker, but production mail transport needs a reachable Linux server and suitable IP/networking.

### 16.2 Images and tags

Publish versioned OCI multi-platform images:

```text
ghcr.io/ORG/postcairn-web:1.0.0
ghcr.io/ORG/postcairn-api:1.0.0
ghcr.io/ORG/postcairn-worker:1.0.0
```

Use `docker buildx build --platform linux/amd64,linux/arm64` **only after** native runner tests. Multi-architecture manifests do not prove images work on ARM. Provide immutable digests in release compose assets and signature attestations.

### 16.3 Pipeline

1. Lint, typecheck, unit tests, OpenAPI schema checks, generated contract parity.
2. Specimen token sync via secret on trusted CI runners; schema/style/contrast validation; never echo token.
3. Build web/API/worker containers using pinned base images; generate SBOM.
4. Dependency, container and secret scanning; static appsec (including webhook SSRF and stored XSS rules).
5. Container integration on amd64 and arm64: Stalwart setup fixture, DNS test resolver, Postgres, backend, webmail.
6. SMTP/IMAP/JMAP interoperability tests, `mail.send` API idempotency, no-open-relay and cross-user authorization tests.
7. End-to-end browser tests and visual/accessibility regressions.
8. Canary/staging mail domain tests **without sending unapproved live traffic**; controlled public deliverability testing on owned addresses.
9. Sign images and source tag; publish release notes, migration guide, compatible Stalwart versions, Compose bundle, checksums and provenance.

### 16.4 `.gitignore` essentials

```gitignore
.env
.env.*
!.env.example
infra/secrets/
**/*.pem
**/*.key
*.p12
*.pfx
node_modules/
dist/
coverage/
*.log
```

These patterns are defense in depth, **not** sufficient for secret management; `.pem` exclusions can hide test fixtures, so establish explicit fixture policy. Enable repository push protection and secret scanning.

### 16.5 Version compatibility matrix

For every release, publish: Stalwart image digest + schema capabilities, Postgres major, Docker/Compose minimum, tested Linux architectures, Caddy version, Node runtime/build versions, supported OIDC configurations, supported Specimen token schema. No production release is complete without an end-to-end installation from published artifacts on a clean VM.

---

## 17. Implementation roadmap and milestones

### Milestone M0 — feasibility and security spike

**Deliverables:** Standalone Stalwart instance on own testing domain, real inbound/outbound mail, verified SPF/DKIM/DMARC/PTR/TLS, JMAP user auth and management account capability, legal review of Community/Enterprise feature matrix, authentic Specimen token sync and mapping.

**Exit:** No open relay; external delivery confirmed; version-specific `x:Account`/`x:Domain` integration test; all required design tokens resolved or explicitly mapped.

### Milestone M1 — foundation and one-command installation

Full root-level Compose + idempotent init-secrets + automatic migrations + recovery-mode Stalwart declarative provisioning + Caddy + PostgreSQL + API + worker + web; secure auth/session shell, UI themes, roles, audit, health dashboards and complete clean-VM tests. **Exit:** a brand-new host needs only `docker compose up --build -d` to run the whole stack. Repeating this command preserves secrets, accounts, mail and configuration. A missing DNS entry is a diagnosed external condition, not a failed database install.

### Milestone M2 — usable webmail

Mailbox list, message read/search, safe HTML, draft/compose, attachment stream, send/receive and mobile responsive UI. **Exit:** independent internal and external mail exchange, browser/IMAP interoperability, cross-account denial tests.

### Milestone M3 — admin, mail queue and policies

Domain and DNS wizard, user and alias management, suspend/unblock, quotas, policy revisions, **full two-layer queue console (PostCairn submission jobs + Stalwart SMTP queue), per-recipient error inspection, retry/reschedule/cancel/pause/resume with operator audit**, and security view. **Exit:** offboarded user cannot access mail via browser, JMAP, SMTP or API.

### Milestone M4 — public send API

Service identities, key lifecycle, sender allowlists, atomic quotas, durable idempotency, worker, message status, signed webhooks (optional), SDK/OpenAPI and examples. **Exit:** key theft/revocation/abuse/cross-sender test suite passes; no duplicate sends in simulated failures beyond acknowledged, documented limitations.

### Milestone M5 — production hardening

Restorable backups, certificate renewal test, monitoring, malware handling decision, admin MFA strategy, incident runbooks, upgrade procedure, multi-platform Linux OCI builds, supply chain scans and security assessment. **Exit:** clean-server release acceptance matrix in §18 passes.

**Prioritization:** Deliver M0–M2 first to learn actual JMAP and mail UX constraints. The unique product advantage (scoped API keys, admin customization, DNS guidance) lives in M3–M4. Do not spend initial months implementing a proprietary SMTP server or Kubernetes before proving deliverability and the send API.

---

## 18. Acceptance criteria and adversarial test matrix

### 18.1 Functional tests

| Scenario | Required outcome |
|---|---|
| Clean Linux VM install | **Only** `docker compose up --build -d`; automated secrets, database, migrations, mail bootstrap, API, worker and UI; no manual wizard or separate service command |
| Idempotent reinstall | Repeating same Compose command preserves mail, domains, database, jobs, owner credentials and queue |
| Missing DNS or blocked SMTP | Services remain locally functional; admin readiness clearly flags external conditions; do not claim deliverability |
| Two queue layers | API submission jobs distinct from Stalwart queued messages; correlation and statuses accurate |
| Deferred mail delivery | Admin can inspect queue, recipient error/attempts/next retry and safely reschedule |
| Queue cancel and pause/resume | Role-scoped, audited, upstream-confirmed actions; restart/pause behavior correctly communicated |
| Add and suspend a mailbox | State persists and all sign-in/submission paths enforce suspension |
| Multiple domains (same organization) | Correct routing, aliases, quotas, domain-admin boundaries |
| External inbound/outbound | SMTP transport works with correct DNS auth and TLS |
| Webmail | Inbox, search, preview, compose, drafts and attachments work consistently |
| Wrong API-key sender | `403`, no upstream submission |
| Revoked key | `401` immediately; pending work obeys documented revocation policy |
| Rate/size limit | `429`/`413` with explicit explanation; no send |
| Replayed idempotency key | Same job ID; no second intentional submission |
| Uncertain upstream send state | Marked unknown; reconciliation instead of blind duplicate retry |
| Admin policy edit | Validated, versioned, applied, verified, auditable and reversible |
| DNS wizard | Real records shown; incorrect/missing PTR and DKIM accurately reported |
| Design system | Authenticated token sync, version metadata and light/dark accessible components |
| Backup and restore | Account/mailbox/API metadata fully restored; no credentials leaked |
| arm64 deployment | Native `linux/arm64` images boot and pass smoke tests |

### 18.2 Security tests

- Anonymous SMTP connection cannot relay arbitrary sender→external recipient; submission requires authorized identity and cannot spoof an unbound `From`.
- Regular user cannot invoke Stalwart management JMAP `x:` methods through the BFF.
- Cross-user folder/message/attachment IDs always denied, including time-of-check/time-of-use and cached states.
- Malicious HTML emails with scripts, event handlers, links, external images and CSS exfiltration attempts remain inert and do not gain app origin privileges.
- CSRF against admin and user mutations fails; session cookies lack JavaScript access; OAuth state/PKCE and redirect checks work.
- API key brute-force/rate limits, timestamp boundaries, revocation races, password guessing and session fixation tests.
- Webhook SSRF through redirects, DNS rebinding, internal IPs and IPv6 literal addresses is blocked.
- Port scan reveals no public PostgreSQL, internal JMAP bootstrap listener, worker or API admin credential service; **local mode binds all entry ports to loopback**.
- Fresh-install owner enrollment cannot be claimed by a public unauthenticated visitor; recovery master credential is absent from steady-state Stalwart process.
- Queue APIs reject normal developer-send keys and enforce domain/role scoping even if underlying Stalwart management identity can see the whole queue.
- Secret-init interrupted/missing-volume recovery does not regenerate secrets, reset DKIM keys, rewrite users, or expose passwords in logs.
- Cert renewals tested, TLS hostname verified on both mail and web listeners.
- Hostile files/archives do not cause unbounded memory/CPU or access to host file system.
- CI artifacts, images, source maps, HTML bundles and logs contain **no** `SPECIMEN_API_KEY`, `pc_live` secrets, Stalwart admin tokens or DB passwords.
- Upgrade and rollback tests cover data format and schema migration, not just container restart success.

### 18.3 Release gate

No `v1.0.0` release while the **one-command clean-host E2E**, queue inspection/manual-control E2E, P0 feature, secret-handling invariant, external mail-flow test, disk/restore drill, certificate validation or no-open-relay test is unresolved. A README must say exactly which security features are active by default versus optional/unimplemented.

---

## 19. Operating costs, trade-offs and limitations

**Main costs:** always-on VPS with static IP, durable SSD/mail storage, offsite encrypted backups, domains/DNS service, monitoring, optional outbound relay and operational time. For email, **maintaining safe deliverability is a continuing operations responsibility**—it cannot be packaged entirely into Docker Compose.

| Decision | Benefit | Cost/trade-off |
|---|---|---|
| Stalwart all-in-one | Fewer protocol components, current JMAP, less mail engineering | Vendor/project compatibility, AGPL licensing, paid enterprise-only feature checks |
| React/Vite static frontend | Fast and small UI deploy | Nontrivial custom webmail and HTML sanitization effort |
| NestJS/Fastify control plane | Clear modular API and familiar developer experience | More app runtime than using mail engine WebUI alone |
| Postgres transactional jobs | No extra queue broker at small scale | Must design leases, retries, idempotency and cleanup carefully |
| App-owned send API | Key scopes and corporate policy control | Creates public abuse surface needing strong controls |
| Caddy HTTP edge | Easy web certificates and routing | SMTP/IMAP certs need **separate** automation |
| Docker Compose | Easy to deploy and debug | No automatic multi-host failover or storage replication |
| Specimen token sync | One design authority for UI | Requires secret and versioned token access at build time |

**Not guaranteed by default:** strict multi-tenant isolation, message E2EE, antivirus coverage, legally compliant retention, mailbox legal hold, inbox placement, high availability, zero downtime upgrades and exactly-once delivery. These require explicit engineering and tests.

---

## 20. Authoritative references and developer reading

The following publicly available sources were consulted for implementation direction. Read their **version-specific** documentation when building; third-party APIs and capabilities can change.

### Mail engine, admin and packaging

- [Stalwart declarative deployments / recovery-mode bootstrap](https://stalw.art/docs/configuration/declarative-deployments/) — idempotent one-shot automated configuration rather than manual wizard.
- [Stalwart recovery mode](https://stalw.art/docs/configuration/recovery-mode/) — internal first-run provisioning and master-credential retirement.
- [Stalwart MTA queue management](https://stalw.art/docs/mta/management/) — view, retry, reschedule, cancel, pause/resume.
- [Stalwart QueuedMessage JMAP methods](https://stalw.art/docs/ref/object/queued-message/) — fine-grained permissions and field schema.
- [Docker Compose startup ordering](https://docs.docker.com/compose/how-tos/startup-order/) — `service_healthy` and `service_completed_successfully`.


- [Stalwart — Overview](https://www.stalwart.email/docs/)
- [Stalwart — Docker installation](https://www.stalwart.email/docs/install/platform/docker/)
- [Stalwart — Management via JMAP](https://www.stalwart.email/docs/management/)
- [Stalwart — Schema and object reference](https://www.stalwart.email/docs/ref/)
- [Stalwart — Account management](https://www.stalwart.email/docs/auth/accounts/manage/)
- [Stalwart — OAuth and OIDC](https://www.stalwart.email/docs/auth/oauth/)
- [Stalwart — Reverse proxy / Traefik certificate integration](https://www.stalwart.email/docs/server/reverse-proxy/traefik/)
- [Stalwart — DNS records and setup](https://www.stalwart.email/docs/install/dns/)
- [Stalwart — Encryption at rest](https://www.stalwart.email/docs/encryption/at-rest/)
- [Stalwart — Community vs Enterprise comparison](https://www.stalwart.email/compare/)
- [JMAP core RFC 8620](https://www.rfc-editor.org/rfc/rfc8620)
- [JMAP Mail RFC 8621](https://www.rfc-editor.org/rfc/rfc8621)

### DNS, transport and recipient policies

- [Gmail email sender guidelines](https://support.google.com/mail/answer/81126)
- [SPF — RFC 7208](https://www.rfc-editor.org/rfc/rfc7208)
- [DKIM — RFC 6376](https://www.rfc-editor.org/rfc/rfc6376)
- [DMARC — RFC 7489](https://www.rfc-editor.org/rfc/rfc7489)
- [SMTP MTA-STS — RFC 8461](https://www.rfc-editor.org/rfc/rfc8461)
- [DANE for SMTP — RFC 7672](https://www.rfc-editor.org/rfc/rfc7672)
- [TLS reporting — RFC 8460](https://www.rfc-editor.org/rfc/rfc8460)
- [Email submission — RFC 6409](https://www.rfc-editor.org/rfc/rfc6409)
- [Docker Compose specification](https://docs.docker.com/compose/compose-file/)
- [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)

### Specimen

- [Specimen OpenAPI specification](https://specimen.ariaashrafi.com/api/v1/openapi.json) (authentication required)
- [Specimen API-token settings](https://specimen.ariaashrafi.com/settings/tokens)
- [Specimen MCP endpoint](https://specimen.ariaashrafi.com/api/mcp)

---

## 21. Repository README: suggested introduction

> # PostCairn
>
> **Your mail. Your infrastructure. Your rules.**
>
> PostCairn is an open-source, self-hosted corporate webmail platform with browser inbox, administration, searchable delivery queues and a scoped HTTP email-sending API. It builds on the open-source Stalwart mail engine rather than reinventing SMTP or mailbox storage. **Install/start:** `docker compose up --build -d` from the repository root. The command must configure secrets, PostgreSQL, migrations, Stalwart and application services automatically. Without public configuration it boots in safe loopback-only mode; public email additionally requires owned DNS, TLS, reachable mail ports and sender reputation. Issue revocable, rate-limited service API keys from the admin panel.
>
> **Security statement:** PostCairn uses TLS, permissioned account access and restricted key scopes. It does not claim ordinary email is end-to-end encrypted. Deployment security and deliverability depend on correct DNS, networking, upstream configuration and operations.
>
> **Project status:** Architecture and implementation specification; features and install instructions become supported only when CI and clean-VM release tests pass.
>
> **License proposal:** AGPL-3.0-or-later, pending project legal review.

---

## 22. Final engineering decisions to resolve before implementation

1. **Confirm brand:** reserve PostCairn namespace after formal availability/trademark check.
2. **Resolve Specimen brand:** log in with a **rotated read-only** personal token, call `/brands`, choose the intended slug, fetch real tokens and guidelines, then lock the semantic mapping contract. **Do not guess design colors.**
3. **Lock upstream release:** choose exact Stalwart v1 digest and test account management JMAP on that release. Record Community-edition limits.
4. **Select host and DNS provider:** ensure public port 25, PTR control, IPv4/IPv6 policy, ACME DNS-01 support and mail cert automation.
5. **Finalize security defaults:** admin MFA requirements, allowed outbound volumes, backup encryption and retention, disabled-user behavior, whether external mail relay is allowed.
6. **Build vertical slice:** start a clean VM using **only** `docker compose up --build -d` → automatic secrets/DB/migrations/Stalwart setup → owner enrolls → admin creates service mailbox and key → app submits via REST → recipient defers → operator sees SMTP failure, retries, verifies queue/audit → recipient receives → key revoked → future sends rejected.
7. **Release only with reproducibility:** tested one-command Compose dependency graph and bootstrap scripts, native Linux `amd64`/`arm64` images, full queue operations e2e, clean-server tutorial, source/OCI provenance, dependency scans and a successful restore drill.

**Bottom line:** PostCairn should be the **secure webmail and application-control layer**, with Stalwart doing the specialized mail protocol work. The hardest parts are not React screens or Docker packaging; they are mail deliverability, authorization boundaries, safe message rendering, API abuse prevention, certificate renewal and recoverable operations. Treat those as first-class product features.
