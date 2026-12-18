'use strict';
// Pixel-art engine: canvas state, layers, palette, drawing ops, undo. No I/O besides optional file paths.
const fs = require('fs');
const path = require('path');
const png = require('./png');
const inp = require('./inpaint');
const paint = require('./paint');
const prim = require('./primitive');
const flat = require('./flat');
const stylizeMod = require('./stylize');

const MAX_DIM = 4096;
const MAX_UNDO = 100;
const MAX_UNDO_BYTES = 300e6;
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*+=~^?!';

// ---------- colour helpers ----------
const hex2 = (n) => n.toString(16).padStart(2, '0');
const toHex = (c) => '#' + hex2(c[0]) + hex2(c[1]) + hex2(c[2]) + (c[3] === 255 ? '' : hex2(c[3]));

function parseColor(v, palette) {
  if (v === null || v === undefined || v === '' || v === 'transparent' || v === 'none') return [0, 0, 0, 0];
  if (Array.isArray(v)) {
    if (v.length < 3) throw new Error('color array needs [r,g,b(,a)]');
    return [v[0] & 255, v[1] & 255, v[2] & 255, v.length > 3 ? v[3] & 255 : 255];
  }
  if (typeof v !== 'string') throw new Error('bad color: ' + JSON.stringify(v));
  if (palette && Object.prototype.hasOwnProperty.call(palette, v)) return parseColor(palette[v], null);
  let h = v.startsWith('#') ? v.slice(1) : v;
  if (!/^[0-9a-fA-F]+$/.test(h) || ![3, 4, 6, 8].includes(h.length))
    throw new Error(`unknown color "${v}" (use #rgb, #rrggbb, #rrggbbaa, [r,g,b,a], "transparent" or a palette name)`);
  if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) : 255];
}

// ---------- state ----------
function newLayer(S, name) {
  return { name, visible: true, opacity: 1, data: new Uint8ClampedArray(S.w * S.h * 4) };
}
function createState() {
  const S = { w: 32, h: 32, layers: [], active: 0, palette: {}, ref: null, rev: 0, undo: [], redo: [], cache: null };
  S.layers.push(newLayer(S, 'Layer 1'));
  return S;
}
function snapshot(S) {
  return {
    w: S.w, h: S.h, active: S.active, palette: { ...S.palette },
    layers: S.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity, data: l.data.slice() })),
  };
}
function restore(S, snap) {
  S.w = snap.w; S.h = snap.h; S.active = snap.active; S.palette = { ...snap.palette };
  S.layers = snap.layers.map((l) => ({ ...l, data: l.data.slice() }));
}
const snapBytes = (s) => s.layers.reduce((a, l) => a + l.data.length, 0);

function findLayer(S, ref) {
  if (ref === undefined || ref === null) return S.layers[S.active];
  if (typeof ref === 'number') {
    if (!S.layers[ref]) throw new Error('no layer at index ' + ref);
    return S.layers[ref];
  }
  const l = S.layers.find((x) => x.name === ref);
  if (!l) throw new Error(`no layer named "${ref}" (have: ${S.layers.map((x) => x.name).join(', ')})`);
  return l;
}
const layerIndex = (S, l) => S.layers.indexOf(l);

// ---------- compositing / rendering ----------
function composite(S, opts = {}) {
  const { w, h } = S;
  const key = opts.cached && opts.layer === undefined && !opts.bg ? S.rev : null;
  if (key !== null && S.cache && S.cache.rev === key) return S.cache.buf;
  const out = new Uint8ClampedArray(w * h * 4);
  const layers = opts.layer !== undefined ? [findLayer(S, opts.layer)] : S.layers.filter((l) => l.visible && !(opts.exclude && opts.exclude.includes(l)));
  const bg = opts.bg ? parseColor(opts.bg, S.palette) : null;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    let r = 0, g = 0, b = 0, a = 0;
    if (bg) { r = bg[0]; g = bg[1]; b = bg[2]; a = bg[3] / 255; }
    for (const l of layers) {
      const sa = (l.data[o + 3] / 255) * (opts.layer !== undefined ? 1 : l.opacity);
      if (sa <= 0) continue;
      const oa = sa + a * (1 - sa);
      r = (l.data[o] * sa + r * a * (1 - sa)) / oa;
      g = (l.data[o + 1] * sa + g * a * (1 - sa)) / oa;
      b = (l.data[o + 2] * sa + b * a * (1 - sa)) / oa;
      a = oa;
    }
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a * 255;
  }
  if (key !== null) S.cache = { rev: key, buf: out };
  return out;
}

function scaleNearest(buf, w, h, s) {
  if (s === 1) return { w, h, data: buf };
  const W = w * s, H = h * s;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = Math.floor(y / s);
    for (let x = 0; x < W; x++) {
      const si = (sy * w + Math.floor(x / s)) * 4, di = (y * W + x) * 4;
      out[di] = buf[si]; out[di + 1] = buf[si + 1]; out[di + 2] = buf[si + 2]; out[di + 3] = buf[si + 3];
    }
  }
  return { w: W, h: H, data: out };
}

function checkerUnder(img, cell = 8) {
  const d = img.data;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const o = (y * img.w + x) * 4, a = d[o + 3] / 255;
    if (a === 1) continue;
    const c = ((x / cell | 0) + (y / cell | 0)) & 1 ? 150 : 110;
    d[o] = d[o] * a + c * (1 - a); d[o + 1] = d[o + 1] * a + c * (1 - a); d[o + 2] = d[o + 2] * a + c * (1 - a); d[o + 3] = 255;
  }
  return img;
}

function checkScale(s) {
  s = s === undefined ? 1 : s;
  if (!Number.isInteger(s) || s < 1 || s > 64) throw new Error('scale must be an integer 1-64');
  return s;
}

