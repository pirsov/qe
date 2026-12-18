// Маршрут изготовления: операции 005, 010, 015… Термичку и прочее вставляют между.

import { smartFmt } from './model.js';
import { metalById } from './metals.js';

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

function maxD(part) {
  let m = 0;
  for (const s of (part && part.steps) || []) {
    if (s && s.d > m) m = s.d;
  }
  return m;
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
  return newOp(part, 'heat', {
    heat: h,
    title: heatTitle(h),
    shop: 'термический',
    text: heatRecipe(metal, h),
    textAuto: true,
  });
}

function stockText(part, metal) {
  const d = maxD(part);
  const L = partLen(part);
  const mark = metal && metal.name ? metal.name : 'сталь';
  const sd = d > 0 ? Math.ceil(d + 3) : 0;
  const sL = L > 0 ? Math.ceil(L + 6) : 0;
  let t = 'Пруток ' + mark;
  if (sd) t += ' Ø' + smartFmt(sd);
  if (sL) t += ', L=' + smartFmt(sL);
  t += '. Отрезать, торцевать';
  if (part && part.settings && part.settings.backCenter) t += ', засверлить центр';
  t += '.';
  return t;
}

function roughText(part, metal) {
  const d = maxD(part);
  let t = 'Точить начерно по контуру, припуск 0,8–1,2 мм на сторону.';
  if (d) t += ' С прутка Ø' + smartFmt(Math.ceil((d || 0) + 3)) + '.';
  if (metal && metal.shop) t += ' ' + metal.shop;
  if (part && part.settings && part.settings.backCenter) t += ' Задний центр.';
  return t;
}

function finishText(part, metal) {
  const heat = defaultHeatKind(metal);
  let t = 'Точить начисто в размер чертежа, середина поля допуска.';
  if (heat) t += ' После термо, припуск с черновой 0,4–0,6 мм на сторону.';
  if (part && part.chamferLeft) t += ' Фаска слева.';
  if (part && part.chamferRight) t += ' Фаска справа.';
  return t;
}

export function suggestRoute(part) {
  const metal = metalById(part && part.settings && part.settings.metal) || metalById('st45');
  const heat = defaultHeatKind(metal);
  const ops = [];
  ops.push(
    newOp(part, 'stock', {
      title: 'Заготовительная',
      text: stockText(part, metal),
    })
  );
  ops.push(
    newOp(part, 'turn', {
      title: 'Токарная черновая',
      text: roughText(part, metal),
    })
  );
  if (heat) ops.push(makeHeatOp(part, metal, heat));
  ops.push(
    newOp(part, 'turn', {
      title: 'Токарная чистовая',
      text: finishText(part, metal),
    })
  );
  if (part && part.hole && part.hole.d > 0) {
    ops.push(
      newOp(part, 'drill', {
        title: 'Сверлильная',
        text:
          'Сверлить Ø' +
          smartFmt(part.hole.d) +
          (part.hole.through ? ', сквозное.' : part.hole.depth > 0 ? ', глубина ' + smartFmt(part.hole.depth) + '.' : '.'),
      })
    );
  }
  if (hasThread(part)) {
    ops.push(
      newOp(part, 'thread', {
        title: 'Нарезание резьбы',
        text: 'Нарезать резьбу по чертежу, цикл после чистовой шейки.',
      })
    );
  }
  ops.push(
    newOp(part, 'inspect', {
      title: 'Контроль',
      text: 'Проверить Ø, длины, фаски' + (hasThread(part) ? ', резьбу' : '') + '. Сверить с полем допуска.',
    })
  );
  return ops;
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

export function applyHeatKind(op, metal, heat) {
  const h = heat || 'improve';
  op.kind = 'heat';
  op.heat = h;
  op.title = heatTitle(h);
  op.shop = 'термический';
  if (op.textAuto !== false) op.text = heatRecipe(metal, h);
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
