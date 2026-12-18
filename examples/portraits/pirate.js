const { run, mk, mir, planes } = require('./lib');
const OUT = './out';
const cmds = []; const G = mk(cmds);
cmds.push({ op: 'new', w: 512, h: 512 });
cmds.push({ op: 'layer_rename', name: 'bg' }); G.cur = 'bg';
// ---- background: dim teal cabin glow, dark vignette, loose strokes ----
G.grad({ type: 'radial', cx: 256, cy: 220, rx: 360, ry: 330, stops: [[0, '#3f5a5c'], [0.5, '#24383d'], [1, '#0d1519']] });
for (let i = 0; i < 40; i++) { const x = 20 + ((i * 97) % 480), y = 30 + ((i * 53) % 440); G.brush([[x, y], [x + 30 + (i % 5) * 10, y + 90 + (i % 7) * 25]], ['#4d6b6a', '#1c2c30', '#2d474a', '#6a7f78'], { size: 26, opacity: 0.28, taper: 0.3 }); }
G.blob(256, 250, 250, 260, '#0a0f12', { alpha: 0.0, feather: 1 });
// ---- body: dark red-brown coat, white shirt, leather strap ----
G.layer('body');
G.poly([[0, 512], [0, 470], [40, 438], [120, 418], [196, 396], [316, 396], [392, 418], [472, 438], [512, 470], [512, 512]], '#2b1519', { smooth: false });
G.poly([[196, 396], [316, 396], [392, 418], [350, 512], [162, 512], [120, 418]], '#4a2024', { smooth: false, alpha: 0.9 });
G.poly([[206, 398], [256, 478], [306, 398], [336, 420], [300, 512], [212, 512], [176, 420]], '#cfc3a8', { smooth: false }); // shirt
G.poly([[206, 398], [236, 430], [250, 470], [256, 478], [220, 512], [176, 512], [176, 420]], '#a89d86', { alpha: 0.6, smooth: false });
G.poly([[296, 398], [306, 398], [336, 420], [300, 512], [270, 512], [282, 440]], '#7e7664', { alpha: 0.55, smooth: false });
G.brush([[130, 440], [200, 400]], ['#6a2f2f', '#3b1a1e'], { size: 28, opacity: 0.6 });
G.brush([[382, 440], [316, 400]], ['#3b1a1e', '#1f0f12'], { size: 28, opacity: 0.7 });
G.brush([[90, 500], [140, 430]], ['#7a3a38', '#58282b'], { size: 20, opacity: 0.4 });
G.poly([[150, 512], [190, 430], [214, 424], [182, 512]], '#6b4a2a', { smooth: false, alpha: 0.95 }); // strap
G.brush([[158, 512], [196, 432]], ['#8a6236', '#4a3220'], { size: 10, opacity: 0.6, taper: 0 });
G.blob(256, 470, 40, 12, '#c9a24a', { alpha: 0.0 });
// shirt laces
for (let i = 0; i < 5; i++) G.brush([[240 + i * 2, 440 + i * 11], [272 - i * 2, 446 + i * 11]], ['#e8dcc0', '#8a7f68'], { size: 3, bristles: 2, opacity: 0.8, taper: 0 });
// ---- neck ----
G.layer('neck');
G.poly([[206, 340], [306, 340], [312, 410], [256, 450], [200, 410]], '#8c5a3e', { smooth: false });
G.blob(222, 390, 36, 50, '#b57e57', { alpha: 0.7, feather: 0.8 });
G.blob(300, 380, 30, 60, '#3d2220', { alpha: 0.55, feather: 0.8 });
G.blob(256, 368, 70, 28, '#20100f', { alpha: 0.6, feather: 0.9 }); // under-chin shadow
// long dark hair falling at the sides
G.layer('hair');
for (const sx of [0, 1]) for (let i = 0; i < 9; i++) { const f = (p) => (sx ? [512 - p[0], p[1]] : p); const o = i * 5;
  G.brush([[176 - o * 0.4, 150 + i * 6], [152 - o * 0.5, 210 + i * 4], [144 - o * 0.3, 280 + i * 5], [152 - o * 0.2, 350 + i * 4]].map(f), ['#1a110f', '#2b201c', '#3a2c26', '#4a3a30'], { size: 22, bristles: 14, opacity: 0.85, taper: 0.2, jitter: 14 }); }
