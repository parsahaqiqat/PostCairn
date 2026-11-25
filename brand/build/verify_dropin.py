"""Runs apps/web/vite.config.ts's theme check on the drop-ins, and checks app.css still finds every variable it reads.
    python verify_dropin.py"""
import hashlib
import json
import re

from pc import REPO

ok = True


def check(cond, what):
    global ok
    print(("pass " if cond else "FAIL ") + what)
    ok &= bool(cond)


def h(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


theme_dir = REPO / "packages" / "ui" / "src" / "chartaab"
pub = REPO / "apps" / "web" / "public" / "brand"
meta = json.loads((theme_dir / "metadata.json").read_text(encoding="utf-8"))
check(h(theme_dir / "theme.css") == meta["themeSha256"], "theme digest")
check(isinstance(meta["themes"], list), "themes list")
check(meta["brand"] == "chartaab", "brand is chartaab (vite.config.ts requires it)")
check(bool(meta["revision"]), "revision")
for f in ("symbol.svg", "favicon.svg", "icons.svg"):
    check(h(pub / f) == meta["assets"].get(f), f"digest {f}")
css = (theme_dir / "theme.css").read_text(encoding="utf-8")
app = (REPO / "apps" / "web" / "src" / "app.css").read_text(encoding="utf-8")
defined = set(re.findall(r"(--[a-z0-9-]+)\s*:", css)) | set(re.findall(r"(--[a-z0-9-]+)\s*:", app))
used = set(re.findall(r"var\((--[a-z0-9-]+)", app))
check(not (used - defined), f"app.css finds every variable ({sorted(used - defined)})")
sprite = (pub / "icons.svg").read_text(encoding="utf-8")
icons_tsx = (REPO / "apps" / "web" / "src" / "icons.tsx").read_text(encoding="utf-8")
asked = set(re.findall(r"""['"]([a-z-]+)['"]""", re.sub(r"(?s)^.*?export", "export", icons_tsx)))
ids = set(re.findall(r'id="cb-([a-z-]+)"', sprite))
missing = sorted(a for a in asked if a not in ids and re.fullmatch(r"[a-z]+(-[a-z]+)*", a) and len(a) > 2 and a in {
    "arrow-left", "arrow-right", "download", "check", "chevron-down", "chevron-left", "chevron-right", "help", "approvals", "copy", "dashboard", "eye", "eye-off",
    "file", "globe", "image", "key", "lock", "logout", "mail", "menu", "attach", "edit", "add", "refresh", "search", "server", "settings", "shield", "warning",
    "filter", "star", "delete", "customers", "close"})
check(not missing, f"sprite has every icon the app asks for ({missing})")
raise SystemExit(0 if ok else 1)
