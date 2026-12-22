// Маршрут изготовления: операции 005, 010, 015… Термичку и прочее вставляют между.

import { smartFmt } from './model.js';
import { metalById } from './metals.js';
import { threadLabel } from './threads.js';

function fmtLd(n) {
  if (!(n > 0) || !Number.isFinite(n)) return '—';
  return smartFmt(Math.round(n * 10) / 10);
}

export const OP_KINDS = [
  { id: 'stock', name: 'Заготовка' },
  { id: 'turn', name: 'Токарная' },
  { id: 'heat', name: 'Термичка' },
  { id: 'grind', name: 'Шлиф' },
  { id: 'drill', name: 'Сверление' },
  { id: 'thread', name: 'Резьба' },
  { id: 'mill', name: 'Фрезерная' },
  { id: 'bench', name: 'Слесарная' },
  { id: 'inspect', name: 'Контроль' },
  { id: 'wash', name: 'Мойка' },
  { id: 'custom', name: 'Своя' },
];

export const HEAT_KINDS = [
  { id: 'improve', name: 'Улучшение' },
  { id: 'quench', name: 'Закалка' },
  { id: 'temper', name: 'Отпуск' },
  { id: 'anneal', name: 'Отжиг' },
  { id: 'normalize', name: 'Нормализ.' },
  { id: 'carburize', name: 'Цементация' },
  { id: 'nitride', name: 'Азотир.' },
  { id: 'age', name: 'Старение' },
];

const KIND_TITLE = {
  stock: 'Заготовительная',
  turn: 'Токарная',
  heat: 'Термическая',
  grind: 'Шлифовальная',
  drill: 'Сверлильная',
  thread: 'Нарезание резьбы',
  mill: 'Фрезерная',
  bench: 'Слесарная',
  inspect: 'Контроль',
  wash: 'Мойка',
  custom: 'Операция',
};

const KIND_SHOP = {
  stock: 'заготовительный',
  turn: 'токарный',
  heat: 'термический',
  grind: 'шлифовальный',
  drill: 'сверлильный',
  thread: 'токарный',
  mill: 'фрезерный',
  bench: 'слесарный',
  inspect: 'ОТК',
  wash: 'мойка',
  custom: '',
};

export function fmtOpNo(i) {
  const n = (Number(i) + 1) * 5;
  const s = String(n);
  return s.length >= 3 ? s : ('000' + s).slice(-3);
}

export function opKindName(id) {
  const row = OP_KINDS.find((k) => k.id === id);
  return row ? row.name : KIND_TITLE[id] || 'Операция';
}

export function heatKindName(id) {
  const row = HEAT_KINDS.find((k) => k.id === id);
  return row ? row.name : '';
}

function partLen(part) {
  if (part && part.overall && part.overall.len > 0) return part.overall.len;
  let sum = 0;
  let any = false;
  for (const s of (part && part.steps) || []) {
    if (s && s.len > 0) {
      sum += s.len;
      any = true;
    }
  }
  return any ? sum : 0;
}

function hasThread(part) {
  return ((part && part.steps) || []).some((s) => s && s.thread && s.thread.d > 0);
}

function hasTightTol(part) {
  for (const s of (part && part.steps) || []) {
    if (!s || s.ref || !s.tol) continue;
    if (s.tol.es == null || s.tol.ei == null) continue;
    if (Math.abs(s.tol.es - s.tol.ei) <= 0.05) return true;
  }
  return false;
}

export function partGeom(part) {
  const steps = (part && part.steps) || [];
  let Dmax = 0;
  let Dmin = Infinity;
  for (const s of steps) {
    if (s && s.d > 0) {
      if (s.d > Dmax) Dmax = s.d;
      if (s.d < Dmin) Dmin = s.d;
    }
  }
  if (Dmin === Infinity) Dmin = 0;
  const L = partLen(part);
  const slender = Dmax > 0 ? L / Dmax : 0;
  const neck = Dmax > 0 && Dmin > 0 ? Dmin / Dmax : 1;
  return {
    L,
    Dmax,
    Dmin,
    slender,
    neck,
    tight: hasTightTol(part),
    hole: techHoles(part).length > 0,
    thread: hasThread(part),
    slots: !!(part && part.slots && part.slots.n > 0),
    n: steps.length,
    center: !!(part && part.settings && part.settings.backCenter),
  };
}

