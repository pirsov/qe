import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, exampleShaft130, newStep, resolveCut } from '../src/model.js';
import { shopTurnPlan, shopJob, fmtShopTime, shopPassPlan, shopCardsFor, SHOP_ROLES } from '../src/shop.js';
import { izhPickN, izhPickS, IZH_N } from '../src/izh.js';
import { latheMode, cutSpeed } from '../src/cutMode.js';
import { buildGcode } from '../src/gcode.js';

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
  for (const c of turner(shaft130()).filter((x) => x.n > 0)) assert.ok(IZH_N.includes(c.n), c.title);
});

test('режимы универсала — по таблицам токаря, а не по формуле УП', () => {
  // Формула: Cv 420, T 60, t 3, S 0,3, σв 600, φ 90°.
  const v = cutSpeed({ group: 'carbon', sigma: 600, grade: 'Т15К6', t: 3, s: 0.3, phi: 90 });
  const wantV = (420 / (Math.pow(60, 0.2) * Math.pow(3, 0.15) * Math.pow(0.3, 0.2))) * (750 / 600) * 0.7;
  assert.ok(Math.abs(v.v - wantV) < 0.2, 'v ' + v.v + ' вместо ' + wantV);
  const cards = turner(shaft130());
  const rough = cards.find((c) => c.title === 'Точить Ø13,2 начерно');
  assert.ok(rough.s >= 0.2, 'черновая подача ' + rough.s);
  assert.ok(rough.t >= 0.8, 'черновая глубина ' + rough.t);
  assert.ok(rough.why.mode.join(' ').includes('формул'));
  const fin = cards.find((c) => c.title === 'Точить Ø10 начисто');
  assert.ok(fin.s >= 0.05 && fin.s <= 0.1, 'чистовая подача ' + fin.s);
  assert.ok(fin.t >= 0.25 && fin.t <= 0.4, 'чистовая глубина ' + fin.t);
  // Мощность 3 кВт: сила на черновой не выше момента шпинделя.
  assert.ok(rough.info.power.pz <= rough.info.pzAllow + 1, 'Pz ' + rough.info.power.pz);
  const m = latheMode({ kind: 'rough', d: 60, group: 'carbon', sigma: 600, L: 60, dMin: 60, center: true, stock: 2.5, tMax: 3 });
  assert.ok(m.t >= 0.8 && m.t <= 2.5, 'глубина ' + m.t);
  assert.ok(m.s >= 0.2, 'подача ' + m.s);
  assert.ok(m.info.power.kw <= m.info.kwAllow + 0.05, 'мощность ' + m.info.power.kw);
});

test('смена марки меняет скорость резания, даже если обороты упёрлись в предел станка', () => {
  const speed = (id, sigma) => {
    const p = shaft130();
    p.settings.metal = id;
    p.settings.sigma = sigma;
    const fin = turner(p).find((c) => /начисто/.test(c.title) && c.n > 0);
    return fin;
  };
  const a = speed('st45', 600);
  const b = speed('40x', 800);
  assert.ok(a && b, 'нет чистовой карты');
  assert.ok(a.vcAim > 0 && b.vcAim > 0, 'нет табличной скорости');
  assert.notEqual(a.vcAim, b.vcAim, 'табличная скорость ' + a.vcAim + ' и ' + b.vcAim);
  const al = speed('al', 180);
  const roughAl = (() => {
    const p = shaft130();
    p.settings.metal = 'al';
    p.settings.sigma = 180;
    return turner(p).find((c) => c.phase === 'rough' && c.s > 0);
  })();
  const roughSt = turner(shaft130()).find((c) => c.phase === 'rough' && c.s > 0);
  assert.ok(roughAl && roughSt);
  assert.ok(roughAl.s !== roughSt.s || roughAl.n !== roughSt.n || roughAl.vcAim !== roughSt.vcAim, 'режим Д16 совпал со сталью 45');
});

