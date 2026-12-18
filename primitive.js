'use strict';
// Greedy shape fitting ("primitive pictures"): rebuild a target image from semi-transparent triangles,
// ellipses and brush-stroke rectangles. Each step adds the shape that reduces the error most.
// Works on a small copy of the target for the search; shapes are stored in normalized coordinates,
// so the result can be rendered at any size or written out as SVG.

function rng(seed) {
  let a = (seed || 1) >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// polygon -> spans [y, x0, x1] (inclusive) on a w*h grid
function spans(poly, w, h, out) {
  out.length = 0;
  let ymin = Infinity, ymax = -Infinity;
  for (const p of poly) { ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]); }
  ymin = Math.max(0, Math.floor(ymin)); ymax = Math.min(h - 1, Math.floor(ymax));
  const n = poly.length, xs = [];
  for (let y = ymin; y <= ymax; y++) {
    const sy = y + 0.5; xs.length = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.round(xs[k])), x1 = Math.min(w - 1, Math.round(xs[k + 1]) - 1);
      if (x1 >= x0) out.push(y, x0, x1);
    }
  }
  return out;
}

function shapePoly(s) { // s: {t:'tri'|'ell'|'rect', p:[...]} in working-pixel units
  if (s.t === 'tri') return [[s.p[0], s.p[1]], [s.p[2], s.p[3]], [s.p[4], s.p[5]]];
  const [cx, cy, a, b, rot] = s.p, c = Math.cos(rot), sn = Math.sin(rot);
  const pts = [];
  if (s.t === 'rect') for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push([cx + u * a * c - v * b * sn, cy + u * a * sn + v * b * c]);
  else for (let i = 0; i < 20; i++) { const th = (i / 20) * 2 * Math.PI, u = Math.cos(th) * a, v = Math.sin(th) * b; pts.push([cx + u * c - v * sn, cy + u * sn + v * c]); }
  return pts;
}

