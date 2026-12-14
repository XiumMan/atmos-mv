/* ATMOS // MV — TV scene "fish": the Ministry of Fisheries' FADs and where the sea looks best for fishing.
   Data: fishing.json in the Supabase bucket, written by the Edge Function "fishing" (supabase/functions/fishing).
   Settings: atmos_settings 'fishing' (colours, wording, the map picture), the scene row in atmos_tv_scenes.
   FAD positions are official (the ministry's published lists); the area ratings are an estimate and say so. */
(function () {
  'use strict';
  const CFG = window.ATMOS_CFG || {};
  const F = CFG.fishing || {}, TV = F.tv || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const row = (b, s) => `<div class="ir"><b>${b}</b><span>${s}</span></div>`;
  const RC = Object.assign({ good: '#34d399', fair: '#fbbf24', poor: '#94a3b8', rough: '#f87171' }, F.rating_colors || {});
  const BOX = (F.grid && F.grid.box) || [72.0, -1.0, 74.5, 8.0], STEP = (F.grid && F.grid.cell_deg) || 0.5;
  const TZ = ((CFG.app && CFG.app.tz_offset_h) ?? 5) * 3600e3;
  const S = { data: null, at: 0, img: null, imgOk: false, raf: 0, t0: 0 };

  function load() {
    if (Date.now() - S.at < 120e3) return; S.at = Date.now();
    const get = window.ATMOS_DATA ? window.ATMOS_DATA.get(F.file || 'fishing.json', 26 * 3600e3) : Promise.resolve(null);
    get.then(j => { if (j && j.areas) { S.data = j; const sc = document.querySelector('.scene[data-scene="fish"]'); if (sc && sc.classList.contains('on')) render(); } }).catch(() => {});
  }
  function picture(w, h) {   // one satellite picture of the whole country, in plain latitude/longitude so the squares line up
    if (S.img || !TV.map_image) return;
    const [W, So, E, N] = BOX, ar = (E - W) / (N - So);
    const hp = Math.min(2048, Math.max(900, Math.round(h * 1.5))), wp = Math.round(hp * ar);
    const im = new Image(); im.decoding = 'async';
    im.onload = () => { S.imgOk = true; draw(); }; im.onerror = () => { S.imgOk = false; };
    im.src = TV.map_image.replace('{w}', W).replace('{s}', So).replace('{e}', E).replace('{n}', N).replace('{wpx}', wp).replace('{hpx}', hp);
    S.img = im;
  }

  // the country fills the height of the left panel; the squares, FADs and best areas are drawn over the picture
  function geom(cv) {
    const r = Math.min(1.5, devicePixelRatio || 1), cw = Math.max(10, Math.round(cv.clientWidth * r)), ch = Math.max(10, Math.round(cv.clientHeight * r));
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const [W, So, E, N] = BOX, ar = (E - W) / (N - So), pad = 0.04 * ch;
    let h = ch - pad * 2, w = h * ar; if (w > cw - pad * 2) { w = cw - pad * 2; h = w / ar; }
    const x0 = (cw - w) / 2, y0 = (ch - h) / 2;
    return { r, cw, ch, x0, y0, w, h, X: lon => x0 + (lon - W) / (E - W) * w, Y: lat => y0 + (N - lat) / (N - So) * h };
  }
  function draw(now = performance.now()) {
    const cv = $('fishCv'); if (!cv || !cv.clientWidth) return;
    const g = geom(cv), c = cv.getContext('2d'), d = S.data;
    c.clearRect(0, 0, g.cw, g.ch);
    if (S.imgOk) { c.globalAlpha = 0.95; c.drawImage(S.img, g.x0, g.y0, g.w, g.h); c.globalAlpha = 1; }
    else { c.fillStyle = 'rgba(8,30,70,.6)'; c.fillRect(g.x0, g.y0, g.w, g.h); }
    if (!d) return;
    const t = Math.max(0, Math.min(1, (now - S.t0) / 1400)), ease = 1 - Math.pow(1 - t, 3);
    const top = d.top || [], dx = g.X(BOX[0] + STEP) - g.X(BOX[0]), dy = g.Y(BOX[3] - STEP) - g.Y(BOX[3]);
    // rated squares (estimate): fill by rating, faint so the islands stay visible
    for (const a of d.areas) {
      const x = g.X(a.lon - STEP / 2), y = g.Y(a.lat + STEP / 2);
      c.globalAlpha = 0.34 * ease; c.fillStyle = RC[a.rating] || RC.poor; c.fillRect(x + 1, y + 1, dx - 2, dy - 2);
    }
    c.globalAlpha = 1;
    // grid lines
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = g.r;
    c.beginPath();
    for (let lo = BOX[0]; lo <= BOX[2] + 1e-6; lo += STEP) { c.moveTo(g.X(lo), g.y0); c.lineTo(g.X(lo), g.y0 + g.h); }
    for (let la = BOX[1]; la <= BOX[3] + 1e-6; la += STEP) { c.moveTo(g.x0, g.Y(la)); c.lineTo(g.x0 + g.w, g.Y(la)); }
    c.stroke();
    // best areas: outlined and numbered, with a slow pulse
    const pulse = 0.5 + 0.5 * Math.sin(now / 520);
    top.forEach((id, i) => {
      const a = d.areas.find(x => x.id === id); if (!a) return;
      const x = g.X(a.lon - STEP / 2), y = g.Y(a.lat + STEP / 2);
      c.strokeStyle = `rgba(253,230,138,${0.55 + 0.45 * pulse})`; c.lineWidth = (2 + pulse * 1.5) * g.r; c.strokeRect(x + 2, y + 2, dx - 4, dy - 4);
    });
    // FADs (official positions)
    const K = d.kinds || {}, rd = Math.max(2.6 * g.r, Math.min(dx, dy) * 0.055) * (0.4 + 0.6 * ease);
    for (const s of d.spots) {
      const x = g.X(s.lon), y = g.Y(s.lat), col = (K[s.kind] && K[s.kind].color) || '#38bdf8';
      c.fillStyle = col; c.strokeStyle = 'rgba(2,8,23,.9)'; c.lineWidth = 1.4 * g.r;
      c.beginPath(); c.arc(x, y, rd, 0, 7); c.fill(); c.stroke();
    }
    // rank numbers last, in the middle of each square and sized to it, so neighbouring squares don't overlap
    top.forEach((id, i) => {
      const a = d.areas.find(x => x.id === id); if (!a) return;
      const cx = g.X(a.lon), cy = g.Y(a.lat), rr = Math.max(5 * g.r, Math.min(dx, dy) * 0.3);
      c.fillStyle = '#fde68a'; c.strokeStyle = 'rgba(2,8,23,.85)'; c.lineWidth = 1.2 * g.r;
      c.beginPath(); c.arc(cx, cy, rr, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#0b1a36'; c.font = `800 ${Math.round(rr * 1.3)}px system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(i + 1), cx, cy + 0.5);
    });
  }
  function loop(now) {
    const sc = document.querySelector('.scene[data-scene="fish"]');
    if (!sc || !sc.classList.contains('on')) { S.raf = 0; return; }
    draw(now);
    S.raf = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : requestAnimationFrame(loop);
  }

  const dayName = iso => { const d = new Date(iso + 'T00:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]; };
  const place = n => n ? `${n.km} km ${n.dir} of ${esc(n.name)}` : '';
  const when = ms => { const d = new Date(ms + TZ); return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`; };
  function fit(el) {   // shrink the words until they fit their column, like the other split screens
    if (!el || !el.clientHeight) return;
    let k = 1; el.style.setProperty('--k', '1');
    while (el.scrollHeight > el.clientHeight + 2 && k > 0.56) { k -= 0.04; el.style.setProperty('--k', k.toFixed(2)); }
  }

  function render() {
    load();
    const cv = $('fishCv'), info = $('fishInfo'), d = S.data;
    if (cv) picture(cv.clientWidth, cv.clientHeight);
    if (!d) { info.innerHTML = `<div class="ik">Fishing</div><div class="ib"><i class="sk sk-w6"></i></div><div class="is">Loading the FAD list and sea conditions…</div>`; draw(); return; }
    const L = d.ratings || {}, best = d.top && d.areas.find(a => a.id === d.top[0]);
    const nOff = (d.counts && d.counts.official) || 0;
    const list = (d.top || []).slice(0, TV.list || 5).map((id, i) => {
      const a = d.areas.find(x => x.id === id); if (!a) return '';
      const days = (a.days || []).slice(1).map(x => `${dayName(x.date)} ${esc((L[x.rating] || x.rating || '').toLowerCase())}`).join(', ');
      return row(`${i + 1} · ${esc(a.id)}`, `<i class="fs-dot" style="background:${RC[a.rating]}"></i>${place(a.near)}${a.fads ? ` · ${a.fads} FAD${a.fads > 1 ? 's' : ''}` : ''}<em class="fs-why">${esc((a.why || []).join(', '))}${days ? ` · ${days}` : ''}</em>`);
    }).join('');
    const m = d.moon || {}, se = d.season;
    const srcs = (d.sources || []).filter(s => s.attribution && s.kind !== 'reference').map(s => esc(s.attribution));
    if (TV.map_credit) srcs.push(esc(TV.map_credit));
    info.innerHTML = `<div class="ik">Fishing · ${nOff} official FADs</div>
      <div class="ib">${best ? esc(L[best.rating] || best.rating) : '--'}<small> ${best ? best.score + '/100' : ''}</small></div>
      <div class="is">${best ? `Best now: ${place(best.near)} (square ${esc(best.id)})` : 'No area rated yet'}</div>
      <div class="il">${list}
        ${row('Moon', `${esc(m.name || '')}, ${Math.round((m.illumination || 0) * 100)}% lit · new moon ${m.next_new ? when(m.next_new) : '--'}`)}
        ${se ? row('Season', esc(se.text)) : ''}</div>
      <p class="inote"><span class="fs-leg"><i style="background:${(d.kinds.fad_tuna || {}).color || '#38bdf8'}"></i>Tuna FAD <i style="background:${(d.kinds.fad_sport || {}).color || '#f472b6'}"></i>Sport FAD <i class="sq" style="background:${RC.good}"></i>${esc(L.good || 'Good')} <i class="sq" style="background:${RC.fair}"></i>${esc(L.fair || 'Fair')} <i class="sq" style="background:${RC.rough}"></i>${esc(L.rough || 'Too rough')}</span>
        ${esc(d.note || '')}${d.chl && d.chl.date ? ` Water colour from satellite pictures of ${when(Date.parse(d.chl.date))}.` : ''} ${srcs.join(' · ')}</p>`;
    S.t0 = performance.now(); draw();
    if (!S.raf) S.raf = requestAnimationFrame(loop);
    fit(info); setTimeout(() => fit(info), 700);
  }

  window.ATMOS_SCENES = Object.assign(window.ATMOS_SCENES || {}, { fish: render });
  load();
})();
