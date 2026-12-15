/* ATMOS // MV — Storm FX, storm / 3D modes, radar scope.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   15e. STORM FX — the real Himawari cloud loop, lit from inside where the cloud tops are coldest
   ===================================================================== */
const FX = { prevP: null, on: false, byPlayer: false, lt: true, snd: false, ctx: null, cv: null, flashes: [], nextFlash: 0, last: 0, drawn: false, patch: null, pctx: null, ac: null, nsnd: 0, reduced: !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) };
FX.lt = !FX.reduced;
function fxInit() {
  FX.cv = $('fx'); FX.ctx = FX.cv.getContext('2d'); fxResize(); addEventListener('resize', fxResize);
  FX.patch = cldCanvas(512, 512); FX.pctx = FX.patch.getContext('2d');
  $('fxLt').checked = FX.lt;
}
function fxResize() { if (!FX.cv) return; const dpr = Math.min(devicePixelRatio || 1, 2); FX.cv.width = innerWidth * dpr; FX.cv.height = innerHeight * dpr; FX.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); FX.drawn = true; }
function setFx(on, byPlayer) {
  FX.on = !!on; FX.byPlayer = !!(on && byPlayer);
  $('fxOn').checked = FX.on; $('fabFx').classList.toggle('on', FX.on);
  $('fxBadge').textContent = FX.on ? (FX.reduced ? 'on · still' : 'on') : 'off'; $('fxBadge').className = 'badge' + (FX.on ? ' sky' : '');
  // Storm FX is about the real clouds: wind particles pause while it runs and come back after
  if (FX.on && FX.prevP == null) { FX.prevP = P.on; P.on = false; P.parts.length = 0; }
  if (!FX.on && FX.prevP != null) { P.on = FX.prevP; FX.prevP = null; P.parts.length = 0; }
  if (!FX.on) FX.flashes.length = 0;
  if (FX.on) renderFxNote();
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
// a new flash at a convective core on screen, picked by how cold its cloud top is
function fxFlash(now, near) {
  const W = innerWidth, H = innerHeight, vis = []; let tot = 0;
  CLD.cells.forEach(c => {
    if (near && (Math.abs(c.lat - near.lat) > .9 || Math.abs(c.lon - near.lon) > .9 || c === near)) return;
    const p = map.project([c.lon, c.lat]); if (p.x > -30 && p.x < W + 30 && p.y > -30 && p.y < H + 30) { vis.push(c); tot += c.w; }
  });
  if (!vis.length) return;
  let r = Math.random() * tot, c = vis[0]; for (const v of vis) { r -= v.w; if (r <= 0) { c = v; break; } }
  // a first stroke and up to three re-strikes in the same cloud
  const n = 1 + Math.floor(Math.random() * 3.3), pulses = []; let t0 = 0;
  for (let i = 0; i < n; i++) { const d = 35 + Math.random() * 70; pulses.push([t0, d, i ? .45 + Math.random() * .55 : 1]); t0 += d + 40 + Math.random() * 120; }
  // the channel crawls sideways through the cloud (spider lightning), in units of the flash radius
  const ch = [[(Math.random() - .5) * .3, (Math.random() - .5) * .3]]; let a = Math.random() * 7;
  for (let i = 0; i < 8; i++) { a += (Math.random() - .5) * 1.4; const [x, y] = ch[ch.length - 1]; ch.push([x + Math.cos(a) * .1, y + Math.sin(a) * .1]); }
  const fork = Math.random() < .5 ? (() => { const k = 2 + Math.floor(Math.random() * 4), f = [ch[k]]; let b = a + 1.6 * (Math.random() < .5 ? 1 : -1); for (let i = 0; i < 4; i++) { b += (Math.random() - .5) * 1.2; const [x, y] = f[f.length - 1]; f.push([x + Math.cos(b) * .09, y + Math.sin(b) * .09]); } return f; })() : null;
  FX.flashes.push({ lon: c.lon, lat: c.lat, km: 22 + 1.4 * c.w + Math.random() * 18, born: now + (near ? 70 + Math.random() * 200 : 0), pulses, end: t0 + 110, ch, fork });
  if (FX.snd && !near) setTimeout(() => thunder(clamp(c.w / 32, .25, 1)), 700 + Math.random() * 2600);
  // big storms flash in clusters: the neighbouring cell often answers
  if (!near && Math.random() < .35) fxFlash(now, c);
}
function fxAmp(f, age) {
  let a = 0;
  for (const [t0, d, k] of f.pulses) { const u = age - t0; if (u >= 0 && u < d + 100) a = Math.max(a, k * (u < d ? 1 - .3 * u / d : .7 * (1 - (u - d) / 100))); }
  return a;
}
function fxFlashDraw(ctx, f, now) {
  const age = now - f.born; if (age < 0) return; const amp = fxAmp(f, age); if (amp < .02) return;
  const c = map.project([f.lon, f.lat]), e = dest(f.lat, f.lon, 90, f.km), pe = map.project([e.lon, e.lat]);
  const R = clamp(Math.hypot(pe.x - c.x, pe.y - c.y), 8, 230), S = Math.ceil(R * 2), px = FX.pctx;
  px.globalCompositeOperation = 'source-over'; px.globalAlpha = 1; px.clearRect(0, 0, S + 2, S + 2);
  const g = px.createRadialGradient(R, R, 0, R, R, R);
  g.addColorStop(0, 'rgba(246,249,255,1)'); g.addColorStop(.28, 'rgba(206,222,255,.78)'); g.addColorStop(.62, 'rgba(160,180,255,.26)'); g.addColorStop(1, 'rgba(150,170,255,0)');
  px.fillStyle = g; px.fillRect(0, 0, S, S);
  if (amp > .55 && R > 18) {   // the channel shows through the cloud only at the brightest moments
    px.strokeStyle = 'rgba(255,255,255,.9)'; px.lineWidth = clamp(R * .018, 1, 2.2); px.lineJoin = 'round'; px.lineCap = 'round';
    [f.ch, f.fork].forEach(P => { if (!P) return; px.beginPath(); P.forEach(([x, y], i) => (i ? px.lineTo : px.moveTo).call(px, R + x * R, R + y * R)); px.stroke(); });
  }
  // shape the light by the real cloud: strongest in thick, cold cloud, almost nothing over clear sea
  if (CLD.mask) {
    const [mx, my] = cldMaskXY(f.lon, f.lat), [ex] = cldMaskXY(e.lon, e.lat), mr = Math.max(1, ex - mx);
    px.globalCompositeOperation = 'destination-in'; px.drawImage(CLD.mask, mx - mr, my - mr, mr * 2, mr * 2, 0, 0, S, S);
  }
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, amp);
  ctx.drawImage(FX.patch, 0, 0, S, S, c.x - R, c.y - R, S, S);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
function fxDraw(now) {
  const ctx = FX.ctx; if (!ctx) return;
  if (!(FX.on || (st.radar && RD.sweep)) || !mapOK || document.hidden) { if (FX.drawn) { ctx.clearRect(0, 0, innerWidth, innerHeight); FX.drawn = false; } return; }
  if (now - FX.last < 33) return;   // ~30 fps is plenty
  const dt = Math.min(.1, (now - (FX.last || now)) / 1000); FX.last = now; FX.drawn = true;
  const W = innerWidth, H = innerHeight; ctx.clearRect(0, 0, W, H);
  if (st.radar) rdSweepDraw(ctx, FX.reduced ? 0 : now);
  if (!FX.on) return;
  // the clouds themselves are the satellite loop under this canvas; this only adds the light inside them
  if (!CLD.busy && Date.now() - (CLD.tried || 0) > (CLD.at ? 30 : 2) * 60e3) { CLD.tried = Date.now(); const fr = LOOP.frames.cld; cldCells(fr && fr.length ? fr[fr.length - 1].t : Date.now() - 70 * 60e3); }
  if (FX.reduced || !FX.lt) { FX.flashes.length = 0; return; }
  if (now > FX.nextFlash && CLD.cells.length) { fxFlash(now); FX.nextFlash = now + 340 + Math.random() * 1500 / clamp(CLD.cells.length / 25, .5, 3); }
  FX.flashes = FX.flashes.filter(f => now - f.born < f.end);
  FX.flashes.forEach(f => fxFlashDraw(ctx, f, now));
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
    toast(FX.reduced ? 'Storm FX: real clouds, no flashes (your device asks for reduced motion)' : 'Storm FX · real Himawari clouds, lit where the tops are coldest');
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
  if (on && CALM) { toast('No active storm near the Maldives right now'); on = false; }
  st.storm = on;
  $('btnStorm').classList.toggle('on', on); $('btnStormLbl').innerHTML = on ? 'EXIT<span class="lg"> TRACKER</span>' : '<span class="lg">TRACK </span>STORM';
  $('camStorm').classList.toggle('hide', !on);
  if (on) {
    if (st.three) set3D(false, true); if (st.radar) setRadar(false);
    st.storm_layers = true; $('lyStorm').checked = true;
    st.iso = true; $('lyIso').checked = true; P.on = true; $('lyPart').checked = true;
    drawStorm(); drawIsobars();
    setLoopSrc('ir');   // the latest satellite image; ▶ plays the last 4 hours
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
    if (markers.tag) markers.tag.getElement().style.display = st.storm_layers && !CALM ? '' : 'none';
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
const RD = Object.assign({ v: 'dbz', sweep: true, labels: true, fold: false }, store.get('atmos_rd', {}));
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
/* ---------- radar site: Malé by default; any atoll, any island, or a point picked on the map ---------- */
const RD_MALE = { lat: MALE.lat, lon: MALE.lon, name: 'Malé', short: 'Malé', atoll: null };
const RDC = { ...RD_MALE };
let ISL = null;   // { atolls: [{ n, lat, lon, i: [[name, lat, lon, kind]] }] }, kind c/v inhabited, i other islands
async function loadIslands() {
  if (ISL) return ISL;
  const j = await getData('islands.json');
  let A = j && j.atolls ? j.atolls.map(a => ({ n: a.n, i: a.i })) : null;
  if (!A) {   // no atoll areas: group islands (or, with none, just the atoll capitals) by the nearest atoll
    A = ATOLLS.map(a => ({ n: a.name.split(' · ')[0], cap: a, i: [] }));
    (j && j.islands || []).forEach(r => { let b = A[0], d = 1e9; A.forEach(a => { const q = hav(r[1], r[2], a.cap.lat, a.cap.lon); if (q < d) { d = q; b = a; } }); if (d < 120) b.i.push(r); });
    A.forEach(a => { if (!a.i.length) a.i.push([a.cap.name.split(' · ')[1] || a.cap.name, a.cap.lat, a.cap.lon, 'c']); });
  }
  A.forEach(a => { const inh = a.i.filter(r => r[3] !== 'i'), P = inh.length ? inh : a.i; a.lat = P.reduce((s, r) => s + r[1], 0) / P.length; a.lon = P.reduce((s, r) => s + r[2], 0) / P.length; a.n = a.n.replace(/\s+Atoll$/i, ' Atoll'); });
  ISL = { atolls: A.sort((a, b) => b.lat - a.lat), src: j ? j.src : '' };
  return ISL;
}
function rdCam(z) {
  if (!mapOK) return;
  map.easeTo({ center: [RDC.lon + (isMobile() ? 0 : 1.2 * Math.pow(2, 5.6 - z)), RDC.lat - (isMobile() ? 1.2 * Math.pow(2, 5.1 - (z - .5)) : 0)], zoom: isMobile() ? z - .5 : z, pitch: 0, bearing: 0, duration: 1100 });
}
function rdSiteSet(p, { quiet = false, cam = true } = {}) {
  Object.assign(RDC, { atoll: null, island: null, pick: false, short: '' }, p); RDC.short = RDC.short || RDC.name;
  $('rdTitle').textContent = `RADAR · ${RDC.short.toUpperCase()}`;
  if (mapOK && map.getSource('rd-lines')) { const g = rdScopeGeo(); map.getSource('rd-lines').setData(g.lines); map.getSource('rd-lbl').setData(g.lbl); }
  $('rdHint').textContent = `Tap the map for range, bearing and values from ${RDC.short}.`;
  rdMarker(); radarUpdate(); rdSiteUI();
  if (cam) rdCam(RDC.atoll && !RDC.island ? 6.2 : 5.6);
  if (!quiet) { toast(`Radar moved to ${RDC.name}`); rdShowInfo(RDC.lon, RDC.lat, true); if (isMobile()) rdFold(true); }
}
function rdMarker() {   // the radar site itself, so it is clear where the rings start
  if (!mapOK) return;
  if (!rdMarker.m) { const el = document.createElement('div'); el.className = 'rdsite-mk'; el.title = 'Radar site'; rdMarker.m = new maplibregl.Marker({ element: el }); }
  if (st.radar) rdMarker.m.setLngLat([RDC.lon, RDC.lat]).addTo(map); else rdMarker.m.remove();
}
async function rdSiteUI() {
  const A = (await loadIslands()).atolls, sa = $('rdAtoll'), si = $('rdIsl');
  if (!sa.options.length || sa.dataset.n !== String(A.length)) {
    sa.innerHTML = '<option value="">Malé (default)</option>' + A.map((a, k) => `<option value="${k}">${esc(a.n)}</option>`).join('') + '<option value="pt" disabled>Point on the map</option>';
    sa.dataset.n = A.length;
  }
  const k = RDC.atoll == null ? (RDC.pick ? 'pt' : '') : String(RDC.atoll);
  sa.value = k; const a = A[RDC.atoll];
  si.disabled = !a;
  si.innerHTML = a ? `<option value="">Whole atoll</option>` + a.i.map((r, n) => `<option value="${n}">${esc(r[0])}${r[3] === 'i' ? ' · uninhabited / resort' : ''}</option>`).join('') : `<option>${RDC.pick ? 'Picked point' : 'Choose an atoll first'}</option>`;
  if (a) si.value = RDC.island == null ? '' : String(RDC.island);
  $('rdMale').classList.toggle('on', !RDC.atoll && RDC.atoll !== 0 && !RDC.pick);
}
function rdPicking(on) {
  rdPicking.on = !!on; $('rdPick').classList.toggle('on', rdPicking.on); document.body.classList.toggle('rd-picking', rdPicking.on);
  if (rdPicking.on) { toast('Tap anywhere on the map to put the radar there · Esc to cancel'); if (isMobile()) rdFold(true); }
}
function rdPickAt(lon, lat) {
  rdPicking(false);
  let near = null, d = 1e9; (ISL ? ISL.atolls : []).forEach(a => a.i.forEach(r => { const q = hav(lat, lon, r[1], r[2]); if (q < d) { d = q; near = r; } }));
  const nm = near && d < 15 ? `near ${near[0]}` : `${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'} ${lon.toFixed(2)}°E`;
  rdSiteSet({ lat, lon, name: `${nm} (picked point)`, short: near && d < 15 ? near[0] : 'picked point', pick: true }, { cam: false });
}
function wireRadarSite() {
  $('rdAtoll').onchange = async e => {
    const v = e.target.value; if (v === '') return rdSiteSet(RD_MALE);
    const a = (await loadIslands()).atolls[+v];
    rdSiteSet({ lat: a.lat, lon: a.lon, name: a.n, short: a.n.split(' (')[0].replace(/ Atoll$/i, ''), atoll: +v, island: null });
  };
  $('rdIsl').onchange = e => {
    const a = ISL && ISL.atolls[RDC.atoll]; if (!a) return; const v = e.target.value;
    if (v === '') return rdSiteSet({ lat: a.lat, lon: a.lon, name: a.n, short: a.n.split(' (')[0].replace(/ Atoll$/i, ''), atoll: RDC.atoll, island: null });
    const r = a.i[+v]; rdSiteSet({ lat: r[1], lon: r[2], name: `${r[0]}, ${a.n}`, short: r[0], atoll: RDC.atoll, island: +v });
  };
  $('rdPick').onclick = () => rdPicking(!rdPicking.on);
  $('rdMale').onclick = () => { rdPicking(false); rdSiteSet(RD_MALE); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && rdPicking.on) rdPicking(false); });
}
// While picking, a tap anywhere on the map counts, even on a marker (the storm, a camera); a drag still pans.
function rdPickHooks() {
  const box = map.getContainer(); let down = null;
  box.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; }, true);
  box.addEventListener('click', e => {
    if (!rdPicking.on || !st.radar || e.target.closest('.maplibregl-ctrl,.maplibregl-popup')) return;
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = box.getBoundingClientRect(), ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
    e.stopPropagation(); e.preventDefault(); rdPickAt(ll.lng, ll.lat);
  }, true);
}
function rdScopeGeo() {
  const ring = km => { const c = []; for (let a = 0; a <= 360; a += 3) { const p = dest(RDC.lat, RDC.lon, a, km); c.push([p.lon, p.lat]); } return c; };
  const lines = RD_RINGS.map(km => ({ type: 'Feature', properties: { km, major: km % 100 === 0 }, geometry: { type: 'LineString', coordinates: ring(km) } }));
  const spokes = [], lbl = [];
  for (let b = 0; b < 360; b += 30) { const e = dest(RDC.lat, RDC.lon, b, 500), i = dest(RDC.lat, RDC.lon, b, 25); spokes.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[i.lon, i.lat], [e.lon, e.lat]] } }); const l = dest(RDC.lat, RDC.lon, b, 530); lbl.push({ type: 'Feature', properties: { t: String(b).padStart(3, '0') + '°' }, geometry: { type: 'Point', coordinates: [l.lon, l.lat] } }); }
  RD_RINGS.forEach(km => { const p = dest(RDC.lat, RDC.lon, 45, km); lbl.push({ type: 'Feature', properties: { t: km + ' km' }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }); });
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
    const r = Math.round(hav(RDC.lat, RDC.lon, p.lat, p.lon)), br = Math.round(brg(RDC.lat, RDC.lon, p.lat, p.lon));
    return { type: 'Feature', properties: { t: `${t}\n${r} km · ${String(br).padStart(3, '0')}°` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } };
  }));
}
function rdStormLabels() {
  const F = [], d = Math.round(hav(RDC.lat, RDC.lon, eye.lat, eye.lon)), br = Math.round(brg(RDC.lat, RDC.lon, eye.lat, eye.lon));
  const pr = $('eyeP') ? $('eyeP').textContent : '';
  F.push({ type: 'Feature', properties: { s: 12.5, c: '#fecdd3', t: `${catOf(eye.cat).c} KAANI\n${eye.wind || ''}${pr && pr !== '--' ? '\nmodel ' + pr : ''}\n${d} km · ${String(br).padStart(3, '0')}° from ${RDC.short}` }, geometry: { type: 'Point', coordinates: [eye.lon, eye.lat] } });
  const now = Date.now();
  TRACK.filter(p => p.t > now + 3 * 3600e3).forEach((p, i) => { if (i % 1 === 0) F.push({ type: 'Feature', properties: { s: 10, c: '#fde68a', t: `${fmtMVT(p.t)}\n${p.code}` }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }); });
  CYC.filter(c => !/kaani/i.test(c.name)).forEach(c => F.push({ type: 'Feature', properties: { s: 11, c: '#fdba74', t: `${c.name.toUpperCase()}\n${c.wtxt || ''}` }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } }));
  return FC(F);
}
/* the radar menu folds down to its title bar (on phones it covers much of the map), and what you pick or tap is read out
   in a small card on the map itself, with a ring where the reading is, instead of inside the menu */
