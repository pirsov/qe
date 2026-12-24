// Чертёж ГОСТ 2.109 / 2.307: виды, размеры, надпись, эскизы операций.
// Итоговый лист на бумаге рисует человек. Здесь — всё до этого.

import { solve, smartFmt, fmtDec, grooveSpan, resolveCut } from './model.js';
import { metalById } from './metals.js';
import { threadSpan, threadLabel } from './threads.js';
import { ensureTech, fmtOpNo, analyzeTech, resolveBar } from './route.js';

export const ROUGH_ALLOW = 1;

const SCALES = [
  { n: 5, d: 1 },
  { n: 4, d: 1 },
  { n: 2, d: 1 },
  { n: 1, d: 1 },
  { n: 1, d: 2 },
  { n: 1, d: 2.5 },
  { n: 1, d: 4 },
  { n: 1, d: 5 },
  { n: 1, d: 10 },
];

export function paperMm(format) {
  if (format === 'A3') return { w: 420, h: 297, format: 'A3' };
  return { w: 297, h: 210, format: 'A4' };
}

export function fmtScale(s) {
  if (!s) return '1:1';
  return s.n + ':' + s.d;
}

export function scaleK(s) {
  return s && s.d ? s.n / s.d : 1;
}

function gostMaxD(part) {
  let m = 0;
  for (const s of (part && part.steps) || []) {
    if (s && s.d > m) m = s.d;
  }
  return m;
}

function overallLen(part, solved) {
  if (solved && solved.overall && solved.overall.len > 0) return solved.overall.len;
  if (part && part.overall && part.overall.len > 0) return part.overall.len;
  let sum = 0;
  const steps = (solved && solved.steps) || [];
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] && steps[i].len > 0) sum += steps[i].len;
  }
  return sum;
}

function gostLens(part, solved) {
  return ((part && part.steps) || []).map((s, i) => {
    const st = solved && solved.steps && solved.steps[i];
    if (st && st.len != null && st.len > 0.05) return st.len;
    if (s && s.len > 0) return s.len;
    return 0;
  });
}

function gostRadii(part) {
  return ((part && part.steps) || []).map((s) => (s && s.d > 0 ? s.d / 2 : 0));
}

export function stockSize(part, solved) {
  const plan = analyzeTech(part);
  const bar = resolveBar(part, plan.geom, plan.allow);
  if (bar.d > 0 || bar.len > 0) return { d: bar.d, L: bar.len };
  const d = gostMaxD(part);
  const L = overallLen(part, solved);
  return {
    d: d > 0 ? Math.ceil(d + 3) : 0,
    L: L > 0 ? Math.ceil(L + 6) : 0,
  };
}

export function partVolumeMm3(part, solved) {
  const lens = gostLens(part, solved);
  const rs = gostRadii(part);
  let v = 0;
  for (let i = 0; i < lens.length; i++) {
    if (!(lens[i] > 0) || !(rs[i] > 0)) continue;
    v += Math.PI * rs[i] * rs[i] * lens[i];
  }
  const hole = part && part.hole;
  if (hole && hole.d > 0) {
    const zSum = lens.reduce((a, b) => a + b, 0);
    const depth = hole.through || !(hole.depth > 0) ? zSum : Math.min(hole.depth, zSum);
    v -= Math.PI * (hole.d / 2) * (hole.d / 2) * Math.max(0, depth);
  }
  return Math.max(0, v);
}

export function partMassKg(part, solved, metal) {
  const cm3 = partVolumeMm3(part, solved) / 1000;
  const rho = metal && metal.rho > 0 ? metal.rho : 7.85;
  return (cm3 * rho) / 1000;
}

export function pickScale(len, diam, boxW, boxH) {
  const L = Math.max(len || 0, 1);
  const D = Math.max(diam || 0, 4);
  const w = boxW > 0 ? boxW : 236;
  const h = boxH > 0 ? boxH : 110;
  for (const s of SCALES) {
    const k = s.n / s.d;
    if (L * k <= w && D * k <= h) return s;
  }
  return SCALES[SCALES.length - 1];
}

