# Patna Marine Drive

A browser-based Three.js simulation of Patna’s J.P. Ganga Path. The source includes the driving and pedestrian simulation, OpenStreetMap geometry pipeline, weather and lighting, traffic, vehicle interactions, and Blender asset tooling.

## Run locally

Use a recent browser with WebGL 2 and serve this directory over HTTP:

```sh
python3 -m http.server 5330
```

Open [the simulator](http://localhost:5330/) after installing the asset bundle described below. Use `?map=compact` for the smaller authored route. Press **F** to interact with a supported vehicle, **F3** to inspect interaction anchors and animation state, and **Tab** for the remaining controls.

## Asset setup

The public repository contains the application source and build tools. Running the full simulator requires the corresponding `assets/` files from a separately licensed local copy. The game expects models under `assets/models/`, animation and impostor data under `assets/anims/` and `assets/tex/impostors/`, and its remaining textures, fonts, HDRIs and map data in their original `assets/` locations. Use [CREDITS.md](CREDITS.md) for upstream sources and per-asset terms. The map generation scripts are in `tools/osm/`, the Blender scripts are in `tools/blender/`, and the [interaction test page](tools/interaction-test.html) uses the same asset bundle.

The [MIT license](LICENSE) covers the original software in this repository. Three.js, Draco, SunCalc-derived code, and external art and map data retain their upstream notices and terms. See [third-party notices](THIRD_PARTY_NOTICES.md) and [asset credits](CREDITS.md).
