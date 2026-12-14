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
  dashboard: ['imd-parse', '01-core', '02-map', '03-weather', '04-panels', 'clouds', '05-loop-feed', '06-history', '07-modes', '08-ui', '09-replay'],
  live: ['live-src', 'live-music', 'live-song', 'live']
};
const STATIC = ['manifest.webmanifest', 'live.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'og.png', 'sw.js', 'robots.txt', 'sitemap.xml',
  'audio/envaguvee_loop.mp3',   // the live channel's song, loaded by path from js/live-song.js
  // cloud sprites rendered in Blender (scripts/blender/clouds.py), loaded by the TV's 3D island stops
  ...['cu1', 'cu2', 'cu3', 'cu4', 'cb1', 'cb2', 'cb3', 'fw1', 'fw2', 'fw3', 'fw4'].map(n => `img/clouds/${n}.webp`),
  ...['palm1', 'palm2', 'palm3', 'palm4', 'tree1', 'tree2'].map(n => `img/trees/${n}.webp`),
  // the swell scene's shore cut-away (scripts/blender/shore.py)
  'img/shore/shore.webp', 'img/shore/shore_front.webp', 'img/shore/shore.json'];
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
        .replace(/href="(manifest\.webmanifest|live\.webmanifest|icon\.svg|icon-192\.png)"/g, 'href="' + KEEP + '$1"'))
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

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: false,
  plugins: [atmos(), configCopy(loadEnv(mode, ROOT, 'VITE_')), keepNames(), statics()],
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
