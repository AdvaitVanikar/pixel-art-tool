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
    console.log('all tests passed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  srv.close();
});