test('сталь 45: глубина из диаметров, скорость в ориентире, обороты из скорости', () => {
  const cards = turner(shaft130());
  const rough = cards.find((c) => c.title === 'Точить Ø13,2 начерно');
  const fin = cards.find((c) => c.title === 'Точить Ø10 начисто');
  assert.ok(rough && fin);
  const roughT = (rough.cuts[0].from - rough.cuts[rough.cuts.length - 1].to) / 2;
  const finT = (fin.cuts[0].from - fin.cuts[fin.cuts.length - 1].to) / 2;
  assert.ok(Math.abs(roughT - 3.9) < 0.02, 'черновой припуск ' + roughT);
  assert.ok(Math.abs(finT - 1.6) < 0.02, 'чистовой припуск ' + finT);
  assert.ok(rough.vcAim >= 80 && rough.vcAim <= 120, 'черновая скорость ' + rough.vcAim);
  assert.ok(fin.vcAim >= 150 && fin.vcAim <= 250, 'чистовая скорость ' + fin.vcAim);
  assert.ok(rough.s >= 0.2 && rough.s <= 0.4, 'черновая подача ' + rough.s);
  assert.ok(fin.s >= 0.05 && fin.s <= 0.2, 'чистовая подача ' + fin.s);
  const want = (1000 * rough.vcAim) / (Math.PI * rough.cuts[0].from);
  assert.ok(rough.n <= want * 1.05 + 1, 'обороты ' + rough.n + ' выше расчётных ' + want);
  assert.ok(rough.info.speed.vForm > rough.vcAim, 'формула ' + rough.info.speed.vForm);
  const drill = latheMode({ kind: 'drill', d: 12, group: 'carbon', mark: '45', sigma: 600 });
  assert.equal(drill.t, 6);
  assert.ok(drill.s >= 0.1 && drill.s <= 0.3, 'подача сверления ' + drill.s);
  assert.ok(drill.vcAim >= 25 && drill.vcAim <= 40, 'скорость сверления ' + drill.vcAim);
  assert.ok(Math.abs(rough.info.speed.formula.t - rough.cuts[0].t) < 0.06, 'глубина формулы ' + rough.info.speed.formula.t);
});

