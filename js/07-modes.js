/* ATMOS // MV — Storm FX, storm / 3D modes, radar scope.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   15e. STORM FX — animated bands, rain and lightning over the IR loop
   ===================================================================== */
const FX = { on: false, byPlayer: false, lt: true, snd: false, ctx: null, cv: null, drops: [], bolts: [], next: {}, last: 0, drawn: false, sprite: null, ac: null, nsnd: 0, reduced: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) };
FX.lt = !FX.reduced;
function fxInit() {
  FX.cv = $('fx'); FX.ctx = FX.cv.getContext('2d'); fxResize(); addEventListener('resize', fxResize);
  // soft cloud puffs, coloured like an enhanced infrared image: warm low cloud grey, cold storm tops through cyan, green, yellow, red to magenta
  FX.sprites = ['226,232,240', '125,211,252', '74,222,128', '250,204,21', '248,113,113', '232,121,249'].map(rgb => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(.5, `rgba(${rgb},.45)`); r.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return c;
  });
  FX.sprite = FX.sprites[0];
  $('fxLt').checked = FX.lt;
}
function fxResize() { if (!FX.cv) return; const dpr = Math.min(devicePixelRatio || 1, 2); FX.cv.width = innerWidth * dpr; FX.cv.height = innerHeight * dpr; FX.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); FX.drawn = true; }
function fxStorms() {
  const L = [];
  if (st.storm_layers) L.push({ id: 'kaani', lon: eye.lon, lat: eye.lat, R: S.outer, k: clamp((catRank(eye.cat) + 1) / 6, .25, 1), eye: catRank(eye.cat) >= 3 });
  if (st.cyc) CYC.filter(c => !/kaani/i.test(c.name)).forEach(c => { const kmh = c.wind == null ? 120 : /kt|knot/i.test(c.unit) ? c.wind / KMH2KT : c.wind; L.push({ id: c.name, lon: c.lon, lat: c.lat, R: 280, k: clamp(kmh / 220, .3, 1), eye: kmh >= 118 }); });
  return L;
}
function setFx(on, byPlayer) {
  FX.on = !!on; FX.byPlayer = !!(on && byPlayer);
  $('fxOn').checked = FX.on; $('fabFx').classList.toggle('on', FX.on);
  $('fxBadge').textContent = FX.on ? (FX.reduced ? 'on · still' : 'on') : 'off'; $('fxBadge').className = 'badge' + (FX.on ? ' sky' : '');
  if (!FX.on) FX.bolts.length = 0;
}
function thunder(vol) {
  if (FX.nsnd >= 2) return;
  try {
    const ac = FX.ac || (FX.ac = new (window.AudioContext || window.webkitAudioContext)()); if (ac.state === 'suspended') ac.resume();
    const dur = 1.6 + Math.random() * 1.8, n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { last = (last + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const src = ac.createBufferSource(), lp = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
    src.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 140 + Math.random() * 220;
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.02, .5 * vol), t + .08 + Math.random() * .3); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    src.connect(lp); lp.connect(g); g.connect(ac.destination); src.start(); FX.nsnd++; src.onended = () => FX.nsnd--;
  } catch (_) {}
}
function fxBolt(x, y, R, now, s) {
  const segs = [[x, y]], n = 5 + Math.floor(Math.random() * 4), len = clamp(R * .1, 16, 46), a0 = Math.random() * Math.PI * 2; let px = x, py = y;
  for (let i = 0; i < n; i++) { const a = a0 + (Math.random() - .5) * 1.5; px += Math.cos(a) * len / n * 1.6; py += Math.sin(a) * len / n * 1.6; segs.push([px, py]); }
  const br = Math.random() < .45 ? segs.slice(0, 1 + Math.floor(n / 2)).concat([[segs[Math.floor(n / 2)][0] + (Math.random() - .5) * len * .7, segs[Math.floor(n / 2)][1] + (Math.random() - .5) * len * .7]]) : null;
  FX.bolts.push({ segs, br, born: now, x, y, g: clamp(R * .12, 14, 60) });
  if (FX.snd) setTimeout(() => thunder(s.k), 500 + Math.random() * 2200);
}
function fxDraw(now) {
  const ctx = FX.ctx; if (!ctx) return;
  if (!(FX.on || (st.radar && RD.sweep)) || !mapOK || document.hidden) { if (FX.drawn) { ctx.clearRect(0, 0, innerWidth, innerHeight); FX.drawn = false; } return; }
  if (now - FX.last < 33) return;   // ~30 fps is plenty
  const dt = Math.min(.1, (now - (FX.last || now)) / 1000); FX.last = now; FX.drawn = true;
  const W = innerWidth, H = innerHeight; ctx.clearRect(0, 0, W, H);
  if (st.radar) rdSweepDraw(ctx, FX.reduced ? 0 : now);
  if (!FX.on) return;
  const still = FX.reduced, rain = [];
  fxStorms().forEach((s, si) => {
    const c = map.project([s.lon, s.lat]), e = dest(s.lat, s.lon, 90, s.R), pe = map.project([e.lon, e.lat]), R = Math.hypot(pe.x - c.x, pe.y - c.y);
    if (!(R > 16) || c.x + R < 0 || c.x - R > W || c.y + R < 0 || c.y - R > H) return;
    const dir = s.lat >= 0 ? -1 : 1, rot = still ? 0 : dir * now / 1000 * (.18 + .3 * s.k), arms = 4, rE = Math.max(3, R * .05);
    ctx.globalCompositeOperation = 'source-over';
    // darken the sea under the storm a little so the cloud reads
    const vg = ctx.createRadialGradient(c.x, c.y, R * .2, c.x, c.y, R * 1.15); vg.addColorStop(0, 'rgba(2,6,23,.32)'); vg.addColorStop(1, 'rgba(2,6,23,0)');
    ctx.fillStyle = vg; ctx.beginPath(); ctx.arc(c.x, c.y, R * 1.15, 0, 7); ctx.fill();
    const tint = f => { const x = f / (.35 + .55 * s.k); return x < .18 ? 5 : x < .32 ? 4 : x < .48 ? 3 : x < .64 ? 2 : x < .8 ? 1 : 0; };   // colder tops near the core
    // central dense overcast
    const cd = R * (.3 + .12 * s.k); ctx.globalAlpha = .55 + .3 * s.k; ctx.drawImage(FX.sprites[0], c.x - cd, c.y - cd, cd * 2, cd * 2);
    ctx.globalAlpha = .35 + .3 * s.k; ctx.drawImage(FX.sprites[Math.min(5, 2 + Math.round(3 * s.k))], c.x - cd * .62, c.y - cd * .62, cd * 1.24, cd * 1.24);
    // spiral rain bands (inward = anticlockwise in the north), outer ragged ring
    for (let a = 0; a < arms; a++) for (let i = 0; i <= 42; i++) {
      const f = i / 42, r = rE * 2 + (R - rE * 2) * Math.pow(f, .8), th = rot + a * 2 * Math.PI / arms + dir * -2.4 * Math.log(R / r) + .07 * Math.sin(i * 1.7 + a * 3 + now / 1500);
      const sz = R * (.08 + .13 * (1 - f)) * (1 + .3 * Math.sin(i * 2.3 + a * 1.3));
      ctx.globalAlpha = (.16 + .3 * s.k) * (1 - f * .6);
      ctx.drawImage(FX.sprites[tint(f)], c.x + Math.cos(th) * r - sz, c.y + Math.sin(th) * r - sz, sz * 2, sz * 2);
    }
    for (let i = 0; i < (FX.reduced ? 0 : 26); i++) { const th = rot * .6 + i / 26 * Math.PI * 2 + .2 * Math.sin(i * 7.3), r = R * (.74 + .18 * Math.sin(i * 3.1 + now / 2500) * Math.sin(i * 1.3)), sz = R * (.05 + .04 * Math.abs(Math.sin(i * 2.1))); ctx.globalAlpha = .06; ctx.drawImage(FX.sprites[0], c.x + Math.cos(th) * r - sz, c.y + Math.sin(th) * r - sz, sz * 2, sz * 2); }
    ctx.globalAlpha = 1;
    if (s.eye) {   // clear eye + eyewall for severe storms
      ctx.globalCompositeOperation = 'destination-out'; const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, rE * 1.4);
      g.addColorStop(0, 'rgba(0,0,0,.9)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, rE * 1.4, 0, 7); ctx.fill();
      ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(c.x, c.y, rE * 1.6, 0, 7); ctx.stroke();
    }
    // rain streaks turning with the storm (faster near the core)
    const D = FX.drops[si] || (FX.drops[si] = [...Array(110)].map(() => ({ f: .12 + Math.random() * .88, a: Math.random() * Math.PI * 2, l: .6 + Math.random() }))) ;
    if (!still) D.forEach(p => {
      p.a += dir * dt * (.25 + .9 * s.k) * (1.4 - p.f);
      const r = p.f * R, x = c.x + Math.cos(p.a) * r, y = c.y + Math.sin(p.a) * r, ta = p.a + dir * Math.PI / 2 + .35, L = clamp(R * .035, 4, 13) * p.l;
      rain.push(x, y, x + Math.cos(ta) * L, y + Math.sin(ta) * L);
    });
    // lightning: small, brief flashes, never faster than one every 0.7 s per storm
    if (FX.lt && !still && now > (FX.next[s.id] || 0)) {
      const a = Math.floor(Math.random() * arms), f = .12 + Math.random() * .6, r = rE * 2 + (R - rE * 2) * f, th = rot + a * 2 * Math.PI / arms + dir * -2.3 * Math.log(R / r);
      fxBolt(c.x + Math.cos(th) * r, c.y + Math.sin(th) * r, R, now, s);
      FX.next[s.id] = now + 700 + Math.random() * 2600 / (.4 + s.k);
    }
  });
  if (rain.length) { ctx.strokeStyle = 'rgba(186,230,253,.38)'; ctx.lineWidth = 1; ctx.beginPath(); for (let j = 0; j < rain.length; j += 4) { ctx.moveTo(rain[j], rain[j + 1]); ctx.lineTo(rain[j + 2], rain[j + 3]); } ctx.stroke(); }
  FX.bolts = FX.bolts.filter(b => now - b.born < 200);
  FX.bolts.forEach(b => {
    const age = now - b.born, al = age < 70 ? 1 : age < 110 ? .25 : age < 150 ? .7 : Math.max(0, 1 - (age - 150) / 50);
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.g); g.addColorStop(0, `rgba(191,219,254,${.42 * al})`); g.addColorStop(1, 'rgba(191,219,254,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.g, 0, 7); ctx.fill();
    ctx.save(); ctx.shadowColor = '#93c5fd'; ctx.shadowBlur = 10; ctx.strokeStyle = `rgba(240,249,255,${al})`; ctx.lineWidth = 1.7; ctx.lineJoin = 'round';
    [b.segs, b.br].forEach(P => { if (!P) return; ctx.beginPath(); P.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); });
    ctx.restore();
  });
}
function wireExtras() {
  $('offRefresh').onclick = () => loadOfficial(true);
  $('lyFch').checked = st.fch = store.get('atmos_fch', false);
  $('lyFch').onchange = e => { st.fch = e.target.checked; store.set('atmos_fch', st.fch); drawStorm(); if (st.fch && mapOK && isMobile()) setSheet('peek'); };
  $('lyAlign').checked = st.align; $('lyAlign').onchange = e => { st.align = e.target.checked; store.set('atmos_align', st.align); updateReloc(); drawIsobars(); drawWx(); toast(st.align ? 'Model storm aligned to the official centre' : 'Showing the model storm where the model puts it'); };
  $('lyCams').checked = st.cams; $('lyCams').onchange = e => { st.cams = e.target.checked; store.set('atmos_cams', st.cams); drawCams(); };
  $('camEmbedBox').addEventListener('toggle', () => { const w = $('camFrameWrap'); if ($('camEmbedBox').open && !w.firstChild) w.innerHTML = `<iframe src="${CAM_URL}" title="kaani.io live storm cameras" style="width:100%;height:min(70dvh,560px);border:1px solid var(--line);border-radius:12px;background:#000" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" allow="fullscreen; autoplay"></iframe>`; });
  $('fxOn').onchange = e => { if (e.target.checked) { setLoopSrc('fx'); playLoop(true); } else setLoopSrc('fcst'); };
  $('fxLt').onchange = e => { FX.lt = e.target.checked; };
  $('fxSnd').onchange = e => { FX.snd = e.target.checked; if (FX.snd) thunder(.35); };
  // phone quick buttons
  const mPanel = k => {
    const b = document.body.classList, open = k && !b.contains('m-' + k);
    ['rail', 'player', 'leg'].forEach(x => b.remove('m-' + x)); if (open) b.add('m-' + k);
    $('fabRail').classList.toggle('on', b.contains('m-rail')); $('fabPlay').classList.toggle('on', b.contains('m-player')); $('fabLeg').classList.toggle('on', b.contains('m-leg'));
  };
  wireExtras.mPanel = mPanel;
  $('fabRail').onclick = () => mPanel('rail'); $('fabPlay').onclick = () => mPanel('player'); $('fabLeg').onclick = () => mPanel('leg');
  $('fabFx').onclick = () => {
    if (FX.on) { setLoopSrc('fcst'); toast('Storm FX off'); return; }
    setLoopSrc('fx'); playLoop(true);
    if (mapOK && !map.getBounds().contains([eye.lon, eye.lat])) stormCam('eye');
    toast(FX.reduced ? 'Storm FX (still: your device asks for reduced motion)' : 'Storm FX · IR loop, rain bands & lightning');
  };
  $('map').addEventListener('pointerdown', () => { if (isMobile()) mPanel(null); });
}

