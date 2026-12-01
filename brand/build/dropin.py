"""Copy the brand kit's current theme and artwork into the web app."""
import hashlib
import json
import shutil

from pc import REPO, ROOT


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    theme_dir = REPO / "packages" / "ui" / "src" / "chartaab"
    pub = REPO / "apps" / "web" / "public" / "brand"
    theme = theme_dir / "theme.css"
    metadata = theme_dir / "metadata.json"
    snapshot = json.loads(metadata.read_text(encoding="utf-8"))
    shutil.copyfile(ROOT / "tokens" / "theme.css", theme)
    shutil.copyfile(ROOT / "icons" / "icons.svg", pub / "icons.svg")
    shutil.copyfile(ROOT / "art" / "auth-panel.svg", pub / "trail-map.svg")
    shutil.copyfile(ROOT / "logo" / "postcairn-wordmark-ink.svg", pub / "wordmark.svg")
    for name in ("symbol.svg", "favicon.svg", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "maskable-512.png"):
        shutil.copyfile(ROOT / "icons" / "app" / name, pub / name)
    theme_hash = sha(theme)
    assets = {name: sha(pub / name) for name in snapshot["assets"]}
    if (theme_hash, assets) != (snapshot["themeSha256"], snapshot["assets"]):
        snapshot.update(revision=str(int(snapshot["revision"]) + 1), themeSha256=theme_hash, assets=assets)
        metadata.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
    print(f"Applied PostCairn brand revision {snapshot['revision']}.")


if __name__ == "__main__":
    main()
