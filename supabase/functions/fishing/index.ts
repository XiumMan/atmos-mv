/* ATMOS // MV — fishing (Supabase Edge Function, Deno). Writes fishing.json to the public Storage bucket "atmos".
   Every address, threshold and weight comes from the Supabase tables:
     atmos_fishing_sources  where the data comes from (with its licence), switched on or off per row
     atmos_fishing_spots    the spots: official FAD positions copied from the Ministry of Fisheries lists, and any
                            spot added by hand (manual = true, never touched by the copy)
     atmos_settings 'fishing'  grid, thresholds, weights, wording
   Parts (pg_cron calls them, see supabase/migrations/20261215000000_atmos_fishing.sql):
     ?part=sync        read the ministry's FAD lists (PDF) and update atmos_fishing_spots, then build
     ?part=conditions  sea and wind forecast per half-degree square (Open-Meteo), satellite chlorophyll (NOAA, once a
                       day, shallow water masked with ETOPO depths), the moon; then build
     ?part=build       fishing.json from the tables and the last conditions (after a spot is edited)
   What is official and what is inferred is kept apart in the file: spots[].official, areas[] are estimates. */
import { getDocumentProxy } from 'npm:unpdf@0.12.1';
import { parseRows, rowsFromItems, cellOf, type Fad } from './fad-parse.ts';

type Json = Record<string, any>;
const SB_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const BUCKET = Deno.env.get('ATMOS_BUCKET') || 'atmos';
const UA = 'ATMOS-MV/8 (public, non-commercial Maldives weather site; Supabase)';
const log = (...a: unknown[]) => console.log('[fishing]', ...a);
const H = { authorization: 'Bearer ' + SB_KEY, apikey: SB_KEY };

async function get(url: string, type: 'json' | 'text' | 'bin' = 'json', ms = 40000): Promise<any> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': UA } });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160));
    return type === 'json' ? await r.json() : type === 'text' ? await r.text() : new Uint8Array(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}
