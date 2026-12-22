// Навигатор: как точить вал на Иж, по цеховому порядку
// (торец → центр → толстый → тонкий → канавка → фаска → резьба).

import { solve, smartFmt, resolveCut, raWill } from './model.js';
import { ensureTech, analyzeTech, resolveBar } from './route.js';
import { threadLabel } from './threads.js';
import { izhPickMode, IZH_NAME } from './izh.js';

const CHUCK_STUB = 5;

const PHASE_NAME = {
  setup: 'Зажать',
  center: 'Центр',
  rough: 'Черновая',
  heat: 'Термо',
  finish: 'Чистовая',
  extra: 'Фаски',
  send: 'Сдать',
  check: 'Проверка',
};

function holeIsLatheAxial(h) {
  if (!h || !(h.d > 0)) return false;
  if (h.n > 1) return false;
  if (h.offset > 0) return false;
  return true;
}

export function shopPhaseName(phase) {
  return PHASE_NAME[phase] || '';
}

function shopBar(part, analysis) {
  const geom = analysis.geom || {};
  const raw = resolveBar(part, geom, analysis.allow);
  const d = raw.d || geom.Dmax || 0;
  const partL = geom.L || 0;
  const stub = CHUCK_STUB;
  const len = raw.len > 0 ? raw.len : partL > 0 ? partL + stub : 0;
  return { d, len, partL, stub, issues: raw.issues || [] };
}

function shopClamp(bar) {
  const d = bar.d;
  if (!(d > 0)) return { nD: 3, mm: 0 };
  const room = 20;
  const three = Math.round(3 * d * 10) / 10;
  const two = Math.round(2 * d * 10) / 10;
  if (bar.len >= three + room) return { nD: 3, mm: three };
  return { nD: 2, mm: two };
}

function cutWithCenter(part) {
  if (part.settings && part.settings.backCenter) return resolveCut(part);
  return resolveCut({
    ...part,
    settings: { ...(part.settings || {}), backCenter: true },
  });
}

function capRough(cut, barD, targetD) {
  if (!(barD > 0) || !(targetD > 0) || !(cut && cut.doc > 0)) return cut;
  const leave = (barD - targetD) / 2;
  if (leave >= 0.15 && cut.doc > leave + 0.04) {
    return { ...cut, doc: Math.round(leave * 10) / 10 };
  }
  return cut;
}

function stepLen(solved, i) {
  const st = solved.steps[i];
  if (!st || st.len == null) return null;
  return st.len;
}

function holdOf(solved, i) {
  const st = solved.steps[i];
  if (!st) return null;
  return st.dHold != null ? st.dHold : null;
}

function shopTurnOrder(part) {
  const steps = (part && part.steps) || [];
  const idx = [];
  for (let i = 0; i < steps.length; i++) idx.push(i);
  idx.sort((a, b) => {
    const da = steps[a] && steps[a].d > 0 ? steps[a].d : 0;
    const db = steps[b] && steps[b].d > 0 ? steps[b].d : 0;
    if (db !== da) return db - da;
    return a - b;
  });
  return idx;
}

function dMaxOf(part) {
  let m = 0;
  for (const s of (part && part.steps) || []) {
    if (s && s.d > m) m = s.d;
  }
  return m;
}

function isLargeStep(s, dMax) {
  return !!(s && s.d > 0 && s.d >= dMax - 0.05);
}

function chuckOnThin(part) {
  const steps = (part && part.steps) || [];
  if (steps.length < 2) return false;
  const right = part.settings && part.settings.chuck === 'right';
  const chuckI = right ? steps.length - 1 : 0;
  const freeI = right ? 0 : steps.length - 1;
  const dChuck = steps[chuckI] && steps[chuckI].d > 0 ? steps[chuckI].d : 0;
  const dFree = steps[freeI] && steps[freeI].d > 0 ? steps[freeI].d : 0;
  return dChuck > 0 && dFree > dChuck + 0.05;
}

function needLunet(analysis) {
  const g = (analysis && analysis.geom) || {};
  const L = g.L || 0;
  const d = g.Dmin || 0;
  return d > 0 && L / d >= 10;
}