function gostChamferLegs(ch, maxAxial, maxRadial) {
  if (!ch || !(ch.c > 0)) return null;
  let ang = ch.ang == null ? 45 : Number(ch.ang);
  if (!Number.isFinite(ang) || ang <= 1 || ang >= 89) ang = 45;
  const radial = Math.min(maxRadial, ch.c * Math.tan((ang * Math.PI) / 180));
  const axial = Math.min(maxAxial, ch.c);
  if (!(axial > 0.02) || !(radial > 0.02)) return null;
  return { axial, radial, ang };
}

export function outlineUpper(part, solved) {
  const lens = gostLens(part, solved);
  const rs = gostRadii(part);
  const n = lens.length;
  const pts = [];
  if (!n) return { pts, lens, rs, z0s: [], zSum: 0, rMax: 0 };
  const r0 = rs[0] > 0 ? rs[0] : Math.max(...rs, 4);
  const cL = part.chamferLeft;
  const left = gostChamferLegs(cL, lens[0] * 0.45, Math.max(0.05, r0 - 0.1));
  if (left) {
    pts.push({ z: 0, r: Math.max(0.05, r0 - left.radial) });
    pts.push({ z: left.axial, r: r0 });
  } else {
    pts.push({ z: 0, r: r0 });
  }
  let z = 0;
  const z0s = [];
  for (let i = 0; i < n; i++) {
    z0s.push(z);
    const zNext = z + Math.max(lens[i], 0);
    const r = rs[i] > 0 ? rs[i] : r0;
    const g = part.steps[i] && part.steps[i].groove;
    if (g && g.d > 0 && g.width > 0 && g.d < r * 2 - 0.1) {
      const span = grooveSpan(lens[i], g);
      if (span) {
        const rG = g.d / 2;
        const zG0 = z + span.z0;
        const zG1 = z + span.z1;
        const chL = gostChamferLegs(g.chamferLeft, span.w * 0.4, Math.max(0.05, r - rG - 0.05));
        const chR = gostChamferLegs(g.chamferRight, span.w * 0.4, Math.max(0.05, r - rG - 0.05));
        pts.push({ z: zG0, r });
        if (chL) pts.push({ z: zG0 + chL.axial, r: r - chL.radial });
        pts.push({ z: zG0 + (chL ? chL.axial : 0), r: rG });
        pts.push({ z: zG1 - (chR ? chR.axial : 0), r: rG });
        if (chR) pts.push({ z: zG1 - chR.axial, r: r - chR.radial });
        pts.push({ z: zG1, r });
      }
    }
    if (i < n - 1) {
      const r2 = rs[i + 1] > 0 ? rs[i + 1] : r;
      const drop = Math.abs(r - r2);
      const ch = gostChamferLegs(
        part.steps[i] && part.steps[i].chamfer,
        Math.min(lens[i], lens[i + 1] || lens[i]) * 0.45,
        Math.max(0.05, drop - 0.05)
      );
      const f = part.steps[i] && part.steps[i].fillet > 0 ? part.steps[i].fillet : 0;
      if (ch && drop >= 0.02) {
        if (r > r2) {
          pts.push({ z: zNext - ch.axial, r });
          pts.push({ z: zNext, r: r - ch.radial });
          if (r - ch.radial > r2 + 0.02) pts.push({ z: zNext, r: r2 });
        } else {
          pts.push({ z: zNext, r });
          pts.push({ z: zNext, r: r + ch.radial });
          pts.push({ z: zNext + ch.axial, r: r2 });
        }
      } else if (f > 0.05 && drop >= 0.02) {
        const rad = Math.min(f, drop * 0.9, Math.min(lens[i], lens[i + 1] || lens[i]) * 0.4);
        const steps = 6;
        if (r > r2) {
          pts.push({ z: zNext, r });
          for (let k = 1; k <= steps; k++) {
            const a = (k / steps) * (Math.PI / 2);
            pts.push({ z: zNext + rad * (1 - Math.cos(a)) - rad, r: r2 + rad - rad * Math.sin(a) });
          }
          pts.push({ z: zNext, r: r2 });
        } else {
          pts.push({ z: zNext - rad, r });
          for (let k = 1; k <= steps; k++) {
            const a = (k / steps) * (Math.PI / 2);
            pts.push({ z: zNext - rad + rad * Math.sin(a), r: r + rad - rad * Math.cos(a) });
          }
          pts.push({ z: zNext, r: r2 });
        }
      } else {
        pts.push({ z: zNext, r });
        if (Math.abs(r2 - r) >= 0.02) pts.push({ z: zNext, r: r2 });
      }
    } else {
      const cR = part.chamferRight;
      const right = gostChamferLegs(cR, lens[i] * 0.45, Math.max(0.05, r - 0.1));
      if (right) {
        pts.push({ z: zNext - right.axial, r });
        pts.push({ z: zNext, r: Math.max(0.05, r - right.radial) });
      } else pts.push({ z: zNext, r });
    }
    z = zNext;
  }
  const rMax = Math.max(...rs.filter((x) => x > 0), r0, 4);
  return { pts, lens, rs, z0s, zSum: z, rMax };
}

