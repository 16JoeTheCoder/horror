# CS17 contracts (frozen by MAIN, phase 0)

Numbers and rules: `CS17_PLAN.md`. Where the two differ, this file wins, because it describes the code.

## Wire (`shared/protocol.ts`)
- `mode: 'zombies_redline'`, `map_id: 'redline_sector9'`. Active when `stage.world?.map_id === 'redline_sector9'`.
- `Snapshot.match.redline: RedlineSnap` (30 Hz): heat, zones, mgs, gear, squad (infected, biter, shove, syringe, hold, burst, laser), counters. Times are **seconds left**, not timestamps.
- `Snapshot.zombies: ZombieSnap[]` at 15 Hz (missing on odd ticks: keep the last, interpolate about 130 ms behind). A dead zombie simply leaves the list; its death is the event `gore` with `dead: true`. `ragdoll_dead` is never sent.
- Events: `gore, bite, cured, turned, mg_shot, claymore, redline`. Existing `interact` events come for every switch, crate, station (`what` = kind, `key` = `med_0`...).
- `RedlineRifle { burst, laser }` is sent by the client whenever B or L changes it; `squad[].burst/laser` is the truth.
- `MatchEnd.redline`: MAIN draws the debrief.
- A turned zombie has `of` = player id whose body it was.

## Ground (`shared/redline.json`, `shared/redline.ts`)
Zones, trench and cave middle lines with floors, offsets of all hardware, camera names, scaling. `spot(zone, side, forward)`, `trench(zone)`, `cave(zone)`. The server builds the same plan: walls, covers, sandbags, console blocks are `world.solids`, doors are `world.breakables`, hardware is `world.interacts` with keys `mg_1..4 med_0..4 ammo_0..4 flood_1..4 clay_1..4 monitor_1..4 console`, landmarks `outpost` (yaw = way of the gun) and `vent`. Trenches are 2 m deep and open, caves 3 m deep under a cover 2.6 m above their floor. Terrain mesh, plain walls and doors, trees and rocks are already drawn by the existing world code from the same `WorldInit`. Use `heightAt` from `client/src/world/terrain.ts`.

## Client hooks (`client/src/zombies/entry.ts`)
App.ts calls `initRedlineClient(stage)` once; it returns the other hooks of `Feature` (`client/src/horror/events/types.ts`): `build, snapshot, event, key, lens, bend, unbend, over`. `updateRedlineClient(dt)` runs every frame, `disposeRedlineClient()` at every change of mode. `over(renderer)` is the anti-clip pass for the bite; `bend/unbend` for its angle.

## Who does what outside `client/src/zombies|gore|world/redline|weapons/redline*|ui/redline*`
MAIN: burst and rate of fire in `FpsController`, standing still and arc limits at the MG, `SecurityDesk` for the outpost monitors, prompts, debrief, tuned values, holding F, all of `server/`. The 12 cameras already work in the existing full-screen desk (`stage.desk`); draw the console and monitor furniture, not the camera pictures.
