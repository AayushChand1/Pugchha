/* START */
const shared = readHash();
carOptions();
renderRoute();
syncForm();
placeChart();
const nC = STATIONS.filter((s) => s[3] > 0).length,
  nG = STATIONS.filter((s) => s[4] > 0).length;
$('about').innerHTML = $('helpData').innerHTML =
  `Uses ${STATIONS.length} fast-charging sites across Nepal: ${nC} with ${plugTag('ccs')} and ${nG} with ${plugTag('gbt')}. Roads, hill heights and weather come from the internet; car figures are approximate.`;
showResume();
loadMap().then(() => {
  if (view === 'form' && tab === 'plan') markEnds();
});
if (shared) planTrip();
