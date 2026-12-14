/* ATMOS // MV — Fishing tab: the Ministry of Fisheries' FADs on the map and the sea rated for fishing.
   Classic script (shares top-level names with the other js/ files). Everything here is kept in its own names (FISH…).
   Data: fishing.json in the Supabase bucket, written by the Edge Function "fishing" (supabase/functions/fishing).
   Settings: atmos_settings 'fishing'. FAD positions are official; the area ratings are an estimate and say so. */
'use strict';

const FISH = { data: null, at: 0, layers: false, on: store.get('atmos_fish', true), timer: 0 };
const FISH_CFG = () => (window.ATMOS_CFG && window.ATMOS_CFG.fishing) || {};
const FISH_RC = () => Object.assign({ good: '#34d399', fair: '#fbbf24', poor: '#94a3b8', rough: '#f87171' }, FISH_CFG().rating_colors || {});
const FISH_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fishDate = ms => { const d = new Date(ms + 5 * 3600e3); return `${d.getUTCDate()} ${FISH_MON[d.getUTCMonth()]}`; };
const fishTime = ms => { const d = new Date(ms + 5 * 3600e3); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const fishDay = iso => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T00:00:00Z').getUTCDay()];
const fishPlace = n => n ? `${n.km} km ${n.dir} of ${esc(n.name)}` : '';

// the tab and its pane are added here, so the page's own markup stays as it is
function fishUI() {
  if ($('pane-fish')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const b = document.createElement('button'); b.className = 'tab'; b.dataset.t = 'fish'; b.textContent = 'Fishing';
  b.onclick = () => openTab('fish');
  tabs.appendChild(b);
  tabs.style.gridTemplateColumns = `repeat(${tabs.querySelectorAll('.tab').length},minmax(0,1fr))`;
  const pane = document.createElement('section'); pane.className = 'pane'; pane.id = 'pane-fish';
  pane.innerHTML = `
    <div class="card">
      <div class="ch"><span class="ct">Best areas now</span><span class="badge" id="fishSt">--</span></div>
      <div class="list" id="fishTop"><div class="note">Loading…</div></div>
      <label class="tg" style="margin-top:8px"><span><b>Show on the map</b><small>FADs and the rated half-degree squares</small></span><input type="checkbox" class="sw" id="fishOn" /></label>
      <div class="fish-leg" id="fishLeg"></div>
      <div class="note" id="fishNote"></div>
    </div>
    <div class="card">
      <div class="ch"><span class="ct">FADs</span><span class="badge sky" id="fishN">--</span></div>
      <div class="note" id="fishFads"></div>
    </div>
    <div class="card">
      <div class="ch"><span class="ct">Moon and season</span></div>
      <div class="list" id="fishMoon"></div>
    </div>
    <div class="card">
      <div class="ch"><span class="ct">Where this comes from</span></div>
      <div class="list" id="fishSrc"></div>
    </div>`;
  const ref = $('pane-layers'); ref ? ref.parentNode.insertBefore(pane, ref) : $('pane-feed').parentNode.appendChild(pane);
  $('fishOn').checked = FISH.on;
  $('fishOn').onchange = e => { FISH.on = e.target.checked; store.set('atmos_fish', FISH.on); fishVis(); };
  const css = document.createElement('style');
  css.textContent = `.fish-row{display:grid;grid-template-columns:26px 1fr auto;gap:8px;align-items:center;padding:8px 10px;border-radius:11px;background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.05);cursor:pointer;text-align:left;color:inherit;font:inherit;width:100%}
.fish-row:hover{border-color:rgba(253,230,138,.4)}
.fish-n{width:22px;height:22px;border-radius:50%;background:#fde68a;color:#0b1a36;font:800 12px var(--mono);display:grid;place-items:center}
.fish-row b{font-size:12px;display:block}.fish-row small{font-size:10px;color:var(--mut);display:block;line-height:1.35}
.fish-sc{font:700 11px var(--mono);padding:3px 7px;border-radius:999px;color:#0b1a36}
.fish-leg{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:8px;font-size:10px;color:var(--mut)}
.fish-leg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:-1px}.fish-leg i.sq{border-radius:2px}
.fish-kv{display:flex;justify-content:space-between;gap:10px;font-size:11.5px;padding:6px 10px;border-radius:10px;background:rgba(0,0,0,.22)}
.fish-kv span:first-child{color:var(--mut);white-space:nowrap}.fish-kv span:last-child{text-align:right}
.fish-src{font-size:11px;line-height:1.4;padding:7px 10px;border-radius:10px;background:rgba(0,0,0,.22)}
.fish-src small{display:block;color:var(--mut);font-size:10px}.fish-src a{color:#7dd3fc}`;
  document.head.appendChild(css);
  // load when the tab is first opened, then every 30 minutes while the page is visible
  b.addEventListener('click', () => { fishLoad(); fishFit(); });
}

async function fishLoad(force) {
  if (!force && Date.now() - FISH.at < 10 * 60e3 && FISH.data) { fishRender(); fishVis(); return; }
  FISH.at = Date.now();
  const F = FISH_CFG();
  let j = null; try { j = window.ATMOS_DATA ? await window.ATMOS_DATA.get(F.file || 'fishing.json', 26 * 3600e3) : null; } catch (_) {}
  if (j && j.areas) FISH.data = j;
  fishRender(); fishMap();
}

function fishRender() {
  const d = FISH.data; if (!$('fishTop')) return;
  if (!d) { $('fishTop').innerHTML = '<div class="note">The fishing data could not be loaded just now.</div>'; $('fishSt').textContent = 'offline'; return; }
  const RC = FISH_RC(), L = d.ratings || {}, K = d.kinds || {};
  $('fishSt').textContent = d.conditions_at ? 'sea ' + fishTime(d.conditions_at) + ' MVT' : '--';
  $('fishTop').innerHTML = (d.top || []).map((id, i) => {
    const a = d.areas.find(x => x.id === id); if (!a) return '';
    const days = (a.days || []).slice(1).map(x => `${fishDay(x.date)} ${esc((L[x.rating] || x.rating || '').toLowerCase())}`).join(', ');
    return `<button class="fish-row" data-cell="${esc(a.id)}"><span class="fish-n">${i + 1}</span><span><b>${fishPlace(a.near)}</b><small>${esc((a.why || []).join(', '))}${a.fads ? ` · ${a.fads} FAD${a.fads > 1 ? 's' : ''}` : ''}${days ? `<br>Daytime ahead: ${days}` : ''}</small></span><span class="fish-sc" style="background:${RC[a.rating]}">${a.score}</span></button>`;
  }).join('') || '<div class="note">Every square is rough right now.</div>';
  $('fishTop').querySelectorAll('.fish-row').forEach(el => el.onclick = () => fishGo(el.dataset.cell));
  $('fishLeg').innerHTML = Object.entries(K).filter(([k]) => d.spots.some(s => s.kind === k)).map(([, v]) => `<span><i style="background:${v.color}"></i>${esc(v.label)}</span>`).join('') +
    ['good', 'fair', 'poor', 'rough'].map(r => `<span><i class="sq" style="background:${RC[r]}"></i>${esc(L[r] || r)}</span>`).join('');
  $('fishNote').textContent = d.note || '';
  const c = d.counts || {}, mofa = (d.sources || []).find(s => s.kind === 'fad_list');
  $('fishN').textContent = `${c.official || 0} official${c.manual ? ' · ' + c.manual + ' added' : ''}`;
  const byKind = Object.entries(K).map(([k, v]) => { const n = d.spots.filter(s => s.kind === k).length; return n ? `${n} ${esc(v.label.toLowerCase())}${n > 1 ? 's' : ''}` : ''; }).filter(Boolean).join(', ');
  $('fishFads').innerHTML = `${byKind}. Positions are copied from the Ministry of Fisheries' published lists${mofa && mofa.last_ok ? `, last read ${fishDate(Date.parse(mofa.last_ok))}` : ''}, and each one is checked against the square in its FAD code. Tap a dot on the map for its details.${mofa && mofa.page ? ` <a href="${esc(mofa.page)}" target="_blank" rel="noopener noreferrer" style="color:#7dd3fc">Ministry's FAD page ↗</a>` : ''}`;
  const m = d.moon || {}, se = d.season;
  $('fishMoon').innerHTML = `<div class="fish-kv"><span>Moon</span><span>${esc(m.name || '')}, ${Math.round((m.illumination || 0) * 100)}% lit</span></div>
    <div class="fish-kv"><span>Next new moon</span><span>${m.next_new ? fishDate(m.next_new) : '--'}</span></div>
    <div class="fish-kv"><span>Next full moon</span><span>${m.next_full ? fishDate(m.next_full) : '--'}</span></div>
    ${m.note ? `<div class="note" style="margin-top:2px">${esc(m.note)}</div>` : ''}
    ${se ? `<div class="fish-kv"><span>Season</span><span>${esc(se.name)}</span></div><div class="note" style="margin-top:2px">${esc(se.text)}</div>` : ''}`;
  $('fishSrc').innerHTML = (d.sources || []).map(s => `<div class="fish-src">${s.page ? `<a href="${esc(s.page)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a>` : esc(s.name)}
    <small>${s.official ? 'Official · ' : s.kind === 'reference' ? 'Background reading · ' : ''}${esc(s.licence || 'licence not stated')}${s.notes && s.kind === 'reference' ? ' · ' + esc(s.notes) : ''}</small></div>`).join('') +
    (d.chl && d.chl.date ? `<div class="note">Water colour comes from satellite pictures of ${fishDate(Date.parse(d.chl.date))}; the cleaned-up satellite data run a few weeks behind.</div>` : '');
}

// map: the rated squares (estimate) under the FADs (official)
function fishGeo() {
  const d = FISH.data, F = FISH_CFG(), RC = FISH_RC(), step = (F.grid && F.grid.cell_deg) || 0.5, h = step / 2, L = d.ratings || {}, K = d.kinds || {};
  const top = d.top || [];
  const cells = d.areas.map(a => ({ type: 'Feature', properties: { id: a.id, c: RC[a.rating] || RC.poor, top: top.indexOf(a.id) + 1, r: L[a.rating] || a.rating, s: a.score },
    geometry: { type: 'Polygon', coordinates: [[[a.lon - h, a.lat - h], [a.lon + h, a.lat - h], [a.lon + h, a.lat + h], [a.lon - h, a.lat + h], [a.lon - h, a.lat - h]]] } }));
  const fads = d.spots.map(s => ({ type: 'Feature', properties: { id: s.id, c: (K[s.kind] && K[s.kind].color) || '#38bdf8' }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }));
  return { cells: { type: 'FeatureCollection', features: cells }, fads: { type: 'FeatureCollection', features: fads } };
}
function fishMap() {
  if (!mapOK || !FISH.data) return;
  const g = fishGeo();
  if (!FISH.layers) {
    map.addSource('fish-cells', { type: 'geojson', data: g.cells });
    map.addSource('fish-fads', { type: 'geojson', data: g.fads });
    map.addLayer({ id: 'fish-cell', type: 'fill', source: 'fish-cells', layout: { visibility: 'none' }, paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, .3, 9, .12] } });
    map.addLayer({ id: 'fish-cell-l', type: 'line', source: 'fish-cells', layout: { visibility: 'none' }, paint: { 'line-color': ['case', ['>', ['get', 'top'], 0], '#fde68a', 'rgba(255,255,255,.18)'], 'line-width': ['case', ['>', ['get', 'top'], 0], 2.4, .6] } });
    map.addLayer({ id: 'fish-cell-n', type: 'symbol', source: 'fish-cells', filter: ['>', ['get', 'top'], 0], layout: { visibility: 'none', 'text-field': ['to-string', ['get', 'top']], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true },
      paint: { 'text-color': '#0b1a36', 'text-halo-color': '#fde68a', 'text-halo-width': 6 } });
    map.addLayer({ id: 'fish-fad', type: 'circle', source: 'fish-fads', layout: { visibility: 'none' }, paint: { 'circle-color': ['get', 'c'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 10, 7], 'circle-stroke-color': '#020817', 'circle-stroke-width': 1.4 } });
    map.on('click', 'fish-fad', e => { const f = e.features && e.features[0]; if (f) fishPopFad(f.properties.id, e.lngLat); });
    map.on('click', 'fish-cell', e => { if (map.queryRenderedFeatures(e.point, { layers: ['fish-fad'] }).length) return; const f = e.features && e.features[0]; if (f) fishPopCell(f.properties.id, e.lngLat); });
    ['fish-fad', 'fish-cell'].forEach(l => { map.on('mouseenter', l, () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', l, () => map.getCanvas().style.cursor = ''); });
    FISH.layers = true;
  } else { map.getSource('fish-cells').setData(g.cells); map.getSource('fish-fads').setData(g.fads); }
  fishVis();
}
function fishVis() {
  if (!FISH.layers) return;
  const v = FISH.on && st.tab === 'fish' ? 'visible' : 'none';
  ['fish-cell', 'fish-cell-l', 'fish-cell-n', 'fish-fad'].forEach(l => map.getLayer(l) && map.setLayoutProperty(l, 'visibility', v));
}
function fishPad() { return typeof sheetPad === 'function' ? sheetPad() : 40; }
function fishFit() {
  if (!mapOK) return; const b = (FISH_CFG().grid && FISH_CFG().grid.box) || [72, -1, 74.5, 8];
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: fishPad(), pitch: 0, bearing: 0, duration: 1000 });
}
function fishGo(id) {
  const a = FISH.data && FISH.data.areas.find(x => x.id === id); if (!a || !mapOK) return;
  const h = ((FISH_CFG().grid && FISH_CFG().grid.cell_deg) || 0.5) / 2;
  map.fitBounds([[a.lon - h * 1.6, a.lat - h * 1.6], [a.lon + h * 1.6, a.lat + h * 1.6]], { padding: fishPad(), pitch: 0, bearing: 0, duration: 1000 });
  setTimeout(() => fishPopCell(id, { lng: a.lon, lat: a.lat }), 1050);
}
function fishPopFad(id, ll) {
  const d = FISH.data, s = d && d.spots.find(x => String(x.id) === String(id)); if (!s) return;
  const K = d.kinds || {}, k = K[s.kind] || {}, src = (d.sources || []).find(x => x.id === s.source);
  const dms = (v, p, n) => { const a = Math.abs(v), dd = Math.floor(a), mm = (a - dd) * 60; return `${String(dd).padStart(2, '0')}° ${mm.toFixed(3)}′ ${v < 0 ? n : p}`; };
  new maplibregl.Popup({ offset: 10, maxWidth: '280px' }).setLngLat(ll).setHTML(`<div class="mono" style="font-size:10px;font-weight:700;color:${k.color || '#7dd3fc'}">${esc((k.label || s.kind).toUpperCase())}${s.official ? ' · OFFICIAL POSITION' : ' · ADDED BY HAND'}</div>
    <div style="font-weight:800;margin:2px 0 4px">${esc(s.name || s.code)}</div>
    <div class="mono" style="font-size:11px">${dms(s.lat, 'N', 'S')}<br>${dms(s.lon, 'E', 'W')}</div>
    <div style="font-size:11px;margin-top:5px;line-height:1.4">${s.near ? fishPlace(s.near) + '<br>' : ''}${s.deployed_on ? 'Laid ' + esc(s.deployed_on.split('-').reverse().join('/')) + '<br>' : ''}${s.rating ? `Sea here now: <b style="color:${FISH_RC()[s.rating]}">${esc((d.ratings || {})[s.rating] || s.rating)}</b> (estimate)` : ''}</div>
    ${s.note ? `<div class="mut" style="font-size:10px;margin-top:4px">How the position was read: ${esc(s.note)}</div>` : ''}
    <div class="mut" style="font-size:10px;margin-top:5px">${src ? esc(src.attribution || src.name) : ''}. FADs can drift or be lost; check with the ministry before relying on one.</div>`).addTo(map);
}
function fishPopCell(id, ll) {
  const d = FISH.data, a = d && d.areas.find(x => x.id === id); if (!a) return;
  const L = d.ratings || {}, RC = FISH_RC();
  const days = (a.days || []).map(x => `<span style="color:${RC[x.rating]}">${fishDay(x.date)} ${esc((L[x.rating] || x.rating || '').toLowerCase())}</span>`).join(' · ');
  new maplibregl.Popup({ offset: 8, maxWidth: '280px' }).setLngLat(ll).setHTML(`<div class="mono" style="font-size:10px;font-weight:700;color:${RC[a.rating]}">SQUARE ${esc(a.id)} · ESTIMATE</div>
    <div style="font-weight:800;margin:2px 0 4px">${esc(L[a.rating] || a.rating)} · ${a.score}/100</div>
    <div style="font-size:11px;line-height:1.45">${fishPlace(a.near)}<br>${esc((a.why || []).join(', '))}${a.now && a.now.sst != null ? `, sea ${a.now.sst}°C` : ''}<br>Daytime: ${days}</div>
    <div class="mut" style="font-size:10px;margin-top:5px">Rated from forecast waves and wind (Open-Meteo) and satellite water colour (NOAA). Not a catch forecast.</div>`).addTo(map);
}

// start: the tab now, the data in the background, the map layers once the map is ready
safe(fishUI, 'fishing tab');
(function fishStart() {
  const _open = openTab;
  // keep the layers in step with the open tab
  openTab = function (t) { _open(t); safe(fishVis, 'fishing layers'); };
  let n = 0; const wait = setInterval(() => { if (mapOK || ++n > 120) { clearInterval(wait); safe(() => fishLoad(true), 'fishing data'); } }, 500);
  setInterval(() => { if (!document.hidden && st.tab === 'fish') fishLoad(true); }, 30 * 60e3);
})();
