// Лист чертежа: рамка ГОСТ 2.301, надпись 2.104, вид и размеры 2.307.

import { fmtDev, smartFmt } from './model.js';
import { threadSpan, threadGeom } from './threads.js';
import { outlineUpper, fmtScale, scaleK } from './gost.js';

const GINK = '#111';
const GTHIN = '#222';
const GFONT = 'Arial, "Liberation Sans", sans-serif';

function mm(pxmm, n) {
  return n * pxmm;
}

function setW(ctx, pxmm, w) {
  ctx.lineWidth = Math.max(0.6, w * pxmm);
}

function dashDot(ctx, pxmm) {
  const u = pxmm;
  ctx.setLineDash([6 * u, 1.2 * u, 1.1 * u, 1.2 * u]);
}

function gArrow(ctx, x, y, dir, pxmm) {
  const L = 2.6 * pxmm;
  const h = 0.7 * pxmm;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dir * L, y - h);
  ctx.lineTo(x + dir * L, y + h);
  ctx.closePath();
  ctx.fill();
}

function gArrowUp(ctx, x, y, dir, pxmm) {
  const L = 2.6 * pxmm;
  const h = 0.7 * pxmm;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - h, y + dir * L);
  ctx.lineTo(x + h, y + dir * L);
  ctx.closePath();
  ctx.fill();
}

function gText(ctx, text, x, y, size, opt) {
  ctx.save();
  ctx.fillStyle = (opt && opt.color) || GINK;
  ctx.font = (opt && opt.weight ? opt.weight + ' ' : '') + size + 'px ' + GFONT;
  ctx.textAlign = (opt && opt.align) || 'left';
  ctx.textBaseline = (opt && opt.base) || 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function dimLabel(d) {
  let t = d.text || '';
  return t;
}

function dimExtra(d) {
  const bits = [];
  if (d.ref) bits.push('*');
  if (d.tech) bits.push('(техн.)');
  return bits.join(' ');
}

function measureDim(ctx, d, size) {
  ctx.font = '600 ' + size + 'px ' + GFONT;
  let w = ctx.measureText(dimLabel(d)).width;
  const es = d.es != null && Math.abs(d.es) >= 0.0005;
  const ei = d.ei != null && Math.abs(d.ei) >= 0.0005;
  const sub = Math.round(size * 0.62);
  if (es || ei) {
    ctx.font = '600 ' + sub + 'px ' + GFONT;
    const a = es ? ctx.measureText(fmtDev(d.es, d.dec)).width : 0;
    const b = ei ? ctx.measureText(fmtDev(d.ei, d.dec)).width : 0;
    w += Math.max(a, b) + 2;
  }
  const extra = dimExtra(d);
  if (extra) {
    ctx.font = '500 ' + sub + 'px ' + GFONT;
    w += ctx.measureText(extra).width + 4;
  }
  return { w, size, sub, es, ei };
}

function paintDimText(ctx, left, y, d, m) {
  ctx.fillStyle = GINK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 ' + m.size + 'px ' + GFONT;
  const label = dimLabel(d);
  ctx.fillText(label, left, y);
  let x = left + ctx.measureText(label).width + 1;
  if (m.es || m.ei) {
    ctx.font = '600 ' + m.sub + 'px ' + GFONT;
    if (m.es) ctx.fillText(fmtDev(d.es, d.dec), x, y - m.sub * 0.55);
    if (m.ei) ctx.fillText(fmtDev(d.ei, d.dec), x, y + m.sub * 0.55);
    const a = m.es ? ctx.measureText(fmtDev(d.es, d.dec)).width : 0;
    const b = m.ei ? ctx.measureText(fmtDev(d.ei, d.dec)).width : 0;
    x += Math.max(a, b) + 2;
  }
  const extra = dimExtra(d);
  if (extra) {
    ctx.font = '500 ' + m.sub + 'px ' + GFONT;
    ctx.fillText(extra, x + 2, y);
  }
}

function frameRect(ctx, pxmm, paper) {
  const L = 20;
  const o = 5;
  const x = mm(pxmm, L);
  const y = mm(pxmm, o);
  const w = mm(pxmm, paper.w - L - o);
  const h = mm(pxmm, paper.h - o * 2);
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.8);
  ctx.strokeRect(x, y, w, h);
  setW(ctx, pxmm, 0.25);
  ctx.strokeRect(x + mm(pxmm, 5), y + mm(pxmm, 5), w - mm(pxmm, 10), h - mm(pxmm, 10));
  return { x, y, w, h, L, o };
}

