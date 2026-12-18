'use strict';
// Texture-synthesis inpainting (Efros-Leung style) + a "does this patch match its surroundings?" checker.
// Pure functions on RGBA arrays; engine.js wires them to layers/masks.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

// Fill the pixels flagged in `fill` by copying single pixels from `srcOK` areas whose neighbourhood best
// matches what is already known around the hole. Returns a new RGBA array.
function synth({ w, h, data, srcOK, known0, fill, hs = 3, R = 24, seed = 1, slack = 0.1 }) {
  const out = new Uint8ClampedArray(data), known = new Uint8Array(known0), rand = rng(seed);
  let todo = [];
  for (let i = 0; i < w * h; i++) if (fill[i]) { todo.push(i); known[i] = 0; }
  const cnt = (i) => {
    const x = i % w, y = (i / w) | 0; let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h && known[Y * w + X]) n++;
    }
    return n;
  };
  const tOff = [], tCol = [];
  const candIdx = new Int32Array((2 * R + 1) ** 2), candD = new Float64Array((2 * R + 1) ** 2);
  while (todo.length) {
    const scored = [];
    for (const i of todo) { const c = cnt(i); if (c > 0) scored.push([c, i]); }
    if (!scored.length) throw new Error('mask has no known pixels around it to learn from');
    scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [, p] of scored) {
      const px = p % w, py = (p / w) | 0;
      tOff.length = 0; tCol.length = 0;
      for (let dy = -hs; dy <= hs; dy++) for (let dx = -hs; dx <= hs; dx++) {
        const X = px + dx, Y = py + dy;
        if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const n = Y * w + X;
        if (known[n]) { tOff.push(dy * w + dx, dx, dy); tCol.push(out[n * 4], out[n * 4 + 1], out[n * 4 + 2]); }
      }
      const tn = tCol.length / 3;
      let nc = 0, best = Infinity;
      const x0 = Math.max(hs, px - R), x1 = Math.min(w - 1 - hs, px + R), y0 = Math.max(hs, py - R), y1 = Math.min(h - 1 - hs, py + R);
      // pass 0 wants most of the template comparable; pass 1 (e.g. next to a source-box edge) takes anything
      for (let pass = 0; pass < 2 && !nc; pass++) {
        const need = pass ? 0 : Math.max(3, tn * 0.5);
        for (let qy = y0; qy <= y1; qy++) for (let qx = x0; qx <= x1; qx++) {
          const q = qy * w + qx;
          if (!srcOK[q]) continue;
          let ssd = 0, used = 0;
          for (let t = 0; t < tn; t++) {
            const n = q + tOff[t * 3];
            if (!srcOK[n]) continue;
            const o = n * 4, dr = out[o] - tCol[t * 3], dg = out[o + 1] - tCol[t * 3 + 1], db = out[o + 2] - tCol[t * 3 + 2];
            ssd += dr * dr + dg * dg + db * db; used++;
          }
          if (used < need) continue;
          const d = used ? ssd / used : 1e6;
          candIdx[nc] = q; candD[nc++] = d; if (d < best) best = d;
        }
      }
      if (!nc) throw new Error('no usable source pixels near the mask (increase "radius")');
      const thr = best * (1 + slack) + 4;
      let pick = -1, seen = 0;
      for (let k = 0; k < nc; k++) if (candD[k] <= thr && rand() * ++seen < 1) pick = candIdx[k];
      for (let c = 0; c < 4; c++) out[p * 4 + c] = out[pick * 4 + c];
      known[p] = 1;
    }
    const left = todo.filter((i) => !known[i]);
    if (left.length === todo.length) throw new Error('inpaint made no progress');
    todo = left;
  }
  return out;
}

