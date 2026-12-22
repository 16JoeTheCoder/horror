# CHECKSTONE 06 part 1: Building and Camp Endless

**Status: IN PROGRESS.** Server done and tested on `feat/cs06-survival` (stacked on CS05).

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
