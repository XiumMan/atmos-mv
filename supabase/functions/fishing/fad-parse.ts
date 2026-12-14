/* ATMOS // MV — reads the Ministry of Fisheries FAD position lists (PDF tables, Dhivehi, right to left).
   Each row holds a FAD code such as 01-01D08B, a distance column, the position and the date it was laid:
     1 … 01-01D08B … 16.5 … 07 18 19 N 72 42 35 E 24/07/2023
   The code tells which half-degree square the FAD is in: the two digits are the column (07 = 72.0–72.5° E,
   08 = 72.5–73.0° E …) and the letter is the row (A = 7.5–8.0° N, B = 7.0–7.5° N …, P = 0.0–0.5° N,
   Q = 0.0–0.5° S, R = 0.5–1.0° S). Every position is checked against its square, and a position that doesn't fit
   is not used. The letter before the column (D, V …) says which list it is (see the source's config). */

export type Fad = {
  code: string; list: string; lat: number; lon: number; cell: string; distance: string | null; deployed_on: string | null;
  name_raw: string; note: string | null;
};
export type Rejected = { line: string; why: string };

const GRID = { north: 8.0, west: 72.0, step: 0.5, firstCol: 7 };
export function cellBox(col: number, row: string) {
  const i = row.toUpperCase().charCodeAt(0) - 65;
  const top = GRID.north - GRID.step * i, west = GRID.west + GRID.step * (col - GRID.firstCol);
  return { south: top - GRID.step, north: top, west, east: west + GRID.step };
}
export function cellOf(lat: number, lon: number) {
  const i = Math.floor((GRID.north - lat) / GRID.step), col = Math.floor((lon - GRID.west) / GRID.step) + GRID.firstCol;
  return String(col).padStart(2, '0') + String.fromCharCode(65 + i);
}

// minutes from the tokens after the degrees: ["54.300"], ["35", ".300"], ["12.", "000"], ["38", "800"], ["18", "19"] (seconds), ["33200"]
function minutes(rest: string[]): { m: number; note?: string } | null {
  if (!rest.length) return { m: 0 };
  const [a, b] = rest;
  if (rest.length > 2) return null;
  if (rest.length === 1) {
    if (/^\d{1,2}(\.\d*)?$/.test(a)) return { m: parseFloat(a) };
    if (/^\d{4,5}$/.test(a)) return { m: parseFloat(a.slice(0, 2) + '.' + a.slice(2)), note: 'decimal point missing in the list' };
    return null;
  }
  if (/^\d{1,2}\.\d+$/.test(a)) return { m: parseFloat(a) };                        // full minutes already, extra token ignored
  if (/^\d{1,2}\.?$/.test(a) && /^\.\d+$/.test(b)) return { m: parseFloat(a.replace(/\.$/, '') + b) };
  if (/^\d{1,2}\.$/.test(a) && /^\d+$/.test(b)) return { m: parseFloat(a + b) };
  if (/^\.\d+$/.test(a) && /^\d{1,2}$/.test(b)) return { m: parseFloat(b + a) };
  if (/^\d{1,2}$/.test(a) && /^\d{3}$/.test(b)) return { m: parseFloat(a + '.' + b) };
  if (/^\d{1,2}$/.test(a) && /^\d{2}$/.test(b)) {
    const s = +b; return s < 60 ? { m: +a + s / 60 } : { m: parseFloat(a + '.' + b), note: 'seconds over 59, read as decimal minutes' };
  }
  return null;
}
// one coordinate: tokens in the order they were printed, the hemisphere, and the band its square allows
export function coord(tokens: string[], neg: boolean, lo: number, hi: number, tol = 0.12): { v: number; note: string | null } | null {
  const fits = (v: number) => v >= lo - tol && v <= hi + tol;
  const tries: { v: number; note: string | null }[] = [];
  for (const t of [tokens.slice().reverse(), tokens]) {
    if (!t.length || !/^\d{1,3}$/.test(t[0])) continue;
    const m = minutes(t.slice(1)); if (!m || m.m >= 60) continue;
    const v = (neg ? -1 : 1) * (+t[0] + m.m / 60);
    if (fits(v)) tries.push({ v, note: m.note || null });
  }
  if (tries.length) return tries[0];
  // the degrees are missing (the sport list often prints only the minutes): take them from the square
  const d = Math.floor(Math.min(Math.abs(lo), Math.abs(hi)) + 1e-9);
  if (Math.floor(Math.max(Math.abs(lo), Math.abs(hi)) - 1e-9) === d) {
    for (const t of [tokens.slice().reverse(), tokens]) {
      const m = minutes(t); if (!m || m.m >= 60) continue;
      const v = (neg ? -1 : 1) * (d + m.m / 60);
      if (fits(v)) return { v, note: 'degrees taken from the FAD code' + (m.note ? '; ' + m.note : '') };
    }
  }
  return null;
}