export function techHoles(part) {
  const out = [];
  if (part && part.hole && part.hole.d > 0) out.push(part.hole);
  for (const h of (part && part.holes) || []) {
    if (h && h.d > 0) out.push(h);
  }
  return out;
}

export function defaultHeatKind(metal) {
  if (!metal || metal.id === 'custom') return 'improve';
  if (metal.group === 'al') return 'age';
  if (metal.group === 'tool') return 'anneal';
  if (metal.group === 'stainless') return null;
  if (metal.group === 'cast' || metal.group === 'cu' || metal.group === 'ti') return null;
  if (metal.group === 'alloy') {
    if (metal.id === '20x' || metal.id === '18xgt' || metal.id === '15x') return 'carburize';
    if (metal.id === '38x2mua') return 'nitride';
    return 'improve';
  }
  if (metal.group === 'carbon') return metal.sigma >= 580 ? 'improve' : 'normalize';
  return null;
}

function heatRecipe(metal, heat) {
  const name = metal && metal.name ? metal.name : 'стали';
  const hb = metal && metal.hb ? ' HB ' + metal.hb + '.' : '';
  const table = {
    improve: {
      st45: 'Закалка 820–860 °C, вода или масло. Отпуск 500–600 °C.' + hb + ' После термо — чистовая, припуск 0,4–0,6 мм на сторону.',
      st40: 'Закалка 830–850 °C, вода. Отпуск 500–600 °C.' + hb + ' Чистовая после термо, припуск 0,4–0,6 мм на сторону.',
      st50: 'Закалка 820–840 °C, масло. Отпуск 480–540 °C.' + hb,
      '40x': 'Закалка 830–850 °C, масло. Отпуск 500–600 °C.' + hb + ' Не коробь: ровная укладка, чистовая после термо.',
      '30hgsa': 'Закалка 860–880 °C, масло. Отпуск 500–560 °C.' + hb + ' После термо править, затем чистовая.',
      '40xn': 'Закалка 820–840 °C, масло. Отпуск 520–580 °C.' + hb,
      '40xn2ma': 'Закалка 830–850 °C, масло. Отпуск 540–600 °C.' + hb,
    },
    quench: {
      _def: 'Закалка ' + name + '. Температуру и среду уточнить по марке. После закалки — отпуск, не оставлять сырой.',
    },
    temper: {
      _def: 'Отпуск ' + name + ' после закалки. Температуру держать по требуемой HB.',
    },
    anneal: {
      _def: 'Отжиг ' + name + ' перед токаркой. Снижает HB, стружка спокойнее. После отжига — черновая.',
      u8: 'Отжиг У8, HB ≤ 187. Точить отожжённую, закалка — отдельной операцией после.',
      xvg: 'Отжиг ХВГ перед точением. После закалки — только шлиф.',
    },
    normalize: {
      st20: 'Нормализация 880–920 °C, воздух. Снимает напряжения после ковки/проката.',
      _def: 'Нормализация ' + name + ', охлаждение на воздухе. Перед чистовой.',
    },
    carburize: {
      '20x': 'Цементация 900–930 °C, слой 0,8–1,2 мм. Закалка + низкий отпуск. Черновую до цементации, чистовую после.',
      '18xgt': 'Цементация 920–950 °C. Закалка с подстуживанием, отпуск 180–200 °C. Черновая до термо.',
      _def: 'Цементация ' + name + '. Черновую до цементации, после термо — чистовая / шлиф.',
    },
    nitride: {
      '38x2mua': 'Азотирование после чистовой, 500–560 °C. Чистовую выдержать до азота, после — полировка.',
      _def: 'Азотирование ' + name + ' после чистовой токарки.',
    },
    age: {
      al: 'Закалка дюраля ~495 °C и старение (Т). Точить можно до и после, после старения жёстче.',
      d16t: 'Состояние Т уже поставлено. Повторно не греть без нужды.',
      _def: 'Старение ' + name + ' по режиму сплава.',
    },
  };
  const pack = table[heat] || {};
  const id = metal && metal.id;
  return pack[id] || pack._def || 'Режим термообработки уточнить по марке ' + name + '.';
}

