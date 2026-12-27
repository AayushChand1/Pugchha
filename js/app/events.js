/* EVENTS */
const ACT = {
  sub: (e) => setSub(e.dataset.sub, true),
  plan: () => {
    sane();
    syncForm();
    planTrip();
  },
  edit: () => {
    job++;
    setView('form');
    syncForm();
    markEnds();
  },
  tab: (e) => setTab(e.dataset.tab),
  addvia: () => {
    S.pts.splice(S.pts.length - 1, 0, null);
    renderRoute();
    const f = $$('#route input');
    f[f.length - 2].focus();
  },
  delvia: (e) => {
    S.pts.splice(+e.dataset.i, 1);
    renderRoute();
    saveState();
    markEnds();
  },
  swap: () => {
    S.pts.reverse();
    renderRoute();
    saveState();
    markEnds();
  },
  pickx: () => stopPick(),
  help: (e) => {
    $('help').showModal();
    const at = e.dataset.at && $(e.dataset.at);
    $('helpBody').scrollTop = at ? at.offsetTop - $('helpBody').offsetTop : 0;
  },
  helpx: () => $('help').close(),
  ctx: (e) => {
    const ll = ctxLL,
      i = +e.dataset.to ? S.pts.length - 1 : 0;
    map.closePopup();
    pauseLive();
    if (tab !== 'plan') setTab('plan');
    job++;
    setView('form');
    placeName(ll).then((n) => {
      S.pts[i] = { n, ll };
      saveState();
      renderRoute();
      markEnds();
    });
  },
  theme: () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    store.set('theme', t);
    drawChargers();
    if (tab === 'range') drawRange(false);
    else if (R && tab === 'plan' && (view === 'result' || view === 'live')) drawRoute(false);
  },
  custom: () => {
    const c = S.custom || { ...getCar(), n: '' };
    $('cName').value = S.custom ? c.n : '';
    $('cCap').value = c.cap;
    $('cM').value = c.m;
    $('cDc').value = c.dc;
    $('cBody').value = [...$('cBody').options]
      .map((o) => o.value)
      .sort((a, b) => Math.abs(a - c.cda) - Math.abs(b - c.cda))[0];
    $('dlg').returnValue = '';
    $('dlg').showModal();
  },
  gmaps: () => window.open(gmapsURL(), '_blank', 'noopener'),
  save: () => saveTrip(),
  share: () => share(),
  print: () => window.print(),
  fix: (e) => {
    const s = JSON.parse(e.dataset.set);
    if (s._reset) return ACT.reset();
    Object.assign(S, s);
    sane();
    saveState();
    syncForm();
    refresh();
  },
  reset: () => {
    edits[dir] = { avoid: new Set(), must: new Set() };
    openAlt = null;
    refresh();
  },
  route: (e) => chooseRoute(+e.dataset.i),
  alts: (e) => {
    const id = +e.dataset.id;
    openAlt = openAlt === id ? null : id;
    render();
  },
  use: (e) => {
    const n = +e.dataset.id,
      o = +e.dataset.old;
    edits[dir].must.delete(o);
    edits[dir].avoid.add(o);
    edits[dir].avoid.delete(n);
    edits[dir].must.add(n);
    openAlt = null;
    refresh();
  },
  must: (e) => {
    const id = +e.dataset.id;
    edits[dir].avoid.delete(id);
    edits[dir].must.add(id);
    map && map.closePopup();
    refresh();
    toast('Added as a charging stop.');
  },
  broken: (e) => {
    const id = +e.dataset.id,
      k = S_KEY(id);
    if (broken[k]) delete broken[k];
    else {
      broken[k] = Date.now();
      edits.go.must.delete(id);
      edits.back.must.delete(id);
    }
    store.set('broken', broken);
    map && map.closePopup();
    drawChargers();
    openAlt = null;
    toast(broken[k] ? 'Marked as not working. Trips will skip it.' : 'Marked as working again.');
    if (tab === 'near') {
      drawNearList();
      if (near.at) findNear();
    } else if (tab === 'range') drawRange(false);
    else refresh();
  },
  car: (e) => {
    S.car = e.dataset.id;
    S.plug = getCar().plug;
    saveState();
    syncForm();
    drawChargers();
    refresh();
    $('scroll').scrollTo({ top: 0 });
    toast(`Now using ${getCar().full}.`);
  },
  live: () => startLive(),
  endlive: (b) => {
    if (live.arrived || b.dataset.sure) {
      delete b.dataset.sure;
      b.textContent = 'End trip';
      return endLive();
    }
    b.dataset.sure = 1;
    b.textContent = 'Tap again to end';
    setTimeout(() => {
      delete b.dataset.sure;
      b.textContent = 'End trip';
    }, 4000);
  },
  usegps: () => {
    live.manual = false;
    live.gps = 'wait';
    updateLive();
    follow();
  },
  resume: () => resumeLive(),
  forget: () => {
    store.set('live', null);
    showResume();
  },
  replan: async () => {
    const ll = live.ll,
      s = Math.round(live.est);
    if (!inNepal(ll)) return toast('Your position is outside Nepal.');
    const back = live.dir === 'back',
      n = 'My location';
    stopWatch();
    live = null;
    if (back) S.pts.reverse();
    S.pts = [{ n, ll }, S.pts[S.pts.length - 1]];
    S.ret = false;
    S.start = clampN(s, 10, 100);
    S.depart = iso(npNow());
    sane();
    saveState();
    renderRoute();
    syncForm();
    view = 'form';
    placeChart();
    await planTrip();
    if (view === 'result' && trip) {
      if (cur().ok) startLive();
      else store.set('live', null);
    } else showResume();
  },
  goto: (e) => {
    const p = PLACES[+e.dataset.i],
      a = range.at;
    map && map.closePopup();
    S.pts = [a, { n: p.n, ll: p.ll }];
    saveState();
    renderRoute();
    syncForm();
    view = 'form';
    setTab('plan');
    planTrip();
  },
  more: (e) => {
    const k = e.dataset.k2;
    range.all[k] = !range.all[k];
    drawRangeList();
  },
  gps: async () => {
    near.list = 'busy';
    drawNearList();
    try {
      near.at = await locate();
      renderNearForm();
      findNear();
    } catch (e) {
      near.list = null;
      drawNearList();
      toast(e.message);
    }
  },
  open: (e) => openTrip(+e.dataset.i),
  unsave: (e) => {
    const l = store.get('saved', []);
    l.splice(+e.dataset.i, 1);
    store.set('saved', l);
    renderSaved();
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) {
    ACT[b.dataset.act](b);
    return;
  }
  const s = e.target.closest('.step button');
  if (s) {
    const box = s.parentElement,
      k = box.dataset.step,
      by = +(box.dataset.by || 1);
    S[k] = clampN(S[k] + (s === box.firstElementChild ? -by : by), +box.dataset.min, +box.dataset.max);
    saveState();
    syncForm();
  }
});
// a shared link pasted into this tab changes only the part after #, which does not reload the page by itself
addEventListener('hashchange', () => location.reload());
let nearT;
document.addEventListener('input', (e) => {
  const t = e.target,
    k = t.dataset.k;
  if (t.id === 'lvKm') {
    live.manual = true;
    live.off = 0;
    live.k = +t.value;
    clearTimeout(nearT);
    nearT = setTimeout(updateLive, 30);
    return;
  }
  if (t.id === 'lvB') {
    paint(t);
    return;
  }
  if (t.id === 'what') {
    S[dir === 'back' ? 'retSoc' : 'start'] = +t.value;
    paint(t);
    saveState();
    refresh();
    return;
  }
  if (t.name === 'dir') {
    dir = t.value;
    openAlt = null;
    render();
    drawRoute(false);
    return;
  }
  if (!k) return;
  if (t.type === 'range') {
    S[k] = +t.value;
    paint(t);
    saveState();
    if (k === 'reserve') $('sumMore').textContent = `Keep ${S.reserve}% in reserve`;
    if (tab === 'range') {
      clearTimeout(rangeT);
      rangeT = setTimeout(() => runRange(false), 50);
    }
    if (k === 'nearSoc' && Array.isArray(near.list)) {
      clearTimeout(nearT);
      nearT = setTimeout(drawNearList, 60);
    }
    return;
  }
  if (t.type === 'checkbox') S[k] = t.checked;
  else if (t.type === 'number') {
    if (t.value === '' || !isFinite(+t.value)) return;
    S[k] = clampN(+t.value, +t.min, +(t.max || 1e9));
  } else if (t.type === 'datetime-local') {
    if (!t.value) return;
    S[k] = t.value.slice(0, 16);
    if (k === 'depart' && S.retDepart <= S.depart) {
      const d = wall(S.depart);
      d.setUTCDate(d.getUTCDate() + 1);
      S.retDepart = iso(d).slice(0, 10) + 'T08:00';
    }
  } else S[k] = t.value;
  if (k === 'car') {
    S.plug = getCar().plug;
    drawChargers();
  }
  if (k === 'plug') drawChargers();
  saveState();
  syncForm();
  if (k === 'mode' || k === 'calm') {
    openAlt = null;
    refresh();
  }
  if (k === 'nearKw') findNear();
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'lvB' && live) return setReading(+t.value);
  if (t.dataset.k && t.type === 'number') {
    t.value = S[t.dataset.k];
  }
});
// dates are checked when you leave the field, so typing is never interrupted
document.addEventListener('focusout', (e) => {
  const t = e.target;
  if (t.type !== 'datetime-local') return;
  const was = t.value;
  sane();
  saveState();
  syncForm();
  t.value = S[t.dataset.k];
  if (was && was.slice(0, 16) !== t.value)
    toast(`That time has passed, so it is now ${dayName(wall(t.value))} at ${hm(wall(t.value))}.`);
});
// a click outside the Help window closes it
$('help').addEventListener('click', (e) => e.target === $('help') && $('help').close());
$('dCmp').addEventListener('toggle', () => {
  if ($('dCmp').open) renderCompare();
});
$('dKm').addEventListener('toggle', () => {
  if ($('dKm').open && R) renderKm(cur(), curProf(), depOf(dir));
});
$('dlg').addEventListener('close', () => {
  if ($('dlg').returnValue !== 'ok') return;
  const n = $('cName').value.trim() || 'My car';
  S.custom = {
    n,
    full: n,
    cap: +$('cCap').value,
    m: +$('cM').value,
    cda: +$('cBody').value,
    dc: +$('cDc').value,
    plug: S.plug,
  };
  S.car = 'custom';
  saveState();
  carOptions();
  syncForm();
  toast(`Now using ${n}.`);
});
$('dlg').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
    e.preventDefault();
    $('cf').querySelector('[value=ok]').click();
  }
});
