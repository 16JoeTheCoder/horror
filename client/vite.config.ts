import { defineConfig, type Plugin } from 'vite';
import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Writes .gz siblings; the Rust ServeDir serves them, so the server never compresses at runtime. */
function precompress(): Plugin {
  let out = 'dist';
  return {
    name: 'precompress', apply: 'build',
    configResolved(c) { out = c.build.outDir; },
    closeBundle() {
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(js|css|html|glb|json|wasm)$/.test(f)) writeFileSync(p + '.gz', gzipSync(readFileSync(p), { level: 9 }));
        }
      };
      walk(out);
    },
  };
}

export default defineConfig({
  plugins: [precompress()],
  server: { port: 5173, fs: { allow: ['..'] } },
  // Rapier ships its WASM inlined, so its chunk is large by design.
  build: { target: 'es2022', chunkSizeWarningLimit: 4600, rollupOptions: { output: { manualChunks: (id: string) => id.includes('rapier3d') ? 'rapier' : id.includes('node_modules/three') ? 'three' : undefined } } },
});
