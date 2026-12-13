/* ATMOS // MV — Forecast grids, colour layers, cyclones, wind particles.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   7. REGIONAL WIND / MSLP GRID + NESTED CORE GRID → ISOBARS
   ===================================================================== */
/* Two-tier forecast grids: a wide 2.5° grid over the central Indian Ocean and a finer 1.5° grid over
   both storms (Kaani north of the equator, Bertrand south of it). Particles, isobars and colour layers
   blend the two, so nothing is cut off when you zoom out. */
const WIDE_G = { lon0: 40, lat0: -30, d: 3, nx: 24, ny: 19 };     // 40–109°E, 30°S–24°N   (456 points)
const DET_G = { lon0: 64, lat0: -15, d: 1.5, nx: 21, ny: 20 };    // 64–94°E, 15°S–13.5°N  (420 points)
const FVARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'pressure_msl', 'precipitation', 'temperature_2m', 'cloud_cover', 'relative_humidity_2m', 'cape'];
let FG = null, FW = null, WG = null, WW = null;  // forecast detail / wide, waves detail / wide
let WF = null;                                    // wide wind field at the selected time
const hourNow = () => Math.floor(Date.now() / 3600e3) * 3600;
const OV = { layer: store.get('atmos_wx', 'rain'), op: .75, dh: 0, t0: hourNow() };
const selT = () => OV.t0 + OV.dh * 3600;
const idb = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise(res => { try { const r = indexedDB.open('atmos-mv', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (_) { res(null); } }));
  return {
    async get(k) { const db = await open(); if (!db) return null; return new Promise(res => { try { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } }); },
    async set(k, v) { const db = await open(); if (!db) return; try { db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (_) {} }
  };
})();
function gridPts(G) { const la = [], lo = []; for (let iy = 0; iy < G.ny; iy++) for (let ix = 0; ix < G.nx; ix++) { la.push(+(G.lat0 + iy * G.d).toFixed(3)); lo.push(+(G.lon0 + ix * G.d).toFixed(3)); } return { la, lo }; }
function toField(G, arr) {
  const n = G.nx * G.ny, F = { ...G, u: new Float32Array(n), v: new Float32Array(n), g: new Float32Array(n), p: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const c = (arr[i] && arr[i].current) || {}, s = num(c.wind_speed_10m), d = num(c.wind_direction_10m);
    F.u[i] = s != null && d != null ? -s * Math.sin(rad(d)) : NaN;
    F.v[i] = s != null && d != null ? -s * Math.cos(rad(d)) : NaN;
    F.g[i] = num(c.wind_gusts_10m) ?? NaN; F.p[i] = num(c.pressure_msl) ?? NaN;
  }
  return F;
}
function samp(F, lon, lat, key) {
  const x = (lon - F.lon0) / F.d, y = (lat - F.lat0) / F.d;
  if (x < 0 || y < 0 || x > F.nx - 1 || y > F.ny - 1) return NaN;
  const ix = Math.min(Math.floor(x), F.nx - 2), iy = Math.min(Math.floor(y), F.ny - 2), fx = x - ix, fy = y - iy, A = F[key], i = iy * F.nx + ix;
  return A[i] * (1 - fx) * (1 - fy) + A[i + 1] * fx * (1 - fy) + A[i + F.nx] * (1 - fx) * fy + A[i + F.nx + 1] * fx * fy;
}
function edgeW(F, lon, lat, m) {
  const e = Math.min(lon - F.lon0, F.lon0 + F.d * (F.nx - 1) - lon, lat - F.lat0, F.lat0 + F.d * (F.ny - 1) - lat);
  if (e <= 0) return 0; const x = clamp(e / m, 0, 1); return x * x * (3 - 2 * x);
}
function blendIn(v, F, lon, lat, key, m) {
  if (!F) return v; const w = edgeW(F, lon, lat, m); if (w <= 0) return v;
  const d = samp(F, lon, lat, key); if (isNaN(d)) return v; return isNaN(v) ? d : v * (1 - w) + d * w;
}
/* Model storms often sit away from the official centre (model track error, coarse grid). With "align" on,
   the model fields are shifted locally so their low lies under the official IMD position: full shift within
   350 km of the storm, fading to none at 1,000 km. A display aid, like the vortex relocation that forecast
   centres apply when they start their models; it does not change the model's intensity. */
