#!/usr/bin/env python3
"""Вкладыш микрометра.

Лоток без средней перегородки. Ребрение высотой 5 мм, остальной лоток 1,5 мм.
Слева внизу, за ребрением, уголок держит скобу. Справа внизу куб держит рукоять.
Вкладыш отступает от стенки на 2,4 мм, чтобы сесть внутрь скругления дна.
"""

from __future__ import annotations

import os

import cadquery as cq

from micrometer_case import case

# Скругление дна 2 мм, поэтому вкладыш отступает от стенки на 2,4 мм.
CLEAR = 2.40
TRAY_H = 1.5
RIB_H = 5.0
HOLD_H = 8.0
RIB_COUNT = 7
RIB_T = 1.6
CORNER_LEG = 12.0
CORNER_T = 2.0
CUBE = 12.0
HANDLE_R = 4.2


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


def _box(l, w, h, r=0.6):
    r = min(r, l / 2 - 0.15, w / 2 - 0.15)
    body = cq.Workplane("XY").rect(l, w).extrude(h)
    if r > 0.2:
        body = body.edges("|Z").fillet(r)
    return body


def make_insert():
    """Лоток на дне основания. Низ на z = FLOOR корпуса."""
    length, width = insert_size()
    body = _box(length, width, TRAY_H, 2.0)

    # Ребрение слева, вдоль длины. Верх рёбер на 5 мм.
    rib_span = width - 18.0
    rib_len = length * 0.38
    rib_x = -length / 2 + 18.0 + rib_len / 2
    pitch = rib_span / RIB_COUNT
    y0 = -rib_span / 2 + pitch / 2 + 2.0
    for i in range(RIB_COUNT):
        rib = (
            cq.Workplane("XY")
            .box(rib_len, RIB_T, RIB_H - TRAY_H, centered=(True, True, False))
            .translate((rib_x, y0 + i * pitch, TRAY_H))
        )
        body = body.union(rib)

    # Уголок слева внизу, у края ребрения: держит скобу микрометра.
    corner_x = -length / 2 + 3.0 + CORNER_LEG / 2
    corner_y = -width / 2 + 3.0 + CORNER_LEG / 2
    left_wall = (
        cq.Workplane("XY")
        .box(CORNER_T, CORNER_LEG, HOLD_H - TRAY_H, centered=(True, True, False))
        .translate((corner_x - CORNER_LEG / 2 + CORNER_T / 2, corner_y, TRAY_H))
    )
    front_wall = (
        cq.Workplane("XY")
        .box(CORNER_LEG, CORNER_T, HOLD_H - TRAY_H, centered=(True, True, False))
        .translate((corner_x, corner_y - CORNER_LEG / 2 + CORNER_T / 2, TRAY_H))
    )
    body = body.union(left_wall).union(front_wall)

    # Куб справа внизу с ложем под рукоять.
    cube_x = length / 2 - 3.0 - CUBE / 2
    cube_y = -width / 2 + 3.0 + CUBE / 2
    cube = (
        cq.Workplane("XY")
        .box(CUBE, CUBE, HOLD_H - TRAY_H, centered=(True, True, False))
        .translate((cube_x, cube_y, TRAY_H))
    )
    saddle = (
        cq.Workplane("YZ")
        .workplane(offset=cube_x - CUBE / 2 - 0.2)
        .center(cube_y, TRAY_H + (HOLD_H - TRAY_H))
        .circle(HANDLE_R)
        .extrude(CUBE + 0.4)
    )
    body = body.union(cube).cut(saddle)
    return body.translate((0, 0, _floor()))


def covers_in_place():
    """Крышек больше нет: лоток открытый."""
    return ()


def export_insert(directory):
    os.makedirs(directory, exist_ok=True)
    insert = make_insert()
    printed = insert.translate((0, 0, -_floor()))
    cq.exporters.export(
        printed,
        os.path.join(directory, "insert.stl"),
        tolerance=0.05,
        angularTolerance=0.08,
    )
    return insert
