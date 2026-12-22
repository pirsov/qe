import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, exampleShaft130, newStep } from '../src/model.js';
import { shopTurnPlan, shopJob, fmtShopTime, shopPassPlan, shopCardsFor, SHOP_ROLES } from '../src/shop.js';
import { izhPickN, izhPickS, izhPickMode, IZH_N } from '../src/izh.js';

function shaft130() {
  const p = exampleShaft130();
  p.settings.barD = 21;
  p.settings.barL = 135;
  return p;
}

function shaftOf(rows, opts = {}) {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = opts.metal || 'st3';
  p.settings.chuck = opts.chuck || 'left';
  if (opts.ops) p.tech = { auto: false, ops: opts.ops.map(([kind, title], i) => ({ id: 't' + i, kind, title })) };
  for (const row of rows) {
    const s = newStep(p);
    s.lenMode = 'draw';
    Object.assign(s, row);
    p.steps.push(s);
  }
  p.overall = { len: opts.len || rows.reduce((a, r) => a + r.len, 0), lenDec: 0 };
  return p;
}

const TWO = [['turn', 'Токарная черновая'], ['turn', 'Токарная чистовая']];
const turner = (p) => shopCardsFor(shopTurnPlan(p), 'turner');
const kinds = (cards) => cards.map((c) => c.kind);

// Прогоняет карту как станок: что снято раньше, то и есть на входе следующего прохода.
function assertContinuous(cards, barD) {
  const byStep = new Map();
  let smallest = barD;
  for (const c of cards.filter((x) => x.kind === 'turn')) {
    assert.ok(c.cuts.length > 0, c.title);
    assert.ok(c.cuts[0].from > c.cuts[c.cuts.length - 1].to);
    for (let i = 1; i < c.cuts.length; i++) assert.equal(c.cuts[i].from, c.cuts[i - 1].to);
    const was = byStep.get(c.stepIndex);
    if (was != null) assert.equal(c.cuts[0].from, was, c.title);
    else if (c.phase === 'rough') {
      assert.equal(c.cuts[0].from, smallest, c.title);
      smallest = c.cuts[c.cuts.length - 1].to;
    }
    byStep.set(c.stepIndex, c.cuts[c.cuts.length - 1].to);
  }
}

test('диаметр передаётся от прохода к проходу, а не считается каждый раз от прутка', () => {
  const cards = turner(shaft130());
  assertContinuous(cards, 21);
  const rough = cards.filter((c) => c.kind === 'turn' && c.phase === 'rough');
  assert.deepEqual(rough.map((c) => [c.cuts[0].from, c.cuts.at(-1).to]), [[21, 13.2], [13.2, 11.2], [11.2, 9.2]]);
  assert.match(rough[0].line, /84,5 мм от торца/);
  assertContinuous(turner(exampleFromPhoto()), 22);
  assertContinuous(turner(shaftOf([{ d: 19, len: 46 }, { d: 10, len: 84 }], { ops: TWO })), 22);
});

test('черновой размер больше прутка не назначается, об этом сказано', () => {
  const cards = turner(shaft130());
  assert.ok(cards.filter((c) => c.kind === 'turn').every((c) => c.cuts.every((x) => x.to < x.from && x.from <= 21)));
  assert.match(cards.find((c) => c.kind === 'turn').warn, /Ø18 на черновой не обрабатывать: припуск прутка 1,5/);
});

test('порядок: установ, торец, центр, поджим, черновая, термо, установ, чистовая, второй торец', () => {
  const k = kinds(turner(shaft130()));
  assert.deepEqual(k.slice(0, 4), ['clamp', 'face', 'center', 'pull']);
  const pass = k.indexOf('pass');
  assert.equal(k[pass + 1], 'remount');
  assert.ok(k.lastIndexOf('turn') > pass && k.indexOf('turn') < pass);
  assert.ok(k.indexOf('flip') > k.lastIndexOf('turn'));
  assert.equal(k[k.indexOf('flip') + 1], 'length');
  assert.ok(k.indexOf('thread') > k.lastIndexOf('chamfer'));
  const cards = shopTurnPlan(shaft130());
  const nos = cards.map((c) => Number(c.op));
  assert.deepEqual(nos, nos.slice().sort((a, b) => a - b));
});

