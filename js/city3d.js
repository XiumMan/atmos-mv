/* ATMOS // MV: Greater Malé in 3D (Malé, Villimalé, Hulhulé, Hulhumalé), shared by the TV's island view (live.html)
   and the dashboard's map (index.html).

   The model (city/greater-male.bin + .json) is built by scripts/city/build_city.py from open data: every building's
   real outline (OpenStreetMap, Google Open Buildings, Microsoft and Esri Community Maps footprints, via Overture Maps),
   its height where a mapper recorded one and an estimate where none did, and the big mosques modelled from public
   descriptions. docs/CITY3D.md says what is measured and what is estimated, and the licences.

   Drawing is plain WebGL (1 or 2), one small shader for both pages:
   - TV: an offscreen canvas, projected exactly like live.js's isoProj (same tilt, turn and perspective), copied into
     the 3D overlay between the island's shore and the clouds. With no WebGL, live.js keeps its 2D boxes.
   - Map: a MapLibre custom 3D layer, sharing the map's depth with its other 3D layers.
   Roofs are coloured from the satellite picture of the island in view (Esri World Imagery, read in the browser at
   run time, never stored); walls get a colour from the data where it has one, else a pastel like Malé's streets, with
   a window grid by floor, lit windows at night, and darker shop fronts at street level. Trees on the TV are the
   live channel's Blender palms, standing in the same 3D space so buildings hide what is behind them. */
