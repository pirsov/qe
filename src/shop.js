// Операционная карта для универсала Иж 1И611П: установы и переходы по порядку маршрута.
// Диаметр каждой ступени ведётся насквозь (ctx.cur): следующий проход начинается с того,
// что осталось после предыдущего, а не с прутка.

import { solve, smartFmt, resolveCut, shaftNeedsCenter, blankFitsSpindle, raUmFromFeed, raRow } from './model.js';
import { ensureTech, analyzeTech, resolveBar, fmtOpNo, STRAIGHT_RUNOUT } from './route.js';
import { threadLabel, threadGeom, threadSpan } from './threads.js';
import { izhPickMode, IZH_NAME, IZH_JAW_MM, IZH_SPINDLE_MM, IZH_BAR_MM } from './izh.js';
import { cardWhy, whyPasses } from './why.js';

const FINISH_T = 0.3;
const FINISH_T_NECK = 0.2;
const FINISH_S_SEMI = 0.1;
const SHOULDER_ALLOW = 0.5;
const STUB_MIN = 4;
const FACE_HANG = 6;
// Биение черновых поверхностей перед чистовой установкой, мм.
const REMOUNT_RUNOUT = 0.1;
const BACKLASH =
  ' Перед каждым рабочим ходом выбрать люфт винта подачей в рабочую сторону и поджать каретку. Направление подачи без компенсации люфта не менять.';
const CHIPS =
  ' Работать с СОЖ. Сливную стружку ломать отводом резца. Намотанную стружку снимать крючком при остановленном шпинделе.';
const WORN_JAWS =
  ' Изношенные кулачки держат 10–20 мм по длине: расточить кулачки под диаметр и зажимать по всей длине контакта.';

// ГОСТ 14034-74, форма А: d — диаметр сверла, D — конус на торце.
const CENTER_HOLES = [
  { name: 'А3,15', d: 3.15, D: 6.7 },
  { name: 'А2,5', d: 2.5, D: 5.3 },
  { name: 'А2', d: 2, D: 4.25 },
  { name: 'А1,6', d: 1.6, D: 3.35 },
  { name: 'А1', d: 1, D: 2.12 },
];

const OFF_ROLE = { stock: 'stock', heat: 'heat', bench: 'bench', grind: 'grind', drill: 'drill', mill: 'mill', inspect: 'inspect' };

export const SHOP_ROLES = [
  { id: 'all', name: 'Весь маршрут' },
  { id: 'turner', name: 'Токарь' },
  { id: 'stock', name: 'Заготовитель' },
  { id: 'heat', name: 'Термист' },
  { id: 'bench', name: 'Слесарь' },
  { id: 'grind', name: 'Шлифовщик' },
  { id: 'drill', name: 'Сверловщик' },
  { id: 'mill', name: 'Фрезеровщик' },
  { id: 'inspect', name: 'Контролёр' },
];

function dia(d) {
  return 'Ø' + smartFmt(d);
}

function r2(x) {
  return Math.round(x * 100) / 100;
}

function holeIsLatheAxial(h) {
  return !!(h && h.d > 0 && !(h.n > 1) && !(h.offset > 0));
}

function shopTurnOrder(part) {
  const steps = part.steps || [];
  const dOf = (i) => (steps[i] && steps[i].d > 0 ? steps[i].d : 0);
  return steps.map((s, i) => i).sort((a, b) => dOf(b) - dOf(a) || a - b);
}

// Свободный торец при обработке: большой Ø всегда ставится к патрону.
function freeEndIsRight(part) {
  const steps = part.steps;
  const right = !(part.settings && part.settings.chuck === 'right');
  const dL = steps[0].d || 0;
  const dR = steps[steps.length - 1].d || 0;
  if (right && dR > dL + 0.05) return false;
  if (!right && dL > dR + 0.05) return true;
  return right;
}

function wantsCenter(part) {
  if (part && part.settings && part.settings.backCenterLock) return !!part.settings.backCenter;
  // Пруток, который проходит в шпиндель, в центрах не точат: его пропускают в патрон.
  if (blankFitsSpindle(part)) return false;
  return !!(part && part.settings && part.settings.backCenter) || shaftNeedsCenter(part);
}

function usesSpindle(part) {
  return blankFitsSpindle(part) && !wantsCenter(part);
}

const MIN_CLAMP_D = 12;

function smallEndDiameter(ctx) {
  const i = ctx.free ? ctx.steps.length - 1 : 0;
  return (ctx.steps[i] && ctx.steps[i].d) || 0;
}

function canClampSmall(ctx) {
  return ctx.spindle && smallEndDiameter(ctx) + 1e-9 >= MIN_CLAMP_D;
}

function neckNeedsCenter(ctx) {
  const i = ctx.free ? ctx.steps.length - 1 : 0;
  const d = smallEndDiameter(ctx);
  const len = ctx.len(i) || 0;
  return d > 0 && len / d > 4;
}

function shopBar(part, analysis) {
  const geom = analysis.geom || {};
  const raw = resolveBar(part, geom, analysis.allow);
  const partL = geom.L || 0;
  const issues = (raw.issues || []).slice();
  let len = raw.len || 0;
  const extra = wantsCenter(part) ? 12 : usesSpindle(part) ? 4 : 6;
  if (partL > 0 && len > partL + extra + 4) {
    len = Math.ceil(partL + extra);
    issues.push('Пруток длиннее нужного: до установки отрезать заготовку длиной ' + smartFmt(len) + ' мм.');
  }
  const excess = partL > 0 && len > partL ? len - partL : 0;
  const faceT = excess > STUB_MIN + 1 ? 1 : 0.5;
  const centerFace = wantsCenter(part) ? centerClearMm(part) : 0;
  const stub = r2(Math.max(0, excess - faceT - centerFace));
  const budget = r2(faceT + stub + centerFace + partL);
  return {
    d: raw.d || geom.Dmax || 0,
    len,
    partL,
    faceT,
    centerFace,
    stub,
    budget,
    issues,
  };
}

function barBudgetText(bar) {
  if (!(bar && bar.len > 0 && bar.partL > 0)) return '';
  const bits = [
    'подрезка первого торца ' + smartFmt(bar.faceT),
    'зажим в кулачках ' + smartFmt(bar.stub),
  ];
  if (bar.centerFace > 0.05) bits.push('бурт у центра ' + smartFmt(bar.centerFace));
  bits.push('деталь ' + smartFmt(bar.partL));
  return (
    'Баланс длины: пруток ' +
    smartFmt(bar.len) +
    ' мм = ' +
    bits.join(' + ') +
    ' = ' +
    smartFmt(bar.budget) +
    ' мм. Зажим ' +
    smartFmt(bar.stub) +
    ' мм — тот же технологический припуск, который потом снимают с этого торца, отдельным расходом он не является.'
  );
}

function collarLeft(ctx) {
  if (!ctx || ctx.collarFaced) return 0;
  return ctx.bar && ctx.bar.centerFace > 0.2 ? ctx.bar.centerFace : 0;
}

function fromReadyFace(ctx, z) {
  return r2(z + collarLeft(ctx));
}

function setupFreeNow(ctx) {
  if (ctx && ctx.spindle && ctx.turnSide === 'chuck') return !ctx.free;
  return !!(ctx && ctx.free);
}

function faceDatumNote(ctx) {
  const c = collarLeft(ctx);
  if (!(c > 0)) return ctx && ctx.spindle ? 'от свободного торца' : 'от торца у задней бабки';
  return 'от торца бурта у центра';
}

function jawGripNote(grip) {
  if (!(grip > IZH_JAW_MM)) return WORN_JAWS;
  return (
    WORN_JAWS +
    ' Стандартные кулачки 1И611П держат не более ' +
    smartFmt(IZH_JAW_MM) +
    ' мм: для зажима ' +
    smartFmt(grip) +
    ' мм нужны длинные мягкие кулачки или разрезная втулка.'
  );
}

function shopRaNote(cut, lastS) {
  const nose = (cut && cut.noseR) || 0.4;
  const theo = raUmFromFeed(lastS, nose);
  if (!(theo > 0)) return '';
  const shop = raRow(Math.min(6.3, Math.max(theo * 2, 1.6)));
  return (
    'Расчётный гребешок Ra ' +
    smartFmt(theo) +
    ' при S ' +
    smartFmt(lastS) +
    ' и R' +
    smartFmt(nose) +
    '. На изношенном 1И611П с люфтами ожидаемая чистота Ra ' +
    smartFmt(shop) +
    '. Ra 0,5 получается только при расточенных кулачках, притёртом центре и малом вылете.'
  );
}

function machinedClampTool() {
  return 'кулачки мягкие, расточенные по месту, или втулка разрезная с медной прокладкой';
}

function machinedClampText(d, grip) {
  return (
    'Закрепить за обработанную поверхность ' +
    dia(d) +
    (grip > 0 ? ' на длине ' + smartFmt(grip) + ' мм' : '') +
    ' в мягких кулачках, расточенных по месту, или в разрезной втулке с медной прокладкой. Сырые кулачки запрещены: насечка мнёт обработанную поверхность.' +
    jawGripNote(grip)
  );
}

function restStep(ctx) {
  const steps = (ctx.solved && ctx.solved.steps) || [];
  const i = steps.findIndex((s) => s && s.lenSource === 'rest');
  if (i < 0) return null;
  return { i, len: steps[i].len, draw: ctx.steps[i] };
}

function drawnSteps(ctx) {
  return ((ctx.solved && ctx.solved.steps) || [])
    .map((s, i) => ({ i, len: s.len, src: s.lenSource, d: ctx.steps[i] && ctx.steps[i].d }))
    .filter((s) => s.src === 'draw' && s.len > 0);
}

export function centerClearMm(part) {
  const steps = (part && part.steps) || [];
  if (!steps.length) return 4.6;
  const freeLeft = part.settings && part.settings.freeEnd === 'left';
  const s = freeLeft ? steps[0] : steps[steps.length - 1];
  const core = s && s.d > 0 ? s.d : 10;
  const hole = CENTER_HOLES.find((c) => core - c.D >= 1.4) || CENTER_HOLES[CENTER_HOLES.length - 1];
  const cone = (hole.D - hole.d) / (2 * Math.tan(Math.PI / 6));
  return Math.round(Math.max(4, cone + 1.5) * 10) / 10;
}