test('каждый раз после чужой операции деталь снова устанавливают', () => {
  for (const p of [shaft130(), exampleFromPhoto()]) {
    const cards = turner(p);
    cards.forEach((c, i) => {
      if (c.kind === 'pass' && cards[i + 1]) assert.equal(cards[i + 1].kind, 'remount');
    });
  }
});

test('фаска у патрона точится только после переустановки', () => {
  const cards = turner(shaft130());
  const left = cards.findIndex((c) => c.kind === 'chamfer' && /3×45/.test(c.title));
  assert.ok(left > cards.findIndex((c) => c.kind === 'flip'));
});

test('сначала больший Ø, к патрону — толстая сторона, за тонкую не зажимают', () => {
  for (const chuck of ['left', 'right']) {
    for (const rows of [[{ d: 19, len: 46 }, { d: 10, len: 84 }], [{ d: 10, len: 84 }, { d: 19, len: 46 }]]) {
      const cards = turner(shaftOf(rows, { ops: TWO, chuck }));
      const fin = cards.filter((c) => c.kind === 'turn' && c.phase === 'finish');
      assert.match(fin[0].title, /Ø19/);
      assert.match(fin[1].title, /Ø10/);
      assert.match(fin[1].line, /на длине 84 мм от торца у задней бабки/);
      assert.match(cards.find((c) => c.kind === 'pull').line, /сторона Ø19/);
      assert.match(cards.find((c) => c.kind === 'flip').line, /поверхность Ø19/);
    }
  }
});

test('под шлифование оставлен припуск, под резьбу — нет', () => {
  const fin = turner(shaft130()).filter((c) => c.kind === 'turn' && c.phase === 'finish');
  assert.deepEqual(fin.map((c) => c.cuts.at(-1).to), [18.5, 10, 8.5, 6]);
  assert.match(fin[0].line, /Припуск под шлифование 0,25/);
  assert.match(fin[1].note, /M10×1 точить до Ø9,9/);
  assert.match(fin[1].line, /галтель R0,5/);
});

test('настройка на середину поля допуска', () => {
  const p = shaftOf(
    [{ d: 18.3, len: 45, tol: { es: 0, ei: -0.14, dec: 2 } }, { d: 10.5, len: 85, tol: { es: 0, ei: -0.1, dec: 1 } }],
    { metal: 'st45' }
  );
  const fin = turner(p).filter((c) => c.kind === 'turn' && c.phase === 'finish');
  assert.equal(fin[0].cuts.at(-1).to, 18.23);
  assert.match(fin[0].check, /18,16…18,3/);
});

test('центровое отверстие не шире тонкого конца', () => {
  assert.match(turner(shaft130()).find((c) => c.kind === 'center').title + turner(shaft130()).find((c) => c.kind === 'center').size, /А1,6/);
  assert.equal(turner(exampleFromPhoto()).find((c) => c.kind === 'center').size, 'А3,15');
});

test('осевое отверстие сверлят до поджима: пиноль ещё свободна', () => {
  const p = shaftOf([{ d: 40, len: 60 }]);
  p.hole = { d: 12, through: false, depth: 30 };
  const k = kinds(turner(p));
  assert.ok(k.indexOf('drill') > 0 && k.indexOf('drill') < k.indexOf('pull'));
});

test('канавка, фаска, потом резьба; резьба не быстрее 200 об/мин', () => {
  const p = shaftOf(
    [
      { d: 19, len: 40, chamfer: { c: 1, ang: 45 } },
      { d: 10, len: 40, thread: { family: 'metric', d: 10, pitch: 1.5, side: 'ext', hand: 'rh' }, groove: { d: 8, width: 3, offset: 2, from: 'right' } },
    ],
    { ops: [['turn', 'Токарная чистовая']] }
  );
  const cards = turner(p);
  const k = kinds(cards);
  assert.ok(k.lastIndexOf('turn') < k.indexOf('groove'));
  assert.ok(k.indexOf('groove') < k.indexOf('chamfer'));
  assert.ok(k.indexOf('chamfer') < k.indexOf('thread'));
  assert.ok(k.indexOf('thread') < k.indexOf('flip'));
  assert.ok(cards.find((c) => c.kind === 'thread').n <= 200);
});