(function () {
  'use strict';
  const CITY = { base: 'city/greater-male', meta: null, geo: null, p: null };
  const R = 6378137, rad = d => d * Math.PI / 180;
  const mpp0 = lat => 156543.034 * Math.cos(rad(lat));   // metres per zoom-0 world pixel (256 px wide world)
  const wx0 = lon => (lon + 180) / 360 * 256, wy0 = lat => { const s = Math.sin(rad(lat)); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };
  const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  // ------------------------------------------------------------------ loading
  async function fetchBin(url) {
    if (typeof DecompressionStream === 'function') {   // the gzip copy is about a third of the size; Vercel serves .bin as is
      try { const r = await fetch(url + '.bin.gz?v=__BUILD__'); if (r.ok) return await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); } catch (e) { /* use the plain copy */ }
    }
    const r = await fetch(url + '.bin?v=__BUILD__'); if (!r.ok) throw new Error('city model ' + r.status); return r.arrayBuffer();
  }
  function load(base) {
    if (CITY.p) return CITY.p;
    if (base) CITY.base = base.replace(/\.(bin|json)$/, '');
    CITY.p = Promise.all([fetch(CITY.base + '.json?v=__BUILD__').then(r => { if (!r.ok) throw new Error('city meta ' + r.status); return r.json(); }), fetchBin(CITY.base)])
      .then(([meta, buf]) => { CITY.meta = meta; CITY.geo = build(meta, buf); return CITY; })
      .catch(e => { console.warn('[city3d]', e); CITY.p = null; CITY.failed = (CITY.failed || 0) + 1; return null; });
    return CITY.p;
  }

  // ------------------------------------------------------------------ geometry
  // one vertex: position (3 floats, metres east/north/up from the model origin), normal + kind (4 int8),
  // colour (4 uint8: rgb, alpha = 255 for walls / 254 for roofs / 253 for shaped parts), wall coordinates
  // (2 floats: metres along the wall, metres up) = 28 bytes
  const STRIDE = 28;
  const PALE = [[244, 241, 232], [240, 236, 224], [236, 228, 206], [246, 246, 244], [214, 228, 236], [222, 236, 222], [240, 224, 216], [246, 236, 200], [226, 226, 222], [232, 238, 244], [244, 241, 232], [238, 238, 234]];
  const WALL = { office: [[176, 200, 214], [150, 182, 204], [236, 238, 240]], hotel: [[244, 240, 230], [170, 196, 210]], civic: [[242, 238, 228], [236, 230, 214]], school: [[246, 236, 204], [236, 240, 228], [244, 228, 214]],
    hospital: [[238, 242, 246], [228, 236, 240]], industry: [[204, 208, 210], [190, 196, 200], [214, 210, 200]], hangar: [[206, 210, 214]], tank: [[214, 218, 220]], mosque: [[246, 246, 242]], roof: [[206, 206, 202]] };
  const ROOF = [[184, 182, 178], [168, 170, 172], [198, 194, 186], [176, 172, 164], [190, 190, 192], [160, 160, 158], [184, 182, 178], [206, 204, 198], [174, 176, 180], [192, 186, 176], [160, 98, 84], [104, 136, 162], [120, 150, 124], [180, 178, 170]];   // mostly bare concrete, a few painted sheets
  function Chunks() {
    const L = []; let cur = null;
    const open = nv => { if (!cur || cur.nv + nv > 65000) { cur = { v: new ArrayBuffer(65536 * STRIDE), nv: 0, i: [], f: null, b: null, u: null }; cur.f = new Float32Array(cur.v); cur.b = new Int8Array(cur.v); cur.u = new Uint8Array(cur.v); L.push(cur); } return cur; };
    const vert = (c, x, y, z, nx, ny, nz, kind, col, a, wu, wv) => {
      const o = c.nv * STRIDE, f = o >> 2; c.f[f] = x; c.f[f + 1] = y; c.f[f + 2] = z;
      c.b[o + 12] = Math.round(nx * 127); c.b[o + 13] = Math.round(ny * 127); c.b[o + 14] = Math.round(nz * 127); c.b[o + 15] = kind;
      c.u[o + 16] = col[0]; c.u[o + 17] = col[1]; c.u[o + 18] = col[2]; c.u[o + 19] = a; c.f[f + 5] = wu; c.f[f + 6] = wv; return c.nv++;
    };
    return { L, open, vert };
  }
  function build(meta, buf) {
    const dv = new DataView(buf), U = meta.unit, IB = meta.info_bytes || 18, K = meta.kinds;
    const n = dv.getUint32(4, true), np = dv.getUint32(8, true), nt = dv.getUint32(12, true), nr = dv.getUint32(16, true);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'ATC1') throw new Error('not a city model');
    const al = x => (x + 3) & ~3; let o = 24; const oInfo = o; o = al(o + n * IB);
    const rl = new Uint16Array(buf, o, nr); o = al(o + nr * 2); const xy = new Int16Array(buf, o, np * 2); o = al(o + np * 4); const ix = new Uint16Array(buf, o, nt * 3);
    const C = Chunks(), KI = {}; K.forEach((k, i) => KI[k] = i);
    let pp = 0, tp = 0, rp = 0;
    const isl = Object.keys(meta.islands);
    const bx = { n, isl: new Uint8Array(n) };
    for (let b = 0; b < n; b++) {
      const q = oInfo + b * IB, nv = dv.getUint16(q, true), ntr = dv.getUint16(q + 2, true), nring = dv.getUint8(q + 4), kind = dv.getUint8(q + 5);
      const h = dv.getUint16(q + 6, true) / 10, base = dv.getUint16(q + 8, true) / 10, fl = dv.getUint8(q + 10), il = dv.getUint8(q + 11);
      const wallD = [dv.getUint8(q + 12), dv.getUint8(q + 13), dv.getUint8(q + 14)], roofD = [dv.getUint8(q + 15), dv.getUint8(q + 16), dv.getUint8(q + 17)];
      bx.isl[b] = il; const kn = K[kind], u = hash(b, 7);
      const pal = WALL[kn] || PALE, wall = fl & 2 ? wallD : pal[Math.floor(u * pal.length) % pal.length];
      const roof = fl & 4 ? roofD : kn === 'tank' ? [222, 224, 226] : kn === 'industry' || kn === 'hangar' ? [196, 200, 204] : ROOF[Math.floor(hash(b, 3) * ROOF.length)];
      // edges: 4 vertices and 2 triangles each; roof: its own triangles
      let ne = 0; for (let r = 0; r < nring; r++) ne += rl[rp + r];
      const c = C.open(nv + ne * 4), v0 = c.nv;
      for (let k = 0; k < nv; k++) C.vert(c, xy[(pp + k) * 2] * U, xy[(pp + k) * 2 + 1] * U, h, 0, 0, 1, kind, roof, 254, 0, h);
      for (let t = 0; t < ntr; t++) c.i.push(v0 + ix[(tp + t) * 3], v0 + ix[(tp + t) * 3 + 1], v0 + ix[(tp + t) * 3 + 2]);
      let s = 0;
      for (let r = 0; r < nring; r++) {
        const m = rl[rp + r]; let A = 0;
        for (let k = 0; k < m; k++) { const a = pp + s + k, bb = pp + s + (k + 1) % m; A += xy[a * 2] * xy[bb * 2 + 1] - xy[bb * 2] * xy[a * 2 + 1]; }
        const sg = (A > 0 ? 1 : -1) * (r === 0 ? 1 : -1); let run = 0;
        for (let k = 0; k < m; k++) {
          const a = pp + s + k, bb = pp + s + (k + 1) % m, ax = xy[a * 2] * U, ay = xy[a * 2 + 1] * U, bxx = xy[bb * 2] * U, by = xy[bb * 2 + 1] * U, dx = bxx - ax, dy = by - ay, L = Math.hypot(dx, dy);
          if (L < .05) continue; const nx = sg * dy / L, ny = -sg * dx / L;
          const i0 = C.vert(c, ax, ay, base, nx, ny, 0, kind, wall, 255, run, base), i1 = C.vert(c, bxx, by, base, nx, ny, 0, kind, wall, 255, run + L, base);
          const i2 = C.vert(c, bxx, by, h, nx, ny, 0, kind, wall, 255, run + L, h), i3 = C.vert(c, ax, ay, h, nx, ny, 0, kind, wall, 255, run, h);
          c.i.push(i0, i1, i2, i0, i2, i3); run += L;
        }
        s += m;
      }
      pp += nv; tp += ntr; rp += nring;
    }
    landmarks(meta.landmarks || [], C, KI.landmark || 14);
    return { chunks: C.L.map(c => ({ v: new Uint8Array(c.v, 0, c.nv * STRIDE), i: new Uint16Array(c.i), n: c.i.length })), bx, isl };
  }
  // a shape turned on a lathe: profile [[radius, height, colour]...] from the bottom up, around (cx, cy)
  function lathe(C, kind, cx, cy, prof, seg, flat) {
    const nv = prof.length * (seg + 1) * (flat ? 2 : 1) + 8, c = C.open(flat ? prof.length * seg * 4 : nv);
    if (flat) {   // pleated (each face lit on its own), for the tent roof
      for (let j = 0; j < prof.length - 1; j++) for (let s = 0; s < seg; s++) {
        const P = [[s, j], [s + 1, j], [s + 1, j + 1], [s, j + 1]].map(([ss, jj]) => { const a = ss / seg * 2 * Math.PI, rr = prof[jj][0] * (ss % 2 ? .93 : 1); return [cx + rr * Math.cos(a), cy + rr * Math.sin(a), prof[jj][1]]; });
        const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2], vx = P[3][0] - P[0][0], vy = P[3][1] - P[0][1], vz = P[3][2] - P[0][2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const id = P.map(p => C.vert(c, p[0], p[1], p[2], nx, ny, nz, kind, prof[j][2], 253, 0, p[2])); c.i.push(id[0], id[1], id[2], id[0], id[2], id[3]);
      }
      return;
    }
    const v0 = c.nv;
    for (let j = 0; j < prof.length; j++) {
      const a0 = prof[Math.max(0, j - 1)], a1 = prof[Math.min(prof.length - 1, j + 1)], dr = a1[0] - a0[0], dz = a1[1] - a0[1], L = Math.hypot(dr, dz) || 1, nr = dz / L, nz = -dr / L;
      for (let s = 0; s <= seg; s++) { const a = s / seg * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), r = prof[j][0];
        C.vert(c, cx + r * ca, cy + r * sa, prof[j][1], nr * ca, nr * sa, nz, kind, prof[j][2], 253, 0, prof[j][1]); }
    }
    for (let j = 0; j < prof.length - 1; j++) for (let s = 0; s < seg; s++) { const a = v0 + j * (seg + 1) + s, b = a + seg + 1; c.i.push(a, a + 1, b + 1, a, b + 1, b); }
  }
  function landmarks(list, C, kind) {
    const ring = (r, z, col) => [r, z, col];
    for (const l of list) {
      const [x, y] = l.at, col = l.col || [244, 242, 236];
      if (l.t === 'dome') {   // a drum, the dome, and a finial with its crescent
        const P = [ring(l.r, l.base, col), ring(l.r, l.base + l.drum, col)], cap = [214, 176, 72];
        for (let k = 1; k <= 10; k++) { const a = k / 10 * Math.PI / 2; P.push(ring(l.r * (Math.cos(a) + .08 * Math.sin(2 * a)), l.base + l.drum + l.h * Math.sin(a), col)); }
        const top = l.base + l.drum + l.h; P.push(ring(l.r * .07, top + .6, cap), ring(l.r * .03, top + 2.6, cap), ring(0, top + 3.4, cap));
        lathe(C, kind, x, y, P, 28);
      } else if (l.t === 'tent') {   // King Salman Mosque's tapered tent roof, pleated, with a short spire
        lathe(C, kind, x, y, [ring(l.r, l.base, col), ring(l.r * .55, l.base + l.h * .55, col), ring(l.r * .16, l.base + l.h, col)], 24, true);
        lathe(C, kind, x, y, [ring(l.r * .16, l.base + l.h, col), ring(l.r * .05, l.base + l.h + 4, [214, 176, 72]), ring(0, l.base + l.h + 7, [214, 176, 72])], 12);
      } else if (l.t === 'minaret') {
        const r = l.r, h = l.h, cap = l.cap || [214, 176, 72], W = col;
        if (l.style === 'munnaaru') {   // Malé's Munnaaru: round tiers like a ship's funnel, white with blue bands
          const B = l.band || [48, 104, 170];
          lathe(C, kind, x, y, [ring(r, 0, W), ring(r, h * .36, W), ring(r * 1.1, h * .36, B), ring(r * 1.1, h * .42, B), ring(r * .84, h * .42, W), ring(r * .84, h * .68, W), ring(r * .95, h * .68, B), ring(r * .95, h * .73, B),
            ring(r * .66, h * .73, W), ring(r * .66, h * .88, W), ring(r * .5, h * .9, B), ring(r * .44, h * .95, W), ring(r * .2, h * .99, W), ring(0, h, W)], 18);
        } else {   // a slim minaret with a balcony and a pointed cap
          const g = l.style === 'grand';
          lathe(C, kind, x, y, [ring(r, 0, W), ring(r, h * (g ? .6 : .7), W), ring(r * 1.5, h * (g ? .6 : .7), W), ring(r * 1.5, h * (g ? .64 : .74), W), ring(r * .82, h * (g ? .64 : .74), W),
            ring(r * .82, h * .85, W), ring(r * 1.25, h * .85, W), ring(r * 1.25, h * .87, W), ring(r * .62, h * .87, W), ring(r * .62, h * .91, cap), ring(r * .55, h * .93, cap), ring(0, h, cap)], g ? 16 : 10);
        }
      }
    }
  }

  // ------------------------------------------------------------------ shaders
  const VS = `
attribute vec3 aP; attribute vec4 aN; attribute vec4 aC; attribute vec2 aW;
uniform float uMode, uGrow, uHX, uK, uTh, uD, uS; uniform vec2 uO, uView; uniform vec4 uIso; uniform mat4 uMat; uniform vec4 uTex0, uTex1;
varying vec3 vN; varying vec3 vC; varying vec2 vW; varying vec2 vUV0, vUV1; varying float vKind, vPart, vSeed;
void main() {
  float h = aP.z * uGrow;
  vN = aN.xyz / 127.0; vC = aC.rgb; vW = vec2(aW.x, aW.y * uGrow); vKind = aN.w; vPart = floor(aC.a * 255.0 + .5);
  vSeed = fract(sin(dot(aC.rgb, vec3(12.9898, 78.233, 37.719))) * 43758.5453);   // one value per building (its wall colour)
  vUV0 = (aP.xy - uTex0.xy) / uTex0.zw; vUV1 = (aP.xy - uTex1.xy) / uTex1.zw;
  if (uMode < .5) {   // the TV: the same projection as live.js's isoProj
    vec2 m = uO + vec2(aP.x, -aP.y) * uK, r = m - uIso.xy; float hp = h * uK * uHX, c = cos(uTh), s = sin(uTh);
    float X = (r.x * c - r.y * s) * uIso.z, Y = (r.x * s + r.y * c) * uIso.z;
    float y2 = Y * cos(uIso.w) - hp * uIso.z * sin(uIso.w), z = Y * sin(uIso.w) + hp * uIso.z * cos(uIso.w), w = 1.0 - z / uD;
    vec2 sc = uIso.xy + vec2(X, y2) / w, nd = vec2(sc.x / uView.x * 2.0 - 1.0, 1.0 - sc.y / uView.y * 2.0);
    gl_Position = vec4(nd * w, w - .05, w);
  } else {            // the map: MapLibre's matrix, already moved to the model's origin
    gl_Position = uMat * vec4(aP.x * uS, -aP.y * uS, h * uS * uHX, 1.0);
  }
}`;
  const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uRoof0, uRoof1; uniform float uHas0, uHas1, uNight, uLight, uAlpha, uPxM; uniform vec3 uSun;