function centerHoleFor(ctx, second) {
  const i = ctx.free !== !!second ? ctx.steps.length - 1 : 0;
  const s = ctx.steps[i];
  let core = s && s.d > 0 ? s.d : ctx.bar.d;
  if (s && s.thread && s.thread.d > 0) core = threadGeom(s.thread).minor;
  return { core, hole: CENTER_HOLES.find((c) => core - c.D >= 1.4) || CENTER_HOLES[CENTER_HOLES.length - 1] };
}

function toolGrade(metal) {
  const g = metal && metal.group;
  return g === 'stainless' || g === 'ti' || g === 'cast' || g === 'al' || g === 'cu' ? 'ВК8' : 'Т15К6';
}

function toolGradeRough(metal) {
  const g = metal && metal.group;
  return g === 'stainless' || g === 'ti' || g === 'cast' || g === 'al' || g === 'cu' ? 'ВК8' : 'Т5К10';
}

// Жёсткость считается по диаметрам текущей стадии: на черновой вал ещё толще чертёжного.
function shaftRatio(ctx, allow) {
  let sum = 0;
  let L = 0;
  ctx.steps.forEach((s, i) => {
    const l = ctx.len(i);
    if (l > 0 && s.d > 0) {
      sum += l * Math.min(ctx.bar.d || Infinity, s.d + 2 * allow);
      L += l;
    }
  });
  return L > 0 ? (L * L) / sum : 0;
}

function needLunet(ctx, allow) {
  if (!allow && ctx.cut.flex && ctx.cut.flex.center && ctx.cut.flex.chatter) return true;
  return shaftRatio(ctx, allow) >= 12;
}

export function shopPassPlan(fromD, toD, t, last) {
  const cuts = [];
  if (!(fromD > 0) || !(toD > 0) || fromD <= toD + 0.02 || !(t > 0)) return cuts;
  const run = (a, b) => {
    const total = (a - b) / 2;
    if (total <= 0.005) return;
    const n = Math.max(1, Math.ceil(total / t - 0.02));
    const step = Math.max(0.05, Math.ceil((total / n) * 20 - 1e-6) / 20);
    let d = r2(a);
    while (d > b + 0.005) {
      const next = r2(Math.max(b, d - 2 * step));
      cuts.push({ from: d, to: next, t: r2((d - next) / 2) });
      d = next;
    }
  };
  const mid = last > 0 ? r2(toD + 2 * last) : 0;
  if (mid > 0 && fromD > mid + 0.02) {
    run(fromD, mid);
    cuts.push({ from: mid, to: r2(toD), t: r2(last) });
  } else run(fromD, toD);
  return cuts;
}

function addCard(ctx, row) {
  ctx.cards.push({
    id: 'c' + (ctx.cards.length + 1),
    role: 'turner',
    kind: 'turn',
    phase: 'finish',
    op: ctx.op.no,
    opTitle: ctx.op.title,
    opIndex: ctx.op.i,
    title: '',
    size: '',
    line: '',
    tool: '',
    check: '',
    note: '',
    warn: '',
    next: '',
    stepIndex: -1,
    n: 0,
    s: 0,
    t: 0,
    axis: '',
    pitch: 0,
    maxed: false,
    manual: false,
    passes: 0,
    cuts: [],
    cutMin: 0,
    aux: 0,
    min: 0,
    x: {},
    ...row,
  });
}

function modeOf(ctx, d, kind, pitch) {
  const m = izhPickMode(pitch ? { ...ctx.cut, pitch } : ctx.cut, d, kind);
  return { n: m.n, s: m.s, t: m.t, axis: m.axis, pitch: m.pitch, maxed: m.maxed, vcAim: m.vcAim };
}

function passMin(len, n, s) {
  return n > 0 && s > 0 && len > 0 ? len / (n * s) : 0;
}

// Второй торец центруют только под шлифование в центрах.
function centerCard(ctx, second) {
  const { core, hole: c } = centerHoleFor(ctx, second);
  const cm = modeOf(ctx, c.d, 'center');
  addCard(ctx, {
    kind: 'center',
    phase: 'center',
    title: second ? 'Центровать второй торец' : 'Центровать торец',
    size: c.name,
    line:
      'Сверлить центровое отверстие ' +
      c.name +
      ' ГОСТ 14034-74: сверло ' +
      dia(c.d) +
      ', конус 60° до ' +
      dia(c.D) +
      ' на торце.',
    tool: 'сверло центровочное ' + c.name + ' в пиноли задней бабки',
    check: 'диаметр конуса, штангенциркуль ШЦ-I',
    note:
      'Пиноль подавать вручную, с СОЖ. Вылет короткий: длинный вылет на изношенном патроне уводит торец и разбивает конус.' +
      (second ? ' Если чертёж не допускает центрового отверстия на этом торце, согласовать с технологом.' : ''),
    x: { hole: c, core, second, thread: !second && core < ctx.steps[ctx.free ? ctx.steps.length - 1 : 0].d - 0.01 },
    ...cm,
    manual: true,
    cutMin: passMin(c.D, cm.n, cm.s),
    aux: 0.5,
  });
}

function maxStepD(ctx) {
  return Math.max(0, ...ctx.steps.map((s) => s.d || 0));
}

function freeSideStep(ctx, i) {
  const max = maxStepD(ctx);
  if (!(max > 0)) return true;
  const same = ctx.steps.every((s) => !(s.d > 0) || Math.abs((s.d || 0) - max) < 0.05);
  if (same) return true;
  const n = ctx.steps.length;
  const seq = [];
  if (ctx.free) for (let k = n - 1; k >= 0; k--) seq.push(k);
  else for (let k = 0; k < n; k++) seq.push(k);
  for (const k of seq) {
    if ((ctx.steps[k].d || 0) >= max - 0.05) return false;
    if (k === i) return true;
  }
  return false;
}

function sideLen(ctx, freeSide) {
  let len = 0;
  for (let i = 0; i < ctx.steps.length; i++) {
    if (freeSideStep(ctx, i) === freeSide) len += ctx.len(i) || 0;
  }
  return r2(len);
}

function smallGrip(ctx) {
  const max = maxStepD(ctx);
  const n = ctx.steps.length;
  const seq = [];
  if (ctx.free) for (let k = n - 1; k >= 0; k--) seq.push(k);
  else for (let k = 0; k < n; k++) seq.push(k);
  for (const i of seq) {
    const d = ctx.cur[i] > 0 ? ctx.cur[i] : ctx.steps[i].d || 0;
    const len = ctx.len(i) || 0;
    if (d > 0 && d < max - 0.05 && len >= 10) {
      return { i, d, len, grip: r2(Math.min(IZH_JAW_MM, Math.max(8, len - 2))) };
    }
    if (d >= max - 0.05) break;
  }
  const i = ctx.free ? n - 1 : 0;
  const d = ctx.cur[i] > 0 ? ctx.cur[i] : ctx.steps[i].d || ctx.bar.d;
  const len = ctx.len(i) || ctx.bar.partL || 0;
  return { i, d, len, grip: r2(Math.min(IZH_JAW_MM, Math.max(8, len > 4 ? len - 2 : len))) };
}

