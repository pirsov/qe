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
  assert.equal(parseLabel('1', 0.57).kind, 'chamferc');
  assert.equal(parseLabel('1', 0.57).c, 1);

  const plain = parseLabel('18,3[4 *', 0.83);
  assert.equal(plain.kind, 'd');
  assert.equal(plain.n, 18.3);
  assert.equal(plain.ref, true);
  const small = parseLabel('98C5-02', 0.86);
  assert.equal(small.kind, 'd');
  assert.equal(small.n, 8);
  assert.equal(small.tol.ei, -0.2);
  const mid = parseLabel('10,5C4 *', 0.8);
  assert.equal(mid.kind, 'd');
  assert.equal(mid.n, 10.5);
  assert.equal(mid.ref, true);
  assert.equal(mid.tol, null);
  const band = parseLabel('64±0.2', 0.95);
  assert.equal(band.kind, 'len');
  assert.equal(band.n, 64);
  assert.equal(band.tol.es, 0.2);
  assert.equal(band.tol.ei, -0.2);

  assert.equal(parseLabel('910,5C4 *', 0.83).n, 10.5);
  assert.equal(parseLabel('910,5C4 *', 0.83).kind, 'd');
  assert.equal(parseLabel('918,3[4 *', 0.82).n, 18.3);
  assert.equal(parseLabel('918,3[4 *', 0.82).ref, true);
  assert.equal(parseLabel('p8C5-0.2', 0.81).n, 8);
  assert.equal(parseLabel('p8C5-0.2', 0.81).tol.ei, -0.2);
  assert.equal(parseLabel('Ø8C5-0,2', 0.9).n, 8);
  assert.equal(parseLabel('Ø8C5-0,2', 0.9).kind, 'd');
  assert.equal(parseLabel('8C5', 0.8).n, 8.5);
  assert.equal(parseLabel('8C5', 0.8).kind, 'd');
  assert.equal(parseLabel('105C4 *', 0.85).n, 10.5);
  assert.equal(parseLabel('105C4 *', 0.85).kind, 'd');
  assert.equal(parseLabel('183C4 *', 0.85).n, 18.3);
  assert.equal(parseLabel('Ø105,4', 0.86).n, 10.5);
  assert.equal(parseLabel('Ø105,4', 0.86).kind, 'd');

  const ang = parseLabel('45°', 0.9);
  assert.equal(ang.kind, 'ang');
  assert.equal(ang.n, 45);
  assert.equal(parseLabel('4.5°', 0.8).n, 45);
  const named = parseLabel('1×45°', 0.9);
  assert.equal(named.kind, 'chamfer');
  assert.equal(named.c, 1);
  assert.equal(named.ang, 45);
  assert.equal(parseLabel('1x45', 0.88).c, 1);
});

test('цепочка 64, 85 и 130 раскладывается на три ступени', () => {
  const built = labelsToPart([
    { text: '18,3[4 *', score: 0.83, x: 100, y: 10 },
    { text: '10,5C4 *', score: 0.8, x: 200, y: 10 },
    { text: '98C5-02', score: 0.86, x: 400, y: 10 },
    { text: '64±0.2', score: 0.95, x: 380, y: 40 },
    { text: '85 +0.2(mexH.)', score: 0.88, x: 250, y: 60 },
    { text: '130-0.2 (ImexH.)*', score: 0.88, x: 260, y: 80 },
    { text: 'R0,5', score: 0.86, x: 360, y: 20 },
  ]);
  assert.equal(built.steps.length, 3);
  assert.equal(built.steps[0].d, 18.3);
  assert.equal(built.steps[0].lenMode, 'rest');
  assert.equal(built.steps[1].d, 10.5);
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[1].lenComputed, true);
  assert.equal(built.steps[2].d, 8);
  assert.equal(built.steps[2].len, 64);
  assert.equal(built.steps[2].lenTol.es, 0.2);
  assert.equal(built.overall.len, 130);
  assert.equal(built.steps[1].fillet, 0.5);
});

