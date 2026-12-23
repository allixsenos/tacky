// `npm run test:render`: runs render.page.ts in a hidden Electron window.
import { buildSync } from 'esbuild';
import { app, BrowserWindow } from 'electron';

const { outputFiles } = buildSync({ entryPoints: ['tests/render.page.ts'], bundle: true, write: false, format: 'iife' });
setTimeout(() => { console.log('Gave up after 60 seconds.'); app.exit(1); }, 60000);

// Not a top-level await: Electron only gets ready once this file has finished.
app.whenReady().then(async () => {
  app.dock?.hide();
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await window.loadURL('data:text/html,<meta charset=utf-8>');
  await window.webContents.executeJavaScript(outputFiles[0].text + ';0');
  const { checks, failures } = await window.webContents.executeJavaScript('window.result');
  console.log(failures.length ? failures.join('\n') : `All ${checks} drawing checks passed.`);
  app.exit(failures.length ? 1 : 0);
}).catch(e => { console.log(e); app.exit(1); });
