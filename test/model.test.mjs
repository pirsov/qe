import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleFromPhoto, solve, fitTol, itMm, smartFmt, emptyPart, newStep, chamferFromDims, holeForStep, newGroove, grooveSpan, grooveChamferDraft, turnDown, resolveCut, sigmaFromInput, sigmaToInput, spanOf, optimalCut, workFlex, feedForRa, raUmFromFeed, raWill, putFillet, filletShoulderIndex, suggestBarDiameter, syncBackCenter } from '../src/model.js';
import { buildGcode, finishMoves, gcodeHazards } from '../src/gcode.js';
import { buildCutPlan, freshStock, runAll, planDurations, createPlayer, simLayout } from '../src/sim.js';

test('допуск IT и посадки h/H не путают вал с отверстием', () => {
  assert.equal(itMm(10.5, 7), 0.018);
  assert.equal(itMm(10, 7), 0.015);
  assert.equal(itMm(18, 7), 0.018);
  assert.equal(itMm(18.3, 7), 0.021);
  const h = fitTol(10.5, 'h7');
  assert.equal(h.es, 0);
  assert.equal(h.ei, -0.018);
  const H = fitTol(10.5, 'H7');
  assert.equal(H.es, 0.018);
  assert.equal(H.ei, 0);
});

test('пример с фото: остаток 45, поле 44,6…45, держать середины', () => {
  const solved = solve(exampleFromPhoto());
  const big = solved.steps[0];
  const small = solved.steps[1];
  assert.equal(big.lenSource, 'draw');
  assert.equal(big.len, 85);
  assert.equal(small.lenSource, 'rest');
  assert.equal(small.len, 45);
  assert.equal(small.lenLimits.min, 44.6);
  assert.equal(small.lenLimits.max, 45);
  assert.equal(small.lenLimits.mid, 44.8);
  assert.equal(big.lenLimits.mid, 85.1);
  assert.equal(solved.overall.hold, 129.9);
  assert.equal(small.stockSide, 3.9);
  assert.ok(small.passes >= 4);
  assert.equal(big.stockSide, 0);
  assert.equal(big.machined, false);
  assert.equal(solved.cycle.u, 0.08);
  assert.equal(smartFmt(small.lenLimits.mid), '44,8');
  const codes = solved.issues.map((i) => i.code);
  assert.ok(codes.includes('rest'));
  assert.ok(codes.includes('finish-u'));
  assert.ok(codes.includes('spindle'));
  assert.ok(!codes.includes('ld-long'));
  assert.ok(!codes.includes('center'));
  assert.ok(codes.includes('nose'));
  assert.ok(codes.includes('ref-d'));
  assert.ok(codes.includes('stock'));
  assert.ok(!codes.includes('reverse'));
  assert.ok(!codes.includes('sharp'));
  const rest = solved.issues.find((i) => i.code === 'rest');
  assert.match(rest.text, /44,8/);
  assert.match(rest.text, /На чертеже этой длины нет/);
});

test('автопруток: съём на сторону от Ø22, не от перепада ступеней 4 мм', () => {
  assert.equal(suggestBarDiameter(18.5, 0.6), 22);
  const p = emptyPart();
  p.settings.metal = 'st45';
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
  const auto = solve(p);
  assert.equal(auto.stockD, 22);
  assert.equal(auto.steps[0].stockSide, 1.75);
  assert.equal(auto.steps[1].stockSide, 5.75);
  assert.notEqual(auto.steps[1].stockSide, 4);
  assert.ok(auto.issues.some((i) => i.code === 'bar-auto'));
  assert.match(auto.issues.find((i) => i.code === 'stock' && /Ø10,5/.test(i.text)).text, /с Ø22/);
  p.settings.barD = 22;
  p.settings.barL = 152;
  const set = solve(p);
  assert.equal(set.stockD, 22);
  assert.equal(set.steps[1].stockSide, 5.75);
  assert.ok(set.issues.some((i) => i.code === 'bar-set'));
});

test('остаток не требуют вводить, пока нет общей длины', () => {
  const p = exampleFromPhoto();
  p.overall = null;
  const solved = solve(p);
  assert.equal(solved.steps[1].len, null);
  assert.ok(solved.issues.some((i) => i.code === 'rest-needs-overall'));
});

test('отрицательный остаток — ошибка, а не молчаливая длина', () => {
  const p = exampleFromPhoto();
  p.steps[0].len = 140;
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'rest-negative'));
});

test('два остатка нельзя', () => {
  const p = exampleFromPhoto();
  p.steps[0].lenMode = 'rest';
  p.steps[0].len = null;
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'rest-many' && i.level === 'error'));
});

