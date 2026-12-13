/* ATMOS // MV — Track, audit log, official bulletins, cameras.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   15b. STORM TRACK, CATEGORY HISTORY & AUDIT LOG
   ===================================================================== */
let AUTO = store.get('atmos_audit', []), logFilter = 'all', LOGTXT = '';
function pushAuto(e, key) {
  if (AUTO.some(x => x.key === key)) return;
  AUTO.unshift({ ...e, key, at: Date.now() }); AUTO = AUTO.slice(0, 150); store.set('atmos_audit', AUTO);
  if (st.tab === 'track') renderLog();
}
const fmtDay = t => { const d = new Date(t + 5 * 3600e3); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const llTxt = p => `${Math.abs(p.lat).toFixed(1)}°${p.lat < 0 ? 'S' : 'N'} ${p.lon.toFixed(1)}°E`;
const ptsOf = b => [b.obs, ...(b.fc || []).filter(p => p.t > b.obs.t)];
const firstCat = (PTS, code) => { const r = catRank(code), q = PTS.find(p => catRank(p.cat) >= r); return q ? q.t : null; };
const peakPt = PTS => PTS.reduce((b, p) => ((p.w ? p.w[1] : 0) > (b.w ? b.w[1] : 0) ? p : b), PTS[0]);
const hDiff = (a, b) => { const h = Math.round((a - b) / 3600e3); return h === 0 ? 'same time' : `${Math.abs(h)} h ${h < 0 ? 'earlier' : 'later'}`; };
function scanPts(PTS, from) {
  const end = PTS[PTS.length - 1].t; let o = null, c = null, min = { d: Infinity, t: null };
  for (let t = Math.max(from, PTS[0].t); t <= end; t += 10 * 60e3) {
    const p = trkAt(PTS, t), d = hav(p.lat, p.lon, MALE.lat, MALE.lon);
    if (d < min.d) min = { d, t }; if (o == null && d <= S.outer) o = t; if (c == null && d <= S.core) c = t;
  }
  return { o, c, min };
}
function compareFc(nb, ob) {   // what changed from one forecast bulletin to the next
  const N = ptsOf(nb), O = ptsOf(ob), from = nb.obs.t, out = [];
  if (from >= O[0].t && from <= O[O.length - 1].t) {
    const ex = trkAt(O, from), err = hav(ex.lat, ex.lon, nb.obs.lat, nb.obs.lon);
    out.push(`Centre was ${Math.round(err)} km ${compass(brg(ex.lat, ex.lon, nb.obs.lat, nb.obs.lon))} of where ${ob.label} expected it.`);
    const rn = catRank(nb.obs.cat), ro = catRank(ex.cat);
    if (rn > ro) out.push(`Already a ${catOf(nb.obs.cat).name}: ahead of ${ob.label}, which had a ${catOf(ex.cat).name} at this time.`);
    else if (rn < ro) out.push(`Still a ${catOf(nb.obs.cat).name}: behind ${ob.label}, which expected a ${catOf(ex.cat).name}.`);
  }
  ['CS', 'SCS', 'VSCS'].forEach(code => {
    if (BUL.some(b => b.obs.t < from && catRank(b.obs.cat) >= catRank(code))) return;   // already reached before this bulletin
    const tn = firstCat(N, code), to = firstCat(O, code), nm = catOf(code).name; if (tn == null && to == null) return;
    if (tn != null && to != null) { if (Math.abs(tn - to) >= 3600e3) out.push(`${nm} from ${fmtMVT(tn)} (was ${fmtMVT(to)}, ${hDiff(tn, to)}).`); }
    else if (tn != null) out.push(`${nm} now expected from ${fmtMVT(tn)}; ${ob.label} did not forecast it.`);
    else out.push(`${nm} no longer forecast (${ob.label} had it from ${fmtMVT(to)}).`);
  });
  const pn = peakPt(N), po = peakPt(O);
  if (pn.w && po.w && (pn.w[1] !== po.w[1] || catRank(pn.cat) !== catRank(po.cat))) out.push(`Peak ${catOf(pn.cat).c} ${pn.w[0]}–${pn.w[1]} km/h (was ${catOf(po.cat).c} ${po.w[0]}–${po.w[1]} km/h).`);
  const sn = scanPts(N, from), so = scanPts(O, from);
  if (isFinite(sn.min.d) && isFinite(so.min.d)) out.push(`Closest to Malé ${Math.round(sn.min.d)} km at ${fmtMVT(sn.min.t)} (was ${Math.round(so.min.d)} km at ${fmtMVT(so.min.t)}).`);
  if (sn.c || so.c) out.push(`Core reaches Malé ${sn.c ? fmtMVT(sn.c) : 'not on track'} (was ${so.c ? fmtMVT(so.c) : 'not on track'}${sn.c && so.c ? ', ' + hDiff(sn.c, so.c) : ''}).`);
  return out;
}
function buildLog() {
  const E = [], now = Date.now();
  BUL.forEach((b, i) => {
    const o = b.obs, d = Math.round(hav(o.lat, o.lon, MALE.lat, MALE.lon));
    E.push({ t: o.t, type: 'observed', off: !b.user, title: `${b.label} · ${catOf(o.cat).name}`, color: CAT_COLOR(o.cat), del: b.user ? b.id : null,
      lines: [`${llTxt(o)} · ${d} km ${compass(brg(MALE.lat, MALE.lon, o.lat, o.lon))} of Malé`, [o.w ? windTxt(o) : '', o.p ? o.p + ' hPa' : '', o.mv ? 'moving ' + o.mv : ''].filter(Boolean).join(' · '), o.est ? 'Centre position estimated (not captured from the bulletin)' : '', o.note || '', b.note ? `Source note: ${b.note}` : '', b.user ? 'Logged by you' : b.auto ? 'Read automatically from the IMD PDF' : ''].filter(Boolean) });
    const prev = BUL[i - 1];
    if (!prev) E.push({ t: o.t, type: 'category', off: !b.user, title: `Formed as a ${catOf(o.cat).name}`, lines: [llTxt(o)], color: CAT_COLOR(o.cat) });
    else if (catRank(o.cat) !== catRank(prev.obs.cat)) {
      const up = catRank(o.cat) > catRank(prev.obs.cat);
      E.push({ t: o.t, type: 'category', off: !b.user, title: `${up ? '▲ Upgraded' : '▼ Downgraded'}: ${catOf(prev.obs.cat).name} → ${catOf(o.cat).name}`, lines: [`${b.label} · ${llTxt(o)}`, o.note || ''].filter(Boolean), color: CAT_COLOR(o.cat) });
    }
    if (b.fc && b.fc.length) {
      const ob = BUL.slice(0, i).reverse().find(x => x.fc && x.fc.length);
      E.push({ t: o.t + 1, type: 'revision', off: !b.user, title: ob ? `Forecast revised · ${b.label} vs ${ob.label}` : `First forecast track · ${b.label}`, color: '#38bdf8', lines: ob ? compareFc(b, ob) : [`${b.fc.length} forecast points to ${fmtMVT(b.fc[b.fc.length - 1].t)}`] });
    }
  });
  const T = TRACK;   // upcoming items from the current forecast
  for (let i = 1; i < T.length; i++) if (T[i].t > now && catRank(T[i].cat) !== catRank(T[i - 1].cat)) {
    const up = catRank(T[i].cat) > catRank(T[i - 1].cat);
    E.push({ t: T[i].t, type: 'category', fut: true, title: `${up ? '▲ Forecast to strengthen to' : '▼ Forecast to weaken to'} ${T[i].cat}`, lines: [`${llTxt(T[i])} · ${windTxt(T[i])}`, `${FCB.label} forecast`], color: CAT_COLOR(T[i].cat) });
  }
  if (IMP) {
    const at = h => lastRefresh + h * 3600e3, how = IMP.mode === 'track' ? 'Along the bulletin track' : 'Straight-line motion from your fix';
    if (IMP.outer && IMP.outer[0] > 0) E.push({ t: at(IMP.outer[0]), type: 'forecast', fut: true, title: `Outer bands (${S.outer} km) reach Malé`, lines: [how], color: '#fbbf24' });
    if (IMP.core && IMP.core[0] > 0) E.push({ t: at(IMP.core[0]), type: 'forecast', fut: true, title: `Core (${S.core} km) reaches Malé`, lines: [how], color: '#fb7185' });
    if (IMP.tc > 0) E.push({ t: at(IMP.tc), type: 'forecast', fut: true, title: `Closest approach · ${Math.round(IMP.dc)} km from Malé`, lines: [how], color: '#38bdf8' });
  }
  const L = T[T.length - 1];
  if (L.t > now) E.push({ t: L.t, type: 'forecast', fut: true, title: `Forecast ends · ${L.cat}`, lines: [`${llTxt(L)} · ${Math.round(hav(L.lat, L.lon, MALE.lat, MALE.lon))} km from Malé`], color: CAT_COLOR(L.cat) });
  AUTO.forEach(a => E.push({ t: a.t, type: 'live', off: a.type === 'official' || a.type === 'gdacs', sub: a.type === 'user' ? 'YOU' : a.type === 'gdacs' ? 'GDACS' : a.type === 'official' ? 'OFFICIAL · AUTO' : 'MODELS', title: a.title, lines: a.detail ? [a.detail] : [], color: a.type === 'user' ? '#a78bfa' : a.type === 'official' ? '#f472b6' : '#34d399' }));
  return E;
}
function renderLog() {
  const E = buildLog(), now = Date.now(), f = logFilter;
  const keep = e => f === 'all' || (f === 'forecast' ? e.fut : f === 'official' ? e.off : f === 'live' ? (e.type === 'live' && !e.off) || e.sub === 'YOU' : e.type === f);
  const fut = E.filter(e => e.fut && keep(e)).sort((a, b) => a.t - b.t), past = E.filter(e => !e.fut && keep(e)).sort((a, b) => b.t - a.t);
  const TY = { observed: 'OBSERVED', category: 'CATEGORY', revision: 'FORECAST REVISION', forecast: 'IMPACT FORECAST', live: 'LIVE' };
  const row = e => `<div class="le${e.fut ? ' fut' : ''}" style="border-left-color:${e.color}"><div class="lt">${fmtMVT(e.t, false)}<small>${fmtDay(e.t)}</small>${e.fut ? `<small style="color:#7dd3fc">in ${fmtDur(e.t - now)}</small>` : ''}</div><div><div class="ty" style="color:${e.color}">${e.sub || TY[e.type]}${e.fut && e.type === 'category' ? ' · FORECAST' : ''}</div><b>${esc(e.title)}</b>${e.lines.length ? `<div class="ld">${e.lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>` : ''}${e.del ? `<button data-delbul="${esc(e.del)}">Remove this bulletin</button>` : ''}</div></div>`;
  $('logList').innerHTML = (fut.length ? `<div class="lg-h">UPCOMING · ${esc(FCB.label).toUpperCase()} FORECAST</div>${fut.map(row).join('')}` : '') + (past.length ? `<div class="lg-h">HISTORY · NEWEST FIRST</div>${past.map(row).join('')}` : '') || '<div class="note">Nothing in this filter yet.</div>';
  $('logCount').textContent = `${E.length} entries`;
  LOGTXT = [...fut, ...past].map(e => `${fmtDay(e.t)} ${fmtMVT(e.t, false)} MVT  [${e.sub || TY[e.type]}${e.fut ? ', upcoming' : ''}]  ${e.title}${e.lines.length ? '\n    ' + e.lines.join('\n    ') : ''}`).join('\n');
}
function renderTrack() {
  if (!FCB) return;
  const now = Date.now(), T = TRACK, cur = catOf(eye.cat), first = BUL[0].obs, last = BUL[BUL.length - 1], pk = peakPt(T);
  let nx = null; for (let i = 1; i < T.length; i++) if (T[i].t > now && catRank(T[i].cat) !== catRank(cur.c)) { nx = T[i]; break; }
  const up = nx && catRank(nx.cat) > catRank(cur.c);
  $('trkHead').innerHTML = `<div class="ch"><div><div class="mono mut" style="font-size:10px">KAANI · IMD BOB/11/2026</div><div class="big" style="color:${cur.color}">${esc(cur.name)}</div></div><span class="cb" style="background:${cur.color}">${cur.c}</span></div>
    <div class="kg"><div class="k"><div class="kl">Winds now (bulletin)</div><div class="kv" style="font-size:13px">${esc(eye.wind)}</div></div>
    <div class="k"><div class="kl">Forecast peak</div><div class="kv" style="font-size:13px;color:${CAT_COLOR(pk.cat)}">${catOf(pk.cat).c} ${pk.w ? pk.w[0] + '–' + pk.w[1] + ' km/h' : ''}</div><div class="ks">${fmtMVT(pk.t)} MVT</div></div>
    <div class="k"><div class="kl">Age</div><div class="kv" style="font-size:13px">${fmtDur(now - first.t)}</div><div class="ks">formed ${fmtMVT(first.t)} as ${catOf(first.cat).c}</div></div>
    <div class="k"><div class="kl">Latest bulletin</div><div class="kv" style="font-size:13px">${esc(last.label)}</div><div class="ks">valid ${fmtMVT(last.obs.t)} MVT</div></div></div>
    ${nx ? `<div class="nx"><span class="cb" style="background:${CAT_COLOR(nx.cat)}">${up ? '▲' : '▼'} ${catOf(nx.cat).c}</span><div>Next change: <b>${up ? 'strengthens to' : 'weakens to'} ${esc(nx.cat)}</b><div class="mono mut" style="font-size:10px">${fmtMVT(nx.t)} MVT · in ${fmtDur(nx.t - now)} · ${esc(FCB.label)}</div></div></div>` : `<div class="nx">No further category change in ${esc(FCB.label)}'s forecast.</div>`}`;
  const sh = l => l.replace(/^IMD\s*/, ''); $('trkSrc').textContent = PREV_FCB ? `${sh(FCB.label)} vs ${sh(PREV_FCB.label)}` : sh(FCB.label);
  const used = [...new Set([...BUL.map(b => catOf(b.obs.cat).c), ...T.map(p => catOf(p.cat).c)])];
  $('catKeys').innerHTML = CATS.filter(c => used.includes(c.c)).map(c => `<span><i class="dotc" style="background:${c.color}"></i>${c.c} ${esc(c.name)}</span>`).join('');
  $('fcIssued').textContent = FCB.label;
  $('distBadge').textContent = `now ${Math.round(hav(eye.lat, eye.lon, MALE.lat, MALE.lon))} km`;
  $('fcTable').innerHTML = `<tr><th>Time (MVT)</th><th>Position</th><th>Cat.</th><th>Wind km/h</th><th>Malé</th></tr>` + T.map((p, i) => {
    const chg = i > 0 && catRank(p.cat) !== catRank(T[i - 1].cat), u = chg && catRank(p.cat) > catRank(T[i - 1].cat);
    return `<tr class="${chg ? 'chg' : ''}" style="${p.t < now - 3 * 3600e3 ? 'opacity:.55' : ''}"><td>${fmtMVT(p.t)}${i === 0 ? ' <span class="mut">obs</span>' : ''}</td><td>${llTxt(p)}</td><td><i class="dotc" style="background:${CAT_COLOR(p.cat)}"></i>${chg ? (u ? '▲ ' : '▼ ') : ''}${catOf(p.cat).c}</td><td>${p.w ? `${p.w[0]}–${p.w[1]}` : '--'} <span class="mut">${p.w ? ktOf(p.w[1]) + ' kt' : ''}</span></td><td>${Math.round(hav(p.lat, p.lon, MALE.lat, MALE.lon))} km</td></tr>`;
  }).join('');
  setChart($('trkChart'), { draw: drawIntensity }); setChart($('distChart'), { draw: drawDist });
  renderLog(); safe(renderOfficial, 'official'); safe(renderPaths, 'paths'); safe(renderCams, 'cams');
}
function timeFrame(o, W, H, t0, t1, pl, pr, pt, pb) {   // day gridlines + "now" for the track charts
  const X = t => pl + (t - t0) / Math.max(1, t1 - t0) * (W - pl - pr);
  for (let d = Math.ceil((t0 + 5 * 3600e3) / 864e5) * 864e5 - 5 * 3600e3; d <= t1; d += 864e5) o.push(`<line x1="${X(d)}" x2="${X(d)}" y1="${pt}" y2="${H - pb}" stroke="rgba(255,255,255,.1)"/><text x="${X(d) + 2}" y="${H - 6}" fill="#8b9bb4" font-size="9" font-family="JetBrains Mono,monospace">${fmtDay(d)}</text>`);
  const now = Date.now(); if (now > t0 && now < t1) o.push(`<line x1="${X(now)}" x2="${X(now)}" y1="${pt - 2}" y2="${H - pb}" stroke="#38bdf8" stroke-width="1.3"/><text x="${X(now) + 3}" y="${pt + 8}" fill="#7dd3fc" font-size="9" font-family="JetBrains Mono,monospace">now</text>`);
  return X;
}
function drawIntensity(svg, W, H) {
  const OBS = BUL.map(b => b.obs), F = TRACK, Pv = PREV_FCB ? ptsOf(PREV_FCB) : [], all = [...OBS, ...F, ...Pv], wv = p => p.w ? p.w[1] : null;
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t)), ymax = Math.ceil((Math.max(100, ...all.map(p => wv(p) || 0)) + 15) / 20) * 20;
  const pl = 30, pr = 8, pt = 18, pb = 18, Y = v => H - pb - v / ymax * (H - pt - pb), o = [];
  CATS.forEach((c, i) => { const lo = c.min, hi = Math.min(CATS[i + 1] ? CATS[i + 1].min : ymax, ymax); if (lo >= ymax) return; o.push(`<rect x="${pl}" y="${Y(hi)}" width="${W - pl - pr}" height="${Y(lo) - Y(hi)}" fill="${c.color}" opacity=".09"/><text x="${W - pr - 3}" y="${Y(lo) - 3}" fill="${c.color}" font-size="9" text-anchor="end" font-family="JetBrains Mono,monospace">${c.c}</text>`); });
  for (let v = 0; v <= ymax; v += 20) o.push(`<text x="${pl - 4}" y="${Y(v) + 3}" fill="#8b9bb4" font-size="9" text-anchor="end" font-family="JetBrains Mono,monospace">${v}</text>`);
  const X = timeFrame(o, W, H, t0, t1, pl, pr, pt, pb);
  const rib = (A, op) => A.forEach((p, i) => { if (i < A.length - 1) o.push(`<rect x="${X(p.t)}" y="3" width="${Math.max(1, X(A[i + 1].t) - X(p.t))}" height="8" fill="${CAT_COLOR(p.cat)}" opacity="${op}"/>`); });
  rib(OBS, .95); rib(F, .45);
  const path = A => A.filter(p => wv(p) != null).map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(wv(p)).toFixed(1)).join('');
  if (Pv.length) o.push(`<path d="${path(Pv)}" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="4 4" opacity=".85"/>`);
  o.push(`<path d="${path(F)}" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-dasharray="6 4"/>`, `<path d="${path(OBS)}" fill="none" stroke="#fff" stroke-width="2.6"/>`);
  [...OBS.map(p => [p, 3.8]), ...F.slice(1).map(p => [p, 3.2])].forEach(([p, r]) => { if (wv(p) != null) o.push(`<circle cx="${X(p.t)}" cy="${Y(wv(p))}" r="${r}" fill="${CAT_COLOR(p.cat)}" stroke="#050811" stroke-width="1.2"/>`); });
  svg.innerHTML = o.join('');
}
function drawDist(svg, W, H) {
  const OBS = BUL.map(b => b.obs), F = TRACK, Pv = PREV_FCB ? ptsOf(PREV_FCB) : [], all = [...OBS, ...F, ...Pv], dv = p => hav(p.lat, p.lon, MALE.lat, MALE.lon);
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t)), ymax = Math.ceil((Math.max(...all.map(dv)) + 60) / 200) * 200;
  const pl = 34, pr = 8, pt = 10, pb = 18, Y = v => H - pb - v / ymax * (H - pt - pb), o = [];
  for (let v = 0; v <= ymax; v += ymax > 800 ? 400 : 200) o.push(`<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.06)"/><text x="${pl - 4}" y="${Y(v) + 3}" fill="#8b9bb4" font-size="9" text-anchor="end" font-family="JetBrains Mono,monospace">${v}</text>`);
  [[S.outer, '#fbbf24'], [S.core, '#fb7185']].forEach(([r, c]) => o.push(`<line x1="${pl}" x2="${W - pr}" y1="${Y(r)}" y2="${Y(r)}" stroke="${c}" stroke-dasharray="4 4"/>`));
  const X = timeFrame(o, W, H, t0, t1, pl, pr, pt, pb), path = A => A.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(dv(p)).toFixed(1)).join('');
  if (Pv.length) o.push(`<path d="${path(Pv)}" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="4 4"/>`);
  o.push(`<path d="${path(F)}" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-dasharray="6 4"/>`, `<path d="${path(OBS)}" fill="none" stroke="#fff" stroke-width="2.6"/>`);
  const now = Date.now(); if (now > t0 && now < t1) o.push(`<circle cx="${X(now)}" cy="${Y(hav(eye.lat, eye.lon, MALE.lat, MALE.lon))}" r="4.5" fill="#f43f5e" stroke="#fff" stroke-width="1.5"/>`);
  svg.innerHTML = o.join('');
}
const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function parseFc(text, refT) {   // "09 Dec 23:00 | 1.8 | 78.3 | CS | 70-80 | 90" (MVT; Z = UTC; IST accepted)
  const ref = new Date(refT + 5 * 3600e3), out = [], bad = [];
  text.split(/\n/).forEach((raw, li) => {
    const line = raw.trim(); if (!line) return;
    const tk = line.replace(/[|,;\t]/g, ' ').split(/\s+/).filter(Boolean); let i = 0, y = ref.getUTCFullYear(), mo = null, d = null, m;
    if (/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i.test(tk[0])) i++;
    const mIdx = x => MONS.indexOf(String(x || '').slice(0, 3).toLowerCase());
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}:?\d{2}Z?))?$/i.exec(tk[i] || ''))) { y = +m[1]; mo = m[2] - 1; d = +m[3]; i++; if (m[4]) tk.splice(i, 0, m[4]); }
    else if (/^\d{1,2}$/.test(tk[i]) && mIdx(tk[i + 1]) >= 0) { d = +tk[i]; mo = mIdx(tk[i + 1]); i += 2; }
    else if (mIdx(tk[i]) >= 0 && /^\d{1,2}$/.test(tk[i + 1])) { mo = mIdx(tk[i]); d = +tk[i + 1]; i += 2; }
    const tm = /^(\d{1,2}):?(\d{2})(z|utc)?$/i.exec(tk[i] || '');
    if (mo == null || !tm) { bad.push(li + 1); return; }
    i++; let off = tm[3] ? 0 : 5;
    if (/^(z|utc|gmt)$/i.test(tk[i] || '')) { off = 0; i++; } else if (/^mvt$/i.test(tk[i] || '')) i++; else if (/^ist$/i.test(tk[i] || '')) { off = 5.5; i++; }
    if (mo < ref.getUTCMonth() - 6) y++;
    const t = Date.UTC(y, mo, d, +tm[1], +tm[2]) - off * 3600e3, lat = parseFloat(tk[i]), lon = parseFloat(tk[i + 1]); i += 2;
    if (!isFinite(lat) || !isFinite(lon)) { bad.push(li + 1); return; }
    const words = []; while (i < tk.length && !/^\d/.test(tk[i])) words.push(tk[i++]);
    const cs = words.join(' ').toLowerCase(), cat = CATS.find(k => k.c.toLowerCase() === cs || k.name.toLowerCase() === cs);
    const wm = /^(\d+)\s*(?:[-–]\s*(\d+))?\s*(?:km\/?h|kmph)?\s*(?:g(?:ust[s]?)?\s*)?(\d+)?/i.exec(tk.slice(i).join(' '));
    if (!cat || !wm) { bad.push(li + 1); return; }
    out.push({ t, lat, lon, cat: cat.c, w: [+wm[1], +(wm[2] || wm[1])], g: wm[3] ? +wm[3] : null });
  });
  return { pts: out.sort((a, b) => a.t - b.t), bad };
}
function saveBulletin() {
  const msg = $('bMsg'), lab = ($('bLabel').value.trim() || 'Bulletin').slice(0, 30), m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec($('bTime').value);
  if (!m) { msg.textContent = 'Set the valid time.'; return; }
  const t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) - 5 * 3600e3, lat = parseFloat($('bLat').value), lon = parseFloat($('bLon').value);
  if (!isFinite(lat) || !isFinite(lon) || lat < -40 || lat > 35 || lon < 30 || lon > 120) { msg.textContent = 'Check the centre coordinates.'; return; }
  const n = id => { const v = parseFloat($(id).value); return isFinite(v) ? v : null; }, w1 = n('bW1'), w2 = n('bW2');
  const obs = { t, lat, lon, cat: $('bCat').value, w: w1 != null && w2 != null ? [w1, w2] : (w2 ?? w1) != null ? [w2 ?? w1, w2 ?? w1] : null, g: n('bG') };
  if (n('bP') != null) obs.p = n('bP'); if ($('bMv').value.trim()) obs.mv = $('bMv').value.trim().slice(0, 30);
  let fc = null; const txt = $('bFc').value.trim();
  if (txt) {
    const r = parseFc(txt, t);
    if (r.bad.length) { msg.textContent = `Could not read forecast line${r.bad.length > 1 ? 's' : ''} ${r.bad.join(', ')}. Format: 09 Dec 23:00 | 1.8 | 78.3 | CS | 70-80 | 90`; return; }
    fc = r.pts.filter(p => p.t > t); if (!fc.length) { msg.textContent = 'Forecast rows must be later than the valid time.'; return; }
  }
  const list = store.get('atmos_bul', []); list.push({ id: 'u' + Date.now(), label: lab, user: true, obs, fc }); store.set('atmos_bul', list);
  rebuildTrack();
  if (fc) Object.assign(S, { fix: null, cat: null, wind: null, speed: null, heading: null });
  else Object.assign(S, { fix: { lat, lon, t }, cat: catOf(obs.cat).name, wind: windTxt(obs) });
  store.set('atmos_storm', S); lastRefresh = Date.now(); refreshStorm(); fillForm(); tick(); drawStorm();
  const isLatest = FCB && FCB.label === lab && FCB.obs.t === t;
  msg.textContent = fc ? (isLatest ? `Saved. ${lab}'s forecast is now the track; the revision is in the log.` : `Saved to the history. ${FCB.label} is newer, so its forecast stays the track.`) : 'Saved. Position logged and used as the live centre (motion follows the current forecast).';
  ['bLabel', 'bLat', 'bLon', 'bW1', 'bW2', 'bG', 'bP', 'bMv', 'bFc'].forEach(id => $(id).value = '');
  toast('Bulletin logged');
}
function removeBulletin(id) {
  const list = store.get('atmos_bul', []), b = list.find(x => x.id === id); if (!b) return;
  store.set('atmos_bul', list.filter(x => x.id !== id));
  if (S.fix && b.obs && S.fix.t === b.obs.t) Object.assign(S, { fix: null, cat: null, wind: null });
  store.set('atmos_storm', S); rebuildTrack(); lastRefresh = Date.now(); refreshStorm(); fillForm(); tick(); toast('Bulletin removed');
}
function wireTrack() {
  $('bCat').innerHTML = CATS.map(c => `<option value="${c.c}">${c.c} · ${esc(c.name)}</option>`).join(''); $('bCat').value = 'CS';
  const d = new Date(Math.floor(Date.now() / 3600e3) * 3600e3 + 5 * 3600e3); $('bTime').value = d.toISOString().slice(0, 16);
  document.querySelectorAll('#logFlt button').forEach(b => b.onclick = () => { logFilter = b.dataset.lf; document.querySelectorAll('#logFlt button').forEach(x => x.classList.toggle('on', x === b)); renderLog(); });
  $('logList').onclick = e => { const b = e.target.closest('[data-delbul]'); if (b) removeBulletin(b.dataset.delbul); };
  $('logCopy').onclick = async () => { try { await navigator.clipboard.writeText(`ATMOS // MV · Cyclone Kaani audit log · exported ${fmtDay(Date.now())} ${fmtMVT(Date.now(), false)} MVT\n\n${LOGTXT}`); toast('Log copied'); } catch (_) { toast('Copy blocked by the browser'); } };
  $('logClear').onclick = () => { AUTO = []; store.set('atmos_audit', AUTO); renderLog(); toast('Automatic entries cleared'); };
  $('bSave').onclick = saveBulletin;
  $('toTrack').onclick = $('toTrack2').onclick = () => openTab('track');
}

