/* ATMOS // MV LIVE — the Maldives weather channel.
   A full-screen, auto-cycling broadcast of live data:
     latest.json (built every 5 minutes by the Supabase refresh function: Open-Meteo forecast and Marine, airport
     METARs from aviationweather.gov, GDACS and JTWC tropical systems, the latest IMD bulletin), with direct Open-Meteo
     requests as the fallback; NASA GIBS Himawari-9 infrared, Esri imagery and Esri dark grey maps; and the news feed.
   Every place, threshold, address, scene and line of text comes from the configuration (window.ATMOS_CFG, loaded by
   src/config.ts from config.json, which Supabase builds from its atmos_* tables).
   Music comes from js/live-music.js (generated in the browser).
   Unofficial: not a warning service.                                                                          */
'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
const SKH = '<i class="sk"></i>';                                  // a shimmering placeholder where a value is not in yet
const r0 = v => num(v) == null ? SKH : Math.round(v);
const r1 = v => num(v) == null ? SKH : (Math.round(v * 10) / 10).toFixed(1);
const p2 = n => String(n).padStart(2, '0');
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = d => num(d) == null ? SKH : COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CFG = window.ATMOS_CFG || {};
const cfg = (path, d) => { let v = CFG; for (const k of path.split('.')) v = v == null ? v : v[k]; return v == null ? d : v; };
const TZH = cfg('app.tz_offset_h', 0), TZL = cfg('app.tz_label', 'UTC');
const AT = cfg('alerts.tv', {}), TV = cfg('tv', {}), SRC = cfg('sources', {}), STORM = cfg('storm', {});
const mvt = ms => new Date(ms + TZH * 3600e3);                     // read with getUTC*: local time (no DST in the Maldives)
const hhmm = ms => { const d = mvt(ms); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); };
function hav(a, b, c, d) { const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2; return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); }
function brg(a, b, c, d) { const y = Math.sin(rad(d - b)) * Math.cos(rad(c)), x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b)); return (deg(Math.atan2(y, x)) + 360) % 360; }
const Q = new URLSearchParams(location.search);
const MOCK = Q.get('mock');
const EMB = Q.get('embed') === 'rot';   // inside the turned frame that keeps phones in landscape (src/live.ts)            // tests only: ?mock=1 reads fixtures from the same paths (routes are faked by the test)

/* ---------------- places ---------------- */
const HP = cfg('home', {}), MALE = { lat: HP.lat, lon: HP.lon }, HN = HP.name || '';
const { ST, SEA, TOUR: STOPS, HUBS, AIRPORTS, HOME: MI, wxURL, seaURL, marineURL, tourURL, hubURL } = window.ATMOS_LIVE_SRC;   // js/live-src.js, shared with the Supabase function
const nearestTo = L => L.reduce((b, p, i) => hav(MALE.lat, MALE.lon, p.lat, p.lon) < b.km ? { i, km: hav(MALE.lat, MALE.lon, p.lat, p.lon) } : b, { i: 0, km: Infinity }).i;
const HA = AIRPORTS[nearestTo(AIRPORTS)] || {};   // the home airport (Velana for Malé)
const HSEA = nearestTo(SEA);                      // the sea point nearest home, for the tide

/* ---------------- data ---------------- */
const D = { wx: null, sea: null, marine: null, tour: null, hubs: null, metar: null, cyc: [], jtwc: null, imd: null, news: [], at: {}, err: {}, updated: 0 };
async function getJSON(url, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (j && j.error) throw new Error(j.reason || 'error'); return j; }
  finally { clearTimeout(t); }
}
async function getData(name, maxAge) {
  if (window.ATMOS_DATA) return window.ATMOS_DATA.get(name, maxAge);   // src/data.ts
  if (!/^https?:$/.test(location.protocol)) return null;
  try { const j = await getJSON('data/' + name + '?t=' + Math.floor(Date.now() / 300e3)); if (maxAge && (!j.at || Date.now() - j.at > maxAge)) return null; return j; } catch (_) { return null; }
}
// Hourly series start at the current hour and daily ones at today, whenever the answer was fetched
function trim(w) {
  const now = Date.now() / 1000, h = w.hourly, d = w.daily;
  if (h && h.time) { const i = Math.max(0, h.time.findIndex(t => t > now - 3600)); if (i > 0) Object.keys(h).forEach(k => Array.isArray(h[k]) && (h[k] = h[k].slice(i))); }
  if (d && d.time) { const i = Math.max(0, d.time.findIndex(t => t > now - 86400)); if (i > 0) Object.keys(d).forEach(k => Array.isArray(d[k]) && (d[k] = d[k].slice(i))); }
  return w;
}
let LJ = null, LJat = 0;
const FRESH = cfg('tv.data_fresh_minutes', 60) * 60e3;   // a prepared copy older than this is passed over for a direct request
async function siteLive() {   // data/latest.json (every 15 min), else the older data/live.json
  if (!LJ || Date.now() - LJat > 4 * 60e3) { LJ = (await getData('latest.json')) || (await getData('live.json')); LJat = Date.now(); if (LJ && LJ.at && Date.now() - LJ.at < FRESH) D.updated = Math.max(D.updated, LJ.at); }
  return LJ;
}
async function loadWx() {
  const sv = await siteLive();
  if (sv && sv.wx && Date.now() - (sv.wxAt || sv.at) < FRESH) { D.wx = sv.wx.map(trim); D.at.wx = sv.wxAt || sv.at; delete D.err.wx; return; }
  try { const j = await getJSON(wxURL()); D.wx = (Array.isArray(j) ? j : [j]).map(trim); D.at.wx = Date.now(); D.updated = Math.max(D.updated, Date.now()); delete D.err.wx; }
  catch (e) {
    D.err.wx = e.message; console.warn('[LIVE] forecast', e);
    if (!D.wx && sv && sv.wx) { D.wx = sv.wx.map(trim); D.at.wx = sv.wxAt || sv.at; }   // an older copy beats nothing
  }
}
async function loadSea() {
  const sv = await siteLive();
  if (sv && sv.sea && Date.now() - (sv.seaAt || sv.at) < FRESH) { D.sea = sv.sea; D.at.sea = sv.seaAt || sv.at; delete D.err.sea; return; }
  try { const j = await getJSON(seaURL()); D.sea = Array.isArray(j) ? j : [j]; D.at.sea = Date.now(); delete D.err.sea; }
  catch (e) { D.err.sea = e.message; console.warn('[LIVE] marine', e); if (!D.sea && sv && sv.sea) D.sea = sv.sea; }
}
async function loadTour() {   // weather at every atoll capital, for the island tour
  const sv = await siteLive();
  if (sv && sv.tour && Date.now() - (sv.tourAt || sv.at) < FRESH) { D.tour = sv.tour; D.at.tour = sv.tourAt || sv.at; return; }
  try { const j = await getJSON(tourURL()); D.tour = Array.isArray(j) ? j : [j]; D.at.tour = Date.now(); }
  catch (e) { console.warn('[LIVE] tour weather', e); if (!D.tour && sv && sv.tour) { D.tour = sv.tour; D.at.tour = sv.tourAt || sv.at; } }
}
async function loadHubs() {   // the four regional hubs for the strip at the bottom
  const sv = await siteLive();
  if (sv && sv.hubs && Date.now() - (sv.hubsAt || sv.at) < FRESH) { D.hubs = sv.hubs; D.at.hubs = sv.hubsAt || sv.at; return; }
  try { const j = await getJSON(hubURL()); D.hubs = Array.isArray(j) ? j : [j]; D.at.hubs = Date.now(); D.updated = Math.max(D.updated, Date.now()); }
  catch (e) { console.warn('[LIVE] hubs', e); if (!D.hubs && sv && sv.hubs) { D.hubs = sv.hubs; D.at.hubs = sv.hubsAt || sv.at; } }
}
async function loadMarine() {   // hourly sea level, swells and wind waves at the sea points (yesterday to two days ahead)
  const sv = await siteLive();
  if (sv && sv.marine && Date.now() - (sv.marineAt || sv.at) < FRESH * 3) { D.marine = [].concat(sv.marine); D.at.marine = sv.marineAt || sv.at; return; }
  try { D.marine = [].concat(await getJSON(marineURL())); D.at.marine = Date.now(); } catch (e) { if (!D.marine) D.err.marine = e.message; }
}
async function loadMetar() {   // airport observations: only in the prepared file (aviationweather.gov allows no browser requests)
  const sv = await siteLive();
  D.metar = sv && sv.metar && Date.now() - (sv.metarAt || 0) < 6 * 3600e3 ? sv.metar : null;
}
const near = (lat, lon) => ({ km: hav(MALE.lat, MALE.lon, lat, lon), dir: compass(brg(MALE.lat, MALE.lon, lat, lon)) });
function imdOk(x) {   // same rule as the dashboard: fresh (under 12 h), not marked ended, and in our part of the ocean
  return x && x.obs && Date.now() - x.obs.t < cfg('storm.fresh_hours', 12) * 3600e3 && !x.end && hav(MALE.lat, MALE.lon, x.obs.lat, x.obs.lon) <= cfg('storm.near_km', 2500) ? x : null;
}
async function loadTropics() {
  const sv = await siteLive(), tr = sv && sv.trop;
  if (tr && Date.now() - (tr.at || 0) < 3 * 3600e3) {
    D.cyc = (tr.systems || []).map(c => Object.assign({}, c, near(c.lat, c.lon))).sort((a, b) => a.km - b.km);
    D.jtwc = tr.jtwc || null; D.imd = imdOk(tr.imd); D.at.cyc = tr.at; return;
  }
  let list = null;
  const gd = await getData('gdacs.json', 3 * 3600e3);
  if (gd && gd.list) list = gd.list;
  else if (SRC.gdacs_events) { try { list = await getJSON(SRC.gdacs_events, 15000); } catch (_) {} }
  const now = Date.now();
  if (list) {
    D.cyc = (list.features || []).map(f => {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates, sd = p.severitydata || {};
      if (!c || !(p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 12 * 3600e3)) return null;
      const lon = +c[0], lat = +c[1], B = STORM.watch_box || [-180, -90, 180, 90]; if (!(lon > B[0] && lon < B[2] && lat > B[1] && lat < B[3])) return null;   // the watch area (Indian Ocean and neighbours)
      return { name: String(p.eventname || p.name || 'Tropical cyclone').replace(/^Tropical Cyclone\s+/i, ''), lat, lon, alert: p.alertlevel || '', wind: num(+sd.severity), unit: sd.severityunit || 'km/h', wtxt: sd.severitytext || '',
        basin: basinOf(lat, lon), ...near(lat, lon), to: Date.parse(p.todate || '') || now };
    }).filter(Boolean).sort((a, b) => a.km - b.km);
    D.at.cyc = now;
  }
  // The latest IMD bulletin about a system near the Maldives, if it is recent
  const b = await getData('bulletins.json');
  const last = b && (b.bulletins || []).slice(-1)[0];
  D.imd = last && last.obs ? imdOk({ obs: last.obs, end: !!last.end || (b.nat || []).some(x => x.end && (x.pub || 0) > last.obs.t) }) : null;
}
function basinOf(lat, lon) {
  if (lat >= 0 && lon >= 40 && lon < 77.5) return 'Arabian Sea';
  if (lat >= 0 && lon >= 77.5 && lon <= 100) return 'Bay of Bengal';
  if (lat < 0 && lon >= 30 && lon <= 115) return 'South Indian Ocean';
  return '';
}
async function loadNews() {
  const j = await getData('feeds.json', 8 * 3600e3); if (!j) return;
  const since = Date.now() - 2 * 864e5, seen = new Set();
  D.news = (j.items || []).filter(i => i.title && (!i.t || i.t > since)).sort((a, b) => (b.t || 0) - (a.t || 0))
    .filter(i => { const k = i.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 14);
}

/* ---------------- weather words and icons ---------------- */
function wmo(c) {
  if (c == null) return ['--', 'cloud'];
  if (c === 0) return ['Clear', 'clear'];
  if (c === 1) return ['Mainly clear', 'clear'];
  if (c === 2) return ['Partly cloudy', 'partly'];
  if (c === 3) return ['Overcast', 'cloud'];
  if (c === 45 || c === 48) return ['Mist', 'fog'];
  if (c >= 51 && c <= 57) return ['Drizzle', 'drizzle'];
  if (c === 61 || c === 66) return ['Light rain', 'drizzle'];
  if (c === 63) return ['Rain', 'rain'];
  if (c === 65 || c === 67) return ['Heavy rain', 'heavy'];
  if (c === 80) return ['Showers', 'rain'];
  if (c === 81) return ['Heavy showers', 'heavy'];
  if (c === 82) return ['Torrential showers', 'heavy'];
  if (c >= 95) return ['Thunderstorms', 'thunder'];
  return ['Cloudy', 'cloud'];
}
const SUN = '<g class="i-sun"><circle cx="32" cy="32" r="11" fill="#fcd34d"/><g class="i-rays" stroke="#fcd34d" stroke-width="3.2" stroke-linecap="round">' +
  [0, 45, 90, 135, 180, 225, 270, 315].map(a => { const x = Math.cos(rad(a)), y = Math.sin(rad(a)); return `<line x1="${32 + x * 16}" y1="${32 + y * 16}" x2="${32 + x * 22}" y2="${32 + y * 22}"/>`; }).join('') + '</g></g>';
const MOON = '<path d="M40 14a17 17 0 1 0 12 28 14 14 0 0 1-12-28z" fill="#c7d2fe"/>';
const CLOUD = (x = 0, y = 0, f = '#e2e8f0', s = 1) => `<path transform="translate(${x} ${y}) scale(${s})" d="M18 46h28a10 10 0 0 0 0-20 14 14 0 0 0-27-3 11 11 0 0 0-1 23z" fill="${f}"/>`;
function icon(kind, day = true, cls = '') {
  const orb = day ? SUN : MOON; let b = '';
  if (kind === 'clear') b = orb;
  else if (kind === 'partly') b = `<g transform="translate(-8 -8) scale(.8)">${orb}</g>` + CLOUD(4, 6, '#e2e8f0', .92);
  else if (kind === 'cloud') b = CLOUD(-8, -4, '#94a3b8', .9) + CLOUD(2, 2, '#e2e8f0', .95);
  else if (kind === 'fog') b = CLOUD(0, -6, '#cbd5e1') + '<g stroke="#94a3b8" stroke-width="3" stroke-linecap="round"><line x1="14" y1="50" x2="50" y2="50"/><line x1="18" y1="57" x2="46" y2="57"/></g>';
  else {
    const n = kind === 'drizzle' ? 3 : kind === 'rain' ? 4 : 6, col = kind === 'thunder' ? '#94a3b8' : '#cbd5e1';
    b = CLOUD(0, -8, kind === 'heavy' || kind === 'thunder' ? '#64748b' : col);
    b += '<g class="i-drops" stroke="#60a5fa" stroke-width="2.6" stroke-linecap="round">' + [...Array(n)].map((_, i) => { const x = 18 + i * (28 / Math.max(1, n - 1)); return `<line style="animation-delay:${(i * .17).toFixed(2)}s" x1="${x}" y1="44" x2="${x - 3}" y2="${kind === 'drizzle' ? 49 : 53}"/>`; }).join('') + '</g>';
    if (kind === 'thunder') b += '<path class="i-bolt" d="M34 38l-8 12h7l-3 10 11-14h-7l4-8z" fill="#facc15"/>';
  }
  return `<svg class="wxi ${cls}" viewBox="0 0 64 64" aria-hidden="true">${b}</svg>`;
}
function seaState(h) {
  if (num(h) == null) return '--';
  return h < 0.1 ? 'Calm' : h < 0.5 ? 'Smooth' : h < 1.25 ? 'Slight' : h < 2.5 ? 'Moderate' : h < 4 ? 'Rough' : h < 6 ? 'Very rough' : 'High';
}
// For speedboat and dhoni trips between atolls: waves (m) and wind (kt) together
function seaTrip(h, kt) {
  if (num(h) == null) return null;
  const w = num(kt) || 0;
  return h >= 2.5 || w >= 25 ? ['Rough seas', 'rough'] : h >= 1.25 || w >= 17 ? ['Moderate seas', 'mod'] : ['Calm seas', 'calm'];
}
const ft = m => num(m) == null ? SKH : Math.round(m * 3.281 * 10) / 10;
function beaufort(kt) {
  if (num(kt) == null) return '';
  const B = [1, 3, 6, 10, 16, 21, 27, 33, 40, 47, 55, 63], W = ['Calm', 'Light air', 'Light breeze', 'Gentle breeze', 'Moderate breeze', 'Fresh breeze', 'Strong breeze', 'Near gale', 'Gale', 'Strong gale', 'Storm', 'Violent storm', 'Hurricane force'];
  let i = 0; while (i < B.length && kt >= B[i]) i++; return W[i];
}
const cur = i => D.wx && D.wx[i] && D.wx[i].current || null;
const IMDCAT = { D: 'Depression', DD: 'Deep depression', CS: 'Cyclonic storm', SCS: 'Severe cyclonic storm', VSCS: 'Very severe cyclonic storm', ESCS: 'Extremely severe cyclonic storm', SUCS: 'Super cyclonic storm' };
const imdCat = c => IMDCAT[String(c || '').toUpperCase()] || c || 'Tropical system';

/* ---------------- scene renderers ---------------- */
function renderNow() {
  const c = cur(MI), w = D.wx && D.wx[MI]; if (!c) { if (D.err.wx) $('nowC').textContent = 'Weather data is unavailable right now, retrying shortly'; return; }
  const [txt, k] = wmo(c.weather_code), day = !!c.is_day;
  $('nowIco').innerHTML = icon(k, day, 'big'); $('nowT').innerHTML = r0(c.temperature_2m); $('nowC').textContent = txt;
  $('nowF').innerHTML = `Feels like ${r0(c.apparent_temperature)}°C · model time ${hhmm((c.time || Date.now() / 1000) * 1000)} ${TZL}`;
  const vm = metarOf(HA.icao), qnh = vm && num(vm.qnh) != null;
  const d = w.daily || {}, tile = (l, v, s = '') => `<div class="nk"><div class="nl">${l}</div><div class="nv">${v}</div><div class="ns">${s}</div></div>`;
  $('nowGrid').innerHTML = [
    tile('Wind', `${r0(c.wind_speed_10m)} kt`, `from ${compass(c.wind_direction_10m)} · ${beaufort(c.wind_speed_10m)}`),
    tile('Gusts', `${r0(c.wind_gusts_10m)} kt`, 'peak today ' + r0((d.wind_gusts_10m_max || [])[0]) + ' kt'),
    tile('Humidity', `${r0(c.relative_humidity_2m)}%`, `cloud ${r0(c.cloud_cover)}%`),
    qnh ? tile('Pressure', `${vm.qnh} hPa`, `QNH at ${esc(HA.name)}, ${hhmm(vm.t)} ${TZL}`) : tile('Pressure', `${r0(c.pressure_msl)} hPa`, 'sea level'),
    tile('Rain today', `${r1((d.precipitation_sum || [])[0])} mm`, `chance ${r0((d.precipitation_probability_max || [])[0])}%`),
    tile('Sunset', hhmm((d.sunset || [0])[0] * 1000), `sunrise ${hhmm((d.sunrise || [0])[0] * 1000)} · UV max ${r0((d.uv_index_max || [])[0])}`)
  ].join('');
}
function renderAtolls() {
  if (!D.wx) return;
  $('atlGrid').innerHTML = ST.map((s, i) => {
    const c = cur(i); if (!c) return '';
    const [txt, k] = wmo(c.weather_code), d = D.wx[i].daily || {};
    return `<div class="atl${i === MI ? ' me' : ''}" style="--i:${i}"><div class="an"><b>${esc(s.name)}</b><span>${esc(s.atoll)}</span></div>${icon(k, !!c.is_day)}
      <div class="at">${r0(c.temperature_2m)}°</div><div class="aw mono">${compass(c.wind_direction_10m)} ${r0(c.wind_speed_10m)} kt</div><div class="ar">${esc(txt)} · ${r0((d.precipitation_probability_max || [])[0])}% rain today</div></div>`;
  }).join('');
}
function dial(dirFrom, kt, gust) {
  const ticks = [...Array(72)].map((_, i) => { const a = rad(i * 5 - 90), L = i % 18 === 0 ? 12 : i % 2 === 0 ? 7 : 4; return `<line x1="${100 + Math.cos(a) * 88}" y1="${100 + Math.sin(a) * 88}" x2="${100 + Math.cos(a) * (88 - L)}" y2="${100 + Math.sin(a) * (88 - L)}"/>`; }).join('');
  const lab = ['N', 'E', 'S', 'W'].map((t, i) => { const a = rad(i * 90 - 90); return `<text x="${100 + Math.cos(a) * 66}" y="${100 + Math.sin(a) * 66 + 5}">${t}</text>`; }).join('');
  const g = Math.min(1, (gust || 0) / 60), arc = 2 * Math.PI * 94 * g;
  return `<circle cx="100" cy="100" r="94" class="d-gtrack"/><circle cx="100" cy="100" r="94" class="d-gust" stroke-dasharray="${arc} 999" transform="rotate(-90 100 100)"/>
    <g class="d-ticks">${ticks}</g><g class="d-lab">${lab}</g>
    <g class="d-arrow" style="transform:rotate(${(dirFrom || 0) + 180}deg)"><path d="M100 30l12 26h-8v52h-8V56h-8z"/></g>`;
}
function renderSea() {
  const c = cur(MI);
  if (c) { $('windDial').innerHTML = dial(c.wind_direction_10m, c.wind_speed_10m, c.wind_gusts_10m); $('windKt').innerHTML = r0(c.wind_speed_10m); $('windDir').innerHTML = `from ${compass(c.wind_direction_10m)} · gusts ${r0(c.wind_gusts_10m)} kt`; }
  if (!D.sea) return;
  $('seaCards').innerHTML = SEA.map((p, i) => {
    const s = D.sea[i] && D.sea[i].current, dmax = D.sea[i] && D.sea[i].daily && D.sea[i].daily.wave_height_max, hb = D.hubs && D.hubs[i] && D.hubs[i].current, kt = hb && hb.wind_speed_10m;
    if (!s) return `<div class="sc"><div class="sn">${esc(p.name)}</div><div class="ss">Marine data unavailable here right now</div></div>`;
    const b = seaTrip(s.wave_height, kt);
    return `<div class="sc ${b ? b[1] : ''}" style="--i:${i}"><div class="sn">${esc(p.name)}</div>
      <div class="sv">${r1(s.wave_height)} m <small>${ft(s.wave_height)} ft</small>${b ? `<span class="sea-b ${b[1]}">${b[0]}</span>` : ''}</div>
      <div class="ss mono">Swell ${r1(s.swell_wave_height)} m · ${r0(s.swell_wave_period)} s from ${compass(s.swell_wave_direction)}${num(kt) != null ? ` · wind ${r0(kt)} kt` : ''}</div>
      <div class="ss mono">Sea ${r1(s.sea_surface_temperature)}°C · up to ${r1(Math.max(...(dmax || [NaN]).filter(num)))} m in 48 h</div></div>`;
  }).join('');
}
/* ---------------- the moon and the sun: NASA pictures drawn as globes ----------------
   Moon: NASA's CGI Moon Kit colour map (LRO, 2025), wrapped on a sphere and lit for the real phase (SunCalc), with the
   moon's own way of reflecting light (Lommel-Seeliger), so the full moon stays bright to its edge. The kit's LOLA height
   map tilts the light on every crater wall, rim and mountain, so craters cast light and shade, most of all near the line
   between day and night. Sun: the latest SDO/HMI picture from the build. All public domain; the build fetches them
   (vite.config.ts), and if this site's copy is missing the GitHub Pages copy is tried. Without them a plain moon and sun
   are drawn. Settings (atmos_settings tv): moon_real_sky (true: no moon when it is below the horizon), moon_place
   ([lat, lon], default home), space_hd_px (2048: the moon map's width on TVs; phones use 1024), moon_relief (.6: how
   strongly the height map shades craters, 0 = flat; the relief is drawn deeper than the real moon so it reads on a
   screen), moon_contrast (1.15: the colour map's contrast, 1 = as NASA made it). */
const SPC = { t: 0, px: null, px2: null, w: 0, h: 0, hpx: null, hw: 0, hh: 0, sun: null, cache: new Map(), onload: null };
const SPACE_MIRROR = 'https://xiumman.github.io/atmos-mv/';
function spaceImg(f, done) {   // this site's copy first, then the GitHub Pages copy (it sends CORS headers, so pixels can be read)
  const m = new Image(); m.decoding = 'async'; let back = /github\.io$/.test(location.hostname);
  m.onload = () => done(m);
  m.onerror = () => { if (back) return; back = true; m.crossOrigin = 'anonymous'; m.src = SPACE_MIRROR + f; };
  m.src = f + '?v=__BUILD__';
}
function spacePixels(m, w) {
  const h = w / 2, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0, w, h);
  try { return x.getImageData(0, 0, w, h).data; } catch (_) { return null; }
}
function spaceLoad() {
  if (SPC.t) return; SPC.t = 1;
  spaceImg('img/space/moon.jpg', m => { const w = Math.min(m.width, PHONE() ? 1024 : (TV.space_hd_px || 2048)), d = spacePixels(m, w);
    if (d) { SPC.px = d; SPC.w = w; SPC.h = w / 2; SPC.px2 = spacePixels(m, w / 4); SPC.cache.clear(); } if (SPC.onload) SPC.onload(); });
  spaceImg('img/space/moon_height.jpg', m => { const w = Math.min(m.width, 1024), d = spacePixels(m, w); if (!d) return;
    const g = new Uint8Array(w * w / 2); for (let i = 0; i < g.length; i++) g[i] = d[i * 4];   // grey: one channel is enough
    SPC.hpx = g; SPC.hw = w; SPC.hh = w / 2; SPC.cache.clear(); if (SPC.onload) SPC.onload(); });
  spaceImg('img/space/sun.jpg', s => { SPC.sun = s; SPC.cache.clear(); });
}
const MPL = () => { const p = TV.moon_place; return Array.isArray(p) && p.length === 2 ? { lat: +p[0], lon: +p[1] } : MALE; };
function moonNow(d = new Date()) {
  const S = window.SunCalc; if (!S) return null;
  const il = S.getMoonIllumination(d), P = MPL(), pos = S.getMoonPosition(d, P.lat, P.lon);
  return { f: il.fraction, p: il.phase, ang: il.angle, z: il.angle - pos.parallacticAngle, alt: pos.altitude, wax: il.phase < .5 };
}
const PHASES = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
const phaseName = p => PHASES[Math.floor(((p + 1 / 16) % 1) * 8)];
// The moon as a globe, S pixels across. ph: phase 0..1 (0 new, .5 full). a: where the lit side points on screen
// (radians; 0 right, PI left, y down). The result is cached by size, phase and angle.
function moonGlobe(S, ph, a) {
  S = Math.max(8, Math.round(S)); const key = `${S}|${ph.toFixed(3)}|${a.toFixed(2)}|${SPC.px ? 1 : 0}${SPC.hpx ? 1 : 0}`;
  let cv = SPC.cache.get(key); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = cv.height = S;
  const x = cv.getContext('2d'), id = x.createImageData(S, S), o = id.data, r = S / 2;
  const e = ph * 2 * Math.PI, sn = Math.abs(Math.sin(e)), Lx = Math.cos(a) * sn, Ly = Math.sin(a) * sn, Lz = -Math.cos(e);
  const T = SPC.px, T2 = SPC.px2, tw = SPC.w, th = SPC.h, PI2 = 2 * Math.PI;
  const H = SPC.hpx, hw = SPC.hw, hh = SPC.hh;
  // relief: a height step of one grey level per texel tilts the surface by bump/255 of a radian-ish; smaller globes get
  // less, so a thumbnail doesn't turn to noise
  const bump = H ? (TV.moon_relief ?? .6) * Math.min(1, S / 300) * (.3 + .7 * sn) * hw / 64 : 0;   // a full moon, lit from behind us, shows little shade
  const con = TV.moon_contrast ?? 1.15, mid = 118;
  for (let j = 0; j < S; j++) {
    const ny = (j + .5 - r) / r;
    for (let i = 0; i < S; i++) {
      const nx = (i + .5 - r) / r, q = nx * nx + ny * ny; if (q > 1) continue;
      const nz = Math.sqrt(1 - q), lon = Math.atan2(nx, nz), lat = Math.asin(-ny);
      let mx = nx, my = ny, mz = nz;
      if (bump) {   // tilt the normal by the height map's slope east and north
        const cl = Math.max(.3, Math.sqrt(nx * nx + nz * nz)), sl = -ny, so = nx / cl, co = nz / cl;
        const fu = (lon / PI2 + .5) * hw, fv = (.5 - lat / Math.PI) * hh;
        const u = Math.min(hw - 1, fu | 0), v = Math.min(hh - 1, fv | 0), u0 = (u + hw - 1) % hw, u1 = (u + 1) % hw;
        const v0 = Math.max(0, v - 1), v1 = Math.min(hh - 1, v + 1);
        const gE = (H[v * hw + u1] - H[v * hw + u0]) * .5 / cl, gN = (H[v0 * hw + u] - H[v1 * hw + u]) * .5;
        const k = bump / 255 * Math.min(1, nz / .45);   // fade the relief out towards the edge, where the height map is squeezed
        // east = (cos lon, 0, -sin lon); north = (-sin lat sin lon, -cos lat, -sin lat cos lon)
        mx -= k * (gE * co - gN * sl * so); my -= k * (-gN * cl); mz -= k * (-gE * so - gN * sl * co);
        const n = 1 / Math.sqrt(mx * mx + my * my + mz * mz); mx *= n; my *= n; mz *= n;
      }
      const mu0 = mx * Lx + my * Ly + mz * Lz;
      let L = mu0 > 0 ? Math.min(1.25, 2 * mu0 / (mu0 + nz + 1e-3)) : 0;
      L *= Math.min(1, Math.max(0, (mu0 + .015) / .07));   // a soft line between day and night
      if (bump) { const g = nx * Lx + ny * Ly + nz * Lz; L *= Math.min(1, Math.max(0, (g + .07) / .1)); }   // peaks catch the sun just past the line, not deep in the night
      L = L * 1.32 + (TV.moon_earthshine ?? .09);           // earthshine on the dark side
      let R = 168, G = 166, B = 160;
      if (T) {   // near the edge the map is squeezed, so blend in a smaller, smoother copy there instead of sparkling pixels
        const fu = lon / PI2 + .5, fv = .5 - lat / Math.PI, u = Math.min(tw - 1, (fu * tw) | 0), v = Math.min(th - 1, (fv * th) | 0), k = (v * tw + u) * 4;
        R = T[k]; G = T[k + 1]; B = T[k + 2];
        if (T2 && nz < .4) { const w2 = tw >> 2, h2 = th >> 2, k2 = (Math.min(h2 - 1, (fv * h2) | 0) * w2 + Math.min(w2 - 1, (fu * w2) | 0)) * 4, f = Math.min(1, (.4 - nz) / .25);
          R += (T2[k2] - R) * f; G += (T2[k2 + 1] - G) * f; B += (T2[k2 + 2] - B) * f; }
        R = mid + (R - mid) * con; G = mid + (G - mid) * con; B = mid + (B - mid) * con; }
      const p = (j * S + i) * 4, edge = Math.min(1, (1 - Math.sqrt(q)) * r * 1.4);
      o[p] = Math.max(0, Math.min(255, R * L)); o[p + 1] = Math.max(0, Math.min(255, G * L)); o[p + 2] = Math.max(0, Math.min(255, B * L * 1.02)); o[p + 3] = 255 * edge;
    }
  }
  x.putImageData(id, 0, 0);
  if (SPC.cache.size > 40) SPC.cache.delete(SPC.cache.keys().next().value);
  SPC.cache.set(key, cv); return cv;
}
// the lit side's direction as seen in the sky here: SunCalc gives the bright limb's angle from the zenith, anticlockwise
const skyLimb = m => Math.atan2(-Math.cos(m.z), -Math.sin(m.z));
function sunDisc(S) {
  S = Math.max(8, Math.round(S)); const key = `sun|${S}|${SPC.sun ? 1 : 0}`; let cv = SPC.cache.get(key); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'), r = S / 2;
  x.beginPath(); x.arc(r, r, r, 0, 7); x.clip();
  if (SPC.sun) { const k = TV.sun_disc_ratio || .941, D = S / k; x.drawImage(SPC.sun, r - D / 2, r - D / 2, D, D);
    // the picture is the sun's deep orange in the telescope's filter: lift it towards the white-gold it looks through air,
    // keeping its spots and its darker edge
    try { const d = x.getImageData(0, 0, S, S), o = d.data, w = TV.sun_whiten ?? .65;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = ((i - r) ** 2 + (j - r) ** 2) / (r * r); if (q > 1) continue; const a = w * (1 - .45 * q), k = (j * S + i) * 4;
        o[k] += (255 - o[k]) * a; o[k + 1] += (250 - o[k + 1]) * a; o[k + 2] += (225 - o[k + 2]) * a * .9; }
      x.putImageData(d, 0, 0); } catch (_) {} }
  else { const g = x.createRadialGradient(r, r, 0, r, r, r); g.addColorStop(0, '#fffbe8'); g.addColorStop(.75, '#ffd77a'); g.addColorStop(1, '#f59e0b'); x.fillStyle = g; x.fillRect(0, 0, S, S); }
  SPC.cache.set(key, cv); return cv;
}

