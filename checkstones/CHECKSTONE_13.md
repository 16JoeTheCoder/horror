# CHECKSTONE 13: Opening films and release

**Status: DONE, with the gate of CS14. Going live is done by the owner's deployment agent: `HANDOFF.md`.**

- Two films for each map, about 30 s, out of the map itself; no video files. The server holds everybody for `OPENING_SEC`, so nobody is hunted while they watch; the last 12 s belong to the squad. Somebody who joins later goes straight into the match.
- `budget.mjs soak <rooms> <seconds>`: the long run. `HANDOFF.md`: health, rollback, volume.

## Measured
At most 64 draw calls and 390k triangles in a film, no shader compiled; every flight clear of walls, trees and ground on four seeds.
