// `npx electron tests/usb-status.mjs`, with `npm run site` running: connects to the
// REAL printer through the page and shows what it says. Asks for its state only;
// nothing prints.
import { app, BrowserWindow, session } from 'electron';

setTimeout(() => { console.log('Gave up after 30 seconds.'); app.exit(1); }, 30000);
app.whenReady().then(async () => {
  app.dock?.hide();
  const own = session.fromPartition('usb-status');
  own.on('select-usb-device', (e, details, choose) => { e.preventDefault(); choose(details.deviceList[0]?.deviceId); });
  own.setDevicePermissionHandler(() => true);
  const window = new BrowserWindow({ show: false, webPreferences: { partition: 'usb-status', backgroundThrottling: false } });
  await window.loadURL('http://localhost:5056/');
  console.log(await window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), text = id => document.getElementById(id).textContent;
    await wait(1500);
    if (!text('printer')) { document.getElementById('connect').click(); await wait(300); [...document.querySelectorAll('button')].find(b => b.textContent === 'Choose a USB printer').click(); await wait(4000); }
    return text('printer') || text('message') || 'No printer';
  })()`, true));
  app.exit(0);
}).catch(e => { console.log(e); app.exit(1); });
