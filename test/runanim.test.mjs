import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleShaft130 } from '../src/model.js';
import { shopTurnPlan, shopCardsFor } from '../src/shop.js';
import { sceneAtStep, actionDuration, chuckGripD, runGeom } from '../src/runAnim.js';

test('каждый переход токаря даёт кадр анимации со своим действием', () => {
  const part = exampleShaft130();
  const cards = shopTurnPlan(part);
  assert.ok(cards.length > 4);
  const kinds = new Set();
  for (let i = 0; i < cards.length; i++) {
    const start = sceneAtStep(part, cards, i, 0);
    const mid = sceneAtStep(part, cards, i, 0.5);
    const end = sceneAtStep(part, cards, i, 1);
    assert.equal(mid.caption, cards[i].title);
    assert.ok(actionDuration(cards[i]) >= 2400);
    assert.ok(mid.tool);
    kinds.add(cards[i].kind);
    if (cards[i].kind === 'turn') {
      assert.ok(end.profile[cards[i].stepIndex] <= start.profile[cards[i].stepIndex] + 0.01);
    }
    if (cards[i].kind === 'clamp') assert.ok(end.jaws > start.jaws);
    if (cards[i].kind === 'center') assert.ok(end.hole > 0.9);
  }
  assert.ok(kinds.has('clamp'));
  assert.ok(kinds.has('face'));
  assert.ok(kinds.has('turn'));
});

test('тонкая шейка Ø6,5 не зажимается, а силуэт детали не откатывается к прутку', () => {
  const part = {
    steps: [
      { id: 's1', d: 20.5, dDec: 1, lenMode: 'draw', len: 70, lenDec: 0 },
      { id: 's2', d: 6.5, dDec: 1, lenMode: 'rest' },
    ],
    overall: { len: 130, lenDec: 0 },
    settings: { chuck: 'left', backCenter: false, noseR: 0.4, doc: 1.2, cutMode: 'auto', metal: 'st45', sigma: 600 },
    tech: { ops: [], auto: true },
  };
  const cards = shopCardsFor(shopTurnPlan(part), 'turner');
  assert.ok(cards.findIndex((c) => c.kind === 'center') < cards.findIndex((c) => c.kind === 'turn'));
  assert.ok(!cards.some((c) => /малый диаметр/.test(c.title)));
  const flip = cards.findIndex((c) => c.kind === 'flip');
  const before = sceneAtStep(part, cards, flip, 0);
  const after = sceneAtStep(part, cards, flip, 1);
  assert.ok(before.profile.every((d) => d < 23.5));
  assert.deepEqual(after.profile, before.profile);
  assert.equal(after.reversed, true);
  assert.match(cards[flip].title, /больший диаметр/);
  assert.equal(after.gripBig, true);
  const face1 = cards.findIndex((c) => c.title === 'Подрезать торец 1 в размер 130');
  const face2 = cards.findIndex((c) => c.title === 'Подрезать торец 2 в размер 130');
  assert.ok(face1 > 0 && face2 > face1);
  assert.ok(flip > face1 && flip < face2);
  const faced1 = sceneAtStep(part, cards, face1, 1);
  const faced2 = sceneAtStep(part, cards, face2, 0.45);
  const faced2end = sceneAtStep(part, cards, face2, 1);
  assert.equal(faced1.center, 0);
  assert.equal(faced1.half, 0);
  assert.equal(faced1.zRead, 0);
  assert.ok(faced1.tool.x < 1);
  assert.equal(faced1.faceSeat, true);
  assert.ok(faced1.shown < 16);
  assert.ok(faced1.shown > 4);
  assert.ok(chuckGripD(faced1, runGeom(part)) < 12);
  assert.equal(faced2.gripBig, true);
  assert.equal(faced2.faceSeat, true);
  assert.ok(faced2.shown < 16);
  assert.ok(chuckGripD(faced2, runGeom(part)) > 16);
  assert.equal(faced2.center, 0);
  assert.equal(faced2.half, 0);
  assert.ok(faced2.tool.x > 8);
  assert.ok(faced2.zRead > 0);
  assert.equal(faced2end.zRead, 0);
  assert.ok(faced2end.tool.x < 1);
  const center2 = cards.findIndex((c) => c.kind === 'center' && c.x && c.x.second);
  if (center2 >= 0) {
    const scene = sceneAtStep(part, cards, center2, 1);
    assert.ok(scene.shown > 4);
    assert.ok(scene.shown < 16);
    assert.ok(scene.profile.every((d) => d < 23.5));
    assert.equal(scene.reversed, true);
  }
  const last = sceneAtStep(part, cards, cards.length - 1, 1);
  assert.ok(last.out > 0.9);
  assert.equal(last.center, 0);
});

