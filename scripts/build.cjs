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
const LIVE = require('../js/live-src.js');
const LATEST = require('../js/latest-src.js');   // data/latest.json, shared with the Supabase function

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, '_site'), DATA = path.join(OUT, 'data');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/?$/, '/');           // e.g. https://user.github.io/atmos-mv/
const NO_DATA = process.argv.includes('--no-data');
const DATA_ONLY = process.argv.includes('--data-only');   // after `vite build`: only refresh _site/data
// Optional: also copy every data file to a Supabase Storage bucket (set these as GitHub Action secrets)
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '', SB_BUCKET = process.env.SUPABASE_BUCKET || 'atmos';
const STORM_SINCE = Date.UTC(2026, 11, 5);
const PARSER_VERSION = 3;                    // bump when js/imd-parse.js changes: every bulletin is read again    // archive entries older than this belong to earlier storms
const UA = 'ATMOS-MV/7 (public, non-commercial cyclone dashboard; GitHub Actions)';
const STATIC = ['index.html', 'live.html', 'css', 'js', 'fonts', 'audio', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'og.png', 'sw.js', 'robots.txt', 'sitemap.xml'];
const log = (...a) => console.log('[build]', ...a);
const BUILD_ID = process.env.ATMOS_BUILD || Date.now().toString(36);   // shared with `vite build` in the Action
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- static files ---------- */
function copy(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) { fs.mkdirSync(dst, { recursive: true }); fs.readdirSync(src).forEach(f => copy(path.join(src, f), path.join(dst, f))); return; }
  if (/\.(html|xml|txt|js|webmanifest)$/.test(src)) {
    let t = fs.readFileSync(src, 'utf8');
    t = t.replace(/__SITE_URL__/g, SITE_URL === '/' ? '' : SITE_URL).replace(/__BUILD__/g, BUILD_ID);
    fs.writeFileSync(dst, t);
  } else fs.copyFileSync(src, dst);
}
function buildStatic() {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  STATIC.forEach(f => { if (fs.existsSync(path.join(ROOT, f))) copy(path.join(ROOT, f), path.join(OUT, f)); });
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  log('static files copied', SITE_URL || '(no SITE_URL)');
}

