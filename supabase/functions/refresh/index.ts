/* ATMOS // MV — data refresh (Supabase Edge Function, Deno). The app reads only the files this writes.
   pg_cron calls it (?part=fast every 5 minutes, ?part=news every 15). Every list, place, address and threshold comes
   from config.json, which this function builds from the Supabase tables (rpc atmos_config) and keeps in the public
   Storage bucket "atmos" next to the data files:
     ?part=config     config.json  (tables → one JSON the web app, the live channel and this function read)
     ?part=fast       latest.json + live.json (forecasts, sea state, marine series, hubs, METARs, tropical watch)
                      gdacs.json  (GDACS tropical cyclone list and the geometry of current storms)
     ?part=news       feeds.json  (news outlets, social, Google News; weather stories only) and, each in its own
                      request so every job gets its own time budget, the slower files below when they are due:
     ?part=bulletins  bulletins.json (IMD national bulletins + RSMC advisories, PDFs read here, a few per run)
     ?part=grid       grid.json   (Open-Meteo forecast grids for the map, one grid per run, each kept ~5.5 h)
     ?part=islands    islands.json (islands by atoll from OpenStreetMap / Overpass, filled in over several runs)
   Add &force (with the service role key) to skip the freshness checks. */
import '../_shared/live-src.js';
import '../_shared/latest-src.js';
import '../_shared/imd-parse.js';
import { getDocumentProxy } from 'npm:unpdf@0.12.1';

type Json = Record<string, any>;
const G = globalThis as unknown as { ATMOS_LATEST: { build(o: Json): Promise<Json> }; ATMOS_IMD: Json; EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } };
const LATEST = G.ATMOS_LATEST, IMD = G.ATMOS_IMD;

const SB_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const BUCKET = Deno.env.get('ATMOS_BUCKET') || 'atmos';
// the starting settings (supabase/seed/atmos-config.json), published with the web app; used only while the tables are missing
const SEED_URL = Deno.env.get('ATMOS_SEED_URL') || 'https://atmos-mv.vercel.app/atmos-seed.json';
const UA = 'ATMOS-MV/8 (public, non-commercial Maldives weather site; Supabase)';
const log = (...a: unknown[]) => console.log('[refresh]', ...a);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const PARSER_VERSION = 3;   // bump when _shared/imd-parse.js changes: every bulletin is read again
const ISL_V = 4;

/* ---------- network ---------- */
async function get(url: string, { type = 'json', ms = 30000, tries = 2, ua = UA } = {}): Promise<any> {
  let err: unknown;
  for (let k = 0; k < tries; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': ua, accept: type === 'json' ? 'application/json' : '*/*' } });
      if (!r.ok) { let why = 'HTTP ' + r.status; try { const j = await r.json(); if (j.reason) why += ' ' + j.reason; } catch { /* not json */ } throw new Error(why); }
      return type === 'json' ? await r.json() : type === 'text' ? await r.text() : new Uint8Array(await r.arrayBuffer());
    } catch (e) { err = e; if (/429|limit/i.test(String(e))) break; await sleep(1500 * (k + 1)); }
    finally { clearTimeout(t); }
  }
  throw err;
}

/* ---------- storage ---------- */
async function previous(name: string): Promise<Json | null> {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/public/${BUCKET}/${name}?t=${Date.now()}`);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function save(name: string, obj: Json, maxAge = 60) {
  const body = JSON.stringify(obj);
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY, 'content-type': 'application/json', 'cache-control': 'max-age=' + maxAge, 'x-upsert': 'true' },
    body
  });
  if (!r.ok) throw new Error(`saving ${name}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  log('saved', name, Math.round(body.length / 1024) + ' KB');
}
const fresh = (p: Json | null, ms: number, key = 'at') => !!(p && typeof p[key] === 'number' && Date.now() - p[key] < ms);

