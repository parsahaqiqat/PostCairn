"""PostCairn drawn with Chartaab's pen: round-ended monoline strokes from lines and circle arcs.

Measures are Chartaab's (Projects/Chartaab/brand/build/letters.py). C, a, r and t are Chartaab's own letters, so
'Cairn' shares three of its letters with 'Chartaab'.

Units: baseline y=0, y down. Stroke segments: ("M", x, y) ("L", x, y) ("A", cx, cy, r, deg0, deg1) (0 = right, 90 = down).
"""
from __future__ import annotations

import math

H = 270
W = 48
R = 44
XH = 168
CAP = 252
DESC = 92
GAP = 26

TOP_X = -XH + W / 2
TOP_A = -H + W / 2
TOP_C = -CAP + W / 2
FOOT = -W / 2
BOWL = (XH + 8) / 2 - W / 2
CY = -XH / 2


def glyph(ch, x, s_variant=1):
    dots = []
    if ch == "P":
        rb = 66
        top, mid = TOP_C, TOP_C + 2 * rb
        s = [[("M", x, top), ("L", x, FOOT)],
             [("M", x, top), ("L", x + 40, top), ("A", x + 40, top + rb, rb, -90, 90), ("L", x, mid)]]
        right = x + 40 + rb
    elif ch == "C":  # Chartaab's C
        Rc = (H - 18) / 2 - W / 2
        cx, cy = x + Rc, -(H - 18) / 2 + 4
        s = [[("A", cx, cy, Rc, -44, -316)]]
        right = cx + Rc * math.cos(math.radians(44))
    elif ch == "o":
        cx = x + BOWL
        s = [[("A", cx, CY, BOWL, 0, 360)]]
        right = cx + BOWL
    elif ch == "a":
        cx = x + BOWL
        s = [[("A", cx, CY, BOWL, 0, 360)], [("M", cx + BOWL, TOP_X), ("L", cx + BOWL, FOOT)]]
        right = cx + BOWL
    elif ch == "s":
        # a lowercase s at the pen's weight: two open arcs and a diagonal spine, so the counters stay open
        if s_variant in (1, 3):
            # one curve: over the top from the right terminal, down the left, a diagonal spine, round the bottom
            w = 124 if s_variant == 1 else 132
            yt, yb = -XH - 4 + W / 2, 4 - W / 2
            ym = (yt + yb) / 2
            s = [[("M", x + w - 6, yt + 24),
                  ("C", x + w - 22, yt + 4, x + w * .66, yt, x + w * .5, yt),
                  ("C", x + w * .22, yt, x + 2, yt + 10, x + 2, yt + 30),
                  ("C", x + 2, ym - 8, x + w * .3, ym - 2, x + w * .5, ym),
                  ("C", x + w * .7, ym + 2, x + w, ym + 8, x + w, yb - 30),
                  ("C", x + w, yb - 10, x + w * .78, yb, x + w * .5, yb),
                  ("C", x + w * .34, yb, x + 20, yb - 4, x + 6, yb - 24)]]
            right = x + w
        else:
            r1, r2 = 34, 38
            yt, yb = -XH - 4 + W / 2, 4 - W / 2
            c1 = (x + r2 - 4, yt + r1)
            c2 = (x + r2, yb - r2)
            s = [[("A", c1[0], c1[1], r1, -25, -270), ("L", c2[0], c2[1] - r2), ("A", c2[0], c2[1], r2, -90, 155)]]
            right = x + 2 * r2
    elif ch == "t":  # Chartaab's t
        s = [[("M", x + 32, TOP_A + 40), ("L", x + 32, -20 - R), ("A", x + 32 + R, -20 - R, R, 180, 90), ("L", x + 32 + R + 10, -20)],
             [("M", x, TOP_X), ("L", x + 88, TOP_X)]]
        right = x + 88
    elif ch == "i":
        s = [[("M", x, TOP_X), ("L", x, FOOT)]]
        dots = [(x, TOP_X - 66)]
        right = x
    elif ch == "r":  # Chartaab's r
        ra = 56
        s = [[("M", x, TOP_X), ("L", x, FOOT)], [("M", x, TOP_X + ra), ("A", x + ra, TOP_X + ra, ra, 180, 270), ("L", x + ra + 18, TOP_X)]]
        right = x + ra + 18
    elif ch == "n":
        ra = 58
        s = [[("M", x, TOP_X), ("L", x, FOOT)], [("M", x, TOP_X + ra), ("A", x + ra, TOP_X + ra, ra, 180, 360), ("L", x + 2 * ra, FOOT)]]
        right = x + 2 * ra
    else:
        raise ValueError(ch)
    return s, right, dots


KERN = {("P", "o"): -16, ("t", "C"): -6, ("s", "t"): -4, ("r", "n"): 2}


def word(text="PostCairn", gap=GAP, split_gap=0, s_variant=1):
    """Lay out the word. split_gap: extra air between 'Post' and 'Cairn'. Returns dict(letters, width, joint)."""
    out, x, prev, joint = [], W / 2, None, None
    for ch in text:
        if prev is not None:
            x += KERN.get((prev, ch), 0)
        if ch == "C":
            x += split_gap
            joint = (out[-1][4], None)
        s, right, dots = glyph(ch, x, s_variant)
        lo = x - W / 2
        if ch == "C":
            joint = (joint[0], lo)
        out.append((ch, s, dots, lo, right + W / 2))
        x = right + W + gap
        prev = ch
    return dict(letters=out, width=out[-1][4], joint=joint)