function cropRGBA(buf, W, x, y, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const X = x + i, Y = y + j;
    if (X < 0 || Y < 0 || X >= W || Y * W + X >= buf.length / 4) continue;
    const si = (Y * W + X) * 4, di = (j * w + i) * 4;
    out[di] = buf[si]; out[di + 1] = buf[si + 1]; out[di + 2] = buf[si + 2]; out[di + 3] = buf[si + 3];
  }
  return out;
}
function drawGrid(img, s, x0, y0) { // thin line per pixel, stronger line on every 10th canvas pixel
  const d = img.data;
  const blend = (o, c, a) => { d[o] = d[o] * (1 - a) + c[0] * a; d[o + 1] = d[o + 1] * (1 - a) + c[1] * a; d[o + 2] = d[o + 2] * (1 - a) + c[2] * a; d[o + 3] = 255; };
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const vx = x % s === 0, vy = y % s === 0;
    if (!vx && !vy) continue;
    const tenX = vx && (x0 + x / s) % 10 === 0, tenY = vy && (y0 + y / s) % 10 === 0;
    if (tenX || tenY) blend((y * img.w + x) * 4, [255, 220, 0], 0.9);
    else if (s >= 8) blend((y * img.w + x) * 4, [0, 0, 0], 0.25);
  }
}
// Whole canvas or a region, scaled, optional grid; "vs" = hide that layer and show [without | with] side by side.
function renderPng(S, o = {}) {
  const s = checkScale(o.scale);
  const x = o.x === undefined ? 0 : intArg(o.x, 'x'), y = o.y === undefined ? 0 : intArg(o.y, 'y');
  const w = o.w === undefined ? S.w - x : intArg(o.w, 'w'), h = o.h === undefined ? S.h - y : intArg(o.h, 'h');
  if (w < 1 || h < 1) throw new Error('empty region');
  const panels = [];
  if (o.vs !== undefined) panels.push(composite(S, { ...o, layer: undefined, exclude: [findLayer(S, o.vs)] }));
  panels.push(composite(S, o));
  const gap = panels.length > 1 ? 4 : 0;
  const PW = w * s, PH = h * s, TW = PW * panels.length + gap * (panels.length - 1);
  if (TW > 16384 || PH > 16384) throw new Error('scaled image too large');
  const out = new Uint8ClampedArray(TW * PH * 4);
  panels.forEach((buf, k) => {
    const img = scaleNearest(cropRGBA(buf, S.w, x, y, w, h), w, h, s);
    if (o.grid) drawGrid(img, s, x, y);
    if (o.checker) checkerUnder(img);
    for (let j = 0; j < PH; j++) out.set(img.data.subarray(j * PW * 4, (j + 1) * PW * 4), (j * TW + k * (PW + gap)) * 4);
  });
  if (gap) for (let j = 0; j < PH; j++) for (let i = PW; i < PW + gap; i++) { const q = (j * TW + i) * 4; out[q] = out[q + 1] = out[q + 2] = 255; out[q + 3] = 255; }
  return png.encode(TW, PH, out);
}

function resample(img, W, H, mode) {
  const out = new Uint8ClampedArray(W * H * 4);
  const { w, h, data } = img;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const x0 = (x * w) / W, x1 = ((x + 1) * w) / W, y0 = (y * h) / H, y1 = ((y + 1) * h) / H;
    if (mode === 'nearest') {
      const si = (Math.min(h - 1, Math.floor((y0 + y1) / 2)) * w + Math.min(w - 1, Math.floor((x0 + x1) / 2))) * 4;
      out[o] = data[si]; out[o + 1] = data[si + 1]; out[o + 2] = data[si + 2]; out[o + 3] = data[si + 3];
    } else {
      let r = 0, g = 0, b = 0, a = 0, wt = 0;
      for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++) for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) {
        const cw = (Math.min(x1, sx + 1) - Math.max(x0, sx)) * (Math.min(y1, sy + 1) - Math.max(y0, sy));
        const si = (Math.min(h - 1, sy) * w + Math.min(w - 1, sx)) * 4, al = data[si + 3] / 255;
        r += data[si] * al * cw; g += data[si + 1] * al * cw; b += data[si + 2] * al * cw; a += al * cw; wt += cw;
      }
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = (a / wt) * 255; }
    }
  }
  return { w: W, h: H, data: out };
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function quantize(img, colors, threshold, dither = 0) {
  const d = img.data;
  const cache = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < threshold) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; continue; }
    if (dither) { // ordered dither: nudge by a 4x4 Bayer threshold before snapping (dither = strength in levels, ~8-24)
      const px = (i / 4) % img.w, py = Math.floor(i / 4 / img.w);
      const t = (BAYER4[(py & 3) * 4 + (px & 3)] / 15 - 0.5) * dither;
      d[i] = Math.max(0, Math.min(255, d[i] + t)); d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + t)); d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + t));
    }
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let c = cache.get(k);
    if (!c) {
      let best = Infinity;
      for (const p of colors) {
        const dr = p[0] - d[i], dg = p[1] - d[i + 1], db = p[2] - d[i + 2];
        const rm = (p[0] + d[i]) / 2; // "redmean" weighting, closer to perceived distance
        const dist = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
        if (dist < best) { best = dist; c = p; }
      }
      cache.set(k, c);
    }
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
}

// ---------- drawing primitives (operate on a layer's RGBA array) ----------
const inb = (S, x, y) => x >= 0 && y >= 0 && x < S.w && y < S.h;
function put(S, l, x, y, c) {
  if (!inb(S, x, y)) return;
  const o = (y * S.w + x) * 4;
  l.data[o] = c[0]; l.data[o + 1] = c[1]; l.data[o + 2] = c[2]; l.data[o + 3] = c[3];
}
function getPx(S, l, x, y) {
  const o = (y * S.w + x) * 4;
  return [l.data[o], l.data[o + 1], l.data[o + 2], l.data[o + 3]];
}
function intArg(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`"${name}" must be a number`);
  return Math.round(v);
}
function line(S, l, x0, y0, x1, y1, c) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    put(S, l, x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
function ellipse(S, l, cx, cy, rx, ry, c, fill) {
  const ax = rx + 0.5, ay = ry + 0.5;
  const inside = (x, y) => (x - cx) ** 2 / (ax * ax) + (y - cy) ** 2 / (ay * ay) <= 1;
  for (let y = cy - ry - 1; y <= cy + ry + 1; y++) for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
    if (!inside(x, y)) continue;
    if (fill || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) put(S, l, x, y, c);
  }
}

