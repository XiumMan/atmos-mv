/* ATMOS // MV — Tabs, bottom sheet, calculator, wiring and boot.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   17. TABS & DRAGGABLE BOTTOM SHEET (peek / half / full)
   ===================================================================== */
function openTab(t) {
  st.tab = t;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + t));
  $('body').scrollTop = 0;
  if (t === 'feed') { if (feedNew) { feedNew = 0; renderFeed(); } safe(renderCams, 'cams'); }
  if (t === 'track') safe(renderTrack, 'track tab');
  if (isMobile() && SH.state === 'peek') setSheet('half');
}
const SH = { state: 'peek', vis: 62 };
const ORDER = ['peek', 'half', 'full'];
function snapH(s) { const vh = innerHeight; return s === 'peek' ? 62 : s === 'half' ? Math.round(vh * .5) : Math.round(vh * .9); }
function applySheet(v, anim) {
  const d = $('dock'); if (!isMobile()) { d.style.transform = ''; return; }
  const H = d.offsetHeight; v = clamp(v, 54, H); SH.vis = v;
  document.body.classList.toggle('sheet-peek', v < 90);
  d.classList.toggle('drag', !anim); d.style.transform = `translateY(${H - v}px)`;
  document.documentElement.style.setProperty('--sheet-vis', v + 'px');
  document.body.classList.toggle('sheet-full', v > innerHeight * .7);
}
function setSheet(s) { if (!isMobile()) return; SH.state = s; applySheet(snapH(s), true); $('peekHint').textContent = s === 'full' ? 'Drag ▼' : 'Drag ▲'; }
function initSheet() {
  const head = $('shead'); let drag = null, justDragged = false;
  head.addEventListener('pointerdown', e => { if (!isMobile()) return; drag = { id: e.pointerId, y0: e.clientY, v0: SH.vis, moved: false, ly: e.clientY, lt: performance.now(), vel: 0 }; });
  addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved) { if (Math.abs(dy) < 7) return; drag.moved = true; try { head.setPointerCapture(e.pointerId); } catch (_) {} }
    const now = performance.now(); drag.vel = (e.clientY - drag.ly) / Math.max(1, now - drag.lt); drag.ly = e.clientY; drag.lt = now;
    applySheet(drag.v0 - dy, false);
  });
  const end = e => {
    if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
    const d = drag; drag = null; if (!d.moved) return;
    justDragged = true; setTimeout(() => justDragged = false, 50);
    const hs = ORDER.map(snapH); let idx = -1;
    if (d.vel < -.45) idx = hs.findIndex(h => h > SH.vis + 10);
    else if (d.vel > .45) { for (let i = hs.length - 1; i >= 0; i--) if (hs[i] < SH.vis - 10) { idx = i; break; } }
    if (idx < 0) idx = hs.reduce((b, h, i) => Math.abs(h - SH.vis) < Math.abs(hs[b] - SH.vis) ? i : b, 0);
    setSheet(ORDER[idx]);
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  head.addEventListener('click', e => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  $('grab').addEventListener('click', () => setSheet(ORDER[(ORDER.indexOf(SH.state) + 1) % 3]));
  // pulling down on content that is already at the top collapses the sheet one step
  let cy = null; const body = $('body');
  body.addEventListener('touchstart', e => { cy = body.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  body.addEventListener('touchend', e => { if (cy == null) return; const dy = e.changedTouches[0].clientY - cy; if (dy > 90 && body.scrollTop <= 0 && SH.state !== 'peek') setSheet(ORDER[ORDER.indexOf(SH.state) - 1]); cy = null; }, { passive: true });
  addEventListener('resize', () => { if (isMobile()) setSheet(SH.state); else { $('dock').style.transform = ''; document.body.classList.remove('sheet-full'); } });
  if (isMobile()) setSheet('peek');
}

/* =====================================================================
   18. CALCULATOR FORM
   ===================================================================== */
function fillForm() {
  $('cLat').value = eye.lat.toFixed(2); $('cLon').value = eye.lon.toFixed(2);
  const u = S.unit; document.querySelectorAll('#cUnit button').forEach(b => b.classList.toggle('on', b.dataset.u === u));
  $('cSpd').value = Math.round(u === 'kt' ? eye.spd * KMH2KT : eye.spd);
  $('cHdg').value = S.heading == null ? '' : S.heading;
  $('cOuter').value = S.outer; $('cCore').value = S.core;
  $('cCat').value = eye.cat; $('cWind').value = eye.wind;
}
function applyForm() {
  const lat = parseFloat($('cLat').value), lon = parseFloat($('cLon').value), spd = parseFloat($('cSpd').value), hdg = $('cHdg').value.trim() === '' ? null : parseFloat($('cHdg').value);
  if (!isFinite(lat) || !isFinite(lon) || lat < -30 || lat > 30 || lon < 40 || lon > 110) { toast('Check the centre coordinates'); return; }
  S.fix = { lat, lon, t: Date.now() };
  S.speed = isFinite(spd) && spd >= 0 ? spd : null;
  S.heading = hdg != null && isFinite(hdg) ? ((hdg % 360) + 360) % 360 : null;
  S.outer = clamp(parseFloat($('cOuter').value) || 320, 50, 1500); S.core = clamp(parseFloat($('cCore').value) || 110, 20, S.outer);
  S.cat = $('cCat').value; S.wind = $('cWind').value.trim().slice(0, 40) || null;
  store.set('atmos_storm', S); lastRefresh = Date.now(); refreshStorm(); fillForm(); tick();
  pushAuto({ t: Date.now(), type: 'user', title: 'Custom fix applied in the ETA calculator', detail: `${llTxt(S.fix)} · ${S.speed == null ? 'track speed' : S.speed + ' ' + (S.unit === 'kt' ? 'kt' : 'km/h')} · heading ${S.heading == null ? 'auto' : S.heading + '°'}` }, 'fix:' + Date.now());
  if (MT && Math.abs(MT.lon - eye.lon) > 2.5) loadModelTracks(true);
  toast('Fix applied · ETAs recalculated');
}
function resetForm() { S = Object.assign({}, DEF_S); store.set('atmos_storm', S); lastRefresh = Date.now(); refreshStorm(); fillForm(); tick(); toast('Back to bulletin track'); }

/* =====================================================================
   19. WIRING & BOOT
   ===================================================================== */
const UI_DEF = { eta: true, rail: true, leg: true, partleg: false, player: true, labels: true, clean: false, railOpen: false };
const UI = Object.assign({}, UI_DEF, store.get('atmos_ui', {}));
function applyUI() {
  const b = document.body.classList;
  b.toggle('ui-noeta', !UI.eta); b.toggle('ui-norail', !UI.rail); b.toggle('ui-noleg', !UI.leg); b.toggle('ui-nopartleg', !UI.partleg);
  b.toggle('ui-noplayer', !UI.player); b.toggle('ui-nolabels', !UI.labels); b.toggle('clean', UI.clean);
  $('btnFocus').classList.toggle('on', UI.clean); $('rail').classList.toggle('collapsed', !UI.railOpen);
  document.querySelectorAll('[data-ui]').forEach(i => i.checked = !!UI[i.dataset.ui]);
  store.set('atmos_ui', UI);
}
function wire() {
  $('btnFocus').onclick = () => { UI.clean = !UI.clean; applyUI(); toast(UI.clean ? 'Focus mode · tap the eye to bring the panels back' : 'Panels restored'); };
  $('railToggle').onclick = () => { UI.railOpen = !UI.railOpen; applyUI(); };
  document.querySelectorAll('[data-ui]').forEach(i => i.onchange = () => { UI[i.dataset.ui] = i.checked; applyUI(); });
  $('uiReset').onclick = () => { Object.assign(UI, UI_DEF); applyUI(); toast('Interface reset'); };
  $('lyCyc').checked = st.cyc;
  $('lyCyc').onchange = e => { st.cyc = e.target.checked; store.set('atmos_cyc', st.cyc); drawCyclones(); };
  $('cycList').onclick = e => { const b = e.target.closest('[data-cyc]'); if (!b || !mapOK) return; const c = CYC[+b.dataset.cyc]; if (!c) return; if (st.three) set3D(false, true); map.flyTo({ center: [c.lon, c.lat], zoom: 6, pitch: 0, bearing: 0, duration: 1200 }); if (isMobile()) setSheet('peek'); };
  $('btnStorm').onclick = () => setStorm(!st.storm);
  $('btn3d').onclick = () => set3D(!st.three);
  $('btnDock').onclick = () => $('dock').classList.toggle('collapsed');
  $('notice').onclick = () => notice(null);
  $('alertPill').onclick = () => { openTab('storm'); setSheet('half'); };
  $('etaBar').onclick = () => { openTab('storm'); setSheet('half'); };
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => openTab(b.dataset.t));
  document.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => stormCam(b.dataset.sc));
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => cam3d(b.dataset.cam));
  document.querySelectorAll('#bmSeg button').forEach(b => b.onclick = () => setBasemap(b.dataset.bm));
  document.querySelectorAll('#pmSeg button').forEach(b => b.onclick = () => setParticleMode(b.dataset.pm));
  document.querySelectorAll('#isoSeg button').forEach(b => b.onclick = () => { st.isoStep = +b.dataset.iso; document.querySelectorAll('#isoSeg button').forEach(x => x.classList.toggle('on', x === b)); drawIsobars(); });
  document.querySelectorAll('#pSrc button').forEach(b => b.onclick = () => { setLoopSrc(b.dataset.src); if (b.dataset.src === 'fx') playLoop(true); });   // Storm FX animates; the others open live
  document.querySelectorAll('#cUnit button').forEach(b => b.onclick = () => {
    const u = b.dataset.u; if (u === S.unit) return; const v = parseFloat($('cSpd').value);
    if (isFinite(v)) $('cSpd').value = Math.round(u === 'kt' ? v * KMH2KT : v / KMH2KT);
    S.unit = u; if (S.speed != null) S.speed = parseFloat($('cSpd').value); store.set('atmos_storm', S);
    document.querySelectorAll('#cUnit button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('proxyIn').value = store.get('atmos_proxy', '');
  $('proxySave').onclick = () => { const v = $('proxyIn').value.trim(); if (v && !/^https:\/\//i.test(v)) { toast('Proxy must start with https://'); return; } store.set('atmos_proxy', v); toast(v ? 'Proxy saved · refreshing' : 'Proxy cleared'); loadFeeds(true); };
  $('feedCh').onclick = e => { const c = e.target.closest('.chip'); if (c && c.title) toast(c.title); };
  $('pPlay').onclick = () => playLoop(!LOOP.playing);
  $('pRange').oninput = e => { playLoop.scrub = true; playLoop(false); playLoop.scrub = false; if (LOOP.src === 'fcst') setDh(+e.target.value); else showFrame(+e.target.value); };
  document.querySelectorAll('[data-wx]').forEach(b => b.onclick = () => { setWx(b.dataset.wx); if (isMobile() && b.closest('#rail')) { wireExtras.mPanel(null); const n = b.textContent.trim(); toast(n === 'None' ? 'Weather layer off' : n + ' layer · tap KEY for the scale'); } });
  $('opWx').oninput = e => { OV.op = +e.target.value; if (mapOK && map.getLayer('wx')) map.setPaintProperty('wx', 'raster-opacity', OV.op); };
  ['lyBld', 't3Bld'].forEach(id => $(id).onchange = e => { st.bld = e.target.checked; store.set('atmos_bld', st.bld); applyBuildings(); });
  $('bScale').oninput = e => { st.bScale = +e.target.value; $('bScaleV').textContent = st.bScale.toFixed(2).replace(/0$/, '') + '×'; applyBuildings(); };
  $('btnTilt').onclick = () => {
    if (!mapOK) return;
    if (map.getPitch() > 15) { map.easeTo({ pitch: 0, bearing: 0, duration: 700 }); return; }
    map.easeTo({ pitch: 62, bearing: map.getBearing() || -20, duration: 900 });
    if (!st.bld) { st.bld = true; store.set('atmos_bld', true); applyBuildings(); }
    if (map.getZoom() < 13.5) toast('Zoom in on an island to see the 3D buildings');
  };
  $('cApply').onclick = applyForm; $('cReset').onclick = resetForm;
  $('lyPart').onchange = e => { if (FX.prevP != null) { FX.prevP = e.target.checked; return; } P.on = e.target.checked; P.parts.length = 0; };   // during Storm FX the choice applies when it ends
  $('lyIso').onchange = e => { st.iso = e.target.checked; drawIsobars(); };
  $('lyStorm').onchange = e => { st.storm_layers = e.target.checked; $('mtOff').checked = e.target.checked; drawStorm(); };
  $('mtOff').onchange = e => { st.storm_layers = e.target.checked; $('lyStorm').checked = e.target.checked; drawStorm(); };
  $('mtE').onchange = e => { st.mt.e = e.target.checked; MT ? drawModelTracks() : loadModelTracks(); };
  $('mtG').onchange = e => { st.mt.g = e.target.checked; MT ? drawModelTracks() : loadModelTracks(); };
  [['lyImerg', 'imerg'], ['lySst', 'sst'], ['lyViirs', 'viirs']].forEach(([id, k]) => $(id).onchange = e => setGibs(k, e.target.checked));
  $('opLoop').oninput = e => { st.opLoop = +e.target.value; showFrame(LOOP.idx); };
  $('opGibs').oninput = e => { st.opGibs = +e.target.value; if (mapOK) ['sst', 'viirs', 'imerg'].forEach(k => map.getLayer('gibs-' + k) && map.setPaintProperty('gibs-' + k, 'raster-opacity', st.opGibs)); };
  ['t3Col', 't3Arr'].forEach(id => $(id).onchange = apply3DVis);
  $('t3Rib').onchange = () => { P.parts.length = 0; };
  $('t3Scale').oninput = e => { $('t3ScaleV').textContent = `${e.target.value} m per kt`; drawGM(); };
  $('gmList').onclick = e => { const b = e.target.closest('.st'); if (!b || !MD.gm || !mapOK) return; const s = MD.gm[+b.dataset.i]; if (!st.three) set3D(true, true); map.flyTo({ center: [s.lon, s.lat], zoom: 15.4, pitch: 64, bearing: map.getBearing(), duration: 1200 }); };
  $('atSel').innerHTML = ATOLLS.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  $('atSel').value = 'k';
  $('atSel').onchange = e => { if (e.target.value !== 'tap') selectAtoll(e.target.value); };
  $('rainRefresh').onclick = () => { loadRain(); toast('Rain detector refreshed'); };
  $('watch').addEventListener('change', e => {
    const id = e.target.dataset.rule; if (!id) return; const r = RULES.find(x => x.id === id), v = parseFloat(e.target.value);
    if (r && isFinite(v)) { r.val = v; store.set('atmos_rules', Object.fromEntries(RULES.map(x => [x.id, x.val]))); e.target.blur(); evalWatch(); drawGMChart(); drawGM(); }
  });
}
function boot() {
  if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--ph', $('player').offsetHeight + 'px')).observe($('player'));
  wire(); wireTrack(); wireExtras(); wireRadar(); wireFeed(); wireReplay(); fxInit(); applyUI(); initSheet(); setWx(OV.layer); applyBuildings();
  computeEye(); IMP = impact(); fillForm(); refreshStorm(); tick();
  P.cv = $('wind'); P.ctx = P.cv.getContext('2d'); resizeWind(); addEventListener('resize', resizeWind);
  safe(initMap, 'map');
  requestAnimationFrame(frame);
  // data — every loader is independent; one failure never blocks the rest
  loadForecastGrid(); loadNested(); loadCyclones(); loadMale(); loadRain(); loadOfficial(); loadFeeds(); loadPoint(ATOLLS.find(a => a.id === 'k'));
  setInterval(tick, 1000);
  setInterval(() => {
    lastRefresh = Date.now(); refreshStorm();
    const t0 = hourNow(); if (t0 !== OV.t0) { OV.t0 = t0; setDh(OV.dh); }
  }, 60e3);
  const every = (ms, fn) => setInterval(() => { if (!document.hidden) fn(); }, ms);
  every(15 * 60e3, () => { loadMale(); loadRain(); refreshLoop(); });
  every(30 * 60e3, () => { loadForecastGrid(); if (WG || WW) loadWaves(); loadCyclones(); });   // caches decide when to refetch
  every(3 * 3600e3, () => loadNested());
  every(FEED_EVERY, () => loadFeeds());
  every(30e3, renderDataStat); renderDataStat();
  every(5 * 60e3, checkVersion);
  $('refreshAll').onclick = () => refreshAll(true);
  $('updBar').onclick = () => location.reload();
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 4 * 60e3) refreshAll(false); });
  every(OFF_EVERY, () => loadOfficial());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() > OFF.next) loadOfficial(); });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && window.self === window.top) navigator.serviceWorker.register('sw.js').catch(() => {});
  every(6 * 3600e3, () => { if (st.mt.e || st.mt.g) loadModelTracks(true); });
  if (location.protocol === 'file:' || window.self !== window.top) setTimeout(() => { if (!RF && !MD.cur) notice('<b>No live data is reaching this page.</b> If it is open inside a preview pane, open the .html file directly in your browser. Storm maths still runs from the bulletin track.'); }, 12000);
}
// start once every script (09-replay.js included) has loaded
// footer: the warning note, official links and emergency numbers come from the settings
function renderFooter() {
  const src = CSET('sources', {}), em = CSET('emergency', []);
  const link = (u, t) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t);
  if ($('footNote')) $('footNote').innerHTML = `Not a warning service. For alerts and safety advice follow the ${link(src.met_service, 'Maldives Meteorological Service')} and ${link(src.ndma, 'NDMA')}.`;
  if ($('footEmergency')) $('footEmergency').innerHTML = em.length ? 'Emergency: ' + em.map(e => `<b>${esc(e.number)}</b> ${esc(e.label.toLowerCase())}`).join(' · ') + '.' : '';
}
// the app is loaded after the settings, so the page may already be ready
function start() { safe(renderFooter, 'footer'); boot(); }
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();

