/* ATMOS // MV — Helpers, places, storm data, state, ETA maths.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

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
function fmtMVT(ms, date = true) { const d = new Date(ms + 5 * 3600e3); return (date ? `${MON[d.getUTCMonth()]} ${d.getUTCDate()} ` : '') + `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; }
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
const OMQ = { log: [], cap: 580, block: '', blockUntil: 0, used: 0 };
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
/* Data prepared on the server by the GitHub Action (same origin, no rate limits, no CORS proxies). */
const DATA_DIR = 'data/';
const sameOrigin = () => /^https?:$/.test(location.protocol);
async function getData(name, maxAge) {
  if (window.ATMOS_DATA) return window.ATMOS_DATA.get(name, maxAge);   // src/data.ts: Supabase copy first, then the site's own, then the mirror
  if (!sameOrigin()) return null;
  try { const r = await fetch(DATA_DIR + name + '?t=' + Math.floor(Date.now() / 300e3), { cache: 'no-cache' }); if (!r.ok) return null; const j = await r.json(); if (maxAge && (!j.at || Date.now() - j.at > maxAge)) return null; return j; } catch (_) { return null; }
}
let DATA_ERR = '';
function dataProblem(why) {
  DATA_ERR = why || '';
  if (typeof renderLegend === 'function') safe(renderLegend, 'legend');
}
const OM = 'https://api.open-meteo.com/v1/forecast', OMM = 'https://marine-api.open-meteo.com/v1/marine';
let ECMWF = 'ecmwf_ifs025';
async function omModels(params, models) {
  const go = () => getJSON(`${OM}?${params}&models=${models().join(',')}`);
  try { return await go(); }
  catch (e) { if (ECMWF === 'ecmwf_ifs025') { ECMWF = 'ecmwf_ifs'; return await go(); } throw e; }
}
const M3 = () => [ECMWF, 'gfs_seamless', 'icon_seamless'];
const MODEL_META = [{ name: 'ECMWF', color: '#38bdf8' }, { name: 'GFS', color: '#fbbf24' }, { name: 'ICON', color: '#34d399' }];
const BEAU = [[1,'Calm'],[4,'Light air'],[7,'Light breeze'],[11,'Gentle breeze'],[17,'Moderate breeze'],[22,'Fresh breeze'],[28,'Strong breeze'],[34,'Near gale'],[41,'Gale'],[48,'Strong gale'],[56,'Storm'],[64,'Violent storm'],[1e9,'Hurricane force']];
const BEAU_C = ['#64748b','#64748b','#38bdf8','#38bdf8','#22d3ee','#10b981','#84cc16','#f59e0b','#f97316','#ef4444','#e11d48','#d946ef','#d946ef'];
const beaufort = kt => { const i = BEAU.findIndex(b => kt < b[0]); return { n: i, name: BEAU[i][1], color: BEAU_C[i] }; };
const SPEED_C = ['#38bdf8', '#10b981', '#f59e0b', '#ef4444', '#d946ef'];
const speedBucket = kt => kt < 12 ? 0 : kt < 20 ? 1 : kt < 28 ? 2 : kt < 38 ? 3 : 4;

/* =====================================================================
   1. PLACES & STORM DATA
   ===================================================================== */
