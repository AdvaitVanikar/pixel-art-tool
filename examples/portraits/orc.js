const { run, mk, mir, planes } = require('./lib');
const OUT = './out';
const cmds = []; const G = mk(cmds);
cmds.push({ op: 'new', w: 512, h: 512 });
cmds.push({ op: 'layer_rename', name: 'bg' }); G.cur = 'bg';
// ---- background: ember-lit dark cave ----
G.grad({ type: 'radial', cx: 330, cy: 260, rx: 380, ry: 340, stops: [[0, '#5a3a2a'], [0.45, '#2b1d1a'], [1, '#0b0807']] });
for (let i = 0; i < 40; i++) { const x = 20 + ((i * 97) % 480), y = 30 + ((i * 53) % 440); G.brush([[x, y], [x + 40 + (i % 5) * 10, y + 70 + (i % 7) * 25]], ['#7a4a30', '#2a1c18', '#4a3022', '#a06038'], { size: 26, opacity: 0.25, taper: 0.3 }); }
for (let i = 0; i < 26; i++) G.blob(40 + (i * 163) % 440, 60 + (i * 89) % 380, 2.2, 2.2, '#ffb060', { alpha: 0.6, feather: 0.6 }); // sparks
// ---- body: bare green shoulders, leather harness, spiked pauldron, bone necklace ----
G.layer('body');
G.poly([[0, 512], [0, 470], [40, 438], [120, 418], [196, 396], [316, 396], [392, 418], [472, 438], [512, 470], [512, 512]], '#4e6a36', { smooth: false });
G.blob(190, 450, 80, 70, '#86a656', { alpha: 0.7, feather: 0.9 }); G.blob(380, 450, 90, 70, '#1f301c', { alpha: 0.6, feather: 0.9 });
G.brush([[120, 440], [196, 404]], ['#9ab868', '#6f8c4a'], { size: 22, opacity: 0.4 }); G.brush([[392, 440], [316, 404]], ['#1f301c', '#2e4426'], { size: 24, opacity: 0.5 });
G.poly([[170, 512], [200, 420], [226, 410], [200, 512]], '#3a2418', { smooth: false });
G.poly([[342, 512], [312, 420], [288, 410], [316, 512]], '#2a1a12', { smooth: false });
G.brush([[178, 512], [208, 424]], ['#6a4630', '#3a2418'], { size: 9, opacity: 0.7, taper: 0 });
G.poly([[386, 420], [440, 398], [500, 420], [512, 470], [512, 512], [420, 512], [384, 470]], '#3b3b40');            // pauldron
G.brush([[392, 424], [450, 406], [506, 430]], ['#8a8a92', '#5a5a62', '#c0c0c8'], { size: 14, bristles: 10, opacity: 0.7, taper: 0.2 });
G.brush([[396, 470], [450, 450], [508, 474]], ['#2a2a2e', '#4a4a50'], { size: 16, bristles: 10, opacity: 0.7 });
for (const [x, y] of [[420, 398], [456, 390], [490, 402]]) G.hard([[x - 10, y + 14], [x, y - 22], [x + 10, y + 14]], '#a8a8b0');
for (const [x, y] of [[420, 398], [456, 390], [490, 402]]) G.hard([[x, y - 22], [x + 10, y + 14], [x + 2, y + 14]], '#5a5a62', { alpha: 0.7 });
// bone necklace (fangs on a cord)
for (let i = 0; i < 9; i++) { const t = i / 8, x = 196 + t * 120, y = 408 + Math.sin(t * Math.PI) * 62; G.hard([[x - 6, y - 4], [x + 6, y - 4], [x + 1, y + 24 - Math.abs(t - 0.5) * 14]], '#e8dcc0'); G.hard([[x + 1, y - 4], [x + 6, y - 4], [x + 1, y + 24 - Math.abs(t - 0.5) * 14]], '#a89c80', { alpha: 0.8 }); }
G.brush([[196, 408], [256, 470], [316, 408]], ['#2a1a12'], { size: 4, bristles: 3, opacity: 0.95, taper: 0 });
// ---- neck ----
G.layer('neck');
G.poly([[206, 340], [306, 340], [312, 410], [256, 450], [200, 410]], '#587a3c', { smooth: false });
G.blob(222, 390, 36, 50, '#7d9c50', { alpha: 0.7, feather: 0.8 });
G.blob(300, 380, 30, 60, '#1f301c', { alpha: 0.55, feather: 0.8 });
G.blob(256, 368, 70, 28, '#20100f', { alpha: 0.6, feather: 0.9 }); // under-chin shadow
// long dark hair falling at the sides
G.layer('hair');
for (const sx of [0, 1]) for (let i = 0; i < 9; i++) { const f = (p) => (sx ? [512 - p[0], p[1]] : p); const o = i * 5;
  G.brush([[176 - o * 0.4, 150 + i * 6], [152 - o * 0.5, 210 + i * 4], [144 - o * 0.3, 280 + i * 5], [152 - o * 0.2, 350 + i * 4]].map(f), ['#1a110f', '#2b201c', '#3a2c26', '#4a3a30'], { size: 22, bristles: 14, opacity: 0.85, taper: 0.2, jitter: 14 }); }
