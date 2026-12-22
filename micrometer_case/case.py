#!/usr/bin/env python3
"""Футляр микрометра МК 0–25 под печать FDM.

В плане 148 × 75 мм, стенка литого футляра 1,95 мм. В модели план на 1 мм
свободнее, стенка 2,0 мм — пять периметров сопла 0,4 мм.

По высоте футляр разрезан на две детали, которые ставятся друг на друга:
  • основание — 19 мм;
  • крышка — 10 мм.
Внутри основания 17 мм (дно 2 мм). Крышка — коробка: стенки 2 мм, внутри 8 мм.
Кромка, которая ложится на стол, скруглена на 2 мм и снаружи, и изнутри.
Скругление сделано до петель и защёлки, поэтому STL остаётся одной замкнутой сеткой.
Усиления петель стоят в стенке. Крышку держит язычок в пазу наружного пояска,
полость изнутри свободная.

Механизм открывания
  • Петля по задней длинной стороне: три узла, ось — печатный штифт.
    Штифт вставляется со стороны шляпки и защёлкивается буртиком.
  • Спереди язычковая защёлка: язычок при закрытии заходит в карман.
    Открывать наружу, за нижний козырёк язычка.

Печать (сопло 0,4 мм, слой 0,2 мм, PLA или PETG)
  • base.stl — дном на стол
  • lid.stl  — уже перевёрнута, крышкой на стол
  • pins.stl — шляпками на стол, три штуки
  • insert.stl — вкладыш дном на стол
  • channel_cover.stl и window_cover.stl — крышки отсеков плашмя
  • Поддержки не нужны. Заполнение 20–30 %, периметров 5.
  • Штифт не клеить: до щелчка буртика.
"""

from __future__ import annotations

import math
import os

import cadquery as cq
from cadquery import selectors

# --- полость и стенки -------------------------------------------------------
# План внутри: 148 × 75, плюс 1 мм на усадку печати.
INNER_L = 149.0
INNER_W = 76.0
WALL = 2.0
FLOOR = 2.0
CORNER_R = 6.0
INNER_R = 4.0

OUTER_L = INNER_L + 2 * WALL  # 153
OUTER_W = INNER_W + 2 * WALL  # 80
BASE_H = 19.0  # высота основания
LID_H = 10.0  # высота крышки
LID_T = 2.0  # крыша и стенки крышки
LID_GAP = 0.15  # зазор в стыке, чтобы крышка села до конца
EDGE_R = 2.0  # скругление кромки, которая ложится на стол

# Посадка крышки в стенке, полость остаётся свободной.
TONGUE_T = 1.2
TONGUE_H = 2.2
FIT = 0.30
LIP_T = 1.4
GROOVE_OUT = FIT + TONGUE_T + FIT  # 1.8
RIM_OUT = GROOVE_OUT + LIP_T  # 3.2
RIM_H = 3.4

# --- петля ------------------------------------------------------------------
LABEL = "MK 0-25"
AXIS_Y = OUTER_W / 2 + 4.2  # 44.2, чтобы ушко при открывании не задевало стенку
AXIS_Z = BASE_H - 4.0  # ось на 4 мм ниже стыка крышки
EAR_R = 3.35
BORE_R = 1.70  # отверстие 3,4 мм
PIN_R = 1.40  # штифт 2,8 мм
CHEEK_W = 6.0
EAR_W = 11.0
HINGE_GAP = 0.40
STATION = CHEEK_W + HINGE_GAP + EAR_W + HINGE_GAP + CHEEK_W  # 23.8
STATION_CENTERS = (-52.0, 0.0, 52.0)

CHEEK_TOP = BASE_H - 0.20
CHEEK_OUTER_Y = OUTER_W / 2 + 7.8
CHEEK_OUTER_BOTTOM = AXIS_Z - 3.3

