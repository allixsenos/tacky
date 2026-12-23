// Asks macOS for its font families. The page's own queryLocalFonts() often
// never answers inside Electron, and this takes a fifth of a second.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Font } from '../web/fonts.ts';

// Each family member lists its weight third; 8 to 10 is bold.
const SCRIPT = `
ObjC.import('AppKit');
const m = $.NSFontManager.sharedFontManager;
JSON.stringify(ObjC.deepUnwrap(m.availableFontFamilies).map(family => ({
  family,
  weight: ObjC.deepUnwrap(m.availableMembersOfFontFamily(family)).some(x => x[2] >= 8 && x[2] <= 10) ? 700 : 400,
})));`;

export async function macFonts(): Promise<Font[]> {
  const { stdout } = await promisify(execFile)('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT], { timeout: 10000, maxBuffer: 4e6 });
  return JSON.parse(stdout);
}