G.cur = 'face';
// ---- ears ----
G.layer('face');
for (const sx of [0, 1]) { const f = (p) => (sx ? [512 - p[0], p[1]] : p); const pts = [[170, 212], [152, 222], [146, 248], [156, 282], [172, 296], [182, 268], [184, 232]].map(f);
  G.poly(pts, sx ? '#8a5740' : '#a8714f'); G.poly([[162, 232], [158, 252], [166, 276], [174, 262]].map(f), sx ? '#5a2f27' : '#7c4a38', { alpha: 0.8 }); }
// ---- head base ----
const head = [[256, 108], [304, 116], [340, 150], [352, 206], [348, 262], [336, 322], [312, 372], [282, 398], [256, 404], [230, 398], [200, 372], [176, 322], [164, 262], [160, 206], [172, 150], [208, 116]];
G.poly(head, '#a9714e');
// light from upper left: lit forehead/cheek planes, shadow on right, bounce on jaw
G.blob(206, 196, 58, 86, '#e0aa80', { alpha: 0.75, feather: 0.9 });
G.blob(222, 250, 46, 52, '#d79a72', { alpha: 0.55, feather: 0.9 });
G.blob(212, 300, 34, 34, '#c88460', { alpha: 0.5, feather: 0.9 });
G.blob(322, 220, 44, 120, '#3a1c1a', { alpha: 0.75, feather: 0.8 });
G.blob(332, 300, 34, 70, '#2a1414', { alpha: 0.6, feather: 0.9 });
G.blob(226, 150, 46, 22, '#f0c79c', { alpha: 0.7, feather: 0.9 }); // forehead highlight
G.blob(190, 236, 24, 40, '#e6b088', { alpha: 0.4, feather: 0.9 });
G.blob(300, 330, 26, 22, '#6a5a60', { alpha: 0.4, feather: 0.9 });
G.blob(300, 170, 40, 40, '#5a5a66', { alpha: 0.22, feather: 1 });
planes(G, { dark: '#3a1c1a', shadow: '#2a1414', mid: '#e8b98e', hi: '#f4d2a8' });
// weathered planes: painterly strokes following the form
const skin = ['#d9a37a', '#c98c66', '#b57e57', '#e6b78e', '#9b6446'];
for (let i = 0; i < 6; i++) G.brush([[184 + i * 2, 136 + i * 9], [230 + i * 8, 126 + i * 8], [292 + i * 4, 140 + i * 9]], skin, { size: 14, opacity: 0.35, taper: 0.4, jitter: 10 });
for (let i = 0; i < 5; i++) G.brush([[176 + i * 3, 250 + i * 10], [196 + i * 4, 290 + i * 8], [226 + i * 4, 316 + i * 6]], skin, { size: 12, opacity: 0.35, taper: 0.5, jitter: 10 });
for (let i = 0; i < 4; i++) G.brush([[310 - i * 3, 230 + i * 14], [322 - i * 2, 290 + i * 10]], ['#5c3228', '#7a4636', '#432420'], { size: 12, opacity: 0.4, jitter: 8 });
for (let i = 0; i < 14; i++) G.brush([[170 + (i * 13) % 150, 120 + (i * 23) % 70], [200 + (i * 17) % 130, 150 + (i * 19) % 60]], ['#e6b78e', '#d9a37a', '#f0c79c', '#b57e57'], { size: 16, bristles: 12, opacity: 0.32, taper: 0.4, jitter: 14 });
for (let i = 0; i < 8; i++) G.brush([[326 - (i * 5) % 20, 160 + i * 20], [338 - (i * 3) % 14, 200 + i * 20]], ['#3a1c1a', '#2a1414', '#54302a'], { size: 14, bristles: 10, opacity: 0.4, jitter: 10 });
// forehead wrinkles
for (const [y, a] of [[162, 0.45], [176, 0.4], [190, 0.35]]) { G.brush([[198, y + 2], [240, y - 3], [296, y + 1]], ['#7a4636', '#5c3228'], { size: 4, bristles: 3, opacity: a, taper: 0.8 }); G.brush([[200, y + 6], [244, y + 1], [292, y + 5]], ['#e8b88e'], { size: 3, bristles: 2, opacity: 0.35, taper: 0.8 }); }
// ---- eyes ----
G.layer('eyes');
const eye = (cx, cy, s) => { // s=+1 lit eye (viewer's left), -1 shadowed eye
  G.blob(cx, cy - 4, 36, 22, '#2e1614', { alpha: 0.7, feather: 0.8 });                  // deep socket
  G.poly([[cx - 22 * s, cy + 1], [cx - 9 * s, cy - 6], [cx + 5 * s, cy - 7], [cx + 22 * s, cy], [cx + 9 * s, cy + 6], [cx - 9 * s, cy + 6]], s > 0 ? '#cfc4aa' : '#9d927e');
  G.blob(cx + 1, cy + 1, 9, 9, '#56655e', { feather: 0.15 });                       // iris (grey-green)
  G.blob(cx + 1, cy + 1, 9, 9, '#141c1a', { alpha: 0.55, feather: 0.95 });
  G.blob(cx + 1, cy + 1, 3.4, 3.4, '#050606', { feather: 0.1 });
  G.blob(cx - 2 * s, cy - 2, 1.8, 1.8, '#f4f0e0', { feather: 0.2 });
  G.poly([[cx - 23 * s, cy + 1], [cx - 9 * s, cy - 9], [cx + 4 * s, cy - 10], [cx + 23 * s, cy - 2], [cx + 20 * s, cy - 5], [cx + 4 * s, cy - 4], [cx - 9 * s, cy - 3]], '#6e4230', { alpha: 0.95 }); // heavy upper lid covering the iris top
  G.brush([[cx - 24 * s, cy + 2], [cx - 10 * s, cy - 6], [cx + 4 * s, cy - 8], [cx + 23 * s, cy - 1]], ['#140a09', '#241210'], { size: 4, bristles: 3, opacity: 1, taper: 0.3 });
  G.brush([[cx - 18 * s, cy + 8], [cx, cy + 10], [cx + 18 * s, cy + 3]], ['#6e4030', '#8a5a40'], { size: 3, bristles: 2, opacity: 0.65, taper: 0.5 });
  G.brush([[cx - 20 * s, cy - 14], [cx, cy - 19], [cx + 22 * s, cy - 11]], ['#9c6444', '#7e4e38'], { size: 4, bristles: 2, opacity: 0.55, taper: 0.8 });
  G.blob(cx, cy + 15, 19, 5, '#4c2822', { alpha: 0.6, feather: 0.9 }); // eye bag
  G.brush([[cx - 18 * s, cy + 18], [cx, cy + 22], [cx + 16 * s, cy + 18]], ['#e0ae86'], { size: 3, bristles: 2, opacity: 0.4, taper: 0.7 });
};
eye(214, 234, 1); eye(298, 236, -1);
// heavy brows
G.brush([[184, 218], [208, 204], [244, 206], [252, 216]], ['#2a1a14', '#4a3226', '#6b5a50', '#1a100c'], { size: 16, bristles: 14, opacity: 0.95, taper: 0.3, jitter: 22 });
G.brush([[324, 216], [304, 202], [270, 204], [262, 216]], ['#241610', '#3a281e', '#5e4e46', '#150c09'], { size: 16, bristles: 14, opacity: 0.95, taper: 0.3, jitter: 22 });
// ---- nose ----
G.layer('nose');
G.brush([[250, 214], [247, 250], [243, 282]], ['#f0c79c', '#e6b78e'], { size: 12, bristles: 8, opacity: 0.6, taper: 0.4 });  // lit bridge
G.poly([[264, 218], [274, 250], [284, 290], [276, 300], [262, 270]], '#5a3328', { alpha: 0.5, feather: 4 });
G.poly([[228, 292], [240, 300], [256, 304], [272, 300], [284, 292], [276, 310], [256, 316], [236, 310]], '#c0845f');
G.blob(256, 292, 16, 14, '#e6b78e', { alpha: 0.7, feather: 0.7 });
G.blob(256, 296, 20, 14, '#c4604f', { alpha: 0.35, feather: 0.9 });
G.blob(226, 296, 12, 10, '#c4604f', { alpha: 0.25, feather: 0.9 });
G.blob(240, 304, 6, 4, '#2a1210', { alpha: 0.85, feather: 0.5 }); G.blob(272, 304, 6, 4, '#2a1210', { alpha: 0.85, feather: 0.5 });
G.blob(256, 316, 24, 6, '#4a2a22', { alpha: 0.5, feather: 0.9 });
G.brush([[230, 282], [226, 298], [236, 308]], ['#7a4636'], { size: 4, bristles: 3, opacity: 0.5 }); G.brush([[284, 282], [288, 298], [276, 308]], ['#5a3328'], { size: 4, bristles: 3, opacity: 0.55 });
// ---- cheeks: folds, scar, stubble light ----
G.brush([[220, 300], [208, 330], [212, 352]], ['#6e4030', '#5c3228'], { size: 5, bristles: 3, opacity: 0.45 });
G.brush([[294, 300], [306, 330], [300, 352]], ['#432420', '#2a1512'], { size: 5, bristles: 3, opacity: 0.5 });
G.blob(196, 280, 22, 18, '#c46a58', { alpha: 0.25, feather: 0.95 }); // weather-reddened cheek
// scar through the right brow (viewer's right)
G.brush([[292, 190], [297, 208], [296, 228], [301, 246]], ['#dcae94', '#e8c8ae'], { size: 3, bristles: 2, opacity: 0.9, taper: 0.5 });
G.brush([[290, 190], [295, 208], [294, 228], [299, 246]], ['#6a2f2a'], { size: 2, bristles: 1, opacity: 0.55, taper: 0.5 });
for (let i = 0; i < 3; i++) G.brush([[289 + i * 2, 198 + i * 14], [298 + i * 2, 201 + i * 14]], ['#d8aa90'], { size: 2, bristles: 1, opacity: 0.6, taper: 0 });
// ---- beard & moustache (dark, greying) ----
G.layer('beard');
const beard = [[164, 270], [172, 310], [186, 352], [206, 396], [236, 428], [276, 430], [312, 402], [334, 350], [346, 306], [350, 268], [334, 296], [322, 330], [300, 352], [268, 360], [240, 358], [214, 348], [196, 322], [182, 296]];
G.poly(beard, '#241a17');
const hair = ['#2b201c', '#3a2c26', '#1a110f', '#2b201c', '#463630', '#5a4a42'];
for (let i = 0; i < 20; i++) { const t = i / 19, x0 = 170 + t * 170, y0 = 300 + Math.sin(t * Math.PI) * 14;
  G.brush([[x0, y0], [x0 + (t - 0.5) * -30, y0 + 50], [256 + (x0 - 256) * 0.45, 380 + Math.sin(t * Math.PI) * 54]], hair, { size: 18, bristles: 10, opacity: 0.8, taper: 0.2, jitter: 16 }); }
