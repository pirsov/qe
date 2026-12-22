// Навигатор «Начать точить»: учебный порядок вала на Иж 1И611П
// (Покровский / типовой ТП: торец → центр → большой Ø → меньший → канавка → фаска → резьба).

import { solve, smartFmt, resolveCut, raWill } from './model.js';
import { ensureTech, analyzeTech, barStock } from './route.js';
import { threadLabel } from './threads.js';
import { izhModeText, IZH_NAME } from './izh.js';

const CHUCK_STUB = 5;

const PHASE_NAME = {
  setup: 'Установ',
  center: 'Центры',
  rough: 'Черновая',
  heat: 'Термо',
  finish: 'Чистовая',
  extra: 'Фаски и резьба',
  check: 'Контроль',
};

export function shopPhaseName(phase) {
  return PHASE_NAME[phase] || '';
}

function shopBar(analysis) {
  const geom = analysis.geom || {};
  const raw = barStock(geom, analysis.allow);
  const d = raw.d || geom.Dmax || 0;
  const partL = geom.L || 0;
  const len = Math.max(raw.len || 0, partL > 0 ? partL + CHUCK_STUB : 0);
  return { d, len, partL, stub: CHUCK_STUB };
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
  });
}

function withMode(row, cut, d, kind, extraHint) {
  const m = izhModeText(cut, d, kind);
  const pitch = extraHint && extraHint.pitch;
  const mm = pitch ? izhModeText({ ...cut, pitch }, d, kind) : m;
  let h = mm.hint || '';
  if (/центр/i.test(row.hint || '')) h = h.replace(/ · поставь задний центр/g, '');
  const bits = [row.hint, h].filter(Boolean);
  return { ...row, mode: mm.mode, hint: bits.join(' · ') };
}

function linkShop(cards) {
  for (let i = 0; i < cards.length; i++) {
    const n = cards[i + 1];
    cards[i].next = n ? (n.title + (n.size ? ' ' + n.size : '')).trim() : '';
  }
  return cards;
}