// Compare the pixels in `inside` with a ring of untouched pixels around them.
function checkPatch({ w, h, data, inside, srcOK, ringW = 8 }) {
  const N = w * h, W1 = w + 1;
  const integ = new Int32Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += inside[y * w + x]; integ[(y + 1) * W1 + x + 1] = integ[y * W1 + x + 1] + row; } }
  const near = (x, y) => {
    const a = Math.max(0, x - ringW), b = Math.max(0, y - ringW), c = Math.min(w, x + ringW + 1), d = Math.min(h, y + ringW + 1);
    return integ[d * W1 + c] - integ[b * W1 + c] - integ[d * W1 + a] + integ[b * W1 + a] > 0;
  };
  const ring = new Uint8Array(N);
  let nIn = 0, nRing = 0;
  for (let i = 0; i < N; i++) {
    if (inside[i]) nIn++;
    else if (srcOK[i] && near(i % w, (i / w) | 0)) { ring[i] = 1; nRing++; }
  }
  if (!nIn) throw new Error('nothing to check: mask is empty');
  if (nRing < 8) throw new Error('not enough surrounding pixels to compare against');
  const HARD = 60;
  const stats = (set) => {
    let sum = [0, 0, 0], n = 0, ls = 0, ls2 = 0, lc = 0, pairs = 0, dsum = 0, hard = 0, flat = 0, flatN = 0;
    for (let i = 0; i < N; i++) {
      if (!set[i]) continue;
      const o = i * 4, l = lum(data, o);
      sum[0] += data[o]; sum[1] += data[o + 1]; sum[2] += data[o + 2]; n++; ls += l; ls2 += l * l;
      const x = i % w; let allSmall = true, any = false;
      { // local contrast: std of luminance in the 3x3 neighbourhood (any pixels, so mixed regions compare fairly)
        let a = 0, a2 = 0, c = 0; const y = (i / w) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const v = lum(data, (Y * w + X) * 4); a += v; a2 += v * v; c++;
        }
        lc += Math.sqrt(Math.max(0, a2 / c - (a / c) ** 2));
      }
      for (const j of [x < w - 1 ? i + 1 : -1, i + w < N ? i + w : -1, x > 0 ? i - 1 : -1, i >= w ? i - w : -1]) {
        if (j < 0 || !set[j]) continue;
        const d = Math.abs(l - lum(data, j * 4)); any = true;
        if (j > i) { pairs++; dsum += d; if (d > HARD) hard++; }
        if (d > 1.5) allSmall = false;
      }
      if (any) { flatN++; if (allSmall) flat++; }
    }
    const mean = ls / n;
    return { mean: sum.map((v) => v / n), std: lc / n,
      tex: pairs ? dsum / pairs : 0, hard: pairs ? hard / pairs : 0, flat: flatN ? flat / flatN : 0 };
  };
  const I = stats(inside), R = stats(ring);
  // seam: luminance step between the patch border and the pixels touching it
  let sd = 0, sn = 0;
  for (let i = 0; i < N; i++) {
    if (!inside[i]) continue;
    const x = i % w;
    for (const j of [x < w - 1 ? i + 1 : -1, x > 0 ? i - 1 : -1, i + w < N ? i + w : -1, i >= w ? i - w : -1]) {
      if (j >= 0 && ring[j]) { sd += Math.abs(lum(data, i * 4) - lum(data, j * 4)); sn++; }
    }
  }
  const seam = sn ? sd / sn : 0;
  const eps = 0.5;
  const texRatio = (I.tex + eps) / (R.tex + eps), stdRatio = (I.std + eps) / (R.std + eps), seamRatio = (seam + eps) / (R.tex + eps);
  const colorShift = Math.hypot(I.mean[0] - R.mean[0], I.mean[1] - R.mean[1], I.mean[2] - R.mean[2]) / 441;
  const issues = [];
  if (texRatio < 0.55) issues.push('too smooth: fine texture is weaker than the surroundings');
  if (texRatio > 1.8) issues.push('too noisy: more fine texture than the surroundings');
  if (stdRatio < 0.5 || stdRatio > 2) issues.push('contrast differs from the surroundings');
  if (I.flat - R.flat > 0.2) issues.push('flat/smoothed areas that the surroundings do not have');
  if (I.hard > R.hard * 1.6 + 0.02) issues.push('hard edges/lines that the surroundings do not have');
  if (seamRatio > 2.2) issues.push('visible seam where the patch meets its surroundings');
  const rd = (v) => Math.round(v * 1000) / 1000;
  const score = Math.abs(Math.log(texRatio)) + 0.5 * Math.abs(Math.log(stdRatio)) + 2 * Math.max(0, I.flat - R.flat) +
    10 * Math.max(0, I.hard - R.hard) + 0.5 * Math.abs(Math.log(Math.max(seamRatio, 0.3))) + colorShift;
  return { passed: issues.length === 0, score: rd(score), issues, pixels: nIn, ringPixels: nRing,
    metrics: { textureRatio: rd(texRatio), contrastRatio: rd(stdRatio), seamRatio: rd(seamRatio),
      flatInside: rd(I.flat), flatAround: rd(R.flat), hardEdgesInside: rd(I.hard), hardEdgesAround: rd(R.hard), colorShift: rd(colorShift) } };
}

module.exports = { synth, checkPatch };