function pushCard(cards, row) {
  cards.push({
    id: 'c' + (cards.length + 1),
    kind: row.kind || 'turn',
    phase: row.phase || 'finish',
    title: row.title || 'Точи',
    size: row.size || '',
    line: row.line || '',
    mode: row.mode || '',
    hint: row.hint || '',
    why: row.why || '',
    next: '',
    stepIndex: row.stepIndex == null ? -1 : row.stepIndex,
    n: row.n || 0,
    s: row.s || 0,
    t: row.t || 0,
    axis: row.axis || '',
    pitch: row.pitch || 0,
    maxed: !!row.maxed,
    cutLen: row.cutLen || 0,
    fromD: row.fromD || 0,
    toD: row.toD || 0,
    passes: row.passes || 0,
    min: row.min || 0,
    aux: row.aux || 0,
    cutMin: row.cutMin || 0,
    off: !!row.off,
    role: row.role || '',
    cuts: row.cuts || [],
  });
}

function withMode(row, cut, d, kind, extraHint) {
  const pitch = extraHint && extraHint.pitch;
  const mm = izhPickMode(pitch ? { ...cut, pitch } : cut, d, kind);
  let h = mm.hint || '';
  if (/центр/i.test(row.hint || '')) h = h.replace(/ · поставь задний центр/g, '');
  const bits = [row.hint, h].filter(Boolean);
  return {
    ...row,
    mode: mm.mode,
    hint: bits.join(' · '),
    n: mm.n,
    s: mm.s,
    t: mm.t,
    axis: mm.axis,
    pitch: mm.pitch || pitch || 0,
    maxed: mm.maxed,
  };
}

function linkShop(cards) {
  for (let i = 0; i < cards.length; i++) {
    const n = cards[i + 1];
    if (!n) {
      cards[i].next = '';
      continue;
    }
    let t = n.title || '';
    const sz = n.size || '';
    if (sz && t.indexOf(sz) < 0) t = (t + ' ' + sz).trim();
    cards[i].next = t;
  }
  return cards;
}

function emitLunet(cards, analysis, phase, nom) {
  if (!needLunet(analysis)) return;
  if (cards.some((c) => c.kind === 'lunet')) return;
  pushCard(cards, {
    kind: 'lunet',
    phase,
    title: 'Поставь люнет',
    size: nom > 0 ? 'Ø' + smartFmt(nom) : '',
    line:
      'Шейка длинная, одной бабки мало. Люнет до прохода — иначе уведёт и пойдёт огранка.',
    why: 'Тонкое и длинное без опоры гнёт. Люнет ставишь один раз, дальше точишь как есть.',
    hint: IZH_NAME,
  });
}

function emitCylinders(cards, part, solved, analysis, rough, cut, bar) {
  const steps = part.steps || [];
  if (!steps.length) return;
  const allow = rough ? analysis.allow.rough : 0;
  const dMax = dMaxOf(part);
  const phase = rough ? 'rough' : 'finish';
  for (const i of shopTurnOrder(part)) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!st || !st.machined) continue;
    const hold = holdOf(solved, i);
    const len = stepLen(solved, i);
    if (!(hold > 0) && !(s.d > 0)) continue;
    const nom = hold != null ? hold : s.d;
    const shown = rough && allow > 0 ? Math.round((nom + 2 * allow) * 10) / 10 : nom;
    const useCut = rough ? capRough(cut, bar && bar.d, shown) : cut;
    const large = isLargeStep(s, dMax);
    if (!large) emitLunet(cards, analysis, phase, nom);
    const barD = bar && bar.d > 0 ? bar.d : shown;
    const fromD = rough ? barD : shown + 2 * ((analysis.allow && analysis.allow.finish) || 0.4);
    const cutLen = (len > 0 ? len : 20) + 3;
    let line = '';
    if (rough && allow > 0) {
      line =
        'Сними до Ø' +
        smartFmt(shown) +
        (len > 0 ? ', длина ' + smartFmt(len) : '') +
        '. Начерно, оставь ' +
        smartFmt(allow) +
        ' на сторону — чистовую после' +
        (analysis.heat ? ' термо' : '') +
        '.';
    } else {
      const b = st.dLimits;
      const lenTxt = len > 0 ? ', длина ' + smartFmt(len) : '';
      line = 'Держи Ø' + smartFmt(nom) + lenTxt + '.';
      if (b && Math.abs(b.max - b.min) >= 0.009) {
        line += ' Поле ' + smartFmt(b.min) + '…' + smartFmt(b.max) + '.';
        if (Math.abs(nom - b.nom) >= 0.005) {
          line += ' Номинал ' + smartFmt(b.nom) + ' на краю — туда не садись.';
        }
      }
      line += ' Идеал — середина поля.';
    }
    pushCard(
      cards,
      withMode(
        {
          kind: 'turn',
          phase,
          title: rough ? 'Точи начерно' : large ? 'Точи в размер' : 'Проточи шейку',
          size: 'Ø' + smartFmt(shown),
          line,
          why: large
            ? 'Сначала толстый, пока пруток жёсткий. Шейку потом, с хвоста.'
            : 'Тонкий снимай от бабки. За шейку не зажимай — погнёт, биение не выберешь.',
          hint: '',
          stepIndex: i,
          cutLen,
          fromD,
          toD: shown,
        },
        useCut,
        shown,
        rough ? 'rough' : 'finish'
      )
    );
  }
}