/* =====================================================================
   16. MODES — TRACK STORM & 3D MALÉ WIND
   ===================================================================== */
function sheetPad() { return isMobile() ? { top: 130, bottom: (SH.vis || 62) + 40, left: 24, right: 72 } : { top: 110, bottom: 90, left: 40, right: $('dock').classList.contains('collapsed') ? 40 : 460 }; }
function stormCam(m) {
  if (!mapOK) return;
  if (m === 'full') { const pts = [...TRACK, eye, MALE]; const lons = pts.map(p => p.lon), lats = pts.map(p => p.lat); map.fitBounds([[Math.min(...lons) - 1.2, Math.min(...lats) - 1.6], [Math.max(...lons) + 1.2, Math.max(...lats) + 1.6]], { padding: sheetPad(), pitch: 0, bearing: 0, duration: 1100 }); }
  else if (m === 'eye') map.flyTo({ center: [eye.lon, eye.lat], zoom: 7, pitch: 0, bearing: 0, duration: 1000 });
  else map.flyTo({ center: [73.52, 3.85], zoom: 8.2, pitch: 0, bearing: 0, duration: 1000 });
}
function setStorm(on) {
  st.storm = on;
  $('btnStorm').classList.toggle('on', on); $('btnStormLbl').innerHTML = on ? 'EXIT<span class="lg"> TRACKER</span>' : '<span class="lg">TRACK </span>STORM';
  $('camStorm').classList.toggle('hide', !on);
  if (on) {
    if (st.three) set3D(false, true); if (st.radar) setRadar(false);
    st.storm_layers = true; $('lyStorm').checked = true;
    st.iso = true; $('lyIso').checked = true; P.on = true; $('lyPart').checked = true;
    drawStorm(); drawIsobars();
    setLoopSrc('ir'); playLoop(true);
    if (!MT || Date.now() - MT.at > 6 * 3600e3) { st.mt.e = st.mt.g = true; $('mtE').checked = $('mtG').checked = true; loadModelTracks(); }
    openTab('storm'); setSheet(isMobile() ? 'peek' : 'half'); stormCam('full'); toast('Storm command mode');
  } else playLoop(false);
}
function set3D(on, quiet) {
  st.three = on;
  $('btn3d').classList.toggle('on', on);
  $('cam3d').classList.toggle('hide', !on); $('beauFloat').classList.toggle('hide', !on);
  if (on) {
    if (st.storm) setStorm(false); if (st.radar) setRadar(false);
    apply3DVis(); drawGM();
    if (markers.tag) markers.tag.getElement().style.display = 'none';
    (markers.lows || []).forEach(m => m.getElement().style.display = 'none');
    drawCams(); openTab('male'); setSheet('peek'); cam3d('full');
    if (!quiet) toast('3D Greater Malé wind');
  } else {
    apply3DVis();
    if (markers.tag) markers.tag.getElement().style.display = st.storm_layers ? '' : 'none';
    drawIsobars(); drawCams();
    if (!quiet && mapOK) map.easeTo({ center: [74.5, 3.6], zoom: isMobile() ? 5.4 : 6.2, pitch: 0, bearing: 0, duration: 1100 });
  }
  P.parts.length = 0;
}
function cam3d(k) {
  if (k === 'exit') { set3D(false); return; }
  if (!st.three) { set3D(true, true); }
  document.querySelectorAll('[data-cam]').forEach(b => b.classList.toggle('on', b.dataset.cam === k));
  if (mapOK) map.flyTo({ ...CAMS[k], duration: 1500, essential: true, padding: isMobile() ? { top: 0, bottom: 60, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: $('dock').classList.contains('collapsed') ? 0 : 430 } });
}

