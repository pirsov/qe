import { fmtDec, fmtDev, smartFmt, grooveSpan } from './model.js';
import { threadSpan, threadLabel, threadGeom } from './threads.js';

const INK = '#1c1e22';
const REST = '#1a4f8a';
const PAPER = '#f3efe4';
const FONT = 'Arial, "Liberation Sans", sans-serif';

function lensOf(part, solved) {
  return part.steps.map((s, i) => {
    const L = solved.steps[i] && solved.steps[i].len;
    if (L != null && L > 0.2) return L;
    return 24;
  });
}

function radiiOf(part) {
  return part.steps.map((s) => (s.d != null && s.d > 0 ? s.d / 2 : 7));
}

function pushFillet(pts, xFace, yHigh, yLow, rad) {
  // Вертикальный уступ сверху вниз и вогнутая четверть окружности в угол.
  const span = Math.abs(yLow - yHigh);
  const room = Math.max(0, span - 1);
  const r = Math.max(0, Math.min(rad, room * 0.85));
  pts.push({ x: xFace, y: yHigh });
  if (r < 1.5) {
    pts.push({ x: xFace, y: yLow });
    return;
  }
  const yArc = yLow - r;
  pts.push({ x: xFace, y: yArc });
  const cx = xFace + r;
  const cy = yArc;
  const steps = 7;
  for (let k = 1; k <= steps; k++) {
    const a = Math.PI - (k / steps) * (Math.PI / 2);
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
}

function chamferLegs(ch, maxAxial, maxRadial) {
  if (!ch || !(ch.c > 0)) return null;
  let ang = ch.ang == null ? 45 : Number(ch.ang);
  if (!Number.isFinite(ang) || ang <= 1 || ang >= 89) ang = 45;
  const radial = Math.min(maxRadial, ch.c * Math.tan((ang * Math.PI) / 180));
  const axial = Math.min(maxAxial, ch.c);
  if (!(axial > 0.05) || !(radial > 0.05)) return null;
  return { axial, radial, ang };
}

function upperPoints(part, lens, rs, X, Y, scaleZ, scaleR) {
  const pts = [];
  const n = part.steps.length;
  const angOf = (c) => ((c.ang == null ? 45 : Number(c.ang)) * Math.PI) / 180;
  const r0 = rs[0];
  const cL = part.chamferLeft;
  if (cL && cL.c > 0) {
    const radial = Math.min(r0 - 0.15, cL.c * Math.tan(angOf(cL)));
    const axial = Math.min(cL.c, lens[0] * 0.45);
    pts.push({ x: X(0), y: Y(Math.max(0.15, r0 - Math.max(0, radial))) });
    pts.push({ x: X(axial), y: Y(r0) });
  } else {
    pts.push({ x: X(0), y: Y(r0) });
  }
  let z = 0;
  for (let i = 0; i < n; i++) {
    const zNext = z + lens[i];
    const r = rs[i];
    const g = part.steps[i].groove;
    if (g && g.d > 0 && g.width > 0 && g.d < r * 2 - 0.1) {
      const span = grooveSpan(lens[i], g);
      if (span) {
        const rG = g.d / 2;
        const z0 = z + span.z0;
        const z1 = z + span.z1;
        const chL = chamferLegs(g.chamferLeft, span.w * 0.4, Math.max(0.05, r - rG - 0.05));
        const chR = chamferLegs(g.chamferRight, span.w * 0.4, Math.max(0.05, r - rG - 0.05));
        pts.push({ x: X(z0), y: Y(r) });
        if (chL) pts.push({ x: X(z0 + chL.axial), y: Y(r - chL.radial) });
        pts.push({ x: X(z0 + (chL ? chL.axial : 0)), y: Y(rG) });
        pts.push({ x: X(z1 - (chR ? chR.axial : 0)), y: Y(rG) });
        if (chR) pts.push({ x: X(z1 - chR.axial), y: Y(r - chR.radial) });
        pts.push({ x: X(z1), y: Y(r) });
      }
    }
    if (i < n - 1) {
      const r2 = rs[i + 1];
      const drop = Math.abs(r - r2);
      const ch = chamferLegs(part.steps[i].chamfer, Math.min(lens[i], lens[i + 1]) * 0.45, Math.max(0.05, drop - 0.15));
      if (ch && drop >= 0.02) {
        const faceX = X(zNext);
        const y1 = Y(r);
        const y2 = Y(r2);
        const room = Math.abs(y2 - y1);
        const axMax = Math.min(lens[i], lens[i + 1]) * 0.4 * scaleZ;
        const axPx = Math.min(axMax, Math.max(ch.axial * scaleZ, Math.min(10, axMax)));
        const radPx = Math.min(room * 0.88, Math.max(ch.radial * scaleR, Math.min(10, room * 0.88)));
        if (r > r2) {
          pts.push({ x: faceX - axPx, y: y1 });
          pts.push({ x: faceX, y: y1 + radPx });
          if (y1 + radPx < y2 - 0.6) pts.push({ x: faceX, y: y2 });
        } else {
          pts.push({ x: faceX, y: y1 });
          pts.push({ x: faceX, y: y1 - radPx });
          pts.push({ x: faceX + axPx, y: y2 });
        }
      } else {
      const f = part.steps[i].fillet > 0 ? part.steps[i].fillet : 0;
      const vis = f > 0 ? Math.max(5, Math.min(f * Math.min(scaleZ, scaleR) * 4, 14)) : 0;
      if (Math.abs(r2 - r) < 0.02 || vis < 1.5) {
        pts.push({ x: X(zNext), y: Y(r) });
        if (Math.abs(r2 - r) >= 0.02) pts.push({ x: X(zNext), y: Y(r2) });
      } else if (Y(r2) > Y(r)) {
        pushFillet(pts, X(zNext), Y(r), Y(r2), vis);
      } else {
        // Диаметр растёт вправо: галтель в нижнем углу уступа.
        const yHigh = Y(r2);
        const yLow = Y(r);
        const span = Math.abs(yLow - yHigh);
        const rad = Math.max(0, Math.min(vis, span * 0.85));
        if (rad < 1.5) {
          pts.push({ x: X(zNext), y: yLow });
          pts.push({ x: X(zNext), y: yHigh });
        } else {
          const xArc = X(zNext);
          pts.push({ x: xArc - rad, y: yLow });
          const cx = xArc - rad;
          const cy = yLow - rad;
          const steps = 7;
          for (let k = 1; k <= steps; k++) {
            const a = Math.PI / 2 - (k / steps) * (Math.PI / 2);
            pts.push({ x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) });
          }
          pts.push({ x: xArc, y: yHigh });
        }
      }
      }
    } else {
      const cR = part.chamferRight;
      if (cR && cR.c > 0) {
        const radial = Math.min(r - 0.15, cR.c * Math.tan(angOf(cR)));
        const axial = Math.min(cR.c, lens[i] * 0.45);
        pts.push({ x: X(zNext - axial), y: Y(r) });
        pts.push({ x: X(zNext), y: Y(Math.max(0.15, r - Math.max(0, radial))) });
      } else pts.push({ x: X(zNext), y: Y(r) });
    }
    z = zNext;
  }
  return pts;
}

