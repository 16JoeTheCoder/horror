# CHECKSTONE 06 part 2: Scarify I, darkness and quiet dread

**Status: DONE.** All eleven gates pass, measured below. Source: `SCARIFY_AMENDMENT.md`, amendment 1.

## Server
- `dread.rs`, one mind per player. Quiet = nothing hunting within 24 m, no gunshot within 24 m, not hurt, more than 11 m from the fire, at night.
- Quiet raises fear by up to 0.42 over a minute, 35% less in company. That is what makes a lone player scareable.
- A scare needs 18 s of quiet, fear above 0.45 and no lock; then that player is left alone for 90 to 150 s. Either it comes at once or after a silence pocket of 15 to 25 s, which ends in exactly one `scare`, or in `silence { seconds: 0 }` when something real breaks it. In 12% of pockets the lights go too.
- `perches`: up to 22 branches in camp and Camp Endless, 4.6 m up. A Crawler or Lurker waits there up to 45 s. Somebody within 2.6 m below wakes it: `perch_drop` (bark), 1 s later it falls, aimed at where they stood. Moving on saves you, a shot knocks it down.
- Stalkers walk to a trunk and stand half behind it. Stared at, they freeze; let go after 0.6 s of staring, they run.

## Wire
- Events `scare { target, what, side }`, `silence { target, seconds }`, `perch_drop { id, p }`. Everyone receives them; only `target` reacts, except to `perch_drop`, which everybody sees.
- `EnemySnap.phase`: 1 The Extra, 2 / 3 behind a trunk leaning out to its own left / right, 4 on a perch, 5 falling. On a perch `p` is the branch, not the ground.
- `DevKind`: `hush` (6 s pocket), `perch`, `peek`, `scare_twig|breath|knock|whisper|steps`.

## Module contract
```ts
// worker-a
Forest, Sky, Storm: darkness (below). setDay(k) from part 1 stays warm and clear.
class Perches { constructor(scene); build(w: WorldShape): void; drop(p: Vec3): void; update(dt): void }  // world/Perches.ts: bark and needles, pooled, 1 draw call
MonsterAnim: phase 2/3 (lean out, one hand on the trunk, head tilted), 4 (crouched, knees up, looking down), 5 (falling, limbs wide)
Disguise: The Extra's head stays on the nearest living player, up to 180 degrees, whatever way it walks
Forest.torchStrobe(k: 0..1): the player's own torch at 3 to 6 Hz; with Reduced flashes one slow dim
// worker-b
BodycamPass: crushed blacks, cold grade, mild barrel, edge aberration, grain stronger in the dark, highlight bloom, silhouette(seconds) for lightning
Viewmodel: left elbow bent, hand under the handguard
class PipeArcs { constructor(vm: Viewmodel); set(level: 0..1): void; update(dt): void }                  // fx/PipeArcs.ts, replaces the DOM border
class Dread { constructor(sfx: Sfx, bank: VoiceBank); scare(what, side): void; silence(seconds): void;   // audio/Dread.ts
  bark(p): void; update(dt, camera, feet, moving): void; readonly hush: number }                        // hush 0..1 ducks wind, rain, crickets, score; never breath or steps
VoiceChat / Mimic: Dead Air sits 0.6 m behind the last survivor's neck
Hud: keys only after H, health and ammo small and quiet
```
**Darkness.** Hemisphere and ambient fill down about 70%, sky and fog near black, fog closer, torch hotspot narrower and brighter with hard highlights. Faces, weapons and monsters in the beam read at least as well as before. The campfire stays a safe, readable island. Compare the same spots before and after.
**Photosensitivity.** Reduced flashes removes strobe, silhouette and static.

## Accept
Server: `server/tests/dread.rs`. Client: `scripts/verify/dread.mjs`, criteria in `MASTER_PLAN.md`.

## Built beyond the contract
- `Sfx`: `pulse(me, speed, dt)`, `bpm`, `beat`; gunshots rebuilt in layers (crack, body, low tail, echo from the valley). `ui/Vitals.ts` joins heart and health in one readout. There is no stamina bar.
- `scripts/verify/audio.mjs` renders sounds offline and measures them. It is the eleventh gate.
- `Room::new` builds the camp through `maps::build`: the first match of a room had no perches.
- The camera stops down for its own torch within 6 m of a surface (playtest P1). R pressed up to 0.3 s before a jam clears counts as the next reload.

## Measured
| What | Value |
|---|---|
| Outer woods, before and after | scene 75% darker, screen 83% darker; monsters 12 m away in the beam at least as bright |
| Draw calls, triangles | at most 51 and 451k |
| Tick with 35 monsters and five players | p50 0.88 ms, p99 3.25 ms, worst 6.4 ms; 17.5 MB; 218 KB/s per player |
| Rifle | peak -0.9 dB; 6.3 dB louder than the old shot on the same chain, 5.0 dB louder than what shipped, because digital full scale ends there |
| Low end of the shot | +16 dB |
| Whisper | 15 dB between the ears, stops about 20 ms after you turn |

## Gaps
- Nobody has listened to any of it. The numbers say loud, low and on one side; they do not say frightening.
- Dead Air and remote gunshots with two people in different rooms were not tried.
- The owner's setting for audio in clips does not exist: there are no clips before CS11.
- First-person arms, pistol sights and the pipe are replaced in CS07. The tickets for them are there.
- Playtest: `qa/cs06b/REPORT.md`.
