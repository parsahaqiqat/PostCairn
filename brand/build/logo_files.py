"""The master logo files, outlined (plain filled shapes), and the web icon sources.
    python logo_files.py   -> logo/*.svg, icons/app/*.svg, build/jobs/logo.json, build/manifest/logo.json
"""
from __future__ import annotations

import re

from shapely.ops import unary_union

from letters import DESC, H, W, word
from logo import BASE, blazes, bounds, cairn, flecks, undersides
from outline import shape_d, stroke_shape
from pc import (BLAZE, CHARTAAB, ENDORSE, GRANITE, GRANITE_DARK, GRANITE_N, GRANITE_N_DARK, INK, PAPER, SLATE, SLATE_DARK, SLATE_N,
                SLATE_N_DARK, STONE_PAPER, Manifest, Renders, n, svg, write)
from shape import Word

GUIDE = "#7C93C9"
NIGHT = "#121316"


def path(geom, fill, extra=""):
    return f'<path d="{shape_d(geom)}" fill="{fill}" fill-rule="evenodd"{extra}/>'


# ---------------------------------------------------------------- the symbol

TONES = {"color": {"light": (GRANITE, GRANITE_DARK), "dark": (SLATE, SLATE_DARK)},
         "dark": {"light": (GRANITE_N, GRANITE_N_DARK), "dark": (SLATE_N, SLATE_N_DARK)}}


def symbol(S=1024, mode="color", small=False, grain=False):
    """mode: color | dark (lighter stones, for dark grounds) | mono | mono-white."""
    stones = cairn(S, small)
    bl = blazes(S, small)
    if mode in ("mono", "mono-white"):
        c = INK if mode == "mono" else PAPER
        ring = bl.buffer(S * .014).difference(bl)
        return path(unary_union([p for p, _ in stones]).difference(ring), c)
    body = ""
    shades = undersides(S, small)
    for (p, tone), (u, _) in zip(stones, shades):
        top, under = TONES[mode][tone]
        body += path(p, top) + path(u, under)
    if grain and not small:
        lt, dk = flecks(S)
        body += path(lt, "#FFFFFF", ' fill-opacity=".22"') + path(dk, "#000000", ' fill-opacity=".16"')
    body += path(bl, BLAZE)
    return body


def symbol_box(S=1024, small=False):
    """A square view box around the cairn with even air."""
    x0, y0, x1, y1 = bounds(S, small)
    side = max(x1 - x0, y1 - y0) * 1.12
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return (cx - side / 2, cy - side / 2, side, side)


# ---------------------------------------------------------------- the word and lockups

def word_shape():
    wd = word()
    parts = []
    from shapely.geometry import Point
    for ch, strokes, dots, lo, ro in wd["letters"]:
        g = stroke_shape(strokes, W)
        for cx, cy in dots:
            g = unary_union([g, Point(cx, cy).buffer(W / 2 + 4, quad_segs=24)])
        parts.append(g)
    return unary_union(parts), wd


CAIRN_H = H + DESC + 20     # the cairn spans the ascender to below the descender
GAP = 70


def placed_symbol(mode="color", grain=False):
    """The symbol scaled so the cairn is CAIRN_H tall and stands on the baseline. Returns (svg group, left, width)."""
    S = 1024
    x0, y0, x1, y1 = bounds(S)
    k = CAIRN_H / (y1 - y0)
    w = (x1 - x0) * k
    body = symbol(S, mode, grain=grain)
    tx, ty = -x0 * k, -y1 * k + DESC + 10
    return f'<g transform="translate({n(tx)} {n(ty)}) scale({n(k)})">{body}</g>', w


def horizontal(mode="color", grain=False):
    g, wd = word_shape()
    sym, sw = placed_symbol("dark" if mode == "white" else ("mono" if mode == "mono" else "color"), grain)
    color = PAPER if mode == "white" else INK
    body = f'<g transform="translate({n(-sw - GAP)} 0)">{sym}</g>' + path(g, color)
    b = g.bounds
    return body, (-sw - GAP, -CAIRN_H + DESC + 10, b[2], DESC + 10)


def stacked(mode="color"):
    g, wd = word_shape()
    sym, sw = placed_symbol("dark" if mode == "white" else "color")
    b = g.bounds
    wx = (b[2] - b[0]) / 2 - sw / 2
    lift = DESC + 60
    body = f'<g transform="translate({n(wx)} {n(-H - lift - DESC - 10)})">{sym}</g>' + path(g, PAPER if mode == "white" else INK)
    return body, (b[0], -H - lift - CAIRN_H, b[2], DESC)


def wordmark(color=INK):
    g, wd = word_shape()
    b = g.bounds
    return path(g, color), (b[0], -H, b[2], DESC)


def chartaab_symbol():
    s = (CHARTAAB / "logo" / "chartaab-symbol-plain.svg").read_text(encoding="utf-8")
    return re.sub(r"<title>.*?</title>", "", s.split(">", 1)[1].rsplit("</svg>", 1)[0])


