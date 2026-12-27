import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 单文件离线版：所有脚本、样式内联到一个 html，双击即可打开。
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  define: { __SINGLE_FILE__: 'true' },
  build: { target: 'es2022', outDir: 'dist-single', emptyOutDir: true, assetsInlineLimit: 100_000_000 },
});
