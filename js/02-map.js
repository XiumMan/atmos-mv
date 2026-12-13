/* ATMOS // MV — Map, storm layers, model tracks.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   4. MAP — keyless inline raster style (never a remote style JSON)
   ===================================================================== */
const rsrc = (tiles, attribution, maxzoom = 19) => ({ type: 'raster', tiles, tileSize: 256, maxzoom, attribution });
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']];
const isPoly = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const isLine = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
// CARTO raster tiles now need an API key (watermarked without one), so they are gone.
// OpenFreeMap vector tiles: no key, no limits. EOX Sentinel-2 cloudless: no key, attribution, non-commercial.
const STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' },
    s2: rsrc(['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'], '<a href="https://s2maps.eu" target="_blank">Sentinel-2 cloudless 2024</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)', 14),
    esri: rsrc(['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], 'Imagery © Esri, Maxar, Earthstar Geographics', 19)
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#08111f' } },
    { id: 'v-water', type: 'fill', source: 'omt', 'source-layer': 'water', layout: { visibility: 'none' }, paint: { 'fill-color': '#071221' } },
    { id: 'v-green', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'wetland', 'farmland', 'forest']]], layout: { visibility: 'none' }, paint: { 'fill-color': '#1d3027', 'fill-opacity': .85 } },
    { id: 'v-sand', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'sand'], layout: { visibility: 'none' }, paint: { 'fill-color': '#4a4130', 'fill-opacity': .8 } },
    { id: 'v-landuse', type: 'fill', source: 'omt', 'source-layer': 'landuse', layout: { visibility: 'none' }, paint: { 'fill-color': '#26303f', 'fill-opacity': .75 } },
    { id: 'v-apron', type: 'fill', source: 'omt', 'source-layer': 'aeroway', filter: isPoly, layout: { visibility: 'none' }, paint: { 'fill-color': '#2c3648' } },
    { id: 's2', type: 'raster', source: 's2', paint: { 'raster-fade-duration': 150, 'raster-brightness-max': .72, 'raster-saturation': -.15 } },
    { id: 'esri', type: 'raster', source: 'esri', layout: { visibility: 'none' }, paint: { 'raster-brightness-max': .8 } },
    { id: 'v-runway', type: 'line', source: 'omt', 'source-layer': 'aeroway', filter: ['all', isLine, ['in', ['get', 'class'], ['literal', ['runway', 'taxiway']]]], paint: { 'line-color': '#7c8aa0', 'line-opacity': .8, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, .8, 16, 28] } },
    { id: 'v-roads', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', isLine, ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']]]], paint: { 'line-color': '#94a3b8', 'line-opacity': .45, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, .3, 16, 5] } },
    { id: 'v-bridge', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', isLine, ['==', ['get', 'brunnel'], 'bridge']], paint: { 'line-color': '#bae6fd', 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, 1, 16, 7] } },
    { id: 'v-boundary', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['<=', ['to-number', ['get', 'admin_level'], 99], 2], paint: { 'line-color': '#94a3b8', 'line-opacity': .45, 'line-dasharray': [3, 2], 'line-width': .8 } },
    { id: 'v-place', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 8, filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'island', 'islet', 'hamlet', 'suburb']]], layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13], 'text-max-width': 8 }, paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#050811', 'text-halo-width': 1.4 } }
  ]
};
const BM = {
  hybrid: { label: 'Hybrid satellite', src: 's2', s2: .72, esri: false, fills: false, lines: true },
  sat: { label: 'Satellite', src: 's2', s2: 1, esri: false, fills: false, lines: false },
  dark: { label: 'Dark map', src: 'omt', s2: false, esri: false, fills: true, lines: true },
  esri: { label: 'Esri HD', src: 'esri', s2: false, esri: true, fills: false, lines: true }
};
const BM_SRC = new Set(['s2', 'omt', 'esri']);
const FC = (features = []) => ({ type: 'FeatureCollection', features });
const tileHealth = {};
function initMap() {
  // the map library loads in the background (index.html / src/dashboard.ts); build the map once it is here
  if (!window.maplibregl && window.ATMOS_MAPLIBRE) { const p = window.ATMOS_MAPLIBRE; window.ATMOS_MAPLIBRE = null; p.then(() => safe(initMap, 'map'), e => { console.warn('[ATMOS] map library', e); safe(initMap, 'map'); }); return; }
  if (!window.maplibregl) { notice('<b>Map library did not load.</b> Check the connection or an ad-blocker; the panels still update.'); return; }
  try {
    map = new maplibregl.Map({ container: 'map', style: STYLE, center: [76.6, 3.4], zoom: isMobile() ? 4.6 : 5.4, minZoom: 2.5, maxZoom: 17.5, maxPitch: 75, attributionControl: { compact: true }, fadeDuration: 150 });
  } catch (e) {
    notice('<b>WebGL is unavailable</b> in this browser, so the map cannot draw. Storm maths, watchlist and forecasts below still work.');
    console.warn(e); return;
  }
  map.on('error', e => {
    const id = e && e.sourceId;
    if (id && BM_SRC.has(id)) { (tileHealth[id] = tileHealth[id] || { err: 0, ok: 0 }).err++; checkBasemap(); }
    if (id === 'omt' && st.three && !st.ofmWarned) { st.ofmWarned = true; toast('3D buildings unavailable — map continues without them'); }
    // every other failure (radar, GIBS, glyphs) is isolated: log only
    console.debug('[map]', id || '', e && e.error && e.error.message);
  });
  map.on('data', e => { if (e.dataType === 'source' && e.tile && BM_SRC.has(e.sourceId)) (tileHealth[e.sourceId] = tileHealth[e.sourceId] || { err: 0, ok: 0 }).ok++; });
  map.on('movestart', () => { P.moving = true; });
  map.on('moveend', () => { P.moving = false; });
  // 'load' waits for every source (a slow or blocked vector TileJSON would stall it forever),
  // so overlays start as soon as the style itself is parsed.
  const start = () => {
    if (mapOK) return;
    mapOK = true;
    safe(() => setBasemap(st.basemap), 'basemap');
    safe(addBaseOverlays, 'overlays');
    safe(addStormLayers, 'storm layers');
    safe(addGMLayers, 'gm layers');
    safe(ensureBuildings, 'buildings');
    safe(() => { refreshStorm(); drawIsobars(); drawWx(); ghost(); drawModelTracks(); drawGM(); drawCyclones(); drawCams(); }, 'first draw');
    safe(initLoop, 'loop');
    if (st.three) { apply3DVis(); cam3d('full'); }
    map.on('pitchend', () => $('btnTilt').classList.toggle('on', map.getPitch() > 15));
    setTimeout(checkBasemap, 9000);
    safe(rdMapHooks, 'radar hooks'); safe(rdPickHooks, 'radar pick'); if (st.radar) { st.radar = false; setRadar(true); }
  };
  map.once('style.load', start);
  if (map.style && map.style._loaded) start();
  map.on('click', e => {
    if (st.radar) { const h = radarRead(e.lngLat.lng, e.lngLat.lat); $('rdRead').innerHTML = h; if (isMobile()) return; new maplibregl.Popup({ offset: 8, closeButton: false, maxWidth: '290px' }).setLngLat(e.lngLat).setHTML(`<div class="mono" style="font-size:10.5px;line-height:1.5">${h}</div>`).addTo(map); return; }
    if (map.getLayer('trk-pts') && map.queryRenderedFeatures(e.point, { layers: ['trk-pts'] }).length) return;
    const lat = +e.lngLat.lat.toFixed(4), lon = +e.lngLat.lng.toFixed(4);
    loadPoint({ id: 'tap', name: `Tapped point ${lat.toFixed(2)}°N ${lon.toFixed(2)}°E`, lat, lon });
    toast('Point forecast loading · Atolls tab');
  });
}
function checkBasemap() {
  if (!mapOK) return;
  const dead = k => { const h = tileHealth[BM[k].src]; return h && h.err >= 6 && h.ok === 0; };
  if (!dead(st.basemap)) return;
  const next = ['hybrid', 'dark', 'esri', 'sat'].find(k => !dead(k) && BM[k].src !== BM[st.basemap].src);
  if (next) { setBasemap(next); toast(`Basemap tiles failed — switched to ${BM[next].label}`); setTimeout(checkBasemap, 8000); }
  else notice('<b>Basemap tiles are blocked here.</b> This usually means the file is open inside a sandboxed preview. Open the .html directly in Chrome, Safari or Edge. Storm, isobar and atoll overlays still draw below.');
}
function setBasemap(k) {
  if (!BM[k]) k = 'hybrid';
  st.basemap = k; store.set('atmos_bm', k);
  document.querySelectorAll('#bmSeg button').forEach(b => b.classList.toggle('on', b.dataset.bm === k));
  if (!mapOK) return;
  const B = BM[k], vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('s2', !!B.s2); if (B.s2) map.setPaintProperty('s2', 'raster-brightness-max', B.s2);
  vis('esri', B.esri);
  ['v-water', 'v-green', 'v-sand', 'v-landuse', 'v-apron'].forEach(id => vis(id, B.fills));
  ['v-roads', 'v-runway', 'v-boundary'].forEach(id => vis(id, B.lines));
  map.setPaintProperty('bg', 'background-color', B.fills ? '#1b2433' : '#08111f');
  applyBuildings();
}
function addBaseOverlays() {
  // graticule + atoll dots are local data: something always draws, even offline
  const lines = [];
  for (let lon = 60; lon <= 96; lon += 2) lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[lon, -12], [lon, 22]] } });
  for (let lat = -12; lat <= 22; lat += 2) lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[60, lat], [96, lat]] } });
  map.addSource('grat', { type: 'geojson', data: FC(lines) });
  map.addLayer({ id: 'grat', type: 'line', source: 'grat', paint: { 'line-color': '#94a3b8', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 3, .12, 8, .05], 'line-width': .6 } });
  const g = (id, url, max) => {
    map.addSource(id, { type: 'raster', tiles: [url], tileSize: 256, maxzoom: max });
    map.addLayer({ id, type: 'raster', source: id, layout: { visibility: 'none' }, paint: { 'raster-opacity': st.opGibs } });
  };
  const day = n => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
  const imergT = new Date(Math.floor((Date.now() - 6 * 3600e3) / 1800e3) * 1800e3).toISOString().slice(0, 19) + 'Z';
  g('gibs-sst', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Surface_Temperature/default/${day(2)}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`, 7);
  g('gibs-viirs', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${day(1)}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`, 9);
  g('gibs-imerg', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/${imergT}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, 6);
  map.addSource('wx', { type: 'image', url: BLANK, coordinates: [[40, 25], [110, 25], [110, -30], [40, -30]] });
  map.addLayer({ id: 'wx', type: 'raster', source: 'wx', layout: { visibility: 'none' }, paint: { 'raster-opacity': OV.op, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } });
  map.addSource('anchor', { type: 'geojson', data: FC() });
  map.addLayer({ id: 'anchor-loop', type: 'line', source: 'anchor' });
  map.addSource('iso', { type: 'geojson', data: FC() });
  map.addSource('iso-lbl', { type: 'geojson', data: FC() });
  map.addLayer({ id: 'iso-line', type: 'line', source: 'iso', paint: { 'line-color': ['interpolate', ['linear'], ['get', 'p'], 996, '#fb7185', 1004, '#fbbf24', 1010, '#e2e8f0'], 'line-width': ['case', ['==', ['%', ['get', 'p'], 4], 0], 1.4, .8], 'line-opacity': .75 } });
  map.addLayer({ id: 'iso-lbl', type: 'symbol', source: 'iso-lbl', layout: { 'text-field': ['to-string', ['get', 'p']], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-allow-overlap': false }, paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#050811', 'text-halo-width': 1.4 } });
}
function setGibs(k, on) { st.gib[k] = on; if (mapOK && map.getLayer('gibs-' + k)) map.setLayoutProperty('gibs-' + k, 'visibility', on ? 'visible' : 'none'); }