function stampBox(ctx, pxmm, paper, set, page) {
  const L = 20;
  const o = 5;
  const innerRight = paper.w - o;
  const innerBot = paper.h - o;
  const sw = 185;
  const sh = 55;
  const x0 = mm(pxmm, innerRight - sw);
  const y0 = mm(pxmm, innerBot - sh);
  const X = (mmv) => mm(pxmm, innerRight - sw + mmv);
  const Y = (mmv) => mm(pxmm, innerBot - sh + mmv);

  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.5);
  ctx.strokeRect(x0, y0, mm(pxmm, sw), mm(pxmm, sh));

  const line = (x1, y1, x2, y2, w) => {
    setW(ctx, pxmm, w || 0.25);
    ctx.beginPath();
    ctx.moveTo(X(x1), Y(y1));
    ctx.lineTo(X(x2), Y(y2));
    ctx.stroke();
  };
  line(0, 15, 185, 15, 0.5);
  line(0, 40, 185, 40, 0.5);
  line(7, 0, 7, 15, 0.25);
  line(17, 0, 17, 15, 0.25);
  line(40, 0, 40, 55, 0.5);
  line(65, 40, 65, 55, 0.25);
  line(120, 40, 120, 55, 0.25);
  line(40, 5, 185, 5, 0.25);
  line(40, 10, 70, 10, 0.25);
  line(40, 25, 120, 25, 0.25);

  const fs = mm(pxmm, 2.2);
  const small = mm(pxmm, 1.8);
  gText(ctx, 'Изм.', X(0.4), Y(2.6), small);
  gText(ctx, 'Лист', X(7.2), Y(2.6), small);
  gText(ctx, '№ докум.', X(17.3), Y(2.6), small);
  gText(ctx, 'Подп.', X(0.4), Y(12.4), small);

  const leftRows = ['Разраб.', 'Пров.', 'Т.контр.', 'Н.контр.', 'Утв.'];
  leftRows.forEach((t, i) => {
    const yy = 18 + i * 7.4;
    if (i) line(0, 15 + i * 8, 40, 15 + i * 8, 0.25);
    gText(ctx, t, X(0.5), Y(Math.min(yy, 52)), small, { base: 'middle' });
  });
  line(0, 23, 40, 23, 0.25);
  line(0, 31, 40, 31, 0.25);
  line(0, 39, 40, 39, 0.25);
  line(0, 47, 40, 47, 0.25);

  gText(ctx, set.code || '—', X(112), Y(7.5), mm(pxmm, 3.5), { align: 'center', weight: '700' });
  gText(ctx, set.name || 'Вал', X(112), Y(27.5), mm(pxmm, 4.2), { align: 'center', weight: '700' });
  gText(ctx, set.material || '', X(152), Y(47.5), mm(pxmm, 2.4), { align: 'center' });

  gText(ctx, 'Лит.', X(42), Y(43.2), small);
  gText(ctx, 'Масса', X(67), Y(43.2), small);
  gText(ctx, 'Масштаб', X(122), Y(43.2), small);
  const mass = set.mass > 0 ? smartFmt(Math.round(set.mass * 100) / 100) : '';
  gText(ctx, mass, X(80), Y(51), mm(pxmm, 3), { align: 'center', weight: '700' });
  gText(ctx, fmtScale(set.scale), X(148), Y(51), mm(pxmm, 3.2), { align: 'center', weight: '700' });
  gText(ctx, 'Лист', X(42), Y(51), small);

  const idx = (set.pages || []).findIndex((p) => p.id === page.id);
  const n = (set.pages || []).length;
  gText(ctx, String(idx + 1), X(52), Y(51), mm(pxmm, 2.8), { weight: '700' });
  gText(ctx, 'Листов ' + n, X(168), Y(43.2), small);

  if (page.kind === 'op') {
    gText(ctx, page.subtitle + (page.shop ? ' · ' + page.shop : ''), X(112), Y(12.4), mm(pxmm, 2.4), {
      align: 'center',
    });
  }

  return { x: x0, y: y0, w: mm(pxmm, sw), h: mm(pxmm, sh), left: innerRight - sw, top: innerBot - sh };
}