/* =====================================================================
   16b. RADAR SCOPE — Malé-centred scope over a clear map of the atolls:
   simulated reflectivity (or wind / gust) heat map, range rings, bearings,
   peak labels, storm and forecast labels, live readout under your finger
   ===================================================================== */
const RD = Object.assign({ v: 'dbz', sweep: true, labels: true }, store.get('atmos_rd', {}));
const RD_VARS = { dbz: { wx: 'dbz', lbl: 'Reflectivity' }, wind: { wx: 'wind', lbl: 'Wind' }, gust: { wx: 'gust', lbl: 'Gust' }, rain: { wx: 'rain', lbl: 'Rain' } };
const RD_RINGS = [50, 100, 200, 300, 400, 500];
const dbzOf = mmh => !(mmh > .04) ? NaN : 10 * Math.log10(200 * Math.pow(mmh, 1.6));   // Marshall–Palmer Z = 200 R^1.6
let RDS = null;   // saved state to restore on exit
function rdSampler(key, marine) {
  const Dd = marine ? WG : FG, Dw = marine ? WW : FW; if (!Dd && !Dw) return null;
  const T = selT(), Sd = Dd ? scalarAt(Dd, key, T) : null, Sw = Dw ? scalarAt(Dw, key, T) : null;
  return (lon, lat) => {
    [lon, lat] = relocQ(lon, lat);
    let v = Sw ? sampCubic(Sw, Dw.G, lon, lat) : NaN;
    if (Sd) { const w = edgeW(Dd.G, lon, lat, 3); if (w > 0) { const q = sampCubic(Sd, Dd.G, lon, lat); if (!isNaN(q)) v = isNaN(v) ? q : v * (1 - w) + q * w; } }
    return v;
  };
}
function rdScopeGeo() {
  const ring = km => { const c = []; for (let a = 0; a <= 360; a += 3) { const p = dest(MALE.lat, MALE.lon, a, km); c.push([p.lon, p.lat]); } return c; };
  const lines = RD_RINGS.map(km => ({ type: 'Feature', properties: { km, major: km % 100 === 0 }, geometry: { type: 'LineString', coordinates: ring(km) } }));
  const spokes = [], lbl = [];
  for (let b = 0; b < 360; b += 30) { const e = dest(MALE.lat, MALE.lon, b, 500), i = dest(MALE.lat, MALE.lon, b, 25); spokes.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[i.lon, i.lat], [e.lon, e.lat]] } }); const l = dest(MALE.lat, MALE.lon, b, 530); lbl.push({ type: 'Feature', properties: { t: String(b).padStart(3, '0') + '°' }, geometry: { type: 'Point', coordinates: [l.lon, l.lat] } }); }
  RD_RINGS.forEach(km => { const p = dest(MALE.lat, MALE.lon, 45, km); lbl.push({ type: 'Feature', properties: { t: km + ' km' }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }); });
  const atl = ATOLLS.map(a => ({ type: 'Feature', properties: { t: a.name.split(' · ')[0] }, geometry: { type: 'Point', coordinates: [a.lon, a.lat] } }));
  return { lines: FC(lines.concat(spokes)), lbl: FC(lbl), atl: FC(atl) };
}
function rdEnsureLayers() {
  if (!mapOK || map.getSource('rd-lines')) return;
  const g = rdScopeGeo();
  map.addSource('rd-lines', { type: 'geojson', data: g.lines }); map.addSource('rd-lbl', { type: 'geojson', data: g.lbl }); map.addSource('rd-atl', { type: 'geojson', data: g.atl });
  map.addSource('rd-peaks', { type: 'geojson', data: FC() }); map.addSource('rd-storm', { type: 'geojson', data: FC() });
  const hide = { visibility: 'none' };
  map.addLayer({ id: 'rd-lines', type: 'line', source: 'rd-lines', layout: hide, paint: { 'line-color': '#4ade80', 'line-opacity': ['case', ['get', 'major'], .55, .28], 'line-width': ['case', ['get', 'major'], 1.2, .8], 'line-dasharray': [3, 3] } });
  map.addLayer({ id: 'rd-lbl', type: 'symbol', source: 'rd-lbl', layout: { ...hide, 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-allow-overlap': true }, paint: { 'text-color': '#86efac', 'text-halo-color': '#020617', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'rd-atl', type: 'symbol', source: 'rd-atl', minzoom: 5, layout: { ...hide, 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 9.5, 8, 12], 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': '#e0f2fe', 'text-halo-color': '#020617', 'text-halo-width': 1.4, 'text-opacity': .9 } });
  map.addLayer({ id: 'rd-peaks-c', type: 'circle', source: 'rd-peaks', layout: hide, paint: { 'circle-radius': 3.5, 'circle-color': '#fff', 'circle-stroke-color': '#020617', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'rd-peaks', type: 'symbol', source: 'rd-peaks', layout: { ...hide, 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, -1.25], 'text-anchor': 'bottom', 'text-allow-overlap': false }, paint: { 'text-color': '#fff', 'text-halo-color': '#020617', 'text-halo-width': 1.8 } });
  map.addLayer({ id: 'rd-storm', type: 'symbol', source: 'rd-storm', layout: { ...hide, 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': ['get', 's'], 'text-anchor': 'left', 'text-offset': [1.4, 0], 'text-allow-overlap': true, 'text-justify': 'left' }, paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#020617', 'text-halo-width': 1.8 } });
}
const RD_LAYERS = ['rd-lines', 'rd-lbl', 'rd-atl', 'rd-peaks-c', 'rd-peaks', 'rd-storm'];
function rdVis(on) { if (!mapOK) return; RD_LAYERS.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on && (RD.labels || !/peaks|storm|atl/.test(id)) ? 'visible' : 'none')); }
function rdPeaks() {
  const V = RD_VARS[RD.v], L = WX[V.wx]; if (!L) return FC();
  const f = rdSampler(L.key, L.marine); if (!f) return FC();
  const b = map.getBounds(), w = Math.max(b.getWest(), 55), e = Math.min(b.getEast(), 95), s = Math.max(b.getSouth(), -18), n = Math.min(b.getNorth(), 18), st0 = Math.max(.25, (e - w) / 70);
  const nx = Math.floor((e - w) / st0) + 1, ny = Math.floor((n - s) / st0) + 1; if (nx < 3 || ny < 3) return FC();
  const A = new Float32Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = f(w + i * st0, s + j * st0); if (RD.v === 'dbz') v = dbzOf(v); A[j * nx + i] = v; }
  const thr = { dbz: 30, rain: 4, wind: 28, gust: 34 }[RD.v], R = 4, P = [];
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = A[j * nx + i]; if (!(v >= thr)) continue; let max = true;
    for (let dj = -R; dj <= R && max; dj++) for (let di = -R; di <= R; di++) { const jj = j + dj, ii = i + di; if ((di || dj) && jj >= 0 && ii >= 0 && jj < ny && ii < nx && A[jj * nx + ii] > v) { max = false; break; } }
    if (max) P.push({ v, lon: w + i * st0, lat: s + j * st0 });
  }
  P.sort((a, c) => c.v - a.v);
  const keep = []; P.forEach(p => { if (keep.length < 14 && keep.every(q => hav(p.lat, p.lon, q.lat, q.lon) > 120)) keep.push(p); });
  const rain = RD.v === 'dbz' || RD.v === 'rain' ? rdSampler('precipitation') : null, gust = RD.v === 'wind' ? rdSampler('wind_gusts_10m') : null;
  return FC(keep.map(p => {
    let t;
    if (RD.v === 'dbz') t = `${Math.round(p.v)} dBZ · ${rain(p.lon, p.lat).toFixed(1)} mm/h`;
    else if (RD.v === 'rain') t = `${p.v.toFixed(1)} mm/h`;
    else if (RD.v === 'wind') t = `${Math.round(p.v)} kt${gust ? ` · g ${Math.round(gust(p.lon, p.lat))}` : ''}`;
    else t = `g ${Math.round(p.v)} kt`;
    const r = Math.round(hav(MALE.lat, MALE.lon, p.lat, p.lon)), br = Math.round(brg(MALE.lat, MALE.lon, p.lat, p.lon));
    return { type: 'Feature', properties: { t: `${t}\n${r} km · ${String(br).padStart(3, '0')}°` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
  }));
}
function rdStormLabels() {
  const F = [], d = Math.round(hav(MALE.lat, MALE.lon, eye.lat, eye.lon)), br = Math.round(brg(MALE.lat, MALE.lon, eye.lat, eye.lon));
  const pr = $('eyeP') ? $('eyeP').textContent : '';
  F.push({ type: 'Feature', properties: { s: 12.5, c: '#fecdd3', t: `${catOf(eye.cat).c} KAANI\n${eye.wind || ''}${pr && pr !== '--' ? '\nmodel ' + pr : ''}\n${d} km · ${String(br).padStart(3, '0')}° from Malé` }, geometry: { type: 'Point', coordinates: [eye.lon, eye.lat] } });
  const now = Date.now();
  TRACK.filter(p => p.t > now + 3 * 3600e3).forEach((p, i) => { if (i % 1 === 0) F.push({ type: 'Feature', properties: { s: 10, c: '#fde68a', t: `${fmtMVT(p.t)}\n${p.code}` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }); });
  CYC.filter(c => !/kaani/i.test(c.name)).forEach(c => F.push({ type: 'Feature', properties: { s: 11, c: '#fdba74', t: `${c.name.toUpperCase()}\n${c.wtxt || ''}` }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } }));
  return FC(F);
}
function radarUpdate() {
  if (!st.radar || !mapOK) return;
  rdEnsureLayers();
  safe(() => map.getSource('rd-peaks').setData(RD.labels ? rdPeaks() : FC()), 'radar peaks');
  safe(() => map.getSource('rd-storm').setData(RD.labels ? rdStormLabels() : FC()), 'radar storm');
  document.querySelectorAll('#rdVars button').forEach(b => b.classList.toggle('on', b.dataset.rv === RD.v));
  $('rdSweep').classList.toggle('on', RD.sweep); $('rdLabels').classList.toggle('on', RD.labels);
  $('rdTime').textContent = OV.dh ? `forecast +${OV.dh} h · ${fmtMVT(selT() * 1000)} MVT` : `now · model ${fmtMVT(selT() * 1000, false)} MVT`;
  $('rdHud').classList.toggle('nodata', !(FG || FW));
}
function radarRead(lon, lat) {
  const r = Math.round(hav(MALE.lat, MALE.lon, lat, lon)), br = Math.round(brg(MALE.lat, MALE.lon, lat, lon));
  const rain = rdSampler('precipitation'), wind = rdSampler('wind_speed_10m'), gust = rdSampler('wind_gusts_10m'), pres = rdSampler('pressure_msl');
  const f = (fn, d = 0) => { if (!fn) return '--'; const v = fn(lon, lat); return isNaN(v) ? '--' : v.toFixed(d); };
  const mm = rain ? rain(lon, lat) : NaN, z = dbzOf(mm);
  return `<b>${r} km · ${String(br).padStart(3, '0')}°</b> from Malé · ${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'} ${lon.toFixed(2)}°E<br>${isNaN(z) ? 'no echo' : Math.round(z) + ' dBZ'} · rain ${isNaN(mm) ? '--' : mm.toFixed(1)} mm/h · wind ${f(wind)} kt g ${f(gust)} · ${f(pres)} hPa`;
}
function setRadar(on) {
  st.radar = !!on; $('btnRadar').classList.toggle('on', st.radar); $('rdHud').classList.toggle('hide', !st.radar);
  document.body.classList.toggle('radar', st.radar);
  if (st.radar) {
    if (st.storm) setStorm(false); if (st.three) set3D(false, true);
    if (LOOP.src !== 'fcst') setLoopSrc('fcst');
    RDS = { bm: st.basemap, wx: OV.layer, part: P.on, op: OV.op };
    P.on = false; $('lyPart').checked = false; P.parts.length = 0;
    OV.op = .82; setWx(RD_VARS[RD.v].wx);
    if (mapOK) {
      setBasemap('sat');
      safe(() => { map.setPaintProperty('s2', 'raster-saturation', -1); map.setPaintProperty('s2', 'raster-brightness-max', .62); map.setPaintProperty('s2', 'raster-contrast', .25); }, 'radar base');
      rdEnsureLayers(); rdVis(true); drawCams();
      map.easeTo({ center: [MALE.lon + (isMobile() ? 0 : 1.2), MALE.lat - (isMobile() ? 1.2 : 0)], zoom: isMobile() ? 5.1 : 5.6, pitch: 0, bearing: 0, duration: 1100 });
    }
    if (isMobile()) { setSheet('peek'); document.body.classList.add('m-leg'); }
    radarUpdate(); toast('Radar scope · Malé');
  } else {
    rdVis(false); drawCams();
    if (mapOK) safe(() => { map.setPaintProperty('s2', 'raster-saturation', 0); map.setPaintProperty('s2', 'raster-contrast', 0); }, 'radar base');
    if (RDS) { P.on = RDS.part; $('lyPart').checked = RDS.part; OV.op = RDS.op; setBasemap(RDS.bm); setWx(RDS.wx); RDS = null; }
    document.body.classList.remove('m-leg');
  }
}
function wireRadar() {
  $('btnRadar').onclick = () => setRadar(!st.radar);
  document.querySelectorAll('#rdVars button').forEach(b => b.onclick = () => { RD.v = b.dataset.rv; store.set('atmos_rd', RD); setWx(RD_VARS[RD.v].wx); radarUpdate(); });
  $('rdSweep').onclick = () => { RD.sweep = !RD.sweep; store.set('atmos_rd', RD); radarUpdate(); };
  $('rdLabels').onclick = () => { RD.labels = !RD.labels; store.set('atmos_rd', RD); rdVis(true); radarUpdate(); };
  $('rdExit').onclick = () => setRadar(false);
}
function rdMapHooks() {
  let tm = 0;
  map.on('mousemove', e => { if (!st.radar || isMobile()) return; clearTimeout(tm); tm = setTimeout(() => { $('rdRead').innerHTML = radarRead(e.lngLat.lng, e.lngLat.lat); }, 40); });
  map.on('moveend', () => { if (st.radar) safe(() => map.getSource('rd-peaks') && map.getSource('rd-peaks').setData(RD.labels ? rdPeaks() : FC()), 'radar peaks'); });
}
function rdSweepDraw(ctx, now) {
  if (!st.radar || !RD.sweep || !mapOK) return;
  const c = map.project([MALE.lon, MALE.lat]), e = dest(MALE.lat, MALE.lon, 90, 500), pe = map.project([e.lon, e.lat]), R = Math.hypot(pe.x - c.x, pe.y - c.y);
  if (!(R > 20)) return;
  const a = (now / 4000 % 1) * Math.PI * 2 - Math.PI / 2, trail = 1.1;
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  for (let k = 0; k < 28; k++) {   // fading wedge behind the beam
    const a0 = a - trail * (k + 1) / 28, a1 = a - trail * k / 28;
    ctx.fillStyle = `rgba(74,222,128,${(.16 * (1 - k / 28)).toFixed(3)})`;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.arc(c.x, c.y, R, a0, a1); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(134,239,172,.85)'; ctx.lineWidth = 1.6; ctx.shadowColor = '#4ade80'; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R); ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(74,222,128,.5)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, 7); ctx.stroke();
  ctx.fillStyle = '#86efac'; ctx.beginPath(); ctx.arc(c.x, c.y, 3, 0, 7); ctx.fill();
  ctx.restore();
}
