"""PostCairn's interface icons, in Chartaab's grammar: 24 px grid, 2 px round strokes in currentColor, 2 px from every edge,
solid dots only for points. One set for the whole app: these replace both the Chartaab sprite and the Lucide icons.

    python icons.py -> icons/svg/*.svg, icons/postcairn-icons.svg (pc- ids), icons/icons.svg (cb- ids: a drop-in for
                       apps/web/public/brand/icons.svg), icons/icons.json, icons/overview.html
"""
from __future__ import annotations

import json

from pc import INK, MUTED, Manifest, write

dot = lambda x, y, r=1.25: f'<circle cx="{x}" cy="{y}" r="{r}" fill="currentColor" stroke="none"/>'
P = lambda d: f'<path d="{d}"/>'
C = lambda x, y, r: f'<circle cx="{x}" cy="{y}" r="{r}"/>'
R = lambda x, y, w, h, r=2: f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/>'
ENV = R(3, 5, 18, 14, 2)
FLAP = P("M3.5 6.5 12 13l8.5-6.5")

GROUPS = [
    ("Mail", {
        "mail": ("Mail", ENV + FLAP),
        "mail-open": ("Mark as unread", P("M3.5 10.5V19a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1v-8.5L12 4z") + P("M3.5 10.5 12 16l8.5-5.5")),
        "inbox": ("Inbox", P("M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5M5.5 5h13l2 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 18v-4.5z")),
        "send": ("Send", P("M20.5 3.5 10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4z")),
        "drafts": ("Drafts", P("M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1zM9 12h6M9 15.5h4")),
        "archive": ("Archive", R(3.5, 4.5, 17, 4.5, 1) + P("M5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4")),
        "unarchive": ("Move to Inbox", R(3.5, 4.5, 17, 4.5, 1) + P("M5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V9M12 17.5v-6M9.5 14 12 11.5l2.5 2.5")),
        "junk": ("Junk", C(12, 12, 8.5) + P("M6 6l12 12")),
        "not-junk": ("Not junk", C(12, 12, 8.5) + P("M8 12.5l2.7 2.7L16 9.8")),
        "delete": ("Move to Trash", P("M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5")),
        "restore": ("Restore", P("M4.5 7h15M6.5 7l1 13h9l1-13M12 17v-6M9.5 13.5 12 11l2.5 2.5")),
        "reply": ("Reply", P("M9 14 4.5 9.5 9 5M4.5 9.5h10a5 5 0 0 1 5 5V19")),
        "reply-all": ("Reply all", P("M7.5 14 3 9.5 7.5 5M11.5 14 7 9.5 11.5 5M7 9.5h8a5 5 0 0 1 5 5V19")),
        "forward": ("Forward", P("M15 14l4.5-4.5L15 5M19.5 9.5h-10a5 5 0 0 0-5 5V19")),
        "star": ("Star", P("M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z")),
        "folder": ("Folder", P("M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z")),
        "folder-add": ("New folder", P("M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2zM12 10.5v6M9 13.5h6")),
        "conversation": ("Conversation", P("M4 5.5h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3H4A1.5 1.5 0 0 1 2.5 13V7A1.5 1.5 0 0 1 4 5.5zM19 9.5h1a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H19v3l-3.5-3H11")),
        "search": ("Search", C(11, 11, 6.5) + P("M20 20l-4.4-4.4")),
        "filter": ("Filters", P("M4 5h16l-6 7.5V19l-4 1.5v-8z")),
        "sort": ("Sort", P("M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5")),
    }),
    ("Compose", {
        "compose": ("Compose", P("M11.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5.5") + P("M17.5 3.5l3 3L13 14l-4 1 1-4z")),
        "edit": ("Edit", P("M14.5 5.5l4 4L9 19l-5 1 1-5zM12.5 7.5l4 4")),
        "attach": ("Attach", P("M19 11.5l-7.2 7.2a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.2 4.2l-7.5 7.5a1.5 1.5 0 0 1-2.1-2.1l6.9-6.9")),
        "image": ("Insert image", R(3.5, 4.5, 17, 15) + P("M3.5 16l5-5 4 4 2.5-2.5 5 5") + dot(15.5, 9, 1.5)),
        "template": ("Templates", R(4, 3.5, 16, 17) + P("M8 8h8M8 12h8M8 16h4")),
        "ltr": ("Left to right", P("M4 6h10M4 10h7M4 14h10M16 18h4M18 16l2 2-2 2")),
        "rtl": ("Right to left", P("M10 6h10M13 10h7M10 14h10M8 18H4M6 16l-2 2 2 2")),
        "align-left": ("Align left", P("M4 6h16M4 10h10M4 14h16M4 18h10")),
        "align-right": ("Align right", P("M4 6h16M10 10h10M4 14h16M10 18h10")),
        "font": ("Font", P("M4.5 19 10 5h1l5.5 14M7 13.5h7M17 19h3")),
        "signature": ("Signature", P("M3.5 16c2.5 0 3.5-8.5 6-8.5s1 6.5 3.5 6.5 2-2.5 4-2.5c1 0 1.5 1 3.5 1M3.5 20h17")),
        "clock": ("Automatic reply", C(12, 12, 8.5) + P("M12 7.5V12l3 2")),
        "customers": ("Contacts", C(9, 8.5, 3.5) + P("M3 19.5c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.4c1.8.7 3.1 2.5 3.5 5.1")),
        "user": ("Account", C(12, 7.5, 3.5) + P("M5 20c.7-4 3.5-6.5 7-6.5s6.3 2.5 7 6.5")),
    }),
    ("Administration", {
        "shield": ("Administration", P("M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z")),
        "dashboard": ("Overview", R(4, 4, 7, 9) + R(13, 4, 7, 5) + R(13, 11, 7, 9) + R(4, 15, 7, 5)),
        "globe": ("Domains and DNS", C(12, 12, 8.5) + P("M3.5 12h17M12 3.5c2.5 2.6 3.7 5.4 3.7 8.5s-1.2 5.9-3.7 8.5c-2.5-2.6-3.7-5.4-3.7-8.5s1.2-5.9 3.7-8.5z")),
        "mailboxes": ("Mailboxes", R(3, 4, 18, 7, 2) + R(3, 13, 18, 7, 2) + dot(7, 7.5) + dot(7, 16.5)),
        "storage": ("Storage rules", P("M5 6c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5v12c0 1.4-3.1 2.5-7 2.5s-7-1.1-7-2.5zM5 6c0 1.4 3.1 2.5 7 2.5S19 7.4 19 6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5")),
        "sso": ("Single sign-on", C(8.5, 8, 3.5) + P("M3 19.5c.6-3.4 2.8-5.5 5.5-5.5 1.2 0 2.3.4 3.2 1") + C(17, 11.5, 2.5) + P("M17 14v6M17 17.5h2")),
        "key": ("API keys", C(8, 15.5, 4) + P("M11 12.5l8.5-8.5M16 7l2.5 2.5M14 9l2 2")),
        "queue": ("Delivery queue", P("M4 6h12M4 12h12M4 18h8") + P("M19 15v6M16.5 18.5 19 21l2.5-2.5")),
        "server": ("Mail transport", R(4, 4, 16, 7) + R(4, 13, 16, 7) + dot(8, 7.5) + dot(8, 16.5)),
        "policy": ("Sending policies", P("M7 3.5h10a1 1 0 0 1 1 1V20l-6-3-6 3V4.5a1 1 0 0 1 1-1zM9 9h6M9 12.5h4")),
        "approvals": ("Message templates", P("M9 3.5h6v3H9zM7 5H5.5v15.5h13V5H17M8.5 13l2.5 2.5 4.5-5")),
        "audit": ("Audit log", P("M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1zM14 3.5v4h4") + C(11, 14, 2.5) + P("M13 16l2 2")),
        "api": ("API submissions", P("M8 7 3.5 12 8 17M16 7l4.5 5-4.5 5M13.5 5l-3 14")),
        "pause": ("Pause delivery", R(6.5, 5, 3.5, 14, 1) + R(14, 5, 3.5, 14, 1)),
        "play": ("Resume delivery", P("M7 4.5v15l12-7.5z")),
        "refresh": ("Retry", P("M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5V9H15")),
        "cairn": ("PostCairn", P("M5 19.5c0-1.6 3.1-2.5 7-2.5s7 .9 7 2.5M6.5 14.5c0-1.4 2.5-2.3 5.5-2.3s5.5.9 5.5 2.3-2.5 2-5.5 2-5.5-.6-5.5-2zM8.5 9.8c0-1 1.6-1.8 3.5-1.8s3.5.8 3.5 1.8-1.6 1.6-3.5 1.6-3.5-.6-3.5-1.6zM12 3.5v4")),
    }),
    ("App", {
        "settings": ("Settings", P("M4 7h9M17 7h3M4 17h3M11 17h9") + C(15, 7, 2) + C(9, 17, 2)),
        "help": ("Help", C(12, 12, 8.5) + P("M9.6 9.6a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.9.6-.9 1.2v.6") + dot(12, 16.8)),
        "logout": ("Sign out", P("M14 4.5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h8M10 12h10M17 9l3 3-3 3")),
        "login": ("Sign in", P("M10 4.5h8a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-8M4 12h10M11 9l3 3-3 3")),
        "passkey": ("Passkey", C(9, 8, 3.5) + P("M3 19.5c.6-3.4 3-5.5 6-5.5 1.3 0 2.5.4 3.5 1") + C(17.5, 13.5, 2.5) + P("M17.5 16v4.5l1.5-1")),
        "lock": ("Password", R(5, 10.5, 14, 10) + P("M8 10.5V8a4 4 0 0 1 8 0v2.5") + dot(12, 15.5)),
        "eye": ("Show", P("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z") + C(12, 12, 3)),
        "eye-off": ("Hide", P("M4 4l16 16M9.9 6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.4M6.6 7.6C4 9.4 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2")),
        "copy": ("Copy", R(8, 8, 12, 12) + P("M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3")),
        "download": ("Download", P("M12 4v11M7 10.5l5 5 5-5M4.5 20h15")),
        "upload": ("Import", P("M12 15.5v-11M7 9l5-5 5 5M4.5 20h15")),
        "file": ("File", P("M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1zM14 3.5v4h4M9 12h6M9 15.5h6")),
        "external": ("Opens in a new tab", P("M14 4h6v6M20 4l-8.5 8.5M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5")),
        "add": ("Add", P("M12 5v14M5 12h14")),
        "close": ("Close", P("M6 6l12 12M18 6 6 18")),
        "check": ("Done", P("M4.5 12.5l5 5 10-11")),
        "menu": ("Menu", P("M4 7h16M4 12h16M4 17h16")),
        "more": ("More", dot(5.5, 12, 1.6) + dot(12, 12, 1.6) + dot(18.5, 12, 1.6)),
        "more-vertical": ("More", dot(12, 5.5, 1.6) + dot(12, 12, 1.6) + dot(12, 18.5, 1.6)),
        "chevron-left": ("Previous", P("M14.5 6l-6 6 6 6")),
        "chevron-right": ("Next", P("M9.5 6l6 6-6 6")),
        "chevron-down": ("Open", P("M6 9.5l6 6 6-6")),
        "chevron-up": ("Close", P("M6 14.5l6-6 6 6")),
        "arrow-left": ("Back", P("M19 12H5M11 6l-6 6 6 6")),
        "arrow-right": ("Continue", P("M5 12h14M13 6l6 6-6 6")),
        "sun": ("Light", C(12, 12, 3.5) + P("M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4")),
        "moon": ("Dark", P("M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a8 8 0 1 0 10 10z")),
        "monitor": ("System", R(3, 4, 18, 12.5) + P("M9 20.5h6M12 16.5v4")),
        "info": ("Note", C(12, 12, 8.5) + P("M12 11v5.5") + dot(12, 7.8)),
        "warning": ("Warning", P("M10.3 4.6 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0zM12 9.5v4.5") + dot(12, 17)),
        "error": ("Error", C(12, 12, 8.5) + P("M9 9l6 6M15 9l-6 6")),
        "success": ("Done", C(12, 12, 8.5) + P("M8 12.5l2.7 2.7L16 9.8")),
        "calendar": ("Date", R(3.5, 5, 17, 15.5) + P("M3.5 10h17M8 3v4M16 3v4")),
    }),
]