function mountFirst(ctx) {
  const { bar, metal } = ctx;
  const hang = bar.len > FACE_HANG + 8 ? FACE_HANG : Math.max(4, r2(bar.len * 0.2));
  const grip = Math.min(IZH_JAW_MM, Math.max(8, r2(bar.len - hang)));
  const big = dia(Math.max(...ctx.steps.map((s) => s.d || 0)));
  const spindle = !!ctx.spindle;
  addCard(ctx, {
    kind: 'clamp',
    phase: 'setup',
    title: 'Установить заготовку в патрон',
    size: dia(bar.d) + (bar.len > 0 ? ' × ' + smartFmt(bar.len) : ''),
    line:
      'Закрепить пруток в трёхкулачковом самоцентрирующем патроне на длине ' +
      smartFmt(grip) +
      ' мм. Торец зажать вплотную к кулачкам, вылет для подрезки ' +
      smartFmt(hang) +
      ' мм: резцу хватает места пройти торец, а длинный вылет на изношенном патроне даёт бочку.' +
      WORN_JAWS +
      (spindle
        ? ' Пруток ' +
          dia(bar.d) +
          ' проходит в отверстие шпинделя ' +
          smartFmt(IZH_SPINDLE_MM) +
          ' мм: остаток пропустить внутрь патрона.'
        : ' Пруток толще ' +
          smartFmt(IZH_BAR_MM) +
          ' мм в отверстие шпинделя ' +
          smartFmt(IZH_SPINDLE_MM) +
          ' мм не проходит. Если задний центр поставить нельзя, вал поддержать люнетом.'),
    x: { grip, hang, spindle },
    tool: 'патрон трёхкулачковый, ключ',
    check: 'радиальное биение у торца не более 0,3 мм, биение торца не более 0,1 мм, индикатор ИЧ-10',
    warn: bar.issues.join(' '),
    aux: 1,
  });
  const fm = modeOf(ctx, bar.d, 'faceRough');
  addCard(ctx, {
    kind: 'face',
    phase: 'center',
    title: 'Подрезать торец',
    size: dia(bar.d),
    line:
      'Подрезать торец, снять ' +
      smartFmt(bar.faceT) +
      ' мм по корке. Торец — база для всех линейных размеров. ' +
      barBudgetText(bar) +
      BACKLASH +
      CHIPS,
    tool: 'резец подрезной отогнутый, ' + toolGradeRough(metal),
    check: 'торец без следов отрезки и бобышки в центре',
    ...fm,
    t: bar.faceT,
    passes: 1,
    cutMin: passMin(bar.d / 2 + 2, fm.n, fm.s),
    aux: 0.25,
  });
  if (!spindle) centerCard(ctx, false);
  const h = ctx.part.hole;
  if (holeIsLatheAxial(h)) {
    const depth = h.through ? bar.partL + bar.stub : h.depth > 0 ? h.depth : 0;
    const dm = modeOf(ctx, h.d, 'drill');
    addCard(ctx, {
      kind: 'drill',
      phase: 'center',
      title: 'Сверлить осевое отверстие',
      size: dia(h.d),
      line:
        'Сверлить отверстие ' +
        dia(h.d) +
        (h.through ? ' напроход' : depth > 0 ? ' на глубину ' + smartFmt(depth) + ' мм' : '') +
        (spindle ? '.' : '. На входе снять фаску 60° под вращающийся центр.'),
      tool: 'сверло спиральное ' + dia(h.d) + ', Р6М5',
      check: 'диаметр и глубина, штангенциркуль ШЦ-I',
      note: 'Пиноль подавать вручную. Через каждые 1–2 диаметра выводить сверло для удаления стружки.',
      x: { d: h.d },
      ...dm,
      manual: true,
      cutMin: passMin(depth || 20, dm.n, dm.s),
      aux: 0.8,
    });
  }
  if (spindle && ctx.clampSmall) {
    const out = r2(Math.max(hang, sideLen(ctx, true) + Math.max(1, bar.faceT)));
    addCard(ctx, {
      kind: 'pull',
      phase: 'setup',
      title: 'Выдвинуть заготовку из шпинделя',
      size: 'вылет ' + smartFmt(out) + ' мм',
      line:
        'Ослабить патрон и выдвинуть заготовку на ' +
        smartFmt(out) +
        ' мм. Остаток оставить в отверстии шпинделя. Закрепить пруток ' +
        dia(bar.d) +
        '. Задний центр не ставить: пруток проходит в патрон, вылет держит зажим.',
      tool: 'патрон трёхкулачковый, ключ',
      check: 'вылет ' + smartFmt(out) + ' мм, биение у торца не более 0,1 мм',
      x: { spindle: true, out, hang },
      aux: 0.6,
    });
    return;
  }
  if (spindle) {
    centerCard(ctx, false);
    const out = r2(Math.max(hang, (ctx.bar.partL || 0) + 1));
    const hold = neckNeedsCenter(ctx);
    addCard(ctx, {
      kind: 'pull',
      phase: 'setup',
      title: hold ? 'Выдвинуть заготовку и поджать центром' : 'Выдвинуть заготовку из шпинделя',
      size: 'вылет ' + smartFmt(out) + ' мм',
      line:
        'Ослабить патрон и выдвинуть заготовку на ' +
        smartFmt(out) +
        ' мм. Остаток оставить в отверстии шпинделя. Зажать пруток ' +
        dia(bar.d) +
        '. Малый диаметр ' +
        dia(smallEndDiameter(ctx)) +
        ' меньше ' +
        smartFmt(MIN_CLAMP_D) +
        ' мм: за него деталь не зажимать.' +
        (hold ? ' Поджать вращающимся центром: тонкая ступень длинная, без опоры её отожмёт.' : ''),
      tool: hold ? 'центр вращающийся, задняя бабка' : 'патрон трёхкулачковый, ключ',
      check: 'вылет ' + smartFmt(out) + ' мм, биение у торца не более 0,1 мм',
      x: { spindle: true, out, hang, center: hold },
      aux: 0.8,
    });
    return;
  }
  addCard(ctx, {
    kind: 'pull',
    phase: 'center',
    title: 'Выдвинуть заготовку и поджать центром',
    size: 'в кулачках ' + smartFmt(bar.stub) + ' мм',
    line:
      'Ослабить патрон, выдвинуть заготовку на ' +
      smartFmt(r2(bar.partL + (bar.centerFace || 0))) +
      ' мм: длина детали ' +
      smartFmt(bar.partL) +
      ' мм' +
      (bar.centerFace > 0.05 ? ' и бурт у центра ' + smartFmt(bar.centerFace) + ' мм' : '') +
      '. Закрепить за технологический припуск ' +
      smartFmt(bar.stub) +
      ' мм, поджать вращающимся центром, застопорить пиноль. К патрону обращена сторона ' +
      big +
      '. ' +
      barBudgetText(bar),
    tool: 'центр вращающийся, задняя бабка',
    check: 'центр без осевого зазора, биение не более 0,1 мм',
    note:
      'Без поджима центром не точить: длина зажима мала, возможен вырыв заготовки из патрона. На изношенной бабке проверить посадку пиноли: люфт конуса даёт конусность ступеней.',
    warn:
      bar.stub < STUB_MIN
        ? 'Технологический припуск ' + smartFmt(bar.stub) + ' мм недостаточен для зажима, нужно не менее ' + STUB_MIN + ' мм.'
        : '',
    aux: 1,
  });
  alignTailstock(ctx);
}

function boreJaws(ctx, d) {
  addCard(ctx, {
    kind: 'jaws',
    phase: 'setup',
    title: 'Расточить сырые кулачки',
    line:
      'Расточить сырые кулачки под ' +
      dia(d) +
      ' с отклонением не более 0,02 мм. Без расточки биение 0,03 мм на сырых кулачках не выдержать.',
    tool: 'резец расточной, индикатор ИЧ-10 на стойке',
    check: 'биение расточки кулачков не более 0,02 мм',
    aux: 8,
  });
}

function mountAgain(ctx, after, finished) {
  if (ctx.spindle && !ctx.clampSmall) {
    const big = Math.max(...ctx.cur);
    addCard(ctx, {
      kind: 'remount',
      phase: 'setup',
      title: 'Установить деталь после оп. ' + after,
      size: 'база ' + dia(big),
      line:
        machinedClampText(big, 0) +
        ' Малый диаметр ' +
        dia(smallEndDiameter(ctx)) +
        ' за кулачки не зажимать.' +
        (neckNeedsCenter(ctx) ? ' Поджать вращающимся центром.' : ''),
      tool: machinedClampTool() + (neckNeedsCenter(ctx) ? ', центр вращающийся' : ''),
      check: 'радиальное биение у торца не более 0,05 мм, индикатор ИЧ-10',
      x: { spindle: true, thick: true, finished, center: neckNeedsCenter(ctx), out: r2((ctx.bar.partL || 0) + 1) },
      aux: 1.2,
    });
    return;
  }
  if (ctx.spindle) {
    const g = smallGrip(ctx);
    ctx.turnSide = 'chuck';
    addCard(ctx, {
      kind: 'remount',
      phase: 'setup',
      title: 'Установить деталь после оп. ' + after,
      size: 'зажим ' + dia(g.d),
      line:
        'Пропустить малый диаметр ' +
        dia(g.d) +
        ' в отверстие шпинделя ' +
        smartFmt(IZH_SPINDLE_MM) +
        ' мм и зажать его на длине ' +
        smartFmt(g.grip) +
        ' мм. ' +
        machinedClampText(g.d, g.grip) +
        ' Уступ оставить снаружи кулачков. Задний центр не ставить.',
      tool: machinedClampTool(),
      check: 'радиальное биение у торца не более 0,05 мм, индикатор ИЧ-10',
      x: { spindle: true, finished, gripD: g.d, out: sideLen(ctx, false) },
      aux: 1.2,
    });
    return;
  }
  const big = Math.max(...ctx.steps.map((s) => s.d || 0));
  const roughD = Math.max(...ctx.cur);
  if (finished && ctx.analysis.geom && ctx.analysis.geom.tight) boreJaws(ctx, big);
  const runout = finished ? (ctx.analysis.geom && ctx.analysis.geom.tight ? 0.03 : 0.05) : REMOUNT_RUNOUT;
  addCard(ctx, {
    kind: 'remount',
    phase: 'setup',
    title: 'Установить деталь после оп. ' + after,
    size: finished ? 'база ' + dia(big) : 'патрон — центр',
    line: finished
      ? machinedClampText(big, 0) + ' Поджать вращающимся центром.'
      : ctx.stubCut
        ? 'Зачистить и притереть конус центрового отверстия абразивным конусом или шабером; при забоине пройти центровочным сверлом того же номера без углубления. ' +
          machinedClampText(roughD, 0) +
          ' Поджать вращающимся центром, застопорить пиноль. Биение вращающегося центра на изношенном станке 0,03–0,08 мм: его входят в допуск установки.'
        : 'Зачистить конус центрового отверстия абразивным конусом или шабером. Закрепить за технологический припуск ' +
          smartFmt(ctx.bar.stub) +
          ' мм, поджать вращающимся центром, застопорить пиноль.',
    tool:
      finished || ctx.stubCut
        ? machinedClampTool() + ', центр вращающийся, конус абразивный или шабер, сверло центровочное'
        : 'центр вращающийся, конус абразивный или шабер',
    check:
      (finished ? 'радиальное биение готовой поверхности ' : 'радиальное биение черновых поверхностей ') +
      dia(finished ? big : roughD) +
      ' не более ' +
      smartFmt(runout) +
      ' мм, индикатор ИЧ-10 на стойке',
    note: finished
      ? ''
      : 'Припуск на сторону ' +
        smartFmt(ctx.analysis.allow.rough) +
        ' мм. Биение больше ' +
        smartFmt(runout) +
        ' мм съедает запас с одной стороны: вернуть деталь на правку.',
    x: { finished, runout },
    aux: 1.5,
  });
  if (!finished) {
    ctx.tailAligned = false;
    alignTailstock(ctx);
  }
}

function alignTailstock(ctx) {
  if (ctx.tailAligned) return;
  ctx.tailAligned = true;
  addCard(ctx, {
    kind: 'align',
    phase: 'setup',
    title: 'Проверить соосность задней бабки',
    line:
      'Проверить соосность задней бабки индикатором по эталонной оправке в центрах или по двум пояскам. Смещение оси даёт конус на ступенях. Пиноль застопорить после проверки.',
    tool: 'оправка эталонная, индикатор ИЧ-10 на стойке',
    check: 'несоосность не более 0,02 мм на длине 100 мм',
    note: 'На изношенной бабке люфт пиноли и перекос оси дают конусность 0,05–0,15 мм на длине 120 мм.',
    aux: 1.5,
  });
}