/* the moon phase scene: the moon tonight as a globe, its phase, moonrise and moonset, and the next four main phases.
   All calculated (SunCalc) for TV.moon_place, default home. The Islamic date is calculated (Umm al-Qura); the
   official month in the Maldives starts with the moon sighting, so it can differ by a day. */
function moonEvents(t0, days = 31) {   // the next new moon, first quarter, full moon and last quarter after t0
  const S = window.SunCalc, ph = t => S.getMoonIllumination(new Date(t)).phase, out = [];
  [0, .25, .5, .75].forEach(k => {
    const f = t => ((ph(t) - k + 1.5) % 1) - .5;
    let a = t0, fa = f(a);
    for (let t = t0 + 3 * 3600e3; t < t0 + days * 864e5; t += 3 * 3600e3) {
      const ft = f(t); if (fa < 0 && ft >= 0 && ft - fa < .2) { let lo = t - 3 * 3600e3, hi = t; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; } out.push({ k, t: hi }); break; }
      a = t; fa = ft;
    }
  });
  return out.sort((x, y) => x.t - y.t);
}
function moonRiseSet(t0) {   // the next moonrise and moonset after t0, within 30 hours
  const S = window.SunCalc, P = MPL(), h0 = .133 * Math.PI / 180, alt = t => S.getMoonPosition(new Date(t), P.lat, P.lon).altitude - h0, res = {};
  let a = t0, fa = alt(a);
  for (let t = t0 + 600e3; t < t0 + 30 * 3600e3 && !(res.rise && res.set); t += 600e3) {
    const ft = alt(t);
    if ((fa < 0) !== (ft < 0)) { let lo = a, hi = t; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if ((alt(m) < 0) === (fa < 0)) lo = m; else hi = m; } res[fa < 0 ? 'rise' : 'set'] = res[fa < 0 ? 'rise' : 'set'] || hi; }
    a = t; fa = ft;
  }
  return res;
}
const dayMon = t => { const d = mvt(t); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
function hijri(t) { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TV.moon_tz || 'Indian/Maldives' }).format(new Date(t)); } catch (_) { return ''; } }
function renderMoon() {
  spaceLoad(); SPC.onload = () => { const s = SCENES[si]; if (s && s.dataset.scene === 'moon') renderMoon(); };
  const m = moonNow(), cv = $('moonCv'); if (!m || !cv) { $('moonN').textContent = 'Moon data unavailable'; return; }
  const now = Date.now(), r = Math.min(2, devicePixelRatio || 1), box = cv.getBoundingClientRect(), S = Math.round(Math.max(120, box.width || 300) * r);
  cv.width = cv.height = S; const x = cv.getContext('2d'); x.drawImage(moonGlobe(S, m.p, m.wax ? 0 : Math.PI), 0, 0);
  const age = m.p * 29.53, rs = moonRiseSet(now), ev = moonEvents(now), up = m.alt > 0, H = hijri(now);
  $('moonK').textContent = `Moon tonight · ${HN || 'Maldives'}`;
  $('moonN').textContent = phaseName(m.p);
  $('moonS').textContent = `${m.wax ? 'Growing towards full moon' : 'Shrinking towards new moon'}${H ? ` · ${H} (calculated)` : ''}`;
  const card = (k, v, s, i) => `<div class="sc" style="--i:${i}"><div class="sn">${k}</div><div class="sv">${v}</div><div class="ss">${s}</div></div>`;
  $('moonCards').innerHTML = [
    card('Lit', `${Math.round(m.f * 100)}%`, 'of the face we see', 0),
    card('Age', `${age.toFixed(1)} d`, 'days since new moon', 1),
    card('Moonrise', rs.rise ? hhmm(rs.rise) : '—', rs.rise ? `${dayMon(rs.rise)} ${TZL}` : 'not in the next day', 2),
    card('Moonset', rs.set ? hhmm(rs.set) : '—', rs.set ? `${dayMon(rs.set)} ${TZL}` : 'not in the next day', 3)
  ].join('');
  const PN = { 0: 'New moon', .25: 'First quarter', .5: 'Full moon', .75: 'Last quarter' }, mr = Math.round(r * 60);
  $('moonStrip').innerHTML = ev.map((e, i) => `<div class="mp" style="--i:${i + 4}"><canvas data-k="${e.k}"></canvas><div><b>${PN[e.k]}</b><span>${dayMon(e.t)}</span><span>${hhmm(e.t)} ${TZL}</span></div></div>`).join('');
  $('moonStrip').querySelectorAll('canvas').forEach(c => { const k = +c.dataset.k; c.width = c.height = mr; c.getContext('2d').drawImage(moonGlobe(mr, k === 0 ? .03 : k, k < .5 ? 0 : Math.PI), 0, 0); });
  $('moonCr').textContent = `${up ? 'The moon is above the horizon now. ' : ''}Calculated for ${HN || 'the Maldives'}. Moon maps: NASA LRO and LOLA / Scientific Visualization Studio.`;
}

/* airport observations (METAR) */
const metarOf = id => { const m = D.metar && D.metar.find(x => x.icao === id); return m && m.t && Date.now() - m.t < cfg('alerts.tv.metar_fresh_hours', 3) * 3600e3 ? m : null; };
const WXW = { DZ: 'drizzle', RA: 'rain', SH: 'showers', TS: 'thunderstorm', BR: 'mist', HZ: 'haze', FG: 'fog', SQ: 'squalls', FU: 'smoke', DU: 'dust', GR: 'hail', GS: 'small hail', UP: 'precipitation' };
function wxWords(code) {   // "-SHRA" → "light rain showers", "VCTS" → "thunderstorm nearby"
  return String(code || '').split(/\s+/).filter(Boolean).map(g => {
    let t = g, pre = '', post = '';
    if (t[0] === '-') { pre = 'light '; t = t.slice(1); } else if (t[0] === '+') { pre = 'heavy '; t = t.slice(1); }
    if (t.startsWith('VC')) { post = ' nearby'; t = t.slice(2); }
    const parts = t.match(/.{2}/g) || [], w = parts.map(x => WXW[x]).filter(Boolean);
    if (parts[0] === 'SH' && w.length > 1) return pre + w.slice(1).join(' and ') + ' showers' + post;
    if (parts[0] === 'TS' && w.length > 1) return pre + 'thunderstorm with ' + w.slice(1).join(' and ') + post;
    return pre + w.join(' ') + post;
  }).filter(Boolean).join(', ');
}
const COVER = { FEW: 'few clouds', SCT: 'scattered clouds', BKN: 'broken cloud', OVC: 'overcast', SKC: 'clear sky', CLR: 'clear sky', NSC: 'no significant cloud', CAVOK: 'ceiling and visibility OK' };
function renderMetar() {
  if (!D.metar) { $('mtGrid').innerHTML = `<div class="mt-none">Airport reports are not in yet. They come from aviationweather.gov with each 15-minute update.</div>`; return; }
  $('mtGrid').innerHTML = AIRPORTS.map((a, i) => {
    const m = metarOf(a.icao);
    if (!m) return `<div class="mt off" style="--i:${i}"><div class="mt-h"><b>${esc(a.name)}</b><span class="mono">${a.icao}</span></div><div class="mt-n">No recent report</div></div>`;
    const wind = m.wspd === 0 ? 'Calm' : `${m.wdir === 'VRB' ? 'Variable' : compass(m.wdir)} ${r0(m.wspd)} kt${m.wgst ? ` <em>gusts ${m.wgst}</em>` : ''}`;
    const sky = wxWords(m.wx) || COVER[m.cover] || '';
    return `<div class="mt${m.wgst >= 25 || /TS|\+/.test(m.wx) ? ' warn' : ''}" style="--i:${i}"><div class="mt-h"><b>${esc(a.name)}</b><span class="mono">${a.icao} · ${hhmm(m.t)} ${TZL}</span></div>
      <div class="mt-g"><span><i>Wind</i>${wind}</span><span><i>Visibility</i>${m.vis == null ? SKH : m.visPlus ? '10 km+' : r1(m.vis) + ' km'}</span>
      <span><i>QNH</i>${m.qnh == null ? SKH : m.qnh + ' hPa'}</span><span><i>Temp / dew</i>${r0(m.temp)}° / ${r0(m.dewp)}°</span></div>
      ${sky ? `<div class="mt-w">${esc(sky[0].toUpperCase() + sky.slice(1))}</div>` : ''}<div class="mt-raw mono">${esc(m.raw)}</div></div>`;
  }).join('');
}
/* the regional strip: four hubs, north to south */
function renderHubs() {
  if (!D.hubs) return;
  $('hubs').innerHTML = HUBS.map((h, i) => {
    const c = D.hubs[i] && D.hubs[i].current; if (!c) return `<div class="hub"><b>${esc(h.name)}</b><span class="hr">${esc(h.region)}</span></div>`;
    const s = D.sea && D.sea[h.sea] && D.sea[h.sea].current, b = s && seaTrip(s.wave_height, c.wind_speed_10m);
    return `<div class="hub">${icon(wmo(c.weather_code)[1], !!c.is_day)}<div class="hb"><div class="hn"><b>${esc(h.name)}</b><span class="hr">${esc(h.region)}</span></div>
      <div class="hv"><span class="ht">${r0(c.temperature_2m)}°</span><span class="hw mono">${compass(c.wind_direction_10m)} ${r0(c.wind_speed_10m)} kt</span>${b ? `<span class="sea-b ${b[1]}" title="${b[0]}">${b[0].split(' ')[0]}</span>` : ''}</div></div></div>`;
  }).join('');
}
/* calm, advisory (amber) or warning (red): drives the status badge, the chyron colour and the ticker */
function alertState() {
  const red = [], amb = [];
  D.cyc.forEach(c => { if (c.km < AT.cyclone_red_km) red.push(`Tropical cyclone ${c.name} ${Math.round(c.km)} km ${c.dir} of ${HN}`); else if (c.km < AT.cyclone_amber_km) amb.push(`Tropical system ${c.name} ${Math.round(c.km).toLocaleString()} km ${c.dir}`); });
  if (D.imd) { const k = hav(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon), cs = /^(CS|SCS|VSCS|ESCS|SUCS)$/i.test(D.imd.obs.cat || ''); (cs && k < AT.imd_red_km ? red : amb).push(`IMD: ${imdCat(D.imd.obs.cat).toLowerCase()} ${Math.round(k).toLocaleString()} km away`); }
  (D.wx || []).forEach((w, i) => { const g = ((w.daily || {}).wind_gusts_10m_max || [])[0], r = ((w.daily || {}).precipitation_sum || [])[0];
    if (g >= AT.gust_red_kt) red.push(`Gusts to ${Math.round(g)} kt at ${ST[i].name}`); else if (g >= AT.gust_amber_kt) amb.push(`Strong gusts at ${ST[i].name}`);
    if (r >= AT.rain_amber_mm) amb.push(`Heavy rain at ${ST[i].name}`); });
  (D.sea || []).forEach((s, i) => { const m = Math.max(...((s.daily && s.daily.wave_height_max) || []).filter(num)); if (m >= AT.wave_red_m) red.push(`Very rough seas ${SEA[i].name.split(' · ')[0].toLowerCase()}`); else if (m >= AT.wave_amber_m) amb.push(`Rough seas ${SEA[i].name.split(' · ')[0].toLowerCase()}`); });
  (D.metar || []).forEach(m => { if (!m.t || Date.now() - m.t > AT.metar_fresh_hours * 3600e3) return; if (m.wgst >= AT.metar_gust_red_kt) red.push(`Gusts of ${m.wgst} kt observed at ${m.name}`); else if (/TS|SQ/.test(m.wx)) amb.push(`Thunderstorm at ${m.name}`); });
  return red.length ? { lvl: 'red', why: red } : amb.length ? { lvl: 'amber', why: amb } : { lvl: 'calm', why: [] };
}
function applyAlert() {
  const a = alertState(), b = document.body;
  b.classList.toggle('al-amber', a.lvl === 'amber'); b.classList.toggle('al-red', a.lvl === 'red');
  $('tvStatusT').textContent = a.lvl === 'red' ? 'WARNING · ' + a.why[0] : a.lvl === 'amber' ? 'ADVISORY · ' + a.why[0] + (a.why.length > 1 ? ` +${a.why.length - 1}` : '') : D.wx ? 'Calm conditions' : 'Checking conditions';
  return a;
}
function render24() {   // three bands on one shared time axis: temperature, chance of rain, wind
  const w = D.wx && D.wx[MI], h = w && w.hourly, svg = $('h24Chart'); if (!h || !h.time || !svg) return;
  const [W, H] = fitSvg(svg), now = Date.now() - 3600e3, ft = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  ft.setAttribute('class', 'h-time'); svg.appendChild(ft); const fs = parseFloat(getComputedStyle(ft).fontSize) || 14; ft.remove();   // the size the time labels are drawn at
  const s0 = Math.max(0, h.time.findIndex(t => t * 1000 >= now)), n = Math.min(25, h.time.length - s0); if (n < 4) return;
  const at = (k, i) => (h[k] || [])[s0 + i], T = [...Array(n)].map((_, i) => at('temperature_2m', i));
  const L = fs * 1.4, R = fs * 1.4, cw = (W - L - R) / (n - 1), X = i => L + i * cw;
  const every = cw * 3 >= fs * 4.6 ? 3 : 6, lab = i => i % every === 0;
  const icS = Math.min(fs * 3, cw * every * .7), timeH = fs * 2.1, icH = icS + fs * .3, bt = fs * 1.6, aS = fs * 1.05, windH = bt + aS * 2 + fs * 2.8;
  const rest = H - timeH - icH - windH, b1 = [icH, icH + rest * (W > H * 1.6 ? .45 : .54)], b2 = [b1[1], icH + rest], b3 = [b2[1], H - timeH];
  // temperature: a smooth line that never overshoots between hours (monotone cubic)
  const ok = T.filter(num), lo = Math.min(...ok) - .6, hi = Math.max(...ok) + .6, ty0 = b1[0] + bt + fs * 1.8, ty1 = b1[1] - fs * .8;
  const Y = t => ty1 - (t - lo) / Math.max(1, hi - lo) * (ty1 - ty0), P = T.map((t, i) => [X(i), Y(num(t) == null ? (lo + hi) / 2 : t)]);
  const m = P.map((p, i) => i === 0 ? (P[1][1] - p[1]) / cw : i === n - 1 ? (p[1] - P[n - 2][1]) / cw : (() => { const a = (p[1] - P[i - 1][1]) / cw, b = (P[i + 1][1] - p[1]) / cw; return a * b <= 0 ? 0 : 2 / (1 / a + 1 / b); })());
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 1; i < n; i++) { const [x0, y0] = P[i - 1], [x1, y1] = P[i]; d += ` C${(x0 + cw / 3).toFixed(1)} ${(y0 + m[i - 1] * cw / 3).toFixed(1)} ${(x1 - cw / 3).toFixed(1)} ${(y1 - m[i] * cw / 3).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`; }
    let o = `<defs><linearGradient id="h24g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fb923c" stop-opacity=".38"/><stop offset="1" stop-color="#fb923c" stop-opacity="0"/></linearGradient></defs>`;
  // grid: a faint line at each labelled hour, a dashed one at midnight with the new day's name
  for (let i = 0; i < n; i++) {
    const dt = mvt(at('time', i) * 1000);
    if (lab(i)) o += `<line class="h-grid" x1="${X(i)}" x2="${X(i)}" y1="${b1[0] + bt}" y2="${b3[1]}"/>`;
    if (i && dt.getUTCHours() === 0) o += `<line class="h-mid" x1="${X(i)}" x2="${X(i)}" y1="${b1[0]}" y2="${b3[1]}"/><text class="h-midl" x="${X(i) + fs * .4}" y="${b1[0] + bt * .7}">${DAYS[dt.getUTCDay()].toUpperCase()}</text>`;
  }
  [b2[0], b3[0]].forEach(y => o += `<line class="h-sep" x1="${L - fs}" x2="${W - R + fs}" y1="${y}" y2="${y}"/>`);
  o += `<text class="h-band" x="${L - fs * .6}" y="${b1[0] + bt * .7}">Temperature °C</text><text class="h-band" x="${L - fs * .6}" y="${b2[0] + bt * .8}">Chance of rain</text><text class="h-band" x="${L - fs * .6}" y="${b3[0] + bt * .8}">Wind, knots</text>`;
  o += `<path class="h-ta" d="${d} L${X(n - 1)} ${b1[1]} L${X(0)} ${b1[1]} Z" fill="url(#h24g)"/><path class="h-tl" pathLength="1000" d="${d}"/>`;
  for (let i = 0; i < n; i++) if (lab(i)) {   // a number at each labelled hour; the warmest and coolest of them in colour
    const t = T[i]; if (num(t) == null) continue;
    const cls = Math.round(t) === Math.round(Math.max(...ok)) ? ' mx' : Math.round(t) === Math.round(Math.min(...ok)) ? ' mn' : '';
    o += `<circle class="h-dot" cx="${P[i][0]}" cy="${P[i][1]}" r="${fs * .32}"/><text class="h-t${cls}" x="${P[i][0]}" y="${P[i][1] - fs * .9}">${r0(t)}°</text>`;
  }
  // chance of rain: a bar for every hour, the number on the labelled hours
  const ry0 = b2[0] + bt + fs * 1.1, ry1 = b2[1] - fs * 1.4, bw = Math.max(2, cw * .56);
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, at('precipitation_probability', i) || 0), mm = at('precipitation', i) || 0, bh = Math.max(1, p / 100 * (ry1 - ry0));
    o += `<rect class="h-bar" x="${(X(i) - bw / 2).toFixed(1)}" y="${(ry1 - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(4, bw / 2)}" style="--d:${i * 22}ms;opacity:${(.35 + p / 160).toFixed(2)}"/>`;
    if (lab(i)) o += `<text class="h-bart" x="${X(i)}" y="${ry1 - bh - fs * .35}">${Math.round(p)}%</text>` + (mm >= .2 ? `<text class="h-mm" x="${X(i)}" y="${ry1 + fs * 1.05}">${r1(mm)} mm</text>` : '');
  }
  o += `<line class="h-sep" x1="${L - cw / 2}" x2="${W - R + cw / 2}" y1="${ry1}" y2="${ry1}"/>`;
  // wind: an arrow pointing where the wind blows, its speed and gusts under it
  const wy = b3[0] + bt + aS * 1.1;
  for (let i = 0; i < n; i++) if (lab(i)) {
    const kt = at('wind_speed_10m', i), g = at('wind_gusts_10m', i), dir = at('wind_direction_10m', i) || 0;
    o += `<g transform="translate(${X(i)} ${wy}) rotate(${(dir + 180) % 360})"><path d="M0 ${-aS} L${aS * .62} ${aS * .7} L0 ${aS * .32} L${-aS * .62} ${aS * .7}Z" fill="${ktCol(kt)}" stroke="rgba(3,10,26,.5)" stroke-width="1.5" stroke-linejoin="round"/></g>`;
    o += `<text class="h-kt" x="${X(i)}" y="${wy + aS + fs * 1.3}">${r0(kt)}</text>` + (num(g) != null ? `<text class="h-gu" x="${X(i)}" y="${wy + aS + fs * 2.4}">gust ${r0(g)}</text>` : '');
  }
  // weather icons above, times below
  for (let i = 0; i < n; i++) if (lab(i)) {
    o += icon(wmo(at('weather_code', i))[1], !!at('is_day', i)).replace('<svg class="wxi ', `<svg x="${(X(i) - icS / 2).toFixed(1)}" y="0" width="${icS.toFixed(1)}" height="${icS.toFixed(1)}" style="width:${icS.toFixed(1)}px;height:${icS.toFixed(1)}px" class="wxi `);
    o += `<text class="h-time${i ? '' : ' h-now'}" x="${X(i)}" y="${H - fs * .5}">${i ? hhmm(at('time', i) * 1000) : 'Now'}</text>`;
  }
  svg.innerHTML = o;
}
function renderWeek() {
  const d = D.wx && D.wx[MI] && D.wx[MI].daily; if (!d || !d.time) return;
  $('wkGrid').innerHTML = d.time.slice(0, 7).map((t, i) => {
    const dd = mvt(t * 1000), [txt, k] = wmo(d.weather_code[i]);
    return `<div class="wk" style="--i:${i}"><div class="wd">${i === 0 ? 'Today' : DAYS[dd.getUTCDay()]}<span>${dd.getUTCDate()} ${MON[dd.getUTCMonth()]}</span></div>${icon(k, true)}
      <div class="wt"><b>${r0(d.temperature_2m_max[i])}°</b><span>${r0(d.temperature_2m_min[i])}°</span></div><div class="wx">${esc(txt)}</div>
      <div class="wr mono">☂ ${r0(d.precipitation_probability_max[i])}% · ${r1(d.precipitation_sum[i])} mm</div><div class="wr mono">${compass(d.wind_direction_10m_dominant[i])} ${r0(d.wind_speed_10m_max[i])}–${r0(d.wind_gusts_10m_max[i])} kt</div></div>`;
  }).join('');
}
const jtBasin = x => ({ A: 'Arabian Sea', B: 'Bay of Bengal', S: 'South Indian Ocean' })[String(x.id || '').slice(-1)] || '';
function renderTrop() {
  const near = D.cyc.filter(c => c.km < AT.trop_list_km), imd = D.imd, J = D.jtwc;
  const row = (cls, title, txt) => `<div class="tl ${cls}"><b>${title}</b><span>${txt}</span></div>`;
  const inB = name => D.cyc.filter(c => c.basin === name);
  const bas = ['Arabian Sea', 'Bay of Bengal', 'South Indian Ocean'].map(n => {
    const L = inB(n);
    if (!L.length) return row('green', n, (n === 'South Indian Ocean' ? 'No active system' : 'No active cyclone') + ' listed by GDACS');
    return L.slice(0, 2).map(c => row(String(c.alert).toLowerCase() || 'orange', `${n}: ${esc(c.name)}`, `${Math.round(c.km).toLocaleString()} km ${c.dir} of ${HN}${c.wind != null ? ' · ' + Math.round(c.wind) + ' ' + esc(c.unit) : ''}${c.alert ? ' · GDACS ' + esc(c.alert) : ''}`)).join('');
  }).join('');
  const imdRow = imd ? row('red', `IMD (RSMC New Delhi): ${esc(imdCat(imd.obs.cat))}`, `${r1(imd.obs.lat)}°N ${r1(imd.obs.lon)}°E · ${Math.round(hav(MALE.lat, MALE.lon, imd.obs.lat, imd.obs.lon)).toLocaleString()} km ${compass(brg(MALE.lat, MALE.lon, imd.obs.lat, imd.obs.lon))} of ${HN} · bulletin ${hhmm(imd.obs.t)} MVT`) : '';
  const jt = J && J.ok ? (J.items.length ? J.items.slice(0, 3).map(x => row(x.kind === 'tcfa' || /S$/.test(x.id || '') ? 'orange' : 'red', (x.kind === 'tcfa' ? 'JTWC formation alert' : 'JTWC warning') + (jtBasin(x) ? ' · ' + jtBasin(x) : ''), esc(x.text))).join('') : row('green', 'JTWC', 'No Indian Ocean warnings or formation alerts' + (J.stale ? ' (earlier check)' : ''))) : '';
  const head = !near.length && !imd ? '<div class="tc-ok">ALL CLEAR NEAR THE MALDIVES</div>' : '<div class="tc-ok warn">ACTIVE SYSTEM IN THE REGION</div>';
  $('tropSide').innerHTML = head + '<div class="trop-list">' + imdRow + bas + jt + '</div><p class="mut trop-src">Sources: GDACS, JTWC and IMD / RSMC New Delhi, the official centre for the North Indian Ocean. Depressions can form before they are listed. Follow the Maldives Meteorological Service and NDMA for alerts.</p>';
  buildTropMap();
}
/* Tropical Watch map: Esri dark grey basemap, latest Himawari-9 infrared, systems and the Maldives */
const TROP = { z: 4, box: STORM.trop_map_box || [46, -24, 108, 26], built: 0, busy: false };
async function buildTropMap() {
  if (TROP.busy || Date.now() - TROP.built < 10 * 60e3 && TROP.sig === tropSig()) return; TROP.busy = true;
  try {
    const cv = $('tropCv'), z = TROP.z, [w0, s0, e0, n0] = TROP.box, x0 = wx(w0, z), y0 = wy(n0, z), sc = cv.width / (wx(e0, z) - x0);
    cv.height = Math.round((wy(s0, z) - y0) * sc);
    const c = cv.getContext('2d'); c.fillStyle = '#0b0f17'; c.fillRect(0, 0, cv.width, cv.height);
    await drawTiles(c, CARTO, z, x0, y0, sc);
    const t = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3;
    const ir = document.createElement('canvas'); ir.width = cv.width; ir.height = cv.height; const ic = ir.getContext('2d');
    await drawTiles(ic, irURL(t), z, x0, y0, sc);
    const fa = (wx(61, z) - x0) * sc, fb = (wx(67, z) - x0) * sc, g = ic.createLinearGradient(fa, 0, fb, 0);   // Himawari-9 sees little west of about 60°E: fade the ragged edge
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); ic.globalCompositeOperation = 'destination-in'; ic.fillStyle = g; ic.fillRect(0, 0, ir.width, ir.height);
    c.globalAlpha = .85; c.globalCompositeOperation = 'screen'; c.drawImage(ir, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    const P = (lat, lon) => [(wx(lon, z) - x0) * sc, (wy(lat, z) - y0) * sc];
    c.strokeStyle = 'rgba(147,197,253,.12)'; c.lineWidth = 1; c.font = '600 12px "JetBrains Mono",monospace'; c.fillStyle = 'rgba(191,219,254,.5)';
    for (let lat = -20; lat <= 20; lat += 10) { const [, y] = P(lat, 0); c.beginPath(); c.moveTo(0, y); c.lineTo(cv.width, y); c.stroke(); c.fillText(lat === 0 ? 'EQ' : Math.abs(lat) + '°' + (lat > 0 ? 'N' : 'S'), 6, y - 4); }
    c.font = '800 13px "Plus Jakarta Sans",system-ui,sans-serif'; c.fillStyle = 'rgba(191,219,254,.42)';
    [['ARABIAN SEA', 14, 62], ['BAY OF BENGAL', 15, 88], ['SOUTH INDIAN OCEAN', -17, 78]].forEach(([t, la, lo]) => { const [x, y] = P(la, lo); c.textAlign = 'center'; c.fillText(t, x, y); });
    const [mx, my] = P(3.2, 73.4); c.strokeStyle = '#f43f5e'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(mx, my, 7, 30, 0, 0, 7); c.stroke();
    c.textAlign = 'left'; c.fillStyle = '#fecdd3'; c.fillText('MALDIVES', mx + 12, my + 4);
    const pts = D.cyc.map(x => [x.lat, x.lon, x.name, String(x.alert).toLowerCase()]); if (D.imd) pts.push([D.imd.obs.lat, D.imd.obs.lon, 'IMD: ' + imdCat(D.imd.obs.cat), 'red']);
    pts.forEach(([la, lo, nm, al]) => { const [x, y] = P(la, lo); if (x < 0 || y < 0 || x > cv.width || y > cv.height) return;
      c.strokeStyle = al === 'green' ? '#10b981' : al === 'orange' ? '#f59e0b' : '#f43f5e'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 14, 0, 7); c.stroke();
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(nm, x, y - 20); });
    c.textAlign = 'left'; TROP.built = Date.now(); TROP.sig = tropSig();
  } finally { TROP.busy = false; }
}
const tropSig = () => D.cyc.map(c => c.name + c.lat + c.lon).join() + (D.imd ? D.imd.obs.t : '');

