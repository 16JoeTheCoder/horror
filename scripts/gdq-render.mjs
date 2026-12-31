#!/usr/bin/env node
// Reference WebGL/Playwright wrapper. Runs a Playwright script inside a gdq gpu job (GDQ_CLASS=webgl,
// never pausable) with the Chromium flags from BUILD_PLAN §4, exported through GDQ_CHROMIUM_FLAGS so
// the script's chromium.launch() uses them. Import assertHardwareRenderer(page) to reject SwiftShader
// and llvmpipe instead of silently accepting software rendering.
//
//   node scripts/gdq-render.mjs scripts/verify/runtime.mjs CS02
//
// Usage inside a Playwright script:
//   import { assertHardwareRenderer } from '../scripts/gdq-render.mjs';
//   const renderer = await assertHardwareRenderer(page);
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CHROMIUM_FLAGS = [
  '--use-gl=angle',
  '--use-angle=gl-egl', // measured about twice as fast as Vulkan for screenshot batches
  '--ignore-gpu-blocklist',
];

const SOFTWARE = /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render/i;
const PROJECT_DEFAULT = process.env.GDQ_PROJECT ?? 'horror';

/** Reads WEBGL_debug_renderer_info from the page and throws on SwiftShader/llvmpipe. Returns the renderer. */
export async function assertHardwareRenderer(page) {
  const info = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    const vendor = gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR);
    return { renderer: String(renderer ?? ''), vendor: String(vendor ?? '') };
  });
  if (!info || !info.renderer) {
    throw new Error('WebGL has no renderer: cannot confirm the NVIDIA/RTX GPU. Re-run through gdq with the §4 Chromium flags.');
  }
  if (SOFTWARE.test(info.renderer) || SOFTWARE.test(info.vendor)) {
    throw new Error(
      `WebGL is using software rendering (${info.renderer} / ${info.vendor}). ` +
        'SwiftShader/llvmpipe is not acceptable: abort, mark the job cpu-reclassify, and fix the Chromium GPU flags ' +
        '(--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist).',
    );
  }
  return info.renderer;
}

function isMain() {
  if (!process.argv[1]) return false;
  return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isMain()) {
  const [script, ...rest] = process.argv.slice(2);
  if (!script) {
    console.error('usage: gdq-render.mjs <playwright-script> [args...]');
    process.exit(2);
  }
  const gdq = process.env.GDQ_BIN || 'gdq';
  const env = {
    ...process.env,
    GDQ_PROJECT: process.env.GDQ_PROJECT || PROJECT_DEFAULT,
    GDQ_CLASS: 'webgl',
    GDQ_PAUSABLE: '0',
    GDQ_CHROMIUM_FLAGS: CHROMIUM_FLAGS.join(' '),
  };
  const r = spawnSync(gdq, ['exec', 'gpu', '--', process.execPath, script, ...rest], { stdio: 'inherit', env });
  if (r.error) {
    console.error(`gdq-render: could not launch gdq: ${r.error.message}`);
    process.exit(1);
  }
  if (r.signal) process.kill(process.pid, r.signal);
  process.exit(r.status ?? 1);
}