function heatTitle(heat) {
  const n = heatKindName(heat);
  return n ? 'Термическая, ' + n.toLowerCase() : 'Термическая';
}

export function quenchOf(metal, heat) {
  if (!heat) return null;
  if (heat === 'anneal' || heat === 'normalize' || heat === 'temper' || heat === 'age' || heat === 'nitride') return 'air';
  if (heat === 'improve' || heat === 'quench' || heat === 'carburize') {
    if (metal && (metal.group === 'alloy' || metal.group === 'tool')) return 'oil';
    if (metal && metal.group === 'carbon') return 'water';
    return 'oil';
  }
  return null;
}

export function warpForecast(geom, metal, heat) {
  const g = geom || {};
  const media = quenchOf(metal, heat);
  const reasons = [];
  if (!heat || !media) return { level: 'none', mm: 0, media: null, reasons: [] };
  let k = 0.04;
  if (media === 'water') {
    k = 0.28;
    reasons.push('закалка в воде');
  } else if (media === 'oil') {
    k = 0.14;
    reasons.push('закалка в масле');
  } else {
    k = 0.04;
    reasons.push('охлаждение на воздухе');
  }
  const sl = g.slender || 0;
  if (sl >= 15) {
    k *= 2.2;
    reasons.push('L/D ' + fmtLd(sl) + ' — длинный тонкий, поведёт сильно');
  } else if (sl >= 10) {
    k *= 1.6;
    reasons.push('L/D ' + fmtLd(sl));
  } else if (sl >= 6) {
    k *= 1.2;
    reasons.push('L/D ' + fmtLd(sl));
  }
  if (g.neck > 0 && g.neck < 0.5) {
    k *= 1.5;
    reasons.push('тонкая шейка Ø' + smartFmt(g.Dmin));
  } else if (g.neck > 0 && g.neck < 0.72) {
    k *= 1.2;
    reasons.push('перепад Ø' + smartFmt(g.Dmax) + '/' + smartFmt(g.Dmin));
  }
  if (g.hole) {
    k *= 1.08;
    reasons.push('отверстие');
  }
  const mm = Math.round(k * 100) / 100;
  let level = 'low';
  if (mm >= 0.5) level = 'high';
  else if (mm >= 0.18) level = 'mid';
  return { level, mm, media, reasons };
}

export function techAllows(warp, metal, heat) {
  const w = warp && warp.level ? warp.level : 'none';
  let rough = 0.8;
  let finish = 0.4;
  let grind = 0;
  if (w === 'mid') {
    rough = 1.2;
    finish = 0.6;
  } else if (w === 'high') {
    rough = 1.6;
    finish = 0.8;
    grind = 0.25;
  } else if (heat) {
    rough = 1;
    finish = 0.5;
  }
  if (heat === 'carburize') grind = Math.max(grind, 0.3);
  if (metal && metal.group === 'tool' && (heat === 'quench' || heat === 'improve')) grind = Math.max(grind, 0.3);
  return { rough, finish, grind };
}

function heatPlace(heat) {
  if (!heat) return null;
  if (heat === 'anneal') return 'before';
  if (heat === 'nitride' || heat === 'age') return 'after';
  return 'mid';
}

