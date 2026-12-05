# Character and vehicle motion

The simulator renders separately from a 60 Hz simulation tick. A rendered frame runs at most three physics ticks, and hidden tabs clear held input and discard accumulated time. Character gait phase advances by collision-resolved travel or turn distance. Standing and moving foot contacts use the sampled clip markers, terrain queries, and distance-limited two-joint IK. Reverse movement samples the gait backwards. The on-foot controller adds acceleration, turn-dependent posture, low steps, stumbling, and crouch transitions to the existing clips.

## Interactions

`src/interactions.js` owns the vehicle reservation and the approach, alignment, reach, opening, seat transfer, closing, and recovery phases. A stopped traffic vehicle is promoted to a playable version with its driver and passenger positions. The driver transfers from the seat to the crowd using the same live rig. Nearby geometry, traffic, and pedestrians can block the approach. Escape cancels before the transfer begins. Once the body is committed, a blocked exit returns the character toward the seat with continuous motion.

The Scorpio Classic and Fortuner use complete Blender-rigged front assemblies on both detail levels. The meshes, window and pulls share one rigid hinge; the sill and fixed pillars stay on the body. `src/door.js` owns the hinge angle and the closed, opening, open and closing states. The sequencer requires the hand to acquire a handle before it releases the latch, then advances on the hinge endpoint. The rig holds the opening until the actor clears the aperture. If a cabin door can no longer move, it rests at the last safe angle. Other sealed vehicle models remain driveable and report unavailable entry or exit. Auto-rickshaws and two-wheelers retain their own entry profiles.

Near falls blend authored full-body clips with constrained limb endpoints, damped momentum, and ground contact. Recovery uses the available get-up clip. The hips and torso remain animation-driven. This is an active-ragdoll approximation with a single authored recovery clip. Each vehicle family uses the available rig and procedural seat motion. These transfers do not include vehicle-specific motion capture or full-body collision against individual dashboard and cabin meshes, so detailed cabin and hand contacts still need model-by-model tuning.

## Animation assets

The motion pack uses the existing retargeted animations in [CREDITS.md](../CREDITS.md). `src/retarget.js` maps supported Mixamo and Quaternius bone names into each character's world-space rest orientation, then writes parent-local, in-place transforms. `tools/bake-crowd-motion.html` builds the compact runtime pack. There are no added external assets or runtime physics dependencies. If the motion pack fails twice, the browser generates idle, walk, run, and seated clips from each available rig. Combat and motion-captured reactions require the normal pack.

## Reproduction

Open [interaction tests](http://localhost:5330/tools/interaction-test.html) for blocked and already-open doors, interrupted exits, occupied-driver handoff, Fortuner interaction, bike righting, or the 50-cycle stress run. The stress run mixes repeated inputs, cancellations and low render rates. It checks hand error, door and actor state, and the release of vehicle reservations.

Press **F3** in game or add `?inspect=1` to see the skeleton, planted feet, door handles, seat and hinge anchors, nearby NPC states, animation blend weights, frame and CPU time, and GPU timing when supported by WebGL. `motion=0` reduces camera movement, `shake=0` disables camera shake, and `interactCam=1` enables optional interaction framing. The game honors the browser's reduced-motion setting.

The two marked crossing fixtures are on compact-map access spurs. Pedestrians wait at the shoulder and check approach speeds before crossing. The real-scale map keeps its source road layout.