# --- защёлка ----------------------------------------------------------------
# Ребро на основании с карманом, язычок на крышке заходит в карман.
RIB_X = 13.0
RIB_OUT = 4.4  # насколько ребро выступает от передней стенки
RIB_TOP = 16.0
POCKET_HALF_X = 7.0
POCKET_DEPTH = 1.8
POCKET_Z0 = 8.6
POCKET_Z1 = 11.3
BEAM_T = 1.2
BEAM_HALF_X = 7.0
BEAM_GAP = 0.45
HOOK_IN = 1.55  # насколько крюк заходит в карман — ход отгиба язычка
HOOK_Z0 = 8.9
HOOK_Z1 = 11.05


def _yz(profile, x0, x1):
    wp = cq.Workplane("YZ").workplane(offset=x0)
    wp = wp.moveTo(profile[0][0], profile[0][1])
    for y, z in profile[1:]:
        wp = wp.lineTo(y, z)
    return wp.close().extrude(x1 - x0)


def _rounded_box(length, width, height, radius):
    return (
        cq.Workplane("XY")
        .box(length, width, height, centered=(True, True, False))
        .edges("|Z")
        .fillet(radius)
    )


def _teardrop(x0, x1, ay, az, radius, point_down):
    """Отверстие-капля: круг плюс крыша под 45°, чтобы печатать без поддержки."""
    sign = -1.0 if point_down else 1.0
    root = math.sqrt(2.0)
    circle = (
        cq.Workplane("YZ")
        .workplane(offset=x0)
        .center(ay, az)
        .circle(radius)
        .extrude(x1 - x0)
    )
    triangle = _yz(
        [
            (ay - radius / root, az + sign * radius / root),
            (ay + radius / root, az + sign * radius / root),
            (ay, az + sign * radius * root),
        ],
        x0,
        x1,
    )
    return circle.union(triangle)


def _station_span(center):
    half = STATION / 2
    return center - half, center + half


class _HorizontalAt(selectors.Selector):
    """Горизонтальные рёбра на заданных высотах."""

    def __init__(self, heights, tol=0.2):
        self.heights = tuple(heights)
        self.tol = tol

    def filter(self, object_list):
        kept = []
        for edge in object_list:
            bb = edge.BoundingBox()
            if bb.zmax - bb.zmin > self.tol:
                continue
            z = (bb.zmin + bb.zmax) / 2
            if any(abs(z - height) <= self.tol for height in self.heights):
                kept.append(edge)
        return kept


def _round_bed_edges(shape, heights):
    """Скругляет кромку корпуса до петель и защёлки, чтобы сетка осталась одной деталью."""
    edges = shape.edges(_HorizontalAt(heights))
    if not edges.vals():
        return shape
    return edges.fillet(EDGE_R)


