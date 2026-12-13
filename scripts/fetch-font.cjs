/* Downloads the Sangu Suruhee Thaana font (Hasan Shazil, after Adam Ibrahim "Fankaa"'s stencil for Studio-1)
   from the Thaana Type Foundry into fonts/. It is licensed under the SIL Open Font License 1.1, which allows
   bundling it with a website. Run before a build; if the download fails, the pages fall back to Noto Sans Thaana.
   thaana.com does not answer GitHub's build servers, so the simplest way is to put SanguSuruhee.woff2 (from the
   site's WOFF2 download) into fonts/ in the repository; this script then does nothing.
   Usage: node scripts/fetch-font.cjs            (skips the download when fonts/SanguSuruhee.woff2 already exists) */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const URL_ZIP = 'https://thaana.com/sangu-suruhee/SanguSuruhee-2.0.woff2.zip?v=2.0';
const DIR = path.join(__dirname, '..', 'fonts'), OUT = path.join(DIR, 'SanguSuruhee.woff2');

function unzip(buf) {   // tiny ZIP reader: central directory, stored or deflated entries
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = [];
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl;
    const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28), raw = buf.subarray(start, start + csize);
    if (!name.endsWith('/')) out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : raw });
  }
  return out;
}
(async () => {
  if (fs.existsSync(OUT)) return console.log('[font] fonts/SanguSuruhee.woff2 already there');
  try {
    let buf;
    try {
      const r = await fetch(URL_ZIP, { headers: { 'user-agent': 'Mozilla/5.0 (atmos-mv build)' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      buf = Buffer.from(await r.arrayBuffer());
    } catch (e) {   // Node's fetch can fail on some servers' TLS setups; try curl once
      console.warn('[font] fetch:', e.message, e.cause && (e.cause.code || e.cause.message) || '');
      buf = require('child_process').execFileSync('curl', ['-sSfL', '--max-time', '20', '-A', 'Mozilla/5.0 (atmos-mv build)', URL_ZIP], { maxBuffer: 20e6 });
    }
    const files = unzip(buf);
    const fonts = files.filter(f => /\.woff2$/i.test(f.name) && !/__MACOSX/.test(f.name));
    if (!fonts.length) throw new Error('no .woff2 in the archive: ' + files.map(f => f.name).join(', '));
    const pick = fonts.find(f => /regular/i.test(f.name)) || fonts.sort((a, b) => a.name.length - b.name.length)[0];
    fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(OUT, pick.data);
    const lic = files.find(f => /(ofl|licen[cs]e)/i.test(f.name) && /\.(txt|md)$|^[^.]+$/i.test(f.name));
    fs.writeFileSync(path.join(DIR, 'OFL.txt'), lic ? lic.data : 'Sangu Suruhee is licensed under the SIL Open Font License, Version 1.1: https://openfontlicense.org/\n');
    console.log('[font] saved', pick.name, pick.data.length, 'bytes; archive had', files.map(f => f.name).join(', '));
  } catch (e) { console.warn('[font] Sangu Suruhee not downloaded (pages use Noto Sans Thaana):', e.message); }
})();