/* ---------- config.json: the Supabase tables, or the starting settings if the tables are missing ---------- */
async function fromTables(): Promise<Json | null> {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/atmos_config`, { method: 'POST', headers: { authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY, 'content-type': 'application/json' }, body: '{}' });
    if (!r.ok) { log('config tables not readable: HTTP', r.status); return null; }
    const j = await r.json();
    return j && typeof j === 'object' && j.places ? j : null;
  } catch (e) { log('config tables failed:', String(e)); return null; }
}
async function fromSeed(): Promise<Json | null> {
  try { const j = await get(SEED_URL + '?t=' + Date.now(), { ms: 15000 }); return j && j.places ? j : null; }
  catch (e) { log('seed not readable:', String(e)); return null; }
}
async function buildConfig(prev?: Json | null): Promise<Json> {
  const t = await fromTables(), s = t ? null : await fromSeed();
  const base = t || s || (prev && prev.places ? prev : null);
  if (!base) throw new Error('no settings: the tables, the starting settings and the saved config.json are all unavailable');
  return { ...base, at: Date.now(), src: t ? 'tables' : s ? 'seed' : 'previous' };
}
let CFG: Json | null = null;
async function config(): Promise<Json> {   // what the other jobs use: the saved config.json, else build it now
  if (CFG) return CFG;
  const p = await previous('config.json');
  CFG = p && p.places ? p : await buildConfig(p);
  return CFG;
}
async function configJob(force: boolean) {
  const prev = await previous('config.json');
  // building it is one query, so a table edit shows at once; the short wait only stops bursts of calls
  if (!force && fresh(prev, 20e3)) return 'config.json still fresh';
  const c = await buildConfig(prev); CFG = c;
  await save('config.json', c, 30);
  return `config.json saved from ${c.src}`;
}

/* ---------- latest.json (+ live.json) ---------- */
async function live(force: boolean) {
  const prev = (await previous('latest.json')) || (await previous('live.json'));
  if (!force && fresh(prev, 4 * 60e3)) return 'latest.json still fresh';
  const cfg = await config();
  const out = await LATEST.build({ cfg, get: (u: string, o: Json = {}) => get(u, o as never), prev, by: 'supabase', bulletins: await previous('bulletins.json'), log: (m: string) => log('latest:', m) });
  if (!out.wx && !out.sea && !out.tour) throw new Error('Open-Meteo gave nothing');
  await save('latest.json', out);
  const { at, wx, wxAt, sea, seaAt, tour, tourAt } = out;
  await save('live.json', { at, by: 'supabase', wx, wxAt, sea, seaAt, tour, tourAt });
  return 'latest.json and live.json saved';
}

/* ---------- gdacs.json ---------- */
async function gdacs(force: boolean) {
  const prev = await previous('gdacs.json');
  if (!force && fresh(prev, 9 * 60e3)) return 'gdacs.json still fresh';
  const cfg = await config(), B: number[] = (cfg.storm && cfg.storm.geometry_box) || [15, -45, 145, 35];
  const now = Date.now(), geo: Json = {};
  const list = await get(cfg.sources.gdacs_events);
  const cur = (list.features || []).filter((f: any) => {
    const p = f.properties || {}, c = f.geometry && f.geometry.coordinates; if (!c) return false;
    return (p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 36 * 3600e3) && c[0] > B[0] && c[0] < B[2] && c[1] > B[1] && c[1] < B[3];
  });
  for (const f of cur) {
    const u = f.properties.url && f.properties.url.geometry;
    if (u) { try { geo[u] = await get(u); } catch (e) { log('gdacs geometry', String(e)); } }
  }
  await save('gdacs.json', { at: now, by: 'supabase', list, geo });
  return 'gdacs.json saved';
}

/* ---------- feeds.json: sources and keywords from the table atmos_news_sources and the news settings ---------- */
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decodeEnt = (x: string) => String(x || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const textOf = (x: string) => decodeEnt(decodeEnt(x).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
type Item = { title: string; url: string; t: number | null; snip: string; img: string; src: string; lang?: string; cat?: string; ch?: string };
function parseFeed(xml: string): Item[] {
  const out: Item[] = [], blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  blocks.forEach(b => {
    const tag = (n: string) => { const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${n}>`, 'i').exec(b); return m ? m[1] : ''; };
    let link = textOf(tag('link')); if (!link) { const m = /<link[^>]*href=["']([^"']+)["']/i.exec(b); link = m ? decodeEnt(m[1]) : ''; }
    const when = Date.parse(textOf(tag('pubDate') || tag('published') || tag('updated') || tag('dc:date'))) || null;
    const body = tag('description') || tag('summary') || tag('content:encoded') || tag('content');
    const img = (/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["']/i.exec(b) || /<enclosure[^>]*url=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i.exec(b) || /<img[^>]*src=["']([^"']+)["']/i.exec(decodeEnt(body)) || [])[1] || '';
    out.push({ title: textOf(tag('title')), url: link.trim(), t: when, snip: textOf(body).slice(0, 320), img: /^https:\/\//.test(img) ? img : '', src: textOf(tag('source')) || textOf(tag('dc:creator')) });
  });
  return out;
}
const rx = (s: string, f = 'i') => { try { return new RegExp(s, f); } catch { return /$^/; } };
async function feeds(force: boolean) {
  const prev = await previous('feeds.json');
  if (!force && fresh(prev, 12 * 60e3)) return 'feeds.json still fresh';
  const N = (await config()).news || {};
  const KW_EN = rx(N.keywords_en || 'weather'), KW_DV = rx(N.keywords_dv || '$^', '');
  const since = Date.now() - (N.max_age_days || 5) * 864e5, items: Item[] = [], sources: Json[] = [];
  const tryList = async (s: Json) => {
    const { id, name, lang } = s, cat = s.category || 'mv', urls: string[] = s.urls || [];
    let last = 'no address answered';
    for (const u of urls) {
      try {
        const xml: string = await get(u, { type: 'text', ms: 12000, tries: 1, ua: 'Mozilla/5.0 (compatible; ATMOS-MV feed reader)' });
        if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) { last = 'not a feed'; continue; }
        const all0 = parseFeed(xml), rel = all0.filter(i => i.title && (!i.t || i.t > since) && (s.take_all || KW_EN.test(i.title + ' ' + i.snip) || KW_DV.test(i.title + ' ' + i.snip)));
        rel.forEach(i => items.push({ ...i, src: name, lang: lang === 'mix' ? (/[ހ-޿]/.test(i.title) ? 'dv' : 'en') : lang, cat, ch: id }));
        sources.push({ id, name, lang, cat, ok: true, n: rel.length, total: all0.length, url: u });
        return;
      } catch (e) { last = String((e as Error).message || e); }
    }
    sources.push({ id, name, lang, cat, ok: false, n: 0, err: last.slice(0, 80), url: urls[0] });
  };
  const queue: Json[] = [...(N.outlets || []), ...(N.social || [])];
  for (let i = 0; i < queue.length; i += 13) await Promise.all(queue.slice(i, i + 13).map(tryList));
  await Promise.all((N.google || []).map(async (g: Json) => {
    const cat = g.category || 'world';
    try {
      const xml: string = await get('https://news.google.com/rss/search?q=' + encodeURIComponent(g.query) + '&hl=en-US&gl=US&ceid=US:en', { type: 'text', ms: 15000 });
      const L = parseFeed(xml).filter(i => i.title).map(i => {
        const src = i.src || '';
        return { ...i, title: src ? i.title.replace(new RegExp('\\s+-\\s+' + src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '') : i.title, snip: '', src: src || 'Google News', lang: 'en', cat, ch: g.id };
      });
      L.forEach(i => items.push(i)); sources.push({ id: g.id, name: g.name, lang: 'en', cat, ok: true, n: L.length });
    } catch (e) { sources.push({ id: g.id, name: g.name, lang: 'en', cat, ok: false, n: 0, err: String((e as Error).message || e).slice(0, 80) }); }
  }));
  const prevItems = (prev && Array.isArray(prev.items) ? prev.items : []) as Item[];
  sources.filter(x => !x.ok).forEach(x => {
    const old = prevItems.filter(i => i.ch === x.id && (!i.t || i.t > since));
    if (old.length) { old.forEach(i => items.push(i)); x.stale = true; x.n = old.length; x.err = (x.err || '') + ' · showing the previous copy'; }
  });
  const seen = new Set<string>(), uniq: Item[] = [];
  items.sort((a, b) => (b.t || 0) - (a.t || 0)).forEach(i => { const k = i.title.toLowerCase().replace(/[^a-z0-9ހ-޿]+/g, ' ').trim().slice(0, 80); if (!seen.has(k)) { seen.add(k); uniq.push(i); } });
  await save('feeds.json', { at: Date.now(), by: 'supabase', sources, items: uniq.slice(0, 400) });
  return `feeds.json saved (${uniq.length} items, ${sources.filter(s => s.ok).length}/${sources.length} sources)`;
}

