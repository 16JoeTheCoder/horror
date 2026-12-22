// Server load: fills ROOMS rooms with 5 active players each and reports CPU and memory of the Rust process.
import { spawn, execFileSync } from 'node:child_process';
import { root, sleep } from './lib.mjs';
const ROOMS = +(process.argv[2] ?? 8), win = process.platform === 'win32', port = 28567;
const srv = spawn(`${root}/server/target/release/horror-server${win ? '.exe' : ''}`, { env: { ...process.env, PORT: port, RUST_LOG: 'error', MAX_ROOMS: '64' }, stdio: 'inherit' }); await sleep(600);
const usage = () => win ? execFileSync('powershell', ['-NoProfile', '-c', `$p=Get-Process -Id ${srv.pid}; "$($p.CPU) $([int]($p.WorkingSet64/1MB)) $([int]($p.PeakWorkingSet64/1MB))"`]).toString().trim().split(' ').map(v => +v.replace(',', '.')) : [0, +execFileSync('ps', ['-o', 'rss=', '-p', srv.pid]) / 1024, 0];
let bytes = 0, snaps = 0; const all = [];
const client = (code, i) => new Promise(res => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); let seq = 0; all.push(ws);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'JoinRoom', room_code: code, auth_id: `load-${Math.random().toString(36).slice(2)}-xx`, name: `L${i}` }));
  ws.onmessage = e => { bytes += e.data.length; if (e.data.startsWith('{"type":"WorldInit"')) { res([ws, JSON.parse(e.data).room_code]); } else if (e.data.startsWith('{"type":"Snapshot"')) { snaps++; const t = seq++ / 30; ws.send(JSON.stringify({ type: 'InputFrame', seq, move_z: 1, move_x: Math.sin(t), yaw: t * 0.6 + i, pitch: 0, sprint: true, jump: seq % 60 === 0, fire: true, reload: seq % 40 < 27, roll_dir: seq % 90 === 0 ? 1 : 0, weapon_slot: 1 })); } };
});
for (let r = 0; r < ROOMS; r++) { const [host, code] = await client(undefined, 0); await Promise.all([1, 2, 3, 4].map(i => client(code, i))); host.send('{"type":"LobbyStartMatch"}'); }
await sleep(2000); const [c0] = usage(); bytes = snaps = 0; const t0 = performance.now(); await sleep(12000); const s = (performance.now() - t0) / 1000, [c1, mem, peak] = usage();
console.log(`${ROOMS} rooms, ${ROOMS * 5} players: CPU ${(100 * (c1 - c0) / s).toFixed(1)}% of one core, ${mem} MB (peak ${peak} MB), ${(snaps / s / ROOMS / 5).toFixed(1)} snapshots/s per player, ${(bytes / s / ROOMS / 5 / 1024).toFixed(0)} KB/s per player`);
for (const w of all) w.close(); srv.kill(); process.exit(0);
