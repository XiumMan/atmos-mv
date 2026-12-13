/* ATMOS // MV — Helpers, places, storm data, state, ETA maths.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* Settings and lists come from config.json (Supabase tables atmos_settings, atmos_places, …), loaded by src/config.ts
   before this file runs. Nothing below hard-codes a place, a threshold or an address. */
const CFG = window.ATMOS_CFG || {};
const CP = kind => ((CFG.places || {})[kind] || []);
const CSET = (path, d) => path.split('.').reduce((o, k) => (o && o[k] != null ? o[k] : undefined), CFG) ?? d;
const TZ_OFF = CSET('app.tz_offset_h', 5), TZ_LABEL = CSET('app.tz_label', 'MVT');
const STORM_NAME = CSET('storm.name', '');

/* =====================================================================
   0. HELPERS
   ===================================================================== */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const KMH2KT = 0.539957;
const isMobile = () => innerWidth < 900;
const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
};
function safe(fn, label) { try { return fn(); } catch (e) { console.warn('[ATMOS]', label, e); } }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400); }
let noticeOff = false;
function notice(html) { const n = $('notice'); if (!html) { noticeOff = true; n.classList.add('hide'); return; } if (noticeOff) return; $('noticeTxt').innerHTML = html; n.classList.remove('hide'); }
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const p2 = n => String(n).padStart(2, '0');
function fmtMVT(ms, date = true) { const d = new Date(ms + TZ_OFF * 3600e3); return (date ? `${MON[d.getUTCMonth()]} ${d.getUTCDate()} ` : '') + `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; }
function fmtDur(ms) { if (ms <= 0) return 'now'; const h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60e3); return h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${p2(m)}m`; }
function countdown(ms) { if (ms <= 0) return '00:00:00'; const s = Math.floor(ms / 1000); return `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s % 3600 / 60))}:${p2(s % 60)}`; }
function hav(lat1, lon1, lat2, lon2) { const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1); const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2; return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); }
function brg(lat1, lon1, lat2, lon2) { const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2)); const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1)); return (deg(Math.atan2(y, x)) + 360) % 360; }
function dest(lat, lon, b, km) { const d = km / 6371, t = rad(b), f1 = rad(lat), l1 = rad(lon); const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(t)); const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2)); return { lat: deg(f2), lon: deg(l2) }; }
const COMPASS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const compass = d => COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
function circle(lon, lat, km, n = 64) { const c = []; for (let i = 0; i <= n; i++) { const p = dest(lat, lon, i / n * 360, km); c.push([p.lon, p.lat]); } return c; }
/* Open-Meteo's free tier counts every location (and every model) as one call: 600 a minute, 5,000 an hour,
   10,000 a day per network. Every request is metered here so a page load can never blow through that. */
