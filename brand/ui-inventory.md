# PostCairn web UI inventory

This is an inventory of the current UI, read from the code in `apps/web/src` at commit 920925f.

## Routing

- `/login` and `/device` open the sign-in portal (AuthPortal).
- Every other path opens LiveApp in live mode, or the demo mailbox (App.tsx) otherwise.
- LiveApp checks these in order: SSO link prompt, sign-in landing, forced password change, `/admin*`, then the mailbox.
- Admin pages: Overview, Domains, DNS setup (`/admin/domains/:id/dns`), Mailboxes, Storage rules, Single sign-on, API keys, SMTP delivery queue, API submissions, Sending policies, Message templates, Audit log.

## Screens

### Sign-in

- **Auth shell:** two columns. On the left, a rail-coloured panel with a dotted grid and a framed symbol. On the right, a panel at most 420 px wide: the wordmark, h1, subtitle, content, and an "Appearance" select.
- **Landing:** "Your mailbox", "Sign in to read and send mail.", a "Sign in" link, and "Continue with <label>" SSO buttons. This is an extra step before the real form.
- **Portal:**
  - Fields: "Username" (placeholder "you@example.com"), "Password" (with a Show password toggle), "Verification code" when MFA is on.
  - Actions: "Sign in", "Use a passkey", the SSO buttons.
  - Other states: the consent screen "Allow mailbox access?" with Allow and Decline, and "Connect a device" with a device code.
  - About ten distinct error strings.
- **Forced password change:** Temporary password, New password ("Use at least 16 characters."), Confirm new password.
- **Owner setup:** two entry points, "Activate owner access" (a link) and "Owner setup" (a button). Both open a modal asking for a one-time enrollment code.

### Mailbox

- **Rail (64 px, dark):** the symbol, Mail, Contacts, Administration (shown only with roles), then Appearance (gear) and Sign out.
- **Folder pane (264 px):** the wordmark and Compose. Folders in this order: Inbox, Drafts, Sent, Archive, Junk, Trash, custom folders A–Z, then Starred and "New folder". Unread counts sit on the right. At the bottom: the username with a green dot.
- **Top bar (60 px):** "Search mail". Once text is typed, a scope select appears with "This folder" and "All folders".
- **List** (`clamp(312px,32%,390px)`):
  - Heading: the folder name, a count chip, Manage folder (gear, custom folders only), and sort.
  - Filters: "All mail" and "Unread".
  - Each row: avatar initials, sender, time, subject, excerpt, an unread dot, a star.
  - Empty states: "No messages yet", "All caught up", "No matching messages".
  - 50 messages per page.
- **Reader:**
  - Toolbar: Archive or Move to Inbox, Move to Trash (Restore and Delete permanently in Trash), Mark read/unread, Mark junk/not junk, star, a "Move to…" select, and "N of M".
  - Body, in order: subject with a folder tag; sender row with "to me" and details; a "Conversation" disclosure; the body; attachments in KB; Reply, Reply all, Forward.
  - Plain text is the default, with "Show formatted text" to switch. Formatted mail is a sandboxed iframe with a minimum height of 240 px.
- **Toasts:** bottom right. They never close on their own, and success and errors share the same style.

### Compose

A "New message" modal, 690 px wide, that becomes a bottom sheet at 520 px and narrower.

- **Fields:** To, Cc, Bcc (each with a contact picker icon), Subject, and the body ("Write your message…").
- **Format bar:**
  - Direction: Auto, LTR, RTL.
  - Align: Start, left, right.
  - Font: Alexandria, Arial, Tahoma, Georgia, Monospace.
- **Footer:** Send, Save draft, Attach, Insert image, Templates, and Discard (a trash icon).
- **Close dialog:** "Save your changes before closing?" with Keep editing, Discard changes, Save draft.
- **Send retry messages:**
  - "The previous send is unconfirmed. Check Sent before sending a changed copy."
  - "The message was not sent. Review it and try again."
  - "Submission could not be confirmed. Check Sent before trying again."

### Contacts

A modal, 570 px wide.

- Personal and Shared directory, as aria-pressed buttons.
- Add contact, and Import CSV ("Use Name and Email columns.").
- A filter that only searches the current page, 100 contacts per page.

### Appearance

The gear opens a modal that holds all account settings:

- Appearance: System, Light, Dark.
- Writing preferences: signature, default font.
- Automatic reply.
- Mail filters: up to 20 rules; match Subject or Sender address, Contains, Move to.
- Connected sign-ins.

### Administration

