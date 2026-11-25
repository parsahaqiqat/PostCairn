"""The PostCairn mark as shapes: a cairn of four rough stones, light and dark in turn, the top two carrying one painted
blaze. Shapes (shapely) so the master files are plain outlines with no filters or clip paths.

Unit square S. The cairn stands on BASE (share of S); each stone is (dx, dy, rx, ry) from (S/2, BASE*S).
"""
from __future__ import annotations

import math
import random

from shapely import affinity
from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

BASE = .92
STONES = [(0, -.13, .40, .15), (-.03, -.39, .31, .125), (.04, -.60, .23, .1), (-.01, -.77, .15, .085)]
SEEDS = (3, 8, 13, 21)
SMALL = [(0, -.15, .44, .17), (-.03, -.47, .33, .15), (.03, -.74, .22, .12)]   # 24 px and under: three stones, chunkier
SMALL_SEEDS = (3, 8, 21)
BLAZE_X, BLAZE_W, BLAZE_TILT = .025, .085, -6   # share of S, degrees


def stone(cx, cy, rx, ry, seed, m=10, jitter=.18, samples=10):
    """A field stone: a rounded irregular polygon, flatter than an ellipse. Corners rounded with quadratic curves."""
    rnd = random.Random(seed)
    pts = []
    for i in range(m):
        a = 2 * math.pi * (i + rnd.uniform(-.25, .25)) / m
        k = 1 + rnd.uniform(-jitter, jitter)
        c, s = math.cos(a), math.sin(a)
        pts.append((cx + rx * k * (abs(c) ** .7) * (1 if c >= 0 else -1), cy + ry * k * (abs(s) ** .85) * (1 if s >= 0 else -1)))
    mids = [((pts[i][0] + pts[(i + 1) % m][0]) / 2, (pts[i][1] + pts[(i + 1) % m][1]) / 2) for i in range(m)]
    out = []
    for i in range(m):
        p0, p1, p2 = mids[i - 1], pts[i], mids[i]
        for j in range(samples):
            t = j / samples
            out.append(((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]))
    return Polygon(out).buffer(0)


def cairn(S=1024.0, small=False):
    """[(polygon, tone)] bottom to top; tone 'light' or 'dark'."""
    spec, seeds = (SMALL, SMALL_SEEDS) if small else (STONES, SEEDS)
    cx, base = S / 2, BASE * S
    out = []
    for i, ((dx, dy, rx, ry), seed) in enumerate(zip(spec, seeds)):
        out.append((stone(cx + dx * S, base + dy * S, rx * S, ry * S, seed), "light" if i % 2 == 0 else "dark"))
    return out


def blaze_band(S=1024.0, small=False, seed=5):
    """The painted blaze: a tall band with slightly uneven painted edges, tilted, over the top stones."""
    rnd = random.Random(seed)
    x = S / 2 + BLAZE_X * S
    w = BLAZE_W * S * (1.5 if small else 1)
    y0, y1 = 0, S
    left = [(x - w / 2 + rnd.uniform(-.006, .006) * S, y0 + (y1 - y0) * i / 12) for i in range(13)]
    right = [(x + w / 2 + rnd.uniform(-.006, .006) * S, y1 - (y1 - y0) * i / 12) for i in range(13)]
    return affinity.rotate(Polygon(left + right), BLAZE_TILT, origin=(x, S / 2))


def blazes(S=1024.0, small=False):
    """The blaze, painted only where it lands on the top stones (two, or one when small)."""
    stones_ = cairn(S, small)
    band = blaze_band(S, small)
    tops = stones_[-1:] if small else stones_[-2:]
    return unary_union([band.intersection(p) for p, _ in tops])


def undersides(S=1024.0, small=False, depth=.022):
    """The shaded underside of each stone: the sliver the stone leaves when lifted a little."""
    out = []
    for p, tone in cairn(S, small):
        out.append((p.difference(affinity.translate(p, 0, -depth * S)), tone))
    return out


def flecks(S=1024.0, seed=11, count=260):
    """Granite flecks for large sizes: small dots inside the stones, lighter and darker."""
    rnd = random.Random(seed)
    light, dark = [], []
    stones_ = cairn(S)
    bounds = unary_union([p for p, _ in stones_]).bounds
    tries = 0
    while len(light) + len(dark) < count and tries < count * 20:
        tries += 1
        x, y = rnd.uniform(bounds[0], bounds[2]), rnd.uniform(bounds[1], bounds[3])
        for p, tone in stones_:
            if p.buffer(-.012 * S).contains(Point(x, y)):
                r = rnd.uniform(.0025, .0062) * S
                (light if rnd.random() < .55 else dark).append(Point(x, y).buffer(r, quad_segs=4))
                break
    return unary_union(light), unary_union(dark)


def bounds(S=1024.0, small=False):
    return unary_union([p for p, _ in cairn(S, small)]).bounds
