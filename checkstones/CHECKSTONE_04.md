# CHECKSTONE 04: Horror Director, storm, stakes

**Status: IN PROGRESS.** Server done and tested on `feat/cs04-director` (stacked on CS03). Client work waits for CS03.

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
**Rules.** No light, material or shader is created or toggled in `visible` during play: warm everything at load, change intensities only. At most 6 more draw calls in the worst frame (CS03 measured 49 of 120). Clients never invent a flash.

## Accept
Server criteria: `server/tests/director.rs`, all passing. Client: shader program count equal before and after ten flashes; silhouettes at 40 m in a flash frame; a blackout where a teammate's torch still reads; 60 fps at 720p with storm and horde.
