# CHECKSTONE 03: monsters, the Echo Mimic, Dead Air, Wrong Camera

**Status: DONE.** Branch `feat/cs03-monsters`. Every decision and its reason: `decision.md`.

## What is in it
- **Server:** `nav.rs` (1 m grid, cached flow fields, exact push-out), `enemies.rs` (five hosts: senses, states, attacks, limb health), `extra.rs` (The Extra's minute-old path), Dead Air, Wrong Camera, wipe / stage clear / dawn rules, noise under thunder, steady voice noise. An interim spawner that CS04 replaces.
- **Client:** five sculta hosts with procedural animation, everything rigid drawn in batches, live voices out of monsters, the Echo Mimic's voice bank (memory only), monster sounds, Wrong Camera with a settings switch, six-ragdoll cap.
- **Gate:** new `monsters.mjs`; `budget.mjs` with 35 monsters per room; whole-frame draw calls; 60 fps measured in a browser mode that composites on the GPU.

## Measured (RTX 3060, 1280x720)
| | Before CS03 | Now | Limit |
|---|---|---|---|
| Worst whole frame, draw calls | 437 (no monsters) | about 55 (35 monsters) | 120 |
| Frame time p95 with the horde | - | 16.7 ms | 25 ms |
| Server tick p99, 4 rooms | 3.5 ms (no monsters) | 5.0 to 5.8 ms (35 per room) | 8 ms |
| Traffic per player | 127 KB/s | about 200 KB/s | 230 KB/s |

## Known gaps
- **Nobody has listened to it.** Sound was judged by levels and structure only.
- Matriarch and Abomination have stats and sounds but no model (CS08, CS09).
- `MonsterSfx.update` showed a single spike of about 25 ms twice in worker tests. Not reproduced in the gate, cause unknown.
- 28 loose limbs at once cost up to 14 extra draw calls, not broken down further.
- The corpse camera often lies on its side. Kept: it is a body camera on a body.

## Dev keys
`N` next monster, `B` horde, `O` The Extra (needs three players and a minute of walking), `I` wrong camera, `Y` die, `G` stage clear.

## Owner's decisions (they replace MASTER_PLAN where they differ)
- **Death.** Story: no timer. The dead spectate until the stage is cleared, then stand up whole with starter ammo. Everyone down restarts the stage. Survival: back at dawn; everyone down ends the run. `RESPAWN_SEC` is gone.
- **Dead Air and the Wrong Camera hook move here** from CS04.
- **Gate:** hardware GPU at 1280x720 and 60 fps, 0 console and page errors, **under 120 draw calls in the worst frame**, pooled instanced gore, **at most 6 simulated ragdolls**, tick p99 under 8.0 ms with 35 monsters in each of 4 rooms.
- `WebGLRenderer` stays.

## Draw calls: measured before CS03, and why everything is batched
`renderer.info` resets on every `render()`, so the old gate read 1 call (the last fullscreen pass). Counted over a whole frame with `info.autoReset = false`, five players and **no monsters**: 252 looking at the squad, 36 looking away, **437 on fire-shadow frames**. An avatar is about 34 rigid meshes. Budget for the worst frame, everything on screen, 5 players and 35 monsters:

| Part | Calls | Owner |
|---|---|---|
| World, main pass | 24 | A |
| Avatars, weapons, player ragdolls and limbs, main pass | 6 | A (`PartBatch`) |
| Monsters, corpses and gibs, main pass | 6 | A (`MonsterView`) |
| Own torch shadow | 16 | A |
| Fire shadow, all cube faces drawn in one frame | 40 | A |
| Viewmodel | 10 | B |
| Blood, tracers, post | 8 | B |

three 0.170 has `BatchedMesh`, and this browser has `WEBGL_multi_draw`: many different rigid parts, one call.

## Wire (committed, do not change)
- `enemies: EnemySnap[] | null`, null on odd ticks. `PlayerSnap.haunts` = monster id, 0 = none.
- Events `stage { what: 'clear' | 'restart' | 'dawn' }`, `feed_cut { target, source, seconds }`.
- The Extra is a mimic with `phase: 1`; `target` is the player it wears. Unmasked: `phase: 0`.
- `DevKind`: `spawn_<kind>`, `horde`, `clear_enemies`, `calm`, `thunder`, `extra`, `feed_cut`, `die`, `stage_clear`, `dawn`.
- Constants `EXTRA_DELAY_SEC`, `FEED_CUT_SEC`, `FEED_CUT_COOLDOWN`, `WIPE_SEC`, `MAX_LIVE_DOLLS`.
- `client/src/net/MonsterPose.ts` is MAIN's and frozen.

## Module contract
```ts
// worker-a
class PartBatch {                       // entities/PartBatch.ts
  constructor(scene: THREE.Object3D);
  adopt(root: THREE.Object3D): void;    // every mesh below root, now or attached later, is drawn by the batch at its matrixWorld
  release(root: THREE.Object3D): void;
  update(): void;                       // once per frame, after every pose is final, before render
  dispose(): void;
}
class MonsterView {                     // entities/Monsters.ts; poses from entities/MonsterAnim.ts
  static load(): Promise<MonsterAssets>;
  constructor(scene: THREE.Object3D, assets: MonsterAssets);
  sync(poses: readonly MonsterPose[], dt: number): void;            // skips a mimic with phase 1
  anchor(id: number): THREE.Object3D | null;                        // head node, for voices and sounds
  eye(id: number, pos: THREE.Vector3, dir: THREE.Vector3): boolean; // for the Wrong Camera
  detach(id: number): THREE.Object3D | null;                        // dead: posed joint hierarchy in the scene, no meshes
  sever(id: number, limb: string): THREE.Object3D | null;           // one loose joint; limb is a game_design.json name
  release(root: THREE.Object3D): void;                              // stop drawing what detach() or sever() returned
  clear(): void; dispose(): void;
}
class Disguise {                        // entities/Disguise.ts: The Extra as an Avatar, no label, ring or torch
  constructor(scene: THREE.Object3D, assets: CharacterAssets, batch: PartBatch);
  sync(extras: readonly { pose: MonsterPose; worn: PlayerSnap }[], dt: number): void;
  anchor(id: number): THREE.Object3D | null; clear(): void;
}
// worker-b
Interp.monsters(now: number): readonly MonsterPose[];               // pooled, 15 Hz input, survives null lists
class VoiceBank {                       // audio/VoiceBank.ts: last 40 s of speech per teammate, cut on silence, memory only
  attach(id: number, node: AudioNode): void; detach(id: number): void; clear(): void;
  pick(id: number, seed: number): AudioBuffer | null; seconds(id: number): number;
}
class MimicVoice { play(buffer: AudioBuffer | null, at: THREE.Object3D, o: { pitch: number; static: number }): void } // null: synthetic whisper
class MonsterSfx { update(poses: readonly MonsterPose[], listener: THREE.Vector3, dt: number): void;
  event(e: GameEvent, at: THREE.Vector3): void; clear(): void }     // audio/MonsterSfx.ts, at most 8 voices at once
VoiceChat.haunt(id: number, at: THREE.Object3D | null): void;       // Dead Air: moves and roughens that player's live voice; null restores it
RagdollSystem.adopt(root, vel: THREE.Vector3, impulse: Vec3): Ragdoll; // uses root itself, no clone
RagdollSystem.gib(root, impulse: Vec3): void;                       // one free body
RagdollSystem.onAdd / onGone: ((root: THREE.Object3D) => void) | null; // every root it puts into or takes out of the scene
class FeedCut {                         // fx/FeedCut.ts
  enabled: boolean; readonly active: boolean; readonly amount: number; // 0..1 for BodycamPass state `cut`
  start(source: number, seconds: number): void; stop(): void;
  apply(camera: THREE.PerspectiveCamera, eye: { pos: THREE.Vector3; dir: THREE.Vector3 } | null, dt: number): boolean;
}
```
**Joints.** Every node that should become a ragdoll body carries `userData.capsule = { half, r, dy }` (metres, along local Y); hinges add `userData.knee = true`. A body joins the nearest ancestor that has one. The top node is always `hips`. Severed joints are absent from what `detach` returns. JSON limb names map to `head`, `upperArm_l/r`, `thigh_l/r`.

**Live ragdolls:** at most `MAX_LIVE_DOLLS` simulated, players first. The oldest monster freezes in place when a new body needs the slot. Frozen corpses: at most 12, then the oldest goes.

**Never touch `App.ts adapt()`**, and never add or remove a light, material or shader during play: each recompile stutters, and two slow seconds blur the picture. Warm new shaders at load.
