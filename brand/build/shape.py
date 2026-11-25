"""Persian text as SVG outlines (HarfBuzz shaping), with the dots found and handed back separately,
so a direction can redraw them (answer bubbles, almonds...).

    w = Word("Rubik[wght].ttf", "کنکور استادی", size=120, axes={"wght": 700})
    w.d          letters without the dots (or with them, if keep_dots)
    w.dots       [(cx, cy, w, h)] in the same space: x from the ink's left edge, baseline at y=0, y down
    w.x0, w.top, w.x1, w.bottom, w.width
"""
from __future__ import annotations

import pathlib

import uharfbuzz as hb
from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen

FONTS = pathlib.Path(__file__).resolve().parent.parent / "fonts-src"  # brand/fonts-src
_faces: dict = {}


def _face(name):
    if name not in _faces:
        _faces[name] = hb.Face((FONTS / name).read_bytes())
    return _faces[name]


def n(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


class Contours(BasePen):
    """Collects each contour separately: its SVG commands and its bounds."""

    def __init__(self):
        super().__init__(None)
        self.items, self._cmd, self._pts = [], [], []

    def _moveTo(self, p):
        self._cmd = [f"M{n(p[0])} {n(p[1])}"]
        self._pts = [p]

    def _lineTo(self, p):
        self._cmd.append(f"L{n(p[0])} {n(p[1])}")
        self._pts.append(p)

    def _curveToOne(self, a, b, c):
        self._cmd.append(f"C{n(a[0])} {n(a[1])} {n(b[0])} {n(b[1])} {n(c[0])} {n(c[1])}")
        self._pts += [a, b, c]

    def _qCurveToOne(self, a, b):
        self._cmd.append(f"Q{n(a[0])} {n(a[1])} {n(b[0])} {n(b[1])}")
        self._pts += [a, b]

    def _closePath(self):
        self._cmd.append("Z")
        xs = [p[0] for p in self._pts]
        ys = [p[1] for p in self._pts]
        self.items.append(("".join(self._cmd), (min(xs), min(ys), max(xs), max(ys))))

    _endPath = _closePath


import re as _re

_ARABIC = _re.compile(r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]")
_LTR_RUN = _re.compile(r"[0-9۰-۹٠-٩A-Za-z٫٬.,:/+\-²³]+")


def visual_runs(text):
    """HarfBuzz shapes a Persian line as one right-to-left run and doesn't do bidi, so numbers and Latin words
    inside it would come out backwards (۳۴ as ۴۳). Reversing those runs first puts them right after shaping."""
    if not _ARABIC.search(text):
        return text
    return _LTR_RUN.sub(lambda m: m.group(0)[::-1], text)


class Word:
    def __init__(self, font, text, size, axes=None, keep_dots=False, tracking=0.0, cut=()):
        """cut: character indices whose glyphs are left out; their boxes land in self.cut_boxes.
        (Cluster indices refer to the text as given; visual_runs only reverses digit and Latin runs.)"""
        face = _face(font)
        f = hb.Font(face)
        if axes:
            f.set_variations(axes)
        buf = hb.Buffer()
        buf.add_str(visual_runs(text))
        buf.guess_segment_properties()
        hb.shape(f, buf, {})
        s = size / face.upem
        pen = Contours()
        cutpen = Contours()
        x = 0
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            target = cutpen if info.cluster in cut else pen
            f.draw_glyph_with_pen(info.codepoint, TransformPen(target, (s, 0, 0, -s, (x + pos.x_offset) * s, -pos.y_offset * s)))
            x += pos.x_advance + tracking / s
        self._cut = [b for _, b in cutpen.items]
        # dots: small, roughly square contours that sit wholly above the x-height
        letters, dots = [], []
        for d, (x0, y0, x1, y1) in pen.items:
            w, h = x1 - x0, y1 - y0
            small = w < 0.2 * size and h < 0.2 * size
            square = 0.55 < (w / h if h else 9) < 1.8
            above = y1 < -0.36 * size
            if small and square and above and not keep_dots:
                dots.append(((x0 + x1) / 2, (y0 + y1) / 2, w, h))
            else:
                letters.append((d, (x0, y0, x1, y1)))
        allb = [b for _, b in letters] + [(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2) for cx, cy, w, h in dots]
        self.x0 = min(b[0] for b in allb)
        self.top = min(b[1] for b in allb)
        self.x1 = max(b[2] for b in allb)
        self.bottom = max(b[3] for b in allb)
        self.width = self.x1 - self.x0
        # shift so the ink starts at x=0
        self._letters = letters
        self.dots = [(cx - self.x0, cy, w, h) for cx, cy, w, h in dots]
        self.cut_boxes = [(a - self.x0, b, c - self.x0, e) for a, b, c, e in self._cut]
        self._dx = -self.x0
        self.x1 -= self.x0
        self.x0 = 0.0

    @property
    def d(self):
        return "".join(self._shift(d) for d, _ in self._letters)

    def _shift(self, d):
        # re-emit with the x shift applied (numbers come in x y pairs after each command letter)
        out, num, nums, cmd = [], "", [], None

        def flush():
            if cmd is None:
                return
            vals = [float(v) for v in nums]
            vals = [v + self._dx if i % 2 == 0 else v for i, v in enumerate(vals)]
            out.append(cmd + " ".join(n(v) for v in vals))

        for ch in d:
            if ch.isalpha():
                if num:
                    nums.append(num)
                    num = ""
                flush()
                cmd, nums = ch, []
            elif ch == " ":
                if num:
                    nums.append(num)
                    num = ""
            else:
                num += ch
        if num:
            nums.append(num)
        flush()
        return "".join(out)


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    for font, axes in [("IBMPlexSansArabic-Bold.ttf", None), ("Rubik[wght].ttf", {"wght": 700}),
                       ("Kufam[wght].ttf", {"wght": 800}), ("Marhey[wght].ttf", {"wght": 700})]:
        w = Word(font, "کنکور استادی", 100, axes)
        print(font, "width", round(w.width), "top", round(w.top), "bottom", round(w.bottom),
              "dots", [(round(a), round(b), round(c), round(e)) for a, b, c, e in w.dots])