function blockMetrics(ctx, o) {
  const px = o.px || 13;
  ctx.font = '600 ' + px + 'px ' + FONT;
  let w = ctx.measureText(o.text).width;
  const devPx = Math.max(9, Math.round(px * 0.62));
  const showEs = o.es != null && Math.abs(o.es) >= 0.0005;
  const showEi = o.ei != null && Math.abs(o.ei) >= 0.0005;
  let dw = 0;
  ctx.font = '600 ' + devPx + 'px ' + FONT;
  if (showEs) dw = Math.max(dw, ctx.measureText(fmtDev(o.es, o.dec)).width);
  if (showEi) dw = Math.max(dw, ctx.measureText(fmtDev(o.ei, o.dec)).width);
  if (dw) w += dw + 2;
  let starW = 0;
  if (o.ref) {
    ctx.font = '700 ' + (px - 1) + 'px ' + FONT;
    starW = ctx.measureText('*').width + 1;
    w += starW;
  }
  if (o.tech) {
    ctx.font = '500 ' + devPx + 'px ' + FONT;
    w += ctx.measureText('(техн.)').width + 4;
  }
  return { w, px, devPx, showEs, showEi, dw };
}

function paintBlock(ctx, left, y, o, m) {
  ctx.fillStyle = o.color || INK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 ' + m.px + 'px ' + FONT;
  ctx.fillText(o.text, left, y);
  let x = left + ctx.measureText(o.text).width + 1;
  if (m.showEs || m.showEi) {
    ctx.font = '600 ' + m.devPx + 'px ' + FONT;
    if (m.showEs) ctx.fillText(fmtDev(o.es, o.dec), x, y - m.devPx * 0.58);
    if (m.showEi) ctx.fillText(fmtDev(o.ei, o.dec), x, y + m.devPx * 0.58);
    x += m.dw + 1;
  }
  if (o.ref) {
    ctx.font = '700 ' + (m.px - 1) + 'px ' + FONT;
    ctx.fillText('*', x, y - m.px * 0.28);
    x += ctx.measureText('*').width + 1;
  }
  if (o.tech) {
    ctx.font = '500 ' + m.devPx + 'px ' + FONT;
    ctx.fillText('(техн.)', x + 2, y);
  }
}

