# Asset credits

## Vehicles
- "Bus Simulator India - Traffic Cars" by vj32621 (Sketchfab, CC BY 4.0). Buses, trucks, autos, bikes and cars, re-exported as `assets/models/traffic.glb`.
- Indian cars from Sketchfab, all CC BY 4.0. Wheels are split into spinning and steering parts, and lamps are separated. Each car has a full-detail copy in `assets/models/cars/hi/` (the car you drive) and a lighter version in `assets/models/cars/` (traffic):
  - "THAR 4X4" by MB_Mahesh
  - "2020 Toyota Fortuner Legender" by David_Holiday
  - "2023 Hyundai Creta" by tangwang920
  - "2022 Mahindra Scorpio-N" by BHP3D
  - "2022 Maruti Suzuki Baleno" by BHP3D
  - "2022 Maruti Suzuki Swift Dzire" by BHP3D (used in the 'Swift' slot)
  - Mahindra Bolero by Waseem_Kadri (older model, still in use)
  - Toyota Innova by taruncnair2022
  - Maruti Suzuki Alto 800 by BHP3D
  - Maruti Suzuki Ertiga by BHP3D
  - Maruti Suzuki Brezza by BHP3D
  - Ashok Leyland truck by asrafullislamsiam
  - Indian blue city bus by SuitableEar8187

  - Mahindra Scorpio Classic S11 (Stealth Black) is an editable Blender model made for this project, exported at two detail levels. The [Mahindra Scorpio Classic brochure](https://auto.mahindra.com/on/demandware.static/-/Sites-amc-Library/default/dw560e60c0/SCRC/Scorpio-Classic-Brochure_SV.pdf) and [S11 exterior photos](https://www.carwale.com/mahindra-cars/scorpio/images/scorpio-classic-left-rear-three-quarter-423783/) were visual references. The registration number is fictional.

  The Scorpio Classic and Fortuner front-door assemblies, inner pulls, hinge pivots and grip anchors were prepared in Blender with the scripts in `tools/blender/`. The Fortuner edits retain David_Holiday’s original asset attribution and CC BY 4.0 terms.

  The auto-rickshaw (Auto) and e-rickshaw (Erick) are original models built in Blender for this project. The JP Setu, Atal Path, Gandhi Setu and train are built in code.

  The vehicle shadow meshes are simplified silhouettes of the credited vehicle models. Tyre components on the Thar, Scorpio, Fortuner and truck have been regrouped around their authored wheel centres.

  The previous low-detail cars are kept in `assets/models/cars/old/` and are no longer loaded. These are real car designs and brands, which is a trademark question even when the model licence allows reuse.

## People (Sketchfab, by ar.jethin)
- Indian Man In Tshirt, CC BY 4.0
- indian man in pattern shirt, CC BY 4.0
- Indian Office Woman, CC BY 4.0
- Indian Man, CC BY 4.0
- Indian Teenager, CC BY 4.0
- Indian Man In Kurta, Sketchfab Free Standard licence
- Indian Man In Kurta (2), Sketchfab Free Standard licence
- Indian Woman in Saree, Sketchfab Free Standard licence

All of these are decimated, and their animations are retargeted from the three.js Xbot (Mixamo clips). The runtime crowd meshes atlas the original wardrobe, skin and normal maps. The distant crowd atlas contains renders of these same avatars.

## Mocap animations (Sketchfab, CC BY 4.0)
These are retargeted onto the avatars above; only the skeleton motion is used, re-exported to `assets/anims/`.
- "Mr Man Talking hard", "Mr Man Talking On A Cell Phone", "Mr Man Talking Phone Pacing" and "Mr Man Walking" by instideal2019
- "ExoGray SittingLaughing" by 624230018
- "Kip Ridel - Sitting Idle" by pengudeus
- "man sitting" by Ace-of_spades

## Quaternius Universal Animation Library (CC0)
`assets/anims/ual1.glb` and `ual2.glb` are trimmed from it (Universal Animation Library 1 and 2, Standard, by Quaternius, CC0 1.0): rail lean, fold arms, eating, crouch, seated talk, formal walk, yes/no, phone idle, second idle loop (Idle_Loop), punches (Punch_Jab, Punch_Cross, Melee_Hook), hit reactions (Hit_Chest, Hit_Head), knock-back and fall (Hit_Knockback, Death01), get-up (LayToIdle), and the dive-roll used to dodge cars (Roll; Jump_Start and Jump_Land are baked as well). Fight footwork, the stance, lunges and the guard are procedural IK layered on these clips.

## Poly Haven (CC0)
- Tree: tree_small_02 by Rico Cilliers (thinned LOD1)
- Textures: asphalt_02, brick_pavement_02, concrete_pavers_02, brushed_concrete, coast_sand_01, grass_ground, concrete_wall_001, beige_wall_001
- City-side mud (`assets/tex/city/`, 1k diffuse): dry_mud_field_001 (Rob Tuytel, Rico Cilliers), dry_ground_01 (Rob Tuytel), brown_mud_02 (Rob Tuytel)
- HDRIs: qwantani_afternoon_puresky (https://polyhaven.com/a/qwantani_afternoon_puresky, CC0) is the day sky: `assets/hdri/day-sky.webp` is its upper hemisphere, rotated so its sun matches the in-game sun, with the camera's lens flare removed. The day reflection/irradiance atlas is baked at load time from that sky. kloppenheim_02_puresky and kloppenheim_06_puresky give the dusk and night skies; their reflection atlases combine their lighting with a capture of the local 3D street. The roadside tree LOD and foliage cards derive from tree_small_02.

Before publishing, check the Free Standard licence terms for the three avatars that use it.

## Procedural JP Ganga Path kit

The Draco road, riverbank, thela and vehicle interpretation assets are generated by `tools/blender/generate_pmg_assets.py`. They use original procedural textures and meshes. The browser uses the Three.js r170 Draco loader and the local Draco decoder. See `lib/draco/LICENSE`.

The geographic reconstruction follows the [BSRDCL JP Ganga Path feasibility report](https://bsrdcl.bihar.gov.in/Document/ProjectFeasibilityReport_Vol_III_Stretch_A_B_C01.pdf), the [elevated road drawings](https://bsrdcl.bihar.gov.in/Document/Drawing_Volume_III_Part1_Stretch_A_B_C.pdf) and the [BISCOMAUN location and tower description](https://ncui.coop/storage/notification/ANNUAL%20REPORT%202025%20English%20-C.pdf#page=115). The game uses a compressed route and authored interpretations of buildings, public spaces and several vehicle models.

## OpenStreetMap (real-scale map, `?map=real`)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The files in `assets/osm/` are a derived database: the JP Ganga Path carriageways, building footprints and tags, streets, named shops and amenities, ghats, places, bridges and landcover, projected to local metres by `tools/osm/build.mjs` from data downloaded through the Overpass API by `tools/osm/fetch.mjs`. That derived data is under the ODbL too. The J.P. Setu railway uses ten connected OSM ways for the two track alignments and their approaches. Building footprints where OSM has none come from the [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints) (© Microsoft, ODbL 1.0), fetched by `tools/osm/fetch-msb.mjs`; an OSM footprint always takes precedence where both exist. Building heights without a height or `building:levels` tag (and Microsoft footprints without a height estimate), the procedural infill (only used with `?fill=1` or when no footprint data is present) buildings along the real street grid, and shop facades for POIs without a mapped footprint are estimates made by the game. They are not OSM data.

## Compact junctions and signs

The [BSRDCL alignment drawings](https://bsrdcl.bihar.gov.in/Document/Drawing_Volume_III_Part1_Stretch_A_B_C.pdf#page=6) informed local destinations and connectors. The blue [J.P. Ganga Path gantry photographed in Patna](https://navbharattimes.indiatimes.com/state/bihar/patna/7-km-ganga-driveway-digha-sabhyata-dwar-patna-become-a-world-class-tourist-hub-know-what-will-be-special/articleshow/129732005.cms) and the included Digha visual reference informed the new sign and island geometry. The signs are original redraws for the simulation. Roundabout dimensions and approach lengths are adapted to its compact layout.

The original Golghar model uses the profile and height described by [Bihar Tourism](https://tourism.bihar.gov.in/in/en/home/destinations/patna/gol-ghar). The authored Sudha booths reference [Bihar State Milk Co-operative Federation](https://comfed.bihar.gov.in/overview) branding.

## Patna mohalla (city side)
The houses, the facade atlas (windows, grills, shutters, signboards, brick, tin) and the grill texture are procedural, drawn in code (`src/city-atlas.js`, `src/city-houses.js`). The ground blends the CC0 Poly Haven mud textures listed above (`src/city-ground.js`).

## Code

- `lib/addons/GTAOPass.js`, `Pass.js`, `GTAOShader.js`, `PoissonDenoiseShader.js`, `CopyShader.js`, `SimplexNoise.js`: three.js r170 examples (MIT). GTAOPass is patched to accept an external depth buffer without its own normal pass.
## Road realism kit (rx-road)
- Poly Haven (CC0), in `assets/tex/road/` (2k, recompressed; rough maps 1k): asphalt_pit_lane (asphalt aggregate), aerial_asphalt_01 (macro wear, cracks and patches), concrete_wall_008 (barriers, kerbs, viaduct concrete, sign pedestals), dry_ground_01 (median earth). The asphalt shader also reuses coast_sand_01 and the median shader reuses grass_ground.
- Fonts (SIL Open Font License 1.1, licence texts in `assets/fonts/`): Noto Sans Devanagari (Noto Project Authors) and Overpass (Delve Withrington, Dave Bailey, Thomas Jockin), used for the highway signs.
- Lane markings, cracks, patches, sand drifts, kerb paint, road studs, sign faces, weathering and sign steel are procedural (src/realmap/road-look.js, src/realmap/highway-signs.js).
## River water and boats (rx-water)
- `assets/tex/boat/weathered_brown_planks_*` (diffuse, normal GL, roughness, 1k): "Weathered Brown Planks" from Poly Haven (polyhaven.com), CC0. Used for the country boat (naav) hulls.
- `assets/tex/water/ganga_ripples_nor.jpg` is an original tileable wind-ripple normal map made for this project with `tools/water-normal.py` (inverse FFT of a directional wave spectrum).
- The water hyacinth, flotsam and boatmen are built in code.
## House facades (Poly Haven, CC0)
In `assets/tex/houses/` (1k diffuse, GL normal, ARM). They are packed into texture arrays at load (src/house-pbr.js) and applied in world space to the mohalla houses, the far LOD blocks and Golghar:
- painted_plaster_wall by Amal Kumar
- grey_plaster_02 by Rob Tuytel
- red_bricks_04 by Rob Tuytel
- concrete_wall_008 by Dario Barresi and Charlotte Baglioni
- painted_metal_shutter by Dario Barresi, Rico Cilliers and Charlotte Baglioni

The shop names on the facade signboards are made up.
## Ground and vegetation (real map, CC0)
All from [Poly Haven](https://polyhaven.com), CC0 1.0. They are repacked into albedo (AO baked in), normal + roughness, and height JPEGs in `assets/tex/ground/`:
- Ground textures: dirt (Charlotte Baglioni), mud_cracked_dry_riverbed_002 (Dario Barresi, Dimitrios Savva), brown_mud_02 (Rob Tuytel), dense_sand (Dimitrios Savva), damp_beach_sand (Dimitrios Savva), sparse_grass (Amal Kumar), farm_soil (Amal Kumar), withered_grass (Charlotte Baglioni).
- Stone pitching: coral_stone_wall (Dimitrios Savva).
- Trees and shrubs: jacaranda_tree (Rico Cilliers, with guidance from Rob Tuytel). The trunk and limbs were decimated in Blender into `assets/models/neem_wood.glb`. The impostor `assets/tex/trees/neem_imp.png` and the leaf-cluster cards `assets/tex/trees/neem_cards.png` are renders of this model.
- The grass blades, stones, brick pieces, leaves, litter and kans clumps are built in code.

## Environment audio (src/env/audio-*.js)
All ambience is synthesized in the browser with WebAudio; no recordings are used. Rain (roar, drops on road/water/leaves,
car-roof drumming), thunder, wind, birds (house crow, common myna, red-vented bulbul, black kite, rose-ringed parakeets),
crickets, frogs, dog barks, river lapping, oars, traffic hum, horns, bike engines and crowd babble are generated from
noise, oscillators and simple modal/formant models in src/env/audio-synth.js.
- `src/env/astro.js`: sun/moon position, rise/set and moon phase formulas ported from SunCalc by Vladimir Agafonkin (BSD-2-Clause, https://github.com/mourner/suncalc), with rise/set polished by bisection.
- Live weather: Open-Meteo (https://open-meteo.com), free, no key, CC BY 4.0 data. Fetched at runtime in `src/env/live.js`.
