"""Topographic contour lines: a trail map for the sign-in panel and the social images. Nested outlines of a few rough
hills, made by shrinking each hill's shape step by step. Deterministic, vector."""
from __future__ import annotations

from shapely.geometry import MultiPolygon, Polygon

from logo import stone
from outline import shape_d


def hills(w, h, spec=None):
    spec = spec or [(.28, .34, .34, .26, 5), (.76, .7, .3, .22, 9), (.62, .16, .2, .14, 13)]
    return [stone(w * x, h * y, w * rx, h * ry * 1.4, seed, m=11, jitter=.24, samples=8) for x, y, rx, ry, seed in spec]


def contour_paths(w, h, step=None, spec=None):
    """SVG path data, one string per ring, outermost first."""
    step = step or min(w, h) * .028
    out = []
    for hill in hills(w, h, spec):
        g = hill.buffer(step * 3, join_style="round")
        i = 0
        while not g.is_empty and i < 40:
            polys = g.geoms if isinstance(g, MultiPolygon) else [g]
            for p in polys:
                if isinstance(p, Polygon) and p.area > step * step * 2:
                    out.append(shape_d(Polygon(p.exterior.coords)))
            g = g.buffer(-step, join_style="round").simplify(step * .1)
            i += 1
    return out


def contour_svg(w, h, color, opacity=.35, width=1.2, spec=None, step=None):
    paths = contour_paths(w, h, step, spec)
    return "".join(f'<path d="{d}" fill="none" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{width}"/>' for d in paths)