let RELOC = null;
st.align = store.get('atmos_align', true);
function modelLowNear(lat, lon) {
  const F = (OV.dh === 0 && NF) || RF || WF; if (!F) return null;
  let b = -1;
  for (let i = 0; i < F.p.length; i++) { const la = F.lat0 + Math.floor(i / F.nx) * F.d, lo = F.lon0 + (i % F.nx) * F.d; if (!isNaN(F.p[i]) && hav(la, lo, lat, lon) < 650 && (b < 0 || F.p[i] < F.p[b])) b = i; }
  if (b < 0) return null;
  const x = b % F.nx, y = Math.floor(b / F.nx), P = (i, j) => (i < 0 || j < 0 || i >= F.nx || j >= F.ny) ? NaN : F.p[j * F.nx + i];
  const sub = (m, c, q) => { const d = m - 2 * c + q; return isNaN(d) || d <= 0 ? 0 : clamp((m - q) / (2 * d), -.5, .5); };   // parabolic refinement between grid points
  return { lat: F.lat0 + (y + sub(P(x, y - 1), P(x, y), P(x, y + 1))) * F.d, lon: F.lon0 + (x + sub(P(x - 1, y), P(x, y), P(x + 1, y))) * F.d, p: F.p[b] };
}
function updateReloc() {
  RELOC = null;
  if (!st.align || !st.storm_layers || CALM) return renderAlign();
  const t = selT() * 1000, o = OV.dh === 0 ? eye : (useTrack() ? trackAt(t) : dest(eye.lat, eye.lon, eye.hdg, eye.spd * (t - Date.now()) / 3600e3));
  const m = modelLowNear(o.lat, o.lon);
  if (m) { const km = hav(m.lat, m.lon, o.lat, o.lon); if (km > 20 && km < 650) RELOC = { olat: o.lat, olon: o.lon, dlat: o.lat - m.lat, dlon: o.lon - m.lon, km, brg: brg(o.lat, o.lon, m.lat, m.lon), p: m.p }; else if (km <= 20) RELOC = { olat: o.lat, olon: o.lon, dlat: 0, dlon: 0, km, brg: 0, p: m.p, none: true }; }
  renderAlign();
}
function relocQ(lon, lat) {
  if (!RELOC || RELOC.none) return [lon, lat];
  const dx = (lon - RELOC.olon) * 111.32 * Math.cos(lat * Math.PI / 180), dy = (lat - RELOC.olat) * 110.57, r = Math.sqrt(dx * dx + dy * dy);
  const w = r <= 350 ? 1 : r >= 1000 ? 0 : .5 + .5 * Math.cos(Math.PI * (r - 350) / 650);
  return w ? [lon - RELOC.dlon * w, lat - RELOC.dlat * w] : [lon, lat];
}
function renderAlign() {
  const el = $('alignNote'); if (!el) return;
  el.textContent = !st.align ? 'Off: particles and layers show the model storm where the model puts it.'
    : !RELOC ? 'Waiting for model data near the storm.'
    : RELOC.none ? 'Model low already lies on the official centre (within 20 km); nothing shifted.'
    : `Model low (${RELOC.p.toFixed(0)} hPa) was ${Math.round(RELOC.km)} km ${compass(RELOC.brg)} of the official centre; fields are shifted onto it.`;
}
function sampleRegional(lon, lat, key) {
  [lon, lat] = relocQ(lon, lat);
  let v = WF ? samp(WF, lon, lat, key) : NaN;
  v = blendIn(v, RF, lon, lat, key, 3);
  if (OV.dh === 0) v = blendIn(v, NF, lon, lat, key, 1.5);
  return v;
}
const regionG = () => WF || RF;
async function fetchGrid(base, vars, G, extra = '') {
  const g = gridPts(G), ll = `latitude=${g.la.join(',')}&longitude=${g.lo.join(',')}&hourly=${vars.join(',')}&timeformat=unixtime${extra}`;
  let j; try { j = await getJSON(`${base}?${ll}&forecast_hours=75&temporal_resolution=hourly_3`, 90000); } catch (e) { j = await getJSON(`${base}?${ll}&forecast_days=4`, 90000); }
  const arr = Array.isArray(j) ? j : [j], t0 = arr[0].hourly.time, step = t0.length > 1 && t0[1] - t0[0] < 3600 * 2 ? 3 : 1;
  const idx = []; for (let h = 0; h < t0.length; h += step) idx.push(h);   // keep 3-hourly steps either way
  const t = idx.map(h => t0[h]), nt = t.length, v = {};
  vars.forEach(k => { const A = new Float32Array(arr.length * nt); arr.forEach((r, i) => { const x = (r.hourly && r.hourly[k]) || []; idx.forEach((h, q) => { A[i * nt + q] = x[h] == null ? NaN : x[h]; }); }); v[k] = A; });
  return { at: Date.now(), G, t, v, acc: step === 1 ? 3 : 1 };   // hourly_3 precipitation is a 3-hour total
}
function unpackGrid(g) {   // server file: plain arrays with null for missing values
  const v = {}; Object.keys(g.v).forEach(k => { const a = g.v[k], A = new Float32Array(a.length); for (let i = 0; i < a.length; i++) A[i] = a[i] == null ? NaN : a[i]; v[k] = A; });
  return { at: g.at, G: g.G, t: g.t, v, acc: g.acc || 3, src: 'server' };
}
let SERVER_GRID = null;
async function loadGrid(key, base, vars, G, extra, maxAge, force) {
  if (!SERVER_GRID || Date.now() - SERVER_GRID.fetched > 10 * 60e3) { const j = await getData('grid.json', 9 * 3600e3); SERVER_GRID = j ? { ...j, fetched: Date.now() } : { grids: {}, fetched: Date.now() }; }
  const sg = SERVER_GRID.grids && SERVER_GRID.grids[key];
  if (sg && sg.v && vars.every(k => sg.v[k])) return unpackGrid(sg);
  if (!force) { const c = await idb.get(key); if (c && c.G && c.G.d === G.d && c.G.lon0 === G.lon0 && c.G.lat0 === G.lat0 && Date.now() - c.at < maxAge) return c; }
  const d = await fetchGrid(base, vars, G, extra); idb.set(key, d); return d;
}
async function loadForecastGrid(force) {
  if (loadForecastGrid.busy) return; loadForecastGrid.busy = true;
  if (!FG && !FW) { $('gridStatus').textContent = 'loading grid…'; $('wxStatus').textContent = 'loading…'; }
  // detail grid first (it covers the storm and the Maldives), then the wide one; the rate gate spaces them
  const d = await Promise.allSettled([loadGrid('fd', OM, FVARS, DET_G, '&wind_speed_unit=kn', 3 * 3600e3, force)]).then(r => r[0]);
  if (d.status === 'fulfilled') { FG = d.value; OV.t0 = hourNow(); setDh(OV.dh); if (!FW) { $('wxStatus').textContent = 'storm detail · wide area loading'; $('wxStatus').className = 'badge amb'; } }
  const w = await Promise.allSettled([loadGrid('fw', OM, FVARS, WIDE_G, '&wind_speed_unit=kn', 6 * 3600e3, force)]).then(r => r[0]);
  if (w.status === 'fulfilled') FW = w.value;
  loadForecastGrid.busy = false;
  if (!FG && !FW) {
    const why = String((d.reason && d.reason.message) || d.reason || 'unknown error');
    $('gridStatus').textContent = 'grid offline'; $('gridStatus').className = 'badge amb'; $('wxStatus').textContent = 'no data'; $('wxStatus').className = 'badge red';
    $('legMode').textContent = 'WIND FIELD UNAVAILABLE'; dataProblem(why); console.warn(w.reason, d.reason);
    clearTimeout(loadForecastGrid.retry); loadForecastGrid.retry = setTimeout(() => loadForecastGrid(), Math.max(70e3, OMQ.blockUntil - Date.now() + 5e3));
    return;
  }
  dataProblem('');
  const at = Math.min(...[FG, FW].filter(Boolean).map(x => x.at));
  $('gridStatus').textContent = `grid ${fmtMVT(at, false)}`; $('gridStatus').className = 'badge grn';
  $('wxStatus').textContent = `${FW ? 'wide + ' : ''}${FG ? 'storm detail' : ''} · +72 h${(FG || FW).src === 'server' ? ' · site data' : ''}`; $('wxStatus').className = 'badge grn';
  OV.t0 = hourNow(); setDh(OV.dh);
}
async function loadWaves(force) {
  if (loadWaves.busy) return; loadWaves.busy = true;
  const d = (await Promise.allSettled([loadGrid('wd', OMM, ['wave_height'], DET_G, '', 3 * 3600e3, force)]))[0];
  if (d.status === 'fulfilled') { WG = d.value; drawWx(); }
  const w = (await Promise.allSettled([loadGrid('ww', OMM, ['wave_height'], WIDE_G, '', 6 * 3600e3, force)]))[0];
  if (w.status === 'fulfilled') WW = w.value;
  if (!WW && !WG) { dataProblem('Wave grid: ' + String((d.reason && d.reason.message) || d.reason)); toast('Wave grid unavailable'); }
  loadWaves.busy = false; drawWx();
}
async function loadNested() {   // finer current-only grid around Kaani's core, for the "now" frame
  try {
    const NG = { lon0: Math.round(eye.lon * 2) / 2 - 3, lat0: Math.round(eye.lat * 2) / 2 - 3, d: .75, nx: 9, ny: 9 }, np = gridPts(NG);
    const nj = await getJSON(`${OM}?latitude=${np.la.join(',')}&longitude=${np.lo.join(',')}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl&wind_speed_unit=kn`, 30000);
    NF = toField(NG, Array.isArray(nj) ? nj : [nj]);
    if (OV.dh === 0) { eyeStats(); drawIsobars(); }
  } catch (e) { console.warn('nested grid', e); }
}
function tIndex(D, T) {
  const t = D.t, n = t.length; if (!n) return [0, 0, 0];
  if (T <= t[0]) return [0, 0, 0]; if (T >= t[n - 1]) return [n - 1, n - 1, 0];
  let i = 0; while (i < n - 2 && t[i + 1] <= T) i++;
  return [i, i + 1, (T - t[i]) / (t[i + 1] - t[i])];
}
function scalarAt(D, key, T) {
  const [a, b, f] = tIndex(D, T), nt = D.t.length, A = D.v[key], n = D.G.nx * D.G.ny, S = new Float32Array(n);
  if (!A) { S.fill(NaN); return S; }
  const div = key === 'precipitation' ? (D.acc || 1) : 1;   // show rain as a rate in mm/h
  for (let i = 0; i < n; i++) { const x = A[i * nt + a], y = A[i * nt + b]; S[i] = (isNaN(x) ? y : isNaN(y) ? x : x + (y - x) * f) / div; }
  return S;
}
function windAt(D, T) {
  const G = D.G, n = G.nx * G.ny, nt = D.t.length, [a, b, f] = tIndex(D, T), V = D.v;
  const F = { ...G, u: new Float32Array(n), v: new Float32Array(n), g: scalarAt(D, 'wind_gusts_10m', T), p: scalarAt(D, 'pressure_msl', T) };
  for (let i = 0; i < n; i++) {
    const uv = k => { const s = V.wind_speed_10m[i * nt + k], d = V.wind_direction_10m[i * nt + k]; return isNaN(s) || isNaN(d) ? [NaN, NaN] : [-s * Math.sin(rad(d)), -s * Math.cos(rad(d))]; };
    const A = uv(a), B = uv(b);
    F.u[i] = A[0] + (B[0] - A[0]) * f; F.v[i] = A[1] + (B[1] - A[1]) * f;
  }
  return F;
}
const maxDh = () => { const ends = [FG, FW].filter(Boolean).map(D => D.t[D.t.length - 1]); return ends.length ? clamp(Math.floor((Math.min(...ends) - OV.t0) / 3600), 0, 72) : 0; };
function setDh(dh) {
  if (!FG && !FW) return;
  OV.dh = clamp(Math.round(dh), 0, maxDh());
  const T = selT(); RF = FG ? windAt(FG, T) : null; WF = FW ? windAt(FW, T) : null;
  updateReloc(); eyeStats(); drawIsobars(); drawWx(); ghost();
  if (LOOP.src === 'fcst') fcstLabel();
  if (st.radar) safe(radarUpdate, 'radar');
}
function ghost() {
  if (!mapOK || (!FG && !FW)) return;
  if (!markers.ghost) { const el = document.createElement('div'); el.className = 'ghostmk'; markers.ghost = new maplibregl.Marker({ element: el }).setLngLat([0, 0]).addTo(map); }
  const el = markers.ghost.getElement(), dh = OV.dh, show = dh > 0 && st.storm_layers && !CALM;
  el.style.display = show ? '' : 'none'; if (!show) return;
  const t = selT() * 1000, p = useTrack() ? trackAt(t) : dest(eye.lat, eye.lon, eye.hdg, eye.spd * (t - Date.now()) / 3600e3);
  markers.ghost.setLngLat([p.lon, p.lat]); el.textContent = `+${dh}h`;
}
function eyeStats() {   // model pressure & wind near Kaani's live centre, for the Storm panel
  if (OV.dh !== 0) return; const F = NF || RF; if (!F) return;
  let b = -1;
  for (let i = 0; i < F.p.length; i++) { const la = F.lat0 + Math.floor(i / F.nx) * F.d, lo = F.lon0 + (i % F.nx) * F.d; if (!isNaN(F.p[i]) && hav(la, lo, eye.lat, eye.lon) < 500 && (b < 0 || F.p[i] < F.p[b])) b = i; }
  if (b < 0) return;
  const lat = F.lat0 + Math.floor(b / F.nx) * F.d, lon = F.lon0 + (b % F.nx) * F.d; let wmax = 0;
  for (let i = 0; i < F.p.length; i++) { const la = F.lat0 + Math.floor(i / F.nx) * F.d, lo = F.lon0 + (i % F.nx) * F.d; if (hav(la, lo, lat, lon) < 220) { const s = Math.hypot(F.u[i], F.v[i]); if (s > wmax) wmax = s; } }
  $('kEyeP').textContent = `${F.p[b].toFixed(1)} hPa`; $('kEyeW').textContent = `max wind ${Math.round(wmax)} kt within 220 km`;
}
function drawIsobars() {
  if (!mapOK || !map.getSource('iso')) return;
  const G = regionG();
  if (!st.iso || !G) { map.getSource('iso').setData(FC()); map.getSource('iso-lbl').setData(FC()); showLows([]); return; }
  const d = .35, lon0 = G.lon0, lat0 = G.lat0, nx = Math.floor((G.nx - 1) * G.d / d) + 1, ny = Math.floor((G.ny - 1) * G.d / d) + 1;
  const V = new Float32Array(nx * ny); let mn = Infinity, mx = -Infinity;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = sampleRegional(lon0 + i * d, lat0 + j * d, 'p'); V[j * nx + i] = v; }
  for (let pass = 0; pass < 2; pass++) {
    const C = V.slice();
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = C[(j + b) * nx + i + a]; if (!isNaN(v)) { s += v; n++; } } if (n) V[j * nx + i] = s / n; }
  }
  for (let k = 0; k < V.length; k++) if (!isNaN(V[k])) { mn = Math.min(mn, V[k]); mx = Math.max(mx, V[k]); }
  if (!isFinite(mn)) return;
  const step = st.isoStep, feats = [], lbls = [];
  for (let L = Math.ceil(mn / step) * step; L <= mx; L += step) {
    const segs = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = V[j * nx + i], b = V[j * nx + i + 1], c = V[(j + 1) * nx + i + 1], e = V[(j + 1) * nx + i];
      if (isNaN(a) || isNaN(b) || isNaN(c) || isNaN(e)) continue;
      if ((a > L) === (b > L) && (b > L) === (c > L) && (c > L) === (e > L)) continue;
      const x = lon0 + i * d, y = lat0 + j * d;
      const P = [[x, y, a], [x + d, y, b], [x + d, y + d, c], [x, y + d, e]], pts = [];
      for (let k = 0; k < 4; k++) { const [x1, y1, v1] = P[k], [x2, y2, v2] = P[(k + 1) % 4]; if ((v1 > L) !== (v2 > L)) { const f = (L - v1) / (v2 - v1); pts.push({ k, q: [x1 + (x2 - x1) * f, y1 + (y2 - y1) * f] }); } }
      if (pts.length === 2) segs.push([pts[0].q, pts[1].q]);
      else if (pts.length === 4) {
        const ctr = (a + b + c + e) / 4, byK = k => pts.find(p => p.k === k).q;
        if ((ctr > L) === (a > L)) segs.push([byK(0), byK(1)], [byK(2), byK(3)]); else segs.push([byK(3), byK(0)], [byK(1), byK(2)]);
      }
    }
    if (!segs.length) continue;
    feats.push({ type: 'Feature', properties: { p: L }, geometry: { type: 'MultiLineString', coordinates: segs } });
    const every = Math.max(1, Math.floor(segs.length / 4));
    for (let s = Math.floor(every / 2); s < segs.length; s += every) lbls.push({ type: 'Feature', properties: { p: L }, geometry: { type: 'Point', coordinates: segs[s][0] } });
  }
  map.getSource('iso').setData(FC(feats)); map.getSource('iso-lbl').setData(FC(lbls));
  // every closed low on the map, not just Kaani: local minima at least 2 hPa below their surroundings
  const R = Math.round(2 / d), RR = Math.round(4 / d), lows = [];
  for (let j = R; j < ny - R; j++) for (let i = R; i < nx - R; i++) {
    const v = V[j * nx + i]; if (isNaN(v)) continue; let isMin = true;
    for (let b = -R; b <= R && isMin; b++) for (let a = -R; a <= R; a++) { const q = V[(j + b) * nx + i + a]; if (q < v) { isMin = false; break; } }
    if (!isMin) continue;
    let s = 0, n = 0; for (let k = 0; k < 16; k++) { const ang = k / 16 * 2 * Math.PI, ii = Math.round(i + RR * Math.cos(ang)), jj = Math.round(j + RR * Math.sin(ang)); if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && !isNaN(V[jj * nx + ii])) { s += V[jj * nx + ii]; n++; } }
    if (n >= 8 && s / n - v >= 2) lows.push({ lon: lon0 + i * d, lat: lat0 + j * d, p: v });
  }
  lows.sort((a, b) => a.p - b.p);
  const keep = []; lows.forEach(l => { if (keep.length < 5 && !keep.some(k => hav(k.lat, k.lon, l.lat, l.lon) < 550)) keep.push(l); });
  showLows(keep);
}
function showLows(list) {
  if (!mapOK) return; markers.lows = markers.lows || [];
  list.forEach((l, i) => {
    if (!markers.lows[i]) { const el = document.createElement('div'); el.className = 'lowc'; markers.lows[i] = new maplibregl.Marker({ element: el, offset: [0, -30] }).setLngLat([0, 0]).addTo(map); }
    markers.lows[i].setLngLat([l.lon, l.lat]); markers.lows[i].getElement().innerHTML = `L<small>${l.p.toFixed(0)} hPa</small>`;
  });
  markers.lows.forEach((m, i) => m.getElement().style.display = i < list.length && !st.three ? '' : 'none');
}

