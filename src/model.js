// Расчёт ступенчатого вала по тем размерам, которые стоят на чертеже.
// Недостающая длина — один остаток. Допуски не выдумываются.

import { threadGeom, threadSpan, threadLabel, parseThreadText, specToThread } from './threads.js';
import { metalById } from './metals.js';
import { barFitsSpindle } from './izh.js';

const UM = 1000;

export function toUm(mm) {
  if (mm == null || !Number.isFinite(Number(mm))) return null;
  return Math.round(Number(mm) * UM);
}

export function fromUm(um) {
  if (um == null) return null;
  return um / UM;
}

export function smartFmt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const neg = n < -1e-9;
  const um = Math.round(Math.abs(n) * UM);
  let s = (um / UM).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  s = s.replace('.', ',');
  if (s === '') s = '0';
  return (neg ? '−' : '') + s;
}

export function inferDec(n) {
  if (n == null || !Number.isFinite(Number(n))) return 0;
  const um = Math.abs(Math.round(Number(n) * UM));
  if (um % 1000 === 0) return 0;
  if (um % 100 === 0) return 1;
  if (um % 10 === 0) return 2;
  return 3;
}

// Пруток под наибольший Ø: припуск с двух сторон и запас на биение, не меньше 3 мм по диаметру.
export function suggestBarDiameter(dMax, roughAllow) {
  if (!(dMax > 0) || !Number.isFinite(Number(dMax))) return 0;
  const rough = roughAllow > 0 ? Number(roughAllow) : 1;
  const extra = 2 * rough + 1;
  return Math.ceil(Number(dMax) + Math.max(3, extra));
}

function gostChamfer(d) {
  if (d == null || !(d > 0)) return 1;
  if (d <= 3) return 0.2;
  if (d <= 6) return 0.4;
  if (d <= 10) return 0.6;
  if (d <= 18) return 1;
  if (d <= 30) return 1.5;
  if (d <= 50) return 2;
  if (d <= 80) return 2.5;
  if (d <= 120) return 3;
  return 4;
}

function snapChamfer(c) {
  if (!(c > 0) || !Number.isFinite(c)) c = 1;
  c = Math.round(c * 10) / 10;
  if (c < 0.2) c = 0.2;
  return { c, cDec: inferDec(c) > 1 ? 1 : inferDec(c) };
}

export function chamferFromDims(d1, d2, angDeg) {
  let ang = angDeg == null ? 45 : Number(angDeg);
  if (!Number.isFinite(ang) || ang < 10 || ang > 80) ang = 45;
  const tan = Math.tan((ang * Math.PI) / 180);
  let c;
  if (d1 != null && d2 != null && Math.abs(d1 - d2) >= 0.15) {
    c = Math.abs(d1 - d2) / 2 / tan;
  } else {
    c = gostChamfer(d1 != null ? d1 : d2);
    if (Math.abs(tan - 1) > 0.02) c = c / tan;
  }
  const snapped = snapChamfer(c);
  return { c: snapped.c, cDec: snapped.cDec, ang, angDec: 0 };
}

export function grooveSpan(stepLen, groove) {
  if (!groove || !(groove.width > 0) || !(stepLen > 0.2)) return null;
  const w = Math.min(Number(groove.width), stepLen * 0.95);
  if (!(w > 0.15)) return null;
  const off = groove.offset != null && groove.offset > 0 ? Number(groove.offset) : 0;
  let z0;
  let z1;
  if (groove.from === 'left') {
    z0 = Math.min(off, Math.max(0, stepLen - w));
    z1 = z0 + w;
  } else {
    z1 = Math.max(w, stepLen - off);
    z0 = z1 - w;
  }
  if (z0 < 0) {
    z1 -= z0;
    z0 = 0;
  }
  if (z1 > stepLen) {
    z0 -= z1 - stepLen;
    z1 = stepLen;
  }
  if (z0 < 0) z0 = 0;
  if (!(z1 - z0 > 0.15)) return null;
  return { z0, z1, w: z1 - z0 };
}

export function newGroove(step) {
  let d = null;
  if (step && step.d != null && step.d > 2) {
    d = Math.round((step.d - 2) * 10) / 10;
    if (!(d > 0.8)) d = Math.round(step.d * 0.7 * 10) / 10;
  }
  let width = 3;
  if (step && step.len > 0) width = Math.min(3, Math.max(1, Math.round(step.len * 0.2 * 10) / 10));
  return {
    d,
    dDec: 1,
    tol: null,
    width,
    widthDec: width % 1 === 0 ? 0 : 1,
    from: 'right',
    offset: 0,
    offsetDec: 1,
    chamferLeft: null,
    chamferRight: null,
  };
}

export function grooveChamferDraft(step, ang) {
  const g = step && step.groove;
  const depth = g && g.d != null && step.d != null ? Math.abs(step.d - g.d) / 2 : 0.4;
  const cap = g && g.width > 0 ? g.width * 0.3 : 0.4;
  let c = Math.min(0.3, depth * 0.8, cap);
  if (!(c > 0)) c = 0.2;
  return { ...snapChamfer(c), ang: ang == null ? 45 : ang, angDec: 0 };
}

export function holeDepthFrom(part, index, from, solved) {
  const steps = part.steps || [];
  const n = steps.length;
  if (!n) return { depth: null, depthDec: 0 };
  const i = Math.max(0, Math.min(index | 0, n - 1));
  const side = from === 'left' ? 'left' : 'right';
  const lens = steps.map((s, k) => {
    const L = solved && solved.steps[k] && solved.steps[k].len;
    if (L != null && L > 0) return L;
    return s.len != null && s.len > 0 ? s.len : null;
  });
  const used = side === 'left' ? lens.slice(0, i + 1) : lens.slice(i);
  if (used.length && used.every((x) => x != null && x > 0)) {
    const depth = Math.round(used.reduce((a, b) => a + b, 0) * UM) / UM;
    return { depth, depthDec: inferDec(depth) };
  }
  return { depth: null, depthDec: 0 };
}

export function holeForStep(part, index, solved) {
  const steps = part.steps || [];
  const n = steps.length;
  const i = Math.max(0, Math.min(index | 0, Math.max(0, n - 1)));
  const from = i <= 0 ? 'left' : i >= n - 1 ? 'right' : i >= n / 2 ? 'right' : 'left';
  const { depth, depthDec } = holeDepthFrom(part, i, from, solved);
  return {
    d: null,
    dDec: 1,
    tol: null,
    depth,
    depthDec,
    through: false,
    from,
    step: i,
  };
}

function bumpHole(part, fromIndex) {
  if (part.hole && part.hole.step != null && part.hole.step >= fromIndex) part.hole.step += 1;
}