function emitExtras(cards, part, solved, cut) {
  const steps = part.steps || [];
  const order = shopTurnOrder(part);
  for (const i of order) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!s || !s.groove || !(s.groove.d > 0)) continue;
    const nom = holdOf(solved, i) || (st && st.dHold) || s.d;
    let line = 'Прорежь после диаметра. Ø дна ' + smartFmt(s.groove.d);
    if (s.groove.width > 0) line += ', ширина ' + smartFmt(s.groove.width);
    line += '. До фаски и резьбы.';
    pushCard(
      cards,
      withMode(
        {
          kind: 'groove',
          phase: 'extra',
          title: 'Прорежь канавку',
          size: 'Ø' + smartFmt(s.groove.d),
          line,
          why: 'Канавку на готовом цилиндре. Если раньше — диаметр уйдёт, резьбу сорвёт.',
          hint: '',
          stepIndex: i,
          cutLen: s.groove.width > 0 ? s.groove.width + 4 : 8,
          fromD: nom || s.d,
          toD: s.groove.d,
        },
        cut,
        nom || s.groove.d,
        'rough'
      )
    );
  }
  for (const i of order) {
    const s = steps[i];
    if (!s || !s.chamfer || !(s.chamfer.c > 0)) continue;
    const nom = holdOf(solved, i) || s.d;
    pushCard(
      cards,
      withMode(
        {
          kind: 'chamfer',
          phase: 'extra',
          title: 'Сними фаску',
          size: smartFmt(s.chamfer.c) + '×' + smartFmt(s.chamfer.ang || 45) + '°',
          line: 'На уступе Ø' + smartFmt(nom) + '. До резьбы — иначе заход сорвёт.',
          why: 'Фаска после диаметра, перед резьбой. Так всегда на валу.',
          hint: '',
          stepIndex: i,
          cutLen: 10,
          toD: nom,
        },
        cut,
        nom,
        'chamfer'
      )
    );
  }
  if (part.chamferLeft && part.chamferLeft.c > 0) {
    const d = holdOf(solved, 0) || (steps[0] && steps[0].d);
    pushCard(
      cards,
      withMode(
        {
          kind: 'chamfer',
          phase: 'extra',
          title: 'Фаска слева',
          size: smartFmt(part.chamferLeft.c) + '×' + smartFmt(part.chamferLeft.ang || 45) + '°',
          line: 'Левый торец. Цилиндры уже в размер.',
          why: 'Торцевые фаски после проходов, до резьбы.',
          hint: '',
          cutLen: 10,
          toD: d,
        },
        cut,
        d,
        'chamfer'
      )
    );
  }
  if (part.chamferRight && part.chamferRight.c > 0) {
    const lastI = steps.length - 1;
    const d = holdOf(solved, lastI) || (steps[lastI] && steps[lastI].d);
    pushCard(
      cards,
      withMode(
        {
          kind: 'chamfer',
          phase: 'extra',
          title: 'Фаска справа',
          size: smartFmt(part.chamferRight.c) + '×' + smartFmt(part.chamferRight.ang || 45) + '°',
          line: 'Правый торец. Цилиндры уже в размер.',
          why: 'Торцевые фаски после проходов, до резьбы.',
          hint: '',
          cutLen: 10,
          toD: d,
        },
        cut,
        d,
        'chamfer'
      )
    );
  }
  for (const i of order) {
    const s = steps[i];
    if (!s || !s.thread || !(s.thread.d > 0)) continue;
    const nom = holdOf(solved, i) || s.d;
    let tline = 'По шейке Ø' + smartFmt(nom);
    if (s.thread.len > 0) tline += ', длина ' + smartFmt(s.thread.len);
    tline += '. Шаг с ходового винта, коробку подач не трогай.';
    pushCard(
      cards,
      withMode(
        {
          kind: 'thread',
          phase: 'extra',
          title: 'Нарежь резьбу',
          size: threadLabel(s.thread),
          line: tline,
          why: 'Резьба последняя. Сначала диаметр, канавка, фаска — потом витки.',
          hint: 'плашка или резец',
          stepIndex: i,
          cutLen: (s.thread.len > 0 ? s.thread.len : nom > 0 ? 12 : 20) + 2,
          toD: s.thread.d || nom,
        },
        cut,
        s.thread.d || nom,
        'thread',
        { pitch: s.thread.pitch }
      )
    );
  }
}

