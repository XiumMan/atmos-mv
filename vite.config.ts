/* ATMOS // MV — Vite build for the dashboard (index.html) and the TV page (live.html).
   The app is still the classic scripts in js/ (they share top-level names). For the build they are joined, in the
   same order index.html / live.html list them, into one module per page, so nothing about how they talk changes. */
import { defineConfig, loadEnv, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const BUILD = process.env.ATMOS_BUILD || Date.now().toString(36);
const VERCEL_HOST = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
const SITE = (process.env.SITE_URL || (VERCEL_HOST ? 'https://' + VERCEL_HOST : '')).replace(/\/?$/, '/');
const LEGACY: Record<string, string[]> = {
  dashboard: ['imd-parse', '01-core', '02-map', '03-weather', '04-panels', 'clouds', 'city3d', '05-loop-feed', '06-history', '07-modes', '08-ui', '09-replay', '10-fishing', '11-app'],
  live: ['suncalc', 'live-src', 'live-music', 'live-song', 'live-fish', 'city3d', 'live']
};
const STATIC = ['manifest.webmanifest', 'live.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.ico', 'og.png', 'sw.js', 'robots.txt', 'sitemap.xml',
  'audio/envaguvee_loop.mp3',   // the live channel's song, loaded by path from js/live-song.js
  // cloud sprites rendered in Blender (scripts/blender/clouds.py), loaded by the TV's 3D island stops
  ...['cu1', 'cu2', 'cu3', 'cu4', 'cb1', 'cb2', 'cb3', 'fw1', 'fw2', 'fw3', 'fw4'].map(n => `img/clouds/${n}.webp`),
  ...['palm1', 'palm2', 'palm3', 'palm4', 'tree1', 'tree2'].map(n => `img/trees/${n}.webp`),
  // the swell scene's shore cut-away (scripts/blender/shore.py)
  'img/shore/shore.webp', 'img/shore/shore_front.webp', 'img/shore/shore.json',
  // Greater Malé in 3D (scripts/city/build_city.py), read by js/city3d.js on the TV and the dashboard map
  'city/greater-male.json', 'city/greater-male.bin', 'city/greater-male.bin.gz'];
const KEEP = 'https://atmos.keep/';   // an external-looking prefix, which Vite leaves alone
const sub = (t: string) => t.replace(/__SITE_URL__/g, SITE === '/' ? '' : SITE).replace(/__BUILD__/g, BUILD);

function atmos(): Plugin {
  const V = 'virtual:legacy/';
  return {
    name: 'atmos-legacy',
    resolveId(id) { if (id.startsWith(V)) return '\0' + id; },
    load(id) {
      if (!id.startsWith('\0' + V)) return;
      const files = LEGACY[id.slice(V.length + 1)];
      if (!files) throw new Error('unknown legacy bundle ' + id);
      return files.map(f => {
        const p = path.join(ROOT, 'js', f + '.js');
        this.addWatchFile(p);
        return `// ---- js/${f}.js\n` + sub(fs.readFileSync(p, 'utf8'));
      }).join('\n;\n') + '\nexport {};\n';
    },
    // 'pre': swap the classic script tags for the module entry. The manifest and icons keep their plain names at the
    // site root (the manifest's own links are relative to it), so they are hidden from Vite's asset hashing until 'post'.
    transformIndexHtml: {
      order: 'pre',
      handler: html => sub(html
        .replace(/<!--vite:remove-->[\s\S]*?<!--\/vite:remove-->\n?/g, '')
        .replace(/<!--vite:entry (\S+)-->/g, '<script type="module" src="$1"></script>')
        .replace(/(href|src)="(manifest\.webmanifest|live\.webmanifest|icon\.svg|icon-192\.png|apple-touch-icon\.png|favicon\.ico)"/g, '$1="' + KEEP + '$2"'))
    }
  };
}
// virtual:atmos-config: the settings copy built into the site, used only when Supabase's config.json can't be read.
// Taken from Supabase at build time (VITE_DATA_URL + config.json), else from supabase/seed/atmos-config.json.
function configCopy(env: Record<string, string>): Plugin {
  const ID = 'virtual:atmos-config';
  return {
    name: 'atmos-config',
    resolveId(id) { if (id === ID) return '\0' + ID; },
    async load(id) {
      if (id !== '\0' + ID) return;
      const base = (env.VITE_DATA_URL || '').trim().replace(/\/?$/, '/');
      let cfg: unknown = null;
      if (base !== '/') {
        try {
          const r = await fetch(base + 'config.json?t=' + Date.now(), { signal: AbortSignal.timeout(15000) });
          const j = r.ok ? await r.json() : null; if (j && j.places) cfg = j;
        } catch { /* offline build */ }
      }
      if (!cfg) { const p = path.join(ROOT, 'supabase/seed/atmos-config.json'); this.addWatchFile(p); cfg = { ...JSON.parse(fs.readFileSync(p, 'utf8')), at: 0, src: 'seed' }; }
      console.log('[atmos-config] built-in copy from', (cfg as { src?: string }).src || 'supabase');
      return 'export default ' + JSON.stringify(cfg) + ';';
    }
  };
}
function keepNames(): Plugin {
  return { name: 'atmos-keep-names', transformIndexHtml: { order: 'post', handler: html => html.split(KEEP).join('') } };
}
function statics(): Plugin {
  return {
    name: 'atmos-static',
    generateBundle() {
      for (const f of STATIC) {
        const p = path.join(ROOT, f);
        if (!fs.existsSync(p)) continue;
        const text = /\.(js|xml|txt|webmanifest)$/.test(f);
        this.emitFile({ type: 'asset', fileName: f, source: text ? sub(fs.readFileSync(p, 'utf8')) : fs.readFileSync(p) });
      }
      // the starting settings, read by the Supabase refresh function only while its tables are missing
      this.emitFile({ type: 'asset', fileName: 'atmos-seed.json', source: JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase/seed/atmos-config.json'), 'utf8'))) });
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD, at: Date.now() }) });
      this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
    }
  };
}

