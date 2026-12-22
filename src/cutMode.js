// Режимы резания для универсального станка Иж 1И611П по литературе токаря.
// Порядок назначения: глубина из геометрии, подача по таблице, скорость по формуле
// V = Cv / (T^m · t^x · S^y) · Kv, обороты n = 1000·V / (π·D).
// Коэффициенты продольного точения конструкционной стали Т15К6 — справочник технолога
// (σв 750 МПа, T = 60 мин). Поправки: Кмv = Кr·(750/σв), Кпv, Киv, Кφv.
// Подачи и режимы прочих операций: Зайцев Б. Г. и др. «Справочник молодого токаря» (1972),
// табл. 49, 50, 56, 57, 68–70, 72, 78, 98, 145; Бергер И. И. «Токарное дело» (1980);
// паспорт станка 1И611П.
// Режимы УП Fanuc считаются отдельно (model.js) и здесь не используются.

import { IZH_N, IZH_SZ, IZH_SX, THREAD_N_MAX } from './izh.js';

// Паспорт 1И611П: наибольший крутящий момент на шпинделе, кгс·см. Где в паспорте стоит прочерк —
// ограничение по мощности двигателя 3 кВт с КПД ступени.
const IZH_ETA = [
  0.73, 0.73, 0.73, 0.728, 0.728, 0.728, 0.779, 0.786, 0.786, 0.761, 0.716, 0.649, 0.75, 0.75, 0.75, 0.803, 0.81, 0.81,
  0.784, 0.738, 0.669,
];
const IZH_TORQUE = [
  3800, 3800, 3800, 3800, 3800, 3375, 2840, 2290, 1830, 1390, 1040, 760, 490, 490, 437, 366, 295, 235, 183, 134, 97,
];
const MOTOR_KW = 3;

// Табл. 53: черновое обтачивание стали, Т15К6, T = 60 мин, σв 70–80 кгс/мм², φ = 45°.
const STEEL_ROUGH = {
  s: [0.3, 0.5, 0.6, 0.8, 1.0, 1.2],
  rows: [
    [1, [230, 200, 190, 172, 158, 148]],
    [2, [212, 182, 173, 155, 141, 132]],
    [3, [198, 166, 157, 140, 127, 120]],
  ],
};
// Табл. 54: чистовое обтачивание стали.
const STEEL_FINISH = {
  s: [0.15, 0.2, 0.3, 0.4],
  rows: [
    [0.3, [290, 255, 240, 228]],
    [0.5, [282, 247, 233, 221]],
    [1, [270, 235, 222, 210]],
    [1.5, [253, 220, 208, 199]],
  ],
};
// Табл. 56: черновое обтачивание серого чугуна твёрдым сплавом.
const CAST_ROUGH = {
  s: [0.3, 0.5, 0.6, 0.8, 1.0],
  rows: [
    [1, [160, 143, 133, 121, 111]],
    [2, [148, 131, 121, 110, 100]],
    [3, [138, 121, 111, 100, 91]],
  ],
};
// Табл. 57: чистовое обтачивание серого чугуна.
const CAST_FINISH = {
  s: [0.15, 0.2, 0.3, 0.4],
  rows: [
    [0.5, [196, 186, 172, 162]],
    [1, [187, 176, 162, 152]],
    [1.5, [175, 165, 152, 144]],
  ],
};

// Табл. 55: поправка на σв стали.
function kSigmaSteel(kgf) {
  if (kgf < 50) return 1.65;
  if (kgf < 60) return 1.35;
  if (kgf < 70) return 1.15;
  if (kgf < 80) return 1.0;
  if (kgf < 90) return 0.88;
  if (kgf <= 100) return 0.75;
  return 0.75 * Math.pow(100 / kgf, 1.5);
}

// Табл. 63: быстрорежущие резцы, поправка на материал (середина диапазона).
function kSigmaHss(kgf) {
  if (kgf < 50) return 2.63;
  if (kgf < 70) return 1.7;
  if (kgf <= 90) return 1.0;
  return Math.pow(80 / kgf, 1.5);
}

// Твёрдость чугуна по σв: для СЧ HB ≈ 100 + 0,44·σв.
function castHb(sigma) {
  return 100 + 0.44 * sigma;
}

function kCastHb(hb) {
  if (hb < 160) return 1.34;
  if (hb < 180) return 1.15;
  if (hb <= 200) return 1.0;
  if (hb <= 220) return 0.88;
  return 0.77;
}

function cutLerp(a, b, k) {
  return a + (b - a) * k;
}

