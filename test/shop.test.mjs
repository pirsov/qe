import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto, exampleShaft130, newStep } from '../src/model.js';
import {
  shopTurnPlan,
  shopJob,
  fmtShopTime,
  shopPassPlan,
  shopPassText,
  shopCardsFor,
  shopTimeOf,
} from '../src/shop.js';
import { izhPickN, izhPickS, IZH_N } from '../src/izh.js';

test('универсал на стали 45: начерно, стой термо, чистовая', () => {
  const cards = shopTurnPlan(exampleFromPhoto());
  const kinds = cards.map((c) => c.kind);
  assert.equal(kinds[0], 'clamp');
  assert.ok(cards.some((c) => c.kind === 'face'));
  assert.ok(cards.some((c) => c.kind === 'pull' && /5 мм/.test(c.size)));
  assert.ok(cards.some((c) => /Засверли центр/.test(c.title)));
  assert.ok(cards.some((c) => c.kind === 'turn' && /12,9/.test(c.size)));
  assert.ok(cards.some((c) => c.kind === 'stop'));
  assert.ok(cards.some((c) => c.kind === 'wait'));
  assert.ok(cards.some((c) => c.kind === 'turn' && /10,5/.test(c.size) && /держи/i.test(c.line)));
  assert.ok(cards.some((c) => /Ra/.test((c.hint || '') + (c.line || '') + (c.mode || ''))));
  assert.equal(cards[cards.length - 1].kind, 'check');
  assert.ok(
    !cards.some((c) =>
      /G71|G96|L\/D|учебник|ГОСТ 14034|Установ|м\/мин|льдинк/.test(
        (c.line || '') + (c.hint || '') + (c.title || '') + (c.why || '') + (c.mode || '')
      )
    )
  );
});

test('Иж 1И611П: обороты из коробки, подача из таблицы', () => {
  assert.equal(IZH_N[0], 20);
  assert.equal(IZH_N[IZH_N.length - 1], 2000);
  assert.equal(izhPickN(150, 40).n, 1250);
  assert.equal(izhPickN(150, 5).n, 2000);
  assert.equal(izhPickN(150, 5).maxed, true);
  assert.equal(izhPickS(0.18, 'z', false).s, 0.16);
  assert.equal(izhPickS(0.18, 'z', false, 'up').s, 0.2);
  assert.equal(izhPickS(0.05, 'z', true).s, 0.05);
  assert.equal(izhPickN(150, 70).n, 630);
  assert.equal(izhPickN(150, 70, 'up').n, 800);
  const cards = shopTurnPlan(exampleFromPhoto());
  const face = cards.find((c) => c.kind === 'face');
  assert.ok(face);
  assert.match(face.mode, /скорость /);
  assert.match(face.mode, /подача Иж поперёк /);
  assert.match(face.hint, /Иж/);
  const ctr = cards.find((c) => /Засверли центр/.test(c.title));
  assert.ok(ctr);
  assert.match(ctr.mode, /скорость /);
  assert.match(ctr.mode, /подача Иж /);
  assert.doesNotMatch(ctr.mode, /\bn |\bS /);
  const fin = cards.find((c) => c.kind === 'turn' && /10,5/.test(c.size) && /держи/i.test(c.line));
  assert.ok(fin);
  assert.match(fin.mode, /скорость 2000/);
  assert.match(fin.mode, /съём 0,3/);
  assert.match(fin.mode, /подача Иж /);
  assert.match(fin.line, /середина поля/);
  assert.match(fin.hint, /коробка до 2000|Иж/);
  assert.ok(fin.cuts && fin.cuts.length >= 1);
});

test('на Ø40 Иж ставит 1250, не 2000', () => {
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
  const cards = shopTurnPlan(p);
  const turn = cards.find((c) => c.kind === 'turn');
  assert.ok(turn);
  assert.match(turn.mode, /скорость 1250/);
  assert.match(turn.mode, /подача Иж /);
  assert.doesNotMatch(turn.mode, /макс/);
});

