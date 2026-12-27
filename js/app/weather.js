/* WEATHER along the route, from Open-Meteo. */
const wxCache = {};
async function weather(prof, dep) {
  const day = iso(dep).slice(0, 10),
    last = iso(new Date(Date.now() + 15 * 864e5)).slice(0, 10); // the forecast ends 15 days after today's date in UTC
  if (day < iso(npNow()).slice(0, 10) || day > last) return null;
  const idx = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => Math.round(f * (prof.n - 1))),
    after = iso(plus(wall(day + 'T00:00'), 2880)).slice(0, 10),
    end = after < last ? after : last,
    u = `https://api.open-meteo.com/v1/forecast?latitude=${idx.map((i) => prof.pts[i][0].toFixed(3))}&longitude=${idx.map((i) => prof.pts[i][1].toFixed(3))}&hourly=temperature_2m,precipitation,weather_code&timezone=Asia%2FKathmandu&start_date=${day}&end_date=${end}`;
  if (!wxCache[u]) {
    const j = await getJSON(u, 12000);
    wxCache[u] = (Array.isArray(j) ? j : [j]).map((x) => x.hourly);
    if (wxCache[u].length !== 6 || !wxCache[u].every((h) => h && h.temperature_2m)) {
      delete wxCache[u];
      return null;
    }
  }
  return { idx, h: wxCache[u], day };
}
const wxAt = (w, k, d) => {
  const i = clampN(Math.round((d - wall(w.day + 'T00:00')) / 36e5), 0, w.h[k].time.length - 1),
    h = w.h[k];
  return { t: h.temperature_2m[i], p: h.precipitation[i] || 0, c: h.weather_code[i] };
};
const wxName = (c) =>
  c == null
    ? ''
    : c <= 1
      ? 'Clear'
      : c <= 3
        ? 'Cloudy'
        : c <= 48
          ? 'Fog'
          : c <= 57
            ? 'Drizzle'
            : c <= 67
              ? 'Rain'
              : c <= 77
                ? 'Snow'
                : c <= 82
                  ? 'Showers'
                  : c <= 86
                    ? 'Snow'
                    : 'Thunder';
