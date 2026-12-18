'use strict';
// One-call image stylisation. Orchestrates analysis -> palette/regions (flat.js) -> edge restoration -> texture -> optional pixelation.
// High-level controls (all 0..1 unless noted): detail, abstraction, texture, sharpness, smoothness, colors (count), preserve_edges, seed.
const flat = require('./flat');

const STYLES = {
  clean: { abstraction: 0.4, texture: 0, smoothness: 0.7, sharpness: 0.5 },
  editorial_illustration: { micro: 0.6, abstraction: 0.5, texture: 0.35, smoothness: 0.6, sharpness: 0.65 },
  poster: { abstraction: 0.8, texture: 0.1, smoothness: 0.0, sharpness: 0.8, colors: 10 },
  painterly: { abstraction: 0.55, texture: 0.7, smoothness: 0.85, sharpness: 0.35 },
  pixel: { abstraction: 0.5, texture: 0.3, smoothness: 0.2, sharpness: 0.7, pixel: true },
};
const cl = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function rng(seed) { let a = (seed || 1) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function resample(src, W, H) { // box-ish bilinear to W x H, returns Float32 RGB
  const out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * src.w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.w) / W)), y0 = Math.floor((y * src.h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.h) / H));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < Math.min(y1, src.h); yy++) for (let xx = x0; xx < Math.min(x1, src.w); xx++) { const o = (yy * src.w + xx) * 4; r += src.data[o]; g += src.data[o + 1]; b += src.data[o + 2]; n++; }
    const i = (y * W + x) * 3; out[i] = r / n; out[i + 1] = g / n; out[i + 2] = b / n;
  }
  return out;
}
function edgeMap(rgb, W, H) { // Sobel magnitude on luma, 0..1
  const L = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  const E = new Float32Array(W * H); let mx = 1e-6;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, gx = L[i - W + 1] + 2 * L[i + 1] + L[i + W + 1] - L[i - W - 1] - 2 * L[i - 1] - L[i + W - 1];
    const gy = L[i + W - 1] + 2 * L[i + W] + L[i + W + 1] - L[i - W - 1] - 2 * L[i - W] - L[i - W + 1];
    const m = Math.hypot(gx, gy); E[i] = m; if (m > mx) mx = m;
  }
  return { E, mx };
}

const cache = new Map(), renders = new Map(); // key -> fitted regions (reused when only texture/sharpness/etc change)

function noiseSigma(rgb, W, H) { // robust noise estimate: median abs of a Laplacian on luma (Immerkaer-like)
  const L = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  const v = []; for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) { const i = y * W + x; v.push(Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - W] - L[i + W])); }
  v.sort((a, b) => a - b); return (v[Math.floor(v.length / 2)] || 0) / 0.6745 / 2.4;
}
function analyse(src) {
  const W = 96, H = Math.max(8, Math.round((96 * src.h) / src.w)), rgb = resample(src, W, H), { E } = edgeMap(rgb, W, H);
  const W2 = Math.min(src.w, 320), H2 = Math.max(8, Math.round((W2 * src.h) / src.w)), rgb2 = resample(src, W2, H2);
  let s = 0; for (let i = 0; i < E.length; i++) s += E[i]; const density = s / E.length / 255; // ~0.02 smooth .. 0.25 busy
  const noise = Math.round(noiseSigma(rgb2, W2, H2) * 10) / 10;
  return { noise, width: src.w, height: src.h, edgeDensity: Math.round(density * 1000) / 1000, busy: density > 0.12 ? 'busy' : density > 0.05 ? 'medium' : 'simple' };
}

