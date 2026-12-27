/* TRIP: fetch once, then every slider and switch recalculates on the spot. */
let trip = null,
  R = null,
  dir = 'go',
  tab = 'plan',
  view = 'form',
  edits = { go: { avoid: new Set(), must: new Set() }, back: { avoid: new Set(), must: new Set() } },
  wx = {},
  job = 0,
  openAlt = null;
const curRoute = () => trip.routes[trip.sel],
  cur = () => (view === 'live' && live ? live.r : R[dir]),
  curProf = () => (dir === 'back' ? R.backProf : curRoute().prof);
const cond = () => ({
  people: S.people,
  luggage: S.luggage,
  ac: S.ac,
  road: S.road,
  pace: S.pace,
  adjust: S.adjust,
  health: S.health,
});
const depOf = (d) => wall(d === 'back' ? S.retDepart : S.depart);
function tempsFor(p, d) {
  const w = wx[d],
    dep = depOf(d),
    t = Engine.clock(p, cond()),
    mon = dep.getUTCMonth();
  if (!w) return p.z.map((z) => Engine.seasonal(mon, z));
  let k = 0;
  return p.z.map((z, i) => {
    while (k < w.idx.length - 2 && w.idx[k + 1] < i) k++;
    const a = w.idx[k],
      b = w.idx[k + 1],
      now = plus(dep, t[i]),
      x = wxAt(w, k, now).t,
      y = wxAt(w, k + 1, now).t,
      f = clampN((i - a) / (b - a || 1), 0, 1),
      base = x + (y - x) * f;
    return base == null || isNaN(base) ? Engine.seasonal(mon, z) : base;
  });
}
function opts(d, over = {}) {
  const rt = curRoute(),
    p = d === 'back' ? rt.rev || (rt.rev = Engine.reverse(rt.prof)) : rt.prof,
    near =
      d === 'back'
        ? rt.nearRev ||
          (rt.nearRev = rt.near
            .map((c) => ({ ...c, i: rt.prof.n - 1 - c.i }))
            .sort((a, b) => a.i - b.i || a.off - b.off))
        : rt.near,
    e = edits[d];
  const avoid = new Set(e.avoid);
  near.forEach((c) => {
    if (isBroken(c.id)) avoid.add(c.id);
  });
  return {
    p,
    near,
    car: myCar(),
    cond: cond(),
    stations: STATIONS,
    temps: tempsFor(p, d),
    s0: S.start,
    res: S.reserve,
    mode: S.mode,
    calm: S.calm,
    avoid,
    must: e.must,
    ...over,
  };
}
function backStart() {
  return S.retCharge ? S.retSoc : Math.max(0, Math.floor(R.go.ok ? R.go.arr : 0));
}
function compute() {
  if (!trip) return;
  const q = opts('go');
  R = { go: Engine.plan(q), goQ: q };
  if (S.ret) {
    const b = opts('back', { s0: clampN(backStart(), 0, 100) });
    R.back = Engine.plan(b);
    R.backQ = b;
    R.backProf = b.p;
  }
  if (dir === 'back' && !R.back) dir = 'go';
}
let raf = 0,
  hashT;
const refresh = () => {
  if (view === 'live') return updateLive();
  if (raf || !trip) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    // the Plan screen works everything out again when you come back to it
    if (!trip || view !== 'result' || tab !== 'plan') return;
    compute();
    render();
    drawRoute(false);
    clearTimeout(hashT);
    hashT = setTimeout(writeHash, 600);
  });
};