export function turnDown(part, index, spec, solved) {
  const steps = part.steps || [];
  const n = steps.length;
  if (!n) return { error: 'Нет ступени.' };
  const i = Math.max(0, Math.min(index | 0, n - 1));
  const parent = steps[i];
  const d = spec && spec.d != null ? Number(spec.d) : null;
  const len = spec && spec.len != null ? Number(spec.len) : null;
  if (!(d > 0)) return { error: 'Введите Ø проточки.' };
  if (!(len > 0.15)) return { error: 'Введите длину проточки.' };
  if (parent.d != null && d >= parent.d - 0.02) {
    return { error: 'Проточить — в минус: Ø должен быть меньше Ø' + smartFmt(parent.d) + '.' };
  }
  let parentLen = null;
  if (parent.lenMode === 'rest') {
    parentLen = solved && solved.steps[i] && solved.steps[i].len;
  } else if (parent.len != null && parent.len > 0) {
    parentLen = parent.len;
  }
  if (parentLen != null && len >= parentLen - 0.15) {
    return {
      error:
        'Длина проточки ' +
        smartFmt(len) +
        ' не меньше ступени ' +
        smartFmt(parentLen) +
        '. Укоротите проточку.',
    };
  }
  if (parentLen == null && parent.lenMode !== 'rest') {
    const otherRest = steps.some((s, k) => k !== i && s.lenMode === 'rest');
    if (otherRest) {
      return { error: 'Впишите длину этой ступени с чертежа или снимите «остаток» с другой.' };
    }
  }
  const from = spec.from === 'left' ? 'left' : 'right';
  const child = newStep(part);
  child.d = d;
  child.dDec = spec.dDec == null ? inferDec(d) : spec.dDec;
  child.len = len;
  child.lenDec = spec.lenDec == null ? inferDec(len) : spec.lenDec;
  child.lenMode = 'draw';
  child.lenComputed = true;
  if (spec.tol) child.tol = { es: spec.tol.es, ei: spec.tol.ei, dec: spec.tol.dec == null ? 1 : spec.tol.dec };
  if (spec.lenTol) child.lenTol = { es: spec.lenTol.es, ei: spec.lenTol.ei, dec: spec.lenTol.dec == null ? 1 : spec.lenTol.dec };
  if (parent.lenMode === 'rest') {
    parent.len = null;
  } else if (parent.len != null && parent.len > 0) {
    parent.len = Math.round((parent.len - len) * UM) / UM;
    parent.lenDec = Math.max(parent.lenDec || 0, child.lenDec);
  } else {
    parent.lenMode = 'rest';
    parent.len = null;
  }
  if (from === 'right') {
    child.chamfer = parent.chamfer;
    child.fillet = parent.fillet;
    child.filletDec = parent.filletDec;
    parent.chamfer = null;
    parent.fillet = null;
    steps.splice(i + 1, 0, child);
    bumpHole(part, i + 1);
    return { index: i + 1 };
  }
  steps.splice(i, 0, child);
  bumpHole(part, i);
  return { index: i };
}

export function fmtDec(n, dec) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  const neg = n < -1e-9;
  const d = dec == null ? inferDec(n) : dec;
  const s = Math.abs(n).toFixed(d).replace('.', ',');
  return (neg ? '−' : '') + s;
}

export function fmtDev(n, dec) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  if (Math.abs(n) < 5e-7) return '0';
  const d = dec == null ? inferDec(n) : dec;
  return (n > 0 ? '+' : '−') + fmtDec(Math.abs(n), d);
}

export function parseEntry(buf) {
  if (buf == null) return { ok: false, empty: true };
  const t = String(buf).trim().replace(',', '.');
  if (t === '') return { ok: true, empty: true, n: null, dec: 0 };
  const sign = t[0] === '+' || t[0] === '-' || t[0] === '−' ? t[0] : '';
  const body = sign ? t.slice(1) : t;
  const normSign = sign === '−' ? '-' : sign;
  if (body === '' || body === '.') return { ok: true, partial: true, n: null, dec: 0 };
  if (!/^\d*\.?\d*$/.test(body)) return { ok: false };
  const dec = body.includes('.') ? (body.split('.')[1] || '').length : 0;
  const numBody = body.endsWith('.') ? body.slice(0, -1) : body;
  if (numBody === '' || numBody === '.') return { ok: true, partial: true, n: null, dec: 0 };
  const n = Number(normSign + numBody);
  if (!Number.isFinite(n)) return { ok: false };
  return { ok: true, n, dec, partial: body.endsWith('.') };
}

const IT_BOUNDS = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500];
const IT = {
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
};

export function itMm(d, grade) {
  const row = IT[grade];
  if (!row || d == null || !Number.isFinite(d) || d <= 0) return null;
  const i = IT_BOUNDS.findIndex((b) => d <= b + 1e-9);
  if (i < 0) return null;
  return row[i] / 1000;
}

export function fitTol(d, code) {
  const m = String(code || '').trim().match(/^([hH])(\d+)$/);
  if (!m) return null;
  const grade = Number(m[2]);
  const it = itMm(d, grade);
  if (it == null) return null;
  const dec = Math.max(inferDec(it), 3);
  if (m[1] === 'H') return { es: it, ei: 0, dec };
  return { es: 0, ei: -it, dec };
}

function pos(v, fallback) {
  return v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback;
}

export function sigmaFromInput(n, unit) {
  if (!(n > 0)) return null;
  // В цехе 1 кгс/мм² считают как 10 МПа (60 кгс ≈ сталь 45).
  if (unit === 'kgf') return Math.round(n * 10);
  return Math.round(n);
}

export function sigmaToInput(mpa, unit) {
  if (!(mpa > 0)) return '';
  if (unit === 'kgf') return Math.round((mpa / 10) * 10) / 10;
  return Math.round(mpa);
}

export function feedForRa(raUm, noseR) {
  const r = pos(noseR, 0.4);
  const ra = Math.max(0.4, Number(raUm) || 0.8);
  // Ra ≈ S² / (32 R), перевод в мкм: S = sqrt(Ra_мкм · R / 31,25).
  return Math.round(Math.sqrt((ra * r) / 31.25) * 100) / 100;
}

export function raUmFromFeed(f, noseR) {
  const r = pos(noseR, 0.4);
  const ff = Number(f);
  if (!(ff > 0) || !(r > 0)) return null;
  return Math.round(((31.25 * ff * ff) / r) * 10) / 10;
}

export function raRow(um) {
  const n = Number(um);
  if (!(n > 0)) return 1.6;
  const row = [0.4, 0.8, 1.6, 3.2, 6.3, 12.5];
  let best = row[0];
  for (const v of row) {
    if (Math.abs(v - n) < Math.abs(best - n)) best = v;
  }
  return best;
}

export function raWill(cut) {
  const ra = cut && Number(cut.ra);
  if (!(ra > 0)) return '';
  const f = smartFmt(cut.feedFinish);
  const r = smartFmt(cut.noseR || 0.4);
  let t = 'Получится Ra ' + smartFmt(ra) + ' при F ' + f + ' и R' + r;
  if (ra > 1.6) t += ' — грубо для чистовой, снизьте подачу';
  return t;
}

export function raShort(cut) {
  const ra = cut && Number(cut.ra);
  if (!(ra > 0)) return '';
  return 'получится Ra ' + smartFmt(ra);
}

export function optimalCut(sigma, k, noseR) {
  const s = Math.max(120, Math.min(1600, Number(sigma) || 600));
  const kk = Number.isFinite(Number(k)) && Number(k) > 0.05 ? Number(k) : 1;
  const hardness = s / 600;
  let vc = (150 * kk) / Math.pow(hardness, 0.55);
  let doc = 1.2 * Math.pow(1 / hardness, 0.35) * Math.sqrt(Math.min(kk, 1.4));
  let feedR = 0.18 * Math.pow(1 / hardness, 0.4) * Math.pow(Math.min(kk, 1.5), 0.3);
  const nose = pos(noseR, 0.4);
  let feedF = feedForRa(0.8, nose);
  if (hardness > 1.15) feedF = Math.max(0.04, Math.round(feedF * Math.pow(1 / hardness, 0.12) * 100) / 100);
  if (kk >= 1.6) feedF = Math.max(0.04, Math.round(feedF * 0.92 * 100) / 100);
  vc = Math.max(35, Math.min(420, vc));
  doc = Math.max(0.4, Math.min(2.8, doc));
  if (doc < nose * 1.2) doc = nose * 1.5;
  feedR = Math.max(0.08, Math.min(0.42, feedR));
  feedF = Math.max(0.04, Math.min(feedForRa(0.8, nose), feedF));
  return {
    vc: Math.round(vc / 5) * 5,
    doc: Math.round(doc * 10) / 10,
    feedRough: Math.round(feedR * 100) / 100,
    feedFinish: Math.round(feedF * 100) / 100,
  };
}

function metalYoung(metal) {
  const g = metal && metal.group;
  if (g === 'al') return 71000;
  if (g === 'cu') return 110000;
  if (g === 'ti') return 114000;
  if (g === 'cast') return 110000;
  return 210000;
}

