/* NETWORK: every service has a fallback, a timeout, and an error a driver can act on. */
class Oops extends Error {}
async function getJSON(u, ms = 20000) {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(u, { signal: c.signal });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const e = Error('HTTP ' + r.status);
      e.status = r.status;
      e.body = j;
      throw e;
    }
    return j;
  } finally {
    clearTimeout(t);
  }
}
const OSRM = ['https://router.project-osrm.org', 'https://routing.openstreetmap.de/routed-car'];
async function osrm(path) {
  let last;
  for (const h of OSRM) {
    try {
      return await getJSON(h + path, 25000);
    } catch (e) {
      last = e;
      if (e.body && e.body.code === 'NoRoute') break;
    }
  }
  throw last;
}
async function askRoute(co, alt) {
  try {
    return await osrm(
      `/route/v1/driving/${co.map((p) => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(';')}?overview=full&geometries=geojson&annotations=duration${alt ? '&alternatives=true' : ''}`,
    );
  } catch (e) {
    if (e.body && (e.body.code === 'NoRoute' || e.body.code === 'NoSegment'))
      throw new Oops('There is no drivable road between these places on the map. Try a point closer to a road.');
    throw new Oops(
      navigator.onLine === false
        ? 'You are offline. Connect to the internet to plan a new route; saved trips still open.'
        : 'The road-routing service did not answer. Wait a moment and try again.',
    );
  }
}
const lineOf = (r) => r.geometry.coordinates.map((c) => [c[1], c[0]]);
async function fetchRoutes(pts) {
  let way = pts.map((p) => ({ ll: p.ll, user: true })),
    j = await askRoute(
      pts.map((p) => p.ll),
      pts.length === 2,
    ),
    abroad = 0;
  if (!j.routes || !j.routes.length) throw new Oops('No driving route found between these places.');
  pts.forEach((p, i) => {
    const w = j.waypoints && j.waypoints[i];
    if (w && w.distance > 3000)
      throw new Oops(
        `${p.n} is ${kmT(w.distance / 1000)} km from the nearest mapped road. Pick a point closer to a road.`,
      );
  });
  const out = (r) => Engine.outsideKm(lineOf(r), BORDER);
  let rs = j.routes.filter((r) => out(r) < 4);
  if (!rs.length) {
    // the quickest road cuts through India: follow the East-West Highway instead
    way = pts.flatMap((p, i) => {
      if (!i) return [{ ll: p.ll, user: true }];
      const a = pts[i - 1].ll[1],
        b = p.ll[1],
        m = HIGHWAY.filter((h) => h[1] > Math.min(a, b) + 0.04 && h[1] < Math.max(a, b) - 0.04).sort(
          (x, y) => (x[1] - y[1]) * (b > a ? 1 : -1),
        );
      return [...m.map((ll) => ({ ll })), { ll: p.ll, user: true }];
    });
    rs = [j.routes[0]];
    if (way.length > pts.length) {
      const k = await askRoute(way.map((w) => w.ll));
      if (k.routes && k.routes.length && out(k.routes[0]) < out(rs[0])) rs = [k.routes[0]];
      else way = pts.map((p) => ({ ll: p.ll, user: true }));
    }
    abroad = out(rs[0]);
    if (abroad < 4) abroad = 0;
  }
  return rs
    .slice(0, 3)
    .map((r) => {
      const line = lineOf(r);
      let sec = r.legs.flatMap((l) => (l.annotation ? l.annotation.duration : []));
      if (r.distance < 300)
        throw new Oops('The start and destination are the same place. Choose a different destination.');
      if (sec.length !== line.length - 1) {
        const v = r.distance / r.duration;
        sec = line.slice(1).map((p, i) => Engine.hav(line[i], p) / v);
      }
      const b = Engine.resample(line, sec),
        via = [];
      let d = 0;
      r.legs.forEach((l, i) => {
        d += l.distance;
        if (way[i + 1] && way[i + 1].user && i < r.legs.length - 1) via.push(d / r.distance);
      });
      return { line: simplify(line), base: b, km: r.distance / 1000, via, abroad: Math.round(abroad), name: '' };
    })
    .map((r, i, all) => {
      // name each road after the towns only it passes
      if (all.length < 2) return r;
      const close = (o, p) => {
        let m = 1e9;
        for (const q of o.base.pts) {
          const d = Engine.hav(q, p.ll);
          if (d < m) m = d;
        }
        return m < 3500;
      };
      const t = PLACES.filter((p) => close(r, p) && !all.some((o, j) => j !== i && close(o, p)))
        .slice(0, 2)
        .map((p) => p.n.replace(/ \(.*/, ''));
      r.name = t.length ? 'Via ' + t.join(' and ') : i ? 'Another road' : 'Quickest road';
      return r;
    });
}
function simplify(l, tol = 1.2e-4) {
  const keep = new Uint8Array(l.length);
  keep[0] = keep[l.length - 1] = 1;
  const st = [[0, l.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let m = 0,
      k = -1;
    const dx = l[b][1] - l[a][1],
      dy = l[b][0] - l[a][0],
      q = dx * dx + dy * dy || 1e-15;
    for (let i = a + 1; i < b; i++) {
      const px = l[i][1] - l[a][1],
        py = l[i][0] - l[a][0],
        t = clampN((px * dx + py * dy) / q, 0, 1),
        d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > m) {
        m = d;
        k = i;
      }
    }
    if (m > tol * tol) {
      keep[k] = 1;
      st.push([a, k], [k, b]);
    }
  }
  return l.filter((_, i) => keep[i]).map((p) => [+p[0].toFixed(5), +p[1].toFixed(5)]);
}
/* Heights: the light service first (600 points a minute), then map tiles if it is busy, then wait and retry. */
async function heights(pts, note) {
  try {
    return await meteoHeights(pts);
  } catch (e) {
    if (note) note('The height service is busy, using terrain tiles instead');
    try {
      return await tileHeights(pts);
    } catch (e2) {
      if (e.status === 429) {
        if (note) note('Waiting a minute for the height service');
        await new Promise((r) => setTimeout(r, 61000));
        try {
          return await meteoHeights(pts);
        } catch {}
      }
      throw new Oops(
        'Could not load hill heights, and without them the battery estimate would be wrong. Check your connection and try again.',
      );
    }
  }
}
async function meteoHeights(pts) {
  const parts = [];
  for (let i = 0; i < pts.length; i += 100) parts.push(pts.slice(i, i + 100));
  const r = await Promise.all(
    parts.map((c) =>
      getJSON(
        'https://api.open-meteo.com/v1/elevation?latitude=' +
          c.map((p) => p[0].toFixed(5)).join(',') +
          '&longitude=' +
          c.map((p) => p[1].toFixed(5)).join(','),
      ),
    ),
  );
  const z = r.flatMap((j) => j.elevation || []);
  if (z.length !== pts.length) throw Error('short');
  return z;
}
async function tileHeights(pts, zoom = 11) {
  const n = 2 ** zoom * 256,
    xy = pts.map((p) => [
      ((p[1] + 180) / 360) * n,
      ((1 - Math.asinh(Math.tan((p[0] * Math.PI) / 180)) / Math.PI) / 2) * n,
    ]),
    need = [...new Set(xy.map(([x, y]) => (x >> 8) + '/' + (y >> 8)))],
    px = {};
  const load = (k) =>
    new Promise((res, rej) => {
      const im = new Image(),
        t = setTimeout(() => rej(Error('slow')), 45000);
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        clearTimeout(t);
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(im, 0, 0);
        px[k] = g.getImageData(0, 0, 256, 256).data;
        res();
      };
      im.onerror = () => {
        clearTimeout(t);
        rej(Error('tile'));
      };
      im.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${k}.png`;
    });
  await Promise.all(need.map(load));
  return xy.map(([x, y]) => {
    const d = px[(x >> 8) + '/' + (y >> 8)],
      i = ((y & 255) * 256 + (x & 255)) * 4;
    return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  });
}
/* Real road distance from the route to each charger. A charger 1 km away in a straight line may be across a river. */
async function roadDetours(near, pts) {
  const q = near.filter((c) => c.off >= 120);
  for (let i = 0; i < q.length; i += 50) {
    const c = q.slice(i, i + 50),
      n = c.length,
      co = [...c.map((x) => pts[x.i]), ...c.map((x) => [STATIONS[x.id][1], STATIONS[x.id][2]])];
    try {
      const j = await osrm(
        `/table/v1/driving/${co.map((p) => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(';')}?annotations=distance`,
      );
      c.forEach((x, k) => {
        const a = j.distances[k][n + k],
          b = j.distances[n + k][k],
          d = Math.min(a ?? 1e9, b ?? 1e9);
        x.det = d >= 1e9 ? 1e9 : Math.round(Math.max(d, x.off));
      });
    } catch {
      break;
    }
  }
  return near.filter((c) => c.det <= 7000);
}
async function finishRoute(r, step = () => {}) {
  if (r.prof) return r;
  const b = r.base,
    flat = { pts: b.pts, D: b.D, n: b.pts.length };
  const [z, near] = await Promise.all([
    r.z || heights(b.pts, (n) => step(1, n)).then((z) => (step(1), z)),
    r.near || roadDetours(Engine.nearRoute(flat, STATIONS, r.line), b.pts).then((n) => (step(2), n)),
  ]);
  r.z = z.map((v) => (v == null || !isFinite(v) ? null : Math.round(v)));
  r.near = near;
  r.prof = Engine.profile(b, r.z);
  return r;
}
