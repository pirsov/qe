// Каталог резьб для токарки: метрическая, дюймовая, трубная, трапецеидальная и PG.
// Шаг всегда в мм. Нитки (TPI) — как на чертеже.

export const THREAD_FAMILIES = [
  { id: 'metric', name: 'Метр.' },
  { id: 'unc', name: 'UNC' },
  { id: 'unf', name: 'UNF' },
  { id: 'unef', name: 'UNEF' },
  { id: 'bsw', name: 'BSW' },
  { id: 'bsf', name: 'BSF' },
  { id: 'g', name: 'Труб. G' },
  { id: 'npt', name: 'NPT' },
  { id: 'tr', name: 'Трап. Tr' },
  { id: 'pg', name: 'PG' },
];

function thComma(n) {
  const s = String(n);
  return s.replace('.', ',');
}

function inch(n, den) {
  return (n / den) * 25.4;
}

function numSize(n) {
  return (0.06 + n * 0.013) * 25.4;
}

function pitchFromTpi(tpi) {
  return Math.round((25.4 / tpi) * 10000) / 10000;
}

function fracChip(num, den) {
  if (den === 1) return String(num) + '″';
  const whole = Math.floor(num / den);
  const rem = num % den;
  if (whole && rem) return whole + '-' + rem + '/' + den + '″';
  if (whole) return whole + '″';
  return num + '/' + den + '″';
}

export const THREADS = [];

function pushTh(row) {
  THREADS.push(row);
  return row;
}

function addMetric() {
  const coarse = [
    [1, 0.25], [1.2, 0.25], [1.4, 0.3], [1.6, 0.35], [1.8, 0.35],
    [2, 0.4], [2.2, 0.45], [2.5, 0.45], [3, 0.5], [3.5, 0.6],
    [4, 0.7], [4.5, 0.75], [5, 0.8], [5.5, 0.9], [6, 1], [7, 1],
    [8, 1.25], [9, 1.25], [10, 1.5], [11, 1.5], [12, 1.75],
    [14, 2], [16, 2], [18, 2.5], [20, 2.5], [22, 2.5],
    [24, 3], [27, 3], [30, 3.5], [33, 3.5], [36, 4],
    [39, 4], [42, 4.5], [45, 4.5], [48, 5], [52, 5],
    [56, 5.5], [60, 5.5], [64, 6], [68, 6], [72, 6],
    [76, 6], [80, 6], [85, 6], [90, 6], [95, 6],
    [100, 6], [105, 6], [110, 6], [115, 6], [120, 6],
    [125, 6], [130, 6], [140, 6], [150, 6], [160, 8],
    [170, 8], [180, 8], [190, 8], [200, 8],
  ];
  const fine = {
    3: [0.35],
    4: [0.5],
    5: [0.5],
    6: [0.75, 0.5],
    8: [1, 0.75],
    10: [1.25, 1, 0.75],
    12: [1.5, 1.25, 1],
    14: [1.5, 1.25, 1],
    16: [1.5, 1],
    18: [2, 1.5, 1],
    20: [2, 1.5, 1],
    22: [2, 1.5, 1],
    24: [2, 1.5, 1],
    27: [2, 1.5, 1],
    30: [3, 2, 1.5, 1],
    33: [3, 2, 1.5],
    36: [3, 2, 1.5],
    39: [3, 2, 1.5],
    42: [4, 3, 2, 1.5],
    45: [4, 3, 2, 1.5],
    48: [4, 3, 2, 1.5],
    52: [4, 3, 2],
    56: [4, 3, 2],
    60: [4, 3, 2],
    64: [4, 3],
    68: [4, 3],
    72: [4, 3],
    80: [4, 3, 2],
    90: [4, 3, 2],
    100: [4, 3, 2],
    110: [4, 3],
    120: [4, 3],
    140: [4, 3],
    160: [6, 4, 3],
    180: [6, 4],
    200: [6, 4],
  };
  for (const [d, p] of coarse) {
    const ds = thComma(d);
    pushTh({
      id: 'M' + d + 'x' + p,
      family: 'metric',
      form: 'iso60',
      angle: 60,
      d,
      pitch: p,
      tpi: null,
      nomKey: 'M' + d,
      chip: 'M' + ds,
      label: 'M' + ds,
      coarse: true,
      taper: 0,
    });
    const extras = fine[d] || [];
    for (const fp of extras) {
      pushTh({
        id: 'M' + d + 'x' + fp,
        family: 'metric',
        form: 'iso60',
        angle: 60,
        d,
        pitch: fp,
        tpi: null,
        nomKey: 'M' + d,
        chip: 'M' + ds,
        label: 'M' + ds + '×' + thComma(fp),
        coarse: false,
        taper: 0,
      });
    }
  }
}

