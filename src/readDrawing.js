// Подписи с чертежа → ступени. Числа, которые распознавание не удержало, сюда не дописываются.

function techOf(text) {
  return /\(?\s*[1ilI|]?mexh\.?\s*\)?|\(?\s*техн\.?\s*\)?/i.test(text);
}

function stripTech(text) {
  return text
    .replace(/\(?\s*[1ilI|]?mexh\.?\s*\)?/gi, ' ')
    .replace(/\(?\s*техн\.?\s*\)?/gi, ' ');
}

function isFootnote(text) {
  return /справ|cnpab|размер|p03mep|pa3mep/i.test(text);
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

function tidy(text) {
  let s = String(text);
  s = s.replace(/(?<=\d)\s*[cCсС]\s*(?=\d)/g, ',');
  s = s.replace(/^[9pqoOdDgG]\s*(?=\d\s*[,.]\s*\d)/, 'Ø');
  return s;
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

export function parseLabel(text, score) {
  const raw = tidy(String(text || '')).trim();
  if (!raw || isFootnote(raw)) return null;
  const tech = techOf(raw);
  const { rest, devs } = pullDevs(stripTech(raw));
  const body = rest.replace(/\s+/g, ' ').trim();
  const fillet = /^r(?:o|0|\s)*[,.]?\s*\d/i.test(body);
  const prefix = /^(?:[pрфφø⌀$Ø]|g(?=\d))/i.test(body);
  const star = /\*/.test(body);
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
  const diameter = prefix || (found.dec > 0 && star && !tech);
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
  const tol = Math.abs(es) > 0.0005 || Math.abs(ei) > 0.0005 ? { es, ei, dec: 1 } : null;
  return { n, dec: tol ? 1 : a.dec || 0, tol, tech: direct ? !!a.tech : false, x: a.x };
}

function chainLayout(lengths, diams) {
  if (lengths.length !== diams.length || lengths.length < 2) return null;
  const sorted = lengths.slice().sort((a, b) => a.n - b.n);
  const biggest = sorted[sorted.length - 1];
  const others = sorted.slice(0, -1);
  const restSum = others.reduce((s, l) => s + l.n, 0);
  if (biggest.n + 0.05 >= restSum) return null;
  const marks = [{ n: 0, dec: 0, tol: null, tech: false, x: 0 }, ...sorted];
  const segs = [];
  for (let i = 1; i < marks.length; i++) segs.push(lenDiff(marks[i], marks[i - 1], i === 1));
  if (segs.some((s) => !(s.n > 0.05))) return null;
  const small = others[0];
  const fromRight = Math.abs(small.x - diams[diams.length - 1].x) < Math.abs(small.x - diams[0].x);
  return { overall: biggest, sections: fromRight ? segs.slice().reverse() : segs };
}

export function labelsToPart(labels) {
  const notes = [];
  const parsed = [];
  for (const label of labels) {
    const item = parseLabel(label.text, label.score);
    if (!item) continue;
    parsed.push({ ...item, x: label.x, y: label.y, w: label.w || 0 });
  }
  const diams = parsed.filter((p) => p.kind === 'd').sort((a, b) => a.x - b.x);
  const fillets = parsed.filter((p) => p.kind === 'fillet').sort((a, b) => b.n - a.n);
  const lengths = parsed.filter((p) => p.kind === 'len');
  let overall = null;
  let sections = lengths.slice();
  let chained = false;
  const chain = chainLayout(lengths, diams);
  if (chain) {
    overall = chain.overall;
    sections = chain.sections;
    chained = true;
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

  const steps = diams.map((d, i) => {
    const sec = sections[i] || null;
    const step = {
      d: d.n,
      dDec: d.dec,
      tol: d.tol,
      ref: d.ref,
      tech: d.tech,
      lenMode: null,
      len: sec ? sec.n : null,
      lenDec: sec ? sec.dec : 0,
      lenTol: sec ? sec.tol : null,
      lenTech: sec ? sec.tech : false,
      fillet: null,
      filletDec: 1,
    };
    if (!d.tol && !d.ref) notes.push('Ø' + String(d.n).replace('.', ',') + ': допуск на снимке не разобрал, поставьте его сами.');
    return step;
  });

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
    notes,
  };
}