test('люнет только на нежёстком валу', () => {
  assert.ok(!kinds(turner(shaftOf([{ d: 40, len: 60 }, { d: 30, len: 40 }]))).includes('lunet'));
  assert.ok(kinds(turner(shaftOf([{ d: 20, len: 100 }, { d: 14, len: 250 }]))).includes('lunet'));
  const cards = turner(exampleShaft130());
  const at = kinds(cards).indexOf('lunet');
  assert.ok(at > kinds(cards).indexOf('remount'), 'на черновой вал ещё жёсткий');
});

test('паспорт Иж 1И611П: обороты и подачи из ряда', () => {
  assert.equal(IZH_N[IZH_N.length - 1], 2000);
  assert.equal(izhPickN(150, 40).n, 1250);
  assert.equal(izhPickN(150, 5).maxed, true);
  assert.equal(izhPickS(0.18, 'z', false).s, 0.16);
  assert.equal(izhPickS(0.05, 'z', true).s, 0.05);
  assert.equal(izhPickMode({ vc: 150, doc: 1.2 }, 40, 'finish').n, 1250);
  for (const c of turner(shaft130()).filter((x) => x.n > 0)) assert.ok(IZH_N.includes(c.n), c.title);
});

test('план проходов: равный съём, последний проход чистовой', () => {
  assert.deepEqual(shopPassPlan(21, 18.6, 0.6).map((c) => c.to), [19.8, 18.6]);
  const fin = shopPassPlan(21.2, 18, 0.6, 0.3);
  assert.deepEqual(fin.at(-1), { from: 18.6, to: 18, t: 0.3 });
  assert.ok(fin.every((c) => c.t <= 0.6 && c.t >= 0.1));
  assert.deepEqual(shopPassPlan(18, 18, 0.6), []);
});

test('профессии видят свои операции, норма времени — токаря', () => {
  const p = shaft130();
  const job = shopJob(p);
  assert.ok(job.time.cut > 0 && job.time.aux > 0);
  assert.match(fmtShopTime(job.time.lathe), /мин/);
  const sum = job.mine.reduce((a, c) => a + c.min, 0);
  assert.ok(Math.abs(sum - job.time.lathe) < 1e-9);
  for (const r of SHOP_ROLES) assert.ok(shopJob(p, r.id).mine.length >= 1, r.name);
  assert.match(shopJob(p, 'drill').mine[0].line, /2 отв\. Ø5 напроход, от торца 34 мм/);
  assert.match(shopJob(p, 'heat').mine[0].line, /°C/);
  assert.ok(shopJob(shaftOf([{ d: 40, len: 200 }])).time.cut > shopJob(shaftOf([{ d: 40, len: 25 }])).time.cut);
});

test('текст технический: неопределённая форма, без разговорных слов', () => {
  const bad = /льдинк|пятёрк|лунк|погн|уведёт|вырвет|поведёт|гуля|печ[иь]|кувалд|идеал|не сид|Точи |Сними |Держи |Зажми |Подрежь |Засверли |Сдай |Промерь|undefined|NaN/;
  for (const p of [shaft130(), exampleFromPhoto(), shaftOf([{ d: 19, len: 46 }, { d: 10, len: 84 }], { ops: TWO })]) {
    for (const c of shopTurnPlan(p)) {
      const all = [c.title, c.size, c.line, c.tool, c.check, c.note, c.warn].join(' | ');
      assert.doesNotMatch(all, bad);
      assert.ok(c.title && c.line && c.op, all);
    }
  }
});

test('пустая деталь — пустая карта', () => {
  assert.deepEqual(shopTurnPlan(emptyPart()), []);
});
