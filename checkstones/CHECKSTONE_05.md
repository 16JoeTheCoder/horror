# CHECKSTONE 05: Carry, interact, destroy, load maps

**Status: DONE.** Branch `feat/cs05-interact`, stacked on CS04. Reasons for each choice: `decision.md`.

## Measured (RTX 3060, 1280x720, Pinefall, storm, 35 monsters, 60 pieces of debris)
60 fps median, frame time p95 16.8 ms, worst whole frame 42 draw calls (limit 120). Pinefall loads in 0.3 s. Five map swaps leave no geometry behind. Server figures: `qa/cs05_budget.json`.

## Known gaps
- **Nobody has listened to the new sounds.**
- Leaning on a door while it breaks costs one correction of about 0.3 m (0.7 m at a sprint with 80 ms of lag). It glides.
- The prompt guesses whether the squad has a fuse; with several fuses of one key it can be wrong. The server is not.
- Shelves are not solid. Lamp shadows show buildings and trees, not players or monsters.
- The help list on the right now runs into the ammo counter. CS06 part 2 hides it by default.

## Dev keys
`[` lose a leg, `]` other map, `;` stage clear (was `G`, which is carry).

## Server
- `maps/`: a map is a `WorldData` made by a builder. Size, grid and zones come from `game_design.json`. `Room::start_on(map)` swaps maps in a running room; every match starts and ends in camp until CS08.
- `maps/pinefall.rs`: first stone of Pinefall: terrain, woods, ranger cabin, generator shed. The story comes in CS08.
- `breakables.rs`: door 90 hp, window 20, fuse box 60, floodlight 45. Bullets, pipe and monsters damage them. Windows stop bodies and bullets, not eyes.
- `interact.rs`: F uses the nearest thing in front within `INTERACT_RANGE`, never through a wall, never while a teammate in reach needs reviving. A fuse slot needs the fuse.
- **Doors open and shut with F.** `BreakableSnap.on` = open for a door. It never shuts on a body, and monsters cannot open it.
- `carry.rs`: G hoists a teammate who is down or has lost a leg. Carrier: 0.75 speed, pistol only, no roll, no jump, no reviving. A rider with one leg can shoot and climb down with G.
- Monsters path through doors as if open, then have to beat them down. **Houses stand square to the 1 m grid with doorways on cell centres.**

## Wire
- `WorldInit`: `map_id`, `solids`, `landmarks`, `breakables`, `interacts`, `indoors` are now real. The campfire is landmark `campfire`; its collider is a solid.
- `breakables` and `used`: full list once a second and on every change, else null. `BreakableSnap.hp` is a share, 0 = broken.
- Events: `breakable_hit { id, p, impulse, broken }`, `carry { by, target, on }`, `interact { id, by, what, key }`. `impact.surface` now also `wood`, `metal`.
- `DevKind`: adds `legless`, `map_camp`, `map_pinefall`.

## Client seams (MAIN, done)
`Physics` builds `solids` and `breakables`, `setBreakable(id, whole)`, `syncBreakables(list)`. `Predictor` knows `held`, `loaded`, `speedMult`. `FpsController.ride` is where a carried player's feet are drawn. App rebuilds everything when `map_id` changes.

## Module contract
```ts
// worker-a
class Landmarks { constructor(scene: THREE.Object3D); build(w: WorldShape): void;             // world/Landmarks.ts
  sync(used: readonly number[]): void;                     // a used fuse is gone from its place, a used slot shows it
  update(dt: number): void }                               // buildings from box solids, furniture, interactables
class Breakables { constructor(scene: THREE.Object3D); build(w: WorldShape): void;            // world/Breakables.ts
  sync(list: readonly BreakableSnap[]): void; hit(id: number, p: Vec3): void;                 // shudder, cracks by share of hp
  shatter(id: number): void; update(dt: number, camera: THREE.Vector3): void }                // gone at once; floodlights light up when on
type Shard = { mat: 'timber' | 'glass' | 'metal'; half: Vec3; at: Vec3 };                     // local to the breakable, origin bottom centre
const SHARDS: (b: BreakableInit) => Shard[];  function shardMesh(mat: Shard['mat'], count: number): THREE.InstancedMesh; // unit cube space
Forest.build(w): fire, soil and grass follow landmark `campfire` and `indoors`; no fire on a map without one
Storm.roofs(list: readonly IndoorInit[]): void;            // no rain inside
Avatar.carry(as: 'carrier' | 'rider' | null): void;        // poses, for everyone but the local player
// worker-b
class Debris { constructor(phys: Physics, scene: THREE.Object3D);                             // physics/Debris.ts
  burst(b: BreakableInit, impulse: Vec3): void; update(dt: number): void; dispose(): void }   // <= 60 bodies, gone after 8 s
function reach(w: WorldInit, used: readonly number[], doors: readonly BreakableSnap[], me: PlayerSnap, eye: THREE.Vector3, look: THREE.Vector3, phys: Physics, all: readonly PlayerSnap[]): Reach[]; // fps/Reach.ts, at most one for F and one for G
type Reach = { act: 'revive' | 'carry' | 'drop' | 'climb'; id: number } | { act: 'use'; at: InteractInit };  // same rules and order as interact.rs and carry.rs
class CarryView { constructor(vm: Viewmodel); update(me: PlayerSnap, rider: PlayerSnap | null, dt: number): void }   // fps/CarryView.ts, what the carrier sees
class Prompt { readonly root: HTMLElement; set(r: readonly Reach[], name: (id: number) => string): void }            // ui/Prompt.ts, may show F and G together
class Note { readonly root: HTMLElement; open(key: string): void; close(): void; readonly shown: boolean }           // ui/Note.ts, text from game_design.json
class WorldSfx { constructor(sfx: Sfx); event(e: GameEvent, at: THREE.Vector3): void }        // audio/World.ts: wood, glass, metal, hoist, switch, fuse, paper, radio
```
**Rules.** Nothing is created, removed or toggled by `visible` in a way that compiles a shader or changes the light count during play. Floodlights share a fixed pool of 2 lights, present from load. At most 10 more draw calls in the worst frame, debris included.

## Accept
Server: `server/tests/interact.rs`. Client: `scripts/verify/world.mjs`: prediction never snaps while carried, a broken door costs at most one correction over 0.3 m, both maps load in one room, 60 fps at 720p on Pinefall with 35 monsters and 60 pieces of debris.
