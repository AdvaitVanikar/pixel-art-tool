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

### Looking at the result

- Browser: open `http://127.0.0.1:5173/` and screenshot it.
- `GET /api/render.png?scale=8[&bg=%23fff&layer=Name]` — the canvas as a PNG, scaled with nearest neighbor.
- `GET /api/compare.png[?scale=8]` — reference and canvas side by side. Best way to iterate on a conversion.
- `export {path,scale,bg?,layer?}` writes a PNG to disk (use scale 1 for game assets).

## Layout

`server.js` HTTP · `engine.js` canvas/ops/undo · `png.js` PNG codec · `public/index.html` viewer · `test.js`