test('Ø как 9 и оторванный допуск 85 всё равно собирают три ступени', () => {
  const built = labelsToPart([
    { text: '918,3[4 *', score: 0.82, x: 100, y: 10 },
    { text: '910,5C4 *', score: 0.83, x: 200, y: 10 },
    { text: 'p8C5-0.2', score: 0.81, x: 400, y: 10 },
    { text: '64±0.2', score: 0.95, x: 380, y: 40 },
    { text: '85', score: 1, x: 250, y: 62 },
    { text: '+0.2(mexH.)', score: 0.83, x: 270, y: 62 },
    { text: '130-0,2 (meXH.)*', score: 0.84, x: 260, y: 80 },
    { text: 'R0,5', score: 0.88, x: 360, y: 20 },
  ]);
  assert.equal(built.steps.length, 3);
  assert.equal(built.steps[0].d, 18.3);
  assert.equal(built.steps[0].lenMode, 'rest');
  assert.equal(built.steps[1].d, 10.5);
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[1].lenComputed, true);
  assert.equal(built.steps[2].d, 8);
  assert.equal(built.steps[2].len, 64);
  assert.equal(built.overall.len, 130);
  assert.equal(built.overall.tech, true);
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

test('45° на уступе даёт катет по перепаду диаметров', () => {
  const built = labelsToPart([
    { text: '18,3[4 *', score: 0.83, x: 100, y: 10 },
    { text: '10,5C4 *', score: 0.8, x: 200, y: 10 },
    { text: '98C5-02', score: 0.86, x: 400, y: 10 },
    { text: '64±0.2', score: 0.95, x: 380, y: 40 },
    { text: '85 +0.2(mexH.)', score: 0.88, x: 250, y: 60 },
    { text: '130-0.2 (ImexH.)*', score: 0.88, x: 260, y: 80 },
    { text: 'R0,5', score: 0.86, x: 360, y: 20 },
    { text: '45°', score: 0.9, x: 300, y: 50 },
  ]);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[1].chamfer.ang, 45);
  assert.equal(built.steps[1].fillet, 0.5);
  assert.equal(built.steps[0].lenMode, 'rest');
});

test('единица между диаметрами — фаска, катет из перепада', () => {
  const built = labelsToPart([
    { text: '18,3[4 *', score: 0.83, x: 100, y: 10 },
    { text: '10,5C4 *', score: 0.8, x: 200, y: 10 },
    { text: '98C5-02', score: 0.86, x: 400, y: 10 },
    { text: '64±0.2', score: 0.95, x: 380, y: 40 },
    { text: '85 +0.2(mexH.)', score: 0.88, x: 250, y: 60 },
    { text: '130-0.2 (ImexH.)*', score: 0.88, x: 260, y: 80 },
    { text: '1', score: 0.57, x: 300, y: 50 },
    { text: '1', score: 0.9, x: 110, y: 12 },
  ]);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[1].chamfer.ang, 45);
  assert.equal(built.steps[0].chamfer, null);
});

test('45 без градуса не ломает цепочку 64-85-130 и всё равно фаска', () => {
  const built = labelsToPart([
    { text: '918,3[4 *', score: 0.82, x: 100, y: 10 },
    { text: '910,5C4 *', score: 0.83, x: 200, y: 10 },
    { text: 'p8C5-0.2', score: 0.81, x: 400, y: 10 },
    { text: '64±0.2', score: 0.95, x: 380, y: 40 },
    { text: '85', score: 1, x: 250, y: 62 },
    { text: '+0.2(mexH.)', score: 0.83, x: 270, y: 62 },
    { text: '130-0,2 (meXH.)*', score: 0.84, x: 260, y: 80 },
    { text: '45', score: 0.9, x: 290, y: 50 },
  ]);
  assert.equal(built.steps.length, 3);
  assert.equal(built.steps[0].lenMode, 'rest');
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[1].lenComputed, true);
  assert.equal(built.overall.len, 130);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[1].chamfer.ang, 45);
});

test('105C4 с камеры — это Ø10,5, не Ø105,4', () => {
  const built = labelsToPart([
    { text: 'Ø18,3C4 *', score: 0.9, x: 90, y: 200 },
    { text: 'Ø105,4', score: 0.86, x: 210, y: 170 },
    { text: 'Ø8C5-0,2', score: 0.9, x: 410, y: 140 },
    { text: '64±0,2', score: 0.95, x: 400, y: 80 },
    { text: '85+0,2 (техн.)', score: 0.9, x: 260, y: 40 },
    { text: '130-0,2 (техн.)*', score: 0.9, x: 250, y: 8 },
  ]);
  assert.equal(built.steps[1].d, 10.5);
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[0].lenMode, 'rest');
});

