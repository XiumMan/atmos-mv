/* ATMOS // MV — Satellite / radar loop player and the live feed.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   14. LOOP PLAYER — Himawari IR (GIBS) & RainViewer radar
   ===================================================================== */
const LOOP = { src: 'fcst', frames: { ir: [], radar: [] }, idx: 0, playing: false, timer: 0 };
function buildIR() {
  const end = Math.floor((Date.now() - 70 * 60e3) / 600e3) * 600e3;
  // 13 frames, 20 min apart (4 h): enough motion to watch the bands turn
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
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 700, delay: 0 }, 'raster-fade-duration': 0, 'raster-contrast': src === 'radar' ? 0 : .15 } }, 'anchor-loop');
}
function showFrame(i) {
  if (!mapOK) return;
  const src = LOOP.src;
  ['ir', 'radar'].forEach(s => LOOP.frames[s].forEach((_, j) => { const id = fid(s, j); if (map.getLayer(id)) map.setPaintProperty(id, 'raster-opacity', 0); }));
  if (src === 'fcst') { fcstLabel(); return; }
  const fs = src === 'fx' ? 'ir' : src, fr = LOOP.frames[fs];
  $('pRange').min = 0;
  if (!fr.length) { $('pTime').textContent = src === 'radar' ? 'Radar unavailable' : 'IR unavailable'; $('pDot').style.background = '#f43f5e'; return; }
  LOOP.idx = clamp(i, 0, fr.length - 1);
  if (LOOP.pre !== fs) { LOOP.pre = fs; safe(() => fr.forEach((_, j) => ensureFrame(fs, j)), 'preload'); }
  safe(() => { ensureFrame(fs, LOOP.idx); ensureFrame(fs, (LOOP.idx + 1) % fr.length); map.setPaintProperty(fid(fs, LOOP.idx), 'raster-opacity', st.opLoop); }, 'frame');
  $('pRange').max = fr.length - 1; $('pRange').value = LOOP.idx;
  $('pTime').textContent = `${src === 'fx' ? 'Storm FX · IR' : src === 'ir' ? 'IR Himawari' : 'Radar'} · ${fmtMVT(fr[LOOP.idx].t, false)} MVT`;
  $('pDot').style.background = '#10b981';
}
function fcstLabel() {
  const r = $('pRange');
  if (!FG && !FW) { $('pTime').textContent = 'Forecast: loading…'; $('pDot').style.background = '#f59e0b'; return; }
  r.min = 0; r.max = maxDh(); r.value = OV.dh;
  const T = selT() * 1000;
  $('pTime').textContent = OV.dh ? `Forecast · ${fmtMVT(T)} · +${OV.dh} h` : `Forecast · now ${fmtMVT(T, false)}`;
  $('pDot').style.background = '#38bdf8';
}
function setLoopSrc(s) {
  LOOP.src = s; document.querySelectorAll('#pSrc button').forEach(b => b.classList.toggle('on', b.dataset.src === s));
  const wasPlaying = LOOP.playing; playLoop(false);
  if (s === 'fx') setFx(true, true); else if (FX.on && FX.byPlayer) setFx(false);
  // satellite / radar loops are easier to read without a colour layer on top; it comes back on FCST
  if (s !== 'fcst' && OV.layer !== 'none' && LOOP.prevWx == null && !st.radar) { LOOP.prevWx = OV.layer; setWx('none'); }
  if (s === 'fcst' && LOOP.prevWx != null) { const w = LOOP.prevWx; LOOP.prevWx = null; if (OV.layer === 'none') setWx(w); }
  if (s === 'ir' || s === 'fx') { if (mapOK && !map.getBounds().contains([eye.lon, eye.lat])) stormCam('full'); }
  showFrame(s === 'fcst' ? 0 : LOOP.frames[s === 'fx' ? 'ir' : s].length - 1);
  if (wasPlaying) playLoop(true);
}
function playLoop(on) {
  LOOP.playing = !!on; clearInterval(LOOP.timer);
  $('icPlay').classList.toggle('hide', LOOP.playing); $('icPause').classList.toggle('hide', !LOOP.playing);
  if (!LOOP.playing) return;
  if (LOOP.src === 'fcst') LOOP.timer = setInterval(() => { if (FG || FW) setDh(OV.dh >= maxDh() ? 0 : OV.dh + 1); }, 420);
  else LOOP.timer = setInterval(() => { const n = LOOP.frames[LOOP.src === 'fx' ? 'ir' : LOOP.src].length; if (n) showFrame((LOOP.idx + 1) % n); }, 700);
}
async function initLoop() { buildIR(); await loadRadar(); setLoopSrc(LOOP.src); }
async function refreshLoop() { if (!mapOK) return; clearLoopLayers('ir'); clearLoopLayers('radar'); buildIR(); await loadRadar(); if (LOOP.src !== 'fcst') showFrame(LOOP.frames[LOOP.src === 'fx' ? 'ir' : LOOP.src].length - 1); }

