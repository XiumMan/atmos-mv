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
const MOCK = Q.get('mock');            // tests only: ?mock=1 reads fixtures from the same paths (routes are faked by the test)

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
function render24() {
  const w = D.wx && D.wx[MI], h = w && w.hourly; if (!h || !h.time) return;
  const n = Math.min(25, h.time.length), T = h.temperature_2m.slice(0, n), P = h.precipitation_probability.slice(0, n), R = h.precipitation.slice(0, n);
  const lo = Math.floor(Math.min(...T.filter(num)) - 1), hi = Math.ceil(Math.max(...T.filter(num)) + 1), W = 1200, H = 420, top = 60, bot = 340;
  const X = i => 40 + i * (W - 80) / (n - 1), Y = t => bot - (t - lo) / Math.max(1, hi - lo) * (bot - top);
  const line = T.map((t, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(t).toFixed(1)}`).join(' ');
  const bars = P.map((p, i) => `<rect class="c-bar" x="${X(i) - 14}" y="${bot - (p || 0) * 1.6}" width="28" height="${(p || 0) * 1.6}" rx="4" style="--d:${i * 25}ms"/>`).join('');
  const labs = T.map((t, i) => i % 3 ? '' : `<text class="c-t" x="${X(i)}" y="${Y(t) - 16}">${r0(t)}°</text><text class="c-h" x="${X(i)}" y="${H - 30}">${hhmm(h.time[i] * 1000)}</text>${R[i] >= 0.2 ? `<text class="c-r" x="${X(i)}" y="${bot + 0}">${r1(R[i])}mm</text>` : ''}`).join('');
  $('h24Chart').innerHTML = `<defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fb923c" stop-opacity=".45"/><stop offset="1" stop-color="#fb923c" stop-opacity="0"/></linearGradient></defs>
    ${bars}<path class="c-area" d="${line} L${X(n - 1)} ${bot} L${X(0)} ${bot} Z" fill="url(#tg)"/><path class="c-line" d="${line}"/>${T.map((t, i) => i % 3 ? '' : `<circle class="c-dot" cx="${X(i)}" cy="${Y(t)}" r="6"/>`).join('')}${labs}`;
  $('h24Strip').innerHTML = [0, 3, 6, 9, 12, 15, 18, 21, 24].filter(i => i < n).map(i => `<div><span class="mono">${hhmm(h.time[i] * 1000)}</span>${icon(wmo(h.weather_code[i])[1], !!h.is_day[i])}<b>${r0(h.wind_speed_10m[i])} kt</b><em>${compass(h.wind_direction_10m[i])}</em></div>`).join('');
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
const SAT = { z: 5, box: TV.satellite_box || [66.5, -3.5, 80.5, 9.5], frames: [], idx: 0, timer: 0, built: 0, busy: false };
const wx = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
const wy = (lat, z) => { const s = Math.sin(rad(lat)); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
function img(url) { return new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }); }
async function drawTiles(ctx, tpl, z, x0, y0, sc) {
  const tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256), tx1 = Math.floor((x0 + ctx.canvas.width / sc) / 256), ty1 = Math.floor((y0 + ctx.canvas.height / sc) / 256), jobs = [];
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) jobs.push(img(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then(im => { if (im) ctx.drawImage(im, (x * 256 - x0) * sc, (y * 256 - y0) * sc, 256 * sc, 256 * sc); return !!im; }));
  const ok = (await Promise.all(jobs)).filter(Boolean).length; return ok;
}
async function buildSat() {
  if (SAT.busy) return; SAT.busy = true;
  try {
    const cv = $('satCv'), z = SAT.z, [w0, s0, e0, n0] = SAT.box;
    const x0 = wx(w0, z), y0 = wy(n0, z), sc = cv.width / (wx(e0, z) - x0);
    cv.height = Math.round((wy(s0, z) - y0) * sc);
    const base = document.createElement('canvas'); base.width = cv.width; base.height = cv.height;
    const bc = base.getContext('2d'); bc.fillStyle = '#071630'; bc.fillRect(0, 0, base.width, base.height);
    await drawTiles(bc, CARTO, z, x0, y0, sc);   // dark map: cold cloud tops stand out
    const end = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3, frames = [];
    const NF = cfg('tv.satellite_frames', 13), STEP = cfg('tv.satellite_step_minutes', 30) * 60e3;
    for (let i = 0; i < NF; i++) {
      const t = end - (NF - 1 - i) * STEP, f = document.createElement('canvas'); f.width = cv.width; f.height = cv.height;
      const fc = f.getContext('2d'); fc.drawImage(base, 0, 0); fc.globalCompositeOperation = 'screen';
      const ok = await drawTiles(fc, irURL(t), z, x0, y0, sc);
      fc.globalCompositeOperation = 'source-over'; overlay(fc, z, x0, y0, sc);
      if (ok) frames.push({ t, c: f });
    }
    if (!frames.length) { const f = document.createElement('canvas'); f.width = cv.width; f.height = cv.height; const fc = f.getContext('2d'); fc.drawImage(base, 0, 0); overlay(fc, z, x0, y0, sc); frames.push({ t: 0, c: f }); }
    SAT.frames = frames; SAT.idx = 0; SAT.built = Date.now(); paintSat();
  } finally { SAT.busy = false; }
}
function overlay(c, z, x0, y0, sc) {
  const P = (lat, lon) => [(wx(lon, z) - x0) * sc, (wy(lat, z) - y0) * sc];
  c.strokeStyle = 'rgba(147,197,253,.16)'; c.lineWidth = 1; c.font = '600 13px "JetBrains Mono",monospace'; c.fillStyle = 'rgba(191,219,254,.55)';
  for (let lon = 68; lon <= 80; lon += 4) { const [x] = P(0, lon); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, c.canvas.height); c.stroke(); c.fillText(lon + '°E', x + 4, c.canvas.height - 8); }
  for (let lat = -2; lat <= 8; lat += 2) { const [, y] = P(lat, 0); c.beginPath(); c.moveTo(0, y); c.lineTo(c.canvas.width, y); c.stroke(); c.fillText(lat === 0 ? 'EQ' : Math.abs(lat) + '°' + (lat > 0 ? 'N' : 'S'), 6, y - 4); }
  c.font = '700 15px "Plus Jakarta Sans",system-ui,sans-serif';
  ST.forEach((s, i) => {
    const [x, y] = P(s.lat, s.lon); c.beginPath(); c.arc(x, y, i === MI ? 7 : 4.5, 0, 7); c.fillStyle = i === MI ? '#f43f5e' : '#5b9dff'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#fff'; c.stroke();
    if (i % 2 === 1 || i === MI || i === 0 || i === ST.length - 1) { c.fillStyle = 'rgba(0,0,0,.6)'; c.fillText(s.name, x + 13, y + 6); c.fillStyle = '#fff'; c.fillText(s.name, x + 12, y + 5); }
  });
  D.cyc.forEach(cy => { const [x, y] = P(cy.lat, cy.lon); if (x < 0 || y < 0 || x > c.canvas.width || y > c.canvas.height) return; c.strokeStyle = '#f43f5e'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 16, 0, 7); c.stroke(); c.fillStyle = '#fff'; c.fillText(cy.name, x + 20, y - 12); });
}
function paintSat() {
  const f = SAT.frames[SAT.idx]; if (!f) return;
  const cv = $('satCv'), ctx = cv.getContext('2d'); ctx.drawImage(f.c, 0, 0);
  $('satTime').textContent = f.t ? `${DAYS[mvt(f.t).getUTCDay()]} ${hhmm(f.t)} ${TZL} · frame ${SAT.idx + 1}/${SAT.frames.length}` : 'Satellite images unavailable right now';
}
function playSat(on) {
  clearInterval(SAT.timer); if (!on) return;
  if (!SAT.frames.length || Date.now() - SAT.built > 20 * 60e3) buildSat();
  SAT.timer = setInterval(() => { if (!SAT.frames.length) return; SAT.idx = (SAT.idx + 1) % (SAT.frames.length + 3); if (SAT.idx >= SAT.frames.length) return; paintSat(); }, 420);   // holds on the latest frame briefly
}


/* ---------------- island tour: fly from atoll to atoll, stop at each capital with its weather ----------------
   A small 2D map renderer (Esri World Imagery tiles on a canvas, no WebGL), so it runs on any phone or TV.
   Flights use van Wijk & Nuij's smooth zoom-and-pan path (the same idea as a map's flyTo). */
const TOUR = { on: false, raf: 0, phase: 'idle', i: -1, t: 0, dur: 0, plan: null, cam: null, from: null, last: 0, dirty: true, loops: 0 };
const PHONE = () => innerWidth < 760 || matchMedia('(orientation: portrait)').matches;
const T_HOLD = 4600, T_INTRO = cfg('tv.tour_intro_ms', 2600), ESRI = SRC.esri_imagery;
const TC = new Map();
const DARK = CARTO;   // the national overview: the same Esri dark grey map
function tileGet(z, x, y, req, src = ESRI) {
  const n = 2 ** z; x = ((x % n) + n) % n; if (y < 0 || y >= n) return null;
  const k = (src === ESRI ? '' : 'd') + z + '/' + x + '/' + y; let t = TC.get(k);
  if (t) { TC.delete(k); TC.set(k, t); return t; }
  if (!req) return null;
  t = { im: new Image(), ok: false }; t.im.decoding = 'async';
  t.im.onload = () => { t.ok = true; TOUR.dirty = true; }; t.im.onerror = () => { t.bad = true; };
  t.im.src = src.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  TC.set(k, t); if (TC.size > 600) TC.delete(TC.keys().next().value);
  return t;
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
function stopCam(s, w, h) { const p = W0(s.lon, s.lat), z = stopZoom(w), F = focus(w, h, true); return { x: p.x - (F.x - w / 2) / 2 ** z, y: p.y - (F.y - h / 2) / 2 ** z, z }; }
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
  const mix = Math.max(0, Math.min(1, (cam.z - 8.2) / 1.6));
  const layer = (src, req) => {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W / sc) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H / sc) / 256); ty++) {
      const dx = (tx * 256 - x0) * sc, dy = (ty * 256 - y0) * sc, t = tileGet(tz, tx, ty, req, src);
      if (t && t.ok) { c.drawImage(t.im, dx, dy, sz + .6, sz + .6); continue; }
      for (let k = 1; k <= 6 && tz - k >= 1; k++) {   // still loading: stretch a parent tile that is ready
        const p = tileGet(tz - k, tx >> k, ty >> k, req && k <= 2, src); if (!p || !p.ok) continue;
        const sub = 256 / 2 ** k; c.drawImage(p.im, (tx - ((tx >> k) << k)) * sub, (ty - ((ty >> k) << k)) * sub, sub, sub, dx, dy, sz + .6, sz + .6); break;
      }
    }
  };
  if (mix < 1) layer(DARK, true);
  if (mix > 0) { c.globalAlpha = mix; layer(ESRI, true); c.globalAlpha = 1; }
  // pins: every capital, the current one large with its name
  const P = s => { const p = W0(s.lon, s.lat); return [(p.x * 2 ** tz - x0) * sc, (p.y * 2 ** tz - y0) * sc]; };
  c.textBaseline = 'middle';
  STOPS.forEach((s, i) => {
    const [x, y] = P(s); if (x < -60 || y < -60 || x > W + 60 || y > H + 60) return;
    const me = i === TOUR.i, rr = (me ? 9 : 5) * r;
    c.beginPath(); c.arc(x, y, rr, 0, 7); c.fillStyle = me ? '#f43f5e' : '#5b9dff'; c.fill(); c.lineWidth = 2.5 * r; c.strokeStyle = '#fff'; c.stroke();
    if (me || cam.z < 9) {
      c.font = `${me ? 800 : 700} ${Math.round((me ? 17 : 13) * r)}px "Plus Jakarta Sans",system-ui,sans-serif`;
      c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(s.name, x + rr + 7 * r, y + 1.5 * r); c.fillStyle = '#fff'; c.fillText(s.name, x + rr + 6 * r, y);
    }
  });
  TOUR.dirty = false;
}
function preload(s) {   // the tiles of the next stop, so the landing is sharp
  const { r, w, h } = tourSize(), z = Math.round(stopZoom(w) + Math.log2(r)), p = stopCam(s, w, h), cx = p.x * 2 ** z, cy = p.y * 2 ** z, hw = w * r / 2, hh = h * r / 2;
  for (let tx = Math.floor((cx - hw) / 256); tx <= Math.floor((cx + hw) / 256); tx++) for (let ty = Math.floor((cy - hh) / 256); ty <= Math.floor((cy + hh) / 256); ty++) tileGet(z, tx, ty, true);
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
  TOUR.from = TOUR.cam; TOUR.t = 0; $('tourCard').classList.remove('in');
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
      else { TOUR.i++; TOUR.phase = 'hold'; TOUR.t = 0; TOUR.dur = holdMs(); tourCard(TOUR.i); $('tourGo').textContent = ''; TOUR.dirty = true; if (STOPS[TOUR.i + 1]) setTimeout(() => TOUR.on && preload(STOPS[TOUR.i + 1]), 900); }
    }
  } else {
    if (TOUR.dirty) drawTour(false);
    if (f >= 1) {
      if (TOUR.phase === 'end') { if (pin) { TOUR.i = -1; TOUR.loops++; tourNext(); } else { TOUR.on = false; show(si + 1); return; } }
      else tourNext();
    }
  }
  TOUR.raf = requestAnimationFrame(tourFrame);
}
function playTour(on) {
  cancelAnimationFrame(TOUR.raf); TOUR.on = on; if (!on) return;
  const { w, h } = tourSize();
  TOUR.cam = overviewCam(w, h); TOUR.i = -1; TOUR.phase = 'intro'; TOUR.t = 0; TOUR.dur = T_INTRO; TOUR.last = 0; TOUR.dirty = true;
  $('tourCard').classList.remove('in'); $('tourN').textContent = `${STOPS.length} islands`; $('tourGo').textContent = TOUR_GO;
  preload(STOPS[0]);
  TOUR.raf = requestAnimationFrame(tourFrame);
}
const TOUR_GO = (TV.greeting_place || HN).replace(/^./, c => c.toUpperCase()) + ', north to south';
const holdMs = () => PHONE() ? cfg('tv.tour_hold_ms_phone', 10000) : cfg('tv.tour_hold_ms_tv', 8000);   // time at each island: longer on phones, where the card takes longer to read
const tourDur = () => T_INTRO + STOPS.length * (holdMs() + 4000) + 6000;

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
  const f = { wind: windFrame, swell: swellFrame }[k]; if (!f) return;
  const loop = t => { if (VIZ.k !== k) return; f(t); if (!reduce()) VIZ.raf = requestAnimationFrame(loop); };
  VIZ.raf = requestAnimationFrame(loop);
}

/* WIND: particles drift with the wind measured at the stations (blended by distance), over the atolls */
const WIND = { parts: [], trail: null, field: null, sig: '' };
function windStations() {
  return (D.wx || []).map((w, i) => { const c = w && w.current; return c && ST[i] ? { name: ST[i].name, atoll: ST[i].atoll, lat: ST[i].lat, lon: ST[i].lon, kt: c.wind_speed_10m, g: c.wind_gusts_10m, dir: c.wind_direction_10m } : null; }).filter(x => x && num(x.kt) != null);
}
function windProj(W, H) {   // fit the overview box, same scale both ways
  const OB = TV.overview_box || [72.6, -1.0, 73.8, 7.3], padX = W * 0.12, padY = H * 0.08;
  const sc = Math.min((W - padX * 2) / (OB[2] - OB[0]), (H - padY * 2) / (OB[3] - OB[1])), cx = (OB[0] + OB[2]) / 2, cy = (OB[1] + OB[3]) / 2;
  return { x: lon => W / 2 + (lon - cx) * sc, y: lat => H / 2 - (lat - cy) * sc, lon: x => cx + (x - W / 2) / sc, lat: y => cy - (y - H / 2) / sc };
}
function windAt(S, lat, lon) {   // inverse-distance blend of the station winds, as a vector (east, north) in knots
  let u = 0, v = 0, ws = 0;
  for (const s of S) { const d2 = (s.lat - lat) ** 2 + (s.lon - lon) ** 2 + 0.02, w = 1 / d2, h = rad(s.dir + 180); u += Math.sin(h) * s.kt * w; v += Math.cos(h) * s.kt * w; ws += w; }
  return ws ? [u / ws, v / ws] : [0, 0];
}
function windFrame() {
  const cv = $('windCv'); if (!cv) return;
  const resized = fitCanvas(cv), W = cv.width, H = cv.height, c = cv.getContext('2d'), S = windStations(), P = windProj(W, H);
  if (!WIND.trail || resized) { WIND.trail = document.createElement('canvas'); WIND.trail.width = W; WIND.trail.height = H; WIND.parts = []; }
  const sig = S.map(s => s.kt + '/' + s.dir).join(',') + W + 'x' + H;
  if (sig !== WIND.sig) {   // a coarse grid of wind vectors, worked out once per update
    WIND.sig = sig; const gx = 24, gy = 32, F = [];
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) F.push(S.length ? windAt(S, P.lat(j * H / gy), P.lon(i * W / gx)) : [0, 0]);
    WIND.field = { gx, gy, F };
  }
  const n = PHONE() ? 260 : 520, sp = Math.min(W, H) * 0.00055, fd = WIND.field;
  while (WIND.parts.length < n) WIND.parts.push({ x: Math.random() * W, y: Math.random() * H, a: Math.random() * 90 });
  const t = WIND.trail.getContext('2d');
  t.globalCompositeOperation = 'destination-out'; t.fillStyle = 'rgba(0,0,0,.075)'; t.fillRect(0, 0, W, H); t.globalCompositeOperation = 'source-over';
  t.lineWidth = Math.max(1, W / 700); t.lineCap = 'round';
  for (const p of WIND.parts) {
    const i = Math.max(0, Math.min(fd.gx, Math.round(p.x / W * fd.gx))), j = Math.max(0, Math.min(fd.gy, Math.round(p.y / H * fd.gy))), [u, v] = fd.F[j * (fd.gx + 1) + i];
    const kt = Math.hypot(u, v), nx = p.x + u * sp, ny = p.y - v * sp;
    t.strokeStyle = ktCol(kt); t.globalAlpha = 0.75; t.beginPath(); t.moveTo(p.x, p.y); t.lineTo(nx, ny); t.stroke();
    p.x = nx; p.y = ny; p.a++;
    if (p.a > 90 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) { p.x = Math.random() * W; p.y = Math.random() * H; p.a = 0; }
  }
  t.globalAlpha = 1;
  c.clearRect(0, 0, W, H); c.drawImage(WIND.trail, 0, 0);
  const fs = Math.max(11, Math.min(W, H) * 0.028);
  c.fillStyle = 'rgba(226,232,240,.35)'; STOPS.forEach(s => { c.beginPath(); c.arc(P.x(s.lon), P.y(s.lat), fs * 0.18, 0, 7); c.fill(); });
  S.forEach(s => {   // each station: an arrow pointing where the wind blows to, and its speed
    const x = P.x(s.lon), y = P.y(s.lat), h = rad(s.dir + 180), L = fs * 1.6;
    c.save(); c.translate(x, y); c.rotate(h); c.fillStyle = ktCol(s.kt); c.beginPath(); c.moveTo(0, -L); c.lineTo(L * 0.42, -L * 0.2); c.lineTo(L * 0.14, -L * 0.2); c.lineTo(L * 0.14, L * 0.6); c.lineTo(-L * 0.14, L * 0.6); c.lineTo(-L * 0.14, -L * 0.2); c.lineTo(-L * 0.42, -L * 0.2); c.closePath(); c.fill(); c.restore();
    c.font = `700 ${fs}px ${getComputedStyle(document.body).fontFamily}`; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.8)'; c.shadowBlur = 4;
    c.fillText(`${s.name} ${Math.round(s.kt)} kt`, x + L * 0.9, y); c.shadowBlur = 0;
  });
}
function renderWind() {
  const S = windStations(), c = cur(MI), h = D.wx && D.wx[MI] && D.wx[MI].hourly;
  $('windLeg').innerHTML = [['under 10 kt', '#bfdbfe'], ['10–17', '#67e8f9'], ['17–25', '#fbbf24'], ['25+', '#fb7185']].map(([t, col]) => `<span><i style="background:${col}"></i>${t}</span>`).join('');
  if (!c) { $('windInfo').innerHTML = `<div class="ik">${esc(HN)} now</div><div class="ib">${SPK}</div>`; return; }
  let nx = '';
  if (h && h.time) { const a = Math.max(...h.wind_speed_10m.slice(0, 12).filter(num)), g = Math.max(...h.wind_gusts_10m.slice(0, 12).filter(num)); if (isFinite(a)) nx = row('Next 12 hours', `up to ${Math.round(a)} kt, gusts to ${Math.round(g)} kt`); }
  const top = S.slice().sort((a, b) => b.kt - a.kt).slice(0, 3), calm = S.slice().sort((a, b) => a.kt - b.kt)[0];
  $('windInfo').innerHTML = `<div class="ik">${esc(HN)} now</div>
    <div class="ib">${r0(c.wind_speed_10m)}<small> kt</small></div>
    <div class="is">${esc(beaufort(c.wind_speed_10m))} from the ${dirWord(c.wind_direction_10m)}, gusts ${r0(c.wind_gusts_10m)} kt</div>
    <div class="il">${nx}${top.map((s, i) => row(i ? '' : 'Windiest now', `${esc(s.name)} · ${compass(s.dir)} ${Math.round(s.kt)} kt, gusts ${Math.round(s.g)}`)).join('')}${calm ? row('Calmest', `${esc(calm.name)} · ${Math.round(calm.kt)} kt`) : ''}</div>
    <p class="inote">Arrows point where the wind is blowing to. Model winds from Open-Meteo, about 10 m above the sea.</p>`;
  windFrame();
}

/* SWELL: moving wave trains (main swell, second swell, wind waves) and the next two days as a graph */
function swellNow(i) {
  const h = marineH(i);
  if (h) { const k = hourIdx(h); return { h: h.swell_wave_height[k], p: h.swell_wave_period[k], d: h.swell_wave_direction[k], h2: (h.secondary_swell_wave_height || [])[k], p2: (h.secondary_swell_wave_period || [])[k], d2: (h.secondary_swell_wave_direction || [])[k], ww: (h.wind_wave_height || [])[k], wd: (h.wind_wave_direction || [])[k] }; }
  const s = D.sea && D.sea[i] && D.sea[i].current; return s ? { h: s.swell_wave_height, p: s.swell_wave_period, d: s.swell_wave_direction } : null;
}
function swellFrame(t) {
  const cv = $('swellCv'); if (!cv) return; fitCanvas(cv);
  const W = cv.width, H = cv.height, c = cv.getContext('2d'), s = swellNow(HSEA) || {}, T = (t || 0) / 1000;
  c.clearRect(0, 0, W, H);
  const L = [[s.h, s.p, '#38bdf8', 0.62], [s.h2, s.p2, '#a78bfa', 0.74], [s.ww, 4, '#5eead4', 0.86]];
  L.forEach(([hgt, per, col, base]) => {
    if (num(hgt) == null || !(hgt > 0.02)) return;
    const amp = Math.min(H * 0.2, H * 0.07 * Math.sqrt(hgt) + H * 0.01), lam = W * Math.min(0.9, 0.06 + (per || 6) * (per || 6) * 0.0035), v = lam / Math.max(3, per || 6);
    c.beginPath(); c.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) c.lineTo(x, H * base - Math.sin((x - v * T) / lam * 2 * Math.PI) * amp);
    c.lineTo(W, H); c.closePath();
    const g = c.createLinearGradient(0, H * base - amp, 0, H); g.addColorStop(0, col + 'aa'); g.addColorStop(1, col + '10'); c.fillStyle = g; c.fill();
  });
  if (num(s.d) != null) {   // where the main swell comes from
    const R = Math.min(W, H) * 0.11, x = W - R * 1.5, y = R * 1.5, fs = Math.max(11, R * 0.32);
    c.strokeStyle = 'rgba(191,219,254,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R, 0, 7); c.stroke();
    c.save(); c.translate(x, y); c.rotate(rad(s.d + 180)); c.fillStyle = '#38bdf8'; c.beginPath(); c.moveTo(0, -R * 0.85); c.lineTo(R * 0.3, -R * 0.2); c.lineTo(-R * 0.3, -R * 0.2); c.closePath(); c.fill(); c.fillRect(-R * 0.08, -R * 0.25, R * 0.16, R * 0.95); c.restore();
    c.fillStyle = '#e2e8f0'; c.font = `700 ${fs}px ${getComputedStyle(document.body).fontFamily}`; c.textAlign = 'center'; c.fillText('N', x, y - R - fs * 0.4); c.textAlign = 'start';
  }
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
  list.filter(x => x && x.enabled !== false).sort((a, b) => (a.sort || 0) - (b.sort || 0)).forEach(x => {
    const el = all.find(s => s.dataset.scene === x.id); if (!el || out.includes(el)) return;
    if (x.title) el.dataset.title = x.title; if (x.sub) el.dataset.sub = x.sub;
    if (x.seconds) DUR[x.id] = x.seconds * 1000; if (x.tag) TAGS[x.id] = x.tag;
    stage.appendChild(el); out.push(el);
  });
  all.forEach(el => { if (!out.includes(el)) el.remove(); });
  return out.length ? out : all;
})();
const RENDER = { now: renderNow, tour: () => {}, atolls: renderAtolls, metar: renderMetar, sat: () => {}, sea: renderSea, h24: render24, week: renderWeek, trop: renderTrop,
  wind: renderWind, swell: renderSwell, tide: renderTide, nakaiy: renderNakaiy };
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
  playSat(k === 'sat'); playTour(k === 'tour'); playViz(k);
  $('lwTag').textContent = TAGS[k] || 'LIVE'; $('lwT').textContent = s.dataset.title;
  $('lwNext').textContent = pin ? 'held on this scene' : SCENES[(si + 1) % SCENES.length].dataset.title;
  lwSub(); lwUpd();
  const lw = $('lower'); lw.classList.remove('in'); void lw.offsetWidth; lw.classList.add('in');
  document.body.dataset.scene = k;
  sDur = k === 'tour' ? tourDur() : DUR[k] || DEF; sLeft = sDur;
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
  if (document.body.dataset.scene === 'tour') return setTimeout(bgLoop, 600);   // hidden behind the map: no work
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
function welcome() {   // the welcome card's words: tv.welcome_*, tv.unofficial_note and the emergency numbers
  if (TV.welcome_title) $('tiTitle').innerHTML = esc(TV.welcome_title).replace(/\bMV\b/, '<b>MV</b>');
  if (TV.welcome_text) $('tiText').textContent = TV.welcome_text;
  const em = emergencyLine(); $('tiNote').textContent = [TV.unofficial_note, em].filter(Boolean).join(' ');
}
greet(); welcome();
function tune(music) {
  $('tuneIn').classList.add('gone'); setTimeout(() => $('tuneIn').classList.add('hide'), 600);
  if (music) { try { Mus.start(); } catch (e) { console.warn('[LIVE] music', e); } }
  muteIcon(); keepAwake(); if (si < 0) show(pin ? Math.max(0, SCENES.findIndex(s => s.dataset.scene === pin)) : 0);
}
$('tiGo').onclick = () => tune(true);
$('tiQuiet').onclick = () => tune(false);
$('cNext').onclick = () => show(si + 1);
$('cPrev').onclick = () => show(si - 1);
$('cPause').onclick = () => setPaused(!paused);
const goTrop = () => show(SCENES.findIndex(x => x.dataset.scene === 'trop'));
$('cTrop').onclick = goTrop;
$('cMute').onclick = () => { Mus.on ? Mus.stop() : Mus.start(); muteIcon(); };
$('cFull').onclick = () => { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else (d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen || (() => {})).call(d.documentElement); };
addEventListener('keydown', e => {
  if (!$('tuneIn').classList.contains('hide') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return tune(true); }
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
function tiReady() { const el = $('tiLoad'); if (!el || !D.wx) return; el.classList.add('ok'); el.lastElementChild.textContent = `Latest weather ready · ${D.updated ? 'updated ' + hhmm(D.updated) + ' ' + TZL : 'live'}`; }
if (Q.has('autoplay') || pin) tune(false);   // ?autoplay for screens with no one to tap (music still needs a tap)
})();
