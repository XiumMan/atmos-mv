/* ATMOS // MV LIVE — builds data/latest.json, the one file the live channel reads.
   Shared, unchanged, by the GitHub Action (scripts/build.cjs, Node) and the Supabase Edge Function (Deno), so the
   file has the same shape wherever it comes from. Needs js/live-src.js loaded first (globalThis.ATMOS_LIVE_SRC).

   latest.json:
     at, by                 when and where it was made
     wx / sea / tour / hubs Open-Meteo answers (12 stations, 4 sea points, 20 atoll capitals, 4 regional hubs),
                            each with its own *At time; a source that fails keeps the previous copy
     metar, metarAt         latest METAR per airport from aviationweather.gov (NOAA), decoded
     trop                   { at, systems (GDACS, Indian Ocean), jtwc (JTWC feed, Indian Ocean lines), imd (latest
                            RSMC New Delhi bulletin position read from bulletins.json, if any) }              */
(function (root) {
  'use strict';
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const textOf = x => String(x || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();

  // Which part of the Indian Ocean a position is in
  function basin(lat, lon) {
    if (lat >= 0 && lon >= 40 && lon < 77.5) return 'Arabian Sea';
    if (lat >= 0 && lon >= 77.5 && lon <= 100) return 'Bay of Bengal';
    if (lat < 0 && lon >= 30 && lon <= 115) return 'South Indian Ocean';
    return '';
  }

  function gdacsSystems(list, now) {
    return ((list && list.features) || []).map(f => {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates, sd = p.severitydata || {};
      if (!c || !(p.iscurrent === true || p.iscurrent === 'true' || Date.parse(p.todate || '') > now - 12 * 3600e3)) return null;
      const lon = +c[0], lat = +c[1]; if (!(lon > 25 && lon < 140 && lat > -45 && lat < 35)) return null;
      return { name: String(p.eventname || p.name || 'Tropical cyclone').replace(/^Tropical Cyclone\s+/i, ''), lat, lon, alert: p.alertlevel || '',
        wind: num(+sd.severity), unit: sd.severityunit || 'km/h', wtxt: sd.severitytext || '', basin: basin(lat, lon), to: Date.parse(p.todate || '') || now, src: 'GDACS' };
    }).filter(Boolean);
  }

  // JTWC's public RSS feed: keep the lines about Indian Ocean systems (designators ending A, B or S) and formation alerts
  function jtwcItems(xml) {
    const out = [], seen = new Set(), text = textOf(xml);
    const add = (kind, t, id) => { const k = kind + (id || t); if (seen.has(k)) return; seen.add(k); out.push({ kind, text: t.slice(0, 140), id: id || '' }); };
    let m; const W = /Tropical (Cyclone|Storm|Depression)\s+(\d{1,2}[ABS])\s*(?:\(([^)]{1,30})\))?\s*Warning\s*#?\s*(\d+)/gi;
    while ((m = W.exec(text))) add('warning', `Tropical ${m[1].toLowerCase()} ${m[2]}${m[3] ? ' (' + m[3] + ')' : ''}, warning ${m[4]}`, m[2].toUpperCase());
    const F = /(Tropical Cyclone Formation Alert|TCFA)[^.]{0,80}?\b(Invest\s*\d{2}[ABS]|\d{2}[ABS])\b/gi;
    while ((m = F.exec(text))) add('tcfa', 'Formation alert: ' + m[2].replace(/\s+/g, ' '), m[2].replace(/\s+/g, '').toUpperCase());
    return out;
  }

  // METAR: aviationweather.gov JSON, newest report per airport
  function metars(arr, airports) {
    const by = {};
    (Array.isArray(arr) ? arr : []).forEach(r => { const id = r.icaoId; if (!id) return; const t = (num(r.obsTime) || 0) * 1000; if (!by[id] || t > by[id].t) by[id] = { r, t }; });
    return airports.map(a => {
      const x = by[a.icao]; if (!x) return { icao: a.icao, name: a.name, t: 0 };
      const r = x.r, vis = r.visib === '6+' || r.visib === 'P6' ? 10 : num(+r.visib) != null ? Math.min(10, Math.round(+r.visib * 1.609 * 10) / 10) : null;
      return { icao: a.icao, name: a.name, t: x.t, raw: String(r.rawOb || '').slice(0, 200), temp: num(r.temp), dewp: num(r.dewp),
        wdir: r.wdir === 'VRB' ? 'VRB' : num(r.wdir), wspd: num(r.wspd), wgst: num(r.wgst), vis, visPlus: vis === 10, qnh: num(r.altim) != null ? Math.round(r.altim) : null,
        wx: String(r.wxString || ''), cover: ((r.clouds || [])[0] || {}).cover || '', base: ((r.clouds || [])[0] || {}).base ?? null };
    });
  }

  /* opts: get(url, {type, tries}) → Promise; prev: the previous latest.json or null; by: 'github' | 'supabase';
     gdacs: GDACS event list if the caller already has it; bulletins: bulletins.json if available; log */
  async function build(opts) {
    const S = root.ATMOS_LIVE_SRC, get = opts.get, prev = opts.prev || {}, log = opts.log || (() => {}), now = Date.now();
    const out = { v: 1, at: now, by: opts.by || '' };
    const one = async (key, url) => {
      try { const j = await get(url, { tries: 2 }); out[key] = Array.isArray(j) ? j : [j]; out[key + 'At'] = Date.now(); }
      catch (e) { log(key + ' failed: ' + (e && e.message || e)); if (prev[key]) { out[key] = prev[key]; out[key + 'At'] = prev[key + 'At'] || prev.at; } }
    };
    await Promise.all([one('wx', S.wxURL()), one('sea', S.seaURL()), one('tour', S.tourURL()), one('hubs', S.hubURL())]);
    try { out.metar = metars(await get(S.metarURL(), { tries: 2 }), S.AIRPORTS); out.metarAt = Date.now(); }
    catch (e) { log('metar failed: ' + (e && e.message || e)); if (prev.metar) { out.metar = prev.metar; out.metarAt = prev.metarAt; } }

    const trop = { at: now, systems: [], jtwc: null, imd: null };
    try { trop.systems = gdacsSystems(opts.gdacs || await get('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC', { tries: 2 }), now); trop.gdacsOk = true; }
    catch (e) { log('gdacs failed: ' + (e && e.message || e)); if (prev.trop) { trop.systems = prev.trop.systems || []; trop.gdacsOk = false; } }
    try { trop.jtwc = { ok: true, at: now, items: jtwcItems(await get('https://www.metoc.navy.mil/jtwc/rss/jtwc.rss', { type: 'text', tries: 1 })) }; }
    catch (e) { log('jtwc failed: ' + (e && e.message || e)); trop.jtwc = prev.trop && prev.trop.jtwc && prev.trop.jtwc.ok ? Object.assign({}, prev.trop.jtwc, { stale: true }) : { ok: false, items: [] }; }
    const b = opts.bulletins, last = b && (b.bulletins || []).slice(-1)[0];
    if (last && last.obs) trop.imd = { obs: last.obs, end: !!last.end || (b.nat || []).some(x => x.end && (x.pub || 0) > last.obs.t), pub: last.pub || null };
    else if (prev.trop && prev.trop.imd) trop.imd = prev.trop.imd;
    out.trop = trop;
    return out;
  }

  const api = { build, basin, gdacsSystems, jtwcItems, metars };
  root.ATMOS_LATEST = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
