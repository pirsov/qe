// Операционная карта для универсала Иж 1И611П: установы и переходы по порядку маршрута.
// Диаметр каждой ступени ведётся насквозь (ctx.cur): следующий проход начинается с того,
// что осталось после предыдущего, а не с прутка.

import { solve, smartFmt, resolveCut, raUmFromFeed } from './model.js';
import { ensureTech, analyzeTech, resolveBar, fmtOpNo, STRAIGHT_RUNOUT } from './route.js';
import { threadLabel, threadGeom, threadSpan } from './threads.js';
import { IZH_NAME } from './izh.js';
import { latheMode } from './cutMode.js';
import { cardWhy, whyPasses } from './why.js';

// Наибольшая глубина чернового прохода: станок мощностью 3 кВт, державка 16×16.
const ROUGH_T_MAX = 3;
const SHOULDER_ALLOW = 0.5;
const STUB_MIN = 4;
// Биение вала, мм: после правки и при повторной установке.
const REMOUNT_RUNOUT = 0.3;

// ГОСТ 14034-74, форма А: d — диаметр сверла, D — конус на торце.
const CENTER_HOLES = [
  { name: 'А3,15', d: 3.15, D: 6.7 },
  { name: 'А2,5', d: 2.5, D: 5.3 },
  { name: 'А2', d: 2, D: 4.25 },
  { name: 'А1,6', d: 1.6, D: 3.35 },
  { name: 'А1', d: 1, D: 2.12 },
];

const OFF_ROLE = { heat: 'heat', bench: 'bench', grind: 'grind', drill: 'drill', mill: 'mill', inspect: 'inspect' };

