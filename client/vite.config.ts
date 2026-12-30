import { defineConfig, type Plugin } from 'vite';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { readdirSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const gz = promisify(gzip), br = promisify(brotliCompress);

/** Writes .gz and .br siblings; the Rust ServeDir serves them, so the server never compresses at runtime. */
function precompress(): Plugin {
  let out = 'dist';
  return {
    name: 'precompress', apply: 'build',
    configResolved(c) { out = c.build.outDir; },
    async closeBundle() {
      const files: string[] = [], walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(js|css|html|glb|json|wasm)$/.test(f)) files.push(p);
        }
      };
      walk(out);
      // Side by side on zlib's thread pool: brotli at its best takes seconds for the big ones.
      await Promise.all(files.map(async p => {
        const raw = await readFile(p);
        await Promise.all([
          gz(raw, { level: 9 }).then(z => writeFile(p + '.gz', z)),
          br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }).then(z => writeFile(p + '.br', z)),
        ]);
      }));
    },
  };
}

export default defineConfig({
  plugins: [precompress()],
  server: { port: 5173, fs: { allow: ['..'] } },
  // Rapier ships its WASM inlined, so its chunk is large by design.
  build: { target: 'es2022', chunkSizeWarningLimit: 4600, rollupOptions: { output: { manualChunks: (id: string) => id.includes('rapier3d') ? 'rapier' : id.includes('node_modules/three') ? 'three' : undefined } } },
});
