"""Build the Greater Malé 3D city model (Malé, Villimalé, Hulhulé, Hulhumalé) for ATMOS MV.

  python3 -I scripts/city/build_city.py IN.parquet city/greater-male

IN is the Overture buildings extract made by overture_extract.py. Writes two files:
  city/greater-male.bin   every building's footprint (0.2 m steps), roof triangles, height and kind
  city/greater-male.json  where the model sits, its landmarks (domes, minarets, tent roof), counts and sources

What is measured and what is not:
  - footprints (where each building stands and its shape) come from the data: OpenStreetMap, Google Open Buildings,
    Microsoft ML Buildings and Esri Community Maps, all through Overture Maps (ODbL; Esri Community Maps CC BY 4.0)
  - heights come from the data where a mapper gave floors or a height (most Hulhumalé towers, few Malé buildings);
    every other height is an estimate from the footprint's size and the island (flag bit 0 tells which)
  - landmark shapes (domes, minarets, the King Salman Mosque's tent roof) are modelled from public descriptions;
    their sizes and some positions are estimates
Needs: pyarrow, shapely >= 2.1."""
import sys, json, math, struct, hashlib, collections
import pyarrow.parquet as pq
import shapely, shapely.wkb
from shapely.geometry import Polygon, MultiPolygon
from shapely.validation import make_valid

SRC, OUT = sys.argv[1], sys.argv[2]
LON0, LAT0, UNIT = 73.525, 4.200, 0.2          # model origin and the size of one coordinate step (m)
R = 6378137.0
K = math.cos(math.radians(LAT0))
def merc_y(lat): return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
MY0 = merc_y(LAT0)
def to_m(lon, lat):   # metres east and north of the origin, on the web map's own (Mercator) grid at the origin's scale
    return (math.radians(lon - LON0) * R * K, (merc_y(lat) - MY0) * R * K)

# islands, by box (lon0, lat0, lon1, lat1): heights are guessed per island, and the TV frames each one
ISLANDS = {
    'male':      (73.495, 4.164, 73.526, 4.183, 'Malé'),
    'villimale': (73.478, 4.165, 73.497, 4.181, 'Villimalé'),
    'hulhule':   (73.517, 4.178, 73.537, 4.206, 'Hulhulé'),
    'hulhumale': (73.524, 4.200, 73.553, 4.250, 'Hulhumalé'),
}
def island_of(lon, lat):
    for k, (a, b, c, d, _) in ISLANDS.items():
        if a <= lon <= c and b <= lat <= d: return k
    return 'other'

# kinds (the renderer picks wall colours, windows and lighting by kind)
KIND = dict(other=0, home=1, flats=2, shop=3, office=4, civic=5, school=6, mosque=7, hospital=8, industry=9, hotel=10, roof=11, tank=12, minaret=13, landmark=14, hangar=15)
def kind_of(r, name):
    c, s, n = (r['class'] or ''), (r['subtype'] or ''), (name or '').lower()
    if c in ('mosque',) or 'masjid' in n or 'miskiy' in n or 'mosque' in n or 'މިސްކިތް' in n or 'މަސްޖިދ' in n: return 'mosque'
    if 'munnaaru' in n or 'minaret' in n: return 'minaret'
    if c == 'storage_tank': return 'tank'
    if c in ('roof', 'shelter', 'parking', 'bridge_structure', 'grandstand'): return 'roof'
    if c in ('hangar',) or 'hangar' in n: return 'hangar'
    if c in ('industrial', 'warehouse', 'shed', 'barn', 'garage') or s == 'industrial': return 'industry'
    if c in ('hospital',) or s == 'medical' or 'hospital' in n: return 'hospital'
    if c in ('school', 'college', 'university', 'kindergarten') or s == 'education' or 'school' in n: return 'school'
    if c in ('hotel',) or 'hotel' in n: return 'hotel'
    if c in ('government', 'public', 'civic') or s == 'civic' or 'court' in n or 'majlis' in n or 'office' in n and 'president' in n: return 'civic'
    if c in ('office',) or 'office' in n or 'bank' in n or 'tower' in n and c != 'apartments' and c != 'residential': return 'office'
    if c in ('retail', 'commercial') or s == 'commercial': return 'shop'
    if c in ('apartments', 'residential') or 'flat' in n or 'tower' in n or 'residence' in n: return 'flats'
    if c in ('house', 'bungalow', 'hut', 'stilt_house'): return 'home'
    return 'other'