test('все длины с чертежа дают общую суммой', () => {
  const p = emptyPart();
  const a = newStep(p);
  a.d = 20;
  a.lenMode = 'draw';
  a.len = 40;
  a.lenTol = { es: 0.1, ei: -0.1, dec: 1 };
  const b = newStep(p);
  b.d = 12;
  b.lenMode = 'draw';
  b.len = 25;
  b.lenDec = 0;
  p.steps = [a, b];
  const solved = solve(p);
  assert.equal(solved.overall.source, 'sum');
  assert.equal(solved.overall.len, 65);
  assert.equal(solved.overall.tol.es, 0.1);
  assert.equal(solved.overall.tol.ei, -0.1);
});

test('сумма не равна общей — просят отметить остаток', () => {
  const p = exampleFromPhoto();
  p.steps[1].lenMode = 'draw';
  p.steps[1].len = 50;
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'sum-mismatch'));
});

test('контур точит Ø10,5, галтель и выход на справочный Ø18,3', () => {
  const part = exampleFromPhoto();
  const solved = solve(part);
  const { moves, note } = finishMoves(part, solved);
  assert.equal(note || '', '');
  assert.ok(moves.length >= 3);
  const xs = moves.map((m) => m.x);
  assert.ok(xs.includes(10.5));
  assert.ok(xs.includes(18.3));
  const arc = moves.find((m) => m.t === 'arc');
  assert.ok(arc);
  assert.equal(arc.cw, true);
  assert.equal(arc.r, 0.3);
  assert.equal(arc.z, -44.8);
  assert.equal(arc.x, 11.1);
  const alongStock = moves.some((m) => m.x === 18.3 && m.z < -50);
  assert.equal(alongStock, false);
  const gcode = buildGcode(part).text;
  assert.match(gcode, /G71/);
  assert.match(gcode, /G70/);
  assert.match(gcode, /G96/);
  assert.match(gcode, /G02 X11\.100 Z-44\.800 R0\.300/);
  assert.match(gcode, /U1\.200/);
  assert.match(gcode, /U0\.500/);
  assert.match(gcode, /без G70/);
  assert.match(gcode, /фактически ~66/);
  assert.doesNotMatch(gcode, /Z-129\.900/);
  assert.match(gcode, /129\.900/);
});

test('задний центр садится на свободный торец и подрезка не идёт до оси', () => {
  const part = exampleFromPhoto();
  part.settings.backCenter = true;
  const solved = solve(part);
  const codes = solved.issues.map((i) => i.code);
  assert.ok(codes.includes('center'));
  assert.ok(codes.includes('ld-long'));
  assert.ok(!codes.includes('ld'));
  const g = buildGcode(part).text;
  assert.match(g, /задний центр/);
  assert.match(g, /не подрезаю/);
  assert.doesNotMatch(g, /G01 X4\.000/);
  assert.doesNotMatch(g, /X-0\.800/);
});

test('УП для станка: G90, без G28, подвод X потом Z, не в патрон', () => {
  const p = slenderShaft(true, 'st45', 600);
  const g = buildGcode(p).text;
  assert.match(g, /G90/);
  assert.match(g, /G99/);
  assert.doesNotMatch(g, /^G28 /m);
  assert.doesNotMatch(g, /G00 X[0-9.]+ Z/);
  assert.match(g, /Z-130\.000/);
  assert.doesNotMatch(g, /Z-13[1-9]/);
  assert.match(g, /патрон|кулач/);
  assert.match(g, /не подрезаю/);
  assert.match(g, /M00/);
  assert.match(g, /G00 X[0-9.]+\nT0101/);
  assert.match(g, /T0101\nG00 Z/);
  assert.match(g, /M05[\s\S]*M00/);
  assert.doesNotMatch(g, /G01 Z0\.000/);
  assert.match(g, /заднего центра не дохожу/);
  const hz = gcodeHazards(p);
  assert.ok(hz.some((i) => i.code === 'gc-lunette'));
  assert.ok(hz.some((i) => i.code === 'gc-center-od'));
});

