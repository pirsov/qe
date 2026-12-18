// Подписи с чертежа → ступени. Числа, которые распознавание не удержало, сюда не дописываются.

import { chamferFromDims } from './model.js';
import { parseThreadText, specToThread } from './threads.js';

function techOf(text) {
  return /\(?\s*[1ilI|]?mexh\.?\s*\)?|\(?\s*техн\.?\s*\)?/i.test(text);
}

function stripTech(text) {
  return text
    .replace(/\(?\s*[1ilI|]?mexh\.?\s*\)?/gi, ' ')
    .replace(/\(?\s*техн\.?\s*\)?/gi, ' ');
}

function isFootnote(text) {
  return /справ|cnpab|размер|p03mep|pa3mep|разм\./i.test(text);
}

function isHoleText(text) {
  return /отв|otв|отв\.|2отв/i.test(text);
}

function num(raw) {
  return Number(String(raw).replace(',', '.'));
}

function devValue(raw) {
  const s = String(raw).replace(',', '.');
  if (/^0\d+$/.test(s)) return Number('0.' + s.slice(1));
  return Number(s);
}

function pullDevs(text) {
  const devs = [];
  const src = text.replace(/±\s*(\d+(?:[.,]\d+)?)/g, (full, raw) => {
    const v = devValue(raw);
    if (!(v > 0 && v <= 2)) return full;
    devs.push({ sign: 1, v }, { sign: -1, v });
    return ' ';
  });
  const rest = src.replace(/([+*-])\s*(\d+(?:[.,]\d+)?)/g, (full, sign, raw) => {
    const v = devValue(raw);
    if (!(v > 0 && v <= 2)) return full;
    devs.push({ sign: sign === '-' ? -1 : 1, v });
    return ' ';
  });
  return { rest, devs };
}

const FIT = /(?<=\d)\s*[hHcCсСkKfFeEdDgGjsSnNpP]\s*\d{1,2}/i;

