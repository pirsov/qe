import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleShaft130 } from '../src/model.js';
import { shopTurnPlan, shopCardsFor } from '../src/shop.js';
import { sceneAtStep, actionDuration } from '../src/runAnim.js';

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
  const rough = cards.findIndex((c) => c.kind === 'turn' && c.stepIndex === 1 && c.phase === 'rough');
  assert.ok(rough > 0);
  assert.equal(cards[rough].x.a, 1);
  assert.equal(cards[rough].x.b, 1);
  const mid = sceneAtStep(part, cards, rough, 0.45);
  assert.ok(mid.cut);
  assert.ok(mid.cut.z < 0);
  assert.ok(mid.cut.toD <= 19.71);
  assert.equal(mid.center, 0);
  const end = sceneAtStep(part, cards, rough, 1);
  assert.ok(end.profile[1] <= 11.71);
  assert.ok(end.profile[0] > 18);
  const face = cards.findIndex((c) => c.kind === 'face');
  const faced = sceneAtStep(part, cards, face, 0.5);
  assert.ok(Math.abs(faced.tool.z - faced.faceZ) < 0.05);
  const flip = cards.findIndex((c) => c.kind === 'flip');
  const before = sceneAtStep(part, cards, flip, 0);
  const after = sceneAtStep(part, cards, flip, 1);
  assert.equal(before.reversed, false);
  assert.equal(after.reversed, true);
  const remount = cards.findIndex((c) => c.kind === 'remount');
  assert.equal(sceneAtStep(part, cards, remount, 1).reversed, true);
  assert.equal(sceneAtStep(part, cards, remount, 1).center, 0);
});
