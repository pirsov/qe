import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto } from '../src/model.js';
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
} from '../src/route.js';
import { metalById } from '../src/metals.js';

test('номера операций 005 010 015 020', () => {
  assert.equal(fmtOpNo(0), '005');
  assert.equal(fmtOpNo(1), '010');
  assert.equal(fmtOpNo(2), '015');
  assert.equal(fmtOpNo(3), '020');
  assert.equal(fmtOpNo(19), '100');
});

test('для стали 45 термичка стоит между черновой и чистовой', () => {
  const p = exampleFromPhoto();
  const ops = suggestRoute(p);
  const nos = ops.map((_, i) => fmtOpNo(i));
  assert.deepEqual(nos.slice(0, 4), ['005', '010', '015', '020']);
  assert.equal(ops[0].kind, 'stock');
  assert.equal(ops[1].kind, 'turn');
  assert.match(ops[1].title, /чернов/);
  assert.equal(ops[2].kind, 'heat');
  assert.equal(ops[2].heat, 'improve');
  assert.match(ops[2].text, /Закалка/);
  assert.equal(ops[3].kind, 'turn');
  assert.match(ops[3].title, /чист/);
  assert.equal(ops[ops.length - 1].kind, 'inspect');
  assert.match(routeListText(ops), /015 {2}Термическая/);
});

test('нержавейка 12Х18Н10Т без термо в маршруте, термичку вставляют между', () => {
  const p = emptyPart();
  p.settings.metal = '12x18';
  assert.equal(defaultHeatKind(metalById('12x18')), null);
  const ops = suggestRoute(p);
  assert.ok(!ops.some((o) => o.kind === 'heat'));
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
  assert.ok(nos.includes('020'));
  const g = buildGcode(p).text;
  assert.match(g, /опер\. 010 \/ 020 токарная/);
});