test('на Ø21 / Ø6,5 торец подрезают с коротким вылетом и зажимом малого диаметра', () => {
  const part = {
    steps: [
      { id: 's1', d: 21, dDec: 0, lenMode: 'draw', len: 70, lenDec: 0 },
      { id: 's2', d: 6.5, dDec: 1, lenMode: 'rest' },
    ],
    overall: { len: 130, lenDec: 0 },
    settings: { chuck: 'left', backCenter: false, noseR: 0.4, doc: 1.2, cutMode: 'auto', metal: 'st45', sigma: 600 },
    tech: { ops: [], auto: true },
  };
  const cards = shopCardsFor(shopTurnPlan(part), 'turner');
  assert.equal(cards.length, 16);
  const face1 = cards.findIndex((c) => c.title === 'Подрезать торец 1 в размер 130');
  const flip = cards.findIndex((c) => c.title === 'Переустановить за больший диаметр');
  const face2 = cards.findIndex((c) => c.title === 'Подрезать торец 2 в размер 130');
  assert.equal(flip, face1 + 1);
  assert.match(cards[face1].line, /Зажать малый диаметр/);
  const geom = runGeom(part);
  const faced1 = sceneAtStep(part, cards, face1, 1);
  assert.ok(faced1.shown < 16);
  assert.ok(chuckGripD(faced1, geom) < 12);
  const turning = sceneAtStep(part, cards, flip, 0.25);
  assert.ok(turning.shown < 16);
  assert.ok(chuckGripD(turning, geom) < 12);
  const turned = sceneAtStep(part, cards, flip, 1);
  assert.equal(turned.gripBig, true);
  assert.ok(turned.shown < 16);
  assert.ok(chuckGripD(turned, geom) > 16);
  const faced2 = sceneAtStep(part, cards, face2, 1);
  assert.ok(faced2.shown < 16);
  assert.ok(chuckGripD(faced2, geom) > 16);
});

test('черновая Ø19,7 проходит обе ступени, а подача снимает диаметр со свободного торца', () => {
  const part = {
    steps: [
      { id: 's1', d: 18.5, dDec: 1, lenMode: 'draw', len: 56, lenDec: 0 },
      { id: 's2', d: 10.5, dDec: 1, lenMode: 'rest' },
    ],
    overall: { len: 140, lenDec: 0 },
    settings: { chuck: 'left', backCenter: true, noseR: 0.4, doc: 1.2, cutMode: 'auto', metal: 'st45', sigma: 600 },
    tech: { ops: [], auto: true },
  };
  const cards = shopCardsFor(shopTurnPlan(part), 'turner');
  const rough = cards.findIndex((c) => c.kind === 'turn' && c.stepIndex === 0 && c.phase === 'rough');
  assert.ok(rough > 0);
  assert.equal(cards[rough].x.a, 0);
  assert.equal(cards[rough].x.b, 1);
  const mid = sceneAtStep(part, cards, rough, 0.45);
  assert.ok(mid.cut);
  assert.ok(mid.cut.z < 0);
  assert.equal(mid.cut.toD, 19.7);
  assert.equal(mid.center, 1);
  const neck = cards.findIndex((c) => c.kind === 'turn' && c.stepIndex === 1 && c.phase === 'rough');
  const end = sceneAtStep(part, cards, neck, 1);
  assert.ok(end.profile[1] <= 11.71);
  assert.ok(end.profile[0] <= 19.71);
  const face = cards.findIndex((c) => c.kind === 'face');
  const faced = sceneAtStep(part, cards, face, 0.5);
  assert.ok(Math.abs(faced.tool.z - faced.faceZ) < 0.05);
  const flip = cards.findIndex((c) => c.kind === 'flip');
  const before = sceneAtStep(part, cards, flip, 0);
  const after = sceneAtStep(part, cards, flip, 1);
  assert.equal(before.reversed, false);
  assert.equal(after.reversed, true);
  assert.ok(after.profile[0] < 22 && after.profile[1] < 22);
  const remount = cards.findIndex((c) => c.kind === 'remount');
  assert.equal(sceneAtStep(part, cards, remount, 1).reversed, false);
  assert.equal(sceneAtStep(part, cards, remount, 1).center, 1);
});
