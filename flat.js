'use strict';
// "regions" trace mode: rebuild an image from a few dozen smooth, gradient-filled regions instead of
// thousands of tiny translucent shapes. Steps: edge-preserving smooth -> k-means colours -> smooth the label map
// -> drop tiny regions -> fit a linear colour gradient per region -> render with soft (curved) edges.

function rng(seed) { let a = (seed || 1) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function down(src, W, H) {
  const T = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * src.w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.w) / W)), y0 = Math.floor((y * src.h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.h) / H));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const o = (yy * src.w + xx) * 4; r += src.data[o]; g += src.data[o + 1]; b += src.data[o + 2]; n++; }
    const i = (y * W + x) * 3; T[i] = r / n; T[i + 1] = g / n; T[i + 2] = b / n;
  }
  return T;
}

function bilateral(T, W, H, iters, sigma) {
  let A = T, B = new Float32Array(T.length);
  for (let it = 0; it < iters; it++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3; let r = 0, g = 0, b = 0, ws = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = (yy * W + xx) * 3, d = (A[j] - A[i]) ** 2 + (A[j + 1] - A[i + 1]) ** 2 + (A[j + 2] - A[i + 2]) ** 2;
        const w = Math.exp(-d / (2 * sigma * sigma)) * Math.exp(-(dx * dx + dy * dy) / 4);
        r += w * A[j]; g += w * A[j + 1]; b += w * A[j + 2]; ws += w;
      }
      B[i] = r / ws; B[i + 1] = g / ws; B[i + 2] = b / ws;
    }
    const t = A; A = B; B = t === T ? new Float32Array(T.length) : t;
  }
  return A;
}

function kmeans(T, n, k, rand) {
  // k-means++ init
  const cen = []; const first = Math.floor(rand() * n); cen.push([T[first * 3], T[first * 3 + 1], T[first * 3 + 2]]);
  const dist = new Float32Array(n).fill(Infinity);
  while (cen.length < k) {
    const c = cen[cen.length - 1]; let tot = 0;
    for (let i = 0; i < n; i++) { const d = (T[i * 3] - c[0]) ** 2 + (T[i * 3 + 1] - c[1]) ** 2 + (T[i * 3 + 2] - c[2]) ** 2; if (d < dist[i]) dist[i] = d; tot += dist[i]; }
    let r = rand() * tot, pick = 0; for (let i = 0; i < n; i++) { r -= dist[i]; if (r <= 0) { pick = i; break; } }
    cen.push([T[pick * 3], T[pick * 3 + 1], T[pick * 3 + 2]]);
  }
  const lab = new Int32Array(n);
  for (let it = 0; it < 12; it++) {
    const sum = cen.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < cen.length; c++) { const d = (T[i * 3] - cen[c][0]) ** 2 + (T[i * 3 + 1] - cen[c][1]) ** 2 + (T[i * 3 + 2] - cen[c][2]) ** 2; if (d < bd) { bd = d; best = c; } }
      lab[i] = best; const s = sum[best]; s[0] += T[i * 3]; s[1] += T[i * 3 + 1]; s[2] += T[i * 3 + 2]; s[3]++;
    }
    for (let c = 0; c < cen.length; c++) if (sum[c][3]) cen[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
  }
  return { lab, cen };
}

