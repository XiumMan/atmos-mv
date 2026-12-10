#!/usr/bin/env node
/* ATMOS // MV — build the static site into _site/ and refresh its data/ folder.
   Runs in the GitHub Action every 30 minutes (and on every push). No API keys.

   data/bulletins.json  IMD national bulletins + RSMC advisories for the storm, PDFs parsed here (no CORS proxies needed)
   data/gdacs.json      GDACS active cyclones and their geometry
   data/grid.json       Open-Meteo forecast grids (refreshed every ~6 h, requests paced under the free limits)

   Usage: node scripts/build.cjs            build + data
          node scripts/build.cjs --no-data  build only (fast, for local preview)                        */
'use strict';
const fs = require('fs'), path = require('path');
const IMD = require('../js/imd-parse.js');

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, '_site'), DATA = path.join(OUT, 'data');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/?$/, '/');           // e.g. https://user.github.io/atmos-mv/
const NO_DATA = process.argv.includes('--no-data');
const STORM_SINCE = Date.UTC(2026, 11, 5);
const PARSER_VERSION = 3;                    // bump when js/imd-parse.js changes: every bulletin is read again    // archive entries older than this belong to earlier storms
const UA = 'ATMOS-MV/7 (public, non-commercial cyclone dashboard; GitHub Actions)';
const STATIC = ['index.html', 'css', 'js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'og.png', 'sw.js', 'robots.txt', 'sitemap.xml'];
const log = (...a) => console.log('[build]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- static files ---------- */
function copy(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) { fs.mkdirSync(dst, { recursive: true }); fs.readdirSync(src).forEach(f => copy(path.join(src, f), path.join(dst, f))); return; }
  if (/\.(html|xml|txt|js|webmanifest)$/.test(src)) {
    let t = fs.readFileSync(src, 'utf8');
    t = t.replace(/__SITE_URL__/g, SITE_URL === '/' ? '' : SITE_URL).replace(/__BUILD__/g, Date.now().toString(36));
    fs.writeFileSync(dst, t);
  } else fs.copyFileSync(src, dst);
}
function buildStatic() {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  STATIC.forEach(f => copy(path.join(ROOT, f), path.join(OUT, f)));
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  log('static files copied', SITE_URL || '(no SITE_URL)');
}

/* ---------- network helpers ---------- */
async function get(url, { type = 'json', ms = 60000, tries = 3 } = {}) {
  let err;
  for (let k = 0; k < tries; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': UA, accept: type === 'json' ? 'application/json' : '*/*' } });
      if (!r.ok) { let why = 'HTTP ' + r.status; try { const j = await r.json(); if (j.reason) why += ' ' + j.reason; } catch (_) {} throw new Error(why); }
      return type === 'json' ? await r.json() : type === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
    } catch (e) { err = e; if (/429|limit/i.test(String(e))) break; await sleep(2000 * (k + 1)); }
    finally { clearTimeout(t); }
  }
  throw err;
}
async function previous(name) {   // the copy currently live on the site, so work is not repeated every run
  if (!SITE_URL || SITE_URL === '/') return null;
  try { return await get(SITE_URL + 'data/' + name + '?t=' + Date.now(), { tries: 1, ms: 20000 }); } catch (_) { return null; }
}
const save = (name, obj) => { fs.writeFileSync(path.join(DATA, name), JSON.stringify(obj)); log('wrote data/' + name, (fs.statSync(path.join(DATA, name)).size / 1024).toFixed(0) + ' KB'); };

/* ---------- IMD bulletins ---------- */
let pdfjs = null;
async function pdfText(buf) {
  pdfjs = pdfjs || require('pdfjs-dist/legacy/build/pdf.js');
  const fonts = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + path.sep;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, standardFontDataUrl: fonts, verbosity: 0 }).promise; let t = '';
  for (let i = 1; i <= Math.min(doc.numPages, 8); i++) { const pg = await doc.getPage(i), c = await pg.getTextContent(); t += IMD.joinItems(c.items) + '\n'; }
  return t;
}
async function bulletins() {
  const prev0 = (await previous('bulletins.json')) || {}, prev = prev0.pv === PARSER_VERSION ? prev0 : { nat: prev0.nat, adv: prev0.adv }, have = new Map((prev.bulletins || []).map(b => [b.id, b])), fail = prev.fail || {};
  const arch = async id => IMD.parseArchive(await get(`https://mausam.imd.gov.in/responsive/cyclone_bulletin_archive.php?id=${id}`, { type: 'text' }), id === 2 ? 'nat' : 'adv', STORM_SINCE);
  let nat = prev.nat || [], adv = prev.adv || [];
  try { nat = await arch(2); } catch (e) { log('IMD national archive failed:', e.message); }
  try { adv = await arch(1); } catch (e) { log('IMD advisory archive failed:', e.message); }
  const todo = nat.filter(x => x.n != null && !x.end && !have.has('imd' + x.n) && (fail[x.url] || 0) < 4).sort((a, b) => b.n - a.n).slice(0, 30);
  for (const x of todo) {
    try {
      const text = await pdfText(await get(x.url, { type: 'buf' })), b = IMD.parseBulletinText(text, 'nat', x);
      const flat = text.replace(/\s+/g, ' '), i = Math.max(0, flat.search(/Date\s*\/?\s*Time|gusting/i) - 200);
      if (process.env.ATMOS_DEBUG && (!b || !b.fc)) log(`TEXT No. ${x.n} head:`, flat.slice(0, 900), '\n[build] TEXT table:', flat.slice(i, i + 1200));
      if (!b) throw new Error('layout not recognised');
      have.set(b.id, b); log('parsed', b.label, b.obs.lat + 'N', b.obs.lon + 'E', b.obs.cat, (b.fc || []).length + ' fc');
    } catch (e) { fail[x.url] = (fail[x.url] || 0) + 1; log('bulletin', x.n, 'failed:', e.message); }
  }
  save('bulletins.json', { at: Date.now(), pv: PARSER_VERSION, since: STORM_SINCE, nat, adv, bulletins: [...have.values()].sort((a, b) => a.obs.t - b.obs.t), fail });
}

/* ---------- GDACS ---------- */
async function gdacs() {
  let list; const now = Date.now(), geo = {};
  try { list = await get('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC'); }
  catch (e) { const p = await previous('gdacs.json'); if (p && p.list) { save('gdacs.json', p); log('GDACS failed (' + e.message + '), kept the previous copy'); return; } throw e; }
  const cur = (list.features || []).filter(f => {
    const p = f.properties || {}, c = f.geometry && f.geometry.coordinates; if (!c) return false;
    return (p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 36 * 3600e3) && c[0] > 15 && c[0] < 145 && c[1] > -45 && c[1] < 35;
  });
  for (const f of cur) { const u = f.properties.url && f.properties.url.geometry; if (u) { try { geo[u] = await get(u); } catch (e) { log('gdacs geometry', e.message); } } }
  save('gdacs.json', { at: now, list, geo });
}

/* ---------- Open-Meteo grids (must match js/03-weather.js) ---------- */
const OM = 'https://api.open-meteo.com/v1/forecast', OMM = 'https://marine-api.open-meteo.com/v1/marine';
const DET_G = { lon0: 64, lat0: -15, d: 1.5, nx: 21, ny: 20 }, WIDE_G = { lon0: 40, lat0: -30, d: 3, nx: 24, ny: 19 };
const FVARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'pressure_msl', 'precipitation', 'temperature_2m', 'cloud_cover', 'relative_humidity_2m', 'cape'];
function pts(G) { const la = [], lo = []; for (let y = 0; y < G.ny; y++) for (let x = 0; x < G.nx; x++) { la.push(+(G.lat0 + y * G.d).toFixed(3)); lo.push(+(G.lon0 + x * G.d).toFixed(3)); } return { la, lo }; }
async function grid(base, vars, G, extra) {
  const g = pts(G), ll = `latitude=${g.la.join(',')}&longitude=${g.lo.join(',')}&hourly=${vars.join(',')}&timeformat=unixtime${extra}`;
  let j, acc = 3;
  try { j = await get(`${base}?${ll}&forecast_hours=75&temporal_resolution=hourly_3`, { ms: 120000, tries: 2 }); }
  catch (e) { if (/429|limit/i.test(String(e))) throw e; j = await get(`${base}?${ll}&forecast_days=4`, { ms: 120000, tries: 2 }); acc = 1; }
  const arr = Array.isArray(j) ? j : [j], t0 = arr[0].hourly.time, step = t0.length > 1 && t0[1] - t0[0] < 7200 ? 3 : 1;
  const idx = []; for (let h = 0; h < t0.length; h += step) idx.push(h);
  if (step === 3) acc = 1;
  const v = {}, r1 = x => x == null ? null : Math.round(x * 10) / 10;
  vars.forEach(k => { const A = []; arr.forEach(r => { const x = (r.hourly && r.hourly[k]) || []; idx.forEach(h => A.push(r1(x[h]))); }); v[k] = A; });
  return { at: Date.now(), G, t: idx.map(h => t0[h]), v, acc };
}
async function grids() {
  const prev = await previous('grid.json');
  if (prev && prev.at && Date.now() - prev.at < 5.5 * 3600e3 && prev.grids && prev.grids.fd && prev.grids.fw) { save('grid.json', prev); log('grid still fresh, kept'); return; }
  const out = { at: Date.now(), grids: {} }, jobs = [['fd', OM, FVARS, DET_G, '&wind_speed_unit=kn'], ['fw', OM, FVARS, WIDE_G, '&wind_speed_unit=kn'], ['wd', OMM, ['wave_height'], DET_G, '']];
  for (let i = 0; i < jobs.length; i++) {
    const [k, base, vars, G, extra] = jobs[i];
    if (i) await sleep(process.env.ATMOS_FAST ? 10 : 65000);   // stay under 600 location-calls per minute
    try { out.grids[k] = await grid(base, vars, G, extra); log('grid', k, out.grids[k].t.length, 'steps'); }
    catch (e) { log('grid', k, 'failed:', e.message); if (prev && prev.grids && prev.grids[k]) out.grids[k] = prev.grids[k]; if (/429|limit/i.test(String(e))) break; }
  }
  if (Object.keys(out.grids).length) save('grid.json', out);
}

/* ---------- run ---------- */
(async () => {
  buildStatic();
  if (NO_DATA) return;
  for (const [name, fn] of [['bulletins', bulletins], ['gdacs', gdacs], ['grids', grids]]) {
    try { await fn(); } catch (e) { log(name, 'failed (site still deploys; the app falls back to live requests):', e.message); }
  }
})();