/* =====================================================================
   7b. WEATHER COLOUR LAYERS (rendered here from the forecast grids — no tile keys)
   ===================================================================== */
const WX = {
  rain: { name: 'Rain', unit: 'mm/h', key: 'precipitation', ramp: [[0, [60, 140, 255, 0]], [.2, [60, 140, 255, 90]], [.5, [60, 150, 255, 170]], [1, [40, 110, 250, 200]], [2, [30, 190, 110, 215]], [5, [245, 215, 40, 225]], [10, [250, 130, 30, 235]], [20, [230, 40, 60, 240]], [40, [200, 60, 230, 245]]] },
  wind: { name: 'Wind 10 m', unit: 'kt', key: 'wind_speed_10m', ramp: [[0, [50, 80, 190, 150]], [5, [50, 130, 220, 165]], [10, [40, 180, 210, 175]], [15, [50, 200, 130, 185]], [20, [170, 215, 50, 195]], [28, [245, 170, 30, 205]], [34, [235, 80, 40, 215]], [48, [210, 40, 90, 225]], [64, [170, 60, 220, 235]]] },
  gust: { name: 'Gusts', unit: 'kt', key: 'wind_gusts_10m', ramp: null },
  temp: { name: 'Temperature 2 m', unit: '°C', key: 'temperature_2m', ramp: [[22, [70, 80, 210, 170]], [24, [50, 140, 220, 170]], [26, [40, 190, 180, 175]], [27, [70, 200, 110, 180]], [28, [190, 210, 60, 185]], [29, [245, 180, 40, 190]], [30, [245, 120, 40, 195]], [32, [220, 50, 50, 205]], [34, [180, 30, 90, 215]]] },
  cloud: { name: 'Cloud cover', unit: '%', key: 'cloud_cover', ramp: [[0, [255, 255, 255, 0]], [25, [235, 240, 250, 40]], [50, [235, 240, 250, 110]], [75, [240, 244, 252, 170]], [100, [250, 252, 255, 225]]] },
  rh: { name: 'Humidity', unit: '%', key: 'relative_humidity_2m', ramp: [[40, [190, 130, 60, 160]], [55, [210, 190, 90, 165]], [70, [120, 200, 120, 170]], [80, [60, 180, 170, 175]], [90, [50, 120, 220, 185]], [100, [70, 60, 200, 195]]] },
  pres: { name: 'Sea-level pressure', unit: 'hPa', key: 'pressure_msl', ramp: [[990, [150, 40, 200, 210]], [996, [220, 50, 110, 200]], [1000, [240, 110, 60, 190]], [1004, [240, 190, 60, 180]], [1008, [120, 200, 120, 165]], [1012, [60, 150, 220, 160]], [1016, [50, 80, 190, 160]]] },
  cape: { name: 'Storm energy (CAPE)', unit: 'J/kg', key: 'cape', ramp: [[0, [250, 230, 80, 0]], [250, [250, 230, 80, 0]], [500, [250, 230, 80, 120]], [1000, [250, 180, 40, 170]], [1500, [245, 120, 40, 200]], [2500, [230, 50, 60, 220]], [3500, [200, 40, 190, 235]]] },
  waves: { name: 'Significant wave height', unit: 'm', key: 'wave_height', marine: true, ramp: [[0, [40, 90, 200, 150]], [.5, [40, 140, 220, 160]], [1, [40, 180, 200, 170]], [1.5, [60, 200, 130, 180]], [2.5, [220, 210, 60, 195]], [3.5, [245, 140, 40, 205]], [5, [225, 50, 60, 220]], [7, [180, 50, 200, 235]]] }
};
WX.gust.ramp = WX.wind.ramp;
WX.dbz = { name: 'Simulated reflectivity', unit: 'dBZ', key: 'precipitation', conv: v => !(v > .04) ? NaN : 10 * Math.log10(200 * Math.pow(v, 1.6)),
  ramp: [[5, [4, 233, 231, 0]], [10, [1, 159, 244, 150]], [15, [3, 0, 244, 175]], [20, [2, 253, 2, 195]], [25, [1, 197, 1, 205]], [30, [0, 142, 0, 215]], [35, [253, 248, 2, 225]], [40, [229, 188, 0, 230]], [45, [253, 149, 0, 235]], [50, [253, 0, 0, 240]], [55, [212, 0, 0, 242]], [60, [188, 0, 0, 245]], [65, [248, 0, 253, 248]], [70, [152, 84, 198, 250]]] };
