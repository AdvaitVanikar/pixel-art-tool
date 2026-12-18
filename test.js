'use strict';
// Smoke tests: node test.js  (spawns the server on a random port and exercises the API)
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { handle } = require('./server');
const png = require('./png');

const srv = http.createServer(handle);
const call = (method, p, body) => new Promise((resolve, reject) => {
  const r = http.request({ port: srv.address().port, host: '127.0.0.1', path: p, method }, (res) => {
    const parts = []; res.on('data', (d) => parts.push(d));
    res.on('end', () => { const b = Buffer.concat(parts); resolve({ status: res.statusCode, type: res.headers['content-type'], body: b }); });
  });
  r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
});
const cmd = async (c) => JSON.parse((await call('POST', '/api/cmd', c)).body);
const px = async (x, y) => (await cmd({ op: 'get_pixel', x, y })).color;

srv.listen(0, '127.0.0.1', async () => {
  try {
    assert((await cmd({ op: 'new', w: 16, h: 12 })).ok);
    await cmd({ op: 'palette_set', colors: { red: '#ff0000', blue: '#0000ff', bg: '#202020' } });
    await cmd({ op: 'rect', x: 0, y: 0, w: 16, h: 12, color: 'bg' });
    await cmd({ op: 'pixel', x: 1, y: 1, color: 'red' });
    assert.strictEqual(await px(1, 1), '#ff0000');
    await cmd({ op: 'line', x0: 0, y0: 5, x1: 15, y1: 5, color: 'blue' });
    assert.strictEqual(await px(8, 5), '#0000ff');
    await cmd({ op: 'circle', cx: 8, cy: 6, r: 4, color: 'red', fill: true });
    assert.strictEqual(await px(8, 6), '#ff0000');
    await cmd({ op: 'fill', x: 0, y: 0, color: '#00ff00' });
    assert.strictEqual(await px(0, 0), '#00ff00');
    assert.strictEqual(await px(15, 0), '#00ff00'); // contiguous across the top
    await cmd({ op: 'rows', x: 0, y: 8, rows: ['aab', '.ba'], legend: { a: 'red', b: '#fff' } });
    assert.strictEqual(await px(2, 8), '#ffffff');
    // undo / redo
    await cmd({ op: 'undo' });
    assert.notStrictEqual(await px(2, 8), '#ffffff');
    await cmd({ op: 'redo' });
    assert.strictEqual(await px(2, 8), '#ffffff');
    // layers + atomic batch rollback
    await cmd({ op: 'layer_add', name: 'top' });
    const bad = JSON.parse((await call('POST', '/api/batch', { cmds: [{ op: 'pixel', x: 3, y: 3, color: 'red' }, { op: 'pixel', x: 3, y: 3, color: 'nope' }] })).body);
    assert(!bad.ok && bad.index === 1);
    assert.notStrictEqual(await px(3, 3), '#ff0000');
    // export + import roundtrip
    const f = path.join(os.tmpdir(), 'pxl-test.png');
    const ex = await cmd({ op: 'export', path: f, scale: 2 });
    assert(ex.ok);
    const dec = png.decode(fs.readFileSync(f));
    assert.strictEqual(dec.w, 32); assert.strictEqual(dec.h, 24);
    assert((await cmd({ op: 'import_png', path: f, target: 'reference' })).ok);
    const imp = await cmd({ op: 'import_png', source: 'reference', target: 'canvas', w: 16, h: 12, mode: 'nearest' });
    assert.strictEqual(imp.w, 16);
    assert.strictEqual(await px(0, 5), '#0000ff');
    // palette-quantized downscale of the reference
    await cmd({ op: 'palette_extract', max: 4 });
    const q = await cmd({ op: 'import_png', source: 'reference', target: 'canvas', w: 8, quantize: true });
    assert(q.ok && q.h === 6);
    // views
    assert.strictEqual((await call('GET', '/api/render.png?scale=4')).type, 'image/png');
    assert.strictEqual((await call('GET', '/api/compare.png')).status, 200);
    assert.strictEqual((await call('GET', '/')).status, 200);
    const rows = await cmd({ op: 'get_rows' });
    assert(rows.rows.length === 6);
    // inpaint + check + crop
    await cmd({ op: 'new', w: 40, h: 40 });
    const noise = []; let sd = 7; const r = () => (sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) { const v = 120 + Math.floor(r() * 80); noise.push([x, y, [v, v, v]]); }
    await cmd({ op: 'pixels', list: noise });
    await cmd({ op: 'layer_add', name: 'mask' });
    await cmd({ op: 'rect', x: 15, y: 15, w: 10, h: 10, color: '#f0f', layer: 'mask' });
    await cmd({ op: 'layer_add', name: 'patch' });
    const ip = await cmd({ op: 'inpaint', mask: { layer: 'mask' }, layer: 'patch', tries: 4 });
    assert(ip.ok && ip.filled === 100 && ip.tries.length >= 1);
    assert.strictEqual((await cmd({ op: 'get_pixel', x: 20, y: 20, layer: 'patch' })).rgba[3], 255);
    // a flat patch must be flagged as different from noisy surroundings
    await cmd({ op: 'rect', x: 15, y: 15, w: 10, h: 10, color: '#808080', layer: 'patch' });
    const flat = await cmd({ op: 'check_patch', mask: { rect: { x: 15, y: 15, w: 10, h: 10 } } });
    assert(flat.passed === false && flat.issues.some((i) => /smooth|flat/.test(i)));
    const crop = await call('GET', '/api/crop.png?x=10&y=10&w=20&h=20&scale=8&vs=patch');
    assert.strictEqual(crop.type, 'image/png');
    // shape fitting
    await cmd({ op: 'new', w: 32, h: 32 }); await cmd({ op: 'rect', x: 0, y: 0, w: 16, h: 32, color: '#f00' });
    const tf = path.join(os.tmpdir(), 'pxl-trace.png'); await cmd({ op: 'export', path: tf });
    const tr = await cmd({ op: 'trace', source: tf, shapes: 40, w: 32, h: 32, seed: 1, png: path.join(os.tmpdir(), 'pxl-trace-out.png') });
    assert(tr.ok && tr.shapes > 0 && tr.rmse < 60 && fs.existsSync(tr.png));
    await cmd({ op: 'layer_add', name: 'bp' });
    const br = await cmd({ op: 'bridge', mask: { rect: { x: 12, y: 12, w: 8, h: 8 } }, layer: 'bp' });
    assert(br.ok && br.tries.length >= 1);
    // stylize: deterministic per seed, masked edit leaves outside untouched
    const mk = async () => { await cmd({ op: 'new', w: 64, h: 64 }); await cmd({ op: 'rect', x: 0, y: 0, w: 32, h: 64, color: '#c02030' }); await cmd({ op: 'rect', x: 32, y: 0, w: 32, h: 64, color: '#3050a0' }); };
    await mk();
    const s1 = await cmd({ op: 'stylize', source: 'canvas', style: 'clean', detail: 0.4, seed: 5 });
    const px1 = await px(10, 10);
    await mk();
    const s2 = await cmd({ op: 'stylize', source: 'canvas', style: 'clean', detail: 0.4, seed: 5 });
    assert.strictEqual(await px(10, 10), px1, 'same seed gives same pixels');
    assert(s1.ok && s1.regions === s2.regions, 'stylize deterministic');
    await cmd({ op: 'new', w: 64, h: 64 });
    await cmd({ op: 'rect', x: 0, y: 0, w: 64, h: 64, color: '#c02030' });
    const before = await px(60, 60);
    assert((await cmd({ op: 'stylize', style: 'poster', mask: { rect: { x: 0, y: 0, w: 20, h: 20 } } })).ok);
    assert.strictEqual(await px(60, 60), before, 'outside the mask is untouched');
    console.log('all tests passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  srv.close();
});