test('G76 по учебнику: два чистовых, угол 60°, шаг в F', () => {
  const p = exampleFromPhoto();
  p.steps[1].thread = {
    id: 'M10x1.5',
    family: 'metric',
    form: 'iso60',
    angle: 60,
    d: 10,
    pitch: 1.5,
    tpi: null,
    nomKey: 'M10',
    chip: 'M10',
    label: 'M10',
    coarse: true,
    taper: 0,
    side: 'ext',
    hand: 'rh',
    len: null,
    from: 'right',
    offset: 0,
  };
  const g = buildGcode(p).text;
  assert.match(g, /G76 P021060/);
  assert.match(g, /F1\.500/);
  assert.doesNotMatch(g, /Z-46\.300/);
  assert.match(g, /T0303\nG00 Z/);
  assert.match(g, /M05\nG97 S/);
});

test('резьба не в уступ и не в патрон, отверстие не сквозь кулачки', () => {
  const p = slenderShaft(true, 'st45', 600);
  p.steps[3].thread = {
    id: 'M5x0.8',
    family: 'metric',
    form: 'iso60',
    angle: 60,
    d: 5,
    pitch: 0.8,
    tpi: null,
    nomKey: 'M5',
    chip: 'M5',
    label: 'M5',
    coarse: true,
    taper: 0,
    side: 'ext',
    hand: 'rh',
    len: null,
    from: 'right',
    offset: 0,
  };
  const g5 = buildGcode(p).text;
  assert.match(g5, /G76/);
  assert.doesNotMatch(g5, /Z-40\.800/);

  const p20 = slenderShaft(true, 'st45', 600);
  p20.steps[0].thread = {
    id: 'M20x2.5',
    family: 'metric',
    form: 'iso60',
    angle: 60,
    d: 20,
    pitch: 2.5,
    tpi: null,
    nomKey: 'M20',
    chip: 'M20',
    label: 'M20',
    coarse: true,
    taper: 0,
    side: 'ext',
    hand: 'rh',
    len: null,
    from: 'right',
    offset: 0,
  };
  const g20 = buildGcode(p20).text;
  assert.match(g20, /G76/);
  assert.doesNotMatch(g20, /Z-132/);
  assert.doesNotMatch(g20, /Z-13[1-9]/);

  const hole = slenderShaft(false, 'st45', 600);
  hole.hole = { d: 8, depth: 130, from: 'right', through: true };
  const gh = buildGcode(hole).text;
  assert.match(gh, /просверл/);
  assert.match(gh, /T0202\nG00 Z/);
  assert.doesNotMatch(gh, /G01 Z-13[1-9]/);
  assert.doesNotMatch(gh, /N400 G01 X7/);
  const hz = gcodeHazards(hole);
  assert.ok(hz.some((i) => i.code === 'gc-hole-drill'));

  const gr = slenderShaft(false, 'st45', 600);
  gr.steps[0].groove = { d: 16, width: 4, offset: 2, from: 'left' };
  const gg = buildGcode(gr).text;
  assert.match(gg, /G97 S/);
  assert.match(gg, /G75/);
  assert.match(gg, /T0404\nG00 Z/);
  assert.doesNotMatch(gg, /Z-13[1-9]/);
  assert.match(gg, /патрон|кулач/);
});

test('галтель пишется на уступ, даже если выбрана последняя ступень', () => {
  const p = emptyPart();
  p.steps.push(Object.assign(newStep(p), { d: 19, dDec: 0, lenMode: 'rest' }));
  p.steps.push(Object.assign(newStep(p), { d: 10, dDec: 0, len: 84, lenMode: 'draw' }));
  p.overall = { len: 130, lenDec: 0 };
  assert.equal(filletShoulderIndex(p, 1), 0);
  assert.equal(putFillet(p, 1, 0.8), 0);
  assert.equal(p.steps[0].fillet, 0.8);
  assert.equal(p.steps[1].fillet, null);
  putFillet(p, 0, null);
  assert.equal(p.steps[0].fillet, null);
});

test('катет фаски из угла и перепада диаметров', () => {
  const mid = chamferFromDims(10.5, 8.5, 45);
  assert.equal(mid.c, 1);
  assert.equal(mid.ang, 45);
  const big = chamferFromDims(18.3, 10.5, 45);
  assert.equal(big.c, 3.9);
  const end = chamferFromDims(8.5, null, 45);
  assert.equal(end.c, 0.6);
  const steep = chamferFromDims(10.5, 8.5, 30);
  assert.equal(steep.c, 1.7);
});

test('фаска на уступе выбранной ступени снимает острый угол и идёт в контур', () => {
  const part = exampleFromPhoto();
  part.steps[0].fillet = null;
  part.steps[0].chamfer = { c: 1, cDec: 0, ang: 45, angDec: 0 };
  const solved = solve(part);
  assert.ok(!solved.issues.some((i) => i.code === 'sharp'));
  const { moves, comments } = finishMoves(part, solved);
  assert.ok(comments.some((c) => /Фаска 1×45/.test(c)));
  assert.ok(moves.some((m) => m.t === 'line' && m.x === 12.5 && m.z === -44.8));
  const g = buildGcode(part).text;
  assert.match(g, /Фаска 1×45/);
  assert.doesNotMatch(g, /G02 X11\.100/);
});