function run(src, o, key) {
  const style = STYLES[o.style || 'clean'] ? o.style || 'clean' : null;
  if (!style) throw new Error('unknown style "' + o.style + '" (known: ' + Object.keys(STYLES).join(', ') + ')');
  const P = STYLES[style], info = analyse(src);
  const detail = cl(o.detail ?? (info.busy === 'busy' ? 0.6 : 0.5)), abstraction = cl(o.abstraction ?? P.abstraction), texture = cl(o.texture ?? P.texture);
  const smoothness = cl(o.smoothness ?? P.smoothness), preserve = o.preserve_edges ?? true, sharpness = cl(o.sharpness ?? (preserve ? Math.max(P.sharpness, 0.5) : P.sharpness));
  const colors = Math.round(o.colors || P.colors || lerp(10, 64, detail)), seed = o.seed ?? 1;
  const ow = o.ow, oh = o.oh;
  const fo = { colors, minArea: 0.0008 * Math.pow(0.04, detail), smooth: Math.round(abstraction * 2), work: Math.min(Math.max(src.w, src.h), o.work || Math.round(lerp(200, 480, detail) * (Math.max(ow, oh) > 700 ? 1.6 : 1))), denoise: Math.round(abstraction * 2) + (info.noise > 4 ? 1 : 0), edge: lerp(34, 14, sharpness), grad: smoothness > 0.25, seed, merge: lerp(0, 24, abstraction) };
  if (o.preview) { fo.work = Math.min(fo.work, 120); fo.denoise = Math.min(fo.denoise, 1); }
  const ck = key && JSON.stringify([key, fo]);
  let fr = ck && cache.get(ck), cached = !!fr;
  if (!fr) { fr = flat.fit(src, fo); if (ck) { cache.set(ck, fr); if (cache.size > 6) cache.delete(cache.keys().next().value); } }
  const rk = ck && ck + '|' + ow + 'x' + oh + '|' + (o.preview ? 1 : 2);
  let base = rk && renders.get(rk); if (!base) { base = flat.render(fr, ow, oh, o.preview ? 1 : 2); if (rk) { renders.set(rk, base); if (renders.size > 3) renders.delete(renders.keys().next().value); } }
  const out = new Uint8ClampedArray(base); // incremental: texture/sharpness/edge passes re-run on the cached base render
  const sr = resample(src, ow, oh);
  // 1) edge restoration: pull original pixels back along strong edges so outlines/features survive simplification
  if (preserve && sharpness > 0) {
    const { E, mx } = edgeMap(sr, ow, oh), M = new Float32Array(ow * oh);
    for (let i = 0; i < ow * oh; i++) M[i] = cl((E[i] / mx - 0.12) / 0.3);
    const D = new Float32Array(M); for (let y = 1; y < oh - 1; y++) for (let x = 1; x < ow - 1; x++) { const i = y * ow + x; D[i] = Math.max(M[i], 0.6 * Math.max(M[i - 1], M[i + 1], M[i - ow], M[i + ow])); }
    const k = sharpness * 0.85;
    for (let i = 0; i < ow * oh; i++) { const m = D[i] * k; for (let c = 0; c < 3; c++) out[i * 4 + c] = out[i * 4 + c] * (1 - m) + sr[i * 3 + c] * m; }
  }
  // 1b) micro-detail: add back a damped copy of the source's fine detail (cobbles, stucco, window frames) without its noise
  const micro = cl(o.micro ?? (P.micro ?? 0));
  if (micro > 0) {
    const bl = new Float32Array(sr), tmp = new Float32Array(sr.length), r = 2;
    for (let pass = 0; pass < 2; pass++) { // 2 box blurs ~ gaussian
      for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) for (let c = 0; c < 3; c++) { let a = 0, n = 0; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < ow) { a += bl[(y * ow + xx) * 3 + c]; n++; } } tmp[(y * ow + x) * 3 + c] = a / n; }
      for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) for (let c = 0; c < 3; c++) { let a = 0, n = 0; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < oh) { a += tmp[(yy * ow + x) * 3 + c]; n++; } } bl[(y * ow + x) * 3 + c] = a / n; }
    }
    const noiseCut = Math.max(0, (info.noise || 0) * 0.3);
    for (let i = 0; i < ow * oh; i++) for (let c = 0; c < 3; c++) { let hp = sr[i * 3 + c] - bl[i * 3 + c]; const m = Math.abs(hp); hp = m < noiseCut ? 0 : hp - Math.sign(hp) * noiseCut; out[i * 4 + c] = cl(out[i * 4 + c] + hp * micro * 1.1, 0, 255); }
  }
  // 2) texture: seeded brush-streak noise (anisotropic) + fine grain, modulating luminance
  if (texture > 0 && !P.pixel) {
    const r = rng(seed * 7919 + 13), N = new Float32Array(ow * oh); for (let i = 0; i < N.length; i++) N[i] = r() - 0.5;
    const L = Math.round(3 + 9 * texture), ang = 0.6, dx = Math.cos(ang), dy = Math.sin(ang), S = new Float32Array(ow * oh);
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) { let s = 0; for (let t = -L; t <= L; t += 2) { const xx = Math.min(ow - 1, Math.max(0, Math.round(x + dx * t))), yy = Math.min(oh - 1, Math.max(0, Math.round(y + dy * t))); s += N[yy * ow + xx]; } S[y * ow + x] = s / (L + 1) * 2.2; }
    const { E: TE, mx: TM } = edgeMap(sr, ow, oh), DW = new Float32Array(ow * oh); // local detail weight: texture fades out on flat areas
    for (let i = 0; i < ow * oh; i++) DW[i] = cl(TE[i] / TM * 5);
    for (let pass = 0; pass < 3; pass++) { const t = new Float32Array(DW); for (let y = 1; y < oh - 1; y++) for (let x = 1; x < ow - 1; x++) { const i = y * ow + x; let m = t[i]; for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) { const xx = Math.min(ow - 1, Math.max(0, x + dx)), yy = Math.min(oh - 1, Math.max(0, y + dy)); m = Math.max(m, t[yy * ow + xx] * 0.9); } DW[i] = (m + t[i]) / 2; } }
    for (let i = 0; i < ow * oh; i++) { const g = 1 + (0.1 + 0.9 * DW[i]) * (texture * 0.16 * S[i] * 2 + texture * 0.05 * N[i] * 2); for (let c = 0; c < 3; c++) out[i * 4 + c] = cl(out[i * 4 + c] * g, 0, 255); }
  }
  // 3) pixel style: block down, snap to a k-means palette with light ordered dither, blow back up
  if (P.pixel) {
    const pw = Math.round(lerp(48, 220, detail)), ph = Math.max(1, Math.round((pw * oh) / ow)), small = resample({ w: ow, h: oh, data: out }, pw, ph);
    const km = flat._kmeans(small, pw * ph, Math.min(colors, 48), rng(seed));
    const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], dith = 6 + 14 * texture, pal = km.cen;
    const px = new Uint8ClampedArray(pw * ph * 3);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const i = (y * pw + x) * 3, t = (B4[(y & 3) * 4 + (x & 3)] / 15 - 0.5) * dith; let best = 0, bd = Infinity;
      for (let c = 0; c < pal.length; c++) { const d = (small[i] + t - pal[c][0]) ** 2 + (small[i + 1] + t - pal[c][1]) ** 2 + (small[i + 2] + t - pal[c][2]) ** 2; if (d < bd) { bd = d; best = c; } }
      px[i] = pal[best][0]; px[i + 1] = pal[best][1]; px[i + 2] = pal[best][2];
    }
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) { const sx = Math.min(pw - 1, Math.floor((x * pw) / ow)), sy = Math.min(ph - 1, Math.floor((y * ph) / oh)), i = (sy * pw + sx) * 3, o2 = (y * ow + x) * 4; out[o2] = px[i]; out[o2 + 1] = px[i + 1]; out[o2 + 2] = px[i + 2]; }
  }
  return { out, info: { ...info, style, detail, abstraction, texture, smoothness, sharpness, colors, regions: fr.count, cached } };
}
module.exports = { run, STYLES };