/* ---------- network helpers ---------- */
async function get(url, { type = 'json', ms = 60000, tries = 3, ua = UA } = {}) {
  let err;
  for (let k = 0; k < tries; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': ua, accept: type === 'json' ? 'application/json' : '*/*' } });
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
const uploads = [];
const save = (name, obj) => {
  const body = JSON.stringify(obj); fs.writeFileSync(path.join(DATA, name), body); log('wrote data/' + name, (Buffer.byteLength(body) / 1024).toFixed(0) + ' KB');
  if (SB_URL && SB_KEY) uploads.push(fetch(`${SB_URL}/storage/v1/object/${SB_BUCKET}/${name}`, { method: 'POST', headers: { authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY, 'content-type': 'application/json', 'cache-control': 'max-age=60', 'x-upsert': 'true' }, body })
    .then(async r => log('supabase', name, r.ok ? 'uploaded' : 'upload failed: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160)), e => log('supabase', name, 'upload failed:', e.message)));
};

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

/* ---------- news & social feeds (server side: no CORS limits) ---------- */
// Maldivian outlets: every candidate feed address is tried; the first that answers with items is used.
const OUTLETS = [
  ['psm', 'PSM News', 'dv', ['https://psmnews.mv/feed', 'https://psmnews.mv/rss'], 'official'],
  ['psm-en', 'PSM News English', 'en', ['https://psmnews.mv/en/feed', 'https://psmnews.mv/en/rss'], 'official'],
  ['presidency', "President's Office (re-posts official X updates)", 'mix', ['https://blogs.presidency.gov.mv/feed', 'https://presidency.gov.mv/feed'], 'official'],
  ['sun', 'Sun Online', 'dv', ['https://sun.mv/feed', 'https://sun.mv/rss']],
  ['sun-en', 'Sun Online English', 'en', ['https://english.sun.mv/feed', 'https://english.sun.mv/rss']],
  ['mihaaru', 'Mihaaru', 'dv', ['https://mihaaru.com/rss', 'https://mihaaru.com/feed', 'https://mihaaru.com/rss.xml', 'https://mihaaru.com/feed.xml']],
  ['edition', 'The Edition', 'en', ['https://edition.mv/feed', 'https://edition.mv/rss', 'https://edition.mv/rss.xml', 'https://edition.mv/feed.xml']],
  ['avas', 'Avas', 'dv', ['https://avas.mv/feed', 'https://avas.mv/rss']],
  ['avas-en', 'Avas English', 'en', ['https://avas.mv/en/feed', 'https://avas.mv/en/rss']],
  ['atolltimes', 'Atoll Times', 'en', ['https://atolltimes.mv/feed', 'https://atolltimes.mv/rss']],
  ['corporate', 'Corporate Maldives', 'en', ['https://corporatemaldives.com/feed/']],
  ['mvplus', 'MV+', 'en', ['https://www.plus.mv/feed/', 'https://plus.mv/feed/']],
  ['voice', 'Maldives Voice', 'en', ['https://maldivesvoice.mv/feed', 'https://maldivesvoice.mv/rss']],
  ['independent', 'Maldives Independent', 'en', ['https://maldivesindependent.com/feed', 'https://maldivesindependent.com/rss', 'https://maldivesindependent.com/rss.xml', 'https://maldivesindependent.com/feed.xml']],
  ['today', 'Maldives Today', 'en', ['https://today.mv/feed']],
  ['dhauru', 'Dhauru', 'dv', ['https://dhauru.com/feed']],
  ['adhadhu', 'Adhadhu', 'dv', ['https://adhadhu.com/feed', 'https://adhadhu.com/rss']],
  ['vaguthu', 'Vaguthu', 'dv', ['https://vaguthu.mv/feed']],
  ['raajje', 'Raajje.mv', 'dv', ['https://raajje.mv/feed', 'https://raajje.mv/rss', 'https://raajje.mv/rss.xml']],
  ['dhiyares', 'Dhiyares', 'dv', ['https://dhiyares.com/feed']],
  ['vnews', 'VNews', 'dv', ['https://vnews.mv/feed']],
  ['one', 'One Online', 'dv', ['https://one.mv/feed']],
  ['dhidaily', 'Dhidaily', 'dv', ['https://dhidaily.com/feed']],
  ['thiladhun', 'Thiladhun', 'dv', ['https://thiladhun.com/feed']]
];
const SOCIAL = [
  ['reddit-mv', 'Reddit r/maldives', 'en', ['https://www.reddit.com/r/maldives/new/.rss', 'https://old.reddit.com/r/maldives/new/.rss'], 'reddit'],
  ['reddit-q', 'Reddit search', 'en', ['https://www.reddit.com/search.rss?q=Kaani%20OR%20%22Maldives%20cyclone%22&sort=new', 'https://old.reddit.com/search.rss?q=Kaani%20OR%20%22Maldives%20cyclone%22&sort=new'], 'reddit', true],
  ['x-met', 'X · @MetMaldives', 'mix', ['https://nitter.net/MetMaldives/rss', 'https://nitter.poast.org/MetMaldives/rss'], 'x', true],
  ['x-ndma', 'X · @NDMAmv', 'mix', ['https://nitter.net/NDMAmv/rss', 'https://nitter.poast.org/NDMAmv/rss'], 'x', true]
];
const GNQ = [
  ['gn-world', 'Google News (world)', '(Kaani OR cyclone OR "deep depression") Maldives when:4d'],
  ['gn-mv', 'Google News (Maldivian sites)', '(Kaani OR cyclone OR storm OR "white alert" OR "yellow alert" OR "orange alert" OR "red alert" OR NDMA OR swell OR flood) (site:psmnews.mv OR site:edition.mv OR site:sun.mv OR site:avas.mv OR site:atolltimes.mv OR site:corporatemaldives.com OR site:plus.mv OR site:maldivesvoice.mv OR site:mihaaru.com OR site:presidency.gov.mv OR site:ndma.gov.mv OR site:meteorology.gov.mv) when:4d']
];
const KW_EN = /kaani|cyclon|depression|storm|met office|meteorolog|\bmms\b|weather|rain|wind|swell|flood|alert|evacuat|tidal|surge|ndma|rough sea|thunder|gust/i;
const KW_DV = /ކާނީ|ތޫފާނ|ސައިކްލޯނ|ވާރޭ|މޫސުނ|މޫސުމ|ފެންބޮޑު|ރާޅު|އެލަރޓ|ގުގުރ|ވިލާގަނޑ/;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decodeEnt = x => String(x || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const textOf = x => decodeEnt(decodeEnt(x).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function parseFeed(xml) {
  const out = [], blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  blocks.forEach(b => {
    const tag = n => { const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${n}>`, 'i').exec(b); return m ? m[1] : ''; };
    let link = textOf(tag('link')); if (!link) { const m = /<link[^>]*href=["']([^"']+)["']/i.exec(b); link = m ? decodeEnt(m[1]) : ''; }
    const when = Date.parse(textOf(tag('pubDate') || tag('published') || tag('updated') || tag('dc:date'))) || null;
    const body = tag('description') || tag('summary') || tag('content:encoded') || tag('content');
    const img = (/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["']/i.exec(b) || /<enclosure[^>]*url=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i.exec(b) || /<img[^>]*src=["']([^"']+)["']/i.exec(decodeEnt(body)) || [])[1] || '';
    out.push({ title: textOf(tag('title')), url: link.trim(), t: when, snip: textOf(body).slice(0, 320), img: /^https:\/\//.test(img) ? img : '', src: textOf(tag('source')) || textOf(tag('dc:creator')) });
  });
  return out;
}
async function feeds() {
  const since = Date.now() - 5 * 864e5, items = [], sources = [];
  const tryList = async ([id, name, lang, urls, cat, all]) => {
    let last = 'no address answered';
    for (const u of urls) {
      try {
        const xml = await get(u, { type: 'text', ms: 20000, tries: 1, ua: 'Mozilla/5.0 (compatible; ATMOS-MV feed reader; +https://xiumman.github.io/atmos-mv/)' });
        if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) { last = 'not a feed'; continue; }
        const all0 = parseFeed(xml), rel = all0.filter(i => i.title && (!i.t || i.t > since) && (all || KW_EN.test(i.title + ' ' + i.snip) || KW_DV.test(i.title + ' ' + i.snip)));
        rel.forEach(i => items.push({ ...i, src: name, lang: lang === 'mix' ? (/[\u0780-\u07BF]/.test(i.title) ? 'dv' : 'en') : lang, cat: cat || 'mv', ch: id }));
        sources.push({ id, name, lang, cat: cat || 'mv', ok: true, n: rel.length, total: all0.length, url: u });
        return;
      } catch (e) { last = e.message; }
    }
    sources.push({ id, name, lang, cat: cat || 'mv', ok: false, n: 0, err: String(last).slice(0, 80), url: urls[0] });
  };
  const queue = [...OUTLETS, ...SOCIAL];
  for (let i = 0; i < queue.length; i += 6) await Promise.all(queue.slice(i, i + 6).map(tryList));
  for (const [id, name, q] of GNQ) {
    try {
      const xml = await get('https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-US&gl=US&ceid=US:en', { type: 'text', tries: 2 });
      const L = parseFeed(xml).filter(i => i.title).map(i => { const src = i.src || ''; return { ...i, title: src ? i.title.replace(new RegExp('\\s+-\\s+' + src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '') : i.title, snip: '', src: src || 'Google News', lang: 'en', cat: id === 'gn-mv' ? 'mv' : 'world', ch: id }; });
      L.forEach(i => items.push(i)); sources.push({ id, name, lang: 'en', cat: id === 'gn-mv' ? 'mv' : 'world', ok: true, n: L.length });
    } catch (e) { sources.push({ id, name, lang: 'en', ok: false, n: 0, err: e.message.slice(0, 80) }); }
  }
  // a source that failed this run keeps the items it had last time (marked as an older copy)
  const prev = await previous('feeds.json');
  if (prev && prev.items) sources.filter(x => !x.ok).forEach(x => {
    const old = prev.items.filter(i => i.ch === x.id && (!i.t || i.t > since));
    if (old.length) { old.forEach(i => items.push(i)); x.stale = true; x.n = old.length; x.err = (x.err || '') + ' · showing the previous copy'; }
  });
  const seen = new Set(), uniq = [];
  items.sort((a, b) => (b.t || 0) - (a.t || 0)).forEach(i => { const k = i.title.toLowerCase().replace(/[^a-z0-9\u0780-\u07bf]+/g, ' ').trim().slice(0, 80); if (!seen.has(k)) { seen.add(k); uniq.push(i); } });
  sources.forEach(s => log('feed', s.ok ? 'OK ' : 'NO ', s.id.padEnd(11), s.ok ? `${s.n}/${s.total ?? s.n} relevant` : s.err, s.url || ''));
  save('feeds.json', { at: Date.now(), sources, items: uniq.slice(0, 400) });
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

/* ---------- islands of the Maldives by atoll (OpenStreetMap via Overpass; refreshed weekly) ---------- */
const ISL_V = 4, OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const PLACE = '["place"~"^(city|town|village|hamlet|island|islet)$"]["name"]';
async function overpass(q) {
  let err;
  for (const u of OVERPASS) {
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 75000);
      const r = await fetch(u, { method: 'POST', signal: c.signal, headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { err = e; log('overpass', u.split('/')[2], 'failed:', e.message); }
  }
  throw err;
}
function islandRow(e) {
  const T = e.tags || {}, lat = e.lat ?? (e.center || {}).lat, lon = e.lon ?? (e.center || {}).lon;
  if (lat == null || lon == null || lat < -1.5 || lat > 7.5 || lon < 72 || lon > 74.2) return null;
  const k = /city|town/.test(T.place) ? 'c' : /village|hamlet/.test(T.place) ? 'v' : 'i';   // c / v: inhabited, i: other islands
  return [String(T['name:en'] || T.name).trim(), +lat.toFixed(4), +lon.toFixed(4), k];
}
function tidy(list) {   // one entry per island: an inhabited place wins over its island outline
  const out = [];
  list.filter(Boolean).sort((a, b) => 'cvi'.indexOf(a[3]) - 'cvi'.indexOf(b[3])).forEach(r => {
    if (!out.some(o => o[0].toLowerCase() === r[0].toLowerCase() && Math.abs(o[1] - r[1]) < .03 && Math.abs(o[2] - r[2]) < .03)) out.push(r);
  });
  const inh = r => r[3] !== 'i';   // inhabited islands first, then the rest, each alphabetical
  return out.sort((a, b) => (inh(b) - inh(a)) || a[0].localeCompare(b[0]));
}
const mlat = a => a.i.reduce((s, r) => s + r[1], 0) / a.i.length;   // north to south
// The 20 administrative atolls (by their capitals), so every group gets the name people use, e.g. "Haa Alif".
const ADMIN = [['Haa Alif', 6.887, 73.114, 'Dhidhdhoo'], ['Haa Dhaalu', 6.622, 73.070, 'Kulhudhuffushi'], ['Shaviyani', 6.150, 73.290, 'Funadhoo'], ['Noonu', 5.767, 73.410, 'Manadhoo'], ['Raa', 5.668, 73.030, 'Ungoofaaru'], ['Lhaviyani', 5.443, 73.365, 'Naifaru'], ['Baa', 5.103, 73.070, 'Eydhafushi'],
  ['Kaafu', 4.1755, 73.5093, 'Malé'], ['Alif Alif', 4.263, 72.991, 'Rasdhoo'], ['Alif Dhaal', 3.783, 72.968, 'Mahibadhoo'], ['Vaavu', 3.472, 73.546, 'Felidhoo'], ['Faafu', 3.057, 72.890, 'Nilandhoo'], ['Meemu', 2.917, 73.567, 'Muli'], ['Dhaalu', 2.671, 72.894, 'Kudahuvadhoo'],
  ['Thaa', 2.188, 73.095, 'Veymandoo'], ['Laamu', 1.833, 73.502, 'Fonadhoo'], ['Gaafu Alif', 0.757, 73.435, 'Villingili'], ['Gaafu Dhaalu', 0.530, 72.996, 'Thinadhoo'], ['Gnaviyani', -0.298, 73.424, 'Fuvahmulah'], ['Seenu', -0.693, 73.155, 'Gan (Addu City)']];
const hkm = (a, b, c, d) => { const R = Math.PI / 180, x = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
const nearestAdmin = (lat, lon) => { let k = 0, d = 1e9; ADMIN.forEach((A, i) => { const q = hkm(lat, lon, A[1], A[2]); if (q < d) { d = q; k = i; } }); return [k, d]; };
async function islands() {
  const prev = await previous('islands.json'), C = (prev && prev.cache) || {};
  C.osm = C.osm || {};   // per-atoll results from OpenStreetMap areas, filled in over several runs if Overpass is busy
  const done = C.rels && C.rels.length && C.rels.every(r => C.osm[r.n]);
  if (prev && prev.v === ISL_V && Date.now() - (prev.tried || 0) < (done ? 7 * 864e5 : 3600e3)) { save('islands.json', prev); log('islands still fresh, kept'); return; }
  let fails = 0; const T0 = Date.now();
  try {
    if (!C.rels || !C.rels.length || Date.now() - (C.relsAt || 0) > 30 * 864e5) {
      const j = await overpass(`[out:json][timeout:60];area["ISO3166-1"="MV"][admin_level=2]->.mv;rel(area.mv)[boundary=administrative][admin_level~"^[3-5]$"];out tags;`);
      const R = (j.elements || []).filter(e => e.tags && (e.tags['name:en'] || e.tags.name));
      const lv = [...new Set(R.map(e => +e.tags.admin_level))].sort((a, b) => b - a), best = lv.find(l => R.filter(e => +e.tags.admin_level === l).length >= 15);
      log('islands: admin areas by level', lv.map(l => l + ':' + R.filter(e => +e.tags.admin_level === l).length).join(' '));
      if (best != null) { C.rels = R.filter(e => +e.tags.admin_level === best).map(e => ({ id: e.id, n: String(e.tags['name:en'] || e.tags.name).trim() })); C.relsAt = Date.now(); }
    }
    for (const r of C.rels || []) {
      if (C.osm[r.n] || fails >= 3 || Date.now() - T0 > 5 * 60e3) continue;   // Overpass busy (3 failures) or 5 minutes used: next run
      try { const q = await overpass(`[out:json][timeout:60];rel(${r.id});map_to_area->.a;nwr(area.a)${PLACE};out center tags;`); C.osm[r.n] = tidy((q.elements || []).map(islandRow)); fails = 0; log('islands:', r.n, C.osm[r.n].length); }
      catch (err) { fails++; log('islands:', r.n, 'failed:', err.message); }
      await sleep(3000);
    }
  } catch (e) { log('islands: atoll areas failed:', e.message); }
  if ((!C.all || Date.now() - (C.allAt || 0) > 30 * 864e5) && Date.now() - T0 < 6 * 60e3) {
    try { const j = await overpass(`[out:json][timeout:120];nwr(-1.0,72.4,7.3,74.0)${PLACE};out center tags;`); const I = tidy((j.elements || []).map(islandRow)); if (I.length) { C.all = I; C.allAt = Date.now(); log('islands: all places', I.length); } }
    catch (e) { log('islands: all places failed:', e.message); }
  }
  if (!Object.keys(C.osm).length && !C.all) { if (prev) save('islands.json', prev); throw new Error('nothing from Overpass yet'); }
  // compose: one group per administrative atoll; OpenStreetMap's atoll areas where known, nearest atoll otherwise
  const G = ADMIN.map(A => ({ n: A[0], geo: [], i: [] })), placed = [];
  for (const [n, I] of Object.entries(C.osm)) {
    if (!I.length) continue; const inh = I.filter(r => r[3] !== 'i'), P = inh.length ? inh : I;
    const [k] = nearestAdmin(P.reduce((s, r) => s + r[1], 0) / P.length, P.reduce((s, r) => s + r[2], 0) / P.length);
    if (!/^mal[eé]$/i.test(n)) G[k].geo.push(n.replace(/\s+Atoll$/i, '')); G[k].i.push(...I); placed.push(...I);
  }
  const covered = new Set(G.filter(g => g.i.length).map(g => g.n));
  (C.all || []).forEach(r => {
    const [k, d] = nearestAdmin(r[1], r[2]); if (d > 90 || covered.has(G[k].n)) return;
    if (!placed.some(p => Math.abs(p[1] - r[1]) < .01 && Math.abs(p[2] - r[2]) < .01)) G[k].i.push(r);
  });
  G.forEach((g, k) => { if (!g.i.length) g.i.push([ADMIN[k][3], ADMIN[k][1], ADMIN[k][2], 'c']); });   // not fetched yet: at least the capital
  const atolls = G.map(g => ({ n: g.geo.length ? `${g.n} (${g.geo.join(', ')})` : g.n, i: tidy(g.i) }));
  save('islands.json', { v: ISL_V, at: Date.now(), tried: Date.now(), src: 'OpenStreetMap contributors (ODbL)', complete: !!(C.rels && C.rels.every(r => C.osm[r.n])), atolls, cache: C });
  log('islands:', atolls.length, 'atolls,', atolls.reduce((s, a) => s + a.i.length, 0), 'islands; from atoll areas:', Object.keys(C.osm).length, 'of', (C.rels || []).length);
}

/* ---------- ATMOS MV LIVE: data/latest.json (js/latest-src.js), with live.json kept for older pages ---------- */
const readData = name => { try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch (_) { return null; } };
async function latest() {
  const prev = (await previous('latest.json')) || (await previous('live.json')), gd = readData('gdacs.json');
  const out = await LATEST.build({ get: (u, o = {}) => get(u, { ms: 30000, ...o }), prev, by: 'github', gdacs: gd && gd.list, bulletins: readData('bulletins.json'), log: m => log('latest:', m) });
  save('latest.json', out);
  const { at, wx, wxAt, sea, seaAt, tour, tourAt } = out;
  save('live.json', { at, wx, wxAt, sea, seaAt, tour, tourAt });
  log('latest.json: METAR', (out.metar || []).filter(m => m.t).map(m => m.icao).join(' ') || 'none', '· systems', out.trop.systems.length, '· JTWC', out.trop.jtwc && out.trop.jtwc.ok ? out.trop.jtwc.items.length + ' lines' : 'unavailable');
}

/* ---------- run ---------- */
(async () => {
  if (DATA_ONLY) fs.mkdirSync(DATA, { recursive: true }); else buildStatic();
  if (NO_DATA) return;
  if (!DATA_ONLY) fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({ build: BUILD_ID, at: Date.now() }));
  for (const [name, fn] of [['bulletins', bulletins], ['gdacs', gdacs], ['latest', latest], ['feeds', feeds], ['grids', grids], ['islands', islands]]) {
    try { await fn(); } catch (e) { log(name, 'failed (site still deploys; the app falls back to live requests):', e.message); }
  }
  await Promise.all(uploads);
})();
