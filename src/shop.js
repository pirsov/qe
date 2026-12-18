// Карточки «Начать точить» для универсала: что точить сейчас, без маршрута и термо.

import { solve, smartFmt, stepOrder, resolveCut, raWill } from './model.js';
import { ensureTech, analyzeTech } from './route.js';
import { threadLabel } from './threads.js';
import { izhModeText } from './izh.js';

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

function fromTail(part) {
  return !part.settings || part.settings.chuck !== 'right';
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

function emitTurns(cards, part, solved, analysis, rough, cut) {
  const steps = part.steps || [];
  const n = steps.length;
  if (!n) return;
  const allow = rough ? analysis.allow.rough : 0;
  const tail = fromTail(part);
  const order = stepOrder(part);
  for (const i of order) {
    const s = steps[i];
    const st = solved.steps[i];
    if (!st || !st.machined) continue;
    const hold = holdOf(solved, i);
    const len = stepLen(solved, i);
    if (!(hold > 0) && !(s.d > 0)) continue;
    const nom = hold != null ? hold : s.d;
    const shown = rough && allow > 0 ? Math.round((nom + 2 * allow) * 10) / 10 : nom;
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
          hint: tail ? 'с хвоста' : 'со стороны патрона',
          stepIndex: i,
        },
        cut,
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
  const cut = resolveCut(part);
  const tech = ensureTech(part);
  const ops = tech.ops || [];
  const hasHeat = ops.some((o) => o.kind === 'heat');
  const tail = fromTail(part);

  const chuckD = analysis.geom && analysis.geom.Dmax;
  pushCard(
    cards,
    withMode(
      {
        kind: 'face',
        title: tail ? 'Зажми, подрежь хвост' : 'Зажми, подрежь у патрона',
        size: chuckD ? 'Ø' + smartFmt(chuckD) : '',
        line: tail
          ? 'Большой Ø в патроне. Подрежь торец с хвоста.'
          : 'Тонкий в патроне. Подрежь торец у патрона.',
        hint: analysis.geom && analysis.geom.slender >= 6 ? 'Задний центр' : '',
      },
      cut,
      chuckD || 20,
      'face'
    )
  );

  const turnOps = ops.filter((o) => o.kind === 'turn');
  let emittedRough = false;
  for (const op of ops) {
    if (op.kind === 'stock') continue;
    if (op.kind === 'turn') {
      const rough = /черн/.test(op.title || '');
      if (!hasHeat && turnOps.length > 1 && rough) continue;
      if (rough) emittedRough = true;
      emitTurns(cards, part, solved, analysis, !!(hasHeat && rough), cut);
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

  if (!turnOps.length) emitTurns(cards, part, solved, analysis, false, cut);
  if (!emittedRough && hasHeat && !cards.some((c) => c.kind === 'turn')) {
    emitTurns(cards, part, solved, analysis, true, cut);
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
