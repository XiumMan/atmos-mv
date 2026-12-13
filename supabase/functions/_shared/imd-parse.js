/* ATMOS // MV — IMD bulletin reader, shared by the web app and the Supabase refresh function (Deno).
   Reads India Meteorological Department / RSMC New Delhi archive pages and bulletin text.
   No dependencies, no DOM: plain string parsing so it runs in browsers and in Node. */
(function (root) {
  'use strict';
  const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // IMD intensity scale (km/h, minimum of the class); codes match the app's category table
  const CATS = [['D', 31, /^depression$/i], ['DD', 50, /deep depression/i], ['CS', 62, /^cyclonic storm$/i], ['SCS', 89, /^severe cyclonic storm$/i], ['VSCS', 118, /very severe/i], ['ESCS', 167, /extremely severe/i], ['SUCS', 222, /super cyclonic/i]];
  const DIRW = { north: 'N', south: 'S', east: 'E', west: 'W', northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW' };
  const catCode = name => {   // tolerant of split words ("De pression", "Sev ere")
    const n = String(name || '').replace(/\s+/g, '').toLowerCase();
    if (/supercyclonic/.test(n)) return 'SUCS'; if (/extremelysevere/.test(n)) return 'ESCS'; if (/verysevere/.test(n)) return 'VSCS';
    if (/severecyclonic/.test(n)) return 'SCS'; if (/cyclonicstorm/.test(n)) return 'CS'; if (/deepdepression/.test(n)) return 'DD'; return 'D';
  };
  /* pdf.js text items → text. Items on one line that touch are joined without a space, so numbers
     split into several runs ("1 0 0" → "100") come back whole. */
  function joinItems(items) {
    let out = '', prev = null;
    for (const it of items || []) {
      if (!it || typeof it.str !== 'string') continue;
      const tr = it.transform || [1, 0, 0, 1, 0, 0], x = tr[4], y = tr[5], h = Math.abs(it.height || tr[3] || 10);
      if (prev) { const same = Math.abs(y - prev.y) < Math.max(2, h * .4); out += !same || prev.eol ? '\n' : (x - prev.end > Math.max(.8, h * .16) ? ' ' : ''); }
      out += it.str; prev = { y, end: x + (it.width || 0), eol: !!it.hasEOL };
    }
    return out;
  }
  const catFromW = w => { let c = 'D'; CATS.forEach(k => { if (w >= k[1]) c = k[0]; }); return c; };
  const decode = s => String(s).replace(/&amp;/g, '&').replace(/&#0*39;|&apos;/g, "'").replace(/&quot;/g, '"');

  /* Archive page (cyclone_bulletin_archive.php?id=2 national, id=1 RSMC advisories) → list of PDFs */
  function parseArchive(html, kind, since) {
    const out = [], seen = new Map(), src = String(html || '');
    const rows = src.split(/<tr[\s>]/i).slice(1);
    (rows.length ? rows : [src]).forEach(r => {
      const re = /href\s*=\s*["']([^"']+?\.pdf[^"']*)["']/gi; let m;
      const txt = r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      while ((m = re.exec(r))) {
        let url; try { url = new URL(decode(m[1]), 'https://mausam.imd.gov.in/responsive/').href; } catch (_) { continue; }
        const d = /(\d{4})-(\d\d)-(\d\d)\s+(\d{1,2}):(\d\d)\s*(AM|PM)?/i.exec(txt);
        let pub = null;
        if (d) { let h = +d[4]; if (d[6]) h = h % 12 + (/pm/i.test(d[6]) ? 12 : 0); pub = Date.UTC(+d[1], d[2] - 1, +d[3], h, +d[5]) - 5.5 * 3600e3; }   // archive dates are IST
        const f = decodeURIComponent(url.split('/').pop()); let n = null, vt = null, k;
        if (kind === 'nat') {
          if ((k = /No[_ .]*(\d+)[-_ ]+(\d{1,2})([A-Za-z]{3})(\d{4})[_ ]*(\d{2})(\d{2})\s*IST/i.exec(f))) { n = +k[1]; vt = Date.UTC(+k[4], MONS.indexOf(k[3].toLowerCase()), +k[2], +k[5], +k[6]) - 5.5 * 3600e3; }
          else if ((k = /Bulletin[_ ]*No[_ .]*(\d+)/i.exec(f))) n = +k[1];
        } else if ((k = /advisory[_ ]*No[_ .]*(\d+)[_ ]*based[_ ]*on[_ ]*(\d\d)(\d\d)[_ ]*UTC[_ ]*of[_ ]*(\d\d)[_ ]*(\d\d)[_ ]*(\d{4})/i.exec(f))) { n = +k[1]; vt = Date.UTC(+k[6], k[5] - 1, +k[4], +k[2], +k[3]); }
        const when = vt || pub || 0; if (since && when < since) continue;
        const x = { n, pub, vt, url, file: f, kind, end: /no[_ ]*cyclone/i.test(f) };
        const key = n != null ? 'n' + n : url, old = seen.get(key);
        if (!old || (x.pub || 0) > (old.pub || 0)) seen.set(key, x);   // keep a corrected re-issue
      }
    });
    seen.forEach(v => out.push(v));
    return out.sort((a, b) => (b.vt || b.pub || 0) - (a.vt || a.pub || 0));
  }

  /* Text of one bulletin (from pdf.js) → { id, label, obs, fc } or null */
  const CATW = '(SuperCyclonicStorm|ExtremelySevereCyclonicStorm|VerySevereCyclonicStorm|SevereCyclonicStorm|CyclonicStorm|DeepDepression|Depression)';
  /* Text of one bulletin → { id, label, obs, fc } or null.
     Numbers are read from a copy with every space removed: IMD PDFs often split digits ("0 8 30", "1. 6 /76. 1"),
     and the bulletin format (dd.mm.yy/hhmm  lat.d/lon.d  a-b gusting to g  Category) stays unambiguous without spaces. */
  function parseBulletinText(raw, kind, meta) {
    const sp = String(raw || '').replace(/[º˚]/g, '°').replace(/\s+/g, ' '), ds = sp.replace(/[\s|]+/g, '');
    const c = /cent(?:ered|red|erd)at(\d{4})(?:hours?|hrs\.?)?(IST|UTC)of(?:today|yesterday)?,?(?:the)?(\d{1,2})(?:st|nd|rd|th)?([A-Za-z]+?),?(\d{4}),?.{0,320}?lat(?:itude|\.)?(-?\d{1,2}(?:\.\d{1,2})?)°?([NS])?.{0,40}?long(?:itude|\.)?(\d{2,3}(?:\.\d{1,2})?)°?E/i.exec(ds);
    if (!c) return null;
    const mo = MONS.indexOf(c[4].slice(0, 3).toLowerCase()); if (mo < 0) return null;
    const tObs = Date.UTC(+c[5], mo, +c[3], +c[1].slice(0, 2), +c[1].slice(2)) - (/ist/i.test(c[2]) ? 5.5 : 0) * 3600e3;
    const lat = Math.abs(+c[6]) * (/s/i.test(c[7] || '') || +c[6] < 0 ? -1 : 1), lon = +c[8];
    if (!isFinite(tObs) || !isFinite(lat) || !isFinite(lon) || lon < 30 || lon > 120 || Math.abs(lat) > 35) return null;
    const hz = /Date\/?Time\(?(IST|UTC)/i.exec(ds), off = hz ? (/ist/i.test(hz[1]) ? 5.5 : 0) : (kind === 'nat' ? 5.5 : 0);
    // forecast table: cut the text at every date token, then read each row
    const rows = [], starts = []; const dre = /(\d\d)\.(\d\d)\.(\d\d)\/(\d{4})/g; let m;
    while ((m = dre.exec(ds))) starts.push(m.index);
    const rre = new RegExp('^(\\d\\d)\\.(\\d\\d)\\.(\\d\\d)/(\\d{4})(-?\\d{1,2}\\.\\d)/(\\d{2,3}\\.\\d)(\\d{2,3})-(\\d{2,3})gusting(?:to)?(\\d{2,3})' + CATW + '?', 'i');
    starts.forEach((s0, i) => {
      const r = rre.exec(ds.slice(s0, starts[i + 1] || s0 + 160)); if (!r) return;
      const tt = Date.UTC(2000 + +r[3], r[2] - 1, +r[1], +r[4].slice(0, 2), +r[4].slice(2)) - off * 3600e3;
      if (isFinite(tt) && !rows.some(q => q.t === tt)) rows.push({ t: tt, lat: +r[5], lon: +r[6], w: [+r[7], +r[8]], g: +r[9], cat: r[10] ? catCode(r[10]) : catFromW((+r[7] + +r[8]) / 2) });
    });
    rows.sort((a, b) => a.t - b.t);
    const r0 = rows.find(r => Math.abs(r.t - tObs) < 3600e3);
    let cat = r0 && r0.cat, w = r0 ? r0.w : null, g = r0 ? r0.g : null;
    if (!cat) { const k = new RegExp('intensified(?:further)?into(?:a)?' + CATW, 'i').exec(ds) || new RegExp('(?:the|over)' + CATW, 'i').exec(ds); cat = k ? catCode(k[1]) : (w ? catFromW((w[0] + w[1]) / 2) : 'D'); }
    if (!w) { const k = /maximumsustained(?:surface)?windspeed(?:is|of)?(?:about)?(\d{2,3})-(\d{2,3})kmphgusting(?:to)?(\d{2,3})/i.exec(ds); if (k) { w = [+k[1], +k[2]]; g = +k[3]; } }
    const obs = { t: tObs, lat, lon, cat, w, g };
    const mv = /moved([a-z-]+?)wards?(?:with)?(?:a|the)?speedof(\d{1,2})km/i.exec(ds);
    if (mv) obs.mv = `${mv[1].toLowerCase().split('-').map(x => DIRW[x] || x).join('')} ${mv[2]} km/h`;
    const pr = /centralpressure(?:is|of|was)?(?:about)?(\d{3,4})hPa/i.exec(ds); if (pr) obs.p = +pr[1];
    const cr = /((?:[^.]|\.(?=\s?\d)){0,70}cross(?:es|ing)?\s+(?:the\s+)?Maldives(?:[^.]|\.(?=\s?\d)){0,280}\.)/i.exec(sp);
    if (cr) obs.note = 'Forecast: ' + cr[1].trim().replace(/^[,;\s]*(?:and\s+)?(?:it\s+is\s+)?(?:very\s+)?(?:likely\s+to\s+)?/i, '').replace(/\s+-\s+/g, '-').replace(/\.$/, '');
    const nb = meta && meta.n != null ? meta.n : +((/BULLETINNO\.?(\d+)/i.exec(ds) || [])[1]) || null;
    if (nb == null) return null;
    const b = { id: (kind === 'nat' ? 'imd' : 'adv') + nb, label: kind === 'nat' ? `IMD No. ${nb}` : `RSMC Adv. ${nb}`, auto: true, src: meta && meta.url, obs };
    const fc = rows.filter(r => r.t > tObs + 30 * 60e3); if (fc.length) b.fc = fc;
    return b;
  }

  const api = { parseArchive, parseBulletinText, joinItems, catCode, catFromW };
  root.ATMOS_IMD = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
