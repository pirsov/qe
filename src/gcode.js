// Управляющая программа по контуру детали.
// X — диаметр. В профиль попадает середина поля допуска, не край номинала.
// Справочный наибольший диаметр вдоль оси не точится.

import { solve, toUm, fromUm, smartFmt, stepOrder, grooveSpan, resolveCut, raWill } from './model.js';
import { threadGeom, threadSpan, threadLabel } from './threads.js';
import { ensureTech, turningOpNos, analyzeTech, resolveBar } from './route.js';
import { IZH_SMAX, IZH_XMAX } from './izh.js';
import { centerClearMm } from './shop.js';

function g(n) {
  if (!Number.isFinite(Number(n))) return '0.000';
  return (Math.round(Number(n) * 1000) / 1000).toFixed(3);
}

function rpm(vc, d) {
  if (!d || d <= 0) return null;
  return Math.round((1000 * vc) / (Math.PI * d));
}

const CHUCK_GAP = 0.5;

function chuckGap(part, solved) {
  const hold = solved && solved.overall && solved.overall.hold;
  if (!(hold > 0)) return CHUCK_GAP;
  const bar = resolveBar(part);
  // Кулачки держат припуск сверх готовой длины: контур доходит до торца детали.
  if (bar && bar.len > hold + 1) return 0;
  return CHUCK_GAP;
}

function centerGap(part) {
  return centerClearMm(part);
}