- **Layout:** rail, a nav column (264 px), content.
- **Overview:** three cards: Infrastructure readiness, SMTP delivery queue, API submissions.
- **Domains:** a table and "Add domain". Each row has a DNS setup action.
- **DNS setup:**
  - "Set up your DNS records" in five numbered steps.
  - "Check DNS and TLS", "Get ownership record", "Verify ownership".
  - Table columns: Purpose, Type, Name, Value or target (copy), Status.
  - Below the table: a "Mail transport" list, and "Verify delivery before sending to users".
- **Mailboxes:**
  - Columns: Mailbox, Domain, Storage used, Storage limit, Password status, Actions.
  - Up to five row buttons: Edit quota, Reset password, Edit aliases, Manage roles, Suspend or Restore access.
- **Storage rules:** schedule a mailbox change, scheduled tasks and history, Trash and Junk retention.
- **Single sign-on:** OpenID Connect providers. The editor has Button name, Provider ID, Redirect URI, Issuer URL, Client ID, Client authentication, Client secret, Button logo (PNG up to 256 × 256 and 64 KiB), and Show on sign-in page.
- **API keys:**
  - Columns: Label, Authorized sender, Networks, Recipient domains, Last used, Expires, Revoked, Actions (Rotate, Revoke).
  - New keys show "Store this key now. It is shown once."
- **SMTP delivery queue:** search, Pause and Resume, Inspect. Every action asks for a Reason and a Confirm.
- **API submissions:** Job ID, Status (raw codes), Recipients, Updated, Failure.
- **Sending policies:** maximum recipients, blocked domains, a reason, Save revision, Preview policy, revision history.
- **Message templates:** scope, Create, Edit. Each template has name, subject, message, direction, alignment and font.
- **Audit log:** Time, Actor, Action, Target, Outcome, Reason.

## Status vocabulary

| Area | Labels |
|---|---|
| DNS | Planned, Needs a value, Matches, Missing, Different value, Review, Lookup unavailable. In mail transport, "matches" reads "Available". |
| DNS purposes | Server address, IPv6 address, Incoming mail, SPF, SMTP hostname SPF, DMARC, Reverse DNS, IPv6 reverse DNS, DKIM, Domain ownership |
| Mail transport | Internal SMTP listener, Public TLS and delivery, Webmail HTTPS, Sign-in HTTPS, SMTP STARTTLS, Authenticated submission TLS, IMAP TLS |
| Readiness | Locally operational, Transport action required, DNS action required |
| Queue | Scheduled, Accepted by server, Deferred, Delivery ended, Unknown |
| API jobs (raw) | accepted, processing, submitted, cancelled, failed, submission_unknown |
| Storage tasks | Scheduled, Completed, Cancelled, Failed, Retry pending |
| Roles | Security administrator, Domain administrator, Mail operator, Compliance reviewer; scope Installation |

## Layout and tokens

- **Workspace grid:** `64px | 264px | 1fr`.
- **Breakpoints:**
  - 1100 px: `58 | 175 | 1fr`.
  - 820 px: one column, with a folder drawer and list and reader as separate views.
  - 720 px: sign-in stacks.
  - 520 px: compose becomes a bottom sheet.
- **Type:** Alexandria everywhere, with Vazirmatn and Tahoma as fallbacks. Sizes 12, 13, 15, 19 and 29 px. Headings are tracked at −.05em.
- **Shape:** radii 6, 10 and 14 px. The only shadow is `--pc-shadow-popover`.
- **Variables:** the app's aliases (`--canvas --surface --ink --primary --rail --selected`) sit on the theme's `--pc-color-*` variables.
- **Colours:**
  - Dark canvas #24262b is lighter than the dark surface.
  - The rail is #2e3036 in light mode and #08090a in dark.
  - The primary button is #ff5b23 with ink text.
- **Theme switching:**
  - The choice is saved in `localStorage['postcairn-theme']` and set as `data-theme` on `<html>`.
  - It travels between pages via `#appearance=` and `?theme=`.
- **Icons:** `/brand/icons.svg#cb-<name>`, mixed with Lucide icons (Archive, Inbox, MailOpen, Reply, ReplyAll, Forward, Send, AlignLeft, AlignRight, PenLine).
- **Assets:** `public/brand/symbol.svg`, `favicon.svg` and `icons.svg`. Vite checks their hashes against `packages/ui/src/chartaab/metadata.json`.

## UX problems (file:line)

