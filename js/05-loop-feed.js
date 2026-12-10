/* ATMOS // MV — Satellite / radar loop player and the live feed.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   14. LOOP PLAYER — Himawari IR (GIBS) & RainViewer radar
   ===================================================================== */
const LOOP = { src: 'fcst', frames: { ir: [], radar: [], cld: [] }, idx: 0, playing: false, timer: 0 };
function buildIR() {
  const end = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3;
  // 13 frames, 20 min apart (4 h): enough motion to watch the bands turn
  cldProtocol();
  // Storm FX: the same 4 hours as real cloud (visible by day, infrared shown as grey cloud by night)
  LOOP.frames.cld = [...Array(13)].map((_, i) => cloudFrame(end - (12 - i) * 20 * 60e3, eye.lat, eye.lon));
  LOOP.frames.ir = [...Array(13)].map((_, i) => { const t = end - (12 - i) * 20 * 60e3; return { t, max: 6, url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/${new Date(t).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png` }; });
}
async function loadRadar() {
  try {
    const j = await getJSON('https://api.rainviewer.com/public/weather-maps.json'), host = j.host || 'https://tilecache.rainviewer.com';
    LOOP.frames.radar = ((j.radar && j.radar.past) || []).slice(-6).map(f => ({ t: f.time * 1000, max: 7, url: `${host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` }));
  } catch (e) { LOOP.frames.radar = []; }
}
const fid = (s, i) => `loop-${s}-${i}`;
function clearLoopLayers(src) { if (!mapOK) return; for (let i = 0; i < 16; i++) { const id = fid(src, i); if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); } }
function ensureFrame(src, i) {
  const f = LOOP.frames[src][i], id = fid(src, i); if (!f || map.getLayer(id)) return;
  map.addSource(id, { type: 'raster', tiles: [f.url], tileSize: 256, maxzoom: f.max });
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 700, delay: 0 }, 'raster-fade-duration': 0, 'raster-contrast': src === 'ir' ? .15 : 0 } }, 'anchor-loop');
}
function showFrame(i) {
  if (!mapOK) return;
  const src = LOOP.src;
  ['ir', 'radar', 'cld'].forEach(s => LOOP.frames[s].forEach((_, j) => { const id = fid(s, j); if (map.getLayer(id)) map.setPaintProperty(id, 'raster-opacity', 0); }));
  if (src === 'fcst') { fcstLabel(); return; }
  const fs = src === 'fx' ? 'cld' : src, fr = LOOP.frames[fs];
  $('pRange').min = 0;
  if (!fr.length) { $('pTime').textContent = src === 'radar' ? 'Radar unavailable' : 'Satellite unavailable'; $('pDot').style.background = '#f43f5e'; return; }
  LOOP.idx = clamp(i, 0, fr.length - 1);
  if (LOOP.pre !== fs) { LOOP.pre = fs; safe(() => fr.forEach((_, j) => ensureFrame(fs, j)), 'preload'); }
  safe(() => { ensureFrame(fs, LOOP.idx); ensureFrame(fs, (LOOP.idx + 1) % fr.length); map.setPaintProperty(fid(fs, LOOP.idx), 'raster-opacity', st.opLoop); }, 'frame');
  $('pRange').max = fr.length - 1; $('pRange').value = LOOP.idx;
  const latest = LOOP.idx === fr.length - 1;
  $('pTime').textContent = `${src === 'fx' ? `Storm FX · ${fr[LOOP.idx].kind === 'vis' ? 'visible' : 'IR, night'}` : src === 'ir' ? 'Sat IR' : 'Radar'} · ${fmtMVT(fr[LOOP.idx].t, false)} MVT${src === 'fx' ? '' : latest && !LOOP.playing ? ' · LIVE latest' : ` · ${Math.round((fr[fr.length - 1].t - fr[LOOP.idx].t) / 60e3)} min earlier`}`;
  $('pDot').style.background = src !== 'fx' && latest ? '#ef4444' : '#10b981';
}
function fcstLabel() {
  const r = $('pRange');
  if (!FG && !FW) { $('pTime').textContent = 'Forecast: loading…'; $('pDot').style.background = '#f59e0b'; return; }
  r.min = 0; r.max = maxDh(); r.value = OV.dh;
  const T = selT() * 1000;
  $('pTime').textContent = OV.dh ? `Forecast · ${fmtMVT(T)} · +${OV.dh} h` : `Forecast · now ${fmtMVT(T, false)}`;
  $('pDot').style.background = '#38bdf8';
}
// Satellite and radar open on their latest image (live); playing the loop is up to the person, never automatic.
const LIVE_SRC = s => s === 'ir' || s === 'radar';
const PLAY_TIP = { fcst: 'Play the forecast', ir: 'Play the last 4 hours of satellite images', radar: 'Play the last hour of radar', fx: 'Play or pause the cloud loop' };
function setLoopSrc(s) {
  LOOP.src = s; document.querySelectorAll('#pSrc button').forEach(b => b.classList.toggle('on', b.dataset.src === s));
  playLoop(false);
  if (s === 'fx') setFx(true, true); else if (FX.on && FX.byPlayer) setFx(false);
  // live sources show now: take the forecast layers back to the current hour too
  if (s !== 'fcst' && OV.dh && (FG || FW)) setDh(0);
  // satellite / radar loops are easier to read without a colour layer on top; it comes back on FCST
  if (s !== 'fcst' && OV.layer !== 'none' && LOOP.prevWx == null && !st.radar) { LOOP.prevWx = OV.layer; setWx('none'); }
  if (s === 'fcst' && LOOP.prevWx != null) { const w = LOOP.prevWx; LOOP.prevWx = null; if (OV.layer === 'none') setWx(w); }
  if (s === 'ir' || s === 'fx') { if (mapOK && !map.getBounds().contains([eye.lon, eye.lat])) stormCam('full'); }
  showFrame(s === 'fcst' ? 0 : LOOP.frames[s === 'fx' ? 'cld' : s].length - 1);
}
function playLoop(on) {
  LOOP.playing = !!on; clearInterval(LOOP.timer);
  $('icPlay').classList.toggle('hide', LOOP.playing); $('icPause').classList.toggle('hide', !LOOP.playing);
  const tip = LOOP.playing ? (LIVE_SRC(LOOP.src) ? 'Stop and go back to the latest image' : 'Pause') : PLAY_TIP[LOOP.src] || 'Play';
  $('pPlay').title = tip; $('pPlay').setAttribute('aria-label', tip);
  if (!LOOP.playing) {   // stopping a satellite or radar loop returns to the live image
    if (LIVE_SRC(LOOP.src) && LOOP.frames[LOOP.src].length && LOOP.idx !== LOOP.frames[LOOP.src].length - 1 && !playLoop.scrub) showFrame(LOOP.frames[LOOP.src].length - 1);
    return;
  }
  if (LOOP.src === 'fcst') LOOP.timer = setInterval(() => { if (FG || FW) setDh(OV.dh >= maxDh() ? 0 : OV.dh + 1); }, 420);
  else LOOP.timer = setInterval(() => { const n = LOOP.frames[LOOP.src === 'fx' ? 'cld' : LOOP.src].length; if (n) showFrame((LOOP.idx + 1) % n); }, 700);
}
async function initLoop() { buildIR(); await loadRadar(); setLoopSrc(LOOP.src); }
async function refreshLoop() {   // new frames; a live view moves on to the newest image
  if (!mapOK) return; const was = LOOP.playing; playLoop(false); clearLoopLayers('ir'); clearLoopLayers('radar'); clearLoopLayers('cld'); LOOP.pre = null; CLD.tried = 0; CLD.at = 0; buildIR(); await loadRadar();
  if (LOOP.src !== 'fcst') showFrame(LOOP.frames[LOOP.src === 'fx' ? 'cld' : LOOP.src].length - 1); if (was) playLoop(true);
}

/* =====================================================================
   15. MET FEED (GDACS + RSS via rss2json) — all text escaped
   ===================================================================== */
let FEED = [], feedFilter = 'all', feedNew = 0, feedQuery = '', SRV = null;
const feedSeen = new Set();
const CH = { site: { name: 'Site feed (Maldivian outlets, Google News)' }, imd: { name: 'IMD bulletins' }, gdacs: { name: 'GDACS' }, gdelt: { name: 'GDELT news' }, reddit: { name: 'Reddit' }, bsky: { name: 'Bluesky' }, masto: { name: 'Mastodon' }, mvnews: { name: 'Maldivian sites via proxy' }, gnews: { name: 'Google News via proxy' } };
const FEED_KW = /kaani|cyclon|depression|storm|met office|meteorolog|weather|rain|wind|swell|flood|alert|evacuat|tidal|surge|ndma|thunder|gust|rough sea/i;
const FEED_KW_DV = /ކާނީ|ތޫފާނ|ސައިކްލޯނ|ވާރޭ|މޫސުނ|މޫސުމ|ފެންބޮޑު|ރާޅު|އެލަރޓ|ގުގުރ|ވިލާގަނޑ/;
const isDv = x => /[ހ-޿]/.test(x || '');
const QUERY = '(Kaani OR cyclone OR "deep depression" OR "Met Office") Maldives';
const MVQ = '(Kaani OR cyclone OR "white alert" OR "yellow alert" OR "orange alert" OR "red alert" OR NDMA OR swell) (site:psmnews.mv OR site:edition.mv OR site:sun.mv OR site:avas.mv OR site:atolltimes.mv OR site:corporatemaldives.com OR site:plus.mv OR site:mihaaru.com OR site:presidency.gov.mv OR site:ndma.gov.mv OR site:meteorology.gov.mv)';
const XLINKS = [['𝕏', '@MetMaldives', 'https://x.com/MetMaldives'], ['𝕏', '@NDMAmv', 'https://x.com/NDMAmv'], ['𝕏', '@MNDF_Official', 'https://x.com/MNDF_Official'], ['𝕏', '@psmnewsmv', 'https://x.com/psmnewsmv'], ['𝕏', 'Live: Kaani', 'https://x.com/search?q=Kaani%20Maldives&f=live'], ['𝕏', 'Live: Maldives weather', 'https://x.com/search?q=Maldives%20(weather%20OR%20cyclone%20OR%20alert)&f=live'], ['r/', 'r/maldives', 'https://www.reddit.com/r/maldives/new/']];
const CATCOL = { official: '#fda4af', mv: '#93bbff', world: '#a5b4fc', social: '#c4b5fd' };
const okUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
const strip = h => (new DOMParser().parseFromString(h || '', 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();
async function fetchText(url, ms = 15000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); } finally { clearTimeout(t); }
}
async function viaProxy(u) {
  const enc = encodeURIComponent(u), own = store.get('atmos_proxy', ''), list = [];
  if (own) list.push(own.includes('{url}') ? own.replace('{url}', enc) : own + enc);
  list.push(`https://api.allorigins.win/raw?url=${enc}`, `https://api.codetabs.com/v1/proxy/?quest=${enc}`);
  let err;
  for (const p of list) { try { const t = await fetchText(p); if (/<(rss|feed|channel)[\s>]/i.test(t)) return t; err = new Error('not RSS'); } catch (e) { err = e; } }
  throw err || new Error('all proxies failed');
}
function parseRSS(xml) {
  const d = new DOMParser().parseFromString(xml, 'text/xml');
  return [...d.querySelectorAll('item')].map(it => ({ title: (it.querySelector('title')?.textContent || '').trim(), url: (it.querySelector('link')?.textContent || '').trim(), t: Date.parse(it.querySelector('pubDate')?.textContent || '') || null, src: (it.querySelector('source')?.textContent || '').trim() }));
}
function gdeltDate(x) { const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(x || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null; }
const gnClean = i => i.src ? i.title.replace(new RegExp('\\s+-\\s+' + escRe(i.src) + '$'), '') : i.title;
const LOADERS = {
  // collected by the GitHub Action every 30 min: Maldivian outlets, Google News, President's Office
  site: async () => {
    const j = await getData('feeds.json', 4 * 3600e3);
    if (!j) { SRV = null; throw new Error(sameOrigin() ? 'site feed missing or older than 4 h' : 'available on the published site'); }
    SRV = j; return (j.items || []).map(i => ({ ...i, cat: i.cat || 'mv' }));
  },
  imd: async () => {
    if (!OFF.busy && (!OFF.at || Date.now() - OFF.at > OFF_EVERY + 5 * 60e3)) await loadOfficial();
    if (!OFF.nat.length && !OFF.adv.length) throw new Error(OFF.err || 'IMD archive unreachable');
    return [...OFF.nat.map(x => ({ title: x.end ? 'IMD: final bulletin for this system (no cyclone)' : `IMD National Bulletin No. ${x.n ?? '?'}${x.vt ? ' · centre at ' + fmtMVT(x.vt) + ' MVT' : ''}`, url: x.url, t: x.pub || x.vt, src: 'India Meteorological Department', cat: 'official', ch: 'imd' })),
      ...OFF.adv.slice(0, 12).map(x => ({ title: `RSMC New Delhi tropical cyclone advisory No. ${x.n ?? '?'}${x.vt ? ' · based on ' + new Date(x.vt).toISOString().slice(11, 16) + ' UTC ' + new Date(x.vt).getUTCDate() + ' ' + MON[new Date(x.vt).getUTCMonth()] : ''}`, url: x.url, t: x.pub || x.vt, src: 'RSMC New Delhi', cat: 'official', ch: 'imd' }))];
  },
  gdelt: async () => {
    const j = await getJSON(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(QUERY)}&mode=artlist&format=json&maxrecords=50&sort=datedesc&timespan=4d`);
    return (j.articles || []).map(a => ({ title: a.title, url: a.url, t: gdeltDate(a.seendate), src: a.domain, img: /^https:/.test(a.socialimage || '') ? a.socialimage : '', cat: /\.mv$/.test(a.domain || '') ? 'mv' : 'world', ch: 'gdelt' }));
  },
  reddit: async () => {
    const rs = await Promise.allSettled(['https://www.reddit.com/r/maldives/new.json?limit=50&raw_json=1', 'https://www.reddit.com/search.json?q=Kaani%20Maldives&sort=new&limit=25&raw_json=1'].map(u => getJSON(u, 12000)));
    if (rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return rs.flatMap(r => r.status === 'fulfilled' ? ((r.value.data && r.value.data.children) || []) : []).map(c => c.data || {})
      .filter(d => FEED_KW.test((d.title || '') + ' ' + (d.selftext || '')) || FEED_KW_DV.test(d.title || ''))
      .map(d => ({ title: d.title, url: 'https://www.reddit.com' + (d.permalink || ''), t: (d.created_utc || 0) * 1000 || null, src: 'r/' + (d.subreddit || 'reddit'), snip: (d.selftext || '').slice(0, 260), cat: 'social', ch: 'reddit' }));
  },
  bsky: async () => {
    const rs = await Promise.allSettled(['Kaani', 'Maldives cyclone', 'Maldives weather'].map(q => getJSON(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=latest&limit=25`)));
    if (rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return rs.flatMap(r => r.status === 'fulfilled' ? (r.value.posts || []) : []).filter(p => FEED_KW.test(p.record?.text || '')).map(p => ({ title: (p.record.text || '').slice(0, 280), url: `https://bsky.app/profile/${p.author.handle}/post/${(p.uri || '').split('/').pop()}`, t: Date.parse(p.indexedAt || p.record.createdAt) || null, src: '@' + p.author.handle, cat: 'social', ch: 'bsky' }));
  },
  masto: async () => {
    const rs = await Promise.allSettled(['Kaani', 'Maldives', 'CycloneKaani'].map(tag => getJSON(`https://mastodon.social/api/v1/timelines/tag/${tag}?limit=30`)));
    if (rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return rs.flatMap(r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []).map(x => ({ x, txt: strip(x.content) })).filter(o => FEED_KW.test(o.txt)).map(({ x, txt }) => ({ title: txt.slice(0, 280), url: x.url, t: Date.parse(x.created_at) || null, src: '@' + (x.account?.acct || 'mastodon'), cat: 'social', ch: 'masto' }));
  },
  gdacs: async () => {
    const sv = await getData('gdacs.json', 3 * 3600e3), j = sv && sv.list ? sv.list : await getJSONany('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC');
    return (j.features || []).filter(f => { const c = f.geometry && f.geometry.coordinates; return /indian|kaani|maldives|bengal|arabian|sri lanka/i.test(JSON.stringify(f.properties || {})) || (c && c[0] > 35 && c[0] < 115 && c[1] > -35 && c[1] < 28); }).map(f => { const p = f.properties || {}; return { title: `${p.name || p.eventname || 'Tropical cyclone'} · ${p.alertlevel || ''} alert${p.severitydata && p.severitydata.severitytext ? ' · ' + p.severitydata.severitytext : ''}`, url: (p.url && p.url.report) || 'https://www.gdacs.org/', t: Date.parse(p.datemodified || p.todate || p.fromdate || '') || null, src: 'GDACS', cat: 'official', ch: 'gdacs' }; });
  },
  // fall-backs when the site feed is not available (local preview): through public CORS proxies
  mvnews: async () => parseRSS(await viaProxy('https://news.google.com/rss/search?q=' + encodeURIComponent(MVQ + ' when:4d') + '&hl=en-US&gl=US&ceid=US:en')).map(i => ({ ...i, title: gnClean(i), cat: 'mv', ch: 'mvnews' })),
  gnews: async () => parseRSS(await viaProxy('https://news.google.com/rss/search?q=' + encodeURIComponent(QUERY + ' when:3d') + '&hl=en-US&gl=US&ceid=US:en')).map(i => ({ ...i, title: gnClean(i), cat: 'world', ch: 'gnews' }))
};
const FEED_EVERY = 3 * 60e3;
async function loadFeeds(manual) {
  if (loadFeeds.busy) return; loadFeeds.busy = true; spinFeed(true);
  $('feedStatus').textContent = 'refreshing…'; $('feedStatus').className = 'badge';
  const site = await Promise.allSettled([LOADERS.site()]).then(r => r[0]);
  const keys = Object.keys(LOADERS).filter(k => k !== 'site' && !(site.status === 'fulfilled' && (k === 'mvnews' || k === 'gnews')));
  ['mvnews', 'gnews'].forEach(k => { if (!keys.includes(k)) { CH[k].ok = null; CH[k].skip = true; } else CH[k].skip = false; });
  const res = [site, ...await Promise.allSettled(keys.map(k => LOADERS[k]()))], names = ['site', ...keys];
  const items = [], seen = new Set();
  res.forEach((r, i) => {
    const c = CH[names[i]];
    if (r.status === 'fulfilled') {
      c.ok = true; c.n = r.value.length; c.err = '';
      r.value.forEach(it => { if (!it.title) return; const k = it.title.toLowerCase().replace(/[^a-z0-9ހ-޿]+/g, ' ').trim().slice(0, 80); if (seen.has(k)) return; seen.add(k); items.push({ ...it, url: okUrl(it.url), dv: isDv(it.title) || it.lang === 'dv' }); });
    } else { c.ok = false; c.n = 0; c.err = String((r.reason && r.reason.message) || r.reason || 'failed').slice(0, 90); }
  });
  items.sort((a, b) => (b.t || 0) - (a.t || 0));
  const first = !loadFeeds.ran; loadFeeds.ran = true; let fresh = 0;
  items.forEach(it => { const id = it.url + '|' + it.title; it.isNew = !first && !feedSeen.has(id); if (it.isNew) fresh++; feedSeen.add(id); });
  FEED = items; feedNew = (st.tab === 'feed' || feedWallOpen()) ? 0 : feedNew + fresh;
  loadFeeds.at = Date.now(); loadFeeds.next = Date.now() + FEED_EVERY;
  const srcs = feedSources(), live = srcs.filter(c => c.ok).length;
  $('feedStatus').textContent = live ? `LIVE · ${items.length} items · ${live}/${srcs.length} sources` : 'offline'; $('feedStatus').className = 'badge ' + (live >= 6 ? 'grn' : live ? 'amb' : 'red');
  $('fwStatus').textContent = $('feedStatus').textContent; $('fwStatus').className = $('feedStatus').className;
  renderFeed(); loadFeeds.busy = false; spinFeed(false);
  if (manual) toast(`Feed refreshed · ${items.length} items${fresh ? ` · ${fresh} new` : ''}`);
}
function spinFeed(on) { ['feedRefresh', 'fwRefresh'].forEach(id => { const b = $(id); if (b) { b.classList.toggle('spin', on); b.disabled = on; } }); }
// every source the user can see, the site's own collectors included
function feedSources() {
  const L = Object.entries(CH).filter(([k, c]) => !c.skip && !(k === 'site' && SRV)).map(([, c]) => c);
  if (SRV) (SRV.sources || []).forEach(s => L.push({ name: s.name + (s.stale ? ' (older copy)' : ''), ok: s.ok ? true : s.stale ? null : false, n: s.n, err: s.err || '', srv: true }));
  return L;
}
const feedMatch = i => (feedFilter === 'all' || (feedFilter === 'dv' ? i.dv : i.cat === feedFilter)) && (!feedQuery || ((i.title || '') + ' ' + (i.snip || '') + ' ' + (i.src || '')).toLowerCase().includes(feedQuery));
function feedCard(i, big) {
  const dir = i.dv ? 'rtl' : 'auto', col = CATCOL[i.cat] || '#93bbff';
  if (!big) return `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer"><div class="mono" style="display:flex;justify-content:space-between;gap:8px;font-size:9.5px;color:${col};margin-bottom:3px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.src || '')}${i.isNew ? '<span class="new">NEW</span>' : ''}</span><span class="mut">${ago(i.t)}</span></div><div dir="${dir}" style="font-size:12.5px;font-weight:650;line-height:1.4">${esc(i.title)}</div></a>`;
  return `<a class="fw-card${i.isNew ? ' isnew' : ''}" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${i.img ? `<img src="${esc(i.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<div class="fw-meta" style="color:${col}"><span>${esc(i.src || '')}${i.dv ? '<span class="fw-lang">DV</span>' : ''}${i.isNew ? '<span class="new">NEW</span>' : ''}</span><span class="mut">${ago(i.t)}</span></div><div class="fw-title" dir="${dir}">${esc(i.title)}</div>${i.snip && i.snip !== i.title ? `<div class="fw-snip" dir="${isDv(i.snip) ? 'rtl' : 'auto'}">${esc(i.snip)}</div>` : ''}</a>`;
}
function renderFeed() {
  const srcs = feedSources();
  $('feedCh').innerHTML = srcs.map(c => `<span class="chip ${c.ok === true ? 'ok' : c.ok === false ? 'bad' : ''}" title="${esc(c.err || (c.ok ? 'working' : ''))}" onclick="this.classList.toggle('show')"><i></i>${esc(c.name)}${c.ok ? ' · ' + c.n : c.ok === false ? ' ✕' : ''}</span>`).join('');
  $('fwSrcN').textContent = `(${srcs.filter(c => c.ok).length} of ${srcs.length} working)`;
  $('fwX').innerHTML = XLINKS.map(([ic, n, u]) => `<a href="${u}" target="_blank" rel="noopener noreferrer"><b>${ic}</b>${esc(n)}</a>`).join('');
  const L = FEED.filter(feedMatch);
  $('feedList').innerHTML = L.length ? L.slice(0, 8).map(i => feedCard(i, false)).join('')
    : `<div class="note">No ${feedFilter === 'all' ? '' : 'matching '}items from the last few days yet.</div>`;
  if (feedWallOpen()) $('fwGrid').innerHTML = L.length ? L.slice(0, 300).map(i => feedCard(i, true)).join('') : `<div class="fw-empty">Nothing matches${feedQuery ? ` “${esc(feedQuery)}”` : ''}. Try another filter.</div>`;
  const tb = document.querySelector('.tab[data-t=feed]'); tb.innerHTML = 'Live' + (feedNew ? `<span class="nb">${feedNew > 99 ? '99+' : feedNew}</span>` : '');
}
const feedWallOpen = () => !$('feedWall').classList.contains('hide');
function openFeedWall(on) {
  $('feedWall').classList.toggle('hide', !on); document.body.classList.toggle('fw-open', on);
  if (on) { feedNew = 0; renderFeed(); feedTick(); if (!history.state || !history.state.fw) history.pushState({ fw: 1 }, ''); setTimeout(() => $('fwGrid').scrollTop = 0, 0); }
  else if (history.state && history.state.fw) history.back();
}
function feedTick() {
  const n = loadFeeds.next ? Math.max(0, loadFeeds.next - Date.now()) : 0, mm = Math.floor(n / 60e3), ss = String(Math.floor(n / 1000) % 60).padStart(2, '0');
  const txt = loadFeeds.at ? `Updated ${fmtMVT(loadFeeds.at, false)} · next automatic refresh in ${mm}:${ss}${SRV ? ` · site sources collected ${ago(SRV.at)}` : ''}` : 'Connecting…';
  $('fwAuto').textContent = txt; $('feedAuto').textContent = txt;
}
function wireFeed() {
  const setF = f => { feedFilter = f; document.querySelectorAll('#flt button[data-f],#fwFlt button[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === f)); renderFeed(); };
  document.querySelectorAll('#flt button[data-f],#fwFlt button[data-f]').forEach(b => b.onclick = () => setF(b.dataset.f));
  $('feedOpen').onclick = () => openFeedWall(true);
  $('fwClose').onclick = () => openFeedWall(false);
  $('feedRefresh').onclick = () => loadFeeds(true); $('fwRefresh').onclick = () => loadFeeds(true);
  let tm; $('fwSearch').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { feedQuery = e.target.value.trim().toLowerCase(); renderFeed(); }, 150); };
  addEventListener('popstate', () => { if (feedWallOpen()) { $('feedWall').classList.add('hide'); document.body.classList.remove('fw-open'); } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && feedWallOpen()) openFeedWall(false); });
  setInterval(() => { if (feedWallOpen() || st.tab === 'feed') feedTick(); }, 1000);
}
