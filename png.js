'use strict';
// Minimal PNG codec (no dependencies beyond node:zlib).
// decode: all colour types, bit depths 1-16, non-interlaced. encode: 8-bit RGBA.
const zlib = require('zlib');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c;
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encode(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function decode(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG file');
  let p = 8, ihdr = null, plte = null, trns = null;
  const idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    p += 12 + len;
    if (type === 'IHDR') ihdr = data;
    else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (!ihdr) throw new Error('PNG missing IHDR');
  const w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4);
  const bd = ihdr[8], ct = ihdr[9], interlace = ihdr[12];
  if (interlace) throw new Error('interlaced PNGs are not supported; re-save without interlacing');
  const spp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (!spp) throw new Error('unsupported PNG colour type ' + ct);
  const bpp = Math.max(1, Math.ceil((spp * bd) / 8));
  const rowBytes = Math.ceil((w * spp * bd) / 8);
  const inflated = zlib.inflateSync(Buffer.concat(idat));
  if (inflated.length < (rowBytes + 1) * h) throw new Error('PNG data truncated');
  const raw = Buffer.alloc(rowBytes * h);
  for (let y = 0; y < h; y++) {
    const ft = inflated[y * (rowBytes + 1)];
    const src = y * (rowBytes + 1) + 1, dst = y * rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = inflated[src + i];
      const a = i >= bpp ? raw[dst + i - bpp] : 0;
      const b = y > 0 ? raw[dst - rowBytes + i] : 0;
      const c = i >= bpp && y > 0 ? raw[dst - rowBytes + i - bpp] : 0;
      let v;
      switch (ft) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break;
        }
        default: throw new Error('bad PNG filter ' + ft);
      }
      raw[dst + i] = v & 255;
    }
  }
  const maxv = (1 << bd) - 1;
  const sample = (row, idx) => {
    if (bd === 8) return raw[row + idx];
    if (bd === 16) return (raw[row + idx * 2] << 8) | raw[row + idx * 2 + 1];
    const bit = idx * bd;
    return (raw[row + (bit >> 3)] >> (8 - bd - (bit & 7))) & maxv;
  };
  const to8 = (v) => (bd === 16 ? v >> 8 : bd === 8 ? v : Math.round((v * 255) / maxv));
  const out = new Uint8ClampedArray(w * h * 4);
  let keyG = -1, keyR = -1, keyGg = -1, keyB = -1;
  if (trns && ct === 0) keyG = trns.readUInt16BE(0);
  if (trns && ct === 2) { keyR = trns.readUInt16BE(0); keyGg = trns.readUInt16BE(2); keyB = trns.readUInt16BE(4); }
  for (let y = 0; y < h; y++) {
    const row = y * rowBytes;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (ct === 0) {
        const s = sample(row, x), g = to8(s);
        out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = s === keyG ? 0 : 255;
      } else if (ct === 2) {
        const r = sample(row, x * 3), g = sample(row, x * 3 + 1), b = sample(row, x * 3 + 2);
        out[o] = to8(r); out[o + 1] = to8(g); out[o + 2] = to8(b);
        out[o + 3] = r === keyR && g === keyGg && b === keyB ? 0 : 255;
      } else if (ct === 3) {
        const i = sample(row, x);
        if (!plte || i * 3 + 2 >= plte.length) throw new Error('bad PNG palette index');
        out[o] = plte[i * 3]; out[o + 1] = plte[i * 3 + 1]; out[o + 2] = plte[i * 3 + 2];
        out[o + 3] = trns && i < trns.length ? trns[i] : 255;
      } else if (ct === 4) {
        const g = to8(sample(row, x * 2));
        out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = to8(sample(row, x * 2 + 1));
      } else {
        out[o] = to8(sample(row, x * 4)); out[o + 1] = to8(sample(row, x * 4 + 1));
        out[o + 2] = to8(sample(row, x * 4 + 2)); out[o + 3] = to8(sample(row, x * 4 + 3));
      }
    }
  }
  return { w, h, data: out };
}

module.exports = { encode, decode };