function clonePart(part) {
  return JSON.parse(JSON.stringify(part));
}

function freezeLens(part, solved) {
  const p = clonePart(part);
  p.steps.forEach((s, i) => {
    const st = solved.steps[i];
    if (!st || st.len == null) return;
    if (s.lenMode === 'rest' || s.len == null || s.lenComputed) {
      s.len = st.len;
      s.lenMode = 'draw';
      if (st.lenSource === 'rest' || s.lenComputed) s.lenComputed = true;
    }
  });
  if (solved.overall && solved.overall.len != null) {
    p.overall = Object.assign({}, p.overall || {}, { len: solved.overall.len });
  }
  return p;
}

function stripFinish(p, spec) {
  if (!spec.hole) p.hole = null;
  if (!spec.chamfer) {
    p.chamferLeft = null;
    p.chamferRight = null;
  }
  for (const s of p.steps) {
    if (!spec.thread) s.thread = null;
    if (!spec.groove) s.groove = null;
    if (!spec.chamfer) s.chamfer = null;
    if (!spec.fillet) s.fillet = null;
    if (spec.noTol) {
      s.tol = null;
      s.lenTol = null;
    }
  }
  if (spec.noTol && p.overall) p.overall.tol = null;
  if (spec.noTol && p.hole) p.hole.tol = null;
  return p;
}

function inflateRough(p, allow) {
  const a = allow > 0 ? allow : ROUGH_ALLOW;
  for (const s of p.steps) {
    if (s.d != null && s.d > 0 && !s.ref) {
      s.d = Math.round((s.d + 2 * a) * 10) / 10;
      s.dDec = 1;
    }
    s.tol = null;
  }
  return p;
}

function stockPart(part, solved) {
  const st = stockSize(part, solved);
  const p = clonePart(part);
  p.steps = [
    {
      id: 'stock',
      d: st.d,
      dDec: 0,
      tol: null,
      ref: false,
      tech: false,
      lenMode: 'draw',
      len: st.L,
      lenDec: 0,
      lenTol: null,
      lenTech: false,
      fillet: null,
      chamfer: null,
      groove: null,
      thread: null,
    },
  ];
  p.overall = { len: st.L, lenDec: 0 };
  p.chamferLeft = null;
  p.chamferRight = null;
  p.hole = null;
  return p;
}

function diamText(s) {
  if (!s || s.d == null) return 'Ø?';
  return 'Ø' + fmtDec(s.d, s.dDec == null ? 1 : s.dDec);
}

