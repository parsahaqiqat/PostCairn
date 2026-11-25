"""PostCairn's tokens (DTCG 2025.10) and the drop-in theme for the repo.

    python tokens.py ->
      tokens/postcairn.{foundations,light,dark}.tokens.json   by mode
      tokens/theme.css                                         drop-in for packages/ui/src/chartaab/theme.css: every variable
                                                               the app reads today (raw Chartaab names and the --pc-* layer)
      tokens/metadata.json                                     drop-in for the same folder, with the new SHA-256s
      tokens/contrast.txt

The --pc-* layer is the contract app.css is written against; its names don't change. What changes:
  - stone neutrals and a slate rail; the blaze (Chartaab orange) stays the primary action
  - dark mode elevation is the right way round: canvas darker than surface, dialogs lighter than both
  - --pc-font-family-body prefers Vazirmatn (Persian and English in one face), falling back to Alexandria
  - --pc-font-family-mono and --pc-font-family-display exist (the app asked for the first and got nothing)
"""
from __future__ import annotations

import hashlib
import json

from pc import (BLAZE, BLAZE_INK, BLAZE_LIGHT, BLAZE_SOFT, FAINT, GRANITE, INK, LINE, MUTED, PAPER, RAIL, ROOT, SLATE, STONE_PAPER,
                Manifest, write)

TOKEN_VERSION = 2
GREEN, GREEN_SOFT, GREEN_INK = "#1E9E5A", "#E1F5EA", "#13703F"
AMBER, AMBER_SOFT, AMBER_INK = "#F2A100", "#FFF3D6", "#855700"
RED, RED_SOFT, RED_INK = "#D92D3A", "#FCE5E7", "#A91E2A"
BLUE, BLUE_SOFT, BLUE_INK = "#2F6FDB", "#E4EDFC", "#1F55B5"


def colour(hexv, desc=None):
    h = hexv.lstrip("#").lower()
    v = {"colorSpace": "srgb", "components": [round(int(h[i:i + 2], 16) / 255, 4) for i in (0, 2, 4)], "hex": "#" + h[:6]}
    if len(h) == 8:
        v["alpha"] = round(int(h[6:], 16) / 255, 4)
    t = {"$type": "color", "$value": v}
    if desc:
        t["$description"] = desc
    return t


def px(v, d=None):
    t = {"$type": "dimension", "$value": {"value": v, "unit": "px"}}
    if d:
        t["$description"] = d
    return t


def ms(v, d=None):
    t = {"$type": "duration", "$value": {"value": v, "unit": "ms"}}
    if d:
        t["$description"] = d
    return t


def num(v, d=None):
    t = {"$type": "number", "$value": v}
    if d:
        t["$description"] = d
    return t


def bez(p, d=None):
    t = {"$type": "cubicBezier", "$value": p}
    if d:
        t["$description"] = d
    return t


def shadow(a, y, blur, d=None):
    t = {"$type": "shadow", "$value": {"color": {"colorSpace": "srgb", "components": [0, 0, 0], "alpha": a, "hex": "#000000"},
                                       "offsetX": {"value": 0, "unit": "px"}, "offsetY": {"value": y, "unit": "px"},
                                       "blur": {"value": blur, "unit": "px"}, "spread": {"value": 0, "unit": "px"}}}
    if d:
        t["$description"] = d
    return t


