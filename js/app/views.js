/* VIEWS */
let sub = 'drive';
function setSub(v, go) {
  sub = v;
  for (const k of ['drive', 'notes', 'costs']) {
    $('p-' + k).classList.toggle('off', k !== v);
    $('st-' + k).setAttribute('aria-selected', k === v);
  }
  if (!go) return;
  if (v === 'drive' && R) renderChart(cur(), curProf());
  // when the tabs are stuck to the top, bring the new content up to them
  const t = $('subtabs').previousElementSibling;
  if (mq.matches) {
    const y = t.getBoundingClientRect().bottom + scrollY + 10;
    if (scrollY > y) scrollTo(0, y);
  } else {
    const c = $('scroll'),
      y = t.offsetTop + t.offsetHeight - c.offsetTop + 10;
    if (c.scrollTop > y) c.scrollTop = y;
  }
}
function setView(v) {
  view = v;
  $('vForm').hidden = !(tab === 'plan' && v === 'form');
  $('vBusy').hidden = !(tab === 'plan' && v === 'busy');
  $('vResult').hidden = !(tab === 'plan' && v === 'result');
  $('vLive').hidden = !(tab === 'plan' && v === 'live');
  const go = v === 'result' && R && cur().ok;
  $('foot').hidden = !(tab === 'plan' && (v === 'form' || go));
  $('mainBtn').textContent = v === 'form' ? 'Plan my trip' : 'Start live trip';
  $('mainBtn').dataset.act = v === 'form' ? 'plan' : 'live';
  $('app').classList.toggle('planned', tab === 'plan' && (v === 'result' || v === 'live'));
  if (v === 'form') showResume();
  if (v !== 'form' && $('formErr')) $('formErr').remove();
  if (v === 'form') {
    clearRoute();
  }
  $('scroll').scrollTop = 0;
  if (tab === 'plan' && matchMedia('(max-width:820px)').matches) scrollTo(0, 0);
}
function setTab(t) {
  tab = t;
  stopPick();
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t));
  $('vNear').hidden = t !== 'near';
  $('vSaved').hidden = t !== 'saved';
  $('vRange').hidden = t !== 'range';
  if (t === 'plan') {
    $('app').classList.remove('wide');
    if (view === 'live' && live) {
      setView('live');
      updateLive();
      drawRoute(true);
      return;
    }
    setView(view === 'busy' ? 'busy' : view === 'result' && trip ? 'result' : 'form');
    if (view === 'result') {
      compute();
      render();
      drawRoute(true);
    } else if (view === 'form' && map) {
      map.invalidateSize({ pan: false });
      markEnds();
    }
  } else {
    $('vForm').hidden = $('vBusy').hidden = $('vResult').hidden = $('vLive').hidden = $('foot').hidden = true;
    $('app').classList.remove('planned');
    $('app').classList.toggle('wide', t === 'range');
    clearRoute();
    if (t === 'near') renderNearForm();
    else if (t === 'range') {
      renderRangeForm();
      setTimeout(() => tab === 'range' && runRange(true), 20);
    } else renderSaved();
    $('scroll').scrollTop = 0;
  }
}

