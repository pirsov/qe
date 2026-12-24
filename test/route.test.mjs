import test from 'node:test';
import { opWhy } from '../src/why.js';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, exampleShaft130, newStep, solve } from '../src/model.js';
import { buildGcode } from '../src/gcode.js';
import {
  fmtOpNo,
  suggestRoute,
  insertOp,
  moveOp,
  removeOp,
  makeHeatOp,
  ensureTech,
  routeListText,
  turningOpNos,
  defaultHeatKind,
  analyzeTech,
  resolveBar,
} from '../src/route.js';
import { metalById } from '../src/metals.js';

test('номера операций 005 010 015 020', () => {
  assert.equal(fmtOpNo(0), '005');
  assert.equal(fmtOpNo(1), '010');
  assert.equal(fmtOpNo(2), '015');
  assert.equal(fmtOpNo(3), '020');
  assert.equal(fmtOpNo(19), '100');
});

test('для стали 45 термичка стоит между черновой и чистовой, вал поведёт — правка', () => {
  const p = exampleFromPhoto();
  const plan = analyzeTech(p);
  assert.equal(plan.heat, 'improve');
  assert.ok(plan.warp.level === 'mid' || plan.warp.level === 'high', plan.warp);
  assert.ok(plan.allow.rough >= 0.5 && plan.allow.rough <= 0.8);
  assert.ok(plan.allow.finish < plan.allow.rough);
  assert.equal(plan.needStraight, true);
  const ops = suggestRoute(p);
  const kinds = ops.map((o) => o.kind);
  assert.equal(kinds[0], 'stock');
  assert.equal(kinds[1], 'turn');
  assert.equal(kinds[2], 'heat');
  assert.equal(ops[2].heat, 'improve');
  assert.match(ops[2].text, /короблен/i);
  assert.equal(ops[3].kind, 'bench');
  assert.match(ops[3].title, /Правка/);
  const fin = ops.find((o) => o.kind === 'turn' && /чист/.test(o.title));
  assert.ok(fin);
  assert.match(fin.text, /правк/i);
  assert.equal(ops[ops.length - 1].kind, 'inspect');
  assert.match(routeListText(ops), /Правка/);
});

test('нержавейка 12Х18Н10Т без термо в маршруте, термичку вставляют между', () => {
  const p = emptyPart();
  p.settings.metal = '12x18';
  assert.equal(defaultHeatKind(metalById('12x18')), null);
  const ops = suggestRoute(p);
  assert.ok(!ops.some((o) => o.kind === 'heat'));
  assert.ok(!ops.some((o) => o.title === 'Правка'));
  const heat = makeHeatOp(p, metalById('12x18'), 'quench');
  const next = insertOp(ops, 2, heat);
  assert.equal(next[2].kind, 'heat');
  assert.equal(fmtOpNo(2), '015');
  assert.equal(next[1].kind, 'turn');
  assert.equal(next[3].kind, 'turn');
});

test('вставка и сдвиг сохраняют шаг 5', () => {
  const p = emptyPart();
  let ops = suggestRoute(p);
  const n = ops.length;
  ops = insertOp(ops, 1, makeHeatOp(p, metalById('st45'), 'anneal'));
  assert.equal(ops.length, n + 1);
  assert.equal(ops[1].heat, 'anneal');
  assert.equal(fmtOpNo(1), '010');
  ops = moveOp(ops, 1, 1);
  assert.equal(ops[2].heat, 'anneal');
  ops = removeOp(ops, 2);
  assert.equal(ops.length, n);
});

test('УП ссылается на токарные операции маршрута', () => {
  const p = exampleFromPhoto();
  const nos = turningOpNos(ensureTech(p).ops);
  assert.ok(nos.includes('010'));
  assert.ok(nos.length >= 2);
  const g = buildGcode(p).text;
  assert.match(g, /опер\. 010 токарная черновая/);
  assert.match(g, /опер\. 025 токарная чистовая/);
});

test('длинный тонкий вал 45 ведёт сильнее короткого', () => {
  const short = exampleFromPhoto();
  const long = emptyPart();
  long.settings.metal = 'st45';
  const a = newStep(long);
  a.d = 12;
  a.lenMode = 'draw';
  a.len = 200;
  long.steps.push(a);
  long.overall = { len: 200, lenDec: 0 };
  const w1 = analyzeTech(short).warp;
  const w2 = analyzeTech(long).warp;
  assert.ok(w2.mm > w1.mm, w1.mm + ' vs ' + w2.mm);
  assert.equal(w2.level, 'high');
  const ops = suggestRoute(long);
  assert.ok(ops.some((o) => o.title === 'Правка'));
  assert.match(ops.find((o) => o.kind === 'heat').text, /короблен/i);
});