const OMQ = { log: [], cap: CSET('models.open_meteo_cap_per_min', 580), block: '', blockUntil: 0, used: 0 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function omWeight(url) {
  const n = (/[?&]latitude=([^&]*)/.exec(url) || [, ''])[1], m = (/[?&]models=([^&]*)/.exec(url) || [, ''])[1];
  return Math.max(1, decodeURIComponent(n).split(',').filter(Boolean).length) * Math.max(1, decodeURIComponent(m).split(',').filter(Boolean).length);
}
async function omGate(w) {
  if (Date.now() < OMQ.blockUntil) throw new Error(OMQ.block);
  for (let k = 0; k < 40; k++) {
    const now = Date.now(); OMQ.log = OMQ.log.filter(x => now - x.t < 61000);
    const used = OMQ.log.reduce((a, x) => a + x.w, 0);
    if (used + w <= OMQ.cap || !OMQ.log.length) { OMQ.log.push({ t: now, w }); OMQ.used += w; return; }
    await sleep(Math.max(1000, 61500 - (now - OMQ.log[0].t)));
  }
  throw new Error('Open-Meteo queue timed out');
}
async function getJSON(url, ms = 20000) {
  const om = /open-meteo\.com\//.test(url);
  if (om) await omGate(omWeight(url));
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    let r;
    try { r = await fetch(url, { signal: c.signal }); }
    catch (e) { throw new Error(e && e.name === 'AbortError' ? 'timed out' : 'blocked or offline (no network access from this page)'); }
    if (!r.ok) {
      let why = 'HTTP ' + r.status; try { const j = await r.json(); if (j && j.reason) why = j.reason; } catch (_) {}
      if (om && r.status === 429) {
        const daily = /daily|hourly/i.test(why);
        OMQ.block = daily ? 'Open-Meteo free limit for today is used up on this network' : 'Open-Meteo minute limit reached, retrying shortly';
        OMQ.blockUntil = Date.now() + (daily ? 45 * 60e3 : 65e3); dataProblem(OMQ.block);
        throw new Error(OMQ.block);
      }
      throw new Error(why);
    }
    const j = await r.json(); if (j && j.error) throw new Error(j.reason || 'API error'); return j;
  }
  finally { clearTimeout(t); }
}
/* Data prepared on the server by the Supabase refresh function (no rate limits, no CORS proxies). */
const DATA_DIR = 'data/';
const sameOrigin = () => /^https?:$/.test(location.protocol);
async function getData(name, maxAge) {
  if (window.ATMOS_DATA) return window.ATMOS_DATA.get(name, maxAge);   // src/data.ts: the Supabase Storage copy
  if (!sameOrigin()) return null;
  try { const r = await fetch(DATA_DIR + name + '?t=' + Math.floor(Date.now() / 300e3), { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); if (maxAge && (!j.at || Date.now() - j.at > maxAge)) return null; return j; } catch (_) { return null; }
}
let DATA_ERR = '';
function dataProblem(why) {
  DATA_ERR = why || '';
  if (typeof renderLegend === 'function') safe(renderLegend, 'legend');
}
const OM = CSET('sources.open_meteo', ''), OMM = CSET('sources.open_meteo_marine', '');
const MODEL_IDS = CSET('models.ids', []);
let ECMWF = MODEL_IDS[0];
async function omModels(params, models) {
  const go = () => getJSON(`${OM}?${params}&models=${models().join(',')}`);
  try { return await go(); }
  catch (e) { const fb = CSET('models.ecmwf_fallback', ''); if (fb && ECMWF !== fb) { ECMWF = fb; return await go(); } throw e; }
}
const M3 = () => [ECMWF, ...MODEL_IDS.slice(1)];
const MODEL_META = CSET('models.meta', []);
const BEAU = [[1,'Calm'],[4,'Light air'],[7,'Light breeze'],[11,'Gentle breeze'],[17,'Moderate breeze'],[22,'Fresh breeze'],[28,'Strong breeze'],[34,'Near gale'],[41,'Gale'],[48,'Strong gale'],[56,'Storm'],[64,'Violent storm'],[1e9,'Hurricane force']];
const BEAU_C = ['#64748b','#64748b','#38bdf8','#38bdf8','#22d3ee','#10b981','#84cc16','#f59e0b','#f97316','#ef4444','#e11d48','#d946ef','#d946ef'];
const beaufort = kt => { const i = BEAU.findIndex(b => kt < b[0]); return { n: i, name: BEAU[i][1], color: BEAU_C[i] }; };
const SPEED_C = ['#38bdf8', '#10b981', '#f59e0b', '#ef4444', '#d946ef'];
const speedBucket = kt => kt < 12 ? 0 : kt < 20 ? 1 : kt < 28 ? 2 : kt < 38 ? 3 : 4;

/* =====================================================================
   1. PLACES & STORM DATA
   ===================================================================== */
const MALE = { lat: CSET('home.lat', 0), lon: CSET('home.lon', 0), name: CSET('home.name', '') };
const MARINE_PT = { lat: CSET('marine.lat', MALE.lat), lon: CSET('marine.lon', MALE.lon) };
// ---- intensity scale (maximum sustained wind, km/h): settings → storm.categories ----
const CATS = CSET('storm.categories', [{ c: 'D', name: 'Depression', min: 31, color: '#60a5fa' }]);
const catOf = x => { const s = String(x || '').trim().toLowerCase(); return CATS.find(k => k.c.toLowerCase() === s) || CATS.find(k => k.name.toLowerCase() === s) || CATS[0]; };
const catRank = x => CATS.indexOf(catOf(x));
const CAT_COLOR = x => catOf(x).color;
const windTxt = p => p.w ? `${p.w[0]}–${p.w[1]} km/h${p.g ? ` (g ${p.g})` : ''}` : 'winds not stated';
const ktOf = kmh => Math.round(kmh * KMH2KT);
// ---- Bulletin history, UTC: settings → storm.seed_bulletins (times as ISO text); IMD's archive and your own entries add to it ----
const pt = (t, lat, lon, cat, w, g, extra) => ({ t: Date.parse(t), lat, lon, cat, w, g, ...(extra || {}) });
const toPt = o => ({ ...o, t: typeof o.t === 'number' ? o.t : Date.parse(o.t) });
const SEED_BUL = CSET('storm.seed_bulletins', []).map(b => ({ ...b, obs: toPt(b.obs), ...(b.fc ? { fc: b.fc.map(toPt) } : {}) }));
let BUL = [], FCB = null, PREV_FCB = null, TRACK = [];
function rebuildTrack() {
  // seeds < automatic (read from IMD's archive) < your own entries; same bulletin id → the later source wins
  const byId = new Map();
  [...SEED_BUL, ...store.get('atmos_bul_auto', []), ...store.get('atmos_bul', [])].forEach(b => { if (b && b.obs && isFinite(b.obs.t) && isFinite(b.obs.lat) && isFinite(b.obs.lon)) byId.set(b.id, b); });
  BUL = [...byId.values()].sort((a, b) => a.obs.t - b.obs.t || (a.auto ? 1 : 0) - (b.auto ? 1 : 0));
  const withFc = BUL.filter(b => b.fc && b.fc.length);
  FCB = withFc[withFc.length - 1]; PREV_FCB = withFc[withFc.length - 2] || null;
  // start the track at the newest observed centre, even if that bulletin carried no forecast table
  const lastObs = BUL[BUL.length - 1].obs, start = lastObs.t > FCB.obs.t ? lastObs : FCB.obs;
  let rest = FCB.fc.filter(p => p.t > start.t);
  if (!rest.length) rest = [{ ...start, t: start.t + 3600e3 }];   // forecast exhausted: hold the last centre
  TRACK = [start, ...rest].map(p => ({ ...p, cat: catOf(p.cat).name, code: catOf(p.cat).c, wind: windTxt(p) }));
}
rebuildTrack();
const ATOLLS = CP('atoll').map(a => ({ id: a.id || a.code, name: a.label || a.name, lat: a.lat, lon: a.lon }));
const RAIN5 = CP('rain').map(r => ({ id: r.id || r.code, name: r.name, lat: r.lat, lon: r.lon }));
const GM = CP('greater_male').map(r => ({ id: r.id || r.code, name: r.name, lat: r.lat, lon: r.lon }));
const CAMS = Object.fromEntries(CP('camera').map(c => [c.code, { center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing }]));

/* =====================================================================
   2. APP STATE
   ===================================================================== */
const DEF_S = { fix: null, speed: null, unit: 'kmh', heading: null, outer: CSET('storm.outer_km', 320), core: CSET('storm.core_km', 110), cat: null, wind: null };
let S = Object.assign({}, DEF_S, store.get('atmos_storm', {}));
const DEF_RULES = CSET('alerts.rules', []);
const savedRules = store.get('atmos_rules', {});
const RULES = DEF_RULES.map(r => ({ ...r, val: num(savedRules[r.id]) ?? r.val }));
const st = { storm: false, three: false, tab: 'storm', basemap: store.get('atmos_bm', 'hybrid'), iso: true, isoStep: 2, storm_layers: true, mt: { e: false, g: false }, gib: { imerg: false, sst: false, viirs: false }, opLoop: .75, opGibs: .65 };
let map = null, mapOK = false;
let eye = { lat: TRACK[0].lat, lon: TRACK[0].lon, hdg: 250, spd: 19, cat: TRACK[0].cat, wind: TRACK[0].wind, src: 'bulletin' };
let RF = null, NF = null, LF = null;           // regional, nested-core, local (Greater Malé) wind fields
let MD = { cur: null, hourly: null, multi: null, marine: null, gm: null };
let MT = null;                                 // derived model tracks
let lowInfo = null;
const markers = { eye: null, tag: null, low: null, probe: null, gm: {} };

/* =====================================================================
   3. STORM POSITION, ETA & IMPACT MATHS
   ===================================================================== */
const trackAt = t => trkAt(TRACK, t);
function trkAt(PTS, t) {
  const a0 = PTS[0], aN = PTS[PTS.length - 1];
  const tt = clamp(t, a0.t, aN.t);
  for (let i = 0; i < PTS.length - 1; i++) {
    const a = PTS[i], b = PTS[i + 1];
    if (tt >= a.t && tt <= b.t) {
      const f = (tt - a.t) / Math.max(1, b.t - a.t);
      return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, hdg: brg(a.lat, a.lon, b.lat, b.lon), spd: hav(a.lat, a.lon, b.lat, b.lon) / ((b.t - a.t) / 3600e3), cat: catOf(a.cat).name, wind: a.wind || windTxt(a) };
    }
  }
  return { lat: aN.lat, lon: aN.lon, hdg: 270, spd: 0, cat: catOf(aN.cat).name, wind: aN.wind || windTxt(aN) };
}
function computeEye() {
  const now = Date.now(), tp = trackAt(now);
  if (S.fix) {
    const spd = S.speed == null ? tp.spd : (S.unit === 'kt' ? S.speed / KMH2KT : S.speed);
    const hdg = S.heading == null ? tp.hdg : S.heading;
    const hrs = clamp((now - S.fix.t) / 3600e3, 0, 120);
    const p = dest(S.fix.lat, S.fix.lon, hdg, spd * hrs);
    eye = { lat: p.lat, lon: p.lon, hdg, spd, cat: S.cat || tp.cat, wind: S.wind || tp.wind, src: 'fix' };
  } else {
    eye = { ...tp, cat: S.cat || tp.cat, wind: S.wind || tp.wind, src: 'bulletin' };
    if (S.speed != null) eye.spd = S.unit === 'kt' ? S.speed / KMH2KT : S.speed;
    if (S.heading != null) eye.hdg = S.heading;
  }
}
// Along the bulletin track: hours from now that Malé is inside radius R
function trackWindow(R) {
  const now = Date.now(), end = TRACK[TRACK.length - 1].t; let t1 = null, t2 = null;
  for (let t = Math.max(now, TRACK[0].t); t <= end; t += 10 * 60e3) {
    const p = trackAt(t), d = hav(p.lat, p.lon, MALE.lat, MALE.lon);
    if (d <= R) { if (t1 == null) t1 = t; t2 = t; } else if (t1 != null) break;
  }
  if (t1 == null) return null;
  return [(t1 - now) / 3600e3, t2 >= end - 10 * 60e3 ? Infinity : (t2 - now) / 3600e3];
}
function impactTrack() {
  const T = trackScan(), now = Date.now(), p = trackAt(now);
  return { mode: 'track', tc: T.min.t ? Math.max(0, (T.min.t - now) / 3600e3) : 0, dc: isFinite(T.min.d) ? T.min.d : hav(p.lat, p.lon, MALE.lat, MALE.lon), outer: trackWindow(S.outer), core: trackWindow(S.core), cross: trackWindow };
}
const useTrack = () => !S.fix && S.speed == null && S.heading == null && Date.now() < TRACK[TRACK.length - 1].t;
function impact() { return useTrack() ? impactTrack() : impactLine(); }
// Straight-line motion from the live centre: when does Malé fall inside radius R?
function impactLine() {
  const k = Math.cos(rad(MALE.lat));
  const px = (eye.lon - MALE.lon) * 111.32 * k, py = (eye.lat - MALE.lat) * 110.57;
  const vx = eye.spd * Math.sin(rad(eye.hdg)), vy = eye.spd * Math.cos(rad(eye.hdg));
  const vv = vx * vx + vy * vy, pv = px * vx + py * vy, pp = px * px + py * py;
  const tc = vv > 0 ? Math.max(0, -pv / vv) : 0;
  const dc = Math.hypot(px + vx * tc, py + vy * tc);
  const cross = R => {
    if (vv === 0) return pp <= R * R ? [0, Infinity] : null;
    const disc = pv * pv - vv * (pp - R * R); if (disc < 0) return null;
    const s = Math.sqrt(disc), t1 = (-pv - s) / vv, t2 = (-pv + s) / vv;
    return t2 < 0 ? null : [Math.max(0, t1), t2];
  };
  return { mode: 'line', tc, dc, outer: cross(S.outer), core: cross(S.core), cross, dNow: Math.sqrt(pp) };
}
function trackScan() {
  const now = Date.now(), end = TRACK[TRACK.length - 1].t;
  let o = null, c = null, min = { d: Infinity, t: null };
  for (let t = Math.max(now, TRACK[0].t); t <= end; t += 10 * 60e3) {
    const p = trackAt(t), d = hav(p.lat, p.lon, MALE.lat, MALE.lon);
    if (d < min.d) min = { d, t };
    if (o == null && d <= S.outer) o = t;
    if (c == null && d <= S.core) c = t;
  }
  return { o, c, min };
}
let IMP = null;
/* Is there a storm to track right now? Only while the newest official bulletin is fresh (IMD issues them every
   3–6 h while a system is active) and the centre is in our part of the ocean, or while you have set your own
   fix in the last day. Otherwise the dashboard goes calm: no ETA bar, storm layers or storm button. */
