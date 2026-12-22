// Карточки «Начать точить» для универсала: что точить сейчас, без маршрута и термо.

import { solve, smartFmt, resolveCut, raWill } from './model.js';
import { ensureTech, analyzeTech, barStock } from './route.js';
import { threadLabel } from './threads.js';
import { izhModeText } from './izh.js';

const CHUCK_STUB = 5;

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

function pushCard(cards, row) {
  cards.push({
    id: 'c' + (cards.length + 1),
    kind: row.kind || 'turn',
    title: row.title || 'Точи',
    size: row.size || '',
    line: row.line || '',
    mode: row.mode || '',
    hint: row.hint || '',
    stepIndex: row.stepIndex == null ? -1 : row.stepIndex,
  });
}

function withMode(row, cut, d, kind, extraHint) {
  const m = izhModeText(cut, d, kind);
  const pitch = extraHint && extraHint.pitch;
  const mm = pitch
    ? izhModeText({ ...cut, pitch }, d, kind)
    : m;
  let h = mm.hint || '';
  if (/центр/i.test(row.hint || '')) h = h.replace(/ · поставь задний центр/g, '');
  const bits = [row.hint, h].filter(Boolean);
  return { ...row, mode: mm.mode, hint: bits.join(' · ') };
}

function emitTurns(cards, part, solved, analysis, rough, cut, bar) {
  const steps = part.steps || [];
  const n = steps.length;
  if (!n) return;
  const allow = rough ? analysis.allow.rough : 0;
  const dMax = dMaxOf(part);
  const order = shopTurnOrder(part);
  for (const i of order) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!st || !st.machined) continue;
    const hold = holdOf(solved, i);
    const len = stepLen(solved, i);
    if (!(hold > 0) && !(s.d > 0)) continue;
    const nom = hold != null ? hold : s.d;
    const shown = rough && allow > 0 ? Math.round((nom + 2 * allow) * 10) / 10 : nom;
    const useCut = rough ? capRough(cut, bar && bar.d, shown) : cut;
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
          title: rough ? 'Точи начерно' : 'Точи в размер',
          size: 'Ø' + smartFmt(shown),
          line,
          hint:
            dMax > 0 && nom >= dMax - 0.05
              ? 'сначала крупный Ø. Не перехватывай, бабка на месте'
              : 'проточить с хвоста. За тонкую шейку не зажимай — уведёт',
          stepIndex: i,
        },
        useCut,
        shown,
        rough ? 'rough' : 'finish'
      )
    );
    if (s.chamfer && s.chamfer.c > 0 && !rough) {
      pushCard(
        cards,
        withMode(
          {
            kind: 'chamfer',
            title: 'Фаска',
            size: smartFmt(s.chamfer.c) + '×' + smartFmt(s.chamfer.ang || 45) + '°',
            line: 'на уступе Ø' + smartFmt(nom),
            hint: '',
            stepIndex: i,
          },
          cut,
          nom,
          'chamfer'
        )
      );
    }
    if (s.thread && s.thread.d > 0 && !rough) {
      let tline = 'по шейке Ø' + smartFmt(nom);
      if (s.thread.len > 0) tline += ', длина ' + smartFmt(s.thread.len);
      pushCard(
        cards,
        withMode(
          {
            kind: 'thread',
            title: 'Резьба',
            size: threadLabel(s.thread),
            line: tline,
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
  if (part.chamferLeft && part.chamferLeft.c > 0 && !rough) {
    const d = holdOf(solved, 0) || steps[0] && steps[0].d;
    pushCard(
      cards,
      withMode(
        {
          kind: 'chamfer',
          title: 'Фаска слева',
          size: smartFmt(part.chamferLeft.c) + '×' + smartFmt(part.chamferLeft.ang || 45) + '°',
          line: 'левый торец',
          hint: '',
        },
        cut,
        d,
        'chamfer'
      )
    );
  }
  if (part.chamferRight && part.chamferRight.c > 0 && !rough) {
    const lastI = steps.length - 1;
    const d = holdOf(solved, lastI) || steps[lastI] && steps[lastI].d;
    pushCard(
      cards,
      withMode(
        {
          kind: 'chamfer',
          title: 'Фаска справа',
          size: smartFmt(part.chamferRight.c) + '×' + smartFmt(part.chamferRight.ang || 45) + '°',
          line: 'правый торец',
          hint: '',
        },
        cut,
        d,
        'chamfer'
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
      title: 'Нет ступеней',
      size: '',
      line: 'Снимите чертёж или наберите Ø. Потом снова «Начать точить».',
      hint: '',
    });
    return cards;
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

  pushCard(cards, {
    kind: 'clamp',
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
    hint: clamp.nD >= 3 ? '3Ø лучше, чем 2Ø' : 'Короткий пруток — хотя бы 2Ø',
  });
  pushCard(
    cards,
    withMode(
      {
        kind: 'face',
        title: 'Подрежь торец',
        size: 'Ø' + smartFmt(barD),
        line: 'Свободный конец. Пока в кулачках ' + clamp.nD + 'Ø.',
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
        title: 'Центровочное А3',
        size: 'А3',
        line: 'Ø3,15. Потом бабка в это отверстие.',
        hint: '',
      },
      cut,
      3.15,
      'center'
    )
  );
  pushCard(cards, {
    kind: 'pull',
    title: 'Вытяни, зажми ' + smartFmt(bar.stub) + ' мм',
    size: smartFmt(bar.stub) + ' мм',
    line:
      'Ослабь кулачки, вытяни на ' +
      smartFmt(bar.partL) +
      ', зажми остаток ' +
      smartFmt(bar.stub) +
      ' мм. Бабка в центр, подпри торец. Без бабки 5 мм не держат.',
    hint: 'Иж 1И611П · точить только с центром',
  });
  const dHold = dMaxOf(part);
  const thinChuck = chuckOnThin(part);
  pushCard(cards, {
    kind: 'hold',
    title: thinChuck ? 'Переложи в патрон' : 'Не перехватывай',
    size: dHold > 0 ? 'Ø' + smartFmt(dHold) + ' к патрону' : '',
    line: thinChuck
      ? 'Сейчас тонкий в кулачках — так не точи. Переложи: Ø' +
        smartFmt(dHold) +
        ' в патрон, тонкий под бабку. Потом крупный Ø, шейку с хвоста. На шейку не перехватывай — выгнет.'
      : 'Большой диаметр в кулачках, тонкий под бабкой. Сначала точи крупный Ø, потом шейку с хвоста. Если зажать за мелкий и точить большой — выгнет, точности не будет.',
    hint: 'один установ, бабка на месте',
  });

  const turnOps = ops.filter((o) => o.kind === 'turn');
  let emittedRough = false;
  for (const op of ops) {
    if (op.kind === 'stock') continue;
    if (op.kind === 'turn') {
      const rough = /черн/.test(op.title || '');
      if (!hasHeat && turnOps.length > 1 && rough) continue;
      if (rough) emittedRough = true;
      emitTurns(cards, part, solved, analysis, !!(hasHeat && rough), cut, bar);
      continue;
    }
    if (op.kind === 'heat') {
      pushCard(cards, {
        kind: 'stop',
        title: 'Стой — термо',
        size: op.title ? op.title.replace(/^Термическая,\s*/i, '') : 'термо',
        line: 'Сдай на термо. Дальше не точи.',
        hint: 'После термо — правка, потом чистовая',
      });
      continue;
    }
    if (op.kind === 'bench') {
      pushCard(cards, {
        kind: 'wait',
        title: 'Правка',
        size: '',
        line: 'Слесарю. Сам не гни. Потом чистовая.',
        hint: '',
      });
      continue;
    }
    if (op.kind === 'drill' && part.hole && part.hole.d > 0) {
      pushCard(
        cards,
        withMode(
          {
            kind: 'drill',
            title: 'Сверли',
            size: 'Ø' + smartFmt(part.hole.d),
            line: part.hole.through
              ? 'сквозное'
              : part.hole.depth > 0
                ? 'глубина ' + smartFmt(part.hole.depth)
                : '',
            hint: '',
          },
          cut,
          part.hole.d,
          'drill'
        )
      );
      continue;
    }
    if (op.kind === 'inspect') {
      pushCard(cards, {
        kind: 'check',
        title: 'Проверь',
        size: 'готово',
        line: 'Ø, длины, фаски' + (steps.some((s) => s.thread) ? ', резьбу' : '') + '. Середина поля.',
        hint: '',
      });
    }
  }

  if (!turnOps.length) emitTurns(cards, part, solved, analysis, false, cut, bar);
  if (!emittedRough && hasHeat && !cards.some((c) => c.kind === 'turn')) {
    emitTurns(cards, part, solved, analysis, true, cut, bar);
  }

  if (!cards.some((c) => c.kind === 'check')) {
    pushCard(cards, {
      kind: 'check',
      title: 'Проверь',
      size: 'готово',
      line: 'Сверь с чертежом. Середина поля.',
      hint: '',
    });
  }
  const last = cards[cards.length - 1];
  if (last && last.kind === 'check') {
    const line = raWill(resolveCut(part));
    if (line && last.line && last.line.indexOf('Ra') < 0) last.line += ' ' + line + '.';
  }
  return cards;
}
