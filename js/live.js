/* ATMOS // MV LIVE — the Maldives weather channel.
   A full-screen, auto-cycling broadcast of live data:
     data/latest.json (built every 15 minutes by the GitHub Action, or by the Supabase function: Open-Meteo forecast
     and Marine, airport METARs from aviationweather.gov, GDACS and JTWC tropical systems, the latest IMD bulletin),
     with direct Open-Meteo requests as the fallback; NASA GIBS Himawari-9 infrared, Esri imagery and Esri dark grey maps;
     and the site's news feed.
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
const mvt = ms => new Date(ms + 5 * 3600e3);                       // read with getUTC*: Maldives time is UTC+5, no DST
const hhmm = ms => { const d = mvt(ms); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); };
function hav(a, b, c, d) { const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2; return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); }
function brg(a, b, c, d) { const y = Math.sin(rad(d - b)) * Math.cos(rad(c)), x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b)); return (deg(Math.atan2(y, x)) + 360) % 360; }
const Q = new URLSearchParams(location.search);
const MOCK = Q.get('mock');            // tests only: ?mock=1 reads fixtures from the same paths (routes are faked by the test)

/* ---------------- places ---------------- */
const MALE = { lat: 4.1755, lon: 73.5093 };
const { ST, SEA, TOUR: STOPS, HUBS, AIRPORTS, wxURL, seaURL, tourURL, hubURL } = window.ATMOS_LIVE_SRC;   // js/live-src.js, shared with the GitHub Action
const MI = 3;   // Malé

