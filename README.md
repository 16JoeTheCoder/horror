# horror

Co-op comedic-horror FPS for 2 to 5 players: Three.js client, authoritative Rust server (axum + Rapier3D), P2P voice.

```bash
cd client && npm ci && npm run build && cd ..
cargo run --release --manifest-path server/Cargo.toml     # http://localhost:2567
```

Progress and next steps: `checkstones/LATEST.md`. World and tone: `STORY_BIBLE.md`. Release gate: `scripts/verify_checkstone.sh`.
`HANDOFF.md` has the v0.1 module map and deploy steps. The table below covers the character foundation.

| Path | What |
|---|---|
| `client/public/assets/characters/master_rig.glb` | 1.80 m greybox rig, 20 bones, rigid segments, stump caps + bleed emitters, 21 in-place clips |
| `client/public/assets/characters/weapons/*.glb` | `ar_rust`, `pistol_silenced`, `melee_pipe` with `muzzleSocket`, `leftHandGrip`, `flashlightMount`, `magSocket` |
| `client/public/assets/characters/skins/*.glb` | mallcop, nightshift, ranger, chef, exec cosmetic wrappers |
| `client/public/assets/characters/rig_manifest.json` | bones, sockets, clip list (duration, loop, layer, in-place speed), reload events, tri counts |
| `client/src/entities/CharacterAnimController.ts` | upper/lower layering, full-body overrides, quaternion aim pitch, 2-bone left-hand IK, floor clamp, dismemberment |
| `client/src/entities/CharacterSkins.ts` | runtime skin swap onto bone anchors |
| `shared/characters.ts` | 5 squad slots + perks (pure data for client and server) |
| `tools/rig/` | Blender generator (`gen/`) and the QA viewer (`viewer/`) |

## Use in the client

```ts
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharacterAnimController } from './entities/CharacterAnimController';
const rig = await loader.loadAsync('/assets/characters/master_rig.glb');
const body = SkeletonUtils.clone(rig.scene); scene.add(body);
const anim = new CharacterAnimController(body, rig.animations, scene);
anim.setStance('rifle', (await loader.loadAsync('/assets/characters/weapons/ar_rust.glb')).scene);
anim.setLocomotion('run');          // in-place: move the capsule at the clip's manifest speed
anim.setAimPitchDeg(cameraPitchDeg);
anim.update(dt);                    // every frame
```

Rebuild and QA steps are in `SETUP.md`. Decisions are in `decision.md`, progress in `log.md`.
