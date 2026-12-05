# Patna Marine Drive

A browser-based Three.js simulation of Patna’s J.P. Ganga Path. The source includes the driving and pedestrian simulation, OpenStreetMap geometry pipeline, weather and lighting, traffic, vehicle interactions, and Blender asset tooling.

## Run locally

Use a recent browser with WebGL 2 and serve this directory over HTTP:

```sh
python3 -m http.server 5330
```

Open [the simulator](http://localhost:5330/) from this checkout. Use `?map=compact` for the smaller authored route.

## Playing

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Drive | **W** / **S**, **A** / **D**, **Space** handbrake | triggers, left stick | left thumb steers; Gas, Brake, Handbrake |
| On foot | **W A S D**, **Shift** sprint, **Space** jump, **E** punch | left stick | left thumb walks; Jump, Punch, Crouch |
| Get in or out | **F** | X | In · Out |
| Camera | mouse, **C** cycles views, **V** first person | | drag to look, Cam |
| Map, horn | **M**, **H** | | Map, Horn |
| Pause and settings | **Esc** | Start | II |

**T** steps through afternoon, sunset and night, **Y** through clear, monsoon and fog, and **G** opens the environment panel (live Patna weather, custom time, time-lapse). **Tab** lists every key and **F3** shows the movement inspector.

The pause menu holds the graphics preset (Low, Balanced, High, Ultra, or Auto to pick one for the device) and live settings for ambient occlusion, bloom, film grain, camera motion, look sensitivity and volume. They are kept in the browser. A preset can also be forced for one visit with `?q=low|balanced|high|ultra`.

## Tools

Everything in `tools/` runs offline; the game itself has no build step. Run `npm install` once in `tools/`.

| Command | What it does |
|---|---|
| `node tools/checks.mjs` | Runs every scenario of the [simulator test page](tools/interaction-test.html) headlessly and reports pass or fail. |
| `node tools/motion-test.mjs` | Drives the real frame loop at 30 to 144 Hz and measures how evenly the camera and car move. |
| `node tools/capture.mjs <dir>` | Screenshots of fixed bookmarks (junctions from above, drives by day, night, sunset and monsoon) with load and frame numbers in `metrics.json`. `--ref` adds OpenStreetMap and satellite tiles of each junction; `--at=x,z,height,tilt,heading` looks at one place. |
| `node tools/netlog.mjs` | Lists what is downloaded before the game is playable, by folder. |
| `node tools/osm/streetmesh.mjs` | Bakes the city streets into one unioned surface (`assets/osm/streetmesh.bin.gz`). Rerun after changing `streets.json` or the links in `road.json`. |
| `node tools/assets/optimize.mjs` | Draco-compresses models, converts their textures to WebP and re-encodes stand-alone JPEGs. Safe to rerun; add `--dry` to see the sizes first. |
| `node tools/assets/pack-motion.mjs` | Packs a fresh crowd animation bake for download. |

Files that only the bake tools read (animation sources, the unpacked street kit, the studio HDRI) are in `tools/sources/`.

## Bundled assets

This repository includes the source and the runtime asset bundle in `assets/`. That bundle contains vehicle and character models, animations, textures, fonts, HDRIs and map data. The map generation scripts are in `tools/osm/`, the Blender scripts are in `tools/blender/`, and the [simulator test page](tools/interaction-test.html) uses the bundled assets. Models are Draco-compressed with WebP textures; the decoder is in `lib/draco/`.

The [MIT license](LICENSE) covers the original software in this repository. Three.js, Draco, SunCalc-derived code, and external art and map data retain their upstream notices and terms. See [third-party notices](THIRD_PARTY_NOTICES.md) and [asset credits](CREDITS.md).
