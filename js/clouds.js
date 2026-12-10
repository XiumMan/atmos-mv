/* ATMOS // MV — Real cloud imagery and in-cloud lightning.
   Himawari-9 (JMA) through NASA GIBS: the red visible band by day (the clouds as the eye sees them, in grey)
   and the clean infrared band at night, turned back into grey cloud by its brightness temperature.
   Storm FX lights the clouds from inside at the coldest cloud tops (deep convection), where lightning is most
   likely: a placement from real cloud data, not observed lightning.
   Classic script: top-level names are shared with the other js/ files, loaded in order by index.html. */
'use strict';

/* =====================================================================
   14a. REAL CLOUDS
   ===================================================================== */
const GIBS_B = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/';
const isoZ = t => new Date(t).toISOString().slice(0, 19) + 'Z';
const CLD = { lut: new Map(), near: new Map(), cells: [], mask: null, box: null, at: 0, frameT: 0, busy: false, ok: false };
// The GIBS colour scale for the clean infrared band (Clean_Longwave_Infrared_Window_Band): [r, g, b, kelvin]
const CLD_CM = [[255,255,255,181.5],[127,0,127,182.5],[140,13,135,183.5],[153,25,142,184.5],[165,38,150,185.5],[178,51,157,186.5],[191,64,165,187.5],[204,76,173,188.5],[217,89,180,189.5],[229,102,188,190.5],[242,114,195,191.5],[255,127,203,192.5],[230,230,230,193.5],[204,204,204,194.5],[177,177,177,195.5],[155,155,155,196.5],[129,129,129,197.5],[102,102,102,198.5],[76,76,76,199.5],[54,54,54,200.5],[27,27,27,201.5],[5,5,5,202.5],[26,0,0,203.5],[51,0,0,204.5],[77,0,0,205.5],[102,0,0,206.5],[128,0,0,207.5],[153,0,0,208.5],[179,0,0,209.5],[204,0,0,210.5],[230,0,0,211.5],[255,0,0,212.5],[255,26,0,213.5],[255,51,0,214.5],[255,77,0,215.5],[255,102,0,216.5],[255,128,0,217.5],[255,153,0,218.5],[255,179,0,219.5],[255,204,0,220.5],[255,230,0,221.5],[255,255,0,222.5],[230,255,0,223.5],[204,255,0,224.5],[179,255,0,225.5],[153,255,0,226.5],[128,255,0,227.5],[102,255,0,228.5],[77,255,0,229.5],[51,255,0,230.5],[26,255,0,231.5],[0,255,0,232.5],[0,234,10,233.5],[0,212,19,234.5],[0,191,29,235.5],[0,170,38,236.5],[0,149,48,237.5],[0,128,58,238.5],[0,106,67,239.5],[0,85,77,240.5],[0,64,86,241.5],[0,42,96,242.3],[0,21,105,242.8],[0,0,115,243.3],[0,0,125,243.8],[0,13,122,244.3],[0,26,129,244.8],[0,38,136,245.3],[0,51,143,245.8],[0,64,150,246.3],[0,76,157,246.8],[0,89,164,247.3],[0,102,171,247.8],[0,115,178,248.3],[0,128,185,248.8],[0,140,192,249.3],[0,153,199,249.8],[0,166,206,250.3],[0,178,213,250.8],[0,191,220,251.3],[0,204,227,251.8],[0,217,234,252.3],[0,230,241,252.8],[0,242,248,253.3],[0,255,255,253.8],[197,197,197,254.3],[196,196,196,254.8],[194,194,194,255.3],[193,193,193,255.8],[192,192,192,256.3],[191,191,191,256.8],[189,189,189,257.3],[188,188,188,257.8],[187,187,187,258.3],[185,185,185,258.8],[184,184,184,259.3],[183,183,183,259.8],[181,181,181,260.3],[180,180,180,260.8],[179,179,179,261.3],[178,178,178,261.8],[176,176,176,262.3],[175,175,175,262.8],[174,174,174,263.3],[172,172,172,263.8],[171,171,171,264.3],[170,170,170,264.8],[169,169,169,265.3],[167,167,167,265.8],[166,166,166,266.3],[165,165,165,266.8],[163,163,163,267.3],[162,162,162,267.8],[161,161,161,268.3],[159,159,159,268.8],[158,158,158,269.3],[157,157,157,269.8],[156,156,156,270.3],[154,154,154,270.8],[153,153,153,271.3],[152,152,152,271.8],[150,150,150,272.3],[149,149,149,272.8],[148,148,148,273.3],[147,147,147,273.8],[145,145,145,274.3],[144,144,144,274.8],[143,143,143,275.3],[141,141,141,275.8],[140,140,140,276.3],[139,139,139,276.8],[138,138,138,277.3],[136,136,136,277.8],[135,135,135,278.3],[134,134,134,278.8],[132,132,132,279.3],[131,131,131,279.8],[130,130,130,280.3],[128,128,128,280.8],[127,127,127,281.3],[126,126,126,281.8],[125,125,125,282.3],[123,123,123,282.8],[122,122,122,283.3],[121,121,121,283.8],[119,119,119,284.3],[118,118,118,284.8],[117,117,117,285.3],[116,116,116,285.8],[114,114,114,286.3],[113,113,113,286.8],[112,112,112,287.3],[110,110,110,287.8],[109,109,109,288.3],[108,108,108,288.8],[106,106,106,289.3],[105,105,105,289.8],[104,104,104,290.3],[103,103,103,290.8],[101,101,101,291.3],[100,100,100,291.8],[99,99,99,292.3],[97,97,97,292.8],[96,96,96,293.3],[95,95,95,293.8],[94,94,94,294.3],[92,92,92,294.8],[91,91,91,295.3],[90,90,90,295.8],[88,88,88,296.3],[87,87,87,296.8],[86,86,86,297.3],[84,84,84,297.8],[83,83,83,298.3],[82,82,82,298.8],[81,81,81,299.3],[79,79,79,299.8],[78,78,78,300.3],[77,77,77,300.8],[75,75,75,301.3],[74,74,74,301.8],[73,73,73,302.3],[72,72,72,302.8],[70,70,70,303.3],[69,69,69,303.8],[68,68,68,304.3],[66,66,66,304.8],[65,65,65,305.3],[64,64,64,305.8],[62,62,62,306.3],[61,61,61,306.8],[60,60,60,307.3],[59,59,59,307.8],[57,57,57,308.3],[56,56,56,308.8],[55,55,55,309.3],[53,53,53,309.8],[52,52,52,310.3],[51,51,51,310.8],[50,50,50,311.3],[48,48,48,311.8],[47,47,47,312.3],[46,46,46,312.8],[44,44,44,313.3],[43,43,43,313.8],[42,42,42,314.3],[41,41,41,314.8],[39,39,39,315.3],[38,38,38,315.8],[37,37,37,316.3],[35,35,35,316.8],[34,34,34,317.3],[33,33,33,317.8],[31,31,31,318.3],[30,30,30,318.8],[29,29,29,319.3],[28,28,28,319.8],[26,26,26,320.3],[25,25,25,320.8],[24,24,24,321.3],[22,22,22,321.8],[21,21,21,322.3],[20,20,20,322.8],[19,19,19,323.3],[17,17,17,323.8],[16,16,16,324.3],[15,15,15,324.8],[13,13,13,325.3],[12,12,12,325.8],[11,11,11,326.3],[9,9,9,326.8],[8,8,8,327.3],[7,7,7,327.8],[6,6,6,328.3],[4,4,4,328.8],[3,3,3,329.3],[2,2,2,329.8],[1,1,1,330.0]];
// The scale uses grey twice: the coldest cores (193–203 K, between pink and dark red) and the ordinary ramp from
// 254 K (light grey) to 330 K (black). A grey pixel is read as core only when it sits next to core colours.
const CLD_COL = CLD_CM.filter(([r, g, b]) => !(Math.abs(r - g) < 3 && Math.abs(g - b) < 3));
CLD_COL.forEach(([r, g, b, k]) => CLD.lut.set(r << 16 | g << 8 | b, k));
const COLD_G = [[255, 181.5], [230, 193.5], [204, 194.5], [177, 195.5], [155, 196.5], [129, 197.5], [102, 198.5], [76, 199.5], [54, 200.5], [27, 201.5], [5, 202.5], [0, 202.8]];
function coldGreyK(v) { for (let i = 1; i < COLD_G.length; i++) if (v >= COLD_G[i][0]) { const [a, ka] = COLD_G[i - 1], [b, kb] = COLD_G[i]; return kb + (ka - kb) * (v - b) / (a - b); } return 202.8; }
const warmGreyK = v => 254.3 + (197 - v) * .3862;
function irKelvin(r, g, b) {   // colours (not greys): exact, else the nearest colour on the scale
  const key = r << 16 | g << 8 | b, hit = CLD.lut.get(key) ?? CLD.near.get(key);
  if (hit !== undefined) return hit;
  let best = 1e9, k = 0;
  for (const [R, G, B, K] of CLD_COL) { const d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2; if (d < best) { best = d; k = K; } }
  CLD.near.set(key, k); return k;
}
function irKelvinGrid(d, w = 256) {
  // Tiles are resampled, so cloud edges hold blends of two scale colours (grey with blue, say) that match nothing.
  // Those take the average of the clean pixels around them; greys take the cold ramp only beside core colours.
  const n = d.length / 4, h = n / w, K = new Float32Array(n), kind = new Uint8Array(n), core = new Uint8Array(n), near = new Uint8Array(n), tmp = new Uint8Array(n), R3 = 3;
  for (let q = 0, p = 0; q < n; q++, p += 4) {
    if (!d[p + 3]) { K[q] = NaN; continue; }
    const r = d[p], g = d[p + 1], b = d[p + 2];
    if (Math.abs(r - g) < 6 && Math.abs(g - b) < 6) { kind[q] = 1; if (r > 200) { K[q] = coldGreyK(r); core[q] = 1; } continue; }
    const hit = CLD.lut.get(r << 16 | g << 8 | b);
    if (hit !== undefined) { K[q] = hit; if (hit < 212) core[q] = 1; } else kind[q] = 2;
  }
  // distance to the nearest core colour (in pixels, up to 9), by two separable passes
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 9; for (let i = -8; i <= 8; i++) { const X = x + i; if (X >= 0 && X < w && core[y * w + X]) m = Math.min(m, Math.abs(i)); } tmp[y * w + x] = m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 9; for (let j = -8; j <= 8; j++) { const Y = y + j; if (Y >= 0 && Y < h) m = Math.min(m, Math.max(Math.abs(j), tmp[Y * w + x])); } near[y * w + x] = m; }
  // light greys within 3 px of a core are core; near-black greys (≥ 305 K otherwise, hotter than any sea here) within 8 px
  for (let q = 0, p = 0; q < n; q++, p += 4) if (kind[q] === 1 && d[p] <= 200) K[q] = near[q] <= (d[p] < 66 ? 8 : R3) ? coldGreyK(d[p]) : warmGreyK(d[p]);
  for (let q = 0; q < n; q++) if (kind[q] === 2) {
    const x = q % w, y = (q / w) | 0; let s = 0, m = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const o = Y * w + X; if (kind[o] !== 2 && K[o] === K[o]) { s += K[o]; m++; } }
    K[q] = m ? s / m : irKelvin(d[q * 4], d[q * 4 + 1], d[q * 4 + 2]);
  }
  return K;
}
// sun elevation in degrees (NOAA low-precision formula; plenty for choosing day or night imagery)
function sunEl(t, lat, lon) {
  const d = t / 864e5 - 10957.5, g = rad(357.529 + .98560028 * d), q = 280.459 + .98564736 * d;
  const L = rad(q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)), e = rad(23.439 - 3.6e-7 * d);
  const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const H = rad(((18.697374558 + 24.06570982441908 * d) % 24) * 15 + lon) - ra;
  return deg(Math.asin(Math.sin(rad(lat)) * Math.sin(dec) + Math.cos(rad(lat)) * Math.cos(dec) * Math.cos(H)));
}
// one satellite frame: visible light while the sun is well up over the storm, infrared otherwise
function cloudFrame(t, lat, lon) {
  t = Math.floor(t / 600e3) * 600e3;   // Himawari scans every 10 minutes
  const day = sunEl(t, lat, lon) > 12;
  return { t, kind: day ? 'vis' : 'ir', max: day ? 7 : 6, url: `cld://${day ? 'vis' : 'ir'}/${isoZ(t)}/{z}/{y}/{x}` };
}
const cldSrc = (kind, iso, z, y, x) => kind === 'vis'
  ? `${GIBS_B}Himawari_AHI_Band3_Red_Visible_1km/default/${iso}/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`
  : `${GIBS_B}Himawari_AHI_Band13_Clean_Infrared/default/${iso}/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
const irCloud = k => clamp((292 - k) / 92, 0, 1);   // warm sea (≥ 292 K) → 0, deep cloud tops (≤ 200 K) → 1
function cldCanvas(w, h) { if (window.OffscreenCanvas) return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
async function cldPixels(kind, iso, z, y, x, signal) {
  const r = await fetch(cldSrc(kind, iso, z, y, x), { signal });
  if (!r.ok) throw new Error(`satellite tile ${r.status}`);
  const bmp = await createImageBitmap(await r.blob()), cv = cldCanvas(256, 256), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0, 256, 256); if (bmp.close) bmp.close();
  return { cv, cx, im: cx.getImageData(0, 0, 256, 256) };
}
// grey cloud on a dark, partly see-through sea: the map's atolls still show through between the clouds
function cldShade(kind, d) {
  const K = kind === 'ir' ? irKelvinGrid(d) : null;
  for (let i = 0, q = 0; i < d.length; i += 4, q++) {
    if (!d[i + 3]) continue;
    const v = K ? irCloud(K[q]) : d[i] / 255;
    const s = clamp((v - .1) / .38, 0, 1), a = .5 + .5 * s * s * (3 - 2 * s), G = 255 * Math.pow(v, K ? .9 : .85);
    d[i] = G * .97; d[i + 1] = G * .985; d[i + 2] = Math.min(255, G * 1.02 + 6); d[i + 3] = 255 * a;
  }
}
function cldProtocol() {
  if (cldProtocol.done || !window.maplibregl || !maplibregl.addProtocol) return; cldProtocol.done = true;
  // the map library accepts an ImageBitmap straight from a protocol, so no re-encoding is needed
  maplibregl.addProtocol('cld', async (req, ac) => {
    const [kind, iso, z, y, x] = req.url.slice(6).split('/');
    const { im } = await cldPixels(kind, iso, z, y, x, ac && ac.signal);
    cldShade(kind, im.data); CLD.ok = true;
    return { data: await createImageBitmap(im) };
  });
}

/* ---------- lightning sites: the coldest cloud tops near the storm (infrared, 3 × 3 tiles at zoom 5) ---------- */
const CLD_Z = 6, CLD_N = 2 ** CLD_Z;   // the infrared is 2 km per pixel here: the glow follows real cloud edges
const lon2tx = lon => (lon + 180) / 360 * CLD_N;
const lat2ty = lat => (1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2 * CLD_N;
const tx2lon = x => x / CLD_N * 360 - 180;
const ty2lat = y => deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / CLD_N))));
async function cldCells(t) {
  if (CLD.busy || !window.createImageBitmap) return; CLD.busy = true;
  try {
    const iso = isoZ(Math.floor(t / 600e3) * 600e3), cx0 = Math.floor(lon2tx(eye.lon)) - 1, cy0 = Math.floor(lat2ty(eye.lat)) - 1;
    const mask = cldCanvas(768, 768), mx = mask.getContext('2d'), M = mx.createImageData(768, 768), K = new Float32Array(768 * 768).fill(300);
    let got = 0;
    await Promise.all([0, 1, 2].flatMap(j => [0, 1, 2].map(async i => {
      try {
        const { im } = await cldPixels('ir', iso, CLD_Z, cy0 + j, cx0 + i), T = irKelvinGrid(im.data);
        for (let q = 0; q < T.length; q++) {
          const k = T[q]; if (k !== k) continue;
          const X = i * 256 + (q & 255), Y = j * 256 + (q >> 8), o = Y * 768 + X;
          K[o] = k; const c = clamp((265 - k) / 60, 0, 1);   // how much the cloud would glow: thick, cold cloud most
          M.data[o * 4] = M.data[o * 4 + 1] = M.data[o * 4 + 2] = 255; M.data[o * 4 + 3] = 255 * (.08 + .92 * c);
        }
        got++;
      } catch (e) { }
    })));
    if (!got) return;
    mx.putImageData(M, 0, 0);
    // convective cores: the coldest pixel of each 12 × 12 block colder than 215 K
    const cells = [];
    for (let by = 0; by < 768; by += 12) for (let bx = 0; bx < 768; bx += 12) {
      let m = 999, mxp = 0, myp = 0;
      for (let y = by; y < by + 12; y++) for (let x = bx; x < bx + 12; x++) { const k = K[y * 768 + x]; if (k < m) { m = k; mxp = x; myp = y; } }
      if (m < 215) cells.push({ lon: tx2lon(cx0 + mxp / 256), lat: ty2lat(cy0 + myp / 256), w: Math.min(30, 215 - m) + 2, k: m });
    }
    CLD.mask = mask; CLD.box = { x0: cx0, y0: cy0 }; CLD.cells = cells; CLD.frameT = t; CLD.at = Date.now();
    renderFxNote();
  } finally { CLD.busy = false; }
}
function renderFxNote() {
  const el = $('fxData'); if (!el) return;
  el.textContent = !CLD.at ? 'Cloud-top data: loading…' : CLD.cells.length ? `Glow placed on cloud tops colder than −58 °C · Himawari-9 infrared ${fmtMVT(CLD.frameT, false)} MVT` : `No cloud tops colder than −58 °C near the storm in the ${fmtMVT(CLD.frameT, false)} MVT image, so no glow`;
}
// mask pixel position of a point (fractional, in the 768 × 768 mosaic)
const cldMaskXY = (lon, lat) => [(lon2tx(lon) - CLD.box.x0) * 256, (lat2ty(lat) - CLD.box.y0) * 256];