async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...H, 'content-type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
async function stored(name: string): Promise<Json | null> {
  try { const r = await fetch(`${SB_URL}/storage/v1/object/public/${BUCKET}/${name}?t=${Date.now()}`); return r.ok ? await r.json() : null; } catch { return null; }
}
async function save(name: string, obj: Json, maxAge = 300) {
  const body = JSON.stringify(obj);
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${name}`, { method: 'POST', headers: { ...H, 'content-type': 'application/json', 'cache-control': 'max-age=' + maxAge, 'x-upsert': 'true' }, body });
  if (!r.ok) throw new Error(`saving ${name}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  log('saved', name, Math.round(body.length / 1024) + ' KB');
}
const setSource = (id: string, v: Json) => rest(`atmos_fishing_sources?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(v) }).catch(e => log('source status', id, String(e)));

/* ---------------- settings and sources ---------------- */
async function settings(): Promise<Json> {
  const rows = await rest('atmos_settings?select=key,value&key=in.(fishing,app)');
  const o: Json = {}; for (const r of rows || []) o[r.key] = r.value; return o;
}
async function sources(kind?: string): Promise<Json[]> {
  return (await rest('atmos_fishing_sources?select=*&enabled=eq.true&order=sort' + (kind ? '&kind=eq.' + kind : ''))) || [];
}

/* ---------------- 1. the ministry's FAD lists ---------------- */
// three readings of each row: the PDF's own order, then left to right, then right to left; the parser keeps the best
async function pdfRows(bytes: Uint8Array) {
  const doc = await getDocumentProxy(bytes), sets: string[][] = [[], [], []];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const items = (tc.items as any[]).map((it, i) => ({ str: String(it.str || ''), x: it.transform[4], y: it.transform[5], i }));
    rowsFromItems(items, p).forEach(r => sets[0].push(r.text));
    rowsFromItems(items.map(it => ({ ...it, i: it.x })), p).forEach(r => sets[1].push(r.text));
    rowsFromItems(items.map(it => ({ ...it, i: -it.x })), p).forEach(r => sets[2].push(r.text));
  }
  return sets;
}
async function sync(S: Json) {
  const out: Json[] = [];
  for (const src of await sources('fad_list')) {
    const cf = src.config || {};
    try {
      // the ministry's page lists the current PDFs; their file names change with each update
      const html: string = await get(src.url, 'text');
      const base = new URL(src.url);
      const re = new RegExp(cf.link_pattern || '\\.pdf$', 'i');
      const links = [...new Set([...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map(m => new URL(m[1].trim(), base).href).filter(u => re.test(decodeURI(u))))];
      if (!links.length) throw new Error('no PDF links on the page');
      const fads: Fad[] = [], rejected: Json[] = [], docs: Json[] = [];
      for (const url of links.slice(0, cf.max_files || 6)) {
        const sets = await pdfRows(await get(url, 'bin', 60000));
        const lines = sets.map(l => ({ l, n: parseRows(l, cf.lists || {}).fads.length })).sort((a, b) => b.n - a.n)[0].l;
        // a list's plain-number FADs belong to the list most of its rows are in
        const first = parseRows(lines, cf.lists || {});
        const counts: Record<string, number> = {}; first.fads.forEach(f => counts[f.list] = (counts[f.list] || 0) + 1);
        const main = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
        const r = parseRows(lines, cf.lists || {}, main);
        fads.push(...r.fads); rejected.push(...r.rejected.map(x => ({ ...x, file: url })));
        docs.push({ url, rows: r.fads.length, rejected: r.rejected.length, list: main || null });
        log('read', url, r.fads.length, 'FADs,', r.rejected.length, 'not used');
      }
      if (fads.length < (cf.min_rows || 20)) throw new Error(`only ${fads.length} FADs read; keeping the previous list`);
      const now = new Date().toISOString();
      const rows = fads.map(f => ({ source_id: src.id, code: f.code, kind: f.list, lat: f.lat, lon: f.lon, cell: f.cell, distance: f.distance,
        deployed_on: f.deployed_on, name_raw: f.name_raw.slice(0, 200) || null, position_note: f.note, official: true, active: true, last_seen: now }));
      // rows added by hand (manual) are never changed by the copy
      const manual = new Set(((await rest(`atmos_fishing_spots?select=code&source_id=eq.${src.id}&manual=eq.true`)) || []).map((r: Json) => r.code));
      const up = rows.filter(r => !manual.has(r.code));
      for (let i = 0; i < up.length; i += 200)
        await rest('atmos_fishing_spots?on_conflict=source_id,code', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(up.slice(i, i + 200)) });
      // a FAD no longer on the ministry's list (lost or moved) is switched off, not deleted
      const gone = await rest(`atmos_fishing_spots?source_id=eq.${src.id}&manual=eq.false&active=eq.true&last_seen=lt.${encodeURIComponent(now)}`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ active: false }) });
      await setSource(src.id, { last_ok: now, last_error: null, last_rows: up.length, last_detail: { docs, rejected: rejected.slice(0, 40), switched_off: (gone || []).map((g: Json) => g.code) } });
      out.push({ source: src.id, fads: up.length, rejected: rejected.length, switched_off: (gone || []).length });
    } catch (e) {
      log('fad list', src.id, String(e));
      await setSource(src.id, { last_error: String(e).slice(0, 300) });
      out.push({ source: src.id, error: String(e) });
    }
  }
  return out;
}

/* ---------------- 2. conditions ---------------- */
function cells(S: Json) {
  const g = S.fishing?.grid || {}, [w, s, e, n] = g.box || [72.0, -1.0, 74.5, 8.0], d = g.cell_deg || 0.5;
  const out: Json[] = [];
  for (let la = n - d / 2; la > s; la -= d) for (let lo = w + d / 2; lo < e; lo += d) out.push({ id: cellOf(la, lo), lat: +la.toFixed(3), lon: +lo.toFixed(3) });
  return out;
}
const fill = (t: string, v: Json) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

async function seaAndWind(S: Json, C: Json[]) {
  const lat = C.map(c => c.lat).join(','), lon = C.map(c => c.lon).join(',');
  const [mar] = await sources('marine'), [wnd] = await sources('wind');
  if (!mar || !wnd) throw new Error('marine or wind source missing or switched off');
  const [m, w] = await Promise.all([get(fill(mar.url, { lat, lon })), get(fill(wnd.url, { lat, lon }))]);
  const M = Array.isArray(m) ? m : [m], W = Array.isArray(w) ? w : [w];
  await Promise.all([setSource(mar.id, { last_ok: new Date().toISOString(), last_error: null, last_rows: M.length }), setSource(wnd.id, { last_ok: new Date().toISOString(), last_error: null, last_rows: W.length })]);
  return C.map((c, i) => ({ ...c, m: M[i]?.hourly || null, w: W[i]?.hourly || null }));
}

// ERDDAP griddap CSV: header line, units line, then rows. Returns [lat, lon, value][]
function griddapCsv(t: string) {
  const L = t.split('\n'), head = L[0].split(','), vi = head.length - 1, li = head.indexOf('latitude'), oi = head.indexOf('longitude');
  const out: number[][] = [];
  for (let i = 2; i < L.length; i++) { const c = L[i].split(','); if (c.length <= vi) continue; const v = parseFloat(c[vi]); if (isFinite(v)) out.push([+c[li], +c[oi], v]); }
  return { rows: out, time: (L[2] || '').split(',')[head.indexOf('time')] || null };
}
async function chlorophyll(S: Json, prev: Json | null) {
  const every = (S.fishing?.chl_every_h ?? 20) * 3600e3;
  if (prev?.chl && Date.now() - prev.chl.fetched < every) return prev.chl;
  const [src] = await sources('chlorophyll'); if (!src) return null;
  const cf = src.config || {}, [w, s, e, n] = S.fishing?.grid?.box || [72, -1, 74.5, 8];
  try {
    // shallow water (reefs and lagoons) reads falsely green from space: those pixels are left out, using ETOPO depths
    let depth: Json | null = prev?.chl?.depth || null;
    const [bat] = await sources('bathymetry');
    if (!depth && bat) {
      const d = griddapCsv(await get(fill(bat.url, { s, n, w, e }), 'text', 60000));
      depth = { step: bat.config?.step || 0.05, pts: d.rows.map(r => [+r[0].toFixed(3), +r[1].toFixed(3), Math.round(r[2])]) };
      await setSource(bat.id, { last_ok: new Date().toISOString(), last_error: null, last_rows: d.rows.length });
    }
    const dIdx = new Map<string, number>(); const st = depth?.step || 0.05;
    for (const [a, b, z] of depth?.pts || []) dIdx.set(Math.round(a / st) + ',' + Math.round(b / st), z);
    const shallow = (a: number, b: number) => {
      if (!dIdx.size) return false; const i = Math.round(a / st), j = Math.round(b / st), lim = cf.min_depth_m ?? -200;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const z = dIdx.get((i + di) + ',' + (j + dj)); if (z != null && z > lim) return true; }
      return false;
    };
    const c = griddapCsv(await get(fill(src.url, { s, n, w, e, stride: cf.stride || 3 }), 'text', 60000));
    const by: Record<string, number[]> = {}; let masked = 0;
    for (const [a, b, v] of c.rows) { if (v <= 0) continue; if (shallow(a, b)) { masked++; continue; } (by[cellOf(a, b)] ||= []).push(Math.log(v)); }
    const per: Json = {};
    for (const [k, L] of Object.entries(by)) if (L.length >= (cf.min_pixels || 4)) per[k] = +Math.exp(L.reduce((x, y) => x + y, 0) / L.length).toFixed(3);   // geometric mean
    const vals = Object.values(per).sort((a: any, b: any) => a - b) as number[];
    const median = vals.length ? vals[vals.length >> 1] : null;
    await setSource(src.id, { last_ok: new Date().toISOString(), last_error: null, last_rows: c.rows.length });
    return { fetched: Date.now(), date: c.time, median, cells: per, masked, depth, source: src.id };
  } catch (e) {
    log('chlorophyll', String(e)); await setSource(src.id, { last_error: String(e).slice(0, 300) });
    return prev?.chl || null;
  }
}

/* moon: mean synodic month from a known new moon (6 Jan 2000 18:14 UTC); good to about half a day */
function moon(ms: number) {
  const SYN = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14), age = (((ms - ref) / 864e5) % SYN + SYN) % SYN, f = age / SYN;
  const illum = (1 - Math.cos(2 * Math.PI * f)) / 2;
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  const name = names[Math.round(f * 8) % 8];
  const nextNew = ms + (SYN - age) * 864e5, nextFull = ms + (((SYN / 2 - age) % SYN + SYN) % SYN) * 864e5;
  return { age: +age.toFixed(1), fraction: +f.toFixed(3), illumination: +illum.toFixed(2), name, next_new: Math.round(nextNew), next_full: Math.round(nextFull) };
}

const ramp = (x: number | null, ok: number, no: number) => x == null ? null : x <= ok ? 1 : x >= no ? 0 : 1 - (x - ok) / (no - ok);
const mx = (a: (number | null)[]) => { const v = a.filter(x => typeof x === 'number') as number[]; return v.length ? Math.max(...v) : null; };
const r1 = (v: number | null) => v == null ? null : Math.round(v * 10) / 10;

function score(F: Json, sea: { wave: number | null; wind: number | null; gust: number | null }, chlRel: number | null) {
  const T = F.thresholds || {}, Wt = F.weights || { sea: 0.5, chl: 0.5 }, R = F.ratings || { good: 70, fair: 50 };
  const fw = ramp(sea.wave, T.wave_ok_m ?? 1.25, T.wave_no_m ?? 2.5), fv = ramp(sea.wind, T.wind_ok_kt ?? 12, T.wind_no_kt ?? 22);
  if (fw == null && fv == null) return null;
  const fs = Math.min(fw ?? 1, fv ?? 1);
  const rough = (sea.wave ?? 0) >= (T.wave_no_m ?? 2.5) || (sea.wind ?? 0) >= (T.wind_no_kt ?? 22) || (sea.gust ?? 0) >= (T.gust_no_kt ?? 30);
  const fc = chlRel == null ? null : Math.max(0, Math.min(1, 0.5 + Math.log2(chlRel) / 2));
  const s = fc == null ? fs : (Wt.sea * fs + Wt.chl * fc) / (Wt.sea + Wt.chl);
  const v = Math.round(s * 100);
  return { score: v, rating: rough ? 'rough' : v >= R.good ? 'good' : v >= R.fair ? 'fair' : 'poor', sea: +fs.toFixed(2), chl: fc == null ? null : +fc.toFixed(2) };
}

async function conditions(S: Json) {
  const prev = await stored('fishing-cond.json');
  const C = await seaAndWind(S, cells(S));
  const chl = await chlorophyll(S, prev);
  const tz = (S.app?.tz_offset_h ?? 5) * 3600, F = S.fishing || {}, [h0, h1] = F.daylight_h || [6, 18], days = F.days || 3;
  const now = Date.now() / 1000;
  const out = C.map(c => {
    const m = c.m || {}, w = c.w || {}, t: number[] = m.time || w.time || [];
    const i0 = Math.max(0, t.findIndex((x: number) => x > now - 3600));
    const at = (a: any[], i: number) => (a && typeof a[i] === 'number') ? a[i] : null;
    const nowv = { wave: at(m.wave_height, i0), swell: at(m.swell_wave_height, i0), sst: at(m.sea_surface_temperature, i0), cur: at(m.ocean_current_velocity, i0), cur_dir: at(m.ocean_current_direction, i0),
      wind: at(w.wind_speed_10m, i0), gust: at(w.wind_gusts_10m, i0), wind_dir: at(w.wind_direction_10m, i0) };
    if (nowv.wave == null && nowv.sst == null) return null;   // land or lagoon: no sea model here
    const dayList: Json[] = [];
    for (let d = 0; d < days; d++) {
      const day = Math.floor((now + tz) / 86400) + d, idx: number[] = [];
      t.forEach((x: number, i: number) => { const l = x + tz; if (Math.floor(l / 86400) === day) { const h = Math.floor((l % 86400) / 3600); if (h >= h0 && h < h1) idx.push(i); } });
      if (!idx.length) continue;
      dayList.push({ date: new Date(day * 86400e3).toISOString().slice(0, 10), wave: r1(mx(idx.map(i => at(m.wave_height, i)))), wind: r1(mx(idx.map(i => at(w.wind_speed_10m, i)))), gust: r1(mx(idx.map(i => at(w.wind_gusts_10m, i)))) });
    }
    const chlv = chl?.cells?.[c.id] ?? null, rel = chlv != null && chl?.median ? chlv / chl.median : null;
    return { id: c.id, lat: c.lat, lon: c.lon, now: Object.fromEntries(Object.entries(nowv).map(([k, v]) => [k, r1(v as number | null)])), days: dayList,
      chl: chlv, chl_rel: rel == null ? null : +rel.toFixed(2) };
  }).filter(Boolean) as Json[];
  const cond = { at: Date.now(), cells: out, chl: chl ? { ...chl, depth: undefined } : null, moon: moon(Date.now()) };
  await save('fishing-cond.json', { ...cond, chl }, 3600);
  return cond;
}

/* ---------------- 3. fishing.json ---------------- */
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function hav(a: number, b: number, c: number, d: number) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); }
function brg(a: number, b: number, c: number, d: number) { const r = Math.PI / 180, y = Math.sin((d - b) * r) * Math.cos(c * r), x = Math.cos(a * r) * Math.sin(c * r) - Math.sin(a * r) * Math.cos(c * r) * Math.cos((d - b) * r); return ((Math.atan2(y, x) / r) + 360) % 360; }

async function build(S: Json, cond?: Json | null) {
  const F = S.fishing || {};
  cond = cond || await stored('fishing-cond.json');
  const cfg = await stored('config.json');
  const places: Json[] = (cfg?.places?.[F.near_kind || 'atoll'] || []).filter((p: Json) => typeof p.lat === 'number');
  const near = (lat: number, lon: number) => {
    let b: Json | null = null; for (const p of places) { const k = hav(p.lat, p.lon, lat, lon); if (!b || k < b.km) b = { p, km: k }; }
    return b ? { name: b.p.capital || b.p.name, atoll: b.p.name, km: Math.round(b.km), dir: COMPASS[Math.round(brg(b.p.lat, b.p.lon, lat, lon) / 45) % 8] } : null;
  };
  const srcs: Json[] = (await rest('atmos_fishing_sources?select=id,name,kind,page,licence,attribution,official,enabled,last_ok,last_error,last_rows,notes&order=sort')) || [];
  const spotsRaw: Json[] = (await rest('atmos_fishing_spots?select=*&active=eq.true&order=kind,lat.desc')) || [];
  const C: Json[] = cond?.cells || [], byId = new Map(C.map(c => [c.id, c]));
  const month = new Date(Date.now() + (S.app?.tz_offset_h ?? 5) * 3600e3).getUTCMonth() + 1;
  const season = (F.seasons || []).find((s: Json) => (s.months || []).includes(month)) || null;
  const areas = C.map(c => {
    const now = score(F, c.now, c.chl_rel);
    const days = (c.days || []).map((d: Json) => ({ ...d, ...(score(F, d, c.chl_rel) || {}) }));
    const why: string[] = [];
    if (c.now.wave != null) why.push(`waves ${c.now.wave} m`);
    if (c.now.wind != null) why.push(`wind ${Math.round(c.now.wind)} kt`);
    if (c.chl_rel != null) why.push(c.chl_rel >= 1.15 ? `greener water (${c.chl_rel}× the usual here)` : c.chl_rel <= 0.85 ? `clearer, poorer water (${c.chl_rel}×)` : 'average water colour');
    const n = near(c.lat, c.lon);
    return { ...c, ...(now || {}), days, why, near: n, fads: spotsRaw.filter(s => (s.cell || cellOf(s.lat, s.lon)) === c.id).length };
  }).filter(a => a.score != null);
  const spots = spotsRaw.map(s => {
    const cell = s.cell || cellOf(s.lat, s.lon), a = areas.find(x => x.id === cell) || null;
    return { id: s.id, code: s.code, kind: s.kind, name: s.name, lat: s.lat, lon: s.lon, cell, official: s.official, source: s.source_id, distance: s.distance,
      deployed_on: s.deployed_on, note: s.position_note, manual: s.manual, near: near(s.lat, s.lon), rating: a?.rating || null, score: a?.score ?? null };
  });
  // the best areas list keeps to water within reach of an atoll (top_max_km); farther squares are still rated on the map
  const reach = F.top_max_km ?? 60;
  const top = areas.filter(a => a.rating !== 'rough' && (!a.near || a.near.km <= reach)).sort((a, b) => b.score - a.score || b.fads - a.fads).slice(0, F.top_n || 5).map(a => a.id);
  const out = {
    v: 1, at: Date.now(), conditions_at: cond?.at || null,
    note: F.note || null, kinds: F.kinds || {}, ratings: F.rating_labels || {}, thresholds: F.thresholds || {}, weights: F.weights || {},
    season, moon: { ...moon(Date.now()), note: F.moon_note || null },
    chl: cond?.chl ? { date: cond.chl.date, median: cond.chl.median, source: cond.chl.source } : null,
    sources: srcs.filter(s => s.enabled).map(({ enabled, ...s }) => s),
    spots, areas, top,
    counts: { official: spots.filter(s => s.official).length, manual: spots.filter(s => !s.official).length, areas: areas.length }
  };
  await save(F.file || 'fishing.json', out, 300);
  return out.counts;
}

/* ---------------- entry ---------------- */
Deno.serve(async req => {
  const u = new URL(req.url), part = u.searchParams.get('part') || 'build';
  const admin = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '') === SB_KEY && !!SB_KEY;
  try {
    const S = await settings();
    if (S.fishing?.enabled === false) return Response.json({ ok: true, skipped: 'fishing is switched off in atmos_settings' });
    const F = S.fishing || {};
    // anyone can ask for a refresh (pg_cron calls without a key), but not more often than the schedule needs
    const prev = await stored(F.file || 'fishing.json');
    const age = (ms: number | null | undefined) => ms ? Date.now() - ms : Infinity;
    if (part === 'sync') {
      const last = (await sources('fad_list')).map(s => s.last_ok ? Date.parse(s.last_ok) : 0).reduce((a, b) => Math.max(a, b), 0);
      if (!admin && age(last) < (F.sync_every_h ?? 20) * 3600e3) return Response.json({ ok: true, skipped: 'lists read recently' });
      const r = await sync(S); const counts = await build(S);
      return Response.json({ ok: true, sync: r, counts });
    }
    if (part === 'conditions') {
      if (!admin && age(prev?.conditions_at) < (F.conditions_every_h ?? 3) * 3600e3 - 120e3) return Response.json({ ok: true, skipped: 'conditions fresh' });
      const cond = await conditions(S); const counts = await build(S, cond);
      return Response.json({ ok: true, cells: cond.cells.length, chl: cond.chl?.date || null, counts });
    }
    if (part === 'build') {
      if (!admin && age(prev?.at) < 15e3) return Response.json({ ok: true, skipped: 'built seconds ago' });
      return Response.json({ ok: true, counts: await build(S) });
    }
    return Response.json({ ok: false, error: 'unknown part' }, { status: 400 });
  } catch (e) {
    log(part, String(e));
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
