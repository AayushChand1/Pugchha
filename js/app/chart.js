/* CHART: battery above, road height below, one shared distance axis. */
let chartState = null;
function renderChart(r, p) {
  const box = $('chart');
  box.hidden = false;
  const W = Math.max(280, box.clientWidth - (mq.matches ? 0 : 40)),
    H = 226,
    L0 = 54,
    R0 = 14,
    T1 = 38,
    H1 = 84,
    T2 = 150,
    H2 = 50,
    tot = p.D[p.n - 1],
    X = (d) => L0 + ((W - L0 - R0) * d) / tot,
    Y1 = (s) => T1 + H1 * (1 - clampN(s, 0, 100) / 100);
  let lo = Math.min(...p.z),
    hi = Math.max(...p.z);
  const stp = [100, 200, 250, 500, 1000, 2000].find((s) => (hi - lo) / s <= 2.2) || 2000;
  lo = Math.floor(lo / stp) * stp;
  hi = Math.max(lo + stp, Math.ceil(hi / stp) * stp);
  const Y2 = (h) => T2 + H2 * (1 - (h - lo) / (hi - lo));
  const f = (x) => x.toFixed(1),
    path = r.trace.map((q, i) => (i ? 'L' : 'M') + f(X(q[0])) + ' ' + f(Y1(q[1]))).join(''),
    hill = p.z.map((h, i) => (i ? 'L' : 'M') + f(X(p.D[i])) + ' ' + f(Y2(h))).join('');
  const ks = [5, 10, 20, 25, 50, 100, 200].find((s) => tot / 1000 / s <= (W > 600 ? 10 : 5)) || 200,
    tx = [];
  for (let k = 0; k * 1000 <= tot; k += ks) tx.push(k);
  const last = r.trace[r.trace.length - 1];
  box.innerHTML = `<svg class="c" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Battery level and road height along the route. Battery goes from ${pc(r.s0)} to ${pc(r.arr)}. Use the arrow keys to read values.">
   <text class="t" x="${L0}" y="12">Battery</text><text class="t" x="${L0}" y="${T2 - 9}">Road height</text>
   ${[0, 50, 100].map((v) => `<line x1="${L0}" x2="${W - R0}" y1="${Y1(v)}" y2="${Y1(v)}" stroke="var(--line)"/><text x="${L0 - 7}" y="${Y1(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
   ${[lo, hi].map((v) => `<line x1="${L0}" x2="${W - R0}" y1="${Y2(v)}" y2="${Y2(v)}" stroke="var(--line)"/><text x="${L0 - 7}" y="${Y2(v) + 4}" text-anchor="end">${v} m</text>`).join('')}
   <path d="${hill}L${X(tot)} ${Y2(lo)}L${X(0)} ${Y2(lo)}Z" fill="var(--rock)" opacity=".28"/><path d="${hill}" fill="none" stroke="var(--rock)" stroke-width="2" stroke-linejoin="round"/>
   <line x1="${L0}" x2="${W - R0}" y1="${Y1(r.res)}" y2="${Y1(r.res)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${L0 + 6}" y="${Y1(r.res) - 5}">Limit ${r.res}%</text>
   ${r.stops.map((x, i) => `<line x1="${X(p.D[x.i])}" x2="${X(p.D[x.i])}" y1="${T1}" y2="${T2 + H2}" stroke="var(--marigold)" stroke-width="1.5"/>`).join('')}
   <path d="${path}L${X(last[0])} ${Y1(0)}L${X(0)} ${Y1(0)}Z" fill="var(--hi)" opacity=".1"/><path d="${path}" fill="none" stroke="var(--hi)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
   <circle cx="${X(last[0])}" cy="${Y1(last[1])}" r="5" fill="${r.ok ? 'var(--hi)' : 'var(--low)'}" stroke="var(--surface)" stroke-width="2"/>
   ${r.stops.map((x, i) => `<circle cx="${X(p.D[x.i])}" cy="26" r="9" fill="var(--marigold)"/><text x="${X(p.D[x.i])}" y="30.500" text-anchor="middle" style="fill:var(--marigold-ink);font-weight:700">${i + 1}</text>`).join('')}
   ${tx.map((k, i) => `<text x="${X(k * 1000)}" y="${H - 6}" text-anchor="${i ? 'middle' : 'start'}">${k}${i === tx.length - 1 || !i ? ' km' : ''}</text>`).join('')}
   <g id="cur" hidden><line y1="${T1}" y2="${T2 + H2}" stroke="var(--ink)"/><circle r="5" fill="var(--hi)" stroke="var(--surface)" stroke-width="2"/><circle r="5" fill="var(--rock)" stroke="var(--surface)" stroke-width="2"/></g></svg><div class="tip" id="tip" hidden></div>`;
  chartState = { r, p, X, Y1, Y2, W, L0, R0, tot, i: null };
  const svg = box.querySelector('svg');
  svg.onpointermove = (e) => {
    const b = svg.getBoundingClientRect(),
      d = clampN((((e.clientX - b.left) / b.width) * W - L0) / (W - L0 - R0), 0, 1) * tot;
    let i = p.D.findIndex((x) => x >= d);
    if (i > 0 && d - p.D[i - 1] < p.D[i] - d) i--;
    cursor(i < 0 ? p.n - 1 : i);
  };
  svg.onpointerdown = svg.onpointermove;
  svg.onpointerleave = () => cursor(null);
  svg.onblur = () => cursor(null);
  svg.onkeydown = (e) => {
    const m = { ArrowRight: 5, ArrowLeft: -5, Home: -1e5, End: 1e5 }[e.key];
    if (!m) return;
    e.preventDefault();
    cursor(clampN((chartState.i ?? 0) + m, 0, p.n - 1));
  };
}
function cursor(i) {
  const c = chartState;
  if (!c) return;
  c.i = i;
  const g = $('cur'),
    t = $('tip');
  if (i == null) {
    g.setAttribute('hidden', '');
    t.hidden = true;
    if (hoverMk) {
      hoverMk.remove();
      hoverMk = null;
    }
    return;
  }
  const d = c.p.D[i];
  let s = null;
  for (const q of c.r.trace) {
    if (q[0] <= d + 1) s = q[1];
    else break;
  }
  if (!c.r.ok && i > c.r.reach) s = null;
  const x = c.X(d);
  g.removeAttribute('hidden');
  const [ln] = g.getElementsByTagName('line'),
    [a, b] = g.getElementsByTagName('circle');
  ln.setAttribute('x1', x);
  ln.setAttribute('x2', x);
  a.setAttribute('cx', x);
  a.setAttribute('cy', c.Y1(s ?? 0));
  a.style.display = s == null ? 'none' : '';
  b.setAttribute('cx', x);
  b.setAttribute('cy', c.Y2(c.p.z[i]));
  t.hidden = false;
  t.innerHTML = `<b>${s == null ? 'Out of range' : pc(s)}</b> at km ${Math.round(d / 1000)}<br>${Math.round(c.p.z[i])} m high`;
  const w = t.offsetWidth,
    px = (x / c.W) * $('chart').querySelector('svg').clientWidth + (mq.matches ? 0 : 20);
  t.style.left = clampN(px + 14 + w > $('chart').clientWidth - 8 ? px - w - 14 : px + 14, 6, 1e4) + 'px';
  if (map) {
    if (!hoverMk)
      hoverMk = L.circleMarker(c.p.pts[i], {
        radius: 8,
        color: '#fff',
        weight: 3,
        fillColor: '#10201c',
        fillOpacity: 1,
        interactive: false,
      }).addTo(map);
    else hoverMk.setLatLng(c.p.pts[i]);
  }
}
const mq = matchMedia('(max-width:820px)'),
  placeChart = () => {
    (mq.matches ? $(view === 'live' ? 'liveSlot' : 'chartSlot') : $('stage')).append($('chart'));
    if (R && tab === 'plan' && (view === 'result' || view === 'live')) renderChart(cur(), curProf());
  };
mq.addEventListener('change', () => {
  placeChart();
  if (R && tab === 'plan' && (view === 'result' || view === 'live')) setTimeout(() => drawRoute(true), 60);
});
let rz;
addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (R && tab === 'plan' && (view === 'result' || view === 'live')) renderChart(cur(), curProf());
  }, 120);
});
