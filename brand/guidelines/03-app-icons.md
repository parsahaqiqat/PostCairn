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

The app serves its manifest at `/brand/manifest.webmanifest`. It uses the 192 px and 512 px PostCairn icons, including a dedicated maskable icon. The Apple touch icon is linked separately. Browsers can use the adaptive SVG favicon or the 32 px PNG fallback.
