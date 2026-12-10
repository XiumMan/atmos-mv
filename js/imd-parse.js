/* ATMOS // MV — IMD bulletin reader, shared by the web app and the GitHub Action (Node).
   Reads India Meteorological Department / RSMC New Delhi archive pages and bulletin text.
   No dependencies, no DOM: plain string parsing so it runs in browsers and in Node. */
(function (root) {
  'use strict';
  const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // IMD intensity scale (km/h, minimum of the class); codes match the app's category table
  const CATS = [['D', 31, /^depression$/i], ['DD', 50, /deep depression/i], ['CS', 62, /^cyclonic storm$/i], ['SCS', 89, /^severe cyclonic storm$/i], ['VSCS', 118, /very severe/i], ['ESCS', 167, /extremely severe/i], ['SUCS', 222, /super cyclonic/i]];
  const CATRE = '(Super Cyclonic Storm|Extremely Severe Cyclonic Storm|Very Severe Cyclonic Storm|Severe Cyclonic Storm|Cyclonic Storm|Deep Depression|Depression)';
  const DIRW = { north: 'N', south: 'S', east: 'E', west: 'W', northeast: 'NE', northwest: 'NW', southeast: 'SE', southwest: 'SW' };
  const catCode = name => { const n = String(name || '').trim(); for (let i = CATS.length - 1; i >= 0; i--) if (CATS[i][2].test(n)) return CATS[i][0]; return 'D'; };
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
  function parseBulletinText(raw, kind, meta) {
    const t = String(raw || '').replace(/\s+/g, ' ').replace(/[º˚]/g, '°');
    const c = /cent(?:ered|red|erd)\s+at\s+(\d{4})\s*(?:hours?|hrs\.?)?\s*(IST|UTC)\s+of\s+(?:today|yesterday)?,?\s*(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4}).{0,300}?Lat(?:itude)?\.?\s*(-?[\d.]+)\s*°?\s*([NS])?.{0,40}?Long(?:itude)?\.?\s*([\d.]+)\s*°?\s*E/i.exec(t);
    if (!c) return null;
    const mo = MONS.indexOf(c[4].slice(0, 3).toLowerCase()); if (mo < 0) return null;
    const tObs = Date.UTC(+c[5], mo, +c[3], +c[1].slice(0, 2), +c[1].slice(2)) - (/ist/i.test(c[2]) ? 5.5 : 0) * 3600e3;
    const lat = Math.abs(+c[6]) * (/s/i.test(c[7] || '') || +c[6] < 0 ? -1 : 1), lon = +c[8];
    if (!isFinite(tObs) || !isFinite(lat) || !isFinite(lon) || lon < 30 || lon > 120 || Math.abs(lat) > 35) return null;
    const hz = /Date\s*\/?\s*Time\s*\(?\s*(IST|UTC)/i.exec(t), off = hz ? (/ist/i.test(hz[1]) ? 5.5 : 0) : (kind === 'nat' ? 5.5 : 0);
    const rows = [], re = new RegExp('(\\d\\d)\\.(\\d\\d)\\.(\\d\\d)\\s*/\\s*(\\d{4})\\s*\\|?\\s*(-?[\\d.]+)\\s*/\\s*([\\d.]+)\\s*\\|?\\s*(\\d+)\\s*-\\s*(\\d+)\\s*gusting\\s*to\\s*(\\d+)\\s*\\|?\\s*' + CATRE + '?', 'gi'); let m;
    while ((m = re.exec(t))) {
      const tt = Date.UTC(2000 + +m[3], m[2] - 1, +m[1], +m[4].slice(0, 2), +m[4].slice(2)) - off * 3600e3;
      if (isFinite(tt) && !rows.some(r => r.t === tt)) rows.push({ t: tt, lat: +m[5], lon: +m[6], w: [+m[7], +m[8]], g: +m[9], cat: m[10] ? catCode(m[10]) : catFromW((+m[7] + +m[8]) / 2) });
    }
    rows.sort((a, b) => a.t - b.t);
    const r0 = rows.find(r => Math.abs(r.t - tObs) < 3600e3);
    let cat = r0 && r0.cat, w = r0 ? r0.w : null, g = r0 ? r0.g : null;
    if (!cat) { const k = new RegExp('intensified\\s+into\\s+(?:a\\s+)?' + CATRE, 'i').exec(t) || new RegExp(CATRE + '\\s*(?:\\(|["“])?\\s*[A-Z][a-z]+', '').exec(t) || new RegExp(CATRE, 'i').exec(t); cat = k ? catCode(k[1]) : 'D'; }
    if (!w) { const k = /maximum\s+sustained\s+(?:surface\s+)?wind\s+speed\s+(?:is\s+|of\s+)?(?:about\s+)?(\d+)\s*-\s*(\d+)\s*kmph\s+gusting\s+to\s+(\d+)/i.exec(t); if (k) { w = [+k[1], +k[2]]; g = +k[3]; } }
    const obs = { t: tObs, lat, lon, cat, w, g };
    const mv = /moved\s+([a-z-]+?)\s*wards?\s+with\s+(?:a\s+|the\s+)?speed\s+of\s+(\d+)\s*km/i.exec(t);
    if (mv) obs.mv = `${mv[1].toLowerCase().split('-').map(x => DIRW[x] || x).join('')} ${mv[2]} km/h`;
    const pr = /central\s+pressure\s+(?:is|of|was)?\s*(?:about\s+)?(\d{3,4})\s*hPa/i.exec(t); if (pr) obs.p = +pr[1];
    const cr = /((?:[^.]|\.(?=\d)){0,70}cross(?:es|ing)?\s+(?:the\s+)?Maldives(?:[^.]|\.(?=\d)){0,260}\.)/i.exec(t);
    if (cr) obs.note = 'Forecast: ' + cr[1].trim().replace(/^(?:it\s+is\s+)?(?:very\s+)?(?:likely\s+to\s+)?/i, '').replace(/\.$/, '');
    const nb = meta && meta.n != null ? meta.n : +((/BULLETIN\s*NO\.?\s*(\d+)/i.exec(t) || [])[1]) || null;
    if (nb == null) return null;
    const b = { id: (kind === 'nat' ? 'imd' : 'adv') + nb, label: kind === 'nat' ? `IMD No. ${nb}` : `RSMC Adv. ${nb}`, auto: true, src: meta && meta.url, obs };
    const fc = rows.filter(r => r.t > tObs + 30 * 60e3); if (fc.length) b.fc = fc;
    return b;
  }

  const api = { parseArchive, parseBulletinText, catCode, catFromW };
  root.ATMOS_IMD = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
