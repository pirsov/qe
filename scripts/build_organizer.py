#!/usr/bin/env python3
"""Compact folding organizer: drills above, taps below.

Tap pockets fit the larger of the thread diameter and the thickest common
shank, and they are long enough for machine taps. Drill pockets follow
DIN 338 jobber lengths. Panels share one hinge length and fit a 220 mm bed.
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

COMMON = [
    ("M1", 1.0), ("M1.2", 1.2), ("M1.4", 1.4), ("M1.6", 1.6), ("M1.8", 1.8),
    ("M2", 2.0), ("M2.2", 2.2), ("M2.5", 2.5), ("M3", 3.0), ("M3.5", 3.5),
    ("M4", 4.0), ("M4.5", 4.5), ("M5", 5.0), ("M6", 6.0), ("M7", 7.0),
    ("M8", 8.0), ("M9", 9.0), ("M10", 10.0), ("M11", 11.0), ("M12", 12.0),
    ("M14", 14.0), ("M16", 16.0),
]

# size, thread, shank_max, hand_len, machine_len
TAPS = [
    ("M1", 1.0, 2.5, 32, 40),
    ("M1.1", 1.1, 2.5, 32, 40),
    ("M1.2", 1.2, 2.5, 32, 40),
    ("M1.4", 1.4, 2.5, 32, 40),
    ("M1.6", 1.6, 2.5, 32, 40),
    ("M1.7", 1.7, 2.5, 32, 40),
    ("M1.8", 1.8, 2.5, 32, 40),
    ("M2", 2.0, 2.8, 36, 45),
    ("M2.2", 2.2, 2.8, 36, 45),
    ("M2.3", 2.3, 2.8, 36, 45),
    ("M2.5", 2.5, 2.8, 40, 50),
    ("M2.6", 2.6, 2.8, 40, 50),
    ("M3", 3.0, 3.5, 40, 56),
    ("M3.5", 3.5, 4.0, 45, 56),
    ("M4", 4.0, 4.5, 45, 63),
    ("M4.5", 4.5, 6.0, 50, 70),
    ("M5", 5.0, 6.0, 50, 70),
    ("M5.2", 5.2, 6.0, 50, 70),
    ("M6", 6.0, 6.0, 56, 80),
    ("M7", 7.0, 7.0, 56, 80),
    ("M8", 8.0, 8.0, 63, 90),
    ("M9", 9.0, 9.0, 63, 90),
    ("M10", 10.0, 10.0, 70, 100),
    ("M11", 11.0, 11.0, 70, 100),
    ("M12", 12.0, 12.0, 75, 110),
    ("M13", 13.0, 13.0, 75, 110),
    ("M14", 14.0, 14.0, 80, 110),
    ("M15", 15.0, 15.0, 80, 110),
    ("M16", 16.0, 16.0, 80, 110),
]

# Newly listed taps. Count is the minimum read from the note.
# Spare is added later because the note says some sizes are pairs and some singles.
EXTRA_TAPS = [
    ("M6", "M6x0.75", 2),
    ("M8", "M8x0.5", 1),
    ("M8", "M8", 2),
    ("M10", "M10x1.25", 1),
    ("M7", "M7x1", 2),
    ("M6", "M6 machine", 1),
    ("M3", "M3x0.5", 1),
    ("M5.2", "marked 5.2", 1),
    ("M8", "M8 machine", 1),
    ("M4.5", "M4.5 machine", 1),
    ("M5", "M5x0.5", 2),
    ("M8", "M8x1 set of 3", 3),
    ("M12", "M12x1", 1),
    ("M14", "M14x0.75", 1),
    ("M12", "M12", 1),
    ("M16", "M16x1.5 machine", 1),
]

# DIN 338 overall length, mm. Missing diameters use the next longer listed size.
DRILL_LENGTH = {
    1.0: 34, 1.1: 36, 1.2: 38, 1.5: 40, 1.6: 43, 1.75: 46, 1.8: 46,
    2.0: 49, 2.05: 49, 2.5: 57, 2.9: 61, 3.0: 61, 3.3: 65, 3.5: 70,
    3.7: 75, 4.0: 75, 4.2: 75, 4.5: 80, 5.0: 86, 5.2: 86, 5.5: 93,
    6.0: 93, 6.5: 101, 6.8: 109, 7.0: 109, 7.5: 109, 8.0: 117, 8.5: 117,
    8.8: 125, 9.0: 125, 9.5: 125, 10.0: 133, 10.2: 133, 10.5: 133,
    11.0: 142, 11.5: 142, 12.0: 151, 12.5: 151, 13.0: 151, 13.3: 160,
    13.5: 160, 14.0: 160, 14.5: 169,
}

# Second drill slot for diameters that match taps already on hand.
DRILL_SPARE = {
    1.1, 1.75, 2.05, 2.5, 2.9, 3.3, 3.7, 4.2, 4.5, 5.0, 5.2, 6.0,
    6.8, 7.0, 7.5, 8.5, 8.8, 10.2, 11.0, 12.0, 13.3, 14.0, 14.5,
}

CLEARANCE = 0.50
WALL = 1.70
END_CLEAR = 4.0
FLOOR = 2.2
BED = 204.0
MARGIN = 4.5
LABEL_W = 12.0
COL_GAP = 2.4


def classify_one(value: float) -> dict:
    name, nom = min(COMMON, key=lambda item: (abs(item[1] - value), item[1]))
    delta = value - nom
    note = "close" if abs(delta) <= 0.12 else "approx"
    if 2.55 <= value <= 2.84:
        note = "check-shank"
    return {
        "measured_mm": f"{value:.3f}",
        "size": name,
        "nominal_mm": f"{nom:.2f}",
        "delta_mm": f"{delta:+.3f}",
        "note": note,
    }


def tap_spec(size: str) -> tuple:
    for row in TAPS:
        if row[0] == size:
            return row
    raise KeyError(size)


def pocket_for_tap(size: str) -> dict:
    name, thread, shank, hand_len, machine_len = tap_spec(size)
    envelope = max(thread, shank)
    return {
        "size": name,
        "envelope": envelope,
        "pocket_d": round(envelope + CLEARANCE, 2),
        "pocket_len": round(machine_len + END_CLEAR, 1),
    }


def drill_length(diameter: float) -> float:
    if diameter in DRILL_LENGTH:
        return DRILL_LENGTH[diameter]
    longer = [d for d in DRILL_LENGTH if d >= diameter]
    return DRILL_LENGTH[min(longer)]


def drill_sizes() -> list[float]:
    sizes = set(DRILL_SPARE)
    step = 1.0
    while step <= 14.5 + 1e-9:
        sizes.add(round(step, 2))
        step += 0.5
    return sorted(sizes)


def counted_groups() -> tuple[list[dict], list[dict], list[dict]]:
    classified = [classify_one(v) for v in MEASUREMENTS]
    accounted = Counter(row["size"] for row in classified)
    extra = Counter()
    for size, _label, count in EXTRA_TAPS:
        extra[size] += count

    uchet = []
    for size, count in accounted.items():
        spec = pocket_for_tap(size)
        uchet.append({**spec, "zone": "uchet", "have": count, "slots": count + 1, "tool_d": spec["envelope"]})

    additional = []
    seen = set()
    for size, _thread, _shank, _hand, _machine in TAPS:
        have = extra.get(size, 0)
        # Keep a spare pocket for every metric size through M16, and extra
        # spare where the new note left the quantity open.
        slots = have + (2 if have else 2)
        if size in {"M1.1", "M1.7", "M2.3", "M2.6", "M13", "M15"} and have == 0:
            slots = 2
        spec = pocket_for_tap(size)
        additional.append({**spec, "zone": "extra", "have": have, "slots": slots, "tool_d": spec["envelope"]})
        seen.add(size)

    drills = []
    for diameter in drill_sizes():
        slots = 2 if diameter in DRILL_SPARE else 1
        drills.append(
            {
                "size": f"{diameter:g}",
                "zone": "drill",
                "have": 0,
                "slots": slots,
                "pocket_d": round(diameter + 0.40, 2),
                "pocket_len": round(drill_length(diameter) + 4.0, 1),
                "tool_d": diameter,
            }
        )
    return classified, uchet, additional, drills


def pack(groups: list[dict], prefix: str) -> list[dict]:
    panels: list[dict] = []

    def new_panel() -> dict:
        panel = {"slots": [], "columns": []}
        panels.append(panel)
        return panel

    panel = new_panel()
    col_x = MARGIN
    col_w = 0.0
    y = MARGIN

    def finish_column() -> None:
        nonlocal col_x, col_w, y
        if col_w <= 0:
            return
        panel["columns"].append(col_w)
        col_x += col_w + COL_GAP
        col_w = 0.0
        y = MARGIN

    # Short tools first so a long tool does not widen a column of small ones
    # after they are already placed. Groups stay together.
    ordered = sorted(groups, key=lambda row: (row["pocket_len"], row["pocket_d"], row["size"]))
    for item in ordered:
        remaining = item["slots"]
        index = 1
        pitch = item["pocket_d"] + WALL
        need_w = LABEL_W + item["pocket_len"]
        if need_w > BED - 2 * MARGIN:
            if need_w > 206:
                raise SystemExit(f"{item['size']} needs {need_w:.1f} mm")
        while remaining:
            if y + pitch > BED - 1.0 and y > MARGIN:
                finish_column()
                if col_x + need_w > BED - MARGIN:
                    panel = new_panel()
                    col_x = MARGIN
                    y = MARGIN
                    col_w = 0.0
            if col_w == 0 and col_x + need_w > BED - MARGIN and panel["slots"]:
                panel = new_panel()
                col_x = MARGIN
                y = MARGIN
            col_w = max(col_w, need_w)
            panel["slots"].append(
                {
                    "size": item["size"],
                    "zone": item["zone"],
                    "n": index,
                    "x": round(col_x + LABEL_W, 3),
                    "cy": round(y + item["pocket_d"] / 2, 3),
                    "d": item["pocket_d"],
                    "tool_d": item["tool_d"],
                    "length": item["pocket_len"],
                    "label_x": round(col_x, 3),
                    "label": index == 1,
                }
            )
            y += pitch
            remaining -= 1
            index += 1
    finish_column()

    finished = []
    for i, panel in enumerate(panels):
        if not panel["slots"]:
            continue
        width = MARGIN + sum(panel["columns"]) + COL_GAP * (len(panel["columns"]) - 1) + MARGIN
        length = max(slot["cy"] + slot["d"] / 2 for slot in panel["slots"]) + MARGIN
        max_d = max(slot["d"] for slot in panel["slots"])
        finished.append(
            {
                "name": f"{prefix}_{i + 1}",
                "zone": panel["slots"][0]["zone"],
                "width": round(width, 2),
                "length": round(length, 2),
                "thickness": round(max_d + 0.15 + 0.70 + FLOOR, 2),
                "slots": panel["slots"],
            }
        )
    return finished


def scad_for(panel: dict) -> str:
    w = panel["width"]
    length = panel["length"]
    h = panel["thickness"]
    title = {"uchet": "УЧЁТ", "extra": "ДОП", "drill": "СВЕРЛО"}[panel["zone"]]
    lines = [
        f"// {panel['name']} {title}: {len(panel['slots'])} pockets",
        "$fn = 28;",
        f"panel_w = {w};",
        f"panel_l = {length};",
        f"panel_h = {h};",
        "hinge_r = 4.0;",
        "hinge_d = 3.3;",
        "knuckle = 7.5;",
        "",
        "module pocket(x, cy, tool, length) {",
        "  // Channel is wider than the tool. The top lips are narrower, so the tool snaps in.",
        "  bite = min(0.55, max(0.24, tool * 0.07));",
        "  ch = tool + 0.70;",
        "  opening = max(0.85, tool - bite);",
        "  cz = panel_h - ch/2 - 0.45;",
        "  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);",
        "  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);",
        "}",
        "",
        "module mark(txt, x, cy) {",
        "  translate([x, cy, panel_h - 0.6])",
        '    linear_extrude(0.75) text(txt, size=3.2, font="Noto Sans", halign="left", valign="center");',
        "}",
        "",
        "module knuckles(side) {",
        '  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;',
        "  n = max(1, floor((panel_l - 10) / (knuckle * 2)));",
        "  start = (panel_l - (n * 2 - 1) * knuckle) / 2;",
        '  shift = side == "right" ? knuckle : 0;',
        "  for (i = [0 : n - 1]) {",
        "    yy = start + shift + i * knuckle * 2;",
        "    translate([x, yy + knuckle/2, panel_h]) rotate([90, 0, 0])",
        "      cylinder(h=knuckle, r=hinge_r, center=true);",
        "  }",
        "}",
        "",
        "module pin_hole(side) {",
        '  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;',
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
    lines += ["  }"]
    if panel["hinge_left"]:
        lines.append('  pin_hole("left");')
    if panel["hinge_right"]:
        lines.append('  pin_hole("right");')
    lines.append(f'  mark("{title}", 1.2, panel_l - 3.2);')
    for slot in panel["slots"]:
        if slot["label"]:
            lines.append(f'  mark("{slot["size"]}", {slot["label_x"]:.3f}, {slot["cy"]:.3f});')
        lines.append(
            f"  pocket({slot['x']:.3f}, {slot['cy']:.3f}, {slot['tool_d']:.2f}, {slot['length']:.2f});"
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


def render_png(scad: Path, png: Path) -> None:
    subprocess.run(
        [
            "openscad", "-o", str(png), "--imgsize=1400,1000",
            "--projection=o", "--viewall", "--autocenter",
            "--camera=0,0,0,55,0,25,0", "--colorscheme=Tomorrow", str(scad),
        ],
        check=True,
    )


def main() -> None:
    for folder in (DATA, CAD, STL, PREVIEW):
        folder.mkdir(exist_ok=True)

    classified, uchet, additional, drills = counted_groups()
    write_csv(DATA / "measurements.csv", classified)
    write_csv(
        DATA / "extra_taps.csv",
        [{"size": size, "marking": label, "assumed_count": count} for size, label, count in EXTRA_TAPS],
    )

    # Drills first in the hinge chain so they fold onto the top.
    panels = pack(drills, "drill") + pack(additional, "tap_extra") + pack(uchet, "tap_uchet")
    shared = max(panel["length"] for panel in panels)
    if shared > 208:
        raise SystemExit(f"shared length {shared} exceeds {BED}")
    for i, panel in enumerate(panels):
        panel["length"] = shared
        panel["hinge_left"] = i > 0
        panel["hinge_right"] = i < len(panels) - 1
        if panel["width"] > 206:
            raise SystemExit(f"{panel['name']} width {panel['width']} exceeds bed")

    lines = [
        f"Measured taps on inventory: {len(classified)}",
        f"Inventory pockets: {sum(row['slots'] for row in uchet)}",
        f"Additional tap pockets: {sum(row['slots'] for row in additional)}",
        f"Drill pockets: {sum(row['slots'] for row in drills)}",
        "Fold order, drills first so they close on top:",
    ]
    for panel in panels:
        sizes = []
        for slot in panel["slots"]:
            if slot["size"] not in sizes:
                sizes.append(slot["size"])
        lines.append(
            f"{panel['name']}: {panel['width']} x {panel['length']} x {panel['thickness']} mm, "
            f"{len(panel['slots'])} pockets, {', '.join(sizes)}"
        )
    (DATA / "inventory.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))

    for pattern in ("*.scad",):
        for old in CAD.glob(pattern):
            old.unlink()
    for old in list(STL.glob("*.stl")) + list(PREVIEW.glob("*.png")):
        old.unlink()

    pin_len = shared - 8
    (CAD / "hinge_pin.scad").write_text(
        "\n".join(
            [
                "$fn = 28;",
                f"cylinder(h={pin_len:.1f}, d=2.95);",
                f"translate([0,0,{pin_len - 0.2:.1f}]) cylinder(h=1.5, d1=2.95, d2=4.4);",
                "",
            ]
        )
    )
    render_stl(CAD / "hinge_pin.scad", STL / "hinge_pin.stl")

    for panel in panels:
        scad = CAD / f"{panel['name']}.scad"
        scad.write_text(scad_for(panel))
        render_stl(scad, STL / f"{panel['name']}.stl")
        render_png(scad, PREVIEW / f"{panel['name']}.png")


if __name__ == "__main__":
    main()