// The TV's moon and sun pictures, fetched when the site is built (all public domain):
//  - moon: the CGI Moon Kit colour map (2025) and its 8-bit LOLA height map (craters, maria, mountains),
//    NASA's Scientific Visualization Studio, https://svs.gsfc.nasa.gov/4720
//  - sun: the latest SDO/HMI continuum picture, courtesy of NASA/SDO and the AIA, EVE, and HMI science teams
// Each picture is tried a few times, then from the backup copies of the site (GitHub Pages, then the live Vercel site),
// so a NASA outage during a build doesn't ship a plain moon. With nothing at all, the TV draws a plain moon or sun.
const MIRRORS = ['https://xiumman.github.io/atmos-mv/', 'https://atmos-mv.vercel.app/'];
const SPACE: Record<string, string> = {
  'img/space/moon.jpg': 'https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_2k.jpg',
  'img/space/moon_height.jpg': 'https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/ldem_3_8bit.jpg',
  'img/space/sun.jpg': 'https://sdo.gsfc.nasa.gov/assets/img/latest/latest_512_HMIIC.jpg'
};
async function getJpeg(url: string, tries: number): Promise<Buffer | null> {
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise(r => setTimeout(r, 4000 * i));
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'atmos-mv build' } });
      const b = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
      if (b && b.length > 10000 && b[0] === 0xff && b[1] === 0xd8) return b;
      console.warn('[atmos-space]', url, 'not fetched:', r.status);
      if (r.status === 404) return null;
    } catch (e) { console.warn('[atmos-space]', url, 'not fetched:', String(e)); }
  }
  return null;
}
function space(): Plugin {
  return {
    name: 'atmos-space',
    async generateBundle() {
      await Promise.all(Object.entries(SPACE).map(async ([f, url]) => {
        const local = path.join(ROOT, f);   // a copy in the repo, if someone put one there, wins (for offline builds)
        let buf: Buffer | null = fs.existsSync(local) ? fs.readFileSync(local) : null, from = buf ? 'repo' : url;
        if (!buf) buf = await getJpeg(url, 3);
        // the sun changes every day, so an old copy is only a last resort; the moon never changes
        for (const m of MIRRORS) { if (buf) break; from = m + f; buf = await getJpeg(from, 2); }
        if (buf) { this.emitFile({ type: 'asset', fileName: f, source: buf }); console.log('[atmos-space]', f, buf.length, 'bytes from', from); }
        else console.warn('[atmos-space]', f, 'missing: the TV will draw a plain one');
      }));
    }
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: false,
  plugins: [atmos(), configCopy(loadEnv(mode, ROOT, 'VITE_')), keepNames(), statics(), space()],
  build: {
    outDir: process.env.VITE_OUT || '_site',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: { input: { index: path.join(ROOT, 'index.html'), live: path.join(ROOT, 'live.html') } }
  },
  server: { port: 5173 }
}));
