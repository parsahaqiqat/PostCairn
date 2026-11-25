---
title: Colour
section: Foundations
---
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
