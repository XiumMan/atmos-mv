/* ATMOS // MV — data refresh (Supabase Edge Function, Deno).
   pg_cron calls it every few minutes. It gathers public data and writes it as JSON files into the public Storage
   bucket "atmos", in the same shapes the GitHub Action writes to the site's data/ folder, so the app reads either:
     ?part=fast  latest.json (what the live channel reads: forecasts, sea state, 4 hubs, airport METARs, tropical watch;
                 built by _shared/latest-src.js, the same code the GitHub Action runs, so both give the same shape)
                 live.json  (the forecast part of latest.json, for older pages)
                 gdacs.json (GDACS tropical cyclone list and the geometry of current storms)
     ?part=news  feeds.json (Maldivian news outlets, Reddit, Google News; weather and storm stories only)
   The heavy files (IMD bulletins read from PDFs, forecast grids, island outlines) still come from the GitHub Action. */
import '../_shared/live-src.js';
import '../_shared/latest-src.js';

type Json = Record<string, unknown>;
type Latest = { build(o: Json): Promise<Json> };
const LATEST = (globalThis as unknown as { ATMOS_LATEST: Latest }).ATMOS_LATEST;

const SB_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const BUCKET = Deno.env.get('ATMOS_BUCKET') || 'atmos';
const UA = 'ATMOS-MV/7 (public, non-commercial Maldives weather site; Supabase)';
const log = (...a: unknown[]) => console.log('[refresh]', ...a);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/* ---------- network ---------- */
async function get(url: string, { type = 'json', ms = 30000, tries = 2, ua = UA } = {}): Promise<any> {
  let err: unknown;
  for (let k = 0; k < tries; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': ua, accept: type === 'json' ? 'application/json' : '*/*' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return type === 'json' ? await r.json() : await r.text();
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
async function save(name: string, obj: Json) {
  const body = JSON.stringify(obj);
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${name}`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY, 'content-type': 'application/json', 'cache-control': 'max-age=60', 'x-upsert': 'true' },
    body
  });
  if (!r.ok) throw new Error(`saving ${name}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  log('saved', name, Math.round(body.length / 1024) + ' KB');
}
const fresh = (p: Json | null, ms: number) => !!(p && typeof p.at === 'number' && Date.now() - (p.at as number) < ms);

/* ---------- latest.json (+ live.json) ---------- */
async function live(force: boolean) {
  const prev = (await previous('latest.json')) || (await previous('live.json'));
  if (!force && fresh(prev, 4 * 60e3)) return 'latest.json still fresh';
  const out = await LATEST.build({ get: (u: string, o: Json = {}) => get(u, o as never), prev, by: 'supabase', bulletins: await previous('bulletins.json'), log: (m: string) => log('latest:', m) });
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
  const now = Date.now(), geo: Json = {};
  const list = await get('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC');
  const cur = (list.features || []).filter((f: any) => {
    const p = f.properties || {}, c = f.geometry && f.geometry.coordinates; if (!c) return false;
    return (p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 36 * 3600e3) && c[0] > 15 && c[0] < 145 && c[1] > -45 && c[1] < 35;
  });
  for (const f of cur) {
    const u = f.properties.url && f.properties.url.geometry;
    if (u) { try { geo[u] = await get(u); } catch (e) { log('gdacs geometry', String(e)); } }
  }
  await save('gdacs.json', { at: now, by: 'supabase', list, geo });
  return 'gdacs.json saved';
}

/* ---------- feeds.json (same sources and rules as scripts/build.cjs) ---------- */
type Outlet = [string, string, string, string[], string?, boolean?];
const OUTLETS: Outlet[] = [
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
const SOCIAL: Outlet[] = [
  ['reddit-mv', 'Reddit r/maldives', 'en', ['https://www.reddit.com/r/maldives/new/.rss', 'https://old.reddit.com/r/maldives/new/.rss'], 'reddit'],
  ['reddit-q', 'Reddit search', 'en', ['https://www.reddit.com/search.rss?q=Kaani%20OR%20%22Maldives%20cyclone%22&sort=new', 'https://old.reddit.com/search.rss?q=Kaani%20OR%20%22Maldives%20cyclone%22&sort=new'], 'reddit', true]
];
const GNQ: [string, string, string][] = [
  ['gn-world', 'Google News (world)', '(Kaani OR cyclone OR "deep depression") Maldives when:4d'],
  ['gn-mv', 'Google News (Maldivian sites)', '(Kaani OR cyclone OR storm OR "white alert" OR "yellow alert" OR "orange alert" OR "red alert" OR NDMA OR swell OR flood) (site:psmnews.mv OR site:edition.mv OR site:sun.mv OR site:avas.mv OR site:atolltimes.mv OR site:corporatemaldives.com OR site:plus.mv OR site:maldivesvoice.mv OR site:mihaaru.com OR site:presidency.gov.mv OR site:ndma.gov.mv OR site:meteorology.gov.mv) when:4d']
];
const KW_EN = /kaani|cyclon|depression|storm|met office|meteorolog|\bmms\b|weather|rain|wind|swell|flood|alert|evacuat|tidal|surge|ndma|rough sea|thunder|gust/i;
const KW_DV = /ކާނީ|ތޫފާނ|ސައިކްލޯނ|ވާރޭ|މޫސުނ|މޫސުމ|ފެންބޮޑު|ރާޅު|އެލަރޓ|ގުގުރ|ވިލާގަނޑ/;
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
async function feeds(force: boolean) {
  const prev = await previous('feeds.json');
  if (!force && fresh(prev, 12 * 60e3)) return 'feeds.json still fresh';
  const since = Date.now() - 5 * 864e5, items: Item[] = [], sources: Json[] = [];
  const tryList = async ([id, name, lang, urls, cat, all]: Outlet) => {
    let last = 'no address answered';
    for (const u of urls) {
      try {
        const xml: string = await get(u, { type: 'text', ms: 12000, tries: 1, ua: 'Mozilla/5.0 (compatible; ATMOS-MV feed reader)' });
        if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) { last = 'not a feed'; continue; }
        const all0 = parseFeed(xml), rel = all0.filter(i => i.title && (!i.t || i.t > since) && (all || KW_EN.test(i.title + ' ' + i.snip) || KW_DV.test(i.title + ' ' + i.snip)));
        rel.forEach(i => items.push({ ...i, src: name, lang: lang === 'mix' ? (/[ހ-޿]/.test(i.title) ? 'dv' : 'en') : lang, cat: cat || 'mv', ch: id }));
        sources.push({ id, name, lang, cat: cat || 'mv', ok: true, n: rel.length, total: all0.length, url: u });
        return;
      } catch (e) { last = String((e as Error).message || e); }
    }
    sources.push({ id, name, lang, cat: cat || 'mv', ok: false, n: 0, err: last.slice(0, 80), url: urls[0] });
  };
  const queue = [...OUTLETS, ...SOCIAL];
  for (let i = 0; i < queue.length; i += 13) await Promise.all(queue.slice(i, i + 13).map(tryList));
  await Promise.all(GNQ.map(async ([id, name, q]) => {
    try {
      const xml: string = await get('https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-US&gl=US&ceid=US:en', { type: 'text', ms: 15000 });
      const L = parseFeed(xml).filter(i => i.title).map(i => {
        const src = i.src || '';
        return { ...i, title: src ? i.title.replace(new RegExp('\\s+-\\s+' + src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '') : i.title, snip: '', src: src || 'Google News', lang: 'en', cat: id === 'gn-mv' ? 'mv' : 'world', ch: id };
      });
      L.forEach(i => items.push(i)); sources.push({ id, name, lang: 'en', cat: id === 'gn-mv' ? 'mv' : 'world', ok: true, n: L.length });
    } catch (e) { sources.push({ id, name, lang: 'en', ok: false, n: 0, err: String((e as Error).message || e).slice(0, 80) }); }
  }));
  // a source that failed this time keeps the items it had last time (marked as an older copy)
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

/* ---------- entry ---------- */
Deno.serve(async (req: Request) => {
  const u = new URL(req.url), part = u.searchParams.get('part') || 'fast', force = u.searchParams.has('force');
  if (!SB_URL || !SB_KEY) return Response.json({ ok: false, error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing' }, { status: 500 });
  const jobs: [string, (f: boolean) => Promise<string>][] = part === 'news' ? [['feeds', feeds]] : part === 'all' ? [['live', live], ['gdacs', gdacs], ['feeds', feeds]] : [['live', live], ['gdacs', gdacs]];
  const done = await Promise.all(jobs.map(async ([name, fn]) => {
    try { return { name, ok: true, note: await fn(force) }; }
    catch (e) { log(name, 'failed:', String(e)); return { name, ok: false, note: String((e as Error).message || e) }; }
  }));
  return Response.json({ ok: done.every(d => d.ok), part, done }, { status: done.some(d => d.ok) ? 200 : 502 });
});
