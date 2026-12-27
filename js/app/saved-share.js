/* SAVE, SHARE */
function renderSaved() {
  const l = store.get('saved', []);
  $('savedOut').innerHTML = l.length
    ? l
        .map(
          (t, i) =>
            `<div class="st"><h3>${esc(t.title)}</h3><p class="hint" style="margin:2px 0 10px">${esc(t.sub)}</p><div class="mini" style="margin-left:0"><button class="btn sm" data-act="open" data-i="${i}">Open trip</button><button class="linkbtn" data-act="unsave" data-i="${i}">Remove</button></div></div>`,
        )
        .join('')
    : '<div class="empty">Plan a trip and press Save. Saved trips open without internet, which helps on hill roads.</div>';
}
const TRIPK = [
  'calm',
  'pts',
  'car',
  'plug',
  'start',
  'reserve',
  'health',
  'adjust',
  'people',
  'luggage',
  'ac',
  'road',
  'pace',
  'mode',
  'depart',
  'ret',
  'retCharge',
  'retSoc',
  'retDepart',
  'custom',
];
function saveTrip() {
  const r = R.go,
    t = {
      title: `${S.pts[0].n} to ${S.pts[S.pts.length - 1].n}`,
      sub: `${getCar().full.split(' · ')[0]}, ${kmT(r.km)} km, ${!r.ok ? 'not possible as planned' : r.stops.length ? r.stops.length + ` charging stop${r.stops.length > 1 ? 's' : ''}` : 'no charging needed'}`,
      set: Object.fromEntries(TRIPK.map((k) => [k, S[k]])),
      trip: slim(trip),
      key: trip.key + S.car,
    };
  const l = [t, ...store.get('saved', []).filter((x) => x.key !== t.key)].slice(0, 20);
  toast(
    store.set('saved', l)
      ? 'Trip saved. It opens without internet.'
      : "Could not save: this browser's storage is full or blocked.",
  );
}
function openTrip(i) {
  const t = store.get('saved', [])[i];
  if (!t) return;
  S = { ...S, ...t.set };
  sane();
  saveState();
  carOptions();
  drawChargers();
  trip = null;
  try {
    const x = thaw(t.trip);
    cachePut(x);
  } catch {}
  renderRoute();
  syncForm();
  view = 'form';
  setTab('plan');
  planTrip();
}
function gmapsURL() {
  const e = dir === 'back' ? [...S.pts].reverse() : S.pts,
    rt = curRoute(),
    p = curProf(),
    tot = p.D[p.n - 1],
    v = e
      .slice(1, -1)
      .map((q, i) => ({ ll: q.ll, d: (dir === 'back' ? 1 - rt.via[rt.via.length - 1 - i] : rt.via[i]) * tot })),
    w = [...v, ...cur().stops.map((x) => ({ ll: [STATIONS[x.id][1], STATIONS[x.id][2]], d: p.D[x.i] }))]
      .sort((a, b) => a.d - b.d)
      .slice(0, 9);
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${e[0].ll}&destination=${e[e.length - 1].ll}${w.length ? '&waypoints=' + w.map((q) => q.ll).join('%7C') : ''}`;
}
function shareText() {
  const r = cur(),
    dep = depOf(dir),
    e = dir === 'back' ? [...S.pts].reverse() : S.pts,
    p = curProf();
  return [
    `${e[0].n} to ${e[e.length - 1].n} by ${getCar().full.split(' · ')[0]}`,
    `${kmT(r.km)} km, leaving ${dayName(dep)} ${hm(dep)} with ${pc(r.s0)}`,
    ...r.stops.map((x, i) => {
      const s = STATIONS[x.id];
      return `Stop ${i + 1}: ${s[0]}, ${s[5]} (km ${Math.round(p.D[x.i] / 1000)}). Arrive ${at(dep, x.at)} with ${pc(x.arr)}, charge ${dur(x.min)} to ${pc(x.dep)}.${x.backup ? ` Backup: ${STATIONS[x.backup.id][0]}.` : ''}`;
    }),
    r.ok ? `Arrive ${at(dep, r.total)} with ${pc(r.arr)}` : 'Not possible with these settings',
    gmapsURL(),
  ].join('\n');
}
async function share() {
  const text = shareText(),
    web = location.protocol.startsWith('http') && !/^(localhost|127\.)/.test(location.hostname);
  writeHash();
  const full = web ? text + '\n\nOpen this plan: ' + location.href : text;
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try {
      await navigator.share({ title: 'EV trip plan', text: full });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(full);
    toast('Plan copied. Paste it into any chat.');
  } catch {
    const t = document.createElement('textarea');
    t.value = full;
    document.body.append(t);
    t.select();
    const k = document.execCommand('copy');
    t.remove();
    toast(k ? 'Plan copied. Paste it into any chat.' : 'Copying is blocked in this browser.');
  }
}
const HK = {
  c: 'car',
  g: 'plug',
  s: 'start',
  r: 'reserve',
  h: 'health',
  a: 'adjust',
  n: 'people',
  l: 'luggage',
  o: 'road',
  v: 'pace',
  m: 'mode',
  d: 'depart',
};
function writeHash() {
  const q = new URLSearchParams();
  S.pts.forEach((p) => q.append('p', `${p.ll.map((x) => x.toFixed(4))},${p.n}`));
  for (const k in HK) q.set(k, S[HK[k]]);
  q.set('ac', +S.ac);
  q.set('q', +S.calm);
  if (S.ret) q.set('ret', [+S.retCharge, S.retSoc, S.retDepart].join(','));
  if (S.car === 'custom')
    q.set('own', [S.custom.cap, S.custom.m, S.custom.cda, S.custom.dc, S.custom.plug, S.custom.n].join(','));
  try {
    history.replaceState(null, '', '#' + q);
  } catch {}
}
function readHash() {
  if (location.hash.length < 4) return false;
  try {
    const q = new URLSearchParams(location.hash.slice(1)),
      p = q.getAll('p').map((s) => {
        const [a, b, ...n] = s.split(',');
        return { ll: [+a, +b], n: n.join(',') };
      });
    if (p.length < 2 || !p.every((x) => x.ll.every(isFinite) && inNepal(x.ll))) return false;
    const o = q.get('own');
    if (o) {
      const [cap, m, cda, dc, pl, ...n] = o.split(',');
      if ([cap, m, cda, dc].every((x) => +x > 0))
        S.custom = {
          cap: +cap,
          m: +m,
          cda: +cda,
          dc: +dc,
          plug: pl === 'gbt' ? 'gbt' : 'ccs',
          n: n.join(',').slice(0, 40) || 'Shared car',
          full: n.join(',').slice(0, 40) || 'Shared car',
        };
    }
    S.pts = p;
    for (const k in HK) if (q.has(k)) S[HK[k]] = q.get(k);
    if (q.has('ac')) S.ac = q.get('ac') === '1';
    if (q.has('q')) S.calm = q.get('q') === '1';
    S.ret = q.has('ret');
    if (S.ret) {
      const [a, b, d] = q.get('ret').split(',');
      S.retCharge = a === '1';
      S.retSoc = b;
      S.retDepart = d;
    }
    sane();
    return true;
  } catch {
    return false;
  }
}
