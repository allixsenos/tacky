# Tacky

A label editor for Brother QL label printers. It runs in your browser.

**Use it now: https://allixsenos.github.io/tacky/**

![Tacky with a label that has a picture of a bear in a hoodie, the word Tacky and the line Best label maker evar](docs/images/desktop.jpg)

A label starts as one text block. Select a block, then use its **+** buttons to put text, a QR code or a picture on any side. Drag the line between two blocks to change their size, or select it with Tab and use the arrow keys. Drag a block onto another block to move it. Each option that changes the look opens a picker, and the picker shows your label with each choice.

<p>
  <img src="docs/images/fonts.jpg" width="74%" alt="The font picker, which shows the same label in each font">
  <img src="docs/images/phone.jpg" width="23%" alt="Tacky on a phone, with Save PDF and Print at the bottom">
</p>

The preview shows the exact dots that the printer prints. **Save PDF** puts the same dots on a page the size of the label, for any other printer.

There are three ways to run Tacky, from the same code: a web page without a server, a web app in a container, and a Mac app.

## Web page without a server

The link above opens this version. The page keeps your labels, pictures and undo steps in your browser and sends them nowhere. Use **Export** and **Import** to move them to a different browser.

Chrome and Edge print directly to a USB printer after you click **Connect printer**. These limits apply:

- Safari and Firefox can only save PDFs.
- A web page cannot connect to a network printer.
- On Windows, and on Linux when the printer driver of the system controls the printer, the browser possibly cannot connect.

To host it yourself, run `npm run build` and copy `dist/site` to a static file host. The page needs https or localhost to print. `npm run site` serves it at http://localhost:5056.

## Web app in a container

Get [`compose.yaml`](compose.yaml), then run this command in the same folder:

```sh
docker compose up -d   # http://localhost:5055
```

The image is `ghcr.io/allixsenos/tacky`, for Intel and ARM computers. To build it from the source, add `--build`.

The app keeps labels, saved labels and pictures as plain files in `./data`. They stay there after a restart or a new build. Each browser gets a permanent ID and keeps its own label and undo steps. All browsers share the saved labels and pictures.

**There is no login. Anyone who can connect to the port can print.**

Tacky answers at IP addresses, at `localhost`, and at names from your own network, such as `raspberrypi` or `nas.local`. It refuses all other names, because a website can use a domain name to reach a computer in your network. If you gave Tacky a domain name, put that name in `LABEL_HOSTS`.

To run it without Docker, use `npm install && npm start`. Then the app listens on this computer only, and keeps its files in `~/.local/share/label-maker`.

On a Mac, containers cannot use USB printers. Use `./live.sh` there, and `npm run live` to update it while it runs.

| Variable | Default | |
|---|---|---|
| `PORT`, `HOST` | `5055`, `127.0.0.1` | where to listen |
| `LABEL_HOSTS` | | your own domain names for the app, such as `labels.example.com`, with commas between them |
| `LABEL_DATA` | `~/.local/share/label-maker` | where to keep the files |
| `LABEL_PRINTER` | `usb` | or `tcp://192.168.1.50` for a network printer |
| `LABEL_PRINTER_MODEL` | `QL-820NWB` | the model, for network printers only |

## Mac app

Download the `.dmg` from the [latest release](https://github.com/allixsenos/tacky/releases/latest). It is for Macs with Apple silicon.

The app does not have an Apple signature yet, so macOS stops the first start. To allow it:

1. Open the app and close the warning.
2. Open **System Settings**, then **Privacy & Security**.
3. Click **Open Anyway** next to the message about Tacky.

From the source, `npm run desktop` starts the app, and `npm run package:mac` makes a `.dmg` in `release/`.

## Privacy

Tacky counts how people use it, with [Umami](https://umami.is). It does not collect anything that identifies you, or what is on your labels. There is no setting to turn this off. Read the [privacy policy](PRIVACY.md).

## Printers

Tacky has commands for the QL-500, 550, 560, 570, 600, 700, 710W, 720NW, 800, 810W and 820NWB. It prints in black only. The tests compare its print data with the output of an independent encoder.

We print with a QL-570, also from an Android phone with a USB cable. No other model is tested yet. If you try one, please open an issue and tell us the result.

There is no desktop app for Windows or Linux. If you want to add one, start with `src/server/links.ts`, the only part that connects to the printer. On Windows, USB must go through the Brother driver.

## Code

- `src/shared`: the label (a tree of blocks), the roll sizes and printing
- `src/web`: the editor. `draw.ts` turns a label into dots, `frames.ts` holds the frames, and `browser.ts` replaces the back end when there is none.
- `src/server`: the back end, with storage and the connections to a printer
- `src/desktop`: the Electron window

`npm test` checks the printer data, the block tree and the back end. `npm run test:render` draws labels in a real browser engine and scans the QR codes. `npm run test:site` uses the app like a person, with pretend printers.

## License

[MIT](LICENSE). The bundled fonts have their own open licenses. The build puts all the license texts in `licences.txt`.

The look comes from [Slopstrap](https://slopstrap.mikelacher.com) by Mike Lacher (MIT). Tacky is not a Brother product, and Brother does not endorse it.