varying vec3 vN; varying vec3 vC; varying vec2 vW; varying vec2 vUV0, vUV1; varying float vKind, vPart, vSeed;
bool inside(vec2 u) { return u.x > 0.0 && u.x < 1.0 && u.y > 0.0 && u.y < 1.0; }
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
void main() {
  vec3 col = vC; vec3 n = normalize(vN);
  float k = floor(vKind + .5);   // 0 other 1 home 2 flats 3 shop 4 office 5 civic 6 school 7 mosque 8 hospital 9 industry 10 hotel 11 roof 12 tank 13 minaret 14 landmark 15 hangar
  float lit = 0.0;
  if (vPart > 253.5 && vPart < 254.5) {   // a roof: the satellite picture where we have it
    if (uHas0 > .5 && inside(vUV0)) col = mix(col, texture2D(uRoof0, vec2(vUV0.x, 1.0 - vUV0.y)).rgb * 1.08 + .02, .88);
    else if (uHas1 > .5 && inside(vUV1)) col = mix(col, texture2D(uRoof1, vec2(vUV1.x, 1.0 - vUV1.y)).rgb * 1.08 + .02, .88);
  } else if (vPart > 254.5) {             // a wall: floors, windows and shop fronts
    bool win = k < 11.0 && k != 7.0 && k != 9.0;
    float fh = (k == 4.0 || k == 3.0 || k == 6.0) ? 3.6 : (k == 5.0 || k == 8.0) ? 4.0 : 3.2, bay = (k == 4.0 || k == 10.0) ? 1.8 : 2.6;
    float fy = fract(vW.y / fh), fx = fract(vW.x / bay), fl = floor(vW.y / fh), bi = floor(vW.x / bay);
    float sharp = smoothstep(2.5, 7.0, uPxM * bay);   // windows fade to an even tint where they would be smaller than a few pixels
    if (win && vW.y > fh) {
      float glass = step(.32, fy) * step(fy, .8) * step(.16, fx) * step(fx, .84);
      if (k == 4.0 || k == 10.0) glass = max(glass, step(.12, fy) * step(fy, .9) * .7);
      vec3 gl = mix(vec3(.18, .25, .32), vec3(.42, .55, .66), clamp(n.y * .5 + .5, 0., 1.) * .5);
      col = mix(col, gl, mix(.3, glass * .78, sharp));
      lit = mix(.1 + .1 * vSeed, glass * step(h21(vec2(bi, fl) + vSeed * 97.0), (k == 4.0 ? .22 : .38)), sharp);
    } else if (win && vW.y <= fh) {         // street level: darker shop fronts and doors
      float door = step(.1, fy) * step(fy, .86) * step(.08, fx) * step(fx, .92);
      col = mix(col, vec3(.2, .22, .24), mix(.35, door * .6, sharp)); lit = mix(.12, door * step(h21(vec2(bi, 3.7) + vSeed * 31.0), .55) * .8, sharp);
    } else if (k == 9.0 || k == 15.0) {    // sheds and hangars: ribbed cladding
      col *= .92 + .08 * step(.5, fract(vW.x / .9));
    }
    col *= mix(.72, 1.0, smoothstep(0.0, 5.0, vW.y));   // darker near the ground
  }
  float dif = max(dot(n, normalize(uSun)), 0.0), sky = .5 + .5 * n.z;
  vec3 c = col * (.42 + .22 * sky + .55 * dif) * uLight;
  c = mix(c, c * vec3(.2, .24, .36), uNight);   // night: blue dark
  c += lit * uNight * mix(vec3(1., .78, .46), vec3(.86, .9, 1.), step(.7, vSeed)) * .95;
  gl_FragColor = vec4(c * uAlpha, uAlpha);
}`;
  // trees (TV only): sprites standing upright at their foot, depth-tested against the buildings
  const TVS = `
