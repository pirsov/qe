#!/usr/bin/env python3
"""Вкладыш и крышки отсеков по фотографии внутреннего ложемента.

Раскладка как на фото, петли справа (+Y), защёлка слева (−Y):
  • один торец — ложемент с канавками и карман у петель;
  • другой торец — крышка с окном и длинный карман у петель.
Боковой карман по эскизу 23 мм. Вкладыш отступает от стенки на 2,4 мм, чтобы сесть
внутрь скругления дна, и не достаёт до бортика крышки.
"""

from __future__ import annotations

import os

import cadquery as cq

from micrometer_case import case

# Скругление дна 2 мм, поэтому вкладыш отступает от стенки на 2,4 мм.
CLEAR = 2.40
WALL = 1.6
FLOOR = 1.6
WALL_H = 8.0
POCKET_W = 23.0  # эскиз: узкий карман
COVER_T = 1.4
CHANNEL_D = (3.2, 3.8, 4.4, 5.0, 5.6, 6.2, 6.8)


def _box(l, w, h, r=1.2):
    r = min(r, l / 2 - 0.2, w / 2 - 0.2)
    return (
        cq.Workplane("XY")
        .rect(l, w)
        .extrude(h)
        .edges("|Z")
        .fillet(r)
    )


def insert_size():
    # case.py при запуске файлом живёт как __main__, поэтому размеры
    # можно передать снаружи. Иначе берём модуль, если он уже загружен.
    if insert_size.override is not None:
        inner_l, inner_w = insert_size.override
    else:
        inner_l, inner_w = case.INNER_L, case.INNER_W
    return inner_l - 2 * CLEAR, inner_w - 2 * CLEAR


insert_size.override = None


def use_case_size(inner_l, inner_w, floor):
    insert_size.override = (inner_l, inner_w)
    use_case_size.floor = floor


use_case_size.floor = None


def _floor():
    if use_case_size.floor is not None:
        return use_case_size.floor
    return case.FLOOR


def make_insert():
    """Лоток на дне основания. Низ на z = FLOOR корпуса."""
    length, width = insert_size()
    body = _box(length, width, FLOOR + WALL_H, 2.0)

    # Внутренние карманы. Спереди (−Y) широкие отсеки, у петель (+Y) карманы 23 мм.
    pocket_w = POCKET_W
    front_w = width - pocket_w - 3 * WALL
    bay_l = (length - 3 * WALL) / 2
    front_y = -width / 2 + WALL + front_w / 2
    back_y = width / 2 - WALL - pocket_w / 2
    left_x = -length / 2 + WALL + bay_l / 2
    right_x = length / 2 - WALL - bay_l / 2

    cut_h = WALL_H + 0.4
    for cx, cy, cl, cw in (
        (left_x, front_y, bay_l, front_w),
        (right_x, front_y, bay_l, front_w),
        (left_x, back_y, bay_l, pocket_w),
        (right_x, back_y, bay_l, pocket_w),
    ):
        pocket = (
            cq.Workplane("XY")
            .box(cl, cw, cut_h, centered=(True, True, False))
            .translate((cx, cy, FLOOR))
        )
        body = body.cut(pocket)

    # Канавки вдоль длины, как на фото: слева уже, к перегородке шире.
    pad_h = 5.6
    pad = (
        cq.Workplane("XY")
        .box(bay_l - 1.2, front_w - 1.2, pad_h, centered=(True, True, False))
        .translate((left_x, front_y, FLOOR))
    )
    body = body.union(pad)
    span = front_w - 4.0
    weights = [d + 1.6 for d in CHANNEL_D]
    scale = span / sum(weights)
    cursor = front_y - span / 2
    pad_top = FLOOR + pad_h
    for diameter, weight in zip(CHANNEL_D, weights):
        pitch = weight * scale
        cy = cursor + pitch / 2
        groove = (
            cq.Workplane("YZ")
            .workplane(offset=left_x - bay_l / 2 + 1.0)
            .center(cy, pad_top)
            .circle(diameter / 2)
            .extrude(bay_l - 2.0)
        )
        body = body.cut(groove)
        cursor += pitch

    # Стойка, как штифт на исходном ложементе.
    post = (
        cq.Workplane("XY")
        .circle(2.2)
        .extrude(WALL_H + 1.2)
        .translate((left_x - bay_l / 2 + 6.0, front_y - front_w / 2 + 6.0, FLOOR))
    )
    body = body.union(post)
    return body.translate((0, 0, _floor()))


