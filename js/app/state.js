/* What the driver has chosen, kept in this browser. */
const DEF = {
  pts: [
    { n: 'Kathmandu', ll: [27.7172, 85.324] },
    { n: 'Pokhara', ll: [28.2096, 83.9856] },
  ],
  car: 'nexon_max',
  plug: 'ccs',
  start: 90,
  reserve: 15,
  health: 100,
  adjust: 0,
  people: 2,
  luggage: 20,
  ac: true,
  road: 'mixed',
  pace: 'normal',
  mode: 'fewest',
  calm: true,
  depart: '',
  ret: false,
  retCharge: true,
  retSoc: 90,
  retDepart: '',
  pPub: 15,
  pHome: 11,
  pPet: 200,
  kmpl: 13,
  nearSoc: 30,
  nearKw: '0',
  custom: null,
};
let S = { ...DEF, ...store.get('state', {}) };
const num = (k, a, b) => {
  S[k] = isFinite(+S[k]) && S[k] !== '' && S[k] !== null ? clampN(+S[k], a, b) : DEF[k];
};
function sane() {
  if (!Array.isArray(S.pts) || S.pts.length < 2) S.pts = DEF.pts.slice();
  S.pts = S.pts
    .slice(0, 5)
    .map((p) =>
      p && Array.isArray(p.ll) && p.ll.every(isFinite) && inNepal(p.ll)
        ? { n: String(p.n || 'Point on map').slice(0, 80), ll: [+p.ll[0], +p.ll[1]] }
        : null,
    );
  num('start', 10, 100);
  num('reserve', 5, 35);
  num('health', 60, 100);
  num('adjust', -20, 40);
  num('people', 1, 18);
  num('luggage', 0, 600);
  num('retSoc', 20, 100);
  num('nearSoc', 1, 100);
  num('pPub', 0, 200);
  num('pHome', 0, 200);
  num('pPet', 0, 1000);
  num('kmpl', 1, 60);
  for (const [k, v] of [
    ['road', ['smooth', 'mixed', 'rough']],
    ['pace', ['relaxed', 'normal', 'brisk']],
    ['mode', ['fewest', 'quick']],
    ['plug', ['ccs', 'gbt']],
    ['nearKw', ['0', '40', '60', '100']],
  ])
    if (!v.includes(String(S[k]))) S[k] = DEF[k];
  if (!CARS.some((c) => c.id === S.car) && !(S.car === 'custom' && S.custom)) S.car = DEF.car;
  const okd = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) && !isNaN(wall(s)),
    old = iso(new Date(+npNow() - 36e5));
  if (!okd(S.depart) || S.depart < old) S.depart = tomorrow7();
  if (!okd(S.retDepart) || S.retDepart <= S.depart) {
    const d = wall(S.depart);
    d.setUTCDate(d.getUTCDate() + 1);
    S.retDepart = iso(d).slice(0, 10) + 'T08:00';
  }
}
sane();
const saveState = () => store.set('state', S);
let broken = store.get('broken', {}); // chargers this driver marked as not working
const isBroken = (id) => !!broken[S_KEY(id)],
  S_KEY = (id) => STATIONS[id][1] + ',' + STATIONS[id][2];
const getCar = (id = S.car) => {
  const c = id === 'custom' && S.custom ? { id: 'custom', ...S.custom } : CARS.find((c) => c.id === id) || CARS[1];
  return { ...c, full: c.full || c.n };
};
const myCar = () => ({ ...getCar(), plug: S.plug });
