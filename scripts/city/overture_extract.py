"""Download the Overture Maps buildings that fall inside a box, straight from Overture's public S3 bucket.

Overture's buildings theme (ODbL) joins OpenStreetMap with Google Open Buildings, Microsoft ML Buildings and Esri
Community Maps footprints. Only the parquet row groups whose bounding-box statistics touch the box are read, so a
few hundred kilobytes come down instead of the 250 GB theme.

  python3 -I scripts/city/overture_extract.py OUT.parquet [release] [xmin ymin xmax ymax]

Needs: pyarrow. Default box: Greater Malé (Malé, Villimalé, Hulhulé, Hulhumalé)."""
import sys, io, re, json, urllib.request, urllib.parse, concurrent.futures as cf
import pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc

B = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
OUT = sys.argv[1]
REL = sys.argv[2] if len(sys.argv) > 2 else '2026-11-18.0'
BOX = tuple(map(float, sys.argv[3:7])) if len(sys.argv) > 6 else (73.47, 4.16, 73.56, 4.25)

def get(url, a=None, b=None):
    h = {'Range': f'bytes={a}-{b - 1}'} if a is not None else {}
    err = None
    for _ in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=120).read()
        except Exception as e: err = e
    raise err

class Remote(io.RawIOBase):
    """A seekable file over HTTP range requests, with the parquet footer read once."""
    def __init__(s, url, size):
        s.url, s.size, s.pos = url, size, 0
        n = int.from_bytes(get(url, size - 8, size)[:4], 'little'); s.t0 = size - 8 - n; s.tail = get(url, s.t0, size)
    def readable(s): return True
    def seekable(s): return True
    def tell(s): return s.pos
    def seek(s, o, w=0): s.pos = o if w == 0 else s.pos + o if w == 1 else s.size + o; return s.pos
    def read(s, n=-1):
        n = s.size - s.pos if n < 0 else min(n, s.size - s.pos)
        if n <= 0: return b''
        d = s.tail[s.pos - s.t0:s.pos - s.t0 + n] if s.pos >= s.t0 else get(s.url, s.pos, s.pos + n)
        s.pos += len(d); return d
    def readinto(s, b): d = s.read(len(b)); b[:len(d)] = d; return len(d)

def listing(kind):
    out, tok = [], None
    while True:
        q = f'?list-type=2&prefix=release/{REL}/theme=buildings/type={kind}/&max-keys=1000' + (f'&continuation-token={urllib.parse.quote(tok)}' if tok else '')
        x = get(B + q).decode()
        out += [(k, int(z)) for k, z in re.findall(r'<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>', x)]
        m = re.search(r'<NextContinuationToken>([^<]+)', x)
        if not m: return out
        tok = m.group(1)

def touches(st):
    return st['xmin'].min <= BOX[2] and st['xmax'].max >= BOX[0] and st['ymin'].min <= BOX[3] and st['ymax'].max >= BOX[1]

def scan(item):
    key, size = item; f = Remote(B + key, size); md = pq.ParquetFile(f).metadata
    names = [md.row_group(0).column(c).path_in_schema for c in range(md.num_columns)]
    ix = {k: names.index('bbox.' + k) for k in ('xmin', 'xmax', 'ymin', 'ymax')}
    return key, size, [g for g in range(md.num_row_groups) if touches({k: md.row_group(g).column(i).statistics for k, i in ix.items()})]

def rows(key, size, groups):
    pf = pq.ParquetFile(Remote(B + key, size))
    for g in groups:
        t = pf.read_row_group(g); bb = t.column('bbox'); f = lambda k: pc.struct_field(bb, k)
        m = pc.and_(pc.and_(pc.greater_equal(f('xmax'), BOX[0]), pc.less_equal(f('xmin'), BOX[2])), pc.and_(pc.greater_equal(f('ymax'), BOX[1]), pc.less_equal(f('ymin'), BOX[3])))
        yield t.filter(m)

tabs = []
with cf.ThreadPoolExecutor(8) as ex:
    for key, size, groups in ex.map(scan, listing('building')):
        if groups: print(key.rsplit('/', 1)[-1], groups, flush=True); tabs += list(rows(key, size, groups))
t = pa.concat_tables(tabs); pq.write_table(t, OUT)
print(t.num_rows, 'buildings ->', OUT, '(Overture', REL + ')')
