# CS14 client world (Worker A): where it stopped

Stopped early on the coordinator's word (usage limit). Nothing committed. No server or browser was started.

## Done (type-checks; never run in a browser)
- `client/src/textures/generate.ts`: two new surfaces, `tile` (15 cm glazed tile, grout, cracks) and `plaster` (paint, flakes, hairline cracks). `PbrKind` widened; `KIND` in `textures/triplanar.ts` has both.
- `client/src/textures/kit.ts`: `LAYERS` + `tile`, `plaster`. New `judeMaterial(sway)` (defines `KIT_JUDE`, `KIT_SWAY`) and the uniforms `jude.circuit` (64 floats, 0..1 per lamp circuit) and `jude.time`. In the shader, under KIT_JUDE: lamp light = `vLamp.x * judeCircuit[int(vLamp.y)]` + warm light `vLamp.z * kitLamps.z`; glow line 0 follows the circuit, line 1 = `kitLamps.y` (red strobes), line 2 = `kitLamps.z` (fire, candles). Instanced meshes now get `instanceMatrix` in `vKitP`; under KIT_JUDE they read `aLampI` (vec3 per instance) in place of `aLamp`. KIT_SWAY swings vertices below the origin (hooks, lamps, strip curtains).
- `client/src/world/Kit.ts`: skips `st_jude` (one line in `build`), otherwise it dresses the whole map as a timber village.
- `client/src/world/Breakables.ts`: `paneMaterial` exported, for the booth glass and its `aCrack` radial crack (z = 3 = a big crack).
- `client/src/world/jude/plan.ts` (new): `Plan` class. Rooms from `indoors` with a style (tile morgue, plaster hall, padded, ward, baths, brick boilers, vault, brick basement, ossuary), `roomAt()`, a lamp list on circuits (0 booth + basement bulb, 1..4 floods, 5+ tubes; `wings[w]` lists the tubes from the hub outward, for cascades), `strobes`, and `bake(p, n, room)`, which gives the per-vertex lamp light. `PASSAGES` copies `below()` from st_jude.rs.

## Not started
- `jude/Shell.ts`: merged static geometry (Mold + `judeMaterial()`). The plan: every solid box face takes the skin of the room 0.25 m in front of it, brick outside; tables, beds, tubs and lockers are skipped as props; boilers, furnace, cabinets, transformers, generator, altar, desk, catwalk, rail and steps are dressed to their collider; floors are a heightfield sheet per room and per passage; the frames, drawer bank, CRT housings, camera housings, pipes and strobe heads are added on top. Glass = one InstancedMesh with `paneMaterial()` on `pane_N` and on the cabinet fronts.
- `jude/Props.ts` (InstancedMesh batches with `aLampI`), `jude/Lights.ts` (circuits, cascade cue 1, floods from `lights`, blackout beacons through `kitLight.beacons`/`spin`, a gentle mode with fades, one PointLight added at construction), `jude/Cctv.ts` (two 256x144 targets, a mutex, `shadowMap.autoUpdate=false` during the pass, FogExp2 density raised, far 35, screens hidden in the pass), the StJude.ts wiring, and the two ColdOpen films (`start()` branch on `w.map_id === 'st_jude'`, new `LINES` keys).
- No screenshots, no measurements.

## App.ts
None needed so far. The stub is already wired.

## Commands
- Type check: `cd client && npx tsc --noEmit -p .`. My files are clean. The only errors are TS6138 (unused constructor params) in the untouched `StJude.ts` stub; they go away once StJude uses them.
- Build: `cd client && npx vite build --outDir /tmp/claude-1000/s/197260179669/scratchpad/dist-a14 --emptyOutDir`. Run: `SERVER_BIN=/tmp/claude-1000/s/197260179669/scratchpad/horror-cs14 STATIC_DIR=<dist-a14> DEV_ACTIONS=1` with `client/qa/lib.mjs` `boot()`. No QA script written yet.

## Known problems and notes
- Breakables already draws all shutters (blast doors through the 'blast' model, the gate and bulkhead as roll shutters), doors, windows and drums. Do not draw them again; add only frames and crank wheels.
- Landmarks draws switches and notes but not cranks: crank wheels and the lever are ours to draw.
- Adding two texture layers grows the kit texture array on every map by about 1 MB. Not measured.

Next step: write Shell.ts, then Lights.ts, then wire StJude.build/update, then screenshot once.