const STORM_FRESH = CSET('storm.fresh_hours', 12) * 3600e3, STORM_NEAR = CSET('storm.near_km', 2500);
let CALM = false;
function stormActive() {
  const now = Date.now(), last = BUL[BUL.length - 1];
  if (S.fix && now - S.fix.t < 24 * 3600e3) return true;
  if (!last || last.end || now - last.obs.t > STORM_FRESH) return false;
  return hav(last.obs.lat, last.obs.lon, MALE.lat, MALE.lon) <= STORM_NEAR;
}
function applyCalm() {
  const was = CALM; CALM = !stormActive();
  document.body.classList.toggle('calm', CALM);
  if (CALM) {
    const last = BUL[BUL.length - 1];
    $('peekTitle').textContent = 'All clear · no storm near the Maldives';
    $('calmTxt').innerHTML = last ? `The last official bulletin on <b>${esc(STORM_NAME || 'the storm')}</b> (${esc(last.label)}) was for ${fmtMVT(last.obs.t)} ${TZ_LABEL}. With no newer bulletin, the storm tracker is resting. It comes back by itself when IMD issues a new one. Other cyclones worldwide are listed below.` : 'No official bulletins right now. Other cyclones worldwide are listed below.';
    if (st.storm && typeof setStorm === 'function') setStorm(false);
  }
  if (was !== CALM && mapOK) { safe(drawStorm, 'storm'); if (typeof updateReloc === 'function') safe(updateReloc, 'reloc'); }
}
function refreshStorm() {
  applyCalm();
  computeEye(); if (typeof updateReloc === 'function' && (RF || WF)) updateReloc();
  IMP = impact();
  const d = hav(eye.lat, eye.lon, MALE.lat, MALE.lon), b = brg(MALE.lat, MALE.lon, eye.lat, eye.lon);
  $('stStage').textContent = `${eye.cat} ${STORM_NAME}`.trim().toUpperCase();
  $('stStage').className = 'badge ' + (/severe/i.test(eye.cat) ? 'red' : 'amb');
  $('stSrc').textContent = eye.src === 'fix' ? 'CUSTOM FIX' : 'BULLETIN';
  $('stPos').textContent = `${eye.lat.toFixed(2)}°N ${eye.lon.toFixed(2)}°E · ${fmtMVT(Date.now())} ${TZ_LABEL}`;
  $('stWind').textContent = eye.wind;
  $('kDist').textContent = `${Math.round(d)} km`;
  $('kDistNm').textContent = `${Math.round(d * KMH2KT)} NM · ${compass(b)} of ${esc(MALE.name)}`;
  $('kMot').textContent = `${compass(eye.hdg)} ${Math.round(eye.spd)} km/h`;
  $('kMotS').textContent = `${Math.round(eye.hdg)}° · ${Math.round(eye.spd * KMH2KT)} kt`;
  if (!CALM) $('peekTitle').textContent = `${STORM_NAME ? STORM_NAME.toUpperCase() + ' · ' : ''}${Math.round(d)} km ${compass(b)} of ${MALE.name}`;
  renderEta();
  drawStorm();
  evalWatch();
  safe(renderTrack, 'track tab');
}
function renderEta() {
  const I = IMP, now = Date.now(), rows = [];
  const row = (h, label, detail, cls = '') => rows.push(`<li class="${cls}"><span class="t">${h == null ? '—' : fmtMVT(now + h * 3600e3)}</span><span>${label}</span><span class="d">${detail}</span></li>`);
  if (I.outer) row(I.outer[0], `Outer bands (${S.outer} km) reach ${esc(MALE.name)}`, I.outer[0] === 0 ? 'now' : 'T+' + fmtDur(I.outer[0] * 3600e3), 'amb');
  if (I.core) row(I.core[0], `Core (${S.core} km) reaches ${esc(MALE.name)}`, I.core[0] === 0 ? 'now' : 'T+' + fmtDur(I.core[0] * 3600e3), 'red');
  row(I.tc, `Closest approach · ${Math.round(I.dc)} km`, 'T+' + fmtDur(I.tc * 3600e3), I.dc <= S.core ? 'red' : I.dc <= S.outer ? 'amb' : '');
  if (I.core && isFinite(I.core[1])) row(I.core[1], `Core clears ${esc(MALE.name)}`, 'T+' + fmtDur(I.core[1] * 3600e3));
  if (I.outer && isFinite(I.outer[1])) row(I.outer[1], 'Outer bands clear', 'T+' + fmtDur(I.outer[1] * 3600e3));
  if (!I.outer) rows.unshift(`<li><span class="t">—</span><span>Outer bands miss ${esc(MALE.name)} ${I.mode === 'track' ? 'on this track' : 'on this motion'}</span><span class="d">CPA ${Math.round(I.dc)} km</span></li>`);
  $('etaList').innerHTML = rows.join('');
  if (I.mode === 'track') {
    const L = impactLine();
    $('etaTrack').textContent = `Times follow the bulletin track (it curves north toward Kaafu–Vaavu). For comparison, holding today's ${compass(eye.hdg)} motion in a straight line gives a closest approach of ${Math.round(L.dc)} km. Set speed, heading or a new fix to switch to straight-line motion.`;
  } else {
    const T = trackScan();
    $('etaTrack').textContent = `Straight-line motion from the fix. Bulletin track for comparison: closest ${isFinite(T.min.d) ? Math.round(T.min.d) + ' km' : '—'}${T.min.t ? ' at ' + fmtMVT(T.min.t) + ' MVT' : ''}` + (T.o ? ` · outer bands ${fmtMVT(T.o)}` : '') + (T.c ? ` · core ${fmtMVT(T.c)}` : '') + '.';
  }
  $('etaMode').textContent = I.mode === 'track' ? 'BULLETIN TRACK' : eye.src === 'fix' ? 'FIX + MOTION' : 'BULLETIN + MOTION';
}
function tick() {
  const now = Date.now(), d = new Date(now);
  $('clock').textContent = `${fmtMVT(now, false)} ${TZ_LABEL} · ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
  if (!IMP) return;
  const setCd = (el, sub, win) => {
    if (!win) { $(el).textContent = 'NOT ON TRACK'; $(el).style.fontSize = '12px'; $(sub).textContent = `CPA ${Math.round(IMP.dc)} km`; return; }
    $(el).style.fontSize = '';
    if (win[0] === 0) { $(el).textContent = 'ACTIVE NOW'; $(sub).textContent = isFinite(win[1]) ? `until ~${fmtMVT(lastRefresh + win[1] * 3600e3)}` : 'inside radius'; return; }
    const at = lastRefresh + win[0] * 3600e3;
    $(el).textContent = countdown(at - now); $(sub).textContent = `${fmtMVT(at)} ${TZ_LABEL}`;
  };
  if (CALM) return;
  setCd('cdOuter', 'cdOuterT', IMP.outer); setCd('cdCore', 'cdCoreT', IMP.core);
  renderEtaBar(now);
}
function renderEtaBar(now) {
  const seg = (lbl, win, cls) => {
    if (!win) return `<span class="eb"><small>${lbl}</small><b>—</b><i>not on track</i></span>`;
    if (win[0] === 0) return `<span class="eb ${cls}"><small>${lbl}</small><b>ACTIVE</b><i>${isFinite(win[1]) ? 'to ' + fmtMVT(lastRefresh + win[1] * 3600e3) : 'now'}</i></span>`;
    const at = lastRefresh + win[0] * 3600e3, soon = at - now < 24 * 3600e3;
    return `<span class="eb ${soon ? cls : ''}"><small>${lbl} in</small><b>${countdown(at - now)}</b><i>${fmtMVT(at)} ${TZ_LABEL}</i></span>`;
  };
  const o = IMP.outer, c = IMP.core, h = w => w ? (lastRefresh + w[0] * 3600e3 - now) / 3600e3 : Infinity;
  const lvl = (c && h(c) < 24) ? 'red' : (o && h(o) < 24) ? 'amb' : '';
  const el = $('etaBar'); el.className = 'glass ' + lvl;
  el.innerHTML = `<span class="ebh">IMPACT ETA<br>${esc(MALE.name.toUpperCase())}</span>${seg('Outer bands', o, 'amb')}${seg('Core', c, 'red')}<span class="eb cpa"><small>Closest pass</small><b>${Math.round(IMP.dc)} km</b><i>${fmtMVT(lastRefresh + IMP.tc * 3600e3)} ${TZ_LABEL}</i></span>`;
}
let lastRefresh = Date.now();