function lunetCard(ctx, allow, force) {
  if (ctx.lunetOn || (!force && !needLunet(ctx, allow))) return;
  const roughOnly = !allow && ctx.roughAllow > 0 && !needLunet(ctx, ctx.roughAllow);
  ctx.lunetOn = true;
  addCard(ctx, {
    kind: 'lunet',
    phase: 'setup',
    title: 'Установить подвижный люнет',
    line:
      'Закрепить люнет на каретке суппорта. Проточить участок 15…20 мм от торца, подвести кулачки к проточенной поверхности сразу за резцом без натяга, смазать.',
    tool: 'люнет подвижный',
    check: 'вал проворачивается от руки, следов нагрева под кулачками нет',
    note: 'При переходе на следующий диаметр кулачки настроить заново.',
    x: { ld: shaftRatio(ctx, allow), roughLd: roughOnly ? shaftRatio(ctx, ctx.roughAllow) : 0 },
    aux: 1.2,
  });
}

function turnCards(ctx, finish, allow) {
  const { steps, solved, cur, part, metal } = ctx;
  const dBig = Math.max(...steps.map((s) => s.d || 0));
  const grinding = finish ? ctx.grind : 0;
  if (!finish) ctx.roughAllow = allow;
  let warn = '';
  for (const i of shopTurnOrder(part)) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!(s.d > 0) || !st) continue;
    if (ctx.spindle && ctx.clampSmall && freeSideStep(ctx, i) !== (ctx.turnSide !== 'chuck')) continue;
    const isRef = !st.machined;
    const hold = st.dHold != null ? st.dHold : s.d;
    if (isRef && !(cur[i] > s.d + 0.1)) continue;
    const toGrind = grinding > 0 && isGround(ctx, i);
    const target = finish ? r2(hold + (toGrind ? 2 * grinding : 0)) : Math.round((hold + 2 * allow) * 10) / 10;
    if (cur[i] <= target + 0.02) {
      if (!finish && cur[i] > hold) {
        warn =
          'Поверхность ' +
          dia(s.d) +
          ' на черновой не обрабатывать: припуск прутка ' +
          smartFmt(r2((cur[i] - hold) / 2)) +
          ' мм на сторону, под чистовую требуется ' +
          smartFmt(allow) +
          ' мм.';
      }
      continue;
    }
    // Соседняя ступень проходится заодно, только если она меньше и ещё не обточена отдельно.
    const at = cur[i];
    const joins = (k) => steps[k].d <= s.d + 0.01 && Math.abs(cur[k] - at) < 0.02;
    let a = i;
    let b = i;
    while (a > 0 && joins(a - 1)) a--;
    while (b < steps.length - 1 && joins(b + 1)) b++;
    let from = 0;
    let len = 0;
    let known = true;
    for (let k = a; k <= b; k++) {
      from = Math.max(from, cur[k]);
      const l = ctx.len(k);
      if (l > 0) len += l;
      else known = false;
      cur[k] = target;
    }
    len = known ? r2(len) : 0;
    const freeNow = setupFreeNow(ctx);
    const near = freeNow ? b : a;
    const far = freeNow ? a : b;
    const zNear = ctx.off(near, false);
    const zFar = ctx.off(far, true);
    const atFree = near === (freeNow ? steps.length - 1 : 0);
    const atChuck = far === (freeNow ? 0 : steps.length - 1);
    const neckLd = finish && s.d > 0 && len > 0 ? len / s.d : 0;
    const slender = finish && s.d > 0 && s.d <= 12 && neckLd >= 5.5;

    const rm = modeOf(ctx, from, 'rough');
    const fm = finish ? modeOf(ctx, target, 'finish') : rm;
    const finishT = slender ? FINISH_T_NECK : FINISH_T;
    const cuts = shopPassPlan(from, target, finish ? finishT : rm.t, finish ? finishT : 0);
    cuts.forEach((c, k) => {
      c.s = finish ? (k === cuts.length - 1 ? fm.s : FINISH_S_SEMI) : rm.s;
    });
    const L = len > 0 ? len : 20;

    let line = 'Точить поверхность с ' + dia(from) + ' до ' + dia(target);
    const collar = collarLeft(ctx);
    if (len > 0) {
      if (atFree) {
        const cutLen = !finish && !atChuck ? r2(len - SHOULDER_ALLOW) : len;
        line += ' на длине ' + smartFmt(fromReadyFace(ctx, cutLen)) + ' мм ' + faceDatumNote(ctx);
        if (collar > 0) line += ' (' + smartFmt(cutLen) + ' мм детали + ' + smartFmt(collar) + ' мм бурта)';
        line += '.';
      } else if (zNear != null && zFar != null) {
        line +=
          ' на участке ' +
          smartFmt(fromReadyFace(ctx, zNear)) +
          '…' +
          smartFmt(fromReadyFace(ctx, zFar)) +
          ' мм ' +
          faceDatumNote(ctx);
        if (collar > 0) line += ' (по чертежу ' + smartFmt(zNear) + '…' + smartFmt(zFar) + ' мм от готового торца)';
        line += '.';
      } else line += ' на длине ' + smartFmt(len) + ' мм.';
    } else line += '.';
    const lim = st.dLimits;
    const tight = lim && lim.max - lim.min >= 0.009;
    if (!finish) {
      line += ' Оставить под чистовую ' + smartFmt(r2((target - hold) / 2)) + ' мм на сторону';
      line += atChuck ? '.' : ' и ' + smartFmt(SHOULDER_ALLOW) + ' мм по торцу уступа.';
    } else {
      if (!atChuck && zFar != null) {
        line += ' Подрезать уступ, выдержать ' + smartFmt(fromReadyFace(ctx, zFar)) + ' мм ' + faceDatumNote(ctx);
        if (collarLeft(ctx) > 0) line += ', по чертежу ' + smartFmt(zFar) + ' мм от готового торца';
        line += '.';
      }
      const shoulder = setupFreeNow(ctx) ? steps[a - 1] : steps[b];
      if (!atChuck && shoulder && shoulder.fillet > 0) line += ' В углу уступа — галтель R' + smartFmt(shoulder.fillet) + '.';
      else if (!atChuck && finish) line += ' Уступ без галтели: подрезать торец уступа подрезным резцом и снять радиус пластины R0,4, угол острый по чертежу.';
      if (toGrind) line += ' Припуск под шлифование ' + smartFmt(grinding) + ' мм на сторону.';
      if (slender) {
        line +=
          ' Шейка ' +
          dia(s.d) +
          ' с L/D ' +
          smartFmt(Math.round(neckLd * 10) / 10) +
          (wantsCenter(ctx.part) || (ctx.spindle && !ctx.clampSmall && neckNeedsCenter(ctx))
            ? ': точить при поджатом центре, глубина прохода не более 0,2 мм.'
            : ': пруток в шпинделе, задний центр не ставить, глубина прохода не более 0,2 мм.') +
          (fm.n >= 1600 ? ' ' + smartFmt(fm.n) + ' об/мин — ступень коробки; держать её только если шпиндель работает спокойно.' : '');
      }
    }
    line += BACKLASH;
    if (!finish) line += CHIPS;
    let check = 'диаметр и длина, штангенциркуль ШЦ-I';
    if (finish) {
      check = dia(target);
      if (tight && !toGrind) check += ', поле допуска ' + smartFmt(lim.min) + '…' + smartFmt(lim.max) + ' (настройка на середину)';
      check += ', микрометр МК';
    }
    let note = '';
    if (finish) {
      const th = s.thread;
      if (th && th.d > 0 && th.side !== 'int' && th.family === 'metric' && !tight) {
        note = 'Участок под резьбу ' + threadLabel(th) + ' точить до ' + dia(r2(th.d - 0.1 * th.pitch)) + ': при нарезании профиль поднимается.';
      }
      if (cuts.length) note += (note ? ' ' : '') + shopRaNote(ctx.cut, cuts[cuts.length - 1].s);
      if (!(s.fillet > 0) && steps.some((o, k) => k !== i && o.d > s.d + 0.2)) {
        note += (note ? ' ' : '') + 'Подрезной резец для уступа — Т15К6, φ = 90°.';
      }
    }
    const fromShoulder = !atFree;
    addCard(ctx, {
      kind: 'turn',
      phase: finish ? 'finish' : 'rough',
      title: finish
        ? cuts.length > 1
          ? 'Точить ' + dia(target) + ' получисто и начисто'
          : 'Точить ' + dia(target) + ' начисто'
        : 'Точить ' + dia(target) + ' начерно',
      line,
      tool:
        'резец проходной упорный φ = 90°' +
        (fromShoulder && atChuck && steps[near + (setupFreeNow(ctx) ? 1 : -1)] && steps[near + (setupFreeNow(ctx) ? 1 : -1)].d > s.d ? ' левый' : '') +
        ', ' +
        (finish ? toolGrade(metal) : toolGradeRough(metal)),
      check,
      note,
      warn,
      stepIndex: i,
      ...fm,
      t: cuts.length ? cuts[cuts.length - 1].t : fm.t,
      cuts,
      passes: cuts.length,
      cutMin: cuts.reduce((sum, c) => sum + passMin(L + 2, fm.n, c.s) + 0.1, 0),
      aux: 0.3,
      len,
        x: {
        a,
        b,
        atChuck,
        center: !!(ctx.spindle && !ctx.clampSmall && neckNeedsCenter(ctx)),
        out: ctx.spindle && !ctx.clampSmall ? r2((ctx.bar.partL || 0) + 1) : 0,
        allow: r2((target - hold) / 2),
        heatNext: !finish && ctx.heatAfterRough,
        toGrind,
        tight: finish && tight && !toGrind,
        thread: finish && !!(s.thread && s.thread.d > 0),
        fillet: finish && !atChuck && (setupFreeNow(ctx) ? steps[a - 1] : steps[b]) ? (setupFreeNow(ctx) ? steps[a - 1] : steps[b]).fillet || 0 : 0,
      },
    });
    warn = '';
  }
}

// Поверхность, которую после точения доводит шлифовщик.
function isGround(ctx, i) {
  const s = ctx.steps[i];
  return ctx.grind > 0 && !(s.thread && s.thread.d > 0) && !!(ctx.solved.steps[i] && ctx.solved.steps[i].machined);
}