export const SHOP_ROLES = [
  { id: 'turner', name: 'Токарь' },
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

function raByFeed(s, r) {
  return s > 0 ? raUmFromFeed(s, r || 0.4) : 0;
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

function shopBar(part, analysis) {
  const geom = analysis.geom || {};
  const raw = resolveBar(part, geom, analysis.allow);
  const partL = geom.L || 0;
  const issues = (raw.issues || []).slice();
  let len = raw.len || 0;
  if (partL > 0 && len > partL + 10) {
    len = Math.ceil(partL + 6);
    issues.push('Пруток длиннее нужного: до установки отрезать заготовку длиной ' + smartFmt(len) + ' мм.');
  }
  const excess = partL > 0 && len > partL ? len - partL : 0;
  const faceT = excess > STUB_MIN + 1 ? 1 : 0.5;
  return { d: raw.d || geom.Dmax || 0, len, partL, faceT, stub: r2(Math.max(0, excess - faceT)), issues };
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

export function shopPassPlan(fromD, toD, t, last, maxT) {
  const cuts = [];
  if (!(fromD > 0) || !(toD > 0) || fromD <= toD + 0.02 || !(t > 0)) return cuts;
  const run = (a, b) => {
    const total = (a - b) / 2;
    if (total <= 0.005) return;
    let n = Math.max(1, Math.ceil(total / t - 0.02));
    // Черновая: не дробить проход мельче 1,5 мм, если меньшее число проходов укладывается в 2,5 мм.
    if (maxT > t && n > 1 && total / n < 1.5 - 0.02 && total / (n - 1) <= maxT + 0.02) n -= 1;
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

// Режим по литературе токаря для текущей стадии: жёсткость — по наименьшему диаметру этой стадии.
function modeOf(ctx, d, kind, extra) {
  const x = extra || {};
  const done = (ctx.cur || []).filter((v) => v > 0);
  const stage = done.length ? Math.min(...done) : d;
  const m = latheMode({
    kind,
    d,
    group: ctx.metal && ctx.metal.group,
    mark: ctx.metal && ctx.metal.mark,
    sigma: ctx.cut.sigma,
    noseR: ctx.cut.noseR,
    L: ctx.analysis.geom.L,
    dMin: kind === 'rough' || kind === 'finish' ? Math.min(d, stage) : d,
    center: true,
    lunet: !!ctx.lunetOn,
    manual: !ctx.cut.auto,
    cut: ctx.cut,
    tMax: ROUGH_T_MAX,
    ...x,
  });
  return { n: m.n, s: m.s, t: m.t, axis: m.axis, pitch: m.pitch, maxed: m.maxed, vc: m.vc, vcAim: m.vcAim, info: m.info, manual: m.manual };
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
    note: 'Пиноль подавать вручную, с СОЖ.' + (second ? ' Если чертёж не допускает центрового отверстия на этом торце, согласовать с технологом.' : ''),
    x: { hole: c, core, second, thread: !second && core < ctx.steps[ctx.free ? ctx.steps.length - 1 : 0].d - 0.01 },
    ...cm,
    manual: true,
    cutMin: passMin(c.D, cm.n, cm.s),
    aux: 0.5,
  });
}

function mountFirst(ctx) {
  const { bar, metal } = ctx;
  // Первый установ: только торец и центр. Зажима 30–40 мм достаточно, глубокий зажим здесь не нужен.
  const gripWant = Math.min(40, Math.max(30, r2(1.5 * bar.d)));
  const grip = bar.len > gripWant + 15 ? gripWant : r2(Math.max(15, Math.min(gripWant, bar.len * 0.4)));
  const deep = false;
  const big = dia(Math.max(...ctx.steps.map((s) => s.d || 0)));
  addCard(ctx, {
    kind: 'clamp',
    phase: 'setup',
    title: 'Установить заготовку в патрон',
    size: dia(bar.d) + (bar.len > 0 ? ' × ' + smartFmt(bar.len) : ''),
    line:
      'Закрепить пруток в трёхкулачковом самоцентрирующем патроне на длине ' +
      smartFmt(grip) +
      ' мм.' +
      (bar.len > grip ? ' Вылет ' + smartFmt(r2(bar.len - grip)) + ' мм.' : ''),
    tool: 'патрон трёхкулачковый, ключ',
    check: 'радиальное биение у торца не более 0,5 мм, индикатор ИЧ-10',
    warn: bar.issues.join(' '),
    x: { grip, deep },
    aux: 1,
  });
  const faceFinish = bar.faceT > 0.5 ? 0.3 : bar.faceT;
  const faceRough = r2(bar.faceT - faceFinish);
  if (faceRough > 0.05) {
    const rm = modeOf(ctx, bar.d, 'face', { stock: faceRough });
    addCard(ctx, {
      kind: 'face',
      phase: 'center',
      title: 'Подрезать торец начерно',
      size: dia(bar.d),
      line:
        'Подрезать торец начерно, снять ' +
        smartFmt(faceRough) +
        ' мм по оси, оставить ' +
        smartFmt(faceFinish) +
        ' мм. Корка прутка.',
      tool: 'резец подрезной отогнутый, ' + toolGrade(metal),
      check: 'торец ровный, корка снята',
      ...rm,
      t: faceRough,
      passes: 1,
      cutMin: passMin(bar.d / 2 + 2, rm.n, rm.s),
      aux: 0.25,
    });
  }
  const fm = modeOf(ctx, bar.d, 'face', { stock: faceFinish });
  addCard(ctx, {
    kind: 'face',
    phase: 'center',
    title: faceRough > 0.05 ? 'Подрезать торец начисто' : 'Подрезать торец',
    size: dia(bar.d),
    line:
      'Подрезать торец начисто, снять ' +
      smartFmt(faceFinish) +
      ' мм по оси. Торец — база для всех линейных размеров.',
    tool: 'резец подрезной отогнутый, ' + toolGrade(metal),
    check: 'торец без следов отрезки и бобышки в центре',
    ...fm,
    t: faceFinish,
    passes: 1,
    cutMin: passMin(bar.d / 2 + 2, fm.n, fm.s),
    aux: 0.25,
  });
  centerCard(ctx, false);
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
        '. На входе снять фаску 60° под вращающийся центр.',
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
  addCard(ctx, {
    kind: 'pull',
    phase: 'center',
    title: 'Выдвинуть заготовку и поджать центром',
    size: 'в кулачках ' + smartFmt(bar.stub) + ' мм',
    line:
      'Ослабить патрон, выдвинуть заготовку на ' +
      smartFmt(bar.partL) +
      ' мм. Закрепить за технологический припуск ' +
      smartFmt(bar.stub) +
      ' мм, поджать вращающимся центром, застопорить пиноль. К патрону обращена сторона ' +
      big +
      '.',
    tool: 'центр вращающийся, задняя бабка',
    check: 'поджим центра без осевого натяга, биение не более 0,03 мм',
    note:
      'Без поджима центром не точить: длина зажима мала, возможен вырыв заготовки из патрона. Технологический припуск ' +
      smartFmt(bar.stub) +
      ' мм снимают после переустановки: торец подрезают в размер ' +
      smartFmt(bar.partL) +
      ' мм. На свободном торце после отвода центра остаётся след центрового отверстия: подрезку этого торца и фаску выполнять после снятия центра.',
    warn:
      bar.stub < STUB_MIN
        ? 'Технологический припуск ' + smartFmt(bar.stub) + ' мм недостаточен для зажима, нужно не менее ' + STUB_MIN + ' мм.'
        : '',
    aux: 1,
  });
}

function mountAgain(ctx, after, finished) {
  const big = Math.max(...ctx.steps.map((s) => s.d || 0));
  addCard(ctx, {
    kind: 'remount',
    phase: 'setup',
    title: 'Установить деталь после оп. ' + after,
    size: finished ? 'база ' + dia(big) : 'патрон — центр',
    line: finished
      ? 'Закрепить за чисто обработанную поверхность ' +
        dia(big) +
        ' в сырых кулачках или разрезной втулке, поджать вращающимся центром.'
      : 'Зачистить центровое отверстие. Закрепить за технологический припуск ' +
        smartFmt(ctx.bar.stub) +
        ' мм, поджать вращающимся центром, застопорить пиноль.',
    tool: finished ? 'кулачки сырые или втулка разрезная, центр вращающийся' : 'центр вращающийся, шлифовальная шкурка',
    check:
      'радиальное биение шеек не более ' +
      smartFmt(finished ? 0.03 : REMOUNT_RUNOUT) +
      ' мм, индикатор ИЧ-10',
    note: finished ? '' : 'При большем биении вернуть деталь на правку: припуска на чистовую обработку не хватит.',
    x: { finished, runout: REMOUNT_RUNOUT },
    aux: 1.5,
  });
}

function lunetCard(ctx, allow) {
  if (ctx.lunetOn || !needLunet(ctx, allow)) return;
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
  // Ступени идут от большей к меньшей: жёсткость считают по наименьшему диаметру, уже полученному к этому переходу.
  let warn = '';
  for (const i of shopTurnOrder(part)) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!(s.d > 0) || !st) continue;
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
    const near = ctx.free ? b : a;
    const far = ctx.free ? a : b;
    const zNear = ctx.off(near, false);
    const zFar = ctx.off(far, true);
    const atFree = near === (ctx.free ? steps.length - 1 : 0);
    const atChuck = far === (ctx.free ? 0 : steps.length - 1);
    if (s.d < dBig - 0.05) lunetCard(ctx, finish ? 0 : allow);

    const stock = r2((from - target) / 2);
    // Черновая и предварительные проходы чистовой — по корке или по ранее обточенной поверхности.
    // Предварительные проходы чистовой операции снимают припуск получисто: подача не выше 0,2 мм/об.
    const rm = modeOf(ctx, from, 'rough', {
      stock: finish ? Math.max(0.5, stock - 0.3) : stock,
      skin: !finish && Math.abs(from - ctx.bar.d) < 0.01,
      sMax: finish ? 0.2 : 0,
    });
    // Обороты чистового перехода — по диаметру до прохода: D в формуле n = 1000·V / (π·D).
    const fm = finish ? modeOf(ctx, from, 'finish', { stock: Math.min(stock, 0.4), grind: toGrind, dMin: target }) : rm;
    let cuts = shopPassPlan(from, target, rm.t, finish ? Math.min(stock, fm.t || 0.3) : 0, finish ? 0 : 2.5);
    // План проходов округляет глубину. Скорость считают по фактической глубине прохода.
    let roughMode = rm;
    let finMode = fm;
    if (!finish && cuts.length && Math.abs(cuts[0].t - rm.t) > 0.02) {
      roughMode = modeOf(ctx, from, 'rough', {
        stock: cuts[0].t,
        skin: Math.abs(from - ctx.bar.d) < 0.01,
      });
      // Если станок не держит укрупнённый проход, вернуть дробление по фактической глубине.
      if (cuts[0].t > roughMode.t + 0.08) {
        cuts = shopPassPlan(from, target, roughMode.t, 0);
        roughMode = modeOf(ctx, from, 'rough', {
          stock: cuts[0].t,
          skin: Math.abs(from - ctx.bar.d) < 0.01,
        });
      }
    }
    if (finish && cuts.length && Math.abs(cuts[cuts.length - 1].t - fm.t) > 0.02) {
      finMode = modeOf(ctx, from, 'finish', { stock: cuts[cuts.length - 1].t, grind: toGrind, dMin: target });
    }
    cuts.forEach((c, k) => {
      const last = finish && k === cuts.length - 1;
      c.s = last ? finMode.s : roughMode.s;
      c.n = last ? finMode.n : roughMode.n;
    });
    const L = len > 0 ? len : 20;

    let line = 'Точить поверхность с ' + dia(from) + ' до ' + dia(target);
    if (len > 0) {
      if (atFree) line += ' на длине ' + smartFmt(!finish && !atChuck ? r2(len - SHOULDER_ALLOW) : len) + ' мм от торца у задней бабки.';
      else if (zNear != null && zFar != null) line += ' на участке ' + smartFmt(zNear) + '…' + smartFmt(zFar) + ' мм от торца у задней бабки.';
      else line += ' на длине ' + smartFmt(len) + ' мм.';
    } else line += '.';
    const lim = st.dLimits;
    const tight = lim && lim.max - lim.min >= 0.009;
    if (!finish) {
      line += ' Оставить под чистовую ' + smartFmt(r2((target - hold) / 2)) + ' мм на сторону';
      line += atChuck ? '.' : ' и ' + smartFmt(SHOULDER_ALLOW) + ' мм по торцу уступа.';
    } else {
      if (!atChuck && zFar != null) line += ' Подрезать уступ, выдержать размер ' + smartFmt(zFar) + ' мм от торца.';
      const shoulder = ctx.free ? steps[a - 1] : steps[b];
      if (!atChuck && shoulder && shoulder.fillet > 0) line += ' В углу уступа — галтель R' + smartFmt(shoulder.fillet) + '.';
      if (toGrind) line += ' Припуск под шлифование ' + smartFmt(grinding) + ' мм на сторону.';
    }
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
      const raGot = raByFeed(finMode.s, ctx.cut.noseR);
      if (raGot > 0) note += (note ? ' ' : '') + 'Расчётная шероховатость Ra ' + smartFmt(raGot) + ' при S ' + smartFmt(finMode.s) + ' (резец с R' + smartFmt(ctx.cut.noseR || 0.4) + ').';
    }
    const fromShoulder = !atFree;
    addCard(ctx, {
      kind: 'turn',
      phase: finish ? 'finish' : 'rough',
      title: finish ? 'Точить ' + dia(target) + ' начисто' : 'Точить ' + dia(target) + ' начерно',
      line,
      tool:
        'резец проходной упорный φ = 90°' +
        (fromShoulder && atChuck && steps[near + (ctx.free ? 1 : -1)].d > s.d ? ' левый' : '') +
        ', ' +
        toolGrade(metal),
      check,
      note,
      warn,
      stepIndex: i,
      ...(finish ? finMode : roughMode),
      t: cuts.length ? cuts[cuts.length - 1].t : finMode.t,
      cuts,
      passes: cuts.length,
      cutMin: cuts.reduce((sum, c) => sum + passMin(L + 2, c.n, c.s) + 0.1, 0),
      aux: 0.3,
      len,
      x: {
        atChuck,
        allow: r2((target - hold) / 2),
        heatNext: !finish && ctx.heatAfterRough,
        toGrind,
        tight: finish && tight && !toGrind,
        thread: finish && !!(s.thread && s.thread.d > 0),
        fillet: finish && !atChuck && (ctx.free ? steps[a - 1] : steps[b]) ? (ctx.free ? steps[a - 1] : steps[b]).fillet || 0 : 0,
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
    const c = steps[i].chamfer;
    if (c && c.c > 0) chamferCard(ctx, c, i, 'на поверхности ' + dia(steps[i].d));
  }
  const c = ctx.free ? part.chamferRight : part.chamferLeft;
  const i = ctx.free ? steps.length - 1 : 0;
  // Пока стоит задний центр, торец у задней бабки до оси не подрезать: останется след центра.
  if (c && c.c > 0 && !(ctx.cut.flex && ctx.cut.flex.center)) chamferCard(ctx, c, i, 'на торце у задней бабки, ' + dia(steps[i].d));
}

function threadCards(ctx) {
  if (ctx.threadsDone) return;
  ctx.threadsDone = true;
  for (const i of shopTurnOrder(ctx.part)) {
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

// Второй установ: торец у патрона и его фаска недоступны, пока за них держат деталь.
function secondEnd(ctx) {
  if (ctx.endDone) return;
  ctx.endDone = true;
  const { bar, steps, part } = ctx;
  const i = ctx.free ? 0 : steps.length - 1;
  const c = ctx.free ? part.chamferLeft : part.chamferRight;
  const freeI = ctx.free ? steps.length - 1 : 0;
  const freeCh = ctx.free ? part.chamferRight : part.chamferLeft;
  const freeAfterCenter = !!(ctx.cut.flex && ctx.cut.flex.center && freeCh && freeCh.c > 0);
  if (!(bar.stub > 0.05) && !(c && c.c > 0) && !needSecondCenter(ctx) && !freeAfterCenter) return;
  if (freeAfterCenter) {
    addCard(ctx, {
      kind: 'pull',
      phase: 'setup',
      title: 'Отвести задний центр',
      line: 'Отвести пиноль и снять центр. На свободном торце остаётся след центрового отверстия.',
      tool: 'центр вращающийся, задняя бабка',
      check: 'центр отведён, торец свободен',
      aux: 0.3,
    });
    chamferCard(ctx, freeCh, freeI, 'на свободном торце, ' + dia(steps[freeI].d));
  }
  if (!(bar.stub > 0.05) && !(c && c.c > 0) && !needSecondCenter(ctx)) return;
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
      'Отвести центр' +
      (ctx.lunetOn ? ', снять люнет' : '') +
      ', раскрепить деталь и развернуть. Закрепить за обработанную поверхность ' +
      dia(ctx.cur[base]) +
      (grip > 0 ? ' на длине ' + smartFmt(grip) + ' мм' : '') +
      ' в сырых кулачках или разрезной втулке. Тонкие ступени за кулачками не зажимать.',
    tool: 'кулачки сырые или втулка разрезная',
    check: 'радиальное биение у торца не более 0,03 мм, индикатор ИЧ-10',
    aux: 1.5,
  });
  ctx.lunetOn = false;
  if (bar.stub > 0.05) {
    const m = modeOf(ctx, ctx.bar.d, 'face', { stock: bar.stub });
    const passes = Math.ceil(bar.stub / m.t - 0.02);
    addCard(ctx, {
      kind: 'length',
      phase: 'finish',
      title: 'Подрезать торец в размер ' + smartFmt(bar.partL),
      line:
        'Снять технологический припуск ' +
        smartFmt(bar.stub) +
        ' мм за ' +
        whyPasses(passes) +
        ', выдержать общую длину ' +
        smartFmt(bar.partL) +
        ' мм.',
      tool: 'резец подрезной отогнутый, ' + toolGrade(ctx.metal),
      check: 'длина ' + smartFmt(bar.partL) + ' мм, штангенциркуль ШЦ-II',
      ...m,
      passes,
      cutMin: passes * (passMin(bar.d / 2 + 2, m.n, m.s) + 0.1),
      aux: 0.4,
    });
  }
  if (needSecondCenter(ctx)) centerCard(ctx, true);
  if (c && c.c > 0) chamferCard(ctx, c, i, 'на втором торце, ' + dia(steps[i].d));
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
      ', положение уступов и фаски. Осмотреть поверхность: рисок и огранки быть не должно.',
    tool: 'микрометр МК, штангенциркули ШЦ-I и ШЦ-II, образцы шероховатости',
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
  } else if (op.kind === 'inspect') {
    addCard(ctx, {
      ...base,
      title: 'Контроль готовой детали',
      line:
        'Проверить по чертежу: диаметры, линейные размеры, фаски' +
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
  const cut = resolveCut(part);
  const free = freeEndIsRight(part);
  const len = (i) => (solved.steps[i] && solved.steps[i].len > 0 ? solved.steps[i].len : 0);
  // Расстояние от свободного торца до ближней (far = false) или дальней границы ступени.
  const off = (i, far) => {
    let z = 0;
    const seq = free ? steps.map((s, k) => steps.length - 1 - k) : steps.map((s, k) => k);
    for (const k of seq) {
      if (k === i && !far) return r2(z);
      if (!len(k)) return null;
      z += len(k);
      if (k === i) return r2(z);
    }
    return null;
  };
  const ctx = {
    part, steps, solved, analysis, bar, cut, free, len, off,
    metal: analysis.metal,
    cards: [],
    cur: steps.map(() => bar.d),
    op: { no: '', title: '', i: -1 },
    roughAllow: 0,
    heatAfterRough: false,
    grind: ops.some((o) => o.kind === 'grind') ? analysis.allow.grind || 0.25 : 0,
    lunetOn: false, threadsDone: false, endDone: false,
  };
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
        turnCards(ctx, finish, heatAfterRough ? analysis.allow.rough : analysis.allow.finish);
        if (finish) {
          extraCards(ctx);
          if (threadOp < 0) threadCards(ctx);
        }
      } else threadCards(ctx);
      const threadNext = threadOp === i + 1 && hasThread;
      if (i >= lastTurn && !threadNext && !ctx.endDone) {
        secondEnd(ctx);
        selfCheck(ctx);
      }
      return;
    }
    if (!OFF_ROLE[op.kind]) return;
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
  const mine = (cards || []).filter((c) => c.role === (role || 'turner'));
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