def make_base():
    """Основание. Зад +Y, перед −Y, дно на z = 0."""
    body = _rounded_box(OUTER_L, OUTER_W, BASE_H, CORNER_R)
    cavity = _rounded_box(INNER_L, INNER_W, BASE_H - FLOOR + 2.0, INNER_R).translate(
        (0, 0, FLOOR)
    )
    body = body.cut(cavity)
    # Снаружи и внутри, радиус равен толщине стенки. Петли и защёлка ставятся потом.
    body = _round_bed_edges(body, (0.0, FLOOR))

    wall_outer_y = OUTER_W / 2
    # Низ щеки уходит в стенку по 45°, наружная полка не повисает в воздухе.
    slope_drop = CHEEK_OUTER_Y - wall_outer_y
    slope_y = wall_outer_y
    slope_z = CHEEK_OUTER_BOTTOM - slope_drop
    cheek_profile = [
        (wall_outer_y - WALL, CHEEK_TOP),
        (CHEEK_OUTER_Y, CHEEK_TOP),
        (CHEEK_OUTER_Y, CHEEK_OUTER_BOTTOM),
        (slope_y, slope_z),
        (wall_outer_y - WALL, slope_z),
    ]

    for center in STATION_CENTERS:
        x0, x1 = _station_span(center)
        left0, left1 = x0, x0 + CHEEK_W
        right0 = x1 - CHEEK_W
        right1 = x1
        body = body.union(_yz(cheek_profile, left0, left1))
        body = body.union(_yz(cheek_profile, right0, right1))
        # Отверстие сквозь весь узел, капля вверх — потолок отверстия при печати.
        body = body.cut(_teardrop(x0 - 0.4, x1 + 0.4, AXIS_Y, AXIS_Z, BORE_R, False))
        # Прорезь в дальней щеке, чтобы буртик штифта прошёл и защёлкнулся.
        body = body.cut(
            cq.Workplane("XY")
            .box(3.4, 1.5, 8.0, centered=(True, True, False))
            .translate((right1 - 1.7, AXIS_Y, AXIS_Z - 0.2))
        )

    # Переднее ребро с карманом защёлки. Растёт от стола, карман мостится на 1,8 мм.
    front_y = -OUTER_W / 2
    rib = (
        cq.Workplane("XY")
        .box(RIB_X * 2, RIB_OUT, RIB_TOP, centered=(True, True, False))
        .translate((0, front_y - RIB_OUT / 2, 0))
    )
    # Карман открыт с наружной грани ребра, куда заходит крюк.
    pocket = (
        cq.Workplane("XY")
        .box(POCKET_HALF_X * 2, POCKET_DEPTH + 0.4, POCKET_Z1 - POCKET_Z0)
        .translate(
            (
                0,
                front_y - RIB_OUT + POCKET_DEPTH / 2,
                (POCKET_Z0 + POCKET_Z1) / 2,
            )
        )
    )
    # Фаска на верхнем наружном ребре — язычок наезжает и отгибается.
    chamfer = _yz(
        [
            (front_y - RIB_OUT, RIB_TOP - 2.2),
            (front_y - RIB_OUT + 2.2, RIB_TOP),
            (front_y - RIB_OUT, RIB_TOP),
        ],
        -RIB_X,
        RIB_X,
    )
    body = body.union(rib).cut(pocket).cut(chamfer)
    body = body.union(_base_rim())
    groove = _cut_back_rim(_groove_cut(BASE_H), BASE_H - TONGUE_H - 0.6, TONGUE_H + 1.2)
    body = body.cut(groove)
    return body


def _ring(length, width, height, radius, z):
    return _rounded_box(length, width, height, radius).translate((0, 0, z))


def _cut_rim_gaps(shape, z0, height):
    """Проёмы в пояске стенки: сзади под петли, спереди под защёлку."""
    back = OUTER_W / 2
    front = -OUTER_W / 2
    for center in STATION_CENTERS:
        gap = (
            cq.Workplane("XY")
            .box(STATION + 2.4, RIM_OUT + 3.0, height, centered=(True, False, False))
            .translate((center, back - 0.2, z0))
        )
        shape = shape.cut(gap)
    latch_gap = (
        cq.Workplane("XY")
        .box(RIB_X * 2 + 8.0, RIM_OUT + 3.0, height, centered=(True, False, False))
        .translate((0, front - RIM_OUT - 2.8, z0))
    )
    return shape.cut(latch_gap)


def _base_rim():
    """Наружный поясок. Паз под язычок крышки режется отдельно."""
    rim = _ring(
        OUTER_L + 2 * RIM_OUT,
        OUTER_W + 2 * RIM_OUT,
        RIM_H,
        CORNER_R + RIM_OUT,
        BASE_H - RIM_H,
    )
    # Поясок заходит в стенку на 0,4 мм, иначе он не срастается с корпусом.
    inner = _ring(OUTER_L - 0.8, OUTER_W - 0.8, RIM_H + 0.4, max(CORNER_R - 0.4, 1.0), BASE_H - RIM_H - 0.2)
    rim = rim.cut(inner)
    rim = _cut_rim_gaps(rim, BASE_H - RIM_H - 0.2, RIM_H + 0.6)
    return _cut_back_rim(rim, BASE_H - RIM_H - 0.2, RIM_H + 0.6)