/* =====================================================================
   5. STORM LAYERS (cone, radii, track, model tracks, distance vector)
   ===================================================================== */
function addStormLayers() {
  ['cone', 'rings', 'trk', 'obs', 'trkpts', 'catlbl', 'dvec', 'mtl', 'mtp', 'atl', 'fch'].forEach(id => map.addSource(id, { type: 'geojson', data: FC() }));
  map.addLayer({ id: 'fch', type: 'line', source: 'fch', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'], 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'fch-lbl', type: 'symbol', source: 'fch', layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 10 }, paint: { 'text-color': ['get', 'c'], 'text-opacity': ['get', 'o'], 'text-halo-color': '#050811', 'text-halo-width': 1.2 } });
  map.addLayer({ id: 'cone', type: 'fill', source: 'cone', paint: { 'fill-color': '#f59e0b', 'fill-opacity': .11 } });
  map.addLayer({ id: 'cone-line', type: 'line', source: 'cone', paint: { 'line-color': '#fbbf24', 'line-opacity': .35, 'line-width': 1 } });
  map.addLayer({ id: 'rings', type: 'fill', source: 'rings', paint: { 'fill-color': ['match', ['get', 'k'], 'core', '#e11d48', '#f59e0b'], 'fill-opacity': ['match', ['get', 'k'], 'core', .18, .06] } });
  map.addLayer({ id: 'rings-line', type: 'line', source: 'rings', paint: { 'line-color': ['match', ['get', 'k'], 'core', '#fb7185', '#fbbf24'], 'line-width': 1.4, 'line-dasharray': [4, 3] } });
  map.addLayer({ id: 'obs', type: 'line', source: 'obs', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 3.6 } });
  map.addLayer({ id: 'trk', type: 'line', source: 'trk', paint: { 'line-color': ['get', 'c'], 'line-width': 2.8, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'mtl', type: 'line', source: 'mtl', paint: { 'line-color': ['get', 'c'], 'line-width': 2.2, 'line-opacity': .9 } });
  map.addLayer({ id: 'mtp', type: 'circle', source: 'mtp', paint: { 'circle-radius': 3.5, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#050811', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'dvec', type: 'line', source: 'dvec', paint: { 'line-color': '#38bdf8', 'line-width': 1.6, 'line-dasharray': [3, 3], 'line-opacity': .85 } });
  map.addSource('tcg', { type: 'geojson', data: FC() });
  map.addLayer({ id: 'tcg-fill', type: 'fill', source: 'tcg', filter: isPoly, paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['match', ['get', 'k'], 'cone', .1, .16], 'fill-outline-color': ['get', 'c'] } });
  map.addLayer({ id: 'tcg-line', type: 'line', source: 'tcg', filter: isLine, paint: { 'line-color': '#f8fafc', 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': .85 } });
  map.addLayer({ id: 'tcg-pt', type: 'circle', source: 'tcg', filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false], paint: { 'circle-radius': 3.5, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#050811', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'trk-pts', type: 'circle', source: 'trkpts', paint: { 'circle-radius': ['match', ['get', 'kind'], 'obs', 4.5, 6.5], 'circle-color': ['get', 'c'], 'circle-stroke-width': ['match', ['get', 'kind'], 'obs', 1.5, 2], 'circle-stroke-color': ['match', ['get', 'kind'], 'obs', '#ffffff', '#050811'] } });
  map.addLayer({ id: 'cat-lbl', type: 'symbol', source: 'catlbl', layout: { 'text-field': ['get', 'txt'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, -1.5], 'text-anchor': 'bottom', 'text-allow-overlap': false }, paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#050811', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'atl', type: 'circle', source: 'atl', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 9, 5], 'circle-color': '#7dd3fc', 'circle-opacity': .8, 'circle-stroke-color': '#050811', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'atl-lbl', type: 'symbol', source: 'atl', minzoom: 6, maxzoom: 8.5, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': '#cbd5e1', 'text-halo-color': '#050811', 'text-halo-width': 1.3 } });
  map.getSource('atl').setData(FC(ATOLLS.map(a => ({ type: 'Feature', properties: { n: a.name.split(' · ')[0] }, geometry: { type: 'Point', coordinates: [a.lon, a.lat] } }))));
  map.on('click', 'trk-pts', e => {
    const f = e.features[0], p = f.properties, [lon, lat] = f.geometry.coordinates;
    new maplibregl.Popup({ offset: 12 }).setLngLat([lon, lat]).setHTML(
      `<div class="mono" style="font-size:10px;font-weight:700;color:${esc(p.c)}">${esc(p.cat).toUpperCase()}</div><div style="font-weight:800;margin-top:2px">${esc(p.lbl)} MVT · ${p.kind === 'obs' ? 'observed' : 'forecast'}</div><div class="mono mut" style="font-size:10px;margin-top:4px">${esc(p.wind)} · ${esc(p.src)}</div><div class="mono" style="font-size:10px;color:#7dd3fc;margin-top:4px">${Math.round(hav(lat, lon, MALE.lat, MALE.lon))} km from Malé</div>`).addTo(map);
  });
  map.on('mouseenter', 'trk-pts', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'trk-pts', () => map.getCanvas().style.cursor = '');
}
function coneRing() {
  const L = [], R = [], t0 = TRACK[0].t, n = TRACK.length;
  const rAt = p => 45 + 2.2 * (p.t - t0) / 3600e3;   // illustrative growth, km
  TRACK.forEach((p, i) => {
    const b = i < n - 1 ? brg(p.lat, p.lon, TRACK[i + 1].lat, TRACK[i + 1].lon) : brg(TRACK[i - 1].lat, TRACK[i - 1].lon, p.lat, p.lon);
    const l = dest(p.lat, p.lon, b - 90, rAt(p)), r = dest(p.lat, p.lon, b + 90, rAt(p));
    L.push([l.lon, l.lat]); R.unshift([r.lon, r.lat]);
  });
  const last = TRACK[n - 1], bl = brg(TRACK[n - 2].lat, TRACK[n - 2].lon, last.lat, last.lon), cap = [];
  for (let a = -75; a <= 75; a += 15) { const c = dest(last.lat, last.lon, bl + a, rAt(last)); cap.push([c.lon, c.lat]); }
  return [...L, ...cap, ...R, L[0]];
}
function drawStorm() {
  if (!mapOK || !map.getSource('cone')) return;
  const on = st.storm_layers && !CALM;
  map.getSource('cone').setData(on ? FC([{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coneRing()] } }]) : FC());
  map.getSource('rings').setData(on ? FC([
    { type: 'Feature', properties: { k: 'outer' }, geometry: { type: 'Polygon', coordinates: [circle(eye.lon, eye.lat, S.outer)] } },
    { type: 'Feature', properties: { k: 'core' }, geometry: { type: 'Polygon', coordinates: [circle(eye.lon, eye.lat, S.core)] } }]) : FC());
  const seg = (A, i) => ({ type: 'Feature', properties: { c: CAT_COLOR(A[i].cat) }, geometry: { type: 'LineString', coordinates: [[A[i].lon, A[i].lat], [A[i + 1].lon, A[i + 1].lat]] } });
  const OBS = BUL.map(b => ({ ...b.obs, src: b.label }));
  map.getSource('obs').setData(on ? FC(OBS.slice(0, -1).map((_, i) => seg(OBS, i))) : FC());
  map.getSource('trk').setData(on ? FC(TRACK.slice(0, -1).map((_, i) => seg(TRACK, i))) : FC());
  const ptF = (p, kind, src) => ({ type: 'Feature', properties: { kind, src, lbl: fmtMVT(p.t), cat: catOf(p.cat).name, wind: windTxt(p), c: CAT_COLOR(p.cat) }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
  map.getSource('trkpts').setData(on ? FC([...OBS.map(p => ptF(p, 'obs', p.src)), ...TRACK.slice(1).map(p => ptF(p, 'fc', FCB.label + ' forecast'))]) : FC());
  const seq = [...OBS.map(p => ({ ...p, kind: 'obs' })), ...TRACK.slice(1).map(p => ({ ...p, kind: 'fc' }))], lbls = [];
  seq.forEach((p, i) => { if (i === 0 || catRank(p.cat) !== catRank(seq[i - 1].cat)) lbls.push({ type: 'Feature', properties: { c: CAT_COLOR(p.cat), txt: `${catOf(p.cat).c} · ${fmtMVT(p.t)}${p.kind === 'fc' ? ' (fcst)' : ''}` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }); });
  map.getSource('catlbl').setData(on ? FC(lbls) : FC());
  map.getSource('dvec').setData(on ? FC([{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[eye.lon, eye.lat], [MALE.lon, MALE.lat]] } }]) : FC());
  const FH = fcHistory().slice(0, -1);
  map.getSource('fch').setData(on && st.fch ? FC(FH.map((f, i) => ({ type: 'Feature', properties: { c: '#cbd5e1', o: +(0.3 + 0.6 * (FH.length > 1 ? i / (FH.length - 1) : 1)).toFixed(2), w: 1.6, n: f.b.label.replace(/^IMD\s*/, '') }, geometry: { type: 'LineString', coordinates: f.P.map(p => [p.lon, p.lat]) } }))) : FC());
  if (!markers.eye) {
    const el = document.createElement('div'); el.className = 'eye';
    el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 12c-2.5 0-4.5-2-4.5-4.5S9.5 3 12 3c4.5 0 8 3.5 8 8"/><path d="M12 12c2.5 0 4.5 2 4.5 4.5S14.5 21 12 21c-4.5 0-8-3.5-8-8"/><circle cx="12" cy="12" r="2.2" fill="#fff"/></svg>';
    el.addEventListener('click', ev => { ev.stopPropagation(); openTab('storm'); setSheet('half'); });
    markers.eye = new maplibregl.Marker({ element: el }).setLngLat([eye.lon, eye.lat]).addTo(map);
    const tg = document.createElement('div'); tg.className = 'tag';
    markers.tag = new maplibregl.Marker({ element: tg }).setLngLat([0, 0]).addTo(map);
  }
  markers.eye.setLngLat([eye.lon, eye.lat]);
  markers.tag.setLngLat([(eye.lon + MALE.lon) / 2, (eye.lat + MALE.lat) / 2]);
  markers.tag.getElement().textContent = `${Math.round(hav(eye.lat, eye.lon, MALE.lat, MALE.lon))} km → Malé`;
  markers.eye.getElement().style.display = on ? '' : 'none';
  markers.tag.getElement().style.display = on && !st.three ? '' : 'none';
}

/* =====================================================================
   6. MODEL TRACKS (ECMWF vs GFS) — traced pressure minimum
   ===================================================================== */
async function loadModelTracks(force) {
  const c = store.get('atmos_mt', null);
  if (!force && c && Date.now() - c.at < 6 * 3600e3 && Math.abs(c.lon - eye.lon) < 2.5) { MT = c; drawModelTracks(); return; }
  if (loadModelTracks.busy) return; loadModelTracks.busy = true;
  $('mtStatus').textContent = 'loading…'; $('mtStatus').className = 'badge';
  try {
    const lonMax = clamp(Math.round(eye.lon) + 3, 77, 92), lonMin = lonMax - 16, latMin = clamp(Math.round(eye.lat) - 5, -10, 12), latMax = latMin + 10;
    const lats = [], lons = [];
    for (let la = latMin; la <= latMax; la++) for (let lo = lonMin; lo <= lonMax; lo++) { lats.push(la); lons.push(lo); }
    const nx = lonMax - lonMin + 1, ny = latMax - latMin + 1;
    const j = await omModels(`latitude=${lats.join(',')}&longitude=${lons.join(',')}&hourly=pressure_msl&forecast_days=4&timeformat=unixtime`, () => [ECMWF, 'gfs_seamless']);
    const arr = Array.isArray(j) ? j : [j], times = arr[0].hourly.time;
    const trace = key => {
      const P = arr.map(r => r.hourly[key] || []);
      if (!P[0] || !P[0].length) return [];
      let prev = { lat: eye.lat, lon: eye.lon }; const out = [];
      let i0 = times.findIndex(t => t * 1000 >= Date.now() - 3600e3); if (i0 < 0) return [];
      for (let ti = i0; ti < times.length; ti += 6) {
        let best = null; const vals = [];
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
          const v = P[iy * nx + ix][ti]; if (v == null) continue; vals.push(v);
          const la = latMin + iy, lo = lonMin + ix;
          if (hav(la, lo, prev.lat, prev.lon) > 420) continue;
          if (!best || v < best.v) best = { v, ix, iy };
        }
        if (!best || !vals.length) break;
        vals.sort((a, b) => a - b); const med = vals[vals.length >> 1];
        if (med - best.v < 1.5) break;                                       // lost the low
        if (best.ix === 0 || best.iy === 0 || best.ix === nx - 1 || best.iy === ny - 1) break;
        const g = (dx, dy) => P[(best.iy + dy) * nx + best.ix + dx][ti];
        const ref = (a, b, c) => { const d = a - 2 * b + c; return d > 0 ? clamp(.5 * (a - c) / d, -.5, .5) : 0; };
        const ox = ref(g(-1, 0), best.v, g(1, 0)), oy = ref(g(0, -1), best.v, g(0, 1));
        prev = { lat: latMin + best.iy + oy, lon: lonMin + best.ix + ox };
        out.push({ t: times[ti] * 1000, lat: +prev.lat.toFixed(2), lon: +prev.lon.toFixed(2), p: Math.round(best.v * 10) / 10 });
      }
      return out;
    };
    MT = { at: Date.now(), lon: eye.lon, e: trace(`pressure_msl_${ECMWF}`), g: trace('pressure_msl_gfs_seamless') };
    store.set('atmos_mt', MT);
    const cl = tr => tr.length ? tr.reduce((b, q) => Math.min(b, hav(q.lat, q.lon, MALE.lat, MALE.lon)), Infinity) : null, ce = cl(MT.e), cg = cl(MT.g);
    pushAuto({ t: MT.at, type: 'model', title: 'Model low tracks re-run (ECMWF / GFS)', detail: `Closest to Malé: ECMWF ${ce == null ? 'no closed low' : Math.round(ce) + ' km'} · GFS ${cg == null ? 'no closed low' : Math.round(cg) + ' km'}` }, `mt:${ce == null ? 'x' : Math.round(ce / 25)}:${cg == null ? 'x' : Math.round(cg / 25)}`);
    drawModelTracks();
  } catch (e) { $('mtStatus').textContent = 'unavailable'; $('mtStatus').className = 'badge amb'; console.warn(e); }
  finally { loadModelTracks.busy = false; }
}
function drawModelTracks() {
  const tbl = $('mtTable');
  if (!MT) { tbl.innerHTML = ''; if (mapOK && map.getSource('mtl')) { map.getSource('mtl').setData(FC()); map.getSource('mtp').setData(FC()); } return; }
  $('mtStatus').textContent = `run ${fmtMVT(MT.at, false)} MVT`; $('mtStatus').className = 'badge grn';
  const sets = [['e', 'ECMWF', '#38bdf8'], ['g', 'GFS', '#fbbf24']].filter(([k]) => st.mt[k]);
  if (mapOK && map.getSource('mtl')) {
    map.getSource('mtl').setData(FC(sets.filter(([k]) => MT[k].length > 1).map(([k, , c]) => ({ type: 'Feature', properties: { c }, geometry: { type: 'LineString', coordinates: MT[k].map(p => [p.lon, p.lat]) } }))));
    map.getSource('mtp').setData(FC(sets.flatMap(([k, , c]) => MT[k].filter((_, i) => i % 2 === 0).map(p => ({ type: 'Feature', properties: { c }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })))));
  }
  const rowFor = (k, name, c) => {
    const tr = MT[k]; if (!tr.length) return `<tr><td><i class="dotc" style="background:${c}"></i>${name}</td><td colspan="4">no closed low found</td></tr>`;
    const at = h => { const t = Date.now() + h * 3600e3; const p = tr.reduce((b, q) => Math.abs(q.t - t) < Math.abs(b.t - t) ? q : b); return Math.abs(p.t - t) < 4 * 3600e3 ? `${Math.round(hav(p.lat, p.lon, MALE.lat, MALE.lon))} km` : '—'; };
    const min = tr.reduce((b, q) => hav(q.lat, q.lon, MALE.lat, MALE.lon) < hav(b.lat, b.lon, MALE.lat, MALE.lon) ? q : b);
    return `<tr><td><i class="dotc" style="background:${c}"></i>${name}</td><td>${at(24)}</td><td>${at(48)}</td><td>${at(72)}</td><td>${Math.round(hav(min.lat, min.lon, MALE.lat, MALE.lon))} km · ${fmtMVT(min.t)}</td></tr>`;
  };
  tbl.innerHTML = `<tr><th>Model</th><th>+24h</th><th>+48h</th><th>+72h</th><th>Closest to Malé</th></tr>` + rowFor('e', 'ECMWF', '#38bdf8') + rowFor('g', 'GFS', '#fbbf24');
}
