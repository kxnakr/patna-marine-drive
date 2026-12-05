# JP Ganga Path asset exporter

Run the script in a separate Blender process from the project folder.

```sh
"/Applications/Blender.app/Contents/MacOS/Blender" -b --factory-startup \
  --python tools/blender/generate_pmg_assets.py
```

The default builds six self-contained GLBs under `tools/sources/generated`. The exporter evaluates the procedural surfaces into 2048×2048 base-color, roughness and tangent-space normal maps and embeds them in the GLBs. Draco compresses the mesh primitives. Blender models in metres with Z up and exports with glTF Y up. The road and riverbank origin is the assembly datum. Thela origin is the cart centre at pavement level.

| Module | Contents |
| --- | --- |
| `road_flyover.glb` | Four lanes, dashed markings, weathered median, guardrails, LED poles, joints and piers |
| `riverbank_ghat.glb` | Alluvial heightfield with vertex tint, stone-pitched revetment and ghat steps |
| `thela.glb` | Pushcart, bicycle-style wheels, tarp, aluminum steamer, LPG cylinder and stools |
| `Nexon.glb`, `Activa.glb`, `Bullet.glb` | Procedural vehicle interpretations with named wheel and lamp nodes |

Pass `-- --modules road_flyover riverbank_ghat thela` to build only the environment kit. Pass `--output /path/to/folder` after the same separator to change the output directory. The exporter checks for Draco and the sandbar's vertex color attribute.

The browser serves the Draco decoder locally and uses the generated carts and traffic vehicles alongside the existing assets. The live expressway, embankment and ghats use the in-game road geometry and terrain queries so the visual surface and collision system share an alignment.