def hsh(*a):   # a steady 0..1 number per building, so estimates do not change between builds
    return int(hashlib.md5('|'.join(map(str, a)).encode()).hexdigest()[:8], 16) / 0xffffffff

FLOOR = {'office': 3.6, 'shop': 3.6, 'civic': 4.0, 'school': 3.6, 'hospital': 4.0, 'hotel': 3.3, 'mosque': 5.0}
def floor_h(kind): return FLOOR.get(kind, 3.2)

def height(r, kind, isl, area, name):
    """(height m, base m, measured?)"""
    fl, h, mh = r['num_floors'], r['height'], r['min_height'] or 0
    if kind == 'roof': return ((h if h and h > 6 else 7.0), (mh or 4.0), bool(h))
    if fl: return (fl * floor_h(kind) + 1.0, mh, True)
    if h:
        # many Hulhumalé outlines carry the floor count in the height tag (Hiyaa flats: height 25 with 25 floors,
        # Flat 100: height 4 with 4 floors), so a small whole height with no floors is read as floors
        if h < 30 and abs(h - round(h)) < 1e-6 and kind not in ('tank', 'minaret', 'industry', 'hangar'): return (h * floor_h(kind) + 1.0, mh, True)
        return (h, mh, True)
    u = hsh(r['id'])
    # estimates, from what Malé and Hulhumalé streets look like: Malé is mostly 4 to 10 floors on small plots,
    # Hulhumalé's older blocks 3 to 7, the airport island low and wide
    if kind == 'tank': return (10 + 6 * u, 0, False)
    if kind in ('industry', 'hangar'): return (8 + 8 * u, 0, False)
    if kind == 'minaret': return (16, 0, False)
    if kind == 'mosque': return (7 + 3 * u, 0, False)
    if kind == 'school': return ((3 + round(u)) * floor_h(kind) + 1, 0, False)
    if isl == 'hulhule': return ((1 + round(2 * u)) * 4.0 + 1, 0, False)
    if isl == 'male':
        if area < 30: f = 1 + round(2 * u)
        elif area < 70: f = 3 + round(4 * u ** 1.3)
        elif area < 250: f = 4 + round(6 * u ** 1.2)
        elif area < 900: f = 5 + round(6 * u)
        else: f = 3 + round(4 * u)
    elif isl == 'villimale':
        f = 1 + round(2 * u) if area < 60 else 2 + round(3 * u)
    else:   # Hulhumalé and the rest
        f = 1 + round(u) if area < 40 else 3 + round(4 * u) if area < 600 else 4 + round(6 * u)
    return (f * floor_h(kind) + 1.0, 0, False)

def hexrgb(s):
    try: s = s.lstrip('#'); return [int(s[i:i + 2], 16) for i in (0, 2, 4)]
    except Exception: return None

# ------------------------------------------------------------------ read and clean
rows = pq.read_table(SRC).to_pylist()
blds, ids = [], {}
for r in rows:
    if r.get('is_underground'): continue
    g = shapely.wkb.loads(r['geometry'])
    name = (r['names'] or {}).get('primary') if r['names'] else None
    for p in (g.geoms if isinstance(g, MultiPolygon) else [g]):
        if not isinstance(p, Polygon): continue
        ring = [to_m(x, y) for x, y in p.exterior.coords]
        holes = [[to_m(x, y) for x, y in h.coords] for h in p.interiors]
        q = Polygon(ring, holes)
        if q.area < 9: continue                                   # sheds and slivers
        q = q.simplify(0.25, preserve_topology=True)
        q = shapely.set_precision(q, UNIT)                      # snap to the 0.2 m steps the file stores
        if q.is_empty: continue
        if not q.is_valid: q = make_valid(q)
        parts = [x for x in (q.geoms if hasattr(q, 'geoms') else [q]) if isinstance(x, Polygon) and x.area >= 9]
        c = p.centroid
        for x in parts: blds.append(dict(r=r, poly=x, name=name, lon=c.x, lat=c.y))
