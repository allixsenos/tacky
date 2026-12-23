// Bundles the page and the back end into dist/.
import { cp, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
const common = { bundle: true, minify: true, logLevel: 'warning' };
await build({
  ...common, entryPoints: { app: 'src/web/app.ts' }, outdir: 'dist/web', format: 'esm', target: 'es2023',
});
await build({
  ...common, entryPoints: { app: 'src/web/app.css' }, outdir: 'dist/web', assetNames: 'fonts/[name]-[hash]',
  loader: { '.woff2': 'file', '.woff': 'empty' }, target: 'chrome123',
});
await cp('src/web/index.html', 'dist/web/index.html');
await build({
  ...common, minify: false, entryPoints: ['src/server/main.ts'], outfile: 'dist/main.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb'],
});
await build({
  ...common, minify: false, entryPoints: ['src/desktop/main.ts'], outfile: 'dist/desktop.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb', 'electron'],
});