1. The gear labelled "Appearance" holds every account setting. (LiveApp.tsx:370, 434, 451-454)
2. The theme radios have no legend, and the settings buttons sit inside that fieldset. Sub-dialogs have no Back. (LiveApp.tsx:445-455)
3. One action has two names, "Activate owner access" and "Owner setup". (LiveApp.tsx:383, 396)
4. Errors go to the same toast as success (role=status). Toasts never close on their own. (LiveApp.tsx:289, 534)
5. New folder and the enrollment code have no inline error or busy state. (LiveApp.tsx:499-508)
6. Pressing Enter in To, Cc or Subject saves the draft and closes the composer. (Compose.tsx:105-108, 208)
7. Compose is always titled "New message", even for a reply or forward. (Compose.tsx:100)
8. Recipients are free text, with no chips or validation. The contact picker is a 28 px icon. (Compose.tsx:111-113, 94-97)
9. Send is disabled with no reason given, and there is no "Sending…" state. (Compose.tsx:206)
10. Uploads have no progress or size. (Compose.tsx:84-91, 183-186)
11. The visible LTR, RTL and Auto labels don't match the accessible names. (Compose.tsx:161-176)
12. The compose body is fixed at min(29vh, 266px) and can't be resized. (app.css:605-606)
13. The count chip counts the loaded page, not the folder. (Mailbox.tsx:37, 44)
14. "N of M" counts within the page, and paging shows no range. (Mailbox.tsx:181, LiveApp.tsx:409-412)
15. Sort uses the filter icon, and its state is signalled twice. (Mailbox.tsx:47-50)
16. Manage folder uses the same gear as Appearance. (Mailbox.tsx:47)
17. Every folder's empty state says "No messages yet", with no call to action. (Mailbox.tsx:63)
18. The "Move to…" select moves on change, lists the current folder, and gives no feedback or Undo. (Mailbox.tsx:174-178)
19. Archive, Trash, Junk and Restore give no feedback or Undo. Restore always goes to Inbox. (LiveApp.tsx:324-334)
20. The recipient summary is only "to me" or the first name, and Bcc is never shown. (Mailbox.tsx:201-207)
21. The Conversation disclosure shows on every message, even a single one. (Mailbox.tsx:212-217)
22. Formatted mail is an iframe with a fixed minimum height, so content scrolls inside the page. (FormattedMessage.tsx:102, app.css:736)
23. Attachment sizes are in KB but admin uses KiB and MiB. Every attachment has the same icon. (Mailbox.tsx:234-235)
24. Starred comes after the custom folders and has no count. (LiveApp.tsx:24, 360)
25. The unread count has no "unread" wording for screen readers. (LiveApp.tsx:358)
26. Every avatar uses the same tone. (LiveApp.tsx:56)
27. A meaningless green status dot sits by the username. (LiveApp.tsx:382)
28. The scope select appears only after typing; there is no clear button and no shortcut. (LiveApp.tsx:389-393)
29. "Filter contacts" only filters the current page. (Contacts.tsx:110)
30. Personal and Shared are pressed buttons, not tabs. "Shared directory" is also called "Shared contacts", and "Imported 1 contacts" isn't singular. (Contacts.tsx:68, 76-77, 115)
31. Tables show raw ISO timestamps, JSON and raw codes, with one generic empty state. (Admin.tsx:36-37, 50, 197)
32. There is no Active/Suspended column, and rows carry up to five buttons. (Admin.tsx:224-243)
33. Grant role gives no success message. (Admin.tsx:148-150)
34. "Key copied" is written behind the modal, where nobody sees it. (Admin.tsx:344)
35. Every queue and key action asks for a free-text Reason, even Retry. Revoke is red in the table but its Confirm is not. (Admin.tsx:402-405, 255)
36. Admin icons repeat, Admin has no Sign out, and rail links have no tooltip. (Admin.tsx:32-33, 170-174)
37. "Matches" reads "Available" in mail transport. An expiring certificate shows "Needs a value". "Set value" is styled as code. (DnsSetup.tsx:93, 121)
38. Words drift:
    - "Deactivate mailbox" and "Suspend access" are the same thing.
    - "Schedule mailbox changes" leads to "Storage rules".
    - "Delivery ended" means a permanent failure.
    - The sign-in field is labelled "Username" but asks for an address.
39. Confirm modals have no Cancel. Policies, templates, retention and SSO disconnect give no success feedback. (StorageRules.tsx:137, 177; SsoSettings.tsx:59; Policies.tsx:49-50)
40. Accessibility and other issues:
    - Targets are 36 or 28 px against a 44 px token.
    - Disabled controls drop to .48 opacity.
    - Dark mode inverts elevation.
    - Dialogs are the same colour as the page.
    - Sign-in has an extra landing step.
    - Date and time inputs give no timezone hint.
    - The brand SVGs are titled "Chartaab".
    - Two icon sets are mixed.
