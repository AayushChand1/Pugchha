const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, scripts, styles, get } = require('./load.js');

const inNepal = (lat, lon) => lat >= 26.3 && lat <= 30.5 && lon >= 80 && lon <= 88.3;

test('every script and stylesheet is on the page, and every one on the page exists', () => {
  const list = (dir) => fs.readdirSync(path.join(root, dir)).map((f) => `${dir}/${f}`);
  const found = [...list('js/data'), 'js/engine.js', ...list('js/app')].filter((f) => f !== 'js/app/theme.js');
  assert.deepEqual([...scripts].sort(), found.filter((f) => f.endsWith('.js')).sort());
  assert.deepEqual(
    [...styles].sort(),
    list('css')
      .filter((f) => f.endsWith('.css'))
      .sort(),
  );
});

test('chargers have a name, a place in Nepal and at least one plug', () => {
  for (const [name, lat, lon, ccs, gbt] of get('STATIONS')) {
    assert.ok(name);
    assert.ok(inNepal(lat, lon), `${name} is outside Nepal`);
    assert.ok(ccs > 0 || gbt > 0, `${name} has no plug`);
  }
});

test('amenities line up one to one with chargers', () => {
  assert.equal(get('AMEN').length, get('STATIONS').length);
});

test('cars have unique ids and sensible figures', () => {
  const cars = get('CARS');
  assert.equal(new Set(cars.map((c) => c.id)).size, cars.length);
  for (const c of cars) {
    assert.ok(c.cap > 5 && c.m > 500 && c.cda > 0.3 && c.dc > 5, c.id);
    assert.ok(['ccs', 'gbt'].includes(c.plug), c.id);
  }
});

test('places are in Nepal', () => {
  for (const p of get('PLACES')) assert.ok(inNepal(...p.ll), p.n);
});
