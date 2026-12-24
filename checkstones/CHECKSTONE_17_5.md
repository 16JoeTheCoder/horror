# CS17.5: contact shadows at half resolution

Gate: `REQUIRE_GPU=1 scripts/verify_checkstone.sh CS17_5`, exit 0 on 2026-12-24. Only the client changed; `server/` and `shared/` did not.

## What is in
- `client/src/fps/ContactShadows.ts`: N8AO 2.1.2 (CC0) inside the bodycam pass. The camera, the exposure, the tone curve, the sharpening and the dithering are as they were.
- **The scene is drawn once.** N8AO on its own draws into a target without antialiasing and then draws what is transparent twice more. Here an empty mesh stands first in the list of transparent things: when its turn comes, everything solid is there, the depth is handed over, and the shadow is multiplied into the HDR target. No copy, no clamp.
- **Without shadows by that order**: torch beams, laser, mist, blood in the air, sky, the gun, the faces of the scares, and every camera screen. What the fog has swallowed is not in the depth either.
- Settings, "Contact shadows": Off, Low (default), Medium. Both are half resolution. Off frees all its textures and shaders.
- For checks: `__qaAoMode('Combined' | 'Split' | 'AO' | 'No AO')`, `__qaAoStats()`. In "Split" the left half is the picture without.

| | samples | denoiser | radius | falloff | intensity | gamma |
|---|---|---|---|---|---|---|
| Low | 16 | 4 | 1.6 m | 0.65 | 2.2 | off |
| Medium | 16 | 8 | 1.6 m | 0.65 | 2.2 | off |

**One number more than the order asked for**: `biasOffset = 0.12`. With the ordered values alone the bunker lost 7.3% of its light and the trench 5.7%, over the limit of 5%. The offset takes the shadow off flat walls and leaves it in the corners, so intensity stays at 2.2.

## Numbers
Same frozen frame without and with, 1280x720, RTX 3060, graphics time by timer query.

| place | light (0 to 255) | change | graphics time, ms | more, ms | draw calls | triangles |
|---|---|---|---|---|---|---|
| bunker | 50.57 to 48.18 | -4.72% | 2.15 to 2.57 | +0.42 | 45 to 52 | 256k |
| trench | 29.73 to 28.64 | -3.69% | 1.66 to 2.00 | +0.34 | 40 to 47 | 182k |
| horde | 37.61 to 37.02 | -1.55% | 3.06 to 3.54 | +0.48 | 53 to 60 | 428k |
| autopsy hall | 78.11 to 77.24 | -1.11% | 3.20 to 3.72 | +0.52 | 48 to 55 | 225k |
| the ward | 88.78 to 88.13 | -0.73% | 2.26 to 2.67 | +0.41 | 36 to 43 | 150k |
| long corridor | 120.79 to 117.60 | -2.64% | 2.25 to 2.66 | +0.41 | 38 to 45 | 157k |
| Blackwater, the town | 37.38 to 37.19 | -0.50% | 1.91 to 2.24 | +0.33 | 34 to 41 | 92k |
| Blackwater, the canyon | 34.68 to 34.04 | -1.86% | 1.70 to 1.98 | +0.28 | 29 to 36 | 146k |
| Pinefall, the clearing | 33.36 to 33.06 | -0.88% | 2.52 to 2.96 | +0.44 | 42 to 49 | 316k |

Sector-9 with 35 zombies: 16.7 ms median, 16.8 ms p95, at most 60 draw calls (limit 120) and 515k triangles (limit 600k), as before. Most draw calls anywhere: 110, siege with fort and storm (103 before).
`beautyHalfFloat` true, `gammaCorrection` false, values up to 37 in the HDR target with a muzzle flash. No console error, no warning.

## Found on the way
- The first run of the gate failed on one check: "nothing moves you" in the lift of Blackwater counted one correction of the movement prediction. It is older than this checkstone: ten runs of the lift, five on each build, on a busy machine gave 9 corrections before and 3 after. The body moved 0 m. The second run passed and the check is as strict as it was, so it can fail again until the cause is found.

## Not checked
- Graphics cards weaker than an RTX 3060, Firefox, Safari. Without 32-bit float targets the shadows stay off by themselves.
- Light and time of Medium. It differs from Low only in the denoiser.
- The bundle grew by 209 KB before compression: N8AO brings its neural denoisers along, unused.