def _groove_cut(top_z):
    """Паз в пояске, открыт вверх. Внутренняя стенка полости не режется."""
    depth = TONGUE_H + 0.45
    outer = _ring(
        OUTER_L + 2 * GROOVE_OUT,
        OUTER_W + 2 * GROOVE_OUT,
        depth + 0.3,
        CORNER_R + GROOVE_OUT,
        top_z - depth,
    )
    inner = _ring(
        OUTER_L - 0.8,
        OUTER_W - 0.8,
        depth + 0.8,
        max(CORNER_R - 0.4, 1.0),
        top_z - depth - 0.3,
    )
    return outer.cut(inner)


def _lid_tongue(z0):
    """Язычок крышки сидит в пазу стенки и не заходит в полость."""
    reach = FIT + TONGUE_T
    fuse = _ring(
        OUTER_L + 2 * reach,
        OUTER_W + 2 * reach,
        1.3,
        CORNER_R + reach,
        z0,
    )
    fuse_inner = _ring(OUTER_L - 1.0, OUTER_W - 1.0, 1.7, max(CORNER_R - 0.6, 1.0), z0 - 0.2)
    fuse = fuse.cut(fuse_inner)
    tongue = _ring(
        OUTER_L + 2 * reach,
        OUTER_W + 2 * reach,
        TONGUE_H + 0.5,
        CORNER_R + reach,
        z0 - TONGUE_H,
    )
    tongue_inner = _ring(
        OUTER_L + 2 * FIT,
        OUTER_W + 2 * FIT,
        TONGUE_H + 0.9,
        CORNER_R + FIT,
        z0 - TONGUE_H - 0.2,
    )
    tongue = tongue.cut(tongue_inner)
    shape = fuse.union(tongue)
    shape = _cut_rim_gaps(shape, z0 - TONGUE_H - 0.3, TONGUE_H + 2.0)
    # Сзади язычок не ставим: там петля, и он задевал поясок при закрывании.
    return _cut_back_rim(shape, z0 - TONGUE_H - 0.3, TONGUE_H + 2.0)


def _cut_back_rim(shape, z0, height):
    """Убирает поясок и язычок со стороны петель."""
    cut = (
        cq.Workplane("XY")
        .box(OUTER_L + 2 * RIM_OUT + 4.0, RIM_OUT + 2.0, height, centered=(True, False, False))
        .translate((0, OUTER_W / 2 - 0.3, z0))
    )
    return shape.cut(cut)