function arrow(ctx, x, y, dir) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dir * 8, y - 2.5);
  ctx.lineTo(x + dir * 8, y + 2.5);
  ctx.closePath();
  ctx.fill();
}

function drawTailstock(ctx, xFace, cy, outward, endRpx) {
  const into = -outward;
  const holeLen = Math.min(13, Math.max(7, endRpx * 0.5));
  const holeR = Math.min(holeLen * Math.tan(Math.PI / 6), Math.max(3.5, endRpx * 0.62));
  const tipX = xFace + into * holeLen * 0.72;
  const baseX = xFace + outward * 15;
  const coneR = Math.abs(baseX - tipX) * Math.tan(Math.PI / 6);
  ctx.beginPath();
  ctx.moveTo(tipX, cy);
  ctx.lineTo(baseX, cy - coneR);
  ctx.lineTo(baseX, cy + coneR);
  ctx.closePath();
  ctx.fillStyle = '#d9d3c4';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(xFace, cy - holeR);
  ctx.lineTo(tipX, cy);
  ctx.lineTo(xFace, cy + holeR);
  ctx.stroke();

  const bodyLen = 13;
  const bodyR = Math.max(4.5, coneR * 0.55);
  const endX = baseX + outward * bodyLen;
  const x0 = Math.min(baseX, endX);
  ctx.fillStyle = '#c9c3b4';
  ctx.fillRect(x0, cy - bodyR, bodyLen, bodyR * 2);
  ctx.strokeRect(x0, cy - bodyR, bodyLen, bodyR * 2);

  ctx.fillStyle = '#3e3a34';
  ctx.font = '600 11px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('центр', (xFace + endX) / 2, cy + Math.max(coneR, holeR) + 3);
}