async function planTrip() {
  if (S.pts.some((p) => !p)) {
    const i = S.pts.findIndex((p) => !p);
    renderRoute(true);
    const f = $$('#route input')[i];
    if (f) f.focus();
    return;
  }
  pauseLive();
  const me = ++job,
    pts = S.pts.map((p) => ({ ...p })),
    key = tripKey(pts),
    same = trip && trip.key === key;
  if (!same) {
    edits = { go: { avoid: new Set(), must: new Set() }, back: { avoid: new Set(), must: new Set() } };
    wx = {};
  }
  dir = 'go';
  openAlt = null;
  setSub('drive');
  const steps = ['Finding the road', 'Reading the hills', 'Checking chargers along the way', 'Checking the weather'],
    st = {},
    say = {};
  const show = (k, note) => {
    if (k != null) {
      if (note) say[k] = note;
      else {
        st[k] = 1;
        delete say[k];
      }
    }
    if (me !== job) return;
    $('busyT').textContent = `${pts[0].n} to ${pts[pts.length - 1].n}`;
    $('busyL').innerHTML = steps
      .map(
        (s, i) =>
          `<li class="${st[i] ? 'done' : !i || st[0] ? 'on' : ''}"><span class="dot"></span><span>${s}${say[i] ? `<br><small>${esc(say[i])}</small>` : ''}</span></li>`,
      )
      .join('');
  };
  setView('busy');
  show();
  try {
    let t = same ? trip : cacheGet(key);
    const fresh = !t;
    if (!t) t = { key, at: Date.now(), sel: 0, routes: await fetchRoutes(pts) };
    if (me !== job) return;
    show(0);
    const rt = t.routes[t.sel];
    if (map && tab === 'plan') {
      routeLay.clearLayers();
      L.polyline(rt.line, { color: '#0b6b57', weight: 6, opacity: 0.7 }).addTo(routeLay);
      map.fitBounds(L.latLngBounds(rt.line), { padding: [40, 40], animate: false });
    }
    const wxDone = loadWx(rt).then(() => show(3));
    await finishRoute(rt, show);
    if (me !== job) return;
    trip = t;
    if (fresh) cachePut(t);
    show(1);
    show(2);
    const late = await Promise.race([wxDone.then(() => false), new Promise((r) => setTimeout(r, 2500, true))]);
    if (me !== job) return;
    if (late)
      wxDone.then(() => {
        if (me === job) refresh();
      });
    compute();
    setView('result');
    if (tab === 'plan') {
      render();
      drawRoute(true);
    }
    writeHash();
  } catch (e) {
    if (me !== job) return;
    setView('form');
    if (tab === 'plan') markEnds();
    if (!(e instanceof Oops)) console.error(e);
    const b = $('formErr') || Object.assign(document.createElement('div'), { id: 'formErr' });
    b.innerHTML = `<div class="verdict bad" role="alert">${ico('warn')}<h3>Could not plan this trip</h3><p>${esc(e instanceof Oops ? e.message : 'Something went wrong. Please try again.')}</p></div>`;
    $('vForm').prepend(b);
    $('scroll').scrollTop = 0;
  }
}
let wxJob = 0;
async function loadWx(rt = curRoute()) {
  const me = ++wxJob,
    pts = rt.base.pts,
    get = async (d) => {
      try {
        return await weather({ pts: d === 'back' ? pts.slice().reverse() : pts, n: pts.length }, depOf(d));
      } catch {
        return null;
      }
    };
  const [g, b] = await Promise.all([get('go'), S.ret ? get('back') : null]);
  if (me === wxJob) wx = { go: g, back: b };
}
async function chooseRoute(i) {
  if (i === trip.sel) return;
  const me = ++job,
    t = trip,
    b = $('rRoutes');
  b.style.opacity = 0.5;
  try {
    await finishRoute(t.routes[i]);
    if (me !== job || t !== trip) return;
    t.sel = i;
    edits = { go: { avoid: new Set(), must: new Set() }, back: { avoid: new Set(), must: new Set() } };
    openAlt = null;
    wx = {};
    cachePut(t);
    compute();
    if (tab === 'plan') {
      render();
      drawRoute(true);
    }
    loadWx().then(() => {
      if (me === job) refresh();
    });
  } catch (e) {
    toast(e instanceof Oops ? e.message : 'Could not load that route. Try again.');
  } finally {
    b.style.opacity = 1;
  }
}
