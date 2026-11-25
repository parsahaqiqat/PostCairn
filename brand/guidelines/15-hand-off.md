---
title: Hand-off
section: Product
---
## Application assets

| File | Purpose |
|---|---|
| `packages/ui/src/chartaab/theme.css` | PostCairn tokens in light and dark, including the slate rail and the Vazirmatn body stack. |
| `packages/ui/src/chartaab/metadata.json` | SHA-256 checksums verified on every web build. The parent brand is `chartaab` and the product is `postcairn`. |
| `apps/web/public/brand/` | Cairn symbol, icon sprite, sign-in artwork and web app manifest with touch and maskable icons. |
| `brand/tokens/` | Foundations, theme-specific JSON exports and the CSS source for the application. |

## Application integration

The sign-in page uses the trail-map artwork and offers mailbox and enabled single sign-on methods. The mailbox uses the branded sprite, a dedicated settings route, and a docked composer on desktop. Recipient chips and body formatting are independent. Message moves offer a short undo window. DNS setup uses a record checklist linked to the verification details. The administration mailbox list shows status, storage and row actions.

The screens in `brand/screens/` are design references. `brand/ui-inventory.md` records the interface before the redesign. The application keeps its existing workflows where the references depict proposed features.
