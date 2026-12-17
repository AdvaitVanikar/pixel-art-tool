'use strict';
// Painterly ops: soft/feathered polygons and blobs, bristle brush strokes, gradients, grain, blur.
// Everything blends source-over onto a layer's RGBA array. Seeded, so repeat runs give the same picture.

function rng(seed) {
  let a = (seed || 1) >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function over(d, o, r, g, b, a) {
  if (a <= 0) return;
  if (a > 1) a = 1;
  const da = d[o + 3] / 255, oa = a + da * (1 - a);
  d[o] = (r * a + d[o] * da * (1 - a)) / oa; d[o + 1] = (g * a + d[o + 1] * da * (1 - a)) / oa;
  d[o + 2] = (b * a + d[o + 2] * da * (1 - a)) / oa; d[o + 3] = oa * 255;
}

// Catmull-Rom through points (closed or open), returns a denser polyline
function smoothPath(pts, closed, seg = 8) {
  const n = pts.length; if (n < 3) return pts.slice();
  const out = [], at = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < seg; k++) {
      const t = k / seg, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  if (!closed) out.push(pts[n - 1].slice());
  return out;
}

function boxBlur(m, w, h, r) { // separable box blur on a Float32Array w*h
  if (r < 1) return m;
  const t = new Float32Array(m.length), k = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += m[y * w + Math.max(0, Math.min(w - 1, x))];
    for (let x = 0; x < w; x++) { t[y * w + x] = s / k; s += m[y * w + Math.min(w - 1, x + r + 1)] - m[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.max(0, Math.min(h - 1, y)) * w + x];
    for (let y = 0; y < h; y++) { m[y * w + x] = s / k; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return m;
}

// coverage mask (0..1) of a polygon, optionally feathered; returns {x0,y0,w,h,m}
function polyMask(W, H, pts, feather) {
  const pad = Math.ceil(feather * 2) + 1;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  x0 = Math.max(0, Math.floor(x0) - pad); y0 = Math.max(0, Math.floor(y0) - pad); x1 = Math.min(W, Math.ceil(x1) + pad); y1 = Math.min(H, Math.ceil(y1) + pad);
  const w = x1 - x0, h = y1 - y0; if (w <= 0 || h <= 0) return null;
  const m = new Float32Array(w * h), SS = 3; // vertical supersampling, exact horizontal coverage
  for (let y = 0; y < h; y++) for (let s = 0; s < SS; s++) {
    const sy = y0 + y + (s + 0.5) / SS, xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = xs[k] - x0, b = xs[k + 1] - x0;
      for (let x = Math.max(0, Math.floor(a)); x < Math.min(w, Math.ceil(b)); x++) m[y * w + x] += (Math.min(b, x + 1) - Math.max(a, x)) / SS;
    }
  }
  if (feather >= 1) { const r = Math.round(feather / 1.7); for (let i = 0; i < 3; i++) boxBlur(m, w, h, Math.max(1, r)); }
  return { x0, y0, w, h, m };
}
function applyMask(layer, W, mk, col, alpha, grain, rand) {
  if (!mk) return;
  const d = layer.data;
  for (let y = 0; y < mk.h; y++) for (let x = 0; x < mk.w; x++) {
    const v = mk.m[y * mk.w + x]; if (v <= 0.002) continue;
    let a = v * alpha; if (grain) a *= 1 - grain * rand();
    over(d, ((mk.y0 + y) * W + mk.x0 + x) * 4, col[0], col[1], col[2], a);
  }
}

function polygon(S, layer, a, color) {
  let pts = a.points; if (a.smooth) pts = smoothPath(pts, true, a.segments || 8);
  applyMask(layer, S.w, polyMask(S.w, S.h, pts, a.feather || 0), color, a.alpha ?? 1, a.grain || 0, rng(a.seed));
}
function blob(S, layer, a, color) { // feathered (rotated) ellipse
  const rot = ((a.rot || 0) * Math.PI) / 180, c = Math.cos(rot), s = Math.sin(rot), f = Math.max(0.001, Math.min(1, a.feather ?? 0.5));
  const R = Math.max(a.rx, a.ry) + 1, x0 = Math.max(0, Math.floor(a.cx - R)), x1 = Math.min(S.w, Math.ceil(a.cx + R)), y0 = Math.max(0, Math.floor(a.cy - R)), y1 = Math.min(S.h, Math.ceil(a.cy + R));
  const rand = rng(a.seed), d = layer.data, grain = a.grain || 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const dx = x + 0.5 - a.cx, dy = y + 0.5 - a.cy, u = (dx * c + dy * s) / a.rx, v = (-dx * s + dy * c) / a.ry, r = Math.hypot(u, v);
    if (r >= 1) continue;
    let t = Math.min(1, (1 - r) / f); t = t * t * (3 - 2 * t);
    let al = t * (a.alpha ?? 1); if (grain) al *= 1 - grain * rand();
    over(d, (y * S.w + x) * 4, color[0], color[1], color[2], al);
  }
}

function resample(path, step = 1) {
  const out = [path[0].slice()]; let carry = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let p = step - carry;
    while (p <= L) { out.push([a[0] + ((b[0] - a[0]) * p) / L, a[1] + ((b[1] - a[1]) * p) / L]); p += step; }
    carry = L - (p - step);
  }
  return out;
}
const jitterCol = (c, amt, r) => { const k = (r() - 0.5) * 2 * amt; return [c[0] + k, c[1] + k, c[2] + k]; };

