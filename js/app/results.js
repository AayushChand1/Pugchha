/* RESULTS */
let minKey = '',
  minVal = null;
function render() {
  const r = cur(),
    p = curProf(),
    q = dir === 'back' ? R.backQ : R.goQ,
    dep = depOf(dir),
    ends = dir === 'back' ? [...S.pts].reverse() : S.pts,
    A = ends[0].n,
    B = ends[ends.length - 1].n,
    car = myCar();
  $('rTitle').textContent = `${A} to ${B}`;
  $('rSub').textContent = `${car.full.split(' · ')[0]}, ${dayName(dep)}, ${hm(dep)}`;
  $('dirSeg').hidden = !S.ret;
  $$('input[name=dir]').forEach((e) => (e.checked = e.value === dir));
  renderVerdict(r, p, q, dep);
  $('what').disabled = dir === 'back' && !S.retCharge;
  $('whatL').textContent = dir === 'back' ? 'Battery when you start back' : 'Battery when you leave';
  const w = $('what');
  if (document.activeElement !== w || +w.value !== (dir === 'back' ? backStartSafe() : S.start))
    w.value = dir === 'back' ? backStartSafe() : S.start;
  paint(w);
  const mk = [
    dir,
    trip.key,
    trip.sel,
    JSON.stringify([car, cond(), q.res, q.mode, q.calm, [...q.avoid], [...q.must], depOf(dir)]),
    !!wx[dir],
  ].join();
  if (mk !== minKey) {
    minKey = mk;
    minVal = Engine.minStart(q);
  }
  const ms = minVal;
  $('whatHint').textContent =
    dir === 'back' && !S.retCharge
      ? 'This is what is left when you arrive. Turn on charging at the destination to change it.'
      : r.nonstop <= 100
        ? `Leave with ${r.nonstop}% or more to drive the whole way without stopping.${ms && ms < r.nonstop ? ` With stops, ${ms}% is enough.` : ''}`
        : ms
          ? `Too far for one charge in this car. With stops, you need at least ${ms}% to set off.`
          : 'No starting level makes this trip work with these settings.';
  const kwh = r.used,
    cost = costOf(r);
  $('rNums').innerHTML = [
    [kmT(r.km) + ' km', 'distance'],
    r.ok ? [dur(r.total), r.stops.length ? 'with charging' : 'driving'] : [dur(r.drive), 'driving'],
    [kwh.toFixed(1) + ' kWh', 'energy'],
    [rs(cost.ev), 'electricity'],
  ]
    .map(([a, b]) => `<div><b>${a}</b><small>${b}</small></div>`)
    .join('');
  const rr = $('rRoutes');
  rr.hidden = trip.routes.length < 2;
  if (trip.routes.length > 1)
    rr.innerHTML =
      '<h2>Choose a road</h2><div class="alts">' +
      trip.routes
        .map(
          (o, i) =>
            `<button data-act="route" data-i="${i}" ${i === trip.sel ? 'aria-current="true" style="background:var(--pine-soft)"' : ''}><b>${esc(o.name || 'Road ' + (i + 1))}</b><br><small>${kmT(o.km)} km${i === trip.sel ? ', showing now' : ''}</small></button>`,
        )
        .join('') +
      '</div>';
  $('foot').hidden = !r.ok;
  renderTimeline(r, p, dep, ends);
  renderAlerts(r, p, dep);
  mealTip(r, q, dep);
  renderEnergy(r);
  renderCost(r, cost);
  renderChart(r, p);
  if ($('dCmp').open) renderCompare();
  if ($('dKm').open) renderKm(r, p, dep);
}
function renderVerdict(r, p, q, dep) {
  let h;
  const n = r.stops.length,
    noB = r.stops.filter((x) => !x.backup).length;
  if (r.ok) {
    const arr = `Arrive around <b>${at(dep, r.total)}</b> with <b>${pc(r.arr)}</b> battery.`;
    h = n
      ? `<div class="verdict ok plug">${ico('bolt')}<h3>Yes, with ${n} charging stop${n > 1 ? 's' : ''}</h3><p>${arr} About ${dur(r.charge)} plugged in.${noB ? ` ${n === 1 ? 'That charger has' : noB === n ? 'None of the chargers have' : `${noB} of the chargers ${noB > 1 ? 'have' : 'has'}`} ${n === 1 || noB !== n ? 'no ' : 'a '}backup in reach, so phone ahead.` : ''}</p>${r.nonstop <= 100 && r.nonstop - r.s0 <= 20 && !q.must.size ? `<div class="fix"><button class="btn sm" data-act="fix" data-set='${esc(JSON.stringify(dir === 'back' ? { retSoc: r.nonstop, retCharge: true } : { start: r.nonstop }))}'>Leave with ${r.nonstop}% and skip charging</button></div>` : ''}</div>`
      : `<div class="verdict ok">${ico('ok')}<h3>Yes, no charging needed</h3><p>${arr}</p></div>`;
  } else {
    const at0 = kmT(p.D[r.reach] / 1000),
      nx = r.next,
      pl = PLUG[S.plug];
    const why =
      r.s0 <= r.res
        ? `You start at ${r.s0}%, which is already at your ${r.res}% limit.`
        : `You would hit your ${r.res}% limit around km ${at0} of ${kmT(r.km)}. ` +
          (nx
            ? `The next ${pl} fast charger is at km ${kmT(p.D[nx.i] / 1000)}, ${kmT((p.D[nx.i] - p.D[r.reach]) / 1000)} km too far.`
            : `There is no ${pl} fast charger on the road after that.`);
    h = `<div class="verdict bad">${ico('no')}<h3>Not with this plan</h3><p>${why}</p>${fixes(r, q)}</div>`;
  }
  $('rVerdict').innerHTML = h;
}
/* When a trip fails, test the obvious changes and offer only those that really work. */
function fixes(r, q) {
  const out = [],
    t = (o, label, set) => {
      if (out.length < 3 && Engine.plan({ ...q, ...o }).ok)
        out.push(`<button class="btn sm" data-act="fix" data-set='${esc(JSON.stringify(set))}'>${label}</button>`);
    };
  const sk = dir === 'back' ? 'retSoc' : 'start',
    full = dir === 'back' ? { retSoc: 100, retCharge: true } : { start: 100 },
    low = Math.min(S.reserve, 8);
  if (edits[dir].avoid.size || edits[dir].must.size) {
    const av = new Set([...q.avoid].filter(isBroken));
    t({ avoid: av, must: new Set() }, 'Undo my charger changes', { _reset: 1 });
  }
  if (q.s0 < 100) t({ s0: 100 }, 'Leave with 100%', full);
  if (S.reserve > 8) t({ res: low }, 'Allow down to 8%', { reserve: low });
  if (q.s0 < 100 && S.reserve > 8 && !out.length)
    t({ s0: 100, res: low }, 'Leave with 100% and allow down to 8%', { ...full, reserve: low });
  if (!out.length) {
    const c = { ...q.cond, ac: false, pace: 'relaxed' };
    t({ s0: 100, res: low, cond: c }, '100% start, 8% limit, AC off, relaxed driving', {
      ...full,
      reserve: low,
      ac: false,
      pace: 'relaxed',
    });
  }
  if (out.length) return `<div class="fix">${out.join('')}</div>`;
  const cars = CARS.filter((c) => c.plug === S.plug && Engine.plan({ ...q, car: c, s0: 100 }).ok)
    .sort((a, b) => a.cap - b.cap)
    .slice(0, 3);
  return `<p style="margin-top:6px">${
    cars.length
      ? `From a full charge, a ${cars
          .map((c) => esc(c.full.split(' · ')[0]))
          .filter((x, i, a) => a.indexOf(x) === i)
          .join(', ')
          .replace(/, ([^,]*)$/, ' or $1')} could do it.`
      : `No ${PLUG[S.plug]} car in the list can do this road with today's fast chargers. You would need slow charging at a hotel on the way.`
  }</p>`;
}
const costOf = (r) => {
  const pub = Math.min(r.used, r.kwhPublic || 0),
    home = r.used - pub;
  return { pub, home, ev: pub * S.pPub + home * S.pHome, petrol: (r.km / S.kmpl) * S.pPet };
};
function renderTimeline(r, p, dep, ends) {
  const stone = (km, cls = '') => `<div class="stone"><i>km</i><b>${Math.round(km)}</b></div>`;
  const leg = (a, b, s1, s2) => {
    let up = 0;
    for (let k = a + 1; k <= b; k++) up += Math.max(0, p.z[k] - p.z[k - 1]);
    const km = (p.D[b] - p.D[a]) / 1000;
    if (km < 0.5) return '<li><div></div><div class="leg"></div></li>';
    return `<li><div></div><div class="leg">${kmT(km)} km, ${dur(r.mins[b] - r.mins[a])}, climbs ${Math.round(up / 10) * 10} m, ${s1 - s2 >= 0 ? `uses ${Math.round(s1) - Math.round(s2)}%` : `gains ${Math.round(s2) - Math.round(s1)}%`}</div></li>`;
  };
  let h = `<li>${stone(0)}<div><h4>${esc(ends[0].n)}</h4><div class="meta">Leave ${hm(dep)} with ${pc(r.s0)}</div></div></li>`,
    i = 0,
    s = r.s0;
  // places the driver added on the way, placed between the charging stops
  const V = curRoute()
    .via.map((f, k) => ({ f: dir === 'back' ? 1 - f : f, n: S.pts[k + 1].n }))
    .map((v) => ({ i: Math.round(v.f * (p.n - 1)), n: v.n }))
    .sort((a, b) => a.i - b.i);
  const passVias = (to) => {
    while (V.length && V[0].i <= to) {
      const v = V.shift(),
        d = p.D[v.i];
      if (!r.ok && v.i > r.reach) return;
      let q = s;
      for (const z of r.trace) {
        if (z[0] <= d + 1) q = z[1];
        else break;
      }
      if (v.i === i) q = s;
      const t =
        r.mins[v.i] +
        r.stops.filter((x) => x.i <= i && x.i <= v.i && i > 0).reduce((a, x) => Math.max(a, x.leave - r.mins[x.i]), 0);
      h +=
        leg(i, v.i, s, q) +
        `<li>${stone(d / 1000)}<div><h4>${esc(v.n)}</h4><div class="meta">Reach ${at(dep, t)} with ${pc(q)}</div></div></li>`;
      i = v.i;
      s = q;
    }
  };
  r.stops.forEach((x, k) => {
    passVias(x.i - 1);
    const t = STATIONS[x.id],
      b = x.backup,
      bs = b && STATIONS[b.id],
      tb = b ? null : Engine.turnBack(r, p, x);
    h += leg(i, x.i, s, x.arr);
    h += `<li class="stop">${stone(p.D[x.i] / 1000)}<div><h4>${esc(t[0])}</h4><div class="meta">${esc(t[5])}, ${x.site} kW ${plugTag(S.plug)}${x.det > 300 ? `, ${kmT(x.det / 1000)} km off the road` : ''}</div>
      <div class="chg"><span>${pc(x.arr)}</span><div class="bar"><i style="width:${x.arr}%"></i><b style="left:${x.arr}%;width:${Math.max(0, x.dep - x.arr)}%"></b></div><span>${pc(x.dep)}</span></div>
      ${x.min < 1 ? '<div class="meta" style="margin-bottom:12px">You already have enough here, so charging is optional.</div>' : `<dl class="facts"><div><dt>Arrive</dt><dd>${at(dep, x.at)}</dd></div><div><dt>Charge</dt><dd>${dur(x.min)}</dd></div><div><dt>Leave</dt><dd>${at(dep, x.leave)}</dd></div><div><dt>Cost</dt><dd>${rs(x.kwh * S.pPub)}</dd></div></dl>`}
      ${tb && tb.i >= x.i ? turnText(tb, p, null, x) : `<div class="plan-b ${b ? '' : 'no'}">${b ? `<b>If it is busy or broken:</b> ${esc(bs[0])}, ${kmT(Math.max(0.1, b.km))} km ${b.ahead ? 'further on' : 'back'}, ${b.site} kW. You would get there with ${pc(b.arr)}.` : '<b>No backup in reach.</b> If this charger is down you would be stuck here, so phone before you set off.'}</div>${turnText(tb, p, null, x)}`}
      <div class="walk">${ico('queue')}<span>${x.others ? `${x.others} other fast charger${x.others > 1 ? 's' : ''} within 5 km if there is a queue.` : 'The only fast charger within 5 km, so a queue means waiting.'}</span></div>${nearby(x.id)}
      <div class="mini"><button class="linkbtn" data-act="alts" data-id="${x.id}" aria-expanded="${openAlt === x.id}">Change</button><a class="linkbtn" target="_blank" rel="noopener" href="${lookURL(t)}">Phone and photos</a><button class="linkbtn" data-act="broken" data-id="${x.id}">Not working</button></div>${openAlt === x.id ? altList(x, p) : ''}</div></li>`;
    i = x.i;
    s = x.dep;
  });
  passVias(p.n - 2);
  if (r.ok) {
    h +=
      leg(i, p.n - 1, s, r.arr) +
      `<li>${stone(r.km)}<div><h4>${esc(ends[ends.length - 1].n)}</h4><div class="meta">Arrive ${at(dep, r.total)} with ${pc(r.arr)}</div></div></li>`;
  } else
    h +=
      (r.reach > i ? leg(i, r.reach, s, r.arr) : '') +
      `<li>${stone(p.D[r.reach] / 1000)}<div><h4>Battery limit reached</h4><div class="meta">${kmT((p.D[p.n - 1] - p.D[r.reach]) / 1000)} km short of ${esc(ends[ends.length - 1].n)}</div></div></li>`;
  $('rTl').innerHTML = h;
  const e = edits[dir],
    near = curRoute().near,
    nb = near.filter((c) => isBroken(c.id)).length;
  $('rReset').innerHTML =
    e.avoid.size || e.must.size
      ? `<button class="linkbtn no-print" data-act="reset">Undo my charger changes</button>`
      : nb
        ? `<p class="hint">Skipping ${nb} charger${nb > 1 ? 's' : ''} you marked as not working.</p>`
        : '';
}
function altList(x, p) {
  const q = dir === 'back' ? R.backQ : R.goQ,
    r = cur(),
    c = r.all
      .filter((c) => c.id !== x.id && Math.abs(p.D[c.i] - p.D[x.i]) < 40000 && !r.stops.some((s) => s.id === c.id))
      .map((c) => {
        const m = new Set(q.must);
        m.delete(x.id);
        m.add(c.id);
        const a = new Set(q.avoid);
        a.add(x.id);
        const t = Engine.plan({ ...q, must: m, avoid: a });
        return { c, t };
      })
      .filter((o) => o.t.ok && o.t.stops.some((s) => s.id === o.c.id))
      .sort((a, b) => a.t.total - b.t.total)
      .slice(0, 6);
  if (!c.length) return '<p class="hint">No other charger near here works for this trip.</p>';
  return `<div class="alts">${c
    .map(({ c, t }) => {
      const s = STATIONS[c.id],
        d = Math.round(t.total - r.total);
      return `<button data-act="use" data-id="${c.id}" data-old="${x.id}"><b>${esc(s[0])}</b><br><small>km ${Math.round(p.D[c.i] / 1000)}, ${c.kw} kW, ${Math.abs(d) < 2 ? 'same total time' : d > 0 ? dur(d) + ' slower' : dur(-d) + ' quicker'}${t.stops.length !== r.stops.length ? `, ${t.stops.length} stop${t.stops.length > 1 ? 's' : ''} in all` : ''}</small></button>`;
    })
    .join('')}</div>`;
}
function renderAlerts(r, p, dep) {
  const A = [],
    add = (k, t, b) => A.push([k, t, b]),
    end = plus(dep, r.total),
    mid = p.pts[p.n >> 1],
    sun = Engine.sun(mid, dep),
    mDep = dep.getUTCHours() * 60 + dep.getUTCMinutes(),
    mEnd = mDep + r.total,
    hilly = p.gain > 800,
    w = wx[dir];
  if (dir === 'back' && R.go.ok && dep < plus(depOf('go'), R.go.total))
    add(
      'bad',
      'You start back before you arrive',
      `You reach ${esc(S.pts[S.pts.length - 1].n)} around ${at(depOf('go'), R.go.total)}. Choose a later time to start back.`,
    );
  if (mDep < sun.rise - 20 && mEnd <= sun.set + 10)
    add(
      'warn',
      'You set off in the dark',
      `Sunrise is at ${hm(plus(new Date(0), sun.rise))}. ${sun.rise + r.total <= sun.set ? 'Leave after that to drive in daylight all the way.' : 'Leaving much later would mean arriving after dark.'}`,
    );
  else if ((mEnd > sun.set + 10 && mDep < sun.set) || mDep >= sun.set || mDep < sun.rise - 20) {
    const by = sun.set - r.total,
      b =
        by > sun.rise
          ? ` Leave by ${hm(plus(new Date(0), Math.floor(by / 5) * 5))} to arrive in daylight.`
          : ' Think about splitting it over two days.';
    add('warn', 'Part of this drive is after dark', `Sunset is at ${hm(plus(new Date(0), sun.set))}.${b}`);
  }
  if (w) {
    let rain = 0,
      wet = 0,
      snow = false,
      lo = 99;
    for (let k = 0; k < 6; k++) {
      const x = wxAt(w, k, plus(dep, r.mins[w.idx[k]]));
      rain = Math.max(rain, x.p);
      wet += x.p > 0.3;
      lo = Math.min(lo, x.t ?? 99);
      if ([71, 73, 75, 77, 85, 86].includes(x.c)) snow = true;
    }
    if (snow) add('bad', 'Snow forecast on the way', 'Check that the road is open and carry chains.');
    if (rain >= 2.5 || wet >= 3)
      add(
        hilly ? 'bad' : 'warn',
        'Rain forecast on the way',
        hilly
          ? 'Hill roads can close after landslides. Check road status before you leave.'
          : 'Expect slower driving and slightly higher energy use.',
      );
    if (lo < 3)
      add(
        'warn',
        `As cold as ${Math.round(lo)}°C`,
        'Cold reduces range and slows charging. Both are included in the battery estimate, but not in charging time.',
      );
  } else if (hilly && dep.getUTCMonth() >= 5 && dep.getUTCMonth() <= 8)
    add(
      'warn',
      'Monsoon season',
      'Landslides often block hill roads from June to September. Check road status before you leave.',
    );
  const hd = Engine.hardest(p, r);
  if (hd.climb > 300)
    add(
      'info',
      'Hardest stretch',
      `Between km ${Math.round(p.D[hd.a] / 1000)} and km ${Math.round(p.D[hd.b] / 1000)} you climb ${Math.round(hd.climb / 10) * 10} m and use ${pc(hd.use)} of the battery.`,
    );
  if (dir === 'go' && !S.ret && r.ok) {
    const h = Engine.homeLimit(r, p),
      k = p.D[h.i] / 1000;
    if (h.i >= p.n - 1)
      add('info', 'You could drive back without charging', `You would be home again with about ${pc(h.arr)}.`);
    else if (k > 5)
      add(
        'info',
        `Until km ${Math.round(k)} you can turn round and get home`,
        'Before that point, the battery you leave with is enough to go back without charging.',
      );
  }
  if (r.wasted > 1.5)
    add(
      'info',
      'You start too full to use the downhill',
      `A full battery cannot store braking energy. Starting around ${Math.max(50, Math.floor((r.s0 - r.wasted) / 5) * 5)}% would get you nearly as far.`,
    );
  const g = Engine.longestGap(p, r);
  if (g.km > 45)
    add(
      'warn',
      `${Math.round(g.km)} km without a ${PLUG[S.plug]} fast charger`,
      `From km ${Math.round(p.D[g.a] / 1000)} to km ${Math.round(p.D[g.b] / 1000)}. Do not leave this stretch to chance.`,
    );
  if (r.stops.some((x) => x.min > 75))
    add(
      'info',
      'One stop takes over an hour',
      S.mode === 'fewest'
        ? 'Try “Quickest trip” under Your drive. It may split the charging across faster chargers.'
        : 'A faster charger is not available in range.',
    );
  const top = Math.max(...p.z);
  if (top > 2800)
    add(
      'info',
      `This road reaches ${Math.round(top / 10) * 10} m`,
      'Services are sparse up there. Start each climb with more battery than the plan asks for.',
    );
  if (curRoute().abroad)
    A.unshift([
      'bad',
      'This route passes through India',
      `About ${curRoute().abroad} km of it is across the border. Add a stop on the Nepali side to change the road.`,
    ]);
  if (!A.length) add('info', 'Nothing unusual on this trip', 'Daylight, weather and charger spacing all look fine.');
  $('rAlerts').innerHTML = A.map(
    ([k, t, b]) => `<li class="${k}">${ico(k === 'info' ? 'info' : 'warn')}<div><b>${t}</b>${b}</div></li>`,
  ).join('');
  $('wxCard').hidden = !w;
  const nw = A.filter((a) => a[0] !== 'info').length,
    nc = $('nCnt');
  nc.hidden = !nw;
  nc.textContent = nw;
  nc.classList.toggle(
    'bad',
    A.some((a) => a[0] === 'bad'),
  );
  nc.setAttribute('aria-label', `, ${nw} warning${nw === 1 ? '' : 's'}`);
  if (w)
    $('rWx').innerHTML = [0, 1, 2, 3, 4, 5]
      .map((k) => {
        const d = plus(dep, r.mins[w.idx[k]]),
          x = wxAt(w, k, d);
        return `<div>${k ? '' : 'km '}${Math.round(p.D[w.idx[k]] / 1000)}<b>${x.t == null ? '–' : Math.round(x.t) + '°'}</b>${wxName(x.c)}</div>`;
      })
      .join('');
}
function renderEnergy(r) {
  const e = r.en,
    flat = e.flat[e.flat.length - 1],
    pen = Math.round((e.total / flat - 1) * 100),
    other = Math.max(0, flat - e.roll - e.air - e.hvac),
    parts = [
      ['Rolling on the road', e.roll, '--hi'],
      ['Pushing through air', e.air, '--rock'],
      ['AC or heater', e.hvac, '--marigold'],
      ['Lights and electronics', other, '--line2'],
    ];
  const sum = parts.reduce((a, x) => a + x[1], 0),
    hill = e.total - flat;
  $('rEnergy').innerHTML =
    `<h2>Where the battery goes</h2><p>${Math.abs(pen) < 1 ? 'The hills on this road cancel out, so it uses about the same as a flat road.' : `The hills make this trip use <b>${Math.abs(pen)}% ${pen > 0 ? 'more' : 'less'}</b> than the same distance on flat road.`} You climb ${Math.round(r.gain / 10) * 10} m and descend ${Math.round(r.loss / 10) * 10} m, with braking recovering part of it.</p>
   <div class="eb gap" role="img" aria-label="Energy split on a flat road">${parts.map((x) => `<i style="flex:${x[1] / sum};background:var(${x[2]})"></i>`).join('')}</div>
   <table>${parts.map((x) => `<tr><td><i class="key" style="background:var(${x[2]})"></i>${x[0]}</td><td class="n">${x[1].toFixed(1)} kWh</td></tr>`).join('')}<tr><td>Hills, after braking recovery</td><td class="n">${hill >= 0 ? '+' : '−'}${Math.abs(hill).toFixed(1)} kWh</td></tr><tr><td><b>Total</b></td><td class="n"><b>${e.total.toFixed(1)} kWh</b></td></tr><tr><td>Per 100 km (flat road: ${((flat / r.km) * 100).toFixed(1)})</td><td class="n">${((e.total / r.km) * 100).toFixed(1)} kWh</td></tr></table>`;
}
function renderCost(r, c) {
  const save = c.petrol - c.ev;
  $('rCost').innerHTML =
    `<h2>What it costs</h2><table class="cost"><tr><td>Fast charging, ${c.pub.toFixed(1)} units</td><td class="n">${rs(c.pub * S.pPub)}</td></tr><tr><td>Home charging, ${c.home.toFixed(1)} units</td><td class="n">${rs(c.home * S.pHome)}</td></tr><tr><td><b>Electricity</b></td><td class="n"><b>${rs(c.ev)}</b></td></tr><tr><td>Same trip in a petrol car</td><td class="n">${rs(c.petrol)}</td></tr></table><p class="hint">${save > 0 ? `You save about ${rs(save)} each way.` : ''} Change the prices in “Battery limits and prices” on the trip form.</p>`;
}
let cmpT;
function renderCompare() {
  clearTimeout(cmpT);
  cmpT = setTimeout(() => {
    if (!R) return;
    const q = dir === 'back' ? R.backQ : R.goQ,
      list = [...(S.custom ? [getCar('custom')] : []), ...CARS]
        .map((c) => {
          const car = c.id === S.car ? myCar() : c,
            r = Engine.plan({ ...q, car, must: new Set(), avoid: new Set([...q.avoid].filter(isBroken)) });
          return { c: car, r, me: c.id === S.car };
        })
        .sort(
          (a, b) =>
            b.r.ok - a.r.ok ||
            a.r.stops.length - b.r.stops.length ||
            (a.r.ok ? a.r.total - b.r.total || b.r.arr - a.r.arr : b.r.reach - a.r.reach),
        );
    $('rCmp').innerHTML =
      `<p class="hint" style="margin:0 0 8px">All starting at ${q.s0}% with the same load and road. Tap a car to use it.</p><table><thead><tr><th>Car</th><th class="n">Stops</th><th class="n">Time</th><th class="n">Arrive</th></tr></thead><tbody>${list.map(({ c, r, me }) => `<tr class="${me ? 'me' : ''}"><td><button class="linkbtn" style="padding:0;min-height:28px;text-align:left" data-act="car" data-id="${c.id}">${esc(c.full)}</button></td>${r.ok ? `<td class="n">${r.stops.length || 'None'}</td><td class="n">${Math.floor(Math.round(r.total) / 60)}:${String(Math.round(r.total) % 60).padStart(2, '0')}</td><td class="n">${pc(r.arr)}</td>` : `<td class="n" colspan="3"><span class="tag bad">Not possible</span></td>`}</tr>`).join('')}</tbody></table>`;
  }, 30);
}
function renderKm(r, p, dep) {
  const tot = r.km,
    st = [5, 10, 20, 25, 50, 100].find((s) => tot / s <= 16) || 100,
    rows = [];
  for (let k = 0; k <= tot; k += st) rows.push(k);
  if (tot - rows[rows.length - 1] > st * 0.3) rows.push(tot);
  let j = 0;
  $('rKm').innerHTML =
    `<table><thead><tr><th class="n" style="text-align:left">Distance</th><th class="n">Height</th><th class="n">Battery</th></tr></thead><tbody>${rows
      .map((k) => {
        let i = p.D.findIndex((d) => d >= k * 1000 - 1);
        if (i < 0) i = p.n - 1;
        while (j < r.trace.length - 1 && r.trace[j + 1][0] <= p.D[i]) j++;
        const over = !r.ok && i > r.reach;
        return `<tr><td class="n" style="text-align:left">${Math.round(k)} km</td><td class="n">${Math.round(p.z[i])} m</td><td class="n">${over ? '–' : pc(r.trace[j][1])}</td></tr>`;
      })
      .join('')}</tbody></table>`;
}
