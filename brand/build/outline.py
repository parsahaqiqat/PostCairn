"""Strokes to filled outlines (shapely), so the master logo files hold plain shapes, not strokes:
they scale, print and import anywhere the same way."""
from __future__ import annotations

from shapely.geometry import LineString, MultiPolygon, Point, Polygon
from shapely.ops import unary_union

from pen import sample
from pen import n


def stroke_shape(strokes, width, step=1.2, res=24):
    parts = []
    for s in strokes:
        pts = sample(s, step)
        dedup = [pts[0]] + [p for a, p in zip(pts, pts[1:]) if (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2 > 1e-6]
        if len(dedup) < 2:
            parts.append(Point(dedup[0]).buffer(width / 2, res))
        else:
            parts.append(LineString(dedup).buffer(width / 2, quad_segs=res, cap_style="round", join_style="round"))
    return unary_union(parts).simplify(.08)


def ring_d(coords):
    pts = list(coords)[:-1]
    return "M" + "L".join(f"{n(x)} {n(y)}" for x, y in pts) + "Z"


def shape_d(geom):
    """SVG path data for a (Multi)Polygon, holes included; draw with fill-rule evenodd."""
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    out = []
    for p in polys:
        if isinstance(p, Polygon) and not p.is_empty:
            out.append(ring_d(p.exterior.coords))
            out += [ring_d(i.coords) for i in p.interiors]
    return "".join(out)


def circle_d(x, y, r):
    return f"M{n(x - r)} {n(y)}A{n(r)} {n(r)} 0 1 0 {n(x + r)} {n(y)}A{n(r)} {n(r)} 0 1 0 {n(x - r)} {n(y)}Z"
