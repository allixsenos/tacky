# Testing

Every change: `npx tsc`, `npm test`, `npm run test:render`, `npm run test:site`, then look at it in a browser on a test copy. The first three can run in parallel; the last one rebuilds `dist/`.

- `npm test`: printer data against stored hashes, status parsing, a printer that fails in several ways, the block tree, label geometry, storage and access rules.
- `npm run test:render`: QR codes scan in all 24 frames, normal and negative, and with text under them; text stays inside its block; the white border of a QR code; frames that leave no room; every roll gives exactly the size the printer expects. The last full run made about 2,000 checks. It gives up after 60 seconds.
- `npm run test:site` (`tests/site.mjs`): uses the version without a back end like a person would. It adds a picture, saves a label, reloads, undoes, connects, prints two copies, saves PDFs, exports, empties the browser and imports. Then it takes the backup to the version with a back end, prints there, and brings a new backup back. `work()` in it is about not losing anything: closing at once, two tabs, saved labels with the same name, a start that fails, a refresh during an import. The dots on the screen must equal those in the print data and in the PDF. Uses free ports, a temporary folder and no real printer.

Electron may print `sandbox_extension_issue_file failed`. It is harmless.

## A test copy that cannot print

Port 5055 is the copy in daily use. Use 5058. Copy `dist/` out of the repo, so that a rebuild does not change it underneath you:

```sh
T=$(mktemp -d) && npm run build && cp -R dist "$T/dist" && ln -s "$PWD/node_modules" "$T/node_modules"
PORT=5058 LABEL_DATA="$T/data" LABEL_PRINTER=tcp://127.0.0.1:9 LABEL_PRINTER_MODEL=QL-570 node "$T/dist/main.mjs"
```

Nothing listens on port 9, so a print fails harmlessly. Stop the copy by its process ID when done. Do not stop anything else on this machine.

To check that a storage change keeps existing work, copy the real data into `$T/data` first. It is in `~/Library/Application Support/label-maker/labels`.

`localhost:5058` and `127.0.0.1:5058` count as two different browsers, which is handy for testing the per-browser IDs.

Chromium refuses some ports, 5060 and 5061 among them (`ERR_UNSAFE_PORT`).

## The pretend USB printer

`tests/fake-usb.cjs` replaces `navigator.usb` before the page loads. It answers like a QL-570 with a 62 × 29 mm roll, confirms each label, and keeps everything it is sent in `window.sent`. Load it as the `preload` of an Electron window with `contextIsolation: false` and `sandbox: false`, as `tests/site.mjs` does. With `?no-usb` in the address it acts like a browser without WebUSB. To try a fault or another roll, change the bytes in `status()`; `platform-notes.md` lists them.

## A pretend network printer

`tests/site.mjs` has one built in. To look at a job by hand, this saves each one it receives. Point `LABEL_PRINTER` at `tcp://127.0.0.1:9199`:

```js
import net from 'node:net';
import { writeFileSync } from 'node:fs';
net.createServer(s => {
  const parts = [];
  s.on('data', d => parts.push(d));
  s.on('end', () => { writeFileSync('job.bin', Buffer.concat(parts)); s.end(); });
}).listen(9199, '127.0.0.1');
```

In the job, each line of dots is `67 00 5a` and 90 bytes, mirrored.

## The packaged Mac app

`tests/mac-app.mjs` starts a packaged app with its own empty data and no reachable printer, and drives it over the Chrome DevTools protocol on port 9350:

```sh
npx electron-builder --mac --dir -c.directories.output="$T/release"   # after npm run build; leaves release/ alone
node tests/mac-app.mjs "$T/release/mac-arm64/Tacky.app"
```

The first start of a new build is slow. The script gives up after 60 seconds and always stops the app.

## WebUSB without printing

With `npm run site` running, `npx electron tests/usb-status.mjs` connects to the **real** printer through the page and shows its state, for example "QL-570 ready". It only asks for the status, so nothing prints. Stop there unless Luka has said go.

For the version with a back end, start a test copy with `LABEL_PRINTER=usb` and ask `curl -s localhost:5058/printer`. Do not click Print in it.

## Making the printer hashes again

Only needed for a new roll or model. In a Python environment with `brother-ql-inventree` and Pillow (used only as a reference, never shipped):

```python
import hashlib
from PIL import Image
from brother_ql.raster import BrotherQLRaster
from brother_ql.conversion import convert
from brother_ql.labels import ALL_LABELS

labels = {l.identifier: l for l in ALL_LABELS}
def pattern(w, h):  # the same as pattern() in tests/raster.test.ts
    im = Image.new('1', (w, h), 1); px = im.load()
    for y in range(h):
        for x in range(w):
            if (x * 7 + y * 13) % 11 < 3 or x < 9 or y < 4: px[x, y] = 0
    return im

model, roll = 'QL-570', '62x29'          # it calls our 38x90 roll "39x90"
w, h = labels[roll].dots_printable
q = BrotherQLRaster(model); q.exception_on_warning = False
data = convert(qlr=q, images=[pattern(w, h or 400)], label=roll, rotate='0', compress=False, cut=True, hq=True)
at = data.index(b'g\x00\x5a')
print(data[:at].hex())                    # the commands
print(hashlib.sha256(data[at:]).hexdigest())  # the dots, as stored in the test
```

Its commands differ from ours in two expected places: it also asks for the status (`1b 69 53`), and it ends with a "no compression" command (`4d 00`).

## In an automated browser

- Focus and blur events do not fire in a background tab or a hidden window. Send a `pointerdown` to a block to select it.
- Do not reload and run a script in the same step; wait for the page first.
- Adding a picture took over a second in a hidden window. Wait for the block to appear, not for a fixed time.
- `capturePage()` of a hidden window can return an old picture.
- After an update, check that the page is really new, for example by comparing `dist/web/app.js` with what the server sends.
