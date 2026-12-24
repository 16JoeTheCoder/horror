# CS15 plan: six haunters, comms, weapons, cameras on the whole screen

Contracts are frozen in `shared/` and `server/src/protocol.rs`. Client seams are in `client/src/horror/types.ts`; the registries are wired once and closed.

| Lane | Owns |
|---|---|
| 0 MAIN | `server/`, `shared/`, `scripts/`, `client/qa/`, `App.ts`, `horror/{Haunters,Smoke,types}.ts`, `net/`, the three `registry.ts` |
| 1 | `horror/scares/{driver,confessor,spindle,seamstress}.ts`, `assets/monsters/{confessor,spindle,seamstress}/`, `audio/scares/{master,confessor,spindle,seamstress}.ts`, `world/ColdOpen.ts`, `tools/sculta/haunters/{confessor,spindle,seamstress}*` |
| 2 | `horror/scares/{frame_skip,hollow,warden}.ts`, `assets/monsters/{frame_skip,hollow,warden}/`, `audio/scares/{frame_skip,hollow,warden}.ts`, `audio/{VoiceChat,Walkie,VoiceBank,Synth,Sfx,Storm,World,Zones}.ts`, `ui/{Settings,Spectator}.ts`, `fps/Spectate.ts`, `lobby/`, `tools/sculta/haunters/{frame_skip,hollow,warden}*` |
| 3 | `cctv/`, `lighting/`, `world/` except ColdOpen, `fx/Cctv.ts`, `ui/{Watch,Hud,SquadMap,Objective,Prompt,Labels,Note,Survival,Radio}.ts`, `ui/styles.css`, `fps/{Input,Torch,Viewmodel,FpsController,LockerView,Hands}.ts`, `entities/{Avatar,Locker,Disguise}.ts` |

- [x] Phase 0: contracts, stubs, wiring
- [ ] Lane 0 server
- [ ] Lane 1
- [ ] Lane 2
- [ ] Lane 3
- [ ] Integration, GPU gate, audits, CHECKSTONE_15
Included backlog: S1 S2 S4 S6 M9 M10 M14 M21. Deferred: S3 S5 S7 M1-M8 M11-M13 M15-M20.

Next after CS15 is green and committed: `CS16_PLAN.md` (approved by the owner on 2026-12-24, start without asking).

CS16 lanes go to the same three subagents that built CS15 (by message, never new spawns; owner's order, keeps their context):
- CS16 lane 1 (voice, audio, tape recorder) -> the CS15 lane 2 agent
- CS16 lane 2 (player, fog, universal scares, props) -> the CS15 lane 1 agent
- CS16 lane 3 (St. Jude events, custom night, screens) -> the CS15 lane 3 agent

Verifier and playing agents: Haiku 5.5, effort medium, with very short, targeted checks (owner, 2026-12-24).
