import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'src/threads.js',
  'src/metals.js',
  'src/model.js',
  'src/route.js',
  'src/izh.js',
  'src/why.js',
  'src/shop.js',
  'src/gost.js',
  'src/gcode.js',
  'src/sim.js',
  'src/runAnim.js',
  'src/draw.js',
  'src/drawGost.js',
  'src/charset.js',
  'src/ink.js',
  'src/readDrawing.js',
  'src/ocr.js',
  'src/app.js',
];

function concatWithoutApp() {
  let js = '';
  for (const file of files) {
    if (file.endsWith('app.js')) continue;
    let code = fs.readFileSync(path.join(root, file), 'utf8');
    code = code.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];?/g, '');
    code = code.replace(/^export /gm, '');
    js += '\n' + code.trim() + '\n';
  }
  return js;
}

test('имена функций в сборке не пересекаются', () => {
  const map = new Map();
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of text.matchAll(/^(export )?function ([A-Za-z0-9_]+)/gm)) {
      const name = m[2];
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(file);
    }
  }
  const dups = [...map.entries()].filter(([, list]) => list.length > 1);
  assert.deepEqual(
    dups.map(([name, list]) => name + ' <- ' + list.join(', ')),
    [],
  );
});

test('один скрипт как index.html собирает УП с G71', () => {
  const js = concatWithoutApp();
  const sandbox = { console, result: null };
  vm.createContext(sandbox);
  vm.runInContext(
    js + '\nresult = { text: buildGcode(exampleFromPhoto()).text, cards: shopTurnPlan(exampleFromPhoto()) };',
    sandbox,
  );
  assert.match(sandbox.result.text, /G71/);
  assert.match(sandbox.result.text, /G96/);
  assert.match(sandbox.result.text, /O0001/);
  assert.ok(sandbox.result.cards.length > 2);
});