print(len(rows), 'outlines ->', len(blds), 'pieces')

# ------------------------------------------------------------------ landmarks
# picked by Overture id (stable within a release) with the name as a check
LM = {
    'b67c559d-148c-40eb-9823-1c9be8572f9d': 'grand',     # Grand Friday Mosque, Islamic Centre (Masjid-al-Sultan Muhammad Thakurufaanu Al Auzam)
    '771880ec-ce0d-454c-bb4b-869345b3b596': 'hukuru',    # Malé Friday Mosque (Hukuru Miskiy), coral stone
    '633de039-7e8b-451e-940c-536ef4bceab6': 'munnaaru',  # its minaret, the Munnaaru (1675)
    '1caf3a93-7398-4c00-b96b-346e730f28ed': 'salman',    # King Salman Mosque (2022)
    'c1800bd1-abda-491d-9973-5172bac7625b': 'qasim',     # Hulhumalé Grand Mosque (Masjid al Sheikh Qasim bin Muhammad Al-Thani)
}
landmarks, by_lm = [], {}
for b in blds:
    k = LM.get(b['r']['id'])
    if k: by_lm[k] = b

def rnd(v, d=1): return round(v, d)
out = []
mosques = []
for b in blds:
    r, p = b['r'], b['poly']
    kind = kind_of(r, b['name'])
    isl = island_of(b['lon'], b['lat'])
    if kind == 'other' and isl == 'hulhumale' and p.area > 350: kind = 'flats'
    # a small round outline beside a mosque is its minaret
    if kind != 'minaret' and p.area < 60 and abs(p.length ** 2 / (4 * math.pi * p.area) - 1) < .25: b['round'] = True
    h, base, measured = height(r, kind, isl, p.area, b['name'])
    lm = LM.get(r['id'])
    if lm: kind = 'landmark' if lm != 'munnaaru' else 'minaret'
    b.update(kind=kind, isl=isl, h=h, base=base, measured=measured, lm=lm)
    if kind == 'mosque': mosques.append(b)
    out.append(b)

# small round outlines within 35 m of a mosque become minarets
for b in out:
    if b.get('round') and b['kind'] not in ('minaret', 'landmark'):
        c = b['poly'].centroid
        for m in mosques + [x for x in out if x['lm'] in ('qasim', 'grand')]:
            if m['poly'].distance(c) < 35: b['kind'] = 'minaret'; b['near'] = m; break

def ctr(b): c = b['poly'].centroid; return [rnd(c.x), rnd(c.y)]
def rad_of(b): return math.sqrt(b['poly'].area / math.pi)

# Grand Friday Mosque: a 41 m minaret (Wikipedia) and a large golden dome on the prayer hall. The dome's size and the
# hall height are estimates; the minaret stands on the small square outline south of the hall when the data has one
if 'grand' in by_lm:
    g = by_lm['grand']; g['h'] = 15.0; g['measured'] = False
    c = g['poly'].centroid
    landmarks.append(dict(t='dome', at=ctr(g), r=12.5, base=15.0, h=13.0, drum=3.0, col=[214, 168, 52], cap='crescent', name='Grand Friday Mosque'))
    mn = [b for b in out if b['poly'].area < 90 and b['poly'].distance(g['poly']) < 15 and b is not g]
    mn.sort(key=lambda b: b['poly'].area)
    if mn: m = mn[0]; m['kind'] = 'skip'; at = ctr(m)
    else: at = [rnd(c.x), rnd(c.y - 40)]
    landmarks.append(dict(t='minaret', at=at, r=3.2, h=41.0, style='grand', col=[244, 242, 236], cap=[214, 168, 52], name='Grand Friday Mosque minaret'))
# Malé Friday Mosque: low coral-stone walls under an aluminium hipped roof (Wikipedia); heights are estimates
if 'hukuru' in by_lm:
    g = by_lm['hukuru']; g['h'] = 4.5; g['measured'] = False; g['roof'] = 'hip'; g['wall'] = [226, 214, 190]; g['roofc'] = [150, 156, 160]