function emitOffMachine(cards, part, ops) {
  const hs = [];
  if (part.hole && part.hole.d > 0 && !holeIsLatheAxial(part.hole)) hs.push(part.hole);
  for (const h of (part && part.holes) || []) {
    if (h && h.d > 0) hs.push(h);
  }
  if (hs.length) {
    const size = hs
      .map((h) => (h.n > 1 ? h.n + '×Ø' : 'Ø') + smartFmt(h.d) + (h.note || ''))
      .join(', ');
    pushCard(cards, {
      kind: 'send',
      phase: 'send',
      title: 'Сдай на сверлилку',
      size,
      line:
        'Не на Иж. После чистовой, иначе уведёт. ' +
        size +
        (hs.some((h) => h.offset > 0) ? ', от торца ' + smartFmt(hs.find((h) => h.offset > 0).offset) : '') +
        '.',
      why: 'Поперечные отверстия — на сверлильном, база уже в размер. До обточки не сверли.',
      hint: 'разметка или кондуктор',
    });
  }
  if (part.slots && part.slots.n > 0) {
    let line = 'Не на Иж. Пазы после токарки, база — чистовой цилиндр. ' + part.slots.n + ' паза';
    if (part.slots.ang > 0) line += ', ' + smartFmt(part.slots.ang) + '°';
    if (part.slots.r > 0) line += ', R' + smartFmt(part.slots.r);
    line += '.';
    pushCard(cards, {
      kind: 'send',
      phase: 'send',
      title: 'Сдай на фрезу',
      size: part.slots.n + ' паза',
      line,
      why: 'Пазы не точат. Сначала шейка в размер, потом фреза.',
      hint: '',
    });
  }
}