def _channel_bay():
    length, width = insert_size()
    pocket_w = POCKET_W
    front_w = width - pocket_w - 3 * WALL
    bay_l = (length - 3 * WALL) / 2
    front_y = -width / 2 + WALL + front_w / 2
    left_x = -length / 2 + WALL + bay_l / 2
    return left_x, front_y, bay_l, front_w


def _window_bay():
    length, width = insert_size()
    pocket_w = POCKET_W
    front_w = width - pocket_w - 3 * WALL
    bay_l = (length - 3 * WALL) / 2
    front_y = -width / 2 + WALL + front_w / 2
    right_x = length / 2 - WALL - bay_l / 2
    return right_x, front_y, bay_l, front_w


def make_channel_cover():
    """Крышка канавок с косым ступенчатым краем, как на фото."""
    cx, cy, bay_l, front_w = _channel_bay()
    plate = (
        cq.Workplane("XY")
        .box(bay_l - 0.6, front_w - 0.6, COVER_T, centered=(True, True, False))
        .translate((cx, cy, 0))
    )
    # Косой срез со ступенями: открывает канавки с одного угла.
    steps = 6
    span_x = bay_l - 8.0
    span_y = front_w - 6.0
    for i in range(steps):
        x0 = cx - bay_l / 2 + 2.0 + span_x * i / steps
        y0 = cy + front_w / 2 - 2.0 - span_y * i / steps
        cut = (
            cq.Workplane("XY")
            .box(span_x / steps + 0.4, front_w, COVER_T + 0.4, centered=(False, False, False))
            .translate((x0, y0, -0.2))
        )
        plate = plate.cut(cut)
    # Стойка проходит сквозь крышку.
    hole = (
        cq.Workplane("XY")
        .circle(2.6)
        .extrude(COVER_T + 0.4)
        .translate((cx - bay_l / 2 + 6.0, cy - front_w / 2 + 6.0, -0.2))
    )
    return plate.cut(hole)


def make_window_cover():
    """Крышка с окном 23 мм поперёк, как на эскизе."""
    cx, cy, bay_l, front_w = _window_bay()
    plate = (
        cq.Workplane("XY")
        .box(bay_l - 0.6, front_w - 0.6, COVER_T, centered=(True, True, False))
        .translate((cx, cy, 0))
    )
    window_w = min(23.0, front_w - 8.0)
    window_l = min(32.0, bay_l - 10.0)
    hole = (
        cq.Workplane("XY")
        .box(window_l, window_w, COVER_T + 0.4, centered=(True, True, False))
        .translate((cx, cy, -0.2))
    )
    return plate.cut(hole)


def covers_in_place():
    z = _floor() + FLOOR + WALL_H - COVER_T
    return (
        make_channel_cover().translate((0, 0, z)),
        make_window_cover().translate((0, 0, z)),
    )


def export_insert(directory):
    os.makedirs(directory, exist_ok=True)
    insert = make_insert()
    channel = make_channel_cover()
    window = make_window_cover()
    kw = dict(tolerance=0.05, angularTolerance=0.08)
    printed = insert.translate((0, 0, -_floor()))
    cq.exporters.export(printed, os.path.join(directory, "insert.stl"), **kw)
    cq.exporters.export(channel, os.path.join(directory, "channel_cover.stl"), **kw)
    cq.exporters.export(window, os.path.join(directory, "window_cover.stl"), **kw)
    return insert, channel, window