function renderRoute(errs) {
  const n = S.pts.length;
  $('route').innerHTML = S.pts
    .map(
      (p, i) =>
        `<div class="pt"><span class="pin ${i === n - 1 ? 'b' : i ? 'v' : ''}"></span><div><div data-c="${i}"></div>${errs && !p ? `<p class="err">${i === 0 ? 'Choose where you start' : i === n - 1 ? 'Choose where you are going' : 'Choose this stop or remove it'}</p>` : ''}</div>${i && i < n - 1 ? `<button class="iconbtn" data-act="delvia" data-i="${i}" aria-label="Remove this stop">${ico('x')}</button>` : '<span></span>'}</div>`,
    )
    .join('');
  $$('#route [data-c]').forEach((b) => {
    const i = +b.dataset.c,
      label = i === 0 ? 'Start' : i === n - 1 ? 'Destination' : 'Stop ' + i;
    combo(b, {
      value: S.pts[i],
      label,
      holder: i === 0 ? 'Start: town, charger or address' : i === n - 1 ? 'Where to?' : 'Stop on the way',
      onPick: (p) => {
        S.pts[i] = p;
        saveState();
        renderRoute();
        if (tab === 'plan') markEnds();
      },
      onClear: () => {
        S.pts[i] = null;
      },
    });
  });
  $('addvia').hidden = n >= 5;
}
function markEnds() {
  if (!map || view !== 'form') return;
  topLay.clearLayers();
  const ps = S.pts.filter(Boolean);
  S.pts.forEach(
    (q, i) =>
      q &&
      L.marker(q.ll, {
        icon: badge(
          i === 0 ? 'a' : i === S.pts.length - 1 ? 'z' : 'w',
          i === 0 ? 'A' : i === S.pts.length - 1 ? 'B' : '',
          i > 0 && i < S.pts.length - 1 ? 20 : 32,
        ),
        keyboard: false,
      })
        .bindTooltip(esc(q.n))
        .addTo(topLay),
  );
  if (ps.length > 1)
    map.fitBounds(
      ps.map((p) => p.ll),
      { padding: [70, 70], maxZoom: 12, animate: false },
    );
  else if (ps[0]) map.setView(ps[0].ll, 11, { animate: false });
}

function carOptions() {
  const g = {};
  CARS.forEach((c) => (g[c.g] || (g[c.g] = [])).push(c));
  $('car').innerHTML =
    (S.custom ? `<optgroup label="My car"><option value="custom">${esc(S.custom.full)}</option></optgroup>` : '') +
    Object.entries(g)
      .map(
        ([k, v]) =>
          `<optgroup label="${k}">${v.map((c) => `<option value="${c.id}">${esc(c.full)}</option>`).join('')}</optgroup>`,
      )
      .join('');
}
/* Push state into every control, so the page never shows something it isn't using. */
function syncForm() {
  $('car').value = S.car;
  $$('[data-k]').forEach((e) => {
    const v = S[e.dataset.k];
    if (e.type === 'checkbox') e.checked = !!v;
    else if (e.type === 'radio') e.checked = e.value === String(v);
    else if (e !== document.activeElement || e.type === 'range') e.value = v;
  });
  $('what').value = dir === 'back' ? backStartSafe() : S.start;
  $$('input[type=range]').forEach(paint);
  $$('.step').forEach((b) => (b.querySelector('output').textContent = S[b.dataset.step] + (b.dataset.u || '')));
  const c = getCar();
  $('plugHint').innerHTML =
    S.plug !== c.plug
      ? `Most ${esc(c.full.split(' · ')[0])} cars here use ${plugTag(c.plug)}. Check the socket on yours.`
      : 'Check the socket on your car. Many Chinese imports and vans use ' + plugTag('gbt') + '.';
  $('customBtn').textContent = S.custom
    ? S.car === 'custom'
      ? 'Edit my car'
      : 'Edit or use my car'
    : 'Enter my own car';
  $('retBox').hidden = !S.ret;
  $('retSocBox').hidden = !S.retCharge;
  const d = wall(S.depart),
    t0 = iso(npNow()).slice(0, 10),
    t1 = tomorrow7().slice(0, 10),
    day = S.depart.slice(0, 10);
  $('sumTrip').textContent =
    `${day === t0 ? 'Today' : day === t1 ? 'Tomorrow' : dayName(d)} ${hm(d)}, ${S.people} ${S.people === 1 ? 'person' : 'people'}`;
  $('sumMore').textContent = `Keep ${S.reserve}% in reserve`;
}
const backStartSafe = () => (S.retCharge ? S.retSoc : R && R.go ? backStart() : S.retSoc);
function paint(e) {
  const v = +e.value,
    p = ((v - e.min) / (e.max - e.min)) * 100;
  e.style.setProperty('--p', p + '%');
  e.style.setProperty('--c', `var(${'batt' in e.dataset ? battCol(v) : '--pine'})`);
  const o = e.parentElement.querySelector('output');
  if (o) o.textContent = ('sign' in e.dataset && v > 0 ? '+' : '') + v + (e.dataset.u || '');
}
