// Управляющая программа по контуру детали.
// X — диаметр. В профиль попадает середина поля допуска, не край номинала.
// Справочный наибольший диаметр вдоль оси не точится.

import { solve, toUm, fromUm, smartFmt, stepOrder, grooveSpan, resolveCut } from './model.js';
import { threadGeom, threadSpan, threadLabel } from './threads.js';
import { ensureTech, turningOpNos } from './route.js';

function g(n) {
  if (!Number.isFinite(Number(n))) return '0.000';
  return (Math.round(Number(n) * 1000) / 1000).toFixed(3);
}

function rpm(vc, d) {
  if (!d || d <= 0) return null;
  return Math.round((1000 * vc) / (Math.PI * d));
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
    const zA = chuckRight ? placed.zNear - span.z0 : placed.zFar + span.z0;
    const zB = chuckRight ? placed.zNear - span.z1 : placed.zFar + span.z1;
    const zStart = Math.max(zA, zB);
    const zEnd = Math.min(zA, zB) - geom.P;
    const ext = th.side !== 'int';
    const xLast = ext ? geom.minor : th.d;
    const xClear = ext ? th.d + 2 : Math.max(0.8, geom.tap - 1);
    const n = rpm(Math.max(35, (cut && cut.vc ? cut.vc : 140) * 0.45), th.d) || 500;
    const ang = Math.round(geom.angle);
    const pH = Math.max(20, Math.round(geom.hRad * 1000));
    const qFirst = Math.max(80, Math.min(280, Math.round(geom.hRad * 0.28 * 1000)));
    const spin = th.hand === 'lh' ? 'M04' : 'M03';
    if (!toolOn) {
      lines.push('G00 X' + g(Math.max(80, approach + 20)) + ' Z80.000');
      lines.push('T0303');
      toolOn = true;
    }
    lines.push(
      '(' +
        name +
        (ext ? '' : ' внутрь') +
        (th.hand === 'lh' ? ', левая' : '') +
        ', шаг ' +
        g(geom.P) +
        (th.tpi ? ', ' + th.tpi + ' ниток' : '') +
        ')'
    );
    if (geom.taper) lines.push('(конус 1:' + Math.round(1 / geom.taper) + ' — наклон резца или цикл с R)');
    lines.push('G97 S' + n + ' ' + spin);
    lines.push('G00 X' + g(xClear) + ' Z' + g(Math.min(2, zStart + Math.max(2, geom.P * 1.5))));
    const pHead = 'P01' + (ext ? '10' : '00') + String(ang).padStart(2, '0');
    lines.push('G76 ' + pHead + ' Q050 R0.050');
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
    lines.push('(если нет G76: G92 X' + g(xLast) + ' Z' + g(zEnd) + ' F' + g(geom.P) + ' несколькими проходами)');
    lines.push('G00 X' + g(Math.max(xClear, approach)) + ' Z' + g(Math.min(2, zStart + 2)));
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
export function finishMoves(part, solved) {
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
  const cham = legs(chamferAtFree(part));
  let zCursor = 0;

  if (cham && cham.radial * 2 < first.d - 0.2) {
    const x0 = first.d - 2 * cham.radial;
    moves.push({ t: 'line', x: x0, z: 0 });
    moves.push({ t: 'line', x: first.d, z: -cham.axial });
    zCursor = -cham.axial;
    comments.push('Фаска ' + smartFmt(cham.axial) + '×' + smartFmt(cham.ang) + '° на свободном торце.');
  } else {
    moves.push({ t: 'line', x: first.d, z: 0 });
  }

  for (let k = 0; k < placed.length; k++) {
    const cur = placed[k];
    const next = placed[k + 1] || null;
    const stopAlong = steps[cur.idx].ref && solved.steps[cur.idx].stockSide === 0;
    const gr = steps[cur.idx].groove;
    if (gr && gr.d > 0 && gr.width > 0 && toUm(gr.d) + 20 < toUm(cur.d)) {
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
        moves.push({ t: 'line', x: cur.d, z: cur.zFar });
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

  return { moves, comments };
}

export function buildGcode(part) {
  const solved = solve(part);
  const prof = finishMoves(part, solved);
  const lines = [];
  lines.push('%');
  lines.push('O0001 (val)');
  lines.push('(X — диаметр)');
  const turnNos = turningOpNos(ensureTech(part).ops);
  if (turnNos.length) lines.push('(опер. ' + turnNos.join(' / ') + ' токарная)');

  if (solved.overall && solved.overall.hold != null) {
    lines.push('(держать общую длину ' + g(solved.overall.hold) + ' — торец от базы у патрона)');
  }
  const rest = solved.steps.find((s) => s.lenSource === 'rest' && s.lenLimits);
  if (rest) {
    lines.push('(уступ держать Z' + g(-rest.lenLimits.mid) + ' от торца, это середина остатка)');
  }
  for (const c of prof.comments || []) lines.push('(' + c + ')');
  if (part.settings && part.settings.backCenter) {
    lines.push('(задний центр: не зарезать центр, торец не доводить до оси)');
  }

  const cut = (solved && solved.cut) || resolveCut(part);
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
  lines.push(
    '(Vc ' +
      cut.vc +
      ' м/мин, t ' +
      g(cut.doc) +
      ', Fчерн ' +
      g(cut.feedRough) +
      ', Fчист ' +
      g(cut.feedFinish) +
      ')'
  );
  if (cut.raRow) {
    lines.push(
      '(чистовая F' +
        g(cut.feedFinish) +
        ' при R' +
        g(cut.noseR || 0.4) +
        ' → Ra ' +
        g(cut.raRow) +
        ' — не завышать подачу, иначе гребешок)'
    );
  }
  if (cut.flex && cut.flex.notes) lines.push('(' + cut.flex.notes + ')');

  if (!prof.moves.length) {
    lines.push('(' + (prof.note || 'Контур не собран') + ')');
    lines.push('M30');
    lines.push('%');
    return { text: lines.join('\n'), note: prof.note || '', solved };
  }

  const stockD = solved.stockD || prof.moves[0].x;
  const approach = stockD + 4;
  const doc = cut.doc;
  const u = (solved.cycle && solved.cycle.u) || 0.25;
  const uSide = u / 2;
  const dMin = Math.min(...part.steps.filter((s) => s.d != null && !s.ref).map((s) => s.d));
  const vc = cut.vc;
  const n = rpm(vc, dMin);
  const faceF = Math.max(0.08, Math.min(0.2, Math.round(cut.feedFinish * 1.8 * 100) / 100));

  lines.push('G21 G18 G40 G99');
  lines.push('(G28 U0 W0 — в ноль станка; если не нужно, уберите строку)');
  lines.push('G28 U0. W0.');
  lines.push('T0101');
  lines.push('G50 S' + cut.smax);
  lines.push('G96 S' + vc + ' M03');
  if (n) lines.push('(если нет G96: около S' + n + ' на Ø' + smartFmt(dMin) + ')');
  lines.push('G00 X' + g(approach) + ' Z2.000 M08');

  const faceTo = part.settings && part.settings.backCenter ? Math.max(4, (dMin || 10) * 0.3) : -0.8;
  lines.push('(торец)');
  lines.push('G01 Z0.000 F' + g(faceF));
  lines.push('G01 X' + g(faceTo));
  lines.push('G00 Z2.000');
  lines.push('G00 X' + g(approach));

  lines.push('(черновой цикл, U глубины — на радиус)');
  lines.push('G71 U' + g(doc) + ' R0.400');
  lines.push(
    '(чистовой U' +
      g(u) +
      ' — на диаметр, как у Fanuc. Если стойка берёт U на радиус, поставьте U' +
      g(uSide) +
      ')'
  );
  lines.push('G71 P100 Q200 U' + g(u) + ' W0.050 F' + g(cut.feedRough));

  const m0 = prof.moves[0];
  lines.push('N100 G00 X' + g(m0.x));
  lines.push('G01 Z' + g(m0.z));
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

  lines.push('G70 P100 Q200 F' + g(cut.feedFinish));
  lines.push('G00 X' + g(Math.max(80, approach + 20)) + ' Z80.000');

  if (part.hole && part.hole.d != null && Number.isFinite(Number(part.hole.d))) {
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
      }
      const holeVc = Math.max(35, Math.round(((cut.vc * 110) / 140) / 5) * 5);
      const holeDoc = Math.max(0.4, Math.round(cut.doc * 0.65 * 10) / 10);
      const holeFeedR = Math.max(0.06, Math.round(cut.feedRough * 0.67 * 100) / 100);
      const holeFeedF = Math.max(0.04, Math.round(cut.feedFinish * 0.75 * 100) / 100);
      lines.push('(расточка, сверло отдельно)');
      lines.push('T0202');
      lines.push('G96 S' + holeVc + ' M03');
      lines.push('G00 X' + g(Math.max(holeBandMid - 2, 1)) + ' Z2.000');
      lines.push('G71 U' + g(holeDoc) + ' R0.300');
      lines.push('G71 P300 Q400 U-' + g(uHole) + ' W0.050 F' + g(holeFeedR));
      lines.push('N300 G00 X' + g(holeBandMid));
      lines.push('G01 Z-' + g(depth));
      lines.push('N400 G01 X' + g(Math.max(holeBandMid - 1, 0.5)));
      lines.push('G70 P300 Q400 F' + g(holeFeedF));
      lines.push('G00 Z2.000');
      lines.push('G00 X' + g(Math.max(80, approach + 20)) + ' Z80.000');
    }
  }

  emitThreads(lines, part, solved, cut, approach);

  lines.push('M09');
  lines.push('M05');
  lines.push('M30');
  lines.push('%');
  return { text: lines.join('\n'), note: '', solved };
}
