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
  const rest = text.replace(/([+*-])\s*(\d+(?:[.,]\d+)?)/g, (full, sign, raw) => {
    const v = devValue(raw);
    if (!(v > 0 && v <= 2)) return full;
    devs.push({ sign: sign === '-' ? -1 : 1, v });
    return ' ';
  });
  return { rest, devs };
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
  const raw = String(text || '').trim();
  if (!raw || isFootnote(raw)) return null;
  const tech = techOf(raw);
  const { rest, devs } = pullDevs(stripTech(raw));
  const body = rest.replace(/\s+/g, ' ').trim();
  const fillet = /^r(?:o|0|\s)*[,.]?\s*\d/i.test(body);
  const diameter = /^(?:[pрфφø⌀$]|g(?=\d))/i.test(body);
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
  if (!fillet && !diameter && found.dec === 0 && found.n < 10 && !devs.length && !tech) return null;
  if (!fillet && !diameter && (score || 0) < 0.85 && found.dec === 0 && found.n < 20 && !devs.length && !tech) return null;
  const kind = fillet ? 'fillet' : diameter ? 'd' : 'len';
  return {
    kind,
    n: found.n,
    dec: found.dec,
    tol: kind === 'fillet' ? null : tolOf(devs),
    tech: kind === 'fillet' ? false : tech,
    ref: kind === 'd' && star,
  };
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
  if (lengths.length >= 2) {
    const biggest = lengths.reduce((a, b) => (a.n >= b.n ? a : b));
    const restSum = lengths.filter((l) => l !== biggest).reduce((s, l) => s + l.n, 0);
    if (biggest.n + 0.05 >= restSum) {
      overall = biggest;
      sections = lengths.filter((l) => l !== biggest);
    }
  }
  sections.sort((a, b) => a.x - b.x);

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
    steps[0].fillet = fillets[0].n;
    steps[0].filletDec = fillets[0].dec;
  } else if (fillets.length === 1 && steps.length === 1) {
    notes.push('Галтель R' + String(fillets[0].n).replace('.', ',') + ' есть, а второй ступени нет — R некуда поставить.');
  }

  if (sections.length && steps.length) {
    const named = sections.map((s) => String(s.n).replace('.', ',')).join(' и ');
    notes.push(
      'Длина ' + named + ' поставлена на ступени слева направо' + (overall ? ', ' + String(overall.n).replace('.', ',') + ' — общая' : '') + '. Если длина на другой ступени, перенесите её.'
    );
  }

  return {
    steps,
    overall: overall
      ? { len: overall.n, lenDec: overall.dec, tol: overall.tol, tech: overall.tech }
      : null,
    notes,
  };
}
