/* START */
const shared = readHash();
carOptions();
renderRoute();
syncForm();
placeChart();
const nC = STATIONS.filter((s) => s[3] > 0).length,
  nG = STATIONS.filter((s) => s[4] > 0).length;
$('about').textContent =
  `Uses ${STATIONS.length} fast-charging sites across Nepal: ${nC} with CCS2 and ${nG} with GB/T. Roads, hill heights and weather come from the internet; car figures are approximate. Main roads, food and sights are from OpenStreetMap contributors.`;
showResume();
loadMap().then(() => {
  if (view === 'form' && tab === 'plan') markEnds();
});
if (shared) planTrip();
