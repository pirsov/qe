import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, exampleShaft130, newStep, syncBackCenter } from '../src/model.js';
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
  assert.deepEqual(rough.map((c) => [c.cuts[0].from, c.cuts.at(-1).to]), [[21, 19.6], [19.6, 11.6], [11.6, 9.6], [9.6, 7.6]]);
  assert.match(rough[1].line, /84,5 мм детали/);
  assertContinuous(turner(exampleFromPhoto()), 22);
  assertContinuous(turner(shaftOf([{ d: 19, len: 46 }, { d: 10, len: 84 }], { ops: TWO })), 22);
});

test('черновой размер больше прутка не назначается, об этом сказано', () => {
  const cards = turner(shaft130());
  assert.ok(cards.filter((c) => c.kind === 'turn').every((c) => c.cuts.every((x) => x.to < x.from && x.from <= 21)));
  assert.equal(cards.find((c) => c.kind === 'turn').cuts.at(-1).to, 19.6);
});

test('порядок: установ, торец, центр, поджим, черновая, термо, установ, чистовая, второй торец', () => {
  const k = kinds(turner(shaft130()));
  assert.deepEqual(k.slice(0, 4), ['clamp', 'face', 'center', 'pull']);
  const pass = k.indexOf('pass');
  assert.equal(k[pass + 1], 'remount');
  assert.ok(k.lastIndexOf('turn') > pass && k.indexOf('turn') < pass);
  assert.ok(k.lastIndexOf('flip') > k.lastIndexOf('turn'));
  assert.ok(k.indexOf('flip') < k.indexOf('heat') || k.indexOf('flip') < k.indexOf('pass'));
  assert.equal(k[k.lastIndexOf('flip') + 1], 'length');
  assert.ok(k.indexOf('halfcenter') > k.lastIndexOf('turn'));
  assert.ok(k.indexOf('halfcenter') < k.lastIndexOf('flip'));
  assert.ok(k.includes('length'));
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
      assert.match(fin[1].line, /84 мм детали/);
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
  assert.equal(izhPickMode({ vc: 150, doc: 1.2 }, 22, 'rough').n, 1000);
  assert.equal(izhPickMode({ vc: 150, doc: 1.2 }, 22, 'faceRough').n, 1000);
  assert.ok(izhPickMode({ vc: 150, doc: 1.2 }, 10.5, 'finish').n <= 1600);
  for (const c of turner(shaft130()).filter((x) => x.n > 0)) assert.ok(IZH_N.includes(c.n), c.title);
  for (const c of turner(shaft130()).filter((x) => x.kind === 'turn' && x.phase === 'rough')) assert.ok(c.n <= 1000, c.title);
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
  const c = turner(shaft130()).find((k) => k.title === 'Точить Ø19,6 начерно');
  assert.match(c.why.mode.join(' '), /\(21 − 19,6\) \/ 2 = 0,7 мм/);
  assert.match(c.why.do.join(' '), /0,8 мм на сторону/);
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

test('вал Ø18,5×120: центр включён, бобышку снимают до термообработки, чистовая без t 0,9', () => {
  const p = emptyPart();
  p.settings.metal = 'st45';
  p.settings.cutMode = 'auto';
  const a = newStep(p);
  a.d = 18.5;
  a.len = 56;
  a.lenMode = 'draw';
  const b = newStep(p);
  b.d = 10.5;
  b.lenMode = 'rest';
  p.steps.push(a, b);
  p.overall = { len: 120, lenDec: 0 };
  syncBackCenter(p);
  assert.equal(p.settings.backCenter, true);
  assert.equal(a.len + 64, 120);
  const cards = turner(p);
  const heatPass = cards.findIndex((c) => c.kind === 'pass');
  const stub = cards.findIndex((c) => c.kind === 'length' && c.phase === 'rough');
  assert.ok(stub > 0 && stub < heatPass, 'бобышку снимают до передачи на термообработку');
  assert.match(cards[stub].line, /технологического припуска/);
  assert.match(cards.map((c) => c.title).join(' '), /Снять бурт у центра/);
  const collar = cards.find((c) => c.title === 'Снять бурт у центра');
  assert.ok(collar.t <= 2.1 && collar.passes >= 2, JSON.stringify(collar));
  assert.match(collar.tool, /Т5К10/);
  assert.doesNotMatch(cards[stub].line, /на сторону/);
  assert.doesNotMatch(cards.map((c) => c.line).join(' '), /диск/);
  assert.match(cards[stub].line, /снять 6 мм из технологического припуска 6,4/);
  assert.match(cards[stub].line, /Оставить 0,4 мм/);
  const job = shopJob(p);
  assert.equal(job.bar.budget, 132);
  assert.equal(job.bar.faceT + job.bar.stub + job.bar.centerFace + job.bar.partL, 132);
  const roughNeck = cards.find((c) => c.title === 'Точить Ø11,7 начерно');
  assert.ok(roughNeck.cuts.length >= 3);
  assert.equal(roughNeck.cuts.at(-1).to, 11.7);
  assert.ok(roughNeck.cuts.every((x) => x.t >= 1.15 && x.t <= 1.55), JSON.stringify(roughNeck.cuts));
  assert.equal(roughNeck.s, 0.2);
  assert.ok(roughNeck.n <= 1000);
  assert.match(roughNeck.tool, /Т5К10/);
  assert.match(roughNeck.line, /люфт/);
  const fin = cards.find((c) => c.kind === 'turn' && c.phase === 'finish' && /Ø18,5/.test(c.title));
  assert.ok(fin && fin.cuts.every((x) => x.t <= 0.35), fin ? JSON.stringify(fin.cuts) : cards.map((c) => c.title).join(' | '));
  assert.match(fin.title, /получисто и начисто/);
  assert.equal(fin.cuts[0].s, 0.1);
  assert.equal(fin.cuts.at(-1).s, 0.05);
  assert.ok(fin.n <= 1250);
  assert.match(fin.tool, /Т15К6/);
  assert.match(fin.note, /ожидаемая чистота Ra/);
  assert.match(fin.note, /Ra 0,5 получается только при расточенных кулачках/);
  const finNeck = cards.find((c) => /Ø10,5/.test(c.title) && c.kind === 'turn');
  assert.match(finNeck.line, /угол острый/);
  assert.match(finNeck.line, /люнетом/);
  assert.ok(finNeck.cuts.every((x) => x.t <= 0.25), JSON.stringify(finNeck.cuts));
  assert.ok(finNeck.n <= 1600);
  assert.match(finNeck.tool, /Т15К6/);
  const remount = cards.find((c) => c.kind === 'remount');
  assert.match(remount.check, /0,1 мм/);
  assert.doesNotMatch(remount.check, /шеек/);
  assert.match(remount.tool, /абразивн/);
  assert.match(remount.line, /притереть/);
  assert.doesNotMatch(cards.map((c) => c.line + c.tool).join(' '), /сырых кулачках или/);
  assert.ok(cards.find((c) => c.kind === 'align'));
  assert.ok(cards.find((c) => c.kind === 'lunet'));
  assert.ok(cards.find((c) => c.kind === 'halfcenter'));
  assert.ok(cards.findIndex((c) => c.kind === 'halfcenter') < cards.findIndex((c) => c.title === 'Снять бурт у центра'));
  const stubCard = cards[stub];
  assert.equal(stubCard.passes, 4);
  assert.equal(stubCard.t, 1.5);
  assert.ok(stubCard.n <= 1000);
  assert.match(stubCard.line, /Сумма черновых проходов 6 мм/);
  const faceLen = cards.find((c) => /выдержать ступень/.test(c.title));
  assert.match(faceLen.line, /56 мм/);
  assert.match(faceLen.line, /справочн/);
  const clamp = cards.find((c) => c.kind === 'clamp');
  assert.match(clamp.line, /Торец зажать вплотную к кулачкам, вылет для подрезки и центровки 6 мм/);
  const all = shopJob(p, 'all').mine;
  assert.ok(all.some((c) => c.op === '005'));
  assert.ok(all.some((c) => c.op === '015'));
  assert.ok(all.some((c) => c.op === '020'));
  assert.ok(all.some((c) => c.op === '030'));
  assert.ok(job.time.aux < 18, String(job.time.aux));
  const face = cards.find((c) => c.kind === 'center');
  assert.ok(face.n <= 1000);
  assert.ok(cards.find((c) => c.kind === 'face').n <= 1000);
  assert.ok(cards.filter((c) => c.n > 0 && c.kind !== 'center').every((c) => c.n < 2000));
});

test('вал Ø18,5×140: баланс 152, черновая шейка не от перепада 4 мм', () => {
  const p = emptyPart();
  p.settings.metal = 'st45';
  p.settings.cutMode = 'auto';
  const a = newStep(p);
  a.d = 18.5;
  a.len = 56;
  a.lenMode = 'draw';
  const b = newStep(p);
  b.d = 10.5;
  b.lenMode = 'rest';
  p.steps.push(a, b);
  p.overall = { len: 140, lenDec: 0 };
  syncBackCenter(p);
  const job = shopJob(p);
  assert.equal(job.bar.d, 22);
  assert.equal(job.bar.len, 152);
  assert.equal(job.bar.budget, 152);
  assert.equal(job.bar.faceT + job.bar.stub + job.bar.centerFace + job.bar.partL, 152);
  assert.equal(job.bar.stub, 6.4);
  const cards = turner(p);
  const roughBig = cards.find((c) => c.title === 'Точить Ø19,7 начерно');
  const roughNeck = cards.find((c) => c.title === 'Точить Ø11,7 начерно');
  assert.equal(roughBig.cuts[0].from, 22);
  assert.equal(roughBig.cuts.at(-1).to, 19.7);
  assert.equal(roughNeck.cuts[0].from, 19.7);
  assert.equal(roughNeck.cuts.at(-1).to, 11.7);
  assert.ok(roughNeck.cuts.length >= 3);
  const pull = cards.find((c) => c.kind === 'pull');
  assert.match(pull.line, /144,6/);
  assert.match(pull.line, /6,4/);
  assert.ok(job.time.lathe > 20 && job.time.lathe < 28);
});

test('фаска не под 45° — не резцом φ = 45°', () => {
  const c = turner(shaftOf([{ d: 30, len: 50, chamfer: { c: 2, ang: 30 } }])).find((x) => x.kind === 'chamfer');
  assert.doesNotMatch(c.tool, /φ = 45/);
  assert.match(c.tool, /30°/);
});