/* ---------- bulletins.json: IMD archive pages + bulletin PDFs (a few PDFs per run) ---------- */
async function pdfText(buf: Uint8Array) {
  const doc = await getDocumentProxy(buf, { isEvalSupported: false, disableFontFace: true, verbosity: 0 } as never);
  let t = '';
  for (let i = 1; i <= Math.min(doc.numPages, 8); i++) { const pg = await doc.getPage(i), c = await pg.getTextContent(); t += IMD.joinItems(c.items) + '\n'; }
  return t;
}
async function bulletins(force: boolean) {
  const prev0 = (await previous('bulletins.json')) || {};
  if (!force && fresh(prev0, 25 * 60e3, 'tried')) return 'bulletins.json checked recently';
  const S = (await config()).storm || {}, SRC = (await config()).sources || {};
  const since = Date.parse(S.imd_since || '') || Date.now() - 30 * 864e5;
  const prev: Json = prev0.pv === PARSER_VERSION && prev0.since === since ? prev0 : { nat: prev0.nat, adv: prev0.adv };
  const have = new Map((prev.bulletins || []).map((b: Json) => [b.id, b])), fail: Json = prev.fail || {};
  let nat = prev.nat || [], adv = prev.adv || [];
  try { nat = IMD.parseArchive(await get(SRC.imd_archive_nat, { type: 'text' }), 'nat', since); } catch (e) { log('IMD national archive failed:', String(e)); }
  try { adv = IMD.parseArchive(await get(SRC.imd_archive_adv, { type: 'text' }), 'adv', since); } catch (e) { log('IMD advisory archive failed:', String(e)); }
  const todo = nat.filter((x: Json) => x.n != null && !x.end && !have.has('imd' + x.n) && (fail[x.url] || 0) < 4).sort((a: Json, b: Json) => b.n - a.n).slice(0, S.imd_max_pdfs || 2);
  for (const x of todo) {
    try {
      const b = IMD.parseBulletinText(await pdfText(await get(x.url, { type: 'buf', ms: 40000 })), 'nat', x);
      if (!b) throw new Error('layout not recognised');
      have.set(b.id, b); log('parsed', b.label);
    } catch (e) { fail[x.url] = (fail[x.url] || 0) + 1; log('bulletin', x.n, 'failed:', String(e)); }
  }
  const left = nat.filter((x: Json) => x.n != null && !x.end && !have.has('imd' + x.n) && (fail[x.url] || 0) < 4).length;
  await save('bulletins.json', { at: Date.now(), tried: Date.now(), by: 'supabase', pv: PARSER_VERSION, since, nat, adv, bulletins: [...have.values()].sort((a: any, b: any) => a.obs.t - b.obs.t), fail, left });
  return `bulletins.json saved (${have.size} read, ${left} still to read)`;
}