test('Ст3 пруток: зажим 3Ø, вытяжка на 5 мм, бабка, обороты Иж', () => {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = 'st3';
  p.settings.backCenter = true;
  p.tech = {
    auto: false,
    ops: [
      { id: 't1', kind: 'turn', title: 'Токарная черновая' },
      { id: 't2', kind: 'turn', title: 'Токарная чистовая' },
    ],
  };
  const a = newStep(p);
  a.d = 19;
  a.lenMode = 'rest';
  const b = newStep(p);
  b.d = 10;
  b.len = 84;
  b.lenMode = 'draw';
  p.steps.push(a, b);
  p.overall = { len: 130, lenDec: 0 };
  const cards = shopTurnPlan(p);
  const clamp = cards[0];
  assert.equal(clamp.kind, 'clamp');
  assert.match(clamp.title, /Зажми пруток/);
  assert.match(clamp.line, /три диаметр/);
  assert.match(clamp.line, /не зажимай/);
  const pull = cards.find((c) => c.kind === 'pull');
  assert.ok(pull);
  assert.match(pull.size, /5 мм/);
  assert.match(pull.line, /бабк/i);
  const d19 = cards.find((c) => c.kind === 'turn' && /19/.test(c.size));
  const d10 = cards.find((c) => c.kind === 'turn' && /Ø10\b/.test(c.size) && /держи/i.test(c.line));
  assert.ok(d19);
  assert.ok(d10);
  assert.match(d19.mode, /скорость 2000/);
  assert.match(d19.mode, /подача Иж /);
  assert.match(d10.mode, /скорость 2000/);
  assert.match(d10.hint, /Иж/);
  const finishTurns = cards.filter((c) => c.kind === 'turn' && /держи/i.test(c.line));
  const i19 = finishTurns.findIndex((c) => /Ø19/.test(c.size));
  const i10 = finishTurns.findIndex((c) => /Ø10\b/.test(c.size));
  assert.ok(i19 >= 0 && i10 >= 0 && i19 < i10);
  assert.ok(cards.some((c) => c.kind === 'hold' && /Толстый в патроне/.test(c.title)));
  assert.match(d19.why, /толстый/i);
  assert.match(d10.why, /не зажимай/);
  assert.ok(!cards.some((c) => /перехватись|переверни|зажать за шейку/.test((c.title || '') + (c.line || '') + (c.hint || ''))));
  assert.ok(!cards.some((c) => /G71|G96|L\/D|учебник|Установ/.test(c.line + c.hint + c.title + (c.why || '') + (c.mode || ''))));
});

test('Точить: мелкий в списке первым — всё равно сначала крупный Ø', () => {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = 'st3';
  p.settings.backCenter = true;
  p.tech = { auto: false, ops: [{ id: 't1', kind: 'turn', title: 'Токарная чистовая' }] };
  const thin = newStep(p);
  thin.d = 10;
  thin.len = 84;
  thin.lenMode = 'draw';
  const fat = newStep(p);
  fat.d = 19;
  fat.lenMode = 'rest';
  p.steps.push(thin, fat);
  p.overall = { len: 130, lenDec: 0 };
  const cards = shopTurnPlan(p);
  const turns = cards.filter((c) => c.kind === 'turn');
  assert.match(turns[0].size, /Ø19/);
  assert.match(turns[1].size, /Ø10/);
  const hold = cards.find((c) => c.kind === 'hold');
  assert.ok(hold);
  assert.match(hold.title, /Переложи|Толстый в патроне/);
  assert.match(hold.line, /Переложи|тонкий/);
});

test('Ø18,3 с полем 0,14 всё равно крупный первым, не с хвоста', () => {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = 'st45';
  p.settings.backCenter = true;
  p.settings.chuck = 'left';
  const a = newStep(p);
  a.d = 18.3;
  a.dDec = 1;
  a.tol = { es: 0, ei: -0.14, dec: 2 };
  a.lenMode = 'rest';
  const b = newStep(p);
  b.d = 10.5;
  b.dDec = 1;
  b.tol = { es: 0, ei: -0.1, dec: 1 };
  b.len = 85;
  b.lenMode = 'draw';
  b.lenComputed = true;
  p.steps.push(a, b);
  p.overall = { len: 130, lenDec: 0, tol: { es: 0, ei: -0.2, dec: 1 } };
  const cards = shopTurnPlan(p);
  const hold = cards.find((c) => c.kind === 'hold');
  assert.ok(hold);
  assert.match(hold.title, /Толстый в патроне/);
  assert.match(hold.size, /Ø18,3/);
  const fat = cards.find((c) => c.kind === 'turn' && /18/.test(c.size) && /держи/i.test(c.line));
  const neck = cards.find((c) => c.kind === 'turn' && /10/.test(c.size) && /держи/i.test(c.line));
  assert.ok(fat);
  assert.ok(neck);
  assert.match(fat.size, /18,23/);
  assert.match(fat.line, /18,16|18,3/);
  assert.match(fat.line, /середина поля/);
  assert.match(fat.line, /съём/);
  assert.match(fat.why, /толстый/i);
  assert.doesNotMatch(fat.why, /с хвоста, от бабки/);
  assert.match(neck.why, /не зажимай/);
  const turns = cards.filter((c) => c.kind === 'turn' && /держи/i.test(c.line));
  assert.ok(cards.indexOf(fat) < cards.indexOf(neck));
  assert.ok(turns.length >= 2);
});

