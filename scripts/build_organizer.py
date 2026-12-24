#!/usr/bin/env python3
"""Foldable organizer for metric taps M1 through M14.

Each pocket is sized to the larger of the thread diameter and the thickest
common shank (DIN 352, DIN 371, DIN 376), plus clearance. Pocket length
covers machine taps, which are longer than hand taps of the same size.
Panels are packed to fit a 220 mm print bed.
"""

from __future__ import annotations

import csv
import math
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CAD = ROOT / "cad"
STL = ROOT / "stl"
PREVIEW = ROOT / "preview"

MEASUREMENTS = [
    2.985, 2.985, 2.73, 3.5, 2.97, 2.975, 2.2, 2.25, 1.37, 2.3, 2.96,
    4.0, 4.0, 3.11, 2.7, 2.96, 1.4, 5.0, 4.97, 4.97, 2.965, 2.85, 2.97,
    2.67, 3.56, 3.14, 2.98, 2.12, 2.95, 3.0, 2.95, 3.53, 3.5, 2.88, 2.8,
    2.96, 2.71, 2.72, 3.56, 2.77, 2.97, 2.98, 2.68, 2.86, 2.65,
]

# Workshop sizes used to name a caliper reading. Rare neighbors still get pockets.
COMMON = [
    ("M1", 1.0), ("M1.2", 1.2), ("M1.4", 1.4), ("M1.6", 1.6), ("M1.8", 1.8),
    ("M2", 2.0), ("M2.2", 2.2), ("M2.5", 2.5), ("M3", 3.0), ("M3.5", 3.5),
    ("M4", 4.0), ("M4.5", 4.5), ("M5", 5.0), ("M6", 6.0), ("M7", 7.0),
    ("M8", 8.0), ("M9", 9.0), ("M10", 10.0), ("M11", 11.0), ("M12", 12.0),
    ("M14", 14.0),
]

# size, thread, shank_max, hand_len, machine_len, empty_slots
CATALOG = [
    ("M1", 1.0, 2.5, 32, 40, 4),
    ("M1.1", 1.1, 2.5, 32, 40, 2),
    ("M1.2", 1.2, 2.5, 32, 40, 4),
    ("M1.4", 1.4, 2.5, 32, 40, 4),
    ("M1.6", 1.6, 2.5, 32, 40, 4),
    ("M1.7", 1.7, 2.5, 32, 40, 2),
    ("M1.8", 1.8, 2.5, 32, 40, 4),
    ("M2", 2.0, 2.8, 36, 45, 8),
    ("M2.2", 2.2, 2.8, 36, 45, 4),
    ("M2.3", 2.3, 2.8, 36, 45, 2),
    ("M2.5", 2.5, 2.8, 40, 50, 4),
    ("M2.6", 2.6, 2.8, 40, 50, 2),
    ("M3", 3.0, 3.5, 40, 56, 4),
    ("M3.5", 3.5, 4.0, 45, 56, 4),
    ("M4", 4.0, 4.5, 45, 63, 6),
    ("M4.5", 4.5, 6.0, 50, 70, 4),
    ("M5", 5.0, 6.0, 50, 70, 6),
    ("M6", 6.0, 6.0, 56, 80, 5),
    ("M7", 7.0, 7.0, 56, 80, 4),
    ("M8", 8.0, 8.0, 63, 90, 4),
    ("M9", 9.0, 9.0, 63, 90, 4),
    ("M10", 10.0, 10.0, 70, 100, 4),
    ("M11", 11.0, 11.0, 70, 100, 4),
    ("M12", 12.0, 12.0, 75, 110, 4),
    ("M14", 14.0, 14.0, 80, 110, 4),
]

CLEARANCE = 0.50
WALL = 1.70
END_CLEAR = 4.0
FLOOR = 2.2
BED = 176.0  # body size; hinge knuckles sit outside this
MARGIN = 4.5
LABEL_W = 13.0
COL_GAP = 3.0
ROW_GAP = 0.0


def classify_one(value: float) -> dict:
    name, nom = min(COMMON, key=lambda item: (abs(item[1] - value), item[1]))
    delta = value - nom
    note = "close"
    if abs(delta) > 0.12:
        note = "approx"
    if 2.55 <= value <= 2.84:
        note = "check-shank"
    return {
        "measured_mm": f"{value:.3f}",
        "size": name,
        "nominal_mm": f"{nom:.2f}",
        "delta_mm": f"{delta:+.3f}",
        "note": note,
    }