foundations = {
    "$description": "PostCairn, a Chartaab product: a waymark. Rough stones stacked into a cairn, a painted blaze on the top ones.",
    "palette": {
        "orange": {"base": colour(BLAZE, "The blaze: Compose, the next step, unread. Ink on it, never white text."),
                   "soft": colour(BLAZE_SOFT, "Quiet fills behind orange marks."), "print": colour("#FF8A5E"),
                   "ink": colour(BLAZE_INK, "Orange as text on white: links, focus. 5:1."), "light": colour(BLAZE_LIGHT, "Orange as text on dark.")},
        "ink": colour(INK, "Text."), "paper": colour(PAPER, "Surfaces."), "raised": colour("#F4F4F2", "Quiet surfaces."),
        "line": colour(LINE, "Dividers."), "muted": colour(MUTED, "Secondary text."), "faint": colour(FAINT, "Disabled marks. Not for text."),
        "steel": colour("#2E3036"),
        "granite": colour(GRANITE, "The light stones."), "slate": colour(SLATE, "The dark stones."), "rail": colour(RAIL, "The navigation rail."),
        "green": {"base": colour(GREEN), "soft": colour(GREEN_SOFT), "ink": colour(GREEN_INK)},
        "amber": {"base": colour(AMBER), "soft": colour(AMBER_SOFT), "ink": colour(AMBER_INK)},
        "red": {"base": colour(RED), "soft": colour(RED_SOFT), "ink": colour(RED_INK)},
        "blue": {"base": colour(BLUE), "soft": colour(BLUE_SOFT), "ink": colour(BLUE_INK)},
        "series": {f"{i + 1}": colour(c) for i, c in enumerate(["#16171B", "#FF5B23", "#1A9C8C", "#3D6FD8", "#8A63D2", "#B08A1E"])},
        "night": {"ground": colour("#0F1012"), "raised": colour("#1A1B1E"), "line": colour("#2C2E33"), "text": colour("#F1F1F3"), "muted": colour("#A4A6AD")},
    },
    "font": {
        "display": {"$type": "fontFamily", "$value": ["Alexandria", "Vazirmatn", "Tahoma", "sans-serif"], "$description": "Titles."},
        "text": {"$type": "fontFamily", "$value": ["Vazirmatn", "Alexandria", "Tahoma", "sans-serif"], "$description": "The interface and mail, Persian and English in one face."},
        "mono": {"$type": "fontFamily", "$value": ["ui-monospace", "Cascadia Mono", "SF Mono", "Menlo", "Consolas", "monospace"], "$description": "DNS values, API keys, queue IDs."},
        "weight": {"regular": {"$type": "fontWeight", "$value": 400}, "medium": {"$type": "fontWeight", "$value": 500},
                   "semibold": {"$type": "fontWeight", "$value": 600}, "bold": {"$type": "fontWeight", "$value": 700}},
    },
    "size": {"caption": px(12), "small": px(13), "body": px(15), "body-large": px(17), "title-4": px(19), "title-3": px(23),
             "title-2": px(29), "title-1": px(37), "display": px(54), "hero": px(76)},
    "leading": {"tight": num(1.2), "ui": num(1.6), "long": num(1.9, "Persian mail.")},
    "space": {f"{k}": px(v) for k, v in {1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64, 24: 96}.items()},
    "radius": {"small": px(6), "medium": px(10), "large": px(14), "pill": px(999)},
    "cut": {"$description": "Chartaab's clipped corner: on Compose and the sign-in card only.", "small": px(8), "medium": px(12), "large": px(20)},
    "hole": {"small": px(8), "medium": px(12), "large": px(18), "gap": px(6)},
    "layout": {"page": px(1240), "measure": px(700), "sidebar": px(264), "top-bar": px(60), "row": px(48), "target": px(44), "rail": px(64), "list": px(380), "icon": px(20, "Logos on sign-in buttons.")},
    "shadow": {"card": shadow(.10, 10, 24), "menu": shadow(.14, 8, 24), "dialog": shadow(.22, 20, 48)},
    "breakpoint": {"compact": px(720), "wide": px(1024), "page": px(1240)},
    "layer": {"bar": num(20), "menu": num(40), "scrim": num(49), "dialog": num(50), "toast": num(60)},
    "icon": {"small": px(16), "medium": px(20), "large": px(24), "feature": px(40)},
    "motion": {"fast": ms(120), "base": ms(180), "punch": ms(260), "stagger": ms(200), "slide": ms(320),
               "settle": ms(420, "A stone settling on the cairn."),
               "ease": bez([0.2, 0.8, 0.2, 1]), "ease-punch": bez([0.3, 1.6, 0.5, 1]), "ease-settle": bez([0.34, 1.4, 0.64, 1], "A stone landing.")},
}