/* ---------------- satellite loop ---------------- */
const CARTO = SRC.esri_dark, irURL = t => String(SRC.gibs_himawari_ir || '').replace('{time}', new Date(t).toISOString().slice(0, 19));   // Esri World Dark Gray Base: © Esri, HERE, Garmin, © OpenStreetMap contributors
const SAT = { z: 6, o: { x: 0, y: 0 }, frames: [], idx: 0, built: 0, busy: false, on: false, raf: 0, t: 0, ft: 0, last: 0, near: null };
const wx = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
const wy = (lat, z) => { const s = Math.sin(rad(lat)); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
function img(url) { return new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }); }
async function drawTiles(ctx, tpl, z, x0, y0, sc) {
  const tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256), tx1 = Math.floor((x0 + ctx.canvas.width / sc) / 256), ty1 = Math.floor((y0 + ctx.canvas.height / sc) / 256), jobs = [];
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) jobs.push(img(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then(im => { if (im) ctx.drawImage(im, (x * 256 - x0) * sc, (y * 256 - y0) * sc, 256 * sc, 256 * sc); return !!im; }));
  const ok = (await Promise.all(jobs)).filter(Boolean).length; return ok;
}
/* SATELLITE, full screen: the infrared loop over a sharp dark map, the camera drifting slowly down the island chain
   with the atoll and island names coming up as it passes them. Frames are fetched once at the satellite's own detail. */
const SATC = () => cfg('tv.satellite_full', {});
async function buildSat() {
  if (SAT.busy) return; SAT.busy = true;
  try {
    const z = SATC().zoom || 6, [w0, s0, e0, n0] = SATC().box || [69.5, -3.0, 77.5, 10.0];
    const x0 = wx(w0, z), y0 = wy(n0, z), W = Math.round(wx(e0, z) - x0), H = Math.round(wy(s0, z) - y0);
    const end = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3, frames = [];
    const NF = cfg('tv.satellite_frames', 13), STEP = cfg('tv.satellite_step_minutes', 30) * 60e3;
    for (let i = 0; i < NF; i++) {
      const t = end - (NF - 1 - i) * STEP, f = document.createElement('canvas'); f.width = W; f.height = H;
      const fc = f.getContext('2d'); fc.fillStyle = '#000'; fc.fillRect(0, 0, W, H);
      if (await drawTiles(fc, irURL(t), z, x0, y0, 1)) frames.push({ t, c: f });
    }
    SAT.frames = frames; SAT.z = z; SAT.o = { x: x0 / 2 ** z, y: y0 / 2 ** z }; SAT.idx = Math.max(0, frames.length - 1); SAT.built = Date.now();
  } finally { SAT.busy = false; }
}
function satPlaces() {   // every named place once: the stations, then the tour's capitals
  const seen = new Set(), out = [];
  [...ST.map((s, i) => ({ ...s, wi: i })), ...STOPS.map((s, i) => ({ ...s, ti: i }))].forEach(s => { if (seen.has(s.name)) return; seen.add(s.name); out.push(s); });
  return out;
}
function satFrame(ts) {
  if (!SAT.on) return;
  const cv = $('satFull'), { r, w, h } = fullSize(cv), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const dt = Math.min(100, ts - (SAT.last || ts)); SAT.last = ts; if (!paused) { SAT.t += dt; SAT.ft += dt; }
  // camera: a fixed width of the sea, gliding from the north of the chain to the south over the whole scene
  const port = h > w, span = port ? (SATC().view_deg_phone || 4.2) : (SATC().view_deg_tv || 7.5), z = Math.log2(w * 360 / (256 * span));
  const halfLat = h / 2 / 2 ** z / 256 * 360 * .98, N = SATC().north != null ? SATC().north : 7.4, Sx = SATC().south != null ? SATC().south : -0.9;
  let cN = N - halfLat * .62, cS = Sx + halfLat * .62; if (cN < cS) cN = cS = (N + Sx) / 2;
  const f = Math.min(1, SAT.t / Math.max(4000, sDur - 1200)), e = f < .5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2, lat = cN + (cS - cN) * e;
  const p = W0(SATC().lon || 73.3, lat), cam = { x: p.x, y: p.y + (port ? 0 : h * .03 / 2 ** z), z };
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = '#050c1c'; c.fillRect(0, 0, W, H);
  mapLayer(c, cam, r, DARK, false);
  // the infrared frames, cross-faded so the clouds move smoothly
  const F = SAT.frames, step = SATC().frame_ms || 650;
  if (F.length) {
    if (SAT.ft >= step) { SAT.ft = 0; SAT.idx = (SAT.idx + 1) % (F.length + 4); satTime(); }
    const i = Math.min(SAT.idx, F.length - 1), j = SAT.idx >= F.length - 1 ? i : i + 1, a = SAT.idx >= F.length - 1 ? 0 : SAT.ft / step, k = 2 ** (cam.z - SAT.z) * r;
    const X = (SAT.o.x - cam.x) * 2 ** cam.z * r + W / 2, Y = (SAT.o.y - cam.y) * 2 ** cam.z * r + H / 2;
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.globalCompositeOperation = 'screen';
    c.globalAlpha = .92 * (1 - a); c.drawImage(F[i].c, X, Y, F[i].c.width * k, F[i].c.height * k);
    if (a > 0) { c.globalAlpha = .92 * a; c.drawImage(F[j].c, X, Y, F[j].c.width * k, F[j].c.height * k); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }
  // a light grid and the names, brightest near the middle of the screen
  const P = camPt(cam, r, W, H), fs = Math.round(Math.max(12, Math.min(w, h) * .02) * r);
  c.strokeStyle = 'rgba(147,197,253,.13)'; c.lineWidth = 1; c.font = `600 ${Math.round(fs * .75)}px "JetBrains Mono",monospace`; c.fillStyle = 'rgba(191,219,254,.55)'; c.textBaseline = 'alphabetic';
  for (let la = -4; la <= 12; la++) { const [, y] = P(0, la); if (y < 0 || y > H) continue; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); c.fillText(la === 0 ? 'EQ' : Math.abs(la) + '°' + (la > 0 ? 'N' : 'S'), 8 * r, y - 5 * r); }
  for (let lo = 68; lo <= 79; lo++) { const [x] = P(lo, 0); if (x < 0 || x > W) continue; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  let best = null, bd = 1e9;
  satPlaces().forEach(s => {
    const [x, y] = P(s.lon, s.lat); if (x < -100 || y < -40 || x > W + 100 || y > H + 40) return;
    const d = Math.abs(y - H * (port ? .45 : .5)) / H, al = Math.max(.25, 1 - d * 1.9); if (d < bd) { bd = d; best = s; }
    c.globalAlpha = al; c.beginPath(); c.arc(x, y, (s.name === HN ? 6 : 4) * r, 0, 7); c.fillStyle = s.name === HN ? '#f43f5e' : '#5b9dff'; c.fill(); c.lineWidth = 1.8 * r; c.strokeStyle = '#fff'; c.stroke();
    c.font = `${d < .12 ? 800 : 700} ${Math.round(fs * (d < .12 ? 1.15 : .9))}px "Plus Jakarta Sans",system-ui,sans-serif`; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(s.name, x + 10 * r + 1, y + 1); c.fillStyle = '#fff'; c.fillText(s.name, x + 10 * r, y);
  });
  c.globalAlpha = 1;
  D.cyc.forEach(cy => { const [x, y] = P(cy.lon, cy.lat); if (x < 0 || y < 0 || x > W || y > H) return; c.strokeStyle = '#f43f5e'; c.lineWidth = 3 * r; c.beginPath(); c.arc(x, y, 16 * r, 0, 7); c.stroke(); c.fillStyle = '#fff'; c.fillText(cy.name, x + 20 * r, y - 12 * r); });
  const now = performance.now();
  if (best && best !== SAT.near && (!SAT.near || (bd < .07 && now - (SAT.nearT || 0) > 2600))) { SAT.near = best; SAT.nearT = now; satCard(best); }
  SAT.raf = requestAnimationFrame(satFrame);
}
function satCard(s) {
  const box = $('satCard'); if (!box) return;
  const w = s.ti != null && D.tour && D.tour[s.ti] ? D.tour[s.ti].current : s.wi != null ? cur(s.wi) : null, wt = w ? wmo(w.weather_code)[0] : '';
  box.innerHTML = `<span>Passing over</span><b>${esc(s.atoll ? s.atoll + ' Atoll' : s.name)}</b><em>${esc(s.name)}${w ? ` · ${r0(w.temperature_2m)}° · ${esc(lc(wt))}, cloud ${r0(w.cloud_cover)}%` : ''}</em>`;
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
}
function satTime() {
  const f = SAT.frames[Math.min(SAT.idx, SAT.frames.length - 1)];
  $('satTime').textContent = f ? `${DAYS[mvt(f.t).getUTCDay()]} ${hhmm(f.t)} ${TZL} · frame ${Math.min(SAT.idx, SAT.frames.length - 1) + 1}/${SAT.frames.length}` : SAT.busy ? 'Loading satellite images…' : 'Satellite images unavailable right now';
}
function playSat(on) {
  cancelAnimationFrame(SAT.raf); SAT.on = on; if (!on) return;
  if (!SAT.frames.length || Date.now() - SAT.built > 20 * 60e3) buildSat().then(satTime);
  SAT.t = 0; SAT.ft = 0; SAT.last = 0; SAT.near = null; SAT.idx = 0; satTime();
  SAT.raf = requestAnimationFrame(satFrame);
}


/* ---------------- island tour: fly from atoll to atoll, stop at each capital with its weather ----------------
   A small 2D map renderer (Esri World Imagery tiles on a canvas, no WebGL), so it runs on any phone or TV.
   Flights use van Wijk & Nuij's smooth zoom-and-pan path (the same idea as a map's flyTo). */
const TOUR = { on: false, raf: 0, phase: 'idle', i: -1, t: 0, dur: 0, plan: null, cam: null, from: null, last: 0, dirty: true, loops: 0 };
const PHONE = () => EMB || innerWidth < 760 || matchMedia('(orientation: portrait)').matches;   // phones get the lighter effects
const T_HOLD = 4600, T_INTRO = cfg('tv.overview_hold_ms', 4500), ESRI = SRC.esri_imagery;
const TC = new Map();
const DARK = CARTO;   // the national overview: the same Esri dark grey map
function tileGet(z, x, y, req, src = ESRI) {
  const n = 2 ** z; x = ((x % n) + n) % n; if (y < 0 || y >= n) return null;
  const k = (src === ESRI ? '' : 'd') + z + '/' + x + '/' + y; let t = TC.get(k);
  if (t) { TC.delete(k); TC.set(k, t); return t; }
  if (!req) return null;
  t = { im: new Image(), ok: false, z }; t.im.decoding = 'async';
  const url = src.replace('{z}', z).replace('{x}', x).replace('{y}', y), sat = src === ESRI && TV.tile_check !== false;
  // satellite tiles are read (with permission, cors=1) to catch Esri's grey "no imagery here yet" squares and to even out colour
  t.im.onload = () => { if (sat && !t.nocors) tileLook(t); if (!t.bad) t.ok = true; TOUR.dirty = true; };
  t.im.onerror = () => { if (sat && !t.nocors) { t.nocors = true; t.im.removeAttribute('crossorigin'); t.im.src = url; return; } t.bad = true; };
  if (sat) { t.im.crossOrigin = 'anonymous'; t.im.src = url + (url.includes('?') ? '&' : '?') + 'cors=1'; } else t.im.src = url;
  TC.set(k, t); if (TC.size > 600) TC.delete(TC.keys().next().value);
  return t;
}
// a 16 x 16 summary of a satellite tile: its colours, and whether it is one of Esri's flat grey "map data not yet available" tiles
const TL = (() => { const c = document.createElement('canvas'); c.width = c.height = 16; return c.getContext('2d', { willReadFrequently: true }); })();
function tileLook(t) {
  try { TL.clearRect(0, 0, 16, 16); TL.drawImage(t.im, 0, 0, 16, 16); const d = TL.getImageData(0, 0, 16, 16).data, g = new Uint8Array(768); let grey = 0;
    for (let i = 0; i < 256; i++) { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]; g[i * 3] = r; g[i * 3 + 1] = gg; g[i * 3 + 2] = b;
      if (Math.abs(r - gg) < 9 && Math.abs(gg - b) < 9 && r > 150 && r < 245) grey++; }
    t.g = g; if (grey > 215) t.bad = true;
  } catch (e) { t.nocors = true; }
}
// Even colours: a close-up tile is nudged towards the colours of the same spot on a wider (z - 4) tile, which comes from
// one even mosaic, so neighbouring close-ups from different photos no longer show as squares of different colour
const TFIX = [];
function tileImg(t, z, x, y) {
  if (!t.g || z < (TV.tile_even_from || 12) || TV.tile_even === false) return t.im;
  if (t.fix !== undefined) return t.fix || t.im;
  const A = tileGet(z - 4, x >> 4, y >> 4, true); if (!A || !A.ok || !A.g) return t.im;
  const o = (((y & 15) * 16) + (x & 15)) * 3; let m = [0, 0, 0]; for (let i = 0; i < 768; i += 3) { m[0] += t.g[i]; m[1] += t.g[i + 1]; m[2] += t.g[i + 2]; }
  m = m.map(v => v / 256); const lim = TV.tile_even_max || [.78, 1.3], gn = [0, 1, 2].map(j => Math.max(lim[0], Math.min(lim[1], (A.g[o + j] + 4) / (m[j] + 4))));
  if (gn.every(v => Math.abs(v - 1) < .05)) { t.fix = null; return t.im; }
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(t.im, 0, 0, 256, 256);
  try { const id = c.getImageData(0, 0, 256, 256), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * gn[0]; d[i + 1] = d[i + 1] * gn[1]; d[i + 2] = d[i + 2] * gn[2]; } c.putImageData(id, 0, 0); }
  catch (e) { t.fix = null; return t.im; }
  t.fix = cv; TFIX.push(t); if (TFIX.length > (PHONE() ? 60 : 140)) TFIX.shift().fix = undefined;   // only so many corrected copies are kept
  return cv;
}
const W0 = (lon, lat) => ({ x: wx(lon, 0), y: wy(lat, 0) });   // world position at zoom 0 (256 px wide)
function stopZoom(w) { return Math.min(15.2, Math.log2(w * 40075 / (256 * 9))); }   // about 9 km across the screen
// Where on screen the map should put its subject: the stage's free area, clear of the weather card
function focus(w, h, stop) {
  const R = $('stage').getBoundingClientRect(), port = h > w;
  if (!stop) return { x: R.left + R.width / 2, y: R.top + R.height / 2, w: R.width, h: R.height };
  return port ? { x: R.left + R.width / 2, y: R.top + R.height * 0.24 } : { x: R.left + R.width * 0.72, y: R.top + R.height * 0.5 };
}
function overviewCam(w, h) {   // the whole country inside the stage
  const OB = TV.overview_box || [72.6, -1.0, 73.8, 7.3], a = W0(OB[0], OB[3]), b = W0(OB[2], OB[1]), F = focus(w, h, false), z = Math.log2(Math.min(F.w / (b.x - a.x), F.h / (b.y - a.y)) * 0.9);
  return { x: (a.x + b.x) / 2 - (F.x - w / 2) / 2 ** z, y: (a.y + b.y) / 2 - (F.y - h / 2) / 2 ** z, z };
}
function stopCam(s, w, h, dz = 0) { const p = W0(s.lon, s.lat), z = stopZoom(w) + dz, F = focus(w, h, true); return { x: p.x - (F.x - w / 2) / 2 ** z, y: p.y - (F.y - h / 2) / 2 ** z, z }; }
function flyPlan(a, b, w) {
  const w0 = w / 2 ** a.z, w1 = w / 2 ** b.z, dx = b.x - a.x, dy = b.y - a.y, u1 = Math.hypot(dx, dy), rho = 1.42, r2 = rho * rho;
  let S, fw, fu;
  if (u1 < 1e-9) { const k = w1 < w0 ? -1 : 1; S = Math.abs(Math.log(w1 / w0)) / rho; fw = s => w0 * Math.exp(k * rho * s); fu = () => 0; }
  else {
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u1 * u1) / (2 * w0 * r2 * u1), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u1 * u1) / (2 * w1 * r2 * u1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho; fw = s => w0 * Math.cosh(r0) / Math.cosh(rho * s + r0); fu = s => w0 * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)) / r2 / u1;
  }
  return { S, at: f => { const s = f * S, u = fu(s); return { x: a.x + dx * u, y: a.y + dy * u, z: Math.log2(w / fw(s)) }; } };
}
const ease = f => f < .5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2;
function tourSize() {
  const cv = $('tourCv'), r = Math.min(1.25, devicePixelRatio || 1), w = innerWidth, h = innerHeight;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); TOUR.dirty = true; }
  return { cv, r, w, h };
}
function drawTour(moving) {
  const { cv, r } = tourSize(), c = cv.getContext('2d'), W = cv.width, H = cv.height, cam = TOUR.cam;
  c.fillStyle = '#0b0f17'; c.fillRect(0, 0, W, H);
  const zr = cam.z + Math.log2(r), tz = Math.max(2, Math.min(17, moving ? Math.floor(zr - 0.4) : Math.round(zr)));
  const sc = 2 ** (zr - tz), cx = cam.x * 2 ** tz, cy = cam.y * 2 ** tz, x0 = cx - W / 2 / sc, y0 = cy - H / 2 / sc, sz = 256 * sc;
  // Dark map for the national overview, satellite imagery once the camera is down over the islands
  const ovImg = TV.overview_imagery !== false, mix = ovImg ? 1 : Math.max(0, Math.min(1, (cam.z - 8.2) / 1.6)), M = ISO.k > 0 ? Math.max(W, H) * .4 : 0;   // in the 3D view the map turns, so draw past the edges
  c.save(); if (ISO.k > 0 && ISO.p) { c.translate(ISO.p.ox * r, ISO.p.oy * r); c.rotate(ISO.th); c.translate(-ISO.p.ox * r, -ISO.p.oy * r); }
  const layer = (src, req) => {
    const ax = Math.floor((x0 - M / sc) / 256), bx = Math.floor((x0 + (W + M) / sc) / 256), ay = Math.floor((y0 - M / sc) / 256), by = Math.floor((y0 + (H + M) / sc) / 256);
    // one look at a time: while the close-up tiles are still coming, the whole view shows the sharpest level that is complete,
    // instead of a patchwork of sharp and blurred squares
    let use = 0; if (src === ESRI && TV.tile_whole !== false) {
      const ready = k => { for (let tx = ax >> k; tx <= bx >> k; tx++) for (let ty = ay >> k; ty <= by >> k; ty++) { const t = tileGet(tz - k, tx, ty, req && k <= 2, src); if (!t || (!t.ok && !t.bad)) return false; } return true; };
      while (use < 5 && tz - use > 2 && !ready(use)) use++; if (use === 5) use = 0; }
    for (let tx = ax; tx <= bx; tx++) for (let ty = ay; ty <= by; ty++) {
      const dx = (tx * 256 - x0) * sc, dy = (ty * 256 - y0) * sc, t = use ? null : tileGet(tz, tx, ty, req, src);
      if (t && t.ok) { c.drawImage(src === ESRI ? tileImg(t, tz, tx, ty) : t.im, dx, dy, sz + .6, sz + .6); continue; }
      for (let k = Math.max(1, use); k <= 6 && tz - k >= 1; k++) {   // still loading, or no imagery here: stretch a parent tile that is ready
        const p = tileGet(tz - k, tx >> k, ty >> k, req && k <= 2, src); if (!p || !p.ok) continue;
        const sub = 256 / 2 ** k, pi = src === ESRI ? tileImg(p, tz - k, tx >> k, ty >> k) : p.im; c.drawImage(pi, (tx - ((tx >> k) << k)) * sub, (ty - ((ty >> k) << k)) * sub, sub, sub, dx, dy, sz + .6, sz + .6); break;
      }
    }
  };
  if (mix < 1) layer(DARK, true);
  const LZ = TV.labels_zoom || [8.2, 9.2], la = Math.max(0, Math.min(1, (LZ[1] - cam.z) / (LZ[1] - LZ[0])));
  // the whole country from space: satellite imagery, brightened so the atolls' reefs and lagoons stand out on the dark sea
  if (mix > 0) { c.globalAlpha = mix; const en = ovImg && la > 0 && TV.overview_enhance !== false; if (en) c.filter = `brightness(${(1 + .45 * la).toFixed(2)}) saturate(${(1 + .6 * la).toFixed(2)}) contrast(${(1 + .15 * la).toFixed(2)})`;
    layer(ESRI, true); if (en) c.filter = 'none'; c.globalAlpha = 1; }
  // pins: every capital, the current one large with its name
  const P = s => { const p = W0(s.lon, s.lat); return [(p.x * 2 ** tz - x0) * sc, (p.y * 2 ** tz - y0) * sc]; };
  c.textBaseline = 'middle';
  // over the whole country: the three parts of the country, each with a bracket beside its atolls (or, if set, every atoll
  // name on a line to its pin); they fade out as the camera goes down to an island, where only its own name stays
  if (la > 0 && TV.overview_regions !== false) drawRegions(c, P, W, H, r, la);
  else if (la > 0 && TV.leader_labels !== false) drawLeaders(c, P, W, H, r, la);
  // pins only once the camera is going down to an island: the whole-country view is the clean map and its region names
  // (tv.overview_pins true brings the dots back there)
  const pa = TV.overview_pins ? 1 : 1 - la;
  if (pa > .02) STOPS.forEach((s, i) => {
    const [x, y] = P(s); if (x < -60 || y < -60 || x > W + 60 || y > H + 60) return;
    if (i === TOUR.i && ISO.dio && ISO.k > .05) return;   // the 3D view stands its own pin
    const me = i === TOUR.i, rr = (me ? 9 : 5) * r;
    c.globalAlpha = pa; c.beginPath(); c.arc(x, y, rr, 0, 7); c.fillStyle = me ? '#f43f5e' : '#5b9dff'; c.fill(); c.lineWidth = 2.5 * r; c.strokeStyle = '#fff'; c.stroke();
    if (me && la < 1) {
      c.globalAlpha = 1 - la; c.font = `800 ${Math.round(17 * r)}px "Plus Jakarta Sans",system-ui,sans-serif`;
      c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(s.name, x + rr + 7 * r, y + 1.5 * r); c.fillStyle = '#fff'; c.fillText(s.name, x + rr + 6 * r, y);
    }
    c.globalAlpha = 1;
  });
  c.restore(); TOUR.dirty = false;
}
const REGIONS = () => TV.regions || [{ name: 'Northern Maldives', min_lat: 5.0 }, { name: 'Central Maldives', min_lat: 2.6, max_lat: 5.0 }, { name: 'Southern Maldives', max_lat: 2.6 }];
function drawRegions(c, P, W, H, r, la) {
  const R = $('stage').getBoundingClientRect(), ph = PHONE() || R.height < 460;
  const sy0 = R.top * r, sy1 = R.bottom * r, F = `"Plus Jakarta Sans",system-ui,sans-serif`;
  const fs = Math.round((ph ? 12 : Math.max(15, Math.min(24, R.height / 24))) * r), pts = STOPS.map((s, i) => { const [x, y] = P(s); return { s, i, x, y }; });
  if (!pts.length) return; const xr = Math.max(...pts.map(o => o.x)), bx = Math.min(R.right * r - fs * 10, xr + fs * (ph ? 2.2 : 3));
  const rows = REGIONS().map(g => {
    const L = pts.filter(o => o.s.lat >= (g.min_lat ?? -90) && o.s.lat < (g.max_lat ?? 90)); if (!L.length) return null;
    const y0 = Math.min(...L.map(o => o.y)) - fs * .3, y1 = Math.max(...L.map(o => o.y)) + fs * .3;
    return { g, L, y0, y1, b0: Math.max(sy0 + fs * .5, y0), b1: Math.min(sy1 - fs * .5, y1), me: L.some(o => o.i === TOUR.i) };
  }).filter(Boolean);
  // labels beside their brackets, kept apart and inside the picture
  let prev = -1e9; rows.forEach(o => { o.ym = Math.max(Math.min(Math.max((o.b0 + o.b1) / 2, sy0 + fs * 1.2), sy1 - fs * 1.4), prev + fs * 2.7); prev = o.ym; });
  const over = rows.length ? rows[rows.length - 1].ym + fs * 1.4 - sy1 : 0; if (over > 0) rows.forEach(o => o.ym -= over);
  c.save(); c.globalAlpha = la; c.lineCap = 'round'; c.lineJoin = 'round';
  rows.forEach(({ g, L, b0, b1, ym, me }) => {
    c.strokeStyle = me ? 'rgba(251,113,133,.95)' : 'rgba(191,219,254,.8)'; c.lineWidth = Math.max(1.5, 2 * r); c.beginPath();
    if (b1 > b0) { const bm = (b0 + b1) / 2; c.moveTo(bx - fs * .5, b0); c.lineTo(bx, b0); c.lineTo(bx, b1); c.lineTo(bx - fs * .5, b1); c.moveTo(bx, bm); c.lineTo(bx + fs * .3, bm); c.lineTo(bx + fs * .7, ym); }
    else { const toward = b0 > sy1 - fs ? 1 : -1; c.moveTo(bx + fs * .7, ym); c.lineTo(bx, ym); c.lineTo(bx, ym + toward * fs * .9); }   // its atolls are out of the picture: point their way
    c.stroke();
    const at = L.map(o => o.s.atoll).filter(Boolean), sub = at.length > 1 ? `${at[0]} to ${at[at.length - 1]}` : at[0] || '';
    c.textAlign = 'left'; c.font = `800 ${fs}px ${F}`; c.fillStyle = 'rgba(0,0,0,.6)'; c.fillText(g.name, bx + fs * .9 + r, ym - fs * .45 + r); c.fillStyle = me ? '#fda4af' : '#f8fafc'; c.fillText(g.name, bx + fs * .9, ym - fs * .45);
    c.font = `600 ${Math.round(fs * .72)}px ${F}`; c.fillStyle = me ? '#fecdd3' : 'rgba(203,213,225,.9)'; c.fillText(`${L.length} atolls · ${sub}`, bx + fs * .9, ym + fs * .5);
  });
  c.restore();
}
function drawLeaders(c, P, W, H, r, la) {
  const R = $('stage').getBoundingClientRect(), K = $('ctl') && $('ctl').getBoundingClientRect(), ph = PHONE() || R.height < 460;
  const sx0 = R.left * r, sx1 = R.right * r, sy0 = R.top * r, sy1 = Math.min(R.bottom, K && K.height ? K.top - 6 : R.bottom) * r;   // names stay clear of the control bar
  const fs = Math.round((ph ? 10.5 : Math.max(13, Math.min(19, R.height / 30))) * r), gap = fs * 1.32, F = `"Plus Jakarta Sans",system-ui,sans-serif`;
  const pts = STOPS.map((s, i) => { const [x, y] = P(s); return { s, i, x, y }; }).filter(o => o.y > sy0 - 20 && o.y < R.bottom * r + 20).sort((a, b) => a.y - b.y);
  if (!pts.length) return;
  const cx = pts.reduce((v, o) => v + o.x, 0) / pts.length, ext = Math.max(...pts.map(o => Math.abs(o.x - cx)));
  const reach = Math.max(fs * 3.2, ext + (ph ? fs * 3.6 : fs * 3.4)), xl = Math.max(sx0 + fs * 8, cx - reach), xr = Math.min(sx1 - fs * 8, cx + reach);
  const col = [[], []]; pts.forEach((o, k) => col[k % 2].push(o));   // north to south, left and right in turn
  col.forEach(L => {   // keep each column's labels apart, as near their pins as they can be
    L.forEach(o => o.ly = o.y);
    for (let it = 0; it < 40; it++) { let moved = false;
      for (let k = 1; k < L.length; k++) { const d = L[k].ly - L[k - 1].ly; if (d < gap) { const m = (gap - d) / 2; L[k - 1].ly -= m; L[k].ly += m; moved = true; } }
      L.forEach(o => o.ly = Math.max(sy0 + fs, Math.min(sy1 - fs, o.ly))); if (!moved) break; }
    for (let k = L.length - 2; k >= 0; k--) L[k].ly = Math.min(L[k].ly, L[k + 1].ly - gap);   // a label held at the bottom edge pushes the ones above it up
    for (let k = 1; k < L.length; k++) L[k].ly = Math.max(L[k].ly, L[k - 1].ly + gap);
  });
  c.save(); c.globalAlpha = la; c.lineWidth = Math.max(1, r);
  col.forEach((L, side) => L.forEach(o => {
    const me = o.i === TOUR.i, lx = side ? xr : xl, dir = side ? 1 : -1, ex = lx - dir * fs * .6;
    c.strokeStyle = me ? 'rgba(251,113,133,.95)' : 'rgba(191,219,254,.55)'; c.beginPath(); c.moveTo(o.x + dir * 6 * r, o.y); c.lineTo(ex, o.ly); c.lineTo(lx, o.ly); c.stroke();
    c.textAlign = side ? 'left' : 'right'; const tx = lx + dir * fs * .35, at = o.s.atoll || o.s.name, cap = ph ? '' : ' · ' + o.s.name;
    c.font = `800 ${fs}px ${F}`; const aw = c.measureText(at).width; c.font = `600 ${fs}px ${F}`; const cw = cap ? c.measureText(cap).width : 0;
    const x0 = side ? tx : tx - aw - cw;
    c.fillStyle = 'rgba(0,0,0,.55)'; c.font = `800 ${fs}px ${F}`; c.textAlign = 'left'; c.fillText(at, x0 + r, o.ly + r);
    c.fillStyle = me ? '#fda4af' : '#f8fafc'; c.fillText(at, x0, o.ly);
    if (cap) { c.font = `600 ${fs}px ${F}`; c.fillStyle = me ? '#fecdd3' : 'rgba(203,213,225,.85)'; c.fillText(cap, x0 + aw, o.ly); }
  }));
  c.restore();
}
function preload(s) {   // the tiles of the next stop, so the landing is sharp, and of the wider 3D view over it
  const { r, w, h } = tourSize();
  if (isCity(s)) City3D.load(CITYC().model).then(m => m && cityRoofs().forEach(q => City3D.roofPicture(q.key, ESRI, q.zoom)));
  dioGet(s).then(md => { if (!md || !TOUR.on) return; const c3 = dioCam(md, s, w, h), z = Math.round(c3.z + Math.log2(r)), cx = c3.x * 2 ** z, cy = c3.y * 2 ** z, hw = w * r * .75, hh = h * r * .75;
    for (let tx = Math.floor((cx - hw) / 256); tx <= Math.floor((cx + hw) / 256); tx++) for (let ty = Math.floor((cy - hh) / 256); ty <= Math.floor((cy + hh) / 256); ty++) tileGet(z, tx, ty, true); });
  [0, -isoZoomOut()].forEach(dz => { const z = Math.round(stopZoom(w) + dz + Math.log2(r)), p = stopCam(s, w, h, dz), cx = p.x * 2 ** z, cy = p.y * 2 ** z, hw = w * r / 2 * (dz ? 1.5 : 1), hh = h * r / 2 * (dz ? 1.5 : 1);
    for (let tx = Math.floor((cx - hw) / 256); tx <= Math.floor((cx + hw) / 256); tx++) for (let ty = Math.floor((cy - hh) / 256); ty <= Math.floor((cy + hh) / 256); ty++) tileGet(z, tx, ty, true); });
}
function tourCard(i) {
  const s = STOPS[i], w = D.tour && D.tour[i], c = w && w.current, d = (w && w.daily) || {}, box = $('tourCard');
  $('tourN').textContent = `${i + 1} / ${STOPS.length}`;
  if (!c) { box.innerHTML = `<div class="tc-at">${esc(s.atoll)} Atoll</div><div class="tc-nm">${esc(s.name)}</div><div class="tc-c">Weather loading…</div>`; }
  else {
    const [txt, k] = wmo(c.weather_code);
    box.innerHTML = `<div class="tc-at">${esc(s.atoll)} Atoll</div><div class="tc-nm">${esc(s.name)}</div>
      <div class="tc-main">${icon(k, !!c.is_day)}<div class="tc-t">${r0(c.temperature_2m)}<sup>°C</sup></div><div class="tc-c">${esc(txt)}</div></div>
      <div class="tc-g"><span><b>Wind</b>${compass(c.wind_direction_10m)} ${r0(c.wind_speed_10m)} kt · gusts ${r0(c.wind_gusts_10m)}</span>
      <span><b>Rain today</b>${r0((d.precipitation_probability_max || [])[0])}% · ${r1((d.precipitation_sum || [])[0])} mm</span>
      <span class="tc-x"><b>Today</b>high ${r0((d.temperature_2m_max || [])[0])}° · low ${r0((d.temperature_2m_min || [])[0])}°</span>
      <span class="tc-x"><b>Humidity</b>${r0(c.relative_humidity_2m)}% · cloud ${r0(c.cloud_cover)}%</span></div>`;
  }
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
}
function tourNext() {   // start the next leg of the trip
  const { w, h } = tourSize();
  TOUR.from = TOUR.cam; TOUR.t = 0; $('tourCard').classList.remove('in'); isoStop();
  if (TOUR.i + 1 >= STOPS.length) {   // back out over the whole country, then the next scene
    TOUR.i = STOPS.length; TOUR.phase = 'out'; TOUR.plan = flyPlan(TOUR.cam, overviewCam(w, h), w); TOUR.dur = Math.max(2600, Math.min(5200, TOUR.plan.S * 900));
    $('tourGo').textContent = TOUR_GO; return;
  }
  const s = STOPS[TOUR.i + 1];
  TOUR.phase = 'fly'; TOUR.plan = flyPlan(TOUR.cam, stopCam(s, w, h), w);
  TOUR.dur = Math.max(2600, Math.min(5600, TOUR.plan.S * 1100));
  $('tourGo').innerHTML = `Flying to <b>${esc(s.name)}</b> · ${esc(s.atoll)}`;
}
function tourFrame(ts) {
  if (!TOUR.on) return;
  const dt = Math.min(100, ts - (TOUR.last || ts)); TOUR.last = ts;
  if (!paused) TOUR.t += dt;
  const f = TOUR.dur ? Math.min(1, TOUR.t / TOUR.dur) : 1;
  const done = TOUR.phase === 'intro' ? f * .4 : TOUR.phase === 'end' ? STOPS.length + 1 : TOUR.phase === 'out' ? STOPS.length + f : Math.max(0, TOUR.i) + (TOUR.phase === 'hold' ? f : 0) + .4 * (TOUR.i < 0 ? 1 : 0);
  $('lwBar').style.width = Math.min(100, done / (STOPS.length + 1) * 100).toFixed(2) + '%';   // the bar follows the trip itself
  if (TOUR.phase === 'fly' || TOUR.phase === 'out') {
    TOUR.cam = TOUR.plan.at(ease(f)); drawTour(f < 1);
    if (f >= 1) {
      if (TOUR.phase === 'out') { TOUR.phase = 'end'; TOUR.t = 0; TOUR.dur = 1600; }
      else { TOUR.i++; TOUR.phase = 'hold'; TOUR.t = 0; TOUR.dur = holdMs(TOUR.i); tourCard(TOUR.i); isoStart(TOUR.i); $('tourGo').textContent = ''; TOUR.dirty = true; if (STOPS[TOUR.i + 1]) setTimeout(() => TOUR.on && preload(STOPS[TOUR.i + 1]), 900); }
    }
  } else {
    if (TOUR.phase === 'hold') isoFrame(dt);
    if (TOUR.phase === 'intro' && TOUR.from && TOUR.to) { const e = ease(f); TOUR.cam = { x: TOUR.from.x + (TOUR.to.x - TOUR.from.x) * e, y: TOUR.from.y + (TOUR.to.y - TOUR.from.y) * e, z: TOUR.from.z + (TOUR.to.z - TOUR.from.z) * e }; TOUR.dirty = true; }
    if (TOUR.dirty) drawTour(false);
    if (f >= 1) {
      if (TOUR.phase === 'end') { if (pin) { TOUR.i = -1; TOUR.loops++; tourNext(); } else { TOUR.on = false; show(si + 1); return; } }
      else tourNext();
    }
  }
  TOUR.raf = requestAnimationFrame(tourFrame);
}
function playTour(on) {
  cancelAnimationFrame(TOUR.raf); TOUR.on = on; isoStop(); if (!on) return; isoLoad();
  const { w, h } = tourSize();
  const oc = overviewCam(w, h); TOUR.to = oc; TOUR.from = { ...oc, z: oc.z - cfg('tv.overview_push', .14) };   // the opening map drifts slowly in
  TOUR.cam = TOUR.from; TOUR.i = -1; TOUR.phase = 'intro'; TOUR.t = 0; TOUR.dur = T_INTRO; TOUR.last = 0; TOUR.dirty = true;
  const go = Q.get('stop'), gi = go ? STOPS.findIndex(s => s.code === go || s.name.toLowerCase() === go.toLowerCase()) : -1; if (gi > 0) TOUR.i = gi - 1;   // ?stop=male starts the trip at that island
  $('tourCard').classList.remove('in'); $('tourN').textContent = `${STOPS.length} islands`; $('tourGo').textContent = TOUR_GO;
  preload(STOPS[TOUR.i + 1] || STOPS[0]);
  TOUR.raf = requestAnimationFrame(tourFrame);
}
const TOUR_GO = (TV.greeting_place || HN).replace(/^./, c => c.toUpperCase()) + ', north to south';
const holdMs = i => i != null && isCity(STOPS[i]) ? cfg('tv.city.hold_ms', 18000) : PHONE() ? cfg('tv.tour_hold_ms_phone', 10000) : cfg('tv.tour_hold_ms_tv', 8000);   // time at each island: longer on phones, where the card takes longer to read; longest at Malé, which glides on to Hulhumalé
const tourDur = () => T_INTRO + STOPS.reduce((n, _, i) => n + holdMs(i) + 4000, 0) + 6000;