def slot_plan(counts: Counter) -> list[dict]:
    plan = []
    for name, thread, shank, hand_len, machine_len, empty in CATALOG:
        owned = counts.get(name, 0)
        spare = max(2, math.ceil(owned * 0.25)) if owned else 0
        slots = max(empty, owned + spare)
        envelope = max(thread, shank)
        plan.append(
            {
                "size": name,
                "thread_mm": thread,
                "shank_max_mm": shank,
                "envelope_mm": envelope,
                "pocket_d_mm": round(envelope + CLEARANCE, 2),
                "hand_len_mm": hand_len,
                "machine_len_mm": machine_len,
                "pocket_len_mm": round(machine_len + END_CLEAR, 1),
                "owned": owned,
                "slots": slots,
                "spare": slots - owned,
            }
        )
    return plan


def pack_panels(plan: list[dict]) -> list[dict]:
    """Pack size groups into columns. A new panel starts when the next column
    would pass the bed limit."""
    panels: list[dict] = []

    def new_panel() -> dict:
        panel = {"columns": [], "slots": []}
        panels.append(panel)
        return panel

    panel = new_panel()
    col_x = MARGIN
    col_w = 0.0
    y = MARGIN
    col_slots_start = 0

    def column_limit_y() -> float:
        return BED - MARGIN

    def finish_column() -> None:
        nonlocal col_x, col_w, y, col_slots_start
        if col_w <= 0:
            return
        panel["columns"].append({"x": col_x, "w": col_w, "y1": y})
        col_x += col_w + COL_GAP
        col_w = 0.0
        y = MARGIN

    for item in plan:
        remaining = item["slots"]
        index = 1
        pitch = item["pocket_d_mm"] + WALL
        need_w = LABEL_W + item["pocket_len_mm"]
        while remaining:
            if y + pitch > column_limit_y() and y > MARGIN:
                finish_column()
                if col_x + need_w > BED - MARGIN:
                    panel = new_panel()
                    col_x = MARGIN
                    col_w = 0.0
                    y = MARGIN
            if col_w == 0:
                col_w = need_w
            else:
                col_w = max(col_w, need_w)
            # If this size needs a wider column than the remaining width, new panel.
            if col_x + col_w > BED - MARGIN and panel["columns"]:
                # rewind not needed: column not finished yet and current column empty of width? 
                panel = new_panel()
                col_x = MARGIN
                y = MARGIN
                col_w = need_w
            slot = {
                "size": item["size"],
                "n": index,
                "x": round(col_x + LABEL_W, 3),
                "cy": round(y + item["pocket_d_mm"] / 2, 3),
                "d": item["pocket_d_mm"],
                "length": item["pocket_len_mm"],
                "label_x": round(col_x, 3),
                "label": index == 1,
            }
            panel["slots"].append(slot)
            y += pitch
            remaining -= 1
            index += 1

    finish_column()

    finished = []
    for i, panel in enumerate(panels):
        if not panel["slots"]:
            continue
        width = max(col["x"] + col["w"] for col in panel["columns"]) + MARGIN
        length = max(slot["cy"] + slot["d"] / 2 for slot in panel["slots"]) + MARGIN
        max_d = max(slot["d"] for slot in panel["slots"])
        thickness = round(max_d + 0.15 + 0.70 + FLOOR, 2)
        finished.append(
            {
                "name": f"panel_{i + 1}",
                "width": round(width, 2),
                "length": round(length, 2),
                "thickness": thickness,
                "slots": panel["slots"],
                "hinge_left": i > 0,
                "hinge_right": i < len(panels) - 1,
            }
        )
    shared = max(panel["length"] for panel in finished)
    for panel in finished:
        panel["length"] = shared
    return finished


