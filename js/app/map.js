/* MAP. The planner still works if the map library cannot load. */
let map = null,
  baseLay,
  routeLay,
  topLay,
  pickCb = null,
  hoverMk = null;
const LIB = [
  [
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  ],
  ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'],
];
async function loadMap() {
  for (const [js, css] of LIB) {
    try {
      await Promise.all([
        new Promise((r, x) => {
          const s = document.createElement('script');
          s.src = js;
          s.onload = r;
          s.onerror = x;
          document.head.append(s);
        }),
        new Promise((r, x) => {
          const l = document.createElement('link');
          l.rel = 'stylesheet';
          l.href = css;
          l.onload = r;
          l.onerror = x;
          document.head.prepend(l);
        }),
      ]);
      break;
    } catch {}
  }
  if (!window.L) {
    $('map').innerHTML =
      '<div class="nomap"><p>The map could not load. You can still plan a trip and read the results.</p></div>';
    return;
  }
  const E = 'https://server.arcgisonline.com/ArcGIS/rest/services/',
    tl = (n, z, c) =>
      L.tileLayer(`${E}${n}/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19,
        maxNativeZoom: z,
        className: c,
        attribution: 'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors',
      });
  map = L.map('map', { zoomControl: false, preferCanvas: true }).fitBounds([
    [26.4, 80.1],
    [30.3, 88.1],
  ]);
  const topo = tl('World_Topo_Map', 18, 'topo').addTo(map);
  L.control
    .layers(
      { Terrain: topo, Streets: tl('World_Street_Map', 18, 'topo'), Satellite: tl('World_Imagery', 17, '') },
      {},
      { position: 'bottomleft' },
    )
    .addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
  baseLay = L.layerGroup().addTo(map);
  routeLay = L.layerGroup().addTo(map);
  topLay = L.layerGroup().addTo(map);
  map.on('click', async (e) => {
    if (!pickCb) return;
    const cb = pickCb,
      ll = [e.latlng.lat, e.latlng.lng];
    if (!inNepal(ll)) return toast('Pick a point inside Nepal.');
    stopPick();
    cb({ n: await placeName(ll), ll });
  });
  map.on('contextmenu', (e) => {
    const ll = [e.latlng.lat, e.latlng.lng];
    if (!inNepal(ll)) return;
    ctxLL = ll;
    L.popup()
      .setLatLng(e.latlng)
      .setContent(
        '<h4>This point</h4><div class="mini" style="margin:8px 0 0"><button class="btn sm" data-act="ctx" data-to="0">Start here</button><button class="btn sm" data-act="ctx" data-to="1">Go here</button></div>',
      )
      .openOn(map);
  });
  map.on('zoomend', () => {
    const f = dotScale();
    baseLay.eachLayer((l) => {
      l.setRadius(l.options.r0 * f);
      l.setStyle({ weight: f < 0.7 ? 1 : 1.5 });
    });
  });
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
  drawChargers();
  if (tab === 'range') drawRange(true);
  else if (tab === 'near') drawNear();
  else if (R && (view === 'result' || view === 'live')) drawRoute(true);
}
let ctxLL = null;
function startPick(label, cb) {
  if (!map) return toast('The map is not available, so type a place instead.');
  pickCb = cb;
  $('pickT').textContent = `Tap the map: ${label.toLowerCase()}`;
  $('pick').hidden = false;
  map.getContainer().style.cursor = 'crosshair';
  $('stage').scrollIntoView({ block: 'start' });
}
function stopPick() {
  pickCb = null;
  $('pick').hidden = true;
  if (map) map.getContainer().style.cursor = '';
}
const plugs = (s) =>
  [s[3] > 0 && `${plugTag('ccs')} ${s[3]} kW`, s[4] > 0 && `${plugTag('gbt')} ${s[4]} kW`].filter(Boolean).join('<br>');
const dirURL = (ll) => `https://www.google.com/maps/dir/?api=1&destination=${ll[0]},${ll[1]}&travelmode=driving`,
  lookURL = (s) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s[0] + ', ' + s[5] + ', Nepal')}`;
function popup(id) {
  const s = STATIONS[id],
    fits = s[S.plug === 'gbt' ? 4 : 3] > 0,
    b = isBroken(id),
    on =
      R &&
      tab === 'plan' &&
      (view === 'result' || view === 'live') &&
      fits &&
      !b &&
      curRoute().near.some((c) => c.id === id),
    st = on && cur().stops.some((x) => x.id === id);
  return `<h4>${esc(s[0])}</h4><div style="color:var(--muted)">${esc(s[5])}<br>${plugs(s)}${fits ? '' : `<br>No ${plugTag(S.plug)} plug for your car`}${b ? '<br><b>You marked this as not working</b>' : ''}${foodTag(id) ? `<br>${foodTag(id)}` : ''}</div><div class="mini" style="margin:10px 0 0">${on && !st ? `<button class="btn sm pri" data-act="must" data-id="${id}">Charge here</button>` : ''}<a class="btn sm" target="_blank" rel="noopener" href="${dirURL([s[1], s[2]])}">Directions</a><button class="btn sm" data-act="broken" data-id="${id}">${b ? 'It works again' : 'Not working'}</button></div>`;
}
const dotScale = () => {
  const z = map.getZoom();
  return z <= 7 ? 0.5 : z <= 8 ? 0.68 : z <= 9 ? 0.85 : 1;
}; // smaller dots when zoomed out, so roads stay visible
function drawChargers() {
  if (!map) return;
  baseLay.clearLayers();
  const k = S.plug === 'gbt' ? 4 : 3,
    css = getComputedStyle(document.documentElement),
    c = (n) => css.getPropertyValue(n).trim();
  STATIONS.forEach((s, id) => {
    if (!(s[k] > 0)) return;
    const b = isBroken(id);
    L.circleMarker([s[1], s[2]], {
      radius: (s[k] >= 100 ? 6.5 : s[k] >= 60 ? 5.5 : 4.5) * dotScale(),
      r0: s[k] >= 100 ? 6.5 : s[k] >= 60 ? 5.5 : 4.5,
      color: c('--dotring'),
      weight: 1.5,
      fillColor: b ? c('--rock') : c('--dot'),
      fillOpacity: b ? 0.5 : 0.95,
    })
      .bindPopup(() => popup(id))
      .bindTooltip(`${esc(s[0])}, ${s[k]} kW`)
      .addTo(baseLay);
  });
}
const badge = (cls, t, z = 32) =>
  L.divIcon({
    className: '',
    html: `<div class="mk ${cls}" style="width:${z}px;height:${z}px">${t}</div>`,
    iconSize: [z, z],
    iconAnchor: [z / 2, z / 2],
  });
const battCol = (s) => (s >= 40 ? '--hi' : s >= 20 ? '--mid' : '--low');
function drawRoute(fit) {
  if (!map || !R) return;
  routeLay.clearLayers();
  topLay.clearLayers();
  hoverMk = null;
  const rt = curRoute(),
    r = cur(),
    p = curProf(),
    css = getComputedStyle(document.documentElement),
    c = (n) => css.getPropertyValue(n).trim();
  // no switching roads during a live trip: its readings belong to the planned road
  trip.routes.forEach((o, i) => {
    if (i !== trip.sel && view !== 'live')
      L.polyline(o.line, { color: '#6d7d77', weight: 5, opacity: 0.65 })
        .on('click', () => chooseRoute(i))
        .bindTooltip('Use this route')
        .addTo(routeLay);
  });
  L.polyline(rt.line, { color: '#fff', weight: 10, opacity: 0.95, interactive: false }).addTo(routeLay);
  // colour the road by battery level, using the full-detail line
  const line = dir === 'back' ? rt.line.slice().reverse() : rt.line,
    cd = [0];
  for (let i = 1; i < line.length; i++) cd.push(cd[i - 1] + Engine.hav(line[i - 1], line[i]));
  const f = p.D[p.n - 1] / (cd[cd.length - 1] || 1),
    end = r.ok ? Infinity : p.D[r.reach];
  let j = 0,
    seg = [line[0]],
    col = null;
  const flush = () => {
    if (seg.length > 1) L.polyline(seg, { color: col, weight: 6, opacity: 1, interactive: false }).addTo(routeLay);
  };
  for (let i = 1; i < line.length; i++) {
    const d = cd[i] * f;
    while (j < r.trace.length - 1 && r.trace[j + 1][0] <= d) j++;
    const k = d > end ? c('--rock') : c(battCol(r.trace[j][1]));
    if (col && k !== col) {
      flush();
      seg = [line[i - 1]];
    }
    col = k;
    seg.push(line[i]);
  }
  flush();
  baseLay.eachLayer((l) => l.bringToFront()); // chargers on the road must stay visible and tappable
  const n = S.pts.length,
    ends = dir === 'back' ? [...S.pts].reverse() : S.pts;
  ends.forEach((q, i) =>
    L.marker(q.ll, {
      icon: badge(
        i === 0 ? 'a' : i === n - 1 ? 'z' : 'w',
        i === 0 ? 'A' : i === n - 1 ? 'B' : '',
        i > 0 && i < n - 1 ? 20 : 32,
      ),
      zIndexOffset: 500,
      title: q.n,
      keyboard: false,
    })
      .bindTooltip(esc(q.n))
      .addTo(topLay),
  );
  r.stops.forEach((x, i) => {
    const s = STATIONS[x.id];
    L.marker([s[1], s[2]], { icon: badge('s', i + 1), zIndexOffset: 900, title: s[0] })
      .bindPopup(() => popup(x.id))
      .addTo(topLay);
  });
  if (view === 'live' && live)
    L.marker(live.off ? live.ll : p.pts[live.k], {
      icon: badge('me', '', 26),
      zIndexOffset: 1000,
      title: 'You are here',
    }).addTo(topLay);
  else
    r.stops.forEach((x) => {
      const t = x.backup ? null : Engine.turnBack(r, p, x);
      if (t && t.i > 0 && t.i < x.i)
        L.marker(p.pts[t.i], { icon: badge('u', '↩', 28), zIndexOffset: 800, title: 'Turn-back point' })
          .bindTooltip(`Turn-back point, km ${Math.round(p.D[t.i] / 1000)}`)
          .addTo(topLay);
    });
  if (!r.ok)
    L.marker(p.pts[r.reach], { icon: badge('x', '!'), zIndexOffset: 950 })
      .bindTooltip('Battery limit reached here')
      .addTo(topLay);
  if (fit) {
    map.invalidateSize({ pan: false });
    map.fitBounds(L.latLngBounds(rt.line), { padding: [40, 40], animate: false });
  }
  $('legend').hidden = false;
  $('legend').innerHTML =
    '<b>Battery</b>' +
    ['--hi|40% or more', '--mid|20 to 40%', '--low|Under 20%']
      .map((x) => {
        const [a, b] = x.split('|');
        return `<span><i class="key" style="background:var(${a})"></i>${b}</span>`;
      })
      .join('');
}
const clearRoute = () => {
  if (map) {
    routeLay.clearLayers();
    topLay.clearLayers();
  }
  hoverMk = null;
  $('legend').hidden = true;
  $('chart').hidden = true;
};
