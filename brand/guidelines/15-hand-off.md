---
title: Hand-off
section: Product
---
This page covers what's in the repository's `brand-kit` branch, and what's left to change in the code.

## Drop-ins: the app uses these as they are

| File | What it does |
|---|---|
| `packages/ui/src/chartaab/theme.css` | Every variable app.css reads, with PostCairn's values: stone neutrals, a slate rail, dark elevation the right way round, `--pc-font-family-mono` defined, `--pc-font-family-body` set to Vazirmatn and falling back to Alexandria. |
| `packages/ui/src/chartaab/metadata.json` | New SHA-256s. `brand` stays `chartaab`, because Vite checks it, and `product` says `postcairn`. |
| `apps/web/public/brand/symbol.svg`, `favicon.svg`, `icons.svg` | The cairn, the favicon that lightens in dark tabs, and one icon set under the `cb-` ids. |

## For the code, in order

1. Load Vazirmatn in `index.html`.
2. Replace the Lucide icons with the sprite: `inbox`, `reply`, `reply-all`, `forward`, `send`, `archive`, `unarchive`, `align-left`, `align-right`, `ltr`, `rtl`.
3. Change the sign-in page to one step, with the trail-map panel (`brand/art/auth-panel.svg`).
4. Give settings their own page, out of the Appearance dialog.
5. Give moves an Undo toast, and type the toasts.
6. Rebuild the composer: docked, recipient chips, a real title, Enter never sends.
7. Admin:
   - a Status column and row menus in Mailboxes;
   - readable times in every table;
   - Cancel in every confirm.
8. Draw DNS setup as the trail.
9. Add a web app manifest with the touch and PWA icons.

`brand/ui-inventory.md` lists 40 problems in the current interface, each with its file and line. The screens answer the main ones.