test('отверстие от выбранной ступени берёт её торец и глубину', () => {
  const part = emptyPart();
  part.overall = { len: 130, lenDec: 0, tol: { es: 0, ei: -0.2, dec: 1 }, tech: true };
  part.steps.push(Object.assign(newStep(part), { d: 18.3, dDec: 1, lenMode: 'rest' }));
  part.steps.push(Object.assign(newStep(part), { d: 10.5, dDec: 1, len: 21, lenMode: 'draw' }));
  part.steps.push(Object.assign(newStep(part), { d: 8, dDec: 0, len: 14, lenMode: 'draw' }));
  part.steps.push(Object.assign(newStep(part), { d: 5.86, dDec: 2, len: 40, lenMode: 'draw' }));
  const solved = solve(part);
  const h = holeForStep(part, 3, solved);
  assert.equal(h.from, 'right');
  assert.equal(h.depth, 40);
  assert.equal(h.step, 3);
  const h0 = holeForStep(part, 0, solved);
  assert.equal(h0.from, 'left');
  assert.equal(h0.depth, 55);
});

test('стенка отверстия только по ступеням, которые оно проходит', () => {
  const part = emptyPart();
  part.overall = { len: 130, lenDec: 0, tol: null, tech: false };
  part.steps.push(Object.assign(newStep(part), { d: 18.3, dDec: 1, lenMode: 'rest' }));
  part.steps.push(Object.assign(newStep(part), { d: 10.5, dDec: 1, len: 21, lenMode: 'draw' }));
  part.steps.push(Object.assign(newStep(part), { d: 8, dDec: 0, len: 14, lenMode: 'draw' }));
  part.steps.push(Object.assign(newStep(part), { d: 5.86, dDec: 2, len: 40, lenMode: 'draw' }));
  const solved0 = solve(part);
  part.hole = holeForStep(part, 0, solved0);
  part.hole.d = 10;
  const solved = solve(part);
  assert.equal(part.hole.from, 'left');
  assert.equal(part.hole.depth, 55);
  assert.ok(!solved.issues.some((i) => i.code === 'hole-through-wall'));
});

test('проточить снимает длину со ступени, общую не увеличивает', () => {
  const part = emptyPart();
  part.overall = { len: 100, lenDec: 0, tol: null, tech: false };
  part.steps.push(Object.assign(newStep(part), { d: 20, dDec: 0, len: 100, lenMode: 'draw' }));
  const r = turnDown(part, 0, { d: 16, dDec: 0, len: 30, lenDec: 0, from: 'right' }, solve(part));
  assert.equal(r.index, 1);
  assert.equal(part.steps.length, 2);
  assert.equal(part.steps[0].d, 20);
  assert.equal(part.steps[0].len, 70);
  assert.equal(part.steps[1].d, 16);
  assert.equal(part.steps[1].len, 30);
  const solved = solve(part);
  assert.equal(solved.overall.len, 100);
  assert.ok(!solved.issues.some((i) => i.code === 'sum-mismatch' || i.code === 'rest-negative'));
});

test('проточить остаток не требует переписывать размеры с чертежа', () => {
  const part = emptyPart();
  part.overall = { len: 130, lenDec: 0, tol: { es: 0, ei: -0.2, dec: 1 }, tech: true };
  part.steps.push(Object.assign(newStep(part), { d: 18.3, dDec: 1, lenMode: 'rest' }));
  const r = turnDown(part, 0, { d: 10.5, dDec: 1, len: 45, lenDec: 0, from: 'right' }, solve(part));
  assert.equal(r.index, 1);
  assert.equal(part.steps[0].lenMode, 'rest');
  assert.equal(part.steps[1].d, 10.5);
  assert.equal(part.steps[1].len, 45);
  assert.equal(part.steps[1].lenComputed, true);
  const solved = solve(part);
  assert.equal(solved.steps[0].len, 85);
  assert.equal(solved.overall.len, 130);
});