function addUn(family, rows, numbered) {
  for (const row of numbered || []) {
    const [n, tpi, coarse] = row;
    const d = Math.round(numSize(n) * 1000) / 1000;
    const pitch = pitchFromTpi(tpi);
    pushTh({
      id: family.toUpperCase() + '#' + n + '-' + tpi,
      family,
      form: 'iso60',
      angle: 60,
      d,
      pitch,
      tpi,
      nomKey: family + '#' + n,
      chip: '#' + n,
      label: '#' + n + '−' + tpi + ' ' + family.toUpperCase(),
      coarse: coarse !== false,
      taper: 0,
    });
  }
  for (const row of rows) {
    const [num, den, tpi, coarse] = row;
    const d = Math.round(inch(num, den) * 1000) / 1000;
    const pitch = pitchFromTpi(tpi);
    const chip = fracChip(num, den);
    pushTh({
      id: family.toUpperCase() + chip.replace('″', '') + '-' + tpi,
      family,
      form: 'iso60',
      angle: 60,
      d,
      pitch,
      tpi,
      nomKey: family + chip,
      chip,
      label: chip + '−' + thComma(tpi) + ' ' + family.toUpperCase(),
      coarse: coarse !== false,
      taper: 0,
    });
  }
}

function addWhit(family, rows) {
  for (const row of rows) {
    const [num, den, tpi, coarse] = row;
    const d = Math.round(inch(num, den) * 1000) / 1000;
    const pitch = pitchFromTpi(tpi);
    const chip = fracChip(num, den);
    pushTh({
      id: family.toUpperCase() + chip.replace('″', '') + '-' + tpi,
      family,
      form: 'whitworth',
      angle: 55,
      d,
      pitch,
      tpi,
      nomKey: family + chip,
      chip,
      label: chip + '−' + tpi + ' ' + family.toUpperCase(),
      coarse: coarse !== false,
      taper: 0,
    });
  }
}

function addPipe(family, form, angle, taper, prefix, rows) {
  for (const row of rows) {
    const [chip, d, tpi] = row;
    const pitch = pitchFromTpi(tpi);
    pushTh({
      id: family + chip,
      family,
      form,
      angle,
      d,
      pitch,
      tpi,
      nomKey: family + chip,
      chip: prefix + chip,
      label: prefix + chip,
      coarse: true,
      taper,
    });
  }
}

addMetric();

addUn(
  'unc',
  [
    [1, 4, 20], [5, 16, 18], [3, 8, 16], [7, 16, 14], [1, 2, 13],
    [9, 16, 12], [5, 8, 11], [3, 4, 10], [7, 8, 9], [1, 1, 8],
    [9, 8, 7], [5, 4, 7], [11, 8, 6], [3, 2, 6], [7, 4, 5], [2, 1, 4.5],
    [9, 4, 4.5], [5, 2, 4], [11, 4, 4], [3, 1, 4], [7, 2, 4], [4, 1, 4],
  ],
  [
    [1, 64], [2, 56], [3, 48], [4, 40], [5, 40], [6, 32], [8, 32], [10, 24], [12, 24],
  ]
);

addUn(
  'unf',
  [
    [1, 4, 28], [5, 16, 24], [3, 8, 24], [7, 16, 20], [1, 2, 20],
    [9, 16, 18], [5, 8, 18], [3, 4, 16], [7, 8, 14], [1, 1, 12],
    [9, 8, 12], [5, 4, 12], [11, 8, 12], [3, 2, 12],
  ],
  [
    [0, 80], [1, 72], [2, 64], [3, 56], [4, 48], [5, 44], [6, 40], [8, 36], [10, 32], [12, 28],
  ]
);