G.cur = 'face';
// ---- ears ----
G.layer('face');
for (const sx of [0, 1]) { const f = (p) => (sx ? [512 - p[0], p[1]] : p); const pts = [[170, 212], [152, 222], [146, 248], [156, 282], [172, 296], [182, 268], [184, 232]].map(f);
  G.poly(pts, sx ? '#587a3c' : '#7d9c50'); G.poly([[162, 232], [158, 252], [166, 276], [174, 262]].map(f), sx ? '#2e4426' : '#4a6a34', { alpha: 0.8 }); }
// ---- head base ----
const head = [[256, 104], [306, 112], [346, 148], [360, 210], [356, 268], [346, 330], [322, 380], [286, 410], [256, 416], [226, 410], [190, 380], [166, 330], [156, 268], [152, 210], [166, 148], [206, 112]];
G.poly(head, '#6f8c4a');
// light from upper left: lit forehead/cheek planes, shadow on right, bounce on jaw
G.blob(206, 196, 58, 86, '#a9c26a', { alpha: 0.75, feather: 0.9 });
G.blob(222, 250, 46, 52, '#8fae58', { alpha: 0.55, feather: 0.9 });
G.blob(212, 300, 34, 34, '#7d9c50', { alpha: 0.5, feather: 0.9 });
G.blob(322, 220, 44, 120, '#22331c', { alpha: 0.75, feather: 0.8 });
G.blob(332, 300, 34, 70, '#18261a', { alpha: 0.6, feather: 0.9 });
G.blob(226, 150, 46, 22, '#d2dc8c', { alpha: 0.7, feather: 0.9 }); // forehead highlight
G.blob(190, 236, 24, 40, '#b8cf78', { alpha: 0.4, feather: 0.9 });
G.blob(300, 330, 26, 22, '#3f6a5a', { alpha: 0.4, feather: 0.9 });
G.blob(300, 170, 40, 40, '#5a5a66', { alpha: 0.22, feather: 1 });
planes(G, { dark: '#1f301c', shadow: '#18261a', mid: '#b8cf78', hi: '#d2dc8c' });
// weathered planes: painterly strokes following the form
const skin = ['#9ab868', '#86a656', '#7d9c50', '#b8cf78', '#5f7e3e'];
for (let i = 0; i < 6; i++) G.brush([[184 + i * 2, 136 + i * 9], [230 + i * 8, 126 + i * 8], [292 + i * 4, 140 + i * 9]], skin, { size: 14, opacity: 0.35, taper: 0.4, jitter: 10 });
for (let i = 0; i < 5; i++) G.brush([[176 + i * 3, 250 + i * 10], [196 + i * 4, 290 + i * 8], [226 + i * 4, 316 + i * 6]], skin, { size: 12, opacity: 0.35, taper: 0.5, jitter: 10 });
for (let i = 0; i < 4; i++) G.brush([[310 - i * 3, 230 + i * 14], [322 - i * 2, 290 + i * 10]], ['#2e4426', '#3e5a30', '#1f301c'], { size: 12, opacity: 0.4, jitter: 8 });
for (let i = 0; i < 14; i++) G.brush([[170 + (i * 13) % 150, 120 + (i * 23) % 70], [200 + (i * 17) % 130, 150 + (i * 19) % 60]], ['#b8cf78', '#9ab868', '#d2dc8c', '#7d9c50'], { size: 16, bristles: 12, opacity: 0.32, taper: 0.4, jitter: 14 });
for (let i = 0; i < 8; i++) G.brush([[326 - (i * 5) % 20, 160 + i * 20], [338 - (i * 3) % 14, 200 + i * 20]], ['#22331c', '#18261a', '#54302a'], { size: 14, bristles: 10, opacity: 0.4, jitter: 10 });
// forehead wrinkles
for (const [y, a] of [[162, 0.45], [176, 0.4], [190, 0.35]]) { G.brush([[198, y + 2], [240, y - 3], [296, y + 1]], ['#3e5a30', '#2e4426'], { size: 4, bristles: 3, opacity: a, taper: 0.8 }); G.brush([[200, y + 6], [244, y + 1], [292, y + 5]], ['#c4d884'], { size: 3, bristles: 2, opacity: 0.35, taper: 0.8 }); }
// ---- eyes ----
G.layer('eyes');
const eye = (cx, cy, s) => { // s=+1 lit eye (viewer's left), -1 shadowed eye
  G.blob(cx, cy - 4, 36, 22, '#18261a', { alpha: 0.7, feather: 0.8 });                  // deep socket
  G.poly([[cx - 22 * s, cy + 1], [cx - 9 * s, cy - 6], [cx + 5 * s, cy - 7], [cx + 22 * s, cy], [cx + 9 * s, cy + 6], [cx - 9 * s, cy + 6]], s > 0 ? '#d8d090' : '#9a9460');
  G.blob(cx + 1, cy + 1, 9, 9, '#d8b030', { feather: 0.15 });                       // iris (grey-green)
  G.blob(cx + 1, cy + 1, 9, 9, '#5a3a00', { alpha: 0.55, feather: 0.95 });
  G.blob(cx + 1, cy + 1, 3.4, 3.4, '#050606', { feather: 0.1 });
  G.blob(cx - 2 * s, cy - 2, 1.8, 1.8, '#f4f0e0', { feather: 0.2 });
  G.poly([[cx - 23 * s, cy + 1], [cx - 9 * s, cy - 9], [cx + 4 * s, cy - 10], [cx + 23 * s, cy - 2], [cx + 20 * s, cy - 5], [cx + 4 * s, cy - 4], [cx - 9 * s, cy - 3]], '#3e5a30', { alpha: 0.95 }); // heavy upper lid covering the iris top
  G.brush([[cx - 24 * s, cy + 2], [cx - 10 * s, cy - 6], [cx + 4 * s, cy - 8], [cx + 23 * s, cy - 1]], ['#140a09', '#241210'], { size: 4, bristles: 3, opacity: 1, taper: 0.3 });
  G.brush([[cx - 18 * s, cy + 8], [cx, cy + 10], [cx + 18 * s, cy + 3]], ['#3e5a30', '#4a6a34'], { size: 3, bristles: 2, opacity: 0.65, taper: 0.5 });
  G.brush([[cx - 20 * s, cy - 14], [cx, cy - 19], [cx + 22 * s, cy - 11]], ['#4a6a34', '#3a5a2c'], { size: 4, bristles: 2, opacity: 0.55, taper: 0.8 });
  G.blob(cx, cy + 15, 19, 5, '#2a3d22', { alpha: 0.6, feather: 0.9 }); // eye bag
  G.brush([[cx - 18 * s, cy + 18], [cx, cy + 22], [cx + 16 * s, cy + 18]], ['#a9c26a'], { size: 3, bristles: 2, opacity: 0.4, taper: 0.7 });
};
eye(214, 234, 1); eye(298, 236, -1);
// heavy brows
G.brush([[184, 218], [208, 204], [244, 206], [252, 216]], ['#2a1a14', '#4a3226', '#6b5a50', '#1a100c'], { size: 16, bristles: 14, opacity: 0.95, taper: 0.3, jitter: 22 });
G.brush([[324, 216], [304, 202], [270, 204], [262, 216]], ['#120a08', '#1f1511', '#2a1f1b'], { size: 16, bristles: 14, opacity: 0.95, taper: 0.3, jitter: 22 });
// ---- nose ----
G.layer('nose');
G.brush([[250, 214], [247, 250], [243, 282]], ['#d2dc8c', '#b8cf78'], { size: 12, bristles: 8, opacity: 0.6, taper: 0.4 });  // lit bridge
G.poly([[264, 218], [274, 250], [284, 290], [276, 300], [262, 270]], '#2a3d22', { alpha: 0.5, feather: 4 });
G.poly([[228, 292], [240, 300], [256, 304], [272, 300], [284, 292], [276, 310], [256, 316], [236, 310]], '#5f7e3e');
G.blob(256, 292, 16, 14, '#b8cf78', { alpha: 0.7, feather: 0.7 });
G.blob(256, 296, 20, 14, '#8a7a3a', { alpha: 0.35, feather: 0.9 });
G.blob(226, 296, 12, 10, '#8a7a3a', { alpha: 0.25, feather: 0.9 });
G.blob(236, 304, 9, 5, '#2a1210', { alpha: 0.85, feather: 0.5 }); G.blob(276, 304, 9, 5, '#2a1210', { alpha: 0.85, feather: 0.5 });
G.blob(256, 316, 24, 6, '#4a2a22', { alpha: 0.5, feather: 0.9 });
G.brush([[230, 282], [226, 298], [236, 308]], ['#3e5a30'], { size: 4, bristles: 3, opacity: 0.5 }); G.brush([[284, 282], [288, 298], [276, 308]], ['#2a3d22'], { size: 4, bristles: 3, opacity: 0.55 });
// ---- cheeks: folds, scar, stubble light ----
G.brush([[220, 300], [208, 330], [212, 352]], ['#3e5a30', '#2e4426'], { size: 5, bristles: 3, opacity: 0.45 });
G.brush([[294, 300], [306, 330], [300, 352]], ['#1f301c', '#2a1512'], { size: 5, bristles: 3, opacity: 0.5 });
G.blob(196, 280, 22, 18, '#8a7a3a', { alpha: 0.25, feather: 0.95 }); // weather-reddened cheek
// scar through the right brow (viewer's right)
G.brush([[292, 190], [297, 208], [296, 228], [301, 246]], ['#dcae94', '#e8c8ae'], { size: 3, bristles: 2, opacity: 0.9, taper: 0.5 });
G.brush([[290, 190], [295, 208], [294, 228], [299, 246]], ['#6a2f2a'], { size: 2, bristles: 1, opacity: 0.55, taper: 0.5 });
for (let i = 0; i < 3; i++) G.brush([[289 + i * 2, 198 + i * 14], [298 + i * 2, 201 + i * 14]], ['#d8aa90'], { size: 2, bristles: 1, opacity: 0.6, taper: 0 });
// ---- war paint, chin tuft, nose ring ----
G.layer('beard');
G.brush([[170, 270], [200, 262], [236, 270]], ['#b0342f', '#8a2622', '#d8564a'], { size: 16, bristles: 12, opacity: 0.8, taper: 0.4 });   // red paint bands
G.brush([[172, 290], [206, 282], [240, 290]], ['#b0342f', '#8a2622'], { size: 12, bristles: 10, opacity: 0.75, taper: 0.4 });
G.brush([[338, 270], [304, 262], [278, 270]], ['#7a1e1a', '#5a1412'], { size: 16, bristles: 12, opacity: 0.7, taper: 0.4 });
G.brush([[256, 392], [256, 436]], ['#1a1210', '#2a1f1a'], { size: 12, bristles: 8, opacity: 0.95, taper: 0.4 }); // chin braid
G.brush([[256, 430], [256, 448]], ['#c9a24a', '#e8c868'], { size: 8, bristles: 4, opacity: 0.95, taper: 0 });
// ---- mouth with tusks ----
G.layer('mouth');
G.poly([[206, 334], [256, 326], [306, 334], [296, 346], [256, 342], [216, 346]], '#4a6a34');
G.poly([[218, 344], [256, 340], [294, 344], [282, 356], [256, 359], [230, 356]], '#1a100c');
G.poly([[226, 360], [256, 364], [286, 360], [276, 372], [256, 374], [236, 372]], '#5f7e3e', { alpha: 0.9 });       // dark lips
G.brush([[212, 340], [256, 346], [300, 340]], ['#120a08'], { size: 5, bristles: 3, opacity: 0.95, taper: 0.3 });
G.blob(256, 374, 36, 12, '#1f301c', { alpha: 0.55, feather: 0.9 });
for (const sx of [-1, 1]) { const x = 256 + sx * 34; G.hard([[x - 7, 346], [x + 7, 346], [x + sx * 3, 306]], '#e8dcc0'); G.hard([[x + (sx > 0 ? 0 : -7), 346], [x + (sx > 0 ? 7 : 0), 346], [x + sx * 3, 306]], '#a89c80', { alpha: 0.75 }); G.blob(x, 346, 10, 4, '#120a08', { alpha: 0.7, feather: 0.8 }); }
// ---- mohawk, topknot braids, brow ridge, ear studs ----
G.layer('hat');
G.poly([[204, 132], [226, 96], [256, 84], [286, 96], [308, 132], [286, 118], [256, 112], [226, 118]], '#1a1210', { smooth: true });
for (let i = 0; i < 18; i++) { const x = 218 + i * 4.4; G.brush([[x, 126], [x + (i - 9) * 4, 76 - Math.abs(i - 9) * 1.5 + (i % 3) * 6], [x + (i - 9) * 6, 34 + Math.abs(i - 9) * 6]], ['#14100f', '#241a16', '#3a2a24', '#7a1e1a', '#2a1f1b'], { size: 18, bristles: 14, opacity: 0.9, taper: 0.1, jitter: 14 }); }
G.blob(256, 120, 70, 10, '#1f301c', { alpha: 0.6, feather: 0.9 });
G.layer('gold');
for (const sx of [0, 1]) for (let k = 0; k < 3; k++) { const x = sx ? 512 - 160 : 160, y = 244 + k * 16; G.blob(x + (sx ? 6 : -6), y, 4, 4, '#c9a24a', { feather: 0.2 }); G.blob(x + (sx ? 5 : -7), y - 1, 1.6, 1.6, '#fff3b0', { feather: 0.2 }); }
G.layer('ring');
G.brush([[254, 312], [252, 324], [258, 330], [266, 326], [266, 316]], ['#c9a24a', '#8a6a24', '#e8c868'], { size: 3, bristles: 3, opacity: 0.9 });
// ---- finish: warm rim light from the left, vignette, soften, grain ----
G.layer('finish');
G.blob(150, 260, 30, 170, '#9ab868', { alpha: 0.12, feather: 1 });
G.grad({ type: 'radial', cx: 256, cy: 250, rx: 330, ry: 330, stops: [[0, '#00000000'], [0.62, '#00000000'], [1, '#000000b0']] });
cmds.push({ op: 'layer_set', layer: 'bg', opacity: 1 });
(async () => {
  await run(cmds);
  await run([{ op: 'blur', radius: 2, layer: 'bg' }, { op: 'blur', radius: 1, layer: 'body' }]);
  await run([{ op: 'grain', amount: 11, layer: 'face', seed: 3 }, { op: 'grain', amount: 5, layer: 'beard', seed: 4 },
    { op: 'export', path: OUT + '/orc.png' }, { op: 'export', path: OUT + '/orc_x2.png', scale: 2 }, { op: 'save', path: OUT + '/orc.pxl.json' }]);
  console.log('orc done');
})().catch((e) => { console.error(e.message); process.exit(1); });