/* 3D island stops: at each island the map tilts into a 3D view and slowly turns, while the weather plays above it:
   the sun coming out from behind clouds, drifting cloud, rain, or a thunderstorm with lightning. The clouds are
   sprites rendered in Blender (scripts/blender/clouds.py); the 3D is a CSS perspective tilt of the map canvas plus a
   matching 2D canvas for the sky, so it needs no WebGL and stays light on phones. */
const ISOC = () => cfg('tv.island3d', {});
const isoZoomOut = () => ISOC().enabled === false ? 0 : num(ISOC().zoom_out) != null ? ISOC().zoom_out : 1;   // how far the camera pulls back over the island in 3D, in map zoom levels (1 = twice as wide)
const isoCloud = () => num(ISOC().cloud_scale) != null ? ISOC().cloud_scale : .36;   // cloud size against the screen
const ISO = { img: null, dark: null, ok: false, on: false, k: 0, th: 0, p: null, mode: '', day: true, cl: [], far: [], rain: [], spl: [], bolt: null, nextBolt: 0, flash: 0, t: 0, kind: '', stars: null };
function isoLoad() {
  if (ISO.img || ISOC().enabled === false) return;
  const base = ISOC().clouds_path || 'img/clouds/', N = ['cu1', 'cu2', 'cu3', 'cu4', 'cb1', 'cb2', 'cb3', 'fw1', 'fw2', 'fw3', 'fw4']; ISO.img = {}; ISO.dark = {}; let left = N.length;
  N.forEach(n => { const im = new Image(); im.decoding = 'async';
    im.onload = () => { ISO.img[n] = im; const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d');   // a rain-cloud copy: the same shape, slate grey
      x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = n[1] === 'b' ? 'rgba(38,46,62,.62)' : 'rgba(52,62,80,.55)'; x.fillRect(0, 0, c.width, c.height); ISO.dark[n] = c;
      const sw = 128, sh = Math.max(8, Math.round(sw * im.height / im.width)), q = document.createElement('canvas'); q.width = sw; q.height = sh; const y = q.getContext('2d');   // the cloud's shadow: its own outline (only its solid part), soft at the edge, dark
      y.drawImage(im, 0, 0, sw, sh); const id = y.getImageData(0, 0, sw, sh), dd = id.data;
      for (let o = 0; o < dd.length; o += 4) { dd[o] = 2; dd[o + 1] = 8; dd[o + 2] = 20; dd[o + 3] = Math.max(0, Math.min(255, (dd[o + 3] - 90) * 2.2)); }
      y.putImageData(id, 0, 0); ISO.sh = ISO.sh || {}; ISO.sh[n] = q;
      if (!--left) ISO.ok = true; };
    im.onerror = () => { if (!--left) ISO.ok = Object.keys(ISO.img).length > 0; };
    im.src = base + n + '.webp?v=__BUILD__'; });
}
const rnd = (a, b) => a + Math.random() * (b - a);
function isoStart(i) {   // set up the weather for this island
  ISO.on = ISOC().enabled !== false; if (!ISO.on) return; isoLoad();
  const w = D.tour && D.tour[i], c = (w && w.current) || {}, k = wmo(c.weather_code)[1], { w: vw, h: vh } = tourSize(), m = Math.min(vw, vh);
  ISO.kind = k; ISO.day = c.is_day !== 0; ISO.t = 0; ISO.rain = []; ISO.spl = []; ISO.bolt = null; ISO.nextBolt = rnd(900, 2200); ISO.flash = 0;
  ISO.wdir = num(c.wind_direction_10m) != null ? c.wind_direction_10m : 60; ISO.wkt = num(c.wind_speed_10m) || 8;
  const wet = /drizzle|rain|heavy|thunder/.test(k), cc = num(c.cloud_cover) != null ? c.cloud_cover : 50;
  const fair = (k === 'clear' || k === 'partly') && ISOC().fair_clouds !== false;   // fair days: loose, broken fair-weather puffs, not big round heaps
  const nFore = k === 'clear' ? 2 : k === 'partly' ? 3 : k === 'thunder' ? 7 : wet ? 6 : 6 + Math.round(cc / 40);
  const F = focus(vw, vh, true), sp = m * (num(ISOC().spread) != null ? ISOC().spread : .4), cs = isoCloud();   // clouds spread wide and shallow, so they stay inside the picture
  ISO.cl = [...Array(nFore)].map((_, j) => {   // clouds in 3D over the island, each with a shadow on the ground
    const cb = k === 'thunder' && j < 3, a = (j / nFore) * Math.PI * 2 + rnd(-.4, .4), rr = (wet ? rnd(.05, .55) : rnd(.35, 1)) * sp;
    return { x: F.x + Math.cos(a) * rr * 1.25, y: F.y + Math.sin(a) * rr * .5 - (wet ? sp * .1 : 0), h: (cb ? .2 : rnd(.16, .3)) * m * cs * (k === 'fog' ? .45 : 1),
      s: (cb ? rnd(.7, .85) : fair ? rnd(.4, .56) : rnd(.42, .62)) * m * cs, n: cb ? 'cb' + (1 + j % 3) : (fair ? 'fw' : 'cu') + (1 + (j * 7 + i) % 4), vx: rnd(.6, 1.2), ph: rnd(0, 6) };
  });
  // far clouds in front of the sun, which part to let it out on a fair day (or stay shut when it is overcast)
  const part = k === 'clear' || k === 'partly';
  ISO.far = part || k === 'cloud' || k === 'fog' ? [...Array(part ? 4 : 5)].map((_, j) => ({ dx: (j - (part ? 1.5 : 2)) * m * .13, dy: rnd(-.03, .03) * m, s: rnd(.36, .5) * m * cs, n: (fair ? 'fw' : 'cu') + (1 + (j + i) % 4), dir: j < (part ? 2 : 2.5) ? -1 : 1, open: part })) : [];
  ISO.city = isCity(STOPS[i]); ISO.cityTrees = null; if (ISO.city) City3D.load(CITYC().model);
  ISO.dio = null; ISO.dk = 0; dioSprites(); dioGet(STOPS[i]).then(md => { if (md && ISO.on && TOUR.i === i) ISO.dio = dioPrep(md); });
  if (!ISO.stars) ISO.stars = [...Array(90)].map(() => [Math.random(), Math.random() * .9, rnd(.4, 1.4), rnd(0, 6)]);
}
/* Island dioramas (round 3). Each island's own satellite picture is read once (sea, sand, green, roofs), and the 3D view
   raises the island above the sea with a sandy shore and surf, stands buildings where the roofs are, and palms and other
   trees, swaying in the wind, where the green is. Where things stand comes from the picture; heights, tree shapes and
   wall colours are stylised. The trees are sprites rendered in Blender (scripts/blender/trees.py). */