test('навигатор: учебный порядок вала, почему и дальше', () => {
  const cards = shopTurnPlan(exampleFromPhoto());
  const kinds = cards.map((c) => c.kind);
  const iClamp = kinds.indexOf('clamp');
  const iFace = kinds.indexOf('face');
  const iA3 = cards.findIndex((c) => /Засверли центр/.test(c.title));
  const iPull = kinds.indexOf('pull');
  const iHold = kinds.indexOf('hold');
  const iRough = cards.findIndex((c) => c.kind === 'turn' && /начерно/.test(c.title));
  const iHeat = kinds.indexOf('stop');
  const iFin = cards.findIndex((c) => c.kind === 'turn' && /держи/i.test(c.line));
  const iCheck = kinds.lastIndexOf('check');
  assert.ok(iClamp < iFace && iFace < iA3 && iA3 < iPull && iPull < iHold);
  assert.ok(iHold < iRough && iRough < iHeat && iHeat < iFin && iFin < iCheck);
  assert.ok(cards.every((c) => c.phase && c.why));
  assert.ok(cards.slice(0, -1).every((c) => c.next));
  assert.match(cards[0].next, /Подрежь торец Ø22/);
  assert.doesNotMatch(cards[0].next, /Ø22 Ø22/);
  assert.equal(cards[0].phase, 'setup');
  assert.match(cards[0].title, /Зажми пруток/);
  assert.equal(cards[iA3].phase, 'center');
  assert.equal(cards[iRough].phase, 'rough');
  assert.equal(cards[iHeat].phase, 'heat');
  assert.equal(cards[iFin].phase, 'finish');
  assert.equal(cards[iCheck].phase, 'check');
  const lunet = cards.find((c) => c.kind === 'lunet');
  assert.ok(lunet);
  assert.ok(kinds.indexOf('lunet') < iRough || kinds.indexOf('lunet') < iFin);
});

test('навигатор: канавка и фаска после цилиндров, резьба в конце', () => {
  const p = emptyPart();
  p.settings.backCenter = true;
  p.settings.metal = 'st3';
  p.tech = { auto: false, ops: [{ id: 't1', kind: 'turn', title: 'Токарная чистовая' }] };
  const a = newStep(p);
  a.d = 19;
  a.lenMode = 'rest';
  a.chamfer = { c: 1, cDec: 0, ang: 45, angDec: 0 };
  const b = newStep(p);
  b.d = 10;
  b.len = 40;
  b.lenMode = 'draw';
  b.thread = { family: 'M', d: 10, pitch: 1.5, side: 'ext', hand: 'rh' };
  b.groove = { d: 8, width: 3, offset: 2, from: 'right' };
  p.steps.push(a, b);
  p.overall = { len: 80, lenDec: 0 };
  const cards = shopTurnPlan(p);
  const turns = cards.filter((c) => c.kind === 'turn');
  const lastCyl = Math.max(...cards.map((c, i) => (c.kind === 'turn' ? i : -1)));
  const grooveI = cards.findIndex((c) => c.kind === 'groove');
  const chamI = cards.findIndex((c) => c.kind === 'chamfer');
  const thI = cards.findIndex((c) => c.kind === 'thread');
  assert.ok(turns.length >= 2);
  assert.ok(grooveI > lastCyl);
  assert.ok(chamI > lastCyl);
  assert.ok(thI > chamI && thI > grooveI);
  assert.equal(cards[grooveI].phase, 'extra');
  assert.equal(cards[thI].phase, 'extra');
});

test('нержавейка без термо — точить в размер, без стой', () => {
  const p = exampleFromPhoto();
  p.settings.metal = '12x18';
  p.tech = { ops: [], auto: true };
  const cards = shopTurnPlan(p);
  assert.ok(!cards.some((c) => c.kind === 'stop'));
  const turns = cards.filter((c) => c.kind === 'turn');
  assert.ok(turns.length >= 1);
  assert.ok(turns.every((c) => /10,5/.test(c.size)));
});

test('навигатор берёт пруток с ввода Ø21×135', () => {
  const p = exampleShaft130();
  p.settings.barD = 21;
  p.settings.barL = 135;
  const cards = shopTurnPlan(p);
  const clamp = cards[0];
  assert.equal(clamp.kind, 'clamp');
  assert.match(clamp.line, /Ø21/);
  assert.match(clamp.line, /135/);
  const face = cards.find((c) => c.kind === 'face');
  assert.match(face.size, /Ø21/);
});