function Icyl(d) {
  const x = Math.max(2, Number(d) || 2);
  return (Math.PI * Math.pow(x, 4)) / 64;
}

function flexSpans(part) {
  const steps = (part && part.steps) || [];
  const n = steps.length;
  if (!n) return [];
  const lens = new Array(n).fill(null);
  let known = 0;
  let miss = 0;
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    if (s && s.len > 0 && s.lenMode !== 'rest') {
      lens[i] = Number(s.len);
      known += lens[i];
    } else miss += 1;
  }
  const overall = part.overall && part.overall.len > 0 ? Number(part.overall.len) : null;
  if (miss) {
    const fill = overall != null && overall > known ? (overall - known) / miss : 20;
    for (let i = 0; i < n; i++) if (!(lens[i] > 0)) lens[i] = Math.max(4, fill);
  }
  const chuckRight = !!(part.settings && part.settings.chuck === 'right');
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(i);
  const order = chuckRight ? idx.slice().reverse() : idx;
  const out = [];
  for (const i of order) {
    const d = steps[i] && steps[i].d > 0 ? Number(steps[i].d) : 0;
    if (!(d > 0) || !(lens[i] > 0)) continue;
    out.push({ d, len: lens[i], i });
  }
  return out;
}

function spanAt(spans, x) {
  let a = 0;
  for (const s of spans) {
    if (x <= a + s.len + 1e-6) return s;
    a += s.len;
  }
  return spans[spans.length - 1];
}

function flexMoment(x, a, L, F, center) {
  if (!center) return F * Math.max(0, L - x);
  const b = L - a;
  if (x <= a) return ((F * b) / L) * x;
  return ((F * a) / L) * (L - x);
}

function cuttingForce(probe, metal, sigma) {
  const t = Math.max(0.2, probe && probe.doc ? probe.doc : 1.2);
  const f = Math.max(0.04, probe && probe.feedRough ? probe.feedRough : 0.18);
  const kk = metal && metal.k > 0.05 ? metal.k : 1;
  const kc = 2000 * Math.pow((sigma || 600) / 600, 0.7) / Math.pow(kk, 0.2);
  const Ft = kc * t * f;
  return { Ft, Fr: 0.42 * Ft, Fa: 0.22 * Ft, kc };
}

function flexReport(spans, center, metal, sigma, probe) {
  const L = spans.reduce((a, s) => a + s.len, 0);
  const Dmin = Math.min(...spans.map((s) => s.d));
  const Dmax = Math.max(...spans.map((s) => s.d));
  const E = metalYoung(metal);
  const G = E / 2.6;
  const force = cuttingForce(probe, metal, sigma);
  const loadAt = center ? L * 0.58 : L;
  const N = 40;
  const dx = L / N;
  let energy = 0;
  let phi = 0;
  const Mt = force.Ft * (spanAt(spans, loadAt).d / 2);
  let Imin = Infinity;
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * dx;
    const s = spanAt(spans, x);
    const I = Icyl(s.d);
    if (I < Imin) Imin = I;
    const M = flexMoment(x, loadAt, L, force.Fr, center);
    const dM = flexMoment(x, loadAt, L, 1, center);
    energy += ((M * dM) / I) * dx;
    if (x <= loadAt) {
      const Ip = I * 2;
      phi += (Mt * dx) / (G * Ip);
    }
  }
  const bend = energy / E;
  const rCut = spanAt(spans, loadAt).d / 2;
  const twist = phi * rCut;
  const mu = center ? 0.8 : 2;
  const Pcr = (Math.PI * Math.PI * E * Imin) / Math.pow(mu * L, 2);
  const Pax = force.Fa + (center ? 70 : 0);
  const buckle = Pcr > 1 ? Pax / Pcr : 0;
  const compliance = force.Fr > 1 ? bend / force.Fr : 0;
  const ld = Dmin > 0 ? L / Dmin : 0;
  const chatter = compliance > 0.0008 || (!center && ld > 8) || (center && ld > 14);
  const allowBend = center ? 0.05 : 0.03;
  const allowTwist = 0.025;
  let need = 1;
  if (bend > allowBend) need = Math.min(need, allowBend / bend);
  if (twist > allowTwist) need = Math.min(need, allowTwist / twist);
  if (buckle > 0.4) need = Math.min(need, 0.4 / buckle);
  let level = 'none';
  const score = Math.max(bend / allowBend, twist / allowTwist, buckle / 0.4, chatter ? 1.15 : 0);
  if (score >= 2) level = 'high';
  else if (score >= 1.05) level = 'mid';
  else if (score >= 0.45) level = 'low';
  const kinds = [];
  if (bend > 0.015) kinds.push({ id: 'bend', name: 'изгиб', mm: Math.round(bend * 1000) / 1000 });
  if (twist > 0.008) kinds.push({ id: 'torsion', name: 'кручение', mm: Math.round(twist * 1000) / 1000 });
  if (buckle >= 0.2) kinds.push({ id: 'buckle', name: 'продольный изгиб', ratio: Math.round(buckle * 100) / 100 });
  if (chatter) kinds.push({ id: 'chatter', name: 'вибрация' });
  return {
    L,
    Dmin,
    Dmax,
    ld,
    center,
    bend: Math.round(bend * 1000) / 1000,
    twist: Math.round(twist * 1000) / 1000,
    buckle: Math.round(buckle * 100) / 100,
    chatter,
    compliance,
    forceScale: Math.max(0.2, Math.min(1, need)),
    level,
    kinds,
    allowBend,
  };
}

function flexNotes(rep, derated, base, cut) {
  if (!rep) return '';
  const bits = [];
  bits.push(
    'Вылет ' +
      smartFmt(rep.L) +
      ' мм на Ø' +
      smartFmt(rep.Dmin) +
      ', L/D ' +
      smartFmt(Math.round(rep.ld * 10) / 10) +
      (rep.center ? ', задний центр' : ', без центра') +
      '.'
  );
  const ks = [];
  if (rep.bend > 0.02) ks.push('отгиб ~' + smartFmt(rep.bend) + ' мм');
  if (rep.twist > 0.01) ks.push('кручение ~' + smartFmt(rep.twist) + ' мм');
  if (rep.buckle >= 0.25) ks.push('продольный изгиб');
  if (rep.chatter) ks.push('вибрация');
  if (ks.length) {
    const s = ks.join(', ');
    bits.push(s.charAt(0).toUpperCase() + s.slice(1) + '.');
  }
  const tChanged = cut.doc < base.doc - 0.04 || cut.feedRough < base.feedRough - 0.008;
  const vChanged = cut.vc < base.vc - 4;
  if (tChanged) {
    bits.push(
      't ' +
        smartFmt(cut.doc) +
        ' и F ' +
        smartFmt(cut.feedRough) +
        ' вместо ' +
        smartFmt(base.doc) +
        ' / ' +
        smartFmt(base.feedRough) +
        ' — иначе уведёт.'
    );
  } else if (vChanged) {
    bits.push('Vc ' + cut.vc + ' вместо ' + base.vc + ' — иначе вибрация.');
  } else if (rep.level === 'mid' || rep.level === 'high') {
    bits.push('При этом режиме деталь отжимает — снизьте t или поставьте центр.');
  }
  if (!rep.center && (rep.level === 'mid' || rep.level === 'high')) bits.push('Поставьте задний центр.');
  if (rep.center && rep.chatter && rep.ld > 12) bits.push('Люнет на тонкой шейке.');
  return bits.join(' ');
}