/* =====================================================================
   15c. OFFICIAL BULLETINS — IMD's public archive, read automatically
   The archive pages list every national bulletin (IST) and RSMC advisory (UTC)
   as PDFs. Pages and PDFs are fetched through CORS proxies, PDFs are read
   with pdf.js, and centre, intensity and forecast table are parsed out.
   ===================================================================== */
const IMD_ARCH = { nat: 'https://mausam.imd.gov.in/responsive/cyclone_bulletin_archive.php?id=2', adv: 'https://mausam.imd.gov.in/responsive/cyclone_bulletin_archive.php?id=1' };
const STORM_T0 = SEED_BUL[0].obs.t - 2 * 864e5;    // archive rows older than this belong to earlier storms
const OFF = Object.assign({ nat: [], adv: [], at: 0 }, store.get('atmos_off', {}), { list: null, pdf: null, err: '', parsed: 0, busy: false, next: 0 });
const OFF_EVERY = 20 * 60e3;
function proxList(u) {
  const enc = encodeURIComponent(u), own = store.get('atmos_proxy', ''), L = [];
  if (own) L.push(own.includes('{url}') ? own.replace('{url}', enc) : own + enc);
  L.push(`https://api.allorigins.win/raw?url=${enc}`, `https://api.codetabs.com/v1/proxy/?quest=${enc}`, `https://corsproxy.io/?url=${enc}`);
  return L;
}
async function proxText(u, test) {
  let err;
  for (const p of [u, ...proxList(u)]) {
    try { const t = await fetchText(p, 20000); if (!test || test(t)) return t; err = new Error('unexpected reply'); } catch (e) { err = e; }
  }
  throw err || new Error('all proxies failed');
}
async function fetchBuf(u) {
  let err;
  for (const p of [u, ...proxList(u)]) {
    const c = new AbortController(), tm = setTimeout(() => c.abort(), 30000);
    try {
      const r = await fetch(p, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = await r.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(5, b.byteLength));
      if (String.fromCharCode(...h).startsWith('%PDF')) return b; err = new Error('not a PDF');
    } catch (e) { err = e; } finally { clearTimeout(tm); }
  }
  throw err || new Error('PDF unreachable');
}
let PDFJS = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (PDFJS) return PDFJS;
  PDFJS = new Promise((res, rej) => {
    const base = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/', s = document.createElement('script');
    s.src = base + 'pdf.min.js';
    s.onload = () => { const L = window.pdfjsLib; if (!L) { PDFJS = null; return rej(new Error('pdf.js missing')); } L.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js'; res(L); };
    s.onerror = () => { PDFJS = null; rej(new Error('pdf.js could not load')); };
    document.head.appendChild(s);
  });
  return PDFJS;
}
const IMD_JOIN = items => ATMOS_IMD.joinItems(items);
async function pdfText(buf) {
  const L = await loadPdfJs(), doc = await L.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; let t = '';
  for (let i = 1; i <= Math.min(doc.numPages, 8); i++) { const pg = await doc.getPage(i), c = await pg.getTextContent(); t += IMD_JOIN(c.items) + '\n'; }
  return t;
}
// parsing lives in imd-parse.js (shared with the GitHub Action that prepares the site's data)
const parseArchive = (html, kind) => ATMOS_IMD.parseArchive(html, kind, STORM_T0);
const parseBulletinText = (text, kind, meta) => ATMOS_IMD.parseBulletinText(text, kind, meta);
function addAuto(b) {
  const list = store.get('atmos_bul_auto', []).filter(x => x.id !== b.id), newest = BUL.length ? BUL[BUL.length - 1].obs.t : 0;
  if (!b.fc.length) delete b.fc;
  list.push(b); list.sort((a, c) => a.obs.t - c.obs.t); store.set('atmos_bul_auto', list.slice(-80));
  rebuildTrack(); lastRefresh = Date.now(); refreshStorm();
  pushAuto({ t: b.obs.t, type: 'official', title: `Official bulletin read automatically: ${b.label}`, detail: `${llTxt(b.obs)} · ${catOf(b.obs.cat).name}${b.obs.w ? ' · ' + windTxt(b.obs) : ''}${b.fc ? ' · ' + b.fc.length + ' forecast points' : ''}` }, 'off:' + b.id);
  if (b.obs.t > newest) toast(`New official bulletin: ${b.label}`);
}
async function loadOfficial(manual) {
  if (OFF.busy) return; OFF.busy = true; renderOfficial();
  try {
    // 1) the site's own copy, refreshed by the GitHub Action every 30 min (no proxies, PDFs already parsed)
    const sv = await getData('bulletins.json', 3 * 3600e3);
    if (sv && Array.isArray(sv.nat)) {
      OFF.nat = sv.nat; OFF.adv = sv.adv || []; OFF.at = sv.at; OFF.list = true; OFF.src = 'site';
      store.set('atmos_off', { nat: OFF.nat.slice(0, 120), adv: OFF.adv.slice(0, 120), at: OFF.at });
      const have = new Map(store.get('atmos_bul_auto', []).map(b => [b.id, b])), newest = BUL.length ? BUL[BUL.length - 1].obs.t : 0, fresh = [];
      (sv.bulletins || []).forEach(b => { if (!b || !b.obs) return; const o = have.get(b.id); if (!o || JSON.stringify(o) !== JSON.stringify(b)) { have.set(b.id, b); fresh.push(b); } });
      if (fresh.length) {
        store.set('atmos_bul_auto', [...have.values()].sort((a, c) => a.obs.t - c.obs.t).slice(-80));
        rebuildTrack(); lastRefresh = Date.now(); refreshStorm(); OFF.parsed += fresh.length;
        fresh.forEach(b => pushAuto({ t: b.obs.t, type: 'official', title: `Official bulletin: ${b.label}`, detail: `${llTxt(b.obs)} · ${catOf(b.obs.cat).name}${b.obs.w ? ' · ' + windTxt(b.obs) : ''}${b.fc ? ' · ' + b.fc.length + ' forecast points' : ''}` }, 'off:' + b.id));
        const nb = fresh.filter(b => b.obs.t > newest).sort((a, c) => c.obs.t - a.obs.t)[0]; if (nb && newest) toast(`New official bulletin: ${nb.label}`);
      }
      if ((sv.bulletins || []).length) OFF.pdf = true;
      // fresh enough: done. If GitHub's 30-minute job has stalled, also check IMD directly below.
      if (Date.now() - sv.at < 50 * 60e3) { if (manual) toast(`Bulletins checked · site copy from ${fmtMVT(sv.at, false)}`); return; }
    }
    OFF.src = 'proxy';
    const isArch = x => /cyclone_pdf|\.pdf/i.test(x);
    const [nat, adv] = await Promise.allSettled([proxText(IMD_ARCH.nat, isArch), proxText(IMD_ARCH.adv, isArch)]);
    if (nat.status === 'fulfilled') { const L = parseArchive(nat.value, 'nat'); if (L.length || !OFF.nat.length) OFF.nat = L; OFF.list = true; }
    else { OFF.list = false; OFF.err = 'IMD archive: ' + String(nat.reason && nat.reason.message || nat.reason).slice(0, 60); }
    if (adv.status === 'fulfilled') { const L = parseArchive(adv.value, 'adv'); if (L.length || !OFF.adv.length) OFF.adv = L; }
    if (OFF.list) { OFF.at = Date.now(); store.set('atmos_off', { nat: OFF.nat.slice(0, 120), adv: OFF.adv.slice(0, 120), at: OFF.at }); }
    const have = new Set(store.get('atmos_bul_auto', []).map(b => b.id)), fail = store.get('atmos_off_fail', {});
    const todo = OFF.nat.filter(x => x.n != null && !x.end && !have.has('imd' + x.n) && (fail[x.url] || 0) < 3).sort((a, b) => b.n - a.n).slice(0, manual ? 6 : 3);
    for (const x of todo) {
      try {
        const b = parseBulletinText(await pdfText(await fetchBuf(x.url)), 'nat', x);
        if (!b) throw new Error('bulletin layout not recognised');
        addAuto(b); OFF.pdf = true; OFF.parsed++;
      } catch (e) { fail[x.url] = (fail[x.url] || 0) + 1; if (OFF.pdf !== true) OFF.pdf = false; OFF.err = `No. ${x.n}: ${String(e && e.message || e).slice(0, 60)}`; }
    }
    store.set('atmos_off_fail', fail);
    if (manual) toast(OFF.list ? `IMD archive checked · ${OFF.nat.length} bulletins listed` : 'IMD archive unreachable right now');
  } catch (e) { OFF.err = String(e && e.message || e).slice(0, 80); }
  finally { OFF.busy = false; OFF.next = Date.now() + OFF_EVERY; renderOfficial(); if (loadFeeds.ran && CH.imd.ok !== true && (OFF.nat.length || OFF.adv.length)) loadFeeds(); }
}
const offRow = n => OFF.nat.find(x => x.n === n);
function renderOfficial() {
  const chip = (ok, txt, tip) => `<span class="chip ${ok === true ? 'ok' : ok === false ? 'bad' : ''}" title="${esc(tip || '')}"><i></i>${esc(txt)}</span>`;
  const auto = BUL.filter(b => b.auto).length, latestNo = OFF.nat.filter(x => x.n != null).reduce((m, x) => Math.max(m, x.n), 0);
  $('offChips').innerHTML = chip(OFF.busy ? null : OFF.list, OFF.busy ? 'checking IMD…' : OFF.list ? `IMD archive · ${OFF.nat.length} listed` : OFF.list === false ? 'IMD archive ✕' : OFF.nat.length ? `IMD archive · cached ${fmtMVT(OFF.at, false)}` : 'IMD archive', OFF.err)
    + chip(OFF.pdf, auto ? `${auto} read from PDF` : OFF.pdf === false ? 'PDF reader ✕' : 'PDF reader', OFF.err)
    + chip(null, OFF.next ? `next check ${fmtMVT(OFF.next, false)}` : 'auto-check 20 min');
  // newest official item for the Storm tab and the Live tab pin
  const off = BUL.filter(b => !b.user), L = off[off.length - 1], d = Math.round(hav(L.obs.lat, L.obs.lon, MALE.lat, MALE.lon));
  const behind = latestNo && latestNo > (+String(L.id).replace(/\D/g, '') || 0) ? offRow(latestNo) : null;
  $('stOff').innerHTML = `<span class="cb" style="background:${CAT_COLOR(L.obs.cat)}">${catOf(L.obs.cat).c}</span><div><b>Latest official: ${esc(L.label)}</b><div class="mono mut" style="font-size:10px">valid ${fmtMVT(L.obs.t)} MVT · ${L.auto ? 'read from IMD PDF' : 'built in'}${OFF.at ? ' · checked ' + fmtMVT(OFF.at, false) : ''}</div>${behind ? `<div style="font-size:11px;margin-top:3px;color:#fde68a">IMD No. ${behind.n} is out: <a href="${esc(behind.url)}" target="_blank" rel="noopener noreferrer">open PDF ↗</a></div>` : ''}</div>`;
  $('pinImd').innerHTML = `<div class="m" style="color:#fda4af"><span>${esc(L.label.toUpperCase())} · OFFICIAL</span><span>valid ${fmtMVT(L.obs.t)} MVT</span></div><b>${esc(catOf(L.obs.cat).name)} Kaani</b> ${L.obs.est ? 'estimated ' : ''}near ${llTxt(L.obs)}, about ${d} km ${compass(brg(MALE.lat, MALE.lon, L.obs.lat, L.obs.lon))} of Malé${L.obs.w ? `, ${esc(windTxt(L.obs))}` : ''}${L.obs.mv ? `, moving ${esc(L.obs.mv)}` : ''}. ${L.obs.note ? esc(L.obs.note) + '. ' : ''}Full history in the History tab.`;
  renderBulTable();
}
function renderBulTable() {
  const rows = [...BUL].reverse(), seenN = new Set(rows.map(b => b.id));
  const extra = OFF.nat.filter(x => x.n != null && !seenN.has('imd' + x.n));
  const src = b => b.user ? '<span style="color:#c4b5fd">you</span>' : b.auto ? `<a href="${esc(b.src || '#')}" target="_blank" rel="noopener noreferrer" style="color:#6ee7b7">PDF ✓</a>` : (offRow(+String(b.id).replace(/\D/g, '')) ? `<a href="${esc(offRow(+String(b.id).replace(/\D/g, '')).url)}" target="_blank" rel="noopener noreferrer">PDF ↗</a>` : '<span class="mut">built in</span>');
  const body = rows.map((b, i) => {
    const o = b.obs, prev = rows[i + 1], dkm = prev ? hav(prev.obs.lat, prev.obs.lon, o.lat, o.lon) : null, hrs = prev ? (o.t - prev.obs.t) / 3600e3 : 0;
    const chg = prev && catRank(o.cat) !== catRank(prev.obs.cat), up = chg && catRank(o.cat) > catRank(prev.obs.cat);
    return `<tr class="${chg ? 'chg' : ''}"><td>${esc(b.label.replace(/^IMD\s*/, ''))}</td><td>${fmtMVT(o.t)}</td><td>${o.est ? '≈' : ''}${llTxt(o)}</td><td><i class="dotc" style="background:${CAT_COLOR(o.cat)}"></i>${chg ? (up ? '▲ ' : '▼ ') : ''}${catOf(o.cat).c}</td><td>${o.w ? `${o.w[0]}–${o.w[1]}` : '--'}${o.g ? `<span class="mut"> g${o.g}</span>` : ''}</td><td>${dkm != null && hrs > 0 ? `${compass(brg(prev.obs.lat, prev.obs.lon, o.lat, o.lon))} ${Math.round(dkm / hrs)}` : '--'}</td><td>${Math.round(hav(o.lat, o.lon, MALE.lat, MALE.lon))}</td><td>${src(b)}</td></tr>`;
  }).join('');
  const pend = extra.map(x => `<tr style="opacity:.75"><td>No. ${x.n}</td><td>${x.vt ? fmtMVT(x.vt) : x.pub ? fmtMVT(x.pub) : '--'}</td><td colspan="5" class="mut" style="text-align:left">${OFF.busy ? 'reading…' : 'not read yet'}</td><td><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">PDF ↗</a></td></tr>`).join('');
  $('bulTable').innerHTML = `<tr><th>No.</th><th>Valid MVT</th><th>Centre</th><th>Cat.</th><th>Wind km/h</th><th>Moved km/h</th><th>Malé km</th><th>Source</th></tr>` + pend + body;
}
// ---- how the forecast path changed ----
function crossLon(PTS, lon) {   // where a track crosses a meridian going west
  for (let i = 0; i < PTS.length - 1; i++) { const a = PTS[i], b = PTS[i + 1]; if ((a.lon - lon) * (b.lon - lon) <= 0 && a.lon !== b.lon) { const f = (a.lon - lon) / (a.lon - b.lon); return { lat: a.lat + (b.lat - a.lat) * f, t: a.t + (b.t - a.t) * f }; } }
  return null;
}
function fcHistory() { return BUL.filter(b => b.fc && b.fc.length).map(b => ({ b, P: ptsOf(b) })); }
function drawPaths(svg, W, H) {
  const F = fcHistory(), OBS = BUL.map(b => b.obs), all = [...OBS, ...F.flatMap(f => f.P), ...ATOLLS];
  let x0 = Math.min(...all.map(p => p.lon)) - .6, x1 = Math.max(...all.map(p => p.lon)) + .6, y0 = Math.min(...all.map(p => p.lat)) - .5, y1 = Math.max(...all.map(p => p.lat)) + .5;
  const pl = 8, pr = 8, pt = 8, pb = 16, s = Math.min((W - pl - pr) / (x1 - x0), (H - pt - pb) / (y1 - y0));
  const ox = pl + ((W - pl - pr) - s * (x1 - x0)) / 2, oy = pt + ((H - pt - pb) - s * (y1 - y0)) / 2;
  const X = lon => ox + (lon - x0) * s, Y = lat => oy + (y1 - lat) * s, o = [];
  for (let g = Math.ceil(x0 / 2) * 2; g <= x1; g += 2) o.push(`<line x1="${X(g)}" x2="${X(g)}" y1="${pt}" y2="${H - pb}" stroke="rgba(255,255,255,.06)"/><text x="${X(g) + 2}" y="${H - 4}" fill="#64748b" font-size="9" font-family="JetBrains Mono,monospace">${g}°E</text>`);
  for (let g = Math.ceil(y0); g <= y1; g += 1) o.push(`<line x1="${pl}" x2="${W - pr}" y1="${Y(g)}" y2="${Y(g)}" stroke="rgba(255,255,255,${g === 0 ? .18 : .05})"/><text x="${pl + 2}" y="${Y(g) - 2}" fill="#64748b" font-size="9" font-family="JetBrains Mono,monospace">${Math.abs(g)}°${g < 0 ? 'S' : g > 0 ? 'N' : ''}</text>`);
  ATOLLS.forEach(a => o.push(`<circle cx="${X(a.lon)}" cy="${Y(a.lat)}" r="2" fill="#7dd3fc" opacity=".8"/>`));
  o.push(`<circle cx="${X(MALE.lon)}" cy="${Y(MALE.lat)}" r="3.5" fill="none" stroke="#38bdf8" stroke-width="1.5"/><text x="${X(MALE.lon) - 6}" y="${Y(MALE.lat) + 3}" fill="#bae6fd" font-size="9.5" text-anchor="end" font-family="JetBrains Mono,monospace" font-weight="700">Malé</text>`);
  const line = P => P.map((p, i) => (i ? 'L' : 'M') + X(p.lon).toFixed(1) + ' ' + Y(p.lat).toFixed(1)).join('');
  F.forEach((f, i) => {
    const last = i === F.length - 1, age = F.length > 1 ? i / (F.length - 1) : 1;
    o.push(`<path d="${line(f.P)}" fill="none" stroke="${last ? '#facc15' : '#94a3b8'}" stroke-width="${last ? 2.2 : 1.3}" stroke-dasharray="${last ? '6 4' : '3 3'}" opacity="${last ? 1 : (.25 + .55 * age).toFixed(2)}"/>`);
    const e = f.P[f.P.length - 1]; o.push(`<text x="${X(e.lon) - 3}" y="${Y(e.lat) - 4}" fill="${last ? '#fde68a' : '#94a3b8'}" font-size="8.5" text-anchor="end" font-family="JetBrains Mono,monospace" opacity="${last ? 1 : .8}">${esc(f.b.label.replace(/^IMD\s*/, ''))}</text>`);
  });
  o.push(`<path d="${line(OBS)}" fill="none" stroke="#fff" stroke-width="2.4"/>`);
  OBS.forEach(p => o.push(`<circle cx="${X(p.lon)}" cy="${Y(p.lat)}" r="3" fill="${CAT_COLOR(p.cat)}" stroke="#050811" stroke-width="1"${p.est ? ' stroke-dasharray="2 1"' : ''}/>`));
  o.push(`<circle cx="${X(eye.lon)}" cy="${Y(eye.lat)}" r="5" fill="#f43f5e" stroke="#fff" stroke-width="1.5"/>`);
  svg.innerHTML = o.join('');
}
function renderPaths() {
  const F = fcHistory(), cr = F.map(f => ({ b: f.b, c: crossLon(f.P, MALE.lon) }));
  const L = cr[cr.length - 1], P0 = cr.find(x => x.c);
  $('pathBadge').textContent = L && L.c ? `crosses 73.5°E at ${L.c.lat.toFixed(1)}°N` : `${F.length} forecasts`;
  setChart($('pathChart'), { draw: drawPaths });
  const tb = cr.slice().reverse().map((x, i, A) => {
    const prev = A[i + 1] && A[i + 1].c;
    return `<tr><td>${esc(x.b.label.replace(/^IMD\s*/, ''))}</td><td>${fmtMVT(x.b.obs.t)}</td><td>${x.c ? `${Math.abs(x.c.lat).toFixed(1)}°${x.c.lat < 0 ? 'S' : 'N'}` : '<span class="mut">stays east</span>'}</td><td>${x.c ? fmtMVT(x.c.t) : '--'}</td><td>${x.c && prev ? `${x.c.lat - prev.lat >= 0 ? '+' : ''}${Math.round((x.c.lat - prev.lat) * 111)} km` : '--'}</td></tr>`;
  }).join('');
  $('pathTable').innerHTML = `<tr><th>Forecast</th><th>Issued for</th><th>Crosses 73.5°E</th><th>When (MVT)</th><th>Shift N/S</th></tr>${tb}`;
  $('pathNote').textContent = P0 && L && L.c && P0 !== L ? `Since ${P0.b.label}, the forecast crossing of Malé's longitude has moved ${Math.round(Math.abs(L.c.lat - P0.c.lat) * 111)} km ${L.c.lat < P0.c.lat ? 'south' : 'north'} and ${Math.abs(Math.round((L.c.t - P0.c.t) / 3600e3))} h ${L.c.t < P0.c.t ? 'earlier' : 'later'}.` : '';
}

