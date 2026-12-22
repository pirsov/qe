import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleShaft130 } from '../src/model.js';
import { shopTurnPlan } from '../src/shop.js';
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
