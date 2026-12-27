# Platform notes

Facts and traps found while building. "Checked" means it was tried here.

## The printer

- Luka's printer: QL-570, USB `04f9:2028`, usually on the Mac, with a DK-11209 roll (62 × 29 mm die-cut; the roll itself just says "209").
- 300 dpi, 720 pins (90 bytes per line). DK-11209: 696 × 271 printable dots of 732 × 341. The outer 1.5 to 3 mm cannot be printed, so a "whole label" negative keeps a white edge.
- `src/shared/raster.ts` holds the format, `src/shared/rolls.ts` the sizes. The head reads right to left, starting `inset` pins in.
- Checked: output matches `brother_ql` byte for byte for 11 models × 12 rolls, except that we ask for the status separately. `tests/raster.test.ts` keeps the hashes; `testing.md` says how to make them again.
- Newer models (QL-600, 7xxW, 8xx) need an extra "raster mode" command before the reset, and the 800 series a longer reset. Known only from the reference, not tried on those printers.
- Status is a 32-byte packet starting `80 20`. Bytes 8 and 9 are faults, 10 and 17 the roll's width and length in mm (length 0 is continuous), 18 the kind of message.
- **An empty read is normal** while the printer thinks. Keep reading until a deadline.
- A finished label is confirmed when a "printed" message has arrived *and* the printer reports it is ready again.
- Network printers (port 9100) are treated as write-only: "sent", never "confirmed", and "on the network", never "ready". A job that gets nowhere for a minute is given up.
- A USB printer that does not answer the status question gets no label.
- Large black areas are hard on the thermal head, and thermal paper fades in sunlight.

## USB from Node

- The `usb` package (3.x) has a WebUSB-shaped API with prebuilt binaries for macOS and arm64 Linux. It needs `allowAllDevices: true`, and its own `nativeTransferIn`/`nativeTransferOut` for timeouts.
- On Linux the kernel's printer driver holds the port, so it must be detached first.
- **Docker on a Mac cannot reach USB printers.** Options considered: a small bridge program on the Mac that the container reaches over TCP; USB/IP, which needs third-party software on the Mac; or running the container on a Raspberry Pi. Luka uses the plain Node copy instead.

## WebUSB (printing from a page)

- Checked on macOS in Electron 45: a page opened the QL-570, claimed the printing interface and read a correct status, "62 × 29 mm, no faults". The finished page does the same and shows "QL-570 ready". Nothing was printed.
- Chrome and Edge only. Needs https or localhost (on plain http `navigator.usb` does not exist, so the page says to use https), and `requestDevice()` needs a click. Afterwards `getDevices()` returns the printer without asking.
- Windows: Brother's driver usually holds the printer, so expect it to fail. Linux: the kernel driver may do the same. Safari and Firefox do not have WebUSB. The PDF is the way out in all these cases.
- `transferIn()` cannot be given a timeout or cancelled. Reuse a read that is still waiting instead of starting another, or the reply goes to the abandoned one. Closing the device rejects it. `transferOut()` can hang the same way if the printer stops taking data, so `browser.ts` gives it 20 seconds.
- Only one program can hold the printer. We open it only for a print or a status request and close it again. Every version looks for the printer every 5 seconds, but asks for its status only when it is newly found or something was wrong with it, so two copies rarely meet.
- `requestDevice()` throws `NotFoundError` when the person closes the chooser. That is not an error to show.
- A web page cannot open a raw network connection, so network printers always need the back end.

## GitHub Pages

- `dist/site` works there: https, only relative addresses, no back end. Tried on this computer in a `/tacky/` folder with files cached for 10 minutes, as Pages is said to do. The published page works too: on 12-24 it connected to the QL-570 and read its status.
- All project pages of one account share an address (`name.github.io`), so they share IndexedDB, localStorage and the permission to use the printer. An own domain avoids that.
- Needs a public repository, or a paid plan for a private one.

## Mac App Store

- Tried on 12-25 with Electron's `mas` edition in Apple's sandbox: USB (`device.usb`), network printers (`network.client`), saving and the Mac's own fonts through `osascript` all work. Without those two permissions USB and network fail, so the sandbox was really on. Not tried: the windows for saving and opening files.
- **No `requestSingleInstanceLock()` in the sandbox.** After a crash or a forced quit its lock file stays, and the app then closes itself at every start.
- Electron needs `ElectronTeamID` in `Info.plist` and the matching application group, or it crashes at once. The real `mas` target adds the team ID itself.
- To try the sandbox without a provisioning profile: `--mac dir` with `electronDist` set to the unpacked `mas` edition, another `appId`, the store's entitlements, `preAutoEntitlements=false` and the Developer ID. To look inside it needs `network.server` as well, for the debugging port; the store version must not have that.
- `build/after-pack.mjs` takes out what Electron's `Info.plist` says about the camera, the microphone and Bluetooth, in every Mac version. `extendInfo` cannot: it only adds, and `null` makes a broken file.
- Signing the real package takes about 4 minutes. A package signed for the store does not start on this Mac; TestFlight is the way to try it.
- The provisioning profile must be readable for everybody (`chmod 644`) before the build: it is copied into the app as it is, and Apple refuses the upload when only its owner can read it (error 90255).
- Each release goes to TestFlight by itself (`testflight` in `release.yml`). To send one without a release: `gh workflow run release.yml -f testflight=true`. The build number is the number of the workflow run, because Apple takes each one once and every next one must be higher. A package built on a Mac has the version as its number, like 0.6.0, which is lower: Apple refuses those from now on.
- The key for notarization may upload with `altool`, but not change the listing. That takes a key with the role App Manager.
- The store version keeps its labels in its own container. Labels of the other Mac app move with Export and Import.