const DIOC = () => ISOC().diorama || {};
const DIO = { m: new Map(), tr: null, dk: {} };
const TREES = ['palm1', 'palm2', 'palm3', 'palm4', 'tree1', 'tree2'];
function dioSprites() {
  if (DIO.tr || DIOC().enabled === false) return; DIO.tr = {}; const base = DIOC().trees_path || 'img/trees/';
  TREES.forEach(n => { const im = new Image(); im.decoding = 'async';
    im.onload = () => { DIO.tr[n] = im; DIO.dk[n] = [.78, DIOC().night_light || .66].map(a => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d');   // copies for grey days and for night
      x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = `rgba(6,14,28,${1 - a})`; x.fillRect(0, 0, c.width, c.height); return c; }); };
    im.src = base + n + '.webp?v=__BUILD__'; });
}
const mpp0 = lat => 156543.034 * Math.cos(rad(lat));   // metres per world pixel at zoom 0
function dioGet(s) {   // the island model for a stop (a promise, worked out once)
  if (!s || DIOC().enabled === false || ISOC().enabled === false) return Promise.resolve(null);
  const key = s.lat + ',' + s.lon, t0 = performance.now(); if (!DIO.m.has(key)) DIO.m.set(key, dioBuild(s).then(m => (dioNote(s, m ? `ok ${m.cells} cells, ${m.trees.length} trees, ${m.bld.length} buildings, ${m.edges.length} shore, pin ${m.off} m, ${Math.round(performance.now() - t0)} ms` : 'no land'), m)).catch(e => (dioNote(s, 'failed: ' + (e && e.name)), null)));
  return DIO.m.get(key);
}
const DIAG = /[?&]diag\b/.test(location.search);
function dioNote(s, t) { if (!DIAG) return; DIO.notes = (DIO.notes || '') + ` | ${s.name}: ${t}`; document.title = 'dio' + DIO.notes; }   // ?diag shows how each island model went, in the page title
async function dioBuild(s) {
  const Z = DIOC().zoom || 15, n = 2 ** Z, c0 = W0(s.lon, s.lat), mpp = mpp0(s.lat) / n;
  const R = Math.round((DIOC().radius_km || 1.8) * 1000 / mpp), x0 = Math.round(c0.x * n - R), y0 = Math.round(c0.y * n - R), S = 2 * R;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true }), jobs = []; let got = 0;
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + S) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + S) / 256); ty++)
    jobs.push(img(ESRI.replace('{z}', Z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty) + (ESRI.includes('?') ? '&' : '?') + 'cors=1').then(im => { if (im) { g.drawImage(im, tx * 256 - x0, ty * 256 - y0); got++; } }));
  // the picture is read with its own address (cors=1), so a copy the map already fetched without permission to read it is not reused
  await Promise.all(jobs); if (!got) throw Object.assign(new Error('no tiles'), { name: 'NoTiles' });
  const px = g.getImageData(0, 0, S, S).data, C = 2, N = Math.floor(S / C), cls = new Uint8Array(N * N), col = new Uint8Array(N * N * 3);
  // 1. each cell of the picture: 0 sea, lagoon or reef, 1 sand, 2 trees and bush, 3 roofs, roads and open ground.
  //    Colour alone mixes up a shallow reef flat with a town and sea grass with trees, so texture decides too: a town and
  //    tree tops are busy (light and dark side by side), a reef flat or a lagoon is smooth.
  const sL = new Float32Array(N * N), sQ = new Float32Array(N * N), tex = new Float32Array(N * N), TX = DIOC().texture || [3, 15];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let r = 0, gg = 0, b = 0, l1 = 0, l2 = 0; for (let v = 0; v < C; v++) for (let u = 0; u < C; u++) { const o = ((j * C + v) * S + i * C + u) * 4, l = .3 * px[o] + .59 * px[o + 1] + .11 * px[o + 2]; r += px[o]; gg += px[o + 1]; b += px[o + 2]; l1 += l; l2 += l * l; }
    const k = j * N + i; col[k * 3] = r / (C * C); col[k * 3 + 1] = gg / (C * C); col[k * 3 + 2] = b / (C * C); sL[k] = l1; sQ[k] = l2;
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0, q = 0, m = 0;   // spread of light over about 30 m around the cell
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const x = i + u, y = j + v; if (x < 0 || y < 0 || x >= N || y >= N) continue; const k = y * N + x; a += sL[k]; q += sQ[k]; m += C * C; }
    tex[j * N + i] = Math.sqrt(Math.max(0, q / m - (a / m) ** 2)); }
  for (let k = 0; k < N * N; k++) { const r = col[k * 3], gg = col[k * 3 + 1], b = col[k * 3 + 2], L = .3 * r + .59 * gg + .11 * b, t = tex[k];
    cls[k] = (b - r > 22 && b > gg * .82) || r + gg + b < 36 ? 0
      : (gg >= r - 6 && gg > b + 10 && L < 135) ? (t >= (L < 70 ? 0 : TX[0]) ? 2 : 0)   // green: trees and bush (a flat green is sea grass)
      : t >= TX[1] ? 3                                                  // busy: roofs, streets, harbour walls
      : (r > b + 12 && L > 165) ? 1 : 0; }                              // smooth and bright: beach; smooth and dull: reef flat
  const at = (i, j) => i < 0 || j < 0 || i >= N || j >= N ? 0 : cls[j * N + i], land = (i, j) => at(i, j) > 0;
  for (let pass = 0; pass < 2; pass++) {   // tidy specks: lone land in the sea goes, small pools on land are filled
    const nx = cls.slice();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let L = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if ((u || v) && land(i + u, j + v)) L++;
      const k = j * N + i; if (cls[k] && L < 3) nx[k] = 0; else if (!cls[k] && L >= 6) nx[k] = 3; }
    cls.set(nx);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; if (cls[k] !== 3) continue;   // ground next to the sea is beach
    let sea = false; for (let v = -2; v <= 2 && !sea; v++) for (let u = -2; u <= 2; u++) if (!land(i + u, j + v)) { sea = true; break; } if (sea) cls[k] = 1; }
  // land that is all edge (a reef crest, a line of surf, a sand spit under water) is not an island: each piece of land
  // stays only if some of it lies a good 30 m from the sea
  { const inner = k => { const i = k % N, j = (k / N) | 0; for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) if (!land(i + u, j + v)) return false; return true; };
    const vis = new Uint8Array(N * N); for (let k0 = 0; k0 < N * N; k0++) { if (vis[k0] || !cls[k0]) continue; const comp = [k0], st2 = [k0]; vis[k0] = 1; let core = 0;
      while (st2.length) { const k = st2.pop(), i = k % N, j = (k / N) | 0; if (inner(k)) core++; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= N || b >= N) continue; const q = b * N + a; if (!vis[q] && cls[q]) { vis[q] = 1; st2.push(q); comp.push(q); } } }
      if (core < 6) for (const q of comp) cls[q] = 0; } }
  // 2. the island itself: the land joined to the capital's own spot, for framing the camera
  let best = -1, bd = 1e9; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (cls[j * N + i]) { const d = (i - N / 2) ** 2 + (j - N / 2) ** 2; if (d < bd) { bd = d; best = j * N + i; } }
  if (best < 0) return null;
  // the capital's pin stands on its island: if the listed spot is in the water, it moves to the nearest land (and ?diag says how far)
  const off = Math.round(Math.sqrt(bd) * C * mpp), pin = [(x0 + ((best % N) + .5) * C) / n, (y0 + (((best / N) | 0) + .5) * C) / n];
  const seen = new Uint8Array(N * N), st = [best]; let bx0 = N, by0 = N, bx1 = 0, by1 = 0, cnt = 0; seen[best] = 1;
  while (st.length) { const k = st.pop(), i = k % N, j = (k / N) | 0; cnt++; if (i < bx0) bx0 = i; if (i > bx1) bx1 = i; if (j < by0) by0 = j; if (j > by1) by1 = j;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= N || b >= N) continue; const q = b * N + a; if (!seen[q] && cls[q]) { seen[q] = 1; st.push(q); } } }
  // 3. the shore, traced with marching squares between cell centres (smooth diagonals, no staircase), each piece with
  //    the direction of the sea, so the 3D view can tell which sides face the camera
  //    Only pieces of land of a real size get a shore: specks on the reef flat would fill the sea with little walls and waves
  const comp = new Int32Array(N * N).fill(-1), csz = [], minC = DIOC().shore_min_cells || 40;
  for (let k0 = 0; k0 < N * N; k0++) if (cls[k0] && comp[k0] < 0) { const id = csz.length, st2 = [k0]; let z = 0; comp[k0] = id;
    while (st2.length) { const k = st2.pop(), i = k % N, j = (k / N) | 0; z++;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const a = i + u, b = j + v; if (a < 0 || b < 0 || a >= N || b >= N) continue; const q = b * N + a; if (comp[q] < 0 && cls[q]) { comp[q] = id; st2.push(q); } } }
    csz.push(z); }
  const big = (i, j) => land(i, j) && csz[comp[j * N + i]] >= minC;
  const edges = [], CX = i => (x0 + (i + .5) * C) / n, CY = j => (y0 + (j + .5) * C) / n;
  for (let j = -1; j < N; j++) for (let i = -1; i < N; i++) {
    const q = [big(i, j), big(i + 1, j), big(i + 1, j + 1), big(i, j + 1)], kk = q[0] | q[1] << 1 | q[2] << 2 | q[3] << 3; if (!kk || kk === 15) continue;
    const mid = [[i + .5, j], [i + 1, j + .5], [i + .5, j + 1], [i, j + .5]], cut = [];   // the square's sides that cross the shore
    for (let e = 0; e < 4; e++) if (q[e] !== q[(e + 1) % 4]) cut.push(e);
    const pairs = cut.length === 2 ? [[cut[0], cut[1]]] : [[0, 1], [2, 3]];
    let wx = 0, wy = 0, wn = 0; [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], e) => { if (!q[e]) { wx += i + u; wy += j + v; wn++; } });
    for (const [e1, e2] of pairs) { const [ax, ay] = mid[e1], [bx, by] = mid[e2], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      let nx = -dy / L, ny = dx / L; if (nx * (wx / wn - (ax + bx) / 2) + ny * (wy / wn - (ay + by) / 2) < 0) { nx = -nx; ny = -ny; }
      edges.push([CX(ax), CY(ay), CX(bx), CY(by), nx, ny]); }
  }
  const U = C / n, X = i => (x0 + i * C) / n, Y = j => (y0 + j * C) / n;   // cell corner to world position at zoom 0
  // 4. trees on the green, thinned to a number a phone can draw
  const ph = PHONE(), tCap = ph ? (DIOC().trees_phone || 170) : (DIOC().trees_tv || 460), bCap = ph ? (DIOC().buildings_phone || 260) : (DIOC().buildings_tv || 720);
  let nv = 0, nb = 0; for (let k = 0; k < N * N; k++) { if (cls[k] === 2) nv++; else if (cls[k] === 3) nb++; }
  const trees = [], keep = Math.min(1, tCap / Math.max(1, nv));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { if (cls[j * N + i] !== 2 || hsh(i, j) > keep) continue;
    const h = hsh(i + 7, j + 3); trees.push({ x: X(i + hsh(i, j + 9)), y: Y(j + hsh(i + 5, j)), t: h < .72 ? TREES[(h * 5.55) | 0] : TREES[4 + ((h * 7) | 0) % 2], s: .8 + hsh(j, i) * .45, ph: h * 6.28 }); }
  // 5. buildings on the roofs: cells grouped into blocks so a dense town stays within what can be drawn
  let B = 1; while (nb / (B * B) > bCap && B < 8) B++;
  const urban = nb * U * U * (mpp0(s.lat) ** 2) > 1.2e6, bld = [];   // more than about 1.2 km² of roofs: a town of taller buildings
  for (let j = 0; j + B <= N; j += B) for (let i = 0; i + B <= N; i += B) {
    let m = 0, r = 0, gg = 0, b = 0; for (let v = 0; v < B; v++) for (let u = 0; u < B; u++) { const k = (j + v) * N + i + u; if (cls[k] === 3) { m++; r += col[k * 3]; gg += col[k * 3 + 1]; b += col[k * 3 + 2]; } }
    if (m * 2 < B * B) continue; const h = hsh(i * 3 + 1, j * 5 + 2);
    const fw = DIOC().footprint || .46;   // each block's roof is cut from the satellite picture itself, so the town keeps its real look
    bld.push({ x: X(i + B / 2), y: Y(j + B / 2), w: U * B * fw, fl: urban ? 3 + Math.round(h * h * 7) : 1 + Math.round(h * h * (DIOC().floors_small || 1.4)), rgb: [r / m, gg / m, b / m], win: hsh(i, j * 2) < .4,
      sx: (i + B / 2 - B * fw) * C, sy: (j + B / 2 - B * fw) * C, ss: 2 * B * fw * C });
  }
  if (DIAG) {   // ?diag: the picture beside how it was read (blue sea, yellow sand, green trees, red roofs)
    const d = document.createElement('canvas'); d.width = N * 2; d.height = N; const x = d.getContext('2d'); x.drawImage(cv, 0, 0, S, S, 0, 0, N, N);
    const id = x.getImageData(N, 0, N, N), P = [[20, 40, 90], [240, 210, 120], [40, 160, 60], [220, 50, 50]];
    for (let k = 0; k < N * N; k++) { const c = P[cls[k]]; id.data.set([c[0], c[1], c[2], 255], k * 4); } x.putImageData(id, N, 0);
    d.style.cssText = 'position:fixed;left:0;bottom:0;z-index:99;width:44vw;image-rendering:pixelated'; (document.getElementById('dioDiag') || {}).remove?.(); d.id = 'dioDiag'; document.body.appendChild(d); }
  return { edges, trees, bld, pin, off, tex: cv, mpp0: mpp0(s.lat), bb: [X(bx0), Y(by0), X(bx1 + 1), Y(by1 + 1)], c: [(X(bx0) + X(bx1 + 1)) / 2, (Y(by0) + Y(by1 + 1)) / 2], cells: cnt };
}
// the camera for the 3D view: the whole island in the free part of the screen, not too near and not too far
function dioCam(m, s, w, h) {
  const R = $('stage').getBoundingClientRect(), F = focus(w, h, true), port = h > w, sz = stopZoom(w), bw = m.bb[2] - m.bb[0], bh = m.bb[3] - m.bb[1];
  const fit = DIOC().fit || (port ? .78 : .46), z = Math.max(sz - (DIOC().zoom_out_max ?? 1), Math.min(sz + (DIOC().zoom_in_max ?? 1.4), Math.log2(Math.min(R.width * fit / bw, R.height * (port ? .34 : .6) / bh))));
  return { x: m.c[0] - (F.x - w / 2) / 2 ** z, y: m.c[1] - (F.y - h / 2) / 2 ** z, z };
}
const mixCam = (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
function dioPrep(m) {   // colours for this stop's light, worked out once
  const lm = !ISO.day ? (DIOC().night_light || .66) : /heavy|thunder/.test(ISO.kind) ? .62 : /drizzle|rain/.test(ISO.kind) ? .72 : /cloud|fog/.test(ISO.kind) ? .84 : 1;
  const C = (v, a) => Math.max(0, Math.min(255, Math.round(v * a * lm))), rgb = (c, a) => `rgb(${C(c[0], a)},${C(c[1], a)},${C(c[2], a)})`;
  const WALL = [[236, 232, 222], [226, 222, 214], [240, 228, 206], [214, 226, 232], [232, 214, 206]];
  m.bld.forEach((b, i) => { const wl = WALL[i % WALL.length].map((v, j) => v * .55 + b.rgb[j] * .45), rf = b.rgb.map(v => v * .8 + 40); b.top = rgb(rf, 1.05); b.fr = rgb(wl, .8); b.sl = rgb(wl, .64); b.sr = rgb(wl, .9); });
  if (m.tex && !m.texL) {   // the roof picture in this stop's light (the same light the map underneath gets)
    const t = document.createElement('canvas'); t.width = m.tex.width; t.height = m.tex.height; const x = t.getContext('2d'); x.drawImage(m.tex, 0, 0);
    if (lm < .99) { x.fillStyle = `rgba(${!ISO.day ? '4,10,28' : '10,16,26'},${(1 - lm).toFixed(2)})`; x.fillRect(0, 0, t.width, t.height); } m.texL = t; }
  m.crests = [...Array(PHONE() ? 14 : 26)].map(() => [rnd(-.7, 1.7), rnd(-.7, 1.7), rnd(0, 1), rnd(.6, 1.2)]);   // open-sea wave crests, spread around the island
  m.sand = rgb([206, 188, 148], .82); m.lm = lm; m.night = !ISO.day; m.dark = !ISO.day ? 1 : lm < .9 ? 0 : -1;
  return m;
}
function dioDraw(c, P, k, r, vw, vh, hz, T) {   // draw the raised island, buildings and trees on the 3D overlay
  const m = ISO.dio, a = k * ease(Math.min(1, ISO.dk)); if (!m && ISO.city && a >= .02) { cityDraw(c, ISO.p, r, vw, vh, a, T); return; } if (!m || a < .02) return;   // the city stands even if the island's picture could not be read
  const cam = TOUR.cam, Z = 2 ** cam.z, M = Z / m.mpp0, hx = DIOC().height_x || 2.4, mn = Math.min(vw, vh), X = wx => (wx - cam.x) * Z + vw / 2, Y = wy => (wy - cam.y) * Z + vh / 2;
  const out = (p, e = 60) => p[0] < -e || p[0] > vw + e || p[1] < hz - 10 || p[1] > vh + e;
  // 1. the island's side, from the land down to the sea, and a line of surf at its foot
  const sh = Math.max(mn * .004, (DIOC().shore_m || 7) * hx * M) * a, foot = [];
  if (DIOC().waves !== false) dioWaves(c, m, X, Y, out, sh, mn, a, T);
  c.fillStyle = m.sand; c.beginPath();
  for (const e of m.edges) {
    const ax = X(e[0]), ay = Y(e[1]), bx = X(e[2]), by = Y(e[3]), A0 = isoProj(ax, ay, 0); if (out(A0, 200)) continue;
    const B0 = isoProj(bx, by, 0), A1 = isoProj(ax, ay, -sh), B1 = isoProj(bx, by, -sh), Wp = isoProj((ax + bx) / 2 + e[4] * 4, (ay + by) / 2 + e[5] * 4, 0);
    const ex = B0[0] - A0[0], ey = B0[1] - A0[1], s1 = ex * (Wp[1] - A0[1]) - ey * (Wp[0] - A0[0]), s2 = ex * ((A1[1] + B1[1]) / 2 - A0[1]) - ey * ((A1[0] + B1[0]) / 2 - A0[0]);
    if (s1 * s2 <= 0) continue;   // this side faces away from the camera
    c.moveTo(A0[0], A0[1]); c.lineTo(B0[0], B0[1]); c.lineTo(B1[0], B1[1]); c.lineTo(A1[0], A1[1]); c.closePath(); foot.push(A1, B1);
  }
  c.fill();
  c.strokeStyle = `rgba(240,248,255,${(.45 + .25 * Math.sin(T * 1.7)) * (m.night ? .4 : 1)})`; c.lineWidth = Math.max(1, mn * .0016); c.beginPath();
  for (let i = 0; i < foot.length; i += 2) { c.moveTo(foot[i][0], foot[i][1] + 1); c.lineTo(foot[i + 1][0], foot[i + 1][1] + 1); } c.stroke();
  if (ISO.city && cityDraw(c, P, r, vw, vh, a, T)) { if (DIOC().wind_arrow !== false) dioArrow(c, m, X, Y, mn, a, T); return; }
  // 2. buildings and trees, far to near
  const L = DIO.list || (DIO.list = []); L.length = 0;
  const th = Math.max(mn * .011, (DIOC().tree_m || 16) * hx * M), fl = Math.max(mn * .0022, 3.2 * hx * M);
  for (let i = 0; i < m.bld.length; i++) { const b = m.bld[i], x = X(b.x), y = Y(b.y), p = isoProj(x, y, 0); if (out(p)) continue; L.push([p[3], 0, i, x, y, p]); }
  if (DIO.tr) for (let i = 0; i < m.trees.length; i++) { const t = m.trees[i], x = X(t.x), y = Y(t.y), p = isoProj(x, y, 0); if (out(p)) continue; L.push([p[3], 1, i, x, y, p]); }
  L.sort((u, v) => u[0] - v[0]);
  const wind = Math.min(1, (ISO.wkt || 8) / 30), to = rad((ISO.wdir || 60) + 180), lean = Math.sin(to - ISO.th) * .08 * wind, amp = reduce() ? 0 : .025 + .07 * wind, sp = 1.1 + 1.6 * wind;
  c.fillStyle = 'rgba(0,12,6,.28)'; c.beginPath();   // tree shadows, all in one go
  for (const o of L) if (o[1]) { const t = m.trees[o[2]], p = o[5], rr = th * t.s * p[2] * .24 * a; c.moveTo(p[0] + rr * 1.6, p[1]); c.ellipse(p[0] + rr * .6, p[1], rr, rr * .45, 0, 0, 7); }
  c.fill();
  for (const o of L) {
    const p = o[5];
    if (o[1]) {   // a tree, swaying about its foot
      const t = m.trees[o[2]], im = m.dark >= 0 ? (DIO.dk[t.t] || [])[m.dark] : DIO.tr[t.t]; if (!im) continue;
      const H = th * t.s * p[2] * a, W = H * im.width / im.height, ang = lean + amp * Math.sin(T * sp + t.ph) + amp * .4 * Math.sin(T * sp * 2.3 + t.ph * 1.7), cs = Math.cos(ang) * r, sn = Math.sin(ang) * r;
      c.setTransform(cs, sn, -sn, cs, p[0] * r, p[1] * r); c.drawImage(im, -W / 2, -H, W, H); c.setTransform(r, 0, 0, r, 0, 0);
    } else {   // a building: its roof and the two walls the camera can see
      const b = m.bld[o[2]], w = b.w * Z, h = b.fl * fl * a, x = o[3], y = o[4];
      const A = isoProj(x - w, y - w, h), B = isoProj(x + w, y - w, h), Cc = isoProj(x + w, y + w, h), Dd = isoProj(x - w, y + w, h), C0 = isoProj(x + w, y + w, 0), D0 = isoProj(x - w, y + w, 0);
      c.fillStyle = b.fr; c.beginPath(); c.moveTo(D0[0], D0[1]); c.lineTo(C0[0], C0[1]); c.lineTo(Cc[0], Cc[1]); c.lineTo(Dd[0], Dd[1]); c.fill();
      if (p[0] > P.ox) { const A0 = isoProj(x - w, y - w, 0); c.fillStyle = b.sl; c.beginPath(); c.moveTo(A0[0], A0[1]); c.lineTo(D0[0], D0[1]); c.lineTo(Dd[0], Dd[1]); c.lineTo(A[0], A[1]); c.fill(); }
      else { const B0 = isoProj(x + w, y - w, 0); c.fillStyle = b.sr; c.beginPath(); c.moveTo(C0[0], C0[1]); c.lineTo(B0[0], B0[1]); c.lineTo(B[0], B[1]); c.lineTo(Cc[0], Cc[1]); c.fill(); }
      if (m.texL && DIOC().roof_texture !== false) { const q = b.ss;   // the roof: its own patch of the satellite picture, laid on top
        c.setTransform((B[0] - A[0]) / q * r, (B[1] - A[1]) / q * r, (Dd[0] - A[0]) / q * r, (Dd[1] - A[1]) / q * r, A[0] * r, A[1] * r); c.drawImage(m.texL, b.sx, b.sy, q, q, 0, 0, q, q); c.setTransform(r, 0, 0, r, 0, 0); }
      else { c.fillStyle = b.top; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.lineTo(Cc[0], Cc[1]); c.lineTo(Dd[0], Dd[1]); c.fill(); }
      if (m.night && b.win && h > 2) { c.fillStyle = 'rgba(255,206,120,.85)'; const q = .3; c.fillRect(D0[0] + (C0[0] - D0[0]) * q, Dd[1] + (D0[1] - Dd[1]) * .3, Math.max(1, (C0[0] - D0[0]) * .4), Math.max(1, (D0[1] - Dd[1]) * .25)); }
    }
  }
  if (DIOC().wind_arrow !== false) dioArrow(c, m, X, Y, mn, a, T);
}
/* The sea around the island moves: rows of crests ride across the open water with the wind, and rings of swell come in
   to the shore, rising and turning white as they break on it. The look is stylised; the direction is the wind's now. */
function dioWaves(c, m, X, Y, out, sh, mn, a, T) {
  const to = rad((ISO.wdir || 60) + 180), dx = Math.sin(to), dy = -Math.cos(to), px = -dy, py = dx, still = reduce(), ph = PHONE();
  const b0 = X(m.bb[0]), b1 = Y(m.bb[1]), bw = X(m.bb[2]) - b0, bh = Y(m.bb[3]) - b1, span = Math.max(bw, bh) * 2.4, sp = mn * (.012 + .02 * Math.min(1, (ISO.wkt || 8) / 25));
  const lit = m.night ? .35 : m.lm, L = mn * .045;
  c.lineCap = 'round'; c.lineWidth = Math.max(1, mn * .0022);
  for (const q of m.crests) {   // open sea: short crests across the wind, drifting downwind, fading in and out
    const u = still ? q[2] : (q[2] + T * sp * q[3] / span) % 1, f = Math.sin(u * Math.PI), ox = b0 + q[0] * bw + dx * (u - .5) * span, oy = b1 + q[1] * bh + dy * (u - .5) * span;
    const A = isoProj(ox - px * L * q[3], oy - py * L * q[3], -sh), B = isoProj(ox + px * L * q[3], oy + py * L * q[3], -sh), Cm = isoProj(ox + dx * L * .18, oy + dy * L * .18, -sh); if (out(Cm)) continue;
    c.strokeStyle = `rgba(226,240,255,${(.18 + .3 * f) * f * a * lit})`; c.beginPath(); c.moveTo(A[0], A[1]); c.quadraticCurveTo(Cm[0], Cm[1], B[0], B[1]); c.stroke();
  }
  const rings = ph ? [0, .5] : [0, .34, .67], D = mn * (DIOC().wave_reach || .035), step = ph && m.edges.length > 900 ? 2 : 1;
  for (const f0 of rings) {   // the shore: swell rings come in and break
    const u = still ? f0 : (T * .22 + f0) % 1, off = (1 - u) * D, al = Math.sin(u * Math.PI) ** 1.5 * (u > .75 ? 1 : .6) * a * lit;
    if (al < .02) continue;
    c.strokeStyle = `rgba(240,248,255,${.75 * al})`; c.lineWidth = Math.max(1, mn * (.0012 + .0026 * u)); c.beginPath();
    for (let i = 0; i < m.edges.length; i += step) { const e = m.edges[i], ax = X(e[0]) + e[4] * off, ay = Y(e[1]) + e[5] * off, A = isoProj(ax, ay, -sh); if (out(A, 120)) continue;
      const B = isoProj(X(e[2]) + e[4] * off, Y(e[3]) + e[5] * off, -sh); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); }
    c.stroke();
  }
  c.lineCap = 'butt';
}
// the wind as a 3D arrow floating over the sea in front of the island, pointing the way the wind blows, with its speed
function dioArrow(c, m, X, Y, mn, a, T) {
  const to = rad((ISO.wdir || 60) + 180), dx = Math.sin(to), dy = -Math.cos(to), px = -dy, py = dx, Lh = mn * (DIOC().arrow_size || .085);
  const cx = (X(m.bb[0]) + X(m.bb[2])) / 2, cy = Y(m.bb[3]) + Lh * .95, bob = reduce() ? 0 : Math.sin(T * 1.6) * mn * .006, H = mn * .055 + bob, th = mn * .012;
  const O = [[-1, -.14], [.25, -.14], [.25, -.36], [1, 0], [.25, .36], [.25, .14], [-1, .14]].map(([u, v]) => [cx + (dx * u + px * v) * Lh, cy + (dy * u + py * v) * Lh]);
  const sea = Math.max(mn * .004, (DIOC().shore_m || 7) * (DIOC().height_x || 2.4) * (2 ** TOUR.cam.z) / m.mpp0) * a;
  const S = O.map(p => isoProj(p[0], p[1], -sea)), B = O.map(p => isoProj(p[0], p[1], H)), Tp = O.map(p => isoProj(p[0], p[1], H + th));
  if (S.some(p => p[0] < -40 || p[1] < -40 || p[0] > innerWidth + 40 || p[1] > innerHeight + 40)) return;
  c.globalAlpha = a; c.fillStyle = 'rgba(0,10,25,.28)'; c.beginPath(); S.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.fill();   // its shadow on the water
  const side = O.map((p, i) => [i, (B[i][3] + B[(i + 1) % 7][3]) / 2]).sort((u, v) => u[1] - v[1]);
  for (const [i] of side) { const j = (i + 1) % 7, ex = O[j][0] - O[i][0], ey = O[j][1] - O[i][1], lam = .45 + .35 * Math.max(0, (ey - ex) / Math.hypot(ex, ey));
    c.fillStyle = `rgb(${Math.round(190 * lam)},${Math.round(60 * lam)},${Math.round(40 * lam)})`; c.beginPath(); c.moveTo(B[i][0], B[i][1]); c.lineTo(B[j][0], B[j][1]); c.lineTo(Tp[j][0], Tp[j][1]); c.lineTo(Tp[i][0], Tp[i][1]); c.fill(); }
  const g = c.createLinearGradient(Tp[0][0], Tp[0][1], Tp[3][0], Tp[3][1]); g.addColorStop(0, '#fb923c'); g.addColorStop(1, '#fde047');
  c.fillStyle = g; c.beginPath(); Tp.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.fill(); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1.2; c.stroke();
  const fs = Math.round(mn * .026), L0 = isoProj(cx, cy, H + th + mn * .03), txt = `${compass(ISO.wdir)} ${Math.round(ISO.wkt)} kt`;
  c.font = `800 ${fs}px "JetBrains Mono",ui-monospace,monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const tw = c.measureText(txt).width + fs * .9; c.fillStyle = 'rgba(8,14,28,.6)'; c.beginPath(); c.roundRect ? c.roundRect(L0[0] - tw / 2, L0[1] - fs * .75, tw, fs * 1.5, fs * .4) : c.rect(L0[0] - tw / 2, L0[1] - fs * .75, tw, fs * 1.5); c.fill();
  c.fillStyle = '#fff'; c.fillText(txt, L0[0], L0[1]); c.fillStyle = 'rgba(203,213,225,.8)'; c.font = `700 ${Math.round(fs * .62)}px "JetBrains Mono",ui-monospace,monospace`; c.fillText('WIND', L0[0], L0[1] - fs * 1.2);
  c.textAlign = 'start'; c.globalAlpha = 1;
}
function dioPin(c, k, vw, vh, hz) {   // the capital's pin, standing above the island and its weather, so its name stays readable
  const m = ISO.dio, a = k * ease(Math.min(1, ISO.dk)); if (!m || a < .02) return;
  const cam = TOUR.cam, Z = 2 ** cam.z, mn = Math.min(vw, vh), X = wx => (wx - cam.x) * Z + vw / 2, Y = wy => (wy - cam.y) * Z + vh / 2, out = (p, e = 60) => p[0] < -e || p[0] > vw + e || p[1] < hz - 10 || p[1] > vh + e;
  c.globalAlpha = 1;
  const s = STOPS[TOUR.i]; if (s) { const q = m.pin ? { x: m.pin[0], y: m.pin[1] } : W0(s.lon, s.lat), g0 = isoProj(X(q.x), Y(q.y), 0), g1 = isoProj(X(q.x), Y(q.y), mn * .09 * a); if (!out(g0)) {
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 2; c.beginPath(); c.moveTo(g0[0], g0[1]); c.lineTo(g1[0], g1[1]); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.ellipse(g0[0], g0[1], mn * .006, mn * .0025, 0, 0, 7); c.fill();
    const rr = mn * .013, fs = Math.round(mn * (DIOC().name_size || .038)), fa = Math.round(fs * .46), tx = g1[0] + rr * 2;
    c.beginPath(); c.arc(g1[0], g1[1], rr, 0, 7); c.fillStyle = '#f43f5e'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke();
    c.textBaseline = 'alphabetic'; c.font = `800 ${fs}px "Plus Jakarta Sans",system-ui,sans-serif`; const nw = c.measureText(s.name).width;
    c.font = `700 ${fa}px "JetBrains Mono",ui-monospace,monospace`; const at = (s.atoll || '').toUpperCase() + ' ATOLL', aw = c.measureText(at).width;
    const bx = tx - fs * .3, by = g1[1] - fs * .82, bw = Math.max(nw, aw) + fs * .6, bh = fs * 1.02 + fa * 1.45;   // a dark glass plate behind the name, so it reads over any sky
    c.fillStyle = 'rgba(8,14,28,.55)'; c.beginPath(); c.roundRect ? c.roundRect(bx, by, bw, bh, fs * .22) : c.rect(bx, by, bw, bh); c.fill();
    c.fillStyle = '#fff'; c.font = `800 ${fs}px "Plus Jakarta Sans",system-ui,sans-serif`; c.fillText(s.name, tx, g1[1] + fs * .06);
    c.fillStyle = '#fcd34d'; c.font = `700 ${fa}px "JetBrains Mono",ui-monospace,monospace`; c.fillText(at, tx, g1[1] + fs * .06 + fa * 1.3); } }
}
/* Greater Malé in 3D (js/city3d.js). At the Malé stop the boxes give way to the real city: every building at its real
   outline and height (an estimate where none is recorded), the big mosques modelled, roofs coloured from the satellite
   picture, and the camera glides from Malé past the airport to Hulhumalé. With no WebGL the stop keeps the boxes. */
const CITYC = () => cfg('tv.city', {});
const isCity = s => !!(s && window.City3D && CITYC().enabled !== false && City3D.covers(s.lon, s.lat));
const cityRoofs = () => [{ key: 'male', zoom: PHONE() ? 16 : (CITYC().roof_zoom || 17) }, { key: 'hulhumale', zoom: 16 }];
function cityCam(vw, vh) {   // Malé first, then a glide past the airport to Hulhumalé, then held there
  const R = $('stage').getBoundingClientRect(), F = focus(vw, vh, true), port = vh > vw, fit = CITYC().fit || (port ? .9 : .62), sz = stopZoom(vw);
  const box = k => { const b = City3D.islandBox(k); if (!b) return null; const bw = b[2] - b[0], bh = b[3] - b[1], cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;   // the island filling most of the free part of the screen
    const z = Math.max(sz - 1, Math.min(sz + 2, Math.log2(Math.min(R.width * fit / bw, R.height * (port ? .42 : .78) / bh)))); return { x: cx - (F.x - vw / 2) / 2 ** z, y: cy - (F.y - vh / 2) / 2 ** z, z }; };
  const a = box(CITYC().first || 'male'), b = box(CITYC().second || 'hulhumale'); if (!a) return null; if (!b || CITYC().glide === false) return a;
  const f = Q.has('cityf') ? +Q.get('cityf') : TOUR.t / TOUR.dur, g0 = CITYC().glide_from ?? .42, g1 = CITYC().glide_to ?? .74;
  return mixCam(a, b, ease(Math.min(1, Math.max(0, (f - g0) / (g1 - g0)))));
}
function cityDraw(c, P, r, vw, vh, a, T) {
  const m = ISO.dio, cc = CITYC(), wind = Math.min(1, (ISO.wkt || 8) / 30), to = rad((ISO.wdir || 60) + 180);
  if (!ISO.cityTrees && m && DIO.tr && TREES.every(n => DIO.tr[n])) ISO.cityTrees = m.trees.map(t => [t.x, t.y, Math.max(0, TREES.indexOf(t.t)), (DIOC().tree_m || 16) * t.s * (cc.tree_scale || .75), t.ph]);
  return City3D.drawTV({ c, vw, vh, r, cam: TOUR.cam, P, th: ISO.th, grow: a, hx: cc.height_x || 1.5, night: m && m.night ? 1 : 0, light: m && !m.night ? m.lm : .95,
    roofs: cc.roofs === false ? '' : ESRI, roofSets: cityRoofs(), trees: ISO.cityTrees, treeImgs: ISO.cityTrees && TREES.map(n => DIO.tr[n]), dim: m && !m.night ? m.lm : 1,
    sway: { lean: Math.sin(to - ISO.th) * .08 * wind, amp: reduce() ? 0 : .025 + .07 * wind, sp: 1.1 + 1.6 * wind, T } });
}
function cityLabels(c, k, vw, vh, hz) {   // the big mosques and the other islands, named on short leader lines
  const M = City3D.meta, a = k * ease(Math.min(1, ISO.dk)); if (!M || !City3D.tvOK || a < .05 || CITYC().labels === false) return;
  const [Lo, La] = M.origin, o = W0(Lo, La), M0 = mpp0(La), cam = TOUR.cam, Z = 2 ** cam.z, K = Z / M0, hx = CITYC().height_x || 1.5, mn = Math.min(vw, vh);
  const L = [];
  for (const l of M.landmarks) if (l.name && (l.t === 'dome' || l.t === 'tent')) L.push([l.name, l.at[0], l.at[1], l.base + (l.drum || 0) + l.h, 0]);
  const mu = M.landmarks.find(l => l.name === 'Munnaaru'); if (mu) L.push(['Old Friday Mosque', mu.at[0], mu.at[1], mu.h, 0]);
  for (const [key, I] of Object.entries(M.islands)) if (key !== 'male') { const s = I.stop, p = W0(s.lon, s.lat); L.push([key === 'hulhule' ? 'Hulhulé · Velana Airport' : I.name, (p.x - o.x) * M0, -(p.y - o.y) * M0, 40, 1]); }
  c.textBaseline = 'middle'; c.textAlign = 'center'; const used = [];   // labels that would cover one another are lifted on longer lines
  for (const [name, mx, my, h, big] of L) {
    const x = (o.x + mx / M0 - cam.x) * Z + vw / 2, y = (o.y - my / M0 - cam.y) * Z + vh / 2, g = isoProj(x, y, h * hx * K), t = [g[0], g[1] - mn * (big ? .05 : .035)];
    if (g[0] < 20 || g[0] > vw - 20 || g[1] < hz + 10 || g[1] > vh - 10) continue;
    const fs = Math.round(mn * (big ? .026 : .019)); c.font = `${big ? 800 : 700} ${fs}px "Plus Jakarta Sans",system-ui,sans-serif`;
    const tw = c.measureText(name).width + fs * .9, hit = () => used.find(u => Math.abs(u[0] - t[0]) < (u[2] + tw) / 2 + 4 && Math.abs(u[1] - t[1]) < (u[3] + fs * 1.4) / 2 + 3);
    for (let n = 0, u; n < 6 && (u = hit()); n++) t[1] = u[1] - (u[3] + fs * 1.4) / 2 - 4;
    used.push([t[0], t[1], tw, fs * 1.4]); c.globalAlpha = a;
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(g[0], g[1]); c.lineTo(t[0], t[1] + fs * .7); c.stroke();
    c.fillStyle = 'rgba(8,14,28,.6)'; c.beginPath(); c.roundRect ? c.roundRect(t[0] - tw / 2, t[1] - fs * .7, tw, fs * 1.4, fs * .35) : c.rect(t[0] - tw / 2, t[1] - fs * .7, tw, fs * 1.4); c.fill();
    c.fillStyle = big ? '#fff' : '#fde68a'; c.fillText(name, t[0], t[1] + 1);
  }
  c.globalAlpha = 1; c.textAlign = 'start'; c.textBaseline = 'alphabetic';
}
function isoStop() { ISO.on = false; ISO.k = 0; ISO.th = 0; ISO.dio = null; ISO.dk = 0; const cv = $('tourCv'); if (cv) cv.style.transform = ''; const o = $('isoCv'); if (o) { o.classList.remove('on'); o.getContext('2d').clearRect(0, 0, o.width, o.height); } }
// the tilt at this moment of the stop: up over the first part, held, and back down before the next flight
function isoTilt(t, dur) { const tin = ISOC().tilt_ms || 1600, tout = Math.min(1400, dur * .2), a = Math.min(1, t / tin), b = Math.min(1, Math.max(0, (dur - t) / tout)); return ease(a) * ease(b); }
function isoParams(vw, vh, k) {
  const F = focus(vw, vh, true), phi = rad((ISOC().tilt_deg || 38) * k), d = (ISOC().perspective || 1.5) * Math.max(vw, vh);
  const need = 1 / Math.max(.2, 1 - F.y * Math.sin(phi) / d);   // big enough that the map reaches both sides at the horizon
  const s = 1 + (Math.max(ISOC().scale || 1.08, need * 1.04) - 1) * k;
  return { ox: F.x, oy: F.y, phi, d, s };
}
function isoProj(x, y, h) {   // a point on (or h above) the map, in CSS pixels, to the screen
  const P = ISO.p, c = Math.cos(ISO.th), sn = Math.sin(ISO.th), rx = x - P.ox, ry = y - P.oy, X = (rx * c - ry * sn) * P.s, Y = (rx * sn + ry * c) * P.s;
  const y2 = Y * Math.cos(P.phi) - h * P.s * Math.sin(P.phi), z = Y * Math.sin(P.phi) + h * P.s * Math.cos(P.phi), w = Math.max(.08, 1 - z / P.d);
  return [P.ox + X / w, P.oy + y2 / w, P.s / w, z];
}
function isoFrame(dt) {   // called by the tour every frame while it holds at an island
  const cv = $('tourCv'), o = $('isoCv'), { w: vw, h: vh } = tourSize(); if (!ISO.on || !o) return;
  const r = Math.min(PHONE() ? 1 : 1.25, devicePixelRatio || 1); if (o.width !== Math.round(vw * r) || o.height !== Math.round(vh * r)) { o.width = Math.round(vw * r); o.height = Math.round(vh * r); }
  if (!paused) ISO.t += dt;
  const k = reduce() ? Math.min(1, isoTilt(TOUR.t, TOUR.dur)) * .6 : isoTilt(TOUR.t, TOUR.dur), P = isoParams(vw, vh, k); ISO.k = k; ISO.p = P;
  if ((ISO.dio || (ISO.city && City3D.ready)) && ISO.dk < 1) ISO.dk = Math.min(1, ISO.dk + dt / 1400);
  const S0 = STOPS[TOUR.i];   // frame the whole island and the weather over it: fitted to the island once its model is ready
  if (S0) { const far = stopCam(S0, vw, vh, -isoZoomOut()), cc = ISO.city && City3D.ready && cityCam(vw, vh); TOUR.cam = mixCam(stopCam(S0, vw, vh, 0), cc ? mixCam(far, cc, ease(ISO.dk)) : ISO.dio ? mixCam(far, dioCam(ISO.dio, S0, vw, vh), ease(ISO.dk)) : far, k); }
  ISO.th = rad((ISOC().orbit_deg || 14) * (TOUR.t / TOUR.dur - .5)) * k;
  cv.style.transformOrigin = `${P.ox}px ${P.oy}px`; cv.style.transform = k > .001 ? `perspective(${P.d.toFixed(0)}px) rotateX(${P.phi.toFixed(4)}rad) scale(${P.s.toFixed(4)})` : '';
  TOUR.dirty = true; o.classList.add('on');
  const c = o.getContext('2d'); c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, vw, vh); if (k < .01) return;
  const kind = ISO.kind, wet = /drizzle|rain|heavy|thunder/.test(kind), dark = kind === 'heavy' || kind === 'thunder', grey = wet || kind === 'cloud' || kind === 'fog', T = ISO.t / 1000;
  // sky above the far edge of the tilted map
  const hz = isoProj(vw / 2, 0, 0)[1] + 2, sky = c.createLinearGradient(0, 0, 0, Math.max(10, hz));
  if (!ISO.day) { sky.addColorStop(0, '#02050f'); sky.addColorStop(1, grey ? '#1a2234' : '#16234a'); }
  else if (dark) { sky.addColorStop(0, '#1d2433'); sky.addColorStop(1, '#4a5466'); }
  else if (grey) { sky.addColorStop(0, '#5d6b80'); sky.addColorStop(1, '#a9b4c2'); }
  else { sky.addColorStop(0, '#3f7fd6'); sky.addColorStop(.7, '#8fbdf0'); sky.addColorStop(1, '#d8eaf9'); }
  c.globalAlpha = k; c.fillStyle = sky; c.fillRect(0, 0, vw, hz);
  if (!ISO.day && !grey) { c.fillStyle = '#fff'; ISO.stars.forEach(([x, y, s, p]) => { if (y * hz > hz - 6) return; c.globalAlpha = k * (.4 + .4 * Math.sin(T * 1.5 + p)); c.fillRect(x * vw, y * hz, s, s); }); c.globalAlpha = k; }
  const haze = c.createLinearGradient(0, hz - vh * .05, 0, hz + vh * .12), hc = !ISO.day ? '14,22,44' : dark ? '70,80,96' : grey ? '170,180,192' : '205,226,246';
  haze.addColorStop(0, `rgba(${hc},0)`); haze.addColorStop(.3, `rgba(${hc},.85)`); haze.addColorStop(1, `rgba(${hc},0)`); c.fillStyle = haze; c.fillRect(0, hz - vh * .05, vw, vh * .17);
  // weather light over the map: darker under rain, grey under cloud
  if (wet || grey) { c.fillStyle = dark ? 'rgba(6,12,24,.42)' : wet ? 'rgba(10,18,32,.3)' : 'rgba(40,50,66,.18)'; c.fillRect(0, hz, vw, vh - hz); }
  else if (!ISO.day) { c.fillStyle = `rgba(4,10,28,${(1 - (DIOC().night_light || .66)).toFixed(2)})`; c.fillRect(0, hz, vw, vh - hz); }   // night: the map dims as much as the raised island
  // the sun or moon, behind the far clouds
  const SR = $('stage').getBoundingClientRect(), sx = Math.min(vw * .86, P.ox + vw * .06), sunHid = hz - vh * .1 < SR.top + Math.min(vw, vh) * .08,   // the horizon is above the picture: only the sun's glow shows, from the top
    sy = sunHid ? SR.top - Math.min(vw, vh) * .05 : hz - vh * .1,
    reveal = ISO.far.length && ISO.far[0].open ? ease(Math.min(1, Math.max(0, (TOUR.t - 1500) / 3200))) : 0;
  const MN = ISO.day ? null : moonNow(), noMoon = !ISO.day && (!MN || (TV.moon_real_sky !== false && MN.alt < -.01) || MN.f < .02);
  if (!wet && !noMoon) {
    const lit = (kind === 'clear' || kind === 'partly' ? .35 + .65 * reveal : .25) * (ISO.day ? 1 : .35 + .65 * MN.f), R = Math.min(vw, vh) * (ISO.day ? .06 : .045);
    const g = c.createRadialGradient(sx, sy, 0, sx, sy, R * 7); g.addColorStop(0, ISO.day ? `rgba(255,244,214,${.9 * lit})` : `rgba(220,228,255,${.5 * lit})`); g.addColorStop(.18, ISO.day ? `rgba(255,214,140,${.45 * lit})` : `rgba(180,195,255,${.18 * lit})`); g.addColorStop(1, 'rgba(255,200,120,0)');
    c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(sx - R * 7, sy - R * 7, R * 14, R * 14);
    if (ISO.day && reveal > .05) { c.save(); c.translate(sx, sy); c.rotate(T * .05); for (let j = 0; j < 12; j++) { c.rotate(Math.PI / 6); const L = R * (6 + 3 * Math.sin(T * .7 + j)); c.fillStyle = `rgba(255,236,190,${.07 * reveal * k})`; c.beginPath(); c.moveTo(0, 0); c.lineTo(L, -R * .35); c.lineTo(L, R * .35); c.closePath(); c.fill(); } c.restore(); }
    c.globalCompositeOperation = 'source-over'; spaceLoad();
    const im = ISO.day ? sunDisc(R * 2 * r) : moonGlobe(R * 2 * r, MN.p, skyLimb(MN));
    if (!ISO.day) c.globalCompositeOperation = 'screen';   // moonlight adds to the sky; its dark side stays sky
    c.drawImage(im, sx - R, sy - R, R * 2, R * 2);
    if (ISO.day) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = k * (TV.sun_boost ?? .45); c.drawImage(im, sx - R, sy - R, R * 2, R * 2); c.globalAlpha = k; }   // the sun outshines the haze over the top of the picture
    c.globalCompositeOperation = 'source-over';
  }
  const spr = (n, dk) => (dk ? ISO.dark[n] : ISO.img[n]) || ISO.img[n];
  if (ISO.ok) {
    // far clouds in front of the sun: on a fair day they drift apart and let it out
    ISO.far.forEach(f => { const im = spr(f.n, dark || (grey && !ISO.day)); if (!im) return; const op = f.open ? reveal : 0, x = sx + f.dx + f.dir * op * vw * .2 + Math.sin(T * .2 + f.dx) * 6, y = sy + f.dy + vh * .01, W = f.s, H = W * im.height / im.width;
      c.globalAlpha = k * (f.open ? 1 - op * .35 : .95); c.drawImage(im, x - W / 2, y - H * .62, W, H); });
    c.globalAlpha = 1;
  }
  dioDraw(c, P, k, r, vw, vh, hz, T); c.globalAlpha = 1;   // the island, its waves and the wind arrow: once a frame, whatever the weather
  if (ISO.ok) {
    // clouds in 3D, far ones first, each with its shadow on the sea and the island
    const to = rad(ISO.wdir + 180), drift = Math.min(28, 6 + ISO.wkt) * T, list = ISO.cl.map(q => { const x = q.x + Math.sin(to) * drift * q.vx, y = q.y - Math.cos(to) * drift * q.vx * .6; return { q, x, y, g: isoProj(x, y, 0), p: isoProj(x, y, q.h + Math.sin(T * .6 + q.ph) * 4) }; }).sort((a, b) => a.p[3] - b.p[3]);
    list.forEach(({ q, g }) => { const sh = ISO.sh && ISO.sh[q.n]; if (!sh || g[1] < hz) return;   // each shadow has its own cloud's outline and size, laid flat on the ground
      const W = q.s * g[2] * (ISOC().shadow_scale || .85), H = W * sh.height / sh.width * Math.max(.25, Math.cos(P.phi)) * .6; c.globalAlpha = k * (dark ? .42 : grey ? .3 : ISOC().shadow_alpha || .36);
      c.imageSmoothingEnabled = true; c.drawImage(sh, g[0] - W / 2 - W * .06, g[1] - H * .45, W, H); });   // a little to the side away from the sun
    list.forEach(({ q, p }) => { const im = spr(q.n, wet || (grey && !ISO.day)); if (!im) return; const W = q.s * p[2], H = W * im.height / im.width; if (p[1] + H * .4 < hz - vh * .05) return; c.globalAlpha = k * (kind === 'fog' ? .8 : 1); c.drawImage(im, p[0] - W / 2, p[1] - H * .72, W, H); });
    c.globalAlpha = 1;
    // rain falling from the cloud bases to the ground, and splashes where it lands
    if (wet) {
      const want = (kind === 'drizzle' ? 140 : kind === 'rain' ? 260 : 420) * (PHONE() ? .6 : 1) * k, rc = ISO.cl.filter(q => q.h > 10);
      while (ISO.rain.length < want && rc.length) { const q = rc[Math.random() * rc.length | 0]; ISO.rain.push({ q, ox: rnd(-.32, .32) * q.s, oy: rnd(-.18, .18) * q.s, h: q.h * rnd(.2, .8), v: rnd(.55, .8) * Math.min(vw, vh) }); }
      c.strokeStyle = kind === 'drizzle' ? 'rgba(200,215,235,.45)' : 'rgba(190,205,230,.6)'; c.lineWidth = kind === 'heavy' || kind === 'thunder' ? 1.6 : 1.1; c.beginPath();
      for (const d of ISO.rain) {
        const x = d.q.x + d.ox + Math.sin(to) * drift * d.q.vx, y = d.q.y + d.oy - Math.cos(to) * drift * d.q.vx * .6, a = isoProj(x, y, d.h), b = isoProj(x, y, d.h + d.q.h * .12);
        c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
        if (!paused) d.h -= d.v * dt / 1000;
        if (d.h <= 0) { if (ISO.spl.length < 120) ISO.spl.push({ x, y, t: 0 }); d.h = d.q.h * rnd(.6, .95); d.ox = rnd(-.32, .32) * d.q.s; d.oy = rnd(-.18, .18) * d.q.s; }
      }
      c.stroke();
      c.strokeStyle = 'rgba(210,225,245,.5)'; c.lineWidth = 1;
      ISO.spl = ISO.spl.filter(s => { s.t += dt; const g = isoProj(s.x, s.y, 0), rr = (2 + s.t * .03) * g[2]; c.globalAlpha = Math.max(0, 1 - s.t / 260) * k; c.beginPath(); c.ellipse(g[0], g[1], rr, rr * Math.cos(P.phi) * .7 + .5, 0, 0, 7); c.stroke(); return s.t < 260; });
      c.globalAlpha = 1;
      // close rain across the whole screen, slanting with the wind
      const nn = (kind === 'drizzle' ? 40 : 90) * (PHONE() ? .6 : 1), sl = Math.sin(to) * .35;
      c.strokeStyle = 'rgba(220,230,245,.18)'; c.lineWidth = 1.4; c.beginPath();
      for (let j = 0; j < nn; j++) { const x = (hsh(j, 1) * vw + T * 90 * sl * 3 + j * 37) % vw, y = (hsh(j, 2) * vh + T * vh * 1.6 * (.7 + hsh(j, 3) * .6)) % vh, L = vh * (.03 + hsh(j, 4) * .04); c.moveTo(x, y); c.lineTo(x - sl * L, y - L); }
      c.stroke();
    }
    // lightning: a forked bolt from a storm cloud to the sea, and a soft flash
    if (kind === 'thunder' && !paused) {
      ISO.nextBolt -= dt;
      if (ISO.nextBolt <= 0) { const cb = ISO.cl.filter(q => q.n[1] === 'b'), q = cb[Math.random() * cb.length | 0] || ISO.cl[0];
        const top = isoProj(q.x, q.y, q.h * .9), bot = isoProj(q.x + rnd(-.15, .15) * q.s, q.y + rnd(-.1, .1) * q.s, 0), pts = [[top[0], top[1]]], N = 9;
        for (let j = 1; j < N; j++) { const f = j / N; pts.push([top[0] + (bot[0] - top[0]) * f + rnd(-1, 1) * vw * .015, top[1] + (bot[1] - top[1]) * f]); } pts.push([bot[0], bot[1]]);
        const br = pts.slice(3, 6).map(([x, y]) => [x + rnd(-1, 1) * vw * .04, y + vh * rnd(.03, .07)]);
        ISO.bolt = { pts, br, t: 0 }; ISO.flash = reduce() ? 0 : 1; ISO.nextBolt = rnd(1400, 3800);
      }
    }
    if (ISO.bolt) { const b = ISO.bolt; b.t += dt; const a = b.t < 90 ? 1 : b.t < 150 ? .3 : b.t < 230 ? .85 : Math.max(0, 1 - (b.t - 230) / 160);
      c.save(); c.globalAlpha = a * k; c.strokeStyle = '#f5f8ff'; c.shadowColor = '#a5b4fc'; c.shadowBlur = 18; c.lineJoin = 'round';
      c.lineWidth = 3; c.beginPath(); b.pts.forEach(([x, y], j) => j ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
      c.lineWidth = 1.4; c.beginPath(); c.moveTo(b.pts[3][0], b.pts[3][1]); b.br.forEach(([x, y]) => c.lineTo(x, y)); c.stroke(); c.restore();
      if (b.t > 400) ISO.bolt = null; }
    if (ISO.flash > 0) { c.fillStyle = `rgba(214,224,255,${.22 * ISO.flash * k})`; c.fillRect(0, 0, vw, vh); ISO.flash = Math.max(0, ISO.flash - dt / 260); }
  }
  dioPin(c, k, vw, vh, hz);
  if (ISO.city) cityLabels(c, k, vw, vh, hz);
}

/* ---------------- wind, swell, tide and nakaiy: split scenes, an animation on one side and plain words on the other ---------------- */
const lc = t => String(t || '').replace(/^./, c => c.toLowerCase());
const dm = md => md ? `${md[1]} ${MON[md[0] - 1]}` : '';
const DIRW = { N: 'north', NNE: 'north-north-east', NE: 'north-east', ENE: 'east-north-east', E: 'east', ESE: 'east-south-east', SE: 'south-east', SSE: 'south-south-east',
  S: 'south', SSW: 'south-south-west', SW: 'south-west', WSW: 'west-south-west', W: 'west', WNW: 'west-north-west', NW: 'north-west', NNW: 'north-north-west' };
const dirWord = d => DIRW[compass(d)] || '';
const ktCol = kt => kt >= 25 ? '#fb7185' : kt >= 17 ? '#fbbf24' : kt >= 10 ? '#67e8f9' : '#bfdbfe';
const hourIdx = h => { const now = Date.now() / 1000; const i = h.time.findIndex(t => t > now - 1800); return i < 0 ? h.time.length - 1 : i; };
const marineH = i => (D.marine && D.marine[i] && D.marine[i].hourly && D.marine[i].hourly.time) ? D.marine[i].hourly : null;
const SPK = '<i class="sk sk-w6"></i>';
function fitCanvas(cv) {   // canvas pixels follow its box on screen (capped for speed on big TVs)
  const r = Math.min(1.5, devicePixelRatio || 1), w = Math.max(10, Math.round(cv.clientWidth * r)), h = Math.max(10, Math.round(cv.clientHeight * r));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
  return false;
}
// shrink a split screen's words until they fit their column (TVs and phones differ a lot in height)
function fitInfo(scene) {
  const el = scene && scene.querySelector('.sp-info'); if (!el || !el.clientHeight) return;
  let k = 1; el.style.setProperty('--k', '1');
  while (el.scrollHeight > el.clientHeight + 2 && k > 0.56) { k -= 0.04; el.style.setProperty('--k', k.toFixed(2)); }
  // fit again once the layout and the web fonts have settled, so the words never stay smaller than they need to be
  if (!el.dataset.refit) {
    el.dataset.refit = '1';
    requestAnimationFrame(() => setTimeout(() => { delete el.dataset.refit; if (scene.classList.contains('on')) fitInfo2(el); }, 700));
  }
}
function fitInfo2(el) {
  let k = 1; el.style.setProperty('--k', '1');
  while (el.scrollHeight > el.clientHeight + 2 && k > 0.56) { k -= 0.04; el.style.setProperty('--k', k.toFixed(2)); }
}
// chart text size in px, so axis labels get the room they need
function chartFs(svg) { const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); svg.appendChild(t); const f = parseFloat(getComputedStyle(t).fontSize) || 12; t.remove(); return f; }
function fitSvg(svg) { const w = Math.max(100, Math.round(svg.clientWidth)), h = Math.max(80, Math.round(svg.clientHeight)); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); return [w, h]; }
const row = (b, s, cls = '') => `<div class="ir ${cls}"><b>${b}</b><span>${s}</span></div>`;

/* the animation loop runs only for the scene on screen */
const VIZ = { k: '', raf: 0 };
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function playViz(k) {
  cancelAnimationFrame(VIZ.raf); VIZ.k = k;
  const f = { swell: swellFrame }[k]; if (!f) return;
  const loop = t => { if (VIZ.k !== k) return; f(t); if (!reduce() || (k === 'swell' && (TV.swell_reduced_speed ?? .5) > 0)) VIZ.raf = requestAnimationFrame(loop); };   // with Reduce Motion on, the sea still moves, at half speed
  VIZ.raf = requestAnimationFrame(loop);
}

/* WIND: particles drift with the wind measured at the stations (blended by distance), over the atolls */
/* WIND as an infrared camera: the whole screen is a heat picture of the wind (hot = strong), the camera flies
   from station to station, north to south, and a card says what that wind means for things people do on the water. */
const WIRC = () => cfg('tv.wind_ir', {});
const WIR = { on: false, raf: 0, t: 0, last: 0, phase: 'intro', i: -1, dur: 0, plan: null, cam: null, list: [], heat: null, sig: '', parts: [], seen: -2 };
function windStations() {
  return (D.wx || []).map((w, i) => { const c = w && w.current; return c && ST[i] ? { name: ST[i].name, atoll: ST[i].atoll, lat: ST[i].lat, lon: ST[i].lon, kt: c.wind_speed_10m, g: c.wind_gusts_10m, dir: c.wind_direction_10m } : null; }).filter(x => x && num(x.kt) != null);
}
function windAt(S, lat, lon) {   // inverse-distance blend of the station winds, as a vector (east, north) in knots
  let u = 0, v = 0, ws = 0;
  for (const s of S) { const d2 = (s.lat - lat) ** 2 + (s.lon - lon) ** 2 + 0.02, w = 1 / d2, h = rad(s.dir + 180); u += Math.sin(h) * s.kt * w; v += Math.cos(h) * s.kt * w; ws += w; }
  return ws ? [u / ws, v / ws] : [0, 0];
}
const lat0 = y => deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 256))));   // world y at zoom 0 back to latitude
const lon0 = x => x / 256 * 360 - 180;
// thermal camera colours (an "inferno" ramp): black-purple for calm, through red and orange, to near-white for strong wind
const IRP = ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'];
const IRLUT = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 1; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 256, 0); IRP.forEach((h, i) => g.addColorStop(i / (IRP.length - 1), h)); x.fillStyle = g; x.fillRect(0, 0, 256, 1); return x.getImageData(0, 0, 256, 1).data; })();
const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hsh(xi, yi), b = hsh(xi + 1, yi), c = hsh(xi, yi + 1), d = hsh(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function wirHeat(S) {   // the heat picture, worked out once per weather update over the whole country, in map coordinates
  const sig = S.map(s => s.kt + '/' + s.dir).join(','); if (WIR.heat && WIR.sig === sig) return WIR.heat;
  const B = WIRC().box || [62.0, -6.0, 84.5, 12.5], mx = WIRC().max_kt || 30, a = W0(B[0], B[3]), b = W0(B[2], B[1]);
  const w = PHONE() ? 200 : 320, h = Math.round(w * (b.y - a.y) / (b.x - a.x)), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d'), im = x.createImageData(w, h), d = im.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const lon = lon0(a.x + (i + .5) / w * (b.x - a.x)), lat = lat0(a.y + (j + .5) / h * (b.y - a.y)), [u, v] = S.length ? windAt(S, lat, lon) : [0, 0];
    const n = vnoise(i / 9, j / 9) * .6 + vnoise(i / 3.5, j / 3.5) * .4, k = Math.max(0, Math.min(255, Math.round((Math.hypot(u, v) / mx * .92 + (n - .5) * .12) * 255))), o = (j * w + i) * 4;
    d[o] = IRLUT[k * 4]; d[o + 1] = IRLUT[k * 4 + 1]; d[o + 2] = IRLUT[k * 4 + 2]; d[o + 3] = 255;
  }
  x.putImageData(im, 0, 0); WIR.heat = { cv, a, b }; WIR.sig = sig; return WIR.heat;
}
// draw one map layer for any camera (same tiles and cache as the island tour)
function mapLayer(c, cam, r, src, moving, alpha = 1) {
  const W = c.canvas.width, H = c.canvas.height, zr = cam.z + Math.log2(r), tz = Math.max(2, Math.min(17, moving ? Math.floor(zr - 0.4) : Math.round(zr)));
  const sc = 2 ** (zr - tz), x0 = cam.x * 2 ** tz - W / 2 / sc, y0 = cam.y * 2 ** tz - H / 2 / sc, sz = 256 * sc; c.globalAlpha = alpha;
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W / sc) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H / sc) / 256); ty++) {
    const dx = (tx * 256 - x0) * sc, dy = (ty * 256 - y0) * sc, t = tileGet(tz, tx, ty, true, src);
    if (t && t.ok) { c.drawImage(t.im, dx, dy, sz + .6, sz + .6); continue; }
    for (let k = 1; k <= 6 && tz - k >= 1; k++) { const p = tileGet(tz - k, tx >> k, ty >> k, k <= 2, src); if (!p || !p.ok) continue; const sub = 256 / 2 ** k; c.drawImage(p.im, (tx - ((tx >> k) << k)) * sub, (ty - ((ty >> k) << k)) * sub, sub, sub, dx, dy, sz + .6, sz + .6); break; }
  }
  c.globalAlpha = 1;
}
const camPt = (cam, r, W, H) => (lon, lat) => { const p = W0(lon, lat), k = 2 ** cam.z * r; return [(p.x - cam.x) * k + W / 2, (p.y - cam.y) * k + H / 2]; };
function fullSize(cv) { const r = Math.min(PHONE() ? 1 : 1.25, devicePixelRatio || 1), w = innerWidth, h = innerHeight; if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); } return { r, w, h }; }
function wirTargets() {
  const S = windStations().sort((a, b) => b.lat - a.lat), m = Math.max(2, WIRC().max_targets || 6); if (S.length <= m) return S;
  return [...Array(m)].map((_, k) => S[Math.round(k * (S.length - 1) / (m - 1))]);
}
const wirHold = () => PHONE() ? (WIRC().hold_ms_phone || 6500) : (WIRC().hold_ms_tv || 5200);
const wirFly = () => WIRC().fly_ms || 2600, WIR_INTRO = 2400;
const wirDur = () => WIR_INTRO + Math.max(1, Math.min(Math.max(2, WIRC().max_targets || 6), windStations().length || 6)) * (wirFly() + wirHold()) + 900;
function wirOverview(w, h) {
  const OB = TV.overview_box || [72.6, -1.0, 73.8, 7.3], a = W0(OB[0], OB[3]), b = W0(OB[2], OB[1]), z = Math.log2(Math.min(w * .8 / (b.x - a.x), h * .78 / (b.y - a.y)));
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + (h * .02) / 2 ** z, z };
}
function wirCam(s, w, h) {   // the station sits right of the card on a TV, above it on a phone
  const p = W0(s.lon, s.lat), z = Math.log2(w * 40075 / (256 * (WIRC().view_km || (PHONE() ? 70 : 110)))), fx = h > w ? .5 : .63, fy = h > w ? .36 : .45;
  return { x: p.x - (fx - .5) * w / 2 ** z, y: p.y - (fy - .5) * h / 2 ** z, z };
}
function wirUse(kt, g) {   // what this wind suits, from the settings (tv.wind_uses)
  const U = cfg('tv.wind_uses', [{ label: 'Swimming and snorkelling', max: 12 }, { label: 'Fishing trips', max: 16 }, { label: 'Sailing and windsurfing', min: 10, max: 25 }, { label: 'Kitesurfing', min: 12, max: 30 }, { label: 'Ferries and speedboats', max: 20, warn_above: 20, warn: 'Rough for small boats' }]);
  return U.map(u => { const ok = kt >= (u.min || 0) && kt <= (u.max == null ? 99 : u.max) && (u.max_gust == null || !(g > u.max_gust));
    if (!ok && u.warn_above != null && kt > u.warn_above) return `<span class="warn">${esc(u.warn || u.label)}</span>`;
    return `<span class="${ok ? '' : 'no'}">${esc(u.label)}</span>`; }).join('');
}
const dms = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a), m = Math.round((a - d) * 60); return `${p2(d)}°${p2(m)}'${v >= 0 ? p : n}`; };
function wirCard(i) {
  const box = $('wirCard'), L = WIR.list, key = i + ':' + L.length; if (!box || WIR.seen === key) return; WIR.seen = key;
  if (i < 0) {
    const top = L.slice().sort((a, b) => b.kt - a.kt)[0];
    box.innerHTML = `<div class="wc-k">Scanning ${L.length} stations</div><div class="wc-n">Wind across the Maldives</div>` + (top ? `<div class="wc-s">Strongest now: ${esc(top.name)}, ${Math.round(top.kt)} kt from the ${dirWord(top.dir)}.</div>` : '<div class="wc-s">Wind readings are loading.</div>');
  } else {
    const s = L[i];
    box.innerHTML = `<div class="wc-k">Target ${i + 1} of ${L.length} · ${esc(s.atoll)} Atoll</div><div class="wc-n">${esc(s.name)}</div>
      <div class="wc-m"><div class="wc-v">${Math.round(s.kt)}<small>kt</small></div><div class="wc-d">from the ${dirWord(s.dir)}<div class="wc-s" style="margin:0">gusts ${r0(s.g)} kt · ${esc(beaufort(s.kt))}</div></div></div>
      <div class="wc-use">${wirUse(s.kt, s.g)}</div>`;
  }
  box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
  $('wirTgt').textContent = i < 0 ? 'SCAN' : `TGT ${i + 1}/${L.length} · ${L[i].name.toUpperCase()}`;
  $('wirPos').textContent = i < 0 ? `${L.length} STATIONS` : `${dms(L[i].lat, 'N', 'S')} ${dms(L[i].lon, 'E', 'W')}`;
}
function wirNext() {
  const { w, h } = fullSize($('wirCv'));
  if (WIR.i + 1 >= WIR.list.length) { WIR.phase = 'end'; WIR.t = 0; WIR.dur = 1e9; return; }
  WIR.phase = 'fly'; WIR.t = 0; WIR.plan = flyPlan(WIR.cam, wirCam(WIR.list[WIR.i + 1], w, h), w); WIR.dur = wirFly(); $('wirCard').classList.remove('in'); $('wirX').classList.remove('on');
}
function wirFrame(ts) {
  if (!WIR.on) return;
  const cv = $('wirCv'), { r, w, h } = fullSize(cv), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const dt = Math.min(100, ts - (WIR.last || ts)); WIR.last = ts; if (!paused) WIR.t += dt;
  const f = Math.min(1, WIR.t / WIR.dur);
  if (WIR.phase === 'fly') { WIR.cam = WIR.plan.at(ease(f)); if (f >= 1) { WIR.i++; WIR.phase = 'hold'; WIR.t = 0; WIR.dur = wirHold(); wirCard(WIR.i); } }
  else if (f >= 1 && WIR.phase !== 'end') wirNext();
  const cam = WIR.cam, S = windStations(), heat = wirHeat(S), P = camPt(cam, r, W, H), k = 2 ** cam.z * r, moving = WIR.phase === 'fly';
  // 1. the heat picture of the wind
  c.globalCompositeOperation = 'source-over'; c.fillStyle = '#05010f'; c.fillRect(0, 0, W, H);
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(heat.cv, (heat.a.x - cam.x) * k + W / 2, (heat.a.y - cam.y) * k + H / 2, (heat.b.x - heat.a.x) * k, (heat.b.y - heat.a.y) * k);
  // 2. the islands and reefs from satellite imagery, as brightness only, so land glows like warm ground in a thermal camera
  c.globalCompositeOperation = 'luminosity'; mapLayer(c, cam, r, ESRI, moving, WIRC().land_mix || .5);
  c.globalCompositeOperation = 'screen'; mapLayer(c, cam, r, ESRI, moving, .22);
  // 3. moving streaks along the wind
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  const n = PHONE() ? 170 : 360, vx0 = cam.x - W / 2 / k, vy0 = cam.y - H / 2 / k, sp = Math.min(W, H) * .0011 * (dt / 16.7), len = Math.min(W, H) * .0034;
  while (WIR.parts.length < n) WIR.parts.push({ x: vx0 + Math.random() * W / k, y: vy0 + Math.random() * H / k, a: Math.random() * 120 | 0, life: 80 + Math.random() * 80 });
  c.lineWidth = Math.max(1.2, W / 900);
  for (const p of WIR.parts) {
    const [u, v] = S.length ? windAt(S, lat0(p.y), lon0(p.x)) : [0, 0], kt = Math.hypot(u, v), sx = (p.x - cam.x) * k + W / 2, sy = (p.y - cam.y) * k + H / 2;
    const fade = Math.min(1, p.a / 20, (p.life - p.a) / 20), m = kt / (WIRC().max_kt || 30);
    c.strokeStyle = `rgba(255,${Math.round(214 + 40 * m)},${Math.round(150 + 100 * m)},${(.18 + .5 * Math.min(1, m)) * Math.max(0, fade)})`;
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx - u * len, sy + v * len); c.stroke();
    if (!paused) { p.x += u * sp / k; p.y -= v * sp / k; p.a++; }
    if (p.a > p.life || sx < -40 || sy < -40 || sx > W + 40 || sy > H + 40) { p.x = vx0 + Math.random() * W / k; p.y = vy0 + Math.random() * H / k; p.a = 0; }
  }
  // 4. every station: a ring and its reading, the target brightest
  c.globalCompositeOperation = 'source-over'; const fs = Math.round(Math.max(11, Math.min(w, h) * .017) * r);
  c.font = `700 ${fs}px "JetBrains Mono",monospace`; c.textBaseline = 'middle';
  S.forEach(s => { const [x, y] = P(s.lon, s.lat); if (x < -80 || y < -40 || x > W + 80 || y > H + 40) return;
    const me = WIR.list[WIR.i] && WIR.list[WIR.i].name === s.name && WIR.phase === 'hold';
    c.strokeStyle = me ? '#fef3c7' : 'rgba(254,243,199,.7)'; c.lineWidth = 1.6 * r; c.beginPath(); c.arc(x, y, (me ? 7 : 4.5) * r, 0, 7); c.stroke();
    if (!me) { c.fillStyle = 'rgba(0,0,0,.6)'; c.fillText(`${s.name.toUpperCase()} ${Math.round(s.kt)}KT`, x + 9 * r + 1, y + 1); c.fillStyle = '#fef3c7'; c.fillText(`${s.name.toUpperCase()} ${Math.round(s.kt)}KT`, x + 9 * r, y); }
  });
  const T = WIR.list[WIR.i], X = $('wirX');
  if (T && (WIR.phase === 'hold' || WIR.phase === 'end')) { const [x, y] = P(T.lon, T.lat); X.style.transform = `translate(${x / r}px,${y / r}px)`;   // a compass on the station: the arrow points the way the wind blows
    if (X.dataset.k !== T.name) { X.dataset.k = T.name; const a = $('wirArrow'), prev = parseFloat(X.dataset.a || '0'), want = (T.dir + 180) % 360; let to = prev + ((want - prev % 360 + 540) % 360 - 180);
      X.dataset.a = to; a.style.setProperty('--wd', to + 'deg'); $('wirXl').textContent = `FROM ${compass(T.dir)} · ${Math.round(T.kt)} KT`; }
    X.classList.add('on'); }
  $('wirClk').textContent = `${hhmm(Date.now())} ${TZL}`;
  WIR.raf = requestAnimationFrame(wirFrame);
}
function playWir(on) {
  cancelAnimationFrame(WIR.raf); WIR.on = on; if (!on) { $('wirX').classList.remove('on'); return; }
  const { w, h } = fullSize($('wirCv'));
  WIR.list = wirTargets(); WIR.cam = wirOverview(w, h); WIR.i = -1; WIR.phase = 'intro'; WIR.t = 0; WIR.dur = WIR_INTRO; WIR.last = 0; WIR.parts = []; WIR.seen = -2;
  $('wirMax').textContent = `${WIRC().max_kt || 30}+ kt`; wirCard(-1);
  WIR.raf = requestAnimationFrame(wirFrame);
}
function renderWind() { if (WIR.on && !WIR.list.length) { WIR.list = wirTargets(); if (WIR.phase === 'intro') wirCard(-1); } }

