import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPart, exampleFromPhoto } from '../src/model.js';
import { shopTurnPlan } from '../src/shop.js';

test('универсал на стали 45: начерно, стой термо, чистовая', () => {
  const cards = shopTurnPlan(exampleFromPhoto());
  const kinds = cards.map((c) => c.kind);
  assert.equal(kinds[0], 'face');
  assert.ok(cards.some((c) => c.kind === 'turn' && /12,9/.test(c.size)));
  assert.ok(cards.some((c) => c.kind === 'stop'));
  assert.ok(cards.some((c) => c.kind === 'wait'));
  assert.ok(cards.some((c) => c.kind === 'turn' && /10,5/.test(c.size) && /держи/.test(c.line)));
  assert.ok(cards.some((c) => /получится Ra/.test((c.hint || '') + (c.line || ''))));
  assert.equal(cards[cards.length - 1].kind, 'check');
  assert.ok(!cards.some((c) => /G71|G96|L\/D/.test(c.line + c.hint + c.title)));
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