test('40Х в масле ведёт меньше, чем 45 в воде, при тех же размерах', () => {
  const a = exampleFromPhoto();
  const b = exampleFromPhoto();
  b.settings.metal = '40x';
  const wa = analyzeTech(a).warp;
  const wb = analyzeTech(b).warp;
  assert.equal(wa.media, 'water');
  assert.equal(wb.media, 'oil');
  assert.ok(wb.mm < wa.mm, wa.mm + ' vs ' + wb.mm);
});

test('алюминий без закалки вала — поводка не ставит правку', () => {
  const p = exampleFromPhoto();
  p.settings.metal = 'al';
  const plan = analyzeTech(p);
  assert.equal(plan.heat, 'age');
  assert.ok(plan.warp.level === 'low' || plan.warp.level === 'none');
  const ops = suggestRoute(p);
  assert.ok(!ops.some((o) => o.title === 'Правка'));
});

test('вал 130 с чертежа: маршрут завода, пруток авто', () => {
  const p = exampleShaft130();
  const bar = resolveBar(p);
  assert.ok(bar.d >= 21);
  assert.ok(bar.len >= 135);
  assert.equal(bar.autoD, true);
  const ops = suggestRoute(p);
  const kinds = ops.map((o) => o.kind);
  assert.equal(kinds[0], 'stock');
  assert.equal(kinds[1], 'turn');
  assert.ok(kinds.includes('heat'));
  assert.ok(kinds.includes('thread'));
  assert.ok(kinds.includes('drill'));
  assert.ok(kinds.includes('mill'));
  assert.ok(kinds.indexOf('thread') > kinds.lastIndexOf('turn'));
  assert.ok(kinds.indexOf('drill') > kinds.indexOf('thread'));
  assert.ok(kinds.indexOf('mill') > kinds.indexOf('drill'));
  assert.match(ops[0].text, /Ø/);
  assert.match(ops.find((o) => o.kind === 'thread').text, /M10/);
  assert.match(ops.find((o) => o.kind === 'thread').text, /M6/);
  assert.match(ops.find((o) => o.kind === 'drill').text, /Ø5/);
  assert.match(ops.find((o) => o.kind === 'drill').text, /Ø7/);
  assert.match(ops.find((o) => o.kind === 'mill').text, /паз/i);
  assert.equal(ops[ops.length - 1].kind, 'inspect');
});

test('заготовка с ввода, не авто', () => {
  const p = exampleShaft130();
  p.settings.barD = 21;
  p.settings.barL = 135;
  const bar = resolveBar(p);
  assert.equal(bar.d, 21);
  assert.equal(bar.len, 135);
  assert.equal(bar.autoD, false);
  const ops = suggestRoute(p);
  assert.match(ops[0].text, /Ø21/);
  assert.match(ops[0].text, /135/);
  const solved = solve(p);
  assert.equal(solved.stockD, 21);
  assert.ok(solved.steps[0].stockSide > 0);
});

test('пруток тоньше детали — замечание', () => {
  const p = exampleShaft130();
  p.settings.barD = 12;
  const bar = resolveBar(p);
  assert.ok(bar.issues.some((t) => /меньше диаметра/.test(t)));
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'bar-thin'));
});

test('«Почему так?» есть у каждой операции и не оправдывает неверное место термообработки', () => {
  const p = exampleShaft130();
  const plan = analyzeTech(p);
  const ops = suggestRoute(p);
  ops.forEach((o, i) => assert.ok(opWhy(ops, i, plan).length > 0, o.title));
  const heat = ops.find((o) => o.kind === 'heat');
  assert.doesNotMatch(opWhy(ops, ops.indexOf(heat), plan).join(' '), /Внимание/);
  const wrong = [...ops.filter((o) => o !== heat), heat];
  assert.match(opWhy(wrong, wrong.length - 1, plan).join(' '), /Внимание: после этой операции/);
  const thread = wrong.findIndex((o) => o.kind === 'thread');
  assert.match(opWhy(wrong, thread, plan).join(' '), /Внимание: в этом маршруте после резьбы/);
});