function warpAdvice(warp, geom, allow) {
  if (!warp || warp.level === 'none') return '';
  const bits = [];
  if (warp.level === 'high') bits.push('Деталь поведёт сильно, биение ~' + smartFmt(warp.mm) + ' мм.');
  else if (warp.level === 'mid') bits.push('Деталь поведёт, биение ~' + smartFmt(warp.mm) + ' мм.');
  else bits.push('Поводка небольшая, ~' + smartFmt(warp.mm) + ' мм.');
  if (warp.reasons && warp.reasons.length) {
    const r = warp.reasons.join('; ');
    bits.push((r.charAt(0).toUpperCase() + r.slice(1)) + '.');
  }
  if (warp.media === 'water' && (warp.level === 'mid' || warp.level === 'high')) {
    bits.push('Калить лучше в масле — вода коробит тонкий вал.');
  }
  if (geom && geom.slender >= 6) bits.push('Вешать вертикально, равномерный нагрев, не бросать в бак плашмя.');
  if (warp.level === 'mid' || warp.level === 'high') {
    bits.push('После термо — правка в центрах, потом чистовая.');
    if (allow) bits.push('Припуск на поводку ' + smartFmt(allow.rough) + ' мм на сторону до термо, после правки ' + smartFmt(allow.finish) + ' мм.');
  }
  return bits.join(' ');
}

function heatText(metal, heat, warp, geom, allow) {
  let t = heatRecipe(metal, heat);
  const extra = warpAdvice(warp, geom, allow);
  if (extra) t += ' ' + extra;
  return t;
}

export function nextTechId(part) {
  if (!part.techSeq) part.techSeq = 1;
  return 't' + part.techSeq++;
}

export function newOp(part, kind, extra) {
  const k = kind || 'custom';
  const row = {
    id: nextTechId(part),
    kind: k,
    title: KIND_TITLE[k] || 'Операция',
    shop: KIND_SHOP[k] || '',
    heat: k === 'heat' ? 'improve' : null,
    text: '',
    textAuto: true,
  };
  if (extra) Object.assign(row, extra);
  return row;
}

export function makeHeatOp(part, metal, heat) {
  const h = heat || defaultHeatKind(metal) || 'improve';
  const geom = partGeom(part);
  const warp = warpForecast(geom, metal, h);
  const allow = techAllows(warp, metal, h);
  return newOp(part, 'heat', {
    heat: h,
    title: heatTitle(h),
    shop: 'термический',
    text: heatText(metal, h, warp, geom, allow),
    textAuto: true,
  });
}

function stockD(geom, allow) {
  if (!(geom && geom.Dmax > 0)) return 0;
  const extra = 2 * (allow && allow.rough ? allow.rough : 1) + 1;
  return Math.ceil(geom.Dmax + Math.max(3, extra));
}

function stockL(geom) {
  if (!(geom && geom.L > 0)) return 0;
  return Math.ceil(geom.L + 6);
}

export function suggestBar(geom, allow) {
  return { d: stockD(geom, allow), len: stockL(geom) };
}

export function resolveBar(part, geom, allow) {
  const g = geom || partGeom(part);
  const a = allow;
  const sug = suggestBar(g, a);
  const st = (part && part.settings) || {};
  const d = st.barD > 0 ? Number(st.barD) : sug.d;
  const len = st.barL > 0 ? Number(st.barL) : sug.len;
  const issues = [];
  if (g.Dmax > 0 && d > 0 && d + 0.05 < g.Dmax) {
    issues.push('Пруток Ø' + smartFmt(d) + ' тоньше детали Ø' + smartFmt(g.Dmax) + ' — не выйдет.');
  } else if (a && a.rough > 0 && g.Dmax > 0 && d > 0 && d + 0.05 < g.Dmax + 2 * a.rough) {
    issues.push(
      'На черновую мало: припуск ' +
        smartFmt(a.rough) +
        ' на сторону, авто Ø' +
        smartFmt(sug.d) +
        '.'
    );
  }
  if (g.L > 0 && len > 0 && len + 0.05 < g.L) {
    issues.push('Пруток L=' + smartFmt(len) + ' короче детали ' + smartFmt(g.L) + ' — не выйдет.');
  } else if (g.L > 0 && len > 0 && len < g.L + 5) {
    issues.push('На зажим после вытяжки мало: нужно хотя бы ' + smartFmt(g.L + 5) + ' мм.');
  }
  return {
    d,
    len,
    sug,
    autoD: !(st.barD > 0),
    autoL: !(st.barL > 0),
    issues,
  };
}