G.blob(210, 372, 34, 40, '#7a6c64', { alpha: 0.28, feather: 0.9 });
G.brush([[240, 380], [236, 420], [246, 452]], ['#4a3c36', '#6b5d56', '#2b201c'], { size: 12, bristles: 8, opacity: 0.9, taper: 0.3 }); // braid
for (let i = 0; i < 4; i++) G.brush([[233 + i, 392 + i * 14], [247 + i, 396 + i * 14]], ['#14100f'], { size: 3, bristles: 2, opacity: 0.7, taper: 0 });
G.brush([[244, 452], [248, 462]], ['#c9a24a', '#e8c868'], { size: 8, bristles: 4, opacity: 0.95 }); // gold bead
// moustache
G.poly([[204, 322], [230, 312], [256, 318], [282, 312], [308, 322], [298, 336], [272, 330], [256, 334], [240, 330], [214, 336]], '#2b201c');
for (let i = 0; i < 8; i++) G.brush([[256 + (i < 4 ? -1 : 1) * 4, 318], [256 + (i < 4 ? -1 : 1) * (22 + (i % 4) * 14), 328 + (i % 4) * 3]], hair, { size: 8, bristles: 6, opacity: 0.85, taper: 0.2 });
// ---- mouth ----
G.layer('mouth');
G.poly([[232, 344], [256, 340], [280, 344], [270, 354], [256, 357], [242, 354]], '#8e4a40');
G.brush([[230, 344], [256, 348], [284, 343]], ['#1c0c0a'], { size: 4, bristles: 2, opacity: 0.9, taper: 0.4 });
G.blob(250, 354, 12, 4, '#c47a68', { alpha: 0.5, feather: 0.8 });
G.hard([[246, 346], [252, 346], [252, 352], [246, 352]], '#d8b24a', { alpha: 0.0 });
G.hard([[258, 347], [264, 347], [264, 352], [258, 352]], '#e8c868', { alpha: 0.9 }); // gold tooth peeking
G.blob(256, 372, 30, 10, '#3a2822', { alpha: 0.5, feather: 0.9 });
// ---- tricorn hat + red bandana ----
G.layer('hat');
G.poly([[150, 190], [172, 140], [214, 104], [256, 96], [298, 104], [340, 140], [362, 190], [340, 172], [296, 156], [256, 152], [216, 156], [172, 172]], '#b0342f'); // bandana
G.brush([[172, 160], [220, 128], [300, 130], [348, 164]], ['#d8564a', '#8a2622', '#c4443a'], { size: 20, bristles: 14, opacity: 0.8, taper: 0.4, jitter: 18 });
G.brush([[170, 176], [256, 160], [346, 176]], ['#6e1c1c', '#4a1010'], { size: 8, opacity: 0.6, taper: 0.3 });
G.poly([[92, 134], [130, 86], [200, 56], [256, 44], [312, 56], [382, 86], [420, 134], [378, 120], [336, 100], [256, 94], [176, 100], [134, 120]], '#14100f', { smooth: true });
G.poly([[84, 142], [132, 128], [176, 104], [256, 96], [336, 104], [380, 128], [428, 142], [396, 156], [340, 122], [256, 116], [172, 122], [116, 156]], '#1f1815');
G.brush([[104, 138], [180, 108], [256, 100], [332, 108], [408, 138]], ['#3a2c26', '#241a17', '#4a3a30', '#c9a24a'], { size: 12, bristles: 9, opacity: 0.7, taper: 0.2, jitter: 16 }); // brim edge & gold trim
G.brush([[168, 86], [220, 62], [300, 64]], ['#3a2c26', '#4a3a30', '#2a1f1b'], { size: 14, opacity: 0.55, jitter: 10 });
G.blob(256, 125, 110, 10, '#0a0706', { alpha: 0.7, feather: 0.9 }); // shadow under brim on the forehead
G.brush([[150, 112], [160, 100]], ['#c9a24a'], { size: 6, opacity: 0.0 });
// skull emblem
G.blob(256, 74, 13, 11, '#d9cfb5', { feather: 0.2, alpha: 0.9 }); G.blob(250, 74, 3, 3, '#14100f', { feather: 0.2 }); G.blob(262, 74, 3, 3, '#14100f', { feather: 0.2 });
G.brush([[244, 88], [268, 88]], ['#d9cfb5'], { size: 4, bristles: 2, opacity: 0.8, taper: 0 });
// earring
G.layer('gold');
G.brush([[176, 292], [170, 304], [176, 316], [186, 312], [186, 300], [180, 294]], ['#e8c868', '#c9a24a', '#8a6a24'], { size: 3, bristles: 3, opacity: 0.95, smooth: true });
G.blob(178, 301, 3, 3, '#fff3b0', { alpha: 0.8, feather: 0.3 });
// ---- finish: warm rim light from the left, vignette, soften, grain ----
G.layer('finish');
G.blob(150, 260, 30, 170, '#d9a37a', { alpha: 0.12, feather: 1 });
G.grad({ type: 'radial', cx: 256, cy: 250, rx: 330, ry: 330, stops: [[0, '#00000000'], [0.62, '#00000000'], [1, '#000000b0']] });
cmds.push({ op: 'layer_set', layer: 'bg', opacity: 1 });
(async () => {
  await run(cmds);
  await run([{ op: 'blur', radius: 2, layer: 'bg' }, { op: 'blur', radius: 1, layer: 'body' }]);
  await run([{ op: 'grain', amount: 11, layer: 'face', seed: 3 }, { op: 'grain', amount: 5, layer: 'beard', seed: 4 },
    { op: 'export', path: OUT + '/pirate.png' }, { op: 'export', path: OUT + '/pirate_x2.png', scale: 2 }, { op: 'save', path: OUT + '/pirate.pxl.json' }]);
  console.log('pirate done');
})().catch((e) => { console.error(e.message); process.exit(1); });
