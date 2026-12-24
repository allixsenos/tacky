# Label Maker

A block-based label editor for Brother QL label printers. It runs as a web app in a container or as a Mac app, from the same code.

A label starts as one text block. Select a block and use its **+** buttons to put text, a QR code or a picture on any side. Drag the line between two blocks to resize them, or drag a block onto another to move it. Every option that changes the look opens a picker that shows your label with each choice.

What you see is the exact dot pattern that prints.

## Web app

```sh
docker compose up -d --build   # http://localhost:5055
```

Labels, saved labels and pictures are plain files in `./data`, so they survive restarts and rebuilds. Each browser gets a permanent ID and keeps its own label and undo steps under it; saved labels and pictures are shared. There is no login: anyone who can reach the port can print.

Without Docker: `npm install && npm start`. It then listens on this computer only and keeps its files in `~/.local/share/label-maker`.

On a Mac, containers cannot reach USB printers. Use `./live.sh` there, and `npm run live` to update it while it runs.

| Variable | Default | |
|---|---|---|
| `PORT`, `HOST` | `5055`, `127.0.0.1` | where to listen |
| `LABEL_DATA` | `~/.local/share/label-maker` | where files are kept |
| `LABEL_PRINTER` | `usb` | or `tcp://192.168.1.50` for a network printer |
| `LABEL_PRINTER_MODEL` | `QL-820NWB` | the model, for network printers only |

## Mac app

`npm run desktop` runs it, `npm run package:mac` makes a `.dmg` in `release/`. The app is not signed with an Apple certificate.

## Printers

Commands exist for the QL-500, 550, 560, 570, 600, 700, 710W, 720NW, 800, 810W and 820NWB, printing in black. Their print data is identical to an independent encoder's; see the tests.

There is no Windows or Linux desktop build. To add one, look at `Link` in `src/server/printer.ts`: it is the only part that talks to the printer. On Windows, USB would have to go through Brother's driver.

## Code

- `src/shared`: the label (a tree of blocks) and the roll sizes
- `src/web`: the editor; `draw.ts` turns a label into dots, `frames.ts` holds the frames
- `src/server`: printing, storage and the page's back end
- `src/desktop`: the Electron window

`npm test` checks the printer data, the block tree and the back end. `npm run test:render` draws labels in a real browser engine and scans the QR codes back.