function floodFill(S, l, x, y, c, tol, contiguous, srcBuf, rect) {
  if (!inb(S, x, y)) throw new Error(`fill start (${x},${y}) is outside the canvas`);
  const src = srcBuf || l.data, { w, h } = S;
  const t = [src[(y * w + x) * 4], src[(y * w + x) * 4 + 1], src[(y * w + x) * 4 + 2], src[(y * w + x) * 4 + 3]];
  const match = (i) => {
    const o = i * 4;
    return Math.abs(src[o] - t[0]) <= tol && Math.abs(src[o + 1] - t[1]) <= tol &&
      Math.abs(src[o + 2] - t[2]) <= tol && Math.abs(src[o + 3] - t[3]) <= tol;
  };
  const set = new Uint8Array(w * h);
  const inRect = rect ? (i) => { const px = i % w, py = (i / w) | 0; return px >= rect.x && py >= rect.y && px < rect.x + rect.w && py < rect.y + rect.h; } : () => true;
  if (!contiguous) { for (let i = 0; i < w * h; i++) if (inRect(i) && match(i)) set[i] = 1; }
  else {
    const stack = [y * w + x];
    while (stack.length) {
      const i = stack.pop();
      if (set[i] || !inRect(i) || !match(i)) continue;
      set[i] = 1;
      const px = i % w;
      if (px > 0) stack.push(i - 1);
      if (px < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
  }
  let n = 0;
  for (let i = 0; i < w * h; i++) if (set[i]) { put(S, l, i % w, (i / w) | 0, c); n++; }
  return n;
}

// ---------- image sources ----------
function loadImage(S, a) {
  if (a.source === 'reference') {
    if (!S.ref) throw new Error('no reference image loaded');
    return { w: S.ref.w, h: S.ref.h, data: S.ref.data.slice() };
  }
  let buf;
  if (a.path) buf = fs.readFileSync(path.resolve(a.path));
  else if (a.base64) buf = Buffer.from(String(a.base64).replace(/^data:image\/png;base64,/, ''), 'base64');
  else throw new Error('need "path" or "base64" (or source:"reference")');
  return png.decode(buf);
}
function paletteColors(S, q) {
  const list = Array.isArray(q) ? q.map((c) => parseColor(c, S.palette)) : Object.values(S.palette).map((c) => parseColor(c));
  if (!list.length) throw new Error('quantize needs a non-empty palette (set one first or pass a color list)');
  return list;
}
function prepImage(S, a) {
  let img = loadImage(S, a);
  if (a.w || a.h) {
    const W = a.w || Math.max(1, Math.round((img.w * a.h) / img.h)), H = a.h || Math.max(1, Math.round((img.h * a.w) / img.w));
    if (W > MAX_DIM || H > MAX_DIM) throw new Error('resize target too large');
    img = resample(img, W, H, a.mode === 'nearest' ? 'nearest' : 'box');
  }
  if (a.quantize) quantize(img, paletteColors(S, a.quantize === true ? undefined : a.quantize), a.alphaThreshold ?? 128, a.dither || 0);
  return img;
}

// ---------- ops ----------
const mustLayerOK = (S, a) => findLayer(S, a.layer);
function resizeAll(S, W, H, ox, oy) {
  for (const l of S.layers) {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) {
      const nx = x + ox, ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const s = (y * S.w + x) * 4, t = (ny * W + nx) * 4;
      d[t] = l.data[s]; d[t + 1] = l.data[s + 1]; d[t + 2] = l.data[s + 2]; d[t + 3] = l.data[s + 3];
    }
    l.data = d;
  }
  S.w = W; S.h = H;
}
function checkDims(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > MAX_DIM || h > MAX_DIM)
    throw new Error(`canvas size must be integers 1-${MAX_DIM}`);
}
function legendFor(S, rows) {
  const legend = {}, byColor = new Map();
  let ci = 0;
  const pname = new Map(Object.entries(S.palette).map(([n, c]) => [toHex(parseColor(c)), n]));
  const out = rows.map((row) => row.map((c) => {
    if (c[3] === 0) return '.';
    const hx = toHex(c);
    if (!byColor.has(hx)) {
      if (ci >= CHARS.length) throw new Error('too many distinct colors for a text dump');
      byColor.set(hx, CHARS[ci++]);
      legend[byColor.get(hx)] = pname.get(hx) || hx;
    }
    return byColor.get(hx);
  }).join(''));
  return { rows: out, legend };
}

// Median-cut palette (+ a few k-means passes) so small but distinct areas (e.g. a red car in a grey scene) keep a color.
function medianCut(pts, max) {
  if (pts.length <= max) return pts.map((p) => [p.r, p.g, p.b]);
  const total = pts.reduce((x, p) => x + p.n, 0);
  let boxes = [pts];
  const range = (bx, ch) => { let lo = 255, hi = 0; for (const p of bx) { lo = Math.min(lo, p[ch]); hi = Math.max(hi, p[ch]); } return hi - lo; };
  while (boxes.length < max) {
    let bi = -1, best = 0, bch = 'r';
    boxes.forEach((bx, i) => {
      if (bx.length < 2) return;
      for (const ch of ['r', 'g', 'b']) {
        const score = range(bx, ch) * Math.sqrt(bx.reduce((x, p) => x + p.n, 0) / total + 0.02);
        if (score > best) { best = score; bi = i; bch = ch; }
      }
    });
    if (bi < 0) break;
    const bx = boxes[bi].slice().sort((p, q) => p[bch] - q[bch]);
    const half = bx.reduce((x, p) => x + p.n, 0) / 2;
    let acc = 0, cut = 1;
    for (let i = 0; i < bx.length - 1; i++) { acc += bx[i].n; cut = i + 1; if (acc >= half) break; }
    boxes.splice(bi, 1, bx.slice(0, cut), bx.slice(cut));
  }
  let cs = boxes.map((bx) => {
    const n = bx.reduce((x, p) => x + p.n, 0);
    return [bx.reduce((x, p) => x + p.r * p.n, 0) / n, bx.reduce((x, p) => x + p.g * p.n, 0) / n, bx.reduce((x, p) => x + p.b * p.n, 0) / n];
  });
  for (let it = 0; it < 4; it++) { // k-means refinement
    const acc = cs.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      cs.forEach((c, i) => { const d = (c[0] - p.r) ** 2 + (c[1] - p.g) ** 2 + (c[2] - p.b) ** 2; if (d < bd) { bd = d; bi = i; } });
      acc[bi][0] += p.r * p.n; acc[bi][1] += p.g * p.n; acc[bi][2] += p.b * p.n; acc[bi][3] += p.n;
    }
    cs = cs.map((c, i) => (acc[i][3] ? [acc[i][0] / acc[i][3], acc[i][1] / acc[i][3], acc[i][2] / acc[i][3]] : c));
  }
  return cs.map((c) => c.map((v) => Math.round(v)));
}

// mask spec: {layer?, rect?:{x,y,w,h}, grow?}. "all" = every masked pixel (never used as source);
// "target" = the pixels this call fills/checks (mask limited to rect, or just the rect).
function resolveMask(S, spec) {
  spec = spec || {};
  const N = S.w * S.h, all = new Uint8Array(N), target = new Uint8Array(N);
  let maskLayer = null;
  if (spec.layer !== undefined) {
    maskLayer = findLayer(S, spec.layer);
    for (let i = 0; i < N; i++) if (maskLayer.data[i * 4 + 3]) all[i] = 1;
    for (let g = 0; g < (spec.grow || 0); g++) {
      const prev = all.slice();
      for (let i = 0; i < N; i++) if (prev[i]) {
        const x = i % S.w;
        if (x > 0) all[i - 1] = 1; if (x < S.w - 1) all[i + 1] = 1; if (i >= S.w) all[i - S.w] = 1; if (i + S.w < N) all[i + S.w] = 1;
      }
    }
  } else if (!spec.rect) throw new Error('mask needs {layer} and/or {rect}');
  if (spec.rect) {
    const r = spec.rect;
    for (let y = Math.max(0, r.y); y < Math.min(S.h, r.y + r.h); y++) for (let x = Math.max(0, r.x); x < Math.min(S.w, r.x + r.w); x++) {
      const i = y * S.w + x;
      if (!maskLayer || all[i]) target[i] = 1;
      if (!maskLayer) all[i] = 1;
    }
  } else target.set(all);
  return { all, target, maskLayer };
}

