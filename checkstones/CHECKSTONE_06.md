# CHECKSTONE 06 part 1: Building and Camp Endless

**Status: DONE, 2026-12-22.** `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS06` exits 0, nine gates. Branch `feat/cs06-survival`, stacked on CS05. Part 2 (Scarify I) is `CHECKSTONE_06B.md`.

## Measured (RTX 3060, 1280x720)
| What | Limit | Result |
|---|---|---|
| Server tick p99, 4 rooms of 5, 34 monsters each, two rooms with 80 structures | 8 ms | 5.4 ms (2.9 to 5.4 over 4 runs, 14.4 at first) |
| Memory, traffic per player | 256 MB, 256 KB/s | 17.6 MB, 218 KB/s |
| Siege with a full fort, horde and storm | 60 fps, 120 draw calls | 60 fps, worst 62 |
| Ghost and server on 200 wishes | all agree | 0 differ |
| Prediction corrections on a 22 s walk, three walks | | 0 (3 per walk before) |
| Deepest monster inside a player, 16 worlds | 3 cm | 1 cm |

## Engine changes later work must know
- **Level ground is a plane.** Where the terrain is exactly 0 within a grid cell, players query `G_LEVEL` and stand on a half-space instead of the terrain mesh. Client: `Physics.level`. Never use a wide box for this: the shape cast drifts by centimetres.
- **Path floods are spread over ticks** (`CELLS_PER_TICK`). A new goal borrows the nearest old field for a few ticks. Oldest request first.
- **A body pressed against a wall belongs to the cell on its own side** (`Nav::own_cell`). Before, monsters could aim for a cell behind the wall and scrape there for ever.
- **Walking into a watch platform climbs it**, from any side.
- **Big solids** (wreck, tyres, digger, block, woodpile) are in `maps/endless.rs`; `world/Endless.ts` draws the model whose half size matches. Scrap never lies out of reach: 30 worlds tested.
- Dev actions: `fort` (80 structures), `scrap`, `skip`. The downed may still `skip`.
- The browser checks refuse a `client/dist` older than its sources.

## Not tested, known gaps
- Nobody has listened to the new sounds, and nobody has played a whole night by hand. Playtest gate 1 and the staging deploy need people.
- 80 ms latency is tested, jitter is not.
- The platform has no visible ladder yet, and text at the bottom centre sits close together. Both are in part 2.
- While somebody is thrown into a crowd, bodies may overlap for up to 3 ticks.

## Server
- `build.rs`: the client proposes, `check` decides. Order of refusals: hands busy, limit, scrap, range, slope, opening, blocked. `settle` puts a wish on the 0.5 m grid, on the ground, in 15 degree turns; boards jump into the nearest doorway within 1.2 m.
- Half the price comes back on demolish, times the health left. Anyone in reach may demolish.
- Spikes bite twice a second and wear out. A bench mends structures within 8 m and hands out a magazine per gun every 12 s to somebody standing at it.
- `survival.rs`: day (60 to 45 s), night (150 to 270 s), 12 nights. A night has a purse, `budget_base + night * budget_per_night`, scaled by squad, spent over the first 88% of it. It ends early when everything is dead. Dawn burns the rest and brings the dead back.
- Scrap: 12 to start, piles every morning at the cabins, scrapyard and quarry, 1 or 2 per kill. F at the campfire gives all you carry towards the next tier; tiers heal within 8 m.
- Structures cost a path up to 12 m of detour. Monsters use a gap if there is one and otherwise break what is in the way. The Brute does triple damage to them.
- Until CS08 and CS09, boss nights (3, 6, 9, 12) bring 1, 2, 3, 4 Brutes.

## Wire
- `Build { kind, p, yaw }`, `Demolish { id }`: survival only. A refused wish gets no answer.
- `structures`: full list once a second and on every change, else null. `hp` is a share.
- `match`: `stage` 'day' or 'night', `timer`, `night` (by day the one that is coming), `campfire` 0..3, `progress` / `goal` = scrap given / needed for the next tier, `enemies_left`.
- Events: `structure_built`, `structure_hit { destroyed, build }`, `wave { night, day }`, `pickup` with `scrap`.
- `pickups` now also `scrap`. `DevKind`: adds `scrap` (50 pieces) and `skip` (end this day or night).

## Module contract
```ts
// worker-a
class Structures { constructor(scene: THREE.Object3D); sync(list: readonly StructureSnap[]): void; hit(id: number): void;   // world/Structures.ts, one instanced draw per kind
  update(dt: number, camera: THREE.Vector3): void; ghost(kind: BuildKind): THREE.BufferGeometry }                           // damage reads in thirds; floodlight towers share the 2 pooled lights
class Endless { constructor(scene: THREE.Object3D); build(w: WorldShape): void; setTier(tier: number): void }               // world/Endless.ts: scrapyard, quarry, campfire tiers
Drops.sync: draws `scrap` piles as well
// worker-b
function plan(kind, p, yaw, ctx): { at: Vec3; yaw: number; no: Refusal | null };   // build/Rules.ts, the same rules as build.rs
class Ghost { constructor(scene, structures: Structures); show(kind, plan): void; hide(): void }                             // build/Ghost.ts, red with a reason
class BuildMode { constructor(input: Input, net: Net, ghost: Ghost); update(...): void; readonly active: boolean }           // build/BuildMode.ts: B opens, wheel or 1 to 6 picks, R turns, click places, X demolishes
class SurvivalHud { readonly root: HTMLElement; update(m: MatchSnap, me: PlayerSnap): void; wave(night: number, day: boolean): void }  // ui/Survival.ts
Lobby: the host picks Story or Camp Endless (`LobbySetMode`)
Debris.structure(kind, p, yaw, impulse): void;   WorldSfx: hammer, splinter, dusk and dawn cues
```

## Accept
Server: `server/tests/survival.rs`. Client: `scripts/verify/survival.mjs`: ghost and server agree on 200 wishes, a browser player builds, survives night 1 and sees day 2, 60 fps with 80 structures and 35 monsters, under 120 draw calls.