function chamferCard(ctx, c, i, where) {
  const d = ctx.cur[i];
  const comp = isGround(ctx, i) ? ctx.grind : 0;
  const even = Math.abs((c.ang || 45) - 45) < 0.5;
  const m = modeOf(ctx, d, 'chamfer');
  const size = smartFmt(c.c) + '×' + smartFmt(c.ang || 45) + '°';
  addCard(ctx, {
    kind: 'chamfer',
    phase: 'extra',
    title: 'Точить фаску ' + size,
    line:
      'Точить фаску ' + size + ' ' + where + '.' +
      (!comp ? '' : even ? ' Катет выдержать ' + smartFmt(r2(c.c + comp)) + ' мм: ' + smartFmt(comp) + ' мм снимет шлифование.' : ' Размер указан после шлифования: дать запас на припуск ' + smartFmt(comp) + ' мм на сторону.'),
    tool: (even ? 'резец проходной отогнутый φ = 45°, ' : 'резец проходной, кромку установить под угол ' + smartFmt(c.ang) + '° по шаблону; ') + toolGrade(ctx.metal),
    check: 'катет фаски, штангенциркуль ШЦ-I',
    ...m,
    t: 0,
    manual: true,
    cutMin: passMin(c.c + 1, m.n, m.s),
    aux: 0.25,
    x: { d, comp, even, thread: !!(ctx.steps[i].thread && ctx.steps[i].thread.d > 0) },
  });
}

function extraCards(ctx) {
  const { part, steps } = ctx;
  const order = shopTurnOrder(part);
  for (const i of order) {
    if (ctx.spindle && ctx.clampSmall && freeSideStep(ctx, i) !== (ctx.turnSide !== 'chuck')) continue;
    const g = steps[i].groove;
    if (!g || !(g.d > 0)) continue;
    const m = modeOf(ctx, ctx.cur[i], 'groove');
    const plunges = g.width > 4 ? Math.ceil(g.width / 3) : 1;
    addCard(ctx, {
      kind: 'groove',
      phase: 'extra',
      title: 'Точить канавку ' + dia(g.d),
      line:
        'Точить канавку до ' + dia(g.d) + (g.width > 0 ? ', ширина ' + smartFmt(g.width) + ' мм' : '') + ', на поверхности ' + dia(steps[i].d) + '.',
      tool: 'резец канавочный' + (g.width > 0 && plunges === 1 ? ', ширина ' + smartFmt(g.width) + ' мм' : '') + ', ' + toolGrade(ctx.metal),
      check: 'диаметр дна и ширина, штангенциркуль ШЦ-I',
      stepIndex: i,
      ...m,
      t: 0,
      passes: plunges,
      cutMin: plunges * passMin((ctx.cur[i] - g.d) / 2 + 1, m.n, m.s),
      x: { d: ctx.cur[i] },
      aux: 0.4,
    });
  }
  for (const i of order) {
    if (ctx.spindle && ctx.clampSmall && freeSideStep(ctx, i) !== (ctx.turnSide !== 'chuck')) continue;
    const c = steps[i].chamfer;
    if (c && c.c > 0) chamferCard(ctx, c, i, 'на поверхности ' + dia(steps[i].d));
  }
  const freeNow = !ctx.spindle || ctx.turnSide !== 'chuck';
  const c = freeNow ? (ctx.free ? part.chamferRight : part.chamferLeft) : ctx.free ? part.chamferLeft : part.chamferRight;
  const i = freeNow ? (ctx.free ? steps.length - 1 : 0) : ctx.free ? 0 : steps.length - 1;
  if (c && c.c > 0) chamferCard(ctx, c, i, freeNow ? 'на свободном торце, ' + dia(steps[i].d) : 'на торце у патрона, ' + dia(steps[i].d));
}

function threadCards(ctx) {
  const side = ctx.spindle ? ctx.turnSide || 'free' : 'all';
  if (!ctx.spindle && ctx.threadsDone) return;
  if (ctx.spindle) {
    if (!ctx.threadSideDone) ctx.threadSideDone = {};
    if (ctx.threadSideDone[side]) return;
    ctx.threadSideDone[side] = true;
  } else ctx.threadsDone = true;
  for (const i of shopTurnOrder(ctx.part)) {
    if (ctx.spindle && ctx.clampSmall && freeSideStep(ctx, i) !== (ctx.turnSide !== 'chuck')) continue;
    const th = ctx.steps[i].thread;
    if (!th || !(th.d > 0)) continue;
    const m = modeOf(ctx, th.d, 'thread', th.pitch);
    const span = threadSpan(ctx.len(i), th);
    const len = span ? r2(span.w) : th.len > 0 ? th.len : 0;
    const inner = th.side === 'int';
    const geo = threadGeom(th);
    const depth = inner || geo.angle !== 60 ? geo.hRad : 0.6134 * th.pitch;
    const toShoulder = !ctx.steps[i].groove && len > 0 && len >= ctx.len(i) - 0.5 && i !== (ctx.free ? ctx.steps.length - 1 : 0);
    const passes = th.pitch <= 0.8 ? 5 : th.pitch <= 1 ? 6 : th.pitch <= 1.5 ? 8 : th.pitch <= 2 ? 10 : 14;
    addCard(ctx, {
      kind: 'thread',
      phase: 'extra',
      title: 'Нарезать резьбу ' + threadLabel(th),
      line:
        'Нарезать ' +
        (inner ? 'внутреннюю' : 'наружную') +
        (th.hand === 'lh' ? ' левую' : '') +
        ' резьбу ' +
        threadLabel(th) +
        (len > 0 ? ' на длине ' + smartFmt(len) + ' мм' : '') +
        '. Подача от ходового винта, шаг ' +
        smartFmt(th.pitch) +
        ' мм. Полная глубина профиля ' +
        smartFmt(r2(depth)) +
        ' мм, за ' +
        passes +
        ' проходов с уменьшением глубины; последний — без врезания.',
      tool: 'резец резьбовой ' + smartFmt(geo.angle) + '°, Р6М5; установить по шаблону, вершина по оси центров',
      check: inner ? 'калибр-пробка ПР и НЕ' : 'калибр-кольцо ПР и НЕ',
      note:
        'Обратный ход — реверсом шпинделя, маточную гайку не размыкать.' +
        (toShoulder ? ' Канавки у уступа нет: резец отводить за ' + smartFmt(r2(1.5 * th.pitch)) + ' мм до уступа, остаётся сбег резьбы.' : ''),
      stepIndex: i,
      ...m,
      t: 0,
      passes,
      cutMin: 2 * passes * passMin((len || 15) + 3 * th.pitch, m.n, th.pitch),
      aux: 1,
      x: { d: th.d, depth: r2(depth), angle: geo.angle, toShoulder },
    });
  }
}

function needSecondCenter(ctx) {
  const h = ctx.part.hole;
  return ctx.grind > 0 && ctx.steps.some((s, i) => isGround(ctx, i)) && !(holeIsLatheAxial(h) && h.through);
}

const FACE_LEAVE = 0.4;

function faceStubCards(ctx, stock, finishLen) {
  const { bar } = ctx;
  const roughStock = finishLen ? Math.max(0, stock - FACE_LEAVE) : stock;
  if (roughStock > 0.15) {
    const rm = modeOf(ctx, bar.d, 'faceRough');
    const passes = Math.max(1, Math.ceil(roughStock / rm.t - 0.02));
    addCard(ctx, {
      kind: 'length',
      phase: 'rough',
      title: finishLen ? 'Подрезать торец начерно' : 'Снять технологический припуск',
      line:
        'Подрезать торец, снять ' +
        smartFmt(r2(roughStock)) +
        ' мм' +
        (finishLen ? ', оставить ' + smartFmt(FACE_LEAVE) + ' мм на чистовую подрезку' : '') +
        '. Съём по оси, с торца. Сумма проходов ' +
        smartFmt(r2(roughStock)) +
        ' мм, чистовой припуск в эти проходы не входит.' +
        BACKLASH,
      tool: 'резец подрезной отогнутый, ' + toolGradeRough(ctx.metal),
      check: finishLen ? 'припуск на торце, штангенциркуль ШЦ-I' : 'длина ' + smartFmt(bar.partL) + ' мм, штангенциркуль ШЦ-II',
      ...rm,
      t: r2(roughStock / passes),
      passes,
      cutMin: passes * (passMin(bar.d / 2 + 2, rm.n, rm.s) + 0.1),
      aux: 0.4,
    });
  }
  if (finishLen) {
    const fm = modeOf(ctx, Math.max(...ctx.cur.filter((d) => d > 0), bar.d), 'face');
    const left = roughStock > 0.15 ? FACE_LEAVE : stock;
    addCard(ctx, {
      kind: 'length',
      phase: 'finish',
      title: 'Подрезать торец в размер ' + smartFmt(bar.partL),
      line:
        'Подрезать торец начисто, снять ' +
        smartFmt(r2(left)) +
        ' мм, выдержать общую длину ' +
        smartFmt(bar.partL) +
        ' мм.' +
        BACKLASH,
      tool: 'резец подрезной отогнутый, ' + toolGrade(ctx.metal),
      check: 'длина ' + smartFmt(bar.partL) + ' мм, штангенциркуль ШЦ-II',
      ...fm,
      t: r2(left),
      passes: 1,
      cutMin: passMin(bar.d / 2 + 2, fm.n, fm.s),
      aux: 0.4,
    });
  }
}

