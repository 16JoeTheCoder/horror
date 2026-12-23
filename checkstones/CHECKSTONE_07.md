# CHECKSTONE 07: big maps, Camp Mule, grabs, traps, Oakhaven

**Status: see the gate table in `CHECKSTONE_08.md`.** CS07 and CS08 share one gate, one playtest and one pull request.

## Server
- `maps/{mod,dig,flat,pinefall}.rs`: one map builder. Ground is a single height per point; tunnels are covered cuts (`Passage`) that monsters walk through on `height_at`. Shelves bridge the ditch behind a tunnel wall, so nobody drops in where nobody gets out.
- `nav.rs`: 280 m grid, water and opened walls change it while the match runs. `zones.rs`: ten zone kinds with their own echo and sight.
- `grab.rs`: 0.9 s in its hands, 60 damage frees you, ends as saved, downed or dead. Yoink runs for the trees and always ends in the open.
- `vehicle.rs`: Camp Mule. `trip.rs`, `toys.rs`: stumbling, bear traps, the bell, rattling trenches. `story.rs`: seven stages of Oakhaven.

## Client
- `world/{Kit,Zones,Variation,Oakhaven,Water}`, `entities/{Mule,Grab,GrabFace,Traps,Finds}`, `fps/{Hands,GrabView}`, `audio/{Oakhaven,Engine,Speakers,Zones}`, `ui/{Objective,Radio}`.
- Weapons v2 with real iron sights. Aiming narrows the view to 58 degrees and puts the eye behind the rear sight; it was 52 with a flat overlay.

## Differences from the plan
- No second walking level and no footbridge: see `decision.md`.
- Backlog B8 (dropped torch and drag marks after a yoink) is not built.
- Trench wire that slows is not built.