test('вал Ø22: центр в УП, черновая глубина, торец по оси, центр вручную', () => {
  const p = emptyPart();
  p.settings.metal = 'st45';
  p.settings.sigma = 600;
  p.settings.barD = 22;
  p.settings.barL = 126;
  p.settings.backCenter = false;
  const a = newStep(p);
  a.d = 18.3;
  a.len = 56;
  a.lenMode = 'draw';
  const b = newStep(p);
  b.d = 10.5;
  b.len = 64;
  b.lenMode = 'draw';
  p.steps.push(a, b);
  p.overall = { len: 120, lenDec: 0 };
  const cut = resolveCut(p);
  assert.ok(cut.flex.center, 'длинный вал без центра');
  assert.ok(cut.doc >= 1.5, 'черновая глубина УП ' + cut.doc);
  const g = buildGcode(p).text;
  assert.match(g, /U2\.400 W0\.500/);
  assert.match(g, /G70 P500 Q600/);
  assert.doesNotMatch(g, /G70 P100/);
  assert.match(g, /не дохожу 1 мм/);
  assert.match(g, /не дохожу 0,5 мм/);
  assert.ok(cut.feedRough >= 0.15, 'черновая подача УП ' + cut.feedRough);
  const cards = turner(p);
  const clamp = cards.find((c) => c.kind === 'clamp');
  assert.match(clamp.line, /на длине (3[0-9]|40) мм/);
  assert.doesNotMatch(clamp.line, /66 мм/);
  const faces = cards.filter((c) => c.kind === 'face' && c.phase === 'center');
  assert.ok(faces.length >= 2, 'торец одним проходом по корке');
  assert.match(faces[0].line, /по оси/);
  assert.doesNotMatch(faces.map((c) => c.line).join(' '), /на сторону/);
  const cen = cards.find((c) => c.kind === 'center');
  assert.ok(cen.n <= 1000, 'центрование ' + cen.n);
  assert.equal(cen.s, 0);
  const pull = cards.find((c) => c.kind === 'pull');
  assert.match(pull.check, /0,03/);
  assert.doesNotMatch(pull.check, /без осевого зазора/);
  assert.match(pull.note, /Технологический припуск/);
  const rough = cards.find((c) => c.phase === 'rough' && c.cuts && c.cuts.length > 1);
  assert.ok(rough, 'нет черновой с несколькими проходами');
  assert.ok(rough.cuts[0].t >= 1.4, 'глубина прохода ' + rough.cuts[0].t);
  assert.ok(rough.s >= 0.2 && rough.s <= 0.4, 'подача ' + rough.s);
  assert.ok(rough.cuts.length <= 3, 'проходов ' + rough.cuts.length);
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

test('у каждого блока перехода есть объяснение, и в нём нет пустых чисел', () => {
  const parts = [
    shaft130(),
    exampleFromPhoto(),
    shaftOf([{ d: 19, len: 46 }, { d: 10, len: 84 }], { ops: TWO }),
    shaftOf([{ d: 40, len: 60 }], { metal: '20x' }),
    shaftOf([{ d: 30, len: 50, groove: { d: 26, width: 3, offset: 2, from: 'right' }, chamfer: { c: 1, ang: 45 } }], { metal: '12x18' }),
  ];
  parts[3].hole = { d: 12, through: false, depth: 30 };
  for (const p of parts) {
    for (const c of shopTurnPlan(p)) {
      const w = c.why;
      assert.ok(w.do.length > 0, c.title);
      if (c.tool) assert.ok(w.tool.length > 0, c.title + ': оснастка');
      if (c.check) assert.ok(w.check.length > 0, c.title + ': контроль');
      if (c.n > 0) assert.ok(w.mode.length > 0, c.title + ': режим');
      if (c.role === 'turner') assert.ok(w.time.length > 0, c.title + ': время');
      assert.doesNotMatch(Object.values(w).flat().join(' '), /NaN|undefined|Infinity|null|—\s*\.| 0 мм/, c.title);
    }
  }
});

test('объяснение считает теми же числами, что стоят на карточке', () => {
  const c = turner(shaft130()).find((k) => k.title === 'Точить Ø13,2 начерно');
  assert.match(c.why.mode.join(' '), /\(21 − 13,2\) \/ 2 = 3,9 мм/);
  assert.match(c.why.do.join(' '), /1,6 мм на сторону/);
});

test('фаска под шлифование точится с запасом на припуск', () => {
  const list = turner(shaft130()).filter((c) => c.kind === 'chamfer');
  assert.match(list.find((c) => /3×45/.test(c.title)).line, /Катет выдержать 3,25 мм/);
  assert.doesNotMatch(list.find((c) => /1×45/.test(c.title)).line, /Катет/);
});

test('правка — на призмах: у торца в патроне ещё нет центрового отверстия', () => {
  const c = shopTurnPlan(shaft130()).find((k) => k.kind === 'bench');
  assert.doesNotMatch(c.line + c.tool, /центр/);
  assert.match(c.tool, /призмы/);
  assert.match(c.check, /0,2 мм/);
});

test('под шлифование в центрах центруют и второй торец', () => {
  const cards = shopTurnPlan(shaft130());
  const k = cards.map((c) => c.kind);
  assert.equal(k.filter((x) => x === 'center').length, 2);
  assert.ok(k.lastIndexOf('center') > k.indexOf('length') && k.lastIndexOf('center') < k.indexOf('grind'));
  assert.equal(cards[k.lastIndexOf('center')].size, 'А3,15');
  assert.match(cards.find((c) => c.kind === 'grind').tool, /два центра/);
  assert.equal(shopTurnPlan(exampleFromPhoto()).filter((c) => c.kind === 'center').length, 1);
});

test('фаска не под 45° — не резцом φ = 45°', () => {
  const c = turner(shaftOf([{ d: 30, len: 50, chamfer: { c: 2, ang: 30 } }])).find((x) => x.kind === 'chamfer');
  assert.doesNotMatch(c.tool, /φ = 45/);
  assert.match(c.tool, /30°/);
});