function faceSpindleEnd(ctx, finish, endNo) {
  const left = finish ? 0.4 : Math.max(0.5, ctx.bar.faceT || 1);
  const faceI = endNo === 2 ? (ctx.free ? 0 : ctx.steps.length - 1) : ctx.free ? ctx.steps.length - 1 : 0;
  const d = ctx.cur[faceI] > 0 ? ctx.cur[faceI] : ctx.steps[faceI].d || ctx.bar.d;
  const fm = modeOf(ctx, d, finish ? 'face' : 'faceRough');
  addCard(ctx, {
    kind: 'length',
    phase: finish ? 'finish' : 'rough',
    title: finish
      ? 'Подрезать торец ' + (endNo || 1) + ' в размер ' + smartFmt(ctx.bar.partL)
      : 'Подрезать торец',
    size: dia(d),
    line:
      'Подрезать торец, снять ' +
      smartFmt(left) +
      ' мм.' +
      (finish ? ' Выдержать общую длину ' + smartFmt(ctx.bar.partL) + ' мм.' : ' Оставить припуск на чистовую подрезку.') +
      (finish && endNo === 1
        ? ' Задвинуть деталь дальше в шпиндель: больший диаметр ' +
          dia(Math.max(...ctx.cur)) +
          ' проходит в отверстие. Снаружи короткий вылет для подрезки. Зажать малый диаметр ' +
          dia(d) +
          '.'
        : finish && endNo === 2
          ? ' Тонкий хвостовик в шпинделе, больший диаметр зажат, снаружи короткий вылет для подрезки торца.'
          : ' Заготовка зажата в патроне, задний центр не стоит.') +
      BACKLASH,
    tool: 'резец подрезной отогнутый, ' + (finish ? toolGrade(ctx.metal) : toolGradeRough(ctx.metal)),
    check: finish ? 'длина ' + smartFmt(ctx.bar.partL) + ' мм, штангенциркуль ШЦ-II' : 'припуск на торце, штангенциркуль ШЦ-I',
    ...fm,
    t: left,
    passes: 1,
    cutMin: passMin(d / 2 + 2, fm.n, fm.s),
    aux: 0.3,
  });
}

function spindleFlipSmall(ctx) {
  const g = smallGrip(ctx);
  ctx.turnSide = 'chuck';
  addCard(ctx, {
    kind: 'flip',
    phase: 'setup',
    title: 'Зажать за малый диаметр',
    size: dia(g.d),
    line:
      'Раскрепить деталь и развернуть. Малый диаметр ' +
      dia(g.d) +
      ' пропустить в отверстие шпинделя ' +
      smartFmt(IZH_SPINDLE_MM) +
      ' мм и зажать на длине ' +
      smartFmt(g.grip) +
      ' мм. ' +
      machinedClampText(g.d, g.grip) +
      ' Уступ оставить снаружи кулачков. Больший диаметр точить снаружи патрона. Задний центр не ставить: заготовка проходит в шпиндель.',
    tool: machinedClampTool(),
    check: 'биение у торца не более 0,05 мм, индикатор ИЧ-10',
    x: { spindle: true, gripD: g.d, out: r2(sideLen(ctx, false) + 1) },
    aux: 1.2,
  });
}

function spindleRoughOtherSide(ctx) {
  if (!ctx.spindle || !ctx.clampSmall || ctx.turnSide === 'chuck') return;
  spindleFlipSmall(ctx);
  const allow = ctx.heatAfterRough ? ctx.analysis.allow.rough : ctx.analysis.allow.finish;
  turnCards(ctx, false, allow);
}

function spindleClose(ctx, finishFree) {
  if (ctx.endDone) return;
  ctx.endDone = true;
  if (ctx.spindle && !ctx.clampSmall) {
    faceSpindleEnd(ctx, true, 1);
    const big = Math.max(...ctx.cur);
    addCard(ctx, {
      kind: 'flip',
      phase: 'setup',
      title: 'Переустановить за больший диаметр',
      size: 'база ' + dia(big),
      line:
        'Отвести центр, раскрепить ступенчатую деталь и развернуть. Тонкий хвостовик пропустить в отверстие шпинделя. Зажать мягкими губками за больший диаметр ' +
        dia(big) +
        '. Тонкую ступень за кулачки не зажимать. Снаружи оставить короткий вылет большего диаметра для подрезки торца.',
      tool: machinedClampTool(),
      check: 'биение готовой поверхности не более 0,05 мм, индикатор ИЧ-10',
      x: { spindle: true, gripBig: true, out: r2(sideLen(ctx, false) + 1) },
      aux: 1,
    });
    faceSpindleEnd(ctx, true, 2);
    const endCh = ctx.free ? ctx.part.chamferLeft : ctx.part.chamferRight;
    const endI = ctx.free ? 0 : ctx.steps.length - 1;
    if (endCh && endCh.c > 0) chamferCard(ctx, endCh, endI, 'на втором торце, ' + dia(ctx.steps[endI].d));
    if (needSecondCenter(ctx)) {
      centerCard(ctx, true);
      ctx.secondCentered = true;
    }
    return;
  }
  if (ctx.turnSide !== 'chuck') {
    spindleFlipSmall(ctx);
    turnCards(ctx, true, ctx.analysis.allow.finish);
    extraCards(ctx);
    threadCards(ctx);
  }
  faceSpindleEnd(ctx, true);
  if (!finishFree) return;
  const big = Math.max(...ctx.cur);
  ctx.turnSide = 'free';
  addCard(ctx, {
    kind: 'flip',
    phase: 'setup',
    title: 'Зажать за больший диаметр',
    size: 'база ' + dia(big),
    line:
      'Раскрепить деталь и развернуть. ' +
      machinedClampText(big, 0) +
      ' Малый диаметр оставить снаружи и довести его в этом установе. Задний центр не ставить.',
    tool: machinedClampTool(),
    check: 'биение готовой поверхности не более 0,05 мм, индикатор ИЧ-10',
    x: { spindle: true, out: r2(sideLen(ctx, true) + 1) },
    aux: 1,
  });
  turnCards(ctx, true, ctx.analysis.allow.finish);
  extraCards(ctx);
  threadCards(ctx);
  faceSpindleEnd(ctx, true);
}

function cutStubBeforeHeat(ctx) {
  if (ctx.spindle) {
    spindleRoughOtherSide(ctx);
    return;
  }
  if (ctx.stubCut || !(ctx.bar.stub > 0.05) || !ctx.heatAfterRough) return;
  const { bar, steps } = ctx;
  let base = 0;
  steps.forEach((s, k) => {
    if ((s.d || 0) > (steps[base].d || 0)) base = k;
  });
  const grip = ctx.len(base) > 0 ? Math.max(5, Math.min(r2(ctx.len(base) - 5), Math.round(2 * (ctx.cur[base] || steps[base].d)))) : 0;
  addCard(ctx, {
    kind: 'flip',
    phase: 'setup',
    title: 'Переустановить деталь вторым торцом к задней бабке',
    size: 'база ' + dia(ctx.cur[base]),
    line:
      'Отвести центр, раскрепить деталь и развернуть. ' +
      machinedClampText(ctx.cur[base], grip) +
      ' Технологический припуск ' +
      smartFmt(bar.stub) +
      ' мм, которым деталь держали в кулачках, снять подрезкой торца до термообработки.',
    tool: machinedClampTool(),
    check: 'радиальное биение черновой поверхности у торца не более 0,1 мм, индикатор ИЧ-10',
    aux: 1.2,
  });
  ctx.lunetOn = false;
  const roughStock = r2(Math.max(0, bar.stub - FACE_LEAVE));
  if (roughStock > 0.15) {
    const rm = modeOf(ctx, bar.d, 'faceRough');
    const passes = Math.max(1, Math.ceil(roughStock / rm.t - 0.02));
    addCard(ctx, {
      kind: 'length',
      phase: 'rough',
      title: 'Снять технологический припуск',
      line:
        'Подрезать торец, снять ' +
        smartFmt(roughStock) +
        ' мм из технологического припуска ' +
        smartFmt(bar.stub) +
        ' мм. Оставить ' +
        smartFmt(FACE_LEAVE) +
        ' мм на чистовую подрезку после термообработки. Это съём стружки с торца, зажатый конец в кулачках уже не остаётся. Следы зажима и поясок снять полностью. Сумма черновых проходов ' +
        smartFmt(roughStock) +
        ' мм, оставшиеся 0,4 мм в эти проходы не входят. ' +
        barBudgetText(bar) +
        BACKLASH +
        CHIPS,
      tool: 'резец подрезной отогнутый, ' + toolGradeRough(ctx.metal),
      check: 'припуск на торце ' + smartFmt(FACE_LEAVE) + ' мм, штангенциркуль ШЦ-I',
      ...rm,
      t: r2(roughStock / passes),
      passes,
      cutMin: passes * (passMin(bar.d / 2 + 2, rm.n, rm.s) + 0.1),
      aux: 0.4,
    });
  }
  ctx.stubCut = true;
  ctx.faceLeft = FACE_LEAVE;
}