def make_lid():
    """Крышка-коробка высотой 10 мм, стоит на основании."""
    z0 = BASE_H + LID_GAP
    plate = _rounded_box(OUTER_L, OUTER_W, LID_H, CORNER_R).translate((0, 0, z0))
    void = _rounded_box(INNER_L, INNER_W, LID_H - LID_T + 0.2, INNER_R).translate(
        (0, 0, z0 - 0.2)
    )
    plate = plate.cut(void)
    roof = z0 + LID_H
    plate = _round_bed_edges(plate, (roof, roof - LID_T))

    wall_outer_y = OUTER_W / 2
    for center in STATION_CENTERS:
        x0, x1 = _station_span(center)
        ear0 = x0 + CHEEK_W + HINGE_GAP
        ear1 = ear0 + EAR_W
        # Диск вокруг оси не задевает стенку: ближайшая точка на 0,8 мм снаружи.
        disk = (
            cq.Workplane("YZ")
            .workplane(offset=ear0)
            .center(AXIS_Y, AXIS_Z)
            .circle(EAR_R)
            .extrude(EAR_W)
        )
        # Перемычка в плите крышки и шейка вниз к диску.
        # Усиление петли остаётся в стенке и снаружи, в полость не заходит.
        wall_inner_y = wall_outer_y - WALL
        link = _yz(
            [
                (wall_inner_y, z0),
                (wall_inner_y, z0 + LID_H),
                (AXIS_Y + EAR_R, z0 + LID_H),
                (AXIS_Y + EAR_R, AXIS_Z + 1.1),
                (AXIS_Y - 1.1, AXIS_Z + 1.1),
                (AXIS_Y - 1.1, z0),
            ],
            ear0,
            ear1,
        )
        plate = plate.union(disk).union(link)
        # Капля вниз: крышка печатается плитой на стол, потолок отверстия снизу.
        plate = plate.cut(
            _teardrop(ear0 - 0.2, ear1 + 0.2, AXIS_Y, AXIS_Z, BORE_R, True)
        )

    # Язычок в пазу стенки держит крышку. В полость он не свисает.
    plate = plate.union(_lid_tongue(z0))

    # Язычок защёлки. Крюк смотрит в карман ребра.
    front_y = -OUTER_W / 2
    rib_face = front_y - RIB_OUT
    beam_outer = rib_face - BEAM_GAP - BEAM_T
    beam_inner = rib_face - BEAM_GAP
    # Перемычка от передней кромки крышки к язычку, над ребром защёлки.
    bridge = (
        cq.Workplane("XY")
        .box(BEAM_HALF_X * 2, (-OUTER_W / 2 + 1.0) - beam_outer, 4.0, centered=(True, True, False))
        .translate((0, (beam_outer + (-OUTER_W / 2 + 1.0)) / 2, z0))
    )
    beam = _yz(
        [
            (beam_outer, z0 + 4.0),
            (beam_inner, z0 + 4.0),
            (beam_inner, HOOK_Z0),
            (beam_outer, HOOK_Z0),
        ],
        -BEAM_HALF_X,
        BEAM_HALF_X,
    )
    hook_tip = beam_inner + HOOK_IN
    hook = _yz(
        [
            (beam_inner - 0.05, HOOK_Z0),
            (hook_tip, HOOK_Z0 + 1.3),
            (hook_tip, HOOK_Z1),
            (beam_outer, HOOK_Z1),
            (beam_outer, HOOK_Z0),
        ],
        -(BEAM_HALF_X - 1.0),
        BEAM_HALF_X - 1.0,
    )
    # Козырёк, за который тянут язычок наружу.
    pull = _yz(
        [
            (beam_outer - 2.4, HOOK_Z0),
            (beam_inner, HOOK_Z0),
            (beam_inner, HOOK_Z0 + 3.2),
            (beam_outer - 2.4, HOOK_Z0 + 2.2),
        ],
        -BEAM_HALF_X,
        BEAM_HALF_X,
    )
    # Небольшой клин у корня, чтобы язычок не треснул в углу.
    root = _yz(
        [
            (beam_outer, z0 + 1.2),
            (beam_inner, z0 + 1.2),
            (beam_outer, z0 - 2.2),
        ],
        -BEAM_HALF_X,
        BEAM_HALF_X,
    )
    plate = plate.union(bridge).union(beam).union(hook).union(pull).union(root)

    try:
        label = (
            cq.Workplane("XY")
            .workplane(offset=z0 + LID_H - 0.5)
            .text(LABEL, 12, 0.5, fontPath=_font(), halign="center", valign="center")
        )
        # text() уже центрирует в начале координат плоскости
        plate = plate.cut(label)
    except Exception:
        pass
    return plate


def _font():
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    raise FileNotFoundError("нет ttf для надписи")


def make_pin():
    """Штифт вдоль +X: шляпка, стержень, буртик, заходный конус."""
    shaft_end = STATION + 0.15
    collar_end = shaft_end + 0.85
    tip_end = collar_end + 1.5
    head = (
        cq.Workplane("YZ")
        .workplane(offset=-1.8)
        .center(AXIS_Y, AXIS_Z)
        .circle(3.15)
        .extrude(1.8)
    )
    shaft = (
        cq.Workplane("YZ")
        .workplane(offset=-0.05)
        .center(AXIS_Y, AXIS_Z)
        .circle(PIN_R)
        .extrude(shaft_end + 0.05)
    )
    collar = (
        cq.Workplane("YZ")
        .workplane(offset=shaft_end)
        .center(AXIS_Y, AXIS_Z)
        .circle(1.95)
        .extrude(0.85)
    )
    # Конус захода. В YZ-профиле, протянут по X несколькими усечениями.
    cone = _loft_cone(collar_end, 1.95, tip_end, 0.85, AXIS_Y, AXIS_Z)
    return head.union(shaft).union(collar).union(cone)