function rampColor(R, v) {
  if (v <= R[0][0]) return R[0][1]; const L = R[R.length - 1]; if (v >= L[0]) return L[1];
  for (let i = 1; i < R.length; i++) if (v <= R[i][0]) { const [a, ca] = R[i - 1], [b, cb] = R[i], f = (v - a) / (b - a); return [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f, ca[3] + (cb[3] - ca[3]) * f]; }
  return L[1];
}
const cr = (p0, p1, p2, p3, t) => p1 + .5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
function sampCubic(S, G, lon, lat) {
  const x = (lon - G.lon0) / G.d, y = (lat - G.lat0) / G.d;
  if (x < 0 || y < 0 || x > G.nx - 1 || y > G.ny - 1) return NaN;
  const ix = Math.min(Math.floor(x), G.nx - 2), iy = Math.min(Math.floor(y), G.ny - 2), fx = x - ix, fy = y - iy;
  const at = (i, j) => S[clamp(j, 0, G.ny - 1) * G.nx + clamp(i, 0, G.nx - 1)];
  const r0 = cr(at(ix - 1, iy - 1), at(ix, iy - 1), at(ix + 1, iy - 1), at(ix + 2, iy - 1), fx), r1 = cr(at(ix - 1, iy), at(ix, iy), at(ix + 1, iy), at(ix + 2, iy), fx);
  const r2 = cr(at(ix - 1, iy + 1), at(ix, iy + 1), at(ix + 1, iy + 1), at(ix + 2, iy + 1), fx), r3 = cr(at(ix - 1, iy + 2), at(ix, iy + 2), at(ix + 1, iy + 2), at(ix + 2, iy + 2), fx);
  const v = cr(r0, r1, r2, r3, fy);
  if (!isNaN(v)) return v;
  let sw = 0, sv = 0; [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]].forEach(([a, b, w]) => { const q = at(ix + a, iy + b); if (!isNaN(q)) { sw += w; sv += q * w; } });
  return sw > .35 ? sv / sw : NaN;
}
const WXC = { cv: document.createElement('canvas'), geo: null };
const BLANK = (() => { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL(); })();
function drawWx() {
  renderLegend();
  if (!mapOK || !map.getSource('wx')) return;
  const L = WX[OV.layer], Dd = L && (L.marine ? WG : FG), Dw = L && (L.marine ? WW : FW);
  if (!L || (!Dd && !Dw)) { map.setLayoutProperty('wx', 'visibility', 'none'); if (L && L.marine && (FG || FW)) loadWaves(); return; }
  const T = selT(), Sd = Dd ? scalarAt(Dd, L.key, T) : null, Sw = Dw ? scalarAt(Dw, L.key, T) : null, B = (Dw || Dd).G;
  const lonW = B.lon0, lonE = B.lon0 + B.d * (B.nx - 1), latS = B.lat0, latN = B.lat0 + B.d * (B.ny - 1);
  const W = isMobile() ? 420 : 600, key = [lonW, lonE, latS, latN, W].join();
  if (!WXC.geo || WXC.geo.key !== key) {   // pixel → lon/lat lookup, cached (Web Mercator rows)
    const my = la => Math.log(Math.tan(Math.PI / 4 + rad(la) / 2)), yN = my(latN), yS = my(latS), H = Math.round(W * (yN - yS) / rad(lonE - lonW));
    const lons = new Float32Array(W), lats = new Float32Array(H);
    for (let x = 0; x < W; x++) lons[x] = lonW + (x + .5) / W * (lonE - lonW);
    for (let y = 0; y < H; y++) lats[y] = deg(Math.atan(Math.sinh(yN - (y + .5) / H * (yN - yS))));
    WXC.geo = { key, W, H, lons, lats }; WXC.cv.width = W; WXC.cv.height = H;
  }
  const { H, lons, lats } = WXC.geo, ctx = WXC.cv.getContext('2d'), img = ctx.createImageData(W, H), D = img.data;
  for (let py = 0; py < H; py++) {
    const lat = lats[py];
    for (let px = 0; px < W; px++) {
      const lon = lons[px], o = (py * W + px) * 4;
      const [qx, qy] = relocQ(lon, lat);
      let v = Sw ? sampCubic(Sw, Dw.G, qx, qy) : NaN;
      if (Sd) { const w = edgeW(Dd.G, qx, qy, 3); if (w > 0) { const q = sampCubic(Sd, Dd.G, qx, qy); if (!isNaN(q)) v = isNaN(v) ? q : v * (1 - w) + q * w; } }
      if (L.conv && !isNaN(v)) v = L.conv(v);
      if (isNaN(v)) { D[o + 3] = 0; continue; }
      const edge = clamp(Math.min(lon - lonW, lonE - lon, lat - latS, latN - lat) / 2.5, 0, 1);
      const c = rampColor(L.ramp, v); D[o] = c[0]; D[o + 1] = c[1]; D[o + 2] = c[2]; D[o + 3] = c[3] * edge;
    }
  }
  ctx.putImageData(img, 0, 0);
  map.getSource('wx').updateImage({ url: WXC.cv.toDataURL('image/png'), coordinates: [[lonW, latN], [lonE, latN], [lonE, latS], [lonW, latS]] });
  map.setLayoutProperty('wx', 'visibility', 'visible'); map.setPaintProperty('wx', 'raster-opacity', OV.op);
}
function renderLegend() {
  const L = WX[OV.layer], el = $('wxLeg');
  if (!L) { el.classList.add('hide'); el.innerHTML = ''; return; }
  el.classList.remove('hide');
  const Dx = L.marine ? (WG || WW) : (FG || FW);
  if (!Dx) {
    el.innerHTML = `<div>${esc(L.name.toUpperCase())} · ${esc(L.unit)}</div><div style="margin-top:5px;font:600 10.5px var(--mono);color:${DATA_ERR ? '#fda4af' : '#fcd34d'}">${DATA_ERR ? 'NO DATA · ' + esc(DATA_ERR) : 'LOADING DATA…'}</div>${DATA_ERR && !sameOrigin() ? '<div class="mut" style="font-size:10px;margin-top:3px">Open the published site (https) — previews and local files can block live data.</div>' : ''}`;
    return;
  }
  const R = L.ramp, n = R.length - 1, fmt = v => v >= 1000 ? (v / 1000) + 'k' : String(v).replace(/^0\./, '.');
  const stops = R.map(([, c], i) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(.5, c[3] / 255).toFixed(2)}) ${(i / n * 100).toFixed(0)}%`).join(',');
  el.innerHTML = `<div>${esc(L.name.toUpperCase())} · ${esc(L.unit)}${OV.dh ? ` · <span style="color:#7dd3fc">+${OV.dh} h</span>` : ' · now'}</div><div class="lbar" style="background:linear-gradient(90deg,${stops})"></div><div class="llab">${R.map(([v], i) => `<span>${fmt(v)}${i === n ? '+' : ''}</span>`).join('')}</div>`;
}
function setWx(k) {
  OV.layer = WX[k] ? k : 'none'; store.set('atmos_wx', OV.layer);
  document.querySelectorAll('[data-wx]').forEach(b => b.classList.toggle('on', b.dataset.wx === OV.layer));
  const btn = document.querySelector(`#railList [data-wx="${OV.layer}"]`);
  if (btn) { $('railName').textContent = btn.textContent.trim(); $('railDot').style.background = btn.querySelector('i').style.background; if ($('fabRailDot')) $('fabRailDot').style.background = btn.querySelector('i').style.background; }
  drawWx();
}