addUn(
  'unef',
  [
    [1, 4, 32], [5, 16, 32], [3, 8, 32], [7, 16, 28], [1, 2, 28],
    [9, 16, 24], [5, 8, 24], [3, 4, 20], [7, 8, 20], [1, 1, 20],
    [9, 8, 18], [5, 4, 18], [11, 8, 18], [3, 2, 18],
  ],
  [[12, 32]]
);

addWhit('bsw', [
  [1, 8, 40], [3, 16, 24], [1, 4, 20], [5, 16, 18], [3, 8, 16], [7, 16, 14],
  [1, 2, 12], [5, 8, 11], [3, 4, 10], [7, 8, 9], [1, 1, 8],
  [9, 8, 7], [5, 4, 7], [3, 2, 6], [7, 4, 5], [2, 1, 4.5],
]);

addWhit('bsf', [
  [3, 16, 32], [1, 4, 26], [5, 16, 22], [3, 8, 20], [7, 16, 18],
  [1, 2, 16], [9, 16, 16], [5, 8, 14], [3, 4, 12], [7, 8, 11],
  [1, 1, 10], [9, 8, 9], [5, 4, 9], [3, 2, 8], [7, 4, 7], [2, 1, 7],
]);

addPipe('g', 'whitworth', 55, 0, 'G', [
  ['1/16', 7.723, 28], ['1/8', 9.728, 28], ['1/4', 13.157, 19], ['3/8', 16.662, 19],
  ['1/2', 20.955, 14], ['5/8', 22.911, 14], ['3/4', 26.441, 14], ['7/8', 30.201, 14],
  ['1', 33.249, 11], ['1-1/8', 37.897, 11], ['1-1/4', 41.91, 11], ['1-1/2', 47.803, 11],
  ['1-3/4', 53.746, 11], ['2', 59.614, 11], ['2-1/2', 75.184, 11], ['3', 87.884, 11],
  ['4', 113.03, 11],
]);

addPipe('npt', 'npt', 60, 1 / 16, '', [
  ['1/16″ NPT', 7.895, 27], ['1/8″ NPT', 10.242, 27], ['1/4″ NPT', 13.616, 18],
  ['3/8″ NPT', 17.055, 18], ['1/2″ NPT', 21.223, 14], ['3/4″ NPT', 26.567, 14],
  ['1″ NPT', 33.228, 11.5], ['1-1/4″ NPT', 41.985, 11.5], ['1-1/2″ NPT', 48.054, 11.5],
  ['2″ NPT', 60.092, 11.5], ['2-1/2″ NPT', 72.699, 8], ['3″ NPT', 88.598, 8],
  ['4″ NPT', 113.973, 8],
]);

{
  const traps = [
    [8, 1.5], [10, 2], [12, 3], [14, 3], [16, 4], [18, 4], [20, 4], [22, 5],
    [24, 5], [26, 5], [28, 5], [30, 6], [32, 6], [36, 6], [40, 7], [44, 7],
    [48, 8], [50, 8], [52, 8], [60, 9], [70, 10], [80, 10], [90, 12], [100, 12],
    [120, 14], [140, 14], [160, 16],
  ];
  const trapFine = {
    16: [2],
    20: [2],
    24: [3, 2],
    30: [3],
    36: [3],
    40: [3],
    48: [3],
    60: [3],
  };
  for (const [d, p] of traps) {
    pushTh({
      id: 'Tr' + d + 'x' + p,
      family: 'tr',
      form: 'trap',
      angle: 30,
      d,
      pitch: p,
      tpi: null,
      nomKey: 'Tr' + d,
      chip: 'Tr' + d,
      label: 'Tr' + d + '×' + thComma(p),
      coarse: true,
      taper: 0,
    });
    for (const fp of trapFine[d] || []) {
      pushTh({
        id: 'Tr' + d + 'x' + fp,
        family: 'tr',
        form: 'trap',
        angle: 30,
        d,
        pitch: fp,
        tpi: null,
        nomKey: 'Tr' + d,
        chip: 'Tr' + d,
        label: 'Tr' + d + '×' + thComma(fp),
        coarse: false,
        taper: 0,
      });
    }
  }
}