function wrapNotes(ctx, notes, width, size) {
  const lines = [];
  ctx.font = size + 'px ' + GFONT;
  notes.forEach((note, i) => {
    const prefix = i + 1 + '. ';
    const words = String(note).split(/\s+/);
    let line = prefix;
    for (const w of words) {
      const trial = line + (line === prefix ? '' : ' ') + w;
      if (ctx.measureText(trial.replace(prefix, line === prefix ? prefix : line)).width > width && line !== prefix) {
        lines.push(line);
        line = '   ' + w;
      } else {
        line = line === prefix ? prefix + w : trial;
      }
    }
    if (line.trim()) lines.push(line);
  });
  return lines;
}

function drawNotes(ctx, pxmm, paper, stamp, page) {
  const L = 20;
  const o = 5;
  const x = mm(pxmm, L + 3);
  const right = mm(pxmm, stamp.left - 3);
  const width = Math.max(40, right - x);
  const size = mm(pxmm, 2.5);
  const lines = wrapNotes(ctx, page.notes || [], width, size);
  const bot = mm(pxmm, paper.h - o - 3);
  const maxH = mm(pxmm, 52);
  const lh = size * 1.25;
  let y = bot - Math.min(lines.length, Math.floor(maxH / lh)) * lh;
  const topMin = mm(pxmm, stamp.top + 2) - maxH;
  if (y < topMin) y = topMin;
  gText(ctx, page.kind === 'op' ? 'Содержание операции' : 'Технические требования', x, y - lh * 0.7, mm(pxmm, 2.2), {
    weight: '700',
    base: 'bottom',
  });
  lines.slice(0, 12).forEach((ln, i) => {
    gText(ctx, ln, x, y + i * lh, size, { base: 'top' });
  });
}

function drawCenterline(ctx, pxmm, x1, x2, cy) {
  ctx.save();
  ctx.strokeStyle = GTHIN;
  setW(ctx, pxmm, 0.25);
  dashDot(ctx, pxmm);
  ctx.beginPath();
  ctx.moveTo(x1, cy);
  ctx.lineTo(x2, cy);
  ctx.stroke();
  ctx.restore();
}

function drawOutline(ctx, pxmm, pts, X, Y, cy) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(X(pts[0].z), Y(pts[0].r));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i].z), Y(pts[i].r));
  const last = pts[pts.length - 1];
  ctx.lineTo(X(last.z), Y(-last.r));
  for (let i = pts.length - 2; i >= 0; i--) ctx.lineTo(X(pts[i].z), Y(-pts[i].r));
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.5);
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawHole(ctx, pxmm, part, zSum, X, Y, cy) {
  const hole = part && part.hole;
  if (!hole || !(hole.d > 0)) return;
  const hr = hole.d / 2;
  let zA = 0;
  let zB = zSum;
  if (!hole.through && hole.depth > 0) {
    const depth = Math.min(hole.depth, zSum);
    if (hole.from === 'left') zB = depth;
    else zA = zSum - depth;
  }
  ctx.save();
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.35);
  ctx.setLineDash([3 * pxmm, 1.6 * pxmm]);
  ctx.beginPath();
  ctx.moveTo(X(zA), Y(hr));
  ctx.lineTo(X(zB), Y(hr));
  ctx.moveTo(X(zA), Y(-hr));
  ctx.lineTo(X(zB), Y(-hr));
  ctx.stroke();
  ctx.restore();
}