const ops = {
  // --- canvas ---
  new: { doc: '{w,h,bg?,keepPalette?} reset to a blank canvas with one layer', fn(S, a) {
    checkDims(a.w, a.h);
    S.w = a.w; S.h = a.h; S.layers = [newLayer(S, 'Layer 1')]; S.active = 0;
    if (!a.keepPalette) S.palette = {};
    if (a.bg) { const c = parseColor(a.bg, S.palette); for (let i = 0; i < a.w * a.h; i++) put(S, S.layers[0], i % a.w, (i / a.w) | 0, c); }
    return { w: S.w, h: S.h };
  } },
  resize: { doc: '{w,h,ox?,oy?} crop/pad every layer; existing art shifts by (ox,oy)', fn(S, a) {
    checkDims(a.w, a.h); resizeAll(S, a.w, a.h, a.ox || 0, a.oy || 0); return { w: S.w, h: S.h };
  } },
  clear: { doc: '{layer?} erase a layer (all layers if all:true)', fn(S, a) {
    for (const l of a.all ? S.layers : [mustLayerOK(S, a)]) l.data.fill(0);
  } },

  // --- drawing ---
  pixel: { doc: '{x,y,color,layer?}', fn(S, a) { put(S, mustLayerOK(S, a), intArg(a.x, 'x'), intArg(a.y, 'y'), parseColor(a.color, S.palette)); } },
  pixels: { doc: '{list:[[x,y,color?],...],color?,layer?} many pixels at once', fn(S, a) {
    const l = mustLayerOK(S, a);
    if (!Array.isArray(a.list)) throw new Error('"list" must be an array');
    const def = a.color !== undefined ? parseColor(a.color, S.palette) : null;
    for (const p of a.list) {
      const c = p.length > 2 ? parseColor(p[2], S.palette) : def;
      if (!c) throw new Error('pixel entry without color and no default "color"');
      put(S, l, intArg(p[0], 'x'), intArg(p[1], 'y'), c);
    }
    return { count: a.list.length };
  } },
  rect: { doc: '{x,y,w,h,color,fill?=true,layer?} (fill:false = 1px outline)', fn(S, a) {
    const l = mustLayerOK(S, a), c = parseColor(a.color, S.palette);
    const x = intArg(a.x, 'x'), y = intArg(a.y, 'y'), w = intArg(a.w, 'w'), h = intArg(a.h, 'h');
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
      if (a.fill !== false || i === 0 || j === 0 || i === w - 1 || j === h - 1) put(S, l, x + i, y + j, c);
  } },
  line: { doc: '{x0,y0,x1,y1,color,layer?}', fn(S, a) {
    line(S, mustLayerOK(S, a), intArg(a.x0, 'x0'), intArg(a.y0, 'y0'), intArg(a.x1, 'x1'), intArg(a.y1, 'y1'), parseColor(a.color, S.palette));
  } },
  polyline: { doc: '{points:[[x,y],...],color,closed?,layer?}', fn(S, a) {
    const l = mustLayerOK(S, a), c = parseColor(a.color, S.palette), p = a.points;
    if (!Array.isArray(p) || p.length < 2) throw new Error('need >= 2 points');
    const n = a.closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) { const q = p[i], r = p[(i + 1) % p.length]; line(S, l, Math.round(q[0]), Math.round(q[1]), Math.round(r[0]), Math.round(r[1]), c); }
  } },
  circle: { doc: '{cx,cy,r,color,fill?=false,layer?}', fn(S, a) {
    const r = intArg(a.r, 'r');
    ellipse(S, mustLayerOK(S, a), intArg(a.cx, 'cx'), intArg(a.cy, 'cy'), r, r, parseColor(a.color, S.palette), !!a.fill);
  } },
  ellipse: { doc: '{cx,cy,rx,ry,color,fill?=false,layer?}', fn(S, a) {
    ellipse(S, mustLayerOK(S, a), intArg(a.cx, 'cx'), intArg(a.cy, 'cy'), intArg(a.rx, 'rx'), intArg(a.ry, 'ry'), parseColor(a.color, S.palette), !!a.fill);
  } },
  fill: { doc: '{x,y,color,tolerance?=0,contiguous?=true,sample?="layer"|"composite",rect?:{x,y,w,h},layer?} flood fill; rect limits the area it may touch (use contiguous:false + rect to select every similar pixel in a box)', fn(S, a) {
    const l = mustLayerOK(S, a);
    const src = a.sample === 'composite' ? composite(S) : null;
    const n = floodFill(S, l, intArg(a.x, 'x'), intArg(a.y, 'y'), parseColor(a.color, S.palette), a.tolerance || 0, a.contiguous !== false, src, a.rect);
    return { filled: n };
  } },
  replace: { doc: '{from,to,tolerance?,layer?} swap every pixel of one color for another', fn(S, a) {
    const l = mustLayerOK(S, a), f = parseColor(a.from, S.palette), t = parseColor(a.to, S.palette), tol = a.tolerance || 0;
    let n = 0;
    for (let i = 0; i < S.w * S.h; i++) {
      const o = i * 4;
      if (Math.abs(l.data[o] - f[0]) <= tol && Math.abs(l.data[o + 1] - f[1]) <= tol && Math.abs(l.data[o + 2] - f[2]) <= tol && Math.abs(l.data[o + 3] - f[3]) <= tol) {
        l.data[o] = t[0]; l.data[o + 1] = t[1]; l.data[o + 2] = t[2]; l.data[o + 3] = t[3]; n++;
      }
    }
    return { replaced: n };
  } },
  rows: { doc: '{x?,y?,rows:["..ab..",...] or "a\\nb",legend:{a:"#f00",b:"skin"},clearTransparent?,layer?} paint a character grid; "." (or any char legend maps to "transparent") leaves existing pixels unless clearTransparent', fn(S, a) {
    const l = mustLayerOK(S, a);
    const rows = Array.isArray(a.rows) ? a.rows : String(a.rows).split('\n');
    const legend = a.legend || {}, x0 = a.x || 0, y0 = a.y || 0;
    const cache = {};
    rows.forEach((row, j) => [...row].forEach((ch, i) => {
      if (!(ch in cache)) {
        if (ch in legend) cache[ch] = parseColor(legend[ch], S.palette);
        else if (ch === '.') cache[ch] = [0, 0, 0, 0];
        else throw new Error(`rows: char "${ch}" at row ${j}, col ${i} is not in legend`);
      }
      const c = cache[ch];
      if (c[3] === 0 && !a.clearTransparent) return;
      put(S, l, x0 + i, y0 + j, c);
    }));
    return { w: Math.max(0, ...rows.map((r) => [...r].length)), h: rows.length };
  } },
  copy: { doc: '{x,y,w,h,toX,toY,flipX?,flipY?,fromLayer?,layer?} copy a region (to the same or another layer); transparent source pixels are skipped', fn(S, a) {
    const from = findLayer(S, a.fromLayer ?? a.layer), to = mustLayerOK(S, a);
    const tmp = [];
    for (let j = 0; j < a.h; j++) for (let i = 0; i < a.w; i++) tmp.push(inb(S, a.x + i, a.y + j) ? getPx(S, from, a.x + i, a.y + j) : [0, 0, 0, 0]);
    for (let j = 0; j < a.h; j++) for (let i = 0; i < a.w; i++) {
      const c = tmp[(a.flipY ? a.h - 1 - j : j) * a.w + (a.flipX ? a.w - 1 - i : i)];
      if (c[3]) put(S, to, a.toX + i, a.toY + j, c);
    }
  } },

  // --- layers ---
  layer_add: { doc: '{name?,index?,select?=true} add empty layer (on top by default)', fn(S, a) {
    const l = newLayer(S, a.name || 'Layer ' + (S.layers.length + 1));
    if (S.layers.some((x) => x.name === l.name)) throw new Error(`layer "${l.name}" already exists`);
    const idx = a.index === undefined ? S.layers.length : Math.max(0, Math.min(S.layers.length, a.index));
    S.layers.splice(idx, 0, l);
    if (a.select !== false) S.active = idx; else if (S.active >= idx) S.active++;
    return { layer: l.name, index: idx };
  } },
  layer_select: { doc: '{layer} set active layer', fn(S, a) { S.active = layerIndex(S, findLayer(S, a.layer)); } },
  layer_delete: { doc: '{layer?}', fn(S, a) {
    if (S.layers.length === 1) throw new Error('cannot delete the last layer');
    const i = layerIndex(S, mustLayerOK(S, a)); S.layers.splice(i, 1);
    S.active = Math.min(S.active, S.layers.length - 1);
  } },
  layer_rename: { doc: '{layer?,name}', fn(S, a) {
    if (S.layers.some((x) => x.name === a.name)) throw new Error(`layer "${a.name}" already exists`);
    mustLayerOK(S, a).name = a.name;
  } },
  layer_set: { doc: '{layer?,visible?,opacity?(0-1)}', fn(S, a) {
    const l = mustLayerOK(S, a);
    if (a.visible !== undefined) l.visible = !!a.visible;
    if (a.opacity !== undefined) l.opacity = Math.max(0, Math.min(1, a.opacity));
  } },
  layer_move: { doc: '{layer?,to} reorder (0 = bottom)', fn(S, a) {
    const l = mustLayerOK(S, a), act = S.layers[S.active];
    S.layers.splice(layerIndex(S, l), 1);
    S.layers.splice(Math.max(0, Math.min(S.layers.length, a.to)), 0, l);
    S.active = layerIndex(S, act);
  } },
  layer_duplicate: { doc: '{layer?,name?}', fn(S, a) {
    const l = mustLayerOK(S, a), name = a.name || l.name + ' copy';
    if (S.layers.some((x) => x.name === name)) throw new Error(`layer "${name}" already exists`);
    S.layers.splice(layerIndex(S, l) + 1, 0, { ...l, name, data: l.data.slice() });
    S.active = layerIndex(S, l) + 1;
  } },
  layer_merge_down: { doc: '{layer?} merge a layer into the one below it', fn(S, a) {
    const l = mustLayerOK(S, a), i = layerIndex(S, l);
    if (i === 0) throw new Error('no layer below');
    const below = S.layers[i - 1];
    const buf = composite({ ...S, layers: [below, l], cache: null, rev: -1 }, {});
    below.data = new Uint8ClampedArray(buf);
    S.layers.splice(i, 1); S.active = Math.min(i - 1, S.layers.length - 1);
  } },

  // --- palette ---
  palette_set: { doc: '{colors:{name:"#hex",...} | ["#hex",...],prefix?} add/overwrite named colors', fn(S, a) {
    const c = a.colors;
    if (Array.isArray(c)) c.forEach((v, i) => { S.palette[(a.prefix || 'c') + i] = toHex(parseColor(v)); });
    else for (const [k, v] of Object.entries(c || {})) S.palette[k] = toHex(parseColor(v));
    return { palette: S.palette };
  } },
  palette_remove: { doc: '{names:[...]}', fn(S, a) { for (const n of a.names || []) delete S.palette[n]; } },
  palette_clear: { doc: '{}', fn(S) { S.palette = {}; } },
  palette_get: { ro: true, doc: '{} -> palette', fn(S) { return { palette: S.palette }; } },
  palette_extract: { doc: '{source?="canvas"|"reference",max?=16,prefix?="c",replace?=true} build a palette from the most common colors', fn(S, a) {
    const img = a.source === 'reference' ? loadImage(S, { source: 'reference' }) : { w: S.w, h: S.h, data: composite(S) };
    const counts = new Map();
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3] < 128) continue;
      const k = (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const max = a.max || 16;
    const list = medianCut([...counts.entries()].map(([k, n]) => ({ r: k >> 16, g: (k >> 8) & 255, b: k & 255, n })), max)
      .map((c) => [(c[0] << 16) | (c[1] << 8) | c[2]]);
    if (a.replace !== false) S.palette = {};
    list.forEach(([k], i) => { S.palette[(a.prefix || 'c') + i] = toHex([k >> 16, (k >> 8) & 255, k & 255, 255]); });
    return { palette: S.palette };
  } },

  // --- images ---
  import_png: { doc: '{path|base64|source:"reference", target:"reference"|"layer"|"canvas", x?,y?, w?,h?(resample; one may be omitted), mode?="box"|"nearest", quantize?(true=palette | [colors]), dither?(ordered-dither strength 0-40, with quantize), alphaThreshold?, layer?} load a PNG as the reference, onto a layer, or as a new canvas', fn(S, a) {
    const target = a.target || 'reference';
    if (target === 'reference') {
      if (a.source === 'reference') throw new Error('source:"reference" makes no sense with target "reference"');
      S.ref = prepImage(S, a); return { refW: S.ref.w, refH: S.ref.h };
    }
    const img = prepImage(S, a);
    if (target === 'canvas') {
      checkDims(img.w, img.h);
      S.w = img.w; S.h = img.h; S.layers = [{ ...newLayer(S, 'Layer 1'), data: img.data }]; S.active = 0;
      return { w: S.w, h: S.h };
    }
    if (target !== 'layer') throw new Error('target must be reference, layer or canvas');
    const l = mustLayerOK(S, a), x0 = a.x || 0, y0 = a.y || 0;
    for (let j = 0; j < img.h; j++) for (let i = 0; i < img.w; i++) {
      const o = (j * img.w + i) * 4;
      if (img.data[o + 3] || a.clearTransparent) put(S, l, x0 + i, y0 + j, [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]);
    }
    return { w: img.w, h: img.h };
  } },
  reference_clear: { doc: '{}', fn(S) { S.ref = null; } },
  export: { ro: true, doc: '{path,scale?=1,bg?,layer?,x?,y?,w?,h?,grid?,vs?} write the composite (or one layer / a region) to a PNG file. grid:true draws pixel lines (yellow every 10th canvas pixel); vs:"Layer" shows [without that layer | with it] side by side', fn(S, a) {
    if (!a.path) throw new Error('need "path"');
    const p = path.resolve(a.path);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const buf = renderPng(S, a);
    fs.writeFileSync(p, buf);
    return { path: p, bytes: buf.length };
  } },
  save: { ro: true, doc: '{path} write the whole project (layers, palette) as JSON', fn(S, a) {
    const p = path.resolve(a.path || 'project.pxl.json');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ v: 1, w: S.w, h: S.h, active: S.active, palette: S.palette,
      layers: S.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity, data: Buffer.from(l.data).toString('base64') })) }));
    return { path: p };
  } },
  load: { doc: '{path} load a project saved with "save"', fn(S, a) {
    const j = JSON.parse(fs.readFileSync(path.resolve(a.path), 'utf8'));
    checkDims(j.w, j.h);
    S.w = j.w; S.h = j.h; S.active = j.active || 0; S.palette = j.palette || {};
    S.layers = j.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity, data: new Uint8ClampedArray(Buffer.from(l.data, 'base64')) }));
    return { w: S.w, h: S.h };
  } },

  trace: { doc: '{mode?:"shapes"(default)|"regions" (few smooth gradient-filled regions: colors?=20, minArea?=0.0006, smooth?=2, grad?=true, work?=240, ss?=2), source?:"reference"|"canvas"|path|base64, shapes?=300, kinds?:["tri","ell","rect"], alpha?=0.55, work?=128 (search resolution), w?,h?(output size, default source size capped 512), seed?, edgeBias?=0, adaptive?(true = edge-aware placement + smaller shapes on detail), sliver?=0.8 (reject needle triangles; 0 disables), minSize?, maxSize?, png?:path, layer?} rebuild an image from many translucent shapes (like "primitive"): draws them onto a fresh layer at output size and optionally writes a PNG. Returns rmse.', fn(S, a) {
    const src = a.source === 'canvas' ? { w: S.w, h: S.h, data: composite(S) } : loadImage(S, a.source === undefined ? { source: 'reference' } : a.source === 'reference' ? { source: 'reference' } : typeof a.source === 'string' && a.source.length > 400 ? { base64: a.source } : { path: a.source });
    const k = Math.min(1, 512 / Math.max(src.w, src.h));
    const ow = a.w || Math.round(src.w * (a.h ? a.h / src.h : k)), oh = a.h || Math.round(src.h * (a.w ? a.w / src.w : k));
    checkDims(ow, oh);
    if (a.mode === 'regions') {
      const fr = flat.fit(src, { colors: a.colors, minArea: a.minArea, smooth: a.smooth, work: a.work && a.work > 64 ? a.work : undefined, seed: a.seed, grad: a.grad, denoise: a.denoise, edge: a.edge });
      if (a.layer === undefined || ow !== S.w || oh !== S.h) { S.w = ow; S.h = oh; S.layers = [newLayer(S, 'trace')]; S.active = 0; }
      const l2 = a.layer === undefined ? S.layers[0] : findLayer(S, a.layer);
      l2.data.set(flat.render(fr, ow, oh, a.ss || 2));
      let p2 = null;
      if (a.png) { p2 = path.resolve(a.png); fs.mkdirSync(path.dirname(p2), { recursive: true }); fs.writeFileSync(p2, renderPng(S, { layer: S.layers.indexOf(l2) })); }
      return { regions: fr.count, w: ow, h: oh, png: p2 };
    }
    const res = prim.fit(src, { shapes: a.shapes || 300, kinds: a.kinds, alpha: a.alpha ?? 0.55, work: a.work || 128, seed: a.seed, edgeBias: a.edgeBias, adaptive: a.adaptive, sliver: a.sliver, minSize: a.minSize, maxSize: a.maxSize, candidates: a.candidates, climb: a.climb });
    if (a.layer === undefined || ow !== S.w || oh !== S.h) { S.w = ow; S.h = oh; S.layers = [newLayer(S, 'trace')]; S.active = 0; }
    const l = a.layer === undefined ? S.layers[0] : findLayer(S, a.layer);
    for (let i = 0; i < ow * oh; i++) { l.data[i * 4] = res.bg[0]; l.data[i * 4 + 1] = res.bg[1]; l.data[i * 4 + 2] = res.bg[2]; l.data[i * 4 + 3] = 255; }
    for (const sh of res.shapes) paint.polygon(S, l, { points: prim.polyOf(sh, ow, oh), alpha: sh.a, seed: 1 }, sh.col);
    let pngPath = null;
    if (a.png) { pngPath = path.resolve(a.png); fs.mkdirSync(path.dirname(pngPath), { recursive: true }); fs.writeFileSync(pngPath, renderPng(S, { layer: S.layers.indexOf(l) })); }
    return { shapes: res.shapes.length, rmse: Math.round(res.rmse * 100) / 100, w: ow, h: oh, png: pngPath };
  } },
  stylize: { doc: '{source?:"reference"|"canvas"|path|base64, style?="clean"|"editorial_illustration"|"poster"|"painterly"|"pixel", detail?(0-1 regions/shapes), abstraction?(0-1 simplification), texture?(0-1 grain+brush streaks, fades out on flat areas), preview?(true = fast low-res draft), work?(fit resolution), sharpness?(0-1 edge definition), smoothness?(0-1 gradients vs flat), colors?(count), preserve_edges?=true, seed?=1, w?,h?, mask?:{layer?,rect?,grow?}(edit only inside; outside untouched), png?, layer?} one-call pipeline: analyse -> colour regions -> edge restoration -> texture (-> pixelate). Deterministic per seed; the region fit is cached so changing texture/sharpness re-renders instantly. Returns the settings it chose.', fn(S, a) {
    const src = a.source === 'canvas' || a.mask && a.source === undefined ? { w: S.w, h: S.h, data: composite(S) } : loadImage(S, a.source === undefined ? { source: 'reference' } : a.source === 'reference' ? { source: 'reference' } : typeof a.source === 'string' && a.source.length > 400 ? { base64: a.source } : { path: a.source });
    const k = Math.min(1, 512 / Math.max(src.w, src.h));
    const ow = a.mask ? src.w : a.w || Math.round(src.w * (a.h ? a.h / src.h : k)), oh = a.mask ? src.h : a.h || Math.round(src.h * (a.w ? a.w / src.w : k));
    checkDims(ow, oh);
    let sum = 0; const step = Math.max(4, Math.floor(src.data.length / 4096) * 4 - 4 + 4);
    for (let i = 0; i < src.data.length; i += step) sum = (sum * 31 + src.data[i] + src.data[i + 1]) >>> 0;
    const res = stylizeMod.run(src, { ...a, ow, oh }, [src.w, src.h, sum]);
    let target = null; if (a.mask) target = resolveMask(S, a.mask).target;
    if (!a.mask && (a.layer === undefined || ow !== S.w || oh !== S.h)) { S.w = ow; S.h = oh; S.layers = [newLayer(S, 'stylized')]; S.active = 0; }
    const l = a.layer === undefined ? (a.mask ? mustLayerOK(S, a) : S.layers[0]) : findLayer(S, a.layer);
    for (let i = 0; i < ow * oh; i++) { if (target && !target[i]) continue; l.data[i * 4] = res.out[i * 4]; l.data[i * 4 + 1] = res.out[i * 4 + 1]; l.data[i * 4 + 2] = res.out[i * 4 + 2]; l.data[i * 4 + 3] = 255; }
    let pngPath = null;
    if (a.png) { pngPath = path.resolve(a.png); fs.mkdirSync(path.dirname(pngPath), { recursive: true }); fs.writeFileSync(pngPath, renderPng(S, { layer: S.layers.indexOf(l) })); }
    return { ...res.info, w: ow, h: oh, png: pngPath };
  } },
  clip: { doc: '{mask:{layer?,rect?,grow?},layer?} erase everything on the layer that is outside the mask (use after hand-painting a patch so it only replaces the covered pixels)', fn(S, a) {
    const { target } = resolveMask(S, a.mask), l = mustLayerOK(S, a);
    for (let i = 0; i < S.w * S.h; i++) if (!target[i]) l.data[i * 4 + 3] = 0;
  } },
  bridge: { doc: '{mask:{layer?,rect?,grow?},layer?,noise?=[0.6,1,1.5],ring?=8} fill masked pixels row by row by blending the nearest known pixels on the left and right, then add texture borrowed from the surrounding rows. Best for smooth structured areas (a car door, a wall). Tries each noise gain, keeps the best-scoring one, stops at the first pass.', fn(S, a) {
    const { all, target, maskLayer } = resolveMask(S, a.mask), dst = mustLayerOK(S, a);
    if (maskLayer && dst === maskLayer) throw new Error('target layer must differ from the mask layer');
    const N = S.w * S.h, W = S.w, base = composite(S, { exclude: maskLayer ? [maskLayer] : [] }), ringOK = new Uint8Array(N);
    for (let i = 0; i < N; i++) ringOK[i] = all[i] ? 0 : 1;
    const rand = (() => { let q = 12345; return () => (q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296; })();
    const px = (i) => [base[i * 4], base[i * 4 + 1], base[i * 4 + 2]];
    const known = (x, y, dir, n) => { // average of n known pixels walking away from the run
      let r = 0, g = 0, b = 0, c = 0;
      for (let k = 0; k < 40 && c < n; k++) { const xx = x + dir * k; if (xx < 0 || xx >= W) break; const i = y * W + xx; if (ringOK[i]) { const p = px(i); r += p[0]; g += p[1]; b += p[2]; c++; } }
      return c ? [r / c, g / c, b / c] : null;
    };
    const resid = (x, y) => { // high-frequency residual of a known pixel vs its horizontal neighbourhood
      let m = [0, 0, 0], c = 0;
      for (let k = -2; k <= 2; k++) { const xx = x + k; if (xx < 0 || xx >= W || !ringOK[y * W + xx]) continue; const p = px(y * W + xx); m[0] += p[0]; m[1] += p[1]; m[2] += p[2]; c++; }
      const p = px(y * W + x); return c ? [p[0] - m[0] / c, p[1] - m[1] / c, p[2] - m[2] / c] : [0, 0, 0];
    };
    const gains = a.noise || [0.6, 1, 1.5], ringW = a.ring || 8; let best = null; const log = [];
    for (const gain of gains) {
      const out = new Uint8ClampedArray(base);
      for (let y = 0; y < S.h; y++) { let x = 0; while (x < W) {
        if (!target[y * W + x]) { x++; continue; }
        const a0 = x; while (x < W && target[y * W + x]) x++; const b0 = x - 1;
        const L = known(a0 - 1, y, -1, 2), R = known(b0 + 1, y, 1, 2);
        for (let xx = a0; xx <= b0; xx++) {
          const t = b0 === a0 ? 0.5 : (xx - a0) / (b0 - a0); let col;
          if (L && R) col = [0, 1, 2].map((c) => L[c] * (1 - t) + R[c] * t); else col = (L || R || [128, 128, 128]).slice();
          // texture: residual of a random known pixel from this row or a nearby one
          let rs = [0, 0, 0];
          for (let tries = 0; tries < 6; tries++) { const yy = Math.max(0, Math.min(S.h - 1, y + Math.floor((rand() - 0.5) * 6))), sx = Math.max(0, Math.min(W - 1, Math.round((rand() < 0.5 ? a0 - 1 - rand() * 14 : b0 + 1 + rand() * 14)))); if (ringOK[yy * W + sx]) { rs = resid(sx, yy); break; } }
          for (let c = 0; c < 3; c++) out[(y * W + xx) * 4 + c] = col[c] + rs[c] * gain;
        } } }
      const rep = a.check === false ? { passed: true, score: 0, issues: [], metrics: {} } : inp.checkPatch({ w: S.w, h: S.h, data: out, inside: target, srcOK: ringOK, ringW });
      log.push({ gain, score: rep.score, passed: rep.passed });
      if (!best || rep.score < best.rep.score) best = { out, rep, gain };
      if (rep.passed) break;
    }
    for (let i = 0; i < N; i++) if (target[i]) for (let c = 0; c < 3; c++) dst.data[i * 4 + c] = best.out[i * 4 + c], dst.data[i * 4 + 3] = 255;
    return { gain: best.gain, tries: log, passed: best.rep.passed, score: best.rep.score, issues: best.rep.issues, metrics: best.rep.metrics };
  } },
  // --- painterly ops (alpha-blended; for larger, softer, more "painted" canvases) ---
  polygon: { doc: '{points:[[x,y],...],color,alpha?=1,feather?=0,smooth?,grain?,seed?,layer?} filled polygon (smooth = Catmull-Rom curve through the points)', fn(S, a) {
    paint.polygon(S, mustLayerOK(S, a), a, parseColor(a.color, S.palette).slice(0, 3)); } },
  blob: { doc: '{cx,cy,rx,ry,color,alpha?=1,feather?=.5,rot?,grain?,seed?,layer?} soft ellipse (feather 0 hard .. 1 fully soft)', fn(S, a) {
    paint.blob(S, mustLayerOK(S, a), a, parseColor(a.color, S.palette).slice(0, 3)); } },
  brush: { doc: '{points:[[x,y],...],color|colors:[...],size?=10,bristles?,opacity?=.8,taper?=.5,jitter?=14,smooth?=true,seed?,layer?} bristle brush stroke: many thin streaks with their own colour/opacity, like a dry painted stroke', fn(S, a) {
    const cols = (a.colors || [a.color]).map((c) => parseColor(c, S.palette).slice(0, 3));
    paint.brush(S, mustLayerOK(S, a), a, cols); } },
  gradient: { doc: '{type:"linear"|"radial",x0,y0,x1,y1 | cx,cy,rx,ry,stops:[[0,color],[1,color]],alpha?,rect?,layer?}', fn(S, a) {
    paint.gradient(S, mustLayerOK(S, a), a, a.stops.map(([t, c]) => [t, parseColor(c, S.palette)])); } },
  grain: { doc: '{amount?=8,rect?,seed?,layer?} add brightness noise to painted pixels', fn(S, a) { paint.grain(S, mustLayerOK(S, a), a); } },
  blur: { doc: '{radius?=1,rect?,layer?} soften a layer', fn(S, a) { paint.blur(S, mustLayerOK(S, a), a); } },

  // --- patching: generate / inspect / regenerate ---
  inpaint: { doc: '{mask:{layer?,rect?,grow?}, source?:{rect}(only copy texture from this box), layer?(target, must differ from the mask layer), tries?=6, seed?=1, patch?=3, radius?=24, ring?=8, check?=true} fill the masked pixels with texture synthesized from the surroundings. Tries several seeds, runs the patch check after each, keeps the best and stops at the first pass. Returns the check report.', fn(S, a) {
    const { all, target, maskLayer } = resolveMask(S, a.mask);
    const dst = mustLayerOK(S, a);
    if (maskLayer && dst === maskLayer) throw new Error('target layer must differ from the mask layer');
    const N = S.w * S.h, srcOK = new Uint8Array(N), known0 = new Uint8Array(N);
    const ringOK = new Uint8Array(N), sr = a.source && a.source.rect;
    for (let i = 0; i < N; i++) {
      ringOK[i] = all[i] ? 0 : 1;
      const px = i % S.w, py = (i / S.w) | 0;
      srcOK[i] = all[i] || (sr && (px < sr.x || py < sr.y || px >= sr.x + sr.w || py >= sr.y + sr.h)) ? 0 : 1;
      known0[i] = ringOK[i] || (!target[i] && dst.data[i * 4 + 3] ? 1 : 0);
    }
    const data = composite(S, { exclude: maskLayer ? [maskLayer] : [] });
    const tries = a.tries || 6, ringW = a.ring || 8;
    let best = null; const log = [];
    for (let t = 0; t < tries; t++) {
      const seed = (a.seed || 1) + t;
      const out = inp.synth({ w: S.w, h: S.h, data, srcOK, known0, fill: target, hs: a.patch || 3, R: a.radius || 24, seed });
      const rep = a.check === false ? { passed: true, score: 0, issues: [], metrics: {} } : inp.checkPatch({ w: S.w, h: S.h, data: out, inside: target, srcOK: ringOK, ringW });
      log.push({ seed, score: rep.score, passed: rep.passed });
      if (!best || rep.score < best.rep.score) best = { out, rep, seed };
      if (rep.passed) break;
    }
    for (let i = 0; i < N; i++) if (target[i]) for (let c = 0; c < 4; c++) dst.data[i * 4 + c] = best.out[i * 4 + c];
    return { filled: best.rep.pixels ?? target.reduce((x, v) => x + v, 0), seed: best.seed, tries: log, passed: best.rep.passed, score: best.rep.score, issues: best.rep.issues, metrics: best.rep.metrics };
  } },
  check_patch: { ro: true, doc: '{mask:{layer?,rect?,grow?}, ring?=8} does the masked/rect area look like its surroundings? Reports texture, contrast, flat-area, hard-edge and seam metrics plus a list of issues.', fn(S, a) {
    const { all, target } = resolveMask(S, a.mask);
    const N = S.w * S.h, srcOK = new Uint8Array(N);
    const rectOnly = !(a.mask && a.mask.layer !== undefined);
    for (let i = 0; i < N; i++) srcOK[i] = rectOnly ? (target[i] ? 0 : 1) : (all[i] ? 0 : 1);
    return inp.checkPatch({ w: S.w, h: S.h, data: composite(S), inside: target, srcOK, ringW: a.ring || 8 });
  } },

  // --- reading back ---
  get_pixel: { ro: true, doc: '{x,y,layer?} (no layer = composite)', fn(S, a) {
    if (!inb(S, a.x, a.y)) throw new Error('outside canvas');
    const c = a.layer !== undefined ? getPx(S, findLayer(S, a.layer), a.x, a.y) : getPx(S, { data: composite(S) }, a.x, a.y);
    const hx = toHex(c), name = Object.keys(S.palette).find((k) => toHex(parseColor(S.palette[k])) === hx);
    return { color: hx, rgba: c, name: name || null };
  } },
  get_rows: { ro: true, doc: '{x?,y?,w?,h?,layer?} -> {rows,legend} text dump (same format "rows" accepts)', fn(S, a) {
    const x0 = a.x || 0, y0 = a.y || 0, w = a.w ?? S.w - x0, h = a.h ?? S.h - y0;
    const src = a.layer !== undefined ? findLayer(S, a.layer) : { data: composite(S) };
    const rows = [];
    for (let j = 0; j < h; j++) { const r = []; for (let i = 0; i < w; i++) r.push(inb(S, x0 + i, y0 + j) ? getPx(S, src, x0 + i, y0 + j) : [0, 0, 0, 0]); rows.push(r); }
    return legendFor(S, rows);
  } },
  state: { ro: true, doc: '{} canvas size, layers, palette, undo depth', fn(S) { return stateInfo(S); } },

  // --- history ---
  undo: { special: true, doc: '{n?=1}', fn() {} },
  redo: { special: true, doc: '{n?=1}', fn() {} },
};