// Второй установ: торец у патрона и его фаска недоступны, пока за них держат деталь.
function secondEnd(ctx) {
  if (ctx.endDone) return;
  ctx.endDone = true;
  const { bar, steps, part } = ctx;
  const i = ctx.free ? 0 : steps.length - 1;
  const c = ctx.free ? part.chamferLeft : part.chamferRight;
  const faceLeft = ctx.stubCut ? ctx.faceLeft || 0 : bar.stub;
  if (!(faceLeft > 0.05) && !(c && c.c > 0) && !needSecondCenter(ctx)) return;
  let base = 0;
  steps.forEach((s, k) => {
    if ((s.d || 0) > (steps[base].d || 0)) base = k;
  });
  const grip = ctx.len(base) > 0 ? Math.max(5, Math.min(r2(ctx.len(base) - 5), Math.round(2 * steps[base].d))) : 0;
  addCard(ctx, {
    kind: 'flip',
    phase: 'setup',
    title: 'Переустановить деталь вторым торцом к задней бабке',
    size: 'база ' + dia(ctx.cur[base]),
    line:
      'Отвести центр, раскрепить деталь и развернуть. ' +
      machinedClampText(ctx.cur[base], grip) +
      ' Тонкие ступени за кулачками не зажимать.',
    tool: machinedClampTool(),
    check:
      'радиальное биение готовой поверхности у торца не более ' +
      (ctx.analysis.geom && ctx.analysis.geom.tight ? '0,03' : '0,05') +
      ' мм, индикатор ИЧ-10 на стойке',
    aux: 1.2,
  });
  ctx.lunetOn = false;
  if (faceLeft > 0.05) {
    if (ctx.stubCut) {
      const fm = modeOf(ctx, Math.max(...ctx.cur.filter((d) => d > 0), ctx.bar.d), 'face');
      const rest = restStep(ctx);
      const drawn = drawnSteps(ctx);
      const drawnTxt = drawn.map((s) => smartFmt(s.len)).join(' + ');
      const restTxt = rest && rest.len > 0 ? smartFmt(rest.len) : '';
      addCard(ctx, {
        kind: 'length',
        phase: 'finish',
        title: rest
          ? 'Подрезать торец, выдержать ступень с чертежа'
          : 'Подрезать торец в размер ' + smartFmt(ctx.bar.partL),
        line:
          'Подрезать торец начисто, снять оставленные ' +
          smartFmt(faceLeft) +
          ' мм. ' +
          (rest
            ? 'База длины — ступень с чертежа' +
              (drawnTxt ? ' ' + drawnTxt + ' мм' : '') +
              '. Остаток' +
              (restTxt ? ' ' + restTxt + ' мм' : '') +
              ' получается сам. Общую длину ' +
              smartFmt(ctx.bar.partL) +
              ' мм проверить как справочную: она равна сумме ступеней.'
            : 'Выдержать общую длину ' + smartFmt(ctx.bar.partL) + ' мм.') +
          BACKLASH,
        tool: 'резец подрезной отогнутый, ' + toolGrade(ctx.metal),
        check: rest
          ? 'длина ступени с чертежа' +
            (drawnTxt ? ' ' + drawnTxt + ' мм' : '') +
            ', общая ' +
            smartFmt(ctx.bar.partL) +
            ' мм справочно, штангенциркуль ШЦ-II'
          : 'длина ' + smartFmt(ctx.bar.partL) + ' мм, штангенциркуль ШЦ-II',
        ...fm,
        t: r2(faceLeft),
        passes: 1,
        cutMin: passMin(ctx.bar.d / 2 + 2, fm.n, fm.s),
        aux: 0.4,
      });
    } else faceStubCards(ctx, faceLeft, true);
  }
  if (needSecondCenter(ctx)) centerCard(ctx, true);
  if (c && c.c > 0) chamferCard(ctx, c, i, 'на втором торце, ' + dia(steps[i].d));
}

function faceCenterEnd(ctx) {
  if (ctx.collarFaced) return;
  if (!wantsCenter(ctx.part) || !(ctx.bar.centerFace > 0.2)) return;
  const i = ctx.free ? ctx.steps.length - 1 : 0;
  const d = ctx.cur[i] || ctx.steps[i].d;
  const neckL = ctx.len(i) || 0;
  const ld = d > 0 && neckL > 0 ? neckL / d : 0;
  addCard(ctx, {
    kind: 'halfcenter',
    phase: 'setup',
    title: 'Поджать полуцентром',
    size: dia(d) + (neckL > 0 ? ' × ' + smartFmt(neckL) : ''),
    line:
      'Сменить вращающийся центр на полуцентр или центр с выточкой. Торец с центровым отверстием остаётся доступен резцу, шейка ' +
      dia(d) +
      (neckL > 0 ? ' длиной ' + smartFmt(neckL) + ' мм' : '') +
      ' остаётся на опоре.' +
      (ld >= 4 ? ' Без опоры L/D ' + smartFmt(Math.round(ld * 10) / 10) + ': торец на весу даёт отжим и вибрацию.' : ''),
    tool: 'полуцентр или центр с выточкой',
    check: 'центр без осевого зазора, биение шейки не более 0,05 мм',
    note: 'Бурт снимают в том же установе, где точили шейку: деталь не переворачивают.',
    x: { half: true, ld },
    aux: 0.8,
  });
  const leave = 0.3;
  const rough = r2(ctx.bar.centerFace - leave);
  if (rough > 0.15) {
    const rm = modeOf(ctx, d, 'faceRough');
    const passes = Math.max(1, Math.ceil(rough / rm.t - 0.02));
    addCard(ctx, {
      kind: 'face',
      phase: 'rough',
      title: 'Снять бурт у центра',
      size: dia(d),
      line:
        'Подрезать торец, снять ' +
        smartFmt(rough) +
        ' мм бурта, оставленного у центра. Оставить ' +
        smartFmt(leave) +
        ' мм на чистовую подрезку. Полуцентр не отводить.' +
        BACKLASH,
      tool: 'резец подрезной отогнутый, ' + toolGradeRough(ctx.metal),
      check: 'припуск на торце ' + smartFmt(leave) + ' мм, штангенциркуль ШЦ-I',
      ...rm,
      t: r2(rough / passes),
      passes,
      cutMin: passes * (passMin(d / 2 + 2, rm.n, rm.s) + 0.1),
      aux: 0.4,
    });
  }
  const fm = modeOf(ctx, d, 'face');
  addCard(ctx, {
    kind: 'face',
    phase: 'finish',
    title: 'Подрезать торец со стороны центра',
    size: dia(d),
    line:
      'Подрезать торец начисто, снять ' +
      smartFmt(leave) +
      ' мм. Выдержать длину ступени с чертежа. Если чертёж сохраняет центровые отверстия — после подрезки восстановить центровое отверстие того же номера, не углубляя сверх ГОСТ 14034-74.' +
      BACKLASH,
    tool: 'резец подрезной отогнутый, ' + toolGrade(ctx.metal),
    check: 'торец без бурта, длина ступени, штангенциркуль ШЦ-I',
    ...fm,
    t: leave,
    passes: 1,
    cutMin: passMin(d / 2 + 2, fm.n, fm.s),
    aux: 0.4,
  });
  ctx.collarFaced = true;
}

function selfCheck(ctx) {
  const list = shopTurnOrder(ctx.part)
    .filter((i) => ctx.steps[i].d > 0)
    .map((i) => dia(ctx.cur[i]));
  addCard(ctx, {
    kind: 'self',
    phase: 'check',
    title: 'Проверить размеры после точения',
    line:
      'Проверить диаметры ' +
      list.join('; ') +
      (ctx.bar.partL > 0 ? ', общую длину ' + smartFmt(ctx.bar.partL) + ' мм' : '') +
      ', положение уступов' +
      (ctx.part.chamferLeft || ctx.part.chamferRight || ctx.steps.some((s) => s.chamferLeft || s.chamferRight) ? ' и фаски' : '') +
      '. Осмотреть поверхность: рисок и огранки быть не должно.',
    tool: ctx.analysis.geom && ctx.analysis.geom.tight
      ? 'микрометр МК, штангенциркули ШЦ-I и ШЦ-II, образцы шероховатости'
      : 'штангенциркули ШЦ-I и ШЦ-II, образцы шероховатости',
    check: 'размеры без допуска — по общим допускам чертежа',
    aux: 1.2,
  });
}

function handOver(ctx, ops, from) {
  const names = [];
  let k = from;
  while (k < ops.length && OFF_ROLE[ops[k].kind]) {
    names.push(fmtOpNo(k) + ' ' + ops[k].title);
    k++;
  }
  const back = ops.slice(k).findIndex((o) => o.kind === 'turn' || (o.kind === 'thread' && !ctx.threadsDone));
  addCard(ctx, {
    kind: 'pass',
    phase: 'pass',
    title: 'Снять деталь и передать дальше',
    line:
      'Передать на операции: ' +
      names.join(' → ') +
      '.' +
      (back >= 0 ? ' После них деталь возвращается на оп. ' + fmtOpNo(k + back) + ' ' + ops[k + back].title + '.' : ''),
    note: 'Вал укладывать в тару на опоры, обработанные поверхности не соударять.',
    aux: 0.3,
    x: { to: from, back },
  });
  ctx.lunetOn = false;
}

function holeText(h) {
  let t = (h.n > 1 ? h.n + ' отв. ' : 'отверстие ') + dia(h.d) + (h.note ? ' (' + h.note + ')' : '');
  if (h.through) t += ' напроход';
  else if (h.depth > 0) t += ' на глубину ' + smartFmt(h.depth) + ' мм';
  if (h.offset > 0) t += ', от торца ' + smartFmt(h.offset) + ' мм';
  return t;
}

