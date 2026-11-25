"""Strokes to SVG paths (arcs stay arcs), plus a hand wobble for pencil marks."""
from __future__ import annotations

import math
import random


def n(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def to_path(stroke):
    out, cur = [], None
    for seg in stroke:
        k = seg[0]
        if k == "M":
            out.append(f"M{n(seg[1])} {n(seg[2])}")
            cur = (seg[1], seg[2])
        elif k == "L":
            out.append(f"L{n(seg[1])} {n(seg[2])}")
            cur = (seg[1], seg[2])
        elif k == "C":
            out.append("C" + " ".join(n(v) for v in seg[1:]))
            cur = (seg[5], seg[6])
        elif k == "A":
            cx, cy, r, a0, a1 = seg[1:]
            s = (cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0)))
            e = (cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1)))
            if cur is None or math.dist(cur, s) > .5:
                out.append(f"{'L' if cur else 'M'}{n(s[0])} {n(s[1])}")
            sweep = 1 if a1 > a0 else 0
            if abs(a1 - a0) >= 359.9:
                mx, my = cx + r * math.cos(math.radians((a0 + a1) / 2)), cy + r * math.sin(math.radians((a0 + a1) / 2))
                out.append(f"A{n(r)} {n(r)} 0 0 {sweep} {n(mx)} {n(my)}A{n(r)} {n(r)} 0 0 {sweep} {n(e[0])} {n(e[1])}")
            else:
                large = 1 if abs(a1 - a0) > 180 else 0
                out.append(f"A{n(r)} {n(r)} 0 {large} {sweep} {n(e[0])} {n(e[1])}")
            cur = e
    return "".join(out)


def sample(stroke, step=2.0):
    pts, cur = [], None
    for seg in stroke:
        k = seg[0]
        if k == "M":
            cur = (seg[1], seg[2])
            pts.append(cur)
        elif k == "L":
            end = (seg[1], seg[2])
            m = max(1, int(math.dist(cur, end) / step))
            pts += [(cur[0] + (end[0] - cur[0]) * i / m, cur[1] + (end[1] - cur[1]) * i / m) for i in range(1, m + 1)]
            cur = end
        elif k == "C":
            p1, p2, p3 = (seg[1], seg[2]), (seg[3], seg[4]), (seg[5], seg[6])
            m = max(2, int((math.dist(cur, p1) + math.dist(p1, p2) + math.dist(p2, p3)) / step))
            for i in range(1, m + 1):
                t = i / m
                u = 1 - t
                pts.append((u ** 3 * cur[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
                            u ** 3 * cur[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]))
            cur = p3
        elif k == "A":
            cx, cy, r, a0, a1 = seg[1:]
            m = max(2, int(abs(math.radians(a1 - a0)) * r / step))
            arc = [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / m)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / m))) for i in range(m + 1)]
            if cur is None or math.dist(cur, arc[0]) > .5:
                pts.append(arc[0])
            pts += arc[1:]
            cur = arc[-1]
    return pts


def pencil(points, width, seed=1, wobble=1.0, taper=True):
    """A pencil line as a filled outline: the centre line wanders a little, the width breathes,
    and both ends taper. Returns an SVG path d."""
    rnd = random.Random(seed)
    k = len(points)
    if k < 2:
        return ""
    # low-frequency wander: a few random knots, smoothed
    knots = [rnd.uniform(-1, 1) for _ in range(6)]
    def wander(t):
        f = t * (len(knots) - 1)
        i = min(int(f), len(knots) - 2)
        u = f - i
        u = u * u * (3 - 2 * u)
        return knots[i] * (1 - u) + knots[i + 1] * u
    L, R = [], []
    for i, (x, y) in enumerate(points):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, k - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1
        nx, ny = -dy / d, dx / d
        t = i / (k - 1)
        w = width * (0.82 + 0.18 * (0.5 + 0.5 * math.sin(t * 9 + seed)))
        if taper:
            w *= min(1, t / 0.12 + 0.25, (1 - t) / 0.16 + 0.2)
        off = wander(t) * width * 0.35 * wobble
        cx, cy = x + nx * off, y + ny * off
        L.append((cx + nx * w / 2, cy + ny * w / 2))
        R.append((cx - nx * w / 2, cy - ny * w / 2))
    pts = L + R[::-1]
    return "M" + "L".join(f"{n(px)} {n(py)}" for px, py in pts) + "Z"
