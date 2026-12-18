# pixel-art-tool

A tiny localhost pixel-art canvas built for an AI to draw on. Node 18+, **no dependencies**.
The server holds the canvas; you drive it with JSON over HTTP and watch it in a browser tab.

```
node server.js          # http://127.0.0.1:5173/   (PORT=8080 node server.js to change)
node test.js            # smoke tests
```

Open the page to see the canvas (nearest-neighbor zoom, grid, layers, palette, reference image).
It refreshes automatically whenever the canvas changes. Binds to `127.0.0.1` only.

## API

`POST /api/cmd` with one command, or `POST /api/batch` with `{"cmds":[...]}`.
A batch is one undo step and is all-or-nothing (on error nothing is applied; the response has the failing `index`).
Replies are `{"ok":true,...}` or `{"ok":false,"error":"..."}`. `GET /api/help` lists every op.

```sh
curl -s localhost:5173/api/batch -d '{"cmds":[
  {"op":"new","w":32,"h":32},
  {"op":"palette_set","colors":{"ink":"#222","skin":"#e8b98a"}},
  {"op":"circle","cx":16,"cy":16,"r":8,"color":"skin","fill":true},
  {"op":"circle","cx":16,"cy":16,"r":8,"color":"ink"}
]}'
```

Colors: `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"`, `[r,g,b,a]`, `"transparent"`, or a palette name.
Coordinates are integers, origin top-left. Every drawing op takes an optional `layer` (name or index); default is the active layer.

| Area | Ops |
|---|---|
| Canvas | `new {w,h,bg?}` · `resize {w,h,ox?,oy?}` · `clear` |
| Draw | `pixel` · `pixels {list:[[x,y,color],...]}` · `rect` · `line` · `polyline` · `circle` · `ellipse` · `fill` (flood, `tolerance`, `contiguous`, `sample:"composite"`) · `replace {from,to}` · `copy` (region copy, `flipX/flipY`) |
| Text sprites | `rows {x,y,rows:["..ab.."],legend:{a:"#f00",b:"skin"}}` — `.` is transparent (leaves existing pixels unless `clearTransparent`) |
| Layers | `layer_add` · `layer_select` · `layer_delete` · `layer_rename` · `layer_set {visible,opacity}` · `layer_move` · `layer_duplicate` · `layer_merge_down` |
| Palette | `palette_set` · `palette_remove` · `palette_clear` · `palette_get` · `palette_extract {source:"canvas"\|"reference",max}` |
| Images | `import_png` · `reference_clear` · `export` · `save` / `load` (project JSON) |
| Read back | `get_pixel` · `get_rows` (text dump in the same format `rows` accepts) · `state` |
| Patching | `inpaint` (texture-synthesis fill with built-in check + retry) · `check_patch` |
| Painterly (big canvases) | `polygon` (smooth/feathered) · `blob` (soft ellipse) · `brush` (bristle strokes) · `gradient` · `grain` · `blur` — alpha-blended, seeded; see `examples/portraits/` |
| Shape fitting | `trace {source,shapes,kinds,alpha,work,edgeBias,w,h,png}` rebuilds an image from translucent triangles/ellipses/strokes (like "primitive"): renders to a layer and writes a PNG. 300 shapes ≈ 0.3 s. Good for photo-to-stylized and for giving a painterly stroke texture to any drawing |
| History | `undo {n?}` · `redo {n?}` |

### Reference images and conversion

```sh
# load a reference to compare against (shown in the side panel)
{"op":"import_png","path":"/path/ref.png","target":"reference"}
# start a pixel-art version: downscale the reference onto a new canvas, snapped to the palette
{"op":"palette_extract","source":"reference","max":12}
{"op":"import_png","source":"reference","target":"canvas","w":48,"quantize":true}
# or place a PNG on a layer:  target:"layer", x, y, w/h (resample), mode:"box"|"nearest"
```
`path` can also be replaced by `base64`. PNG support: all colour types/bit depths, non-interlaced.

### Patching: generate, inspect, regenerate

Removing or repairing part of an image (e.g. take a person out of a photo conversion) is built in.

