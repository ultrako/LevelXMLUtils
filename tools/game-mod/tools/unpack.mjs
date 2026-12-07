import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

// The outer packer hides the real script in one huge base64 blob (zstd-compressed UTF-8 JS)
// that it decodes and runs via `new Function`. Find the blob by shape, not by position or
// variable name, since those change between builds.
export function unpack(source) {
  const blob = source.match(/[A-Za-z0-9+/=]{100000,}/);
  if (!blob) return { code: source, packed: false };

  const base64 = withTablePieces(source, blob.index, blob.index + blob[0].length);
  if (base64.length % 4 !== 0) {
    throw new Error(
      `The base64 blob is ${base64.length} characters, not a multiple of 4: part of it is somewhere this script ` +
        "doesn't look. The packer changed; update tools/unpack.mjs."
    );
  }
  const raw = Buffer.from(base64, 'base64');
  if (!raw.subarray(0, 4).equals(ZSTD_MAGIC)) {
    throw new Error(
      'Found a large base64 blob but it is not zstd (starts with ' +
        raw.subarray(0, 4).toString('hex') +
        '). The packer changed; update tools/unpack.mjs.'
    );
  }
  return { code: zstdDecompress(raw).toString('utf8'), packed: true };
}

// Since index.825f2aff… (2026-12) the packer splits the blob's string literal and keeps a piece of it in its string
// table: `"…blob…"+of‌[21]` (the table is `const of‌=[1,153,0,"d",…]` at the top of the packed code, itself inside a
// string, so its quotes are escaped). Join any such table pieces written right before or after the blob.
function withTablePieces(source, start, end) {
  const quote = String.raw`\\*"`;
  const ref = String.raw`([^\s\[\]+"(),;]+)\[(\d+)\]`;
  let text = source.slice(start, end);
  for (let m; (m = new RegExp(`^${quote}\\+${ref}`).exec(source.slice(end))); end += m[0].length) {
    text += tableEntry(source, m[1], Number(m[2]));
  }
  for (let m; (m = new RegExp(`${ref}\\+${quote}$`).exec(source.slice(Math.max(0, start - 200), start))); start -= m[0].length) {
    text = tableEntry(source, m[1], Number(m[2])) + text;
  }
  return text;
}

function tableEntry(source, name, index) {
  const at = source.indexOf(`${name}=[`);
  if (at < 0) throw new Error(`The blob continues in ${name}[${index}], but no ${name}=[…] table was found; update tools/unpack.mjs.`);
  // Read the array literal's elements up to `index`: numbers, !0 / !1, void 0, null, and strings with any level of
  // escaped quotes around them.
  const element = /\s*(?:(-?\d+(?:\.\d+)?)|(!0|!1|void 0|null)|(\\*)"((?:(?!\3").)*)\3")\s*(,|\])/y;
  element.lastIndex = at + name.length + 2;
  for (let i = 0; ; i++) {
    const m = element.exec(source);
    if (!m) throw new Error(`Couldn't read ${name}[${i}] while looking for ${name}[${index}]; update tools/unpack.mjs.`);
    if (i === index) {
      if (m[4] === undefined || !/^[A-Za-z0-9+/=]*$/.test(m[4])) {
        throw new Error(`${name}[${index}] (${m[0].trim()}) isn't a piece of base64; update tools/unpack.mjs.`);
      }
      return m[4];
    }
    if (m[5] === ']') throw new Error(`${name} has only ${i + 1} entries, not ${index + 1}; update tools/unpack.mjs.`);
  }
}

function zstdDecompress(buf) {
  if (typeof zlib.zstdDecompressSync === 'function') return zlib.zstdDecompressSync(buf);
  const r = spawnSync('zstd', ['-d', '-c'], { input: buf, maxBuffer: 1 << 30 });
  if (r.error || r.status !== 0) {
    throw new Error('zstd decompression failed (need Node >= 22.15 or the zstd CLI): ' + (r.error ?? r.stderr));
  }
  return r.stdout;
}