/* =====================================================================
   7c. ACTIVE CYCLONES — official positions, tracks and cones from GDACS
   ===================================================================== */
const ALERT_C = { green: '#22c55e', orange: '#f97316', red: '#ef4444' };
let CYC = [];
async function getJSONany(url) {
  try { return await getJSON(url, 20000); }
  catch (e) {
    const enc = encodeURIComponent(url), own = store.get('atmos_proxy', ''), list = [];
    if (own) list.push(own.includes('{url}') ? own.replace('{url}', enc) : own + enc);
    list.push(`https://api.allorigins.win/raw?url=${enc}`, `https://api.codetabs.com/v1/proxy/?quest=${enc}`);
    for (const p of list) { try { return JSON.parse(await fetchText(p)); } catch (_) {} }
    throw e;
  }
}
async function loadCyclones() {
  try {
    const sv = await getData('gdacs.json', 3 * 3600e3);
    const j = sv && sv.list ? sv.list : await getJSONany('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC'), now = Date.now();
    loadCyclones.geo = sv && sv.geo ? sv.geo : null;
    loadCyclones.at = Date.now();
    CYC = (j.features || []).filter(f => {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates; if (!c) return false;
      const cur = p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 12 * 3600e3;
      return cur && c[0] > 15 && c[0] < 145 && c[1] > -45 && c[1] < 35;
    }).map(f => {
      const p = f.properties, sd = p.severitydata || {};
      return { name: String(p.eventname || p.name || 'Cyclone').replace(/-\d+$/, ''), alert: String(p.alertlevel || '').toLowerCase(), lon: +f.geometry.coordinates[0], lat: +f.geometry.coordinates[1],
        wind: num(+sd.severity), unit: sd.severityunit || 'km/h', wtxt: sd.severitytext || '', geo: (p.url && p.url.geometry) || null, report: okUrl((p.url && p.url.report) || 'https://www.gdacs.org/'), to: p.todate || '' };
    });
    const kk = CYC.find(c => /kaani/i.test(c.name));
    if (kk) pushAuto({ t: Date.parse(kk.to) || Date.now(), type: 'gdacs', title: `GDACS: ${kk.name}${kk.wind == null ? '' : ' · ' + Math.round(kk.wind) + ' ' + kk.unit} · ${kk.alert || '?'} alert`, detail: `${llTxt(kk)} · ${Math.round(hav(kk.lat, kk.lon, MALE.lat, MALE.lon))} km from Malé` }, `gdacs:${kk.lat}:${kk.lon}:${kk.wind}:${kk.alert}`);
    const geos = await Promise.allSettled(CYC.map(c => loadCyclones.geo && loadCyclones.geo[c.geo] ? Promise.resolve(loadCyclones.geo[c.geo]) : c.geo ? getJSONany(c.geo) : Promise.reject(new Error('no geometry'))));
    const feats = [];
    geos.forEach((g, i) => {
      if (g.status !== 'fulfilled' || !g.value || !Array.isArray(g.value.features)) return;
      g.value.features.forEach(f => {
        if (!f || !f.geometry) return; const s = JSON.stringify(f.properties || {});
        const k = /cone/i.test(s) ? 'cone' : /red/i.test(s) ? 'red' : /orange/i.test(s) ? 'orange' : /green/i.test(s) ? 'green' : 'other';
        feats.push({ type: 'Feature', geometry: f.geometry, properties: { k, c: k === 'cone' ? '#cbd5e1' : ALERT_C[k] || ALERT_C[CYC[i].alert] || '#94a3b8' } });
      });
    });
    if (mapOK && map.getSource('tcg')) map.getSource('tcg').setData(FC(feats));
    drawCyclones();
  } catch (e) { CYC = []; $('cycList').innerHTML = '<div class="note">GDACS did not respond. Open gdacs.org for the latest cyclone list.</div>'; console.warn('gdacs', e); }
}
function drawCyclones() {
  $('cycList').innerHTML = CYC.length ? CYC.map((c, i) => `<button class="st" data-cyc="${i}"><span><b>${esc(c.name)}</b><small>${Math.abs(c.lat).toFixed(1)}°${c.lat < 0 ? 'S' : 'N'} ${c.lon.toFixed(1)}°E · ${Math.round(hav(c.lat, c.lon, MALE.lat, MALE.lon))} km from Malé</small></span><span class="w" style="color:${ALERT_C[c.alert] || '#cbd5e1'}">${c.wind == null ? '--' : Math.round(c.wind)}<br><small>${esc(c.unit)}</small></span><span class="badge" style="border-color:${ALERT_C[c.alert] || 'var(--line)'}">${esc(c.alert || '?').toUpperCase()}</span></button>`).join('')
    : '<div class="note">No active tropical cyclones listed by GDACS in this region.</div>';
  if (!mapOK) return;
  markers.cyc = markers.cyc || [];
  CYC.forEach((c, i) => {
    if (!markers.cyc[i]) {
      const el = document.createElement('div'); el.className = 'cyc';
      el.addEventListener('click', ev => { ev.stopPropagation(); const k = +el.dataset.i, x = CYC[k]; if (!x) return; new maplibregl.Popup({ offset: 16 }).setLngLat([x.lon, x.lat]).setHTML(`<div class="mono" style="font-size:10px;font-weight:700;color:${ALERT_C[x.alert] || '#cbd5e1'}">GDACS ${esc(x.alert).toUpperCase()} ALERT</div><div style="font-weight:800;margin-top:2px">${esc(x.name)}</div><div class="mut" style="font-size:11px;margin-top:4px">${esc(x.wtxt)}</div><div class="mono" style="font-size:10px;color:#7dd3fc;margin-top:4px">${Math.round(hav(x.lat, x.lon, MALE.lat, MALE.lon))} km from Malé</div><a href="${esc(x.report)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:6px;color:#7dd3fc;font-size:11px">GDACS report ↗</a>`).addTo(map); });
      markers.cyc[i] = new maplibregl.Marker({ element: el }).setLngLat([0, 0]).addTo(map);
    }
    const el = markers.cyc[i].getElement(), col = ALERT_C[c.alert] || '#cbd5e1'; el.dataset.i = i;
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="${col}" stroke-width="2.6" stroke-linecap="round"><path d="M12 12c-2.5 0-4.5-2-4.5-4.5S9.5 3 12 3c4.5 0 8 3.5 8 8"/><path d="M12 12c2.5 0 4.5 2 4.5 4.5S14.5 21 12 21c-4.5 0-8-3.5-8-8"/><circle cx="12" cy="12" r="2" fill="#fff"/></svg><span class="cl" style="border-color:${col}">${esc(c.name)}${c.wind == null ? '' : ' · ' + Math.round(c.wind) + ' ' + esc(c.unit)}</span>`;
    markers.cyc[i].setLngLat([c.lon, c.lat]); el.style.display = st.cyc ? '' : 'none';
  });
  markers.cyc.forEach((m, i) => { if (i >= CYC.length) m.getElement().style.display = 'none'; });
  map.setLayoutProperty('tcg-fill', 'visibility', st.cyc ? 'visible' : 'none'); map.setLayoutProperty('tcg-line', 'visibility', st.cyc ? 'visible' : 'none'); map.setLayoutProperty('tcg-pt', 'visibility', st.cyc ? 'visible' : 'none');
}

/* =====================================================================
   8. WIND PARTICLES — geo-anchored, 2D and elevated-3D
   ===================================================================== */
const P = { on: true, mode: 'wind', parts: [], moving: false, which: null, ctx: null, cv: null };
function resizeWind() { const dpr = Math.min(devicePixelRatio || 1, 2); P.cv.width = innerWidth * dpr; P.cv.height = innerHeight * dpr; P.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); P.parts.length = 0; }
function activeField() { if (st.three && LF && map.getZoom() >= 11.5) return 'local'; return regionG() ? 'regional' : null; }
function sampleWind(lon, lat, which) {
  if (which === 'local') { const u = samp(LF, lon, lat, 'u'); return isNaN(u) ? null : { u, v: samp(LF, lon, lat, 'v'), g: samp(LF, lon, lat, 'g') }; }
  const u = sampleRegional(lon, lat, 'u'); if (isNaN(u)) return null;
  return { u, v: sampleRegional(lon, lat, 'v'), g: sampleRegional(lon, lat, 'g') };
}
function spawn(p, which) {
  const F = which === 'local' ? LF : regionG(), b = map.getBounds();
  const w = Math.max(b.getWest(), F.lon0), e = Math.min(b.getEast(), F.lon0 + F.d * (F.nx - 1)), s = Math.max(b.getSouth(), F.lat0), n = Math.min(b.getNorth(), F.lat0 + F.d * (F.ny - 1));
  if (e <= w || n <= s) { p.dead = true; return; }
  p.lon = w + Math.random() * (e - w); p.lat = s + Math.random() * (n - s); p.age = 0; p.max = 40 + Math.random() * 70; p.sx = null; p.dead = false;
  p.alt = which === 'local' && $('t3Rib').checked ? 25 + Math.random() * 110 : 0;
}
function frame(ts) {
  requestAnimationFrame(frame);
  safe(() => fxDraw(ts || performance.now()), 'fx');
  const ctx = P.ctx, W = innerWidth, H = innerHeight;
  const which = mapOK && P.on && !document.hidden ? activeField() : null;
  if (!which) { if (P.which) { ctx.clearRect(0, 0, W, H); P.which = null; } return; }
  if (which !== P.which) { P.which = which; P.parts.length = 0; ctx.clearRect(0, 0, W, H); }
  const target = Math.round(clamp(W * H / (which === 'local' ? 650 : 520), 250, isMobile() ? 900 : 2200));
  while (P.parts.length < target) { const p = {}; spawn(p, which); P.parts.push(p); }
  if (P.parts.length > target) P.parts.length = target;
  if (P.moving) ctx.clearRect(0, 0, W, H);
  else { ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = 'rgba(0,0,0,0.92)'; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
  const z = map.getZoom(), stepBase = 0.11 * 360 / (512 * 2 ** z) * (which === 'local' ? .7 : 1);
  const sinP = Math.sin(rad(map.getPitch())), ppm = 512 * 2 ** z / (40075016.686 * Math.cos(rad(map.getCenter().lat)));
  const proj = p => { const q = map.project([p.lon, p.lat]); return [q.x, q.y - (p.alt ? p.alt * ppm * sinP : 0)]; };
  const B = [[], [], [], [], []];
  for (const p of P.parts) {
    if (p.dead) { spawn(p, which); if (p.dead) continue; }
    const s = sampleWind(p.lon, p.lat, which);
    if (!s || p.age++ > p.max) { spawn(p, which); continue; }
    const sp = Math.hypot(s.u, s.v); if (sp < .05) { p.age += 4; continue; }
    const val = P.mode === 'gust' && !isNaN(s.g) ? s.g : sp;
    const a = (p.sx == null || P.moving) ? proj(p) : [p.sx, p.sy];
    const k = stepBase * Math.max(val, 2);
    p.lon += (s.u / sp) * k / Math.cos(rad(p.lat)); p.lat += (s.v / sp) * k;
    const q = proj(p); p.sx = q[0]; p.sy = q[1];
    if (q[0] < -60 || q[0] > W + 60 || q[1] < -60 || q[1] > H + 60) { spawn(p, which); continue; }
    if (Math.abs(q[0] - a[0]) < 50 && Math.abs(q[1] - a[1]) < 50) B[speedBucket(val)].push(a[0], a[1], q[0], q[1]);
  }
  ctx.lineWidth = which === 'local' ? 1.9 : 1.3; ctx.lineCap = 'round';
  B.forEach((arr, i) => { if (!arr.length) return; ctx.strokeStyle = SPEED_C[i]; ctx.beginPath(); for (let j = 0; j < arr.length; j += 4) { ctx.moveTo(arr[j], arr[j + 1]); ctx.lineTo(arr[j + 2], arr[j + 3]); } ctx.stroke(); });
}
function setParticleMode(m) {
  P.mode = m; document.querySelectorAll('#pmSeg button').forEach(b => b.classList.toggle('on', b.dataset.pm === m));
  $('legMode').textContent = m === 'gust' ? 'WIND GUSTS · KT (direction from 10 m wind)' : 'WIND 10 m · KT';
  P.parts.length = 0;
}
