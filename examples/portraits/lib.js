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

// Value planes on a frontal face (light from the upper left): big hard-ish shapes that give the
// angular modelling the references have. pal = {dark, shadow, mid, hi}
function planes(G, pal) {
  G.poly([[296, 126], [340, 162], [352, 232], [344, 300], [322, 356], [288, 398], [292, 332], [284, 298], [292, 262], [302, 236], [306, 200]], pal.shadow, { alpha: 0.55, feather: 8 });
  G.poly([[176, 212], [250, 224], [262, 216], [338, 212], [340, 238], [262, 244], [176, 240]], pal.dark, { alpha: 0.38, feather: 5 });          // brow-ridge shadow band
  G.poly([[176, 248], [212, 250], [238, 278], [214, 294], [186, 278]], pal.hi, { alpha: 0.5, feather: 7 });                                   // lit cheekbone
  G.poly([[308, 250], [334, 250], [338, 272], [316, 284]], pal.mid, { alpha: 0.3, feather: 6 });
  G.blob(190, 304, 22, 26, pal.dark, { alpha: 0.3, feather: 0.9 }); G.blob(320, 304, 22, 26, pal.dark, { alpha: 0.45, feather: 0.9 }); // hollow cheeks
  G.poly([[238, 306], [276, 306], [272, 326], [242, 326]], pal.dark, { alpha: 0.5, feather: 5 });                                           // under-nose shadow
  G.poly([[236, 346], [276, 346], [270, 366], [242, 366]], pal.dark, { alpha: 0.35, feather: 6 });                                          // under-lip shadow
  G.blob(228, 160, 40, 26, pal.hi, { alpha: 0.6, feather: 0.9 });                                                                           // forehead highlight
  G.blob(250, 262, 7, 26, pal.hi, { alpha: 0.55, feather: 0.8 });                                                                           // nose ridge
  G.blob(216, 322, 26, 16, pal.mid, { alpha: 0.35, feather: 0.9 });
}
module.exports.planes = planes;