export function drawPart(canvas, part, solved, sel, span) {
  const dpr = window.devicePixelRatio || 1;
  const wrap = canvas.parentElement;
  const w = Math.max(280, wrap.clientWidth || 320);
  const h = Math.max(150, wrap.clientHeight || 200);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  const hits = [];

  if (!part.steps.length) {
    ctx.fillStyle = '#6a645b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 15px ' + FONT;
    ctx.fillText('Добавьте ступень', w / 2, h / 2 - 16);
    ctx.font = '12px ' + FONT;
    ctx.fillText('Диаметр — как на чертеже.', w / 2, h / 2 + 6);
    ctx.fillText('Длину, которой нет, отметьте «остаток».', w / 2, h / 2 + 24);
    return hits;
  }

  const lens = lensOf(part, solved);
  const rs = radiiOf(part);
  const n = part.steps.length;
  const zSum = lens.reduce((a, b) => a + b, 0);
  const rMax = Math.max(...rs, 4);
  const foot = 18;
  const spanOn = span && span.i0 != null && span.i1 != null;
  const topRoom = spanOn ? 92 : 72;
  const botRoom = 58;
  const chuckRight = part.settings && part.settings.chuck === 'right';
  const centerOn = !!(part.settings && part.settings.backCenter);
  const chuckPad = 28;
  const freePad = centerOn ? 48 : 16;
  const leftPad = chuckRight ? freePad : chuckPad;
  const rightPad = chuckRight ? chuckPad : freePad;
  const scaleZ = (w - leftPad - rightPad) / Math.max(zSum, 1);
  const scaleRfit = (h - topRoom - botRoom) / (2 * rMax);
  const scaleR = Math.min(scaleRfit, scaleZ * 2.2);
  const ox = leftPad;
  const cy = topRoom + (h - topRoom - botRoom) / 2;
  const X = (z) => ox + z * scaleZ;
  const Y = (r) => cy - r * scaleR;

  const z0s = [];
  let acc = 0;
  for (const L of lens) {
    z0s.push(acc);
    acc += L;
  }

  const spanI0 = spanOn ? Math.min(span.i0, span.i1) : null;
  const spanI1 = spanOn ? Math.max(span.i0, span.i1) : null;
  if (spanI0 != null && part.steps[spanI0] && part.steps[spanI1]) {
    ctx.fillStyle = 'rgba(26, 79, 138, 0.2)';
    ctx.fillRect(
      X(z0s[spanI0]),
      2,
      Math.max(3, X(z0s[spanI1] + lens[spanI1]) - X(z0s[spanI0])),
      h - foot
    );
  }
  const hi = sel && (sel.kind === 'step' || sel.kind === 'groove' || sel.kind === 'gchamfer' || sel.kind === 'turn' || sel.kind === 'thread')
    ? sel.index
    : sel && sel.kind === 'hole' && part.hole && part.hole.step != null
      ? part.hole.step
      : null;
  if (!spanOn && hi != null && part.steps[hi]) {
    const i = hi;
    ctx.fillStyle = 'rgba(255, 159, 10, 0.16)';
    ctx.fillRect(X(z0s[i]), 2, Math.max(3, X(z0s[i] + lens[i]) - X(z0s[i])), h - foot);
  }

  const upper = upperPoints(part, lens, rs, X, Y, scaleZ, scaleR);
  if (upper.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(upper[0].x, upper[0].y);
    for (let i = 1; i < upper.length; i++) ctx.lineTo(upper[i].x, upper[i].y);
    const last = upper[upper.length - 1];
    ctx.lineTo(last.x, 2 * cy - last.y);
    for (let i = upper.length - 2; i >= 0; i--) ctx.lineTo(upper[i].x, 2 * cy - upper[i].y);
    ctx.closePath();
    ctx.fillStyle = '#e3dccb';
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  if (sel && sel.kind === 'turn' && part.steps[sel.index] && sel.turn) {
    const i = sel.index;
    const t = sel.turn;
    const parentL = lens[i];
    let cutL = t.len > 0 ? t.len : Math.min(parentL * 0.38, Math.max(6, parentL * 0.28));
    if (!(cutL > 0.2) || cutL > parentL - 0.2) cutL = Math.max(0.8, parentL * 0.35);
    const rCut = t.d > 0 ? t.d / 2 : Math.max(0.6, rs[i] * 0.62);
    const z0 = t.from === 'left' ? z0s[i] : z0s[i] + parentL - cutL;
    const z1 = z0 + cutL;
    const x0 = X(z0);
    const x1 = X(z1);
    ctx.fillStyle = PAPER;
    ctx.fillRect(x0, Y(rs[i]) - 1.2, Math.max(2, x1 - x0), (rs[i] - rCut) * scaleR + 1.2);
    ctx.fillRect(x0, Y(-rCut), Math.max(2, x1 - x0), (rs[i] - rCut) * scaleR + 1.2);
    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = REST;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, Y(rCut));
    ctx.lineTo(x1, Y(rCut));
    ctx.moveTo(x0, Y(-rCut));
    ctx.lineTo(x1, Y(-rCut));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = REST;
    ctx.font = '600 12px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let label = t.d > 0 ? 'Ø' + fmtDec(t.d, t.dDec == null ? 1 : t.dDec) : 'проточить';
    if (t.d > 0 && t.tol && (t.tol.es || t.tol.ei)) {
      label += ' ' + fmtDev(t.tol.es, t.tol.dec) + '/' + fmtDev(t.tol.ei, t.tol.dec);
    }
    ctx.fillText(label, (x0 + x1) / 2, cy);
  }

  for (let i = 0; i < n; i++) {
    if (solved.steps[i].len != null) continue;
    const zm = z0s[i] + lens[i] / 2;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(X(zm - 1.6), Y(rs[i]));
    ctx.lineTo(X(zm - 0.5), Y(rs[i] * 0.35));
    ctx.lineTo(X(zm + 0.7), Y(-rs[i] * 0.35));
    ctx.lineTo(X(zm + 1.6), Y(-rs[i]));
    ctx.stroke();
  }

  if (part.hole && part.hole.d > 0) {
    const hr = part.hole.d / 2;
    let zA = 0;
    let zB = zSum;
    if (!part.hole.through && part.hole.depth > 0) {
      const depth = Math.min(part.hole.depth, zSum);
      if (part.hole.from === 'left') zB = depth;
      else zA = zSum - depth;
    }
    ctx.save();
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = '#4d6274';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(X(zA), Y(hr));
    ctx.lineTo(X(zB), Y(hr));
    ctx.moveTo(X(zA), Y(-hr));
    ctx.lineTo(X(zB), Y(-hr));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#4d6274';
    ctx.font = '600 12px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const hx = (X(zA) + X(zB)) / 2;
    ctx.fillText('Ø' + fmtDec(part.hole.d, part.hole.dDec == null ? 1 : part.hole.dDec), hx, cy);
    hits.push({ kind: 'hole', index: part.hole.step || 0, field: 'd', x: X(zA), y: Y(hr) - 8, w: Math.max(24, X(zB) - X(zA)), h: hr * scaleR * 2 + 16 });
  }

  ctx.save();
  ctx.strokeStyle = '#6d675e';
  ctx.lineWidth = 1;
  ctx.setLineDash([12, 3, 2, 3]);
  ctx.beginPath();
  ctx.moveTo(centerOn && chuckRight ? X(0) - 34 : X(0) - 10, cy);
  ctx.lineTo(centerOn && !chuckRight ? X(zSum) + 34 : X(zSum) + 10, cy);
  ctx.stroke();
  ctx.restore();

  const cx = chuckRight ? X(zSum) : X(0);
  const dir = chuckRight ? 1 : -1;
  const rEnd = chuckRight ? rs[n - 1] : rs[0];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  const ticks = Math.max(3, Math.round((rEnd * scaleR * 2) / 8));
  for (let t = 0; t < ticks; t++) {
    const y = Y(rEnd) + 4 + t * ((rEnd * scaleR * 2 - 4) / Math.max(1, ticks - 1));
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx + dir * 9, y - 6);
    ctx.stroke();
  }
  ctx.fillStyle = '#6a645b';
  ctx.font = '11px ' + FONT;
  ctx.textAlign = chuckRight ? 'right' : 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('патрон', cx + dir * 12, h - foot + 2);

  function ext(z, r, yDim) {
    ctx.beginPath();
    ctx.moveTo(X(z), Y(r) - 3);
    ctx.lineTo(X(z), yDim - 4);
    ctx.stroke();
  }

  function drawDim(x1, x2, y, o, hit) {
    const m = blockMetrics(ctx, o);
    ctx.strokeStyle = o.color || INK;
    ctx.fillStyle = o.color || INK;
    ctx.lineWidth = o.hot ? 1.6 : 1;
    const xL = Math.min(x1, x2);
    const xR = Math.max(x1, x2);
    const mid = (xL + xR) / 2;
    const span = xR - xL;
    const gap = span > m.w + 18;
    ctx.beginPath();
    if (gap) {
      ctx.moveTo(xL, y);
      ctx.lineTo(mid - m.w / 2 - 3, y);
      ctx.moveTo(mid + m.w / 2 + 3, y);
      ctx.lineTo(xR, y);
    } else {
      ctx.moveTo(xL, y);
      ctx.lineTo(xR, y);
    }
    ctx.stroke();
    if (span >= 6) {
      arrow(ctx, xL, y, 1);
      arrow(ctx, xR, y, -1);
    }
    let textX = mid - m.w / 2;
    let textY = y;
    if (!gap) {
      const right = xR + 5;
      const left = xL - m.w - 5;
      if (right + m.w <= w - 3) textX = right;
      else if (left >= 3) textX = left;
      else {
        textX = Math.max(3, Math.min(mid - m.w / 2, w - 3 - m.w));
        textY = y + 11;
      }
    }
    paintBlock(ctx, textX, textY, o, m);
    hits.push({ ...hit, x: textX - 4, y: textY - 14, w: m.w + 8, h: 28 });
  }

  const partTop = cy - rMax * scaleR;
  const laneY = (lane) => partTop - 16 - lane * 24;

  const lengthBlocks = part.steps.map((s, i) => {
    const st = solved.steps[i];
    const hot = sel && sel.kind === 'step' && sel.index === i && String(sel.field || '').startsWith('len');
    if (st.lenSource === 'rest' && st.len != null) {
      return {
        text: smartFmt(st.len),
        es: st.lenTol ? st.lenTol.es : 0,
        ei: st.lenTol ? st.lenTol.ei : 0,
        dec: st.lenTol ? st.lenTol.dec : 1,
        ref: true,
        tech: false,
        color: REST,
        px: 13,
        hot,
      };
    }
    if (st.lenSource === 'draw') {
      const computed = !!s.lenComputed;
      return {
        text: computed ? smartFmt(st.len) : fmtDec(s.len, s.lenDec),
        es: computed ? null : s.lenTol ? s.lenTol.es : null,
        ei: computed ? null : s.lenTol ? s.lenTol.ei : null,
        dec: s.lenTol ? s.lenTol.dec : 1,
        ref: computed,
        tech: !computed && !!s.lenTech,
        color: computed ? REST : INK,
        px: 13,
        hot,
      };
    }
    return {
      text: s.lenMode === 'rest' ? 'остаток' : '?',
      es: null,
      ei: null,
      ref: s.lenMode === 'rest',
      tech: false,
      color: s.lenMode === 'rest' ? REST : '#6a645b',
      px: 12,
      hot,
    };
  });

  const used = [];
  lengthBlocks.forEach((block, i) => {
    const m = blockMetrics(ctx, block);
    const mid = X(z0s[i] + lens[i] / 2);
    let lane = 0;
    let guard = 0;
    while (
      used.some((u) => u.lane === lane && !(mid + m.w / 2 < u.x0 || mid - m.w / 2 > u.x1)) &&
      guard < 4
    ) {
      lane++;
      guard++;
    }
    used.push({ lane, x0: mid - m.w / 2 - 4, x1: mid + m.w / 2 + 4 });
    const y = laneY(lane);
    const rL = i === 0 ? rs[0] : Math.max(rs[i - 1], rs[i]);
    const rR = i === n - 1 ? rs[n - 1] : Math.max(rs[i], rs[i + 1]);
    ctx.strokeStyle = block.color;
    ext(z0s[i], rL, y);
    ext(z0s[i] + lens[i], rR, y);
    drawDim(X(z0s[i]), X(z0s[i] + lens[i]), y, block, { kind: 'step', index: i, field: 'len' });
  });

  if (solved.overall && solved.overall.len != null) {
    const ov = part.overall;
    const computed = solved.overall.source === 'sum';
    const block = {
      text: computed ? smartFmt(solved.overall.len) : fmtDec(ov.len, ov.lenDec),
      es: (computed ? solved.overall.tol : ov.tol) ? (computed ? solved.overall.tol.es : ov.tol.es) : null,
      ei: (computed ? solved.overall.tol : ov.tol) ? (computed ? solved.overall.tol.ei : ov.tol.ei) : null,
      dec: (computed ? solved.overall.tol : ov.tol) ? (computed ? solved.overall.tol.dec : ov.tol.dec) : 1,
      ref: computed || !!(ov && ov.ref),
      tech: !!(ov && ov.tech) && !computed,
      color: computed ? REST : INK,
      px: 13,
      hot: sel && sel.kind === 'overall',
    };
    if (!block.es && block.es !== 0) block.es = null;
    const topLane = used.reduce((m, u) => Math.max(m, u.lane), -1) + 1;
    const y = laneY(topLane);
    ctx.strokeStyle = block.color;
    ext(0, rs[0], y);
    ext(zSum, rs[n - 1], y);
    drawDim(X(0), X(zSum), y, block, { kind: 'overall', field: 'len' });
  }

  if (spanI0 != null && spanI1 != null && (spanI0 !== 0 || spanI1 !== n - 1 || !solved.overall || solved.overall.len == null)) {
    let L = 0;
    let ok = true;
    for (let i = spanI0; i <= spanI1; i++) {
      if (solved.steps[i] && solved.steps[i].len != null) L += solved.steps[i].len;
      else ok = false;
    }
    if (ok && L > 0.05) {
      const block = {
        text: smartFmt(L),
        es: null,
        ei: null,
        ref: true,
        tech: false,
        color: REST,
        px: 13,
        hot: true,
      };
      const m = blockMetrics(ctx, block);
      const zL = z0s[spanI0];
      const zR = z0s[spanI1] + lens[spanI1];
      const mid = (X(zL) + X(zR)) / 2;
      const topLane = used.reduce((mm, u) => Math.max(mm, u.lane), -1) + 1;
      used.push({ lane: topLane, x0: mid - m.w / 2 - 4, x1: mid + m.w / 2 + 4 });
      const y = laneY(topLane);
      const rL = spanI0 === 0 ? rs[0] : Math.max(rs[spanI0 - 1], rs[spanI0]);
      const rR = spanI1 === n - 1 ? rs[n - 1] : Math.max(rs[spanI1], rs[spanI1 + 1]);
      ctx.strokeStyle = REST;
      ext(zL, rL, y);
      ext(zR, rR, y);
      drawDim(X(zL), X(zR), y, block, { kind: 'span', index: spanI0, field: 'len' });
    }
  }

  const diamPlaced = [];
  const diamBase = Y(-rMax) + 16;
  part.steps.forEach((s, i) => {
    const block = {
      text: 'Ø' + (s.d == null ? '?' : fmtDec(s.d, s.dDec == null ? 1 : s.dDec)),
      es: s.tol ? s.tol.es : null,
      ei: s.tol ? s.tol.ei : null,
      dec: s.tol && s.tol.dec != null ? s.tol.dec : 3,
      ref: !!s.ref,
      tech: !!s.tech,
      color: INK,
      px: 13,
      hot: sel && sel.kind === 'step' && sel.index === i && (sel.field === 'd' || sel.field === 'es' || sel.field === 'ei'),
    };
    const m = blockMetrics(ctx, block);
    const x0 = X(z0s[i]);
    const x1 = X(z0s[i] + lens[i]);
    const mid = (x0 + x1) / 2;
    let left = mid - m.w / 2;
    if (left < 3) left = 3;
    if (left + m.w > w - 3) left = Math.max(3, w - 3 - m.w);
    let y = diamBase;
    let guard = 0;
    while (
      diamPlaced.some((p) => Math.abs(p.y - y) < 15 && !(left + m.w + 2 < p.x0 || left > p.x1 + 2)) &&
      guard < 3
    ) {
      y += 13;
      guard++;
    }
    if (y > h - 14) y = h - 14;
    const labelMid = left + m.w / 2;
    const stepBot = Y(-rs[i]);
    if (Math.abs(labelMid - mid) > 6 || y - stepBot > 20) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mid, stepBot + 2);
      ctx.lineTo(labelMid, y - 8);
      ctx.stroke();
    }
    paintBlock(ctx, left, y, block, m);
    diamPlaced.push({ y, x0: left, x1: left + m.w });
    hits.push({ kind: 'step', index: i, field: 'd', x: left - 4, y: y - 12, w: m.w + 8, h: 24 });
    hits.push({
      kind: 'step',
      index: i,
      field: 'd',
      x: x0,
      y: Y(rs[i]),
      w: Math.max(8, x1 - x0),
      h: rs[i] * scaleR * 2,
    });
  });

  for (let i = 0; i < n - 1; i++) {
    const ch = part.steps[i].chamfer;
    const f = part.steps[i].fillet;
    const z = z0s[i] + lens[i];
    const rSmall = Math.min(rs[i], rs[i + 1]);
    const px = X(z);
    const py = Y(rSmall);
    let yLabel = (Y(rs[i]) + Y(rs[i + 1])) / 2;
    const labels = [];
    if (ch && ch.c > 0) {
      const ang = ch.ang == null ? 45 : ch.ang;
      labels.push({
        text: fmtDec(ch.c, ch.cDec == null ? 0 : ch.cDec) + '×' + fmtDec(ang, ch.angDec == null ? 0 : ch.angDec) + '°',
        kind: 'chamfer',
        field: 'c',
      });
    }
    if (f > 0) {
      labels.push({
        text: 'R' + fmtDec(f, part.steps[i].filletDec == null ? 1 : part.steps[i].filletDec),
        kind: 'step',
        field: 'fillet',
      });
    }
    if (labels.length > 1) yLabel -= 8;
    labels.forEach((lab, k) => {
      const ly = yLabel + k * 14;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + 10, ly);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = '600 12px ' + FONT;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tx = Math.min(w - 8, px + 12);
      ctx.fillText(lab.text, tx, ly);
      hits.push({
        kind: lab.kind,
        index: i,
        field: lab.field,
        side: 'right',
        x: tx - 4,
        y: ly - 10,
        w: 72,
        h: 20,
      });
    });
  }

  for (let i = 0; i < n; i++) {
    const g = part.steps[i].groove;
    if (!g || !(g.width > 0)) continue;
    const span = grooveSpan(lens[i], g);
    if (!span) continue;
    const z0 = z0s[i] + span.z0;
    const z1 = z0s[i] + span.z1;
    const rG = g.d > 0 ? g.d / 2 : rs[i] * 0.7;
    const mid = (X(z0) + X(z1)) / 2;
    ctx.fillStyle = INK;
    ctx.font = '600 11px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const wText = fmtDec(g.width, g.widthDec || 0);
    ctx.fillText(wText, mid, Y(rs[i]) - 6);
    hits.push({ kind: 'groove', index: i, field: 'width', x: X(z0), y: Y(rs[i]) - 22, w: Math.max(20, X(z1) - X(z0)), h: 20 });
    if (g.d > 0) {
      ctx.textBaseline = 'middle';
      ctx.fillText('Ø' + fmtDec(g.d, g.dDec == null ? 1 : g.dDec), mid, Y(-rG) + 12);
      hits.push({ kind: 'groove', index: i, field: 'd', x: mid - 28, y: Y(-rG), w: 56, h: 22 });
    }
    hits.push({ kind: 'groove', index: i, field: 'd', x: X(z0), y: Y(rs[i]), w: Math.max(10, X(z1) - X(z0)), h: Math.max(8, (rs[i] - rG) * scaleR) });
    for (const side of ['left', 'right']) {
      const ch = side === 'left' ? g.chamferLeft : g.chamferRight;
      if (!ch || !(ch.c > 0)) continue;
      const zx = side === 'left' ? z0 : z1;
      const ang = ch.ang == null ? 45 : ch.ang;
      const cText = fmtDec(ch.c, ch.cDec == null ? 0 : ch.cDec) + '×' + fmtDec(ang, ch.angDec == null ? 0 : ch.angDec) + '°';
      ctx.textAlign = side === 'left' ? 'right' : 'left';
      ctx.fillText(cText, X(zx) + (side === 'left' ? -4 : 4), Y((rs[i] + rG) / 2));
      hits.push({
        kind: 'gchamfer',
        index: i,
        field: 'c',
        side,
        x: X(zx) + (side === 'left' ? -70 : 0),
        y: Y((rs[i] + rG) / 2) - 10,
        w: 70,
        h: 20,
      });
    }
  }

  for (let i = 0; i < n; i++) {
    const th = part.steps[i].thread;
    if (!th || !(th.d > 0) || !(th.pitch > 0)) continue;
    const span = threadSpan(lens[i], th);
    if (!span) continue;
    const z0 = z0s[i] + span.z0;
    const z1 = z0s[i] + span.z1;
    const geom = threadGeom(th);
    const ext = th.side !== 'int';
    const rOut = ext ? rs[i] : th.d / 2;
    const rIn = ext ? geom.minor / 2 : Math.max(0.4, geom.tap / 2);
    const depthPx = Math.max(2.5, Math.min(8, (rOut - rIn) * scaleR * 0.85));
    const pPx = Math.max(3.2, geom.P * scaleZ);
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.05;
    for (let x = X(z0) + 1; x < X(z1) - 1; x += pPx) {
      ctx.beginPath();
      ctx.moveTo(x, Y(rOut));
      ctx.lineTo(Math.min(X(z1), x + pPx * 0.42), Y(rOut) - depthPx);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, Y(-rOut));
      ctx.lineTo(Math.min(X(z1), x + pPx * 0.42), Y(-rOut) + depthPx);
      ctx.stroke();
    }
    ctx.restore();
    const mid = (X(z0) + X(z1)) / 2;
    const text = threadLabel(th) + (th.hand === 'lh' ? ' LH' : '') + (ext ? '' : ' вн.');
    ctx.fillStyle = INK;
    ctx.font = '600 11px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(text, mid, Y(rOut) - 5);
    hits.push({
      kind: 'thread',
      index: i,
      field: 'pitch',
      x: X(z0),
      y: Y(rOut) - 22,
      w: Math.max(28, X(z1) - X(z0)),
      h: 24,
    });
    hits.push({
      kind: 'thread',
      index: i,
      field: 'len',
      x: X(z0),
      y: Y(rOut),
      w: Math.max(10, X(z1) - X(z0)),
      h: Math.max(8, depthPx + 4),
    });
  }

  if (centerOn) {
    const xFace = chuckRight ? X(0) : X(zSum);
    const outward = chuckRight ? -1 : 1;
    const endR = chuckRight ? rs[0] : rs[n - 1];
    drawTailstock(ctx, xFace, cy, outward, endR * scaleR);
  }

  const anyRef =
    part.steps.some((s) => s.ref || s.lenComputed) ||
    solved.steps.some((s) => s.lenSource === 'rest') ||
    (solved.overall && solved.overall.source === 'sum');
  if (anyRef) {
    ctx.fillStyle = '#3e3a34';
    ctx.font = '11px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const rest = solved.steps.some((s) => s.lenSource === 'rest');
    ctx.fillText(rest ? '* справочный. Синий размер посчитан — на чертеже его нет.' : '* размер для справок', 8, h - 5);
  }

  for (let f = 0; f <= n; f++) {
    const z = f < n ? z0s[f] : zSum;
    const r = f === 0 ? rs[0] : f === n ? rs[n - 1] : Math.max(rs[f - 1], rs[f]);
    const px = X(z);
    hits.push({
      kind: 'face',
      index: f,
      field: 'span',
      x: px - 14,
      y: Y(r) - 6,
      w: 28,
      h: r * scaleR * 2 + 14,
    });
  }

  return hits;
}
