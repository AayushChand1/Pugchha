/* ENGINE: no page access in here, so it can be tested on its own. */
const Engine = (() => {
  const RAD = Math.PI / 180,
    G = 9.81,
    ETA = 0.88,
    REGEN = 0.6,
    STOPGO = 1.06; // STOPGO: braking and pulling away again in bends and traffic
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ROADS = { smooth: { crr: 0.011, v: 1.08 }, mixed: { crr: 0.014, v: 1 }, rough: { crr: 0.023, v: 0.68 } };
  const PACE = { relaxed: 0.87, normal: 1, brisk: 1.13 };
  const PLUG_MIN = 8; // minutes lost per stop: pulling in, plugging in, paying

  function hav(a, b) {
    const x = (b[0] - a[0]) * RAD,
      y = (b[1] - a[1]) * RAD,
      q = Math.sin(x / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(y / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(q));
  }

  /* Turn a detailed road line into evenly spaced samples, carrying the routing service's speeds along. */
  function resample(line, segSec, maxPts = 290) {
    const cd = [0],
      ct = [0];
    for (let i = 1; i < line.length; i++) {
      cd.push(cd[i - 1] + hav(line[i - 1], line[i]));
      ct.push(ct[i - 1] + (segSec[i - 1] || 0));
    }
    const tot = cd[cd.length - 1],
      n = clamp(Math.ceil(tot / 400) + 1, 2, maxPts),
      pts = [],
      D = [],
      T = [];
    for (let k = 0, j = 0; k < n; k++) {
      const t = (tot * k) / (n - 1);
      while (j < cd.length - 2 && cd[j + 1] < t) j++;
      const f = clamp((t - cd[j]) / (cd[j + 1] - cd[j] || 1), 0, 1),
        mix = (a, b) => a + f * (b - a);
      pts.push([mix(line[j][0], line[j + 1][0]), mix(line[j][1], line[j + 1][1])]);
      D.push(t);
      T.push(mix(ct[j], ct[j + 1]));
    }
    const raw = [0];
    for (let k = 1; k < n; k++) raw.push(T[k] > T[k - 1] ? ((D[k] - D[k - 1]) / (T[k] - T[k - 1])) * 3.6 : 40);
    raw[0] = raw[1] || 40;
    return { pts, D, raw };
  }

  /* Satellite height data wobbles where a road is cut into a hillside, which invents climbs. Smooth over ~300 m. */
  function smooth(z, D) {
    const n = z.length,
      sig = 300,
      out = new Array(n);
    for (let i = 0; i < n; i++) {
      let a = 0,
        w = 0;
      for (let dir = -1; dir <= 1; dir += 2)
        for (let k = dir < 0 ? i : i + 1; k >= 0 && k < n; k += dir) {
          const d = D[k] - D[i];
          if (Math.abs(d) > 3 * sig) break;
          if (z[k] == null || !isFinite(z[k])) continue;
          const g = Math.exp((-d * d) / (2 * sig * sig));
          a += g * z[k];
          w += g;
        }
      out[i] = w ? a / w : null;
    }
    for (let i = 0; i < n; i++)
      if (out[i] == null) {
        // bridge any holes in the data
        let l = i - 1,
          r = i + 1;
        while (l >= 0 && out[l] == null) l--;
        while (r < n && out[r] == null) r++;
        out[i] = l < 0 ? (r < n ? out[r] : 0) : r >= n ? out[l] : out[l] + ((out[r] - out[l]) * (i - l)) / (r - l);
      }
    return out;
  }

  /* Routing data assumes 80-90 km/h on Nepali highways. Bring that down to what bends, gradients and traffic allow. */
  function profile({ pts, D, raw }, zRaw) {
    const z = smooth(zRaw, D),
      n = pts.length,
      kmh = new Array(n);
    let gain = 0,
      loss = 0;
    for (let i = 0; i < n; i++) {
      let a = i,
        b = i;
      while (a > 0 && D[i] - D[a] < 1000) a--;
      while (b < n - 1 && D[b] - D[i] < 1000) b++;
      const path = D[b] - D[a],
        twist = clamp((path / Math.max(1, hav(pts[a], pts[b])) - 1.04) / 0.3, 0, 1),
        steep = clamp(Math.abs(z[b] - z[a]) / Math.max(1, path) / 0.07, 0, 1);
      const k = 0.42 - 0.29 * Math.max(twist, 0.8 * steep),
        r = clamp(raw[i], 8, 110);
      kmh[i] = r <= 25 ? r : 25 + (r - 25) * k;
      if (i) {
        const d = z[i] - z[i - 1];
        d > 0 ? (gain += d) : (loss -= d);
      }
    }
    return { pts, D, z, kmh, gain, loss, n };
  }
  const reverse = (p) => {
    const tot = p.D[p.n - 1],
      r = (a) => a.slice().reverse();
    return {
      pts: r(p.pts),
      D: r(p.D).map((d) => tot - d),
      z: r(p.z),
      kmh: r(p.kmh),
      gain: p.loss,
      loss: p.gain,
      n: p.n,
    };
  };

  const hvacKw = (t) =>
    t >= 24 ? Math.min(2.6, 0.5 + 0.09 * (t - 24)) : t <= 17 ? Math.min(3.5, 0.4 + 0.11 * (17 - t)) : 0.3;
  const coldFactor = (t) => 1 - clamp((15 - t) * 0.007, 0, 0.25);

  /* Minutes from the start to every sample, driving only. */
  function clock(p, cond) {
    const f = ROADS[cond.road].v * PACE[cond.pace],
      t = [0];
    for (let k = 1; k < p.n; k++) t.push(t[k - 1] + ((p.D[k] - p.D[k - 1]) / 1000 / (p.kmh[k] * f)) * 60);
    return t;
  }

  /* Energy, in kWh, to reach every sample. */
  function energy(p, car, cond, temps) {
    const f = ROADS[cond.road].v * PACE[cond.pace],
      crr = ROADS[cond.road].crr,
      m = car.m + 65 * cond.people + cond.luggage,
      adj = 1 + (cond.adjust || 0) / 100;
    const cum = [0],
      back = [0],
      flat = [0];
    let hvac = 0,
      roll = 0,
      air = 0;
    const seg = (d, dz, v, t, alt) => {
      const th = Math.atan2(dz, d),
        rho = 1.225 * Math.exp(-alt / 8500),
        Fa = 0.5 * rho * car.cda * v * v,
        Fr = crr * m * G * Math.cos(th);
      const w = (((Fa + Fr) * STOPGO + m * G * Math.sin(th)) * d) / 3.6e6,
        aux = ((0.35 + (cond.ac ? hvacKw(t) : 0)) * d) / v / 3600;
      return { e: ((w > 0 ? w / ETA : w * REGEN) + aux) * adj, Fa, Fr, aux };
    };
    for (let k = 1; k < p.n; k++) {
      const d = p.D[k] - p.D[k - 1],
        dz = p.z[k] - p.z[k - 1],
        v = (p.kmh[k] * f) / 3.6,
        t = temps[k];
      const h = p.z[k],
        s = seg(d, dz, v, t, h),
        s0 = seg(d, 0, v, t, h);
      cum.push(cum[k - 1] + s.e);
      back.push(back[k - 1] + seg(d, -dz, v, t, h).e);
      flat.push(flat[k - 1] + s0.e);
      hvac += cond.ac ? ((hvacKw(t) * d) / v / 3600) * adj : 0;
      roll += ((s.Fr * STOPGO * d) / 3.6e6 / ETA) * adj;
      air += ((s.Fa * STOPGO * d) / 3.6e6 / ETA) * adj;
    }
    const mean = temps.reduce((a, b) => a + b, 0) / temps.length;
    return {
      cum,
      back,
      flat,
      hvac,
      roll,
      air,
      total: cum[p.n - 1],
      cap: ((car.cap * (cond.health || 100)) / 100) * coldFactor(mean),
      mean,
    };
  }

  /* kW a car really draws at a given battery %, on a given charger. */
  function chargeKw(soc, car, kw) {
    const s = soc / 100,
      taper =
        s < 0.1
          ? 0.75
          : s < 0.5
            ? 1
            : s < 0.8
              ? 1 - ((s - 0.5) / 0.3) * 0.45
              : Math.max(0.1, 0.45 - ((s - 0.8) / 0.2) * 0.33);
    return Math.max(2, Math.min(kw * 0.9, car.dc * taper));
  }
  function chargeTable(car, kw, cap) {
    const t = [0];
    for (let s = 0; s < 100; s++) t.push(t[s] + (cap / 100 / chargeKw(s + 0.5, car, kw)) * 60);
    return t;
  }
  const between = (t, a, b) => {
    const at = (x) => {
      const i = Math.min(99, Math.floor(x));
      return t[i] + (t[i + 1] - t[i]) * (x - i);
    };
    return b > a ? at(b) - at(a) : 0;
  };

  /* Chargers close to the road: nearest position on the route and how far off it they sit. */
  function nearRoute(p, stations, line = p.pts, maxOff = 2500) {
    const out = [],
      n = line.length,
      cd = [0];
    for (let i = 1; i < n; i++) cd.push(cd[i - 1] + hav(line[i - 1], line[i]));
    const scale = p.D[p.n - 1] / (cd[n - 1] || 1),
      stepM = p.D[p.n - 1] / (p.n - 1);
    stations.forEach((s, id) => {
      const la = s[1],
        lo = s[2],
        cl = Math.cos(la * RAD);
      let best = 1e12,
        at = 0;
      for (let i = 0; i < n - 1; i++) {
        const ax = (line[i][1] - lo) * cl,
          ay = line[i][0] - la,
          bx = (line[i + 1][1] - lo) * cl,
          by = line[i + 1][0] - la,
          dx = bx - ax,
          dy = by - ay;
        const f = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-12), 0, 1),
          q = (ax + f * dx) ** 2 + (ay + f * dy) ** 2;
        if (q < best) {
          best = q;
          at = cd[i] + f * (cd[i + 1] - cd[i]);
        }
      }
      const off = Math.sqrt(best) * 111195;
      if (off <= maxOff)
        out.push({ id, i: clamp(Math.round((at * scale) / stepM), 0, p.n - 1), off, det: off < 120 ? 0 : off * 1.5 });
    });
    return out.sort((a, b) => a.i - b.i || a.off - b.off);
  }

  /* From sample a onward: net use E, worst dip M, and the ceiling effect of a full battery (R, DD), all in battery %. */
  function legs(cumPct, a, marks) {
    let M = 0,
      lo = 0,
      DD = 0,
      m = 0;
    const out = [];
    while (m < marks.length && marks[m] <= a) {
      out.push({ E: 0, M: 0, R: 0, DD: 0 });
      m++;
    }
    for (let k = a + 1; k < cumPct.length && m < marks.length; k++) {
      const E = cumPct[k] - cumPct[a];
      if (E > M) M = E;
      if (E < lo) lo = E;
      const R = E - lo;
      if (R > DD) DD = R;
      while (m < marks.length && marks[m] === k) {
        out.push({ E, M, R, DD });
        m++;
      }
    }
    return out;
  }
  const land = (s, l) => Math.min(s - l.E, 100 - l.R),
    ok = (s, l, res) => s - l.M >= res - 1e-9 && 100 - l.DD >= res && land(s, l) >= res - 1e-9;

  /* Find the best chain of stops: every charger × every battery % is considered, so the answer is the true optimum. */
  function solve(o, maxSoc) {
    const { p, en, car, near, s0, res, mode, must } = o,
      N = p.n - 1,
      pct = 100 / en.cap,
      cum = en.cum.map((x) => x * pct),
      perKm = (en.flat[N] / Math.max(0.1, p.D[N] / 1000)) * pct;
    const nodes = [
        { i: 0, start: true, dp: 0 },
        ...near.map((c) => ({ ...c, dp: (c.det / 1000) * perKm * 1.3, dm: (c.det / 1000 / 22) * 60 })),
        { i: N, end: true, dp: 0, dm: 0 },
      ],
      K = nodes.length;
    const marks = nodes.map((n) => n.i),
      INF = 1e15,
      arr = nodes.map(() => new Float64Array(101).fill(INF)),
      from = nodes.map(() => new Int32Array(101).fill(-1)),
      dep = [],
      org = [],
      tables = {};
    let reach = { i: 0, s: s0, node: 0 };
    for (let a = 0; a < K; a++) {
      const nd = nodes[a];
      if (nd.start) {
        dep[a] = new Float64Array(101).fill(INF);
        dep[a][s0] = 0;
        org[a] = null;
      } else if (nd.end) break;
      else {
        const tb = tables[nd.kw] || (tables[nd.kw] = chargeTable(car, nd.kw, en.cap)),
          d = new Float64Array(101).fill(INF),
          og = new Int32Array(101).fill(-1);
        for (let s = 0; s <= 100; s++) {
          if (arr[a][s] < INF) {
            d[s] = arr[a][s];
            og[s] = s;
          }
          if (s > 0 && s <= maxSoc && d[s - 1] < INF) {
            const c = d[s - 1] + tb[s] - tb[s - 1];
            if (c < d[s]) {
              d[s] = c;
              og[s] = og[s - 1];
            }
          }
        }
        dep[a] = d;
        org[a] = og;
      }
      let top = -1;
      for (let s = 100; s >= 0; s--)
        if (dep[a][s] < INF) {
          top = s;
          break;
        }
      if (top < 0) continue;
      const ls = legs(cum, nd.i, marks.slice(a + 1)),
        sTop = top - nd.dp;
      let far = nd.i;
      for (let k = nd.i + 1; k <= N && sTop - (cum[k] - cum[nd.i]) >= res; k++) far = k;
      if (far > reach.i || a === 0) reach = { i: far, s: top, node: a };
      for (let b = a + 1; b < K; b++) {
        const to = nodes[b],
          l = ls[b - a - 1],
          extra = to.end ? 0 : PLUG_MIN + (mode === 'fewest' ? 600 : 7) + to.risk + 2 * to.dm;
        for (let s = Math.ceil(res); s <= 100; s++) {
          const t = dep[a][s];
          if (t >= INF) continue;
          const s1 = s - nd.dp;
          if (!ok(s1, l, res)) continue;
          const v = Math.floor(land(s1, l) - to.dp + 1e-9);
          if (v < res) continue;
          if (t + extra < arr[b][v]) {
            arr[b][v] = t + extra;
            from[b][v] = a * 101 + s;
          }
        }
        if (!to.end && must.has(to.id)) break; // a stop the driver chose cannot be skipped
      }
    }
    const trail = (b, s) => {
      const ch = [];
      while (b > 0) {
        ch.unshift({ node: nodes[b], to: s });
        const f = from[b][org[b][s]];
        b = Math.floor(f / 101);
        s = f % 101;
      }
      return ch;
    };
    let bs = -1,
      bt = INF;
    for (let s = 0; s <= 100; s++)
      if (arr[K - 1][s] < bt) {
        bt = arr[K - 1][s];
        bs = s;
      }
    if (bs < 0) return { done: false, reach, chain: trail(reach.node, reach.s), cum, nodes };
    const f = from[K - 1][bs],
      chain = trail(Math.floor(f / 101), f % 101);
    return { done: true, chain, cum, nodes };
  }

  function compatible(near, stations, car, avoid) {
    const plug = car.plug === 'gbt' ? 4 : 3;
    return near.map((x) => ({ ...x, kw: stations[x.id][plug] })).filter((x) => x.kw > 0 && !avoid.has(x.id));
  }

  /* The full plan for one direction of travel. */
  function plan(o) {
    const { p, car, cond, stations } = o,
      N = p.n - 1,
      avoid = o.avoid || new Set(),
      must = o.must || new Set();
    const mins = clock(p, cond),
      en = energy(p, car, cond, o.temps),
      all = compatible(o.near, stations, car, avoid);
    // how many other sites you could switch to if this one has a queue
    const spot = (c) => stations[c.id][1] + ',' + stations[c.id][2];
    all.forEach((c) => {
      const w = new Set();
      let solo = true;
      for (const d of all) {
        if (d === c || spot(d) === spot(c)) continue;
        const m = Math.abs(p.D[d.i] - p.D[c.i]);
        if (m < 8000) solo = false;
        if (m + d.det + c.det <= 5000) w.add(spot(d));
      }
      c.others = w.size;
      c.risk = o.calm ? 20 / (1 + w.size) : solo ? 6 : 0;
    });
    const q = { p, en, car, near: all, s0: Math.round(o.s0), res: o.res, mode: o.mode || 'fewest', must };
    let sol = solve(q, 90);
    if (!sol.done) sol = solve(q, 100);
    const cum = sol.cum,
      r = {
        ok: sol.done,
        km: p.D[N] / 1000,
        drive: mins[N],
        mins,
        en,
        gain: p.gain,
        loss: p.loss,
        all,
        cum,
        stops: [],
        s0: q.s0,
        res: q.res,
      };
    const whole = legs(cum, 0, [N])[0] || { E: 0, M: 0, R: 0, DD: 0 },
      need = Math.max(q.res + whole.M, q.res + whole.E);
    r.nonstop = 100 - whole.DD >= q.res ? Math.ceil(need - 1e-9) : Infinity;
    // Walk the plan with exact numbers, rounding each charge up to a figure you would actually aim for.
    let s = q.s0,
      i = 0,
      t = 0,
      out = 0,
      wasted = 0;
    const trace = [[p.D[0], s]],
      soc = (r.soc = [s]);
    const drive = (to) => {
      for (let k = i + 1; k <= to; k++) {
        const nx = s - (cum[k] - cum[k - 1]);
        if (nx > 100) wasted += nx - 100;
        s = Math.min(100, nx);
        soc[k] = s;
        trace.push([p.D[k], s]);
      }
      t += mins[to] - mins[i];
      i = to;
    };
    for (const c of sol.chain) {
      const nd = c.node;
      s -= out;
      drive(nd.i);
      s -= nd.dp;
      t += nd.dm;
      const cap = c.to > 90 ? 100 : 90,
        worth = Math.min(cap, s + 10),
        target = Math.max(s, Math.min(cap, Math.ceil(Math.max(c.to, worth) / 5 - 1e-9) * 5)),
        tb = chargeTable(car, nd.kw, en.cap),
        min = between(tb, s, target);
      const st = {
        id: nd.id,
        i: nd.i,
        det: nd.det,
        site: nd.kw,
        kw: Math.min(nd.kw, car.dc),
        arr: s,
        dep: target,
        min,
        kwh: ((target - s) / 100) * en.cap,
        at: t,
        must: must.has(nd.id),
        others: nd.others,
      };
      r.stops.push(st);
      trace.push([p.D[nd.i], target]);
      t += min + PLUG_MIN;
      st.leave = t;
      t += nd.dm;
      s = target;
      out = nd.dp;
      soc[nd.i] = target;
    }
    s -= out;
    if (sol.done) drive(N);
    else {
      r.reach = sol.reach.i;
      drive(Math.max(i, r.reach));
      r.next = all.find((c) => c.i > r.reach) || null;
    }
    r.arr = s;
    r.total = t;
    r.charge = r.stops.reduce((a, x) => a + x.min, 0);
    r.kwhPublic = r.stops.reduce((a, x) => a + x.kwh, 0);
    r.stops.forEach((x) => {
      x.backup = backup(r, p, x, avoid);
    });
    r.trace = trace;
    r.wasted = wasted;
    r.used = en.total;
    return r;
  }

  /* If this charger is dead or busy, where could you still get to? */
  function backup(r, p, x, avoid) {
    const pct = 100 / r.en.cap;
    let best = null;
    for (const c of r.all) {
      if (c.id === x.id || avoid.has(c.id)) continue;
      const km = Math.abs(p.D[c.i] - p.D[x.i]) / 1000 + (c.det + x.det) / 1000;
      if (km > 70) continue;
      let need, use;
      if (c.i >= x.i) {
        const l = legs(r.cum, x.i, [c.i])[0];
        need = l.M;
        use = l.E;
      } else {
        use = (r.en.back[x.i] - r.en.back[c.i]) * pct;
        let m = 0;
        for (let k = x.i - 1; k >= c.i; k--) m = Math.max(m, (r.en.back[x.i] - r.en.back[k]) * pct);
        need = m;
      }
      const extra = ((c.det + x.det) / 1000) * 0.25,
        arr = Math.min(100, x.arr - use - extra);
      if (x.arr - need - extra < 4) continue;
      const score = km * (c.i < x.i ? 1.6 : 1) + (c.kw < 30 ? 6 : 0);
      if (!best || score < best.score) best = { id: c.id, km, arr, ahead: c.i >= x.i, site: c.kw, score };
    }
    return best;
  }

  /* Battery needed to go back along the road from sample k to sample j: [net use, worst dip]. */
  const FLOOR = 5; // with a charger down, arriving on 5% is still better than being stranded
  /* The last spot before stop x where turning round still gets you to a different charger. */
  function turnBack(r, p, x) {
    const pct = 100 / r.en.cap,
      B = r.en.back,
      at = {};
    let from = 0;
    for (const y of r.stops) if (y.i < x.i) from = Math.max(from, y.i);
    for (const c of r.all) if (c.id !== x.id && c.i <= x.i && (!at[c.i] || c.det < at[c.i].det)) at[c.i] = c;
    for (let k = x.i; k >= from; k--) {
      const s = r.soc[k === x.i ? k - 1 : k];
      if (s == null) continue;
      let dip = 0;
      for (let j = k; j >= 0; j--) {
        const use = (B[k] - B[j]) * pct;
        dip = Math.max(dip, use);
        if (s - dip < FLOOR) break;
        const c = j === 0 ? { start: true, det: 0 } : at[j];
        if (!c) continue;
        const arr = Math.min(100, s - use) - (c.det / 1000) * 0.25;
        if (arr >= FLOOR) return { i: k, start: !!c.start, id: c.id, arr, km: (p.D[k] - p.D[j] + c.det) / 1000 };
      }
    }
    return null;
  }
  /* How far you can go and still drive back to the start without charging at all. */
  function homeLimit(r, p) {
    const pct = 100 / r.en.cap,
      B = r.en.back,
      end = r.stops.length ? r.stops[0].i : r.ok ? p.n - 1 : r.reach;
    for (let k = end; k >= 0; k--) {
      const s = k === end && r.stops.length ? r.stops[0].arr : r.soc[k];
      let q = s,
        ok = true;
      for (let j = k; j > 0 && ok; j--) {
        q = Math.min(100, q - (B[j] - B[j - 1]) * pct);
        ok = q >= r.res - 1e-9;
      }
      if (ok) return { i: k, arr: q };
    }
    return { i: 0, arr: r.s0 };
  }
  /* From sample k with s% left: every charger you could still reach, ahead or behind. */
  function inReach(r, p, k, s) {
    const pct = 100 / r.en.cap,
      C = r.en.cum,
      B = r.en.back,
      out = [];
    for (const c of r.all) {
      const step = c.i >= k ? 1 : -1;
      let dip = 0,
        use = 0;
      for (let j = k; j !== c.i; j += step) {
        use = (step > 0 ? C[j + 1] - C[k] : B[k] - B[j - 1]) * pct;
        dip = Math.max(dip, use);
      }
      const x = (c.det / 1000) * 0.25,
        arr = Math.min(100, s - use) - x;
      if (s - dip - x >= 3 && arr >= 3)
        out.push({
          id: c.id,
          i: c.i,
          kw: c.kw,
          ahead: c.i >= k,
          arr,
          km: (Math.abs(p.D[c.i] - p.D[k]) + c.det) / 1000,
        });
    }
    return out.sort((a, b) => a.km - b.km);
  }
  /* The rest of a trip from sample k, with the battery you really have and the energy use seen so far. */
  function onward(o, k, soc, factor = 1) {
    const p = o.p,
      n = p.n - k;
    if (n < 2) return null;
    const q = {
      pts: p.pts.slice(k),
      D: p.D.slice(k).map((d) => d - p.D[k]),
      z: p.z.slice(k),
      kmh: p.kmh.slice(k),
      n,
      gain: 0,
      loss: 0,
    };
    for (let i = 1; i < n; i++) {
      const d = q.z[i] - q.z[i - 1];
      d > 0 ? (q.gain += d) : (q.loss -= d);
    }
    return {
      ...o,
      p: q,
      near: o.near.filter((c) => c.i >= k).map((c) => ({ ...c, i: c.i - k })),
      temps: o.temps.slice(k),
      s0: clamp(Math.round(soc), 0, 100),
      cond: { ...o.cond, adjust: ((1 + (o.cond.adjust || 0) / 100) * factor - 1) * 100 },
    };
  }

  /* ROAD NETWORK: Nepal's main roads with heights, for working out how far a battery goes in every direction. */
  function network(edges) {
    const la = [],
      lo = [],
      z = [],
      seg = [];
    let nn = 0;
    edges.forEach((e) => (nn = Math.max(nn, e[0] + 1, e[1] + 1)));
    let next = nn;
    // each packed speed is km/h x2, plus 1 on a loose surface
    for (const [a, b, str] of edges) {
      let i = 0;
      const rd = () => {
        let r = 0,
          s = 0,
          c;
        do {
          c = str.charCodeAt(i++) - 63;
          r |= (c & 31) << s;
          s += 5;
        } while (c >= 32);
        return r & 1 ? ~(r >> 1) : r >> 1;
      };
      let y = 0,
        x = 0,
        h = 0,
        prev = -1;
      const P = [];
      while (i < str.length) {
        y += rd();
        x += rd();
        h += rd();
        let d = 0,
          v = 0;
        if (P.length) {
          d = rd() * 20;
          v = rd();
        }
        P.push([y / 1e4, x / 1e4, h * 4, d, v]);
      }
      P.forEach((q, k) => {
        const id = k === 0 ? a : k === P.length - 1 ? b : next++;
        if (la[id] === undefined) {
          la[id] = q[0];
          lo[id] = q[1];
          z[id] = q[2];
        }
        if (k) seg.push([prev, id, Math.max(20, q[3]), Math.max(8, q[4] >> 1), q[4] & 1]);
        prev = id;
      });
    }
    const N = next,
      adj = Array.from({ length: N }, () => []);
    seg.forEach((s, k) => {
      adj[s[0]].push(k);
      adj[s[1]].push(k);
    });
    return { N, la, lo, z, seg, adj };
  }
  /* Nearest point on the network: segment, position along it, and metres away. */
  function snap(net, ll, max = 1e9) {
    const cl = Math.cos(ll[0] * RAD),
      box = (max / 111195) * 1.05;
    let best = 1e12,
      at = null;
    for (let k = 0; k < net.seg.length; k++) {
      const [a, b] = net.seg[k],
        ay = net.la[a] - ll[0],
        by = net.la[b] - ll[0];
      if ((ay > box && by > box) || (ay < -box && by < -box)) continue;
      const ax = (net.lo[a] - ll[1]) * cl,
        bx = (net.lo[b] - ll[1]) * cl,
        dx = bx - ax,
        dy = by - ay,
        f = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-15), 0, 1),
        q = (ax + f * dx) ** 2 + (ay + f * dy) ** 2;
      if (q < best) {
        best = q;
        at = { k, f };
      }
    }
    if (!at) return null;
    at.off = Math.sqrt(best) * 111195;
    return at.off <= max ? at : null;
  }
  function heap() {
    // largest label first
    const K = [],
      V = [];
    return {
      get size() {
        return K.length;
      },
      push(k, v) {
        let i = K.length;
        K.push(k);
        V.push(v);
        while (i) {
          const p = (i - 1) >> 1;
          if (K[p] >= k) break;
          K[i] = K[p];
          V[i] = V[p];
          i = p;
        }
        K[i] = k;
        V[i] = v;
      },
      pop() {
        const k0 = K[0],
          v0 = V[0],
          k = K.pop(),
          v = V.pop(),
          n = K.length;
        if (n) {
          let i = 0;
          for (;;) {
            let c = 2 * i + 1;
            if (c >= n) break;
            if (c + 1 < n && K[c + 1] > K[c]) c++;
            if (K[c] <= k) break;
            K[i] = K[c];
            V[i] = V[c];
            i = c;
          }
          K[i] = k;
          V[i] = v;
        }
        return [k0, v0];
      },
    };
  }
  /* Best battery level possible at every point of the network, and the level needed there to get home again.
     The 3% on top covers small dips and rises that the simplified road leaves out.
     Going downhill gives energy back, so labels are raised by the height energy to keep the search exact. */
  function reach(net, o) {
    const { car, cond, ll, month, s0, res } = o,
      at = snap(net, ll, 12000);
    if (!at) return null;
    const m = car.m + 65 * cond.people + cond.luggage,
      road = ROADS[cond.road],
      f = road.v * PACE[cond.pace],
      crr = road.crr,
      loose = Math.max(crr, ROADS.rough.crr),
      adj = (1 + (cond.adjust || 0) / 100) * 1.03,
      zAt = net.z[net.seg[at.k][0]] * (1 - at.f) + net.z[net.seg[at.k][1]] * at.f;
    const cap = ((car.cap * (cond.health || 100)) / 100) * coldFactor(seasonal(month, zAt)),
      pct = 100 / cap,
      pot = ((REGEN * m * G) / 3.6e6) * adj * pct;
    const use = (d, za, zb, kmh, un) => {
      const v = (kmh * f) / 3.6,
        alt = (za + zb) / 2,
        dz = zb - za,
        th = Math.atan2(dz, d),
        t = seasonal(month, alt);
      const w =
        (((0.5 * 1.225 * Math.exp(-alt / 8500) * car.cda * v * v + (un ? loose : crr) * m * G * Math.cos(th)) * STOPGO +
          m * G * Math.sin(th)) *
          d) /
        3.6e6;
      return ((w > 0 ? w / ETA : w * REGEN) + ((0.35 + (cond.ac ? hvacKw(t) : 0)) * d) / v / 3600) * adj * pct;
    };
    const mins = (d, kmh) => (d / 1000 / (kmh * f)) * 60,
      side = (d) => use(d * 1.4, 0, 0, 22),
      N = net.N,
      z = net.z,
      S0 = new Float64Array(N).fill(-1),
      need = new Float64Array(N).fill(1e9),
      km = new Float64Array(N),
      tm = new Float64Array(N);
    const [A, B, D0, V0, U0] = net.seg[at.k],
      first = [
        [A, at.f * D0],
        [B, (1 - at.f) * D0],
      ],
      off = side(at.off);
    let h = heap();
    const done = new Uint8Array(N);
    for (const [v, d] of first) {
      const s = Math.min(100, s0 - off - use(Math.max(1, d), zAt, z[v], V0, U0));
      if (s >= res && s > S0[v]) {
        S0[v] = s;
        km[v] = (d + at.off * 1.4) / 1000;
        tm[v] = mins(d, V0) + ((at.off * 1.4) / 1000 / 22) * 60;
        h.push(s + pot * z[v], v);
      }
    }
    while (h.size) {
      const u = h.pop()[1];
      if (done[u]) continue;
      done[u] = 1;
      for (const k of net.adj[u]) {
        const g = net.seg[k],
          v = g[0] === u ? g[1] : g[0];
        if (done[v]) continue;
        const s = Math.min(100, S0[u] - use(g[2], z[u], z[v], g[3], g[4]));
        if (s >= res && s > S0[v]) {
          S0[v] = s;
          km[v] = km[u] + g[2] / 1000;
          tm[v] = tm[u] + mins(g[2], g[3]);
          h.push(s + pot * z[v], v);
        }
      }
    }
    h = heap();
    done.fill(0);
    for (const [v, d] of first) {
      const q = Math.max(res, res + off + use(Math.max(1, d), z[v], zAt, V0, U0));
      if (q <= 100 && q < need[v]) {
        need[v] = q;
        h.push(-(q + pot * z[v]), v);
      }
    }
    while (h.size) {
      const v = h.pop()[1];
      if (done[v]) continue;
      done[v] = 1;
      for (const k of net.adj[v]) {
        const g = net.seg[k],
          u = g[0] === v ? g[1] : g[0];
        if (done[u]) continue;
        const q = Math.max(res, need[v] + use(g[2], z[u], z[v], g[3], g[4]));
        if (q <= 100 && q < need[u]) {
          need[u] = q;
          h.push(-(q + pot * z[u]), u);
        }
      }
    }
    const back = (v) => S0[v] >= need[v],
      lines = { back: [], one: [] },
      P = (v) => [net.la[v], net.lo[v]],
      mix = (a, b, t) => [net.la[a] + (net.la[b] - net.la[a]) * t, net.lo[a] + (net.lo[b] - net.lo[a]) * t];
    let far = 0;
    net.seg.forEach((g) => {
      let [u, v] = g;
      const a = S0[u] >= 0,
        b = S0[v] >= 0;
      if (!a && !b) return;
      if (a && b) {
        const x = back(u),
          y = back(v);
        if (x === y) lines[x ? 'back' : 'one'].push([P(u), P(v)]);
        else {
          const [i, j] = x ? [u, v] : [v, u],
            p = S0[i] - need[i],
            q = need[j] > 1e8 ? -20 : S0[j] - need[j],
            c = mix(i, j, clamp(p / (p - q || 1), 0, 1));
          lines.back.push([P(i), c]);
          lines.one.push([c, P(j)]);
        }
      } else {
        if (!a) [u, v] = [v, u];
        const s = S0[u] - use(g[2], z[u], z[v], g[3], g[4]),
          c = mix(u, v, clamp((S0[u] - res) / (S0[u] - s || 1), 0, 1));
        lines[back(u) && S0[u] - need[u] > 4 ? 'back' : 'one'].push([P(u), c]);
      }
    });
    /* Battery on arrival at any place, given where it joins the network. */
    const to = (w) => {
      if (!w) return null;
      const [a, b, d, v, un] = net.seg[w.k],
        zw = z[a] * (1 - w.f) + z[b] * w.f;
      let best = null;
      if (w.k === at.k) {
        const x = Math.abs(w.f - at.f) * d,
          s = s0 - off - side(w.off) - use(Math.max(1, x), zAt, zw, v, un),
          r = res + off + side(w.off) + use(Math.max(1, x), zw, zAt, v, un);
        return s >= res
          ? {
              s: Math.min(100, s),
              km: (x + (w.off + at.off) * 1.4) / 1000,
              min: mins(x, v) + (((w.off + at.off) * 1.4) / 1000 / 22) * 60,
              back: s >= r,
            }
          : null;
      }
      for (const [n, x] of [
        [a, w.f * d],
        [b, (1 - w.f) * d],
      ]) {
        if (S0[n] < 0) continue;
        const s = Math.min(100, S0[n] - use(Math.max(1, x), z[n], zw, v, un)) - side(w.off);
        if (s < res || (best && best.s >= s)) continue;
        best = { s, km: km[n] + (x + w.off * 1.4) / 1000, min: tm[n] + mins(x, v) + ((w.off * 1.4) / 1000 / 22) * 60 };
      }
      if (best) {
        let r = 1e9;
        for (const [n, x] of [
          [a, w.f * d],
          [b, (1 - w.f) * d],
        ])
          if (need[n] < 1e8) r = Math.min(r, need[n] + side(w.off) + use(Math.max(1, x), zw, z[n], v, un));
        best.back = best.s >= r;
      }
      return best;
    };
    return { lines, to, S0, need, km, at };
  }

  /* Lowest starting charge that still completes the trip, stops included. */
  function minStart(o) {
    let lo = Math.ceil(o.res),
      hi = 100;
    if (!plan({ ...o, s0: 100 }).ok) return null;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      plan({ ...o, s0: m }).ok ? (hi = m) : (lo = m + 1);
    }
    return lo;
  }

  /* The 25 km that take the most out of the battery. */
  function hardest(p, r) {
    let best = { use: 0 };
    for (let a = 0, b = 0; a < p.n; a++) {
      b = Math.max(b, a);
      while (b < p.n - 1 && p.D[b + 1] - p.D[a] <= 25000) b++;
      for (let k = a + 1; k <= b; k++) {
        const u = r.cum[k] - r.cum[a];
        if (u > best.use) best = { use: u, a, b: k, climb: p.z[k] - p.z[a] };
      }
    }
    return best;
  }
  function longestGap(p, r) {
    const xs = [0, ...r.all.map((c) => c.i), p.n - 1];
    let g = { km: 0 };
    for (let k = 1; k < xs.length; k++) {
      const km = (p.D[xs[k]] - p.D[xs[k - 1]]) / 1000;
      if (km > g.km) g = { km, a: xs[k - 1], b: xs[k] };
    }
    return g;
  }

  /* Kilometres of a line that lie outside a border polygon. */
  function outsideKm(line, ring) {
    const inside = (p) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
          b = ring[j];
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
      }
      return c;
    };
    let km = 0,
      since = 1e9,
      was = false;
    for (let i = 1; i < line.length; i++) {
      const d = hav(line[i - 1], line[i]);
      since += d;
      if (since > 300) {
        was = !inside(line[i]);
        since = 0;
      }
      if (was) km += d / 1000;
    }
    return km;
  }

  /* Sunrise and sunset in minutes after midnight, Nepal time. day = Date in UTC fields. */
  function sun(ll, day) {
    const n = Math.floor((day - Date.UTC(day.getUTCFullYear(), 0, 0)) / 864e5),
      B = (2 * Math.PI * (n - 81)) / 364,
      eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const dec = -23.44 * RAD * Math.cos((2 * Math.PI * (n + 10)) / 365),
      f = ll[0] * RAD,
      h = (Math.acos((Math.sin(-0.833 * RAD) - Math.sin(f) * Math.sin(dec)) / (Math.cos(f) * Math.cos(dec))) / RAD) * 4,
      noon = 720 + 4 * (86.25 - ll[1]) - eot;
    return { rise: noon - h, set: noon + h };
  }
  /* Typical temperature when no forecast is available: Terai monthly means, cooler with height. */
  const seasonal = (month, z) => [15, 18, 24, 29, 31, 31, 30, 30, 29, 26, 21, 17][month] - (6 * z) / 1000;

  return {
    hav,
    resample,
    smooth,
    profile,
    reverse,
    clock,
    energy,
    chargeKw,
    nearRoute,
    plan,
    minStart,
    hardest,
    longestGap,
    sun,
    seasonal,
    outsideKm,
    PLUG_MIN,
    compatible,
    turnBack,
    homeLimit,
    inReach,
    onward,
    network,
    snap,
    reach,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