// Билинейная интерполяция таблицы v(t, S) с выходом за край по степени: v ~ S^-0,3, t^-0,15.
function tableV(tab, t, s) {
  const ss = tab.s;
  let v;
  // Ниже края таблицы скорость не поднимают: строки справочника на меньшую подачу не рассчитаны.
  if (s <= ss[0]) v = (i) => tab.rows[i][1][0];
  else if (s >= ss[ss.length - 1]) {
    const last = ss.length - 1;
    v = (i) => tab.rows[i][1][last] * Math.pow(ss[last] / s, 0.35);
  } else {
    let j = 0;
    while (j < ss.length - 2 && s > ss[j + 1]) j++;
    const k = (s - ss[j]) / (ss[j + 1] - ss[j]);
    v = (i) => cutLerp(tab.rows[i][1][j], tab.rows[i][1][j + 1], k);
  }
  const rows = tab.rows;
  if (t <= rows[0][0]) return v(0);
  if (t >= rows[rows.length - 1][0]) {
    const last = rows.length - 1;
    return v(last) * Math.pow(rows[last][0] / t, 0.15);
  }
  let i = 0;
  while (i < rows.length - 2 && t > rows[i + 1][0]) i++;
  const k = (t - rows[i][0]) / (rows[i + 1][0] - rows[i][0]);
  return cutLerp(v(i), v(i + 1), k);
}

function cutIsSteel(g) {
  return g === 'carbon' || g === 'alloy' || g === 'tool' || g === 'custom' || !g;
}

// Продольное точение конструкционной стали резцом Т15К6, σв 750 МПа, без охлаждения.
// Подача задаёт строку: Cv, x, y, m. Стойкость T = 60 мин.
function steelCoef(s) {
  if (s <= 0.3) return { Cv: 420, x: 0.15, y: 0.2, m: 0.2 };
  if (s <= 0.7) return { Cv: 350, x: 0.15, y: 0.35, m: 0.2 };
  return { Cv: 340, x: 0.15, y: 0.45, m: 0.2 };
}

function steelFormulaV(t, s) {
  const c = steelCoef(s);
  const v = c.Cv / (Math.pow(60, c.m) * Math.pow(Math.max(t, 0.1), c.x) * Math.pow(Math.max(s, 0.02), c.y));
  return { v, ...c, T: 60 };
}

// Кr для резца из твёрдого сплава: углеродистая 1,0; хромистая 0,95.
function steelKr(group) {
  return group === 'alloy' ? 0.95 : 1;
}

// Материал резца тот же, что указан в карте: Т15К6 для сталей, ВК8 для остальных.
export function cutGrade(group) {
  return cutIsSteel(group) ? 'Т15К6' : 'ВК8';
}

// Группа для таблиц: нержавеющая и инструментальная сталь приравнены к легированной (табл. 60: хромистая сталь).
function cutFam(group) {
  if (group === 'cast') return 'cast';
  if (group === 'al') return 'al';
  if (group === 'cu') return 'cu';
  if (group === 'ti') return 'ti';
  if (group === 'stainless' || group === 'tool') return 'alloy';
  return cutIsSteel(group) ? 'carbon' : 'carbon';
}