if 'munnaaru' in by_lm:
    g = by_lm['munnaaru']; g['kind'] = 'skip'
    landmarks.append(dict(t='minaret', at=ctr(g), r=rnd(rad_of(g)), h=17.0, style='munnaaru', col=[246, 246, 244], band=[48, 104, 170], name='Munnaaru'))
# King Salman Mosque: a round, seven-storey radial building under a tapered green tent roof, with five minarets
# (Wikipedia; architect's page). Storey heights, the roof's height and the minarets' places and heights are estimates
if 'salman' in by_lm:
    g = by_lm['salman']; g['h'] = 26.0; g['measured'] = False; g['wall'] = [244, 242, 236]
    c, rr = g['poly'].centroid, rad_of(g)
    landmarks.append(dict(t='tent', at=[rnd(c.x), rnd(c.y)], r=rnd(rr - 1.5), base=26.0, h=20.0, col=[52, 132, 92], name='King Salman Mosque'))
    for i in range(5):
        a = math.radians(90 + i * 72)
        landmarks.append(dict(t='minaret', at=[rnd(c.x + (rr + 5) * math.cos(a)), rnd(c.y + (rr + 5) * math.sin(a))], r=2.2, h=52.0, style='slim', col=[244, 242, 236], cap=[52, 132, 92], name='King Salman Mosque minaret'))
# Hulhumalé Grand Mosque: a round hall under one dome, one minaret (Wikipedia); sizes and colours are estimates
if 'qasim' in by_lm:
    g = by_lm['qasim']; g['h'] = 10.0; g['measured'] = False; g['wall'] = [244, 242, 236]
    c, rr = g['poly'].centroid, rad_of(g)
    landmarks.append(dict(t='dome', at=[rnd(c.x), rnd(c.y)], r=rnd(rr * .82), base=10.0, h=rnd(rr * .75), drum=2.0, col=[226, 228, 232], cap='crescent', name='Hulhumalé Grand Mosque'))
for b in out:
    if b['kind'] == 'minaret' and b.get('near') is not None and b['near'].get('lm') == 'qasim':
        b['kind'] = 'skip'; landmarks.append(dict(t='minaret', at=ctr(b), r=rnd(max(1.8, rad_of(b))), h=36.0, style='slim', col=[244, 242, 236], cap=[200, 170, 70], name='Hulhumalé Grand Mosque minaret'))
# every other minaret outline (a small round tower beside a mosque): a slim white minaret, height estimated
for b in out:
    if b['kind'] == 'minaret' and not b.get('lm'):
        b['kind'] = 'skip'; landmarks.append(dict(t='minaret', at=ctr(b), r=rnd(max(1.5, rad_of(b))), h=rnd(max(18.0, b['near']['h'] + 12) if b.get('near') else 20.0), style='slim', col=[244, 242, 236], cap=[60, 140, 100]))
# mosques with no minaret in the data get a small one at their corner farthest from the street grid's centre line:
# stylised, so the mosques read as mosques from above
have = [l['at'] for l in landmarks if l['t'] == 'minaret']
for m in mosques:
    if m.get('lm'): continue
    c = m['poly'].centroid
    if any(math.hypot(a[0] - c.x, a[1] - c.y) < 40 for a in have): continue
    xs = list(m['poly'].exterior.coords)[:-1]
    v = max(xs, key=lambda p: (p[0] - c.x) * .7 + (p[1] - c.y) * .7)
    at = [rnd(c.x + (v[0] - c.x) * .78), rnd(c.y + (v[1] - c.y) * .78)]
    landmarks.append(dict(t='minaret', at=at, r=1.4, h=rnd(m['h'] + 9), style='slim', col=[244, 242, 236], cap=[60, 140, 100], est=True))

out = [b for b in out if b['kind'] != 'skip']

