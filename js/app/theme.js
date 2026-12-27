/* Runs before the page is drawn, so a dark-mode visitor never sees a white flash. */
(() => {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('evnp.theme'));
  } catch {}
  const system = matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = saved ?? system;
})();