/* ---------- grid.json: Open-Meteo grids, the stalest one per run (requests stay under the free limits) ---------- */
function pts(g: Json) { const la: number[] = [], lo: number[] = []; for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) { la.push(+(g.lat0 + y * g.d).toFixed(3)); lo.push(+(g.lon0 + x * g.d).toFixed(3)); } return { la, lo }; }
async function oneGrid(base: string, vars: string[], g: Json, extra: string) {
  const p = pts(g), ll = `latitude=${p.la.join(',')}&longitude=${p.lo.join(',')}&hourly=${vars.join(',')}&timeformat=unixtime${extra}`;
  let j: any, acc = 3;
  try { j = await get(`${base}?${ll}&forecast_hours=75&temporal_resolution=hourly_3`, { ms: 90000, tries: 1 }); }
  catch (e) { if (/429|limit/i.test(String(e))) throw e; j = await get(`${base}?${ll}&forecast_days=4`, { ms: 90000, tries: 1 }); acc = 1; }
  const arr = Array.isArray(j) ? j : [j], t0 = arr[0].hourly.time, step = t0.length > 1 && t0[1] - t0[0] < 7200 ? 3 : 1;
  const idx: number[] = []; for (let h = 0; h < t0.length; h += step) idx.push(h);
  if (step === 3) acc = 1;
  const v: Json = {}, r1 = (x: number | null) => x == null ? null : Math.round(x * 10) / 10;
  vars.forEach(k => { const A: (number | null)[] = []; arr.forEach((r: Json) => { const x = (r.hourly && r.hourly[k]) || []; idx.forEach(h => A.push(r1(x[h]))); }); v[k] = A; });
  return { at: Date.now(), G: g, t: idx.map(h => t0[h]), v, acc };
}
async function grid(force: boolean) {
  const cfg = await config(), GR = cfg.grids || {}, SRC = cfg.sources || {}, keep = (GR.fresh_hours || 5.5) * 3600e3;
  const prev = (await previous('grid.json')) || { grids: {} }, grids: Json = prev.grids || {};
  const jobs: [string, string, string[], Json, string][] = [
    ['fd', SRC.open_meteo, GR.vars, GR.fd, '&wind_speed_unit=kn'], ['fw', SRC.open_meteo, GR.vars, GR.fw, '&wind_speed_unit=kn'], ['wd', SRC.open_meteo_marine, GR.marine_vars, GR.fd, '']];
  const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
  const due = jobs.filter(([k, , , g]) => force || !grids[k] || !same(grids[k].G, g) || Date.now() - (grids[k].at || 0) > keep)
    .sort((a, b) => ((grids[a[0]] || {}).at || 0) - ((grids[b[0]] || {}).at || 0));
  if (!due.length) return 'grid.json still fresh';
  const [k, base, vars, g, extra] = due[0];
  grids[k] = await oneGrid(base, vars, g, extra);
  await save('grid.json', { at: Date.now(), by: 'supabase', grids }, 300);
  return `grid ${k} saved (${grids[k].t.length} steps), ${due.length - 1} more due`;
}

