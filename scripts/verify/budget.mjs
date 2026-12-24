// Gate 5. Six active players and 35 hunting monsters per room, two of the rooms full of structures, against the release binary, on two CPUs
// like the VPS. Fails above 256 MB resident, an 8 ms p99 simulation tick or 300 KB/s per player. Usage: budget.mjs [tag] [rooms] [seconds]
// Memory over many matches is the job of server/tests/soak.rs (seconds, exact). With real sockets and clocks: `CPUS=0 P99=16 ENDS=30 node scripts/verify/budget.mjs soak 10 300`.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { root, sleep } from '../../client/qa/lib.mjs';
import { Bot, chaos } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', ROOMS = +(process.argv[3] ?? 4), SECONDS = +(process.argv[4] ?? 20), port = +(process.env.PORT ?? 28571), bin = process.env.BIN ?? `${root}/server/target/release/horror-server`;
const pin = existsSync('/usr/bin/taskset') ? ['taskset', '-c', process.env.CPUS ?? '0,1'] : [];
const [cmd, ...args] = [...pin, bin];
const srv = spawn(cmd, args, { env: { ...process.env, PORT: port, RUST_LOG: 'error', STATIC_DIR: `${root}/client/dist`, DEV_ACTIONS: '1', MAX_ROOMS: `${ROOMS}`, DATA_DIR: process.env.DATA_DIR ?? `${root}/qa/logs/data` }, stdio: 'inherit' });
process.once('exit', () => srv.kill());
const health = () => fetch(`http://127.0.0.1:${port}/health`).then(r => r.json());
for (let i = 0; ; i++) { try { await health(); break; } catch { if (i > 50) throw new Error('server did not start'); await sleep(100); } }

const modes = ['watch', 'survival', 'story2', 'zombies_redline'], bots = [], url = `ws://127.0.0.1:${port}/ws`;
for (let r = 0; r < ROOMS; r++) {
  let code; for (let i = 0; i < 6; i++) { const b = new Bot(url, `L${i}`); b.drive = chaos(i); code = await b.join(code); bots.push(b); }
  const host = bots[r * 6]; host.send({ type: 'LobbySetMode', mode: modes[r % 4] }); host.send({ type: 'LobbyStartMatch' });
}
// Every room stays full: the horde is topped up and the squad kept alive once a second.
let matches = 0; const hosts = bots.filter((_, i) => i % 6 === 0), ends = +(process.env.ENDS ?? 0);
/** A match that is over begins again, so an hour is an hour of matches and not of lobbies. ENDS=n ends each after n seconds. */
const again = () => { for (const b of hosts) if (b.snap?.phase === 'lobby') { b.send({ type: 'LobbyStartMatch' }); b.fresh = true; } else if (b.fresh) { b.fresh = false; matches++; b.send({ type: 'DevAction', kind: 'calm' }); } };
const feed = () => { again(); for (const b of bots) b.send({ type: 'DevAction', kind: 'heal' }); for (const b of hosts) { b.send({ type: 'DevAction', kind: 'stage_clear' }); b.send({ type: 'DevAction', kind: 'horde' }); b.send({ type: 'DevAction', kind: 'fort' }); } };
for (const b of hosts) b.send({ type: 'DevAction', kind: 'calm' });
feed(); await sleep(1500);
for (const b of bots) b.bytes = b.snaps = 0;
const t0 = performance.now(); let rss = 0, early = 0; const crowd = [], forts = [];
while (performance.now() - t0 < SECONDS * 1000) { feed(); if (ends && crowd.length && (crowd.length / ROOMS) % ends === 0) for (const b of hosts) b.send({ type: 'DevAction', kind: 'end' }); await sleep(1000); for (const b of hosts) { crowd.push(b.snap.enemies.length + (b.snap.zombies?.length ?? 0)); if (b.world.mode === 'survival') forts.push(b.snap.structures.length); } const now = (await health()).rss_mb; rss = Math.max(rss, now); if (performance.now() - t0 < SECONDS * 100) early = rss; }
const sum = k => bots.reduce((a, b) => a + b[k], 0), snaps = sum('snaps'), bytes = sum('bytes'), bad = sum('bad'), maxSnap = Math.max(...bots.map(b => b.maxSnap));
const s = (performance.now() - t0) / 1000, h = await health(), rate = snaps / s / ROOMS / 6, monsters = crowd.reduce((a, b) => a + b, 0) / crowd.length, kb = bytes / s / ROOMS / 6 / 1024;
const built = forts.reduce((a, b) => a + b, 0) / Math.max(1, forts.length), report = { tag, rooms: ROOMS, players: ROOMS * 6, monsters_per_room: +monsters.toFixed(1), seconds: +s.toFixed(1), rss_mb: rss, tick_p50_ms: h.tick_p50_ms, tick_p99_ms: h.tick_p99_ms, tick_max_ms: h.tick_max_ms, snapshots_per_sec: +rate.toFixed(1), kb_per_sec_per_player: +kb.toFixed(0), structures_per_fort: +built.toFixed(0), max_snapshot_kb: +(maxSnap / 1024).toFixed(1), bad_frames: bad, matches_begun_again: matches };
writeFileSync(`${root}/qa/${tag}_budget.json`, JSON.stringify(report, null, 2) + '\n');
const ok = rss > 0 && rss < 256 && h.ticks > SECONDS * 20 * ROOMS && h.tick_p99_ms < +(process.env.P99 ?? 8) && (SECONDS < 120 || rss - early < 10) && kb < 300 && monsters > 30 && built > 60 && rate > 27 && bad === 0;
console.log(`BUDGET ${ROOMS} rooms x6 with ${monsters.toFixed(1)} monsters, one of them Sector-9, one a fort of ${built.toFixed(0)}: RSS ${rss} MB (${early} early), tick p50 ${h.tick_p50_ms} p99 ${h.tick_p99_ms} max ${h.tick_max_ms} ms, ${rate.toFixed(1)} snaps/s, ${report.kb_per_sec_per_player} KB/s per player, ${bad} non-finite, ${matches} matches begun again`);
for (const b of bots) b.close(); srv.kill(); process.exit(ok ? 0 : 1);
