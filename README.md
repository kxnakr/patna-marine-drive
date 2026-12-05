# Patna Marine Drive

A browser-based Three.js simulation of Patna’s J.P. Ganga Path. The source includes the driving and pedestrian simulation, OpenStreetMap geometry pipeline, weather and lighting, traffic, vehicle interactions, and Blender asset tooling.

## Run locally

Use a recent browser with WebGL 2 and serve this directory over HTTP:

```sh
python3 -m http.server 5330
```

Open [the simulator](http://localhost:5330/) from this checkout. Use `?map=compact` for the smaller authored route. Press **F** to interact with a supported vehicle, **F3** to inspect interaction anchors and animation state, and **Tab** for the remaining controls.

## Bundled assets

This repository includes the source and the runtime asset bundle in `assets/`. That bundle contains vehicle and character models, animations, textures, fonts, HDRIs and map data. The map generation scripts are in `tools/osm/`, the Blender scripts are in `tools/blender/`, and the [simulator test page](tools/interaction-test.html) uses the bundled assets.

The [MIT license](LICENSE) covers the original software in this repository. Three.js, Draco, SunCalc-derived code, and external art and map data retain their upstream notices and terms. See [third-party notices](THIRD_PARTY_NOTICES.md) and [asset credits](CREDITS.md).