function lenText(s, st) {
  if (st && st.len != null) {
    if (st.lenSource === 'rest') return smartFmt(st.len);
    if (s && s.lenComputed) return smartFmt(st.len);
    if (s && s.len != null) return fmtDec(s.len, s.lenDec || 0);
    return smartFmt(st.len);
  }
  if (s && s.len != null) return fmtDec(s.len, s.lenDec || 0);
  return '?';
}

export function collectDims(part, solved, mode) {
  const dims = [];
  const lens = gostLens(part, solved);
  const rs = gostRadii(part);
  let z = 0;
  const z0s = [];
  for (const L of lens) {
    z0s.push(z);
    z += L;
  }
  const zSum = z;
  const finish = mode === 'finish' || mode === 'inspect';
  const rough = mode === 'rough';
  const stock = mode === 'stock';

  if (stock) {
    const s = part.steps[0];
    if (s && s.d > 0) {
      dims.push({
        type: 'diam',
        text: diamText(s),
        z0: 0,
        z1: zSum,
        r: s.d / 2,
        step: 0,
      });
    }
    if (zSum > 0) {
      dims.push({ type: 'overall', text: smartFmt(zSum), z0: 0, z1: zSum, r: rs[0] || 0, step: -1 });
    }
    return dims;
  }

  part.steps.forEach((s, i) => {
    if (!(s && s.d > 0)) return;
    const st = solved.steps[i] || {};
    dims.push({
      type: 'diam',
      text: diamText(s),
      es: finish && s.tol ? s.tol.es : null,
      ei: finish && s.tol ? s.tol.ei : null,
      dec: s.tol && s.tol.dec != null ? s.tol.dec : 3,
      ref: !!s.ref,
      tech: finish && !!s.tech,
      z0: z0s[i],
      z1: z0s[i] + lens[i],
      r: rs[i],
      step: i,
    });
    if (lens[i] > 0.05) {
      dims.push({
        type: 'len',
        text: lenText(s, st),
        es: finish && s.lenTol ? s.lenTol.es : null,
        ei: finish && s.lenTol ? s.lenTol.ei : null,
        dec: s.lenTol && s.lenTol.dec != null ? s.lenTol.dec : 1,
        ref: !!(s.lenComputed || (st.lenSource === 'rest')),
        tech: finish && !!s.lenTech && !s.lenComputed,
        z0: z0s[i],
        z1: z0s[i] + lens[i],
        r: rs[i],
        step: i,
      });
    }
  });

  if (solved.overall && solved.overall.len != null && !stock) {
    const ov = part.overall || {};
    const computed = solved.overall.source === 'sum';
    dims.push({
      type: 'overall',
      text: computed ? smartFmt(solved.overall.len) : fmtDec(ov.len, ov.lenDec || 0),
      es: computed ? (solved.overall.tol && solved.overall.tol.es) : ov.tol ? ov.tol.es : null,
      ei: computed ? (solved.overall.tol && solved.overall.tol.ei) : ov.tol ? ov.tol.ei : null,
      dec: 1,
      ref: computed || !!ov.ref,
      tech: !!ov.tech && !computed,
      z0: 0,
      z1: zSum,
      r: Math.max(...rs, 0),
      step: -1,
    });
  }

  if (finish || mode === 'op') {
    if (part.chamferLeft && part.chamferLeft.c > 0) {
      const ang = part.chamferLeft.ang == null ? 45 : part.chamferLeft.ang;
      dims.push({
        type: 'chamfer',
        text: fmtDec(part.chamferLeft.c, part.chamferLeft.cDec || 0) + '×' + fmtDec(ang, 0) + '°',
        z0: 0,
        z1: 0,
        r: rs[0],
        step: 0,
        side: 'left',
      });
    }
    if (part.chamferRight && part.chamferRight.c > 0) {
      const ang = part.chamferRight.ang == null ? 45 : part.chamferRight.ang;
      const last = part.steps.length - 1;
      dims.push({
        type: 'chamfer',
        text: fmtDec(part.chamferRight.c, part.chamferRight.cDec || 0) + '×' + fmtDec(ang, 0) + '°',
        z0: zSum,
        z1: zSum,
        r: rs[last],
        step: last,
        side: 'right',
      });
    }
    part.steps.forEach((s, i) => {
      if (s.chamfer && s.chamfer.c > 0) {
        const ang = s.chamfer.ang == null ? 45 : s.chamfer.ang;
        dims.push({
          type: 'chamfer',
          text: fmtDec(s.chamfer.c, s.chamfer.cDec || 0) + '×' + fmtDec(ang, 0) + '°',
          z0: z0s[i] + lens[i],
          z1: z0s[i] + lens[i],
          r: Math.min(rs[i], rs[i + 1] || rs[i]),
          step: i,
          side: 'right',
        });
      }
      if (s.fillet > 0) {
        dims.push({
          type: 'fillet',
          text: 'R' + fmtDec(s.fillet, s.filletDec == null ? 1 : s.filletDec),
          z0: z0s[i] + lens[i],
          z1: z0s[i] + lens[i],
          r: Math.min(rs[i], rs[i + 1] || rs[i]),
          step: i,
        });
      }
      const g = s.groove;
      if (g && g.width > 0) {
        const span = grooveSpan(lens[i], g);
        if (span) {
          dims.push({
            type: 'grooveW',
            text: fmtDec(g.width, g.widthDec || 0),
            z0: z0s[i] + span.z0,
            z1: z0s[i] + span.z1,
            r: rs[i],
            step: i,
          });
          if (g.d > 0) {
            dims.push({
              type: 'grooveD',
              text: 'Ø' + fmtDec(g.d, g.dDec == null ? 1 : g.dDec),
              z0: z0s[i] + span.z0,
              z1: z0s[i] + span.z1,
              r: g.d / 2,
              step: i,
            });
          }
        }
      }
      if (s.thread && s.thread.d > 0) {
        const span = threadSpan(lens[i], s.thread);
        if (span) {
          dims.push({
            type: 'thread',
            text: threadLabel(s.thread) + (s.thread.hand === 'lh' ? ' LH' : ''),
            z0: z0s[i] + span.z0,
            z1: z0s[i] + span.z1,
            r: rs[i],
            step: i,
          });
        }
      }
    });
    const hole = part.hole;
    if (hole && hole.d > 0) {
      const depth = hole.through || !(hole.depth > 0) ? zSum : Math.min(hole.depth, zSum);
      const zA = hole.from === 'left' || hole.through ? 0 : zSum - depth;
      const zB = hole.from === 'right' && !hole.through ? zSum : hole.through ? zSum : depth;
      dims.push({
        type: 'hole',
        text: 'Ø' + fmtDec(hole.d, hole.dDec == null ? 1 : hole.dDec) + (hole.through ? '' : '×' + smartFmt(depth)),
        z0: zA,
        z1: zB,
        r: hole.d / 2,
        step: hole.step || 0,
      });
    }
  }

  if (rough) {
    return dims.filter((d) => d.type === 'diam' || d.type === 'len' || d.type === 'overall');
  }
  return dims;
}

