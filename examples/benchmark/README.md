# Street photo benchmark (1529x860 source, output 1280x720 unless noted)

Exact calls (all via `POST /api/batch`):

1. Editorial illustration (`stylize`): `{"op":"stylize","source":"reference.png","style":"editorial_illustration","detail":0.75,"abstraction":0.45,"texture":0.3,"sharpness":0.75,"smoothness":0.65,"colors":48,"preserve_edges":true,"seed":42,"w":1280}` (micro-detail 0.6 comes from the style preset).
2. Pixel art: `new 320x180`, `import_png target:reference w:320 h:180`, `palette_extract max:64`, `import_png target:layer quantize:true dither:6`, export scale 4.
3. Geometric: `{"op":"trace","shapes":7000,"kinds":["tri","rect","ell"],"alpha":0.9,"work":360,"adaptive":true,"edgeBias":3,"seed":42,"w":1280,"minSize":0.007,"maxSize":0.3}`.
4. Painterly: `node examples/benchmark/painterly.js reference.png out.png 1280` (blob underpainting, gradient wash, 4 brush passes along edge direction, grain; about 66,000 ops in one batch).
5. Region reconstruction: `{"op":"trace","mode":"regions","colors":24,"minArea":0.0003,"smooth":1,"work":420,"w":1280}`.
6. Local edit: `inpaint` (patch 2, radius 50, source rect on the road) removed the drain grate; `bridge` and `inpaint` on the bench and the lamp failed visually (see weaknesses).
