"""Guideline pages for Specimen: python guide.py -> guidelines/NN-slug.md (embeds: {{asset collection/slug}})."""
from pc import ROOT, write

PAGES = [
("PostCairn", "Brand", """
PostCairn is Chartaab's mail for companies that keep their mail on their own server. It includes:

- webmail in Persian and English;
- administration for domains, mailboxes and policies;
- a guided DNS setup;
- a mail API for sending from code.

It is built for IT teams, software teams and organisations that want their data to stay theirs.

{{asset logo/logo}}

## The idea: a waymark

Hikers build a cairn from rough stones and paint a blaze on it, so the next person finds the way. PostCairn is that marker for a company's mail: its own place, and a marked path through setting it up.

- **Every stone is something done.** In DNS setup and on the overview, each record that matches adds a stone.
- **The blaze marks what to do next.** It marks the next step, unread mail and where you are in the app.

{{asset motion-video/cairn-build-mp4}}

## What it keeps from Chartaab

- The pen: PostCairn is drawn with the stroke and corners of Chartaab's letters, and C, a and r are Chartaab's own.
- The orange, as the blaze.
- The clipped corner, on Compose and the sign-in button.
- Estedad, for everything people read.
- The line **A Chartaab product**.
"""),
("Logo", "Brand", """
{{asset logo/logo}}

The cairn stands beside the word, from the top of the ascenders to just under the baseline. Use this version wherever there's room.

{{asset logo/logo-white}}

On dark grounds the stones lighten so they still read. The blaze doesn't change.

{{asset logo/stacked}}

The stacked version is for square spaces.

{{asset logo/logo-mono}}

The one-colour version is for stamps and engraving. The blaze is outlined by a thin gap.

{{asset logo/wordmark-ink}}

The word alone, for running text and tight headers.

{{asset logo/endorsed}}

## The symbol

{{asset logo/symbol}}

Four rough stones, light and dark in turn, each with a darker underside. One blaze is painted across the top two.

- **256 px and up:** granite flecks.
- **48 to 256 px:** the symbol as it is.
- **32 px and under:** three chunkier stones and a wider blaze.

{{asset logo/symbol-grain}}

{{asset logo/symbol-small}}

## Clear space

{{asset logo/clear-space}}

Keep the height of the top stone clear on every side.

## Don't

- Don't polish the stones into ovals. Rough stones are a trail; smooth ones are a spa.
- Don't put the blaze on more than the top two stones, or change its colour.
- Don't set the name in a font. The letters are drawn.
"""),
("App icons", "Brand", """
{{asset app-icons/app-symbol}}

The in-app symbol (`public/brand/symbol.svg`) sits in the rail and beside the name.

{{asset app-icons/favicon-svg}}

The favicon uses three stones. In a browser tab that is dark, the stones turn lighter, using a media query inside the SVG.

{{asset app-icons/apple-touch-icon}}

{{asset app-icons/pwa-512}}

{{asset app-icons/maskable-512}}

These tiles are for a phone's home screen and a web app manifest. The app has no manifest yet. Add one to make PostCairn installable:

```json
{ "name": "PostCairn", "short_name": "PostCairn", "display": "standalone", "background_color": "#F4F4F2", "theme_color": "#2C3036",
  "icons": [{ "src": "/brand/icon-192.png", "sizes": "192x192", "type": "image/png" },
            { "src": "/brand/icon-512.png", "sizes": "512x512", "type": "image/png" },
            { "src": "/brand/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }] }
```
"""),
("Colour", "Foundations", """
| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-accent` | #FF5B23 | #FF5B23 | The blaze: Compose, Sign in, Send, unread, the next step. Ink on it. |
| `--color-rail` | #2C3036 | #08090A | The navigation rail, slate. |
| `--color-raised` (canvas) | #F4F4F2 | #0F1012 | Behind panels: paper with a grain of stone. |
| `--color-surface` | #FFFFFF | #1A1B1E | Lists, the reader, pages. |
| `--color-elevated` | #FFFFFF | #24262A | Dialogs, menus, the composer: always the lightest. |
| `--color-selected` | #ECEDEA | #26282C | A selected row or folder: a stone tint, not orange. |
| `--color-stone`, `--color-stone-dark` | #8E9296, #565B63 | #B4B7BA, #7E838B | Stones in avatars, progress and illustrations. |
| `--color-link` / `--color-focus` | #B83A0C | #FF8A5E | Links and focus rings. |

## Rules

- **One orange action per screen.** In the mailbox it's Compose, in the composer Send, on the sign-in page Sign in. Every other button is ink or outlined.
- **Selection is stone, not orange.** Orange means "act" or "look here next".
- **Dark mode goes the right way.** The canvas is darkest, panels sit above it, and dialogs are the lightest surface. Today the dark canvas is lighter than the panels.
- **Status colours mean status.** Red is only for failures. Green means Matches, Available or Active. Amber means Review or Expiring.

{{asset data/contrast}}

{{asset data/theme-css}}
"""),
("Type", "Foundations", """
| Role | Face | Where |
|---|---|---|
| Interface and mail | **Estedad** 400 to 600 | Everything people read and type. Persian and English in one family, as in Chartaab. |
| Titles | **Estedad** 600 and 700 | Page titles, dialog titles, empty states. |
| Code | the system mono | DNS values, API keys, queue IDs. |

- **Direction follows the text.** Every subject, snippet, sender name and message body sets `dir="auto"` or its own direction. A Persian row in an English list reads right to left inside the row.
- **Persian body text gets more leading:** 1.9, against 1.65 for English.
- **Sizes:** 12 px for metadata, 13 to 14 px for the interface, 15 px for message text, 21 to 29 px for titles.
- **No tracking on headings.** The app tracks them at −.05em today, which crowds Persian.

- **Tabular figures only in a column of numbers.** In running text Estedad's equal-width digits stand too far apart.

The app serves the font itself, from `Estedad/Estedad-Variable.ttf`, and asks no other site for it. It is Chartaab's build of Estedad, so don't swap in the copy from Google Fonts: its word space, hyphen and separators differ.

{{asset fonts/estedad}}
"""),
("Icons", "Foundations", """
{{asset icon-files/overview}}

The icons use Chartaab's grammar: a 24 px grid, 2 px round strokes, 2 px from every edge.

**This is one set for the whole app.** Today the app mixes the Chartaab sprite with Lucide icons, and their strokes differ. These cover both, including Inbox, Reply, Reply all, Forward, Send, Archive, Move to Inbox, the direction and alignment controls, and every admin section.

Each admin section now has its own icon. Single sign-on and API keys no longer share a key, and Message templates and Audit log no longer share a clipboard.

{{asset icon-files/sprite-app}}

`icons.svg` keeps the `cb-` ids the code asks for, so it replaces `public/brand/icons.svg` with no code change. Its new names (`inbox`, `reply`, `reply-all`, `forward`, `send`, `unarchive`, `ltr`, `rtl`, `mailboxes`, `queue`, `audit` and more) are ready for when the Lucide imports go.
"""),
("Mailbox", "Product", """
{{asset screens/inbox-light}}

- **Rail:** slate. The blaze marks where you are.
- **Folders:** Compose is the orange card at the top. Inbox, Drafts, Sent, Archive, Junk, Trash and Starred, then your folders, then New folder.
- **Message list:** each sender's avatar is a rough stone with their initial. Unread mail carries the blaze and bold text. Persian rows read right to left.
  - The count is for the whole folder ("4 unread"), not for the page that happens to be loaded.
  - Search is always visible, with `/` to jump to it.
- **Reader:** Archive, Trash and Junk are labelled. Mark as unread, Star and Move to… follow. The position ("1 of 7") counts within the folder.
  - The sender line says who else it went to: "to you and Sara Karimi".

## Moving mail

{{asset screens/empty-junk}}

- **Archive, Trash, Junk, Move and Restore** each give a toast with **Undo**. Restore puts mail back in the folder it came from.
- **Empty folders** say what lands there. "No messages yet" was the same in every folder.
- **Toasts are typed.** Success, warning and error each look different. Errors stay until closed; everything else closes after 6 seconds.

## Phone

{{asset screens/mobile}}
"""),
("Compose", "Product", """
{{asset screens/compose}}

- **The composer docks** at the bottom right, so the message you're replying to stays readable. It is titled after what it is, such as "Re: …", not always "New message".
- **Recipients are chips,** checked as you type, with suggestions from Contacts. Cc and Bcc open from the same line.
- **Direction and alignment** are segmented controls with icons: Auto, LTR, RTL. Their visible text matches their accessible names.
- **Font** is a menu. The default comes from Settings, Writing.
- **Send** is the orange button. It reads "Sending…" while it works. A send that can't be confirmed says "Check Sent before sending again" and offers **Try again**.
- **Enter in a field never sends or closes.** Today Enter in To saves the draft and closes the composer.
- **The signature** can carry both scripts.
"""),
("Settings", "Product", """
{{asset screens/settings}}

Account settings get their own page, with sections down the side:

- Appearance
- Writing
- Automatic reply
- Mail filters
- Connected sign-ins

Today everything sits behind a gear labelled Appearance, as dialogs that replace each other with no way back.

- The theme defaults to **System**.
- Times in automatic replies and scheduled tasks show the time zone they use.
"""),
("Sign in", "Product", """
{{asset screens/signin-light}}

- **One step.** The address and password form is the first thing you see. Today there's a landing page with a Sign in link first.
- The field is called **Mailbox address**, not Username.
- **Passkey and single sign-on** sit under the main button, each labelled "Continue with …" and the provider's name.
- **The left panel** is the trail map: slate with contour lines, and the cairn.

{{asset art/auth-panel}}

- **Errors say what to do**, and sit under the field they concern.
- **Owner setup** has one name everywhere. It is "Activate owner access", not also "Owner setup".
"""),
("Administration", "Product", """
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
"""),
("DNS setup", "Product", """
{{asset screens/dns-light}}

DNS setup is a trail.

- **The steps run down the left:** Server address, Domain ownership, Incoming mail, SPF, DKIM, DMARC, Reverse DNS. Each one that matches is a solid stone. The next one carries the blaze and a **Next** tag. Those still to come are dashed outlines.
- **The open step explains itself** in a sentence: what was found, what is suggested, and the exact record with **Copy**, its name and its type.
- **One action per state:** "I've updated it, check again", or "Keep the current record".
- **Statuses use the app's own words:** Matches, Review, Missing, Not checked.
  - "Matches" means the same in Mail transport. Today it reads "Available" there.
  - An expiring certificate says "Expires in 12 days", not "Needs a value".

{{asset screens/dns-dark}}

{{asset motion/motion-spec}}

When a record starts to match:

1. Its stone lands with a short settle.
2. 200 ms later, the blaze moves to the next step.
"""),
("Motion", "Product", """
{{asset motion-video/cairn-build-mp4}}

**The cairn builds.** Stones land one at a time, 260 ms apart, each falling for 340 ms and settling for 140 ms. Then the blaze is painted from the top down. Use this on the sign-in page and when setup is complete.

{{asset motion/loader}}

**Busy.** Three small stones land in turn, in a 1.4 s loop.

- Motion answers something the user did. Nothing moves on its own except the busy indicator.
- **With reduced motion:** show the end state at once, and keep toasts and status text.
"""),
("GitHub and email", "Product", """
{{asset github/social-preview}}

Set this in the repository's Settings, under Social preview.

{{asset github/readme-light}}

{{asset github/readme-dark}}

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/github/readme-header-dark.png">
  <img alt="PostCairn" src="brand/github/readme-header-light.png">
</picture>
```

{{asset email/email-logo}}

Mail clients don't show SVG. Use this PNG, at 300 x 80, in notification emails and signatures.
"""),
("Hand-off", "Product", """
This page covers what's in the repository's `brand-kit` branch, and what's left to change in the code.

## Drop-ins: the app uses these as they are

| File | What it does |
|---|---|
| `packages/ui/src/chartaab/theme.css` | Every variable app.css reads, with PostCairn's values: stone neutrals, a slate rail, dark elevation the right way round, `--pc-font-family-mono` defined, `--pc-font-family-body` set to Estedad. |
| `packages/ui/src/chartaab/metadata.json` | New SHA-256s. `brand` stays `chartaab`, because Vite checks it, and `product` says `postcairn`. |
| `apps/web/public/brand/symbol.svg`, `favicon.svg`, `icons.svg` | The cairn, the favicon that lightens in dark tabs, and one icon set under the `cb-` ids. |

## For the code, in order

1. Replace the Lucide icons with the sprite: `inbox`, `reply`, `reply-all`, `forward`, `send`, `archive`, `unarchive`, `align-left`, `align-right`, `ltr`, `rtl`.
2. Change the sign-in page to one step, with the trail-map panel (`brand/art/auth-panel.svg`).
3. Give settings their own page, out of the Appearance dialog.
4. Give moves an Undo toast, and type the toasts.
5. Rebuild the composer: docked, recipient chips, a real title, Enter never sends.
6. Admin:
   - a Status column and row menus in Mailboxes;
   - readable times in every table;
   - Cancel in every confirm.
8. Draw DNS setup as the trail.
9. Add a web app manifest with the touch and PWA icons.

`brand/ui-inventory.md` lists 40 problems in the current interface, each with its file and line. The screens answer the main ones.
"""),
]


def main():
    for old in (ROOT / "guidelines").glob("*.md"):
        old.unlink()
    for i, (title, section, body) in enumerate(PAGES, 1):
        write(f"guidelines/{i:02d}-{title.lower().replace(' ', '-')}.md", f"---\ntitle: {title}\nsection: {section}\n---\n{body.strip()}\n")
    print(len(PAGES), "pages")


if __name__ == "__main__":
    main()
