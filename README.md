# Tacky

A label editor for Brother QL printers that runs in your browser.

**Try it: https://allixsenos.github.io/tacky/**

![Tacky with a label that has a picture of a bear in a hoodie, the word Tacky and the line Best label maker evar](docs/images/desktop.jpg)

You start with one block of text. Hit **+** on any side of it to add more text, a QR code or a picture, then drag things around until it looks right. The line between two blocks resizes them (or Tab to it and use the arrow keys). When you change a font or a frame, you pick from previews of your own label.

<p>
  <img src="docs/images/fonts.jpg" width="74%" alt="The font picker, which shows the same label in each font">
  <img src="docs/images/phone.jpg" width="23%" alt="Tacky on a phone, with Save PDF and Print at the bottom">
</p>

The preview is made of the same dots the printer gets, so what you see is what comes out. If you have some other printer, **Save PDF** puts those dots on a page the size of the label.

You can use it as a plain web page, run it in a container, or install the Mac app. It's the same code in all three.

## What prints where

| | USB models: QL-500, 550, 560, 570, 600, 700, 800 | Network models: QL-710W, 720NW, 810W, 820NWB |
|---|---|---|
| **Web page**, Chrome or Edge on Mac, Android or ChromeOS | USB | USB |
| **Web page**, Chrome or Edge on Linux | USB, if the system's printer driver lets go of it | USB, same condition |
| **Web page**, Chrome or Edge on Windows | usually PDF only | usually PDF only |
| **Web page**, Safari, Firefox, or any browser on iPhone and iPad | PDF only | PDF only |
| **Mac app** | USB | USB or LAN |
| **Container** on Linux | USB | USB or LAN |
| **Container** on a Mac | PDF only | LAN |

**Connect printer** in the app tells you what works where you are. In the Mac app and the container, that's also where you enter the address of a network printer.

So far only the QL-570 over USB has been tested with a real printer.

## Web page without a server

That's the link above. Your labels, pictures and undo history stay in your browser and aren't sent anywhere. To move them to another browser, use **Export** and **Import**.

In Chrome and Edge, click **Connect printer** and you can print straight to a USB printer. A few things won't work:

- Safari and Firefox can only save PDFs.
- Web pages can't reach network printers.
- On Windows, Brother's own driver usually keeps the browser out. On Linux, the system's printer driver can do the same.

To host it yourself, run `npm run build` and put `dist/site` on any static file host. Printing needs https or localhost. `npm run site` serves it at http://localhost:5056.

## Web app in a container

Grab [`compose.yaml`](compose.yaml) and run this next to it:

```sh
docker compose up -d   # http://localhost:5055
```

The image is `ghcr.io/allixsenos/tacky` and runs on Intel and ARM. Add `--build` to build it from source instead.

Everything is kept as plain files in `./data`, so it survives restarts and rebuilds. Each browser gets a permanent ID, and its own current label and undo history. Saved labels and pictures are shared between all of them.

**There's no login. Anyone who can reach the port can print.**

You can open it by IP address, as `localhost`, or by a name from your own network like `raspberrypi` or `nas.local`. Any other name is refused, because a website could use one to get at a computer on your network. If you've given Tacky a domain name, add it to `LABEL_HOSTS`.

Without Docker, run `npm install && npm start`. That version only listens on your own computer and keeps its files in `~/.local/share/label-maker`.

Containers on a Mac can't use USB printers. Run `./live.sh` there instead, and `npm run live` to update it while it's running.

| Variable | Default | |
|---|---|---|
| `PORT`, `HOST` | `5055`, `127.0.0.1` | where to listen |
| `LABEL_HOSTS` | | your own domain names for the app, like `labels.example.com`, separated by commas |
| `LABEL_DATA` | `~/.local/share/label-maker` | where to keep the files |
| `LABEL_PRINTER` | | `usb` or `tcp://192.168.1.50`, if people shouldn't choose the printer in the app |
| `LABEL_PRINTER_MODEL` | `QL-820NWB` | the model that goes with a `tcp://` address |

## Mac app

Get the `.dmg` from the [latest release](https://github.com/allixsenos/tacky/releases/latest). You need a Mac with Apple silicon.

The app isn't signed yet, so macOS will block it the first time. To get past that:

1. Open the app and close the warning.
2. Go to **System Settings**, then **Privacy & Security**.
3. Click **Open Anyway** next to the message about Tacky.

From source, `npm run desktop` starts it and `npm run package:mac` puts a `.dmg` in `release/`.

## Privacy

Tacky uses [Umami](https://umami.is) to count how it gets used. It doesn't collect anything that identifies you, and never what's on your labels. The [privacy policy](PRIVACY.md) has the details.

## Printers

It should work with the QL-500, 550, 560, 570, 600, 700, 710W, 720NW, 800, 810W and 820NWB, in black only. The tests check its print data against an independent encoder.

I have a QL-570, so that's the only one it has actually printed on, including from an Android phone over USB. If you try another model, please open an issue and tell me how it went.

There's no desktop app for Windows or Linux. If you'd like to add one, start with `src/server/links.ts`, the only part that talks to the printer. On Windows, USB has to go through Brother's driver.

## Code

- `src/shared`: the label (a tree of blocks), the roll sizes and printing
- `src/web`: the editor. `draw.ts` turns a label into dots, `frames.ts` holds the frames, and `browser.ts` replaces the back end when there is none.
- `src/server`: the back end, with storage and the connections to a printer
- `src/desktop`: the Electron window

`npm test` checks the printer data, the block tree and the back end. `npm run test:render` draws labels in a real browser engine and scans the QR codes back. `npm run test:site` clicks through the app the way a person would, with pretend printers.

## License

[MIT](LICENSE). The bundled fonts have their own open licenses, and the build collects all the license texts in `licences.txt`.

The look is borrowed from [Slopstrap](https://slopstrap.mikelacher.com) by Mike Lacher (MIT). Tacky isn't made or endorsed by Brother.