def scad_for(panel: dict) -> str:
    w = panel["width"]
    length = panel["length"]
    h = panel["thickness"]
    lines = [
        f"// {panel['name']}: {len(panel['slots'])} pockets",
        "$fn = 28;",
        f"panel_w = {w};",
        f"panel_l = {length};",
        f"panel_h = {h};",
        "hinge_r = 4.0;",
        "hinge_d = 3.3;",
        "knuckle = 7.5;",
        "",
        "module pocket(x, cy, d, length) {",
        "  ch = d + 0.20;",
        "  opening = max(1.15, d - 0.40);",
        "  cz = panel_h - ch/2 - 0.45;",
        "  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);",
        "  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);",
        "}",
        "",
        "module mark(txt, x, cy) {",
        "  translate([x, cy, panel_h - 0.6])",
        '    linear_extrude(0.75) text(txt, size=3.4, font="Noto Sans", halign="left", valign="center");',
        "}",
        "",
        "module knuckles(side) {",
        "  x = side == \"left\" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;",
        "  n = max(1, floor((panel_l - 10) / (knuckle * 2)));",
        "  start = (panel_l - (n * 2 - 1) * knuckle) / 2;",
        "  shift = side == \"right\" ? knuckle : 0;",
        "  for (i = [0 : n - 1]) {",
        "    yy = start + shift + i * knuckle * 2;",
        "    translate([x, yy + knuckle/2, panel_h]) rotate([90, 0, 0])",
        "      cylinder(h=knuckle, r=hinge_r, center=true);",
        "  }",
        "}",
        "",
        "module pin_hole(side) {",
        "  x = side == \"left\" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;",
        "  translate([x, -1, panel_h]) rotate([-90, 0, 0]) cylinder(h=panel_l + 2, d=hinge_d);",
        "}",
        "",
        "difference() {",
        "  union() {",
        "    cube([panel_w, panel_l, panel_h]);",
    ]
    if panel["hinge_left"]:
        lines.append('    knuckles("left");')
    if panel["hinge_right"]:
        lines.append('    knuckles("right");')
    lines.append("  }")
    if panel["hinge_left"]:
        lines.append('  pin_hole("left");')
    if panel["hinge_right"]:
        lines.append('  pin_hole("right");')
    for slot in panel["slots"]:
        if slot["label"]:
            lines.append(
                f'  mark("{slot["size"]}", {slot["label_x"]:.3f}, {slot["cy"]:.3f});'
            )
        lines.append(
            f"  pocket({slot['x']:.3f}, {slot['cy']:.3f}, {slot['d']:.2f}, {slot['length']:.2f});"
        )
    lines.append("}")
    lines.append("")
    return "\n".join(lines)


def write_csv(path: Path, rows: list[dict]) -> None:
    with path.open("w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def render_stl(scad: Path, stl: Path) -> None:
    subprocess.run(["openscad", "-o", str(stl), str(scad)], check=True)


def render_png(scad: Path, png: Path, camera: str) -> None:
    subprocess.run(
        [
            "openscad",
            "-o",
            str(png),
            "--imgsize=1400,1000",
                "--projection=o",
                "--viewall",
                "--autocenter",
            f"--camera={camera}",
            "--colorscheme=Tomorrow",
            str(scad),
        ],
        check=True,
    )


def main() -> None:
    for folder in (DATA, CAD, STL, PREVIEW):
        folder.mkdir(exist_ok=True)

    classified = [classify_one(v) for v in MEASUREMENTS]
    counts = Counter(row["size"] for row in classified)
    plan = slot_plan(counts)
    panels = pack_panels(plan)

    write_csv(DATA / "measurements.csv", classified)
    write_csv(DATA / "slot_plan.csv", plan)

    lines = [
        f"Measured taps: {len(classified)}",
        "Named by nearest workshop major diameter:",
    ]
    for name, _ in COMMON:
        if counts.get(name):
            lines.append(f"  {name}: {counts[name]}")
    lines.append("")
    total = 0
    for row in plan:
        total += row["slots"]
        lines.append(
            f"  {row['size']}: have {row['owned']}, pockets {row['slots']}, "
            f"Ø{row['pocket_d_mm']} x {row['pocket_len_mm']} mm"
        )
    lines.append(f"Total pockets: {total}")
    for panel in panels:
        lines.append(
            f"{panel['name']}: {panel['width']} x {panel['length']} x {panel['thickness']} mm, "
            f"{len(panel['slots'])} pockets, hinge L={panel['hinge_left']} R={panel['hinge_right']}"
        )
        if panel["width"] > 186 or panel["length"] > 186:
            raise SystemExit(f"{panel['name']} exceeds print bed: {panel}")
    (DATA / "inventory.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))

    # drop stale panel files
    for old in list(CAD.glob("panel_*.scad")) + list(STL.glob("panel_*.stl")):
        old.unlink()

    max_len = max(panel["length"] for panel in panels)
    (CAD / "hinge_pin.scad").write_text(
        "\n".join(
            [
                "$fn = 28;",
                f"cylinder(h={max_len - 8:.1f}, d=2.95);",
                f"translate([0,0,{max_len - 8.2:.1f}]) cylinder(h=1.5, d1=2.95, d2=4.4);",
                "",
            ]
        )
    )
    render_stl(CAD / "hinge_pin.scad", STL / "hinge_pin.stl")

    for panel in panels:
        scad = CAD / f"{panel['name']}.scad"
        scad.write_text(scad_for(panel))
        render_stl(scad, STL / f"{panel['name']}.stl")
        cx = panel["width"] / 2
        cy = panel["length"] / 2
        render_png(
            scad,
            PREVIEW / f"{panel['name']}.png",
                f"0,0,0,55,0,25,0",
        )


if __name__ == "__main__":
    main()