def endorsement(color=INK, size=58):
    w = Word("Alexandria[wght].ttf", ENDORSE, size, {"wght": 500}, keep_dots=True)
    sym = size * 1.08
    gap = size * .42
    y = sym / 2 + size * .72 / 2
    return (f'<g transform="scale({n(sym / 512)})">{chartaab_symbol()}</g>'
            f'<path transform="translate({n(sym + gap)} {n(y)})" d="{w.d}" fill="{color}"/>'), sym + gap + w.width, sym


def endorsed(mode="color"):
    body, (x0, y0, x1, y1) = horizontal(mode)
    eb, ew, eh = endorsement(PAPER if mode == "white" else INK)
    body += f'<g transform="translate({n(x0)} {n(y1 + 70)})">{eb}</g>'
    return body, (x0, y0, max(x1, x0 + ew), y1 + 70 + eh)


def clear_space():
    body, (x0, y0, x1, y1) = horizontal()
    c = 120   # the height of the top stone and its blaze
    g = (f'<rect x="{n(x0 - c)}" y="{n(y0 - c)}" width="{n(x1 - x0 + 2 * c)}" height="{n(y1 - y0 + 2 * c)}" fill="none" stroke="{GUIDE}" stroke-width="3" stroke-dasharray="12 8"/>'
         f'<rect x="{n(x0 - c)}" y="{n(y0)}" width="{c}" height="{c}" fill="{GUIDE}" fill-opacity=".2"/>')
    return body + g, (x0 - c - 20, y0 - c - 20, x1 + c + 20, y1 + c + 20)


# ---------------------------------------------------------------- web icons

def tile(S=512, bg=STONE_PAPER, scale=.72, small=False, radius=None):
    """A square tile with the cairn on it (apple-touch, PWA). radius None: full bleed (the platform rounds it)."""
    vx, vy, vs, _ = symbol_box(1024, small)
    k = S * scale / vs
    tx, ty = S / 2 - (vx + vs / 2) * k, S / 2 - (vy + vs / 2) * k
    r = f' rx="{radius}"' if radius else ""
    return f'<rect width="{S}" height="{S}" fill="{bg}"{r}/><g transform="translate({n(tx)} {n(ty)}) scale({n(k)})">{symbol(1024, small=small)}</g>'


def favicon():
    """The small cairn; the stones lighten in a dark browser tab."""
    vx, vy, vs, _ = symbol_box(1024, small=True)
    light = symbol(1024, small=True)
    dark = symbol(1024, "dark", small=True)
    css = "<style>.d{display:none}@media (prefers-color-scheme:dark){.l{display:none}.d{display:inline}}</style>"
    return svg(32, 32, f'{css}<g class="l">{light}</g><g class="d">{dark}</g>', "PostCairn", vb=f"{n(vx)} {n(vy)} {n(vs)} {n(vs)}")