export function workFlex(part, probe, opt) {
  const base = {
    vc: probe.vc,
    doc: probe.doc,
    feedRough: probe.feedRough,
    feedFinish: probe.feedFinish,
  };
  const st = (part && part.settings) || {};
  const metal = metalById(st.metal) || metalById('st45');
  let sigma = Number(st.sigma);
  if (!(sigma > 0)) sigma = metal ? metal.sigma : 600;
  const spans = flexSpans(part);
  const freeze = !!(opt && opt.freeze);
  if (!spans.length) {
    return { ok: false, level: 'none', derated: false, kinds: [], notes: '', cut: base, table: base, mm: 0 };
  }
  const L = spans.reduce((a, s) => a + s.len, 0);
  if (!(L > 8)) {
    return { ok: false, level: 'none', derated: false, kinds: [], notes: '', cut: base, table: base, mm: 0 };
  }
  const center = !!st.backCenter;
  let cut = { ...base };
  let rep = flexReport(spans, center, metal, sigma, cut);
  if (!freeze) {
    if (rep.chatter) cut.vc = Math.max(35, Math.round((cut.vc * (center ? 0.9 : 0.82)) / 5) * 5);
    for (let pass = 0; pass < 4; pass++) {
      if (rep.forceScale >= 0.97) break;
      const s = Math.sqrt(rep.forceScale);
      cut = {
        vc: cut.vc,
        doc: Math.max(0.3, Math.round(cut.doc * s * 10) / 10),
        feedRough: Math.max(0.05, Math.round(cut.feedRough * s * 100) / 100),
        feedFinish: Math.max(
          0.04,
          Math.min(feedForRa(0.8, st.noseR), Math.round(cut.feedFinish * Math.min(1, s) * 100) / 100)
        ),
      };
      const next = flexReport(spans, center, metal, sigma, cut);
      if (Math.abs(next.forceScale - 1) <= 0.04) {
        rep = next;
        break;
      }
      if (next.forceScale >= rep.forceScale - 0.02 && pass > 0) {
        rep = next;
        break;
      }
      rep = next;
    }
  }
  const derated =
    cut.doc < base.doc - 0.04 || cut.feedRough < base.feedRough - 0.008 || cut.vc < base.vc - 4;
  return {
    ok: true,
    ...rep,
    mm: rep.bend,
    derated,
    notes: flexNotes(rep, derated, base, cut),
    cut,
    table: base,
  };
}

export function resolveCut(part) {
  const st = (part && part.settings) || {};
  const auto = st.cutMode !== 'manual';
  const metal = metalById(st.metal) || metalById('st45');
  let sigma = Number(st.sigma);
  if (!(sigma > 0)) sigma = metal ? metal.sigma : 600;
  const k = Number(st.k) > 0 ? Number(st.k) : metal ? metal.k : 1;
  const opt = optimalCut(sigma, k, st.noseR);
  const smax = 2000;
  const name = metal ? metal.name : 'своё';
  const extra = {
    mark: metal ? metal.mark : '',
    gost: metal ? metal.gost : '',
    hb: metal ? metal.hb : '',
    decode: metal ? metal.decode : '',
    chem: metal ? metal.chem : '',
    shop: metal ? metal.shop : '',
    analog: metal ? metal.analog : '',
    sigmaT: metal ? metal.sigmaT : null,
    state: metal ? metal.state : '',
    use: metal ? metal.use : '',
    rho: metal ? metal.rho : null,
  };
  const nose = pos(st.noseR, 0.4);
  if (auto) {
    const flexed = workFlex(part, opt);
    const nums = { ...flexed.cut };
    if (nums.feedFinish > feedForRa(0.8, nose)) nums.feedFinish = feedForRa(0.8, nose);
    const ra = raUmFromFeed(nums.feedFinish, nose);
    return {
      auto: true,
      metal: metal ? metal.id : 'custom',
      name,
      sigma,
      k,
      smax,
      ...extra,
      ...nums,
      ra,
      raRow: raRow(ra),
      noseR: nose,
      flex: flexed,
    };
  }
  const used = {
    vc: pos(st.vc, opt.vc),
    doc: pos(st.doc, opt.doc),
    feedRough: pos(st.feedRough, opt.feedRough),
    feedFinish: pos(st.feedFinish, opt.feedFinish),
  };
  const flexed = workFlex(part, used, { freeze: true });
  const ra = raUmFromFeed(used.feedFinish, nose);
  return {
    auto: false,
    metal: metal ? metal.id : 'custom',
    name,
    sigma,
    k,
    smax,
    ...extra,
    ...used,
    ra,
    raRow: raRow(ra),
    noseR: nose,
    flex: flexed,
  };
}

export function emptyPart() {
  return {
    seq: 1,
    steps: [],
    overall: null,
    chamferLeft: null,
    chamferRight: null,
    hole: null,
    settings: {
      chuck: 'left',
      backCenter: false,
      backCenterLock: false,
      noseR: 0.4,
      doc: 1.2,
      cutMode: 'auto',
      barD: null,
      barL: null,
      metal: 'st45',
      sigma: 600,
      sigmaUnit: 'mpa',
      vc: 150,
      feedRough: 0.18,
      feedFinish: 0.08,
    },
    tech: { ops: [], auto: true },
    techSeq: 1,
    drawing: { name: 'Вал', code: '', format: 'A4' },
  };
}

export function newStep(part) {
  return {
    id: 's' + part.seq++,
    d: null,
    dDec: 1,
    tol: null,
    ref: false,
    tech: false,
    lenMode: null,
    len: null,
    lenDec: 0,
    lenTol: null,
    lenTech: false,
    lenComputed: false,
    fillet: null,
    filletDec: 1,
    chamfer: null,
    groove: null,
    thread: null,
  };
}

export function exampleFromPhoto() {
  const p = emptyPart();
  p.steps.push({
    id: 's1',
    d: 18.3,
    dDec: 1,
    tol: null,
    ref: true,
    tech: false,
    lenMode: 'draw',
    len: 85,
    lenDec: 0,
    lenTol: { es: 0.2, ei: 0, dec: 1 },
    lenTech: true,
    fillet: 0.3,
    filletDec: 1,
  });
  p.steps.push({
    id: 's2',
    d: 10.5,
    dDec: 1,
    tol: { es: 0.1, ei: -0.1, dec: 1 },
    ref: false,
    tech: false,
    lenMode: 'rest',
    len: null,
    lenDec: 0,
    lenTol: null,
    lenTech: false,
    fillet: null,
    filletDec: 1,
  });
  p.seq = 3;
  p.overall = { len: 130, lenDec: 0, tol: { es: 0, ei: -0.2, dec: 1 }, tech: true };
  syncBackCenter(p);
  return p;
}

export function partBlankD(part) {
  const barD = part && part.settings && part.settings.barD > 0 ? Number(part.settings.barD) : 0;
  if (barD > 0) return barD;
  let dMax = 0;
  for (const s of (part && part.steps) || []) {
    if (s && s.d > dMax) dMax = s.d;
  }
  return dMax > 0 ? suggestBarDiameter(dMax, 1) : 0;
}

export function blankFitsSpindle(part) {
  return barFitsSpindle(partBlankD(part));
}

export function shaftNeedsCenter(part) {
  // Пруток до 24 мм проходит в шпиндель 1И611П: его держат в патроне, центр не нужен.
  if (blankFitsSpindle(part)) return false;
  const steps = (part && part.steps) || [];
  let dMin = Infinity;
  let sum = 0;
  for (const s of steps) {
    if (s && s.d > 0 && s.d < dMin) dMin = s.d;
    if (s && s.len > 0) sum += s.len;
  }
  const L = part && part.overall && part.overall.len > 0 ? part.overall.len : sum;
  if (!(dMin < Infinity) || !(L > 0)) return false;
  return L / dMin > 4;
}

// Пруток толще отверстия шпинделя на длинном валу держит задний центр, пока токарь сам его не снял.
// Пруток, который проходит в шпиндель, центр сам не включает.
export function syncBackCenter(part) {
  if (!part) return part;
  if (!part.settings) part.settings = emptyPart().settings;
  if (part.settings.backCenterLock) return part;
  if (blankFitsSpindle(part)) {
    part.settings.backCenter = false;
    return part;
  }
  if (shaftNeedsCenter(part)) part.settings.backCenter = true;
  return part;
}