# ------------------------------------------------------------------ triangulate and pack
def tri(poly):
    rings = [list(poly.exterior.coords)[:-1]] + [list(h.coords)[:-1] for h in poly.interiors]
    pts, look = [], {}
    for ring in rings:
        for x, y in ring:
            k = (round(x / UNIT), round(y / UNIT)); look.setdefault(k, len(pts)); pts.append(k)
    tris = []
    for t in shapely.constrained_delaunay_triangles(poly).geoms:
        cs = list(t.exterior.coords)[:3]; ix = [look.get((round(x / UNIT), round(y / UNIT))) for x, y in cs]
        if None in ix: return None
        # wind every roof triangle counter-clockwise (up)
        (ax, ay), (bx, by), (cx, cy) = [pts[i] for i in ix]
        if (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0: ix = [ix[0], ix[2], ix[1]]
        tris.append(ix)
    return [len(r) for r in rings], pts, tris

xy, idx, info, rlen = [], [], [], []
drop = 0
for b in out:
    t = tri(b['poly'])
    if not t or not t[2]: drop += 1; continue
    lens, pts, tris = t
    if len(pts) > 65000: drop += 1; continue
    kind = b['kind']
    r = b['r']
    wall = b.get('wall') or hexrgb(r.get('facade_color') or '') or [0, 0, 0]
    roofc = b.get('roofc') or hexrgb(r.get('roof_color') or '') or [0, 0, 0]
    flags = (1 if b['measured'] else 0) | (2 if wall != [0, 0, 0] else 0) | (4 if roofc != [0, 0, 0] else 0) | (8 if b.get('roof') == 'hip' or (r.get('roof_shape') in ('hipped', 'pyramidal')) else 0) | (16 if r.get('roof_shape') == 'gabled' else 0)
    isl = list(ISLANDS).index(b['isl']) if b['isl'] in ISLANDS else 255
    info.append(struct.pack('<HHBBHHBBBBBBBB', len(pts), len(tris), len(lens), KIND[kind], min(65535, round(b['h'] * 10)), min(65535, round(b['base'] * 10)), flags, isl, *wall, *roofc))
    rlen += lens
    for x, y in pts: xy += [x, y]
    for t3 in tris: idx += t3
print(len(info), 'buildings,', len(xy) // 2, 'points,', len(idx) // 3, 'roof triangles,', drop, 'dropped')
assert max(abs(v) for v in xy) < 32767

# file: 'ATC1', counts, then the arrays (each starts on a 4-byte boundary)
def pad(b): return b + b'\0' * (-len(b) % 4)
head = struct.pack('<4sIIIII', b'ATC1', len(info), len(xy) // 2, len(idx) // 3, len(rlen), 18)
body = pad(b''.join(info)) + pad(struct.pack(f'<{len(rlen)}H', *rlen)) + pad(struct.pack(f'<{len(xy)}h', *xy)) + pad(struct.pack(f'<{len(idx)}H', *idx))
open(OUT + '.bin', 'wb').write(head + body)

cnt = collections.Counter((b['isl'], b['measured']) for b in out)
src = collections.Counter(s['dataset'] for b in out for s in (b['r']['sources'] or [])[:1])
meta = dict(
    v=1, origin=[LON0, LAT0], unit=UNIT, info_bytes=18,
    islands={k: dict(name=v[4], box=list(v[:4]), stop=dict(lat=rnd((v[1] + v[3]) / 2, 4), lon=rnd((v[0] + v[2]) / 2, 4))) for k, v in ISLANDS.items()},
    kinds=list(KIND), landmarks=landmarks,
    counts=dict(buildings=len(info), landmarks=len(landmarks), measured_heights={k: cnt[(k, True)] for k in ISLANDS}, estimated_heights={k: cnt[(k, False)] for k in ISLANDS}, sources=dict(src)),
    sources=[
        dict(name='Overture Maps Foundation buildings (release 2026-11-18.0)', licence='ODbL 1.0', note='OpenStreetMap contributors, Google Open Buildings, Microsoft ML Buildings, via Overture Maps'),
        dict(name='Esri Community Maps footprints (via Overture)', licence='CC BY 4.0'),
        dict(name='Landmark facts: Wikipedia (Islamic Centre (Maldives); Malé Friday Mosque; King Salman Mosque; Hulhumalé Grand Mosque)', licence='CC BY-SA 4.0 (facts only, no text or pictures copied)'),
    ],
    attribution='Buildings © OpenStreetMap contributors, Overture Maps Foundation (ODbL), Google Open Buildings, Microsoft, Esri Community Maps (CC BY 4.0)')
json.dump(meta, open(OUT + '.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('landmarks', len(landmarks), '| measured heights', meta['counts']['measured_heights'], '| estimated', meta['counts']['estimated_heights'])