function offCard(ctx, op) {
  const { part, analysis } = ctx;
  const role = OFF_ROLE[op.kind];
  const base = { kind: op.kind, role, phase: op.kind === 'inspect' ? 'check' : 'off' };
  if (op.kind === 'heat') {
    const recipe = String(op.text || '').match(/[^.]*°C[^.]*\./g);
    const water = analysis.warp && analysis.warp.media === 'water' && analysis.warp.level !== 'low';
    addCard(ctx, {
      ...base,
      title: String(op.title || 'Термическая обработка').replace(/^Термическая,\s*(.)/, (m, a) => a.toUpperCase()),
      line: recipe ? recipe.map((x) => x.trim()).join(' ') : 'Режим назначить по марке стали и требуемой твёрдости.',
      check: 'твёрдость по чертежу, биение вала',
      note: 'Валы подвешивать вертикально, греть равномерно.' + (!water
          ? ''
          : analysis.metal && analysis.metal.group === 'carbon'
            ? ' Масло уменьшает коробление, но после него проверить твёрдость на наибольшем сечении.'
            : ' Закалка в масле предпочтительна: коробление меньше.'),
    });
  } else if (op.kind === 'bench') {
    addCard(ctx, {
      ...base,
      title: op.title || 'Слесарная',
      line:
        'Уложить вал на призмы крайними ступенями, проворачивая, определить индикатором место наибольшего прогиба. Править на прессе с опорами по обе стороны прогиба, начиная с большего диаметра.',
      tool: 'пресс ручной, призмы, индикатор ИЧ-10',
      check: 'радиальное биение не более ' + smartFmt(STRAIGHT_RUNOUT) + ' мм',
    });
  } else if (op.kind === 'grind') {
    const list = ctx.steps.filter((s, i) => s.d > 0 && !(s.thread && s.thread.d > 0) && ctx.solved.steps[i].machined).map((s) => dia(s.d));
    addCard(ctx, {
      ...base,
      title: 'Шлифовать цилиндрические поверхности',
      line: 'Шлифовать ' + list.join('; ') + ' в размер чертежа' + (ctx.grind ? ', припуск ' + smartFmt(ctx.grind) + ' мм на сторону' : '') + '. Поверхности под резьбу не шлифовать.',
      tool: needSecondCenter(ctx) ? 'станок круглошлифовальный, два центра, хомутик поводковый' : 'станок круглошлифовальный, патрон или оправка, центр',
      check: 'диаметры, микрометр МК; биение, индикатор ИЧ-10',
    });
  } else if (op.kind === 'drill') {
    const hs = [];
    if (part.hole && part.hole.d > 0 && !holeIsLatheAxial(part.hole)) hs.push(part.hole);
    for (const h of part.holes || []) if (h && h.d > 0) hs.push(h);
    ctx.drillDone = true;
    addCard(ctx, {
      ...base,
      title: 'Сверлить отверстия',
      size: hs.map((h) => (h.n > 1 ? h.n + '×' : '') + dia(h.d)).join(', '),
      line: 'Базировать вал в призмах по обработанной поверхности. ' + (hs.length ? 'Сверлить ' + hs.map(holeText).join('; ') + '.' : 'Сверлить по чертежу.'),
      tool: 'призмы, кондуктор или разметка; свёрла спиральные Р6М5',
      check: 'диаметры и расстояние от торца, штангенциркуль ШЦ-I',
    });
  } else if (op.kind === 'mill') {
    const s = part.slots;
    ctx.millDone = true;
    addCard(ctx, {
      ...base,
      title: 'Фрезеровать пазы',
      line:
        'Базировать вал по обработанной поверхности. Фрезеровать ' +
        (s && s.n > 0 ? 'пазы, количество ' + s.n : 'пазы по чертежу') +
        (s && s.ang > 0 ? ', угол ' + smartFmt(s.ang) + '°' : '') +
        (s && s.r > 0 ? ', R' + smartFmt(s.r) : '') +
        '.',
      tool: 'призмы или делительная головка, фреза по чертежу паза',
      check: 'расположение и размеры пазов по чертежу',
    });
  } else if (op.kind === 'stock') {
    addCard(ctx, {
      ...base,
      title: op.title || 'Заготовительная',
      line: op.text || 'Отрезать заготовку по наряду.',
      tool: 'пила или отрезной станок',
      check: 'диаметр и длина заготовки, штангенциркуль ШЦ-I',
    });
  } else if (op.kind === 'inspect') {
    addCard(ctx, {
      ...base,
      title: 'Контроль готовой детали',
      line:
        'Проверить по чертежу: диаметры, линейные размеры' +
        (part.chamferLeft || part.chamferRight || ctx.steps.some((s) => s.chamferLeft || s.chamferRight) ? ', фаски' : '') +
        (ctx.steps.some((s) => s.thread) ? ', резьбу калибрами' : '') +
        (analysis.heat ? ', твёрдость' : '') +
        ', радиальное биение ступеней.',
      tool: 'микрометр МК, штангенциркули, калибры, ' + (needSecondCenter(ctx) ? 'центры поверочные' : 'призмы поверочные') + ', индикатор ИЧ-10',
      check: 'соответствие чертежу по всем размерам',
    });
  }
}

export function shopTurnPlan(part) {
  const steps = (part && part.steps) || [];
  if (!steps.length || !steps.some((s) => s && s.d > 0)) return [];
  const solved = solve(part);
  const analysis = analyzeTech(part);
  const bar = shopBar(part, analysis);
  let ops = ensureTech(part).ops || [];
  if (!ops.some((o) => o.kind === 'turn')) ops = [...ops.filter((o) => o.kind === 'stock'), { kind: 'turn', title: 'Токарная' }, ...ops.filter((o) => o.kind !== 'stock')];
  const cutSettings = {
    ...(part.settings || {}),
    backCenter: wantsCenter(part),
  };
  const cut0 = resolveCut({ ...part, settings: cutSettings });
  const wear = (c) => ({ ...c, vc: Math.max(35, Math.round((c.vc || 120) * 0.85)) });
  const cut = wear(cut0);
  const improved = analysis.heat === 'improve';
  const cutFinish = wear(
    improved
      ? resolveCut({
          ...part,
          settings: {
            ...cutSettings,
            sigma: Math.round((analysis.metal && analysis.metal.sigma ? analysis.metal.sigma : 600) * 1.3),
            k: Math.round(((analysis.metal && analysis.metal.k) || 1) * 0.85 * 100) / 100,
          },
        })
      : cut0
  );
  const free = freeEndIsRight(part);
  const len = (i) => (solved.steps[i] && solved.steps[i].len > 0 ? solved.steps[i].len : 0);
  // Расстояние от свободного торца до ближней (far = false) или дальней границы ступени.
  const off = (i, far) => {
    let z = 0;
    const freeNow = ctx && ctx.spindle && ctx.turnSide === 'chuck' ? !free : free;
    const seq = freeNow ? steps.map((s, k) => steps.length - 1 - k) : steps.map((s, k) => k);
    for (const k of seq) {
      if (k === i && !far) return r2(z);
      if (!len(k)) return null;
      z += len(k);
      if (k === i) return r2(z);
    }
    return null;
  };
  const ctx = {
    part, steps, solved, analysis, bar, cut, cutFinish, free, len, off,
    metal: analysis.metal,
    cards: [],
    cur: steps.map(() => bar.d),
    op: { no: '', title: '', i: -1 },
    roughAllow: 0,
    heatAfterRough: false,
    grind: ops.some((o) => o.kind === 'grind') ? analysis.allow.grind || 0.25 : 0,
    lunetOn: false, threadsDone: false, endDone: false,
    stubCut: false, faceLeft: 0, collarFaced: false, tailAligned: false,
    spindle: usesSpindle(part), turnSide: 'free', threadSideDone: null, clampSmall: false,
  };
  ctx.clampSmall = canClampSmall(ctx);
  const lastTurn = ops.map((o) => o.kind).lastIndexOf('turn');
  const threadOp = ops.findIndex((o, i) => o.kind === 'thread' && i > lastTurn);
  const hasThread = steps.some((s) => s.thread && s.thread.d > 0);
  const heatAfterRough = ops.some((o, i) => o.kind === 'heat' && i < lastTurn);
  ctx.heatAfterRough = heatAfterRough;
  let mounted = false;
  let started = false;
  let offNo = '';

  ops.forEach((op, i) => {
    const isTurn = op.kind === 'turn';
    const isThread = op.kind === 'thread' && i === threadOp && hasThread;
    if (isTurn || isThread) {
      ctx.op = { no: fmtOpNo(i), title: op.title || 'Токарная', i };
      if (!started) mountFirst(ctx);
      else if (!mounted) mountAgain(ctx, offNo, ctx.endDone);
      started = true;
      mounted = true;
      if (isTurn) {
        const finish = i === lastTurn;
        if (finish && ctx.cutFinish) ctx.cut = ctx.cutFinish;
        turnCards(ctx, finish, heatAfterRough ? analysis.allow.rough : analysis.allow.finish);
        if (finish) {
          extraCards(ctx);
          if (threadOp < 0) threadCards(ctx);
        }
      } else threadCards(ctx);
      const threadNext = threadOp === i + 1 && hasThread;
      if (i >= lastTurn && !threadNext && !ctx.endDone) {
        if (ctx.spindle) spindleClose(ctx, heatAfterRough);
        else {
          faceCenterEnd(ctx);
          secondEnd(ctx);
        }
        selfCheck(ctx);
      }
      return;
    }
    if (!OFF_ROLE[op.kind]) return;
    if (op.kind === 'grind' && ctx.spindle && needSecondCenter(ctx) && !ctx.grindCentered) {
      ctx.grindCentered = true;
      ctx.op = { no: fmtOpNo(i), title: op.title || 'Шлифование', i };
      if (!ctx.secondCentered) {
        if (!ctx.clampSmall) {
          centerCard(ctx, false);
          addCard(ctx, {
            kind: 'flip',
            phase: 'setup',
            title: 'Переустановить деталь вторым торцом к задней бабке',
            line: 'Раскрепить деталь и развернуть. Зажать за больший диаметр. Центровать второй торец.',
            tool: machinedClampTool(),
            check: 'биение у торца не более 0,05 мм',
            x: { spindle: true, out: r2((ctx.bar.partL || 0) + 1) },
            aux: 0.8,
          });
          centerCard(ctx, true);
        } else {
          centerCard(ctx, false);
          centerCard(ctx, true);
        }
      }
    }
    if (mounted && op.kind === 'heat') cutStubBeforeHeat(ctx);
    if (mounted) {
      handOver(ctx, ops, i);
      mounted = false;
    }
    offNo = fmtOpNo(i);
    ctx.op = { no: offNo, title: op.title || '', i };
    offCard(ctx, op);
  });

  for (const c of ctx.cards) {
    c.min = c.cutMin + c.aux;
    c.why = cardWhy(c, ctx, ops);
  }
  return ctx.cards;
}

export function shopCardsFor(cards, role) {
  const who = role || 'turner';
  const mine = who === 'all' ? (cards || []).slice() : (cards || []).filter((c) => c.role === who);
  return mine.map((c, i) => ({ ...c, next: mine[i + 1] ? mine[i + 1].title : '' }));
}

export function fmtShopTime(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 1) return 'менее 1 мин';
  if (m < 60) return m + ' мин';
  const r = m % 60;
  return Math.floor(m / 60) + ' ч' + (r ? ' ' + r + ' мин' : '');
}

// Норма считается только для токаря: для остальных профессий нет исходных данных по режимам.
export function shopTimeOf(cards) {
  const mine = shopCardsFor(cards, 'turner');
  const cut = mine.reduce((a, c) => a + c.cutMin, 0);
  const aux = mine.reduce((a, c) => a + c.aux, 0);
  return { cut, aux, lathe: cut + aux };
}

export function shopJob(part, role) {
  const cards = shopTurnPlan(part);
  const analysis = analyzeTech(part);
  const who = role || 'turner';
  return {
    cards,
    mine: shopCardsFor(cards, who),
    time: shopTimeOf(cards),
    metal: analysis.metal,
    bar: shopBar(part, analysis),
    drawing: (part && part.drawing) || {},
    machine: IZH_NAME,
    role: who,
  };
}
