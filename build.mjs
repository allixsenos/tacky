// Bundles the page and the back end into dist/.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import pkg from './package.json' with { type: 'json' };

await rm('dist', { recursive: true, force: true });
const version = Date.now().toString(36); // the page compares its own with version.txt and refreshes itself
const changelog = await readFile('CHANGELOG.md', 'utf8');
// "v0.2.0 Dec 24 2026", with the date that the changelog gives for this version.
const released = changelog.split('\n').find(line => line.startsWith(`## [${pkg.version}]`))?.match(/\((\d{4}-\d\d-\d\d)\)/)?.[1];
const release = `v${pkg.version}${released ? ` ${new Date(released).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).replace(',', '')}` : ''}`;
// Only the builds that GitHub makes get this, so tests and copies built by hand are not counted.
// The Mac App Store does not allow a script from the internet: there the page sends the counts.
const store = !!process.env.TACKY_STORE;
if (store && !process.env.UMAMI_WEBSITE) throw new Error('The version for the Mac App Store needs UMAMI_WEBSITE, or it would not ask.');
const umami = process.env.UMAMI_WEBSITE && !store ? `  <script async src="https://cloud.umami.is/script.js" data-website-id="${process.env.UMAMI_WEBSITE}"></script>\n` : '';
const common = { bundle: true, minify: true, logLevel: 'warning' };
// The licences of what ends up in the page: ours, the fonts' and the QR library's.
const fonts = Object.keys(pkg.devDependencies).filter(name => name.startsWith('@fontsource/'));
const licences = [
  ['Tacky', await readFile('LICENSE', 'utf8')],
  ['qrcode-generator', 'Copyright (c) 2009 Kazuhiko Arase\nMIT License, with the same terms as above.'],
  ...await Promise.all(fonts.map(async name => [`Font: ${name.slice(12)}`, await readFile(`node_modules/${name}/LICENSE`, 'utf8')])),
].map(([name, text]) => `${'='.repeat(78)}\n${name}\n${'='.repeat(78)}\n\n${text.trim()}\n`).join('\n');
// The same page twice: `web` talks to the back end, `site` needs none.
for (const outdir of ['dist/web', 'dist/site']) {
  await build({
    ...common, entryPoints: { app: 'src/web/app.ts' }, outdir, format: 'esm', target: 'es2023',
    define: { STANDALONE: String(outdir === 'dist/site'), VERSION: JSON.stringify(version), RELEASE: JSON.stringify(release), CHANGELOG: JSON.stringify(changelog), STORE: JSON.stringify(store ? process.env.UMAMI_WEBSITE ?? '' : ''), PRIVACY: JSON.stringify(await readFile('PRIVACY.md', 'utf8')) },
  });
  await build({
    ...common, entryPoints: { app: 'src/web/app.css' }, outdir, assetNames: 'fonts/[name]-[hash]',
    loader: { '.woff2': 'file', '.woff': 'empty' }, target: ['chrome123', 'firefox128', 'safari17.5'],
  });
  // The version in the address gets a new page past caches that still hold the old files.
  const page = await readFile('src/web/index.html', 'utf8');
  await writeFile(`${outdir}/index.html`, page.replace('"app.js"', `"app.js?v=${version}"`).replace('"app.css"', `"app.css?v=${version}"`).replace('</head>', `${umami}</head>`));
  await writeFile(`${outdir}/version.txt`, version);
  await writeFile(`${outdir}/licences.txt`, licences);
}
await build({
  ...common, minify: false, entryPoints: ['src/server/main.ts'], outfile: 'dist/main.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb'],
});
await build({
  ...common, minify: false, entryPoints: ['src/desktop/main.ts'], outfile: 'dist/desktop.mjs',
  platform: 'node', format: 'esm', target: 'node22', external: ['usb', 'electron'],
});
