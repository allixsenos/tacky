# Label Maker

A block-based label editor for Brother QL label printers. It runs as a plain web page with no server, as a web app in a container, or as a Mac app, from the same code.

A label starts as one text block. Select a block and use its **+** buttons to put text, a QR code or a picture on any side. Drag the line between two blocks to resize them, or drag a block onto another to move it. Every option that changes the look opens a picker that shows your label with each choice.

What you see is the exact dot pattern that prints. **Save PDF** puts those same dots on a page the size of the label, for any other printer.

## Web page without a server

`npm run build` puts it in `dist/site`. Any static file host can serve it, from any folder. `npm run site` serves it at http://localhost:5056.

Labels, pictures and undo steps are kept in the browser. Export and Import move them. Chrome and Edge print straight to a USB printer after **Connect printer**; that needs https or localhost. Safari and Firefox can only save PDFs, and no browser can reach a network printer. On Windows, and on Linux when the system's printer driver has the printer, the browser may be refused.

## Web app in a container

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

There is no Windows or Linux desktop build. To add one, look at `src/server/links.ts`: it is the only part that talks to the printer. On Windows, USB would have to go through Brother's driver.

## Code

- `src/shared`: the label (a tree of blocks), the roll sizes and printing
- `src/web`: the editor; `draw.ts` turns a label into dots, `frames.ts` holds the frames, `browser.ts` replaces the back end when there is none
- `src/server`: the back end: storage and the connections to a printer
- `src/desktop`: the Electron window

`npm test` checks the printer data, the block tree and the back end. `npm run test:render` draws labels in a real browser engine and scans the QR codes back. `npm run test:site` uses the app like a person would, with pretend printers.

The Slopstrap theme is styled after [Slopstrap](https://slopstrap.mikelacher.com) by Mike Lacher (MIT).