export function finishNotes(part, solved, metal, ops) {
  const notes = [];
  const anyRef =
    (part.steps || []).some((s) => s.ref || s.lenComputed) ||
    (solved.steps || []).some((s) => s.lenSource === 'rest') ||
    (solved.overall && solved.overall.source === 'sum');
  if (anyRef) notes.push('* Размеры для справок.');
  notes.push('Неуказанные пред. откл. размеров: H14, h14, ±IT14/2.');
  const hasFillet = (part.steps || []).some((s) => s.fillet > 0);
  if (hasFillet) notes.push('Неуказанные радиусы скруглений 0,2…0,4 мм.');
  const hasCh = !!(part.chamferLeft || part.chamferRight || (part.steps || []).some((s) => s.chamfer && s.chamfer.c > 0));
  if (hasCh) notes.push('Неуказанные фаски 0,5×45°.');
  const heat = (ops || []).find((o) => o.kind === 'heat');
  if (heat) {
    const hb = metal && metal.hb ? ' Твёрдость HB ' + metal.hb + '.' : '';
    notes.push((heat.title || 'Термообработка') + '.' + hb);
  }
  if (part.settings && part.settings.backCenter) {
    notes.push('Отверстия центровые А ГОСТ 14034.');
  }
  const th = (part.steps || []).find((s) => s.thread && s.thread.d > 0);
  if (th) notes.push('Резьба ' + threadLabel(th.thread) + '. Сбег и фаска по ГОСТ 10549.');
  const cut = resolveCut(part);
  if (cut && cut.ra > 0) {
    notes.push('Шероховатость чистовых поверхностей Ra ' + smartFmt(cut.ra) + '.');
  }
  return notes;
}

