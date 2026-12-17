// Portrait helpers: build tool commands for a painterly 512x512 bust. Colours are hex strings.
const API = 'http://localhost:5198';
const run = (cmds) => fetch(API + '/api/batch', { method: 'POST', body: JSON.stringify({ cmds }) }).then(async (r) => { const j = await r.json(); if (!j.ok) throw new Error(JSON.stringify(j).slice(0, 400)); return j.results; });
let seed = 1;
const sd = () => ++seed;
const mk = (cmds) => ({
  cmds,
  layer(name) { cmds.push({ op: 'layer_add', name }); this.cur = name; return this; },
  poly(points, color, o = {}) { cmds.push({ op: 'polygon', points, color, smooth: true, seed: sd(), layer: this.cur, ...o }); return this; },
  hard(points, color, o = {}) { return this.poly(points, color, { smooth: false, ...o }); },
  blob(cx, cy, rx, ry, color, o = {}) { cmds.push({ op: 'blob', cx, cy, rx, ry, color, seed: sd(), layer: this.cur, ...o }); return this; },
  brush(points, colors, o = {}) { cmds.push({ op: 'brush', points, colors: Array.isArray(colors) ? colors : [colors], seed: sd(), layer: this.cur, ...o }); return this; },
  grad(o) { cmds.push({ op: 'gradient', layer: this.cur, ...o }); return this; },
});
// mirror a point list across x=256 (for symmetric features)
const mir = (pts) => pts.map(([x, y]) => [512 - x, y]);
module.exports = { run, mk, mir };