def main():
    m, r = Manifest("logo"), Renders("logo")

    def save(rel, body, b, label="PostCairn", w=1200, pad=40):
        x0, y0, x1, y1 = b
        vb = (x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad)
        write(rel, svg(w, w * vb[3] / vb[2], body, label, vb=" ".join(n(v) for v in vb)))

    def out(coll, rel, slug, name, desc, tags, png_w=None, bg=None):
        m.add(coll, rel, slug, name, desc, tags)
        if png_w:
            pr = rel.replace(".svg", ".png")
            r.add(rel, pr, png_w, bg)
            m.add(coll + "-png", pr, slug + "-png", name + ", PNG", f"{png_w} px wide" + (", transparent." if bg is None else "."), tags)

    for mode, name, desc, bg in [
        ("color", "Cairn and word", "The logo: the cairn standing on the baseline beside the drawn word.", None),
        ("white", "Cairn and word, on dark", "On dark grounds: the stones lighten, the word turns white, the blaze stays.", NIGHT),
        ("mono", "Cairn and word, one colour", "One colour, for stamps and engraving: the blaze is cut out of the stones.", None)]:
        body, b = horizontal(mode)
        rel = f"logo/postcairn{'' if mode == 'color' else '-' + mode}.svg"
        save(rel, body, b)
        out("logo", rel, "logo" if mode == "color" else f"logo-{mode}", name, desc, ["logo", mode], 1600, bg)
    body, b = horizontal("color", grain=True)
    save("logo/postcairn-grain.svg", body, b)
    out("logo", "logo/postcairn-grain.svg", "logo-grain", "Cairn and word, with granite flecks", "For large sizes only: posters, the sign-in panel, a slide.", ["logo"], 2400)
    for mode, bg in (("color", None), ("white", NIGHT)):
        body, b = stacked(mode)
        rel = f"logo/postcairn-stacked{'' if mode == 'color' else '-white'}.svg"
        save(rel, body, b)
        out("logo", rel, f"stacked{'' if mode == 'color' else '-white'}", "Stacked" + ("" if mode == "color" else ", on dark"), "The cairn above the word, for square spaces.", ["logo", "stacked"], 1200, bg)
    for mode, color, bg in (("ink", INK, None), ("white", PAPER, NIGHT)):
        body, b = wordmark(color)
        save(f"logo/postcairn-wordmark-{mode}.svg", body, b)
        out("logo", f"logo/postcairn-wordmark-{mode}.svg", f"wordmark-{mode}", f"Wordmark, {mode}", "The word alone, for running text and tight headers.", ["logo", "wordmark"], 1600, bg)
    for mode, bg in (("color", None), ("white", NIGHT)):
        body, b = endorsed(mode)
        rel = f"logo/postcairn-endorsed{'' if mode == 'color' else '-white'}.svg"
        save(rel, body, b, "PostCairn, a Chartaab product", pad=50)
        out("logo", rel, f"endorsed{'' if mode == 'color' else '-white'}", "With the Chartaab line" + ("" if mode == "color" else ", on dark"),
            "For the sign-in page footer, the README, the download page and documents.", ["logo", "endorsed"], 1600, bg)
    body, b = clear_space()
    save("logo/postcairn-clear-space.svg", body, b, "Clear space", pad=0)
    out("logo", "logo/postcairn-clear-space.svg", "clear-space", "Clear space", "Keep the height of the top stone clear on every side.", ["logo", "rules"], 1600, "#FFFFFF")

    for slug, mode, small, grain, name, desc, bg in [
        ("symbol", "color", False, False, "Symbol", "Four rough stones, light and dark in turn; one blaze painted across the top two.", None),
        ("symbol-grain", "color", False, True, "Symbol, with flecks", "Granite flecks, for 256 px and up.", None),
        ("symbol-dark", "dark", False, False, "Symbol, on dark", "Lighter stones, so the cairn reads on dark grounds.", NIGHT),
        ("symbol-small", "color", True, False, "Symbol, small", "Three chunkier stones and a wider blaze, for 32 px and under.", None),
        ("symbol-mono", "mono", False, False, "Symbol, one colour", "The blaze cut out of the stones.", None)]:
        vb = symbol_box(1024, small)
        write(f"logo/postcairn-{slug}.svg", svg(512, 512, symbol(1024, mode, small, grain), "PostCairn", vb=" ".join(n(v) for v in vb)))
        out("logo", f"logo/postcairn-{slug}.svg", slug, name, desc, ["logo", "symbol"], 1024, bg)

    # web icons: the in-app symbol, the favicon, touch and PWA tiles
    vb = symbol_box(1024)
    write("icons/app/symbol.svg", svg(512, 512, symbol(1024), "PostCairn", vb=" ".join(n(v) for v in vb)))
    write("icons/app/favicon.svg", favicon())
    write("icons/app/apple-touch-icon.svg", svg(180, 180, tile(180, scale=.74), "PostCairn"))
    write("icons/app/icon-512.svg", svg(512, 512, tile(512, scale=.72), "PostCairn"))
    write("icons/app/maskable-512.svg", svg(512, 512, tile(512, scale=.56), "PostCairn"))
    write("icons/app/favicon-16.svg", svg(16, 16, symbol(1024, small=True), "PostCairn", vb=" ".join(n(v) for v in symbol_box(1024, True))))
    for src, png, px in [("icons/app/apple-touch-icon.svg", "icons/app/apple-touch-icon.png", 180), ("icons/app/icon-512.svg", "icons/app/icon-512.png", 512),
                         ("icons/app/icon-512.svg", "icons/app/icon-192.png", 192), ("icons/app/maskable-512.svg", "icons/app/maskable-512.png", 512),
                         ("icons/app/favicon-16.svg", "icons/app/favicon-16.png", 16), ("icons/app/favicon-16.svg", "icons/app/favicon-32.png", 32),
                         ("icons/app/favicon-16.svg", "icons/app/favicon-48.png", 48)]:
        r.add(src, png, px, None)
    for rel, slug, name, desc in [("icons/app/symbol.svg", "app-symbol", "In-app symbol", "The cairn the app shows beside its name (public/brand/symbol.svg)."),
                                  ("icons/app/favicon.svg", "favicon-svg", "Favicon, SVG", "Three stones; they lighten in a dark browser tab."),
                                  ("icons/app/apple-touch-icon.png", "apple-touch-icon", "Apple touch icon", "180 px, stone paper ground."),
                                  ("icons/app/icon-512.png", "pwa-512", "Web app icon, 512", "For a web app manifest."),
                                  ("icons/app/icon-192.png", "pwa-192", "Web app icon, 192", "For a web app manifest."),
                                  ("icons/app/maskable-512.png", "maskable-512", "Maskable icon, 512", "Everything inside the safe zone.")]:
        m.add("app-icons", rel, slug, name, desc, ["icon"])
    m.save()
    r.save()


if __name__ == "__main__":
    main()
