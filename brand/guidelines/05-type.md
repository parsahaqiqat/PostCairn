---
title: Type
section: Foundations
---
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