function drawThreads(ctx, pxmm, part, outline, X, Y) {
  const { lens, rs, z0s } = outline;
  (part.steps || []).forEach((s, i) => {
    if (!s.thread || !(s.thread.d > 0) || !(s.thread.pitch > 0)) return;
    const span = threadSpan(lens[i], s.thread);
    if (!span) return;
    const geom = threadGeom(s.thread);
    const z0 = z0s[i] + span.z0;
    const z1 = z0s[i] + span.z1;
    const rOut = rs[i];
    const depth = Math.max(0.15, Math.min(geom.hRad, rOut * 0.25));
    const p = Math.max(0.4, geom.P);
    ctx.save();
    ctx.strokeStyle = GINK;
    setW(ctx, pxmm, 0.25);
    for (let z = z0; z < z1 - 0.1; z += p) {
      ctx.beginPath();
      ctx.moveTo(X(z), Y(rOut));
      ctx.lineTo(X(Math.min(z1, z + p * 0.45)), Y(rOut - depth));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(X(z), Y(-rOut));
      ctx.lineTo(X(Math.min(z1, z + p * 0.45)), Y(-(rOut - depth)));
      ctx.stroke();
    }
    ctx.restore();
  });
}

function drawCenters(ctx, pxmm, part, zSum, rEndL, rEndR, X, Y, cy) {
  if (!(part.settings && part.settings.backCenter)) return;
  const mark = (z, r, dir) => {
    const deep = Math.min(2.5, r * 0.35);
    const rad = deep * Math.tan(Math.PI / 6);
    ctx.beginPath();
    ctx.moveTo(X(z), Y(rad));
    ctx.lineTo(X(z + dir * deep), cy);
    ctx.lineTo(X(z), Y(-rad));
    ctx.stroke();
  };
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.35);
  mark(0, rEndL || 4, 1);
  mark(zSum, rEndR || 4, -1);
}

