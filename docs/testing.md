# Testing

Every change: `npx tsc`, `npm test`, `npm run test:render`, then look at it in a browser on a test copy. The three can run in parallel.

- `npm test`: printer data against stored hashes, status parsing, the block tree, label geometry, storage and access rules.
- `npm run test:render`: QR codes scan in all 23 frames, normal and negative, and with text under them; text stays inside its block; every roll gives exactly the size the printer expects. The last full run, at commit `8b7285e`, made 488 checks. It gives up after 60 seconds.

## A test copy that cannot print

Port 5055 is the copy in daily use. Use 5058. Copy `dist/` out of the repo, so that a rebuild does not change it underneath you:

```sh
T=$(mktemp -d) && npm run build && cp -R dist "$T/dist" && ln -s "$PWD/node_modules" "$T/node_modules"
PORT=5058 LABEL_DATA="$T/data" LABEL_PRINTER=tcp://127.0.0.1:9 LABEL_PRINTER_MODEL=QL-570 node "$T/dist/main.mjs"
```

Nothing listens on port 9, so a print fails harmlessly. Stop the copy by its process ID when done. Do not stop anything else on this machine.

To check that a storage change keeps existing work, copy the real data into `$T/data` first. It is in `~/Library/Application Support/label-maker/labels`.

`localhost:5058` and `127.0.0.1:5058` count as two different browsers, which is handy for testing the per-browser IDs.

## A pretend network printer

Saves each job it receives, to compare with what was drawn. Point `LABEL_PRINTER` at `tcp://127.0.0.1:9199`:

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

Start it with its own data and a debugging port, then drive it over the Chrome DevTools protocol (`http://127.0.0.1:9350/json` gives the WebSocket address; `Runtime.evaluate` with `userGesture: true` for clicks):

```sh
LABEL_DATA="$T/data" LABEL_PRINTER=tcp://127.0.0.1:9 LABEL_PRINTER_MODEL=QL-570 \
  "release/<version>/mac-arm64/Label Maker.app/Contents/MacOS/Label Maker" \
  --user-data-dir="$T/user" --remote-debugging-port=9350
```

Allow 30 seconds for the first start. Make sure the script stops the app when it fails, too.

## WebUSB without printing

In a hidden Electron window, `session.on('select-usb-device')` can pick the printer and `session.setDevicePermissionHandler(() => true)` allows it. Sending 200 zero bytes, `1b 40`, `1b 69 53` only asks for the status: nothing prints, and the 32-byte reply names the roll. This talks to the real printer, so stop there unless Luka has said go.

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

- Focus events do not fire in a background tab. Send a `pointerdown` to a block to select it.
- Do not reload and run a script in the same step; wait for the page first.
- After an update, check that the page is really new, for example by comparing `dist/web/app.js` with what the server sends.