/* SWELL: moving wave trains (main swell, second swell, wind waves) and the next two days as a graph */
function swellNow(i) {
  const h = marineH(i);
  if (h) { const k = hourIdx(h); return { h: h.swell_wave_height[k], p: h.swell_wave_period[k], d: h.swell_wave_direction[k], h2: (h.secondary_swell_wave_height || [])[k], p2: (h.secondary_swell_wave_period || [])[k], d2: (h.secondary_swell_wave_direction || [])[k], ww: (h.wind_wave_height || [])[k], wd: (h.wind_wave_direction || [])[k] }; }
  const s = D.sea && D.sea[i] && D.sea[i].current; return s ? { h: s.swell_wave_height, p: s.swell_wave_period, d: s.swell_wave_direction } : null;
}
/* The swell scene's picture: a cut-away of a reef island's shore, rendered in Blender (scripts/blender/shore.py), with the
   sea drawn over it here. The swell rolls in from the open sea on the left, rises over the reef edge and breaks there in
   white water, then runs on across the lagoon as small broken waves to the beach. Heights follow the swell now (shown a
   little taller than true so they read); the distance between waves is shortened to fit, and the island is stylised. */
const SHO = { st: 0 };
function shoreLoad() {
  if (SHO.st) return; SHO.st = 1; const base = TV.shore_path || 'img/shore/';
  Promise.all([fetch(base + 'shore.json?v=__BUILD__').then(r => r.ok ? r.json() : null).catch(() => null), img(base + 'shore.webp?v=__BUILD__'), img(base + 'shore_front.webp?v=__BUILD__')])
    .then(([j, b, f]) => { if (j && b) { SHO.j = j; SHO.b = b; SHO.f = f; SHO.zb = j.prof; SHO.st = 2; } else SHO.st = 3; });
}
const shoreZ = x => { const P = SHO.zb; if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const [a, b] = [P[i - 1], P[i]], f = (x - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * f; } return P[P.length - 1][1]; };
function swellFrame(t) {
  const cv = $('swellCv'); if (!cv) return; fitCanvas(cv);
  const W = cv.width, H = cv.height, c = cv.getContext('2d'), s = swellNow(HSEA) || {}, T = (t || 0) / 1000 * (reduce() ? (TV.swell_reduced_speed ?? .5) : 1);
  c.clearRect(0, 0, W, H); shoreLoad();
  if (SHO.st === 2 && TV.swell_cutaway !== false) shoreDraw(c, W, H, s, T);
  if (num(s.d) != null) swellRose(c, W, H, s.d);
}
// a small compass rose in the corner: the arrow runs through the middle and points the way the swell travels
function swellRose(c, W, H, d) {
  const dp = Math.min(2, devicePixelRatio || 1), R = Math.max(30 * dp, Math.min(W, H) * (W < 900 ? .12 : .085)), fs = Math.max(9 * dp, R * .26), mono = '"JetBrains Mono",ui-monospace,monospace';
  c.font = `700 ${fs * .9}px ${mono}`; const lab = `SWELL FROM ${compass(d)}`, lw = c.measureText(lab).width + fs, x = R * 1.25 + 6 * dp, y = R * 1.25;   // top left, over the open sea; its label sits to the right
  c.save(); c.translate(x, y);
  c.fillStyle = 'rgba(4,16,40,.62)'; c.beginPath(); c.arc(0, 0, R * 1.18, 0, 7); c.fill();
  c.strokeStyle = 'rgba(191,219,254,.55)'; c.lineWidth = Math.max(1.2, R * .025); c.beginPath(); c.arc(0, 0, R, 0, 7); c.stroke();
  for (let a = 0; a < 360; a += 30) { const m = a % 90 === 0, r0 = R * (m ? .8 : .88); c.save(); c.rotate(rad(a)); c.beginPath(); c.moveTo(0, -R); c.lineTo(0, -r0); c.lineWidth = m ? 2 : 1.2; c.stroke(); c.restore(); }
  c.fillStyle = '#e2e8f0'; c.font = `700 ${fs}px ${mono}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, a]) => c.fillText(t, Math.sin(rad(a)) * R * .62, -Math.cos(rad(a)) * R * .62));
  c.rotate(rad(d + 180));   // travelling direction: the swell comes from d
  c.fillStyle = '#38bdf8'; c.strokeStyle = '#38bdf8'; c.lineCap = 'round'; c.lineWidth = R * .11;
  c.beginPath(); c.moveTo(0, R * .7); c.lineTo(0, -R * .42); c.stroke();
  c.beginPath(); c.moveTo(0, -R * .9); c.lineTo(R * .24, -R * .38); c.lineTo(-R * .24, -R * .38); c.closePath(); c.fill();
  c.lineWidth = R * .06; c.beginPath(); c.moveTo(0, R * .7); c.lineTo(-R * .16, R * .86); c.moveTo(0, R * .7); c.lineTo(R * .16, R * .86); c.moveTo(0, R * .5); c.lineTo(-R * .16, R * .66); c.moveTo(0, R * .5); c.lineTo(R * .16, R * .66); c.stroke();
  c.rotate(-rad(d + 180)); c.fillStyle = '#0b1430'; c.strokeStyle = '#e2e8f0'; c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, R * .07, 0, 7); c.fill(); c.stroke();
  c.font = `700 ${fs * .9}px ${mono}`;
  c.fillStyle = 'rgba(2,8,20,.7)'; c.fillRect(R * 1.28, -fs * .75, lw, fs * 1.5); c.fillStyle = '#bae6fd'; c.textAlign = 'left'; c.fillText(lab, R * 1.28 + fs * .5, 0);
  c.restore(); c.textAlign = 'start'; c.textBaseline = 'alphabetic';
}
function shoreDraw(c, W, H, s, T) {
  const J = SHO.j, iw = J.w, ih = J.h, X0 = J.x0, X1 = J.x1, DP = J.depth;
  const Pi = (x, y, z) => [(J.o[0] + J.ex[0] * x + J.ey[0] * y + J.ez[0] * z) * iw, (J.o[1] + J.ex[1] * x + J.ey[1] * y + J.ez[1] * z) * ih];
  // fit the block (and the palms above it) inside the canvas
  const cn = [[X0, 0, J.bot], [X1, 0, J.bot], [X0, DP, 3], [X1, DP, 9], [X1, 0, 9], [X0, 0, 3]].map(p => Pi(...p));
  const bx0 = Math.min(...cn.map(p => p[0])), bx1 = Math.max(...cn.map(p => p[0])), by0 = Math.min(...cn.map(p => p[1])), by1 = Math.max(...cn.map(p => p[1]));
  const fs = Math.max(9, Math.round(Math.min(W * .018, H * .034))), sc = Math.min(W * .96 / (bx1 - bx0), (H - fs * 3.2) * .96 / (by1 - by0)), ox = (W - (bx1 - bx0) * sc) / 2 - bx0 * sc, oy = (H - fs * 3.2 - (by1 - by0) * sc) * .5 - by0 * sc;
  const P = (x, y, z) => { const p = Pi(x, y, z); return [ox + p[0] * sc, oy + p[1] * sc]; };
  c.drawImage(SHO.b, ox, oy, iw * sc, ih * sc);
  // the swell: height from the forecast (shown x1.4, and never drawn under about 0.9 m a side, so a small swell still reads on a phone), a shortened wavelength, and its period
  const hs = num(s.h) != null ? Math.max(.15, s.h) : .8, per = num(s.p) != null ? Math.max(4, s.p) : 9, ex = TV.swell_height_x || 1.4;
  const A0 = Math.max(hs / 2 * ex, TV.swell_min_drawn_m ?? .9), lam = Math.max(9, Math.min(26, .2 * 1.56 * per * per)), Tv = per / (TV.swell_speed || 1.4), k = 2 * Math.PI / lam, crest = J.crest, SH = J.shore;
  const ww = num(s.ww) != null ? s.ww : .2, chop = (x) => Math.min(.25, ww * .18) * Math.sin(x * 1.9 - T * 3.1) + Math.min(.15, ww * .1) * Math.sin(x * 3.3 + T * 2.3);
  const sm = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const eta = x => {   // the water surface height at x (metres above still water)
    const ph = k * x - 2 * Math.PI * T / Tv, d = Math.max(.2, -shoreZ(x));
    if (x < crest) { const sh = 1 + .9 * sm(-16, crest, x), st = .55 * sm(-12, crest, x), th = ph - st * Math.sin(ph);   // shoaling: taller and steeper toward the reef edge
      return A0 * sh * (Math.cos(th) + .22 * st * Math.cos(2 * th)) + chop(x); }
    const fade = Math.exp(-(x - crest) / 7), bore = Math.max(0, Math.cos(ph)) ** 3;   // after breaking: small broken waves (bores) across the lagoon
    return Math.min(d * .7, A0 * (.15 + .55 * fade) * bore) + .1 * A0 * fade + chop(x) * .5;
  };
  const dx = W < 700 ? .6 : .4, xs = []; for (let x = X0; x <= SH + .6; x += dx) xs.push(x);
  const E = xs.map(x => { const z = shoreZ(x), e = eta(x); return [x, Math.max(e, z), e > z + .02]; });
  // the top of the water, strip by strip from the open sea in, lit by its slope
  for (let i = 0; i < E.length - 1; i++) {
    const [x, e, wet] = E[i], [x2, e2, wet2] = E[i + 1]; if (!wet && !wet2) continue;
    const dep = e - shoreZ(x), sl = (e2 - e) / dx, lt = Math.max(-1, Math.min(1, -sl * 1.6));
    const a = Math.min(.82, .32 + dep * .045), r = Math.round(30 + 40 * Math.max(0, lt) + 30 * Math.min(1, 3 / (dep + 1))), g = Math.round(120 + 60 * Math.max(0, lt) + 50 * Math.min(1, 3 / (dep + 1))), b = Math.round(170 + 45 * Math.max(0, lt));
    const p1 = P(x, 0, e), p2 = P(x2 + .05, 0, e2), p3 = P(x2 + .05, DP, e2), p4 = P(x, DP, e);
    c.fillStyle = `rgba(${r},${g},${b},${a})`; c.beginPath(); c.moveTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.lineTo(p3[0], p3[1]); c.lineTo(p4[0], p4[1]); c.fill();
    const foam = x > crest - 5 && x < crest + 3 ? Math.max(0, (e - A0 * .55) / (A0 * 1.2)) * (1 - Math.abs(x - crest + 1) / 5) : x >= crest + 3 && x < SH ? Math.max(0, (e - shoreZ(x) * 0 - A0 * .12) / (A0 * .5)) * .5 : 0;
    if (foam > .03) { c.fillStyle = `rgba(250,252,255,${Math.min(.92, foam)})`; c.fill(); }
  }
  // the near face of the water, cut through like the land: from the surface down to the sea floor
  c.beginPath(); let first = true;
  for (const [x, e, wet] of E) { if (!wet) continue; const p = P(x, 0, e); first ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1]); first = false; }
  for (let i = E.length - 1; i >= 0; i--) { if (!E[i][2]) continue; const p = P(E[i][0], 0, shoreZ(E[i][0])); c.lineTo(p[0], p[1]); }
  const gt = P(0, 0, 0), gb = P(0, 0, J.bot), gr = c.createLinearGradient(gt[0], gt[1], gb[0], gb[1]);
  gr.addColorStop(0, 'rgba(56,189,248,.55)'); gr.addColorStop(.35, 'rgba(14,116,144,.62)'); gr.addColorStop(1, 'rgba(8,47,73,.78)'); c.fillStyle = gr; c.fill();
  c.strokeStyle = 'rgba(224,242,254,.85)'; c.lineWidth = Math.max(1.2, W * .0016); c.beginPath(); first = true;   // the surface line on the cut
  for (const [x, e, wet] of E) { if (!wet) { first = true; continue; } const p = P(x, 0, e); first ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1]); first = false; } c.stroke();
  if (SHO.f) c.drawImage(SHO.f, ox, oy, iw * sc, ih * sc);   // the island in front of the water
  // labels under the block: where the swell is, where it breaks, the lagoon and the beach, and its height to scale
  c.font = `700 ${fs}px "JetBrains Mono",ui-monospace,monospace`; c.textAlign = 'center'; c.textBaseline = 'top'; let last = -1e9;
  [[-27, 'OPEN SEA'], [crest, 'REEF EDGE'], [11, 'LAGOON'], [SH + 5, 'BEACH']].forEach(([x, t2]) => { const q = P(x, 0, J.bot), tw = c.measureText(t2).width + fs * .8;
    if (q[0] - tw / 2 < last + fs * .4) return; last = q[0] + tw / 2;   // a label that would touch the one before it is left out
    const tk = P(x, 0, shoreZ(Math.min(x, X1))); c.strokeStyle = 'rgba(224,242,254,.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(q[0], q[1] + fs * .4); c.stroke();
    c.fillStyle = 'rgba(2,8,20,.6)'; c.fillRect(q[0] - tw / 2, q[1] + fs * .4, tw, fs * 1.5); c.fillStyle = '#e0f2fe'; c.fillText(t2, q[0], q[1] + fs * .62); });
  const mx = -33, mt = P(mx, 0, A0 * 1), mb = P(mx, 0, -A0 * 1);   // a height marker beside the swell, crest to trough as drawn
  c.strokeStyle = '#fde68a'; c.lineWidth = 2; c.beginPath(); c.moveTo(mt[0], mt[1]); c.lineTo(mb[0], mb[1]); c.moveTo(mt[0] - 5, mt[1]); c.lineTo(mt[0] + 5, mt[1]); c.moveTo(mb[0] - 5, mb[1]); c.lineTo(mb[0] + 5, mb[1]); c.stroke();
  c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillStyle = 'rgba(2,8,20,.6)'; const lab = `${r1(hs)} m · ${r0(per)} s`, lw = c.measureText(lab).width + fs * .8; c.fillRect(mt[0] - lw / 2, mt[1] - fs * 2.2, lw, fs * 1.5);
  c.fillStyle = '#fde68a'; c.textAlign = 'center'; c.fillText(lab, mt[0], mt[1] - fs * .8); c.textAlign = 'start'; c.textBaseline = 'alphabetic';
}
function swellChart() {
  const svg = $('swellChart'); if (!svg) return; const [W, H] = fitSvg(svg), cols = ['#38bdf8', '#a78bfa', '#5eead4', '#fbbf24'];
  const S = SEA.map((p, i) => { const h = marineH(i); if (!h) return null; const k = hourIdx(h); return h.swell_wave_height.slice(k, k + 49).map((v, j) => [h.time[k + j], v]).filter(x => num(x[1]) != null); }).filter(Boolean);
  if (!S.length) { svg.innerHTML = ''; return; }
  const all = S.flat(), mx = Math.max(1, Math.ceil(Math.max(...all.map(x => x[1])) * 2) / 2), t0 = Math.min(...all.map(x => x[0])), t1 = Math.max(...all.map(x => x[0]));
  const fs = chartFs(svg), cw = fs * 0.62, L = Math.ceil(cw * 5.5) + 8, B = H - Math.ceil(fs * 1.9), X = t => L + (t - t0) / Math.max(1, t1 - t0) * (W - L - 8), Y = v => B - v / mx * (B - 10);
  let g = ''; for (let v = 0; v <= mx + 1e-6; v += mx > 2 ? 1 : 0.5) g += `<line class="g-l" x1="${L}" x2="${W - 8}" y1="${Y(v)}" y2="${Y(v)}"/><text class="g-y" x="${L - 6}" y="${Y(v) + 4}">${v} m</text>`;
  for (let t = Math.ceil(t0 / 43200) * 43200; t <= t1; t += 43200) if (X(t) - cw * 4.6 >= 0 && X(t) + cw * 4.6 <= W) g += `<text class="g-x" x="${X(t)}" y="${H - 6}">${DAYS[mvt(t * 1000).getUTCDay()]} ${hhmm(t * 1000)}</text>`;
  svg.innerHTML = g + S.map((pts, i) => `<path class="c-line g-s" style="stroke:${cols[i % 4]}" d="${pts.map((p, j) => (j ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ')}"/>`).join('');
}
function renderSwell() {
  const cols = ['#38bdf8', '#a78bfa', '#5eead4', '#fbbf24'];
  const cards = SEA.map((p, i) => {
    const s = swellNow(i); if (!s) return `<div class="sw" style="--i:${i}"><b>${esc(p.name)}</b><span class="mut">Sea data unavailable here right now</span></div>`;
    const size = num(s.h) == null ? '' : s.h < 1 ? 'small' : s.h < 2 ? 'moderate' : 'large';
    return `<div class="sw" style="--i:${i};--c:${cols[i % 4]}"><b>${esc(p.name)}</b>
      <div class="sv2">${r1(s.h)} m <small>every ${r0(s.p)} s from the ${dirWord(s.d) || compass(s.d)}</small></div>
      <span class="mono">${size ? size + ' swell' : ''}${num(s.h2) != null && s.h2 > 0.1 ? ` · second swell ${r1(s.h2)} m from ${compass(s.d2)}` : ''}${num(s.ww) != null ? ` · wind waves ${r1(s.ww)} m` : ''}</span></div>`;
  }).join('');
  $('swellInfo').innerHTML = `<div class="ik">Swell now</div><div class="sw-list">${cards}</div>
    <p class="inote">Swell is the long wave that rolls in from storms far away. A longer period (seconds between waves) means more power on the reefs. Open-Meteo marine model.</p>`;
  swellChart(); swellFrame(0);
}

/* TIDE: sea level near home, from the model (not an official tide table) */
function tideInfo() {
  const h = marineH(HSEA); if (!h || !h.sea_level_height_msl) return null;
  const v = h.sea_level_height_msl, T = h.time, ext = [];
  for (let i = 1; i < v.length - 1; i++) {
    if (![v[i - 1], v[i], v[i + 1]].every(x => num(x) != null)) continue;
    const hi = v[i] > v[i - 1] && v[i] >= v[i + 1], lo = v[i] < v[i - 1] && v[i] <= v[i + 1]; if (!hi && !lo) continue;
    const den = v[i - 1] - 2 * v[i] + v[i + 1], o = den ? 0.5 * (v[i - 1] - v[i + 1]) / den : 0;   // a parabola through three hours finds the turn between them
    ext.push({ t: (T[i] + o * 3600) * 1000, v: v[i] - 0.25 * (v[i - 1] - v[i + 1]) * o, hi });
  }
  const k = hourIdx(h), now = Date.now(), f = Math.max(0, Math.min(1, (now / 1000 - T[k]) / 3600));
  const lvl = num(v[k + 1]) != null ? v[k] + (v[k + 1] - v[k]) * f : v[k];
  return { h, k, lvl, rising: num(v[k + 1]) != null ? v[k + 1] > v[k] : null, ext, next: ext.filter(e => e.t > now) };
}
const cm = m => num(m) == null ? SKH : (m >= 0 ? '+' : '−') + Math.abs(Math.round(m * 100)) + ' cm';
function renderTide() {
  const ti = tideInfo(), svg = $('tideChart');
  if (!ti) { $('tideInfo').innerHTML = `<div class="ik">Tide near ${esc(HN)}</div><div class="ib">${SPK}</div><p class="inote">${esc(TV.tide_note || '')}</p>`; return; }
  const [W, H] = fitSvg(svg), { h, k } = ti, a = Math.max(0, k - 12), b = Math.min(h.time.length, k + 37);
  const pts = h.time.slice(a, b).map((t, j) => [t * 1000, h.sea_level_height_msl[a + j]]).filter(p => num(p[1]) != null);
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1])), pad = Math.max(0.05, (hi - lo) * 0.25), y0 = lo - pad, y1 = hi + pad;
  const fs = chartFs(svg), cw = fs * 0.62, L = Math.ceil(cw * 4) + 10, B = H - Math.ceil(fs * 2.1), X = t => L + (t - pts[0][0]) / (pts[pts.length - 1][0] - pts[0][0]) * (W - L - 12), Y = v => B - (v - y0) / (y1 - y0) * (B - 16);
  const line = pts.map((p, j) => (j ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' '), now = Date.now();
  let g = ''; const step = (y1 - y0) > 0.8 ? 0.2 : 0.1;
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) g += `<line class="g-l" x1="${L}" x2="${W - 12}" y1="${Y(v)}" y2="${Y(v)}"/><text class="g-y" x="${L - 6}" y="${Y(v) + 4}">${Math.round(v * 100)}</text>`;
  for (let t = Math.ceil(pts[0][0] / 216e5) * 216e5; t <= pts[pts.length - 1][0]; t += 216e5) if (X(t) - cw * 4.6 >= 0 && X(t) + cw * 4.6 <= W) g += `<text class="g-x" x="${X(t)}" y="${H - 8}">${mvt(t).getUTCHours() === 0 ? DAYS[mvt(t).getUTCDay()] + ' ' : ''}${hhmm(t)}</text>`;
  const mk = ti.ext.filter(e => e.t >= pts[0][0] && e.t <= pts[pts.length - 1][0]).map(e => `<g class="t-ex ${e.hi ? 'hi' : 'lo'}"><circle cx="${X(e.t)}" cy="${Y(e.v)}" r="5"/><text x="${Math.min(W - cw * 5.6, Math.max(L + cw * 5.6, X(e.t)))}" y="${Y(e.v) + (e.hi ? -14 : 24)}">${e.hi ? 'High' : 'Low'} ${hhmm(e.t)}</text></g>`).join('');
  svg.innerHTML = `<defs><linearGradient id="tdg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#38bdf8" stop-opacity=".5"/><stop offset="1" stop-color="#0ea5e9" stop-opacity=".04"/></linearGradient></defs>
    <text class="g-y" x="${L - 6}" y="10">cm</text>${g}<path class="t-area" d="${line} L${X(pts[pts.length - 1][0])} ${B} L${X(pts[0][0])} ${B} Z" fill="url(#tdg)"/><path class="c-line t-line" d="${line}"/>${mk}
    <line class="t-now" x1="${X(now)}" x2="${X(now)}" y1="12" y2="${B}"/><circle class="t-dot" cx="${X(now)}" cy="${Y(ti.lvl)}" r="8"/><text class="t-nowl" x="${X(now)}" y="10">now</text>`;
  const today = ti.ext.filter(e => mvt(e.t).getUTCDate() === mvt(now).getUTCDate()), rng = today.length > 1 ? Math.max(...today.map(e => e.v)) - Math.min(...today.map(e => e.v)) : null;
  $('tideInfo').innerHTML = `<div class="ik">Tide near ${esc(HN)}</div>
    <div class="ib">${ti.rising == null ? '' : ti.rising ? 'Rising' : 'Falling'}<small> ${cm(ti.lvl)}</small></div>
    <div class="is">compared with mean sea level${rng != null ? `, about ${Math.round(rng * 100)} cm between high and low today` : ''}</div>
    <div class="il">${ti.next.slice(0, 4).map(e => row(e.hi ? 'High tide' : 'Low tide', `${mvt(e.t).getUTCDate() !== mvt(now).getUTCDate() ? DAYS[mvt(e.t).getUTCDay()] + ' ' : ''}${hhmm(e.t)} ${TZL} · ${cm(e.v)}`, e.hi ? 'hi' : 'lo')).join('')}</div>
    <p class="inote">${esc(TV.tide_note || '')}</p>`;
}

/* NAKAIY: the traditional calendar of 27 periods, as a wheel that turns to today's */
const DOY = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], doy = md => DOY[md[0] - 1] + md[1];
function nakaiyNow() {
  const L = cfg('nakaiy.list', []); if (!L.length) return null;
  const d = mvt(Date.now()), x = DOY[d.getUTCMonth()] + d.getUTCDate();
  const inR = n => { const s = doy(n.start), e = doy(n.end); return s <= e ? x >= s && x <= e : x >= s || x <= e; };
  const i = L.findIndex(inR); if (i < 0) return null;
  const n = L[i], len = (doy(n.end) - doy(n.start) + 365) % 365 + 1, day = (x - doy(n.start) + 365) % 365 + 1;
  return { L, i, cur: n, next: L[(i + 1) % L.length], len, day, left: len - day };
}
function renderNakaiy() {
  const nk = nakaiyNow(), svg = $('nakWheel'), M = cfg('nakaiy.monsoons', {});
  if (!nk) { $('nakInfo').innerHTML = `<div class="ik">Nakaiy</div><div class="ib">${SPK}</div>`; return; }
  const N = nk.L.length, R = 190, r = 118, seg = 360 / N, col = m => /hulhangu/i.test(m) ? '#14b8a6' : '#3b82f6';
  const pt = (a, rr) => [200 + Math.sin(rad(a)) * rr, 200 - Math.cos(rad(a)) * rr];
  const arcs = nk.L.map((n, j) => {
    const a0 = j * seg + 0.6, a1 = (j + 1) * seg - 0.6, [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r), [x3, y3] = pt(a0, r), [tx, ty] = pt((j + 0.5) * seg, (R + r) / 2);
    return `<path class="nk-seg${j === nk.i ? ' on' : ''}" style="fill:${col(n.monsoon)}" d="M${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 0 0 ${x3} ${y3}Z"/><text class="nk-n" x="${tx}" y="${ty + 4}" transform="rotate(${(j + 0.5) * seg} ${tx} ${ty})">${n.n || j + 1}</text>`;
  }).join('');
  const turn = -((nk.i + (nk.day - 0.5) / nk.len) * seg);   // today's place in the wheel comes to the top
  svg.innerHTML = `<g class="nk-ring" style="transform:rotate(${turn}deg)">${arcs}</g><path class="nk-ptr" d="M200 4l9 16h-18z"/>
    <circle cx="200" cy="200" r="${r - 8}" class="nk-hub"/><text class="nk-c1" x="200" y="186">${esc(nk.cur.name)}</text>${nk.cur.name_dv ? `<text class="nk-dv dv" x="200" y="214">${esc(nk.cur.name_dv)}</text>` : ''}<text class="nk-c2" x="200" y="${nk.cur.name_dv ? 240 : 218}">${nk.cur.n || nk.i + 1} of ${N}</text>`;
  const mon = m => M[m] ? `${esc(m)} (${esc(M[m])})` : esc(m);
  const srcs = cfg('nakaiy.sources', []).map(s => esc(s.name)).join('; ');
  $('nakInfo').innerHTML = `<div class="ik">Nakaiy now</div>
    <div class="ib">${esc(nk.cur.name)}</div>
    <div class="is">${dm(nk.cur.start)} to ${dm(nk.cur.end)} · day ${nk.day} of ${nk.len}, ${nk.left ? nk.left + (nk.left === 1 ? ' day' : ' days') + ' left' : 'last day'}</div>
    <div class="il">${row('Monsoon', mon(nk.cur.monsoon))}${row('Usual weather', esc(nk.cur.weather))}${row('Next', `${esc(nk.next.name)} from ${dm(nk.next.start)}: ${esc(lc(nk.next.weather))}`)}</div>
    <p class="inote">${esc(cfg('nakaiy.note', ''))}${srcs ? ' Sources: ' + srcs + '.' : ''}</p>`;
}

/* ---------------- ticker ---------------- */
function tickerItems() {
  const it = [];
  const c = cur(MI); if (c) it.push(['now', `${HN} now ${r0(c.temperature_2m)}°C, ${wmo(c.weather_code)[0].toLowerCase()}, wind ${compass(c.wind_direction_10m)} ${r0(c.wind_speed_10m)} kt`]);
  if (D.wx) D.wx.forEach((w, i) => {
    const d = w.daily || {}, g = (d.wind_gusts_10m_max || [])[0], r = (d.precipitation_sum || [])[0];
    if (g >= AT.ticker_gust_kt) it.push(['alert', `Strong gusts up to ${r0(g)} kt possible today at ${ST[i].name} (${ST[i].atoll})`]);
    if (r >= AT.ticker_rain_mm) it.push(['alert', `Heavy rain possible today at ${ST[i].name}: about ${r0(r)} mm`]);
  });
  if (D.sea) D.sea.forEach((s, i) => { const m = Math.max(...((s.daily && s.daily.wave_height_max) || []).filter(num)); if (m >= AT.ticker_wave_m) it.push(['alert', `Rough seas: waves up to ${r1(m)} m ${SEA[i].name.split(' · ')[1] || ''} (${SEA[i].name.split(' · ')[0].toLowerCase()})`]); });
  const vm = metarOf(HA.icao); if (vm) it.push(['now', `${HA.name} airport ${hhmm(vm.t)} ${TZL}: wind ${vm.wspd === 0 ? 'calm' : (vm.wdir === 'VRB' ? 'variable' : compass(vm.wdir)) + ' ' + r0(vm.wspd) + ' kt'}${vm.wgst ? ', gusts ' + vm.wgst : ''}, QNH ${vm.qnh} hPa${vm.wx ? ', ' + wxWords(vm.wx) : ''}`]);
  if (D.jtwc && D.jtwc.ok) D.jtwc.items.slice(0, 2).forEach(x => { const b = jtBasin(x); it.push([/S$/.test(x.id || '') ? 'note' : 'alert', `JTWC${b ? ', ' + b : ''}: ` + x.text]); });
  if (D.imd) it.push(['alert', `IMD: ${imdCat(D.imd.obs.cat).toLowerCase().replace(/^./, c => c.toUpperCase())} at ${r1(D.imd.obs.lat)}°N ${r1(D.imd.obs.lon)}°E, ${Math.round(hav(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon)).toLocaleString()} km ${compass(brg(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon))} of ${HN} (bulletin ${hhmm(D.imd.obs.t)} MVT)`]);
  D.cyc.filter(x => x.km < AT.cyclone_amber_km).forEach(x => it.push(['alert', `Tropical cyclone ${x.name}: ${Math.round(x.km).toLocaleString()} km ${x.dir} of ${HN}`]));
  if (!D.imd && !D.cyc.some(x => x.km < AT.cyclone_amber_km)) it.push(['ok', `Tropical watch: no active cyclone near ${TV.greeting_place || HN}`]);
  const d = D.wx && D.wx[MI] && D.wx[MI].daily; if (d && d.time) it.push(['now', `${HN} today: high ${r0(d.temperature_2m_max[0])}°, low ${r0(d.temperature_2m_min[0])}°, rain chance ${r0(d.precipitation_probability_max[0])}%. Sunset ${hhmm(d.sunset[0] * 1000)}`]);
  D.news.forEach(n => it.push(['news', n.title, n.src]));
  const nk = nakaiyNow(); if (nk) it.push(['now', `Nakaiy: ${nk.cur.name}, ${dm(nk.cur.start)} to ${dm(nk.cur.end)}. Traditionally ${lc(nk.cur.weather)}`]);
  const mar = tideInfo(); if (mar && mar.next[0]) it.push(['now', `Tide near ${HN} (model): next ${mar.next[0].hi ? 'high' : 'low'} about ${hhmm(mar.next[0].t)}`]);
  const em = emergencyLine();
  cfg('ticker', []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0)).forEach((x, i, L) => it.push([x.kind || 'note', x.text + (i === L.length - 1 && em ? ' ' + em : '')]));
  return it;
}
let tickSig = '';
function renderTicker() {
  const items = tickerItems(), sig = JSON.stringify(items); if (sig === tickSig) return; tickSig = sig;
  const run = $('tkRun');
  const html = items.map(([k, t, s]) => [k, String(t).split(SKH).join('–'), s]).map(([k, t, s]) => `<span class="tk ${k}"><i>${k === 'alert' ? 'ALERT' : k === 'news' ? 'NEWS' : k === 'ok' ? 'CLEAR' : k === 'note' ? 'NOTE' : 'WX'}</i><span dir="auto"${/[ހ-޿]/.test(t) ? ' class="dv"' : ''}>${esc(t)}</span>${s ? `<em>${esc(s)}</em>` : ''}</span>`).join('');
  run.innerHTML = html + html;          // two copies: the loop restarts seamlessly halfway
  requestAnimationFrame(() => { const w = run.scrollWidth / 2; run.style.setProperty('--tkw', -w + 'px'); run.style.animationDuration = Math.max(45, w / Math.max(32, Math.min(55, innerWidth * 0.04))) + 's'; });   // about 32 px/s on phones, 55 px/s on big screens
}

/* ---------------- scenes ---------------- */
// Which scenes run, in what order, for how long, with which titles: the atmos_tv_scenes table (tv.scenes in the configuration)
const DUR = {}, TAGS = {}, DEF = cfg('tv.default_seconds', 12) * 1000;
const SCENES = (() => {
  const all = [...document.querySelectorAll('.scene')], list = cfg('tv.scenes', null);
  if (!Array.isArray(list) || !list.length) return all;
  const stage = $('stage'), out = [];
  const want = new URLSearchParams(location.search).get('scene');   // ?scene=x shows a switched-off scene too, for a preview
  list.filter(x => x && (x.enabled !== false || x.id === want)).sort((a, b) => (a.sort || 0) - (b.sort || 0)).forEach(x => {
    const el = all.find(s => s.dataset.scene === x.id); if (!el || out.includes(el)) return;
    if (x.title) el.dataset.title = x.title; if (x.sub) el.dataset.sub = x.sub;
    if (x.seconds) DUR[x.id] = x.seconds * 1000; if (x.tag) TAGS[x.id] = x.tag;
    stage.appendChild(el); out.push(el);
  });
  all.forEach(el => { if (!out.includes(el)) el.remove(); });
  return out.length ? out : all;
})();
const RENDER = { now: renderNow, tour: () => {}, atolls: renderAtolls, metar: renderMetar, sat: () => {}, sea: renderSea, h24: render24, week: renderWeek, trop: renderTrop,
  wind: renderWind, swell: renderSwell, tide: renderTide, nakaiy: renderNakaiy, moon: renderMoon };
Object.assign(RENDER, window.ATMOS_SCENES || {});   // scenes kept in their own files (js/live-fish.js …)
let si = -1, sTimer = 0, sDur = 0, sLeft = 0, sAt = 0, paused = false;
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const s = SCENES[si]; if (s) fitInfo(s); });
const pin = Q.get('scene');
function lwSub() { const s = SCENES[si]; if (!s) return; const k = s.dataset.scene; $('lwS').textContent = k === 'trop' ? (D.imd || D.cyc.some(c => c.km < AT.trop_list_km) ? 'Active system in the region' : `No active system near ${TV.greeting_place || HN}`) : s.dataset.sub; }
function lwUpd() {   // UPDATED HH:MM (local time): when the newest weather data was made
  const t = D.updated || D.at.wx; if (!t) return;
  const old = Date.now() - t > cfg('tv.stale_after_minutes', 75) * 60e3; $('lwUpd').textContent = `UPDATED ${hhmm(t)} ${TZL}`; $('lwUpd').classList.toggle('old', old);
}
let rsT = 0;   // after a resize or rotation, draw the screen on show again at the new size
addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { const s = SCENES[si]; if (!s) return; const k = s.dataset.scene; if (k !== 'sat' && k !== 'tour') try { RENDER[k](); fitInfo(s); } catch (_) {} }, 250); });
function show(i) {
  si = (i + SCENES.length) % SCENES.length; const s = SCENES[si], k = s.dataset.scene;
  SCENES.forEach((x, j) => x.classList.toggle('on', j === si));
  try { RENDER[k](); } catch (e) { console.warn('[LIVE] render', k, e); }
  fitInfo(s);
  playSat(k === 'sat'); playTour(k === 'tour'); playWir(k === 'wind'); playViz(k);
  $('lwTag').textContent = TAGS[k] || 'LIVE'; $('lwT').textContent = s.dataset.title;
  $('lwNext').textContent = pin ? 'held on this scene' : SCENES[(si + 1) % SCENES.length].dataset.title;
  lwSub(); lwUpd();
  const lw = $('lower'); lw.classList.remove('in'); void lw.offsetWidth; lw.classList.add('in');
  document.body.dataset.scene = k;
  sDur = k === 'tour' ? tourDur() : k === 'wind' ? Math.max(DUR[k] || DEF, wirDur()) : DUR[k] || DEF; sLeft = sDur;
  const bar = $('lwBar'); bar.classList.toggle('manual', k === 'tour'); bar.style.width = ''; bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
  bar.style.setProperty('--dur', sDur + 'ms');
  schedule();
}
function schedule() {   // the scene timer and its progress bar, which pause together
  clearTimeout(sTimer); sAt = Date.now();
  const k = SCENES[si].dataset.scene, hold = paused || !!pin;
  document.body.classList.toggle('held', hold);
  if (!hold && k !== 'tour') sTimer = setTimeout(() => show(si + 1), sLeft);   // the tour moves on by itself when it lands back
}
function setPaused(p) {
  if (p === paused) return;
  if (p) sLeft = Math.max(0, sLeft - (Date.now() - sAt));
  paused = p; $('cPauseP').setAttribute('d', p ? 'M8 5v14l11-7z' : 'M6 19h4V5H6zm8-14v14h4V5z'); $('cPause').setAttribute('aria-label', p ? 'Resume scenes' : 'Pause scenes');
  schedule();
}

/* ---------------- background sky ---------------- */
function sky() {
  const c = cur(MI), day = c ? !!c.is_day : (() => { const h = mvt(Date.now()).getUTCHours(); return h >= 6 && h < 18; })();
  const k = c ? wmo(c.weather_code)[1] : 'clear';
  document.body.classList.toggle('night', !day); document.body.dataset.wx = k;
}
const BG = { drops: [], t: 0 };
function bgLoop() {
  if (/^(tour|wind|sat)$/.test(document.body.dataset.scene)) return setTimeout(bgLoop, 600);   // hidden behind the map: no work
  const cv = $('bgSky'), ctx = cv.getContext('2d'), dpr = Math.min(1.5, devicePixelRatio || 1);
  if (cv.width !== Math.round(innerWidth * dpr)) { cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); }
  ctx.clearRect(0, 0, cv.width, cv.height);
  const k = document.body.dataset.wx || 'clear', rain = /rain|heavy|thunder|drizzle/.test(k), n = rain ? (k === 'heavy' || k === 'thunder' ? 260 : k === 'drizzle' ? 80 : 160) : 60;
  while (BG.drops.length < n) BG.drops.push({ x: Math.random(), y: Math.random(), v: 0.4 + Math.random() * 0.8, s: Math.random() });
  BG.drops.length = n;
  if (rain) { ctx.strokeStyle = 'rgba(147,197,253,.22)'; ctx.lineWidth = 1.2 * dpr; ctx.beginPath(); BG.drops.forEach(d => { d.y += d.v * 0.018; d.x -= d.v * 0.003; if (d.y > 1) { d.y = -0.05; d.x = Math.random() * 1.1; } const x = d.x * cv.width, y = d.y * cv.height; ctx.moveTo(x, y); ctx.lineTo(x - 4 * dpr, y + 18 * dpr * d.v); }); ctx.stroke(); }
  else { BG.drops.forEach(d => { d.x += d.v * 0.00025; if (d.x > 1.05) d.x = -0.05; ctx.fillStyle = `rgba(191,219,254,${0.05 + d.s * 0.12})`; ctx.beginPath(); ctx.arc(d.x * cv.width, (d.y * 0.7) * cv.height, (1 + d.s * 2) * dpr, 0, 7); ctx.fill(); }); }
  if (k === 'thunder' && Math.random() < 0.004) { document.body.classList.add('flash'); setTimeout(() => document.body.classList.remove('flash'), 120); }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(bgLoop);
}

/* ---------------- clock, controls ---------------- */
function clock() { const d = mvt(Date.now()); $('clkT').textContent = `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; $('clkD').textContent = `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]} · ${TZL}`; }
let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (_) {} }
const songOk = () => !LiveSong.failed;
const Mus = {
  want: false,
  get on() { return songOk() ? LiveSong.on : LiveMusic.on; },
  start() { this.want = true; if (songOk()) LiveSong.play(); else LiveMusic.start(); },
  stop() { this.want = false; LiveSong.setOn(false); LiveMusic.setOn(false); }
};
function muteIcon() {
  $('cMuteW').style.opacity = Mus.on ? 1 : 0; $('cMute').classList.toggle('off', !Mus.on);
  const dbg = Q.has('debug'), song = songOk(), st = song ? LiveSong.state : LiveMusic.state, el = $('musicSt');
  let txt = '';
  if (song) txt = !Mus.want ? '' : st === 'blocked' ? 'Tap the speaker to start the music' : dbg ? 'Song: ' + st : '';   // the song's name is never shown
  else txt = st === 'rendering' ? 'Tuning the music…' : /^error/.test(st) ? (dbg ? 'Music: ' + st : 'Music could not start. Tap the speaker to try again.') : dbg ? 'Music: ' + st + (LiveSong.state !== 'error: off' ? ' · song ' + LiveSong.state : '') : '';
  el.textContent = txt; el.classList.toggle('hide', !txt);
}
addEventListener('livemusic', muteIcon);
addEventListener('livesong', () => {
  if (LiveSong.failed && Mus.want && !LiveMusic.on) { console.warn('[LIVE] song unavailable, using the built-in tune:', LiveSong.state); try { LiveMusic.start(); } catch (_) {} }
  muteIcon();
});
function greet() { const h = mvt(Date.now()).getUTCHours(), at = TV.greeting_place ? ' from ' + TV.greeting_place : ''; $('tiHi').textContent = (h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + at; }
function emergencyLine() { const L = cfg('emergency', []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0)); return L.length ? L.map(e => `${e.label} ${e.number}`).join(' · ') : ''; }
/* Switching on: the TV warms up (a line of light, static), says welcome with a glitch, and the programme starts by
   itself, with no button to press. Browsers only play sound after a tap, so a small note offers it and the first tap
   anywhere turns the music on. Settings (atmos_settings key tv): intro { enabled, title, ms, max_wait_ms, sound, sound_hint_ms }. */