// Скорость резания по таблице и поправки. finish — малые t и S (табл. 54, 57), иначе черновая таблица.
// Возвращает скорость и перечень поправок для объяснения.
export function cutSpeed(o) {
  const g = cutFam(o.group);
  const sigma = o.sigma > 0 ? o.sigma : 600;
  const kgf = sigma / 10;
  const t = Math.max(0.1, o.t || 1);
  const s = Math.max(0.02, o.s || 0.2);
  const finish = !!o.finish;
  const corr = [];
  let v;
  let base;
  // Углеродистая и легированная сталь: скорость по формуле, не по одной таблице на все случаи.
  // Инструментальная и нержавеющая остаются на таблицах: для них другие Cv и Kr.
  const formulaSteel = o.group === 'carbon' || o.group === 'alloy' || o.group === 'custom' || !o.group;
  let formula = null;
  if (formulaSteel) {
    const f = steelFormulaV(t, s);
    const kr = steelKr(o.group === 'alloy' ? 'alloy' : 'carbon');
    const km = kr * Math.pow(750 / sigma, 1);
    corr.push(['σв ' + Math.round(sigma) + ' МПа', km]);
    let kv = km;
    if (o.grade === 'ВК8') {
      corr.push(['резец ВК8 вместо Т15К6', 0.4]);
      kv *= 0.4;
    }
    if (o.phi >= 85) {
      corr.push(['φ = 90°', 0.7]);
      kv *= 0.7;
    } else if (o.phi && Math.abs(o.phi - 60) < 5) {
      corr.push(['φ = 60°', 0.9]);
      kv *= 0.9;
    }
    if (o.skin) {
      corr.push(['корка проката', 0.9]);
      kv *= 0.9;
    }
    v = f.v * kv;
    formula = { Cv: f.Cv, x: f.x, y: f.y, m: f.m, T: f.T, t, s, kv, v0: f.v };
    base =
      'формуле V = Cv / (T^m · t^x · S^y) · Kv: Cv = ' +
      f.Cv +
      ', m = 0,2, x = 0,15, y = ' +
      String(f.y).replace('.', ',') +
      ', T = 60 мин';
  } else if (g === 'carbon' || g === 'alloy') {
    v = tableV(finish ? STEEL_FINISH : STEEL_ROUGH, t, s);
    base = (finish ? 'табл. 54' : 'табл. 53') + ' (сталь σв 70–80 кгс/мм², Т15К6, φ = 45°)';
    const k = kSigmaSteel(kgf);
    if (Math.abs(k - 1) > 0.01) corr.push(['σв ' + cutFmtK(kgf) + ' кгс/мм²', k]);
    v *= k;
    if (o.grade === 'ВК8') {
      corr.push(['резец ВК8 вместо Т15К6', 0.4]);
      v *= 0.4;
    }
  } else if (g === 'cast') {
    v = tableV(finish ? CAST_FINISH : CAST_ROUGH, t, s);
    base = (finish ? 'табл. 57' : 'табл. 56') + ' (серый чугун)';
    const k = kCastHb(castHb(sigma));
    if (Math.abs(k - 1) > 0.01) corr.push(['твёрдость ~HB ' + Math.round(castHb(sigma)), k]);
    v *= k * 0.83;
    corr.push(['резец ВК8 вместо ВК6', 0.83]);
  } else if (g === 'ti') {
    // Титановые сплавы: скорость в 3–4 раза ниже, чем для стали (Косилова, Мещеряков: Кv 0,35 для ВТ6).
    v = tableV(finish ? STEEL_FINISH : STEEL_ROUGH, t, s) * 0.3;
    base = 'скорость для стали, сниженная для титанового сплава';
    corr.push(['титановый сплав', 0.3]);
  } else {
    // Табл. 62: цветные металлы, быстрорежущий резец; твёрдый сплав ВК6 — в 2,7 раза выше, ВК8 — 0,83 от ВК6.
    const soft = g === 'al' ? sigma < 250 : sigma < 300;
    let lo;
    let hi;
    if (g === 'al') [lo, hi] = finish ? [778, 447] : [589, 288];
    else [lo, hi] = finish ? [329, 189] : [249, 122];
    v = (soft ? hi * 1.25 : (lo + hi) / 2) * 2.7 * 0.83;
    base = 'табл. 62 (' + (g === 'al' ? 'алюминий' : 'латунь') + ', быстрорежущий резец), для твёрдого сплава ×2,7';
    corr.push(['резец ВК8 вместо ВК6', 0.83]);
  }
  if (!formula && o.phi >= 85) {
    const k = g === 'cast' ? 0.79 : g === 'al' || g === 'cu' ? 0.85 : 0.81;
    corr.push(['φ = 90°', k]);
    v *= k;
  } else if (!formula && o.phi && Math.abs(o.phi - 60) < 5) {
    corr.push(['φ = 60°', 0.92]);
    v *= 0.92;
  }
  if (!formula && o.skin) {
    const k = g === 'cast' ? 0.8 : 0.85;
    corr.push(['корка проката', k]);
    v *= k;
  }
  if (o.cool) {
    const k = kgf > 80 ? 1.15 : 1.2;
    corr.push(['охлаждение', k]);
    v *= k;
  }
  if (o.face) {
    // Подрезной резец: 0,8 от скорости продольного точения.
    corr.push(['подрезной резец', 0.8]);
    v *= 0.8;
  }
  return { v: Math.max(8, v), base, corr, formula };
}

function cutFmtK(x) {
  return String(Math.round(x * 10) / 10).replace('.', ',');
}

