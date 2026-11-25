"""Motion: the cairn builds. Stones land one at a time with a small settle, then the blaze is painted top down.
Animated SVG (SMIL), the busy indicator, motion-spec.json, and build/jobs/motion.json for frames.mjs (MP4, GIF).

Every animation starts at 0 and holds its first value until its moment: SMIL shows the final state before a late
`begin`, so nothing here uses begin. keyTimes end at 1; keySplines stay inside 0..1.
"""
from __future__ import annotations

import json

from logo import blazes, cairn, undersides
from logo_files import TONES, path, symbol_box
from pc import Manifest, n, svg, write

DROP, GAP, SETTLE = .34, .26, .14       # a stone's fall, the time between stones, the settle
PAINT_AT, PAINT = 1.45, .45             # the blaze
TOTAL = PAINT_AT + PAINT + .2
NIGHT_BG = "#121316"


def drop(i, lift, total=TOTAL, loop=None):
    """A stone falls `lift` units and settles: hidden, falls, dips a little past, rests."""
    b = .1 + i * GAP
    T = loop or total
    k = [0, b / T, (b + DROP) / T, (b + DROP + SETTLE) / T, 1]
    tr = (f'<animateTransform attributeName="transform" type="translate" dur="{T:.3f}s" {"repeatCount=\"indefinite\"" if loop else "fill=\"freeze\""} '
          f'keyTimes="{";".join(f"{x:.4f}" for x in k)}" values="0 {n(-lift)};0 {n(-lift)};0 {n(lift * .05)};0 0;0 0" calcMode="spline" '
          f'keySplines="0 0 1 1;.5 0 .9 .4;.2 .8 .2 1;0 0 1 1"/>')
    op_k = [0, b / T, (b + .08) / T, 1]
    vals = "0;0;1;1"
    if loop:
        op_k = [0, b / T, (b + .08) / T, (loop - .45) / T, (loop - .2) / T, 1]
        vals = "0;0;1;1;0;0"
    op = (f'<animate attributeName="opacity" dur="{T:.3f}s" {"repeatCount=\"indefinite\"" if loop else "fill=\"freeze\""} '
          f'keyTimes="{";".join(f"{x:.4f}" for x in op_k)}" values="{vals}"/>')
    return tr + op


def build_scene(mode="color", S=1024, loop=False):
    stones = cairn(S)
    shades = undersides(S)
    bl = blazes(S)
    vb = symbol_box(S)
    lift = S * .45
    L = 3.6 if loop else None
    parts = []
    for i, ((p, tone), (u, _)) in enumerate(zip(stones, shades)):
        top, under = TONES["dark" if mode == "dark" else "color"][tone]
        parts.append(f'<g opacity="0">{drop(i, lift, loop=L)}{path(p, top)}{path(u, under)}</g>')
    # the blaze: a clip rectangle grows down from the top of the blaze
    bx0, by0, bx1, by1 = bl.bounds
    h = by1 - by0
    T = L or TOTAL
    k = [0, PAINT_AT / T, (PAINT_AT + PAINT) / T, 1]
    rep = 'repeatCount="indefinite"' if loop else 'fill="freeze"'
    grow = (f'<animate attributeName="height" dur="{T:.3f}s" {rep} keyTimes="{";".join(f"{x:.4f}" for x in k)}" values="0;0;{n(h + 4)};{n(h + 4)}" '
            f'calcMode="spline" keySplines="0 0 1 1;.4 0 .2 1;0 0 1 1"/>')
    if loop:
        fade_k = [0, (L - .45) / L, (L - .2) / L, 1]
        grow += f'<animate attributeName="opacity" dur="{L}s" repeatCount="indefinite" keyTimes="{";".join(f"{x:.4f}" for x in fade_k)}" values="1;1;0;0"/>'
    defs = f'<clipPath id="paint"><rect x="{n(bx0 - 4)}" y="{n(by0 - 2)}" width="{n(bx1 - bx0 + 8)}" height="0">{grow}</rect></clipPath>'
    bg = f'<rect x="{n(vb[0])}" y="{n(vb[1])}" width="{n(vb[2])}" height="{n(vb[3])}" fill="{NIGHT_BG}"/>' if mode == "dark" else ""
    body = bg + "".join(parts) + f'<g clip-path="url(#paint)">{path(bl, "#FF5B23")}</g>'
    return svg(512, 512, body, "PostCairn", vb=" ".join(n(v) for v in vb), defs=defs)