export function exampleShaft130() {
  const p = emptyPart();
  p.drawing = { name: 'Вал', code: 'П-18734-б', format: 'A4' };
  p.settings.backCenter = true;
  p.settings.metal = 'st45';
  p.settings.cutMode = 'auto';
  p.settings.chuck = 'left';
  const a = newStep(p);
  a.d = 18;
  a.dDec = 0;
  a.lenMode = 'rest';
  a.fillet = 0.5;
  a.filletDec = 1;
  const b = newStep(p);
  b.d = 10;
  b.dDec = 0;
  b.len = 21;
  b.lenMode = 'draw';
  b.lenComputed = true;
  b.thread = specToThread(parseThreadText('M10×1-6g'));
  b.chamfer = chamferFromDims(10, 8, 45);
  const c = newStep(p);
  c.d = 8;
  c.dDec = 0;
  c.len = 24;
  c.lenMode = 'draw';
  c.lenTol = { es: 0.2, ei: -0.2, dec: 1 };
  const d = newStep(p);
  d.d = 6;
  d.dDec = 0;
  d.len = 40;
  d.lenMode = 'draw';
  d.thread = specToThread(parseThreadText('M6-6e'));
  d.thread.len = 25;
  d.thread.lenDec = 0;
  p.steps.push(a, b, c, d);
  p.seq = 5;
  p.overall = { len: 130, lenDec: 0 };
  syncBackCenter(p);
  p.chamferLeft = { c: 3, cDec: 0, ang: 45, angDec: 0 };
  p.holes = [
    { d: 5, through: true, n: 2, offset: 34 },
    { d: 7, through: true, n: 1, note: 'А3' },
  ];
  p.slots = { n: 2, ang: 60, r: 3 };
  return p;
}

function band(nom, tol) {
  if (nom == null || !Number.isFinite(Number(nom))) return null;
  const es = tol && tol.es != null ? tol.es : 0;
  const ei = tol && tol.ei != null ? tol.ei : 0;
  const nomU = toUm(nom);
  const esU = toUm(es) ?? 0;
  const eiU = toUm(ei) ?? 0;
  return {
    nom: fromUm(nomU),
    es: fromUm(esU),
    ei: fromUm(eiU),
    min: fromUm(nomU + eiU),
    max: fromUm(nomU + esU),
    mid: fromUm(nomU + Math.round((esU + eiU) / 2)),
  };
}

function pushHold(issues, label, b, code) {
  if (!b) return;
  if (Math.abs(toUm(b.mid) - toUm(b.nom)) < 5) return;
  issues.push({
    level: 'info',
    code,
    text:
      label +
      ': номинал ' +
      smartFmt(b.nom) +
      ' на краю поля. Держать ' +
      smartFmt(b.mid) +
      ' (поле ' +
      smartFmt(b.min) +
      '…' +
      smartFmt(b.max) +
      ').',
  });
}

export function stepOrder(part) {
  const n = (part.steps || []).length;
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(i);
  return part.settings && part.settings.chuck === 'right' ? idx : idx.slice().reverse();
}

export function filletShoulderIndex(part, index) {
  const n = (part && part.steps || []).length;
  if (n < 2) return -1;
  const i = index | 0;
  if (i < 0) return 0;
  if (i >= n - 1) return n - 2;
  return i;
}

export function putFillet(part, index, r) {
  if (!part || !part.steps) return -1;
  const own = filletShoulderIndex(part, index);
  if (own < 0) return -1;
  const s = part.steps[own];
  if (!s) return -1;
  const last = part.steps[part.steps.length - 1];
  if (last && last !== s) last.fillet = null;
  if (!(r > 0)) {
    s.fillet = null;
    return own;
  }
  s.fillet = r;
  s.filletDec = Math.abs(r - Math.round(r)) < 1e-9 ? 0 : 1;
  s.chamfer = null;
  return own;
}

export function cycleAllowance(part, solved) {
  const cut = resolveCut(part);
  const doc = cut.doc;
  let uUm = 250;
  let limited = null;
  const steps = (solved && solved.steps) || [];
  for (let i = 0; i < part.steps.length; i++) {
    const s = part.steps[i];
    const out = steps[i];
    if (!s || s.d == null || s.ref) continue;
    if (out && out.stockSide === 0) continue;
    if (!s.tol) continue;
    const bandUm = (toUm(s.tol.es) ?? 0) - (toUm(s.tol.ei) ?? 0);
    if (bandUm > 0 && bandUm < uUm) {
      const next = Math.max(50, Math.round(bandUm * 0.4));
      if (next < uUm) {
        uUm = next;
        limited = { index: i, d: s.d, band: fromUm(bandUm), u: fromUm(next) };
      }
    }
  }
  return { u: fromUm(uUm), doc, limited, cut };
}