function gcNote(s) {
  return String(s || '')
    .replace(/[()]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function gcSafeX(stockD, part) {
  const d = Number(stockD) > 0 ? Number(stockD) : 20;
  const center = !!(part && part.settings && part.settings.backCenter);
  const want = Math.max(d + 24, center ? d + 40 : d + 30);
  return Math.min(IZH_XMAX, want);
}

function gcClearZ(part) {
  return part && part.settings && part.settings.backCenter ? 2 : 5;
}

function gcChuckZ(zFar, zFrom, gap) {
  const z = Number(zFar) + (gap == null ? CHUCK_GAP : gap);
  if (!(Number(zFrom) > z + 0.2)) return zFrom;
  return z;
}

function gcChuckLimit(solved) {
  if (!solved || !solved.overall || solved.overall.hold == null) return null;
  return -Number(solved.overall.hold) + CHUCK_GAP;
}

function gcChuckLimitOf(part, solved) {
  if (!solved || !solved.overall || solved.overall.hold == null) return null;
  return -Number(solved.overall.hold) + chuckGap(part, solved);
}

function gcClampZ(z, solved, part) {
  const lim = part ? gcChuckLimitOf(part, solved) : gcChuckLimit(solved);
  if (lim == null || !(Number(z) < lim)) return z;
  return lim;
}

function gcLastX(lines) {
  return /^G00 X/.test(lines[lines.length - 1] || '');
}

function gcRapidX(lines, sx) {
  if (!gcLastX(lines)) lines.push('G00 X' + g(sx));
}

function gcChangeTool(lines, sx, tcode, zSafe) {
  gcRapidX(lines, sx);
  lines.push(tcode);
  if (zSafe != null && Number.isFinite(Number(zSafe))) lines.push('G00 Z' + g(zSafe));
}

function gcSpinS(cut, vcUse, d) {
  const raw = cut && Number(cut.smax);
  const smax = raw > 0 ? Math.min(IZH_SMAX, raw) : IZH_SMAX;
  const n = rpm(vcUse, d);
  if (!n) return Math.min(smax, 400);
  return Math.min(smax, n);
}

function nextTowardChuckD(part, solved, stepIdx) {
  const order = stepOrder(part);
  const k = order.indexOf(stepIdx);
  if (k < 0 || k + 1 >= order.length) return null;
  const ni = order[k + 1];
  const st = solved && solved.steps && solved.steps[ni];
  if (st && st.dHold != null) return st.dHold;
  const s = part.steps && part.steps[ni];
  return s && s.d != null ? s.d : null;
}

function gcThreadZEnd(placed, zA, zB, pitch, solved, nextD, curD) {
  let zEnd = Math.min(zA, zB);
  const zLo = Math.min(placed.zNear, placed.zFar);
  const zHi = Math.max(placed.zNear, placed.zFar);
  const P = Number(pitch) > 0 ? Number(pitch) : 1;
  const shoulder = nextD != null && curD != null && toUm(nextD) > toUm(curD) + 20;
  const relief = Math.max(0.6, P);
  if (shoulder && zEnd <= zLo + relief + 0.05) zEnd = zLo + relief;
  else if (zEnd - P >= zLo + 0.15) zEnd -= P;
  zEnd = gcClampZ(zEnd, solved);
  if (zEnd > zHi - 0.2) zEnd = zHi - 0.2;
  return zEnd;
}

function g71Monotonic(moves) {
  if (!moves || !moves.length) return false;
  let x = moves[0].x;
  let z = moves[0].z;
  for (let i = 1; i < moves.length; i++) {
    const m = moves[i];
    if (m.x < x - 0.05) return false;
    if (m.z > z + 0.05) return false;
    x = m.x;
    z = m.z;
  }
  return true;
}

function gcClampCut(cut) {
  const flexHigh = !!(cut && cut.flex && cut.flex.level === 'high');
  const docMin = flexHigh ? 0.3 : 0.8;
  const feedMin = flexHigh ? 0.05 : 0.12;
  const doc = Math.min(4, Math.max(docMin, Number(cut.doc) || 1));
  const feedRough = Math.min(0.4, Math.max(feedMin, Number(cut.feedRough) || 0.18));
  const feedFinish = Math.min(0.2, Math.max(0.03, Number(cut.feedFinish) || 0.05));
  const vc = Math.min(450, Math.max(25, Number(cut.vc) || 120));
  return {
    ...cut,
    doc,
    feedRough,
    feedFinish,
    vc: Math.round(vc / 5) * 5,
    clamped:
      Math.abs(doc - (cut.doc || 0)) > 0.04 ||
      Math.abs(feedRough - (cut.feedRough || 0)) > 0.008 ||
      Math.abs(feedFinish - (cut.feedFinish || 0)) > 0.008,
  };
}

function stepZMap(part, solved) {
  const order = stepOrder(part);
  const holdLen = (i) => {
    const s = solved.steps[i];
    if (s && s.lenLimits && s.lenLimits.mid != null) return s.lenLimits.mid;
    return s && s.len;
  };
  let cum = 0;
  const out = new Array((part.steps || []).length);
  for (const idx of order) {
    const len = holdLen(idx) || 0;
    const zNear = -cum;
    cum += len;
    out[idx] = { zNear, zFar: -cum, len };
  }
  return out;
}

function emitThreads(lines, part, solved, cut, approach) {
  const steps = part.steps || [];
  const zmap = stepZMap(part, solved);
  const chuckRight = part.settings && part.settings.chuck === 'right';
  const backC = !!(part.settings && part.settings.backCenter);
  const sx = gcSafeX(approach, part);
  let toolOn = false;
  for (let i = 0; i < steps.length; i++) {
    const th = steps[i].thread;
    if (!th || !(th.d > 0) || !(th.pitch > 0)) continue;
    const placed = zmap[i];
    if (!placed || !(placed.len > 0.2)) continue;
    const span = threadSpan(placed.len, th);
    if (!span) continue;
    const geom = threadGeom(th);
    const name = threadLabel(th);
    const ext = th.side !== 'int';
    if (geom.taper) {
      lines.push(
        '(' +
          gcNote(name + ' конус 1:' + Math.round(1 / geom.taper) + ' — G76 без наклона не ставлю') +
          ')'
      );
      continue;
    }
    if (!ext) {
      if (!(part.hole && part.hole.d > 0)) {
        lines.push('(' + gcNote(name + ' внутрь: нет отверстия, G76 не ставлю') + ')');
        continue;
      }
      if (th.d + 0.2 > (steps[i].d || 0)) {
        lines.push('(' + gcNote(name + ' внутрь больше Ø ступени — не ставлю') + ')');
        continue;
      }
    } else if (th.d > (steps[i].d || 0) + 0.4) {
      lines.push('(' + gcNote(name + ' больше Ø' + smartFmt(steps[i].d) + ' — сначала проточите') + ')');
      continue;
    }
    const zA = chuckRight ? placed.zNear - span.z0 : placed.zFar + span.z0;
    const zB = chuckRight ? placed.zNear - span.z1 : placed.zFar + span.z1;
    const zStart = Math.max(zA, zB);
    const nextD = nextTowardChuckD(part, solved, i);
    const zEnd = gcThreadZEnd(placed, zA, zB, geom.P, solved, nextD, steps[i].d);
    if (!(zStart - zEnd > geom.P * 0.8)) {
      lines.push('(' + gcNote(name + ': коротко до уступа или патрона, G76 не ставлю') + ')');
      continue;
    }
    const xLast = ext ? geom.minor : th.d;
    const holeD = part.hole && part.hole.d > 0 ? part.hole.d : geom.tap;
    const xClear = ext ? th.d + 2 : Math.max(0.8, Math.min(geom.tap - 1, holeD - 1));
    const n = gcSpinS(cut, Math.max(25, Math.min(70, (cut && cut.vc ? cut.vc : 140) * 0.35)), th.d);
    const ang = Math.round(geom.angle) || 60;
    const pH = Math.max(20, Math.round(geom.hRad * 1000));
    const qMin = geom.P >= 1.5 ? 100 : 50;
    const qFirst = Math.max(qMin, Math.min(180, Math.round(geom.hRad * 0.2 * 1000)));
    const spin = th.hand === 'lh' ? 'M04' : 'M03';
    let zApp = zStart + Math.max(2, geom.P * 1.5);
    if (backC) {
      const gap = centerGap(part);
      if (zApp > -gap) zApp = Math.min(zStart, -gap);
    } else {
      zApp = Math.min(gcClearZ(part), zApp);
    }
    if (!toolOn) {
      gcChangeTool(lines, sx, 'T0303', zApp);
      toolOn = true;
    } else {
      gcRapidX(lines, sx);
      lines.push('G00 Z' + g(zApp));
    }
    lines.push(
      '(' +
        gcNote(
          name +
            (ext ? '' : ' внутрь') +
            (th.hand === 'lh' ? ', левая' : '') +
            ', шаг ' +
            g(geom.P) +
            (th.tpi ? ', ' + th.tpi + ' ниток' : '')
        ) +
        ')'
    );
    lines.push('M05');
    lines.push('G97 S' + n + ' ' + spin);
    lines.push('(G76 Fanuc: 2 чистовых, сбег 1,0 шага, угол ' + ang + '°, высота 0,541P метр / 0,64P дюйм)');
    lines.push('G00 X' + g(xClear));
    const pHead = 'P02' + (ext ? '10' : '00') + String(ang).padStart(2, '0');
    lines.push('G76 ' + pHead + ' Q' + String(qMin).padStart(3, '0') + ' R0.050');
    lines.push(
      'G76 X' +
        g(xLast) +
        ' Z' +
        g(zEnd) +
        ' P' +
        String(pH).padStart(3, '0') +
        ' Q' +
        String(qFirst).padStart(3, '0') +
        ' F' +
        g(geom.P)
    );
    lines.push(
      '(' + gcNote('если нет G76: G92 X' + g(xLast) + ' Z' + g(zEnd) + ' F' + g(geom.P) + ' несколькими проходами') + ')'
    );
    gcRapidX(lines, sx);
  }
}

function filletOf(part, a, b) {
  const left = Math.min(a, b);
  const right = Math.max(a, b);
  if (right !== left + 1) return 0;
  const f = part.steps[left].fillet;
  return f != null && f > 0 ? f : 0;
}

function chamferAtFree(part) {
  const chuck = part.settings && part.settings.chuck === 'right' ? 'right' : 'left';
  return chuck === 'left' ? part.chamferRight : part.chamferLeft;
}

function legs(ch) {
  if (!ch || !(ch.c > 0)) return null;
  let ang = ch.ang == null ? 45 : Number(ch.ang);
  if (!Number.isFinite(ang) || ang <= 1 || ang >= 89) ang = 45;
  const radial = ch.c * Math.tan((ang * Math.PI) / 180);
  return { axial: ch.c, radial, ang };
}

// Чистовой контур от свободного торца к патрону. x — диаметр, z — в минус от торца.
export function finishMoves(part, solved, opt) {
  const forCycle = !!(opt && opt.cycle);
  const steps = part.steps || [];
  if (!steps.length) return { moves: [], note: 'Нет ступеней.' };
  if (!solved.overall || solved.overall.hold == null) return { moves: [], note: 'Нет общей длины — контур не из чего собрать.' };
  if (solved.steps.some((s) => s.len == null || toUm(s.len) < 0)) {
    return { moves: [], note: 'Не все длины известны. Остаток считается из общей и проставленных размеров.' };
  }
  if (solved.reverse) {
    return {
      moves: [],
      note: 'Контур к патрону сужается. Цикл не строю: переверните деталь, патрон на больший диаметр.',
    };
  }

  const order = stepOrder(part);
  const holdLen = (i) => {
    const st = solved.steps[i];
    if (st && st.lenLimits && st.lenLimits.mid != null) return st.lenLimits.mid;
    return st && st.len;
  };
  const holdD = (i) => {
    const s = steps[i];
    if (!s || s.d == null) return null;
    return solved.steps[i] && solved.steps[i].dHold;
  };

  for (const i of order) {
    if (holdD(i) == null) return { moves: [], note: 'У ступени ' + (i + 1) + ' нет диаметра.' };
  }

  const moves = [];
  const comments = [];
  let cum = 0;
  const placed = order.map((idx) => {
    const len = holdLen(idx);
    const zNear = -cum;
    cum += len;
    const zFar = -cum;
    return { idx, zNear, zFar, d: holdD(idx) };
  });

  const first = placed[0];
  if (!first) return { moves: [], note: 'Контур не собран.' };
  const backC = !!(part.settings && part.settings.backCenter);
  const firstLen = Math.abs(first.zFar - first.zNear);
  const zFace =
    forCycle && backC ? -Math.min(centerGap(part), Math.max(1, firstLen - 1)) : 0;
  const cham = forCycle && backC ? null : legs(chamferAtFree(part));
  let zCursor = zFace;

  if (cham && cham.radial * 2 < first.d - 0.2 && zFace > -0.2) {
    const x0 = first.d - 2 * cham.radial;
    moves.push({ t: 'line', x: x0, z: 0 });
    moves.push({ t: 'line', x: first.d, z: -cham.axial });
    zCursor = -cham.axial;
    comments.push('Фаска ' + smartFmt(cham.axial) + '×' + smartFmt(cham.ang) + '° на свободном торце.');
  } else {
    moves.push({ t: 'line', x: first.d, z: zFace });
  }
  if (forCycle && backC && zFace < -0.05) {
    comments.push('До заднего центра не дохожу ' + smartFmt(Math.abs(zFace)) + ' мм.');
  }

  for (let k = 0; k < placed.length; k++) {
    const cur = placed[k];
    const next = placed[k + 1] || null;
    const stopAlong = steps[cur.idx].ref && solved.steps[cur.idx].stockSide === 0;
    const gr = steps[cur.idx].groove;
    if (forCycle && gr && gr.d > 0 && gr.width > 0 && toUm(gr.d) + 20 < toUm(cur.d)) {
      comments.push(
        'Паз Ø' +
          smartFmt(gr.d) +
          ' не в G71: карман срывает тип I, после чистовой цикл G75.'
      );
    }
    if (!forCycle && gr && gr.d > 0 && gr.width > 0 && toUm(gr.d) + 20 < toUm(cur.d)) {
      const span = grooveSpan(holdLen(cur.idx), gr);
      if (span) {
        const chuckRight = part.settings && part.settings.chuck === 'right';
        const zG0 = chuckRight ? cur.zNear - span.z0 : cur.zFar + span.z0;
        const zG1 = chuckRight ? cur.zNear - span.z1 : cur.zFar + span.z1;
        const zFirst = Math.max(zG0, zG1);
        const zSecond = Math.min(zG0, zG1);
        const hitCh = chuckRight ? legs(gr.chamferLeft) : legs(gr.chamferRight);
        const leaveCh = chuckRight ? legs(gr.chamferRight) : legs(gr.chamferLeft);
        if (hitCh) {
          const zCh = zFirst + hitCh.axial;
          if (toUm(zCh) < toUm(zCursor) - 2) moves.push({ t: 'line', x: cur.d, z: zCh });
          moves.push({ t: 'line', x: gr.d, z: zFirst });
        } else {
          if (toUm(zFirst) < toUm(zCursor) - 2) moves.push({ t: 'line', x: cur.d, z: zFirst });
          moves.push({ t: 'line', x: gr.d, z: zFirst });
        }
        if (leaveCh) {
          moves.push({ t: 'line', x: gr.d, z: zSecond });
          moves.push({ t: 'line', x: cur.d, z: zSecond - leaveCh.axial });
          zCursor = zSecond - leaveCh.axial;
        } else {
          moves.push({ t: 'line', x: gr.d, z: zSecond });
          moves.push({ t: 'line', x: cur.d, z: zSecond });
          zCursor = zSecond;
        }
        comments.push('Паз Ø' + smartFmt(gr.d) + ' × ' + smartFmt(span.w) + ' у Z' + g(zFirst) + '.');
      }
    }

    if (!next) {
      if (!stopAlong && toUm(zCursor) > toUm(cur.zFar) + 2) {
        const zEnd = forCycle ? gcChuckZ(cur.zFar, zCursor, chuckGap(part, solved)) : cur.zFar;
        if (toUm(zEnd) < toUm(zCursor) - 2) {
          moves.push({ t: 'line', x: cur.d, z: zEnd });
          if (forCycle && Math.abs(zEnd - cur.zFar) > 0.2) {
            comments.push(
              'До патрона не дохожу ' + smartFmt(Math.abs(cur.zFar - zEnd)) + ' мм — кулачки.'
            );
          }
        }
      }
      break;
    }

    const R = filletOf(part, cur.idx, next.idx);
    const zShoulder = cur.zFar;
    const rising = toUm(next.d) > toUm(cur.d) + 2;
    const left = Math.min(cur.idx, next.idx);
    const shoulderCh = Math.abs(cur.idx - next.idx) === 1 ? legs(steps[left].chamfer) : null;

    if (Math.abs(toUm(next.d) - toUm(cur.d)) <= 2) {
      if (!stopAlong) moves.push({ t: 'line', x: cur.d, z: zShoulder });
      zCursor = zShoulder;
      continue;
    }

    if (rising && shoulderCh && shoulderCh.radial * 2 < Math.abs(next.d - cur.d) - 0.2) {
      const zCh = zShoulder + shoulderCh.axial;
      if (toUm(zCh) < toUm(zCursor) - 2) moves.push({ t: 'line', x: cur.d, z: zCh });
      const xCh = cur.d + 2 * shoulderCh.radial;
      moves.push({ t: 'line', x: xCh, z: zShoulder });
      if (toUm(next.d) > toUm(xCh) + 2) moves.push({ t: 'line', x: next.d, z: zShoulder });
      comments.push('Фаска ' + smartFmt(shoulderCh.axial) + '×' + smartFmt(shoulderCh.ang) + '° у уступа Z' + g(zShoulder) + '.');
    } else if (rising && R > 0.02 && toUm(R) * 2 < toUm(Math.abs(next.d - cur.d))) {
      const zTan = zShoulder + R;
      if (toUm(zTan) < toUm(zCursor) - 2) {
        moves.push({ t: 'line', x: cur.d, z: zTan });
      }
      const xArc = cur.d + 2 * R;
      moves.push({ t: 'arc', x: xArc, z: zShoulder, r: R, cw: true });
      if (toUm(next.d) > toUm(xArc) + 2) {
        moves.push({ t: 'line', x: next.d, z: zShoulder });
      }
      comments.push('Галтель R' + smartFmt(R) + ' у уступа Z' + g(zShoulder) + '.');
    } else {
      if (toUm(zCursor) > toUm(zShoulder) + 2) moves.push({ t: 'line', x: cur.d, z: zShoulder });
      moves.push({ t: 'line', x: next.d, z: zShoulder });
    }
    zCursor = zShoulder;

    const nextIsStock = steps[next.idx].ref && solved.steps[next.idx].stockSide === 0;
    if (nextIsStock) {
      comments.push('Ø' + smartFmt(steps[next.idx].d) + ' справочный — вдоль него резец не идёт.');
      break;
    }
  }

  return { moves, comments, placed };
}

function emitGrooves(lines, part, solved, cut, approach) {
  const steps = part.steps || [];
  const prof = finishMoves(part, solved, { cycle: true });
  const placed = prof.placed || [];
  const sx = gcSafeX(approach, part);
  const chuckLim = gcChuckLimitOf(part, solved);
  let toolOn = false;
  for (const cur of placed) {
    const gr = steps[cur.idx] && steps[cur.idx].groove;
    if (!gr || !(gr.d > 0) || !(gr.width > 0) || toUm(gr.d) + 20 >= toUm(cur.d)) continue;
    const len = Math.abs(cur.zFar - cur.zNear);
    const sp = grooveSpan(len, gr);
    if (!sp) continue;
    const chuckRight = part.settings && part.settings.chuck === 'right';
    const zG0 = chuckRight ? cur.zNear - sp.z0 : cur.zFar + sp.z0;
    const zG1 = chuckRight ? cur.zNear - sp.z1 : cur.zFar + sp.z1;
    let zFirst = Math.max(zG0, zG1);
    let zSecond = Math.min(zG0, zG1);
    if (chuckLim != null && zSecond < chuckLim) {
      if (zFirst <= chuckLim + 0.3) {
        lines.push('(паз у патрона — не ставлю, кулачки)');
        continue;
      }
      zSecond = chuckLim;
    }
    if (!(zFirst - zSecond > 0.4)) continue;
    const rad = Math.max(0.3, (cur.d - gr.d) / 2);
    const pX = Math.max(200, Math.min(1000, Math.round(Math.min(1, rad) * 1000)));
    const qZ = Math.max(400, Math.min(1500, Math.round(Math.min(1.5, zFirst - zSecond) * 500)));
    const f = Math.max(0.04, Math.min(0.12, (cut.feedRough || 0.12) * 0.55));
    if (!toolOn) {
      const nGr = gcSpinS(cut, Math.max(30, (cut.vc || 100) * 0.55), cur.d);
      gcChangeTool(lines, sx, 'T0404', zFirst);
      lines.push('(канавочный, G75: P глубина X на радиус в мкм. G97 — не G96, иначе обороты растут в канавке)');
      lines.push('G97 S' + nGr + ' M03');
      toolOn = true;
    } else {
      gcRapidX(lines, sx);
      lines.push('G00 Z' + g(zFirst));
    }
    lines.push('(паз Ø' + smartFmt(gr.d) + ' × ' + smartFmt(zFirst - zSecond) + ')');
    lines.push('G00 X' + g(cur.d + 2));
    lines.push('G75 R0.500');
    lines.push(
      'G75 X' +
        g(gr.d) +
        ' Z' +
        g(zSecond) +
        ' P' +
        String(pX).padStart(4, '0') +
        ' Q' +
        String(qZ).padStart(4, '0') +
        ' R0 F' +
        g(f)
    );
    gcRapidX(lines, sx);
  }
}

export function gcodeHazards(part) {
  const solved = solve(part);
  const prof = finishMoves(part, solved, { cycle: true });
  const cut = (solved && solved.cut) || resolveCut(part);
  const out = [];
  if (solved.reverse) {
    out.push({
      level: 'error',
      code: 'gc-reverse',
      text: 'УП не пишу: контур к патрону сужается — стойка врежется. Патрон на больший Ø.',
    });
  }
  if (prof.moves.length && !g71Monotonic(prof.moves)) {
    out.push({
      level: 'error',
      code: 'gc-pocket',
      text: 'В контуре карман — G71 тип I не строю, иначе резец врежется на обратном ходе.',
    });
  }
  if (part.settings && part.settings.backCenter && part.hole && part.hole.d > 0) {
    const chuckRight = part.settings.chuck === 'right';
    const freeFrom = chuckRight ? 'left' : 'right';
    if (part.hole.from !== freeFrom) {
      out.push({
        level: 'warn',
        code: 'gc-hole-chuck',
        text: 'Отверстие со стороны патрона в эту УП не ставлю.',
      });
    } else {
      out.push({
        level: 'warn',
        code: 'gc-hole-center',
        text: 'Расточку с задним центром не пишу: инструмент и центр в одном месте.',
      });
    }
  }
  if (cut.flex && (cut.flex.level === 'high' || (cut.flex.ld > 14 && cut.flex.center))) {
    out.push({
      level: 'warn',
      code: 'gc-lunette',
      text: 'Перед G71 в УП стоит M00 — тонкую шейку точить после остановки и проверки.',
    });
  }
  if ((part.steps || []).some((s) => s.groove && s.groove.d > 0 && s.groove.width > 0)) {
    out.push({
      level: 'info',
      code: 'gc-groove',
      text: 'Паз не в G71: после чистовой отдельный G75 канавочным T0404, обороты G97.',
    });
  }
  if (part.settings && part.settings.backCenter) {
    out.push({
      level: 'warn',
      code: 'gc-center-od',
      text: 'С задним центром контур не доходит до торца — иначе резец в конус центра.',
    });
  }
  if (part.hole && part.hole.d > 0 && !(part.settings && part.settings.backCenter)) {
    out.push({
      level: 'warn',
      code: 'gc-hole-drill',
      text: 'Расточка не из прутка: в УП стоит M00 — сначала просверлите.',
    });
  }
  for (const s of part.steps || []) {
    const th = s.thread;
    if (!th || !(th.d > 0) || !(th.pitch > 0)) continue;
    const geom = threadGeom(th);
    if (geom.taper) {
      out.push({
        level: 'warn',
        code: 'gc-thread-taper',
        text: 'Конусная резьба в цикл G76 не ставится — нужен наклон резца.',
      });
    }
    if (th.side !== 'int' && s.d != null && th.d > s.d + 0.4) {
      out.push({
        level: 'error',
        code: 'gc-thread-stock',
        text: 'Резьба больше Ø ступени — G76 не пишу, сначала проточите.',
      });
    }
    if (th.side === 'int' && !(part.hole && part.hole.d > 0)) {
      out.push({
        level: 'error',
        code: 'gc-thread-int',
        text: 'Внутренняя резьба без отверстия — G76 не пишу.',
      });
    }
  }
  return out;
}

export function buildGcode(part) {
  const ops = ensureTech(part).ops || [];
  const turnIdx = ops.map((o, i) => (o.kind === 'turn' ? i : -1)).filter((i) => i >= 0);
  if (turnIdx.length >= 2) {
    const rough = emitGcode(part, { phase: 'rough', opNo: turningOpNos(ops)[0] || '010' });
    const finish = emitGcode(part, { phase: 'finish', opNo: turningOpNos(ops)[1] || '025' });
    return {
      text: rough.text.replace(/\nM30\n%$/, '') + '\n\n' + finish.text.replace(/^%\n/, ''),
      note: rough.note || finish.note || '',
      solved: rough.solved,
    };
  }
  return emitGcode(part, { phase: 'full' });
}

function emitGcode(part, opt) {
  const phase = (opt && opt.phase) || 'full';
  const solved = solve(part);
  const prof = finishMoves(part, solved, { cycle: true });
  const lines = [];
  lines.push('%');
  lines.push(phase === 'finish' ? 'O0002' : 'O0001');
  const nm = part.drawing && part.drawing.name ? part.drawing.name : 'вал';
  lines.push('(' + gcNote(nm) + ')');
  lines.push('(X — диаметр. Fanuc: G70 чистовой цикл, не дюймы. G90 абсолют. G99 мм/об.)');
  const turnNos = turningOpNos(ensureTech(part).ops);
  if (phase === 'rough') lines.push('(опер. ' + ((opt && opt.opNo) || '010') + ' токарная черновая, без G70)');
  else if (phase === 'finish') lines.push('(опер. ' + ((opt && opt.opNo) || '025') + ' токарная чистовая)');
  else if (turnNos.length) lines.push('(опер. ' + turnNos.join(' / ') + ' токарная)');

  if (solved.overall && solved.overall.hold != null) {
    lines.push('(держать общую длину ' + g(solved.overall.hold) + ' — торец от базы у патрона)');
  }
  const rest = solved.steps.find((s) => s.lenSource === 'rest' && s.lenLimits);
  if (rest) {
    lines.push('(уступ держать Z' + g(-rest.lenLimits.mid) + ' от торца, это середина остатка)');
  }
  for (const c of prof.comments || []) lines.push('(' + c + ')');
  if (part.settings && part.settings.backCenter) {
    lines.push('(задний центр: подрезку в этой УП не делаю — сначала торец и центровочное, потом центр)');
    lines.push('(бурт у центра снять подрезкой торца после отвода центра, центровое отверстие сохранить)');
  }

  let cut = gcClampCut((solved && solved.cut) || resolveCut(part));
  const planHeat = analyzeTech(part);
  const opsHeat = ensureTech(part).ops || [];
  const lastTurnHeat = opsHeat.map((o) => o.kind).lastIndexOf('turn');
  if (phase === 'finish' && planHeat.heat === 'improve' && opsHeat.some((o, i) => o.kind === 'heat' && i < lastTurnHeat)) {
    const metal = planHeat.metal;
    cut = gcClampCut(
      resolveCut({
        ...part,
        settings: {
          ...(part.settings || {}),
          sigma: Math.round((metal && metal.sigma ? metal.sigma : 600) * 1.3),
          k: Math.round(((metal && metal.k) || 1) * 0.85 * 100) / 100,
        },
      })
    );
  }
  const kgf = Math.round(cut.sigma / 10);
  lines.push(
    '(металл ' +
      cut.name +
      (cut.gost ? ' ГОСТ ' + cut.gost : '') +
      ', σв ' +
      Math.round(cut.sigma) +
      ' МПа ≈ ' +
      kgf +
      ' кгс/мм², ' +
      (cut.auto ? 'авто' : 'вручную') +
      ')'
  );
  if (cut.decode) lines.push('(расшифровка: ' + cut.decode + ')');
  if (cut.chem) lines.push('(' + cut.chem + ')');
  if (cut.hb || cut.shop) {
    lines.push(
      '(' +
        (cut.hb ? 'HB ' + cut.hb : '').trim() +
        (cut.hb && cut.shop ? '; ' : '') +
        (cut.shop || '') +
        ')'
    );
  }
  if (phase === 'finish' && planHeat.heat === 'improve') {
    lines.push('(после улучшения HB выше нормализации, Vc и подача пересчитаны)');
  }
  const dMinHint = Math.min(...part.steps.filter((s) => s.d != null && !s.ref).map((s) => s.d));
  const vcFact = dMinHint > 0 && cut.smax ? (Math.PI * dMinHint * cut.smax) / 1000 : cut.vc;
  lines.push(
    '(Vc ' +
      cut.vc +
      ' м/мин, t ' +
      g(cut.doc) +
      ', Fчерн ' +
      g(cut.feedRough) +
      ', Fчист ' +
      g(cut.feedFinish) +
      (vcFact + 8 < cut.vc
        ? '; на Ø' + smartFmt(dMinHint) + ' при G50 S' + cut.smax + ' фактически ~' + Math.round(vcFact) + ' м/мин'
        : '') +
      ')'
  );
  if (cut.ra > 0) {
    lines.push('(' + raWill(cut) + ')');
  }
  if (cut.flex && cut.flex.notes) lines.push('(' + gcNote(cut.flex.notes) + ')');
  lines.push('(режимы по нормативам токарной обработки, твердый сплав; с вылета и под Ra снижены)');

  if (cut.clamped) {
    lines.push('(подачи/t ограничены по нормативам: не больше t 4, Fчерн 0,4, Fчист 0,2)');
  }

  if (!prof.moves.length) {
    lines.push('(' + gcNote(prof.note || 'Контур не собран') + ')');
    lines.push('M30');
    lines.push('%');
    return { text: lines.join('\n'), note: prof.note || '', solved };
  }

  const stockD = solved.stockD || prof.moves[0].x;
  const approach = stockD + 4;
  const sx = gcSafeX(stockD, part);
  const cz = gcClearZ(part);
  const doc = cut.doc;
  const plan = analyzeTech(part);
  const heatAfter = (ensureTech(part).ops || []).some((o, i, arr) => o.kind === 'heat' && arr.slice(i + 1).some((x) => x.kind === 'turn'));
  const leave = heatAfter ? plan.allow.rough : plan.allow.finish;
  const u =
    phase === 'rough'
      ? Math.round(2 * leave * 1000) / 1000
      : phase === 'finish'
        ? 0.5
        : (solved.cycle && solved.cycle.u) || 0.25;
  const wLeave = phase === 'rough' ? 0.5 : 0.05;
  const uSide = u / 2;
  const dMin = Math.min(...part.steps.filter((s) => s.d != null && !s.ref).map((s) => s.d));
  const vc = cut.vc;
  const n = rpm(vc, dMin);
  const faceF = Math.max(0.08, Math.min(0.15, Math.round(cut.feedFinish * 1.6 * 100) / 100));
  const g71R = cut.flex && cut.flex.ld > 10 ? 0.5 : 1;
  const monotonic = g71Monotonic(prof.moves);
  const vcClamp = dMin > 0 && cut.smax ? (Math.PI * dMin * cut.smax) / 1000 : vc;

  lines.push('(ноль G54: торец свободный Z0, ось X0 — смещения свои)');
  lines.push('(в ноль станка не гоняю: G28 U0 W0 с хвоста бьёт в заднюю бабку)');
  lines.push('G21 G18 G40 G90 G99');
  gcChangeTool(lines, sx, 'T0101', cz);
  lines.push('G50 S' + (Number(cut.smax) > 0 ? Math.min(IZH_SMAX, Number(cut.smax)) : IZH_SMAX));
  lines.push('G96 S' + vc + ' M03');
  lines.push('M08');
  if (n) {
    const nShow = cut.smax ? Math.min(n, cut.smax) : n;
    lines.push('(если нет G96: около S' + nShow + ' на Ø' + smartFmt(dMin) + ')');
  }
  if (vcClamp + 10 < vc) {
    lines.push(
      '(G50 S' +
        cut.smax +
        ': на Ø' +
        smartFmt(dMin) +
        ' фактически ~' +
        Math.round(vcClamp) +
        ' м/мин, не ' +
        vc +
        ')'
    );
  }

  if (cut.flex && (cut.flex.level === 'high' || (cut.flex.ld > 14 && cut.flex.center))) {
    lines.push('M09');
    lines.push('M05');
    lines.push('M00 (тонкая шейка — остановить и проверить перед проходом)');
    lines.push('G96 S' + vc + ' M03');
    lines.push('M08');
  }

  if (part.settings && part.settings.backCenter) {
    lines.push('(подрезку торца сделай до заднего центра; в этой УП не подрезаю)');
  } else {
    lines.push('(торец, подача 0,08–0,15 по нормативу подрезки)');
    lines.push('G00 X' + g(stockD + 2));
    lines.push('G01 Z0.000 F' + g(faceF));
    lines.push('G01 X-0.800');
    gcRapidX(lines, sx);
    lines.push('G00 Z' + g(cz));
  }

  if (!monotonic) {
    lines.push('(карман в контуре — G71 тип I не строю, стойка врежется)');
    lines.push('M30');
    lines.push('%');
    return { text: lines.join('\n'), note: 'Карман в контуре — G71 не построен.', solved };
  }

  lines.push('(G71: U глубины на радиус, второй U припуск на диаметр — Fanuc 0i/21i)');
  lines.push('G71 U' + g(doc) + ' R' + g(g71R));
  lines.push(
    '(если стойка берёт чистовой U на радиус, поставьте U' + g(uSide) + ' вместо U' + g(u) + ')'
  );
  lines.push('G71 P100 Q200 U' + g(u) + ' W' + g(wLeave) + ' F' + g(cut.feedRough));

  const m0 = prof.moves[0];
  lines.push('N100 G00 X' + g(m0.x));
  lines.push('G01 Z' + g(m0.z) + ' F' + g(cut.feedRough));
  for (let i = 1; i < prof.moves.length; i++) {
    const m = prof.moves[i];
    const last = i === prof.moves.length - 1;
    const head = last ? 'N200 ' : '';
    if (m.t === 'arc') {
      lines.push(head + (m.cw ? 'G02' : 'G03') + ' X' + g(m.x) + ' Z' + g(m.z) + ' R' + g(m.r));
    } else {
      lines.push(head + 'G01 X' + g(m.x) + ' Z' + g(m.z));
    }
  }
  if (prof.moves.length === 1) lines.push('N200 G01 X' + g(m0.x) + ' Z' + g(m0.z));

  if (phase !== 'rough') {
    lines.push('(коррекция на радиус пластины R' + smartFmt(cut.noseR || 0.4) + ', в D01 занести этот радиус)');
    lines.push('G42 D01');
    lines.push('G70 P100 Q200 F' + g(cut.feedFinish));
    lines.push('G40');
  } else {
    lines.push('(черновая: G70 не ставить, припуск U' + g(u) + ' на диаметр и W' + g(wLeave) + ' оставить)');
  }
  lines.push('G00 X' + g(sx));

  if (phase !== 'rough') emitGrooves(lines, part, solved, cut, approach);

  const holeOk =
    phase !== 'rough' &&
    part.hole &&
    part.hole.d != null &&
    Number.isFinite(Number(part.hole.d)) &&
    !(part.settings && part.settings.backCenter);
  if (holeOk) {
    const holeBandMid = (() => {
      const es = part.hole.tol ? part.hole.tol.es || 0 : 0;
      const ei = part.hole.tol ? part.hole.tol.ei || 0 : 0;
      return fromUm(toUm(part.hole.d) + Math.round((toUm(es) + toUm(ei)) / 2));
    })();
    let depth = part.hole.through && solved.overall ? solved.overall.hold : part.hole.depth;
    if (depth != null && depth > 0) {
      const uHole = Math.min(u, 0.2);
      const chuckRight = part.settings && part.settings.chuck === 'right';
      const freeFrom = chuckRight ? 'left' : 'right';
      if (part.hole.from !== freeFrom) {
        lines.push('(отверстие от патрона — сверлить с другой стороны или перевернуть)');
      } else {
        const holeVc = Math.max(35, Math.round((cut.vc * 110) / 140 / 5) * 5);
        const holeDoc = Math.max(0.4, Math.round(cut.doc * 0.65 * 10) / 10);
        const holeFeedR = Math.max(0.06, Math.min(0.25, Math.round(cut.feedRough * 0.67 * 100) / 100));
        const holeFeedF = Math.max(0.04, Math.round(cut.feedFinish * 0.75 * 100) / 100);
        let zHole = -depth;
        const chuckLim = gcChuckLimitOf(part, solved);
        const thru = !!(part.hole.through || (chuckLim != null && zHole < chuckLim - 0.05));
        if (chuckLim != null && zHole < chuckLim) zHole = chuckLim;
        gcChangeTool(lines, sx, 'T0202', cz);
        lines.push('M05');
        lines.push('M00 (сначала просверлите — расточка не из прутка)');
        lines.push('G96 S' + holeVc + ' M03');
        lines.push('G00 X' + g(Math.max(holeBandMid - 2, 1)));
        lines.push('G71 U' + g(holeDoc) + ' R0.500');
        lines.push('G71 P300 Q400 U-' + g(uHole) + ' W0.050 F' + g(holeFeedR));
        lines.push('N300 G00 X' + g(holeBandMid));
        if (thru) {
          lines.push('N400 G01 Z' + g(zHole));
        } else {
          lines.push('G01 Z' + g(zHole));
          lines.push('N400 G01 X' + g(Math.max(holeBandMid - 1, 0.5)));
        }
        lines.push('G70 P300 Q400 F' + g(holeFeedF));
        lines.push('G00 Z' + g(cz));
        gcRapidX(lines, sx);
      }
    }
  } else if (part.hole && part.hole.d > 0 && part.settings && part.settings.backCenter) {
    lines.push('(расточку с задним центром не пишу — столкновение)');
  }

  if (phase !== 'rough') emitThreads(lines, part, solved, cut, approach);

  const last = lines[lines.length - 1] || '';
  if (!/^G00 X/.test(last)) lines.push('G00 X' + g(sx));
  lines.push('M09');
  lines.push('M05');
  lines.push('M30');
  lines.push('%');
  return { text: lines.join('\n'), note: '', solved };
}
