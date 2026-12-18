import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLabel, labelsToPart } from '../src/readDrawing.js';

test('подписи с фото разбираются в диаметры, длины и галтель', () => {
  assert.equal(parseLabel('p10,5[4-a1', 0.89).n, 10.5);
  assert.equal(parseLabel('$10,5[4-a1', 0.81).kind, 'd');
  assert.equal(parseLabel('$10,5[4-a1', 0.81).n, 10.5);
  const plus = parseLabel('85+02(mexH.)', 0.79);
  assert.equal(plus.n, 85);
  assert.equal(plus.tol.es, 0.2);
  assert.equal(parseLabel('p10,5[4-a1', 0.89).kind, 'd');
  assert.equal(parseLabel('p10,5[4-a1', 0.89).tol, null);

  const big = parseLabel('P18, 3[4 *', 0.89);
  assert.equal(big.n, 18.3);
  assert.equal(big.ref, true);

  const fillet = parseLabel('R0,3', 0.85);
  assert.equal(fillet.kind, 'fillet');
  assert.equal(fillet.n, 0.3);
  assert.equal(parseLabel('RO,3', 0.85).n, 0.3);

  const len = parseLabel('85*0.2(1mexH.)', 0.8);
  assert.equal(len.kind, 'len');
  assert.equal(len.n, 85);
  assert.equal(len.tech, true);
  assert.equal(len.tol.es, 0.2);
  assert.equal(len.tol.ei, 0);

  const overall = parseLabel('130-0.2 (ImexH.)', 0.93);
  assert.equal(overall.n, 130);
  assert.equal(overall.tol.ei, -0.2);
  assert.equal(overall.tol.es, 0);
  assert.equal(overall.tech, true);

  assert.equal(parseLabel('1. *P03Mep Ong Cnpabo', 0.84), null);
  assert.equal(parseLabel('7', 0.96), null);
});

test('общая длина — та, что больше суммы остальных, остаток на второй ступени', () => {
  const built = labelsToPart([
    { text: 'P18, 3[4 *', score: 0.89, x: 180, y: 400 },
    { text: 'p10,5[4-a1', score: 0.89, x: 1050, y: 200 },
    { text: 'R0,3', score: 0.85, x: 760, y: 220 },
    { text: '85*0.2(1mexH.)', score: 0.8, x: 710, y: 570 },
    { text: '130-0.2 (ImexH.)', score: 0.93, x: 540, y: 710 },
  ]);
  assert.equal(built.steps.length, 2);
  assert.equal(built.steps[0].d, 18.3);
  assert.equal(built.steps[0].ref, true);
  assert.equal(built.steps[0].len, 85);
  assert.equal(built.steps[0].lenTech, true);
  assert.equal(built.steps[0].lenTol.es, 0.2);
  assert.equal(built.steps[0].fillet, 0.3);
  assert.equal(built.steps[1].d, 10.5);
  assert.equal(built.steps[1].lenMode, 'rest');
  assert.equal(built.overall.len, 130);
  assert.equal(built.overall.tol.ei, -0.2);
  assert.equal(built.overall.tech, true);
  assert.ok(built.notes.some((n) => n.includes('Ø10,5')));
  assert.ok(!built.notes.some((n) => n.includes('Ø18,3')));
});