function specAfter(ops, index) {
  const op = ops[index];
  const before = ops.slice(0, index + 1);
  const turnDone = before.filter((o) => o.kind === 'turn').length;
  const drillDone = before.some((o) => o.kind === 'drill');
  const threadDone = before.some((o) => o.kind === 'thread');
  const laterDrill = ops.slice(index + 1).some((o) => o.kind === 'drill');
  const laterThread = ops.slice(index + 1).some((o) => o.kind === 'thread');
  const laterTurn = ops.slice(index + 1).some((o) => o.kind === 'turn');

  if (op.kind === 'stock') {
    return { body: 'stock', hole: false, thread: false, groove: false, chamfer: false, fillet: false, dims: 'stock', noTol: true };
  }
  if (op.kind === 'turn') {
    const finish = !laterTurn;
    return {
      body: finish ? 'finish' : 'rough',
      hole: drillDone && !laterDrill,
      thread: threadDone && !laterThread,
      groove: finish,
      chamfer: finish,
      fillet: finish,
      dims: finish ? 'finish' : 'rough',
      noTol: !finish,
    };
  }
  if (op.kind === 'heat') {
    const body = turnDone >= 2 || (turnDone >= 1 && !laterTurn) ? 'finish' : turnDone ? 'rough' : 'stock';
    return { body, hole: false, thread: false, groove: false, chamfer: false, fillet: false, dims: 'none', noTol: true };
  }
  if (op.kind === 'drill') {
    return {
      body: 'finish',
      hole: true,
      thread: threadDone && !laterThread,
      groove: true,
      chamfer: true,
      fillet: true,
      dims: 'finish',
      noTol: false,
    };
  }
  if (op.kind === 'thread') {
    return { body: 'finish', hole: drillDone, thread: true, groove: true, chamfer: true, fillet: true, dims: 'finish', noTol: false };
  }
  if (op.kind === 'grind' || op.kind === 'inspect') {
    return { body: 'finish', hole: true, thread: true, groove: true, chamfer: true, fillet: true, dims: 'finish', noTol: false };
  }
  const body = turnDone ? (laterTurn ? 'rough' : 'finish') : 'stock';
  return {
    body,
    hole: drillDone,
    thread: threadDone,
    groove: body === 'finish',
    chamfer: body === 'finish',
    fillet: body === 'finish',
    dims: 'none',
    noTol: true,
  };
}

export function stagePart(part, solved, spec) {
  if (spec.body === 'stock') return stockPart(part, solved);
  let p = freezeLens(part, solved);
  p = stripFinish(p, spec);
  if (spec.body === 'rough') {
    const a = (part && analyzeTech(part).allow.rough) || ROUGH_ALLOW;
    p = inflateRough(p, a);
  }
  return p;
}

function pageNotes(op, spec, part, solved, metal, ops) {
  if (!op) return finishNotes(part, solved, metal, ops);
  const notes = [];
  if (op.text) notes.push(op.text);
  if (spec.body === 'rough' && op.kind === 'turn') {
    const a = analyzeTech(part).allow.rough || ROUGH_ALLOW;
    notes.push('Припуск ' + smartFmt(a) + ' мм на сторону. Допуски на чистовую.');
  }
  if (spec.dims === 'none') notes.push('Размеры на этом эскизе не выдерживать — см. чертёж детали.');
  return notes.slice(0, 8);
}

