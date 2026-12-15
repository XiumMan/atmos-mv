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
  const S = { data: null, at: 0, img: null, imgOk: false, raf: 0, t0: 0, lit: null, edges: [], edgesFor: null };

  function load() {
    if (Date.now() - S.at < 120e3) return; S.at = Date.now();
    const get = window.ATMOS_DATA ? window.ATMOS_DATA.get(F.file || 'fishing.json', 26 * 3600e3) : Promise.resolve(null);
    get.then(j => { if (j && j.areas) { S.data = j; const sc = document.querySelector('.scene[data-scene="fish"]'); if (sc && sc.classList.contains('on')) render(); } }).catch(() => {});
  }
  function picture(w, h) {   // one satellite picture of the whole country, in plain latitude/longitude so the squares line up
    if (S.img || !TV.map_image) return;
    const [W, So, E, N] = BOX, ar = (E - W) / (N - So);
    const hp = Math.min(4000, Math.max(1200, Math.round(h * Math.min(1.5, devicePixelRatio || 1) * (BOX[3] - BOX[1]) / ((TV.tour && TV.tour.zoom_deg) || 1.3)))), wp = Math.round(hp * ar);
    const im = new Image(); im.decoding = 'async';
    im.onload = () => { S.imgOk = true; draw(); }; im.onerror = () => { S.imgOk = false; };
    im.src = TV.map_image.replace('{w}', W).replace('{s}', So).replace('{e}', E).replace('{n}', N).replace('{wpx}', wp).replace('{hpx}', hp);
    S.img = im;
  }

  // Camera: the whole country first, then a flight to each best area in turn, with a boat heading out from the
  // nearest atoll capital and a moving border round the water rated good. Timings and zoom are settings (fishing.tv).
  const T = Object.assign({ overview_s: 3, fly_s: 1.6, stop_s: 3.4, zoom_deg: 1.3, stops: 5 }, TV.tour || {});
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || TV.tour === false;
  const ez = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  function stopsOf(d) { return (d && d.top ? d.top : []).slice(0, T.stops).map(id => d.areas.find(a => a.id === id)).filter(Boolean); }
  function overview(cw, ch) {
    const [W, So, E, N] = BOX, pad = 0.04 * ch;
    return { cx: (W + E) / 2, cy: (So + N) / 2, k: Math.max((E - W) / (cw - pad * 2), (N - So) / (ch - pad * 2)) };
  }
  // where the camera is at time s (seconds since the scene opened): which stop, and how far into it
  function camera(s, cw, ch, list) {
    const ov = overview(cw, ch), n = list.length;
    if (!n || still()) return { v: ov, i: -1, hold: 0 };
    const at = a => ({ cx: a.lon, cy: a.lat, k: T.zoom_deg / ch });
    const per = T.fly_s + T.stop_s, total = T.overview_s + n * per + T.fly_s;
    let t = s % total;
    if (t < T.overview_s) return { v: ov, i: -1, hold: 0 };
    t -= T.overview_s;
    const i = Math.floor(t / per);
    if (i >= n) return { v: mix(at(list[n - 1]), ov, ez(Math.min(1, (t - n * per) / T.fly_s))), i: -1, hold: 0 };
    const u = t - i * per, from = i ? at(list[i - 1]) : ov;
    if (u < T.fly_s) return { v: mix(from, at(list[i]), ez(u / T.fly_s)), i, hold: 0, flying: true };
    return { v: at(list[i]), i, hold: (u - T.fly_s) / T.stop_s };
  }
  function mix(a, b, f) {   // zoom on a log scale so the flight feels even
    return { cx: a.cx + (b.cx - a.cx) * f, cy: a.cy + (b.cy - a.cy) * f, k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * f) };
  }
  function geom(cv, v) {
    const r = Math.min(1.5, devicePixelRatio || 1), cw = Math.max(10, Math.round(cv.clientWidth * r)), ch = Math.max(10, Math.round(cv.clientHeight * r));
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    return { r, cw, ch };
  }
  // the outer edges of the squares rated good, as line pieces, worked out once per data file
  function goodEdges(d) {
    if (S.edgesFor === d) return S.edges;
    const good = new Set(d.areas.filter(a => a.rating === 'good').map(a => `${Math.round(a.lon / STEP * 2)}:${Math.round(a.lat / STEP * 2)}`));
    const key = (lo, la) => `${Math.round(lo / STEP * 2)}:${Math.round(la / STEP * 2)}`, h = STEP / 2, out = [];
    for (const a of d.areas) {
      if (a.rating !== 'good') continue;
      const { lon, lat } = a;
      if (!good.has(key(lon, lat + STEP))) out.push([lon - h, lat + h, lon + h, lat + h]);
      if (!good.has(key(lon, lat - STEP))) out.push([lon - h, lat - h, lon + h, lat - h]);
      if (!good.has(key(lon - STEP, lat))) out.push([lon - h, lat - h, lon - h, lat + h]);
      if (!good.has(key(lon + STEP, lat))) out.push([lon + h, lat - h, lon + h, lat + h]);
    }
    S.edgesFor = d; S.edges = out; return out;
  }
  const DIRS = { N: [0, 1], NE: [0.7, 0.7], E: [1, 0], SE: [0.7, -0.7], S: [0, -1], SW: [-0.7, -0.7], W: [-1, 0], NW: [-0.7, 0.7] };
  function home(a) {   // the island the boat leaves from: the atoll capital named in the data, or a point back along its bearing
    const n = a.near || {};
    if (typeof n.lat === 'number' && typeof n.lon === 'number') return { lon: n.lon, lat: n.lat, name: n.name };
    const p = ((CFG.places || {})[F.near_kind || 'atoll'] || []).find(q => (q.capital || q.name) === n.name && typeof q.lat === 'number');
    if (p) return { lon: p.lon, lat: p.lat, name: n.name };
    const v = DIRS[n.dir] || [0, 1], km = Math.min(n.km || 25, 60) / 111;
    return { lon: a.lon - v[0] * km, lat: a.lat - v[1] * km, name: n.name };
  }
  function boat(c, x, y, ang, s, bob) {   // a small dhoni seen from above, pointing along ang
    c.save(); c.translate(x, y); c.rotate(ang); c.translate(0, Math.sin(bob) * 0.06 * s);
    c.fillStyle = '#f8fafc'; c.strokeStyle = 'rgba(2,8,23,.9)'; c.lineWidth = 0.12 * s;
    c.beginPath(); c.moveTo(s, 0); c.quadraticCurveTo(0.2 * s, -0.42 * s, -0.8 * s, -0.3 * s); c.lineTo(-0.8 * s, 0.3 * s); c.quadraticCurveTo(0.2 * s, 0.42 * s, s, 0); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#f59e0b'; c.fillRect(-0.45 * s, -0.17 * s, 0.6 * s, 0.34 * s);
    c.restore();
  }
  function pill(c, g, x, y, text, col) {
    c.font = `700 ${Math.round(13 * g.r)}px system-ui,sans-serif`;
    const w = c.measureText(text).width + 14 * g.r, h = 22 * g.r, px = Math.min(Math.max(4 * g.r, x - w / 2), g.cw - w - 4 * g.r), py = Math.max(4 * g.r, y - h);
    c.fillStyle = 'rgba(2,8,23,.78)'; c.strokeStyle = col; c.lineWidth = 1.2 * g.r;
    c.beginPath(); c.roundRect ? c.roundRect(px, py, w, h, h / 2) : c.rect(px, py, w, h); c.fill(); c.stroke();
    c.fillStyle = '#f8fafc'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, px + w / 2, py + h / 2 + 0.5);
  }

  function draw(now = performance.now()) {
    const cv = $('fishCv'); if (!cv || !cv.clientWidth) return;
    const g = geom(cv), c = cv.getContext('2d'), d = S.data;
    const s = Math.max(0, (now - S.t0) / 1000), list = stopsOf(d), cam = camera(s, g.cw, g.ch, list), v = cam.v;
    const X = lon => g.cw / 2 + (lon - v.cx) / v.k, Y = lat => g.ch / 2 - (lat - v.cy) / v.k, px = STEP / v.k;
    const [W, So, E, N] = BOX;
    c.fillStyle = '#03101f'; c.fillRect(0, 0, g.cw, g.ch);
    if (S.imgOk) { c.globalAlpha = 0.95; c.drawImage(S.img, X(W), Y(N), (E - W) / v.k, (N - So) / v.k); c.globalAlpha = 1; }
    else { c.fillStyle = 'rgba(8,30,70,.6)'; c.fillRect(X(W), Y(N), (E - W) / v.k, (N - So) / v.k); }
    if (!d) return;
    const t = Math.max(0, Math.min(1, s / 1.4)), ease = 1 - Math.pow(1 - t, 3), zoomed = Math.min(1, overview(g.cw, g.ch).k / v.k - 1);
    // rated squares (estimate): faint fill, fainter still when zoomed in so the reef and islands show
    for (const a of d.areas) {
      c.globalAlpha = (0.34 - 0.16 * zoomed) * ease; c.fillStyle = RC[a.rating] || RC.poor;
      c.fillRect(X(a.lon - STEP / 2) + 1, Y(a.lat + STEP / 2) + 1, px - 2, px - 2);
    }
    c.globalAlpha = 1;
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = g.r; c.beginPath();
    for (let lo = W; lo <= E + 1e-6; lo += STEP) { c.moveTo(X(lo), Y(N)); c.lineTo(X(lo), Y(So)); }
    for (let la = So; la <= N + 1e-6; la += STEP) { c.moveTo(X(W), Y(la)); c.lineTo(X(E), Y(la)); }
    c.stroke();
    // moving border round the water rated good
    c.save(); c.strokeStyle = RC.good; c.lineWidth = (1.6 + 1.4 * zoomed) * g.r; c.setLineDash([7 * g.r, 5 * g.r]); c.lineDashOffset = -now / 45;
    c.globalAlpha = 0.9 * ease; c.beginPath();
    for (const [a, b, e, f] of goodEdges(d)) { c.moveTo(X(a), Y(b)); c.lineTo(X(e), Y(f)); }
    c.stroke(); c.restore();
    // best areas outlined, the one being visited glowing
    const pulse = 0.5 + 0.5 * Math.sin(now / 520);
    list.forEach((a, i) => {
      const x = X(a.lon - STEP / 2), y = Y(a.lat + STEP / 2), on = i === cam.i;
      if (on) { c.fillStyle = `rgba(253,230,138,${0.10 + 0.08 * pulse})`; c.fillRect(x, y, px, px); }
      c.strokeStyle = `rgba(253,230,138,${on ? 1 : 0.55 + 0.45 * pulse})`; c.lineWidth = (on ? 3.5 : 2 + pulse * 1.5) * g.r; c.strokeRect(x + 2, y + 2, px - 4, px - 4);
    });
    // FADs (official positions)
    const K = d.kinds || {}, rd = Math.min(7 * g.r, Math.max(2.6 * g.r, px * 0.055)) * (0.4 + 0.6 * ease);
    for (const sp of d.spots) {
      const x = X(sp.lon), y = Y(sp.lat); if (x < -20 || y < -20 || x > g.cw + 20 || y > g.ch + 20) continue;
      c.fillStyle = (K[sp.kind] && K[sp.kind].color) || '#38bdf8'; c.strokeStyle = 'rgba(2,8,23,.9)'; c.lineWidth = 1.4 * g.r;
      c.beginPath(); c.arc(x, y, rd, 0, 7); c.fill(); c.stroke();
    }
    // the stop: island, boat, labels
    if (cam.i >= 0 && !cam.flying) {
      const a = list[cam.i], h = home(a), hx = X(h.lon), hy = Y(h.lat), ax = X(a.lon), ay = Y(a.lat);
      const f = ez(Math.min(1, cam.hold / 0.7));   // the boat runs out to the area, then circles it
      let bx = hx + (ax - hx) * f, by = hy + (ay - hy) * f, ang = Math.atan2(ay - hy, ax - hx);
      if (cam.hold > 0.7) { const w = (cam.hold - 0.7) * 5, rr = px * 0.18; bx = ax + Math.cos(w) * rr; by = ay + Math.sin(w) * rr; ang = w + Math.PI / 2; }
      c.save(); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.4 * g.r; c.setLineDash([3 * g.r, 4 * g.r]);
      c.beginPath(); c.moveTo(hx, hy); c.lineTo(bx, by); c.stroke(); c.restore();
      c.fillStyle = '#f8fafc'; c.beginPath(); c.arc(hx, hy, 4 * g.r, 0, 7); c.fill();
      if (h.name) pill(c, g, hx, hy - 8 * g.r, h.name, 'rgba(255,255,255,.5)');
      boat(c, bx, by, ang, 13 * g.r, now / 300);
      pill(c, g, ax, hy < ay ? Y(a.lat - STEP / 2) + 28 * g.r : Y(a.lat + STEP / 2) - 6 * g.r, `${cam.i + 1} · ${a.near ? `${a.near.km} km ${a.near.dir} of ${a.near.name}` : a.id}`, '#fde68a');
    }
    // rank numbers, small, in the middle of each best square
    list.forEach((a, i) => {
      const cx = X(a.lon), cy = Y(a.lat), rr = Math.min(13 * g.r, Math.max(5 * g.r, px * 0.3));
      if (i === cam.i && !cam.flying) return;
      c.fillStyle = '#fde68a'; c.strokeStyle = 'rgba(2,8,23,.85)'; c.lineWidth = 1.2 * g.r;
      c.beginPath(); c.arc(cx, cy, rr, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#0b1a36'; c.font = `800 ${Math.round(rr * 1.3)}px system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(i + 1), cx, cy + 0.5);
    });
    // light up the matching row in the list
    if (S.lit !== cam.i) {
      S.lit = cam.i;
      document.querySelectorAll('#fishInfo .il .ir').forEach((el, i) => el.classList.toggle('fs-on', i === cam.i));
    }
  }
  function loop(now) {
    const sc = document.querySelector('.scene[data-scene="fish"]');
    if (!sc || !sc.classList.contains('on')) { S.raf = 0; return; }
    draw(now);
    S.raf = still() && now - S.t0 > 1500 ? 0 : requestAnimationFrame(loop);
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
    S.t0 = performance.now(); S.lit = null; draw();
    if (!S.raf) S.raf = requestAnimationFrame(loop);
    fit(info); setTimeout(() => fit(info), 700);
  }

  window.ATMOS_SCENES = Object.assign(window.ATMOS_SCENES || {}, { fish: render });
  load();
})();
