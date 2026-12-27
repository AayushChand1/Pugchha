const test = require('node:test');
const assert = require('node:assert/strict');
const { get } = require('./load.js');

const Engine = get('Engine');
const car = get('CARS').find((c) => c.id === 'nexon_max');
const cond = { people: 2, luggage: 20, ac: true, road: 'mixed', pace: 'normal', adjust: 0, health: 100 };

/* A straight made-up road, so tests need no internet. height(share of the way) gives metres. */
function road(km, height = () => 500) {
  const n = Math.round(km / 0.5) + 1;
  const step = km / 111.195 / (n - 1);
  const pts = Array.from({ length: n }, (_, i) => [27 + i * step, 84]);
  const D = pts.map((_, i) => (i * km * 1000) / (n - 1));
  return Engine.profile(
    { pts, D, raw: pts.map(() => 60) },
    D.map((_, i) => height(i / (n - 1))),
  );
}
function plan(p, over = {}) {
  const stations = over.stations || [];
  const near = Engine.nearRoute(p, stations);
  return Engine.plan({ p, car, cond, stations, near, temps: p.D.map(() => 20), s0: 90, res: 15, ...over });
}

test('a short trip needs no charging', () => {
  const r = plan(road(60));
  assert.equal(r.ok, true);
  assert.equal(r.stops.length, 0);
  assert.ok(r.arr < 90 && r.arr > 15);
});

test('a trip that is too long fails when there is no charger', () => {
  assert.equal(plan(road(400)).ok, false);
});

test('a charger on the way makes the long trip possible, within the battery limit', () => {
  const p = road(300);
  const mid = p.pts[Math.round(p.n / 2)];
  const r = plan(p, { stations: [['Halfway', mid[0], mid[1], 60, 0, 'Test']] });
  assert.equal(r.ok, true);
  assert.equal(r.stops.length, 1);
  assert.ok(r.stops[0].arr >= 15 && r.arr >= 15);
});

test('a charger with the wrong plug is not used', () => {
  const p = road(300);
  const mid = p.pts[Math.round(p.n / 2)];
  assert.equal(plan(p, { stations: [['Halfway', mid[0], mid[1], 0, 60, 'Test']] }).ok, false);
});

test('climbing uses more than flat road, and going down uses less', () => {
  const flat = plan(road(60)).used;
  const up = plan(road(60, (x) => 500 + 1500 * x)).used;
  const down = plan(road(60, (x) => 2000 - 1500 * x)).used;
  assert.ok(up > flat && flat > down);
});

test('rough roads and extra weight use more energy', () => {
  const p = road(60);
  const base = plan(p).used;
  assert.ok(plan(p, { cond: { ...cond, road: 'rough' } }).used > base);
  assert.ok(plan(p, { cond: { ...cond, people: 5, luggage: 100 } }).used > base);
});

test('range search reaches farther with more battery', () => {
  const net = Engine.network(get('ROADNET'));
  const reached = (s0) =>
    Engine.reach(net, { car, cond, ll: [27.7172, 85.324], month: 3, s0, res: 15 }).S0.filter((s) => s >= 0).length;
  const low = reached(40);
  assert.ok(low > 0);
  assert.ok(reached(90) > low);
});
