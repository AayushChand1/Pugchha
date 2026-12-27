/* Small helpers used everywhere: page access, text, numbers, storage and messages. */
const $ = (id) => document.getElementById(id),
  $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = (t) =>
  String(t ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clampN = (x, a, b) => Math.max(a, Math.min(b, x)),
  pc = (x) => Math.max(0, Math.round(x)) + '%',
  rs = (x) => 'Rs ' + Math.round(x).toLocaleString('en-IN');
const kmT = (x) => (x < 10 ? x.toFixed(1) : Math.round(x).toString()),
  dur = (m) => {
    m = Math.max(0, Math.round(m));
    const h = Math.floor(m / 60);
    return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
  };
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem('evnp.' + k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('evnp.' + k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};
const inNepal = (ll) => ll[0] >= 26.3 && ll[0] <= 30.5 && ll[1] >= 80 && ll[1] <= 88.3;
const PLUG = { ccs: 'CCS2', gbt: 'GB/T' };
/* A plug's name with its icon. */
const plugTag = (k) => `<span class="socket">${ico(k)}${PLUG[k]}</span>`;
let toastT;
const toast = (m) => {
  const t = $('toast');
  t.textContent = m;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 4200);
};

/* Times are kept as Nepal wall-clock values, whatever timezone the device is set to. */
const npNow = () => new Date(Date.now() + 345 * 6e4),
  iso = (d) => d.toISOString().slice(0, 16),
  wall = (s) => new Date(s + ':00Z');
const tomorrow7 = (add = 1) => {
  const d = npNow();
  d.setUTCDate(d.getUTCDate() + add);
  return iso(d).slice(0, 10) + 'T07:00';
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const hm = (d) => {
  const h = d.getUTCHours();
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const plus = (d, min) => new Date(+d + min * 6e4),
  dayName = (d) => `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
const at = (base, min) => {
  const d = plus(base, min);
  return hm(d) + (d.getUTCDate() !== base.getUTCDate() ? ', ' + DAYS[d.getUTCDay()] : '');
};