const INTRO = () => cfg('tv.intro', {});
function welcome() {
  const t = INTRO().title || 'Welcome to ATMOS MV TV', h = $('tiTitle'), m = t.match(/^(.*?\bto\b\s*)(.+)$/i);
  h.innerHTML = m ? `${esc(m[1])}<span data-t="${esc(m[2])}">${esc(m[2]).replace(/\bMV\b/, '<b>MV</b>')}</span>` : `<span data-t="${esc(t)}">${esc(t).replace(/\bMV\b/, '<b>MV</b>')}</span>`;
}
greet(); welcome();
const NZ = { raf: 0 };
function noise(on) {   // the static on the picture tube, drawn small and stretched
  cancelAnimationFrame(NZ.raf); if (!on) return;
  const cv = $('tvNoise'), c = cv.getContext('2d'), im = c.createImageData(cv.width, cv.height), d = im.data;
  const f = () => { for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } c.putImageData(im, 0, 0); NZ.raf = requestAnimationFrame(f); };
  f();
}
let started = false;
function tune() {   // the programme starts
  if (started) return; started = true;
  const el = $('tvOn'); el.classList.add('out'); setTimeout(() => { el.classList.add('hide'); noise(false); }, 650);
  muteIcon(); keepAwake(); if (si < 0) show(pin ? Math.max(0, SCENES.findIndex(s => s.dataset.scene === pin)) : 0);
  soundHint();
}
function intro() {
  const el = $('tvOn'), I = INTRO(), R = reduce(), t0 = performance.now(), total = I.ms || 3600;
  if (I.enabled === false) return tune();
  noise(true); el.classList.add('p0');
  setTimeout(() => el.classList.add('p1'), R ? 0 : 380);    // the line opens into a picture full of static
  setTimeout(() => el.classList.add('p2'), R ? 150 : 1150); // the welcome comes through
  const end = () => { el.classList.add('p3'); setTimeout(tune, R ? 0 : 420); };
  const wait = () => { if (started) return; if (D.wx || performance.now() - t0 > (I.max_wait_ms || 8000)) end(); else { el.classList.add('wait'); setTimeout(wait, 250); } };   // hold on the welcome until the weather is in
  setTimeout(wait, R ? 900 : Math.max(1600, total - 420));
}
function soundHint() {
  if (INTRO().sound === false || Mus.on) return;
  const b = $('sndHint'); b.classList.remove('hide', 'fade');
  const off = () => { removeEventListener('pointerdown', go, true); removeEventListener('keydown', go, true); b.classList.add('hide'); };
  function go(e) { const t = e && e.target; off(); if (t && t.closest && t.closest('#cMute')) return;   // the speaker button does it itself
    if (!Mus.on) { try { Mus.start(); } catch (err) { console.warn('[LIVE] music', err); } muteIcon(); } }
  addEventListener('pointerdown', go, true); addEventListener('keydown', go, true);
  setTimeout(() => b.classList.add('fade'), INTRO().sound_hint_ms || 9000);   // the note fades, the first tap still turns the sound on
}
$('cNext').onclick = () => show(si + 1);
$('cPrev').onclick = () => show(si - 1);
$('cPause').onclick = () => setPaused(!paused);
const goTrop = () => show(SCENES.findIndex(x => x.dataset.scene === 'trop'));
$('cTrop').onclick = goTrop;
$('cMute').onclick = () => { Mus.on ? Mus.stop() : Mus.start(); muteIcon(); };
/* Full screen. Android and computers: the whole page, turned to landscape where the phone allows it. iPhone Safari
   has no full screen for web pages (only for videos), so there the button explains the home-screen app instead,
   which opens with no browser bars (live.webmanifest). Inside the landscape frame on phones, the page around it does it. */