export function shopTurnPlan(part) {
  const cards = [];
  const steps = (part && part.steps) || [];
  if (!steps.length) {
    pushCard(cards, {
      kind: 'wait',
      phase: 'check',
      title: 'Нет ступеней',
      size: '',
      line: 'Сними чертёж или набери диаметры. Потом снова открой навигатор.',
      why: 'Без размеров нечего точить.',
      hint: '',
    });
    return linkShop(cards);
  }
  const solved = solve(part);
  const analysis = analyzeTech(part);
  const bar = shopBar(part, analysis);
  const cut = cutWithCenter(part);
  const tech = ensureTech(part);
  const ops = tech.ops || [];
  const hasHeat = ops.some((o) => o.kind === 'heat');
  const clamp = shopClamp(bar);
  const barD = bar.d || (analysis.geom && analysis.geom.Dmax) || 20;
  const dHold = dMaxOf(part);
  const thinChuck = chuckOnThin(part);
  const nDWord = clamp.nD >= 3 ? 'три диаметра' : 'два диаметра';

  pushCard(cards, {
    kind: 'clamp',
    phase: 'setup',
    title: 'Зажми пруток',
    size: clamp.mm ? smartFmt(clamp.mm) + ' мм' : '',
    line:
      'Пруток Ø' +
      smartFmt(barD) +
      (bar.len > 0 ? ' × ' + smartFmt(bar.len) : '') +
      '. Кулачки на ' +
      (clamp.mm ? smartFmt(clamp.mm) + ' мм' : nDWord) +
      ' — это ' +
      nDWord +
      '. На ' +
      smartFmt(bar.stub) +
      ' мм пока не зажимай, вырвет.',
    why: bar.issues && bar.issues.length
      ? bar.issues[0]
      : 'Сначала глубоко: торец и центр. Пятёрку оставишь, когда бабка уже в лунке.',
    hint: clamp.nD >= 3 ? 'три диаметра лучше двух' : 'пруток короткий — хотя бы два диаметра',
  });
  pushCard(
    cards,
    withMode(
      {
        kind: 'face',
        phase: 'center',
        title: 'Подрежь торец',
        size: 'Ø' + smartFmt(barD),
        line: 'Свободный конец. Пруток ещё сидит глубоко в кулачках — сейчас самое время.',
        why: 'Пока зажим полный, торец не бьёт. Потом вытянешь — уже поздно ловить плоскость.',
        hint: '',
        cutLen: barD / 2 + 3,
        fromD: barD,
      },
      cut,
      barD,
      'face'
    )
  );
  pushCard(
    cards,
    withMode(
      {
        kind: 'drill',
        phase: 'center',
        title: 'Засверли центр',
        size: 'А3',
        line: 'Лунка Ø3,15. В неё потом сядет задний центр бабки.',
        why: 'Без лунки бабку не поставишь. Центр сверлишь, пока пруток ещё полный.',
        hint: '',
        cutLen: 8,
      },
      cut,
      3.15,
      'center'
    )
  );
  pushCard(cards, {
    kind: 'pull',
    phase: 'center',
    title: 'Вытяни и подпри бабкой',
    size: smartFmt(bar.stub) + ' мм в кулачках',
    line:
      'Ослабь кулачки, вытяни на ' +
      smartFmt(bar.partL) +
      ' мм. В патроне оставь ' +
      smartFmt(bar.stub) +
      ' мм и сразу подпри бабкой в лунку. Без бабки пятёрка не держит.',
    why: 'Длинное точат в центрах. Сначала глубокий зажим — торец и лунка, потом вытяжка под бабку.',
    hint: IZH_NAME + ' · точить только с центром',
  });
  pushCard(cards, {
    kind: 'hold',
    phase: 'center',
    title: thinChuck ? 'Переложи: толстый в кулачки' : 'Толстый в патроне',
    size: dHold > 0 ? 'Ø' + smartFmt(dHold) : '',
    line: thinChuck
      ? 'Сейчас в кулачках тонкий — так не точи. Переложи: Ø' +
        smartFmt(dHold) +
        ' в патрон, тонкий на бабку. Потом толстый, шейку с хвоста. За шейку не зажимай — погнёт.'
      : 'Ø' +
        smartFmt(dHold) +
        ' в кулачках, тонкий на бабку. Так и оставь на всю работу. За шейку не перекладывай — погнёт, биение не выберешь.',
    why: 'Вал точат от жёсткого к тонкому. Толстый в патроне держит, тонкий снимаешь с хвоста.',
    hint: 'один зажим, бабка на месте',
  });

  if (part.hole && holeIsLatheAxial(part.hole)) {
    pushCard(
      cards,
      withMode(
        {
          kind: 'drill',
          phase: 'center',
          title: 'Сверли',
          size: 'Ø' + smartFmt(part.hole.d),
          line: part.hole.through
            ? 'Сквозное. Сверли с бабки, пока снаружи ещё толстый.'
            : part.hole.depth > 0
              ? 'Глубина ' + smartFmt(part.hole.depth) + '. Пока снаружи ещё толстый.'
              : 'Сверли с бабки, пока снаружи ещё толстый.',
          why: 'Отверстие после лунки, до тонкой обточки. Иначе сверло уведёт по тонкому.',
          hint: '',
          cutLen: part.hole.through
            ? (analysis.geom && analysis.geom.L) || 40
            : part.hole.depth > 0
              ? part.hole.depth
              : 20,
          toD: part.hole.d,
        },
        cut,
        part.hole.d,
        'drill'
      )
    );
  }

  const turnOps = ops.filter((o) => o.kind === 'turn');
  const willGrind = ops.some((o) => o.kind === 'grind');
  let emittedRough = false;
  for (const op of ops) {
    if (op.kind === 'stock') continue;
    if (op.kind === 'turn') {
      const rough = /черн/.test(op.title || '');
      if (!hasHeat && turnOps.length > 1 && rough) continue;
      if (rough) emittedRough = true;
      emitCylinders(cards, part, solved, analysis, !!(hasHeat && rough), cut, bar);
      if (!(hasHeat && rough) && !willGrind) emitExtras(cards, part, solved, cut);
      continue;
    }
    if (op.kind === 'heat') {
      pushCard(cards, {
        kind: 'stop',
        phase: 'heat',
        title: 'Сдай на термо',
        size: op.title ? op.title.replace(/^Термическая,\s*/i, '') : 'термо',
        line: 'Сними со станка и сдай. Дальше не точи — после печи размер уйдёт.',
        why: 'Черновую снял, чистовую после термо. На готовом размере вал поведёт.',
        hint: 'После термо — правка, потом чистовая',
      });
      continue;
    }
    if (op.kind === 'bench') {
      pushCard(cards, {
        kind: 'wait',
        phase: 'heat',
        title: 'Отдай на правку',
        size: '',
        line: 'После печи поведёт. Слесарю. Сам кувалдой не правь. Потом чистовая.',
        why: 'Сначала ось, потом чистовые проходы. Иначе выберешь биение в размер.',
        hint: '',
      });
      continue;
    }
    if (op.kind === 'drill' || op.kind === 'mill' || op.kind === 'thread') continue;
    if (op.kind === 'grind') {
      if (!cards.some((c) => c.kind === 'grind')) {
        pushCard(cards, {
          kind: 'grind',
          phase: 'send',
          title: 'Сдай на шлифовку',
          size: '',
          line: 'Шейки, если чистовая не вывела биение. После правки, до резьбы.',
          why: 'Тонкая шейка после термо гуляет. Шлиф снимет то, что токарка не держит.',
          hint: '',
        });
      }
      if (!cards.some((c) => c.phase === 'extra')) emitExtras(cards, part, solved, cut);
      continue;
    }
    if (op.kind === 'inspect') continue;
  }

  if (!turnOps.length) {
    emitCylinders(cards, part, solved, analysis, false, cut, bar);
    emitExtras(cards, part, solved, cut);
  }
  if (!emittedRough && hasHeat && !cards.some((c) => c.kind === 'turn')) {
    emitCylinders(cards, part, solved, analysis, true, cut, bar);
  }
  if (!cards.some((c) => c.phase === 'extra')) {
    const hasFinish = cards.some((c) => c.kind === 'turn' && c.phase === 'finish');
    if (hasFinish) emitExtras(cards, part, solved, cut);
  }

  emitOffMachine(cards, part, ops);

  if (!cards.some((c) => c.kind === 'check')) {
    pushCard(cards, {
      kind: 'check',
      phase: 'check',
      title: 'Промерь',
      size: '',
      line:
        'Диаметры, длины, фаски' +
        (steps.some((s) => s.thread) ? ', резьбу' : '') +
        '. Середина поля — это идеал. Край допуска не сдавай.',
      why: 'Чистота — с чистовой подачи. Черновой след не считается.',
      hint: '',
    });
  }
  const last = cards[cards.length - 1];
  if (last && last.kind === 'check') {
    const line = raWill(resolveCut(part));
    if (line && last.line && last.line.indexOf('Ra') < 0) last.line += ' ' + line + '.';
  }
  fillShopTime(cards);
  return linkShop(cards);
}