attribute vec3 aF; attribute vec4 aQ; attribute vec2 aU;   // foot (metres) + sway phase; corner x/y, size (metres), width/height; texture place
uniform float uGrow, uHX, uK, uTh, uD, uT, uLean, uAmp, uSp; uniform vec2 uO, uView; uniform vec4 uIso;
varying vec2 vT;
void main() {
  vec2 m = uO + vec2(aF.x, -aF.y) * uK, r = m - uIso.xy; float c = cos(uTh), s = sin(uTh);
  float X = (r.x * c - r.y * s) * uIso.z, Y = (r.x * s + r.y * c) * uIso.z, z = Y * sin(uIso.w), w = 1.0 - z / uD;
  vec2 foot = uIso.xy + vec2(X, Y * cos(uIso.w)) / w;
  float H = aQ.z * uK * uHX * uIso.z / w * uGrow, W = H * aQ.w;
  float ph = aF.z, ang = uLean + uAmp * sin(uT * uSp + ph) + uAmp * .4 * sin(uT * uSp * 2.3 + ph * 1.7);
  vec2 o = vec2((aQ.x - .5) * W, -aQ.y * H), ro = vec2(o.x * cos(ang) - o.y * sin(ang), o.x * sin(ang) + o.y * cos(ang));
  vec2 sc = foot + ro, nd = vec2(sc.x / uView.x * 2.0 - 1.0, 1.0 - sc.y / uView.y * 2.0);
  float wf = w - aQ.y * .004;   // the top of a tree a hair nearer than its foot, so a roof just behind does not cut it
  gl_Position = vec4(nd * w, wf - .05, w);
  vT = aU;
}`;
  const TFS = `