test('проточить из остатка показывает неуказанную длину 21', () => {
  const part = emptyPart();
  part.overall = { len: 130, lenDec: 0, tol: { es: 0, ei: -0.2, dec: 1 }, tech: true };
  part.steps.push(Object.assign(newStep(part), { d: 18.3, dDec: 1, ref: true, lenMode: 'rest' }));
  part.steps.push(Object.assign(newStep(part), { d: 8, dDec: 0, len: 64, lenMode: 'draw', lenTol: { es: 0.2, ei: -0.2, dec: 1 } }));
  const r = turnDown(part, 0, { d: 10.5, dDec: 1, len: 21, lenDec: 0, from: 'right' }, solve(part));
  assert.equal(r.index, 1);
  assert.equal(part.steps.length, 3);
  assert.equal(part.steps[1].d, 10.5);
  assert.equal(part.steps[1].lenComputed, true);
  const solved = solve(part);
  assert.equal(solved.steps[0].len, 45);
  assert.equal(solved.steps[0].lenSource, 'rest');
  assert.equal(solved.steps[1].len, 21);
  assert.equal(solved.steps[2].len, 64);
});

test('проточить слева вставляет новую ступень слева', () => {
  const part = emptyPart();
  part.steps.push(Object.assign(newStep(part), { d: 20, dDec: 0, len: 100, lenMode: 'draw' }));
  const r = turnDown(part, 0, { d: 12, len: 25, from: 'left' }, solve(part));
  assert.equal(r.index, 0);
  assert.equal(part.steps[0].d, 12);
  assert.equal(part.steps[0].len, 25);
  assert.equal(part.steps[1].d, 20);
  assert.equal(part.steps[1].len, 75);
});

test('проточить переносит допуск Ø и длины на новую ступень', () => {
  const part = emptyPart();
  part.steps.push(Object.assign(newStep(part), { d: 20, dDec: 0, len: 100, lenMode: 'draw' }));
  const r = turnDown(
    part,
    0,
    {
      d: 16,
      dDec: 0,
      tol: { es: 0, ei: -0.05, dec: 2 },
      len: 30,
      lenDec: 0,
      lenTol: { es: 0.1, ei: -0.1, dec: 1 },
      from: 'right',
    },
    solve(part),
  );
  assert.equal(r.index, 1);
  assert.deepEqual(part.steps[1].tol, { es: 0, ei: -0.05, dec: 2 });
  assert.deepEqual(part.steps[1].lenTol, { es: 0.1, ei: -0.1, dec: 1 });
  assert.equal(part.steps[0].tol, null);
});

test('проточить в плюс по диаметру нельзя', () => {
  const part = emptyPart();
  part.steps.push(Object.assign(newStep(part), { d: 18.3, dDec: 1, len: 85, lenMode: 'draw' }));
  const r = turnDown(part, 0, { d: 20, len: 20, from: 'right' }, solve(part));
  assert.ok(r.error);
  assert.equal(part.steps.length, 1);
});

test('паз на ступени с фасками идёт в контур', () => {
  const part = exampleFromPhoto();
  part.steps[1].groove = newGroove(part.steps[1]);
  part.steps[1].groove.d = 8;
  part.steps[1].groove.width = 3;
  part.steps[1].groove.from = 'left';
  part.steps[1].groove.chamferLeft = grooveChamferDraft(part.steps[1], 45);
  part.steps[1].groove.chamferRight = grooveChamferDraft(part.steps[1], 45);
  const span = grooveSpan(45, part.steps[1].groove);
  assert.equal(span.w, 3);
  const solved = solve(part);
  assert.ok(!solved.issues.some((i) => i.code === 'groove-d'));
  const { moves, comments } = finishMoves(part, solved);
  assert.ok(comments.some((c) => /Паз Ø8/.test(c)));
  assert.ok(moves.some((m) => m.t === 'line' && m.x === 8));
});

test('обработка с заготовки снимает до контура, заготовку не увеличивает', () => {
  const part = exampleFromPhoto();
  const plan = buildCutPlan(part);
  assert.equal(plan.ok, true);
  assert.ok(plan.vc > 0 && plan.vc <= 150);
  assert.ok(plan.path.some((s) => s.label && /черновой/.test(s.label)));
  assert.ok(plan.path.some((s) => s.label && /чистовой/.test(s.label)));
  const stock = freshStock(plan);
  assert.equal(stock.od[0], plan.stockD);
  runAll(plan, stock);
  assert.ok(Math.abs(stock.od[0] - 10.5) < 0.35, 'free end ' + stock.od[0]);
  assert.ok(Math.abs(stock.od[stock.od.length - 1] - 18.3) < 0.35, 'chuck ' + stock.od[stock.od.length - 1]);
  assert.ok(stock.od[0] <= plan.stockD);
});