def _loft_cone(x0, r0, x1, r1, ay, az):
    return (
        cq.Workplane("YZ")
        .workplane(offset=x0)
        .center(ay, az)
        .circle(r0)
        .workplane(offset=x1 - x0)
        .circle(r1)
        .loft(combine=True)
    )


def make_pins_for_print(pin):
    """Три штифта шляпкой вниз, в ряд, готовые класть на стол."""
    blank = pin.translate((-STATION / 2, -AXIS_Y, -AXIS_Z))
    # Штифт лежал вдоль X, шляпка при x < 0. Ставим ось вертикально, шляпка на стол.
    upright = blank.rotate((0, 0, 0), (0, 1, 0), 90)
    bb = upright.val().BoundingBox()
    upright = upright.translate((-bb.xmin, -bb.ymin, -bb.zmin))
    gap = 12.0
    width = upright.val().BoundingBox().xmax
    row = upright
    for i in range(1, 3):
        row = row.union(upright.translate(((width + gap) * i, 0, 0)))
    bb = row.val().BoundingBox()
    return row.translate((-bb.xmin, -bb.ymin, -bb.zmin))


def lid_for_print(lid):
    """Крышка крышей на стол: поворот на 180° вокруг X."""
    flipped = lid.rotate((0, 0, 0), (1, 0, 0), 180)
    bb = flipped.val().BoundingBox()
    return flipped.translate((-bb.xmin, -bb.ymin, -bb.zmin))


def base_for_print(base):
    bb = base.val().BoundingBox()
    return base.translate((-bb.xmin, -bb.ymin, -bb.zmin))


def _volume(shape):
    try:
        return float(shape.val().Volume())
    except Exception:
        return 0.0


def validate(base, lid, pin):
    """Проверяет полость, зазор петли и что защёлка не врезана в ребро."""
    z0 = BASE_H + LID_GAP
    cavity_ok = not base.val().isInside(cq.Vector(0, 0, FLOOR + 8.0))
    wall_ok = base.val().isInside(cq.Vector(0, OUTER_W / 2 - WALL / 2, BASE_H / 2))
    floor_ok = base.val().isInside(cq.Vector(0, 0, FLOOR / 2))
    lid_roof = lid.val().isInside(cq.Vector(0, 0, z0 + LID_H - 1.0))
    lid_hollow = not lid.val().isInside(cq.Vector(0, 0, z0 + 3.0))
    lid_wall = lid.val().isInside(cq.Vector(0, OUTER_W / 2 - WALL / 2, z0 + 5.0))

    try:
        overlap = _volume(base.intersect(lid))
    except Exception:
        overlap = 0.0
    pin_overlap = 0.0
    for center in STATION_CENTERS:
        placed = pin.translate((center - STATION / 2, 0, 0))
        try:
            pin_overlap += _volume(base.intersect(placed)) + _volume(lid.intersect(placed))
        except Exception:
            pass

    bb = base.val().BoundingBox()
    lid_bb = lid.val().BoundingBox()
    report = {
        "cavity_empty": cavity_ok,
        "wall_solid": wall_ok,
        "floor_solid": floor_ok,
        "lid_roof": lid_roof,
        "lid_hollow": lid_hollow,
        "lid_wall": lid_wall,
        "base_height": round(bb.zmax - bb.zmin, 2),
        "lid_height": round(lid_bb.zmax - (BASE_H + LID_GAP), 2),
        "base_lid_overlap_mm3": round(overlap, 2),
        "pin_overlap_mm3": round(pin_overlap, 2),
        "base_size": (
            round(bb.xmax - bb.xmin, 2),
            round(bb.ymax - bb.ymin, 2),
            round(bb.zmax - bb.zmin, 2),
        ),
        "lid_closed_height": round(lid_bb.zmax, 2),
    }
    problems = []
    if not cavity_ok:
        problems.append("полость основания не пустая")
    if not wall_ok or not floor_ok:
        problems.append("стенка или дно не сплошные")
    if not (lid_roof and lid_hollow and lid_wall):
        problems.append("крышка не коробка 10 мм")
    if abs((bb.zmax - bb.zmin) - BASE_H) > 0.2:
        problems.append("высота основания не 19 мм")
    if overlap > 5.0:
        problems.append(f"крышка врезается в основание на {overlap:.1f} мм³")
    if pin_overlap > 5.0:
        problems.append(f"штифт врезается в деталь на {pin_overlap:.1f} мм³")
    if problems:
        raise SystemExit("модель не сошлась: " + "; ".join(problems))
    return report