// bristle brush: n thin streaks across the stroke width, each with its own colour jitter, opacity and length
function brush(S, layer, a, colors) {
  const rand = rng(a.seed), d = layer.data, W = S.w, H = S.h;
  let path = a.points; if (a.smooth !== false && path.length > 2) path = smoothPath(path, false, 8);
  const pts = resample(path, 1), n = pts.length; if (n < 2) return;
  const size = a.size || 10, nb = Math.max(1, a.bristles ?? Math.round(size * 1.2)), op = a.opacity ?? 0.8, taper = a.taper ?? 0.5, jit = a.jitter ?? 14, soft = a.soft ?? 0;
  const nx = [], ny = [];
  for (let i = 0; i < n; i++) { const p = pts[Math.max(0, i - 2)], q = pts[Math.min(n - 1, i + 2)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; nx.push(-(q[1] - p[1]) / L); ny.push((q[0] - p[0]) / L); }
  const wave = [rand() * 6, rand() * 6];
  for (let b = 0; b < nb; b++) {
    const f = nb === 1 ? 0 : (b / (nb - 1)) * 2 - 1, i0 = Math.floor(rand() * 0.12 * n), i1 = n - Math.floor(rand() * 0.15 * n);
    const base = colors[Math.floor(rand() * colors.length)], dk = jitterCol(base, jit, rand), al = op * (0.45 + 0.55 * rand()), thick = rand() < 0.3 ? 2 : 1;
    for (let i = i0; i < i1; i++) {
      const t = i / (n - 1), prof = taper > 0 ? Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0.02, t))), taper) : 1;
      const off = f * (size / 2) * prof + Math.sin(i * 0.05 + wave[0] + b) * 0.4;
      const x = Math.round(pts[i][0] + nx[i] * off), y = Math.round(pts[i][1] + ny[i] * off);
      const edge = soft ? Math.max(0, 1 - Math.abs(f) * soft) : 1, aa = al * edge * (0.75 + 0.25 * Math.sin(i * 0.11 + b));
      for (let k = 0; k < thick; k++) { const xx = x + (nx[i] > 0.5 || nx[i] < -0.5 ? k : 0), yy = y + (nx[i] > 0.5 || nx[i] < -0.5 ? 0 : k); if (xx >= 0 && yy >= 0 && xx < W && yy < H) over(d, (yy * W + xx) * 4, dk[0], dk[1], dk[2], aa); }
    }
  }
}

function gradient(S, layer, a, stops) {
  const d = layer.data, W = S.w, H = S.h, rect = a.rect || { x: 0, y: 0, w: W, h: H };
  const at = (t) => { t = Math.max(0, Math.min(1, t)); for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], u = (t - t0) / (t1 - t0 || 1); return c0.map((v, k) => v + (c1[k] - v) * u); } return stops[stops.length - 1][1]; };
  const dx = (a.x1 ?? 0) - (a.x0 ?? 0), dy = (a.y1 ?? 1) - (a.y0 ?? 0), L2 = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, rect.y); y < Math.min(H, rect.y + rect.h); y++) for (let x = Math.max(0, rect.x); x < Math.min(W, rect.x + rect.w); x++) {
    const t = a.type === 'radial' ? Math.hypot((x - a.cx) / (a.rx || a.r), (y - a.cy) / (a.ry || a.r)) : ((x - a.x0) * dx + (y - a.y0) * dy) / L2;
    const c = at(t); over(d, (y * W + x) * 4, c[0], c[1], c[2], (a.alpha ?? 1) * (c[3] === undefined ? 1 : c[3] / 255));
  }
}
function grain(S, layer, a) {
  const rand = rng(a.seed), d = layer.data, amt = a.amount ?? 8, rect = a.rect || { x: 0, y: 0, w: S.w, h: S.h };
  for (let y = Math.max(0, rect.y); y < Math.min(S.h, rect.y + rect.h); y++) for (let x = Math.max(0, rect.x); x < Math.min(S.w, rect.x + rect.w); x++) {
    const o = (y * S.w + x) * 4; if (!d[o + 3]) continue; const k = (rand() - 0.5) * 2 * amt; d[o] += k; d[o + 1] += k; d[o + 2] += k;
  }
}
function blur(S, layer, a) { // gaussian-ish (3 box passes) on RGBA, premultiplied
  const r = Math.max(1, Math.round(a.radius || 1)), W = S.w, H = S.h, rect = a.rect || { x: 0, y: 0, w: W, h: H };
  const x0 = Math.max(0, rect.x), y0 = Math.max(0, rect.y), w = Math.min(W, rect.x + rect.w) - x0, h = Math.min(H, rect.y + rect.h) - y0;
  if (w < 1 || h < 1) return;
  const ch = [0, 1, 2, 3].map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y0 + y) * W + x0 + x) * 4, al = layer.data[o + 3] / 255;
    ch[0][y * w + x] = layer.data[o] * al; ch[1][y * w + x] = layer.data[o + 1] * al; ch[2][y * w + x] = layer.data[o + 2] * al; ch[3][y * w + x] = al; }
  for (const c of ch) for (let i = 0; i < 3; i++) boxBlur(c, w, h, r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = ((y0 + y) * W + x0 + x) * 4, al = ch[3][y * w + x];
    if (al > 0.001) { layer.data[o] = ch[0][y * w + x] / al; layer.data[o + 1] = ch[1][y * w + x] / al; layer.data[o + 2] = ch[2][y * w + x] / al; } layer.data[o + 3] = al * 255; }
}

module.exports = { polygon, blob, brush, gradient, grain, blur, smoothPath };