## Releases

- Pages set up on an empty repository only lets `master` publish. The rule is under the `github-pages` environment.
- A tag made with the workflow's own token does not start other workflows, so the container and the Mac app are built in the same workflow as release-please.
- The container's build stage runs on the building computer's own processor. Only the USB library is fetched for the target (`npm ci --cpu`).
- `overrides` in `package.json` give electron-builder 26 fixed versions of `tar` and `minimatch`. `node-gyp` must move with `tar`: version 12 cannot unpack with `tar` 8. electron-builder 27 asks for the fixed ones itself, so try without the overrides when updating to it. `node-gyp` 13 wants Node 22.22.2, 24.15 or 26: with 22.18 `npm ci` warns, but the install, the build and `npm test` work.

## Browser storage

- IndexedDB stores pictures as Blobs directly; no base64 needed. One table with named values is enough: `state`, `templates`, `image <id>`.
- Browsers may clear a site's storage when space is short, and Safari does it after a week without a visit. `navigator.storage.persist()` asks them not to. Firefox shows a question for it, so it is asked once per visit, on the first save.
- A page that closes cannot wait for IndexedDB or the server: the write may never happen. `localStorage` writes at once, so `app.ts` leaves what is not stored yet there, under `unsaved` and a name for each page, and the next start takes the newest if nothing newer (`at`) is stored. Also checked in the Mac app, by closing its window and by quitting.
- Storage belongs to the exact address, port included. `localhost:5055` and `localhost:5056` share nothing.

## PDF

- At 300 dpi one dot is 0.24 pt, so sizes and places come out exact with three decimals.
- The printable area is centred on the label: 18 dots left and right, 35 above and below on a DK-11209.
- In a 1-bit `DeviceGray` image a 1 is white, the opposite of the printer's dots.
- `CompressionStream('deflate')` gives the zlib format that `FlateDecode` wants (`deflate-raw` does not).
- Do not judge the dots by rendering the page: Poppler draws the picture about one dot too large. Take the picture out with `pdfimages` and compare that.
- `/PrintScaling /None` asks viewers to print at real size. Not all of them listen.

## Themes

- The moving rainbow border needs `@property` for its angle; without it the browser cannot animate a gradient.
- A border drawn with `::before` inside the label would cover it. It is masked so that only the ring outside the label remains.
- White text on Slopstrap's own bright gradient is hard to read, so buttons use darker versions of its three colours.

## Electron

- **Never use a top-level `await app.whenReady()`** in an ES module: Electron is only ready once the module has finished, so it waits for ever. Use `.then()`.
- **Never use `queryLocalFonts()` in Electron:** it often never answers. `src/desktop/fonts.ts` asks macOS through `osascript`, in about 0.2 s. In Chrome it works, with a time limit around it.
- **Signing:** `npm run package:mac` signs ad hoc (`identity: "-"`), which is enough on the Mac that built it. `npm run package:mac:signed` signs with Luka's Developer ID and the hardened runtime and has Apple notarize it, which other people need. It takes the certificate and the key from `CSC_LINK`, `CSC_KEY_PASSWORD` and `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`. GitHub has them as secrets. The certificate is valid until January 2028. The only entitlement is `allow-jit`; USB, the network and the fonts work without more (tried on 12-24). Xcode refused to make the certificate ("only the account holder"), the Apple website did not.
- A fresh build starts slowly the first time, while macOS scans it.
- Only one instance runs per user-data folder. Give a test instance its own `--user-data-dir`.

## Fonts

- Every bundled font covers čćžšđ. Candidates that lacked them were dropped. Check this before adding a font.
- Heavy weights are chosen on purpose: thin strokes fade on thermal paper.
- `hasFont()` compares text widths with a fallback font, so it needs no permission.
- The Windows and Linux stock font names come from memory and were not checked on those systems.
- Apple's fonts may not be redistributed, so they are only offered where they are installed.
- 31 of the 33 bundled font packages are under the SIL Open Font License; Roboto Slab and Special Elite are under Apache 2.0. `build.mjs` collects their licence texts in `licences.txt`; keep that file with anything that contains the fonts.

## Other

- `qrcode-generator` 2.x is Latin-1 unless told otherwise: `draw.ts` sets `qrcode.stringToBytes` to UTF-8.
- Measure text by its ink (`actualBoundingBox*`), not by its advance width, or italics and swashes get cut off.
- `pointercancel` is not `pointerup`. An interrupted drag must not drop the block.
