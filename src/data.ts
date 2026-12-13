/* ATMOS // MV — where the app reads its prepared data (live.json, gdacs.json, feeds.json, bulletins.json, grids.json, islands.json).
   1. the Supabase Storage bucket, refreshed every few minutes by the Edge Function (VITE_DATA_URL)
   2. the site's own data/ folder (present on the GitHub Pages build)
   3. a mirror, by default the GitHub Pages site's data/ folder (VITE_DATA_MIRROR)
   If none answers, the app's own direct requests to Open-Meteo, IMD and GDACS take over, as before. */

type Data = Record<string, unknown> & { at?: number };

const clean = (u?: string) => (u && u.trim() ? u.trim().replace(/\/?$/, '/') : '');
const SOURCES = [clean(import.meta.env.VITE_DATA_URL), 'data/', clean(import.meta.env.VITE_DATA_MIRROR)]
  .filter((u, i, a) => u && a.indexOf(u) === i);
const FRESH = 45 * 60e3;          // a copy this new is used without asking the next source
const missing = new Set<string>(); // source+name pairs that answered 404 this session

async function fetchJSON(url: string, ms = 12000): Promise<Data | null> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-cache' });
    if (!r.ok) { if (r.status === 404 || r.status === 400) missing.add(url.split('?')[0]); return null; }
    const j = await r.json();
    return j && typeof j === 'object' ? (j as Data) : null;
  } catch { return null; }
  finally { clearTimeout(t); }
}

async function get(name: string, maxAge?: number): Promise<Data | null> {
  if (!/^https?:$/.test(location.protocol)) return null;
  const stamp = Math.floor(Date.now() / 60e3);   // a new address each minute, so no cache keeps an old copy for long
  let best: Data | null = null;
  for (const base of SOURCES) {
    const url = base + name;
    if (missing.has(url)) continue;
    const j = await fetchJSON(url + '?t=' + stamp);
    if (!j) continue;
    const age = j.at ? Date.now() - j.at : Infinity;
    if (maxAge && age > maxAge) continue;
    if (!best || (j.at || 0) > (best.at || 0)) best = j;
    if (age < FRESH) break;
  }
  return best;
}

window.ATMOS_DATA = { get, sources: SOURCES };
export {};
