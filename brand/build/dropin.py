"""Puts the kit into the product repository clone (../../repo) on the checked-out branch: the theme, its metadata, the
brand artwork the app shows, and the whole kit under brand/. Refuses to run on main.
    python dropin.py"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess

from pc import REPO, ROOT

SKIP = {"_check", "_frames", "__pycache__", "node_modules", "board-v1"}


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)


def main():
    branch = subprocess.run(["git", "-C", str(REPO), "branch", "--show-current"], capture_output=True, text=True).stdout.strip()
    if branch in ("main", "master", ""):
        raise SystemExit(f"The repo is on '{branch}'. Switch to the brand-kit branch first.")
    theme_dir = REPO / "packages" / "ui" / "src" / "chartaab"
    pub = REPO / "apps" / "web" / "public" / "brand"
    copy(ROOT / "tokens" / "theme.css", theme_dir / "theme.css")
    copy(ROOT / "icons" / "app" / "symbol.svg", pub / "symbol.svg")
    copy(ROOT / "icons" / "app" / "favicon.svg", pub / "favicon.svg")
    copy(ROOT / "icons" / "icons.svg", pub / "icons.svg")
    for f in ("apple-touch-icon.png", "icon-192.png", "icon-512.png", "maskable-512.png"):
        copy(ROOT / "icons" / "app" / f, pub / f)
    # count the revision from main, so running this twice doesn't bump it twice
    old = json.loads(subprocess.run(["git", "-C", str(REPO), "show", "origin/main:packages/ui/src/chartaab/metadata.json"], capture_output=True, text=True, encoding="utf-8").stdout)
    meta = {"brand": "chartaab", "product": "postcairn", "revision": str(int(old.get("revision", "1")) + 1),
            "themeSha256": sha(theme_dir / "theme.css"), "themes": old.get("themes", ["system", "light", "dark"]),
            "assets": {f: sha(pub / f) for f in ("symbol.svg", "favicon.svg", "icons.svg")}}
    (theme_dir / "metadata.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8", newline="\n")
    dst = REPO / "brand"
    if dst.exists():
        shutil.rmtree(dst)
    for src in ROOT.rglob("*"):
        rel = src.relative_to(ROOT)
        if src.is_dir() or SKIP & set(rel.parts) or rel.name.startswith("_"):
            continue
        copy(src, dst / rel)
    print(f"theme, metadata, brand artwork and brand/ written into {REPO} ({branch}), revision {meta['revision']}")


if __name__ == "__main__":
    main()
