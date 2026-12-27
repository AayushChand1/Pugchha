/* LIVE TRIP: compares the battery you really have with the plan, and plans the rest again as you drive. */
let live = null,
  watch = null,
  lock = null,
  lastBad = false;
const saveLive = () =>
  live &&
  store.set('live', {
    key: live.key,
    dir: live.dir,
    k: live.k,
    log: live.log,
    done: [...live.done],
    at: Date.now(),
    set: Object.fromEntries(TRIPK.map((k) => [k, S[k]])),
    must: [...edits[live.dir].must],
    avoid: [...edits[live.dir].avoid].map(S_KEY),
    title: live.title,
  });
function startLive(from) {
  const e = dir === 'back' ? [...S.pts].reverse() : S.pts;
  live = {
    key: trip.key,
    dir,
    k: 0,
    log: [{ i: 0, s: R[dir].s0 }],
    done: new Set(),
    manual: false,
    gps: 'wait',
    off: 0,
    title: `${e[0].n} to ${e[e.length - 1].n}`,
    ...from,
  };
  lastBad = false;
  view = 'live';
  updateLive();
  setView('live');
  placeChart();
  drawRoute(true);
  follow();
}
function follow() {
  stopWatch();
  if (!navigator.geolocation) {
    live.gps = 'none';
    updateLive();
    return;
  }
  watch = navigator.geolocation.watchPosition(
    (p) => {
      if (!live) return;
      const c = p.coords;
      live.gps = 'on';
      if (!live.manual) place([c.latitude, c.longitude], c.accuracy);
    },
    (e) => {
      if (!live) return;
      live.gps = e.code === 1 ? 'blocked' : 'lost';
      updateLive();
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 },
  );
  if (navigator.wakeLock)
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        live ? (lock = l) : l.release();
      })
      .catch(() => {});
}
function stopWatch() {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null;
  if (lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}
document.addEventListener('visibilitychange', () => {
  if (live && watch != null && !document.hidden && navigator.wakeLock)
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        live ? (lock = l) : l.release();
      })
      .catch(() => {});
});
/* Put a GPS position on the route. Too far away means the driver has left the planned road. */
function place(ll, acc = 0) {
  const p = curProf(),
    line = live.dir === 'back' ? curRoute().line.slice().reverse() : curRoute().line,
    h = Engine.nearRoute(p, [['', ...ll]], line, 1e8)[0];
  live.ll = ll;
  // index on the sampled road; where the road doubles back, keep to the part nearest the last position
  const cl = Math.cos((ll[0] * Math.PI) / 180),
    c = [];
  for (let j = 0; j < p.n - 1; j++) {
    const ax = (p.pts[j][1] - ll[1]) * cl,
      ay = p.pts[j][0] - ll[0],
      dx = (p.pts[j + 1][1] - p.pts[j][1]) * cl,
      dy = p.pts[j + 1][0] - p.pts[j][0],
      t = clampN(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-15), 0, 1);
    c.push([Math.hypot(ax + t * dx, ay + t * dy) * 111195, Math.round(j + t)]);
  }
  const m = Math.min(...c.map((x) => x[0])),
    i = c.filter((x) => x[0] <= m + 120).sort((a, b) => Math.abs(a[1] - live.k) - Math.abs(b[1] - live.k))[0][1];
  live.off = h.off - acc > 1500 ? h.off : 0;
  if (!live.off) live.k = i;
  updateLive();
}
/* Real use against planned use between battery readings. A few percent of plan is mixed in so one reading cannot swing it. */
function liveFactor(cum) {
  let a = 0,
    b = 0;
  for (let j = 1; j < live.log.length; j++) {
    const x = live.log[j - 1],
      y = live.log[j];
    if (y.i > x.i && !y.up) {
      a += x.s - y.s;
      b += cum[y.i] - cum[x.i];
    }
  }
  return b < 3 ? 1 : clampN((a + 8) / (b + 8), 0.7, 1.7);
}
function updateLive() {
  if (!live || !trip) return;
  dir = live.dir;
  compute();
  const q = { ...(dir === 'back' ? R.backQ : R.goQ), s0: live.log[0].s },
    base = (R[dir] = Engine.plan(q)),
    p = curProf(),
    N = p.n - 1,
    k = (live.k = clampN(live.k, 0, N)),
    cum = base.cum,
    f = (live.f = liveFactor(cum)),
    last = live.log[live.log.length - 1];
  const est = (live.est = clampN(last.s - (cum[k] - cum[last.i]) * f, 0, 100)),
    next = base.stops.find((x) => x.i >= k && !live.done.has(x.id));
  let sub = null,
    tight = false;
  const go = (res) => {
    const o = Engine.onward({ ...q, res }, k, est, f);
    if (!o) return null;
    const a = Engine.plan(o);
    if (next && a.ok && a.stops.length && a.stops[0].id !== next.id) {
      const b = Engine.plan({ ...o, must: new Set([...o.must, next.id]) });
      if (b.ok && b.stops.length <= a.stops.length) return b;
    }
    return a;
  };
  if (k < N) {
    sub = go(q.res);
    if (!sub.ok && q.res > 5) {
      const t = go(5);
      if (t.ok) {
        sub = t;
        tight = true;
      }
    }
  }
  const past = [...live.log.filter((x) => x.i <= k).map((x) => [p.D[x.i], x.s]), [p.D[k], est]];
  const r = (live.r = sub
    ? {
        ...sub,
        stops: sub.stops.map((x) => ({ ...x, i: x.i + k, backup: x.backup })),
        trace: past.concat(sub.trace.map((t) => [t[0] + p.D[k], t[1]])),
        reach: sub.reach == null ? null : sub.reach + k,
        all: base.all,
        res: tight ? 5 : q.res,
      }
    : { ...base, ok: true, stops: [], trace: past, arr: est, total: 0 });
  live.tight = tight;
  live.arrived = k >= N;
  live.changed = next && r.ok && r.stops[0] && r.stops[0].id !== next.id ? next : null;
  live.skipped = next && r.ok && !r.stops.length ? next : null;
  live.inReach =
    r.ok && !tight
      ? []
      : Engine.inReach(
          { ...base, en: { ...base.en, cum: base.en.cum.map((x) => x * f), back: base.en.back.map((x) => x * f) } },
          p,
          k,
          est,
        ).slice(0, 4);
  const x = r.stops[0];
  live.tb = null;
  if (x && !x.backup) {
    const soc = [];
    sub.soc.forEach((s, j) => (soc[j + k] = s));
    live.tb = Engine.turnBack(
      { ...base, soc, stops: r.stops, en: { ...base.en, back: base.en.back.map((v) => v * f) } },
      p,
      x,
    );
  }
  live.plan = base.soc[k];
  saveLive();
  if (view === 'live' && tab === 'plan') {
    renderLive();
    drawRoute(false);
    renderChart(r, p);
  }
}
function renderLive() {
  const r = live.r,
    p = curProf(),
    now = npNow(),
    k = live.k,
    N = p.n - 1,
    x = r.stops[0],
    tot = p.D[N] / 1000,
    here = p.D[k] / 1000,
    diff = live.plan == null ? 0 : live.est - live.plan,
    B = live.title.split(' to ').pop();
  const next0 = () => R[dir].stops.some((s) => s.i >= k && !live.done.has(s.id)),
    say = (c, i, h, t, extra = '') => `<div class="verdict ${c}">${ico(i)}<h3>${h}</h3><p>${t}</p>${extra}</div>`,
    nm = (id) => esc(STATIONS[id][0]),
    kmTo = (i) => kmT((p.D[i] - p.D[k]) / 1000);
  let h,
    bad = false;
  const bk = live.inReach[0];
  if (live.off)
    h = say(
      'bad',
      'warn',
      'You are off the planned road',
      `You are about ${kmT(live.off / 1000)} km away from it, so the battery figures below are paused.`,
      '<div class="fix"><button class="btn sm pri" data-act="replan">Plan again from here</button></div>',
    );
  else if (live.arrived) h = say('ok', 'ok', 'You have arrived', `${esc(B)}, with about ${pc(live.est)} left.`);
  else if (!r.ok) {
    bad = true;
    h = say(
      'bad',
      'no',
      'You will not make it as planned',
      bk
        ? `${bk.ahead ? 'Go straight to' : 'Turn round and go to'} <b>${nm(bk.id)}</b>, ${kmT(Math.max(0.1, bk.km))} km ${bk.ahead ? 'ahead' : 'back'}. You would get there with ${pc(bk.arr)}.`
        : 'No fast charger is in reach. Slow down, turn the AC off, and look for a hotel or house with a socket.',
    );
  } else if (live.tight) {
    bad = true;
    h = say(
      'bad',
      'warn',
      'Very tight',
      `You would drop below your ${S.reserve}% limit${x ? ` before ${nm(x.id)}, arriving with ${pc(x.arr)}` : `, reaching ${esc(B)} with ${pc(r.arr)}`}. ${bk && bk.arr > (x ? x.arr : r.arr) + 3 ? `Safer: ${bk.ahead ? 'stop at' : 'turn round to'} <b>${nm(bk.id)}</b>, ${kmT(Math.max(0.1, bk.km))} km ${bk.ahead ? 'ahead' : 'back'}.` : 'Slow down and turn the AC off.'}`,
    );
  } else if (live.changed)
    h = say(
      'warn',
      'bolt',
      'Change of plan',
      `Charge at <b>${nm(x.id)}</b> in ${kmTo(x.i)} km instead of ${nm(live.changed.id)}.`,
    );
  else if (live.skipped)
    h = say('ok', 'ok', 'You can skip the next charge', `You have enough to reach ${esc(B)} with ${pc(r.arr)}.`);
  else if (x && !next0())
    h = say(
      'warn',
      'bolt',
      'You need another charge',
      `Stop at <b>${nm(x.id)}</b> in ${kmTo(x.i)} km. You will arrive with ${pc(x.arr)}.`,
    );
  else if (diff < -5)
    h = say(
      'warn',
      'warn',
      'Using more than planned',
      `You are ${Math.round(-diff)}% below the plan, but still fine. ${x ? `Next charge is in ${kmTo(x.i)} km.` : ''}`,
    );
  else
    h = say(
      'ok',
      'ok',
      'On track',
      x ? `Next charge in ${kmTo(x.i)} km, arriving with ${pc(x.arr)}.` : `You will reach ${esc(B)} with ${pc(r.arr)}.`,
    );
  if (bad && !lastBad && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive))
    try {
      navigator.vibrate([250, 120, 250]);
    } catch {}
  lastBad = bad;
  $('lvT').textContent = live.title;
  $('lvS').innerHTML = h;
  const g = {
    on: 'Following your GPS.',
    wait: 'Looking for your GPS position…',
    none: 'This device has no GPS here. Drag the slider to where you are.',
    blocked: 'Location is blocked. Allow it for this page, or drag the slider to where you are.',
    lost: 'GPS signal lost. Drag the slider to where you are.',
  }[live.gps];
  const a = $('lvKm');
  a.max = N;
  a.value = k;
  a.style.setProperty('--p', (k / N) * 100 + '%');
  a.style.setProperty('--c', 'var(--blue)');
  a.setAttribute('aria-valuetext', `km ${Math.round(here)} of ${Math.round(tot)}`);
  $('lvKmO').textContent = `km ${Math.round(here)} of ${Math.round(tot)}`;
  $('lvGps').innerHTML = live.manual
    ? 'You set this by hand. <button class="linkbtn" style="padding:0 4px;min-height:32px" data-act="usegps">Follow GPS instead</button>'
    : g;
  const b = $('lvB');
  b.value = Math.round(live.est);
  paint(b);
  const last = live.log[live.log.length - 1],
    since = (p.D[k] - p.D[last.i]) / 1000;
  $('lvBh').innerHTML =
    (live.log.length > 1 || since >= 1 ? `Estimated from your reading at km ${Math.round(p.D[last.i] / 1000)}. ` : '') +
    (since > 25 && !live.arrived
      ? '<b>Check the car and set the real figure now.</b>'
      : 'Set it to what your car shows, and again after charging.') +
    (live.plan != null && k ? ` The plan expected ${pc(live.plan)} here.` : '');
  const fp = Math.round((live.f - 1) * 100);
  $('lvN').hidden = !!(live.arrived || live.off);
  $('lvN').innerHTML = [
    [kmT(tot - here) + ' km', 'to go'],
    r.ok && !live.arrived ? [hm(plus(now, r.total)), 'arrive about'] : ['–', 'arrive about'],
    [r.ok ? pc(r.arr) : '–', 'battery at the end'],
    [Math.abs(fp) < 3 ? 'As planned' : `${Math.abs(fp)}% ${fp > 0 ? 'more' : 'less'}`, 'energy use'],
  ]
    .map(([u, v]) => `<div><b>${u}</b><small>${v}</small></div>`)
    .join('');
  let s = '';
  if (live.inReach.length)
    s += `<div class="card"><h2>Chargers you can still reach</h2>${live.inReach.map((c) => `<div class="st"><div class="hd"><h3>${nm(c.id)}</h3><b>${kmT(Math.max(0.1, c.km))} km</b></div><p class="hint" style="margin:2px 0 4px">${c.ahead ? 'Ahead' : 'Behind you, turn round'}, ${c.kw} kW ${plugTag(S.plug)}, arrive with about ${pc(c.arr)}</p><div class="mini"><a class="linkbtn" target="_blank" rel="noopener" href="${dirURL([STATIONS[c.id][1], STATIONS[c.id][2]])}">Directions</a><a class="linkbtn" target="_blank" rel="noopener" href="${lookURL(STATIONS[c.id])}">Phone and photos</a></div></div>`).join('')}</div>`;
  if (!live.arrived && !live.off)
    r.stops.forEach((x, i) => {
      const t = STATIONS[x.id];
      s += `<div class="card"><h2>${i ? 'After that' : 'Next charge'}</h2><div class="st"><div class="hd"><h3>${nm(x.id)}</h3><b>in ${kmTo(x.i)} km</b></div><p class="hint" style="margin:2px 0 6px">${esc(t[5])}, ${x.site} kW ${plugTag(S.plug)}. Arrive about ${hm(plus(now, x.at))} with ${pc(x.arr)}, charge ${dur(x.min)} to ${pc(x.dep)}.</p>${i ? '' : turnText(live.tb, p, k, x) + nearby(x.id)}<div class="mini"><a class="linkbtn" target="_blank" rel="noopener" href="${dirURL([t[1], t[2]])}">Directions</a><a class="linkbtn" target="_blank" rel="noopener" href="${lookURL(t)}">Phone and photos</a><button class="linkbtn" data-act="broken" data-id="${x.id}">Not working</button></div></div></div>`;
    });
  $('lvStops').innerHTML = s;
}
/* The last place to change your mind before a charger that has no backup. */
function turnText(tb, p, k, x) {
  if (!tb) return '';
  const to = tb.start ? 'your starting point' : esc(STATIONS[tb.id][0]);
  if (tb.i >= x.i)
    return `<div class="plan-b"><b>If it is busy or broken:</b> turn round. You could still get back to ${to}, ${kmT(tb.km)} km away, with ${pc(tb.arr)}.</div>`;
  if (k != null && tb.i <= k)
    return `<div class="plan-b no"><b>You are past the turn-back point.</b> You can no longer get back to another charger, so phone ahead now.</div>`;
  return `<div class="plan-b no"><b>Turn-back point: km ${Math.round(p.D[tb.i] / 1000)}${k != null ? `, in ${kmT((p.D[tb.i] - p.D[k]) / 1000)} km` : ''}.</b> Phone the charger before you pass it. After that you cannot get back to ${to} if this one is down.</div>`;
}
function setReading(v) {
  const p = curProf(),
    last = live.log[live.log.length - 1],
    up = v > live.est + 3,
    near = live.r.stops.find((x) => Math.abs(p.D[x.i] - p.D[live.k]) < 3000);
  if (last.i === live.k && !up && !last.up && live.log.length > 1) last.s = v;
  else live.log.push({ i: live.k, s: v, ...(up ? { up: 1 } : {}) });
  if (up && near) {
    live.done.add(near.id);
    edits[dir].must.delete(near.id);
  }
  updateLive();
}
function endLive() {
  stopWatch();
  live = null;
  store.set('live', null);
  showResume();
  if (trip) {
    compute();
    view = 'result';
    if (tab === 'plan') {
      setView('result');
      placeChart();
      render();
      drawRoute(true);
    }
  }
}
/* Leave the live trip for another plan. It stays saved, so the form can offer to continue it. */
function pauseLive() {
  if (!live) return;
  stopWatch();
  live = null;
  view = 'form';
  placeChart();
}
function showResume() {
  const l = store.get('live', null),
    b = $('resume'),
    ok = l && !live && Date.now() - l.at < 36 * 36e5 && store.get('cache', []).some((c) => c.key === l.key);
  b.hidden = !ok;
  if (ok)
    b.innerHTML = `<h2>Trip in progress</h2><p>${esc(l.title)}</p><div style="display:flex;gap:8px;margin-top:14px"><button class="btn sm pri" data-act="resume">Continue</button><button class="btn sm" data-act="forget">Forget it</button></div>`;
}
async function resumeLive() {
  const l = store.get('live', null);
  if (!l) return;
  S = { ...S, ...l.set };
  sane();
  saveState();
  carOptions();
  renderRoute();
  syncForm();
  drawChargers();
  trip = null;
  await planTrip();
  if (!trip || view !== 'result') return;
  if (l.dir === 'back' && !S.ret) return;
  dir = l.dir;
  edits[dir].must = new Set(l.must);
  edits[dir].avoid = new Set((l.avoid || []).flatMap((k) => byKey.get(k) || []));
  startLive({ k: l.k, log: l.log, done: new Set(l.done) });
}
