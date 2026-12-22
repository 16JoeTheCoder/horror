// Shared QA harness: boots the real Rust binary serving client/dist and opens GPU-backed pages.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const out = resolve(root, 'client/qa/out');
mkdirSync(out, { recursive: true });

const freePort = () => new Promise(res => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

export async function boot() {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const bin = [process.env.SERVER_BIN, `${root}/server/target/release/horror-server${exe}`, `${root}/server/target/debug/horror-server${exe}`].find(p => p && existsSync(p));
  if (!bin) throw new Error('Build the server first: cargo build --release');
  const port = await freePort();
  const srv = spawn(bin, { env: { ...process.env, PORT: String(port), STATIC_DIR: `${root}/client/dist`, RUST_LOG: 'warn' }, stdio: 'inherit' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) { try { if ((await fetch(`${url}/health`)).ok) break; } catch { if (i > 50) throw new Error('server did not start'); } await new Promise(r => setTimeout(r, 100)); }
  // New headless mode uses the real GPU; the fake device gives WebRTC a beeping microphone.
  const browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  return {
    url, browser, errors,
    /** One isolated player. */
    async page(name, { w = 1280, h = 720, mic = false, hooks = true } = {}) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, permissions: mic ? ['microphone'] : [] });
      const p = await ctx.newPage();
      p.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); else if (m.type() === 'warning' && process.env.VERBOSE) console.log(`${name} warn: ${m.text()}`); });
      p.on('pageerror', e => errors.push(`${name}: PAGEERROR ${e.stack ?? e.message}`));
      await p.goto(`${url}/${hooks ? '?qa=1' : ''}`); await p.waitForFunction(h => h ? window.__game : !document.querySelector('.load'), hooks, { timeout: 30000 });
      await p.fill('[data-qa=name]', name); return p;
    },
    async close() { await browser.close(); srv.kill(); },
  };
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function create(p) { await p.click('[data-qa=create]'); await p.waitForFunction(() => window.__game.mode === 'lobby' && window.__game.snap); return p.textContent('[data-qa=roomcode]'); }
export async function join(p, code) { await p.fill('[data-qa=code]', code); await p.click('[data-qa=join]'); await p.waitForFunction(() => window.__game.mode !== 'menu' && window.__game.snap); }
export async function start(pages) { await pages[0].click('[data-qa=start]'); for (const p of pages) await p.waitForFunction(() => window.__game.mode === 'playing'); }
export const me = p => p.evaluate(() => { const g = window.__game; return g.snap.players.find(q => q.id === g.me); });
export const look = (p, yaw, pitch = 0) => p.evaluate(([y, x]) => { const i = window.__game.input; i.yaw = y; i.pitch = x; }, [yaw, pitch]);