export function barStock(geom, allow, part) {
  if (part) {
    const bar = resolveBar(part, geom, allow);
    return { d: bar.d, len: bar.len };
  }
  return suggestBar(geom, allow);
}

function stockText(plan) {
  const { metal, geom, allow, warp, bar } = plan;
  const mark = metal && metal.name ? metal.name : 'сталь';
  const sd = bar && bar.d ? bar.d : stockD(geom, allow);
  const sL = bar && bar.len ? bar.len : stockL(geom);
  let t = 'Пруток ' + mark;
  if (sd) t += ' Ø' + smartFmt(sd);
  if (sL) t += ' × ' + smartFmt(sL);
  t += '. Отрежь, подрежь торец';
  if (geom.center || (warp && warp.level !== 'none' && warp.level !== 'low' && geom.slender >= 6)) {
    t += ', засверли центры — длинное потом точить в центрах';
  }
  t += '.';
  if (bar && bar.issues && bar.issues.length) t += ' ' + bar.issues.join(' ');
  else if (warp && (warp.level === 'mid' || warp.level === 'high')) {
    t += ' На Ø заложен припуск под поводку ' + smartFmt(allow.rough) + ' мм на сторону.';
  }
  if (bar && (bar.autoD || bar.autoL)) t += ' Если пруток другой — впиши Ø и длину сверху.';
  return t;
}

function roughText(plan) {
  const { metal, geom, allow, warp, heat } = plan;
  let t = 'Точить начерно по контуру, припуск ' + smartFmt(allow.rough) + ' мм на сторону.';
  const sd = plan.bar && plan.bar.d ? plan.bar.d : stockD(geom, allow);
  if (sd) t += ' С прутка Ø' + smartFmt(sd) + '.';
  if (heat && (warp.level === 'mid' || warp.level === 'high')) {
    t += ' Не точить в чистовой размер — после термо поведёт, останется ' + smartFmt(allow.finish) + ' мм на чистовую.';
  }
  if (metal && metal.shop) t += ' ' + metal.shop;
  if (geom.center || (warp && warp.level !== 'low' && warp.level !== 'none' && geom.slender >= 6)) t += ' Задний центр.';
  return t;
}

function finishText(plan) {
  const { allow, warp, heat } = plan;
  let t = 'Точить начисто в размер чертежа, середина поля допуска.';
  if (heat && warp && warp.level !== 'none') {
    t += ' После термо и правки, снять ' + smartFmt(allow.finish) + ' мм на сторону — компенсация поводки.';
  } else if (heat) {
    t += ' После термо, припуск ' + smartFmt(allow.finish) + ' мм на сторону.';
  }
  return t;
}

function straightenText(plan) {
  const { warp, geom } = plan;
  let t = 'Правка после термо. Биение ориентир ~' + smartFmt(warp.mm) + ' мм.';
  if (geom.slender >= 6) t += ' В центрах, не гибать по тонкой шейке.';
  t += ' Допуск на правку: пока чистовая берёт припуск. Потом контрольный прогон индикатором.';
  return t;
}

function grindText(plan) {
  let t = 'Шлифовать шейки в размер чертежа.';
  if (plan.allow.grind) t += ' С припуска ' + smartFmt(plan.allow.grind) + ' мм на сторону.';
  if (plan.heat === 'carburize') t += ' Цементованный слой, резцом не брать.';
  if (plan.warp && plan.warp.level === 'high') t += ' После правки, если чистовая не вывела биение.';
  return t;
}