// Сила резания Pz, кгс, и мощность, кВт.
function cutPower(o, v) {
  const g = cutFam(o.group);
  const sigma = o.sigma > 0 ? o.sigma : 600;
  let cp = 300;
  let kp = Math.pow(sigma / 750, 0.75);
  if (g === 'cast') {
    cp = 92;
    kp = Math.pow(castHb(sigma) / 190, 0.6);
  } else if (g === 'al') {
    cp = 40;
    kp = 1;
  } else if (g === 'cu') {
    cp = 55;
    kp = 1;
  } else if (g === 'ti') {
    cp = 300;
  }
  if (o.phi >= 85) cp *= 0.89;
  const pz = cp * o.t * Math.pow(o.s, 0.75) * Math.pow(Math.max(v, 10) / 100, -0.15) * kp;
  return { pz, kw: (pz * v) / 6120 };
}

function torqueAt(n) {
  const i = IZH_N.indexOf(n);
  return i >= 0 ? IZH_TORQUE[i] : IZH_TORQUE[0];
}

function powerAt(n) {
  const i = IZH_N.indexOf(n);
  return MOTOR_KW * (i >= 0 ? IZH_ETA[i] : 0.75);
}

// Обороты: ближайшая меньшая ступень; большая — если она выше расчётной не более чем на 5 % (Бергер).
function cutPickN(v, d) {
  const want = (1000 * v) / (Math.PI * d);
  const nMax = IZH_N[IZH_N.length - 1];
  if (want >= nMax) return { n: nMax, want, maxed: want > nMax * 1.05 };
  let n = IZH_N[0];
  for (const x of IZH_N) if (x <= want) n = x;
  const up = IZH_N.find((x) => x > want);
  if (up && up <= want * 1.05) n = up;
  return { n, want, maxed: false };
}

function stepDown(n) {
  const i = IZH_N.indexOf(n);
  return i > 0 ? IZH_N[i - 1] : n;
}

function feedDown(list, s) {
  let best = list[0];
  for (const x of list) if (x <= s + 1e-9) best = x;
  return best;
}

function feedNear(list, s) {
  let best = list[0];
  for (const x of list) if (Math.abs(x - s) < Math.abs(best - s)) best = x;
  return best;
}

// Табл. 49: черновая подача для стали, державка 16×25, t до 3 мм — нижние значения (меньшая державка 16×16, табл. 49, прим. 1).
function roughFeedTable(d, group) {
  const g = cutFam(group);
  let s = d <= 20 ? 0.3 : d <= 40 ? 0.4 : d <= 60 ? 0.5 : 0.6;
  if (g === 'alloy') s -= 0.05;
  if (g === 'cast') s += 0.05;
  if (g === 'cu') s += 0.1;
  if (g === 'al') s += 0.1;
  if (g === 'ti') s = Math.min(s, 0.2);
  return Math.round(s * 100) / 100;
}

// Табл. 50: чистовая подача по классу чистоты и радиусу вершины, с поправками на σв и скорость.
function finishFeedTable(ra, r, kgf, v, group) {
  const g = cutFam(group);
  const soft = g === 'cast' || g === 'cu';
  let row;
  if (ra <= 1.25) row = soft ? [0.1, 0.12, 0.2] : [0.11, 0.14, 0.18];
  else if (ra <= 2.5) row = soft ? [0.15, 0.2, 0.35] : [0.2, 0.3, 0.35];
  else row = soft ? [0.25, 0.4, 0.5] : [0.4, 0.55, 0.65];
  const rr = Math.max(0.2, r || 0.4);
  let s;
  if (rr <= 0.5) s = row[0] * (rr < 0.5 ? Math.sqrt(rr / 0.5) : 1);
  else if (rr <= 1) s = cutLerp(row[0], row[1], (rr - 0.5) / 0.5);
  else s = cutLerp(row[1], row[2], Math.min(1, (rr - 1) / 1));
  if (g === 'carbon' || g === 'alloy') {
    s *= kgf < 50 ? 0.7 : kgf < 70 ? 0.75 : kgf <= 90 ? 1 : 1.25;
    if (v > 0) s *= v <= 50 ? 0.8 : v <= 100 ? 1 : 1.2;
  }
  if (g === 'ti') s = Math.min(s, 0.12);
  return s;
}

// Требуемый класс чистоты: после черновой — без требований, под шлифование — 5-й (Ra 2,5), окончательно — 6-й (Ra 1,25).
function finishRa(spec) {
  if (spec.ra > 0) return spec.ra;
  return spec.grind ? 2.5 : 1.25;
}

function cutR2(x) {
  return Math.round(x * 100) / 100;
}

function cutR1(x) {
  return Math.round(x * 10) / 10;
}