test('запуск УП: алюминий быстрее стали 45, титан медленнее', () => {
  function timed(metal, sigma) {
    const p = stubby45();
    p.settings.cutMode = 'auto';
    p.settings.metal = metal;
    p.settings.sigma = sigma;
    const plan = buildCutPlan(p);
    assert.equal(plan.ok, true);
    const sum = planDurations(plan).reduce((a, b) => a + b, 0);
    const player = createPlayer(plan);
    return { sum, vc: plan.vc, spin: player.spinRate };
  }
  const al = timed('al', 180);
  const st = timed('st45', 600);
  const ti = timed('ti', 900);
  assert.ok(al.vc > st.vc, 'Vc al ' + al.vc + ' vs 45 ' + st.vc);
  assert.ok(st.vc > ti.vc, 'Vc 45 ' + st.vc + ' vs ti ' + ti.vc);
  assert.ok(al.spin > st.spin, 'шпиндель al ' + al.spin + ' vs 45 ' + st.spin);
  assert.ok(st.spin > ti.spin, 'шпиндель 45 ' + st.spin + ' vs ti ' + ti.spin);
});

test('чистовой в запуске тише чернового, иначе гребешок', () => {
  const plan = buildCutPlan(stubby45());
  assert.equal(plan.ok, true);
  assert.equal(plan.feedFinish, 0.1);
  const durs = planDurations(plan);
  let phase = 'rough';
  let prev = { x: plan.stockD + 4, z: 2 };
  let roughDist = 0;
  let roughMs = 0;
  let finDist = 0;
  let finMs = 0;
  for (let i = 0; i < plan.path.length; i++) {
    const seg = plan.path[i];
    if (seg.label) {
      if (/чернов/.test(seg.label)) phase = 'rough';
      else if (/чист/.test(seg.label)) phase = 'finish';
    }
    if (seg.kind === 'rapid' || seg.kind === 'mark' || seg.x == null) {
      if (seg.x != null) prev = seg;
      continue;
    }
    const dist = Math.hypot((seg.x - prev.x) / 2, (seg.z - prev.z) || 0);
    if (phase === 'finish') {
      finDist += dist;
      finMs += durs[i];
    } else if (phase === 'rough') {
      roughDist += dist;
      roughMs += durs[i];
    }
    prev = seg;
  }
  assert.ok(finDist > 0 && roughDist > 0, 'dist fin ' + finDist + ' rough ' + roughDist);
  const finPace = finMs / finDist;
  const roughPace = roughMs / roughDist;
  assert.ok(finPace > roughPace * 2.2, 'чистовой ' + finPace + ' vs черновой ' + roughPace);
});

test('патрон на тонком конце — цикл не строится', () => {
  const part = exampleFromPhoto();
  part.settings.chuck = 'right';
  const solved = solve(part);
  assert.ok(solved.issues.some((i) => i.code === 'reverse'));
  const g = buildGcode(part);
  assert.match(g.note, /Патрон|патрон|сужается/);
  assert.doesNotMatch(g.text, /G71/);
});

test('кгс/мм² в цехе это ×10 к МПа', () => {
  assert.equal(sigmaFromInput(60, 'kgf'), 600);
  assert.equal(sigmaToInput(600, 'kgf'), 60);
  assert.equal(sigmaFromInput(600, 'mpa'), 600);
});

function stubby45() {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = 'st45';
  p.settings.sigma = 600;
  const s = newStep(p);
  s.d = 40;
  s.len = 25;
  s.lenMode = 'draw';
  p.steps.push(s);
  p.overall = { len: 25, lenDec: 0 };
  return p;
}

function slenderShaft(center, metal, sigma) {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = metal || 'st45';
  p.settings.sigma = sigma || 600;
  p.settings.backCenter = !!center;
  const a = newStep(p);
  a.d = 20;
  a.len = 50;
  a.lenMode = 'draw';
  const b = newStep(p);
  b.d = 13;
  b.len = 20;
  b.lenMode = 'draw';
  const c = newStep(p);
  c.d = 10;
  c.len = 20;
  c.lenMode = 'draw';
  const d = newStep(p);
  d.d = 8;
  d.len = 40;
  d.lenMode = 'draw';
  p.steps.push(a, b, c, d);
  p.overall = { len: 130, lenDec: 0 };
  return p;
}

