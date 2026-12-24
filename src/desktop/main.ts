// The desktop app: the same page and back end, without a web server. The page
// loads from its own app:// address, which only this window can reach.
import path from 'node:path';
import { app, BrowserWindow, protocol, session, shell } from 'electron';
import { createHandler } from '../server/handler.ts';
import { choices } from '../server/links.ts';
import { Printer } from '../shared/printer.ts';
import { Store } from '../server/store.ts';
import { macFonts } from './fonts.ts';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// Labels made before the app was called Tacky are in this folder.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'label-maker'));
// Not in Apple's sandbox: after a crash its lock stays, and the app would never open again.
// macOS itself does not open an app twice.
if (!process.mas && !app.requestSingleInstanceLock()) app.quit();

let window: BrowserWindow | null = null;
function open() {
  window = new BrowserWindow({ width: 1180, height: 760, minWidth: 720, minHeight: 520, title: 'Tacky' });
  window.on('closed', () => { window = null; });
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', e => { if (!e.url.startsWith('app://label-maker/')) e.preventDefault(); });
  window.loadURL('app://label-maker/');
}

app.on('second-instance', () => { window?.show(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!window) open(); });

// Not a top-level await: Electron only gets ready once this file has finished.
app.whenReady().then(() => {
  const { LABEL_PRINTER, LABEL_PRINTER_MODEL } = process.env;
  const data = process.env.LABEL_DATA || path.join(app.getPath('userData'), 'labels');
  const store = new Store(data), choice = choices(store, LABEL_PRINTER, LABEL_PRINTER_MODEL);
  const handle = createHandler(path.join(import.meta.dirname, 'web'), store, new Printer(choice.find), choice,
    process.platform === 'darwin' ? macFonts : undefined);
  protocol.handle('app', handle);
  // The page needs no browser permissions.
  session.defaultSession.setPermissionRequestHandler((_, _permission, answer) => answer(false));
  open();
});