const fsHelp = () => { $('fsHelp').classList.remove('hide'); $('fsHelpX').focus(); };
$('fsHelpX').onclick = () => $('fsHelp').classList.add('hide');
addEventListener('message', e => { if (e.origin === location.origin && e.source === parent && e.data && e.data.atmos === 'fs-help') fsHelp(); });
$('cFull').onclick = () => {
  if (EMB) return parent.postMessage({ atmos: 'fs' }, location.origin);
  const d = document, el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) return (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req || !(d.fullscreenEnabled || d.webkitFullscreenEnabled)) return fsHelp();
  Promise.resolve(req.call(el)).then(() => screen.orientation && screen.orientation.lock ? screen.orientation.lock('landscape') : null).catch(() => {});
};
if (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true) $('cFull').hidden = true;   // opened from the home screen: already full screen
if (EMB) document.querySelectorAll('a[href]').forEach(a => { a.target = '_top'; });   // links leave the frame
addEventListener('keydown', e => {
  if (!started && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return tune(); }
  if (e.key === 'ArrowRight') show(si + 1); else if (e.key === 'ArrowLeft') show(si - 1);
  else if (e.key === ' ') { e.preventDefault(); setPaused(!paused); } else if (e.key === 't' || e.key === 'T') goTrop(); else if (e.key === 'm' || e.key === 'M') $('cMute').onclick(); else if (e.key === 'f' || e.key === 'F') $('cFull').onclick();
});
let idle = 0;
const wakeUi = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 3500); };
['mousemove', 'pointerdown', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, wakeUi, { passive: true })); wakeUi();   // controls show on movement or a tap, and fade after 3.5 s
document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(); refresh(true); } });

/* ---------------- boot & refresh ---------------- */
const last = {};
async function refresh(force) {
  const due = (k, ms) => force || !last[k] || Date.now() - last[k] > ms, jobs = [];
  if (due('wx', 10 * 60e3)) { last.wx = Date.now(); jobs.push(loadWx()); }
  if (due('sea', 30 * 60e3)) { last.sea = Date.now(); jobs.push(loadSea()); }
  if (due('marine', 30 * 60e3)) { last.marine = Date.now(); jobs.push(loadMarine().catch(e => console.warn('[LIVE] marine', e))); }
  if (due('trop', 15 * 60e3)) { last.trop = Date.now(); jobs.push(loadTropics().catch(e => console.warn('[LIVE] tropics', e))); }
  if (due('tour', 15 * 60e3)) { last.tour = Date.now(); jobs.push(loadTour()); }
  if (due('hubs', 10 * 60e3)) { last.hubs = Date.now(); jobs.push(loadHubs(), loadMetar()); }
  if (due('news', 15 * 60e3)) { last.news = Date.now(); jobs.push(loadNews().catch(() => {})); }
  await Promise.all(jobs);
  sky(); applyAlert(); renderHubs(); renderTicker(); lwUpd(); tiReady();
  if (!TROP.built) buildTropMap().catch(() => {});
  if (si >= 0) { const k = SCENES[si].dataset.scene; if (k !== 'sat') try { RENDER[k](); fitInfo(SCENES[si]); } catch (_) {} lwSub(); }
  document.body.classList.toggle('stale', !!D.err.wx && !D.wx);
}
clock(); setInterval(clock, 1000);
bgLoop();
refresh(true).then(() => { if (si >= 0) return; renderNow(); });
setInterval(refresh, 60e3);
buildSat();   // the satellite loop and the maps load while the welcome screen is up
function tiReady() { const el = $('tiLoad'); if (!el || !D.wx) return; el.classList.add('ok'); el.lastElementChild.textContent = `Tuned in · ${D.updated ? 'updated ' + hhmm(D.updated) + ' ' + TZL : 'live'}`; }
if (Q.has('autoplay') || pin) tune(); else intro();   // ?autoplay for screens with no one to tap (music still needs a tap)
})();