{
  const pgs = [
    [7, 12.5, 1.411],
    [9, 15.2, 1.411],
    [11, 18.6, 1.411],
    [13.5, 20.4, 1.411],
    [16, 22.5, 1.411],
    [21, 28.3, 1.588],
    [29, 37.0, 1.588],
    [36, 47.0, 1.588],
    [42, 54.0, 1.588],
    [48, 59.3, 1.588],
  ];
  for (const [nom, d, p] of pgs) {
    const chip = 'PG' + thComma(nom);
    pushTh({
      id: 'PG' + nom,
      family: 'pg',
      form: 'whitworth',
      angle: 80,
      d,
      pitch: p,
      tpi: Math.round(25.4 / p),
      nomKey: 'PG' + nom,
      chip,
      label: chip,
      coarse: true,
      taper: 0,
    });
  }
}

export function threadById(id) {
  return THREADS.find((t) => t.id === id) || null;
}

export function familyOf(id) {
  return THREAD_FAMILIES.find((f) => f.id === id) || null;
}

export function usesTpi(th) {
  if (!th) return false;
  return th.tpi != null && th.family !== 'metric' && th.family !== 'tr' && th.family !== 'pg';
}

export function nomsOf(family) {
  const map = new Map();
  for (const t of THREADS) {
    if (t.family !== family) continue;
    if (!map.has(t.nomKey)) map.set(t.nomKey, { nomKey: t.nomKey, d: t.d, chip: t.chip, items: [] });
    map.get(t.nomKey).items.push(t);
  }
  return [...map.values()];
}

export function pitchesOf(family, nomKey) {
  return THREADS.filter((t) => t.family === family && t.nomKey === nomKey);
}

export function suggestThread(d, family) {
  const pool = family
    ? THREADS.filter((t) => t.family === family)
    : THREADS.filter((t) => t.coarse);
  if (!pool.length) return THREADS[0];
  if (!(d > 0)) {
    const m10 = threadById('M10x1.5');
    if (!family || family === 'metric') return m10 || pool[0];
    return pool.find((t) => t.coarse) || pool[0];
  }
  const closest = (list) => {
    let best = list[0];
    let bestD = Infinity;
    for (const t of list) {
      const dist = Math.abs(t.d - d) + (t.coarse ? 0 : 0.04);
      if (dist < bestD) {
        bestD = dist;
        best = t;
      }
    }
    return { spec: best, dist: Math.abs(best.d - d) };
  };
  if (family) return closest(pool).spec;
  const any = closest(pool);
  const metric = closest(pool.filter((t) => t.family === 'metric'));
  // Точное попадание в дюйм/трубу (1/2″ = 12,7) важнее ближайшей метрической.
  if (any.spec && any.dist <= 0.18) return any.spec;
  if (metric.spec && metric.dist <= 1.2) return metric.spec;
  return any.spec;
}

export function threadLabel(th) {
  if (!th) return 'резьба';
  if (th.label) return th.label;
  if (th.family === 'metric') return 'M' + thComma(th.d) + '×' + thComma(th.pitch);
  return 'P' + thComma(th.pitch);
}

export function threadGeom(th) {
  const P = th && th.pitch > 0 ? Number(th.pitch) : 1;
  const d = th && th.d > 0 ? Number(th.d) : 10;
  const form = th && th.form ? th.form : 'iso60';
  let hRad;
  if (form === 'trap') hRad = 0.5 * P + (P < 5 ? 0.25 : 0.5);
  else if (form === 'whitworth') hRad = 0.640327 * P;
  else hRad = 0.541266 * P;
  const minor = Math.round((d - 2 * hRad) * 1000) / 1000;
  const tap = Math.round((d - P) * 1000) / 1000;
  return {
    P,
    d,
    hRad: Math.round(hRad * 1000) / 1000,
    minor,
    tap: tap > 1 ? tap : Math.max(0.8, minor),
    angle: th && th.angle ? th.angle : 60,
    taper: th && th.taper ? th.taper : 0,
  };
}

