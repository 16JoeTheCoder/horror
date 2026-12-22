# CHECKSTONE 04: Horror Director, storm, stakes

**Status: DONE.** Branch `feat/cs04-director`, stacked on CS03. Reasons for each choice: `decision.md`.

## Measured (RTX 3060, 1280x720, height of the storm, 35 monsters)
60 fps median, frame time p95 16.7 ms, worst whole frame 56 draw calls (limit 120), 35 shader programs before and after ten flashes. Server and load figures: `qa/cs04_budget.json`.

## Known gaps
- **Nobody has listened to it.** Rain, thunder, score and hum were judged by levels and spectra.
- At 40 m the Brute and Shrieker read as silhouettes in a flash; the Crawler and Lurker are specks.
- Rain is not clipped under roofs. Nothing in the camp needs it yet; indoor maps (CS05) will.
- The flash limit holds per source. Gunfire and lightning together were not measured.
- The director is tuned by simulation only. Real squads decide in playtest gate 1 (CS06).

## Dev keys
`,` lightning, `.` blackout. Over the wire also `storm` (straight to its height) and `drop` (an ammo box ahead, reserve emptied).

Dead Air, Wrong Camera and the death rules already shipped in CS03, by the owner's decision.

## Server
- `director.rs`: calm, build, peak, relax. Owns every spawn. Budgets come from `game_design.json`. Hunts whoever strays, eases off a squad that is down or nearly dry. Blackouts after jams.
- `storm.rs`: weather cycle, lightning, thunder mask, Lightning Rod.
- Mercy ammo: below 18% of a full load, dead hosts drop one magazine per gun. Walk over it.

## Wire
- `env`: `storm` 0..1, `rain` 0..1, `wind` [x, z] in m/s, `tension` 0..1, `blackout`, `masked`.
- Events: `lightning { p, power, delay }` (delay = seconds until the thunder), `rod_hum { target, seconds }`, `blackout { on }`, `pickup { id, by, item: 'ammo' }`.
- `pickups`: full list once a second and on every change, else null.
- `DevKind`: adds `strike`, `blackout`. `calm` stops the director and natural lightning.

## Module contract
```ts
// worker-a
class Sky   { constructor(scene: THREE.Scene); update(env: EnvSnap, camera: THREE.Vector3, dt: number): void }            // world/Sky.ts: clouds
class Storm { constructor(scene: THREE.Scene, forest: Forest);                                                       // world/Storm.ts
  update(env: EnvSnap, camera: THREE.Vector3, dt: number): void;  // rain (one instanced draw), wind in trees and grass
  flash(p: Vec3, power: number): void; readonly light: number }   // 0..1, drives the EXISTING moon light and cine.flash
class Drops { constructor(scene: THREE.Object3D); sync(list: readonly PickupSnap[], dt: number): void }              // world/Drops.ts
Forest.setBlackout(on: boolean): void;                             // campfire and lamps out, torches stay
// worker-b
class StormSfx { constructor(sfx: Sfx); update(env: EnvSnap, dt: number): void; thunder(power: number, delay: number): void } // audio/Storm.ts
class Score    { constructor(sfx: Sfx); update(tension: number, dt: number): void; clear(): void }                           // audio/Score.ts, synthesised
class Lightning { constructor(scene: THREE.Object3D); strike(p: Vec3, power: number): void; update(dt: number): void }       // fx/Lightning.ts
Hud.hum(seconds: number): void;  Hud.blackout(on: boolean): void;
```
**Rules.** No light, material or shader is created or toggled in `visible` during play: warm everything at load, change intensities only. At most 6 more draw calls in the worst frame. Clients never invent a flash.

## Accept
Server criteria: `server/tests/director.rs`, all passing. Client: shader program count equal before and after ten flashes; silhouettes at 40 m in a flash frame; a blackout where a teammate's torch still reads; 60 fps at 720p with storm and horde.