test('авторежим для стали 45: Vc 150, t 1,2, подачи 0,18 / 0,10 под Ra 0,8', () => {
  const p = stubby45();
  const cut = resolveCut(p);
  assert.equal(cut.auto, true);
  assert.equal(cut.name, 'Сталь 45');
  assert.equal(cut.vc, 150);
  assert.equal(cut.doc, 1.2);
  assert.equal(cut.feedRough, 0.18);
  assert.equal(cut.feedFinish, 0.1);
  assert.equal(cut.raRow, 0.8);
  const g = buildGcode(p).text;
  assert.match(g, /Сталь 45/);
  assert.match(g, /G96 S150/);
  assert.match(g, /G71 U1\.200/);
  assert.match(g, /F0\.180/);
  assert.match(g, /G70 P100 Q200 F0\.100/);
  assert.match(g, /Получится Ra 0,8/);
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'cut' && /Авторежим/.test(i.text)));
});

test('чистовая подача от радиуса пластины: R0,4 → F0,10, R0,8 больше', () => {
  assert.equal(feedForRa(0.8, 0.4), 0.1);
  assert.ok(feedForRa(0.8, 0.8) > feedForRa(0.8, 0.4));
  assert.ok(raUmFromFeed(0.05, 0.4) <= 0.9);
  assert.ok(raUmFromFeed(0.12, 0.4) > 1);
  const fat = stubby45();
  fat.settings.noseR = 0.8;
  const cut = resolveCut(fat);
  assert.ok(cut.feedFinish > 0.1, 'R0,8 F ' + cut.feedFinish);
});

test('пишет какая шероховатость получится от F и R', () => {
  const p = stubby45();
  const cut = resolveCut(p);
  assert.equal(cut.ra, 0.8);
  assert.match(raWill(cut), /Получится Ra 0,8/);
  assert.match(raWill(cut), /F 0,1/);
  assert.match(buildGcode(p).text, /Получится Ra 0,8/);
  p.settings.cutMode = 'manual';
  p.settings.feedFinish = 0.16;
  const coarse = resolveCut(p);
  assert.ok(coarse.ra > 1, 'Ra ' + coarse.ra);
  assert.match(raWill(coarse), /Получится Ra/);
  assert.match(raWill(coarse), /грубо/);
  assert.match(buildGcode(p).text, /грубо для чистовой/);
});

test('вылет тонкой шейки снижает t и подачу, центр слабее отгибает', () => {
  const free = resolveCut(slenderShaft(false));
  const ctr = resolveCut(slenderShaft(true));
  const table = optimalCut(600, 1, 0.4);
  assert.ok(free.doc < table.doc, 'без центра t ' + free.doc);
  assert.ok(free.feedRough < table.feedRough, 'без центра F ' + free.feedRough);
  assert.ok(free.flex && free.flex.kinds.some((k) => k.id === 'bend'));
  assert.ok(ctr.flex.bend < free.flex.bend || ctr.doc > free.doc, 'центр ' + ctr.flex.bend + ' vs ' + free.flex.bend);
  assert.match(free.flex.notes, /отгиб|центр/i);
  const g = buildGcode(slenderShaft(true, '45x', 850)).text;
  assert.match(g, /отгиб|вылет|кручен/i);
});

test('алюминий на том же вылете гнётся сильнее стали', () => {
  const probe = { vc: 150, doc: 1.2, feedRough: 0.18, feedFinish: 0.08 };
  const st = workFlex(slenderShaft(true, 'st45', 600), probe, { freeze: true });
  const al = workFlex(slenderShaft(true, 'al', 180), probe, { freeze: true });
  assert.ok(al.compliance > st.compliance * 1.8, 'al ' + al.compliance + ' vs 45 ' + st.compliance);
});

test('запуск УП: масштаб как на эскизе, не раздувает Ø', () => {
  const lay = simLayout(360, 200, { length: 130, stockD: 20, backCenter: true, chuckRight: false });
  assert.equal(lay.scaleZ, lay.scaleR);
  assert.ok(lay.centerOn);
  assert.ok(Math.abs(lay.scaleR / lay.scaleZ - 1) < 1e-9);
});

test('нержавейка медленнее, алюминий быстрее, титан ещё тише', () => {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = '12x18';
  p.settings.sigma = 550;
  let c = resolveCut(p);
  assert.ok(c.vc <= 100, 'stainless vc ' + c.vc);
  assert.ok(c.doc < 1.2);
  p.settings.metal = 'al';
  p.settings.sigma = 180;
  c = resolveCut(p);
  assert.ok(c.vc >= 250, 'al vc ' + c.vc);
  p.settings.metal = 'ti';
  p.settings.sigma = 900;
  c = resolveCut(p);
  assert.ok(c.vc <= 60, 'ti vc ' + c.vc);
});

