/* ATMOS // MV — Storm replay: the storm's life from the first IMD bulletin to the end of the latest
   forecast, over real Himawari-9 cloud imagery (visible light by day, infrared as grey cloud at night),
   with the forecast that was current at each moment.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   21. STORM REPLAY
   ===================================================================== */
const RP = { on: false, t: 0, t0: 0, tNow: 0, t1: 0, playing: false, speed: 1, sat: true, fcs: true, raf: 0, last: 0, frames: [], shown: -1, saved: null };
const RP_STEP = 3 * 3600e3;                 // satellite frame spacing
const RP_RATE = 3 * 3600e3 / 1000;          // replay speed at 1×: 3 hours of storm per second
const rpObs = () => BUL.map(b => ({ ...b.obs, label: b.label })).sort((a, b) => a.t - b.t);
const rpFid = i => `rp-cl-${i}`;
function rpPos(t) {   // observed centres up to the last bulletin, then the latest forecast
  const O = rpObs(), last = O[O.length - 1];
  if (t <= last.t) return { ...trkAt(O, t), obs: true };
  return { ...trackAt(t), obs: false };
}
function rpCatAt(t) {
  const O = rpObs(), last = O[O.length - 1];
  let p = O[0]; if (t <= last.t) { for (const o of O) if (o.t <= t) p = o; return p; }
  let q = TRACK[0]; for (const o of TRACK) if (o.t <= t) q = o; return q;
}
function rpForecastAt(t) {   // the forecast that had been issued by time t
  let b = null; BUL.forEach(x => { if (x.fc && x.fc.length && x.obs.t <= t && (!b || x.obs.t >= b.obs.t)) b = x; }); return b;
}
function rpBuildFrames() {
  const lastSat = Math.floor((Date.now() - 80 * 60e3) / RP_STEP) * RP_STEP;
  RP.frames = []; cldProtocol();
  for (let t = Math.ceil(RP.t0 / RP_STEP) * RP_STEP; t <= lastSat; t += RP_STEP) { const p = rpPos(t); RP.frames.push(cloudFrame(t, p.lat, p.lon)); }
}
function rpEnsure(i) {
  const f = RP.frames[i], id = rpFid(i); if (!f || !mapOK || map.getLayer(id)) return;
  map.addSource(id, { type: 'raster', tiles: [f.url], tileSize: 256, maxzoom: f.max });
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 500, delay: 0 }, 'raster-fade-duration': 0 } }, 'anchor-loop');
}
function rpClearFrames() { if (!mapOK) return; RP.frames.forEach((_, i) => { const id = rpFid(i); if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }); RP.shown = -1; }
function rpShowSat() {
  if (!mapOK) return;
  let k = -1; RP.frames.forEach((f, i) => { if (f.t <= RP.t + RP_STEP / 2) k = i; });
  if (!RP.sat || RP.t > RP.tNow) k = -1;
  if (k === RP.shown) return;
  [k - 1, k, k + 1, k + 2].forEach(i => i >= 0 && rpEnsure(i));   // the current frame and the next ones, loading ahead
  RP.frames.forEach((_, i) => { const id = rpFid(i); if (map.getLayer(id)) map.setPaintProperty(id, 'raster-opacity', i === k ? 1 : 0); });
  RP.shown = k;
}
function rpLayers() {
  if (!mapOK || map.getSource('rp-trail')) return;
  ['rp-trail', 'rp-fut', 'rp-fc', 'rp-pts', 'rp-eye'].forEach(id => map.addSource(id, { type: 'geojson', data: FC() }));
  map.addLayer({ id: 'rp-fc', type: 'line', source: 'rp-fc', paint: { 'line-color': '#fde68a', 'line-width': 1.8, 'line-opacity': .75, 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'rp-fut', type: 'line', source: 'rp-fut', paint: { 'line-color': '#94a3b8', 'line-width': 1.6, 'line-opacity': .55, 'line-dasharray': [1, 2] } });
  map.addLayer({ id: 'rp-trail', type: 'line', source: 'rp-trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 4 } });
  map.addLayer({ id: 'rp-pts', type: 'circle', source: 'rp-pts', paint: { 'circle-radius': 4, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#040a1a', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'rp-pts-l', type: 'symbol', source: 'rp-pts', minzoom: 5.2, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-offset': [0, 1.2], 'text-anchor': 'top' }, paint: { 'text-color': '#c7dbff', 'text-halo-color': '#040a1a', 'text-halo-width': 1.2 } });
  map.addLayer({ id: 'rp-eye-g', type: 'circle', source: 'rp-eye', paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'c'], 'circle-opacity': .18, 'circle-blur': .6 } });
  map.addLayer({ id: 'rp-eye', type: 'circle', source: 'rp-eye', paint: { 'circle-radius': 8, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'rp-eye-l', type: 'symbol', source: 'rp-eye', layout: { 'text-field': ['get', 'l'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, -1.6], 'text-anchor': 'bottom', 'text-allow-overlap': true }, paint: { 'text-color': '#fff', 'text-halo-color': '#040a1a', 'text-halo-width': 1.8 } });
}
const RP_LAYERS = ['rp-fc', 'rp-fut', 'rp-trail', 'rp-pts', 'rp-pts-l', 'rp-eye-g', 'rp-eye', 'rp-eye-l'];
function rpDraw() {
  if (!mapOK || !map.getSource('rp-trail')) return;
  const t = RP.t, O = rpObs(), p = rpPos(t), c = rpCatAt(t), col = CAT_COLOR(c.cat);
  // the path so far, coloured by category
  const pts = [...O.filter(o => o.t <= Math.min(t, RP.tNow)), ...(t > O[O.length - 1].t ? TRACK.filter(o => o.t > O[O.length - 1].t && o.t <= t) : [])];
  const segs = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1] || p; segs.push({ type: 'Feature', properties: { c: CAT_COLOR(a.cat) }, geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } }); }
  map.getSource('rp-trail').setData(FC(segs));
  map.getSource('rp-pts').setData(FC(O.filter(o => o.t <= t).map(o => ({ type: 'Feature', properties: { c: CAT_COLOR(o.cat), n: o.label.replace(/^IMD\s*/, '') }, geometry: { type: 'Point', coordinates: [o.lon, o.lat] } }))));
  const fb = RP.fcs ? rpForecastAt(t) : null;
  map.getSource('rp-fc').setData(fb ? FC([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ptsOf(fb).filter(q => q.t >= t - 3600e3).map(q => [q.lon, q.lat]) } }]) : FC());
  const fut = TRACK.filter(q => q.t > t);
  map.getSource('rp-fut').setData(t < RP.t1 ? FC([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[p.lon, p.lat], ...fut.map(q => [q.lon, q.lat])] } }]) : FC());
  map.getSource('rp-eye').setData(FC([{ type: 'Feature', properties: { c: col, r: 14 + 5 * catRank(c.cat), l: `${catOf(c.cat).c}${c.w ? ' · ' + c.w[0] + '–' + c.w[1] + ' km/h' : ''}` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }]));
  rpShowSat();
  // panel
  const ph = t > RP.tNow ? 'FORECAST' : 'OBSERVED';
  $('rpTime').textContent = `${fmtMVT(t)} ${TZ_LABEL}`;
  $('rpPhase').textContent = ph; $('rpPhase').className = 'rp-ph ' + (t > RP.tNow ? 'fc' : 'ob');
  $('rpCat').innerHTML = `<span class="cb" style="background:${col}">${catOf(c.cat).c}</span> ${esc(catOf(c.cat).name)}${c.w ? ` · ${c.w[0]}–${c.w[1]} km/h${c.g ? ' g ' + c.g : ''}` : ''}`;
  const d = Math.round(hav(MALE.lat, MALE.lon, p.lat, p.lon));
  $('rpInfo').textContent = `${Math.abs(p.lat).toFixed(1)}°${p.lat < 0 ? 'S' : 'N'} ${p.lon.toFixed(1)}°E · ${d} km ${compass(brg(MALE.lat, MALE.lon, p.lat, p.lon))} of Malé${fb ? ` · forecast shown: ${fb.label}` : ''}${t <= RP.tNow && RP.sat ? (RP.shown >= 0 ? ` · Himawari-9 ${RP.frames[RP.shown].kind === 'vis' ? 'visible' : 'infrared (night)'} ${fmtMVT(RP.frames[RP.shown].t, false)}` : ' · no satellite frame') : ''}`;
  $('rpRange').value = Math.round((t - RP.t0) / 600e3);
  $('rpNow').style.left = `${(RP.tNow - RP.t0) / (RP.t1 - RP.t0) * 100}%`;
}
function rpTick(ts) {
  if (!RP.on) return;
  RP.raf = requestAnimationFrame(rpTick);
  if (!RP.playing) { RP.last = ts; return; }
  const dt = Math.min(100, ts - (RP.last || ts)); RP.last = ts;
  RP.t += dt * RP_RATE * RP.speed;
  if (RP.t >= RP.t1) { RP.t = RP.t1; rpPlay(false); }
  rpDraw();
}
function rpPlay(on) { RP.playing = !!on; $('rpPlayI').classList.toggle('hide', RP.playing); $('rpPauseI').classList.toggle('hide', !RP.playing); if (on && RP.t >= RP.t1) RP.t = RP.t0; }
function openReplay(on, fromPop) {
  if (on === RP.on) return;
  RP.on = on; document.body.classList.toggle('replay', on); $('rpPanel').classList.toggle('hide', !on);
  if (on) {
    if (st.storm) setStorm(false); if (st.three) set3D(false, true); if (st.radar) setRadar(false);
    if (LOOP.src !== 'fcst') setLoopSrc('fcst'); playLoop(false); if (FX.on) setFx(false);
    RP.saved = { wx: OV.layer, part: P.on, storm: st.storm_layers, iso: st.iso, cyc: st.cyc, cams: st.cams };
    setWx('none'); P.on = false; P.parts.length = 0; st.storm_layers = false; st.iso = false; st.cyc = false; st.cams = false;
    safe(drawStorm, 'storm off'); safe(drawIsobars, 'iso off'); safe(drawCyclones, 'cyc off'); safe(drawCams, 'cams off');
    const O = rpObs(); RP.t0 = O[0].t - 3 * 3600e3; RP.tNow = Date.now(); RP.t1 = Math.max(RP.tNow, TRACK[TRACK.length - 1].t); RP.t = RP.t0;
    $('rpRange').min = 0; $('rpRange').max = Math.round((RP.t1 - RP.t0) / 600e3);
    $('rpStart').textContent = fmtMVT(RP.t0); $('rpEnd').textContent = fmtMVT(RP.t1);
    rpBuildFrames(); rpLayers(); RP_LAYERS.forEach(id => mapOK && map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'visible'));
    if (mapOK) { const all = [...O, ...TRACK, MALE]; const b = [[Math.min(...all.map(p => p.lon)) - 1, Math.min(...all.map(p => p.lat)) - 1], [Math.max(...all.map(p => p.lon)) + 1, Math.max(...all.map(p => p.lat)) + 1]]; map.fitBounds(b, { padding: isMobile() ? { top: 90, bottom: 250, left: 20, right: 20 } : { top: 90, bottom: 190, left: 40, right: 40 }, pitch: 0, bearing: 0, duration: 1000 }); }
    if (isMobile()) setSheet('peek');
    rpDraw(); RP.last = 0; RP.raf = requestAnimationFrame(rpTick); setTimeout(() => RP.on && rpPlay(true), 1200);
    if (!history.state || !history.state.rp) history.pushState({ rp: 1 }, '');
  } else {
    rpPlay(false); cancelAnimationFrame(RP.raf); rpClearFrames();
    RP_LAYERS.forEach(id => mapOK && map.getLayer(id) && map.setLayoutProperty(id, 'visibility', 'none'));
    if (RP.saved) { const S0 = RP.saved; RP.saved = null; st.storm_layers = S0.storm; st.iso = S0.iso; st.cyc = S0.cyc; st.cams = S0.cams; P.on = S0.part; setWx(S0.wx); safe(drawStorm, 'storm on'); safe(drawIsobars, 'iso on'); safe(drawCyclones, 'cyc on'); safe(drawCams, 'cams on'); }
    if (!fromPop && history.state && history.state.rp) history.back();
  }
}
function wireReplay() {
  ['rpOpen', 'rpOpen2', 'rpOpen3'].forEach(id => $(id) && ($(id).onclick = () => openReplay(true)));
  $('rpClose').onclick = () => openReplay(false);
  $('rpPlay').onclick = () => rpPlay(!RP.playing);
  $('rpRange').oninput = e => { RP.t = RP.t0 + (+e.target.value) * 600e3; rpPlay(false); rpDraw(); };
  document.querySelectorAll('#rpSpeed button').forEach(b => b.onclick = () => { RP.speed = +b.dataset.s; document.querySelectorAll('#rpSpeed button').forEach(x => x.classList.toggle('on', x === b)); });
  $('rpSat').onclick = () => { RP.sat = !RP.sat; $('rpSat').classList.toggle('on', RP.sat); RP.shown = -2; rpDraw(); };
  $('rpFcs').onclick = () => { RP.fcs = !RP.fcs; $('rpFcs').classList.toggle('on', RP.fcs); rpDraw(); };
  $('rpJumpNow').onclick = () => { RP.t = RP.tNow; rpPlay(false); rpDraw(); };
  addEventListener('popstate', () => { if (RP.on) openReplay(false, true); });
  addEventListener('keydown', e => { if (!RP.on) return; if (e.key === 'Escape') openReplay(false); if (e.key === ' ') { e.preventDefault(); rpPlay(!RP.playing); } });
}