const MALE = { lat: 4.1755, lon: 73.5093, name: 'Malé' };
const MARINE_PT = { lat: 4.20, lon: 73.60 };
// ---- IMD intensity scale (maximum sustained wind, km/h) ----
const CATS = [
  { c: 'D', name: 'Depression', min: 31, color: '#60a5fa' },
  { c: 'DD', name: 'Deep Depression', min: 50, color: '#22d3ee' },
  { c: 'CS', name: 'Cyclonic Storm', min: 62, color: '#facc15' },
  { c: 'SCS', name: 'Severe Cyclonic Storm', min: 89, color: '#f97316' },
  { c: 'VSCS', name: 'Very Severe Cyclonic Storm', min: 118, color: '#ef4444' },
  { c: 'ESCS', name: 'Extremely Severe Cyclonic Storm', min: 167, color: '#d946ef' },
  { c: 'SUCS', name: 'Super Cyclonic Storm', min: 222, color: '#a855f7' }
];
const catOf = x => { const s = String(x || '').trim().toLowerCase(); return CATS.find(k => k.c.toLowerCase() === s) || CATS.find(k => k.name.toLowerCase() === s) || CATS[0]; };
const catRank = x => CATS.indexOf(catOf(x));
const CAT_COLOR = x => catOf(x).color;
const windTxt = p => p.w ? `${p.w[0]}–${p.w[1]} km/h${p.g ? ` (g ${p.g})` : ''}` : 'winds not stated';
const ktOf = kmh => Math.round(kmh * KMH2KT);
// ---- Bulletin history, UTC. Seeded from IMD national bulletins (BOB/11/2026); add new ones in the Track tab ----
const pt = (t, lat, lon, cat, w, g, extra) => ({ t: Date.parse(t), lat, lon, cat, w, g, ...(extra || {}) });
const fcRows = rows => rows.map(r => pt(r[0], r[1], r[2], r[3], r[4], r[5]));
const SEED_BUL = [
  { id: 'imd2', label: 'IMD No. 2', obs: pt('2026-12-07T03:00:00Z', 4.3, 82.9, 'D', null, null, { note: 'Depression formed (valid time approximate)' }) },
  { id: 'imd3', label: 'IMD No. 3', obs: pt('2026-12-07T06:00:00Z', 4.2, 82.9, 'D', [45, 55], 65, { p: 1003, mv: 'WSW 7 km/h' }) },
  { id: 'imd5', label: 'IMD No. 5', obs: pt('2026-12-07T18:00:00Z', 3.8, 82.5, 'D', [45, 55], 65, { mv: 'WSW 3 km/h, slowed' }) },
  { id: 'imd6', label: 'IMD 05:30 IST', obs: pt('2026-12-08T00:00:00Z', 3.5, 82.2, 'DD', null, null, { mv: 'SW 8 km/h' }) },
  { id: 'imd7', label: 'IMD No. 7', obs: pt('2026-12-08T03:00:00Z', 3.3, 82.0, 'DD', [50, 60], 70, { mv: 'SW 5 km/h' }) },
  { id: 'imd8', label: 'IMD No. 8', obs: pt('2026-12-08T06:00:00Z', 3.3, 81.5, 'DD', [50, 60], 70, { mv: 'WSW 13 km/h' }), fc: fcRows([
    ['2026-12-08T12:00:00Z', 2.9, 80.9, 'DD', [50, 60], 70], ['2026-12-08T18:00:00Z', 2.5, 80.4, 'DD', [55, 65], 75], ['2026-12-09T00:00:00Z', 2.1, 79.9, 'DD', [55, 65], 75],
    ['2026-12-09T06:00:00Z', 1.9, 79.3, 'CS', [60, 70], 80], ['2026-12-09T18:00:00Z', 1.8, 78.3, 'CS', [70, 80], 90], ['2026-12-10T06:00:00Z', 1.9, 77.1, 'CS', [80, 90], 100],
    ['2026-12-10T18:00:00Z', 2.3, 75.9, 'SCS', [90, 100], 110], ['2026-12-11T06:00:00Z', 2.7, 74.8, 'SCS', [90, 100], 110], ['2026-12-11T18:00:00Z', 3.3, 73.9, 'CS', [80, 90], 100],
    ['2026-12-12T06:00:00Z', 3.9, 73.1, 'CS', [70, 80], 90]]) },
  { id: 'imd9', label: 'IMD No. 9', note: 'forecast table as entered in your original file', obs: pt('2026-12-08T12:00:00Z', 3.3, 80.5, 'CS', [65, 75], 85, { mv: 'W 19 km/h', note: 'Named Kaani' }), fc: fcRows([
    ['2026-12-09T00:00:00Z', 2.8, 79.3, 'CS', [70, 80], 90], ['2026-12-09T12:00:00Z', 2.3, 78.0, 'SCS', [85, 95], 105], ['2026-12-10T12:00:00Z', 2.6, 75.8, 'SCS', [90, 100], 110],
    ['2026-12-11T12:00:00Z', 3.4, 73.7, 'SCS', [85, 95], 110], ['2026-12-12T06:00:00Z', 4.0, 72.6, 'CS', [70, 80], 90]]) },
  { id: 'imd10', label: 'IMD No. 10', obs: pt('2026-12-08T15:00:00Z', 3.3, 80.1, 'CS', [60, 70], 80, { mv: 'W 17 km/h' }) },
  { id: 'imd11', label: 'IMD No. 11', obs: pt('2026-12-08T18:00:00Z', 3.2, 79.7, 'CS', [70, 80], 90, { mv: 'W–WSW 13–15 km/h', note: 'Crossing forecast: 2.0–3.5°N, evening of Dec 11' }) },
  { id: 'imd12', label: 'IMD No. 12', obs: pt('2026-12-08T21:00:00Z', 3.2, 79.4, 'CS', [70, 80], 90, { mv: 'W 13 km/h' }) },
  { id: 'imd14', label: 'IMD No. 14', obs: pt('2026-12-09T03:00:00Z', 2.8, 78.8, 'CS', [80, 90], 100, { mv: 'WSW 13 km/h', note: 'Crossing forecast: 2.0–3.5°N, morning to noon of Dec 11, as SCS 110–120 km/h gusting 130' }) },
  { id: 'imd15', label: 'IMD No. 15', obs: pt('2026-12-09T06:00:00Z', 2.5, 78.6, 'CS', null, null) },
  { id: 'imd16', label: 'IMD No. 16', obs: pt('2026-12-09T09:00:00Z', 2.3, 78.5, 'CS', [85, 95], 105, { mv: 'SW 10 km/h' }) },
  { id: 'imd17', label: 'IMD No. 17', obs: pt('2026-12-09T12:00:00Z', 1.7, 78.1, 'SCS', null, null, { mv: 'SW 17 km/h', note: 'Upgraded to Severe Cyclonic Storm' }) },
  { id: 'imd18', label: 'IMD No. 18', note: 'forecast rows as reported by news live blogs; Dec 10 night to Dec 11 rows not captured, so that stretch is a straight line', obs: pt('2026-12-09T15:00:00Z', 1.4, 77.8, 'SCS', [90, 100], 110, { est: true, note: 'Centre not captured here: estimated from No. 17 motion. Crossing forecast: 1.5–3.0°N, morning to noon of Dec 11, as SCS 110–120 km/h gusting 130' }), fc: fcRows([
    ['2026-12-10T06:00:00Z', 1.4, 76.0, 'SCS', [105, 115], 125], ['2026-12-10T12:00:00Z', 1.6, 75.2, 'SCS', [110, 120], 130],
    ['2026-12-12T00:00:00Z', 2.5, 70.8, 'CS', [80, 90], 100], ['2026-12-12T12:00:00Z', 2.8, 69.3, 'CS', [65, 75], 85]]) }
];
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
const ATOLLS = [
  ['ha','Haa Alif · Dhidhdhoo',6.887,73.114],['hd','Haa Dhaalu · Kulhudhuffushi',6.622,73.070],['sh','Shaviyani · Funadhoo',6.150,73.290],
  ['n','Noonu · Manadhoo',5.767,73.410],['r','Raa · Ungoofaaru',5.668,73.030],['lh','Lhaviyani · Naifaru',5.443,73.365],['b','Baa · Eydhafushi',5.103,73.070],
  ['k','Malé / Kaafu',4.1755,73.5093],['aa','Alif Alif · Rasdhoo',4.263,72.991],['adh','Alif Dhaal · Mahibadhoo',3.783,72.968],
  ['v','Vaavu · Felidhoo',3.472,73.546],['f','Faafu · Nilandhoo',3.057,72.890],['m','Meemu · Muli',2.917,73.567],['dh','Dhaalu · Kudahuvadhoo',2.671,72.894],
  ['th','Thaa · Veymandoo',2.188,73.095],['l','Laamu · Fonadhoo',1.833,73.502],['ga','Gaafu Alif · Villingili',0.757,73.435],
  ['gdh','Gaafu Dhaalu · Thinadhoo',0.530,72.996],['gn','Gnaviyani · Fuvahmulah',-0.298,73.424],['s','Seenu · Addu City (Gan)',-0.693,73.155]
].map(([id, name, lat, lon]) => ({ id, name, lat, lon }));
const RAIN5 = [
  { id: 'hdh', name: 'Hanimaadhoo (HDh.)', lat: 6.744, lon: 73.170 },
  { id: 'mle', name: 'Malé (K.)', lat: 4.1755, lon: 73.5093 },
  { id: 'vav', name: 'Felidhoo (V.)', lat: 3.472, lon: 73.546 },
  { id: 'laa', name: 'Kadhdhoo (L.)', lat: 1.859, lon: 73.522 },
  { id: 'add', name: 'Gan (S.)', lat: -0.693, lon: 73.155 }
];
const GM = [
  { id: 'mle', name: 'Malé City', lat: 4.1755, lon: 73.5093 },
  { id: 'vil', name: 'Villimalé', lat: 4.1726, lon: 73.4855 },
  { id: 'brg', name: 'Sinamalé Bridge', lat: 4.1792, lon: 73.5235 },
  { id: 'apt', name: 'Velana Airport', lat: 4.1918, lon: 73.5290 },
  { id: 'hm1', name: 'Hulhumalé Phase 1', lat: 4.2125, lon: 73.5405 },
  { id: 'hm2', name: 'Hulhumalé Phase 2', lat: 4.2345, lon: 73.5535 },
  { id: 'thl', name: 'Thilafushi', lat: 4.1830, lon: 73.4420 }
];
const CAMS = {
  full: { center: [73.515, 4.198], zoom: 13.1, pitch: 63, bearing: -28 },
  male: { center: [73.5093, 4.1755], zoom: 15.1, pitch: 65, bearing: -20 },
  bridge: { center: [73.5235, 4.1792], zoom: 15.7, pitch: 66, bearing: 62 },
  airport: { center: [73.5290, 4.1918], zoom: 14.7, pitch: 62, bearing: -12 },
  hulhumale: { center: [73.5460, 4.2230], zoom: 14.6, pitch: 63, bearing: 24 }
};

