import test from 'node:test';
import assert from 'node:assert/strict';
import {
  METALS,
  FREQUENT_METALS,
  metalById,
  findMetal,
  searchMetals,
  parseGostMark,
  decodeMetal,
  cardFields,
} from '../src/metals.js';
import { emptyPart, exampleFromPhoto, resolveCut } from '../src/model.js';
import { buildGcode } from '../src/gcode.js';

test('база марок больше 80, все частые на месте', () => {
  assert.ok(METALS.length >= 80, 'марок ' + METALS.length);
  for (const id of FREQUENT_METALS) {
    assert.ok(metalById(id), 'нет ' + id);
  }
});

test('поиск и алиасы: ст45, 1045, латиница 12x18n10t', () => {
  assert.equal(findMetal('ст45').id, 'st45');
  assert.equal(findMetal('Сталь 45').id, 'st45');
  assert.equal(findMetal('1045').id, 'st45');
  assert.equal(findMetal('45').id, 'st45');
  assert.equal(findMetal('40Х').id, '40x');
  assert.equal(findMetal('40x').id, '40x');
  assert.equal(findMetal('12Х18Н10Т').id, '12x18');
  assert.equal(findMetal('12x18n10t').id, '12x18');
  assert.equal(findMetal('321').id, '12x18');
  assert.equal(findMetal('Д16').id, 'al');
  assert.equal(findMetal('СЧ25').id, 'gray');
  assert.equal(findMetal('40').id, 'st40');
  assert.notEqual(findMetal('40').id, '40x');
});

test('расшифровка ГОСТ: 12Х18Н10Т, 40Х, У8, СЧ20', () => {
  const ss = parseGostMark('12Х18Н10Т');
  assert.match(ss.text, /0,12/);
  assert.match(ss.text, /хром 18/);
  assert.match(ss.text, /никель 10/);
  assert.match(ss.text, /титан/);
  assert.equal(ss.kind, 'stainless');
  const x = parseGostMark('40Х');
  assert.match(x.text, /0,4/);
  assert.match(x.text, /хром/);
  assert.equal(x.kind, 'alloy');
  const u = parseGostMark('У8');
  assert.match(u.text, /0,8/);
  assert.equal(u.kind, 'tool');
  const iron = parseGostMark('СЧ20');
  assert.match(iron.text, /200 МПа/);
  assert.equal(iron.kind, 'cast');
});

test('карточка стали 45: состав, σв, HB, аналог', () => {
  const f = cardFields(findMetal('45'));
  assert.equal(f.name, 'Сталь 45');
  assert.match(f.gost, /1050/);
  assert.match(f.chem, /C 0,42/);
  assert.equal(f.sigma, 600);
  assert.equal(f.sigmaT, 355);
  assert.match(f.hb, /170/);
  assert.match(f.analog, /1045/);
  assert.match(f.decode, /углерод/);
});

test('неизвестная марка разбирается, ближайшие из базы', () => {
  const d = decodeMetal('25Х2Н4ВА');
  assert.equal(d.ok, false);
  assert.match(d.parsed.text, /0,25/);
  assert.match(d.parsed.text, /хром 2/);
  assert.match(d.parsed.text, /никель 4/);
  assert.match(d.parsed.text, /вольфрам/);
  assert.ok(d.near.length >= 1);
});

test('поиск нерж и 30ХГСА', () => {
  const ss = searchMetals('12х18', 'hot');
  assert.ok(ss.some((m) => m.id === '12x18'));
  const hg = searchMetals('30хгса', 'all');
  assert.equal(hg[0].id, '30hgsa');
  const group = searchMetals('', 'stainless');
  assert.ok(group.length >= 8);
  assert.ok(group.every((m) => m.group === 'stainless' || m.id === 'custom'));
});

test('режим резания от марки: 45, 12Х18Н10Т, Д16, ВТ6', () => {
  const p = emptyPart();
  p.settings.cutMode = 'auto';
  p.settings.metal = 'st45';
  p.settings.sigma = 600;
  let c = resolveCut(p);
  assert.equal(c.vc, 150);
  assert.match(c.decode, /углерод/);
  p.settings.metal = '12x18';
  p.settings.sigma = 550;
  c = resolveCut(p);
  assert.ok(c.vc <= 100);
  assert.match(c.chem, /Cr 17/);
  p.settings.metal = 'al';
  p.settings.sigma = 180;
  c = resolveCut(p);
  assert.ok(c.vc >= 250);
  p.settings.metal = 'ti';
  p.settings.sigma = 900;
  c = resolveCut(p);
  assert.ok(c.vc <= 60);
});

test('в УП пишется расшифровка и состав', () => {
  const p = exampleFromPhoto();
  const g = buildGcode(p).text;
  assert.match(g, /Сталь 45/);
  assert.match(g, /ГОСТ 1050/);
  assert.match(g, /расшифровка:/);
  assert.match(g, /C 0,42/);
  assert.match(g, /HB 170/);
});