/* =====================================================================
   15d. STORM CAMERAS — kaani.io (by Dhiraagu), linked with credit
   ===================================================================== */
const CAMS_K = [
  { n: 'Hulhumalé', a: 'K. Hulhumalé', lat: 4.2125, lon: 73.5405 },
  { n: "Malé", a: "K. Male'", lat: 4.1755, lon: 73.5093 },
  { n: 'Eydhafushi', a: 'B. Eydhafushi', lat: 5.1033, lon: 73.0706 },
  { n: 'Dhangethi', a: 'Adh. Dhangethi', lat: 3.6076, lon: 72.9556 },
  { n: 'Gan', a: 'L. Gan', lat: 1.9310, lon: 73.5440 }
];
const CAM_URL = 'https://kaani.io/';
const CAM_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>';
st.cams = store.get('atmos_cams', true);
function camPass(c) {   // closest pass of the forecast centre to a camera
  let best = { d: Infinity, t: null }; const now = Date.now(), end = TRACK[TRACK.length - 1].t;
  for (let t = Math.max(now, TRACK[0].t); t <= end; t += 15 * 60e3) { const p = trackAt(t), d = hav(p.lat, p.lon, c.lat, c.lon); if (d < best.d) best = { d, t }; }
  return best;
}
function renderCams() {
  $('camList').innerHTML = CAMS_K.map((c, i) => {
    const d = Math.round(hav(eye.lat, eye.lon, c.lat, c.lon)), p = camPass(c);
    return `<a class="camc" href="${CAM_URL}" target="_blank" rel="noopener noreferrer" data-camk="${i}"><span class="ci">${CAM_SVG}</span><span><b>${esc(c.a)}</b><small>storm ${d} km away${p.t && p.d < d - 5 ? ` · closest ${Math.round(p.d)} km ${fmtMVT(p.t)}` : ''}</small></span><span class="go2">LIVE ↗</span></a>`;
  }).join('');
}
function drawCams() {
  if (!mapOK) return;
  markers.cams = markers.cams || CAMS_K.map(c => {
    const el = document.createElement('div'); el.className = 'camk'; el.innerHTML = CAM_SVG; el.title = c.a + ' camera · kaani.io';
    el.addEventListener('click', ev => { ev.stopPropagation(); new maplibregl.Popup({ offset: 16 }).setLngLat([c.lon, c.lat]).setHTML(`<div class="mono" style="font-size:10px;font-weight:700;color:#6ee7b7">LIVE CAMERA</div><div style="font-weight:800;margin:2px 0 6px">${esc(c.a)}</div><a href="${CAM_URL}" target="_blank" rel="noopener noreferrer" style="color:#7dd3fc;font-weight:700">Watch on kaani.io ↗</a><div class="mut" style="font-size:10px;margin-top:5px">Stream © kaani.io (by Dhiraagu) · pin position approximate</div>`).addTo(map); });
    return new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
  });
  markers.cams.forEach(m => m.getElement().style.display = st.cams && !st.three && !st.radar ? '' : 'none');
}