ICONS = {k: v for _, g in GROUPS for k, v in g.items()}
WRAP = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
APP_IDS = ["arrow-left", "arrow-right", "download", "check", "chevron-down", "chevron-left", "chevron-right", "help", "approvals", "copy", "dashboard",
           "eye", "eye-off", "file", "globe", "image", "key", "lock", "logout", "mail", "menu", "attach", "edit", "add", "refresh", "search", "server",
           "settings", "shield", "warning", "filter", "star", "delete", "customers", "close"]


def inline(key, cls="pc-icon"):
    return f'<svg class="{cls}" viewBox="0 0 24 24" {WRAP} aria-hidden="true">{ICONS[key][1]}</svg>'


def main():
    missing = [k for k in APP_IDS if k not in ICONS]
    if missing:
        raise SystemExit(f"the app asks for icons this set lacks: {missing}")
    m = Manifest("icons")
    for k, (label, body) in ICONS.items():
        write(f"icons/svg/{k}.svg", f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" {WRAP} role="img" aria-label="{label}"><title>{label}</title>{body}</svg>\n')
        m.add("icons", f"icons/svg/{k}.svg", k, label, "", ["icon"])
    write("icons/postcairn-icons.svg", f'<svg xmlns="http://www.w3.org/2000/svg" {WRAP} style="display:none">' + "".join(f'<symbol id="pc-{k}" viewBox="0 0 24 24">{b}</symbol>' for k, (_, b) in ICONS.items()) + "</svg>\n")
    write("icons/icons.svg", f'<svg xmlns="http://www.w3.org/2000/svg" {WRAP} style="display:none">' + "".join(f'<symbol id="cb-{k}" viewBox="0 0 24 24">{b}</symbol>' for k, (_, b) in ICONS.items()) + "</svg>\n")
    write("icons/icons.json", json.dumps({g: {k: v[0] for k, v in items.items()} for g, items in GROUPS}, indent=1))
    m.add("icon-files", "icons/postcairn-icons.svg", "sprite", "postcairn-icons.svg (sprite)", 'Every icon as <symbol id="pc-name">.', ["icon", "sprite"])
    m.add("icon-files", "icons/icons.svg", "sprite-app", "icons.svg (drop-in for the app)", "The same glyphs under the cb- ids the app asks for, plus the mail icons that replace Lucide.", ["icon", "sprite"])
    m.add("icon-files", "icons/icons.json", "names", "icons.json", "Names and labels, by group.", ["icon", "data"])
    groups = "".join(f"<section><h2>{g}</h2><div class='grid'>" + "".join(
        f'<figure><div class="ic">{inline(k)}</div><figcaption><b>{v[0]}</b><code>{k}</code></figcaption></figure>' for k, v in items.items()) + "</div></section>" for g, items in GROUPS)
    css = (f"body{{margin:0;padding:40px 48px;background:#fff;color:{INK};font:13px Vazirmatn,system-ui}}h1{{font:600 26px Alexandria,system-ui;margin:0 0 4px}}"
           f"p{{margin:0 0 24px;color:{MUTED}}}h2{{font:600 15px Alexandria,system-ui;margin:24px 0 12px}}.grid{{display:grid;grid-template-columns:repeat(8,1fr);gap:10px}}"
           "figure{margin:0;border:1px solid #E3E3E0;border-radius:10px;padding:14px 8px 10px;text-align:center}.ic{height:44px;display:flex;align-items:center;justify-content:center}"
           f".pc-icon{{width:28px;height:28px}}figcaption{{display:flex;flex-direction:column;gap:2px;margin-top:6px;line-height:1.25}}figcaption b{{font-weight:500}}figcaption code{{font:11px ui-monospace,monospace;color:{MUTED}}}")
    write("icons/overview.html", f'<!doctype html><meta charset="utf-8"><style>@font-face{{font-family:Alexandria;src:url("../fonts-src/Alexandria[wght].ttf")}}'
          f'@font-face{{font-family:Vazirmatn;src:url("../fonts-src/Vazirmatn-Variable.ttf")}}{css}</style><main><h1>PostCairn icons</h1>'
          f'<p>{len(ICONS)} icons on a 24 px grid, 2 px round strokes, in Chartaab\'s grammar. One set for the whole app.</p>{groups}</main>')
    m.add("icon-files", "icons/overview.png", "overview", "All icons", f"{len(ICONS)} icons by group.", ["icon", "sheet"])
    m.save()
    print(len(ICONS), "icons")


if __name__ == "__main__":
    main()
