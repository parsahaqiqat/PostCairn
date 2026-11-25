"""Brand surfaces around the app: the sign-in panel art, GitHub images, a logo for email footers.
    python art.py   then   node capture.mjs build/jobs/art.json
"""
from __future__ import annotations

import json
import re

from contours import contour_svg
from logo_files import endorsement, symbol, symbol_box, word_shape
from outline import shape_d
from pc import RAIL, ROOT, Manifest, n, svg, write
from screens import fonts_css

M = Manifest("art")
JOBS = []


def word(color):
    g, wd = word_shape()
    b = g.bounds
    return f'<svg viewBox="{n(b[0] - 10)} -290 {n(b[2] - b[0] + 20)} 400"><path d="{shape_d(g)}" fill="{color}" fill-rule="evenodd"/></svg>'


def sym(px, mode="color"):
    vb = symbol_box(1024)
    return f'<svg viewBox="{" ".join(n(v) for v in vb)}" width="{px}" height="{px}">{symbol(1024, mode)}</svg>'


def auth_panel():
    """The sign-in panel's art, as one SVG the app can use as the left panel's background: slate, the trail map, the cairn."""
    w, h = 620, 900
    vb = symbol_box(1024)
    k = 230 / vb[2]
    cairn = f'<g transform="translate({n(60 - vb[0] * k)} {n(h - 300 - vb[1] * k)}) scale({n(k)})">{symbol(1024, "dark")}</g>'
    body = f'<rect width="{w}" height="{h}" fill="{RAIL}"/>{contour_svg(w, h, "#FFFFFF", .13, 1.2)}{cairn}'
    write("art/auth-panel.svg", svg(w, h, body, "PostCairn"))
    M.add("art", "art/auth-panel.svg", "auth-panel", "Sign-in panel", "Slate, a contour map, the cairn standing bottom left. Scales to the panel with xMidYMid slice.", ["art", "sign-in"])
    write("art/contours.svg", svg(1200, 800, contour_svg(1200, 800, "#2C3036", .5, 1.4, step=20), "Contour lines"))
    M.add("art", "art/contours.svg", "contours", "Contour lines", "The trail map on its own, for slides, the docs site and empty states.", ["art", "pattern"])


def page(name, inner, w, h, theme="light"):
    html = (f'<!doctype html><html data-theme="{theme}"><head><meta charset="utf-8"><title>{name}</title><link rel="stylesheet" href="../../tokens/theme.css">'
            f'<style>{fonts_css()}html,body{{margin:0}}#frame{{width:{w}px;height:{h}px;overflow:hidden;position:relative;font-family:var(--pc-font-family-body)}}'
            f'#frame svg.w{{display:block}}</style></head><body><div id="frame">{inner}</div><script>document.fonts.ready.then(()=>document.body.dataset.ready=1)</script></body></html>')
    write(f"art/html/{name}.html", html)
    return f"art/html/{name}.html"


def chartaab(px):
    s = (ROOT.parent.parent / "Chartaab" / "brand" / "logo" / "chartaab-symbol-plain.svg").read_text(encoding="utf-8")
    return re.sub(r"<title>.*?</title>", "", s).replace("<svg ", f'<svg width="{px}" height="{px}" ', 1)


def github():
    social = (f'<div style="position:absolute;inset:0;background:{RAIL}"></div><svg style="position:absolute;inset:0" width="1280" height="640" viewBox="0 0 1280 640">{contour_svg(1280, 640, "#FFFFFF", .11, 1.3)}</svg>'
              f'<div style="position:absolute;left:96px;top:150px;display:flex;flex-direction:column;gap:30px">'
              f'<div style="display:flex;align-items:flex-end;gap:34px">{sym(200, "dark")}<div style="width:520px;margin-bottom:24px">{word("#FFFFFF").replace("<svg ", "<svg class=w width=520 ")}</div></div>'
              f'<p style="margin:0;color:#E9EAEC;font:500 27px/1.45 Vazirmatn;max-width:36ch">Self-hosted mail for teams: webmail in Persian and English, administration, guided DNS setup and a mail API.</p>'
              f'<span style="display:flex;gap:10px;align-items:center;color:#C9CBCF;font:500 18px Alexandria">{chartaab(20)}A Chartaab product</span></div>')
    JOBS.append(dict(html=page("github-social", social, 1280, 640), png="github/social-preview.png", sel="#frame", scale=1))
    M.add("github", "github/social-preview.png", "social-preview", "GitHub social preview", "1280 x 640: Settings, Social preview.", ["github"])
    for theme, bg, ink, txt, mode in (("light", "#FFFFFF", "#16171B", "#3A3C44", "color"), ("dark", "#0D1117", "#F1F1F3", "#C9D1D9", "dark")):
        head = (f'<div style="position:absolute;inset:0;background:{bg}"></div><div style="position:absolute;inset:0;display:flex;align-items:center;gap:36px;padding-left:20px">'
                f'{sym(190, mode)}<div style="width:420px">{word(ink).replace("<svg ", "<svg class=w width=420 ")}</div>'
                f'<p style="margin:0;font:400 22px/1.5 Vazirmatn;color:{txt};max-width:34ch">Your mail on your own server: webmail in Persian and English, administration and guided DNS setup.</p></div>')
        JOBS.append(dict(html=page(f"readme-{theme}", head, 1600, 300, theme), png=f"github/readme-header-{theme}.png", sel="#frame", scale=1))
        M.add("github", f"github/readme-header-{theme}.png", f"readme-{theme}", f"README header, {theme}", "1600 x 300. Use both in a <picture> with prefers-color-scheme.", ["github"])


def email_logo():
    """A PNG of the logo for email footers and notifications: mail clients don't show SVG."""
    JOBS.append(dict(html=page("email-logo", f'<div style="position:absolute;inset:0;background:#fff;display:flex;align-items:center;justify-content:center">'
                                              f'<img src="../../logo/postcairn.svg" style="width:560px"></div>', 600, 160), png="email/postcairn-email-600.png", sel="#frame", scale=1))
    M.add("email", "email/postcairn-email-600.png", "email-logo", "Logo for email", "600 x 160 PNG on white, shown at 300 x 80: notification emails, signatures. Mail clients don't render SVG.", ["email"])


def main():
    auth_panel()
    github()
    email_logo()
    write("build/jobs/art.json", json.dumps(JOBS, indent=0))
    M.save()


if __name__ == "__main__":
    main()
