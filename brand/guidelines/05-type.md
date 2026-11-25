---
title: Type
section: Foundations
---
| Role | Face | Where |
|---|---|---|
| Interface and mail | **Vazirmatn** | Everything people read and type. It has Persian and English in one face, with Persian digits that line up. |
| Titles | **Alexandria** | Page titles, dialog titles, empty states. As in Chartaab. |
| Code | the system mono | DNS values, API keys, queue IDs. |

- **Direction follows the text.** Every subject, snippet, sender name and message body sets `dir="auto"` or its own direction. A Persian row in an English list reads right to left inside the row.
- **Persian body text gets more leading:** 1.9, against 1.65 for English.
- **Sizes:** 12 px for metadata, 13 to 14 px for the interface, 15 px for message text, 21 to 29 px for titles.
- **No tracking on headings.** The app tracks them at −.05em today, which crowds Persian.

`--pc-font-family-body` now prefers Vazirmatn and falls back to Alexandria. Vazirmatn needs loading in `index.html`, beside Alexandria:

```html
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400..700&display=swap">
```

{{asset fonts/vazirmatn}}