function rdFold(on, keep = true) {
  if (keep) { RD.fold = !!on; store.set('atmos_rd', RD); }
  const h = $('rdHud'), b = $('rdFold'); h.classList.toggle('fold', !!on);
  b.setAttribute('aria-expanded', String(!on)); b.title = on ? 'Show the radar menu' : 'Hide the radar menu'; b.setAttribute('aria-label', b.title);
  document.body.classList.toggle('rd-fold', !!on);
}
const RDP = { on: false, lon: 0, lat: 0, site: false };   // the reading shown in the card
function rdShowInfo(lon, lat, site = false) {
  Object.assign(RDP, { on: true, lon, lat, site });
  $('rdRead').innerHTML = radarRead(lon, lat, site); $('rdInfo').classList.remove('hide');
  if (!mapOK) return;
  if (!rdShowInfo.m) { const el = document.createElement('div'); el.className = 'rdpt-mk'; rdShowInfo.m = new maplibregl.Marker({ element: el }); }
  if (site) rdShowInfo.m.remove(); else rdShowInfo.m.setLngLat([lon, lat]).addTo(map);
}
function rdHideInfo() { RDP.on = false; $('rdInfo').classList.add('hide'); if (rdShowInfo.m) rdShowInfo.m.remove(); }
function radarUpdate() {
  if (!st.radar || !mapOK) return;
  rdEnsureLayers();
  safe(() => map.getSource('rd-peaks').setData(RD.labels ? rdPeaks() : FC()), 'radar peaks');
  safe(() => map.getSource('rd-storm').setData(RD.labels ? rdStormLabels() : FC()), 'radar storm');
  document.querySelectorAll('#rdVars button').forEach(b => b.classList.toggle('on', b.dataset.rv === RD.v));
  $('rdSweep').classList.toggle('on', RD.sweep); $('rdLabels').classList.toggle('on', RD.labels);
  $('rdTime').textContent = OV.dh ? `forecast +${OV.dh} h · ${fmtMVT(selT() * 1000)} ${TZ_LABEL}` : `now · model ${fmtMVT(selT() * 1000, false)} ${TZ_LABEL}`;
  $('rdHud').classList.toggle('nodata', !(FG || FW));
  if (RDP.on) $('rdRead').innerHTML = radarRead(RDP.lon, RDP.lat, RDP.site);   // the timeline moved: read the same place again
}
function radarRead(lon, lat, site = false) {
  const r = Math.round(hav(RDC.lat, RDC.lon, lat, lon)), br = Math.round(brg(RDC.lat, RDC.lon, lat, lon));
  const rain = rdSampler('precipitation'), wind = rdSampler('wind_speed_10m'), gust = rdSampler('wind_gusts_10m'), pres = rdSampler('pressure_msl');
  const f = (fn, d = 0) => { if (!fn) return '--'; const v = fn(lon, lat); return isNaN(v) ? '--' : v.toFixed(d); };
  const mm = rain ? rain(lon, lat) : NaN, z = dbzOf(mm);
  const where = site || r < 1 ? `<b>${esc(RDC.name)}</b> · radar site` : `<b>${r} km · ${String(br).padStart(3, '0')}°</b> from ${esc(RDC.short)}`;
  return `${where} · ${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'} ${lon.toFixed(2)}°E<br>${isNaN(z) ? 'no echo' : Math.round(z) + ' dBZ'} · rain ${isNaN(mm) ? '--' : mm.toFixed(1)} mm/h · wind ${f(wind)} kt g ${f(gust)} · ${f(pres)} hPa`;
}
function setRadar(on) {
  st.radar = !!on; $('btnRadar').classList.toggle('on', st.radar); $('rdHud').classList.toggle('hide', !st.radar);
  document.body.classList.toggle('radar', st.radar);
  if (st.radar) {
    if (st.storm) setStorm(false); if (st.three) set3D(false, true);
    rdSiteSet(RD_MALE, { quiet: true, cam: false });   // every radar session starts on Malé
    if (LOOP.src !== 'fcst') setLoopSrc('fcst');
    RDS = { bm: st.basemap, wx: OV.layer, part: P.on, op: OV.op };
    P.on = false; $('lyPart').checked = false; P.parts.length = 0;
    OV.op = .82; setWx(RD_VARS[RD.v].wx);
    if (mapOK) {
      setBasemap('sat');
      safe(() => { map.setPaintProperty('s2', 'raster-saturation', -1); map.setPaintProperty('s2', 'raster-brightness-max', .62); map.setPaintProperty('s2', 'raster-contrast', .25); }, 'radar base');
      rdEnsureLayers(); rdVis(true); drawCams(); rdMarker();
      rdCam(5.6);
    }
    if (isMobile()) { setSheet('peek'); document.body.classList.add('m-leg'); }
    rdFold(RD.fold || (isMobile() && innerHeight < 560), false); rdHideInfo();   // a phone on its side starts with the menu folded
    radarUpdate(); rdSiteUI(); toast('Radar scope · Malé · move it with Atoll, Island or Pick on map');
  } else {
    rdVis(false); drawCams(); rdPicking(false); rdMarker(); rdHideInfo(); document.body.classList.remove('rd-fold');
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
  const flip = () => rdFold(!$('rdHud').classList.contains('fold'));
  $('rdFold').onclick = flip; $('rdTitle').onclick = flip;
  $('rdTitle').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
  $('rdInfoX').onclick = rdHideInfo;
  wireRadarSite();
}
function rdMapHooks() {
  let tm = 0;
  // with a mouse, the card follows the pointer until a click pins a place
  map.on('mousemove', e => { if (!st.radar || isMobile() || (RDP.on && !RDP.hover)) return; clearTimeout(tm); tm = setTimeout(() => { if (!st.radar || (RDP.on && !RDP.hover)) return; rdShowInfo(e.lngLat.lng, e.lngLat.lat); RDP.hover = true; if (rdShowInfo.m) rdShowInfo.m.remove(); }, 40); });
  map.getCanvas().addEventListener('mouseleave', () => { if (st.radar && RDP.hover) { RDP.hover = false; rdHideInfo(); } });
  map.on('moveend', () => { if (st.radar) safe(() => map.getSource('rd-peaks') && map.getSource('rd-peaks').setData(RD.labels ? rdPeaks() : FC()), 'radar peaks'); });
}
function rdSweepDraw(ctx, now) {
  if (!st.radar || !RD.sweep || !mapOK) return;
  const c = map.project([RDC.lon, RDC.lat]), e = dest(RDC.lat, RDC.lon, 90, 500), pe = map.project([e.lon, e.lat]), R = Math.hypot(pe.x - c.x, pe.y - c.y);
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
