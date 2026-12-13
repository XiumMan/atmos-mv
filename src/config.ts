/* ATMOS // MV — the app's settings and lists (places, thresholds, TV scenes, ticker, emergency numbers, news sources,
   nakaiy calendar…). They live in Supabase tables; the refresh function turns them into config.json in the public
   Storage bucket, which is read here before any of the app's scripts run (window.ATMOS_CFG).
   If Supabase can't be reached: the last copy this browser saw, else the copy taken when the site was built. */
import FALLBACK from 'virtual:atmos-config';

type Cfg = Record<string, any>;
const KEY = 'atmos_cfg';
const BASE = (import.meta.env.VITE_DATA_URL || '').trim().replace(/\/?$/, '/');

async function fetchCfg(ms = 6000): Promise<Cfg | null> {
  if (!BASE || BASE === '/' || !/^https?:$/.test(location.protocol)) return null;
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(BASE + 'config.json?t=' + Math.floor(Date.now() / 60e3), { signal: c.signal, cache: 'no-cache' });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.places ? j : null;
  } catch { return null; }
  finally { clearTimeout(t); }
}
function cached(): Cfg | null {
  try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); return j && j.places ? j : null; } catch { return null; }
}

export const ready: Promise<Cfg> = (async () => {
  let cfg = await fetchCfg(), from = 'supabase';
  if (cfg) { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage full or off */ } }
  else { const c = cached(); cfg = c && (c.at || 0) >= ((FALLBACK as Cfg).at || 0) ? c : (FALLBACK as Cfg); from = cfg === c ? 'saved copy' : 'built-in copy'; }
  (cfg as Cfg).loadedFrom = from;
  window.ATMOS_CFG = cfg as Cfg;
  return cfg as Cfg;
})();
