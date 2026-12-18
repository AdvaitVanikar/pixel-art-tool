'use strict';
// Painterly rendering driven only by the tool's brush / blob / gradient / grain ops.
// The script samples colours and edge directions from a reference PNG and sends the strokes as one batch.
// usage: node painterly.js <ref.png> <out.png> [width=1280] [port=5198]
const fs = require('fs'), path = require('path'), png = require('../../png');
const [ref, out, W0, port] = [process.argv[2], process.argv[3], +process.argv[4] || 1280, +process.argv[5] || 5198];
const img = png.decode(fs.readFileSync(ref)), W = W0, H = Math.round(img.h * W / img.w), k = img.w / W;
const at = (x, y) => { const xx = Math.min(img.w - 1, Math.max(0, Math.round(x * k))), yy = Math.min(img.h - 1, Math.max(0, Math.round(y * k))), o = (yy * img.w + xx) * 4; return [img.data[o], img.data[o + 1], img.data[o + 2]]; };
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const cmds = [{ op: 'new', w: W, h: H }];
// 1) underpainting: large soft blobs (average colour per block) + a gentle warm-to-cool gradient wash
const B = 36;
for (let y = 0; y < H + B; y += B) for (let x = 0; x < W + B; x += B) {
  let r = 0, g = 0, b = 0, n = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const c = at(x + (i - 1.5) * B / 4, y + (j - 1.5) * B / 4); r += c[0]; g += c[1]; b += c[2]; n++; }
  cmds.push({ op: 'blob', cx: x, cy: y, rx: B * 0.85, ry: B * 0.85, color: hex([r / n, g / n, b / n]), feather: 0.5, seed: 1 });
}
cmds.push({ op: 'gradient', type: 'linear', x0: 0, y0: 0, x1: 0, y1: H, stops: [[0, '#ffe6b0'], [1, '#6a5a70']], alpha: 0.10 });
// 2) three brush passes, big -> small; strokes run along edges (perpendicular to the luminance gradient)
for (const [size, step, len, minErr] of [[26, 22, 70, 0], [13, 11, 34, 14], [6, 5, 16, 26], [3, 3, 8, 34]]) {
  for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
    const cx = x + (rnd() - 0.5) * step, cy = y + (rnd() - 0.5) * step, c = at(cx, cy);
    if (minErr) { const a = at(cx - 2, cy), b = at(cx + 2, cy), d = at(cx, cy - 2), e = at(cx, cy + 2); const g = Math.abs(lum(a) - lum(b)) + Math.abs(lum(d) - lum(e)); if (g < minErr) continue; }
    const gx = lum(at(cx + 3, cy)) - lum(at(cx - 3, cy)), gy = lum(at(cx, cy + 3)) - lum(at(cx, cy - 3)), m = Math.hypot(gx, gy);
    let dx, dy; if (m < 4) { const t = 0.35 + (rnd() - 0.5) * 0.4; dx = Math.cos(t); dy = Math.sin(t); } else { dx = -gy / m; dy = gx / m; }
    const L = len * (0.6 + rnd() * 0.6) / 2, p0 = [cx - dx * L, cy - dy * L], p1 = [cx + dx * L, cy + dy * L], mid = [cx + dy * L * 0.15, cy - dx * L * 0.15];
    const sh = (1 + (rnd() - 0.5) * 0.08);
    cmds.push({ op: 'brush', points: [p0, mid, p1], color: hex(c.map((v) => v * sh)), size, opacity: 0.85, bristles: Math.max(4, Math.round(size / 2.2)), jitter: size > 8 ? 6 : 2, taper: 0.5, seed: Math.floor(rnd() * 1e6) });
  }
}
cmds.push({ op: 'grain', amount: 5, seed: 3 }, { op: 'export', path: path.resolve(out) });
const t = Date.now();
fetch(`http://localhost:${port}/api/batch`, { method: 'POST', body: JSON.stringify({ cmds }) }).then((r) => r.json()).then((j) => console.log(JSON.stringify({ ok: j.ok, error: j.error, ops: cmds.length, ms: Date.now() - t })));