def loader():
    """Busy: three small stones land in turn, then lift away. 1.4 s loop."""
    T = 1.4
    spec = [(16, 25, 12, 4.5, "#8E9296"), (15, 16, 9, 3.8, "#565B63"), (16.5, 8.5, 6, 3.2, "#8E9296")]
    out = []
    for i, (cx, cy, rx, ry, c) in enumerate(spec):
        b = i * .18
        k = [0, b / T, (b + .22) / T, .78, .9, 1]
        out.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{c}" opacity="0">'
                   f'<animate attributeName="opacity" dur="{T}s" repeatCount="indefinite" keyTimes="{";".join(f"{x:.4f}" for x in k)}" values="0;0;1;1;0;0"/>'
                   f'<animateTransform attributeName="transform" type="translate" dur="{T}s" repeatCount="indefinite" keyTimes="{";".join(f"{x:.4f}" for x in k)}" values="0 -6;0 -6;0 0;0 0;0 0;0 -6"/></ellipse>')
    return svg(32, 32, "".join(out), "Working")


def main():
    m = Manifest("motion")
    jobs = []
    for mode in ("color", "dark"):
        for loop in (False, True):
            name = f"cairn-build{'-loop' if loop else ''}{'-dark' if mode == 'dark' else ''}"
            write(f"motion/{name}.svg", build_scene(mode, loop=loop))
            m.add("motion", f"motion/{name}.svg", name, f"The cairn builds{' (loop)' if loop else ''}{', on dark' if mode == 'dark' else ''}",
                  "Stones land one at a time with a small settle; then the blaze is painted top down. Animated SVG: plays in an <img>.", ["motion", "logo"])
            if not loop:
                jobs.append(dict(src=f"motion/{name}.svg", kind="svg", dur=TOTAL + .3, fps=60, width=640, out=f"motion/{name}", bg=NIGHT_BG if mode == "dark" else "#FFFFFF"))
    write("motion/loader.svg", loader())
    m.add("motion", "motion/loader.svg", "loader", "Busy indicator", "Three small stones land in turn, a 1.4 s loop.", ["motion", "loader"])
    for j in jobs:
        for ext in ("mp4", "gif"):
            nm = j["out"].split("/")[-1]
            m.add("motion-video", f"{j['out']}.{ext}", f"{nm}-{ext}", f"{nm} ({ext.upper()})", "", ["motion", ext])
    spec = {"stone": {"fall_s": DROP, "between_s": GAP, "settle_s": SETTLE, "ease_fall": [.5, 0, .9, .4], "ease_settle": [.2, .8, .2, 1], "overshoot": .05},
            "blaze": {"start_s": PAINT_AT, "paint_s": PAINT, "direction": "top down", "ease": [.4, 0, .2, 1]},
            "in_app": {"dns_record_matches": "the step's dashed outline fills as a stone lands (settle); the blaze moves to the next step after 200 ms",
                       "message_sent": "the toast 'Accepted for delivery' slides up 16 px over 320 ms", "archive": "the row collapses over 180 ms; the toast offers Undo"},
            "reduced_motion": "Show the end state at once. Keep toasts and status text."}
    write("motion/motion-spec.json", json.dumps(spec, indent=1))
    m.add("motion", "motion/motion-spec.json", "motion-spec", "motion-spec.json", "Every timing, for the app's code.", ["motion", "data"])
    write("build/jobs/motion.json", json.dumps(jobs, indent=0))
    m.save()


if __name__ == "__main__":
    main()
