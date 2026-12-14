/* ATMOS // MV — Greater Malé, charts, atoll forecast, rain detector, watchlist.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   9. GREATER MALÉ — stations, columns, arrows, Beaufort, gust timeline
   ===================================================================== */
function addGMLayers() {
  ['gm-col', 'gm-arr'].forEach(id => map.addSource(id, { type: 'geojson', data: FC() }));
  map.addLayer({ id: 'gm-gust', type: 'fill-extrusion', source: 'gm-col', filter: ['==', ['get', 'k'], 'g'], layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': .28 } });
  map.addLayer({ id: 'gm-wind', type: 'fill-extrusion', source: 'gm-col', filter: ['==', ['get', 'k'], 'w'], layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': .9 } });
  map.addLayer({ id: 'gm-arrow', type: 'fill-extrusion', source: 'gm-arr', layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-opacity': .92 } });
}
st.bld = store.get('atmos_bld', true); st.bScale = 1; st.cyc = store.get('atmos_cyc', true);
function bldPaint() {
  const hgt = ['coalesce', ['get', 'render_height'], 0], light = st.basemap !== 'dark';
  return {
    'fill-extrusion-color': light ? ['interpolate', ['linear'], hgt, 0, '#cbd5e1', 30, '#e2e8f0', 80, '#f8fafc'] : ['interpolate', ['linear'], hgt, 0, '#2b3648', 30, '#3b4a61', 80, '#64748b'],
    'fill-extrusion-height': ['*', ['max', hgt, 9], st.bScale],
    'fill-extrusion-base': ['*', ['coalesce', ['get', 'render_min_height'], 0], st.bScale],
    'fill-extrusion-opacity': light ? .92 : .88
  };
}
function ensureBuildings() {
  if (!mapOK || map.getLayer('bld3d')) return;
  map.addLayer({ id: 'bld3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13.5, layout: { visibility: st.bld ? 'visible' : 'none' }, paint: bldPaint() }, 'gm-gust');
  // Greater Malé in 3D (js/city3d.js): the same model as the TV, with real outlines, heights and the big mosques.
  // Over Malé, Villimalé, Hulhulé and Hulhumalé it takes the place of the plain grey buildings.
  if (window.City3D && CSET('city3d.enabled', true) !== false && !map.getLayer('city3d')) {
    map.addLayer(City3D.mapLayer({ id: 'city3d', minzoom: 13, roofs: () => CSET('sources.esri_imagery', ''), heightScale: () => st.bScale, night: () => st.basemap === 'dark' ? .55 : 0 }), 'gm-gust');
    map.on('moveend', cityVis); cityVis();
  }
}
// over Greater Malé the city model shows and the plain buildings hide; elsewhere the plain buildings show as before
function cityVis() {
  if (!mapOK || !map.getLayer('bld3d')) return;
  const c = map.getCenter(), here = !!(window.City3D && map.getLayer('city3d') && City3D.covers(c.lng, c.lat, .03) && map.getZoom() >= 12.5), want = st.bld && !here ? 'visible' : 'none';
  if (here) City3D.load();
  if (map.getLayoutProperty('bld3d', 'visibility') !== want) map.setLayoutProperty('bld3d', 'visibility', want);
  if (map.getLayer('city3d')) { const cv = st.bld ? 'visible' : 'none'; if (map.getLayoutProperty('city3d', 'visibility') !== cv) map.setLayoutProperty('city3d', 'visibility', cv); }
}
function applyBuildings() {
  ['lyBld', 't3Bld'].forEach(id => $(id).checked = st.bld);
  if (!mapOK || !map.getLayer('bld3d')) return;
  map.setLayoutProperty('bld3d', 'visibility', st.bld ? 'visible' : 'none');
  Object.entries(bldPaint()).forEach(([k, v]) => map.setPaintProperty('bld3d', k, v));
  cityVis(); if (map.getLayer('city3d')) map.triggerRepaint();
}
function arrowPoly(lat, lon, toward, base, top, c) {
  const L = 230, w = 34, hl = 95, hw = 82, A = [[-L / 2, -w], [L / 2 - hl, -w], [L / 2 - hl, -hw], [L / 2, 0], [L / 2 - hl, hw], [L / 2 - hl, w], [-L / 2, w], [-L / 2, -w]];
  const s = Math.sin(rad(toward)), co = Math.cos(rad(toward)), k = Math.cos(rad(lat));
  const ring = A.map(([x, y]) => { const east = x * s + y * co, north = x * co - y * s; return [lon + east / (111320 * k), lat + north / 110570]; });
  return { type: 'Feature', properties: { base, top, c }, geometry: { type: 'Polygon', coordinates: [ring] } };
}
function buildLocalField() {
  const ok = (MD.gm || []).filter(s => s.w != null && s.d != null); if (!ok.length) { LF = null; return; }
  const G = { lon0: 73.40, lat0: 4.12, d: .005, nx: 45, ny: 33 }, n = G.nx * G.ny;
  LF = { ...G, u: new Float32Array(n), v: new Float32Array(n), g: new Float32Array(n) };
  for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) {
    const lon = G.lon0 + i * G.d, lat = G.lat0 + j * G.d; let sw = 0, su = 0, sv = 0, sg = 0;
    ok.forEach(s => { const wgt = 1 / Math.max(.05, hav(lat, lon, s.lat, s.lon)) ** 2; sw += wgt; su += wgt * -s.w * Math.sin(rad(s.d)); sv += wgt * -s.w * Math.cos(rad(s.d)); sg += wgt * (s.g ?? s.w); });
    const k = j * G.nx + i; LF.u[k] = su / sw; LF.v[k] = sv / sw; LF.g[k] = sg / sw;
  }
}
function drawGM() {
  const list = MD.gm;
  if (!list) return;
  const scale = +$('t3Scale').value;
  $('gmList').innerHTML = list.map((s, i) => {
    const bf = beaufort(s.w ?? 0);
    return `<button class="st" data-i="${i}"><span><b>${esc(s.name)}</b><small>${s.d == null ? '--' : compass(s.d) + ' ' + Math.round(s.d) + '°'} · Bft ${bf.n}</small></span><span class="w" style="color:${bf.color}">${s.w == null ? '--' : Math.round(s.w)} kt<br><small>g ${s.g == null ? '--' : Math.round(s.g)}</small></span><span class="arr"><svg viewBox="0 0 24 24" style="transform:rotate(${(s.d ?? 0) + 180}deg)" fill="none" stroke="${bf.color}" stroke-width="2.6" stroke-linecap="round"><path d="M12 20V4M5 11l7-7 7 7"/></svg></span></button>`;
  }).join('');
  const m = list[0], bf = beaufort(m.w ?? 0), gk = m.g ?? 0;
  const adv = gk >= RULES[1].val ? 'Gusts above your warning limit' : gk >= RULES[0].val ? 'Gusts above your advisory limit' : 'Below gust limits';
  $('beau').style.background = `linear-gradient(135deg, ${bf.color}33, rgba(255,255,255,.03))`; $('beau').style.borderColor = bf.color + '88';
  $('beau').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:10px"><div><div class="mut" style="font-size:10px;font-weight:800;letter-spacing:.06em">BEAUFORT · MALÉ CITY</div><div class="n" style="color:${bf.color}">${bf.n}</div><div class="x">${bf.name}</div></div><div style="text-align:right"><div class="kv">${Math.round(m.w ?? 0)} kt</div><div class="ks">gust ${Math.round(gk)} kt · from ${m.d == null ? '--' : compass(m.d)}</div><div class="ks">${Math.round((m.w ?? 0) / KMH2KT)} km/h</div></div></div><div class="note" style="color:${gk >= RULES[0].val ? '#fde68a' : 'var(--mut)'}">${adv} (${RULES[0].val} / ${RULES[1].val} kt).</div>`;
  $('beauFloat').innerHTML = `<span style="color:${bf.color}">BFT ${bf.n} · ${esc(bf.name.toUpperCase())}</span> · ${Math.round(m.w ?? 0)} kt g ${Math.round(gk)} · ${m.d == null ? '' : compass(m.d)}`;
  $('beauFloat').style.borderColor = bf.color + '99';
  buildLocalField();
  if (!mapOK || !map.getSource('gm-col')) return;
  const cols = [], arrs = [];
  list.forEach(s => {
    if (s.w == null) return;
    const c = beaufort(s.w).color, hw = Math.max(8, s.w * scale), hg = Math.max(hw, (s.g ?? s.w) * scale);
    cols.push({ type: 'Feature', properties: { k: 'g', h: hg, c }, geometry: { type: 'Polygon', coordinates: [circle(s.lon, s.lat, .075, 24)] } });
    cols.push({ type: 'Feature', properties: { k: 'w', h: hw, c }, geometry: { type: 'Polygon', coordinates: [circle(s.lon, s.lat, .042, 24)] } });
    if (s.d != null) arrs.push(arrowPoly(s.lat, s.lon, (s.d + 180) % 360, hg + 25, hg + 47, c));
  });
  map.getSource('gm-col').setData(FC(cols)); map.getSource('gm-arr').setData(FC(arrs));
  list.forEach(s => {
    let mk = markers.gm[s.id];
    if (!mk) { const el = document.createElement('div'); el.className = 'wpill'; el.addEventListener('click', ev => { ev.stopPropagation(); map.flyTo({ center: [s.lon, s.lat], zoom: 15.4, pitch: 64, duration: 1100 }); }); mk = markers.gm[s.id] = new maplibregl.Marker({ element: el, anchor: 'left', offset: [14, 0] }).setLngLat([s.lon, s.lat]).addTo(map); }
    mk.getElement().innerHTML = `${esc(s.name)}<br><b style="color:${beaufort(s.w ?? 0).color}">${s.w == null ? '--' : Math.round(s.w)}</b> kt · g ${s.g == null ? '--' : Math.round(s.g)}`;
    mk.getElement().style.display = st.three ? '' : 'none';
  });
  apply3DVis();
}
function apply3DVis() {
  if (!mapOK) return;
  const v = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  v('gm-gust', st.three && $('t3Col').checked); v('gm-wind', st.three && $('t3Col').checked);
  v('gm-arrow', st.three && $('t3Arr').checked);
  Object.values(markers.gm).forEach(m => m.getElement().style.display = st.three ? '' : 'none');
}
async function loadMale() {
  const ll = `latitude=${MALE.lat}&longitude=${MALE.lon}`;
  const res = await Promise.allSettled([
    getJSON(`${OM}?${ll}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,precipitation,weather_code&hourly=wind_gusts_10m,pressure_msl,precipitation&forecast_days=3&wind_speed_unit=kn&timeformat=unixtime`),
    omModels(`${ll}&hourly=wind_gusts_10m&forecast_days=3&wind_speed_unit=kn&timeformat=unixtime`, M3),
    getJSON(`${OMM}?latitude=${MARINE_PT.lat}&longitude=${MARINE_PT.lon}&current=wave_height,swell_wave_height,swell_wave_period,wave_direction&hourly=wave_height&forecast_days=3&timeformat=unixtime`),
    getJSON(`${OM}?latitude=${GM.map(s => s.lat).join(',')}&longitude=${GM.map(s => s.lon).join(',')}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn`)
  ]);
  const [a, b, c, d] = res.map(r => r.status === 'fulfilled' ? r.value : null);
  if (a) { MD.cur = a.current; MD.hourly = a.hourly; }
  if (b) MD.multi = b.hourly;
  if (c) MD.marine = c;
  if (d) { const arr = Array.isArray(d) ? d : [d]; MD.gm = GM.map((s, i) => { const k = (arr[i] && arr[i].current) || {}; return { ...s, w: num(k.wind_speed_10m), g: num(k.wind_gusts_10m), d: num(k.wind_direction_10m) }; }); }
  else if (a && !MD.gm) MD.gm = GM.map(s => ({ ...s, w: num(a.current.wind_speed_10m), g: num(a.current.wind_gusts_10m), d: num(a.current.wind_direction_10m) }));
  $('gmUpd').textContent = a || d ? `live ${fmtMVT(Date.now(), false)}` : 'offline'; $('gmUpd').className = 'badge ' + (a || d ? 'grn' : 'amb');
  if (MD.cur) {
    const c = MD.cur, w = num(c.wind_speed_10m), g = num(c.wind_gusts_10m), pr = num(c.pressure_msl), d = num(c.wind_direction_10m);
    $('kMaleW').textContent = `${w == null ? '--' : Math.round(w)} kt ${d == null ? '' : compass(d)}`;
    $('kMaleP').textContent = `gust ${g == null ? '--' : Math.round(g)} kt · ${pr == null ? '--' : pr.toFixed(1)} hPa`;
  }
  drawGM(); drawGMChart(); evalWatch();
}
function drawGMChart() {
  const h = MD.multi; if (!h) return;
  const t = h.time, now = Date.now() / 1000, i0 = Math.max(0, t.findIndex(x => x >= now - 3600)), sl = a => (a || []).slice(i0, i0 + 49);
  const series = M3().map((id, i) => ({ ...MODEL_META[i], vals: sl(h[`wind_gusts_10m_${id}`]) }));
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (all.length) { const pk = Math.max(...all); $('gmPeak').textContent = `peak ${Math.round(pk)} kt`; $('gmPeak').className = 'badge ' + (pk >= RULES[1].val ? 'red' : pk >= RULES[0].val ? 'amb' : 'grn'); }
  setChart($('gmChart'), { times: sl(t), series, unit: 'kt', thr: [{ v: RULES[0].val, c: '#f59e0b' }, { v: RULES[1].val, c: '#f43f5e' }] });
}

/* =====================================================================
   10. CHARTS (SVG at real pixel size)
   ===================================================================== */
const charts = new Map();
const chartRO = 'ResizeObserver' in window ? new ResizeObserver(es => es.forEach(e => drawChart(e.target))) : null;
function setChart(svg, cfg) { charts.set(svg, cfg); if (chartRO) chartRO.observe(svg); drawChart(svg); }
function drawChart(svg) {
  const c = charts.get(svg), W = svg.clientWidth, H = svg.clientHeight;
  if (c && c.draw) { if (W && H) c.draw(svg, W, H); return; }
  if (!c || !W || !H || !c.times || !c.times.length) return;
  const pl = 30, pr = 8, pt = 10, pb = 20, n = c.times.length, X = i => pl + i / Math.max(1, n - 1) * (W - pl - pr);
  const vals = c.series.flatMap(s => s.vals).filter(v => v != null);
  let ymax = Math.max(10, ...vals, ...(c.thr || []).map(t => t.v * 1.05)); ymax = Math.ceil(ymax / 10) * 10;
  const Y = v => H - pb - v / ymax * (H - pt - pb);
  let o = '';
  for (let v = 0; v <= ymax; v += ymax > 60 ? 20 : 10) o += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.07)"/><text x="${pl - 5}" y="${Y(v) + 3}" fill="#8b9bb4" font-size="9" text-anchor="end" font-family="JetBrains Mono,monospace">${v}</text>`;
  if (c.bars) { const bm = Math.max(5, ...c.bars.filter(v => v != null)); c.bars.forEach((v, i) => { if (!v) return; const bh = v / bm * (H - pt - pb) * .45; o += `<rect x="${X(i) - 1.5}" y="${H - pb - bh}" width="3" height="${bh}" fill="#818cf8" opacity=".55"/>`; }); }
  const lblEvery = W < 340 ? 12 : 6;
  c.times.forEach((t, i) => { const h = new Date(t * 1000 + 5 * 3600e3).getUTCHours(); if (h % lblEvery === 0) { o += `<line x1="${X(i)}" x2="${X(i)}" y1="${pt}" y2="${H - pb}" stroke="rgba(255,255,255,${h === 0 ? .14 : .05})"/><text x="${X(i)}" y="${H - 6}" fill="#8b9bb4" font-size="9" text-anchor="middle" font-family="JetBrains Mono,monospace">${h === 0 ? MON[new Date(t * 1000 + 5 * 3600e3).getUTCMonth()] + ' ' + new Date(t * 1000 + 5 * 3600e3).getUTCDate() : p2(h) + 'h'}</text>`; } });
  (c.thr || []).forEach(t => { o += `<line x1="${pl}" x2="${W - pr}" y1="${Y(t.v)}" y2="${Y(t.v)}" stroke="${t.c}" stroke-dasharray="4 4" opacity=".85"/><text x="${W - pr - 2}" y="${Y(t.v) - 3}" fill="${t.c}" font-size="9" text-anchor="end" font-family="JetBrains Mono,monospace">${t.v} ${c.unit}</text>`; });
  c.series.forEach(s => { let d = '', pen = false; s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); if (d) o += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-linejoin="round"/>`; });
  const nowI = c.times.findIndex(t => t * 1000 >= Date.now()); if (nowI > 0) o += `<line x1="${X(nowI)}" x2="${X(nowI)}" y1="${pt}" y2="${H - pb}" stroke="#fff" stroke-opacity=".35"/>`;
  svg.innerHTML = o;
}

/* =====================================================================
   11. ATOLL SELECTOR & POINT FORECAST (multi-model wind, swell, rain)
   ===================================================================== */
async function loadPoint(pt) {
  const sel = $('atSel');
  if (pt.id === 'tap') { let o = sel.querySelector('option[value=tap]'); if (!o) { o = document.createElement('option'); o.value = 'tap'; sel.prepend(o); } o.textContent = pt.name; sel.value = 'tap'; }
  if (mapOK) {
    if (!markers.probe) { const el = document.createElement('div'); el.className = 'probe'; markers.probe = new maplibregl.Marker({ element: el }).setLngLat([pt.lon, pt.lat]).addTo(map); }
    markers.probe.setLngLat([pt.lon, pt.lat]);
  }
  $('atStatus').textContent = 'loading…'; $('atStatus').className = 'badge';
  const ll = `latitude=${pt.lat}&longitude=${pt.lon}`;
  const [fr, mr] = await Promise.allSettled([
    omModels(`${ll}&hourly=wind_speed_10m,wind_gusts_10m,precipitation&forecast_days=3&wind_speed_unit=kn&timeformat=unixtime`, M3),
    (async () => { let m = await getJSON(`${OMM}?${ll}&hourly=wave_height,swell_wave_height,swell_wave_period&forecast_days=3&timeformat=unixtime`); if (!(m.hourly.wave_height || []).some(v => v != null)) m = await getJSON(`${OMM}?latitude=${pt.lat}&longitude=${(pt.lon + .2).toFixed(3)}&hourly=wave_height,swell_wave_height,swell_wave_period&forecast_days=3&timeformat=unixtime`); return m; })()
  ]);
  if (fr.status !== 'fulfilled') { $('atStatus').textContent = 'offline'; $('atStatus').className = 'badge amb'; $('atTable').innerHTML = '<tr><td class="mut">Forecast unavailable — check connection.</td></tr>'; return; }
  const h = fr.value.hourly, t = h.time, now = Date.now() / 1000, i0 = Math.max(0, t.findIndex(x => x >= now - 3600));
  const win = (a, n) => (a || []).slice(i0, i0 + n).filter(v => v != null);
  const mx = a => a.length ? Math.max(...a) : null, sum = a => a.length ? a.reduce((x, y) => x + y, 0) : null, f = (v, d = 0) => v == null ? '--' : v.toFixed(d);
  $('atTable').innerHTML = `<tr><th>Model</th><th>Wind 24h</th><th>Gust 24h</th><th>Rain 24h</th><th>Rain 72h</th></tr>` + M3().map((id, i) =>
    `<tr><td><i class="dotc" style="background:${MODEL_META[i].color}"></i>${MODEL_META[i].name}</td><td>${f(mx(win(h['wind_speed_10m_' + id], 24)))} kt</td><td>${f(mx(win(h['wind_gusts_10m_' + id], 24)))} kt</td><td>${f(sum(win(h['precipitation_' + id], 24)), 1)} mm</td><td>${f(sum(win(h['precipitation_' + id], 72)), 1)} mm</td></tr>`).join('');
  if (mr.status === 'fulfilled') {
    const m = mr.value.hourly, mi = Math.max(0, m.time.findIndex(x => x >= now - 3600)), wv = (m.wave_height || []).slice(mi, mi + 72), sw = (m.swell_wave_height || []).slice(mi, mi + 72), sp = (m.swell_wave_period || []).slice(mi, mi + 72);
    const pk = wv.reduce((b, v, i) => v != null && (b < 0 || v > wv[b]) ? i : b, -1);
    $('atMarine').innerHTML = `<div class="k"><div class="kl">Waves now</div><div class="kv" style="font-size:14px">${f(wv[0], 1)} m</div></div><div class="k"><div class="kl">Peak 72h</div><div class="kv" style="font-size:14px">${pk < 0 ? '--' : wv[pk].toFixed(1) + ' m'}</div><div class="ks">${pk < 0 ? '' : fmtMVT(m.time[mi + pk] * 1000)}</div></div><div class="k"><div class="kl">Swell / period</div><div class="kv" style="font-size:14px">${f(mx(sw.filter(v => v != null)), 1)} m</div><div class="ks">${f(sp[pk < 0 ? 0 : pk])} s</div></div>`;
  } else $('atMarine').innerHTML = '<div class="k" style="grid-column:1/-1"><div class="kl">Marine forecast unavailable for this point</div></div>';
  setChart($('atChart'), { times: t.slice(i0, i0 + 72), series: M3().map((id, i) => ({ ...MODEL_META[i], vals: (h['wind_gusts_10m_' + id] || []).slice(i0, i0 + 72) })), bars: (h['precipitation_' + ECMWF] || []).slice(i0, i0 + 72), unit: 'kt', thr: [{ v: RULES[0].val, c: '#f59e0b' }, { v: RULES[1].val, c: '#f43f5e' }] });
  $('atStatus').textContent = `${pt.lat.toFixed(2)}°N ${pt.lon.toFixed(2)}°E`; $('atStatus').className = 'badge grn';
}
function selectAtoll(id) {
  const a = ATOLLS.find(x => x.id === id); if (!a) return;
  if (mapOK) { if (st.three) set3D(false, true); map.flyTo({ center: [a.lon, a.lat], zoom: 9.2, pitch: 0, bearing: 0, duration: 1100 }); }
  loadPoint(a);
}

/* =====================================================================
   12. 5-ATOLL LIVE RAIN DETECTOR
   ===================================================================== */
function wmo(c) { if (c === 0) return 'Clear'; if (c <= 3) return 'Partly cloudy'; if (c <= 48) return 'Haze / fog'; if (c <= 57) return 'Drizzle'; if (c <= 63) return 'Moderate rain'; if (c <= 67) return 'Heavy rain'; if (c <= 82) return 'Rain showers'; if (c >= 95) return 'Thunderstorm'; return 'Overcast'; }
async function loadRain() {
  try {
    const j = await getJSON(`${OM}?latitude=${RAIN5.map(s => s.lat).join(',')}&longitude=${RAIN5.map(s => s.lon).join(',')}&current=precipitation,weather_code,wind_speed_10m,wind_gusts_10m,pressure_msl&hourly=precipitation,wind_gusts_10m&forecast_days=2&wind_speed_unit=kn&timeformat=unixtime`);
    const arr = Array.isArray(j) ? j : [j]; let any = false, heavy = false;
    $('rainCards').innerHTML = arr.map((d, i) => {
      const s = RAIN5[i], c = d.current || {}, r = num(c.precipitation) ?? 0, g = num(c.wind_gusts_10m) ?? 0;
      if (r >= .2) any = true; if (r >= 4 || g >= 27) heavy = true;
      let next = 'Dry next 48 h'; const ht = d.hourly.time, hp = d.hourly.precipitation, hg = d.hourly.wind_gusts_10m, now = Date.now() / 1000;
      for (let k = 0; k < ht.length; k++) if (ht[k] >= now && ((hp[k] ?? 0) >= 1 || (hg[k] ?? 0) >= 20)) { next = `Onset ${fmtMVT(ht[k] * 1000)}`; break; }
      const cls = r >= 4 ? 'red' : r >= .2 ? 'amb' : 'grn', lbl = r >= 4 ? 'HEAVY' : r >= .2 ? 'RAIN' : 'DRY';
      return `<div class="k"><div style="display:flex;justify-content:space-between;gap:6px;align-items:center"><b style="font-size:12px">${esc(s.name)}</b><span class="badge ${cls}">${lbl} · ${r.toFixed(1)} mm/h</span></div><div class="ks" style="display:flex;justify-content:space-between;gap:6px"><span>${wmo(c.weather_code ?? 0)} · ${Math.round(c.wind_speed_10m ?? 0)} kt g ${Math.round(g)}</span><span style="color:#7dd3fc">${next}</span></div></div>`;
    }).join('');
    const [ti, su, co] = heavy ? ['HEAVY RAIN / SQUALLS ACTIVE', 'Strong convection or gusts at one or more atolls', '#fda4af'] : any ? ['SHOWERS DETECTED', 'Light to moderate rain at one or more atolls', '#fde68a'] : ['DRY / PRE-STORM LULL', 'No rain at the 5 monitored atolls', '#6ee7b7'];
    $('rainTitle').textContent = ti; $('rainTitle').style.color = co; $('rainSub').textContent = su;
    $('rainChecked').textContent = `Checked ${fmtMVT(Date.now(), false)} ${TZ_LABEL} · refreshes every 10 min. Gusts in kt.`;
    MD.rainAny = any;
  } catch (e) { $('rainTitle').textContent = 'RAIN FEED UNAVAILABLE'; $('rainSub').textContent = 'Open-Meteo did not respond'; }
}

/* =====================================================================
   13. ALERT & THRESHOLD WATCHLIST
   ===================================================================== */
function evalWatch() {
  const now = Date.now() / 1000, cur = MD.cur || {}, H = MD.hourly, Mh = MD.marine && MD.marine.hourly;
  const curV = { gust: num(cur.wind_gusts_10m), pres: num(cur.pressure_msl), rain: num(cur.precipitation), wave: MD.marine && MD.marine.current ? num(MD.marine.current.wave_height) : null, dist: eye && !CALM ? hav(eye.lat, eye.lon, MALE.lat, MALE.lon) : null };
  const series = { gust: H && [H.time, H.wind_gusts_10m], pres: H && [H.time, H.pressure_msl], rain: H && [H.time, H.precipitation], wave: Mh && [Mh.time, Mh.wave_height] };
  const hit = (v, r) => v != null && (r.op === '>=' ? v >= r.val : r.op === '<' ? v < r.val : v <= r.val);
  let worst = 'grn', active = 0, soon = 0;
  const rows = RULES.map(r => {
    if (r.metric === 'dist' && CALM) return '';   // no storm to measure
    let state = 'CLEAR', cls = '', when = '';
    if (hit(curV[r.metric], r)) { state = 'ACTIVE'; cls = r.lvl; active++; }
    else if (r.metric === 'dist' && IMP && !CALM) { const w = IMP.cross(r.val); if (w) { state = 'FORECAST'; when = fmtMVT(lastRefresh + w[0] * 3600e3); soon++; } }
    else if (series[r.metric]) { const [t, v] = series[r.metric]; for (let i = 0; i < t.length; i++) if (t[i] >= now && hit(v[i], r)) { state = 'FORECAST'; when = fmtMVT(t[i] * 1000); soon++; break; } }
    if (state === 'ACTIVE' && r.lvl === 'red') worst = 'red'; else if ((state === 'ACTIVE' || state === 'FORECAST') && worst === 'grn') worst = 'amb';
    const cv = curV[r.metric], unitTxt = r.unit;
    return `<div class="wr ${cls}"><span><b>${esc(r.label)} ${r.op === '>=' ? '≥' : r.op === '<' ? '<' : '≤'}</b><small>now ${cv == null ? '--' : (r.metric === 'dist' ? Math.round(cv) : r.metric === 'wave' ? cv.toFixed(1) : Math.round(cv * 10) / 10)} ${unitTxt}</small></span><input class="inp" type="number" step="${r.metric === 'wave' ? .1 : 1}" data-rule="${r.id}" value="${r.val}" aria-label="${esc(r.label)} limit (${unitTxt})"/><span class="badge ${state === 'ACTIVE' ? (r.lvl === 'red' ? 'red' : 'amb') : state === 'FORECAST' ? 'sky' : 'grn'}">${state === 'FORECAST' ? when : state}</span></div>`;
  });
  const focused = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.rule;
  if (!focused) $('watch').innerHTML = rows.join('');
  const pill = $('alertPill');
  pill.className = 'pill ' + worst;
  const bell = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4"/></svg>';
  pill.innerHTML = active ? `${bell}${active}<span class="lg">&nbsp;ACTIVE</span>` : soon ? `${bell}${soon}<span class="lg">&nbsp;FORECAST</span>` : `${bell}<span class="lg">WATCH ·&nbsp;</span>OK`;
  $('watchBadge').textContent = active ? `${active} active` : soon ? `${soon} forecast` : 'all clear';
  $('watchBadge').className = 'badge ' + worst;
}