// Жёсткость: допустимая радиальная сила по прогибу. Прогиб не более 0,05 мм (вал в патроне с центром) —
// это меньше припуска на чистовую обработку и допуска 9–11 квалитета для валов до Ø50.
function pyAllow(spec) {
  const d = spec.dMin > 0 ? spec.dMin : spec.d;
  // С люнетом пролёт между опорами примерно вдвое короче, а прогиб балки зависит от куба длины.
  const L = spec.L > 0 ? (spec.lunet ? spec.L / 2 : spec.L) : 0;
  if (!(L > 0) || !(d > 0)) return Infinity;
  const E = spec.group === 'al' ? 7100 : spec.group === 'cu' || spec.group === 'cast' ? 11000 : 21000;
  const I = (Math.PI * Math.pow(d, 4)) / 64;
  // Патрон с центром: расчётная схема — балка, защемлённая одним концом и опёрнутая другим, сила посередине: δ = 7·P·L³/(768·E·I).
  const k = spec.center === false ? 3 : 768 / 7;
  const f = spec.finish ? 0.02 : 0.05;
  return (f * k * E * I) / Math.pow(L, 3);
}

// Ручной режим из раздела УП: значения токаря, приведённые к ступеням станка.
function manualMode(cut, d, kind) {
  const finish = kind !== 'rough';
  const v = cut.vc || 120;
  const p = cutPickN(v, d);
  const axis = kind === 'face' || kind === 'groove' ? 'x' : 'z';
  const s = kind === 'thread' ? 0 : feedNear(axis === 'x' ? IZH_SX : IZH_SZ, finish ? cut.feedFinish || 0.08 : cut.feedRough || 0.16);
  return { n: p.n, s, t: kind === 'rough' ? cut.doc || 1 : kind === 'finish' ? Math.min(0.5, cut.doc || 0.5) : 0, axis, maxed: p.maxed, vc: cutR1((Math.PI * d * p.n) / 1000), vcAim: v, manual: true, info: null };
}

