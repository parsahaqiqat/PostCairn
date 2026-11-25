---
title: Administration
section: Product
---
{{asset screens/admin-overview}}

## Overview

Readiness is a cairn: one stone for each thing that is ready, and the blaze on what to do next.

- Mail store
- Owner account
- Domain
- Certificates
- DNS
- Outbound port 25
- Backups

## Mailboxes

{{asset screens/admin-mailboxes}}

- **A Status column:** Active, Suspended, or Password change required.
- **A storage meter** that turns amber over 90%.
- **One menu per row,** in place of five buttons.
- **Filters by status,** with counts.

## API keys

{{asset screens/admin-apikey}}

- The key is shown once, with **Copy**, its limits and its expiry.
- A check confirms it was stored before **Done**.
- "Key copied" shows in the dialog, where you can see it.

## Delivery queue

{{asset screens/admin-queue}}

- **Plain statuses:** Scheduled, Deferred, Failed, Accepted by server.
- **The receiving server's last answer**, and when the next try is.
- **Retry needs no reason.** Cancelling does.

## Every table

- **Readable times:** "in 12 min", "Yesterday, 14:20". No raw ISO strings, JSON or status codes.
- **Empty states** that say what would be here and how to add the first one.
- **Every confirm dialog has Cancel,** and every save says it saved.