const COUNTRY = { south: -1.0, north: 8.0, west: 72.0, east: 74.5 };
// a code now and then printed back to front: L09V02 is 02V09L
const CODE_REV = /(?:^|\s)([A-Za-z])(\d{2})([A-Za-z])((?:\d{1,2}[-.])*\d{2})(?=\s|$)/;
const CODE = /((?:\d{1,2}[-.])*\d{2})\s*([A-Za-z])\s*(\d{2})\s*([A-Za-z])(?![A-Za-z])/;
// the lists print a position as "07 18 19 N 72 42 35 E 24/07/2023" (letters after the numbers); older copies came out
// with the letters first ("N 19 18 07 E …"). Both are tried, the letters-after form first.
const POS_AFTER = /(?<![\d.])([\d.][\d.\s]{0,23}?)\s*([NS])\s*([\d.][\d.\s]{0,23}?)\s*([EW])\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/;
const POS = /([NS])\s*([\d.\s]{1,24}?)\s*([EW])\s*([\d.\s]{1,24}?)\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/;
// either form as [whole, latHem, latNums, lonHem, lonNums, dd, mm, yyyy]
function positions(line: string): RegExpMatchArray[] {
  const out: RegExpMatchArray[] = [];
  const a = line.match(POS_AFTER);
  if (a) out.push(Object.assign([a[0], a[2], a[1], a[4], a[3], a[5], a[6], a[7]], { index: a.index }) as unknown as RegExpMatchArray);
  const b = line.match(POS); if (b) out.push(b);
  return out;
}
const nums = (s: string) => (s.match(/\.?\d+\.?\d*/g) || []);

/* lines: each table row as one string. lists: which letter means which list, e.g. { D: 'fad_tuna', V: 'fad_sport' } */
export function parseRows(lines: string[], lists: Record<string, string>, fallback?: string) {
  const out: Fad[] = [], rejected: Rejected[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const P = positions(line); if (!P.length) continue;                   // not a data row
    const head = line.slice(0, Math.min(...P.map(p => p.index ?? 0)));
    let c = head.match(CODE) as RegExpMatchArray | null, old = false;
    if (!c) { const r = head.match(CODE_REV); if (r) c = Object.assign([r[0].trim(), r[4], r[3], r[2], r[1]], { index: r.index }) as unknown as RegExpMatchArray; }
    if (!c) {   // older FADs are listed by a plain number (500, 515 …) with no square: checked against the whole country instead
      const o = head.match(/(?:^|\s)(\d{3})(?=\s)/);
      if (!o || !fallback) { rejected.push({ line, why: 'no FAD code' }); continue; }
      c = Object.assign([o[1], o[1], '', '', ''], { index: o.index }) as unknown as RegExpMatchArray; old = true;
    }
    const letter = old ? '' : c[2].toUpperCase(), list = old ? fallback! : lists[letter];
    if (!list) { rejected.push({ line, why: 'unknown list letter ' + letter }); continue; }
    const col = old ? 0 : +c[3], row = old ? '' : c[4].toUpperCase(), box = old ? COUNTRY : cellBox(col, row);
    let p: RegExpMatchArray | null = null, lat: ReturnType<typeof coord> = null, lon: ReturnType<typeof coord> = null;
    for (const q of P) {
      const la = coord(nums(q[2]), q[1] === 'S', box.south, box.north), lo = coord(nums(q[4]), q[3] === 'W', box.west, box.east);
      if (la && lo) { p = q; lat = la; lon = lo; break; }
    }
    if (!p || !lat || !lon) { rejected.push({ line, why: old ? 'position outside the Maldives' : `position does not fit square ${String(col).padStart(2, '0')}${row}` }); continue; }
    const code = old ? c[1] : (c[1].replace(/\./g, '-') + c[2] + c[3] + c[4]).toUpperCase().replace(/\s/g, '');
    // the distance column: the last plain number between the code and the position
    const mid = line.slice(line.indexOf(c[0]) + c[0].length, line.indexOf(p[0]));
    const dm = mid.match(/(\d{1,3}(?:\.\d+)?)(?!.*\d)/);
    const [dd, mm, yy] = [+p[5], +p[6], +p[7]];
    const date = dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 ? `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : null;
    const name_raw = mid.replace(/(\d{1,3}(?:\.\d+)?)(?!.*\d)/, '').trim();
    const notes = [old && 'listed by number, no square to check against', lat.note && 'latitude ' + lat.note, lon.note && 'longitude ' + lon.note].filter(Boolean).join('; ');
    out.push({ code, list, lat: +lat.v.toFixed(5), lon: +lon.v.toFixed(5), cell: cellOf(lat.v, lon.v), distance: dm ? dm[1] : null, deployed_on: date, name_raw, note: notes || null });
  }
  // the same code twice: keep the newest
  const best = new Map<string, Fad>();
  for (const f of out) { const o = best.get(f.code); if (!o || (f.deployed_on || '') > (o.deployed_on || '')) best.set(f.code, f); }
  return { fads: [...best.values()], rejected };
}

/* PDF text items → row strings. Items are grouped by their baseline; within a row the PDF's own order is kept. */
export function rowsFromItems(items: { str: string; x: number; y: number; i: number }[], page: number) {
  const rows: { y: number; it: typeof items }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    let r = rows.find(r => Math.abs(r.y - it.y) <= 3);
    if (!r) { r = { y: it.y, it: [] }; rows.push(r); }
    r.it.push(it);
  }
  return rows.sort((a, b) => b.y - a.y).map(r => ({ page, text: r.it.sort((a, b) => a.i - b.i).map(i => i.str).join(' ') }));
}