test('45° ставится на уступ с галтелью, даже если ближе к другому', () => {
  const built = labelsToPart([
    { text: 'Ø18,3C4 *', score: 0.9, x: 100, y: 10 },
    { text: 'Ø10,5C4 *', score: 0.88, x: 220, y: 10 },
    { text: 'Ø8C5-0,2', score: 0.9, x: 400, y: 10 },
    { text: '64±0,2', score: 0.95, x: 400, y: 40 },
    { text: '85+0,2 (техн.)', score: 0.9, x: 250, y: 60 },
    { text: '130-0,2 (техн.)*', score: 0.9, x: 250, y: 80 },
    { text: 'R0,5', score: 0.86, x: 360, y: 20 },
    { text: '45°', score: 0.9, x: 150, y: 50 },
  ]);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[1].chamfer.ang, 45);
  assert.equal(built.steps[0].chamfer, null);
  assert.equal(built.steps[1].fillet, 0.5);
});

test('единица на большом уступе всё равно фаска на меньшем перепаде', () => {
  const built = labelsToPart([
    { text: 'Ø18,3C4 *', score: 0.9, x: 100, y: 10 },
    { text: 'Ø10,5C4 *', score: 0.88, x: 220, y: 10 },
    { text: 'Ø8C5-0,2', score: 0.9, x: 400, y: 10 },
    { text: '64±0,2', score: 0.95, x: 400, y: 40 },
    { text: '85+0,2 (техн.)', score: 0.9, x: 250, y: 60 },
    { text: '130-0,2 (техн.)*', score: 0.9, x: 250, y: 80 },
    { text: '1', score: 0.57, x: 160, y: 20 },
  ]);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[0].chamfer, null);
});

test('карта эскизов: 64-85-130, Ø8 C5 −0,2, 45° и R0,5', () => {
  const built = labelsToPart([
    { text: 'Ø18,3C4 *', score: 0.9, x: 90, y: 200 },
    { text: 'Ø10,5C4 *', score: 0.88, x: 210, y: 170 },
    { text: 'Ø8C5-0,2', score: 0.9, x: 410, y: 140 },
    { text: '64±0,2', score: 0.95, x: 400, y: 80 },
    { text: '85+0,2 (техн.)', score: 0.9, x: 260, y: 40 },
    { text: '130-0,2 (техн.)*', score: 0.9, x: 250, y: 8 },
    { text: 'R0,5', score: 0.86, x: 340, y: 150 },
    { text: '45°', score: 0.9, x: 300, y: 90 },
  ]);
  assert.equal(built.steps.length, 3);
  assert.equal(built.steps[0].d, 18.3);
  assert.equal(built.steps[0].ref, true);
  assert.equal(built.steps[0].lenMode, 'rest');
  assert.equal(built.steps[1].d, 10.5);
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[1].lenComputed, true);
  assert.equal(built.steps[1].fillet, 0.5);
  assert.equal(built.steps[1].chamfer.ang, 45);
  assert.equal(built.steps[1].chamfer.c, 1.3);
  assert.equal(built.steps[2].d, 8);
  assert.equal(built.steps[2].len, 64);
  assert.equal(built.steps[2].lenTol.es, 0.2);
  assert.equal(built.steps[2].lenTol.ei, -0.2);
  assert.equal(built.overall.len, 130);
});