SEM = {
    "light": dict(bg=PAPER, surface=PAPER, raised=STONE_PAPER, sunken="#ECECE9", elevated=PAPER, line=LINE, text=INK, muted=MUTED, faint=FAINT,
                  accent=BLAZE, on_accent=INK, accent_soft=BLAZE_SOFT, link=BLAZE_INK, focus=BLAZE_INK, hole="#2E3036", chad=BLAZE,
                  rail=RAIL, rail_text="#E9EAEC", selected="#ECEDEA", stone=GRANITE, stone_dark=SLATE,
                  ok_bg=GREEN_SOFT, ok_mark=GREEN, ok_text=GREEN_INK, wait_bg=AMBER_SOFT, wait_mark=AMBER, wait_text=AMBER_INK,
                  bad_bg=RED_SOFT, bad_mark=RED, bad_text=RED_INK, info_bg=BLUE_SOFT, info_mark=BLUE, info_text=BLUE_INK),
    "dark": dict(bg="#0F1012", surface="#1A1B1E", raised="#0F1012", sunken="#0A0B0C", elevated="#24262A", line="#2C2E33", text="#F1F1F3",
                 muted="#A4A6AD", faint="#55575E", accent=BLAZE, on_accent=INK, accent_soft="#3A2117", link=BLAZE_LIGHT, focus=BLAZE_LIGHT,
                 hole="#08090A", chad=BLAZE, rail="#08090A", rail_text="#C9CBCF", selected="#26282C", stone="#B4B7BA", stone_dark="#7E838B",
                 ok_bg="#15301F", ok_mark="#3DBE76", ok_text="#86E0AA", wait_bg="#33280F", wait_mark=AMBER, wait_text="#FFCF66",
                 bad_bg="#3A171B", bad_mark="#F0545F", bad_text="#FF9AA1", info_bg="#16243D", info_mark="#5B8FEA", info_text="#9DBDF7"),
}
DESC = dict(raised="The canvas behind panels: paper with a grain of stone.", elevated="Dialogs and menus: always the lightest surface.",
            rail="The navigation rail, slate.", selected="A selected row or folder: a stone tint, not orange.",
            stone="Light stones in illustrations and progress.", stone_dark="Dark stones.", accent="The blaze. Ink on it.")


def mode(name):
    c = SEM[name]
    col = {k.replace("_", "-"): colour(v, DESC.get(k)) for k, v in c.items() if k.split("_")[0] not in ("ok", "wait", "bad", "info")}
    col["status"] = {s: {"bg": colour(c[f"{s}_bg"]), "mark": colour(c[f"{s}_mark"]), "text": colour(c[f"{s}_text"])} for s in ("ok", "wait", "bad", "info")}
    return {"$description": f"PostCairn, {name} mode.", "color": col}


def flatten(prefix, node, out):
    for k, v in node.items():
        if k.startswith("$"):
            continue
        if isinstance(v, dict) and "$value" in v:
            out.append((f"{prefix}-{k}", v))
        elif isinstance(v, dict):
            flatten(f"{prefix}-{k}", v, out)


def css_value(t):
    v, typ = t["$value"], t.get("$type")
    if typ == "color":
        return v["hex"] + (f"{round(v['alpha'] * 255):02x}" if "alpha" in v else "")
    if typ in ("dimension", "duration"):
        return f'{v["value"]:g}{v["unit"]}'
    if typ == "fontFamily":
        return ", ".join(f'"{f}"' if " " in f or f[0].isupper() else f for f in v)
    if typ == "cubicBezier":
        return f"cubic-bezier({', '.join(f'{x:g}' for x in v)})"
    if typ == "shadow":
        dimensions = " ".join(f'{v[key]["value"]:g}{v[key]["unit"]}' for key in ("offsetX", "offsetY", "blur", "spread"))
        return dimensions + " " + css_value({"$type": "color", "$value": v["color"]})
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


def color_block(name, ind="  "):
    out = []
    flatten("--color", mode(name)["color"], out)
    return "\n".join(f"{ind}{k}: {css_value(v)};" for k, v in out)


PC_LAYER = """
:root {
  --pc-color-background-canvas: var(--color-raised);
  --pc-color-background-surface: var(--color-surface);
  --pc-color-background-elevated: var(--color-elevated);
  --pc-color-text-primary: var(--color-text);
  --pc-color-text-secondary: var(--color-muted);
  --pc-color-text-inverse: var(--palette-paper);
  --pc-color-border-default: var(--color-line);
  --pc-color-border-focus: var(--color-focus);
  --pc-color-action-primary-background: var(--color-accent);
  --pc-color-action-primary-text: var(--color-on-accent);
  --pc-color-status-success: var(--color-status-ok-text);
  --pc-color-status-warning: var(--color-status-wait-text);
  --pc-color-status-danger: var(--color-status-bad-text);
  --pc-font-family-body: var(--font-text);
  --pc-font-family-display: var(--font-display);
  --pc-font-family-mono: var(--font-mono);
  --pc-font-size-body: var(--size-body);
  --pc-font-size-heading: var(--size-title-2);
  --pc-space-1: var(--space-1);
  --pc-space-2: var(--space-2);
  --pc-space-3: var(--space-3);
  --pc-space-4: var(--space-4);
  --pc-space-5: var(--space-5);
  --pc-space-6: var(--space-6);
  --pc-space-7: var(--space-8);
  --pc-space-8: var(--space-10);
  --pc-radius-sm: var(--radius-small);
  --pc-radius-md: var(--radius-medium);
  --pc-radius-lg: var(--radius-large);
  --pc-shadow-popover: var(--shadow-dialog);
  --pc-motion-duration-short: var(--motion-fast);
  --pc-motion-duration-medium: var(--motion-base);
  --pc-color-navigation-background: var(--color-rail);
  --pc-color-navigation-text: var(--color-rail-text);
  --pc-color-action-selected: var(--color-selected);
}
"""


