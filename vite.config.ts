import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 构建后把产物清单写进 sw.js，让 PWA 首次访问后即可完全离线。 */
function precachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'fb-precache',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files: string[] = [];
      const walk = (d: string, rel: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          const r = rel ? `${rel}/${f}` : f;
          if (statSync(p).isDirectory()) walk(p, r);
          else if (f !== 'sw.js') files.push(r);
        }
      };
      walk(outDir, '');
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8').replace('__PRECACHE__', JSON.stringify(files));
      writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [precachePlugin()],
  build: { target: 'es2022', sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 120000 },
} as never);