export const SHOP_ROLES = [
  { id: 'turner', name: 'Токарь' },
  { id: 'heat', name: 'Термист' },
  { id: 'bench', name: 'Слесарь' },
  { id: 'grind', name: 'Шлифовщик' },
  { id: 'drill', name: 'Сверловщик' },
  { id: 'mill', name: 'Фрезеровщик' },
  { id: 'inspect', name: 'Контролёр' },
];

export function shopRoleName(id) {
  const r = SHOP_ROLES.find((x) => x.id === id);
  return r ? r.name : 'Токарь';
}

export function shopCardView(card, role) {
  const c = { ...(card || {}), off: false };
  if (role === 'heat' && c.kind === 'stop') {
    c.title = 'Улучшение';
    c.size = '';
    c.line =
      'Прими после черновой. Дальше токарю не отдавай — после печи размер уйдёт, сначала правка.';
  } else if (role === 'bench' && c.kind === 'wait') {
    c.title = 'Прави вал';
    c.line = 'После печи поведёт. Прави по центрам. Сам кувалдой на коленке не бей. Потом чистовая токарю.';
  } else if (role === 'grind' && c.kind === 'grind') {
    c.title = 'Шлифуй шейки';
    c.line = 'После правки, до резьбы. Токарная чистовая биение не вывела.';
  } else if (role === 'drill' && c.kind === 'send') {
    c.title = 'Сверли';
    c.line = (c.line || '').replace(/^Не на Иж\.\s*/i, 'После чистовой токарки. ');
  } else if (role === 'mill' && c.kind === 'send') {
    c.title = 'Фрезеруй пазы';
    c.line = (c.line || '').replace(/^Не на Иж\.\s*/i, 'После токарки, база — чистовой цилиндр. ');
  }
  return c;
}