export function solve(part) {
  const steps = part.steps || [];
  const n = steps.length;
  const issues = [];
  const lenNom = new Array(n).fill(null);
  const lenTolOut = new Array(n).fill(null);
  const lenSource = new Array(n).fill('missing');

  const restIdxs = [];
  const knownIdxs = [];
  const missingIdxs = [];
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    if (s.lenMode === 'rest') restIdxs.push(i);
    else if (s.len != null && Number.isFinite(Number(s.len))) knownIdxs.push(i);
    else missingIdxs.push(i);
  }

  let overallSource = null;
  let overallLen = null;
  let overallTol = null;
  if (part.overall && part.overall.len != null && Number.isFinite(Number(part.overall.len))) {
    overallSource = 'draw';
    overallLen = part.overall.len;
    overallTol = part.overall.tol || null;
  }

  const sumKnown = () => knownIdxs.reduce((a, i) => a + toUm(steps[i].len), 0);

  if (restIdxs.length > 1) {
    issues.push({
      level: 'error',
      code: 'rest-many',
      text: 'Остаток может быть только один. Вторую длину возьмите с чертежа — вычитать её не нужно.',
    });
  }

  if (restIdxs.length <= 1) {
    for (const i of knownIdxs) {
      lenNom[i] = steps[i].len;
      lenTolOut[i] = steps[i].lenTol || null;
      lenSource[i] = 'draw';
    }
  }

  if (restIdxs.length === 1) {
    const ri = restIdxs[0];
    lenSource[ri] = 'rest';
    if (missingIdxs.length) {
      issues.push({
        level: 'info',
        code: 'len-missing',
        text: 'Есть ступень без длины. Впишите размер, который стоит на чертеже, либо общую длину.',
      });
    } else if (overallLen == null) {
      issues.push({
        level: 'info',
        code: 'rest-needs-overall',
        text: 'Ступень ' + (ri + 1) + ' — остаток. Напишите общую длину, и он посчитается сам.',
      });
    } else {
      const ov = band(overallLen, overallTol);
      let sumMin = 0;
      let sumMax = 0;
      let sumNom = 0;
      for (const i of knownIdxs) {
        const b = band(steps[i].len, steps[i].lenTol);
        sumMin += toUm(b.min);
        sumMax += toUm(b.max);
        sumNom += toUm(b.nom);
      }
      const restNom = toUm(ov.nom) - sumNom;
      const restMax = toUm(ov.max) - sumMin;
      const restMin = toUm(ov.min) - sumMax;
      const es = restMax - restNom;
      const ei = restMin - restNom;
      lenNom[ri] = fromUm(restNom);
      lenTolOut[ri] = { es: fromUm(es), ei: fromUm(ei), dec: Math.max(inferDec(fromUm(es)), inferDec(fromUm(ei)), 1) };
      if (restNom < -1) {
        issues.push({
          level: 'error',
          code: 'rest-negative',
          text:
            'Остаток получился ' +
            smartFmt(fromUm(restNom)) +
            ' мм — проставленные длины больше общей. Проверьте чертёж.',
        });
      } else {
        const mid = fromUm(restNom + Math.round((es + ei) / 2));
        issues.push({
          level: 'info',
          code: 'rest',
          text:
            'Остаток ступени ' +
            (ri + 1) +
            ': ' +
            smartFmt(fromUm(restNom)) +
            ' (поле ' +
            smartFmt(fromUm(restMin)) +
            '…' +
            smartFmt(fromUm(restMax)) +
            '). На чертеже этой длины нет. Держать ' +
            smartFmt(mid) +
            '.',
        });
      }
    }
  }

  if (restIdxs.length === 0 && missingIdxs.length && n) {
    issues.push({
      level: 'info',
      code: 'len-missing',
      text: 'Не у всех ступеней есть длина. Если на чертеже её нет — нажмите «остаток», считать самому не нужно.',
    });
  }

  if (restIdxs.length === 0 && missingIdxs.length === 0 && n && knownIdxs.length === n) {
    const sumUm = sumKnown();
    if (overallLen == null) {
      let es = 0;
      let ei = 0;
      let any = false;
      for (const i of knownIdxs) {
        if (steps[i].lenTol) {
          any = true;
          es += toUm(steps[i].lenTol.es) ?? 0;
          ei += toUm(steps[i].lenTol.ei) ?? 0;
        }
      }
      overallSource = 'sum';
      overallLen = fromUm(sumUm);
      overallTol = any ? { es: fromUm(es), ei: fromUm(ei), dec: 3 } : null;
      issues.push({
        level: 'info',
        code: 'overall-sum',
        text: 'Общей длины на чертеже нет — по сумме ступеней ' + smartFmt(overallLen) + ' мм.',
      });
    } else {
      const diff = toUm(overallLen) - sumUm;
      const ov = band(overallLen, overallTol);
      let sumMin = 0;
      let sumMax = 0;
      for (const i of knownIdxs) {
        const b = band(steps[i].len, steps[i].lenTol);
        sumMin += toUm(b.min);
        sumMax += toUm(b.max);
      }
      if (Math.abs(diff) > 2) {
        issues.push({
          level: 'error',
          code: 'sum-mismatch',
          text:
            'Сумма длин ' +
            smartFmt(fromUm(sumUm)) +
            ' не равна общей ' +
            smartFmt(overallLen) +
            '. Ту, которой нет на чертеже, отметьте «остаток».',
        });
      }
      if (sumMax < toUm(ov.min) - 1 || sumMin > toUm(ov.max) + 1) {
        issues.push({
          level: 'error',
          code: 'tol-clash',
          text:
            'Допуски длин не сходятся с общей: сумма даёт ' +
            smartFmt(fromUm(sumMin)) +
            '…' +
            smartFmt(fromUm(sumMax)) +
            ', общая ' +
            smartFmt(ov.min) +
            '…' +
            smartFmt(ov.max) +
            '.',
        });
      } else if (sumMax - sumMin > toUm(ov.max) - toUm(ov.min) + 2) {
        issues.push({
          level: 'warn',
          code: 'tol-stack',
          text:
            'Допуски ступеней шире общей длины. Вместе их не выдержать — одну длину оставьте остатком, поле посчитается само.',
        });
      }
    }
  }

  let stockD = null;
  for (const s of steps) {
    if (s.d == null || !Number.isFinite(Number(s.d))) continue;
    if (stockD == null || toUm(s.d) > toUm(stockD)) stockD = s.d;
  }
  const partMax = stockD;
  const refBlank = partMax != null && steps.some((s) => s.ref && s.d != null && toUm(s.d) === toUm(partMax));
  const barD = part.settings && part.settings.barD > 0 ? Number(part.settings.barD) : null;
  const barL = part.settings && part.settings.barL > 0 ? Number(part.settings.barL) : null;
  let barAuto = false;
  if (barD > 0 && (stockD == null || toUm(barD) > toUm(stockD))) stockD = barD;
  else if (!(barD > 0) && !refBlank && stockD != null) {
    // Пока пруток не вписан, съём считают от того же автоØ, что стоит в поле «Заготовка».
    const sug = suggestBarDiameter(stockD, 1);
    if (sug > stockD) {
      stockD = sug;
      barAuto = true;
    }
  }
  if (barD > 0 && stockD != null && toUm(barD) + 20 < toUm(stockD)) {
    issues.push({
      level: 'warn',
      code: 'bar-thin',
      text:
        'Пруток Ø' +
        smartFmt(barD) +
        ' тоньше детали Ø' +
        smartFmt(stockD) +
        '. Из этого не выточишь — возьми пруток не тоньше детали.',
    });
  }
  if (barL > 0 && overallLen > 0 && toUm(barL) + 20 < toUm(overallLen)) {
    issues.push({
      level: 'warn',
      code: 'bar-short',
      text:
        'Пруток L=' +
        smartFmt(barL) +
        ' короче детали ' +
        smartFmt(overallLen) +
        '. Нужна длина хотя бы ' +
        smartFmt(overallLen + 5) +
        ' мм — на деталь и зажим.',
    });
  }

  const stepOut = steps.map((s, i) => {
    const dBand = s.d == null ? null : band(s.d, s.tol);
    const lBand = lenNom[i] == null ? null : band(lenNom[i], lenTolOut[i]);
    let stockSide = null;
    if (s.d != null && s.ref && stockD != null && toUm(s.d) === toUm(stockD)) stockSide = 0;
    else if (s.d != null && stockD != null && dBand && toUm(s.d) < toUm(stockD)) {
      stockSide = fromUm(Math.round((toUm(stockD) - toUm(dBand.mid)) / 2));
    }
    const machined = s.d != null && !(s.ref && stockD != null && toUm(s.d) === toUm(stockD));
    return {
      index: i,
      len: lenNom[i],
      lenTol: lenTolOut[i],
      lenSource: lenSource[i],
      lenLimits: lBand,
      dLimits: dBand,
      dHold: dBand ? dBand.mid : null,
      stockSide,
      machined,
      ref: !!s.ref,
    };
  });

  const overallBand = overallLen == null ? null : band(overallLen, overallTol);
  const solved = {
    steps: stepOut,
    overall: overallLen == null
      ? null
      : {
          len: overallLen,
          tol: overallTol,
          source: overallSource,
          limits: overallBand,
          hold: overallBand ? overallBand.mid : overallLen,
        },
    stockD,
    issues,
  };

  const allow = cycleAllowance(part, solved);
  solved.cycle = allow;
  solved.cut = allow.cut;
  for (const st of stepOut) {
    st.passes = null;
    if (st.stockSide == null || toUm(st.stockSide) <= 0) continue;
    const rough = toUm(st.stockSide) - Math.round(toUm(allow.u) / 2);
    if (rough > 20) st.passes = Math.ceil(rough / toUm(allow.doc));
    else st.passes = 0;
  }

  if (stockD != null) {
    const refStock = steps.find((s) => s.ref && s.d != null && toUm(s.d) === toUm(stockD));
    if (refStock) {
      issues.push({
        level: 'info',
        code: 'ref-d',
        text:
          'Ø' +
          smartFmt(stockD) +
          ' справочный — в допуск его не гнать. Сколько снимать на меньших диаметрах, считается от него.',
      });
    } else if (barD > 0) {
      issues.push({
        level: 'info',
        code: 'bar-set',
        text:
          'Пруток Ø' +
          smartFmt(barD) +
          (barL > 0 ? ' × ' + smartFmt(barL) : '') +
          '. Съём на Ø считается от него.',
      });
    } else if (barAuto) {
      issues.push({
        level: 'info',
        code: 'bar-auto',
        text:
          'Пруток авто Ø' +
          smartFmt(stockD) +
          '. Съём на Ø считается от него, не от перепада ступеней. Если пруток другой — впиши заготовку в Техн.',
      });
    } else if (steps.some((s) => s.d != null && !s.ref && toUm(s.d) === toUm(stockD))) {
      issues.push({
        level: 'info',
        code: 'bar-unknown',
        text:
          'Припуск на наибольший Ø' +
          smartFmt(stockD) +
          ' с прутка неизвестен. Впиши заготовку в Техн.: Ø и длину прутка.',
      });
    }
  }

  for (const st of stepOut) {
    if (st.stockSide != null && toUm(st.stockSide) > 0) {
      const passes = st.passes || 0;
      issues.push({
        level: 'info',
        code: 'stock',
        text:
          'Ø' +
          smartFmt(steps[st.index].d) +
          ': снять ' +
          smartFmt(st.stockSide) +
          ' мм на сторону с Ø' +
          smartFmt(stockD) +
          '. Вводить это не нужно.' +
          (passes ? ' Черновых проходов ' + passes + ' при t=' + smartFmt(allow.doc) + ' мм, затем чистовой.' : ''),
      });
    }
    if (st.dLimits) pushHold(issues, 'Ø' + smartFmt(steps[st.index].d), st.dLimits, 'hold-d');
    if (st.lenSource === 'draw' && st.lenLimits) {
      pushHold(issues, 'Длина ступени ' + (st.index + 1) + ' ' + smartFmt(st.len), st.lenLimits, 'hold-l');
    }
  }
  if (solved.overall && solved.overall.source === 'draw') {
    pushHold(issues, 'Общая ' + smartFmt(solved.overall.len), solved.overall.limits, 'hold-o');
  }

  if (allow.limited) {
    issues.push({
      level: 'warn',
      code: 'finish-u',
      text:
        'Поле Ø' +
        smartFmt(allow.limited.d) +
        ' всего ' +
        smartFmt(allow.limited.band) +
        ' мм. Чистовой припуск в цикле ' +
        smartFmt(allow.u) +
        ' на диаметр. Больший припуск оставит черновой размер за допуском, если чистовой проход пропустить.',
    });
  }

  const nose = pos(part.settings && part.settings.noseR, 0.4);
  solved.noseR = nose;
  let sharp = false;
  for (let i = 0; i < n - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    if (a.d == null || b.d == null) continue;
    if (Math.abs(toUm(a.d) - toUm(b.d)) < 20) continue;
    const f = a.fillet;
    const ch = a.chamfer && a.chamfer.c > 0 ? a.chamfer : null;
    const radial = Math.abs(a.d - b.d) / 2;
    if (ch) {
      if (ch.c > radial + 1e-6) {
        issues.push({
          level: 'warn',
          code: 'chamfer-fit',
          text: 'Фаска ' + smartFmt(ch.c) + ' больше перепада ' + smartFmt(radial) + ' на сторону — в угол она не встанет.',
        });
      }
      continue;
    }
    if (f == null || !(f > 0)) {
      sharp = true;
      continue;
    }
    if (toUm(f) + 5 < toUm(nose)) {
      issues.push({
        level: 'warn',
        code: 'nose',
        text:
          'Галтель R' +
          smartFmt(f) +
          ' меньше радиуса пластины ' +
          smartFmt(nose) +
          '. Нужна пластина не больше R' +
          smartFmt(f) +
          ', иначе на детали останется радиус пластины.',
      });
    }
    if (f > radial + 1e-6) {
      issues.push({
        level: 'warn',
        code: 'fillet-fit',
        text:
          'Галтель R' +
          smartFmt(f) +
          ' больше перепада диаметров ' +
          smartFmt(radial) +
          ' на сторону — в угол она не встанет.',
      });
    }
    const l1 = stepOut[i].len;
    const l2 = stepOut[i + 1].len;
    if ((l1 != null && f >= l1) || (l2 != null && f >= l2)) {
      issues.push({
        level: 'warn',
        code: 'fillet-len',
        text: 'Галтель R' + smartFmt(f) + ' длиннее ступени, на которой стоит.',
      });
    }
  }
  if (sharp) {
    issues.push({
      level: 'warn',
      code: 'sharp',
      text:
        'Уступ без галтели. Пластина острый угол не снимет и оставит свой радиус. Поставьте R не меньше радиуса пластины или фаску.',
    });
  }

  const dMin = steps.reduce((m, s) => (s.d != null && (m == null || s.d < m) ? s.d : m), null);
  const L = solved.overall ? solved.overall.len : null;
  solved.ld = L && dMin ? L / dMin : null;
  const back = !!(part.settings && part.settings.backCenter);
  const inSpindle = blankFitsSpindle(part) && !back;
  if (back) {
    issues.push({
      level: 'info',
      code: 'center',
      text: 'Задний центр на свободном торце. Сначала подрежь и зацентрируй, потом центр. В УП подрезки нет — иначе в центр.',
    });
  } else if (inSpindle) {
    issues.push({
      level: 'info',
      code: 'spindle',
      text:
        'Пруток Ø' +
        smartFmt(partBlankD(part)) +
        ' проходит в отверстие шпинделя 25 мм. Заготовку пропускают в патрон и зажимают за малый диаметр, без заднего центра.',
    });
  }
  if (solved.ld && solved.ld > 4) {
    const ldTxt = (Math.round(solved.ld * 10) / 10).toFixed(1).replace('.', ',');
    if (!back && !inSpindle && solved.ld > 4) {
      issues.push({
        level: 'warn',
        code: 'ld',
        text:
          'Вылет ' +
          smartFmt(L) +
          ' мм на Ø' +
          smartFmt(dMin) +
          ' — это ' +
          ldTxt +
          ' диаметра. Без заднего центра будет отжим.',
      });
    } else if (back && solved.ld > 10) {
      issues.push({
        level: 'warn',
        code: 'ld-long',
        text:
          'Даже с задним центром вылет ' +
          ldTxt +
          ' диаметра. Подачу не завышать.',
      });
    }
  }

  const order = stepOrder(part);
  let prevD = null;
  let reverse = false;
  for (const i of order) {
    const d = steps[i].d;
    if (d == null) continue;
    if (prevD != null && toUm(d) < toUm(prevD) - 20) reverse = true;
    prevD = d;
  }
  solved.reverse = reverse;
  if (reverse) {
    issues.push({
      level: 'warn',
      code: 'reverse',
      text: 'Диаметр уменьшается в сторону патрона. Так проходным резцом не взять. Патрон поставьте на больший диаметр и точите с тонкого торца.',
    });
  }

  const restStep = stepOut.find((s) => s.lenSource === 'rest' && s.len != null && toUm(s.len) >= 0);
  if (restStep && solved.overall && !reverse) {
    const other = stepOut.filter((s) => s.index !== restStep.index && s.lenLimits);
    const otherTxt = other.map((s) => smartFmt(s.lenLimits.mid)).join(' и ');
    issues.push({
      level: 'info',
      code: 'sequence',
      text:
        'Сначала торец в общую ' +
        smartFmt(solved.overall.hold) +
        '. Уступ держать на ' +
        smartFmt(restStep.lenLimits.mid) +
        ' от этого торца' +
        (otherTxt ? ' — вторая длина выйдет ' + otherTxt : '') +
        '.',
    });
  }

  if (part.hole && part.hole.d != null && Number.isFinite(Number(part.hole.d))) {
    const hd = part.hole.d;
    const fromLeft = part.hole.from === 'left';
    const total = stepOut.reduce((a, s) => a + (s.len != null && s.len > 0 ? s.len : 0), 0);
    const depth = part.hole.through ? total : part.hole.depth != null ? part.hole.depth : 0;
    const h0 = fromLeft ? 0 : Math.max(0, total - depth);
    const h1 = fromLeft ? Math.min(total, depth) : total;
    let worst = null;
    let z = 0;
    for (let i = 0; i < n; i++) {
      const L = stepOut[i] && stepOut[i].len != null && stepOut[i].len > 0 ? stepOut[i].len : 0;
      const z1 = z + L;
      const overlap = Math.min(z1, h1) - Math.max(z, h0);
      z = z1;
      if (!(overlap > 0.05) || steps[i].d == null) continue;
      const wall = (steps[i].d - hd) / 2;
      if (worst == null || wall < worst.wall) worst = { d: steps[i].d, wall };
    }
    if (worst && worst.wall <= 0) {
      issues.push({
        level: 'error',
        code: 'hole-through-wall',
        text: 'Отверстие Ø' + smartFmt(hd) + ' больше наружного Ø' + smartFmt(worst.d) + '.',
      });
    } else if (worst && worst.wall < 1.5) {
      issues.push({
        level: 'warn',
        code: 'wall',
        text: 'Стенка ' + smartFmt(worst.wall) + ' мм. Зажим ослабить, иначе деталь сожмёт.',
      });
    }
    if (!part.hole.through && part.hole.depth != null && solved.overall && toUm(part.hole.depth) > toUm(solved.overall.len)) {
      issues.push({
        level: 'warn',
        code: 'hole-deep',
        text: 'Глубина отверстия больше длины детали.',
      });
    }
  }

  for (let i = 0; i < n; i++) {
    const g = steps[i].groove;
    if (!g) continue;
    const s = steps[i];
    if (g.d != null && s.d != null && toUm(g.d) >= toUm(s.d) - 5) {
      issues.push({
        level: 'error',
        code: 'groove-d',
        text: 'Ø паза ' + smartFmt(g.d) + ' не меньше Ø ступени ' + smartFmt(s.d) + '.',
      });
    }
    const L = stepOut[i] && stepOut[i].len;
    if (g.width != null && L != null && toUm(g.width) > toUm(L) - 20) {
      issues.push({
        level: 'warn',
        code: 'groove-w',
        text: 'Паз шириной ' + smartFmt(g.width) + ' почти на всю ступень ' + smartFmt(L) + '.',
      });
    }
    for (const side of ['chamferLeft', 'chamferRight']) {
      const c = g[side];
      if (!c || !(c.c > 0) || !(g.width > 0)) continue;
      if (c.c * 2 >= g.width) {
        issues.push({
          level: 'warn',
          code: 'groove-chamfer',
          text: 'Фаска паза ' + smartFmt(c.c) + ' не влезает в ширину ' + smartFmt(g.width) + '.',
        });
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const th = steps[i].thread;
    if (!th || !(th.d > 0) || !(th.pitch > 0)) continue;
    const geom = threadGeom(th);
    const name = threadLabel(th);
    const L = stepOut[i] && stepOut[i].len;
    const span = L != null ? threadSpan(L, th) : null;
    if (th.side !== 'int' && steps[i].d != null) {
      if (toUm(steps[i].d) + 20 < toUm(th.d)) {
        issues.push({
          level: 'error',
          code: 'thread-d',
          text: name + ' не выточить с Ø' + smartFmt(steps[i].d) + ': номинал ' + smartFmt(th.d) + '.',
        });
      } else if (toUm(steps[i].d) > toUm(th.d) + 1500) {
        issues.push({
          level: 'warn',
          code: 'thread-blank',
          text: 'Ø ступени ' + smartFmt(steps[i].d) + ' больше ' + name + ' (' + smartFmt(th.d) + '). Проверьте, что резьба на этой шейке.',
        });
      }
    }
    if (th.side === 'int') {
      issues.push({
        level: 'info',
        code: 'thread-tap',
        text: name + ' внутренняя: сверло около Ø' + smartFmt(geom.tap) + ', цикл до Ø' + smartFmt(th.d) + '.',
      });
    }
    if (span && L != null && toUm(span.w) + 50 < toUm(L) && th.len != null) {
      // length shorter than step is normal
    }
    if (L != null && th.len != null && toUm(th.len) > toUm(L) + 20) {
      issues.push({
        level: 'warn',
        code: 'thread-len',
        text: 'Длина ' + name + ' ' + smartFmt(th.len) + ' больше ступени ' + smartFmt(L) + '.',
      });
    }
    issues.push({
      level: 'info',
      code: 'thread',
      text:
        name +
        (th.side === 'int' ? ' внутрь' : '') +
        (th.hand === 'lh' ? ', левая' : '') +
        ', шаг ' +
        smartFmt(th.pitch) +
        (th.tpi ? ' (' + th.tpi + ' ниток)' : '') +
        ', впадина Ø' +
        smartFmt(geom.minor) +
        '.',
    });
  }

  for (const side of ['chamferLeft', 'chamferRight']) {
    const c = part[side];
    if (!c || !(c.c > 0)) continue;
    const idx = side === 'chamferLeft' ? 0 : n - 1;
    const s = steps[idx];
    if (s && s.d != null && c.c * 2 >= s.d) {
      issues.push({
        level: 'warn',
        code: 'chamfer',
        text: 'Фаска ' + smartFmt(c.c) + ' больше половины Ø' + smartFmt(s.d) + '.',
      });
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const c = steps[i].chamfer;
    if (!c || !(c.c > 0)) continue;
    const da = steps[i].d;
    const db = steps[i + 1].d;
    const dMin = da != null && db != null ? Math.min(da, db) : da != null ? da : db;
    if (dMin != null && c.c * 2 >= dMin) {
      issues.push({
        level: 'warn',
        code: 'chamfer',
        text: 'Фаска ' + smartFmt(c.c) + ' больше половины Ø' + smartFmt(dMin) + ' у уступа.',
      });
    }
  }

  if (solved.cut) {
    const cut = solved.cut;
    issues.push({
      level: 'info',
      code: 'cut',
      text:
        (cut.auto ? 'Авторежим, ' : 'Режим вручную, ') +
        cut.name +
        ', σв ' +
        Math.round(cut.sigma) +
        ' МПа' +
        (cut.hb ? ', HB ' + cut.hb : '') +
        ': Vc ' +
        cut.vc +
        ' м/мин, t ' +
        smartFmt(cut.doc) +
        ' мм, подача ' +
        smartFmt(cut.feedRough) +
        ' / ' +
        smartFmt(cut.feedFinish) +
        (raWill(cut) ? '. ' + raWill(cut) : '') +
        '.',
    });
    if (cut.flex && cut.flex.ok && cut.flex.notes && (cut.flex.derated || cut.flex.level === 'mid' || cut.flex.level === 'high')) {
      issues.push({
        level: cut.flex.level === 'high' ? 'warn' : 'info',
        code: 'flex',
        text: cut.flex.notes,
      });
    }
  }

  const rank = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => rank[a.level] - rank[b.level]);
  return solved;
}

// Сумма длин от ступени a до b включительно — как 21+64=85 на цепочке из трёх.
export function spanOf(solved, a, b) {
  const steps = (solved && solved.steps) || [];
  const n = steps.length;
  if (!n) return null;
  let i0 = Number(a);
  let i1 = Number(b);
  if (!Number.isFinite(i0) || !Number.isFinite(i1)) return null;
  i0 = Math.max(0, Math.min(n - 1, Math.round(i0)));
  i1 = Math.max(0, Math.min(n - 1, Math.round(i1)));
  if (i1 < i0) {
    const t = i0;
    i0 = i1;
    i1 = t;
  }
  const idx = [];
  let nomU = 0;
  let minU = 0;
  let maxU = 0;
  let missing = 0;
  for (let i = i0; i <= i1; i++) {
    idx.push(i);
    const st = steps[i];
    if (!st || st.len == null || !Number.isFinite(Number(st.len))) {
      missing++;
      continue;
    }
    nomU += toUm(st.len);
    if (st.lenLimits) {
      minU += toUm(st.lenLimits.min);
      maxU += toUm(st.lenLimits.max);
    } else {
      minU += toUm(st.len);
      maxU += toUm(st.len);
    }
  }
  if (missing === idx.length) {
    return { i0, i1, idx, len: null, min: null, max: null, mid: null, missing };
  }
  return {
    i0,
    i1,
    idx,
    len: fromUm(nomU),
    min: fromUm(minU),
    max: fromUm(maxU),
    mid: fromUm(Math.round((minU + maxU) / 2)),
    missing,
  };
}