precision mediump float; uniform sampler2D uAtl; uniform float uDim, uAlpha, uNight; varying vec2 vT;
void main() { vec4 t = texture2D(uAtl, vT); if (t.a < .45) discard; vec3 c = t.rgb / max(t.a, .001) * uDim; c = mix(c, c * vec3(.3, .38, .55), uNight); gl_FragColor = vec4(c * uAlpha, uAlpha); }`;

  function sh(gl, t, s) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }
  function prog(gl, v, f, attrs) {
    const p = gl.createProgram(); gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, f));
    attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < nu; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function vaoApi(gl) {
    if (gl.createVertexArray) return { make: () => gl.createVertexArray(), bind: v => gl.bindVertexArray(v) };
    const x = gl.getExtension('OES_vertex_array_object'); if (x) return { make: () => x.createVertexArrayOES(), bind: v => x.bindVertexArrayOES(v) };
    return null;
  }
  // a renderer on one WebGL context: the buildings in their buffers, the roof picture, and (TV) trees
  function Renderer(gl) {
    const P = prog(gl, VS, FS, ['aP', 'aN', 'aC', 'aW']), VA = vaoApi(gl), G = CITY.geo;
    const setAttrs = () => { gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, false, STRIDE, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, STRIDE, 20); };
    const ch = G.chunks.map(c => { const o = { n: c.n, vb: gl.createBuffer(), ib: gl.createBuffer(), vao: null };
      if (VA) { o.vao = VA.make(); VA.bind(o.vao); }
      gl.bindBuffer(gl.ARRAY_BUFFER, o.vb); gl.bufferData(gl.ARRAY_BUFFER, c.v, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.i, gl.STATIC_DRAW);
      if (VA) { setAttrs(); VA.bind(null); } return o; });
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    const R = { gl, P, VA, ch, tex: [null, null], key: ['', ''], box: [[0, 0, 1, 1], [0, 0, 1, 1]] };
    R.setRoof = (slot, key, canvas, box) => {   // the satellite picture of an island, as a texture (two slots: the TV shows Malé and Hulhumalé)
      if (R.key[slot] === key) return; R.key[slot] = key; if (!canvas) { R.tex[slot] = null; return; }
      const t = R.tex[slot] || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, canvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      R.tex[slot] = t; R.box[slot] = box;
    };
    R.draw = U => {   // U: the uniforms for this frame
      gl.useProgram(P.p); const u = P.u;
      gl.uniform1f(u.uMode, U.mode); gl.uniform1f(u.uGrow, U.grow); gl.uniform1f(u.uHX, U.hx);
      if (U.mode < .5) { gl.uniform1f(u.uK, U.K); gl.uniform1f(u.uTh, U.th); gl.uniform1f(u.uD, U.d); gl.uniform2f(u.uO, U.O[0], U.O[1]); gl.uniform2f(u.uView, U.vw, U.vh); gl.uniform4f(u.uIso, U.iso[0], U.iso[1], U.iso[2], U.iso[3]); }
      else { gl.uniformMatrix4fv(u.uMat, false, U.mat); gl.uniform1f(u.uS, U.S); }
      [0, 1].forEach(i => { const b = R.box[i]; gl.uniform4f(u['uTex' + i], b[0], b[1], b[2] - b[0], b[3] - b[1]); gl.uniform1f(u['uHas' + i], R.tex[i] ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, R.tex[i]); gl.uniform1i(u['uRoof' + i], i); });
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u.uNight, U.night); gl.uniform1f(u.uLight, U.light); gl.uniform1f(u.uPxM, U.pxm || 4); gl.uniform1f(u.uAlpha, U.alpha); gl.uniform3f(u.uSun, U.sun[0], U.sun[1], U.sun[2]);
      for (const c of ch) {
        if (VA) VA.bind(c.vao); else { gl.bindBuffer(gl.ARRAY_BUFFER, c.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, c.ib); setAttrs(); }
        gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_SHORT, 0);
      }
      if (VA) VA.bind(null); else for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
    };
    return R;
  }

  // ------------------------------------------------------------------ roof pictures (satellite, read at run time)
  const ROOFS = new Map();
  function roofPicture(key, url, zoom) {   // a mosaic of the island's satellite tiles; resolves to {canvas, box} or null
    const I = CITY.meta && CITY.meta.islands[key]; if (!I || !url) return Promise.resolve(null);
    const k = key + '@' + zoom; if (ROOFS.has(k)) return ROOFS.get(k);
    const p = new Promise(res => {
      const n = 2 ** zoom, [lo0, la0, lo1, la1] = I.box, x0 = Math.floor(wx0(lo0) / 256 * n), x1 = Math.floor(wx0(lo1) / 256 * n), y0 = Math.floor(wy0(la1) / 256 * n), y1 = Math.floor(wy0(la0) / 256 * n);
      const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256; if (W > 4096 || H > 4096) return res(null);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); let left = (x1 - x0 + 1) * (y1 - y0 + 1), got = 0;
      const done = () => { if (--left) return; if (got < (x1 - x0 + 1) * (y1 - y0 + 1) * .6) return res(null);
        // the picture's corners in model metres: x east, y north of the model origin
        const [Lo, La] = CITY.meta.origin, M = mpp0(La), toM = (wx, wy) => [(wx - wx0(Lo)) * M, -(wy - wy0(La)) * M];
        const a = toM(x0 * 256 / n, (y1 + 1) * 256 / n), b = toM((x1 + 1) * 256 / n, y0 * 256 / n); res({ canvas: cv, box: [a[0], a[1], b[0], b[1]] }); };
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
        const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
        im.onload = () => { g.drawImage(im, (tx - x0) * 256, (ty - y0) * 256); got++; done(); }; im.onerror = done;
        im.src = url.replace('{z}', zoom).replace('{x}', tx).replace('{y}', ty) + (url.includes('?') ? '&' : '?') + 'cors=1';
      }
    });
    ROOFS.set(k, p); return p;
  }
  function islandAt(lon, lat, pad = 0) {
    const M = CITY.meta; if (!M) return null;
    for (const [k, I] of Object.entries(M.islands)) { const b = I.box; if (lon >= b[0] - pad && lon <= b[2] + pad && lat >= b[1] - pad && lat <= b[3] + pad) return k; }
    return null;
  }
  const BOX = [73.465, 4.155, 73.565, 4.26];   // the whole model, for a quick test before it has loaded
  const covers = (lon, lat, pad = 0) => lon >= BOX[0] - pad && lon <= BOX[2] + pad && lat >= BOX[1] - pad && lat <= BOX[3] + pad;

  // ------------------------------------------------------------------ the TV
  const TV = { cv: null, gl: null, R: null, bad: false, trees: null, treeKey: '', atl: null, tp: null, tvb: null, tn: 0, roofKey: '' };
  function tvInit() {
    if (TV.R || TV.bad || !CITY.geo) return !!TV.R;
    try {
      const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('no WebGL'); TV.cv = cv; TV.gl = gl; TV.R = Renderer(gl);
      TV.tp = prog(gl, TVS, TFS, ['aF', 'aQ', 'aU']);
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); TV.R = null; TV.bad = true; TV.atl = null; });
      return true;
    } catch (e) { console.warn('[city3d] TV needs WebGL, keeping the 2D view', e); TV.bad = true; return false; }
  }
  function tvTrees(list, imgs) {   // list: [[x m, y m, sprite index, size m, phase]...]; imgs: the sprite images in order
    const gl = TV.gl, key = list.length + ':' + (list[0] || []).join(',');
    if (!TV.atl && imgs.length && imgs.every(Boolean)) {   // the sprites side by side, each standing at the foot of a square cell
      const S = 256, N = imgs.length, c = document.createElement('canvas'); c.width = S * N; c.height = S; const g = c.getContext('2d');
      TV.spr = imgs.map((im, i) => { const f = Math.min(S / im.width, S / im.height), w = im.width * f, h = im.height * f; g.drawImage(im, i * S + (S - w) / 2, S - h, w, h); return { u0: (i * S + (S - w) / 2) / (S * N), uw: w / (S * N), vh: h / S, asp: w / h }; });
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      TV.atl = t; TV.treeKey = '';
    }
    if (!TV.atl || TV.treeKey === key) return; TV.treeKey = key;
    const n = Math.min(list.length, 16000), F = 9, f = new Float32Array(n * 4 * F), ix = new Uint16Array(n * 6);
    for (let i = 0; i < n; i++) { const t = list[i], sp = TV.spr[t[2] % TV.spr.length];
      [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([qx, qy], j) => f.set([t[0], t[1], t[4], qx, qy, t[3], sp.asp, sp.u0 + qx * sp.uw, 1 - qy * sp.vh], (i * 4 + j) * F));
      ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); }
    TV.tvb = TV.tvb || { v: gl.createBuffer(), i: gl.createBuffer() }; gl.bindBuffer(gl.ARRAY_BUFFER, TV.tvb.v); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, TV.tvb.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); TV.tn = n * 6;
  }
  /* Draw the city into the TV's 3D overlay. o: { c: the overlay's 2D context, vw, vh, r: pixel ratio, cam: TOUR.cam,
     P: isoParams' result, th: ISO.th, grow: 0..1, hx: height scale, night: 0..1, light: 0..1, roofs: tile url,
     roofSets: [{key: island, zoom}] (two at most), trees: [[wx, wy, sprite, size m, phase]...] in zoom-0 world pixels, treeImgs, sway: {lean, amp, sp, T}, dim }.
     Returns false when it can't (no model yet, or no WebGL), so the caller keeps its 2D drawing. */
  function drawTV(o) {
    if (!CITY.geo) { load(); return false; }
    if (!tvInit()) return false;
    const gl = TV.gl, cv = TV.cv, W = Math.round(o.vw * o.r), H = Math.round(o.vh * o.r);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const [Lo, La] = CITY.meta.origin, Z = 2 ** o.cam.z, M0 = mpp0(La), K = Z / M0;
    const O = [(wx0(Lo) - o.cam.x) * Z + o.vw / 2, (wy0(La) - o.cam.y) * Z + o.vh / 2];
    // the roof pictures (o.roofSets: [{key, zoom}] for slots 0 and 1)
    const rk = o.roofs && o.roofSets ? o.roofSets.map(q => q.key + q.zoom).join() : '';
    if (rk && TV.roofKey !== rk) { TV.roofKey = rk; o.roofSets.slice(0, 2).forEach((q, i) => roofPicture(q.key, o.roofs, q.zoom).then(p => { if (TV.R && TV.roofKey === rk) TV.R.setRoof(i, q.key, p && p.canvas, p && p.box); })); }
    if (o.trees && o.treeImgs) tvTrees(o.trees.map(t => [(t[0] - wx0(Lo)) * M0, -(t[1] - wy0(La)) * M0, t[2], t[3], t[4]]), o.treeImgs);
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    const P = o.P, iso = [P.ox, P.oy, P.s, P.phi], s = rad(o.sunDeg == null ? 120 : o.sunDeg);
    TV.R.draw({ mode: 0, pxm: K * P.s, grow: o.grow, hx: o.hx, K, th: o.th, d: P.d, O, vw: o.vw, vh: o.vh, iso, night: o.night, light: o.light, alpha: 1, sun: [Math.sin(s) * .62, Math.cos(s) * .62, .78] });
    if (TV.atl && TV.tn) {
      const p = TV.tp, u = p.u, sw = o.sway || {}; gl.useProgram(p.p);
      gl.uniform1f(u.uGrow, o.grow); gl.uniform1f(u.uHX, o.hx); gl.uniform1f(u.uK, K); gl.uniform1f(u.uTh, o.th); gl.uniform1f(u.uD, P.d); gl.uniform2f(u.uO, O[0], O[1]); gl.uniform2f(u.uView, o.vw, o.vh);
      gl.uniform4f(u.uIso, iso[0], iso[1], iso[2], iso[3]);
      gl.uniform1f(u.uT, sw.T || 0); gl.uniform1f(u.uLean, sw.lean || 0); gl.uniform1f(u.uAmp, sw.amp || 0); gl.uniform1f(u.uSp, sw.sp || 1);
      gl.uniform1f(u.uDim, o.dim == null ? 1 : o.dim); gl.uniform1f(u.uNight, o.night); gl.uniform1f(u.uAlpha, 1);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, TV.atl); gl.uniform1i(u.uAtl, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, TV.tvb.v); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, TV.tvb.i);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 36, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 28);
      gl.drawElements(gl.TRIANGLES, TV.tn, gl.UNSIGNED_SHORT, 0); for (let i = 0; i < 3; i++) gl.disableVertexAttribArray(i);
    }
    const c = o.c, a = c.globalAlpha; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = Math.min(1, o.grow * 2.5); c.drawImage(cv, 0, 0); c.restore(); c.globalAlpha = a;
    return true;
  }
  // the land the city stands on, in zoom-0 world pixels: [x0, y0, x1, y1] of an island's box (for framing the camera)
  function islandBox(key) { const I = CITY.meta && CITY.meta.islands[key]; if (!I) return null; const b = I.box; return [wx0(b[0]), wy0(b[3]), wx0(b[2]), wy0(b[1])]; }

  // ------------------------------------------------------------------ the dashboard map (MapLibre custom layer)
  function mapLayer(opts = {}) {
    const L = { id: opts.id || 'city3d', type: 'custom', renderingMode: '3d', R: null, map: null, roofKey: '' };
    L.onAdd = (map, gl) => { L.map = map; L.gl = gl; load().then(c => { if (c && L.map) { try { L.R = Renderer(gl); } catch (e) { console.warn('[city3d] map layer', e); } L.map.triggerRepaint(); } }); };
    L.onRemove = () => { L.map = null; L.R = null; };
    L.render = (gl, matrix) => {
      const map = L.map; if (!L.R || !map) return;
      const z = map.getZoom(); if (z < (opts.minzoom || 13)) return;
      const [Lo, La] = CITY.meta.origin, mx = (Lo + 180) / 360, s = Math.sin(rad(La)), my = .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
      // the map's matrix moved to the model's origin, worked out in double precision, so the model's metres stay exact
      const m = Array.from(matrix), T = new Float32Array(16); for (let i = 0; i < 16; i++) T[i] = m[i];
      for (let r = 0; r < 4; r++) T[12 + r] = m[r] * mx + m[4 + r] * my + m[12 + r];
      const ctr = map.getCenter(), ik = islandAt(ctr.lng, ctr.lat, .02);
      if (opts.roofs && z >= 14 && ik && L.roofKey !== ik) { L.roofKey = ik; const rz = ik === 'male' && z >= 15 ? 17 : 16; roofPicture(ik, opts.roofs(), rz).then(p => { if (L.R && L.roofKey === ik) { L.R.setRoof(0, ik, p && p.canvas, p && p.box); map.triggerRepaint(); } }); }
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const night = opts.night ? opts.night() : 0, hx = opts.heightScale ? opts.heightScale() : 1, fade = Math.min(1, (z - (opts.minzoom || 13)) / .6);
      L.R.draw({ mode: 1, pxm: 2 ** z * 512 / (40075016.686 * Math.cos(rad(La))) * (map.getPixelRatio ? map.getPixelRatio() : 1), mat: T, S: 1 / (mpp0(La) * 256), grow: 1, hx, night, light: night ? .9 : 1, alpha: fade, sun: [-.45, .55, .7] });
    };
    return L;
  }

  window.City3D = { load, drawTV, mapLayer, covers, islandAt, islandBox, roofPicture, get meta() { return CITY.meta; }, get ready() { return !!CITY.geo; }, get tvOK() { return !!TV.R; }, get tvFailed() { return TV.bad; } };
})();