/* =====================================================================
   15. MET FEED (GDACS + RSS via rss2json) — all text escaped
   ===================================================================== */
let FEED = [], feedFilter = 'all', feedNew = 0;
const feedSeen = new Set();
const CH = { imd: { name: 'IMD bulletins' }, gdacs: { name: 'GDACS' }, mvnews: { name: 'Maldives outlets' }, gdelt: { name: 'GDELT news' }, gnews: { name: 'Google News' }, sun: { name: 'SunOnline' }, bsky: { name: 'Bluesky' }, masto: { name: 'Mastodon' } };
const FEED_KW = /kaani|cyclon|depression|storm|met office|meteorolog|weather|rain|wind|swell|flood|alert|evacuat|tidal|surge/i;
const QUERY = '(Kaani OR cyclone OR "deep depression" OR "Met Office") Maldives';
const MVQ = '(Kaani OR cyclone OR "white alert" OR "yellow alert" OR "orange alert" OR "red alert" OR NDMA OR swell) (site:psmnews.mv OR site:edition.mv OR site:sun.mv OR site:avas.mv OR site:corporatemaldives.com OR site:presidency.gov.mv OR site:ndma.gov.mv OR site:meteorology.gov.mv OR site:maldivesindependent.com)';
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
const LOADERS = {
  imd: async () => {
    if (!OFF.busy && (!OFF.at || Date.now() - OFF.at > OFF_EVERY + 5 * 60e3)) await loadOfficial();
    if (!OFF.nat.length && !OFF.adv.length) throw new Error(OFF.err || 'IMD archive unreachable');
    return [...OFF.nat.map(x => ({ title: x.end ? 'IMD: final bulletin for this system (no cyclone)' : `IMD National Bulletin No. ${x.n ?? '?'}${x.vt ? ' · centre at ' + fmtMVT(x.vt) + ' MVT' : ''}`, url: x.url, t: x.pub || x.vt, src: 'India Meteorological Department', cat: 'official', ch: 'imd' })),
      ...OFF.adv.slice(0, 12).map(x => ({ title: `RSMC New Delhi tropical cyclone advisory No. ${x.n ?? '?'}${x.vt ? ' · based on ' + new Date(x.vt).toISOString().slice(11, 16) + ' UTC ' + new Date(x.vt).getUTCDate() + ' ' + MON[new Date(x.vt).getUTCMonth()] : ''}`, url: x.url, t: x.pub || x.vt, src: 'RSMC New Delhi', cat: 'official', ch: 'imd' }))];
  },
  mvnews: async () => {
    const xml = await viaProxy('https://news.google.com/rss/search?q=' + encodeURIComponent(MVQ + ' when:4d') + '&hl=en-US&gl=US&ceid=US:en');
    return parseRSS(xml).map(i => ({ ...i, title: i.src ? i.title.replace(new RegExp('\\s+-\\s+' + escRe(i.src) + '$'), '') : i.title, cat: /presidency|ndma|meteorology|psmnews/i.test(i.url + i.src) ? 'official' : 'news', ch: 'mvnews' }));
  },
  gdelt: async () => {
    const j = await getJSON(`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(QUERY)}&mode=artlist&format=json&maxrecords=50&sort=datedesc&timespan=4d`);
    return (j.articles || []).map(a => ({ title: a.title, url: a.url, t: gdeltDate(a.seendate), src: a.domain, cat: 'news', ch: 'gdelt' }));
  },
  gnews: async () => {
    const xml = await viaProxy('https://news.google.com/rss/search?q=' + encodeURIComponent(QUERY + ' when:3d') + '&hl=en-US&gl=US&ceid=US:en');
    return parseRSS(xml).map(i => ({ ...i, title: i.src ? i.title.replace(new RegExp('\\s+-\\s+' + escRe(i.src) + '$'), '') : i.title, cat: 'news', ch: 'gnews' }));
  },
  sun: async () => parseRSS(await viaProxy('https://english.sun.mv/feed')).filter(i => FEED_KW.test(i.title)).map(i => ({ ...i, src: 'SunOnline', cat: 'news', ch: 'sun' })),
  bsky: async () => {
    const rs = await Promise.allSettled(['Kaani', 'Maldives cyclone', 'Maldives weather'].map(q => getJSON(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=latest&limit=25`)));
    if (rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return rs.flatMap(r => r.status === 'fulfilled' ? (r.value.posts || []) : []).filter(p => FEED_KW.test(p.record?.text || '')).map(p => ({ title: (p.record.text || '').slice(0, 240), url: `https://bsky.app/profile/${p.author.handle}/post/${(p.uri || '').split('/').pop()}`, t: Date.parse(p.indexedAt || p.record.createdAt) || null, src: '@' + p.author.handle, cat: 'social', ch: 'bsky' }));
  },
  masto: async () => {
    const rs = await Promise.allSettled(['Kaani', 'Maldives', 'CycloneKaani'].map(tag => getJSON(`https://mastodon.social/api/v1/timelines/tag/${tag}?limit=30`)));
    if (rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return rs.flatMap(r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []).map(x => ({ x, txt: strip(x.content) })).filter(o => FEED_KW.test(o.txt)).map(({ x, txt }) => ({ title: txt.slice(0, 240), url: x.url, t: Date.parse(x.created_at) || null, src: '@' + (x.account?.acct || 'mastodon'), cat: 'social', ch: 'masto' }));
  },
  gdacs: async () => {
    const j = await getJSON('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC');
    return (j.features || []).filter(f => { const c = f.geometry && f.geometry.coordinates; return /indian|kaani|maldives|bengal|arabian|sri lanka/i.test(JSON.stringify(f.properties || {})) || (c && c[0] > 35 && c[0] < 115 && c[1] > -35 && c[1] < 28); }).map(f => { const p = f.properties || {}; return { title: `${p.name || p.eventname || 'Tropical cyclone'} · ${p.alertlevel || ''} alert${p.description ? ' · ' + p.description : ''}`, url: (p.url && p.url.report) || 'https://www.gdacs.org/', t: Date.parse(p.datemodified || p.todate || p.fromdate) || null, src: 'GDACS', cat: 'official', ch: 'gdacs' }; });
  }
};
async function loadFeeds(manual) {
  if (loadFeeds.busy) return; loadFeeds.busy = true;
  $('feedStatus').textContent = 'refreshing…'; $('feedStatus').className = 'badge';
  const keys = Object.keys(LOADERS), res = await Promise.allSettled(keys.map(k => LOADERS[k]()));
  const items = [], seen = new Set();
  res.forEach((r, i) => {
    const c = CH[keys[i]];
    if (r.status === 'fulfilled') {
      c.ok = true; c.n = r.value.length; c.err = '';
      r.value.forEach(it => { if (!it.title) return; const k = it.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70); if (seen.has(k)) return; seen.add(k); items.push({ ...it, url: okUrl(it.url) }); });
    } else { c.ok = false; c.n = 0; c.err = String((r.reason && r.reason.message) || r.reason || 'failed').slice(0, 80); }
  });
  items.sort((a, b) => (b.t || 0) - (a.t || 0));
  const first = !loadFeeds.ran; loadFeeds.ran = true; let fresh = 0;
  items.forEach(it => { const id = it.url + '|' + it.title; it.isNew = !first && !feedSeen.has(id); if (it.isNew) fresh++; feedSeen.add(id); });
  FEED = items; feedNew = st.tab === 'feed' ? 0 : feedNew + fresh;
  const live = Object.values(CH).filter(c => c.ok).length;
  $('feedStatus').textContent = live ? `LIVE · ${fmtMVT(Date.now(), false)} · ${live}/${Object.keys(CH).length} sources` : 'offline'; $('feedStatus').className = 'badge ' + (live >= 4 ? 'grn' : live ? 'amb' : 'red');
  renderFeed(); loadFeeds.busy = false;
  if (manual) toast(`Feed refreshed · ${items.length} items`);
}
function renderFeed() {
  $('feedCh').innerHTML = Object.entries(CH).map(([, c]) => `<span class="chip ${c.ok === true ? 'ok' : c.ok === false ? 'bad' : ''}" title="${esc(c.err || '')}"><i></i>${esc(c.name)}${c.ok ? ' ' + c.n : c.ok === false ? ' ✕' : ''}</span>`).join('');
  const L = feedFilter === 'all' ? FEED : FEED.filter(i => i.cat === feedFilter);
  $('feedList').innerHTML = L.length ? L.slice(0, 40).map(i => `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer"><div class="mono" style="display:flex;justify-content:space-between;gap:8px;font-size:9.5px;color:${i.cat === 'social' ? '#c4b5fd' : i.cat === 'official' ? '#fda4af' : '#7dd3fc'};margin-bottom:3px"><span>${esc(CH[i.ch].name)} · ${esc(i.src)}${i.isNew ? '<span class="new">NEW</span>' : ''}</span><span class="mut">${esc(ago(i.t))}</span></div><div style="font-size:12px;font-weight:${i.cat === 'social' ? 500 : 700};line-height:1.4">${esc(i.title)}</div></a>`).join('')
    : `<div class="note">No ${feedFilter === 'all' ? '' : feedFilter + ' '}items in the last few days from the live sources. Tap a red chip above to see why a source failed.</div>`;
  const tb = document.querySelector('.tab[data-t=feed]'); tb.innerHTML = 'Live' + (feedNew ? `<span class="nb">${feedNew > 99 ? '99+' : feedNew}</span>` : '');
}