function emitLunet(cards, analysis, phase, nom) {
  if (!needLunet(analysis)) return;
  if (cards.some((c) => c.kind === 'lunet')) return;
  pushCard(cards, {
    kind: 'lunet',
    phase,
    title: 'Люнет на шейку',
    size: nom > 0 ? 'Ø' + smartFmt(nom) : '',
    line: 'Вылет больше 10 диаметров. Бабка одна шейку не удержит. Поставь люнет до прохода.',
    why: 'По учебнику длинный вал (L/D больше 10) точат с люнетом — иначе отжим и огранка.',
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
    let line = '';
    if (len > 0) line += 'длина ' + smartFmt(len);
    if (rough && allow > 0) {
      line += (line ? ' · ' : '') + 'начерно, оставь ' + smartFmt(allow) + ' на сторону';
    } else {
      line += (line ? ' · ' : '') + 'держи ' + smartFmt(nom);
    }
    pushCard(
      cards,
      withMode(
        {
          kind: 'turn',
          phase,
          title: rough ? 'Точи начерно' : 'Точи в размер',
          size: 'Ø' + smartFmt(shown),
          line,
          why: large
            ? 'Сначала больший Ø, пока заготовка жёсткая. Так обрабатывают ступенчатый вал.'
            : 'Меньший Ø проточить с хвоста. За шейку не перехватывать — уведёт и не даст точности.',
          hint: large
            ? 'сначала крупный Ø. Не перехватывай, бабка на месте'
            : 'проточить с хвоста. За тонкую шейку не зажимай — уведёт',
          stepIndex: i,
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
    let line = 'Ø дна ' + smartFmt(s.groove.d);
    if (s.groove.width > 0) line += ', ширина ' + smartFmt(s.groove.width);
    pushCard(
      cards,
      withMode(
        {
          kind: 'groove',
          phase: 'extra',
          title: 'Канавка',
          size: 'Ø' + smartFmt(s.groove.d),
          line,
          why: 'Канавку после цилиндра этой ступени, до фаски и резьбы.',
          hint: '',
          stepIndex: i,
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
          title: 'Фаска',
          size: smartFmt(s.chamfer.c) + '×' + smartFmt(s.chamfer.ang || 45) + '°',
          line: 'на уступе Ø' + smartFmt(nom),
          why: 'Фаска после цилиндра, до резьбы. Иначе сбег резьбы сорвёт.',
          hint: '',
          stepIndex: i,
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
          line: 'левый торец',
          why: 'Фаски торцев после цилиндров, до резьбы.',
          hint: '',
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
          line: 'правый торец',
          why: 'Фаски торцев после цилиндров, до резьбы.',
          hint: '',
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
    let tline = 'по шейке Ø' + smartFmt(nom);
    if (s.thread.len > 0) tline += ', длина ' + smartFmt(s.thread.len);
    pushCard(
      cards,
      withMode(
        {
          kind: 'thread',
          phase: 'extra',
          title: 'Резьба',
          size: threadLabel(s.thread),
          line: tline,
          why: 'Резьба последней среди токарных. Шаг с ходового винта, не с коробки подач.',
          hint: 'плашка / резец',
          stepIndex: i,
        },
        cut,
        s.thread.d || nom,
        'thread',
        { pitch: s.thread.pitch }
      )
    );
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
      line: 'Снимите чертёж или наберите Ø. Потом снова «Навигатор».',
      why: 'Без диаметров навигатору нечего вести.',
      hint: '',
    });
    return linkShop(cards);
  }
  const solved = solve(part);
  const analysis = analyzeTech(part);
  const bar = shopBar(analysis);
  const cut = cutWithCenter(part);
  const tech = ensureTech(part);
  const ops = tech.ops || [];
  const hasHeat = ops.some((o) => o.kind === 'heat');
  const clamp = shopClamp(bar);
  const barD = bar.d || (analysis.geom && analysis.geom.Dmax) || 20;
  const dHold = dMaxOf(part);
  const thinChuck = chuckOnThin(part);

  pushCard(cards, {
    kind: 'clamp',
    phase: 'setup',
    title: 'Зажми на ' + clamp.nD + 'Ø',
    size: clamp.mm ? smartFmt(clamp.mm) + ' мм' : '',
    line:
      'Пруток Ø' +
      smartFmt(barD) +
      '. В кулачках ' +
      clamp.nD +
      ' диаметра. На ' +
      smartFmt(bar.stub) +
      ' мм не зажимаю — вырвет.',
    why: 'Зажим на 2–3 диаметра заготовки. Короткий остаток 5 мм учебник не считает зажимом.',
    hint: clamp.nD >= 3 ? '3Ø лучше, чем 2Ø' : 'Короткий пруток — хотя бы 2Ø',
  });
  pushCard(
    cards,
    withMode(
      {
        kind: 'face',
        phase: 'center',
        title: 'Подрежь торец',
        size: 'Ø' + smartFmt(barD),
        line: 'Свободный конец. Пока в кулачках ' + clamp.nD + 'Ø.',
        why: 'Сначала торец свободного конца, пока пруток ещё полный в кулачках.',
        hint: '',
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
        title: 'Центровочное А3',
        size: 'А3',
        line: 'Ø3,15. Потом бабка в это отверстие.',
        why: 'Центровочное по ГОСТ 14034 до бабки. Без отверстия задний центр не поставить.',
        hint: '',
      },
      cut,
      3.15,
      'center'
    )
  );
  pushCard(cards, {
    kind: 'pull',
    phase: 'center',
    title: 'Вытяни, зажми ' + smartFmt(bar.stub) + ' мм',
    size: smartFmt(bar.stub) + ' мм',
    line:
      'Ослабь кулачки, вытяни на ' +
      smartFmt(bar.partL) +
      ', зажми остаток ' +
      smartFmt(bar.stub) +
      ' мм. Бабка в центр, подпри торец. Без бабки 5 мм не держат.',
    why: 'Длинное точат в центрах. Вылет в размер детали, остаток под кулачки и упор бабкой.',
    hint: IZH_NAME + ' · точить только с центром',
  });
  pushCard(cards, {
    kind: 'hold',
    phase: 'center',
    title: thinChuck ? 'Переложи в патрон' : 'Не перехватывай',
    size: dHold > 0 ? 'Ø' + smartFmt(dHold) + ' к патрону' : '',
    line: thinChuck
      ? 'Сейчас тонкий в кулачках — так не точи. Переложи: Ø' +
        smartFmt(dHold) +
        ' в патрон, тонкий под бабку. Потом крупный Ø, шейку с хвоста. На шейку не перехватывай — выгнет.'
      : 'Большой диаметр в кулачках, тонкий под бабкой. Сначала точи крупный Ø, потом шейку с хвоста. Если зажать за мелкий и точить большой — выгнет, точности не будет.',
    why: 'Жёсткость вала: большой Ø в патроне. Перехват на шейку — брак по биению.',
    hint: 'один установ, бабка на месте',
  });

  if (part.hole && part.hole.d > 0) {
    pushCard(
      cards,
      withMode(
        {
          kind: 'drill',
          phase: 'center',
          title: 'Сверли',
          size: 'Ø' + smartFmt(part.hole.d),
          line: part.hole.through
            ? 'сквозное'
            : part.hole.depth > 0
              ? 'глубина ' + smartFmt(part.hole.depth)
              : '',
          why: 'Осевое сверление с бабки после центровочного, пока наружное ещё не тонкое.',
          hint: '',
        },
        cut,
        part.hole.d,
        'drill'
      )
    );
  }

  const turnOps = ops.filter((o) => o.kind === 'turn');
  let emittedRough = false;
  for (const op of ops) {
    if (op.kind === 'stock') continue;
    if (op.kind === 'turn') {
      const rough = /черн/.test(op.title || '');
      if (!hasHeat && turnOps.length > 1 && rough) continue;
      if (rough) emittedRough = true;
      emitCylinders(cards, part, solved, analysis, !!(hasHeat && rough), cut, bar);
      if (!(hasHeat && rough)) emitExtras(cards, part, solved, cut);
      continue;
    }
    if (op.kind === 'heat') {
      pushCard(cards, {
        kind: 'stop',
        phase: 'heat',
        title: 'Стой — термо',
        size: op.title ? op.title.replace(/^Термическая,\s*/i, '') : 'термо',
        line: 'Сдай на термо. Дальше не точи.',
        why: 'Черновая до термо, чистовая после. Иначе после улучшения размер и биение уйдут.',
        hint: 'После термо — правка, потом чистовая',
      });
      continue;
    }
    if (op.kind === 'bench') {
      pushCard(cards, {
        kind: 'wait',
        phase: 'heat',
        title: 'Правка',
        size: '',
        line: 'Слесарю. Сам не гни. Потом чистовая.',
        why: 'После термо вал ведёт. Правка, затем чистовые проходы.',
        hint: '',
      });
      continue;
    }
    if (op.kind === 'drill') continue;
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

  if (!cards.some((c) => c.kind === 'check')) {
    pushCard(cards, {
      kind: 'check',
      phase: 'check',
      title: 'Проверь',
      size: 'готово',
      line: 'Ø, длины, фаски' + (steps.some((s) => s.thread) ? ', резьбу' : '') + '. Середина поля.',
      why: 'Контроль по середине поля допуска. Ra — с чистовой подачи, не с черновой.',
      hint: '',
    });
  }
  const last = cards[cards.length - 1];
  if (last && last.kind === 'check') {
    const line = raWill(resolveCut(part));
    if (line && last.line && last.line.indexOf('Ra') < 0) last.line += ' ' + line + '.';
  }
  return linkShop(cards);
}