function boxBlur(F, W, H, r) { // separable, in place on a Float32Array W*H
  const tmp = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += F[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[y * W + x] = s / n; s += F[y * W + Math.min(W - 1, x + r + 1)] - F[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { F[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
}

function components(lab, W, H) {
  const comp = new Int32Array(W * H).fill(-1), info = []; const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (comp[s] >= 0) continue;
    const id = info.length, L = lab[s], px = []; comp[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop(); px.push(p); const x = p % W, y = (p / W) | 0;
      if (x > 0 && comp[p - 1] < 0 && lab[p - 1] === L) { comp[p - 1] = id; stack.push(p - 1); }
      if (x < W - 1 && comp[p + 1] < 0 && lab[p + 1] === L) { comp[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && comp[p - W] < 0 && lab[p - W] === L) { comp[p - W] = id; stack.push(p - W); }
      if (y < H - 1 && comp[p + W] < 0 && lab[p + W] === L) { comp[p + W] = id; stack.push(p + W); }
    }
    info.push({ id, label: L, px });
  }
  return { comp, info };
}

// src {w,h,data}; opts {colors=20, minArea=0.0006 (fraction), smooth=2, work=240, w,h (output), seed, grad=true}
function fit(src, opts = {}) {
  const rand = rng(opts.seed || 1), sc = Math.min(1, (opts.work || 240) / Math.max(src.w, src.h));
  const W = Math.max(8, Math.round(src.w * sc)), H = Math.max(8, Math.round(src.h * sc)), N = W * H;
  const raw = down(src, W, H), T = bilateral(raw, W, H, opts.denoise ?? 2, opts.edge ?? 28);
  const { lab } = kmeans(T, N, opts.colors || 20, rand);
  const K = (opts.colors || 20);
  // smooth label boundaries: blur each label's mask, take the argmax (rounds corners, removes speckle)
  let cur = lab;
  for (let pass = 0; pass < (opts.smooth ?? 2); pass++) {
    const best = new Float32Array(N).fill(-1), out = new Int32Array(N);
    for (let c = 0; c < K; c++) {
      const F = new Float32Array(N); let any = false; for (let i = 0; i < N; i++) if (cur[i] === c) { F[i] = 1; any = true; }
      if (!any) continue; boxBlur(F, W, H, 2); boxBlur(F, W, H, 1);
      for (let i = 0; i < N; i++) if (F[i] > best[i]) { best[i] = F[i]; out[i] = c; }
    }
    cur = out;
  }
  // drop tiny regions into the neighbour they touch most
  const minArea = Math.max(4, Math.round((opts.minArea ?? 0.0006) * N));
  for (let round = 0; round < 3; round++) {
    const { comp, info } = components(cur, W, H); let changed = false;
    for (const r of info) {
      if (r.px.length >= minArea) continue;
      const cnt = new Map();
      for (const p of r.px) { const x = p % W, y = (p / W) | 0; for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && comp[q] !== r.id) cnt.set(cur[q], (cnt.get(cur[q]) || 0) + 1); }
      let bl = -1, bc = 0; for (const [l, c] of cnt) if (c > bc) { bc = c; bl = l; }
      if (bl >= 0) { for (const p of r.px) cur[p] = bl; changed = true; }
    }
    if (!changed) break;
  }
  const { comp, info } = components(cur, W, H);
  // fit a gradient per region (least squares of colour against x,y), ridge-regularised
  const regs = info.map((r) => {
    const n = r.px.length; let mx = 0, my = 0; for (const p of r.px) { mx += p % W; my += (p / W) | 0; } mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0; const m = [0, 0, 0], sx = [0, 0, 0], sy = [0, 0, 0];
    for (const p of r.px) { const x = (p % W) - mx, y = ((p / W) | 0) - my; sxx += x * x; syy += y * y; sxy += x * y; for (let c = 0; c < 3; c++) { const v = T[p * 3 + c]; m[c] += v; sx[c] += v * x; sy[c] += v * y; } }
    const lam = 30 + 0.02 * n, a11 = sxx + lam, a22 = syy + lam, det = a11 * a22 - sxy * sxy;
    const g = [0, 1, 2].map((c) => { m[c] /= n; if (opts.grad === false) return [0, 0]; return [(sx[c] * a22 - sy[c] * sxy) / det, (sy[c] * a11 - sx[c] * sxy) / det]; });
    return { id: r.id, n, mx, my, mean: m, g };
  });
  return { W, H, comp, regs, T, count: regs.length };
}

// render at ow x oh. Soft per-region masks are upsampled bilinearly and the strongest wins -> curved edges.
function render(res, ow, oh, ss = 2) {
  const { W, H, comp, regs } = res, RW = ow * ss, RH = oh * ss, NN = RW * RH;
  const best = new Float32Array(NN).fill(-1), win = new Int32Array(NN).fill(0);
  const sxm = W / RW, sym = H / RH;
  for (const r of regs) {
    const F = new Float32Array(W * H); let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let i = 0; i < W * H; i++) if (comp[i] === r.id) { F[i] = 1; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    boxBlur(F, W, H, 1);
    const X0 = Math.max(0, Math.floor((x0 - 3) / sxm)), X1 = Math.min(RW - 1, Math.ceil((x1 + 4) / sxm)), Y0 = Math.max(0, Math.floor((y0 - 3) / sym)), Y1 = Math.min(RH - 1, Math.ceil((y1 + 4) / sym));
    for (let y = Y0; y <= Y1; y++) {
      const fy = (y + 0.5) * sym - 0.5, iy = Math.max(0, Math.min(H - 2, Math.floor(fy))), ty = Math.max(0, Math.min(1, fy - iy));
      for (let x = X0; x <= X1; x++) {
        const fx = (x + 0.5) * sxm - 0.5, ix = Math.max(0, Math.min(W - 2, Math.floor(fx))), tx = Math.max(0, Math.min(1, fx - ix));
        const o = iy * W + ix, v = (F[o] * (1 - tx) + F[o + 1] * tx) * (1 - ty) + (F[o + W] * (1 - tx) + F[o + W + 1] * tx) * ty;
        const k = y * RW + x; if (v > best[k]) { best[k] = v; win[k] = r.id; }
      }
    }
  }
  const out = new Uint8ClampedArray(ow * oh * 4), byId = new Map(regs.map((r) => [r.id, r]));
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    let R = 0, G = 0, B = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const k = (y * ss + sy) * RW + x * ss + sx, r = byId.get(win[k]) || regs[0];
      const wx = ((x * ss + sx + 0.5) * sxm - 0.5) - r.mx, wy = ((y * ss + sy + 0.5) * sym - 0.5) - r.my;
      R += r.mean[0] + r.g[0][0] * wx + r.g[0][1] * wy; G += r.mean[1] + r.g[1][0] * wx + r.g[1][1] * wy; B += r.mean[2] + r.g[2][0] * wx + r.g[2][1] * wy;
    }
    const o = (y * ow + x) * 4, d = ss * ss; out[o] = R / d; out[o + 1] = G / d; out[o + 2] = B / d; out[o + 3] = 255;
  }
  return out;
}

module.exports = { fit, render, _kmeans: kmeans };
