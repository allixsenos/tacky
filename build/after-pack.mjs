// electron-builder runs this on every Mac app, before it is signed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export default ({ appOutDir, electronPlatformName, packager }) => {
  // The Mac App Store wants the version that asks before it counts, not the one with Umami's script.
  if (electronPlatformName === 'mas' && readFileSync('dist/web/index.html', 'utf8').includes('data-website-id'))
    throw new Error('This page counts without asking. Build the version for the Mac App Store with `npm run package:mas`.');
  // Electron's own Info.plist says that the app wants the camera, the microphone
  // and Bluetooth. Tacky uses none of them.
  const plist = `${appOutDir}/${packager.appInfo.productFilename}.app/Contents/Info.plist`;
  for (const name of ['AudioCapture', 'BluetoothAlways', 'BluetoothPeripheral', 'Camera', 'Microphone'].map(n => `NS${n}UsageDescription`))
    if (readFileSync(plist, 'utf8').includes(`<key>${name}</key>`)) execFileSync('plutil', ['-remove', name, plist]);
};