export function shopRoleGenitive(id) {
  const map = {
    turner: 'токаря',
    heat: 'термиста',
    bench: 'слесаря',
    grind: 'шлифовщика',
    drill: 'сверловщика',
    mill: 'фрезеровщика',
    inspect: 'контролёра',
  };
  return map[id] || 'токаря';
}

export function shopRoleOf(card) {
  const k = card && card.kind;
  if (k === 'stop') return 'heat';
  if (k === 'wait') return 'bench';
  if (k === 'grind') return 'grind';
  if (k === 'send') {
    if (/фрез/i.test((card && card.title) || '')) return 'mill';
    return 'drill';
  }
  if (k === 'check') return 'inspect';
  return 'turner';
}

export function shopCardsFor(cards, role) {
  const id = role || 'turner';
  if (id === 'turner') {
    return (cards || []).filter((c) => shopRoleOf(c) === 'turner' || c.kind === 'check');
  }
  return (cards || []).filter((c) => shopRoleOf(c) === id);
}

export function shopPassPlan(fromD, toD, t) {
  const cuts = [];
  if (!(fromD > 0) || !(toD > 0) || fromD <= toD + 0.02 || !(t > 0)) return cuts;
  let d = Math.round(fromD * 100) / 100;
  const end = Math.round(toD * 100) / 100;
  let guard = 0;
  while (d > end + 0.02 && guard++ < 60) {
    const next = Math.round(Math.max(end, d - 2 * t) * 100) / 100;
    const took = Math.round(((d - next) / 2) * 100) / 100;
    if (!(took > 0) || next >= d) break;
    cuts.push({ from: d, to: next, t: took });
    d = next;
  }
  return cuts;
}

function szomWord(n) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m100 >= 11 && m100 <= 14) return n + ' съёмов';
  if (m10 === 1) return n + ' съём';
  if (m10 >= 2 && m10 <= 4) return n + ' съёма';
  return n + ' съёмов';
}

