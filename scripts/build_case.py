#!/usr/bin/env python3
"""Folding case with vertical holes and a closing support lid.

Each tap or drill stands in a blind hole. A short lip at the mouth keeps it
from tipping out. When the lid closes, the support plate and foam pocket
press the tools down so they stay in their holes.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from build_organizer import counted_groups, drill_length, tap_spec  # noqa: E402

CAD = ROOT / "cad"
STL = ROOT / "stl"
PREVIEW = ROOT / "preview"
DATA = ROOT / "data"

FLOOR = 3.0
WALL = 2.6
MARGIN = 5.0
GAP = 1.6
BED = 206.0
TAP_DEPTH = 32.0
DRILL_DEPTH = 48.0
STICK_MIN = 14.0
FOAM = 8.0


def tool_length(item: dict) -> float:
    if item["zone"] == "drill":
        return drill_length(float(item["size"]))
    _name, _thread, _shank, _hand, machine = tap_spec(item["size"])
    return float(machine)


def hole_depth(item: dict) -> float:
    length = tool_length(item)
    limit = DRILL_DEPTH if item["zone"] == "drill" else TAP_DEPTH
    return round(min(limit, max(10.0, length - STICK_MIN)), 1)


def expand(groups: list[dict]) -> list[dict]:
    holes = []
    for item in groups:
        for index in range(item["slots"]):
            holes.append(
                {
                    "size": item["size"],
                    "zone": item["zone"],
                    "n": index + 1,
                    "tool_d": item["tool_d"],
                    "hole_d": round(item["tool_d"] + 0.40, 2),
                    "lip_d": round(max(0.9, item["tool_d"] - 0.22), 2),
                    "depth": hole_depth(item),
                    "length": tool_length(item),
                }
            )
    return holes


LABEL_W = 9.0
LABEL_SIZE = 3.4
LABEL_FONT = "Noto Sans:style=Bold"


def label_text(hole: dict) -> str:
    if hole["zone"] == "drill":
        return hole["size"]
    return hole["size"]


def pack_zone(holes: list[dict], x0: float, y0: float, max_w: float) -> tuple[list[dict], float, float, list[dict]]:
    x = x0
    y = y0
    row_h = 0.0
    placed = []
    labels = []
    zone_w = 0.0
    current_size = None

    def wrap() -> None:
        nonlocal x, y, row_h
        x = x0
        y += row_h
        row_h = 0.0

    for hole in holes:
        pitch = hole["hole_d"] + GAP
        new_group = hole["size"] != current_size
        need = pitch + (LABEL_W if new_group else 0)
        if x + need > x0 + max_w and x > x0:
            wrap()
            new_group = True
        if new_group:
            labels.append({"text": label_text(hole), "x": round(x, 2), "y": 0.0})
            x += LABEL_W
            current_size = hole["size"]
        cy = round(y + hole["hole_d"] / 2, 2)
        if labels and labels[-1]["y"] == 0.0 and labels[-1]["text"] == label_text(hole):
            labels[-1]["y"] = cy
        placed.append({**hole, "cx": round(x + hole["hole_d"] / 2, 2), "cy": cy})
        x += pitch
        row_h = max(row_h, pitch, 5.2)
        zone_w = max(zone_w, x - x0)
    height = (y + row_h) - y0
    return placed, zone_w, height, labels


def layout() -> dict:
    _classified, uchet, extra, drills = counted_groups()
    zones = [
        ("УЧЁТ", expand(uchet)),
        ("ДОП", expand(extra)),
        ("СВЕРЛО", expand(drills)),
    ]
    # Two rows of zones if one line would pass the bed.
    placed = []
    x = MARGIN
    y = MARGIN + 8
    row_h = 0.0
    max_w = BED - 2 * MARGIN
    zone_boxes = []
    for title, holes in zones:
        holes_sorted = sorted(holes, key=lambda h: (h["hole_d"], h["size"], h["n"]))
        trial, zone_w, zone_h, _labels = pack_zone(holes_sorted, 0, 0, max_w)
        if x > MARGIN and x + zone_w > BED - MARGIN:
            x = MARGIN
            y += row_h + 10
            row_h = 0.0
        packed, zone_w, zone_h, group_labels = pack_zone(holes_sorted, x, y, BED - MARGIN - x)
        placed.extend(packed)
        zone_boxes.append(
            {
                "title": title,
                "x": x,
                "y": y - 6,
                "w": zone_w,
                "h": zone_h,
                "labels": group_labels,
            }
        )
        x += zone_w + 8
        row_h = max(row_h, zone_h + 8)
    width = max(h["cx"] + h["hole_d"] / 2 for h in placed) + MARGIN
    length = max(h["cy"] + h["hole_d"] / 2 for h in placed) + MARGIN
    base_h = max(h["depth"] for h in placed) + FLOOR
    stick = max(h["length"] - h["depth"] for h in placed)
    support_h = round(stick + 3.0, 1)
    if width > BED or length > BED:
        raise SystemExit(f"case {width:.1f} x {length:.1f} exceeds bed")
    return {
        "holes": placed,
        "zones": zone_boxes,
        "width": round(width, 1),
        "length": round(length, 1),
        "base_h": round(base_h, 1),
        "support_h": support_h,
        "stick": round(stick, 1),
    }


def scad_base(case: dict) -> str:
    lines = [
        "$fn = 24;",
        f"W = {case['width']};",
        f"L = {case['length']};",
        f"H = {case['base_h']};",
        "hinge_r = 4.2;",
        "hinge_d = 3.3;",
        "",
        "module hole(cx, cy, body, lip, depth) {",
        "  translate([cx, cy, H - depth]) cylinder(h=depth + 0.2, d=body);",
        "  translate([cx, cy, H - 1.8]) cylinder(h=2.0, d=lip);",
        "}",
        "",
        "difference() {",
        "  union() {",
        "    cube([W, L, H]);",
        "    // hinge knuckles on the back edge",
        "    for (i = [0 : 5]) {",
        "      translate([18 + i * 28, L + 3.4, H]) rotate([90, 0, 0])",
        "        cylinder(h=12, r=hinge_r, center=true);",
        "    }",
        "  }",
        "  translate([-1, L + 3.4, H]) rotate([-90, 0, 0]) cylinder(h=L + 8, d=hinge_d);",
    ]
    # The pin hole above is wrong direction. Fix below after writing, keep simple.
    lines = [
        "$fn = 24;",
        f"W = {case['width']};",
        f"L = {case['length']};",
        f"H = {case['base_h']};",
        "hinge_r = 4.2;",
        "hinge_d = 3.3;",
        "",
        "module hole(cx, cy, body, lip, depth) {",
        "  translate([cx, cy, H - depth]) cylinder(h=depth + 0.2, d=body);",
        "  translate([cx, cy, H - 1.8]) cylinder(h=2.0, d1=lip, d2=body);",
        "}",
        "",
        "difference() {",
        "  union() {",
        "    cube([W, L, H]);",
        "    for (i = [0 : 4]) {",
        "      translate([24 + i * 34, L + 3.2, H]) rotate([-90, 0, 0])",
        "        cylinder(h=12, r=hinge_r);",
        "    }",
        "  }",
        "  translate([16, L + 3.2, H]) rotate([-90, 0, 0]) cylinder(h=W - 24, d=hinge_d);",
    ]
    for hole in case["holes"]:
        lines.append(
            f"  hole({hole['cx']}, {hole['cy']}, {hole['hole_d']}, {hole['lip_d']}, {hole['depth']});"
        )
    for zone in case["zones"]:
        lines.append(
            f'  translate([{zone["x"]}, {zone["y"]}, H - 0.6]) linear_extrude(0.8) '
            f'text("{zone["title"]}", size=4.2, font="Noto Sans");'
        )
        for label in zone["labels"]:
            lines.append(
                f'  translate([{label["x"]}, {label["y"]}, H - 0.55]) linear_extrude(0.7) '
                f'text("{label["text"]}", size={LABEL_SIZE}, font="{LABEL_FONT}", valign="center");'
            )
    lines += ["}", ""]
    return "\n".join(lines)


def scad_lid(case: dict) -> str:
    # Printed as an open tray. Closed over the base, the floor becomes the support plate.
    wall = case["support_h"]
    return "\n".join(
        [
            "$fn = 24;",
            f"W = {round(case['width'] + 1.2, 1)};",
            f"L = {round(case['length'] + 1.2, 1)};",
            f"wall = {wall};",
            "roof = 6.0;",
            "hinge_r = 4.2;",
            "hinge_d = 3.3;",
            "// Closed orientation: rim at z=0, support roof on top.",
            "// For printing, turn the lid over so the opening faces up.",
            "difference() {",
            "  union() {",
            "    cube([W, L, roof + wall]);",
            "    for (i = [0 : 4]) {",
            "      translate([41 + i * 34, L + 3.2, 0]) rotate([-90, 0, 0])",
            "        cylinder(h=12, r=hinge_r);",
            "    }",
            "  }",
            "  translate([1.4, 1.4, -0.2]) cube([W - 2.8, L - 2.8, wall + 0.2]);",
            "  // recess for foam on the inner face of the support roof",
            "  translate([6, 6, wall - 0.2]) cube([W - 12, L - 12, 3.4]);",
            "  translate([16, L + 3.2, 0]) rotate([-90, 0, 0]) cylinder(h=W - 24, d=hinge_d);",
            "}",
            "",
        ]
    )


def render(scad: Path, out: Path) -> None:
    subprocess.run(["openscad", "-o", str(out), str(scad)], check=True)


def render_png(scad: Path, png: Path, camera: str) -> None:
    subprocess.run(
        [
            "openscad", "-o", str(png), "--imgsize=1600,1200",
            "--projection=o", "--viewall", "--autocenter",
            f"--camera={camera}", "--colorscheme=Tomorrow", str(scad),
        ],
        check=True,
    )


def main() -> None:
    case = layout()
    DATA.mkdir(exist_ok=True)
    summary = [
        f"Case base: {case['width']} x {case['length']} x {case['base_h']} mm",
        f"Support height: {case['support_h']} mm",
        f"Tallest stick-out: {case['stick']} mm",
        f"Holes: {len(case['holes'])}",
    ]
    for zone in case["zones"]:
        count = sum(1 for h in case["holes"] if True)
        summary.append(f"Zone {zone['title']}: x={zone['x']} w={zone['w']:.1f}")
    (DATA / "case.txt").write_text("\n".join(summary) + "\n")
    print("\n".join(summary))

    for folder in (CAD, STL, PREVIEW):
        folder.mkdir(exist_ok=True)
    for old in list(CAD.glob("*.scad")) + list(STL.glob("*.stl")) + list(PREVIEW.glob("*.png")):
        old.unlink()
    photos = PREVIEW / "photos"
    photos.mkdir(exist_ok=True)
    for old in photos.glob("*.png"):
        old.unlink()

    (CAD / "case_base.scad").write_text(scad_base(case))
    (CAD / "case_lid.scad").write_text(scad_lid(case))
    pin_len = case["width"] - 16
    (CAD / "hinge_pin.scad").write_text(
        f"$fn=24;\ncylinder(h={pin_len:.1f}, d=2.95);\n"
        f"translate([0,0,{pin_len - 0.2:.1f}]) cylinder(h=1.5, d1=2.95, d2=4.4);\n"
    )
    render(CAD / "case_base.scad", STL / "case_base.stl")
    render(CAD / "case_lid.scad", STL / "case_lid.stl")
    render(CAD / "hinge_pin.scad", STL / "hinge_pin.stl")
    render_png(CAD / "case_base.scad", photos / "case_base.png", "0,0,0,55,0,25,0")
    render_png(CAD / "case_base.scad", photos / "case_base_top.png", "0,0,0,0,0,0,0")
    render_png(CAD / "case_lid.scad", photos / "case_lid.png", "0,0,0,55,0,25,0")


if __name__ == "__main__":
    main()
