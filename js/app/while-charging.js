/* WHILE YOU CHARGE: food, toilets, hotels and sights within a short walk of each charger, from OpenStreetMap. */
const pairs = (l) => {
    const o = [];
    for (let i = 0; i < l.length; i += 2) o.push([l[i], l[i + 1]]);
    return o;
  },
  walkT = ([n, d]) => `${esc(n)} (${d} m)`;
const eatURL = (s) => `https://www.google.com/maps/search/restaurants/@${s[1]},${s[2]},17z`;
function nearby(id) {
  const a = AMEN[id],
    s = STATIONS[id],
    link = `<a target="_blank" rel="noopener" href="${eatURL(s)}">Look on Google Maps</a>`;
  if (!a)
    return `<div class="walk">${ico('fork')}<span><b>While you charge:</b> nothing is mapped within a short walk, so bring snacks. ${link}</span></div>`;
  const [f, n, h, v, t] = a,
    o = [];
  if (n)
    o.push(
      f.length
        ? `${n === 1 ? 'One place' : n + ' places'} to eat, ${n === 1 ? '' : 'such as '}${pairs(f).slice(0, 2).map(walkT).join(' and ')}`
        : `${n === 1 ? 'One place' : n + ' places'} to eat`,
    );
  if (t) o.push(`Toilets ${t} m away`);
  if (v.length) o.push('To see: ' + pairs(v).map(walkT).join(', '));
  if (h.length) o.push('Stay: ' + walkT(pairs(h)[0]));
  return `<div class="walk">${ico('fork')}<span><b>While you charge:</b> ${o.join('. ')}. ${link}</span></div>`;
}
const foodTag = (id) => {
  const a = AMEN[id];
  return a
    ? [
        a[1] ? `Food nearby${a[0].length ? ' (' + a[0][1] + ' m)' : ''}` : '',
        a[4] ? `toilets ${a[4]} m` : '',
        !a[1] && a[2].length ? 'hotel nearby' : '',
      ]
        .filter(Boolean)
        .join(', ')
    : '';
};
/* If a charging trip runs over lunch, line the charging up with food. Runs after the page has settled. */
let mealT;
function mealTip(r, q, dep) {
  const box = $('rMeal');
  clearTimeout(mealT);
  box.innerHTML = '';
  if (!r.ok || !r.stops.length) return;
  mealT = setTimeout(() => {
    const t0 = dep.getUTCHours() * 60 + dep.getUTCMinutes(),
      clock = (m) => (t0 + m) % 1440,
      noon = (m) => clock(m) >= 660 && clock(m) <= 840,
      eat = (id) => AMEN[id] && AMEN[id][1] > 0;
    const show = (t, b) => (box.innerHTML = `<div class="tipbox">${ico('fork')}<div><b>${t}</b>${b}</div></div>`);
    const hit = r.stops.find((x) => noon(x.at) && eat(x.id));
    if (hit) {
      show(
        'Good place for lunch',
        `You reach ${esc(STATIONS[hit.id][0])} at ${at(dep, hit.at)}, with food a short walk away.`,
      );
      return;
    }
    if (!r.stops.some((x) => x.at > 0) || !(clock(0) < 840 && t0 + r.total > 660)) return;
    const c = r.all.filter((c) => eat(c.id) && noon(r.mins[c.i] + 20) && c.kw >= 30),
      st = Math.max(1, c.length / 10);
    let best = null;
    for (let i = 0; i < c.length; i += st) {
      const x = c[Math.floor(i)],
        p = Engine.plan({ ...q, must: new Set([...q.must, x.id]) }),
        s = p.ok && p.stops.find((s) => s.id === x.id);
      if (
        s &&
        noon(s.at) &&
        p.stops.length <= r.stops.length + 1 &&
        p.total - r.total <= 40 &&
        (!best || p.total + p.stops.length * 20 < best.p.total + best.p.stops.length * 20)
      )
        best = { p, s };
    }
    if (best) {
      const d = Math.round(best.p.total - r.total);
      show(
        'Charge while you have lunch',
        `Stop at ${esc(STATIONS[best.s.id][0])} at ${at(dep, best.s.at)}. ${AMEN[best.s.id][1] === 1 ? 'One place' : AMEN[best.s.id][1] + ' places'} to eat nearby, and the trip ${d > 1 ? `takes ${dur(d)} longer` : 'takes no longer'}.<br><button class="btn sm" style="margin-top:8px" data-act="must" data-id="${best.s.id}">Charge there instead</button>`,
      );
    }
  }, 260);
}