function tidy(text) {
  let s = String(text);
  // 105C4 → 10,5C4: посадка прилипла к числу без запятой.
  s = s.replace(/(\d{2})(\d)\s*([cCсС])\s*(\d)(?=\D|$)/g, (full, a, b, letter, grade) => {
    const n = Number(a + '.' + b);
    if (n >= 3 && n <= 80) return a + ',' + b + letter + grade;
    return full;
  });
  // 8C5 в конце — запятая (Ø8,5). 8C5-0,2 — посадка C5, запятую не ставить.
  s = s.replace(/(?<=\d)\s*[cCсС]\s*(?=\d(?:[.,]\d+)?(?:\s*\*?\s*$))/g, ',');
  s = s.replace(/^[фΦφø⌀]\s*(?=\d)/, 'Ø');
  s = s.replace(/^[9pqoOdDgGфΦφ]\s*(?=\d{1,3}\s*[,.]\s*\d)/, 'Ø');
  if (/^9\d/.test(s) && (FIT.test(s) || /[,.*]|\[\d/.test(s))) s = s.replace(/^9/, 'Ø');
  if (/^9[4-9](?:\s|$)/.test(s)) s = 'Ø' + s.slice(1);
  if (/^0(?:[1-9]\d|[4-9])(?:[.,]\d)?(?:\s|$)/.test(s)) s = 'Ø' + s.slice(1);
  s = s.replace(/^[oODсС]\s*(?=\d)/, 'Ø');
  s = s.replace(/^[.\-–—]+\s*/, '');
  return s;
}

function stripFit(text) {
  return String(text).replace(/(?<=\d)\s*[hHcCсСkKfFeEdDgGjsSnNpP]\s*\d{1,2}(?=\D|$)/gi, ' ');
}

function tolOf(devs) {
  if (!devs.length) return null;
  let es = null;
  let ei = null;
  for (const d of devs) {
    if (d.sign > 0 && es == null) es = d.v;
    if (d.sign < 0 && ei == null) ei = -d.v;
  }
  if (es == null) es = 0;
  if (ei == null) ei = 0;
  const dec = Math.max(...devs.map((d) => (String(d.v).split('.')[1] || '').length), 1);
  return { es, ei, dec };
}

function measure(text) {
  const m = text.match(/(\d{1,4})\s*[,.]\s*(\d)/);
  if (m) return { n: Number(m[1] + '.' + m[2]), dec: 1 };
  const i = text.match(/(\d{1,4})/);
  if (!i) return null;
  return { n: Number(i[1]), dec: 0 };
}

const CHAMFER_ANGLES = [15, 20, 30, 45, 60, 75];

function parseChamferLabel(raw) {
  const t = String(raw).replace(/,/g, '.').trim();
  const hasDeg = /[°º]|град/.test(t);
  const pair = t.match(/(\d+(?:\.\d+)?)\s*[xх×*]\s*(\d+(?:\.\d+)?)\s*[°oоº]*/i);
  if (pair) {
    const a = Number(pair[1]);
    const b = Number(pair[2]);
    let c;
    let ang;
    if (b >= 10 && b <= 80 && a > 0 && a <= 12) {
      c = a;
      ang = b;
    } else if (hasDeg && a >= 10 && a <= 80 && b > 0 && b <= 12) {
      c = b;
      ang = a;
    } else return null;
    const cDec = String(c).includes('.') ? String(c).split('.')[1].length : 0;
    return { kind: 'chamfer', n: c, c, ang, dec: Math.min(1, cDec) };
  }
  if (!/[°º'"′″]|град|[oо]\s*$/i.test(t) && !/^\d{2}\s*[°ºoоград'"′″]/.test(t)) return null;
  const m = t.match(/(\d{1,2})(?:[.,](\d))?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (m[2] != null) {
    const glued = Number(m[1] + m[2]);
    if (CHAMFER_ANGLES.includes(glued)) n = glued;
    else n = Number(m[1] + '.' + m[2]);
  }
  if (n < 10 || n > 80) return null;
  return { kind: 'ang', n, dec: 0, ang: n };
}

export function parseLabel(text, score) {
  const src = String(text || '');
  const raw = tidy(src).trim();
  if (!raw || isFootnote(raw)) return null;
  if (parseThreadText(src)) return null;
  if (isHoleText(src)) {
    const hm =
      src.match(/[фφø⌀Ø]\s*(\d{1,3})(?:[.,](\d))?/i) ||
      src.match(/(\d{1,3})(?:[.,](\d))?/);
    if (hm) {
      const n = hm[2] != null ? Number(hm[1] + '.' + hm[2]) : Number(hm[1]);
      if (n >= 1 && n <= 40) return { kind: 'hole', n, dec: hm[2] != null ? 1 : 0 };
    }
    return null;
  }
  const chamfer = parseChamferLabel(raw);
  if (chamfer) return chamfer;
  if (/[°º]|град/.test(src)) return null;
  const tech = techOf(raw);
  const { rest, devs } = pullDevs(stripTech(raw));
  let body = rest.replace(/\s+/g, ' ').trim();
  const hadFit = FIT.test(src) || FIT.test(body);
  const commaWasC = /(?<=\d)\s*[cCсС]\s*\d/.test(src) && !/[+\-±]\s*\d/.test(src);
  body = stripFit(body).replace(/\s+/g, ' ').trim();
  const fillet = /^r(?:o|0|\s)*[,.]?\s*\d/i.test(body);
  const prefix = /^(?:[pрфφΦø⌀$ØoO]|g(?=\d))/i.test(body);
  const star = /\*/.test(raw);
  let found = null;
  if (fillet) {
    const fm = body.match(/^r\s*(?:([o0])\s*[,.]\s*(\d+)|([o0])|(\d+)\s*[,.]\s*(\d+)|\s*(\d+))/i);
    if (fm) {
      if (fm[2] != null) found = { n: Number('0.' + fm[2]), dec: Math.min(3, fm[2].length) };
      else if (fm[3] != null) found = { n: 0, dec: 0 };
      else if (fm[5] != null) found = { n: Number(fm[4] + '.' + fm[5]), dec: Math.min(3, fm[5].length) };
      else found = { n: Number(fm[6]), dec: 0 };
    }
  } else found = measure(body);
  if (!found) return null;
  if (found.n >= 100 && found.n < 1000 && String(found.n)[0] === '9' && (prefix || star || found.dec > 0)) {
    const cut = Number(String(found.n).slice(1));
    if (cut > 0 && cut < 200) {
      found = { n: cut, dec: found.dec };
      body = 'Ø' + body.replace(/^9/, '');
    }
  }
  const diameter = prefix || /^Ø/.test(body) || hadFit || commaWasC || (found.dec > 0 && star && !tech);
  if (diameter && found.n >= 100 && found.n < 200 && found.dec === 1) {
    const packed = found.n.toFixed(1).replace('.', '');
    const cut = Number(packed.slice(0, 2) + '.' + packed.slice(2, 3));
    if (cut >= 3 && cut <= 80) found = { n: cut, dec: 1 };
  }
  if (/min\b|мин\.?|m1n|mn\b/i.test(src) && !fillet && !diameter) {
    return { kind: 'tlen', n: found.n, dec: found.dec };
  }
  if (!fillet && !diameter && found.dec === 0 && found.n >= 1000 && found.n <= 9999) {
    const rawN = String(Math.round(found.n));
    const a = Number(rawN.slice(0, 2));
    const b = Number(rawN.slice(2));
    if (a >= 16 && a <= 99 && b >= 2 && b <= 25) found = { n: a, dec: 0 };
  }
  if (!fillet && !diameter && found.n > 600) return null;
  if (!fillet && !diameter && !devs.length && !tech && !star && found.n >= 0.4 && found.n <= 6) {
    return { kind: 'chamferc', n: found.n, c: found.n, dec: found.dec };
  }
  if (!fillet && !diameter && found.dec === 0 && found.n < 10 && !devs.length && !tech) return null;
  if (!fillet && !diameter && (score || 0) < 0.85 && found.dec === 0 && found.n < 20 && !devs.length && !tech) return null;
  const kind = fillet ? 'fillet' : diameter ? 'd' : 'len';
  return {
    kind,
    n: found.n,
    dec: found.dec,
    tol: kind === 'fillet' ? null : tolOf(devs),
    tech: kind === 'fillet' ? false : tech,
    ref: star && (kind === 'd' || kind === 'len'),
  };
}

function lenBounds(len) {
  const es = len.tol ? len.tol.es : 0;
  const ei = len.tol ? len.tol.ei : 0;
  return { min: len.n + ei, max: len.n + es };
}

function lenDiff(a, b, direct) {
  const A = lenBounds(a);
  const B = lenBounds(b);
  const n = Math.round((a.n - b.n) * 1000) / 1000;
  const es = Math.round((A.max - B.min - n) * 1000) / 1000;
  const ei = Math.round((A.min - B.max - n) * 1000) / 1000;
  const tol = direct && a.tol ? a.tol : null;
  return {
    n,
    dec: direct ? a.dec || 0 : n % 1 === 0 ? 0 : 1,
    tol: direct ? tol : null,
    tech: direct ? !!a.tech : false,
    x: a.x,
    direct: !!direct,
  };
}

function nestedMarks(lengths) {
  const sorted = lengths.filter((l) => l.n >= 5).sort((a, b) => a.n - b.n);
  if (sorted.length < 2) return null;
  for (let i = 1; i < sorted.length; i++) {
    if (!(sorted[i].n > sorted[i - 1].n + 0.2)) return null;
  }
  const biggest = sorted[sorted.length - 1];
  const restSum = sorted.slice(0, -1).reduce((s, l) => s + l.n, 0);
  if (biggest.n + 0.05 >= restSum) return null;
  return sorted;
}

function pickNestedChain(lengths) {
  const all = (lengths || []).filter((l) => l && l.n >= 8);
  if (all.length < 2) return null;
  const overall = all.reduce((a, b) => (a.n > b.n ? a : b.n > a.n ? b : a));
  const pool = all.filter((l) => l !== overall && l.n < overall.n - 0.2);
  function build(dir) {
    const used = [overall];
    const rest = pool.slice().sort((a, b) => b.n - a.n);
    for (const cand of rest) {
      const edge = used.reduce((a, b) => (a.n <= b.n ? a : b));
      if (!(cand.n < edge.n - 1.5)) continue;
      if (dir < 0 && cand.x < edge.x - 55) continue;
      if (dir > 0 && cand.x > edge.x + 55) continue;
      used.push(cand);
    }
    used.sort((a, b) => a.n - b.n);
    if (used.length < 2) return null;
    const restSum = used.slice(0, -1).reduce((s, l) => s + l.n, 0);
    if (overall.n + 0.05 >= restSum) return null;
    return used;
  }
  const right = build(-1);
  const left = build(1);
  if (right && left) return right.length >= left.length ? right : left;
  return right || left || nestedMarks(all);
}

function mainViewItems(items) {
  if (!items || items.length < 4) return items || [];
  const ys = items.map((p) => p.y || 0).sort((a, b) => a - b);
  const span = ys[ys.length - 1] - ys[0];
  if (span < 280) return items;
  let gap = 0;
  let gapAt = 0;
  for (let i = 1; i < ys.length; i++) {
    const g = ys[i] - ys[i - 1];
    if (g > gap) {
      gap = g;
      gapAt = (ys[i - 1] + ys[i]) / 2;
    }
  }
  if (gap < 80) return items;
  const top = items.filter((p) => (p.y || 0) < gapAt);
  const bot = items.filter((p) => (p.y || 0) >= gapAt);
  const overallN = items.filter((p) => p.kind === 'len').reduce((m, p) => Math.max(m, p.n), 0);
  const sectionLike = (arr) => {
    const hasOverall = arr.some((p) => p.kind === 'len' && p.n >= overallN - 0.2);
    const bigD = arr.some((p) => p.kind === 'd' && p.n >= 8);
    const longL = arr.some((p) => p.kind === 'len' && p.n >= 40);
    return !hasOverall && !bigD && !longL;
  };
  if (sectionLike(bot) && !sectionLike(top)) return top;
  if (sectionLike(top) && !sectionLike(bot)) return bot;
  return items;
}

function chainLayout(lengths, diams) {
  const sorted = pickNestedChain(lengths);
  if (!sorted) return null;
  const marks = [{ n: 0, dec: 0, tol: null, tech: false, x: sorted[0].x }, ...sorted];
  const segs = [];
  for (let i = 1; i < marks.length; i++) {
    const seg = lenDiff(marks[i], marks[i - 1], i === 1);
    seg.direct = i === 1;
    seg.outer = i === marks.length - 1;
    segs.push(seg);
  }
  if (segs.some((s) => !(s.n > 0.05))) return null;
  const small = sorted[0];
  const fromRight =
    diams.length > 0 &&
    Math.abs(small.x - diams[diams.length - 1].x) < Math.abs(small.x - diams[0].x);
  const sections = fromRight ? segs.slice().reverse() : segs;
  return { overall: sorted[sorted.length - 1], sections, match: diams.length === segs.length };
}

function stitchLabels(labels) {
  const extras = [];
  const mains = [];
  for (const label of labels) {
    const t = String(label.text || '').trim();
    if (/^[+\-±*]/.test(t) && !/^\d/.test(t)) extras.push(label);
    else mains.push({ ...label, text: t });
  }
  for (const extra of extras) {
    let best = null;
    let bestD = Infinity;
    for (const main of mains) {
      if (!/^\d{2,4}(?:[.,]\d+)?$/.test(String(main.text).trim())) continue;
      const dx = (main.x || 0) - (extra.x || 0);
      const dy = (main.y || 0) - (extra.y || 0);
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = main;
      }
    }
    if (best) best.text = String(best.text) + extra.text;
  }
  return mains;
}

function uniqueDiams(diams) {
  const out = [];
  diams.forEach((d) => {
    const same = out.find((o) => Math.abs(o.n - d.n) < 0.08);
    if (!same) out.push(d);
  });
  return out.sort((a, b) => a.x - b.x);
}

function reclassBareAngles(parsed) {
  const lens = parsed.filter((p) => p.kind === 'len');
  const suspects = lens.filter(
    (p) => !p.tol && !p.tech && !p.ref && p.dec === 0 && (p.n === 45 || p.n === 30 || p.n === 60)
  );
  for (const item of suspects) {
    const others = lens.filter((l) => l !== item);
    if (nestedMarks(others)) {
      item.kind = 'ang';
      item.ang = item.n;
    }
  }
}

function nearestChamferSlot(x, diams) {
  if (!diams.length) return null;
  const slots = [{ kind: 'end', side: 'left', index: 0, x: diams[0].x }];
  for (let i = 0; i < diams.length - 1; i++) {
    slots.push({ kind: 'shoulder', index: i, x: (diams[i].x + diams[i + 1].x) / 2 });
  }
  slots.push({ kind: 'end', side: 'right', index: diams.length - 1, x: diams[diams.length - 1].x });
  let best = slots[0];
  let bestD = Infinity;
  for (const slot of slots) {
    const d = Math.abs(x - slot.x);
    if (d < bestD) {
      bestD = d;
      best = slot;
    }
  }
  return best;
}

function shoulderBetween(x, diams) {
  for (let i = 0; i < diams.length - 1; i++) {
    const lo = Math.min(diams[i].x, diams[i + 1].x);
    const hi = Math.max(diams[i].x, diams[i + 1].x);
    const gap = hi - lo;
    if (gap < 24) continue;
    if (x > lo + 0.25 * gap && x < hi - 0.25 * gap) return i;
  }
  return null;
}

function applySection(step, sec) {
  if (!sec) return;
  step.len = sec.n;
  step.lenDec = sec.dec;
  step.lenTol = sec.tol;
  step.lenTech = !!sec.tech;
  step.lenMode = null;
}

export function labelsToPart(labels) {
  const notes = [];
  const stitched = stitchLabels(labels);
  const parsedAll = [];
  for (const label of stitched) {
    const item = parseLabel(label.text, label.score);
    if (!item) continue;
    parsedAll.push({ ...item, x: label.x, y: label.y, w: label.w || 0, text: label.text });
  }
  const holesFound = parsedAll.filter((p) => p.kind === 'hole');
  const parsed = mainViewItems(parsedAll.filter((p) => p.kind !== 'hole'));
  reclassBareAngles(parsed);
  let diams = uniqueDiams(parsed.filter((p) => p.kind === 'd'));
  const yMain = parsed.map((p) => p.y || 0);
  const yMin = yMain.length ? Math.min.apply(null, yMain) : 0;
  const yMax = yMain.length ? Math.max.apply(null, yMain) : 0;
  for (const label of stitched) {
    const y = label.y || 0;
    if (yMax - yMin > 40 && (y < yMin - 40 || y > yMax + 40)) continue;
    const spec = parseThreadText(label.text);
    if (!spec || spec.d < 4) continue;
    if (!diams.some((d) => Math.abs(d.n - spec.d) < 0.35)) {
      diams.push({
        kind: 'd',
        n: spec.d,
        dec: spec.d % 1 ? 1 : 0,
        tol: null,
        tech: false,
        ref: false,
        x: label.x,
        y: label.y,
      });
    }
  }
  diams = uniqueDiams(diams).filter((d) => d.n >= 4);
  const fillets = parsed.filter((p) => p.kind === 'fillet').sort((a, b) => b.n - a.n);
  const lengths = parsed.filter((p) => p.kind === 'len');
  const chamfers = parsed.filter((p) => p.kind === 'ang' || p.kind === 'chamfer' || p.kind === 'chamferc');
  const tlens = parsed.filter((p) => p.kind === 'tlen');
  let overall = null;
  let sections = lengths.slice();
  let chained = false;
  const chain = chainLayout(lengths, diams);
  if (chain) {
    overall = chain.overall;
    sections = chain.match ? chain.sections : [];
    chained = !!chain.match;
  } else if (lengths.length >= 2) {
    const biggest = lengths.reduce((a, b) => (a.n >= b.n ? a : b));
    const restSum = lengths.filter((l) => l !== biggest).reduce((s, l) => s + l.n, 0);
    if (biggest.n + 0.05 >= restSum) {
      overall = biggest;
      sections = lengths.filter((l) => l !== biggest);
    }
  }
  if (!chained) sections.sort((a, b) => a.x - b.x);

  if (!diams.length) {
    return {
      steps: [],
      overall: null,
      notes: ['На снимке не разобрал ни одного диаметра. Снимите чертёж ближе, без пальца на листе.'],
    };
  }

  const steps = diams.map((d) => {
    const step = {
      d: d.n,
      dDec: d.dec,
      tol: d.tol,
      ref: d.ref,
      tech: d.tech,
      lenMode: null,
      len: null,
      lenDec: 0,
      lenTol: null,
      lenTech: false,
      fillet: null,
      filletDec: 1,
      chamfer: null,
    };
    if (!d.tol && !d.ref) notes.push('Ø' + String(d.n).replace('.', ',') + ': допуск на снимке не разобрал, поставьте его сами.');
    return step;
  });
  if (chained) {
    steps.forEach((step, i) => {
      const sec = sections[i];
      if (!sec) return;
      if (sec.outer && steps.length > 1) {
        step.lenMode = 'rest';
        return;
      }
      applySection(step, sec);
      if (!sec.direct) step.lenComputed = true;
    });
  } else if (chain && !chain.match) {
    const small = chain.sections.reduce((a, b) => (a.n <= b.n ? a : b));
    let idx = 0;
    let best = Infinity;
    diams.forEach((d, i) => {
      const dx = Math.abs(d.x - small.x);
      if (dx < best) {
        best = dx;
        idx = i;
      }
    });
    applySection(steps[idx], small);
    notes.push('Длины на чертеже наложены друг на друга. Не хватает ступени — лишние отметьте «остаток».');
  } else {
    steps.forEach((step, i) => applySection(step, sections[i]));
  }

  const missing = steps.filter((s) => s.len == null).length;
  if (overall && missing === 1) {
    const rest = steps.find((s) => s.len == null);
    rest.lenMode = 'rest';
  } else if (overall && missing > 1) {
    notes.push('Длин меньше, чем ступеней. Лишние отметьте «остаток» или впишите с чертежа.');
  }

  if (fillets.length && steps.length > 1) {
    const f = fillets[0];
    let idx = 0;
    let best = Infinity;
    diams.forEach((d, i) => {
      const dx = Math.abs(d.x - f.x);
      if (dx < best) {
        best = dx;
        idx = i;
      }
    });
    if (idx === steps.length - 1) idx -= 1;
    steps[idx].fillet = f.n;
    steps[idx].filletDec = f.dec;
  } else if (fillets.length === 1 && steps.length === 1) {
    notes.push('Галтель R' + String(fillets[0].n).replace('.', ',') + ' есть, а второй ступени нет — R некуда поставить.');
  }

  let chamferLeft = null;
  let chamferRight = null;
  const filletShoulder = steps.findIndex((s, i) => i < steps.length - 1 && s.fillet > 0);
  for (const mark of chamfers) {
    let slot = nearestChamferSlot(mark.x, diams);
    if (mark.kind === 'chamferc') {
      const idx = shoulderBetween(mark.x, diams);
      if (idx == null) continue;
      slot = { kind: 'shoulder', index: idx };
    }
    if ((mark.kind === 'ang' || mark.kind === 'chamferc') && slot && slot.kind === 'shoulder') {
      if (filletShoulder >= 0) slot = { kind: 'shoulder', index: filletShoulder };
      else {
        let idx = slot.index;
        let drop = Math.abs((steps[idx].d || 0) - (steps[idx + 1].d || 0));
        for (let i = 0; i < steps.length - 1; i++) {
          const d = Math.abs((steps[i].d || 0) - (steps[i + 1].d || 0));
          if (d >= 0.2 && d < drop - 0.15) {
            idx = i;
            drop = d;
          }
        }
        slot = { kind: 'shoulder', index: idx };
      }
    }
    if (!slot) continue;
    const ang = mark.kind === 'chamferc' ? 45 : mark.ang != null ? mark.ang : mark.n;
    let sized;
    if (mark.kind === 'chamfer' && mark.c > 0) {
      sized = { c: mark.c, cDec: mark.dec || 0, ang, angDec: 0 };
    } else if (mark.kind === 'chamferc' && slot.kind === 'shoulder') {
      const computed = chamferFromDims(steps[slot.index].d, steps[slot.index + 1].d, 45);
      sized = computed;
    } else if (slot.kind === 'shoulder') {
      sized = chamferFromDims(steps[slot.index].d, steps[slot.index + 1].d, ang);
    } else {
      sized = chamferFromDims(steps[slot.index].d, null, ang);
    }
    if (slot.kind === 'shoulder') {
      steps[slot.index].chamfer = sized;
    } else if (slot.side === 'left') chamferLeft = sized;
    else chamferRight = sized;
  }

  for (const label of labels || []) {
    const spec = parseThreadText(label && label.text);
    if (!spec || !steps.length) continue;
    let idx = 0;
    let best = Infinity;
    steps.forEach((st, i) => {
      if (!(st.d > 0)) return;
      const dist = Math.abs(st.d - spec.d);
      if (dist < best) {
        best = dist;
        idx = i;
      }
    });
    if (best < 3 || steps[idx].d == null) steps[idx].thread = specToThread(spec, steps[idx].thread);
  }

  for (const t of tlens) {
    let idx = -1;
    let best = Infinity;
    steps.forEach((st, i) => {
      if (!st.thread) return;
      const dx = Math.abs((diams[i] && diams[i].x) - t.x);
      if (dx < best) {
        best = dx;
        idx = i;
      }
    });
    if (idx >= 0 && steps[idx].thread) {
      steps[idx].thread.len = t.n;
      steps[idx].thread.lenDec = t.dec;
    }
  }

  let hole = null;
  const holeMark = holesFound.slice().sort((a, b) => a.n - b.n)[0];
  if (holeMark && steps.length) {
    hole = {
      d: holeMark.n,
      dDec: holeMark.dec,
      tol: null,
      depth: null,
      depthDec: 1,
      through: true,
      from: 'left',
      step: 0,
    };
  }

  if (chained) {
    notes.push('Длины на чертеже идут цепочкой от одного торца. Ступени посчитал разностью, проверьте, с какого конца размер.');
  } else if (sections.length && steps.length) {
    const named = sections.map((s) => String(s.n).replace('.', ',')).join(' и ');
    notes.push(
      'Длина ' + named + ' поставлена на ступени слева направо' + (overall ? ', ' + String(overall.n).replace('.', ',') + ' — общая' : '') + '. Если длина на другой ступени, перенесите её.'
    );
  }

  return {
    steps,
    overall: overall
      ? { len: overall.n, lenDec: overall.dec, tol: overall.tol, tech: overall.tech, ref: !!overall.ref }
      : null,
    chamferLeft,
    chamferRight,
    hole,
    notes,
  };
}