// target: {w,h,data RGBA}. opts: {shapes, kinds, alpha, work, seed, candidates, climb, minSize, maxSize, edgeBias}
function fit(target, opts = {}) {
  const rand = rng(opts.seed), kinds = opts.kinds || ['tri', 'ell', 'rect'];
  const work = opts.work || 128, sc = Math.min(1, work / Math.max(target.w, target.h));
  const W = Math.max(8, Math.round(target.w * sc)), H = Math.max(8, Math.round(target.h * sc));
  // box-downscale target to W x H (RGB floats)
  const T = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * target.w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * target.w) / W)), y0 = Math.floor((y * target.h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * target.h) / H));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const o = (yy * target.w + xx) * 4; r += target.data[o]; g += target.data[o + 1]; b += target.data[o + 2]; n++; }
    T[(y * W + x) * 3] = r / n; T[(y * W + x) * 3 + 1] = g / n; T[(y * W + x) * 3 + 2] = b / n;
  }
  const bg = [0, 0, 0]; for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) bg[c] += T[i * 3 + c] / (W * H);
  const C = new Float32Array(W * H * 3); for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) C[i * 3 + c] = bg[c];
  // edge weights: errors near edges count more so faces/eyes get detail
  const wgt = new Float32Array(W * H).fill(1);
  if (opts.edgeBias) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = (y * W + x) * 3, gx = Math.abs(T[i + 3] - T[i - 3]) + Math.abs(T[i + 4] - T[i - 2]) + Math.abs(T[i + 5] - T[i - 1]);
    const gy = Math.abs(T[i + W * 3] - T[i - W * 3]) + Math.abs(T[i + W * 3 + 1] - T[i - W * 3 + 1]) + Math.abs(T[i + W * 3 + 2] - T[i - W * 3 + 2]);
    wgt[y * W + x] = 1 + opts.edgeBias * Math.min(1, (gx + gy) / 150);
  }
  // adaptive placement: sample shape centres in proportion to local edge strength (half the time) and shrink shapes on busy areas
  let cdf = null, emap = null;
  if (opts.adaptive) {
    emap = new Float32Array(W * H); let tot = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 3; const g = Math.abs(T[i + 3] - T[i - 3]) + Math.abs(T[i + 4] - T[i - 2]) + Math.abs(T[i + 5] - T[i - 1]) + Math.abs(T[i + W * 3] - T[i - W * 3]) + Math.abs(T[i + W * 3 + 1] - T[i - W * 3 + 1]) + Math.abs(T[i + W * 3 + 2] - T[i - W * 3 + 2]); emap[y * W + x] = Math.min(1, g / 120); }
    cdf = new Float32Array(W * H); for (let i = 0; i < W * H; i++) { tot += 0.02 + emap[i]; cdf[i] = tot; }
    for (let i = 0; i < W * H; i++) cdf[i] /= tot;
  }
  const pickEdge = () => { const r = rand(); let lo = 0, hi = W * H - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < r) lo = m + 1; else hi = m; } return lo; };
  const alphaFor = typeof opts.alpha === 'number' ? () => opts.alpha : (opts.alpha || (() => 0.55));
  const sp = [];
  // score a polygon: returns {gain, color}. gain>0 means the error shrinks.
  function score(poly, a) {
    if (poly.length === 3) { // reject sliver triangles (the source of spiky artefacts): minimum altitude must exceed minS
      const [p, q, r] = poly, area2 = Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])), longest = Math.max(Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1]), Math.hypot(p[0] - r[0], p[1] - r[1]));
      if (area2 / (longest + 1e-9) < minS * (opts.sliver ?? 0.8)) return null;
    }
    spans(poly, W, H, sp);
    if (!sp.length) return null;
    let n = 0, sr = 0, sg = 0, sb = 0; const ia = 1 / a;
    for (let k = 0; k < sp.length; k += 3) { const y = sp[k]; for (let x = sp[k + 1]; x <= sp[k + 2]; x++) { const i = (y * W + x) * 3, w = wgt[y * W + x];
      sr += w * ((T[i] - C[i]) * ia + C[i]); sg += w * ((T[i + 1] - C[i + 1]) * ia + C[i + 1]); sb += w * ((T[i + 2] - C[i + 2]) * ia + C[i + 2]); n += w; } }
    if (!n) return null;
    const col = [Math.max(0, Math.min(255, sr / n)), Math.max(0, Math.min(255, sg / n)), Math.max(0, Math.min(255, sb / n))];
    let gain = 0;
    for (let k = 0; k < sp.length; k += 3) { const y = sp[k]; for (let x = sp[k + 1]; x <= sp[k + 2]; x++) { const i = (y * W + x) * 3, w = wgt[y * W + x];
      for (let c = 0; c < 3; c++) { const d0 = T[i + c] - C[i + c], d1 = T[i + c] - (C[i + c] * (1 - a) + col[c] * a); gain += w * (d0 * d0 - d1 * d1); } } }
    return { gain, col };
  }
  const apply = (poly, a, col) => { spans(poly, W, H, sp); for (let k = 0; k < sp.length; k += 3) { const y = sp[k]; for (let x = sp[k + 1]; x <= sp[k + 2]; x++) { const i = (y * W + x) * 3; for (let c = 0; c < 3; c++) C[i + c] = C[i + c] * (1 - a) + col[c] * a; } } };
  const N = opts.shapes || 200, K = opts.candidates || 40, M = opts.climb || 50;
  const maxS0 = (opts.maxSize || 0.6) * Math.max(W, H), minS = Math.max(2, (opts.minSize || 0.03) * Math.max(W, H));
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const shapes = [];
  const randomShape = (S) => {
    const t = kinds[Math.floor(rand() * kinds.length)]; let cx = rand() * W, cy = rand() * H;
    if (cdf && rand() < 0.5) { const p = pickEdge(); cx = p % W + rand(); cy = ((p / W) | 0) + rand(); }
    if (emap) { const e = emap[Math.min(H - 1, Math.floor(cy)) * W + Math.min(W - 1, Math.floor(cx))]; S = Math.max(minS, S * (1 - 0.65 * e)); }
    if (t === 'tri') { const p = [cx, cy]; for (let i = 0; i < 2; i++) p.push(cx + (rand() - 0.5) * 2 * S, cy + (rand() - 0.5) * 2 * S); return { t, p: [cx + (rand() - 0.5) * S, cy + (rand() - 0.5) * S, ...p.slice(2), cx, cy].slice(0, 6) }; }
    const a = Math.max(minS, rand() * S), b = t === 'rect' ? Math.max(minS * 0.5, rand() * S * 0.35) : Math.max(minS, rand() * S);
    return { t, p: [cx, cy, a, b, rand() * Math.PI] };
  };
  const mutate = (s, S) => {
    const q = { t: s.t, p: s.p.slice() }, i = Math.floor(rand() * q.p.length), amt = (rand() - 0.5) * 2 * Math.max(2, S * 0.25);
    if (s.t !== 'tri' && i === 4) q.p[i] += (rand() - 0.5) * 0.8; else if (s.t !== 'tri' && i >= 2) q.p[i] = Math.max(1, q.p[i] + amt); else q.p[i] += amt;
    return q;
  };
  for (let step = 0; step < N; step++) {
    const f = N > 1 ? step / (N - 1) : 0, S = Math.max(minS, maxS0 * Math.pow(minS / maxS0, f * 0.85)), a = alphaFor(f);
    let best = null;
    for (let k = 0; k < K; k++) { const s = randomShape(S), r = score(shapePoly(s), a); if (r && (!best || r.gain > best.r.gain)) best = { s, r }; }
    if (!best) continue;
    let fails = 0;
    for (let m = 0; m < M && fails < 15; m++) { const q = mutate(best.s, S), r = score(shapePoly(q), a); if (r && r.gain > best.r.gain) { best = { s: q, r }; fails = 0; } else fails++; }
    if (best.r.gain <= 0) continue;
    apply(shapePoly(best.s), a, best.r.col);
    shapes.push({ t: best.s.t, p: best.s.p.map((v, i) => v / (i % 2 === 0 || best.s.t !== 'tri' && i >= 2 && i < 4 ? W : H)), col: best.r.col.map(Math.round), a, W, H, raw: best.s.p });
  }
  let err = 0; for (let i = 0; i < W * H * 3; i++) { const d = T[i] - C[i]; err += d * d; }
  return { shapes, W, H, rmse: Math.sqrt(err / (W * H * 3)), bg: bg.map(Math.round) };
}

// polygon (in 0..1 units) for a stored shape
function polyOf(sh, w, h) {
  const k = w / sh.W, kh = h / sh.H; // working px -> output px
  const rawPoly = shapePoly({ t: sh.t, p: sh.raw });
  return rawPoly.map(([x, y]) => [x * k, y * kh]);
}

module.exports = { fit, polyOf };