function drawEndView(ctx, pxmm, part, outline, cx, cy, k) {
  const rMax = outline.rMax;
  const R = rMax * k;
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.5);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  const hole = part.hole;
  if (hole && hole.d > 0) {
    setW(ctx, pxmm, 0.35);
    ctx.beginPath();
    ctx.arc(cx, cy, (hole.d / 2) * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  ctx.strokeStyle = GTHIN;
  setW(ctx, pxmm, 0.25);
  dashDot(ctx, pxmm);
  const pad = mm(pxmm, 4);
  ctx.beginPath();
  ctx.moveTo(cx - R - pad, cy);
  ctx.lineTo(cx + R + pad, cy);
  ctx.moveTo(cx, cy - R - pad);
  ctx.lineTo(cx, cy + R + pad);
  ctx.stroke();
  ctx.restore();
}

function hDim(ctx, pxmm, x1, x2, y, d, size) {
  const m = measureDim(ctx, d, size);
  const xL = Math.min(x1, x2);
  const xR = Math.max(x1, x2);
  const mid = (xL + xR) / 2;
  const span = xR - xL;
  ctx.strokeStyle = GINK;
  ctx.fillStyle = GINK;
  setW(ctx, pxmm, 0.25);
  const gap = span > m.w + mm(pxmm, 4);
  ctx.beginPath();
  if (gap) {
    ctx.moveTo(xL, y);
    ctx.lineTo(mid - m.w / 2 - 2, y);
    ctx.moveTo(mid + m.w / 2 + 2, y);
    ctx.lineTo(xR, y);
  } else {
    ctx.moveTo(xL, y);
    ctx.lineTo(xR, y);
  }
  ctx.stroke();
  if (span >= mm(pxmm, 2)) {
    gArrow(ctx, xL, y, 1, pxmm);
    gArrow(ctx, xR, y, -1, pxmm);
  }
  let tx = mid - m.w / 2;
  let ty = y;
  if (!gap) {
    tx = xR + mm(pxmm, 1.2);
    if (tx + m.w > xR + mm(pxmm, 40)) {
      tx = xL - m.w - mm(pxmm, 1.2);
      if (tx < xL - mm(pxmm, 50)) {
        tx = mid - m.w / 2;
        ty = y - mm(pxmm, 3.2);
      }
    }
  }
  paintDimText(ctx, tx, ty, d, m);
}

function ext(ctx, pxmm, x, y1, y2) {
  ctx.strokeStyle = GINK;
  setW(ctx, pxmm, 0.25);
  ctx.beginPath();
  ctx.moveTo(x, y1);
  ctx.lineTo(x, y2);
  ctx.stroke();
}

function drawDims(ctx, pxmm, page, outline, X, Y, cy, k, view) {
  const dims = page.dims || [];
  const size = mm(pxmm, 3.5);
  const { rMax, zSum, rs } = outline;
  const top = Y(rMax) - mm(pxmm, 6);
  const bot = Y(-rMax) + mm(pxmm, 8);
  const lens = dims.filter((d) => d.type === 'len');
  const overall = dims.filter((d) => d.type === 'overall');
  const diams = dims.filter((d) => d.type === 'diam');
  const used = [];
  lens.forEach((d) => {
    const m = measureDim(ctx, d, size);
    const mid = (X(d.z0) + X(d.z1)) / 2;
    let lane = 0;
    let guard = 0;
    while (used.some((u) => u.lane === lane && !(mid + m.w / 2 < u.x0 || mid - m.w / 2 > u.x1)) && guard < 4) {
      lane++;
      guard++;
    }
    used.push({ lane, x0: mid - m.w / 2 - 4, x1: mid + m.w / 2 + 4 });
    const y = top - lane * mm(pxmm, 7);
    ext(ctx, pxmm, X(d.z0), Y(d.r) - 2, y + 3);
    ext(ctx, pxmm, X(d.z1), Y(d.r) - 2, y + 3);
    hDim(ctx, pxmm, X(d.z0), X(d.z1), y, d, size);
  });
  const topLane = used.reduce((m, u) => Math.max(m, u.lane), -1) + 1;
  overall.forEach((d) => {
    const y = top - topLane * mm(pxmm, 7);
    ext(ctx, pxmm, X(d.z0), Y(rMax) - 2, y + 3);
    ext(ctx, pxmm, X(d.z1), Y(rMax) - 2, y + 3);
    hDim(ctx, pxmm, X(d.z0), X(d.z1), y, d, size);
  });

  const placed = [];
  diams.forEach((d) => {
    const m = measureDim(ctx, d, size);
    const x0 = X(d.z0);
    const x1 = X(d.z1);
    const mid = (x0 + x1) / 2;
    let left = mid - m.w / 2;
    let y = bot;
    let guard = 0;
    while (placed.some((p) => Math.abs(p.y - y) < size && !(left + m.w + 2 < p.x0 || left > p.x1 + 2)) && guard < 3) {
      y += size * 0.95;
      guard++;
    }
    ctx.strokeStyle = GINK;
    setW(ctx, pxmm, 0.25);
    ctx.beginPath();
    ctx.moveTo(mid, Y(-d.r) + 2);
    ctx.lineTo(mid, y - size * 0.45);
    ctx.stroke();
    paintDimText(ctx, left, y, d, m);
    placed.push({ y, x0: left, x1: left + m.w });
  });

  dims.forEach((d) => {
    if (d.type !== 'chamfer' && d.type !== 'fillet' && d.type !== 'thread' && d.type !== 'grooveW' && d.type !== 'grooveD' && d.type !== 'hole') return;
    const px = X((d.z0 + d.z1) / 2);
    let py = Y(d.r);
    let tx = px + mm(pxmm, 4);
    let ty = py - mm(pxmm, 4);
    if (d.type === 'grooveD' || d.type === 'hole') {
      ty = Y(-d.r) + mm(pxmm, 6);
      tx = px - mm(pxmm, 2);
    }
    if (d.type === 'grooveW') {
      ty = Y(d.r) - mm(pxmm, 3.5);
      hDim(ctx, pxmm, X(d.z0), X(d.z1), ty, d, mm(pxmm, 2.8));
      return;
    }
    ctx.strokeStyle = GINK;
    setW(ctx, pxmm, 0.25);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const m = measureDim(ctx, d, mm(pxmm, 2.8));
    paintDimText(ctx, tx + 2, ty, d, m);
  });
}

function banner(ctx, pxmm, paper, page) {
  if (page.kind !== 'op') return;
  const x = mm(pxmm, 22);
  const y = mm(pxmm, 8);
  gText(ctx, 'Оп. ' + page.no + '  ' + (page.title || ''), x, y, mm(pxmm, 3.5), { weight: '700', base: 'top' });
}

export function previewFit(zSum, rMax, cssW, showEnd) {
  const w = Math.max(280, Number(cssW) || 320);
  const L = Math.max(zSum, 1);
  const D = Math.max(2 * rMax, 8);
  const padL = 14;
  const padR = showEnd ? Math.max(64, Math.min(130, D * 0.5 + 28)) : 14;
  const padT = 56;
  const padB = 44;
  const innerW = Math.max(80, w - padL - padR);
  const kW = innerW / L;
  const hA4 = Math.round(w * (210 / 297));
  const hMax = Math.round(w * 1.12);
  const hNeed = padT + padB + D * Math.min(kW, 8);
  const h = Math.max(Math.max(220, hA4), Math.min(hMax, Math.round(hNeed)));
  const innerH = Math.max(60, h - padT - padB);
  const k = Math.max(0.5, Math.min(kW, innerH / D));
  const pxmm = Math.max(2.2, Math.min(3.6, k * 0.85));
  return { w, h, k, padL, padR, padT, padB, pxmm };
}

function drawGostPreview(canvas, set, pageIndex, opt) {
  const page = set.pages[pageIndex] || set.pages[0];
  const dpr = opt && opt.dpr ? opt.dpr : typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cssW = Math.max(280, opt && opt.cssW ? opt.cssW : 320);

  if (!page || !page.viewPart || !page.viewPart.steps || !page.viewPart.steps.length) {
    const w = cssW;
    const h = Math.max(220, Math.round(w * (210 / 297)));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (canvas.style) {
      canvas.style.width = w + 'px';
      canvas.style.height = '';
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    gText(ctx, 'Нет ступеней — сначала наберите деталь', 16, h / 2, 14);
    return;
  }

  const outline = outlineUpper(page.viewPart, page.viewSolved);
  const zSum = Math.max(outline.zSum, 1);
  const rMax = Math.max(outline.rMax, 4);
  const showEnd = !!page.showEnd;
  const fit = previewFit(zSum, rMax, cssW, showEnd);
  const { w, h, k, padL, padR, padT, padB, pxmm } = fit;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  if (canvas.style) {
    canvas.style.width = w + 'px';
    canvas.style.height = '';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);

  const ox = padL + Math.max(0, (w - padL - padR - zSum * k) / 2);
  const cy = padT + (h - padT - padB) / 2;
  const X = (z) => ox + z * k;
  const Y = (r) => cy - r * k;

  const head = page.kind === 'op' ? 'Оп. ' + page.no + '  ' + (page.title || '') : set.name || 'Вал';
  gText(ctx, head, 10, 8, 15, { weight: '700', base: 'top' });
  gText(ctx, 'М ' + fmtScale(set.scale) + ' · ' + (set.material || '') + (set.mass > 0 ? ' · ' + smartFmt(Math.round(set.mass * 100) / 100) + ' кг' : ''), 10, 28, 11, {
    color: '#444',
    base: 'top',
  });

  drawCenterline(ctx, pxmm, X(0) - 12, X(zSum) + 12, cy);
  drawOutline(ctx, pxmm, outline.pts, X, Y, cy);
  drawHole(ctx, pxmm, page.viewPart, zSum, X, Y, cy);
  drawThreads(ctx, pxmm, page.viewPart, outline, X, Y);
  const rs = outline.rs;
  drawCenters(ctx, pxmm, page.viewPart, zSum, rs[0], rs[rs.length - 1], X, Y, cy);
  drawDims(ctx, pxmm, page, outline, X, Y, cy, k, { ox, cy });
  if (showEnd) {
    drawEndView(ctx, pxmm, page.viewPart, outline, w - padR / 2, cy, k);
  }
}

export function drawGostPage(canvas, set, pageIndex, opt) {
  if (opt && opt.preview) {
    drawGostPreview(canvas, set, pageIndex, opt);
    return;
  }
  const page = set.pages[pageIndex] || set.pages[0];
  const paper = set.paper;
  const pxmm = opt && opt.pxmm ? opt.pxmm : 6;
  const dpr = opt && opt.dpr ? opt.dpr : typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cssW = opt && opt.cssW ? opt.cssW : paper.w * (opt && opt.cssPxmm ? opt.cssPxmm : pxmm / dpr);
  const cssH = cssW * (paper.h / paper.w);
  const W = Math.round(paper.w * pxmm);
  const H = Math.round(paper.h * pxmm);
  canvas.width = W;
  canvas.height = H;
  if (canvas.style) {
    canvas.style.width = Math.round(cssW) + 'px';
    canvas.style.height = Math.round(cssH) + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);

  if (!page || !page.viewPart || !page.viewPart.steps || !page.viewPart.steps.length) {
    gText(ctx, 'Нет ступеней — сначала наберите деталь', mm(pxmm, 30), mm(pxmm, 80), mm(pxmm, 4));
    frameRect(ctx, pxmm, paper);
    return;
  }

  frameRect(ctx, pxmm, paper);
  const stamp = stampBox(ctx, pxmm, paper, set, page);
  banner(ctx, pxmm, paper, page);
  drawNotes(ctx, pxmm, paper, stamp, page);

  const outline = outlineUpper(page.viewPart, page.viewSolved);
  const k = scaleK(set.scale) * pxmm;
  const showEnd = !!page.showEnd;
  const endPad = showEnd ? outline.rMax * 2 * (k / pxmm) + 18 : 0;
  const viewLeft = 20 + 8;
  const viewRight = paper.w - 5 - 8 - endPad;
  const viewW = (viewRight - viewLeft) * pxmm;
  const viewTop = page.kind === 'op' ? 16 : 10;
  const viewBot = stamp.top - 4;
  const viewH = (viewBot - viewTop) * pxmm;
  const zSum = outline.zSum || 1;
  const partW = zSum * k;
  const partH = outline.rMax * 2 * k;
  const ox = mm(pxmm, viewLeft) + Math.max(0, (viewW - partW) / 2);
  const cy = mm(pxmm, viewTop) + viewH * 0.46;
  const X = (z) => ox + z * k;
  const Y = (r) => cy - r * k;

  drawCenterline(ctx, pxmm, X(0) - mm(pxmm, 6), X(zSum) + mm(pxmm, 6), cy);
  drawOutline(ctx, pxmm, outline.pts, X, Y, cy);
  drawHole(ctx, pxmm, page.viewPart, zSum, X, Y, cy);
  drawThreads(ctx, pxmm, page.viewPart, outline, X, Y);
  const rs = outline.rs;
  drawCenters(ctx, pxmm, page.viewPart, zSum, rs[0], rs[rs.length - 1], X, Y, cy);
  drawDims(ctx, pxmm, page, outline, X, Y, cy, k, { ox, cy });

  if (showEnd) {
    const ecx = mm(pxmm, paper.w - 5 - 8 - (endPad - 8) / 2);
    drawEndView(ctx, pxmm, page.viewPart, outline, ecx, cy, k);
  }

  ctx.fillStyle = '#444';
  ctx.font = mm(pxmm, 2.2) + 'px ' + GFONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('ГОСТ 2.109 · М ' + fmtScale(set.scale) + ' · ' + (paper.format === 'A3' ? 'А3' : 'А4'), mm(pxmm, 22), mm(pxmm, paper.h - 6.2));
}

export function gostFileName(set, page) {
  const base = (set.name || 'val').replace(/\s+/g, '-');
  if (!page || page.kind === 'part') return base + '-chertezh.png';
  return base + '-op-' + (page.no || '005') + '.png';
}
