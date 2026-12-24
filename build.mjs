// Bundles the page and the back end into dist/.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
const version = Date.now().toString(36); // the page compares its own with version.txt and refreshes itself
const common = { bundle: true, minify: true, logLevel: 'warning' };
// The same page twice: `web` talks to the back end, `site` needs none.
for (const outdir of ['dist/web', 'dist/site']) {
  await build({
    ...common, entryPoints: { app: 'src/web/app.ts' }, outdir, format: 'esm', target: 'es2023',
    define: { STANDALONE: String(outdir === 'dist/site'), VERSION: JSON.stringify(version) },
  });
  await build({
    ...common, entryPoints: { app: 'src/web/app.css' }, outdir, assetNames: 'fonts/[name]-[hash]',
    loader: { '.woff2': 'file', '.woff': 'empty' }, target: ['chrome123', 'firefox128', 'safari17.5'],
  });
  // The version in the address gets a new page past caches that still hold the old files.
  const page = await readFile('src/web/index.html', 'utf8');
  await writeFile(`${outdir}/index.html`, page.replace('"app.js"', `"app.js?v=${version}"`).replace('"app.css"', `"app.css?v=${version}"`));
  await writeFile(`${outdir}/version.txt`, version);
}
await build({
  ...common, minify: false, entryPoints: ['src/server/main.ts'], outfile: 'dist/main.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb'],
});
await build({
  ...common, minify: false, entryPoints: ['src/desktop/main.ts'], outfile: 'dist/desktop.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb', 'electron'],
});