/* =====================================================================
   20. AUTO-REFRESH — one place to refresh everything, status, new-version check
   ===================================================================== */
async function refreshAll(manual) {
  const b = $('refreshAll'); b.classList.add('spin'); b.disabled = true;
  SERVER_GRID = null;   // re-read the site's forecast grids
  try {
    await Promise.allSettled([loadOfficial(manual), loadFeeds(false), loadCyclones(), loadMale(), loadRain(), loadForecastGrid(), checkVersion()]);
    if (mapOK && LOOP.src !== 'fcst') await refreshLoop();
    lastRefresh = Date.now(); refreshStorm();
    if (manual) toast('Everything refreshed');
  } finally { b.classList.remove('spin'); b.disabled = false; renderDataStat(); }
}
const BUILD_ID = (document.querySelector('meta[name=atmos-build]') || {}).content || '';
async function checkVersion() {
  if (!sameOrigin() || !BUILD_ID || BUILD_ID.startsWith('__')) return;
  try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return; const j = await r.json(); if (j.build && j.build !== BUILD_ID) $('updBar').classList.remove('hide'); } catch (_) {}
}
function renderDataStat() {
  const row = (ok, name, info, when) => `<i style="background:${ok === true ? '#34d399' : ok === false ? '#f87171' : '#fbbf24'}"></i><span>${esc(name)}${info ? ' · ' + esc(info) : ''}</span><span>${when ? ago(when) : '--'}</span>`;
  const g = FG || FW, off = BUL.filter(b => b.auto), last = off[off.length - 1];
  $('dataStat').innerHTML =
    row(OFF.list !== false ? (OFF.at ? true : null) : false, 'IMD bulletins', last ? last.label + (OFF.src === 'site' ? ' (site copy)' : '') : 'checking', OFF.at) +
    row(g ? true : (DATA_ERR ? false : null), 'Forecast grids', g ? (g.src === 'server' ? 'site copy' : 'direct') : (DATA_ERR || 'loading'), g && g.at) +
    row(loadFeeds.at ? true : null, 'News & social', FEED.length ? FEED.length + ' items' : 'loading', loadFeeds.at) +
    row(CYC.length ? true : null, 'GDACS cyclones', CYC.length ? CYC.length + ' active' : '', loadCyclones.at) +
    row(LOOP.frames.ir.length ? true : null, 'Satellite IR', LOOP.frames.ir.length ? 'latest ' + fmtMVT(LOOP.frames.ir[LOOP.frames.ir.length - 1].t, false) : '', LOOP.frames.ir.length && LOOP.frames.ir[LOOP.frames.ir.length - 1].t);
}