/* =====================================================================
   2. APP STATE
   ===================================================================== */
const DEF_S = { fix: null, speed: null, unit: 'kmh', heading: null, outer: 320, core: 110, cat: null, wind: null };
let S = Object.assign({}, DEF_S, store.get('atmos_storm', {}));
const DEF_RULES = [
  { id: 'g25', label: 'Malé gust', metric: 'gust', op: '>=', val: 25, unit: 'kt', lvl: 'amb' },
  { id: 'g35', label: 'Malé gust', metric: 'gust', op: '>=', val: 35, unit: 'kt', lvl: 'red' },
  { id: 'p', label: 'Malé pressure', metric: 'pres', op: '<', val: 1004, unit: 'hPa', lvl: 'amb' },
  { id: 'r', label: 'Malé rain rate', metric: 'rain', op: '>=', val: 4, unit: 'mm/h', lvl: 'amb' },
  { id: 'w', label: 'Waves off Hulhumalé', metric: 'wave', op: '>=', val: 2.5, unit: 'm', lvl: 'amb' },
  { id: 'd', label: 'Storm centre distance', metric: 'dist', op: '<=', val: 320, unit: 'km', lvl: 'red' }
];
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
const STORM_FRESH = 12 * 3600e3, STORM_NEAR = 2500;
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
    $('calmTxt').innerHTML = last ? `The last official bulletin on <b>Kaani</b> (${esc(last.label)}) was for ${fmtMVT(last.obs.t)} MVT. With no newer bulletin, the storm tracker is resting. It comes back by itself when IMD issues a new one. Other cyclones worldwide are listed below.` : 'No official bulletins right now. Other cyclones worldwide are listed below.';
    if (st.storm && typeof setStorm === 'function') setStorm(false);
  }
  if (was !== CALM && mapOK) { safe(drawStorm, 'storm'); if (typeof updateReloc === 'function') safe(updateReloc, 'reloc'); }
}
function refreshStorm() {
  applyCalm();
  computeEye(); if (typeof updateReloc === 'function' && (RF || WF)) updateReloc();
  IMP = impact();
  const d = hav(eye.lat, eye.lon, MALE.lat, MALE.lon), b = brg(MALE.lat, MALE.lon, eye.lat, eye.lon);
  $('stStage').textContent = `${eye.cat} KAANI`.toUpperCase();
  $('stStage').className = 'badge ' + (/severe/i.test(eye.cat) ? 'red' : 'amb');
  $('stSrc').textContent = eye.src === 'fix' ? 'CUSTOM FIX' : 'BULLETIN';
  $('stPos').textContent = `${eye.lat.toFixed(2)}°N ${eye.lon.toFixed(2)}°E · ${fmtMVT(Date.now())} MVT`;
  $('stWind').textContent = eye.wind;
  $('kDist').textContent = `${Math.round(d)} km`;
  $('kDistNm').textContent = `${Math.round(d * KMH2KT)} NM · ${compass(b)} of Malé`;
  $('kMot').textContent = `${compass(eye.hdg)} ${Math.round(eye.spd)} km/h`;
  $('kMotS').textContent = `${Math.round(eye.hdg)}° · ${Math.round(eye.spd * KMH2KT)} kt`;
  if (!CALM) $('peekTitle').textContent = `KAANI · ${Math.round(d)} km ${compass(b)} of Malé`;
  renderEta();
  drawStorm();
  evalWatch();
  safe(renderTrack, 'track tab');
}
function renderEta() {
  const I = IMP, now = Date.now(), rows = [];
  const row = (h, label, detail, cls = '') => rows.push(`<li class="${cls}"><span class="t">${h == null ? '—' : fmtMVT(now + h * 3600e3)}</span><span>${label}</span><span class="d">${detail}</span></li>`);
  if (I.outer) row(I.outer[0], `Outer bands (${S.outer} km) reach Malé`, I.outer[0] === 0 ? 'now' : 'T+' + fmtDur(I.outer[0] * 3600e3), 'amb');
  if (I.core) row(I.core[0], `Core (${S.core} km) reaches Malé`, I.core[0] === 0 ? 'now' : 'T+' + fmtDur(I.core[0] * 3600e3), 'red');
  row(I.tc, `Closest approach · ${Math.round(I.dc)} km`, 'T+' + fmtDur(I.tc * 3600e3), I.dc <= S.core ? 'red' : I.dc <= S.outer ? 'amb' : '');
  if (I.core && isFinite(I.core[1])) row(I.core[1], 'Core clears Malé', 'T+' + fmtDur(I.core[1] * 3600e3));
  if (I.outer && isFinite(I.outer[1])) row(I.outer[1], 'Outer bands clear', 'T+' + fmtDur(I.outer[1] * 3600e3));
  if (!I.outer) rows.unshift(`<li><span class="t">—</span><span>Outer bands miss Malé ${I.mode === 'track' ? 'on this track' : 'on this motion'}</span><span class="d">CPA ${Math.round(I.dc)} km</span></li>`);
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
  $('clock').textContent = `${fmtMVT(now, false)} MVT · ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
  if (!IMP) return;
  const setCd = (el, sub, win) => {
    if (!win) { $(el).textContent = 'NOT ON TRACK'; $(el).style.fontSize = '12px'; $(sub).textContent = `CPA ${Math.round(IMP.dc)} km`; return; }
    $(el).style.fontSize = '';
    if (win[0] === 0) { $(el).textContent = 'ACTIVE NOW'; $(sub).textContent = isFinite(win[1]) ? `until ~${fmtMVT(lastRefresh + win[1] * 3600e3)}` : 'inside radius'; return; }
    const at = lastRefresh + win[0] * 3600e3;
    $(el).textContent = countdown(at - now); $(sub).textContent = `${fmtMVT(at)} MVT`;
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
    return `<span class="eb ${soon ? cls : ''}"><small>${lbl} in</small><b>${countdown(at - now)}</b><i>${fmtMVT(at)} MVT</i></span>`;
  };
  const o = IMP.outer, c = IMP.core, h = w => w ? (lastRefresh + w[0] * 3600e3 - now) / 3600e3 : Infinity;
  const lvl = (c && h(c) < 24) ? 'red' : (o && h(o) < 24) ? 'amb' : '';
  const el = $('etaBar'); el.className = 'glass ' + lvl;
  el.innerHTML = `<span class="ebh">IMPACT ETA<br>MALÉ</span>${seg('Outer bands', o, 'amb')}${seg('Core', c, 'red')}<span class="eb cpa"><small>Closest pass</small><b>${Math.round(IMP.dc)} km</b><i>${fmtMVT(lastRefresh + IMP.tc * 3600e3)} MVT</i></span>`;
}
let lastRefresh = Date.now();