export function shopPassText(cuts) {
  if (!cuts || !cuts.length) return '';
  const t0 = cuts[0].t;
  const chain = [cuts[0].from]
    .concat(cuts.map((c) => c.to))
    .map((d) => 'Ø' + smartFmt(d))
    .join(' → ');
  const same = cuts.every((c) => Math.abs(c.t - t0) < 0.015);
  if (same) {
    return 'Каждый съём ' + smartFmt(t0) + ' на сторону, ' + szomWord(cuts.length) + '. ' + chain + '.';
  }
  return (
    'Съёмы ' +
    cuts.map((c) => smartFmt(c.t)).join(', ') +
    ' на сторону. ' +
    chain +
    '.'
  );
}

const SHOP_AUX = {
  clamp: 1,
  face: 0.25,
  drill: 0.5,
  pull: 1,
  hold: 0.3,
  lunet: 1.2,
  turn: 0.3,
  groove: 0.4,
  chamfer: 0.25,
  thread: 1,
  stop: 20,
  wait: 5,
  grind: 10,
  send: 6,
  check: 1.2,
};

function shopMachineMin(n, s, len, passes) {
  if (!(n > 0) || !(s > 0) || !(len > 0)) return 0;
  const p = Math.max(1, passes || 1);
  return (len * p) / (n * s) + 0.1 * (p - 1);
}

function fillShopTime(cards) {
  for (const c of cards) {
    c.role = shopRoleOf(c);
    c.off = c.role !== 'turner' && c.kind !== 'check';
    let passes = 1;
    let len = c.cutLen || 0;
    let feed = c.s;
    const t = c.t > 0 ? c.t : 0.3;
    if (c.kind === 'turn' || c.kind === 'groove') {
      c.cuts = shopPassPlan(c.fromD, c.toD, t);
      if (c.cuts.length) {
        passes = c.cuts.length;
        const extra = shopPassText(c.cuts);
        if (extra && c.line && c.line.indexOf('съём') < 0) c.line += ' ' + extra;
      } else if (c.fromD > 0 && c.toD > 0 && c.fromD > c.toD + 0.05) {
        passes = Math.max(1, Math.ceil((c.fromD - c.toD) / (2 * t) - 1e-6));
      }
    } else if (c.kind === 'face') {
      passes = 2;
      if (!(len > 0)) len = (c.fromD || 20) / 2 + 3;
    } else if (c.kind === 'thread') {
      const d = c.toD || 10;
      passes = Math.max(6, Math.min(14, Math.round(d * 0.7)));
      feed = c.pitch > 0 ? c.pitch : 1;
      if (!(len > 0)) len = 16;
    } else if (c.kind === 'chamfer') {
      if (!(len > 0)) len = 8;
    } else if (c.kind === 'drill' && /центр/i.test(c.title || '')) {
      if (!(len > 0)) len = 8;
    }
    c.passes = passes;
    let machine = 0;
    let aux = SHOP_AUX[c.kind] != null ? SHOP_AUX[c.kind] : 0.4;
    if (c.kind === 'send' && /фрез/i.test(c.title || '')) aux = 10;
    if (c.kind === 'send' && /сверл/i.test(c.title || '')) aux = 5;
    if (c.role === 'turner' || c.kind === 'check') {
      machine = shopMachineMin(c.n, feed, len, passes);
    } else {
      machine = 0;
    }
    c.aux = aux;
    c.cutMin = machine;
    c.min = machine + aux;
  }
}

export function fmtShopTime(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 1) return 'меньше минуты';
  if (m < 60) return m + ' мин';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? h + ' ч ' + r + ' мин' : h + ' ч';
}

export function shopTimeOf(cards, role) {
  const mine = shopCardsFor(cards, role || 'turner');
  let cut = 0;
  let aux = 0;
  for (const c of mine) {
    cut += c.cutMin || 0;
    aux += c.aux || 0;
  }
  return { cut, aux, lathe: cut + aux, off: false, role: role || 'turner' };
}

export function shopJob(part, role) {
  const cards = shopTurnPlan(part);
  const analysis = analyzeTech(part);
  const bar = shopBar(part, analysis);
  const who = role || 'turner';
  const mine = shopCardsFor(cards, who);
  return {
    cards,
    mine,
    time: shopTimeOf(cards, who),
    metal: analysis.metal,
    bar,
    drawing: (part && part.drawing) || {},
    machine: IZH_NAME,
    heat: analysis.heat,
    role: who,
  };
}