test('вал 130: поперечные отверстия не с бабки, фреза и шлиф после токарки', () => {
  const p = exampleShaft130();
  p.settings.barD = 21;
  p.settings.barL = 135;
  const cards = shopTurnPlan(p);
  const earlyDrill = cards.find((c) => c.kind === 'drill' && c.phase === 'center' && /Ø5/.test(c.size || ''));
  assert.equal(earlyDrill, undefined);
  const sendDrill = cards.find((c) => /сдай на сверлил/i.test(c.title));
  assert.ok(sendDrill);
  assert.match(sendDrill.size, /Ø5/);
  assert.match(sendDrill.size, /Ø7/);
  const mill = cards.find((c) => /сдай на фрез/i.test(c.title));
  assert.ok(mill);
  assert.match(mill.line, /60/);
  const grindI = cards.findIndex((c) => c.kind === 'grind');
  assert.ok(grindI >= 0);
  const th = cards.filter((c) => c.kind === 'thread');
  assert.ok(th.some((c) => /M10/.test(c.size)));
  assert.ok(th.some((c) => /M6/.test(c.size)));
  const thI = cards.findIndex((c) => c.kind === 'thread');
  assert.ok(thI > grindI);
  const lastTurn = Math.max(...cards.map((c, i) => (c.kind === 'turn' ? i : -1)));
  const sendI = cards.findIndex((c) => c.kind === 'send');
  assert.ok(sendI > lastTurn);
  assert.ok(sendI > thI);
  assert.equal(cards[cards.length - 1].kind, 'check');
});

test('точить: на карточке уже стоят скорость и подача Иж, есть норма времени', () => {
  const p = exampleShaft130();
  p.settings.barD = 21;
  p.settings.barL = 135;
  const job = shopJob(p);
  assert.ok(job.time.lathe >= 12);
  assert.ok(job.time.lathe <= 180);
  assert.ok(job.time.cut > 0);
  assert.ok(job.time.aux > 0);
  assert.match(fmtShopTime(job.time.lathe), /мин|ч/);
  const turn = job.cards.find((c) => c.kind === 'turn' && c.n > 0);
  assert.ok(turn);
  assert.ok(turn.n >= 20 && turn.n <= 2000);
  assert.ok(turn.s > 0);
  assert.ok(turn.t > 0);
  assert.ok(turn.passes >= 1);
  const face = job.cards.find((c) => c.kind === 'face');
  assert.ok(face.n > 0 && face.s > 0);
  assert.ok(job.cards.some((c) => c.kind === 'thread' && c.pitch > 0 && c.n > 0));
  const fin = job.cards.find((c) => c.kind === 'turn' && c.phase === 'finish' && c.cuts && c.cuts.length);
  assert.ok(fin);
  assert.match(fin.line, /съём/i);
  assert.match(fin.line, /середина поля/);
  const check = job.cards[job.cards.length - 1];
  assert.match(check.line, /идеал/);
  const rough = job.cards.find((c) => c.kind === 'turn' && c.phase === 'rough');
  assert.ok(rough);
  assert.ok(rough.s > 0 && rough.n > 0);
  const turner = shopCardsFor(job.cards, 'turner');
  assert.ok(turner.every((c) => c.kind !== 'stop' && c.kind !== 'grind' && c.kind !== 'send'));
  assert.ok(turner.some((c) => c.kind === 'turn'));
  const heat = shopCardsFor(job.cards, 'heat');
  assert.ok(heat.length >= 1 && heat.every((c) => c.kind === 'stop'));
  const tTurner = shopTimeOf(job.cards, 'turner');
  const tHeat = shopTimeOf(job.cards, 'heat');
  assert.ok(tTurner.lathe >= 8 && tTurner.lathe <= 90);
  assert.ok(tHeat.lathe >= 15);
});

test('каждый съём расписан по диаметру', () => {
  const cuts = shopPassPlan(21, 18.6, 0.6);
  assert.equal(cuts.length, 2);
  assert.equal(cuts[0].from, 21);
  assert.equal(cuts[0].to, 19.8);
  assert.equal(cuts[1].to, 18.6);
  assert.match(shopPassText(cuts), /Каждый съём 0,6/);
  assert.match(shopPassText(cuts), /Ø21 → Ø19,8 → Ø18,6/);
});

test('длиннее вал — больше машинного времени', () => {
  function shaft(len) {
    const p = emptyPart();
    p.settings.cutMode = 'auto';
    p.settings.metal = 'st45';
    p.settings.backCenter = true;
    const s = newStep(p);
    s.d = 40;
    s.len = len;
    s.lenMode = 'draw';
    p.steps.push(s);
    p.overall = { len, lenDec: 0 };
    return p;
  }
  const short = shopJob(shaft(25));
  const long = shopJob(shaft(200));
  assert.ok(long.time.cut > short.time.cut);
});
