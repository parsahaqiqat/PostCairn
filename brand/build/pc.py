"""What every PostCairn generator shares: colour, type, files.

The idea, "Waymark": hikers build cairns from rough stones and paint a blaze on them so the next person finds the way.
PostCairn is that marker for a company's mail: its own server, and a guided path through setting it up. In DNS setup
every record that matches adds a stone; the blaze always marks what to do next.
"""
from __future__ import annotations

import json
import pathlib

from pen import n  # noqa: F401

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent
REPO = ROOT.parent / "repo"
# Chartaab's own kit, wherever this product's folder sits under Projects
CHARTAAB = next((p / "Chartaab" / "brand" for p in ROOT.parents if (p / "Chartaab" / "brand").is_dir()), ROOT.parent.parent / "Chartaab" / "brand")

# ---------------------------------------------------------------- colour
BLAZE = "#FF5B23"        # the painted blaze: Chartaab's orange. Ink on it.
BLAZE_SOFT = "#FFE6DC"
BLAZE_INK = "#B83A0C"    # orange as text on white
BLAZE_LIGHT = "#FF8A5E"  # orange as text on dark
INK = "#16171B"
GRANITE = "#8E9296"      # the light stones
GRANITE_DARK = "#6F7378"  # their undersides
SLATE = "#565B63"        # the dark stones, secondary marks
SLATE_DARK = "#43474E"
RAIL = "#2C3036"         # the navigation rail: slate at night
PAPER = "#FFFFFF"
STONE_PAPER = "#F4F4F2"  # the canvas: paper with a grain of stone in it
LINE = "#E3E3E0"
MUTED = "#5F636A"
FAINT = "#B9BBBE"
# on dark grounds the stones lighten so they still read
GRANITE_N, GRANITE_N_DARK, SLATE_N, SLATE_N_DARK = "#B4B7BA", "#989CA0", "#7E838B", "#686C73"

DISPLAY = UI = "Estedad"   # Chartaab's one family, for titles, the interface and mail
NAME = "PostCairn"
ENDORSE = "A Chartaab product"


def svg(w, h, body, title, vb=None, defs="", extra=""):
    vb = vb or f"0 0 {n(w)} {n(h)}"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{n(w)}" height="{n(h)}" role="img" aria-label="{title}"{extra}>'
            f"<title>{title}</title>{'<defs>' + defs + '</defs>' if defs else ''}{body}</svg>\n")


def write(rel, content):
    p = ROOT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, bytes):
        p.write_bytes(content)
    else:
        p.write_text(content, encoding="utf-8", newline="\n")
    return p


class Manifest:
    def __init__(self, name):
        self.name, self.items = name, []

    def add(self, collection, file, slug, name, description="", tags=()):
        self.items.append(dict(collection=collection, file=file, slug=slug, name=name, description=description, tags=list(tags)))

    def save(self):
        write(f"build/manifest/{self.name}.json", json.dumps(self.items, indent=1, ensure_ascii=False))
        print(f"{self.name}: {len(self.items)} assets")


class Renders:
    def __init__(self, name):
        self.name, self.jobs = name, []

    def add(self, svg_rel, png_rel, width, background=None):
        self.jobs.append(dict(svg=svg_rel, png=png_rel, width=width, background=background))

    def save(self):
        write(f"build/jobs/{self.name}.json", json.dumps(self.jobs, indent=0))
