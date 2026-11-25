"""Contact sheet of the logo files: python check.py -> build/_check/logo.html"""
import pathlib

HERE = pathlib.Path(__file__).parent
OUT = HERE / "_check"
r = lambda p: "../../" + p

items = [("logo/postcairn.png", "#fff"), ("logo/postcairn-white.png", "#121316"), ("logo/postcairn-mono.png", "#fff"), ("logo/postcairn-grain.png", "#fff"),
         ("logo/postcairn-stacked.png", "#fff"), ("logo/postcairn-stacked-white.png", "#121316"), ("logo/postcairn-endorsed.png", "#fff"),
         ("logo/postcairn-endorsed-white.png", "#121316"), ("logo/postcairn-wordmark-ink.png", "#fff"), ("logo/postcairn-clear-space.png", "#fff")]
cells = "".join(f'<div style="background:{bg};padding:22px;display:flex;align-items:center;justify-content:center"><img src="{r(p)}" style="max-width:100%;max-height:220px"></div>' for p, bg in items)
syms = "".join(f'<div style="background:{bg};padding:14px;display:flex;justify-content:center"><img src="{r("logo/postcairn-" + s + ".png")}" style="width:150px"></div>'
               for s, bg in [("symbol", "#fff"), ("symbol-grain", "#fff"), ("symbol-dark", "#121316"), ("symbol-small", "#fff"), ("symbol-mono", "#fff")])
fav = "".join(f'<img src="{r(f"icons/app/favicon-{px}.png")}" style="width:{px}px;height:{px}px;image-rendering:pixelated">' for px in (16, 32, 48))
tiles = "".join(f'<img src="{r(p)}" style="width:{w}px;border-radius:{rad}px">' for p, w, rad in [("icons/app/apple-touch-icon.png", 90, 20), ("icons/app/icon-192.png", 96, 22), ("icons/app/maskable-512.png", 96, 48)])
html = (f'<!doctype html><body style="margin:0;padding:20px;background:#ccc"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">{cells}</div>'
        f'<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:10px">{syms}</div>'
        f'<div style="display:flex;gap:20px;align-items:flex-end;background:#fff;padding:16px;margin-top:10px">{fav}{tiles}'
        f'<span style="background:#202124;padding:8px;display:flex;gap:10px"><img src="{r("icons/app/favicon.svg")}" width="16"><img src="{r("icons/app/favicon.svg")}" width="32"></span></div></body>')
OUT.mkdir(exist_ok=True)
(OUT / "logo.html").write_text(html, encoding="utf-8")
print(OUT / "logo.html")