// spec: { kind, d, group, sigma, noseR, ra, L, dMin, center, skin, grind, pitch, manual, cut, tMax }
export function latheMode(spec) {
  const kind = spec.kind || 'rough';
  const d = spec.d;
  if (!(d > 0)) return { n: 0, s: 0, t: 0, axis: 'z', pitch: 0, maxed: false, vc: 0, vcAim: 0, kind, info: null };
  const cut = spec.cut || {};
  const group = spec.group || 'carbon';
  const sigma = spec.sigma > 0 ? spec.sigma : 600;
  const kgf = sigma / 10;
  const grade = cutGrade(group);
  const out = { axis: 'z', pitch: 0, kind, manual: false };
  if (spec.manual && (kind === 'rough' || kind === 'finish' || kind === 'face' || kind === 'chamfer')) {
    return { ...out, ...manualMode(cut, d, kind), pitch: 0 };
  }
  let t = 0;
  let s = 0;
  let v = 0;
  let phi = 90;
  let info = { grade, kgf: cutR1(kgf), limit: [] };
  if (kind === 'rough' || kind === 'finish') {
    const finish = kind === 'finish';
    const stock = spec.stock > 0 ? spec.stock : 1;
    if (finish) {
      // Чистовой проход: 0,1–0,4 мм для 6–7-го класса, 0,5–2 мм для 5-го и грубее (Зайцев, «Общие указания»).
      const ra = finishRa(spec);
      t = ra <= 1.25 ? Math.min(0.4, Math.max(0.25, stock)) : Math.min(1, Math.max(0.5, Math.min(stock, 0.5)));
      if (stock < t) t = Math.max(0.1, stock);
      t = cutR2(t);
      info.ra = ra;
    } else {
      // Черновая: весь припуск за один проход, если позволяют жёсткость и мощность (Бергер, § 83; Зайцев, «Общие указания»).
      // Черновой проход 1,5–2,5 мм, если припуск больше. Весь припуск за один проход — только если он не больше 2,5 мм.
      t = Math.min(stock, spec.tMax > 0 ? Math.min(spec.tMax, 2.5) : 2.5);
      // Остаток меньше 0,5 мм снимают вместе с предыдущим проходом: тонкий слой твёрдый сплав не режет.
      if (stock - t > 0.01 && stock - t < 0.5 && stock <= (spec.tMax || 3) + 0.5) t = stock;
      t = cutR1(t);
    }
    // Подача.
    let sTab;
    if (finish) {
      const vGuess = cutSpeed({ group, sigma, grade, t, s: 0.1, finish: true, phi }).v;
      sTab = finishFeedTable(finishRa(spec), spec.noseR, kgf, vGuess, group);
    } else {
      sTab = roughFeedTable(d, group);
      if (spec.skin) sTab *= 0.85;
    }
    if (finish) {
      // Табл. 50 рассчитана на радиус вершины от 0,5 мм. При меньшем радиусе подачу ограничивают
      // по высоте гребешка Ra = 125·S²/R, иначе класс чистоты не выдерживается.
      const r = spec.noseR > 0 ? spec.noseR : 0.4;
      const sRa = Math.sqrt((finishRa(spec) * r) / 125);
      if (sRa < sTab) {
        info.sRa = cutR2(sRa);
        sTab = sRa;
      }
    }
    if (spec.sMax > 0) sTab = Math.min(sTab, spec.sMax);
    s = feedDown(IZH_SZ, sTab);
    info.sTab = cutR2(sTab);
    // Проверка по жёсткости: радиальная сила Py ≈ 0,4·Pz при φ = 45° и вдвое меньше при φ = 90°.
    // Сначала снижают глубину, затем подачу: при t меньше радиуса вершины резец скоблит и дробит.
    const py = pyAllow({ ...spec, finish });
    const stiff = (tt, ss) => {
      const vv = cutSpeed({ group, sigma, grade, t: tt, s: ss, finish, phi }).v;
      const f = cutPower({ group, sigma, t: tt, s: ss, phi }, Math.min(vv, (Math.PI * d * 2000) / 1000));
      return 0.2 * f.pz <= py;
    };
    const sFloor = finish ? 0.05 : 0.1;
    const tFloor = finish ? 0.2 : Math.max(0.5, 1.5 * (spec.noseR || 0.4));
    if (!stiff(t, s)) {
      info.limit.push('жёсткость');
      while (t > tFloor + 1e-9 && !stiff(t, s)) t = Math.max(tFloor, cutR1(t - 0.1));
      while (s > sFloor && !stiff(t, s)) s = feedDown(IZH_SZ, s - 1e-6);
    }
    // Скорость по таблице с поправками, обороты из скорости и диаметра. Глубину и подачу после этого
    // меняют только если не проходит мощность: тогда скорость и обороты считают заново.
    const vc = (n) => (Math.PI * d * n) / 1000;
    const speedOf = () => {
      const sp = cutSpeed({ group, sigma, grade, t, s, finish, phi, skin: spec.skin && !finish, cool: spec.cool });
      let vv = sp.v;
      // Ориентир для стали 45 твёрдым сплавом: черновая 80–120 м/мин, чистовая 150–250 м/мин.
      // Формула даёт верхнюю расчётную скорость; назначают её, пока она не выше ориентира.
      sp.vForm = sp.v;
      if (spec.mark === '45' && grade === 'Т15К6') {
        const hi = finish ? 250 : 120;
        if (vv > hi) {
          sp.corr = sp.corr.concat([['сталь 45, верх ориентира ' + hi + ' м/мин', hi / vv]]);
          vv = hi;
        }
      }
      return { sp, v: vv };
    };
    let got = speedOf();
    v = got.v;
    info.speed = got.sp;
    let p = cutPickN(v, d);
    const over = (n, ss, tt) => {
      const f = cutPower({ group, sigma, t: tt, s: ss, phi }, vc(n));
      return f.kw > powerAt(n) || (f.pz * d) / 20 > torqueAt(n);
    };
    if (over(p.n, s, t)) {
      info.limit.push('мощность');
      const vFloor = grade === 'Т15К6' || grade === 'ВК8' ? 100 : 25;
      const tFloorP = finish ? 0.2 : 0.8;
      // Черновая: сначала снижают подачу до 0,2 мм/об, глубину держат не ниже 1,5 мм, пока припуск это позволяет.
      const tKeep = !finish && stock >= 1.5 ? 1.5 : tFloorP;
      const sFloorP = finish ? 0.1 : 0.2;
      for (let guard = 0; guard < 40 && over(p.n, s, t); guard++) {
        if (p.n > IZH_N[0] && vc(stepDown(p.n)) >= vFloor && over(p.n, s, t)) {
          p = { ...p, n: stepDown(p.n) };
          continue;
        }
        if (!finish && t + 1e-9 >= tKeep && s > sFloorP + 1e-9) s = feedDown(IZH_SZ, s - 1e-6);
        else if (t > tFloorP) t = Math.max(tFloorP, cutR1(t - 0.1));
        else if (s > sFloorP) s = feedDown(IZH_SZ, s - 1e-6);
        else break;
        got = speedOf();
        v = got.v;
        info.speed = got.sp;
        p = cutPickN(v, d);
      }
      info.pyAllow = py;
    }
    info.power = cutPower({ group, sigma, t, s, phi }, vc(p.n));
    info.pzAllow = (torqueAt(p.n) * 20) / d;
    info.kwAllow = powerAt(p.n);
    info.pyAllow = py;
    return { ...out, n: p.n, s, t: cutR2(t), maxed: p.maxed && p.n === IZH_N[IZH_N.length - 1], vc: Math.round(vc(p.n)), vcAim: Math.round(v), info };
  }
  if (kind === 'face') {
    // Подрезка торца: подача по табл. 69 (чистовая) или 68 (черновая), скорость продольного точения ×0,8.
    const stock = spec.stock > 0 ? spec.stock : 1;
    phi = 45;
    if (stock <= 1) {
      t = stock;
      s = d <= 30 ? 0.1 : d <= 60 ? 0.15 : 0.25;
    } else {
      t = Math.min(stock, 2);
      s = 0.2;
    }
    s = feedDown(IZH_SX, s);
    const sp = cutSpeed({ group, sigma, grade, t: Math.max(t, 0.5), s: Math.max(s * 2, 0.15), finish: stock <= 1, phi, face: true, skin: stock > 1 });
    v = sp.v;
    info.speed = sp;
    let p = cutPickN(v, d);
    const vc = (n) => (Math.PI * d * n) / 1000;
    const over = (n, tt) => {
      const f = cutPower({ group, sigma, t: tt, s: s * 2, phi }, vc(n));
      return f.kw > powerAt(n) || (f.pz * d) / 20 > torqueAt(n);
    };
    if (over(p.n, t)) {
      info.limit.push('мощность');
      while (p.n > IZH_N[0] && over(p.n, t) && vc(stepDown(p.n)) >= 100) p = { ...p, n: stepDown(p.n) };
      while (t > 1 && over(p.n, t)) t = cutR1(t - 0.5);
    }
    info.limit = [...new Set(info.limit)];
    info.power = cutPower({ group, sigma, t, s: s * 2, phi }, vc(p.n));
    info.pzAllow = (torqueAt(p.n) * 20) / d;
    info.kwAllow = powerAt(p.n);
    return { ...out, n: p.n, s, t: cutR2(t), axis: 'x', maxed: p.maxed && p.n === IZH_N[IZH_N.length - 1], vc: Math.round(vc(p.n)), vcAim: Math.round(v), info };
  }
  if (kind === 'chamfer') {
    // Фаска: скорость чистового точения, подача ручная.
    s = 0.1;
    const sp = cutSpeed({ group, sigma, grade, t: 0.5, s: 0.1, finish: true, phi: 45 });
    v = sp.v;
    info.speed = sp;
    const p = cutPickN(v, d);
    return { ...out, n: p.n, s, t: 0, maxed: p.maxed, vc: Math.round((Math.PI * d * p.n) / 1000), vcAim: Math.round(v), info };
  }
  if (kind === 'groove') {
    // Табл. 70: подача при прорезании; при подаче вручную — меньше на 30–40 %. Табл. 72: скорость для твёрдого сплава.
    const hard = kgf > 80;
    let tab = d <= 20 ? (hard ? 0.07 : 0.09) : d <= 30 ? (hard ? 0.09 : 0.11) : d <= 40 ? (hard ? 0.11 : 0.13) : hard ? 0.145 : 0.165;
    if (cutFam(group) === 'cast' || cutFam(group) === 'cu' || cutFam(group) === 'al') tab = d <= 20 ? 0.12 : 0.15;
    if (cutFam(group) === 'ti') tab = 0.05;
    s = feedDown(IZH_SX, tab * 0.65);
    const st = s * 2;
    let vt = st <= 0.08 ? 218 : st <= 0.12 ? 172 : st <= 0.16 ? 136 : 107;
    // Табл. 72 дана для Т5К10; для стали Т15К6 — коэффициент 1,54 (табл. 72, прим.).
    if (cutFam(group) === 'carbon' || cutFam(group) === 'alloy') vt *= 1.54 * (kSigmaSteel(kgf) >= 1.15 ? 1.15 : kgf > 80 ? 0.8 : 1);
    else if (cutFam(group) === 'cast') vt = 75 * kCastHb(castHb(sigma));
    else if (cutFam(group) === 'al') vt *= 2;
    else if (cutFam(group) === 'cu') vt *= 1.5;
    else if (cutFam(group) === 'ti') vt = 40;
    if (grade === 'ВК8' && cutFam(group) !== 'cast' && cutFam(group) !== 'al' && cutFam(group) !== 'cu') vt *= 0.4;
    v = vt;
    info.sTab = cutR2(tab);
    info.speed = { v, base: 'табл. 72 (прорезание, твёрдый сплав Т5К10)', corr: [] };
    const p = cutPickN(v, d);
    return { ...out, n: p.n, s, t: 0, axis: 'x', maxed: p.maxed, vc: Math.round((Math.PI * d * p.n) / 1000), vcAim: Math.round(v), info };
  }
  if (kind === 'center') {
    // Табл. 98: комбинированное центровочное сверло, подача по диаметру отверстия, скорость 12–25 м/мин.
    const tab = [[1.5, 0.01], [2, 0.02], [3, 0.03], [4, 0.04], [5, 0.06], [8, 0.08]];
    let st = 0.08;
    for (const [dd, ss] of tab) {
      if (d <= dd + 0.01) {
        st = ss;
        break;
      }
    }
    const g = cutFam(group);
    v = g === 'cast' ? 15 : g === 'al' ? 40 : g === 'cu' ? 20 : g === 'ti' ? 8 : 15;
    if ((g === 'carbon' || g === 'alloy') && kgf > 75) v = 12;
    s = feedDown(IZH_SZ, st);
    info.speed = { v, base: 'табл. 98 (центрование комбинированным сверлом)', corr: [] };
    const p = cutPickN(v, d);
    // Пиноль подают вручную. Выше 1000 об/мин равномерную подачу рукой не удержать.
    let n = p.n;
    while (n > 1000) n = stepDown(n);
    return { ...out, n, s: 0, t: 0, maxed: false, vc: cutR1((Math.PI * d * n) / 1000), vcAim: v, info };
  }
  if (kind === 'drill') {
    // Табл. 78: подача и скорость для быстрорежущего сверла; на токарном станке подача пиноли ручная — нижняя часть диапазона.
    const g = cutFam(group);
    const steel = g === 'carbon' || g === 'alloy' || g === 'ti';
    let st;
    let vt;
    if (d <= 10) [st, vt] = steel ? [0.08, 30] : [0.12, 30];
    else if (d <= 15) [st, vt] = steel ? [0.12, 25] : [0.18, 25];
    else if (d <= 20) [st, vt] = steel ? [0.18, 23] : [0.3, 21];
    else [st, vt] = steel ? [0.22, 20] : [0.4, 20];
    if (steel) vt *= Math.min(2, Math.max(0.5, kSigmaHss(kgf) / 1.0)) * (kgf > 90 ? 0.8 : 1);
    if (g === 'ti') vt = 10;
    if (g === 'al') vt = 60;
    if (g === 'cu') vt = 40;
    // Сталь 45: подача сверления 0,1–0,3 мм/об. Быстрорез — ориентир 25–40 м/мин.
    if (spec.mark === '45' && steel) {
      st = Math.min(0.3, Math.max(0.1, st));
      if (vt > 40) vt = 40;
    }
    s = feedDown(IZH_SZ, st);
    v = vt;
    t = cutR2(d / 2);
    info.speed = { v, base: 'табл. 78 (сверление быстрорежущим сверлом)', corr: [] };
    const p = cutPickN(v, d);
    return { ...out, n: p.n, s, t, maxed: p.maxed, vc: cutR1((Math.PI * d * p.n) / 1000), vcAim: Math.round(v), info };
  }
  if (kind === 'thread') {
    // Табл. 145: быстрорежущий резец, сталь 45, черновые проходы. Скорость ограничена отводом резца: не выше 200 об/мин.
    const P = spec.pitch > 0 ? spec.pitch : 1;
    let vt = P <= 2 ? 40 : P <= 2.5 ? 36 : P <= 3 ? 31 : P <= 4 ? 27 : 22;
    const g = cutFam(group);
    if (g === 'carbon' || g === 'alloy') vt *= kgf < 60 ? 1.2 : kgf <= 75 ? 1 : 0.8;
    else if (g === 'cast') vt *= 0.7;
    else if (g === 'al' || g === 'cu') vt *= 1.3;
    else if (g === 'ti') vt = 8;
    const p = cutPickN(vt, d);
    const n = Math.min(p.n, THREAD_N_MAX);
    info.speed = { v: vt, base: 'табл. 145 (нарезание резьбы быстрорежущим резцом)', corr: [] };
    return { ...out, n, s: 0, t: 0, pitch: P, maxed: false, vc: cutR1((Math.PI * d * n) / 1000), vcAim: Math.round(vt), info };
  }
  return { ...out, n: 0, s: 0, t: 0, maxed: false, vc: 0, vcAim: 0, info: null };
}