function inspectText(plan) {
  let t = 'Проверить Ø, длины, фаски';
  if (plan.geom.thread) t += ', резьбу';
  t += '. Сверить с полем допуска.';
  if (plan.warp && (plan.warp.level === 'mid' || plan.warp.level === 'high')) {
    t += ' Биение после термо и правки, особенно шейка Ø' + smartFmt(plan.geom.Dmin) + '.';
  }
  return t;
}

export function analyzeTech(part) {
  const metal = metalById(part && part.settings && part.settings.metal) || metalById('st45');
  const geom = partGeom(part);
  const heat = defaultHeatKind(metal);
  const warp = warpForecast(geom, metal, heat);
  const allow = techAllows(warp, metal, heat);
  const needStraight = !!(heat && (warp.level === 'mid' || warp.level === 'high'));
  const needGrind = allow.grind > 0;
  const bar = resolveBar(part, geom, allow);
  return { metal, geom, heat, warp, allow, needStraight, needGrind, bar };
}

export function techSummary(plan) {
  if (!plan) return '';
  const metal = plan.metal && plan.metal.name ? plan.metal.name : 'марка';
  const g = plan.geom || {};
  let t = metal;
  if (g.Dmax > 0 && g.L > 0) t += ' · Ø' + smartFmt(g.Dmax) + '×' + smartFmt(g.L);
  if (g.slender >= 3) t += ' · L/D ' + fmtLd(g.slender);
  if (plan.warp && plan.warp.level !== 'none') {
    if (plan.warp.level === 'high') t += ' · поведёт сильно ~' + smartFmt(plan.warp.mm) + ' мм';
    else if (plan.warp.level === 'mid') t += ' · поведёт ~' + smartFmt(plan.warp.mm) + ' мм';
    else t += ' · поводка ~' + smartFmt(plan.warp.mm) + ' мм';
  }
  if (plan.allow && plan.allow.rough) t += ' · припуск ' + smartFmt(plan.allow.rough);
  return t;
}

function holeLine(h) {
  const n = h.n > 1 ? h.n + ' отв. ' : 'отв. ';
  let t = n + 'Ø' + smartFmt(h.d);
  if (h.note) t += h.note;
  if (h.through) t += ', сквозное';
  else if (h.depth > 0) t += ', глубина ' + smartFmt(h.depth);
  if (h.offset > 0) t += ', от торца ' + smartFmt(h.offset);
  return t;
}

function drillText(part) {
  const hs = techHoles(part);
  const bits = hs.map(holeLine);
  return (
    'Сверли после чистовой, когда цилиндры уже в размер. ' +
    (bits.length ? bits.join('; ') + '.' : 'По чертежу.') +
    ' Разметка или кондуктор. До обточки не сверли — уведёт.'
  );
}

function millText(part) {
  const s = part && part.slots;
  let t = 'Фрезеруй пазы после токарки, база — чистовой цилиндр.';
  if (s && s.n > 0) t += ' ' + s.n + ' паза';
  if (s && s.ang > 0) t += ', ' + smartFmt(s.ang) + '°';
  if (s && s.r > 0) t += ', R' + smartFmt(s.r);
  t += '.';
  return t;
}

function threadOpText(part) {
  const labels = ((part && part.steps) || [])
    .filter((s) => s && s.thread && s.thread.d > 0)
    .map((s) => {
      let t = threadLabel(s.thread);
      if (s.thread.len > 0) t += ' на ' + smartFmt(s.thread.len);
      return t;
    });
  return (
    'Нарежь после фаски, на чистовой шейке. Шаг с ходового винта, коробку подач не трогай. ' +
    (labels.length ? labels.join(', ') + '.' : 'По чертежу.')
  );
}

