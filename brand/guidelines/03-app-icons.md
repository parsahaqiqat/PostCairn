---
title: App icons
section: Brand
---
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
