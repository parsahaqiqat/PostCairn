---
title: Icons
section: Foundations
---
{{asset icon-files/overview}}

The icons use Chartaab's grammar: a 24 px grid, 2 px round strokes, 2 px from every edge.

**This is one set for the whole app.** Today the app mixes the Chartaab sprite with Lucide icons, and their strokes differ. These cover both, including Inbox, Reply, Reply all, Forward, Send, Archive, Move to Inbox, the direction and alignment controls, and every admin section.

Each admin section now has its own icon. Single sign-on and API keys no longer share a key, and Message templates and Audit log no longer share a clipboard.

{{asset icon-files/sprite-app}}

`icons.svg` keeps the `cb-` ids the code asks for, so it replaces `public/brand/icons.svg` with no code change. Its new names (`inbox`, `reply`, `reply-all`, `forward`, `send`, `unarchive`, `ltr`, `rtl`, `mailboxes`, `queue`, `audit` and more) are ready for when the Lucide imports go.
