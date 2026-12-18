import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, newStep } from '../src/model.js';
import {
  stockSize,
  partMassKg,
  pickScale,
  fmtScale,
  buildGostSet,
  stagePart,
} from '../src/gost.js';
import { previewFit } from '../src/drawGost.js';
import { analyzeTech } from '../src/route.js';
import { metalById } from '../src/metals.js';

test('для вала 130 мм масштаб 1:1, пруток больше детали', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  assert.equal(fmtScale(set.scale), '1:1');
  assert.equal(set.format, 'A4');
  const st = stockSize(p, set.solved);
  assert.equal(st.d, 22);
  assert.equal(st.L, 136);
});

test('масса стали 45 около 0,21 кг', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  assert.ok(set.mass > 0.18 && set.mass < 0.24, set.mass);
  const m = partMassKg(p, set.solved, metalById('st45'));
  assert.ok(Math.abs(m - set.mass) < 1e-9);
});

test('чертёж детали несёт Ø18,3* Ø10,5 длины 85 45 130', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  const page = set.pages[0];
  assert.equal(page.kind, 'part');
  const texts = page.dims.map((d) => d.text).join(' | ');
  assert.match(texts, /Ø18,3/);
  assert.match(texts, /Ø10,5/);
  assert.match(texts, /85/);
  assert.match(texts, /45/);
  assert.match(texts, /130/);
  const d18 = page.dims.find((d) => d.type === 'diam' && /18,3/.test(d.text));
  assert.equal(d18.ref, true);
  const rest = page.dims.find((d) => d.type === 'len' && d.ref);
  assert.ok(rest);
  assert.match(page.notes.join('\n'), /справок/);
  assert.match(page.notes.join('\n'), /H14/);
  assert.match(page.notes.join('\n'), /Шероховатость чистовых поверхностей Ra/);
});

test('эскизы операций 005 пруток, 010 черновая с припуском, 015 термичка', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  const chips = set.pages.map((pg) => pg.chip);
  assert.equal(chips[0], 'Деталь');
  assert.ok(chips.includes('005'));
  assert.ok(chips.includes('010'));
  assert.ok(chips.includes('015'));
  assert.ok(chips.includes('020'));
  const stock = set.pages.find((pg) => pg.chip === '005');
  assert.equal(stock.op.kind, 'stock');
  assert.ok(stock.dims.some((d) => d.type === 'diam' && /Ø22/.test(d.text)));
  assert.ok(stock.dims.some((d) => /136/.test(d.text)));
  const rough = set.pages.find((pg) => pg.chip === '010');
  assert.match(rough.title, /чернов/);
  const allow = analyzeTech(p).allow.rough;
  const roughD = (10.5 + 2 * allow).toFixed(1).replace('.', ',');
  const dWork = rough.dims.find((d) => d.type === 'diam' && d.text.indexOf(roughD) >= 0);
  assert.ok(dWork, 'черновая Ø10,5+' + 2 * allow + ' => ' + roughD);
  const dRef = rough.dims.find((d) => d.type === 'diam' && /18,3/.test(d.text));
  assert.ok(dRef);
  const heat = set.pages.find((pg) => pg.op && pg.op.kind === 'heat');
  assert.ok(heat);
  assert.equal(heat.dims.length, 0);
  assert.match(heat.notes.join('\n'), /Закалка/);
  assert.ok(!/^2\. Припуск 1 мм/.test(heat.notes.join('\n')));
  const fin = set.pages.find((pg) => pg.op && /чист/.test(pg.title || ''));
  assert.ok(fin);
  assert.ok(fin.dims.some((d) => /Ø10,5/.test(d.text)));
});

test('надпись: Сталь 45, маршрут в пайплайне как в Компас', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  assert.match(set.material, /Сталь 45/);
  assert.match(set.material, /1050/);
  const ids = set.pipeline.map((s) => s.id);
  assert.deepEqual(ids, ['format', 'scale', 'view', 'dims', 'stamp', 'tt', 'ops']);
  assert.match(set.pipeline[0].done, /А4/);
  assert.match(set.pipeline[6].done, /операц/);
});

test('масштаб длинного вала уменьшается', () => {
  assert.equal(fmtScale(pickScale(130, 18, 230, 90)), '1:1');
  assert.equal(fmtScale(pickScale(800, 40, 230, 90)), '1:4');
  assert.equal(fmtScale(pickScale(12, 8, 230, 90)), '5:1');
});

test('короткий Ø80 на А4 масштаб 1:1, не 1:2', () => {
  assert.equal(fmtScale(pickScale(40, 80, 236, 99)), '1:1');
  const p = emptyPart();
  p.settings.metal = '35hgsa';
  p.overall = { len: 40, lenDec: 0, tol: null };
  p.steps.push(Object.assign(newStep(p), { d: 40, dDec: 0, len: 20, lenMode: 'draw' }));
  p.steps.push(Object.assign(newStep(p), { d: 80, dDec: 0, len: 5, lenMode: 'draw' }));
  p.steps.push(Object.assign(newStep(p), { d: 50, dDec: 0, len: 15, lenMode: 'draw', lenTol: { es: 1, ei: 0, dec: 1 } }));
  p.chamferRight = { c: 0.2, cDec: 1, ang: 45, angDec: 0 };
  const set = buildGostSet(p);
  assert.equal(fmtScale(set.scale), '1:1');
  const page = set.pages[0];
  assert.ok(page.dims.some((d) => d.type === 'diam' && /Ø80/.test(d.text)));
  assert.ok(page.dims.some((d) => d.type === 'len' && d.text === '5'));
});

test('эскиз Ø80×40 не сжимает диаметр в иголку', () => {
  const fit = previewFit(40, 40, 360, false);
  assert.equal(fit.k * 40 / (fit.k * 80), 0.5);
  assert.ok(fit.k * 80 >= 220, 'высота Ø80, k=' + fit.k);
  assert.ok(fit.k * 40 >= 90, 'длина 40 мм, k=' + fit.k);
  const long = previewFit(130, 9.15, 360, false);
  assert.ok(Math.abs(long.k * 130 / (long.k * 18.3) - 130 / 18.3) < 1e-6);
  assert.ok(long.k * 130 >= 240, 'длинный вал занимает ширину');
});

test('черновая не трогает справочный Ø', () => {
  const p = exampleFromPhoto();
  const set = buildGostSet(p);
  const spec = { body: 'rough', hole: false, thread: false, groove: false, chamfer: false, fillet: false, dims: 'rough', noTol: true };
  const vp = stagePart(p, set.solved, spec);
  assert.equal(vp.steps[0].d, 18.3);
  const allow = analyzeTech(p).allow.rough;
  assert.equal(vp.steps[1].d, Math.round((10.5 + 2 * allow) * 10) / 10);
  assert.equal(vp.hole, null);
});
