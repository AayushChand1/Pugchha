/* Cached trips open instantly and work with no signal. */
const DATA_ID =
  STATIONS.length +
  ':' +
  STATIONS.reduce((a, s) => ((a * 31 + s[1] * 1e5 + s[2] * 1e5 + s[3] * 7 + s[4]) % 1e9) | 0, 7); // changes when the charger list is edited
const slim = (t) => ({
  key: t.key,
  sv: DATA_ID,
  at: t.at,
  sel: t.sel,
  routes: t.routes.map((r) => ({
    line: r.line,
    km: +r.km.toFixed(1),
    via: r.via,
    abroad: r.abroad,
    name: r.name,
    z: r.z || null,
    near: !r.near ? null : r.near.map((c) => [S_KEY(c.id), c.i, Math.round(c.off), Math.round(c.det)]),
    base: {
      pts: r.base.pts.map((p) => [+p[0].toFixed(5), +p[1].toFixed(5)]),
      D: r.base.D.map(Math.round),
      raw: r.base.raw.map(Math.round),
    },
  })),
});
const byKey = (() => {
  const m = new Map();
  STATIONS.forEach((s, i) => {
    const k = s[1] + ',' + s[2];
    (m.get(k) || m.set(k, []).get(k)).push(i);
  });
  return m;
})();
const thaw = (t) => ({
  key: t.key,
  at: t.at,
  sel: Math.min(t.sel || 0, t.routes.length - 1),
  routes: t.routes.map((r) => ({
    ...r,
    near: !r.near
      ? null
      : t.sv !== DATA_ID
        ? Engine.nearRoute({ pts: r.base.pts, D: r.base.D, n: r.base.pts.length }, STATIONS, r.line)
        : r.near
            .flatMap(([k, i, off, det]) => (byKey.get(k) || []).map((id) => ({ id, i, off, det })))
            .filter((c, j, a) => a.findIndex((d) => d.id === c.id) === j),
    prof: r.z && r.near ? Engine.profile(r.base, r.z) : null,
  })),
});
const tripKey = (pts) => pts.map((p) => p.ll.map((x) => x.toFixed(4)).join(',')).join(';');
function cachePut(t) {
  let c = store.get('cache', []).filter((x) => x.key !== t.key);
  c.unshift(slim(t));
  c = c.slice(0, 8);
  while (c.length && !store.set('cache', c)) c.pop();
}
const cacheGet = (k) => {
  const c = store.get('cache', []).find((x) => x.key === k);
  if (!c || !c.routes || !c.routes.length) return null;
  try {
    return thaw(c);
  } catch {
    return null;
  }
};