function stateInfo(S) {
  return {
    rev: S.rev, w: S.w, h: S.h, active: S.layers[S.active].name,
    layers: S.layers.map((l, i) => ({ index: i, name: l.name, visible: l.visible, opacity: l.opacity })),
    palette: S.palette, reference: S.ref ? { w: S.ref.w, h: S.ref.h } : null,
    undo: S.undo.length, redo: S.redo.length,
  };
}

// ---------- command runner (undo-aware, atomic) ----------
function undoBytes(S) { return S.undo.reduce((a, s) => a + snapBytes(s), 0); }
function pushUndo(S, snap) {
  S.undo.push(snap); S.redo = [];
  while (S.undo.length > MAX_UNDO || (S.undo.length > 1 && undoBytes(S) > MAX_UNDO_BYTES)) S.undo.shift();
}

function runCmd(S, cmd, snap) {
  const def = ops[cmd && cmd.op];
  if (!def) throw new Error(`unknown op "${cmd && cmd.op}". Known: ${Object.keys(ops).join(', ')}`);
  if (def.special) {
    const n = cmd.n || 1;
    let done = 0;
    for (let i = 0; i < n; i++) {
      const from = cmd.op === 'undo' ? S.undo : S.redo, to = cmd.op === 'undo' ? S.redo : S.undo;
      if (!from.length) break;
      to.push(snapshot(S)); restore(S, from.pop()); done++;
    }
    return { done };
  }
  return def.fn(S, cmd) || {};
}

function execute(S, cmds) {
  // cmds: array of commands, applied as one undo step; all-or-nothing.
  const snap = snapshot(S), results = [];
  const onlyRO = cmds.every((c) => ops[c && c.op] && (ops[c.op].ro));
  const hist = cmds.some((c) => c && (c.op === 'undo' || c.op === 'redo'));
  const refBefore = S.ref;
  try {
    for (let i = 0; i < cmds.length; i++) {
      try { results.push(runCmd(S, cmds[i])); }
      catch (e) { e.index = i; throw e; }
    }
  } catch (e) {
    restore(S, snap); S.ref = refBefore;
    throw e;
  }
  if (!onlyRO) {
    if (!hist) pushUndo(S, snap);
    S.rev++;
  }
  return results;
}

module.exports = { createState, execute, composite, renderPng, scaleNearest, checkerUnder, resample, stateInfo, ops, parseColor, toHex, checkScale, MAX_DIM };