function pushDrillThread(part, ops, plan) {
  if (plan.geom.thread) {
    ops.push(
      newOp(part, 'thread', {
        title: 'Нарезание резьбы',
        text: threadOpText(part),
      })
    );
  }
  if (plan.geom.hole) {
    ops.push(
      newOp(part, 'drill', {
        title: 'Сверлильная',
        text: drillText(part),
      })
    );
  }
  if (plan.geom.slots) {
    ops.push(
      newOp(part, 'mill', {
        title: 'Фрезерная',
        text: millText(part),
      })
    );
  }
}

export function planTech(part) {
  const plan = analyzeTech(part);
  const { metal, heat, warp, allow, needStraight, needGrind } = plan;
  const place = heatPlace(heat);
  const afterHard = heat === 'carburize' || (metal && metal.group === 'tool' && (heat === 'quench' || heat === 'improve'));
  const ops = [];

  ops.push(
    newOp(part, 'stock', {
      title: 'Заготовительная',
      text: stockText(plan),
    })
  );

  if (place === 'before') ops.push(makeHeatOp(part, metal, heat));

  ops.push(
    newOp(part, 'turn', {
      title: 'Токарная черновая',
      text: roughText(plan),
    })
  );

  if (place === 'mid') ops.push(makeHeatOp(part, metal, heat));

  if (needStraight) {
    ops.push(
      newOp(part, 'bench', {
        title: 'Правка',
        shop: 'слесарный',
        text: straightenText(plan),
      })
    );
  }

  if (!afterHard) {
    ops.push(
      newOp(part, 'turn', {
        title: 'Токарная чистовая',
        text: finishText(plan),
      })
    );
  }

  if (needGrind) {
    ops.push(
      newOp(part, 'grind', {
        title: 'Шлифовальная',
        text: grindText(plan),
      })
    );
  }

  if (place === 'after') ops.push(makeHeatOp(part, metal, heat));

  pushDrillThread(part, ops, plan);

  ops.push(
    newOp(part, 'inspect', {
      title: 'Контроль',
      text: inspectText(plan),
    })
  );

  plan.ops = ops;
  return plan;
}

export function suggestRoute(part) {
  return planTech(part).ops;
}

export function emptyTech() {
  return { ops: [], auto: true };
}

export function ensureTech(part) {
  if (!part.tech || !Array.isArray(part.tech.ops)) part.tech = emptyTech();
  if (!part.tech.ops.length) part.tech.ops = suggestRoute(part);
  return part.tech;
}

export function rebuildTech(part) {
  part.tech = { ops: suggestRoute(part), auto: true };
  return part.tech;
}

export function insertOp(ops, index, op) {
  const next = (ops || []).slice();
  const i = Math.max(0, Math.min(index | 0, next.length));
  next.splice(i, 0, op);
  return next;
}

export function moveOp(ops, index, dir) {
  const next = (ops || []).slice();
  const i = index | 0;
  const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || i >= next.length || j >= next.length) return next;
  const t = next[i];
  next[i] = next[j];
  next[j] = t;
  return next;
}

export function removeOp(ops, index) {
  const next = (ops || []).slice();
  if (index >= 0 && index < next.length) next.splice(index, 1);
  return next;
}

export function applyHeatKind(op, metal, heat, part) {
  const h = heat || 'improve';
  op.kind = 'heat';
  op.heat = h;
  op.title = heatTitle(h);
  op.shop = 'термический';
  if (op.textAuto !== false) {
    const geom = partGeom(part);
    const warp = warpForecast(geom, metal, h);
    const allow = techAllows(warp, metal, h);
    op.text = heatText(metal, h, warp, geom, allow);
  }
  return op;
}

export function routeListText(ops) {
  return (ops || [])
    .map((op, i) => {
      const head = fmtOpNo(i) + '  ' + (op.title || opKindName(op.kind));
      const shop = op.shop ? '  (' + op.shop + ')' : '';
      const body = op.text ? '\n' + op.text : '';
      return head + shop + body;
    })
    .join('\n\n');
}

export function turningOpNos(ops) {
  return (ops || [])
    .map((op, i) => (op.kind === 'turn' ? fmtOpNo(i) : null))
    .filter(Boolean);
}
