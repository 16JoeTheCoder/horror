// Shared QA harness: boots the real Rust binary serving client/dist and opens GPU-backed pages.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertHardwareRenderer } from '../../scripts/gdq-render.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const out = resolve(root, 'client/qa/out');
mkdirSync(out, { recursive: true });

const freePort = () => new Promise(res => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

const SOFTWARE = /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render/i;
/** Launch flags per platform, best first. The first set whose WebGL renderer is real hardware wins. */
const GDQ_FLAGS = (process.env.GDQ_CHROMIUM_FLAGS ?? '').split(/\s+/).filter(Boolean);
const BACKENDS = {
  // Under scripts/gdq-render.mjs (GDQ_CLASS=webgl) the §4 hardware flags are tried first.
  // Vulkan last: headless Chromium then composites in software and copies every frame back from the GPU, 8 to 15 ms
  // on the main thread that no player pays. chrome://gpu shows it as "Compositing: Software only".
  linux: [...(GDQ_FLAGS.length ? [GDQ_FLAGS] : []), ['--use-angle=gl-egl'], ['--use-angle=gl'], ['--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface']],
  win32: [...(GDQ_FLAGS.length ? [GDQ_FLAGS] : []), ['--use-angle=d3d11']], darwin: [...(GDQ_FLAGS.length ? [GDQ_FLAGS] : []), ['--use-angle=metal']],
}[process.platform] ?? [];
const hasGpu = process.platform !== 'linux' || ['/dev/nvidia0', '/dev/dri/renderD128', '/dev/dxg'].some(p => existsSync(p));

/** Opens Chromium on the real GPU. Without one it falls back to software, unless REQUIRE_GPU=1. HEADED=1 shows the window. */
export async function launch() {
  const must = process.env.REQUIRE_GPU === '1', tried = [];
  // Cloud containers ship a browser that this Playwright version did not download itself.
  const preset = ['/opt/pw-browsers/chromium'].find(p => existsSync(p));
  for (const flags of [...(hasGpu || must ? BACKENDS : []), ...(must ? [] : [[]])]) {
    let browser;
    try {
      // The fake device gives WebRTC a beeping microphone.
      browser = await chromium.launch({ headless: !process.env.HEADED, ...(preset ? { executablePath: preset } : { channel: 'chromium' }), args: ['--ignore-gpu-blocklist', '--enable-gpu', ...flags, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }); // gdq: runs inside scripts/gdq-render.mjs job
      const p = await browser.newPage();
      let renderer = '';
      try { renderer = await assertHardwareRenderer(p); } catch (e) { if (process.env.GDQ_CLASS === 'webgl') { await p.close(); await browser.close(); throw e; } }
      await p.close(); const hardware = !!renderer && !SOFTWARE.test(renderer);
      if (hardware || (!must && !flags.length)) return { browser, gpu: { renderer: renderer ?? 'none', hardware, flags } };
      tried.push(`${flags.join(' ')} -> ${renderer ?? 'no WebGL 2'}`);
    } catch (e) { tried.push(`${flags.join(' ') || 'default flags'} -> ${e.message.split('\n')[0]}`); if (process.env.GDQ_CLASS === 'webgl') throw e; if (!must && !flags.length) throw e; }
    await browser?.close();
  }
  throw new Error(`REQUIRE_GPU=1, but no launch mode reached a hardware GPU:\n  ${tried.join('\n  ')}\nCheck nvidia-smi and vulkaninfo --summary.`);
}

/** A browser build older than its sources measures yesterday's code. */
function fresh() {
  if (process.env.STATIC_DIR) return;
  const newest = d => Math.max(...readdirSync(d, { withFileTypes: true }).map(e => e.isDirectory() ? newest(`${d}/${e.name}`) : statSync(`${d}/${e.name}`).mtimeMs));
  const built = existsSync(`${root}/client/dist/index.html`) ? statSync(`${root}/client/dist/index.html`).mtimeMs : 0;
  if (Math.max(newest(`${root}/client/src`), newest(`${root}/shared`)) > built) throw new Error('client/dist is older than its sources. Build it first: (cd client && npm run build)');
}

// A profile store of its own: neither the owner's profiles nor what they set on /admin belong in a check.
/** seed pins the world, for checks that measure distances. Without it every room is random. */
export async function boot({ seed } = {}) {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const bin = [process.env.SERVER_BIN, `${root}/server/target/release/horror-server${exe}`, `${root}/server/target/debug/horror-server${exe}`].find(p => p && existsSync(p));
  if (!bin) throw new Error('Build the server first: cargo build --release');
  fresh();
  const { browser, gpu } = await launch(); // first, so a refused GPU leaves no server behind
  const port = await freePort();
  const srv = spawn(bin, { env: { STORY_MAP: 'camp', DATA_DIR: mkdtempSync(`${tmpdir()}/horror-qa-`), ...process.env, PORT: String(port), STATIC_DIR: process.env.STATIC_DIR ?? `${root}/client/dist`, RUST_LOG: 'warn', ...(seed === undefined ? {} : { ROOM_SEED: String(seed) }) }, stdio: 'inherit' });
  process.once('exit', () => srv.kill()); // a check that throws must not leave the server running
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) { try { if ((await fetch(`${url}/health`)).ok) break; } catch { if (i > 50) throw new Error('server did not start'); } await new Promise(r => setTimeout(r, 100)); }
  const errors = [];
  return {
    url, browser, errors, gpu,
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