/* ---------- islands.json: OpenStreetMap places by atoll via Overpass, a few atolls per run ---------- */
const PLACE = '["place"~"^(city|town|village|hamlet|island|islet)$"]["name"]';
async function overpass(urls: string[], q: string, ms = 60000) {
  let err: unknown;
  for (const u of urls) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(u, { method: 'POST', signal: c.signal, headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { err = e; log('overpass', u.split('/')[2], 'failed:', String(e)); }
    finally { clearTimeout(t); }
  }
  throw err;
}
function islandRow(e: Json) {
  const T = e.tags || {}, lat = e.lat ?? (e.center || {}).lat, lon = e.lon ?? (e.center || {}).lon;
  if (lat == null || lon == null || lat < -1.5 || lat > 7.5 || lon < 72 || lon > 74.2) return null;
  const k = /city|town/.test(T.place) ? 'c' : /village|hamlet/.test(T.place) ? 'v' : 'i';
  return [String(T['name:en'] || T.name).trim(), +lat.toFixed(4), +lon.toFixed(4), k] as [string, number, number, string];
}
type Row = [string, number, number, string];
function tidy(list: (Row | null)[]) {
  const out: Row[] = [];
  (list.filter(Boolean) as Row[]).sort((a, b) => 'cvi'.indexOf(a[3]) - 'cvi'.indexOf(b[3])).forEach(r => {
    if (!out.some(o => o[0].toLowerCase() === r[0].toLowerCase() && Math.abs(o[1] - r[1]) < .03 && Math.abs(o[2] - r[2]) < .03)) out.push(r);
  });
  const inh = (r: Row) => (r[3] !== 'i' ? 1 : 0);
  return out.sort((a, b) => (inh(b) - inh(a)) || a[0].localeCompare(b[0]));
}
const hkm = (a: number, b: number, c: number, d: number) => { const R = Math.PI / 180, x = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
async function islands(force: boolean) {
  const cfg = await config(), OV: string[] = cfg.sources.overpass || [];
  const ADMIN: [string, number, number, string][] = (cfg.places.atoll || []).map((a: Json) => [a.name, a.lat, a.lon, a.capital]);
  const nearest = (lat: number, lon: number) => { let k = 0, d = 1e9; ADMIN.forEach((A, i) => { const q = hkm(lat, lon, A[1], A[2]); if (q < d) { d = q; k = i; } }); return [k, d]; };
  const prev = await previous('islands.json'), C: Json = (prev && prev.cache) || {};
  C.osm = C.osm || {};
  const done = C.rels && C.rels.length && C.rels.every((r: Json) => C.osm[r.n]);
  if (!force && prev && prev.v === ISL_V && Date.now() - (prev.tried || 0) < (done ? 7 * 864e5 : 15 * 60e3)) return 'islands.json still fresh';
  const T0 = Date.now(); let fails = 0, n = 0;
  try {
    if (!C.rels || !C.rels.length || Date.now() - (C.relsAt || 0) > 30 * 864e5) {
      const j = await overpass(OV, `[out:json][timeout:50];area["ISO3166-1"="MV"][admin_level=2]->.mv;rel(area.mv)[boundary=administrative][admin_level~"^[3-5]$"];out tags;`);
      const R = (j.elements || []).filter((e: Json) => e.tags && (e.tags['name:en'] || e.tags.name));
      const lv = [...new Set(R.map((e: Json) => +e.tags.admin_level))].sort((a: any, b: any) => b - a) as number[];
      const best = lv.find(l => R.filter((e: Json) => +e.tags.admin_level === l).length >= 15);
      if (best != null) { C.rels = R.filter((e: Json) => +e.tags.admin_level === best).map((e: Json) => ({ id: e.id, n: String(e.tags['name:en'] || e.tags.name).trim() })); C.relsAt = Date.now(); }
    }
    for (const r of C.rels || []) {
      if (C.osm[r.n] || fails >= 2 || n >= 3 || Date.now() - T0 > 70e3) continue;
      try { const q = await overpass(OV, `[out:json][timeout:45];rel(${r.id});map_to_area->.a;nwr(area.a)${PLACE};out center tags;`, 50000); C.osm[r.n] = tidy((q.elements || []).map(islandRow)); fails = 0; n++; log('islands:', r.n, C.osm[r.n].length); }
      catch (e) { fails++; log('islands:', r.n, 'failed:', String(e)); }
      await sleep(2000);
    }
  } catch (e) { log('islands: atoll areas failed:', String(e)); }
  if ((!C.all || Date.now() - (C.allAt || 0) > 30 * 864e5) && Date.now() - T0 < 60e3) {
    try { const j = await overpass(OV, `[out:json][timeout:60];nwr(-1.0,72.4,7.3,74.0)${PLACE};out center tags;`, 70000); const I = tidy((j.elements || []).map(islandRow)); if (I.length) { C.all = I; C.allAt = Date.now(); } }
    catch (e) { log('islands: all places failed:', String(e)); }
  }
  if (!Object.keys(C.osm).length && !C.all) {
    if (prev) await save('islands.json', { ...prev, tried: Date.now() }, 3600);
    throw new Error('nothing from Overpass yet');
  }
  const Gs = ADMIN.map(A => ({ n: A[0], geo: [] as string[], i: [] as Row[] })), placed: Row[] = [];
  for (const [name, I] of Object.entries(C.osm) as [string, Row[]][]) {
    if (!I.length) continue; const inh = I.filter(r => r[3] !== 'i'), P = inh.length ? inh : I;
    const [k] = nearest(P.reduce((s, r) => s + r[1], 0) / P.length, P.reduce((s, r) => s + r[2], 0) / P.length);
    if (!/^mal[eé]$/i.test(name)) Gs[k].geo.push(name.replace(/\s+Atoll$/i, '')); Gs[k].i.push(...I); placed.push(...I);
  }
  const covered = new Set(Gs.filter(g => g.i.length).map(g => g.n));
  ((C.all || []) as Row[]).forEach(r => {
    const [k, d] = nearest(r[1], r[2]); if (d > 90 || covered.has(Gs[k].n)) return;
    if (!placed.some(p => Math.abs(p[1] - r[1]) < .01 && Math.abs(p[2] - r[2]) < .01)) Gs[k].i.push(r);
  });
  Gs.forEach((g, k) => { if (!g.i.length) g.i.push([ADMIN[k][3], ADMIN[k][1], ADMIN[k][2], 'c']); });
  const atolls = Gs.map(g => ({ n: g.geo.length ? `${g.n} (${g.geo.join(', ')})` : g.n, i: tidy(g.i) }));
  const complete = !!(C.rels && C.rels.every((r: Json) => C.osm[r.n]));
  await save('islands.json', { v: ISL_V, at: Date.now(), tried: Date.now(), by: 'supabase', src: 'OpenStreetMap contributors (ODbL)', complete, atolls, cache: C }, 3600);
  return `islands.json saved (${Object.keys(C.osm).length} of ${(C.rels || []).length} atoll areas)`;
}

/* ---------- entry ---------- */
const JOBS: Record<string, (f: boolean) => Promise<string>> = { config: configJob, live, gdacs, feeds, bulletins, grid, islands };
const PARTS: Record<string, string[]> = { config: ['config'], fast: ['live', 'gdacs'], news: ['feeds'], bulletins: ['bulletins'], grid: ['grid'], islands: ['islands'], all: ['config', 'live', 'gdacs', 'feeds'] };
// the slow jobs each get a request of their own (own CPU and time budget), started from the news run
const SPAWN: Record<string, string[]> = { news: ['config', 'bulletins', 'grid', 'islands'], all: ['bulletins', 'grid', 'islands'] };

Deno.serve(async (req: Request) => {
  const u = new URL(req.url), part = u.searchParams.get('part') || 'fast';
  if (!SB_URL || !SB_KEY) return Response.json({ ok: false, error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 500 });
  // anyone can call this address, so only the project's own key may skip the freshness checks
  const force = u.searchParams.has('force') && req.headers.get('authorization') === 'Bearer ' + SB_KEY;
  CFG = null;
  const names = PARTS[part] || PARTS.fast;
  for (const p of SPAWN[part] || []) {
    const call = fetch(`${SB_URL}/functions/v1/refresh?part=${p}${force ? '&force' : ''}`, { method: 'POST', headers: { authorization: 'Bearer ' + SB_KEY } })
      .then(r => log('spawned', p, r.status)).catch(e => log('spawn', p, 'failed:', String(e)));
    if (G.EdgeRuntime) G.EdgeRuntime.waitUntil(call);
  }
  const done = await Promise.all(names.map(async name => {
    try { return { name, ok: true, note: await JOBS[name](force) }; }
    catch (e) { log(name, 'failed:', String(e)); return { name, ok: false, note: String((e as Error).message || e) }; }
  }));
  return Response.json({ ok: done.every(d => d.ok), part, done, spawned: SPAWN[part] || [] }, { status: done.some(d => d.ok) ? 200 : 502 });
});