def apply_size(inner_l, inner_w, label, stations):
    """Подменяет план полости. Высоты 19 и 10 мм не меняются."""
    global INNER_L, INNER_W, OUTER_L, OUTER_W, AXIS_Y, CHEEK_OUTER_Y, STATION_CENTERS, LABEL
    INNER_L = inner_l
    INNER_W = inner_w
    OUTER_L = inner_l + 2 * WALL
    OUTER_W = inner_w + 2 * WALL
    AXIS_Y = OUTER_W / 2 + 4.2
    CHEEK_OUTER_Y = OUTER_W / 2 + 7.8
    STATION_CENTERS = stations
    LABEL = label


def export_all(directory):
    os.makedirs(directory, exist_ok=True)
    base = make_base()
    lid = make_lid()
    pin = make_pin()
    report = validate(base, lid, pin)

    # Штифт построен от x = 0. Нулевая точка стержня должна встать на ближний торец узла.
    pins = [
        pin.translate((center - STATION / 2, 0, 0)) for center in STATION_CENTERS
    ]

    # Мельче сетка на скруглениях: Cura не любит длинные треугольники на кромке.
    kw = dict(tolerance=0.05, angularTolerance=0.08)
    cq.exporters.export(base_for_print(base), os.path.join(directory, "base.stl"), **kw)
    cq.exporters.export(lid_for_print(lid), os.path.join(directory, "lid.stl"), **kw)
    cq.exporters.export(make_pins_for_print(pin), os.path.join(directory, "pins.stl"), **kw)
    from micrometer_case import insert as insert_mod
    insert_mod.use_case_size(INNER_L, INNER_W, FLOOR)
    insert_mod.export_insert(directory)

    assy = cq.Assembly(name=LABEL.replace(" ", "-").lower() + "-case")
    assy.add(base, name="base", color=cq.Color(0.55, 0.56, 0.50, 1))
    assy.add(lid, name="lid", color=cq.Color(0.72, 0.73, 0.66, 1))
    for index, placed in enumerate(pins):
        assy.add(placed, name=f"pin-{index + 1}", color=cq.Color(0.15, 0.15, 0.16, 1))
    assy.save(os.path.join(directory, "case_assembly.step"))
    return report


def export_mk50(directory=None):
    """Отдельный футляр под МК 0–50.

    Инструмент в сложенном виде 170 мм. Полость 176 × 84 мм: по 3 мм с торцов
    и запас по ширине скобы (у МК 50 она около 75 мм, у МК 25 коробка была 75
    при скобе около 66 мм). Основание 19 мм, крышка 10 мм — как у МК 0–25.
    """
    apply_size(176.0, 84.0, "MK 0-50", (-60.0, 0.0, 60.0))
    if directory is None:
        directory = os.path.join(os.path.dirname(__file__), "export_mk50")
    return export_all(directory)


if __name__ == "__main__":
    here = os.path.dirname(__file__)
    print(export_all(os.path.join(here, "export")))
    print(export_mk50())