1. Build a mask on its own layer (hide it afterwards): `fill` with `tolerance`, optionally `contiguous:false` and `rect:{x,y,w,h}` to select similar pixels in a box, or just `rect` ops.
2. `{"op":"inpaint","mask":{"layer":"mask","grow":2,"rect":{...}},"source":{"rect":{...}},"layer":"patch","tries":8}`
   synthesizes texture from the surroundings into the `patch` layer. It tries several seeds, runs the check after each, keeps the best and stops at the first pass.
   `mask.rect` limits one call to part of the mask (do the car body and the road as separate calls so textures don't bleed); `source.rect` limits where texture may be copied from.
3. The reply is the check report: `passed`, `score`, `issues` (e.g. "too smooth", "flat/smoothed areas", "hard edges/lines the surroundings do not have", "visible seam") and `metrics`.
   `check_patch {mask}` runs the same check on any area, e.g. after hand edits.
4. Look at it: `GET /api/crop.png?x&y&w&h&scale=8&vs=patch` (or `export` with `x,y,w,h,grid,vs`) gives a zoomed crop with a pixel grid (bold line every 10 canvas pixels), left = without the `patch` layer, right = with it.

If it still looks wrong, change the mask/source box or `seed` and run again.

### Looking at the result

- Browser: open `http://127.0.0.1:5173/` and screenshot it.
- `GET /api/render.png?scale=8[&bg=%23fff&layer=Name]` — the canvas as a PNG, scaled with nearest neighbor.
- `GET /api/compare.png[?scale=8]` — reference and canvas side by side. Best way to iterate on a conversion.
- `export {path,scale,bg?,layer?}` writes a PNG to disk (use scale 1 for game assets).

## Layout

`primitive.js` shape fitting · `paint.js` painterly ops · `tools/sheet.py` (optional, needs Pillow) contact sheet of crops + sharpness/saturation/noise stats for judging against references · `server.js` HTTP · `engine.js` canvas/ops/undo · `inpaint.js` patch synthesis + check · `png.js` PNG codec · `public/index.html` viewer · `test.js`

## trace `mode:"regions"` (few smooth regions)

`{"op":"trace","mode":"regions","source":"photo.png","colors":48,"minArea":0.0001,"smooth":1,"work":400,"denoise":1,"edge":18,"png":"out.png"}`

Instead of thousands of translucent shapes, this edge-preserving-smooths the image, clusters colours (k-means), rounds the region borders, merges tiny regions and fills each region with a fitted linear gradient. Typical result: a few hundred clean regions (Ferrari 466, officer portrait 1303 vs 20,000 shapes), fast (about 1 to 5 s), PNG only. Fewer colours and a larger `minArea` give a flatter, more graphic look.

## stylize (one call, high-level controls)

`{"op":"stylize","source":"photo.png","style":"editorial_illustration","detail":0.7,"abstraction":0.5,"texture":0.35,"sharpness":0.65,"smoothness":0.6,"colors":48,"preserve_edges":true,"seed":42,"png":"out.png"}`

Styles: `clean`, `editorial_illustration`, `poster`, `painterly`, `pixel`. Controls (0 to 1): `detail` (regions and colours), `abstraction` (simplification), `texture` (grain and brush streaks), `sharpness` (edge definition), `smoothness` (gradients vs flat fills). Explicit `colors` overrides the count. The pipeline analyses the image (edge density picks defaults), fits smooth colour regions, restores strong edges from the source, adds seeded texture, and (for `pixel`) snaps to a palette with ordered dither. The region fit is cached, so changing texture or sharpness re-renders fast. Same seed and settings give the same image. Add `mask:{rect|layer,grow}` to restyle only one area and leave the rest of the layer untouched. The reply lists the settings it chose.

### Quality and speed additions
- `trace` `adaptive:true`: shape centres are sampled toward strong edges and shapes shrink on detailed areas. Officer portrait, 1,500 shapes: RMSE 5.3 vs 6.7 without it.
- `stylize` now merges neighbouring regions with similar colour (strength follows `abstraction`; regions on strong edges resist merging and tiny regions on edges are kept), estimates image noise and denoises more when needed, and fades `texture` out on flat areas.
- `stylize` `preview:true` gives a fast low-resolution draft (about 0.3 s). Fits and base renders are cached, so texture changes only re-run the finishing passes.
- Region rendering is about 3.5x faster (per-region bounding boxes instead of full-frame masks).
