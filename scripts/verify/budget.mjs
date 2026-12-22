// Gate 5. Five active players per room against the release binary, on two CPUs like the VPS.
// Fails above 256 MB resident or a 16 ms p99 simulation tick. Usage: budget.mjs [tag] [rooms] [seconds]
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { root, sleep } from '../../client/qa/lib.mjs';
import { Bot, chaos } from './bot.mjs';

const tag = process.argv[2] ?? 'dev', ROOMS = +(process.argv[3] ?? 4), SECONDS = +(process.argv[4] ?? 20), port = 28571, bin = `${root}/server/target/release/horror-server`;
const pin = existsSync('/usr/bin/taskset') ? ['taskset', '-c', '0,1'] : [];
const [cmd, ...args] = [...pin, bin];
const srv = spawn(cmd, args, { env: { ...process.env, PORT: port, RUST_LOG: 'error', STATIC_DIR: `${root}/client/dist` }, stdio: 'inherit' });
process.once('exit', () => srv.kill());
const health = () => fetch(`http://127.0.0.1:${port}/health`).then(r => r.json());
for (let i = 0; ; i++) { try { await health(); break; } catch { if (i > 50) throw new Error('server did not start'); await sleep(100); } }

const modes = ['story1', 'story2', 'survival'], bots = [], url = `ws://127.0.0.1:${port}/ws`;
for (let r = 0; r < ROOMS; r++) {
  let code; for (let i = 0; i < 5; i++) { const b = new Bot(url, `L${i}`); b.drive = chaos(i); code = await b.join(code); bots.push(b); }
  const host = bots[r * 5]; host.send({ type: 'LobbySetMode', mode: modes[r % 3] }); host.send({ type: 'LobbyStartMatch' });
}
for (const b of bots) b.bytes = b.snaps = 0;
const t0 = performance.now(); let rss = 0;
while (performance.now() - t0 < SECONDS * 1000) { await sleep(1000); rss = Math.max(rss, (await health()).rss_mb); }
const sum = k => bots.reduce((a, b) => a + b[k], 0), snaps = sum('snaps'), bytes = sum('bytes'), bad = sum('bad'), maxSnap = Math.max(...bots.map(b => b.maxSnap));
const s = (performance.now() - t0) / 1000, h = await health(), rate = snaps / s / ROOMS / 5;
const report = { tag, rooms: ROOMS, players: ROOMS * 5, seconds: +s.toFixed(1), rss_mb: rss, tick_p50_ms: h.tick_p50_ms, tick_p99_ms: h.tick_p99_ms, tick_max_ms: h.tick_max_ms, snapshots_per_sec: +rate.toFixed(1), kb_per_sec_per_player: +(bytes / s / ROOMS / 5 / 1024).toFixed(0), max_snapshot_kb: +(maxSnap / 1024).toFixed(1), bad_frames: bad };
writeFileSync(`${root}/qa/${tag}_budget.json`, JSON.stringify(report, null, 2) + '\n');
const ok = rss > 0 && rss < 256 && h.ticks > SECONDS * 20 * ROOMS && h.tick_p99_ms < 16 && rate > 27 && bad === 0;
console.log(`BUDGET ${ROOMS} rooms x5: RSS ${rss} MB, tick p50 ${h.tick_p50_ms} p99 ${h.tick_p99_ms} max ${h.tick_max_ms} ms, ${rate.toFixed(1)} snaps/s, ${report.kb_per_sec_per_player} KB/s per player, ${bad} non-finite`);
for (const b of bots) b.close(); srv.kill(); process.exit(ok ? 0 : 1);