/* ---------------- data ---------------- */
const D = { wx: null, sea: null, tour: null, hubs: null, metar: null, cyc: [], jtwc: null, imd: null, news: [], at: {}, err: {}, updated: 0 };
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
const FRESH = 60 * 60e3;   // a prepared copy older than this is passed over for a direct request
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
async function loadMetar() {   // airport observations: only in the prepared file (aviationweather.gov allows no browser requests)
  const sv = await siteLive();
  D.metar = sv && sv.metar && Date.now() - (sv.metarAt || 0) < 6 * 3600e3 ? sv.metar : null;
}
const near = (lat, lon) => ({ km: hav(MALE.lat, MALE.lon, lat, lon), dir: compass(brg(MALE.lat, MALE.lon, lat, lon)) });
function imdOk(x) {   // same rule as the dashboard: fresh (under 12 h), not marked ended, and in our part of the ocean
  return x && x.obs && Date.now() - x.obs.t < 12 * 3600e3 && !x.end && hav(MALE.lat, MALE.lon, x.obs.lat, x.obs.lon) <= 2500 ? x : null;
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
  else { try { list = await getJSON('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC', 15000); } catch (_) {} }
  const now = Date.now();
  if (list) {
    D.cyc = (list.features || []).map(f => {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates, sd = p.severitydata || {};
      if (!c || !(p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 12 * 3600e3)) return null;
      const lon = +c[0], lat = +c[1]; if (!(lon > 25 && lon < 140 && lat > -45 && lat < 35)) return null;   // Indian Ocean and neighbours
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
  $('nowF').innerHTML = `Feels like ${r0(c.apparent_temperature)}°C · model time ${hhmm((c.time || Date.now() / 1000) * 1000)} MVT`;
  const vm = metarOf('VRMM'), qnh = vm && num(vm.qnh) != null;
  const d = w.daily || {}, tile = (l, v, s = '') => `<div class="nk"><div class="nl">${l}</div><div class="nv">${v}</div><div class="ns">${s}</div></div>`;
  $('nowGrid').innerHTML = [
    tile('Wind', `${r0(c.wind_speed_10m)} kt`, `from ${compass(c.wind_direction_10m)} · ${beaufort(c.wind_speed_10m)}`),
    tile('Gusts', `${r0(c.wind_gusts_10m)} kt`, 'peak today ' + r0((d.wind_gusts_10m_max || [])[0]) + ' kt'),
    tile('Humidity', `${r0(c.relative_humidity_2m)}%`, `cloud ${r0(c.cloud_cover)}%`),
    qnh ? tile('Pressure', `${vm.qnh} hPa`, `QNH at Velana, ${hhmm(vm.t)} MVT`) : tile('Pressure', `${r0(c.pressure_msl)} hPa`, 'sea level'),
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
const metarOf = id => { const m = D.metar && D.metar.find(x => x.icao === id); return m && m.t && Date.now() - m.t < 3 * 3600e3 ? m : null; };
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
    return `<div class="mt${m.wgst >= 25 || /TS|\+/.test(m.wx) ? ' warn' : ''}" style="--i:${i}"><div class="mt-h"><b>${esc(a.name)}</b><span class="mono">${a.icao} · ${hhmm(m.t)} MVT</span></div>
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
  D.cyc.forEach(c => { if (c.km < 1000) red.push(`Tropical cyclone ${c.name} ${Math.round(c.km)} km ${c.dir} of Malé`); else if (c.km < 2500) amb.push(`Tropical system ${c.name} ${Math.round(c.km).toLocaleString()} km ${c.dir}`); });
  if (D.imd) { const k = hav(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon), cs = /^(CS|SCS|VSCS|ESCS|SUCS)$/i.test(D.imd.obs.cat || ''); (cs && k < 1500 ? red : amb).push(`IMD: ${imdCat(D.imd.obs.cat).toLowerCase()} ${Math.round(k).toLocaleString()} km away`); }
  (D.wx || []).forEach((w, i) => { const g = ((w.daily || {}).wind_gusts_10m_max || [])[0], r = ((w.daily || {}).precipitation_sum || [])[0];
    if (g >= 48) red.push(`Gusts to ${Math.round(g)} kt at ${ST[i].name}`); else if (g >= 34) amb.push(`Strong gusts at ${ST[i].name}`);
    if (r >= 50) amb.push(`Heavy rain at ${ST[i].name}`); });
  (D.sea || []).forEach((s, i) => { const m = Math.max(...((s.daily && s.daily.wave_height_max) || []).filter(num)); if (m >= 4) red.push(`Very rough seas ${SEA[i].name.split(' · ')[0].toLowerCase()}`); else if (m >= 2.5) amb.push(`Rough seas ${SEA[i].name.split(' · ')[0].toLowerCase()}`); });
  (D.metar || []).forEach(m => { if (!m.t || Date.now() - m.t > 3 * 3600e3) return; if (m.wgst >= 41) red.push(`Gusts of ${m.wgst} kt observed at ${m.name}`); else if (/TS|SQ/.test(m.wx)) amb.push(`Thunderstorm at ${m.name}`); });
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
  const near = D.cyc.filter(c => c.km < 4000), imd = D.imd, J = D.jtwc;
  const row = (cls, title, txt) => `<div class="tl ${cls}"><b>${title}</b><span>${txt}</span></div>`;
  const inB = name => D.cyc.filter(c => c.basin === name);
  const bas = ['Arabian Sea', 'Bay of Bengal', 'South Indian Ocean'].map(n => {
    const L = inB(n);
    if (!L.length) return row('green', n, (n === 'South Indian Ocean' ? 'No active system' : 'No active cyclone') + ' listed by GDACS');
    return L.slice(0, 2).map(c => row(String(c.alert).toLowerCase() || 'orange', `${n}: ${esc(c.name)}`, `${Math.round(c.km).toLocaleString()} km ${c.dir} of Malé${c.wind != null ? ' · ' + Math.round(c.wind) + ' ' + esc(c.unit) : ''}${c.alert ? ' · GDACS ' + esc(c.alert) : ''}`)).join('');
  }).join('');
  const imdRow = imd ? row('red', `IMD (RSMC New Delhi): ${esc(imdCat(imd.obs.cat))}`, `${r1(imd.obs.lat)}°N ${r1(imd.obs.lon)}°E · ${Math.round(hav(MALE.lat, MALE.lon, imd.obs.lat, imd.obs.lon)).toLocaleString()} km ${compass(brg(MALE.lat, MALE.lon, imd.obs.lat, imd.obs.lon))} of Malé · bulletin ${hhmm(imd.obs.t)} MVT`) : '';
  const jt = J && J.ok ? (J.items.length ? J.items.slice(0, 3).map(x => row(x.kind === 'tcfa' || /S$/.test(x.id || '') ? 'orange' : 'red', (x.kind === 'tcfa' ? 'JTWC formation alert' : 'JTWC warning') + (jtBasin(x) ? ' · ' + jtBasin(x) : ''), esc(x.text))).join('') : row('green', 'JTWC', 'No Indian Ocean warnings or formation alerts' + (J.stale ? ' (earlier check)' : ''))) : '';
  const head = !near.length && !imd ? '<div class="tc-ok">ALL CLEAR NEAR THE MALDIVES</div>' : '<div class="tc-ok warn">ACTIVE SYSTEM IN THE REGION</div>';
  $('tropSide').innerHTML = head + '<div class="trop-list">' + imdRow + bas + jt + '</div><p class="mut trop-src">Sources: GDACS, JTWC and IMD / RSMC New Delhi, the official centre for the North Indian Ocean. Depressions can form before they are listed. Follow the Maldives Meteorological Service and NDMA for alerts.</p>';
  buildTropMap();
}
/* Tropical Watch map: Esri dark grey basemap, latest Himawari-9 infrared, systems and the Maldives */
const TROP = { z: 4, box: [46, -24, 108, 26], built: 0, busy: false };
async function buildTropMap() {
  if (TROP.busy || Date.now() - TROP.built < 10 * 60e3 && TROP.sig === tropSig()) return; TROP.busy = true;
  try {
    const cv = $('tropCv'), z = TROP.z, [w0, s0, e0, n0] = TROP.box, x0 = wx(w0, z), y0 = wy(n0, z), sc = cv.width / (wx(e0, z) - x0);
    cv.height = Math.round((wy(s0, z) - y0) * sc);
    const c = cv.getContext('2d'); c.fillStyle = '#0b0f17'; c.fillRect(0, 0, cv.width, cv.height);
    await drawTiles(c, CARTO, z, x0, y0, sc);
    const t = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3;
    const ir = document.createElement('canvas'); ir.width = cv.width; ir.height = cv.height; const ic = ir.getContext('2d');
    await drawTiles(ic, `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/${new Date(t).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, z, x0, y0, sc);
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
const CARTO = 'https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';   // Esri World Dark Gray Base: © Esri, HERE, Garmin, © OpenStreetMap contributors
const SAT = { z: 5, box: [66.5, -3.5, 80.5, 9.5], frames: [], idx: 0, timer: 0, built: 0, busy: false };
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
    for (let i = 0; i < 13; i++) {
      const t = end - (12 - i) * 30 * 60e3, f = document.createElement('canvas'); f.width = cv.width; f.height = cv.height;
      const fc = f.getContext('2d'); fc.drawImage(base, 0, 0); fc.globalCompositeOperation = 'screen';
      const ok = await drawTiles(fc, `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/${new Date(t).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`, z, x0, y0, sc);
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
  $('satTime').textContent = f.t ? `${DAYS[mvt(f.t).getUTCDay()]} ${hhmm(f.t)} MVT · frame ${SAT.idx + 1}/${SAT.frames.length}` : 'Satellite images unavailable right now';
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
const T_HOLD = 4600, T_INTRO = 2600, ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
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
  const a = W0(72.6, 7.3), b = W0(73.8, -1.0), F = focus(w, h, false), z = Math.log2(Math.min(F.w / (b.x - a.x), F.h / (b.y - a.y)) * 0.9);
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
    $('tourGo').textContent = 'The Maldives, north to south'; return;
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
  $('tourCard').classList.remove('in'); $('tourN').textContent = `${STOPS.length} islands`; $('tourGo').textContent = 'The Maldives, north to south';
  preload(STOPS[0]);
  TOUR.raf = requestAnimationFrame(tourFrame);
}
const holdMs = () => PHONE() ? 10000 : 8000;   // time at each island: longer on phones, where the card takes longer to read
const tourDur = () => T_INTRO + STOPS.length * (holdMs() + 4000) + 6000;

/* ---------------- ticker ---------------- */
function tickerItems() {
  const it = [];
  const c = cur(MI); if (c) it.push(['now', `Malé now ${r0(c.temperature_2m)}°C, ${wmo(c.weather_code)[0].toLowerCase()}, wind ${compass(c.wind_direction_10m)} ${r0(c.wind_speed_10m)} kt`]);
  if (D.wx) D.wx.forEach((w, i) => {
    const d = w.daily || {}, g = (d.wind_gusts_10m_max || [])[0], r = (d.precipitation_sum || [])[0];
    if (g >= 34) it.push(['alert', `Strong gusts up to ${r0(g)} kt possible today at ${ST[i].name} (${ST[i].atoll})`]);
    if (r >= 40) it.push(['alert', `Heavy rain possible today at ${ST[i].name}: about ${r0(r)} mm`]);
  });
  if (D.sea) D.sea.forEach((s, i) => { const m = Math.max(...((s.daily && s.daily.wave_height_max) || []).filter(num)); if (m >= 2.5) it.push(['alert', `Rough seas: waves up to ${r1(m)} m ${SEA[i].name.split(' · ')[1] || ''} (${SEA[i].name.split(' · ')[0].toLowerCase()})`]); });
  const vm = metarOf('VRMM'); if (vm) it.push(['now', `Velana airport ${hhmm(vm.t)} MVT: wind ${vm.wspd === 0 ? 'calm' : (vm.wdir === 'VRB' ? 'variable' : compass(vm.wdir)) + ' ' + r0(vm.wspd) + ' kt'}${vm.wgst ? ', gusts ' + vm.wgst : ''}, QNH ${vm.qnh} hPa${vm.wx ? ', ' + wxWords(vm.wx) : ''}`]);
  if (D.jtwc && D.jtwc.ok) D.jtwc.items.slice(0, 2).forEach(x => { const b = jtBasin(x); it.push([/S$/.test(x.id || '') ? 'note' : 'alert', `JTWC${b ? ', ' + b : ''}: ` + x.text]); });
  if (D.imd) it.push(['alert', `IMD: ${imdCat(D.imd.obs.cat).toLowerCase().replace(/^./, c => c.toUpperCase())} at ${r1(D.imd.obs.lat)}°N ${r1(D.imd.obs.lon)}°E, ${Math.round(hav(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon)).toLocaleString()} km ${compass(brg(MALE.lat, MALE.lon, D.imd.obs.lat, D.imd.obs.lon))} of Malé (bulletin ${hhmm(D.imd.obs.t)} MVT)`]);
  D.cyc.filter(x => x.km < 2500).forEach(x => it.push(['alert', `Tropical cyclone ${x.name}: ${Math.round(x.km).toLocaleString()} km ${x.dir} of Malé`]));
  if (!D.imd && !D.cyc.some(x => x.km < 2500)) it.push(['ok', 'Tropical watch: no active cyclone near the Maldives']);
  const d = D.wx && D.wx[MI] && D.wx[MI].daily; if (d && d.time) it.push(['now', `Malé today: high ${r0(d.temperature_2m_max[0])}°, low ${r0(d.temperature_2m_min[0])}°, rain chance ${r0(d.precipitation_probability_max[0])}%. Sunset ${hhmm(d.sunset[0] * 1000)}`]);
  D.news.forEach(n => it.push(['news', n.title, n.src]));
  it.push(['note', 'Unofficial channel. For warnings follow the Maldives Meteorological Service and NDMA. Emergency 911 · police 119 · fire 118 · ambulance 100 · coast guard 191']);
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
const SCENES = [...document.querySelectorAll('.scene')];
const DUR = { sat: 18000, trop: 16000, metar: 14000 }, DEF = 12000;
const RENDER = { now: renderNow, tour: () => {}, atolls: renderAtolls, metar: renderMetar, sat: () => {}, sea: renderSea, h24: render24, week: renderWeek, trop: renderTrop };
const TAGS = { now: 'NOW', tour: 'ISLANDS', atolls: 'ATOLLS', metar: 'AIRPORTS', sat: 'SATELLITE', sea: 'MARINE', h24: '24 HRS', week: '7 DAYS', trop: 'TROPICS' };
let si = -1, sTimer = 0, sDur = 0, sLeft = 0, sAt = 0, paused = false;
const pin = Q.get('scene');
function lwSub() { const s = SCENES[si]; if (!s) return; const k = s.dataset.scene; $('lwS').textContent = k === 'trop' ? (D.imd || D.cyc.some(c => c.km < 4000) ? 'Active system in the region' : 'No active system near the Maldives') : s.dataset.sub; }
function lwUpd() {   // UPDATED HH:MM MVT: when the newest weather data was made
  const t = D.updated || D.at.wx; if (!t) return;
  const old = Date.now() - t > 75 * 60e3; $('lwUpd').textContent = `UPDATED ${hhmm(t)} MVT`; $('lwUpd').classList.toggle('old', old);
}
function show(i) {
  si = (i + SCENES.length) % SCENES.length; const s = SCENES[si], k = s.dataset.scene;
  SCENES.forEach((x, j) => x.classList.toggle('on', j === si));
  try { RENDER[k](); } catch (e) { console.warn('[LIVE] render', k, e); }
  playSat(k === 'sat'); playTour(k === 'tour');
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
function clock() { const d = mvt(Date.now()); $('clkT').textContent = `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; $('clkD').textContent = `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]} · MVT`; }
let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (_) {} }
const songOk = () => !LiveSong.failed;
const Mus = {
  want: false,
  get on() { return songOk() ? LiveSong.on : LiveMusic.on; },
  start() { this.want = true; if (songOk()) LiveSong.play(); else LiveMusic.start(); },
  stop() { this.want = false; LiveSong.setOn(false); LiveMusic.setOn(false); }
};
let songAt = 0;
addEventListener('livesong', e => { if (e.detail === 'playing') { songAt = Date.now(); setTimeout(muteIcon, 7100); } });
function muteIcon() {
  $('cMuteW').style.opacity = Mus.on ? 1 : 0; $('cMute').classList.toggle('off', !Mus.on);
  const dbg = Q.has('debug'), song = songOk(), st = song ? LiveSong.state : LiveMusic.state, el = $('musicSt');
  let txt = '';
  if (song) txt = !Mus.want ? '' : st === 'blocked' ? 'Tap the speaker to start the song' : dbg ? 'Song: ' + st : (st === 'playing' && Date.now() - songAt < 7000) ? '♪ Envaguvee · Zero Degree Atoll' : '';
  else txt = st === 'rendering' ? 'Tuning the music…' : /^error/.test(st) ? (dbg ? 'Music: ' + st : 'Music could not start. Tap the speaker to try again.') : dbg ? 'Music: ' + st + (LiveSong.state !== 'error: off' ? ' · song ' + LiveSong.state : '') : '';
  el.textContent = txt; el.classList.toggle('hide', !txt);
}
addEventListener('livemusic', muteIcon);
addEventListener('livesong', () => {
  if (LiveSong.failed && Mus.want && !LiveMusic.on) { console.warn('[LIVE] song unavailable, using the built-in tune:', LiveSong.state); try { LiveMusic.start(); } catch (_) {} }
  muteIcon();
});
function greet() { const h = mvt(Date.now()).getUTCHours(); $('tiHi').textContent = h < 5 ? 'Good night from the Maldives' : h < 12 ? 'Good morning from the Maldives' : h < 18 ? 'Good afternoon from the Maldives' : 'Good evening from the Maldives'; }
greet();
if (!songOk() || new URLSearchParams(location.search).get('song') === 'off') $('tiSong').classList.add('hide');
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
  if (due('trop', 15 * 60e3)) { last.trop = Date.now(); jobs.push(loadTropics().catch(e => console.warn('[LIVE] tropics', e))); }
  if (due('tour', 15 * 60e3)) { last.tour = Date.now(); jobs.push(loadTour()); }
  if (due('hubs', 10 * 60e3)) { last.hubs = Date.now(); jobs.push(loadHubs(), loadMetar()); }
  if (due('news', 15 * 60e3)) { last.news = Date.now(); jobs.push(loadNews().catch(() => {})); }
  await Promise.all(jobs);
  sky(); applyAlert(); renderHubs(); renderTicker(); lwUpd(); tiReady();
  if (!TROP.built) buildTropMap().catch(() => {});
  if (si >= 0) { const k = SCENES[si].dataset.scene; if (k !== 'sat') try { RENDER[k](); } catch (_) {} lwSub(); }
  document.body.classList.toggle('stale', !!D.err.wx && !D.wx);
}
clock(); setInterval(clock, 1000);
bgLoop();
refresh(true).then(() => { if (si >= 0) return; renderNow(); });
setInterval(refresh, 60e3);
buildSat();   // the satellite loop and the maps load while the welcome screen is up
function tiReady() { const el = $('tiLoad'); if (!el || !D.wx) return; el.classList.add('ok'); el.lastElementChild.textContent = `Latest weather ready · ${D.updated ? 'updated ' + hhmm(D.updated) + ' MVT' : 'live'}`; }
if (Q.has('autoplay') || pin) tune(false);   // ?autoplay for screens with no one to tap (music still needs a tap)
})();