export function drawingName(part) {
  if (part && part.drawing && part.drawing.name) return part.drawing.name;
  return 'Вал';
}

export function drawingCode(part) {
  if (part && part.drawing && part.drawing.code) return part.drawing.code;
  return '';
}

export function materialLine(metal) {
  if (!metal) return 'Сталь';
  const gost = metal.gost ? ' ГОСТ ' + metal.gost : '';
  return (metal.name || metal.mark || 'Сталь') + gost;
}

export function buildGostSet(part, opt) {
  const solved = solve(part);
  const metal = metalById(part && part.settings && part.settings.metal) || metalById('st45');
  const tech = ensureTech(part);
  const ops = tech.ops || [];
  const format = (opt && opt.format) || (part.drawing && part.drawing.format) || 'A4';
  const paper = paperMm(format);
  const stampH = 55;
  const frameL = 20;
  const frame = 5;
  const innerW = paper.w - frameL - frame;
  const innerH = paper.h - frame * 2;
  const viewW = innerW - 16;
  const viewH = innerH - stampH - 18;
  const L = overallLen(part, solved);
  const D = gostMaxD(part);
  const scale = (opt && opt.scale) || pickScale(L, D, viewW - 20, viewH - 28);
  const mass = partMassKg(part, solved, metal);
  const name = drawingName(part);
  const code = drawingCode(part);
  const material = materialLine(metal);
  const notes = finishNotes(part, solved, metal, ops);
  const finishDims = collectDims(part, solved, 'finish');
  const pages = [];

  pages.push({
    kind: 'part',
    id: 'part',
    chip: 'Деталь',
    title: name,
    subtitle: 'Чертёж детали',
    viewPart: part,
    viewSolved: solved,
    dims: finishDims,
    notes,
    showEnd: !!(part.hole && part.hole.d > 0),
  });

  ops.forEach((op, i) => {
    const spec = specAfter(ops, i);
    const vp = stagePart(part, solved, spec);
    const vs = solve(vp);
    const mode = spec.dims === 'none' ? 'rough' : spec.dims;
    const dims = spec.dims === 'none' ? [] : collectDims(vp, vs, mode);
    pages.push({
      kind: 'op',
      id: op.id,
      chip: fmtOpNo(i),
      no: fmtOpNo(i),
      title: op.title || 'Операция',
      subtitle: 'Эскиз оп. ' + fmtOpNo(i),
      shop: op.shop || '',
      op,
      spec,
      viewPart: vp,
      viewSolved: vs,
      dims,
      notes: pageNotes(op, spec, part, solved, metal, ops),
      showEnd: !!(spec.hole && vp.hole && vp.hole.d > 0),
    });
  });

  const pipeline = [
    { id: 'format', title: 'Формат', done: (paper.format === 'A3' ? 'А3' : 'А4') + ' горизонтальный' },
    { id: 'scale', title: 'Масштаб', done: 'М ' + fmtScale(scale) },
    { id: 'view', title: 'Виды', done: pages[0].showEnd ? 'Главный и слева' : 'Главный вид' },
    { id: 'dims', title: 'Размеры', done: finishDims.length + ' с модели' },
    { id: 'stamp', title: 'Надпись', done: material + (mass > 0 ? ', ' + smartFmt(Math.round(mass * 100) / 100) + ' кг' : '') },
    { id: 'tt', title: 'ТТ', done: notes.length + ' пункта' },
    { id: 'ops', title: 'Эскизы', done: ops.length ? ops.length + ' операций' : 'нет маршрута' },
  ];

  return {
    format: paper.format,
    paper,
    scale,
    name,
    code,
    material,
    mass,
    metal,
    pipeline,
    pages,
    part,
    solved,
  };
}
