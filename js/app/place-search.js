/* PLACE SEARCH */
const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
let recents = store.get('recent', []);
const remember = (p) => {
  recents = [p, ...recents.filter((r) => r.n !== p.n)].slice(0, 5);
  store.set('recent', recents);
};
function localHits(q) {
  const n = norm(q.trim()),
    score = (t) => {
      t = norm(t);
      return t.startsWith(n)
        ? 0
        : t.split(/[\s(]+/).some((w) => w.startsWith(n))
          ? 1
          : t.includes(n) && n.length > 2
            ? 2
            : 9;
    };
  const pl = PLACES.map((p) => ({ ...p, s: score(p.n) }))
    .filter((p) => p.s < 9)
    .sort((a, b) => a.s - b.s)
    .slice(0, 6);
  const st =
    n.length < 3
      ? []
      : STATIONS.map((s, i) => ({ n: s[0], sub: 'Charger, ' + s[5], ll: [s[1], s[2]], ic: 'bolt', s: score(s[0]) }))
          .filter((p) => p.s < 9)
          .sort((a, b) => a.s - b.s)
          .slice(0, 4);
  return { pl, st };
}
let comboN = 0;
function combo(box, { value, label, holder, onPick, onClear }) {
  const id = 'cb' + ++comboN;
  box.className = 'combo';
  box.innerHTML = `<input class="field" id="${id}" role="combobox" aria-expanded="false" aria-controls="${id}l" aria-autocomplete="list" autocomplete="off" spellcheck="false" aria-label="${esc(label)}" placeholder="${esc(holder)}"><button class="iconbtn clr" type="button" aria-label="Clear ${esc(label)}">${ico('x')}</button><ul class="list" id="${id}l" role="listbox" hidden></ul>`;
  const inp = box.querySelector('input'),
    ul = box.querySelector('ul'),
    clr = box.querySelector('.clr');
  let items = [],
    cur = -1,
    timer,
    seq = 0;
  inp.value = value ? value.n : '';
  clr.hidden = !value;
  const close = () => {
    ul.hidden = true;
    inp.setAttribute('aria-expanded', 'false');
    inp.removeAttribute('aria-activedescendant');
    cur = -1;
    seq++;
    clearTimeout(timer);
  };
  const mark = (k) => {
    cur = k;
    $$('li[role=option]', ul).forEach((li, i) => {
      li.setAttribute('aria-selected', i === k);
      if (i === k) {
        li.scrollIntoView({ block: 'nearest' });
        inp.setAttribute('aria-activedescendant', li.id);
      }
    });
  };
  const draw = (groups, extra = '') => {
    items = groups.flatMap((g) => g.items);
    let k = 0;
    ul.innerHTML =
      groups
        .map(
          (g) =>
            (g.t && g.items.length ? `<li class="grp" role="presentation">${g.t}</li>` : '') +
            g.items
              .map(
                (it) =>
                  `<li role="option" id="${id}o${k}" data-i="${k++}" aria-selected="false">${ico(it.ic || 'pin')}<span>${esc(it.n)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></li>`,
              )
              .join(''),
        )
        .join('') + extra;
    ul.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
    cur = -1;
  };
  const choose = async (it) => {
    close();
    inp.blur();
    if (it.act === 'gps') {
      inp.value = 'Finding your location…';
      try {
        const p = await locate();
        onPick(p);
      } catch (e) {
        inp.value = value ? value.n : '';
        toast(e.message);
      }
      return;
    }
    if (it.act === 'map') {
      inp.value = value ? value.n : '';
      startPick(label, onPick);
      return;
    }
    const p = { n: it.n, ll: it.ll };
    remember(p);
    onPick(p);
  };
  const open = () => {
    const q = inp.value.trim(),
      me = ++seq;
    clearTimeout(timer);
    const tools = [
      { n: 'Use my location', ic: 'loc', act: 'gps' },
      { n: 'Pick on the map', ic: 'pin', act: 'map' },
    ];
    if (!q || (value && q === value.n)) {
      draw([
        { items: tools },
        { t: 'Recent', items: recents.map((r) => ({ ...r, ic: 'clock' })) },
        { t: 'Popular places', items: PLACES.slice(0, 9).filter((p) => !recents.some((r) => r.n === p.n)) },
      ]);
      return;
    }
    const { pl, st } = localHits(q);
    const gs = [{ items: pl }, { t: 'Chargers', items: st }];
    draw([...gs, { items: tools }], q.length > 2 ? '<li class="grp" role="presentation">Searching the map…</li>' : '');
    if (q.length > 2)
      timer = setTimeout(async () => {
        let on = [],
          bad = false;
        try {
          const j = await getJSON(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=15&lang=en&bbox=80,26.3,88.3,30.5&lat=27.9&lon=84.5`,
            9000,
          );
          const rk = (f) =>
            ({ place: 0, natural: 0, water: 0, boundary: 0, tourism: 1, aeroway: 1, leisure: 1, historic: 1 })[
              f.properties.osm_key
            ] ?? 2;
          on = j.features
            // a province or district is only a point in the middle of an area, not somewhere to drive to
            .filter(
              ({ properties: p }) =>
                p.countrycode === 'NP' && p.name && !['state', 'county', 'country'].includes(p.type),
            )
            .sort((a, b) => rk(a) - rk(b))
            .map((f) => ({
              n: f.properties.name,
              sub: [...new Set([f.properties.city, f.properties.county, f.properties.state])]
                .filter((x) => x && x !== f.properties.name)
                .slice(0, 2)
                .join(', '),
              ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
            }))
            .filter(
              (p, i, a) =>
                !pl.some((o) => Engine.hav(o.ll, p.ll) < 3000 && norm(o.n).startsWith(norm(p.n))) &&
                a.findIndex((b) => b.n === p.n && Engine.hav(b.ll, p.ll) < 2000) === i,
            )
            .slice(0, 6);
        } catch {
          bad = true;
        }
        if (me !== seq) return;
        const keep = cur;
        draw(
          [...gs, { t: 'From the map', items: on }, { items: tools }],
          !pl.length && !st.length && !on.length
            ? `<li class="grp" role="presentation">${bad ? 'Online search is not answering. Try a bigger town, or pick on the map.' : 'Nothing found. Check the spelling, or pick on the map.'}</li>`
            : '',
        );
        if (keep >= 0) mark(Math.min(keep, items.length - 1));
      }, 280);
  };
  inp.onfocus = () => {
    inp.select();
    open();
  };
  inp.oninput = () => {
    clr.hidden = !inp.value;
    open();
  };
  inp.onclick = () => {
    if (ul.hidden) open();
  };
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (ul.hidden) open();
      else if (items.length) mark((cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const typed = inp.value.trim() && !(value && inp.value === value.n);
      if (cur >= 0) choose(items[cur]);
      else if (typed && items[0] && !items[0].act) choose(items[0]);
    } else if (e.key === 'Escape' && !ul.hidden) {
      e.stopPropagation();
      inp.value = value ? value.n : '';
      close();
    }
  };
  inp.onblur = () => {
    if (ul.hidden) return;
    const q = inp.value.trim();
    const hit = q && !(value && q === value.n) && items.find((i) => !i.act && norm(i.n).startsWith(norm(q)));
    close();
    if (hit) {
      const p = { n: hit.n, ll: hit.ll };
      remember(p);
      onPick(p);
    } else inp.value = value ? value.n : '';
    clr.hidden = !inp.value;
  };
  ul.onmousedown = (e) => e.preventDefault();
  ul.onclick = (e) => {
    const li = e.target.closest('li[role=option]');
    if (li) choose(items[+li.dataset.i]);
  };
  clr.onmousedown = (e) => e.preventDefault();
  clr.onclick = () => {
    value = null;
    inp.value = '';
    clr.hidden = true;
    onClear && onClear();
    if (inp.isConnected) inp.focus();
  };
}
const locate = () =>
  new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(Error('This browser cannot share your location. Pick on the map instead.'));
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        const ll = [p.coords.latitude, p.coords.longitude];
        if (!inNepal(ll)) return rej(Error('Your location is outside Nepal. Type a place instead.'));
        res({ n: await placeName(ll, 'My location'), ll });
      },
      (e) =>
        rej(
          Error(
            e.code === 1
              ? 'Location is blocked for this page. Allow it in your browser, or pick on the map.'
              : 'Could not get your location. Pick on the map instead.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
async function placeName(ll, fb) {
  const near = PLACES.map((p) => ({ p, d: Engine.hav(p.ll, ll) })).sort((a, b) => a.d - b.d)[0];
  try {
    const j = await getJSON(
        `https://photon.komoot.io/reverse?lat=${ll[0].toFixed(5)}&lon=${ll[1].toFixed(5)}&lang=en`,
        5000,
      ),
      q = j.features[0].properties,
      n = q.name || q.street || q.district || q.city;
    if (n) return q.city && q.city !== n ? `${n}, ${q.city}` : n;
  } catch {}
  return near.d < 15000 ? 'Near ' + near.p.n : fb || `${ll[0].toFixed(3)}, ${ll[1].toFixed(3)}`;
}
