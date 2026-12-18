'use strict';
// Pixel-art tool server: HTTP/JSON API + single-page viewer. Zero dependencies. Binds to localhost only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const E = require('./engine');
const png = require('./png');

const PORT = Number(process.env.PORT || process.argv[2] || 5173);
const HOST = process.env.HOST || '127.0.0.1';
const S = E.createState();
const PAGE = path.join(__dirname, 'public', 'index.html');

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const fail = (res, e, code = 400) => send(res, code, { ok: false, error: e.message, ...(e.index !== undefined ? { index: e.index } : {}) });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > 100e6) { reject(new Error('body too large')); req.destroy(); } else parts.push(d); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

// side-by-side reference | canvas image for visual review
function comparePng(q) {
  const s = E.checkScale(q.scale ? Number(q.scale) : Math.max(1, Math.min(16, Math.floor(512 / Math.max(S.w, S.h)))));
  if (!S.ref) throw new Error('no reference loaded');
  const W = S.w, H = S.h, gap = 4;
  // reference is fitted (contain, nearest) into a W x H cell
  const k = Math.min(W / S.ref.w, H / S.ref.h);
  const fw = Math.max(1, Math.round(S.ref.w * k)), fh = Math.max(1, Math.round(S.ref.h * k));
  const fitted = E.resample(S.ref, fw, fh, 'nearest');
  const cell = new Uint8ClampedArray(W * H * 4);
  const ox = Math.floor((W - fw) / 2), oy = Math.floor((H - fh) / 2);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const si = (y * fw + x) * 4, di = ((y + oy) * W + x + ox) * 4;
    for (let c = 0; c < 4; c++) cell[di + c] = fitted.data[si + c];
  }
  const a = E.checkerUnder(E.scaleNearest(cell, W, H, s));
  const b = E.checkerUnder(E.scaleNearest(E.composite(S), W, H, s));
  const out = new Uint8ClampedArray((a.w * 2 + gap) * a.h * 4);
  const OW = a.w * 2 + gap;
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < OW; x++) {
      const di = (y * OW + x) * 4;
      let src = null, sx = 0;
      if (x < a.w) { src = a.data; sx = x; } else if (x >= a.w + gap) { src = b.data; sx = x - a.w - gap; }
      if (src) { const si = (y * a.w + sx) * 4; out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = 255; }
      else { out[di] = out[di + 1] = out[di + 2] = 40; out[di + 3] = 255; }
    }
  }
  return png.encode(OW, a.h, out);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const q = Object.fromEntries(url.searchParams);
  const p = url.pathname;
  try {
    if (req.method === 'GET') {
      if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(PAGE), 'text/html; charset=utf-8');
      if (p === '/api/state') return send(res, 200, { ok: true, ...E.stateInfo(S) });
      if (p === '/api/help') return send(res, 200, { ok: true, ops: Object.fromEntries(Object.entries(E.ops).map(([k, v]) => [k, v.doc])) });
      if (p === '/api/raw') { // composited RGBA for the viewer
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-W': S.w, 'X-H': S.h, 'Cache-Control': 'no-store' });
        return res.end(Buffer.from(E.composite(S, { cached: true }).buffer));
      }
      if (p === '/api/render.png') {
        return send(res, 200, E.renderPng(S, { scale: q.scale ? Number(q.scale) : 1, bg: q.bg, layer: q.layer === undefined ? undefined : (/^\d+$/.test(q.layer) ? Number(q.layer) : q.layer) }), 'image/png');
      }
      if (p === '/api/crop.png') { // ?x&y&w&h&scale&grid=1&layer=&vs=Layer
        const num = (k) => (q[k] === undefined ? undefined : Number(q[k]));
        const lay = (v) => (v === undefined ? undefined : /^\d+$/.test(v) ? Number(v) : v);
        return send(res, 200, E.renderPng(S, { x: num('x'), y: num('y'), w: num('w'), h: num('h'), scale: num('scale') || 8, grid: q.grid !== '0', checker: true, layer: lay(q.layer), vs: lay(q.vs) }), 'image/png');
      }
      if (p === '/api/reference.png') {
        if (!S.ref) return send(res, 404, { ok: false, error: 'no reference loaded' });
        return send(res, 200, png.encode(S.ref.w, S.ref.h, S.ref.data), 'image/png');
      }
      if (p === '/api/compare.png') return send(res, 200, comparePng(q), 'image/png');
      return send(res, 404, { ok: false, error: 'not found' });
    }
    if (req.method === 'POST' && (p === '/api/cmd' || p === '/api/batch')) {
      const body = JSON.parse((await readBody(req)) || '{}');
      const cmds = p === '/api/batch' ? body.cmds : [body];
      if (!Array.isArray(cmds)) throw new Error('batch body must be {"cmds":[...]}');
      const results = E.execute(S, cmds);
      return send(res, 200, p === '/api/cmd' ? { ok: true, rev: S.rev, ...results[0] } : { ok: true, rev: S.rev, results });
    }
    return send(res, 404, { ok: false, error: 'not found' });
  } catch (e) { return fail(res, e, e instanceof SyntaxError ? 400 : 400); }
}

if (require.main === module) {
  http.createServer(handle).listen(PORT, HOST, () => console.log(`pixel-art tool: http://${HOST}:${PORT}/`));
}
module.exports = { handle, S };
