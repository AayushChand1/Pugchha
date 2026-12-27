/* FIND A CHARGER */
let near = { at: null, list: null, err: '' },
  nearJob = 0;
function renderNearForm() {
  combo($('nearCombo'), {
    value: near.at,
    label: 'Search around',
    holder: 'Your location or a place',
    onPick: (p) => {
      near.at = p;
      renderNearForm();
      findNear();
    },
    onClear: () => {
      nearJob++; // drop any search still running
      near = { at: null, list: null, err: '' };
      drawNearList();
    },
  });
  $('nearCar').innerHTML =
    `Showing ${plugTag(S.plug)} chargers for your ${esc(myCar().full.split(' · ')[0])}. Change the car under Plan.`;
  // a list made for the other plug would send the driver to a charger that does not fit
  if (near.at && near.list && near.plug !== S.plug) return findNear();
  drawNearList();
  if (near.list) drawNear();
}
async function findNear() {
  if (!near.at) return;
  const me = ++nearJob,
    o = near.at.ll,
    k = S.plug === 'gbt' ? 4 : 3,
    min = +S.nearKw;
  near.list = 'busy';
  near.plug = S.plug;
  drawNearList();
  let l = STATIONS.map((s, id) => ({ id, s, kw: s[k], air: Engine.hav(o, [s[1], s[2]]) / 1000 }))
    .filter((c) => c.kw > 0 && c.kw >= min && !isBroken(c.id))
    .sort((a, b) => a.air - b.air)
    .slice(0, 16);
  l.forEach((c) => {
    c.km = c.air * 1.5;
    c.min = (c.km / 25) * 60;
    c.dz = 0;
  });
  let rough = true;
  const [tb, el] = await Promise.all([
    osrm(
      `/table/v1/driving/${[o, ...l.map((c) => [c.s[1], c.s[2]])].map((p) => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(';')}?sources=0&annotations=distance,duration`,
    ).catch(() => null),
    meteoHeights([o, ...l.map((c) => [c.s[1], c.s[2]])]).catch(() => null),
  ]);
  if (me !== nearJob) return;
  if (tb && tb.distances) {
    rough = false;
    l.forEach((c, i) => {
      const d = tb.distances[0][i + 1],
        t = tb.durations[0][i + 1];
      if (d == null) c.km = 1e9;
      else {
        c.km = d / 1000;
        const v = c.km / (t / 3600 || 1);
        c.min = (c.km / (v <= 25 ? v : 25 + (v - 25) * 0.25)) * 60 || 0;
      }
    });
  }
  if (el) l.forEach((c, i) => (c.dz = (el[i + 1] ?? 0) - (el[0] ?? 0)));
  near.list = l
    .filter((c) => c.km < 1e8)
    .sort((a, b) => a.km - b.km)
    .slice(0, 10);
  near.rough = rough;
  drawNearList();
  drawNear();
}
/* Rough reach: distance at hill-road consumption, plus lifting the car to the charger's height. */
function reachPct(c) {
  const car = myCar(),
    m = car.m + 65 * S.people + S.luggage,
    flat = (((0.5 * 1.15 * car.cda * 100 + 0.014 * m * 9.81) * 1000) / 3.6e6 / 0.88) * 1.2 + 0.03,
    lift = (m * 9.81 * c.dz) / 3.6e6;
  return (
    S.nearSoc -
    ((c.km * flat + (lift > 0 ? lift / 0.88 : lift * 0.5)) / ((car.cap * S.health) / 100)) * 100 * (1 + S.adjust / 100)
  );
}
function drawNearList() {
  const o = $('nearOut'),
    b = $('nearBad'),
    bad = STATIONS.map((s, i) => i).filter(isBroken);
  if (near.list === 'busy')
    o.innerHTML =
      '<ul class="busy" style="padding:0;margin:0"><li class="on"><span class="dot"></span>Measuring road distances…</li></ul>';
  else if (!near.list)
    o.innerHTML = `<div class="empty"><p>See the closest fast chargers that fit your car, and whether your battery will get you there.</p><button class="btn pri" style="margin-top:14px" data-act="gps">${ico('loc')}Use my location</button></div>`;
  else if (!near.list.length)
    o.innerHTML = '<div class="empty">No matching charger found. Try a lower power setting.</div>';
  else
    o.innerHTML =
      (near.rough
        ? '<p class="hint" style="margin:0 0 10px">Road distances are not available right now, so these are rough guesses.</p>'
        : '') +
      near.list
        .map((c, i) => {
          const a = reachPct(c),
            t =
              a <= 1
                ? ['bad', 'Out of reach']
                : a < 8
                  ? ['warn', `Risky, arrive ${pc(a)}`]
                  : ['ok', `Arrive with ${pc(a)}`];
          return `<div class="st"><div class="hd"><h3><span class="nb">${i + 1}</span>${esc(c.s[0])}</h3><b>${kmT(c.km)} km</b></div><p class="hint" style="margin:2px 0 8px">${esc(c.s[5])}, ${c.kw} kW ${plugTag(S.plug)}, about ${dur(Math.max(1, c.min))}${foodTag(c.id) ? `<br>${foodTag(c.id)}` : ''}</p><span class="tag ${t[0]}">${t[1]}</span><div class="mini" style="margin-top:6px"><a class="linkbtn" target="_blank" rel="noopener" href="${dirURL([c.s[1], c.s[2]])}">Directions</a><a class="linkbtn" target="_blank" rel="noopener" href="${lookURL(c.s)}">Phone and photos</a><button class="linkbtn" data-act="broken" data-id="${c.id}">Not working</button></div></div>`;
        })
        .join('');
  b.hidden = !bad.length;
  b.innerHTML = `<h2>Marked as not working</h2><p class="hint" style="margin:0 0 6px">Trips skip these. Only you see this list.</p>${bad.map((i) => `<div style="display:flex;align-items:center;gap:8px"><span style="flex:1">${esc(STATIONS[i][0])}<br><small style="color:var(--muted)">${esc(STATIONS[i][5])}, since ${dayName(new Date(broken[S_KEY(i)]))}</small></span><button class="linkbtn" data-act="broken" data-id="${i}">It works again</button></div>`).join('')}`;
}
function drawNear() {
  if (!map || tab !== 'near' || !near.at || !Array.isArray(near.list)) return;
  topLay.clearLayers();
  L.marker(near.at.ll, { icon: badge('x', '●') })
    .bindTooltip(esc(near.at.n))
    .addTo(topLay);
  near.list.forEach((c, i) =>
    L.marker([c.s[1], c.s[2]], { icon: badge('s', i + 1), title: c.s[0] })
      .bindPopup(() => popup(c.id))
      .addTo(topLay),
  );
  map.fitBounds([near.at.ll, ...near.list.map((c) => [c.s[1], c.s[2]])], { padding: [40, 40], maxZoom: 14 });
}