export function threadSpan(stepLen, th) {
  if (!th || !(stepLen > 0.2)) return null;
  const full = !(th.len > 0);
  const w = full ? stepLen : Math.min(Number(th.len), stepLen * 0.98);
  if (!(w > 0.15)) return null;
  const off = th.offset != null && th.offset > 0 ? Number(th.offset) : 0;
  let z0;
  let z1;
  if (th.from === 'left') {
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

export function specToThread(spec, prev) {
  const keep = prev || {};
  return {
    id: spec.id,
    family: spec.family,
    form: spec.form,
    angle: spec.angle,
    d: spec.d,
    pitch: spec.pitch,
    tpi: spec.tpi,
    nomKey: spec.nomKey,
    chip: spec.chip,
    label: spec.label,
    coarse: !!spec.coarse,
    taper: spec.taper || 0,
    side: keep.side === 'int' ? 'int' : 'ext',
    hand: keep.hand === 'lh' ? 'lh' : 'rh',
    len: keep.len != null && keep.len > 0 ? keep.len : null,
    lenDec: keep.lenDec || 1,
    from: keep.from === 'left' ? 'left' : 'right',
    offset: keep.offset != null ? keep.offset : 0,
    offsetDec: keep.offsetDec || 1,
  };
}

export function newThread(step) {
  const spec = suggestThread(step && step.d);
  return specToThread(spec, null);
}

export function parseThreadText(text) {
  const s = String(text || '')
    .replace(/,/g, '.')
    .replace(/[хХ×*·]/g, 'x')
    .replace(/[Мм](?=\s*\d)/g, 'M')
    .replace(/M\s*(\d)[OoОо](?=\D|$)/g, 'M$10')
    .replace(/\s+/g, ' ')
    .trim();
  if (/M\s*\d+(?:\.\d+)?\s*:\s*\d/i.test(s)) return null;
  let m = s.match(/(?:^|[^A-Za-zА-Яа-я])M\s*(\d+(?:\.\d+)?)\s*(?:x\s*(\d+(?:\.\d+)?))?/i);
  if (m) {
    const tail = s.slice((m.index || 0) + m[0].length);
    if (/^[A-Za-zА-Яа-я]/.test(tail)) return null;
    const d = Number(m[1]);
    let p = m[2] ? Number(m[2]) : null;
    if (p && p >= 10 && p <= 99 && String(m[2]).length === 2) {
      const maybe = Number(String(m[2])[0] + '.' + String(m[2])[1]);
      if (maybe >= 0.25 && maybe <= 8) p = maybe;
    }
    const looksReal = p != null || /-\s*\d\s*[gGhHeE]/.test(s);
    if (d < 1.6 || d > 80) return null;
    if (d < 4 && !looksReal) return null;
    const pool = THREADS.filter((t) => t.family === 'metric' && Math.abs(t.d - d) < 0.05);
    if (!pool.length) return null;
    if (p) {
      const hit = pool.find((t) => Math.abs(t.pitch - p) < 0.02);
      if (hit) return hit;
      const coarse = pool.find((t) => t.coarse) || pool[0];
      if (Math.abs((coarse && coarse.pitch) - p) < 0.15) return coarse;
    }
    return pool.find((t) => t.coarse) || pool[0];
  }
  m = s.match(/\bTr\s*(\d+)\s*(?:x\s*(\d+(?:\.\d+)?))?/i);
  if (m) {
    const d = Number(m[1]);
    const p = m[2] ? Number(m[2]) : null;
    const pool = THREADS.filter((t) => t.family === 'tr' && t.d === d);
    if (!pool.length) return null;
    if (p) return pool.find((t) => Math.abs(t.pitch - p) < 0.02) || pool[0];
    return pool.find((t) => t.coarse) || pool[0];
  }
  m = s.match(/\bG\s*(\d+(?:[./]\d+)?(?:-\d+(?:\/\d+)?)?)/i);
  if (m) {
    const key = 'G' + m[1];
    return THREADS.find((t) => t.family === 'g' && (t.chip === key || t.chip.replace('G', '') === m[1])) || null;
  }
  m = s.match(/\b(\d+)\s*\/\s*(\d+)\s*[″"']?\s*[-−]\s*(\d+)/);
  if (m) {
    const d = inch(Number(m[1]), Number(m[2]));
    const tpi = Number(m[3]);
    let best = null;
    let bestDist = 0.4;
    for (const t of THREADS) {
      if (t.tpi == null) continue;
      const dist = Math.abs(t.d - d) + Math.abs(t.tpi - tpi) * 0.02;
      if (dist < bestDist) {
        bestDist = dist;
        best = t;
      }
    }
    return best;
  }
  m = s.match(/\bPG\s*(\d+(?:\.\d+)?)/i);
  if (m) return THREADS.find((t) => t.family === 'pg' && Math.abs(t.d) && t.chip.replace(',', '.') === 'PG' + m[1]) || threadById('PG' + m[1]);
  return null;
}