def build_css():
    out = []
    for g in ("palette", "font", "size", "leading", "space", "radius", "cut", "hole", "layout", "shadow", "breakpoint", "layer", "icon", "motion"):
        flatten(f"--{g}", foundations[g], out)
    root = "\n".join(f"  {k}: {css_value(v)};" for k, v in out)
    return f"""/*
 * PostCairn design tokens, version {TOKEN_VERSION}: a Chartaab product.
 * Generated by brand/build/tokens.py; edit there.
 * Modes: light (the default), dark. Switch with data-theme="dark" on any element; the dark mode also follows the system setting.
 * The --pc-* layer at the end is what app.css reads.
 */
:root {{
{root}
{color_block("light")}
}}

[data-theme="light"] {{
{color_block("light")}
}}

[data-theme="dark"] {{
{color_block("dark")}
}}

@media (prefers-color-scheme: dark) {{
  :root:not([data-theme]) {{
{color_block("dark", "    ")}
  }}
}}
{PC_LAYER}"""


def lum(h):
    h = h.lstrip("#")[:6]
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def ratio(a, b):
    x, y = sorted((lum(a), lum(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def contrast():
    lines, failed = [], 0
    for name, c in SEM.items():
        pairs = [("text", "bg", 4.5), ("text", "raised", 4.5), ("text", "surface", 4.5), ("text", "elevated", 4.5), ("text", "selected", 4.5),
                 ("muted", "bg", 4.5), ("muted", "raised", 4.5), ("muted", "surface", 4.5), ("muted", "elevated", 4.5), ("muted", "selected", 4.5),
                 ("link", "surface", 4.5), ("link", "raised", 4.5), ("focus", "surface", 3), ("on_accent", "accent", 4.5), ("rail_text", "rail", 4.5),
                 ("text", "accent_soft", 4.5), ("ok_text", "ok_bg", 4.5), ("wait_text", "wait_bg", 4.5), ("bad_text", "bad_bg", 4.5),
                 ("info_text", "info_bg", 4.5), ("accent", "surface", 3), ("accent", "rail", 3), ("stone_dark", "surface", 3)]
        for fg, bg, need in pairs:
            r = ratio(c[fg], c[bg])
            ok = r >= need
            failed += not ok
            lines.append(f"{name:5} {fg:11} on {bg:12} {r:5.2f}:1  needs {need}  {'pass' if ok else 'FAIL'}")
    for name, c in SEM.items():
        lines.append(f"{name:5} elevation: raised {lum(c['raised']):.3f} <= surface {lum(c['surface']):.3f} <= elevated {lum(c['elevated']):.3f}"
                     + ("" if name == "light" else ("  ok" if lum(c["raised"]) <= lum(c["surface"]) <= lum(c["elevated"]) else "  WRONG")))
    return lines, failed


def main():
    docs = {"foundations": foundations, "light": mode("light"), "dark": mode("dark")}
    for k, d in docs.items():
        write(f"tokens/postcairn.{k}.tokens.json", json.dumps(d, indent=1, ensure_ascii=False) + "\n")
    css = build_css()
    write("tokens/theme.css", css)
    lines, failed = contrast()
    write("tokens/contrast.txt", "\n".join(lines) + "\n")
    print("\n".join(l for l in lines if "FAIL" in l or "WRONG" in l) or "contrast and elevation: all pass")
    if failed:
        raise SystemExit(f"{failed} pairs fail")
    m = Manifest("tokens")
    for k in docs:
        m.add("data", f"tokens/postcairn.{k}.tokens.json", f"tokens-{k}", f"postcairn.{k}.tokens.json", "DTCG 2025.10 design tokens.", ["tokens"])
    m.add("data", "tokens/theme.css", "theme-css", "theme.css", "A drop-in for packages/ui/src/chartaab/theme.css: every variable app.css reads, light and dark.", ["tokens", "css"])
    m.add("data", "tokens/contrast.txt", "contrast", "contrast.txt", "Every promised pair, measured, and the dark elevation order.", ["accessibility"])
    m.save()


if __name__ == "__main__":
    main()