test('ручной режим пишет введённые Vc и t в УП', () => {
  const p = exampleFromPhoto();
  p.settings.cutMode = 'manual';
  p.settings.vc = 90;
  p.settings.doc = 0.8;
  p.settings.feedRough = 0.12;
  p.settings.feedFinish = 0.06;
  const cut = resolveCut(p);
  assert.equal(cut.auto, false);
  assert.equal(cut.vc, 90);
  assert.equal(cut.doc, 0.8);
  const g = buildGcode(p).text;
  assert.match(g, /вручную/);
  assert.match(g, /G96 S90/);
  assert.match(g, /G71 U0\.800/);
  assert.match(g, /F0\.120/);
  assert.match(g, /G70 P100 Q200 F0\.060/);
});

test('каталог резьб: метр, дюйм, труба, трапеция', async () => {
  const { threadById, suggestThread, threadGeom, parseThreadText, THREADS } = await import('../src/threads.js');
  assert.ok(THREADS.length > 200);
  const m10 = threadById('M10x1.5');
  assert.ok(m10);
  assert.equal(m10.pitch, 1.5);
  assert.equal(suggestThread(10).id, 'M10x1.5');
  assert.equal(suggestThread(10.5).id, 'M10x1.5');
  const half = suggestThread(12.7);
  assert.ok(half.family === 'unc' || half.d > 12.5);
  const geom = threadGeom(m10);
  assert.ok(Math.abs(geom.minor - 8.376) < 0.02, 'minor ' + geom.minor);
  assert.equal(parseThreadText('M10x1,5').id, 'M10x1.5');
  assert.equal(parseThreadText('M10×1-6g').id, 'M10x1');
  assert.equal(parseThreadText('М10x1-66').id, 'M10x1');
  assert.equal(parseThreadText('M6-6e').id, 'M6x1');
  assert.equal(parseThreadText('M2:1'), null);
  assert.equal(parseThreadText('М2:1'), null);
  assert.equal(parseThreadText('M2L'), null);
  assert.equal(parseThreadText('M1O×1-6g').id, 'M10x1');
  assert.equal(parseThreadText('Tr20x4').id, 'Tr20x4');
  assert.ok(threadById('G1/2') || THREADS.some((t) => t.family === 'g' && t.chip === 'G1/2'));
});

test('резьба M10 на ступени идёт в G76 с шагом 1,5', () => {
  const p = exampleFromPhoto();
  p.steps[1].thread = {
    id: 'M10x1.5',
    family: 'metric',
    form: 'iso60',
    angle: 60,
    d: 10,
    pitch: 1.5,
    tpi: null,
    nomKey: 'M10',
    chip: 'M10',
    label: 'M10',
    coarse: true,
    taper: 0,
    side: 'ext',
    hand: 'rh',
    len: null,
    from: 'right',
    offset: 0,
  };
  const g = buildGcode(p).text;
  assert.match(g, /G76/);
  assert.match(g, /F1\.500/);
  assert.match(g, /M10/);
  assert.match(g, /G92/);
  const solved = solve(p);
  assert.ok(solved.issues.some((i) => i.code === 'thread'));
});

test('замер двух из трёх ступеней: 21+64=85', () => {
  const p = emptyPart();
  const a = newStep(p);
  a.d = 18;
  a.lenMode = 'rest';
  const b = newStep(p);
  b.d = 10;
  b.len = 21;
  b.lenComputed = true;
  const c = newStep(p);
  c.d = 6;
  c.len = 64;
  c.lenTol = { es: 0.2, ei: -0.2, dec: 1 };
  p.steps.push(a, b, c);
  p.overall = { len: 130, lenDec: 0 };
  const solved = solve(p);
  assert.equal(solved.steps[0].len, 45);
  const two = spanOf(solved, 1, 2);
  assert.equal(two.len, 85);
  assert.equal(two.min, 84.8);
  assert.equal(two.max, 85.2);
  assert.equal(two.mid, 85);
  assert.deepEqual(two.idx, [1, 2]);
  assert.equal(spanOf(solved, 2, 1).len, 85);
  assert.equal(spanOf(solved, 0, 1).len, 66);
  assert.equal(spanOf(solved, 0, 2).len, 130);
  assert.equal(spanOf(solved, 1, 1).len, 21);
});

test('замер всего вала с фото — сумма двух ступеней 130', () => {
  const solved = solve(exampleFromPhoto());
  const all = spanOf(solved, 0, 1);
  assert.equal(all.len, 130);
  assert.equal(all.min, 129.6);
  assert.equal(all.max, 130.2);
});