test('чертёж вала: 40-64-85-130, M10×1 и M6, разрез не путает Ø', () => {
  const built = labelsToPart([
    { text: 'Φ18', score: 0.9, x: 80, y: 40 },
    { text: 'Ø8', score: 0.9, x: 280, y: 30 },
    { text: 'M10×1-6g', score: 0.88, x: 180, y: 18 },
    { text: 'M6-6e', score: 0.86, x: 380, y: 18 },
    { text: '3×45° 2 фаски', score: 0.85, x: 40, y: 16 },
    { text: '34', score: 0.9, x: 70, y: 12 },
    { text: '11', score: 0.8, x: 120, y: 12 },
    { text: '20', score: 0.9, x: 80, y: 70 },
    { text: '40', score: 0.92, x: 400, y: 50 },
    { text: '64±0,2', score: 0.95, x: 360, y: 62 },
    { text: '85', score: 0.9, x: 280, y: 76 },
    { text: '130', score: 0.93, x: 250, y: 90 },
    { text: 'R0,5', score: 0.86, x: 320, y: 28 },
    { text: '45°', score: 0.9, x: 300, y: 46 },
    { text: '25min', score: 0.84, x: 370, y: 14 },
    { text: '2отв. Ф5', score: 0.8, x: 100, y: 400 },
    { text: 'отв. Ф7А3', score: 0.8, x: 180, y: 420 },
    { text: 'R3', score: 0.8, x: 200, y: 410 },
    { text: '90°', score: 0.88, x: 420, y: 620 },
    { text: '3,5+0,2-0,5', score: 0.8, x: 90, y: 650 },
    { text: 'для разм.8А4', score: 0.7, x: 140, y: 88 },
  ]);
  assert.equal(built.steps.length, 4);
  assert.equal(built.steps[0].d, 18);
  assert.equal(built.steps[0].lenMode, 'rest');
  assert.equal(built.steps[1].d, 10);
  assert.ok(built.steps[1].thread);
  assert.equal(built.steps[1].thread.d, 10);
  assert.equal(built.steps[1].thread.pitch, 1);
  assert.equal(built.steps[2].d, 8);
  assert.equal(built.steps[3].d, 6);
  assert.ok(built.steps[3].thread);
  assert.equal(built.steps[3].thread.d, 6);
  assert.equal(built.steps[3].thread.len, 25);
  assert.equal(built.overall.len, 130);
  assert.equal(built.steps[1].len, 21);
  assert.equal(built.steps[2].len, 24);
  assert.equal(built.steps[3].len, 40);
  assert.ok(built.chamferLeft && built.chamferLeft.c === 3);
  assert.ok(!built.steps.some((s) => s.d === 5 || s.d === 7));
  assert.ok(built.hole && built.hole.d === 5);
  assert.equal(parseLabel('90°', 0.9), null);
  assert.equal(parseLabel('25min', 0.9).kind, 'tlen');
  assert.equal(parseLabel('3×45° 2 фаски', 0.9).c, 3);
  assert.equal(parseLabel('018', 0.9).kind, 'd');
  assert.equal(parseLabel('018', 0.9).n, 18);
  assert.equal(parseLabel('08', 0.9).kind, 'd');
  assert.equal(parseLabel('08', 0.9).n, 8);
  assert.equal(parseLabel('98', 0.99).kind, 'd');
  assert.equal(parseLabel('98', 0.99).n, 8);
  assert.equal(parseLabel('o06', 0.81).kind, 'd');
  assert.equal(parseLabel('o06', 0.81).n, 6);
  assert.equal(parseLabel('6422', 0.74).kind, 'len');
  assert.equal(parseLabel('6422', 0.74).n, 64);
  assert.equal(parseLabel('816', 0.86), null);
});

test('масштаб M2:1 на разрезе A-A не делает ступень Ø2', () => {
  const built = labelsToPart([
    { text: 'Φ18', score: 0.9, x: 80, y: 40 },
    { text: 'Ø8', score: 0.9, x: 280, y: 30 },
    { text: 'M10×1-6g', score: 0.88, x: 180, y: 18 },
    { text: 'M6-6e', score: 0.86, x: 380, y: 18 },
    { text: '40', score: 0.92, x: 400, y: 50 },
    { text: '64', score: 0.95, x: 360, y: 62 },
    { text: '85', score: 0.9, x: 280, y: 76 },
    { text: '130', score: 0.93, x: 250, y: 90 },
    { text: 'M2:1', score: 0.95, x: 420, y: 620 },
    { text: 'A-A', score: 0.8, x: 400, y: 600 },
  ]);
  assert.ok(!built.steps.some((s) => s.d === 2));
  assert.equal(built.steps.length, 4);
});

test('подпись M12 ставит резьбу на ближайшую ступень', () => {
  const built = labelsToPart([
    { text: 'Ø20', score: 0.9, x: 40, y: 40 },
    { text: 'Ø12', score: 0.9, x: 120, y: 40 },
    { text: 'M12', score: 0.9, x: 120, y: 12 },
    { text: '30', score: 0.9, x: 80, y: 90 },
  ]);
  const m = built.steps.find((s) => s.d === 12);
  assert.ok(m && m.thread, 'no thread on Ø12');
  assert.equal(m.thread.family, 'metric');
  assert.equal(m.thread.d, 12);
});
