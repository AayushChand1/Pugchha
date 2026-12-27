/* RANGE: how far this battery goes on Nepal's main roads, in every direction. */
let NET = null,
  PSNAP = null,
  range = { at: null, r: null, all: {} },
  rangeT;
const netOf = () => {
  if (!NET) {
    NET = Engine.network(ROADNET);
    PSNAP = PLACES.map((p) => ({ p, w: Engine.snap(NET, p.ll, 4000) })).filter((x) => x.w);
  }
  return NET;
};
function renderRangeForm() {
  if (!range.at) range.at = S.pts[0] || DEF.pts[0];
  combo($('rangeCombo'), {
    value: range.at,
    label: 'Starting from',
    holder: 'Your location or a place',
    onPick: (p) => {
      range.at = p;
      range.all = {};
      renderRangeForm();
      runRange(true);
    },
    onClear: () => {
      range.at = null;
      range.r = null;
      clearRoute();
      $('rangeOut').innerHTML = '<div class="empty">Choose where you start.</div>';
    },
  });
  $('rangeCar').textContent =
    `For your ${myCar().full.split(' · ')[0]}, ${S.people} ${S.people === 1 ? 'person' : 'people'}, AC ${S.ac ? 'on' : 'off'}. Change these under Plan.`;
}
function runRange(fit) {
  if (!range.at) return;
  const r = (range.r = Engine.reach(netOf(), {
    car: myCar(),
    cond: cond(),
    ll: range.at.ll,
    month: depOf('go').getUTCMonth(),
    s0: S.start,
    res: S.reserve,
  }));
  if (!r) {
    clearRoute();
    $('rangeOut').innerHTML =
      `<div class="empty">${esc(range.at.n)} is more than 12 km from a main road on this map. Choose a town closer to a highway.</div>`;
    return;
  }
  range.hits = PSNAP.map(({ p, w }) => ({ p, ...((Engine.hav(p.ll, range.at.ll) > 2500 && r.to(w)) || { s: -1 }) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.km - a.km);
  let one = 0,
    back = 0;
  for (let v = 0; v < r.S0.length; v++)
    if (r.S0[v] >= 0) {
      if (r.km[v] > one) one = r.km[v];
      if (r.S0[v] >= r.need[v] && r.km[v] > back) back = r.km[v];
    }
  range.one = one;
  range.back = back;
  drawRangeList();
  drawRange(fit);
}
function drawRangeList() {
  const h = range.hits,
    grp = (key, t, sub, l) => {
      const all = range.all[key],
        sh = all ? l : l.slice(0, 6);
      return `<h3 class="grpH"><i class="key" style="background:var(--${key === 'back' ? 'hi' : 'blue'})"></i>${t}</h3><p class="hint" style="margin:0 0 6px">${sub}</p>${l.length ? `<div class="alts">${sh.map((x) => `<button class="two" data-act="goto" data-i="${PLACES.indexOf(x.p)}"><span><b>${esc(x.p.n)}</b><br><small>${kmT(x.km)} km, ${dur(x.min)}</small></span><span class="end">${pc(x.s)} left</span></button>`).join('')}</div>${l.length > 6 ? `<button class="linkbtn" data-act="more" data-k2="${key}">${all ? 'Show fewer' : `Show all ${l.length}`}</button>` : ''}` : '<p class="hint">No town on the list.</p>'}`;
    };
  $('rangeOut').innerHTML =
    S.start <= S.reserve
      ? `<div class="empty">Your battery is already at your ${S.reserve}% limit. Raise the battery level or lower the limit.</div>`
      : `<div class="nums two"><div><b>${Math.round(range.back / 5) * 5} km</b><small>farthest there and back</small></div><div><b>${Math.round(range.one / 5) * 5} km</b><small>farthest one way</small></div></div>
   ${grp(
     'back',
     'There and back',
     'No charging needed, farthest first. Tap a town to plan it.',
     h.filter((x) => x.back),
   )}${grp(
     'one',
     'One way only',
     'You can get there, but must charge before coming home.',
     h.filter((x) => !x.back),
   )}
   <p class="hint">Follows main roads and their hills, and allows extra battery for unpaved stretches. Small side roads are not included. Planning the trip gives a more exact figure.</p>`;
}
function drawRange(fit) {
  if (!map || tab !== 'range' || !range.r) return;
  routeLay.clearLayers();
  topLay.clearLayers();
  const css = getComputedStyle(document.documentElement),
    c = (n) => css.getPropertyValue(n).trim(),
    { back, one } = range.r.lines,
    ln = (l, o) =>
      l.length && L.polyline(l, { interactive: false, lineCap: 'round', smoothFactor: 1, ...o }).addTo(routeLay);
  ln(one, { color: c('--blue'), weight: 22, opacity: 0.16 });
  ln(back, { color: c('--hi'), weight: 22, opacity: 0.18 });
  ln([...one, ...back], { color: '#fff', weight: 6.5, opacity: 0.9 });
  ln(one, { color: c('--blue'), weight: 4 });
  ln(back, { color: c('--hi'), weight: 4 });
  baseLay.eachLayer((l) => l.bringToFront());
  range.hits.forEach((x) =>
    L.circleMarker(x.p.ll, { radius: 7, color: '#10201c', weight: 2.5, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(`${esc(x.p.n)}, arrive with about ${pc(x.s)}`)
      .bindPopup(
        () =>
          `<h4>${esc(x.p.n)}</h4><div style="color:var(--muted)">${kmT(x.km)} km, ${dur(x.min)}<br>Arrive with about ${pc(x.s)}<br>${x.back ? 'You could drive back without charging' : 'You must charge before coming back'}</div><div class="mini" style="margin:10px 0 0"><button class="btn sm pri" data-act="goto" data-i="${PLACES.indexOf(x.p)}">Plan this trip</button></div>`,
      )
      .addTo(topLay),
  );
  L.marker(range.at.ll, { icon: badge('a', 'A'), zIndexOffset: 900, keyboard: false })
    .bindTooltip(esc(range.at.n))
    .addTo(topLay);
  if (fit) {
    const pts = [...back, ...one].flat();
    map.invalidateSize({ pan: false });
    pts.length
      ? map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], animate: false })
      : map.setView(range.at.ll, 11, { animate: false });
  }
  $('legend').hidden = false;
  $('legend').innerHTML = [
    ['--hi', 'There and back'],
    ['--blue', 'One way only'],
  ]
    .map(([a, b]) => `<span><i class="key" style="background:var(${a})"></i>${b}</span>`)
    .join('');
}
