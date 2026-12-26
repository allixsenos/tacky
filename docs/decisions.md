# Decisions

What Luka decided, with the reason. Dates are 2026.

## Where this came from

Luka bought a used Brother QL-570 on 12-22 to print QR labels for 3D printer filament spools, on DK-11209 rolls (62 × 29 mm). On 12-23 we set up a third-party web app, `brother_ql_app`, and patched it locally with fonts, decorative frames, negative, one-line fit and preview pickers. It was about 36,000 lines, mostly things Luka did not want, and its CC BY-NC-SA licence would have followed any version we shared. So we started this app from scratch the same evening.

The old app lives in `~/dev/brother_ql_app` (http://localhost:5050) and stays as it is until Luka says otherwise. The spool labels have their own script outside this repo. Neither is part of this project.

"From scratch" means no code was copied. It is not a strict clean room: the same assistant had read and patched parts of the old app before.

## Name

**Tacky**, chosen on 12-24: sticky, and gaudy like its default theme. It was called Label Maker before. Only what people see was renamed; stored data keeps the old name.

## Scope

- **Three kinds of block: text, picture, QR code.** No public API.
- **PDF:** printing *existing* PDFs was dropped on 12-23. *Saving* a label as a PDF was welcomed on 12-24, so people without a supported printer can use the app. These are different features.
- **Platforms:** web container first, then the Mac app. No Windows or Linux desktop build "unless someone wants to take that". Keep the printer connection separate so that someone can.
- **As little back end as possible.** Since 12-24 the goal is that the whole thing can be just a web app, with WebUSB printing and PDF. The container and the Mac app stay. One codebase makes all of them.
- **Save PDF belongs in every version**, not only the one without a back end. It is also the way out for browsers that cannot print.

## Layout of a label

- **Blocks split the label.** A label starts as one full-size text block. A **+** on any side of the selected block adds one there. Chosen over free drag-anywhere placement because it is quicker on small labels, always lines up, and cannot overlap or run off the edge.
- The last block cannot be removed; a label always has at least one.
- A new QR code or picture starts roughly square. A new text block takes half.

## Interface

- **Click a value, get a picker of real previews.** Fields stay compact. Every option that changes the look shows the user's own label with that option. No native dropdowns for these. An earlier version with preview strips shown for every setting at once was rejected as "overwhelming".
- **No instant fake preview.** The old app flashed an approximate preview before the real one. Luka wanted it gone "altogether". The last real drawing stays until the next is ready.
- **One set of Frame and Negative at a time.** Showing one set for the block and one for the label was confusing. With one block there is a single set, applying to the text or the whole label. With several blocks a switch at the top chooses between the block and the whole label.
- **Suggested fonts, not a million.** Groups Sans, Serif, Mono and Fun: 33 bundled fonts plus good stock macOS, Windows and Linux fonts, only those the computer has. The rest are behind "Show all fonts".
- **Trash button on the selected block**, instead of a remove button in the panel. Delete and Backspace work too.
- **Dragging a block explains itself:** the others dim and get borders, the target shows its four sides, the chosen side says what will go there, and a small drawing shows the result. Escape or an interrupted drag changes nothing.
- **Saved labels are small drawings, not a list of names** (12-24, after "the saved labels interface is ass"). One Save button, which suggests a name and says so when it would replace a saved label. The open one is marked. Deleting is one click, with Undo in its place.
- **On a phone, one row on top and a bar at the bottom** with the printer, Save PDF and Print (12-24). Chosen over a tidier header with everything on top.
- **A "Connect printer" screen in every version** (12-24): it says what works from here and why the rest does not, offers USB where that is possible, and takes the address of a network printer in the Mac app and on a server.
- **The page refreshes itself** when a new version is live, but never while someone is working in it.
- **Themes:** Slopstrap is the default since 12-24, and there is no theme picker; the way to add themes stays. Visual style only ("skip the marketing/copy nonsense"): no joke copy, fake status badges or emoji. The dot next to the printer's name shows its real state.

## Text and frames

- **Fit** is the default size: each typed line stays on one line, at the largest size that fits. A chosen number wraps, and shrinks if it does not fit.
- **Frames reserve their own room**, so text never runs under a frame. A frame goes around just the text or the whole area.
- The 23 frames are inspired by the frame set of Luka's Brother PT-H110 handheld. They are our own drawings, not Brother's artwork.
- **Santa's sleigh** (12-26) is the 24th frame, for name tags on gifts. The sleigh rides on top of the box, not beside the text, so that a name keeps the full width. The number of reindeer follows the width.
- **Frames for holidays and occasions** (12-26): several versions of each, as a scene on top of the box, a picture beside the text, a border, a garland or two branches. Luka picked them one by one from 82 and dropped Saint Lucy, Three Kings, Befana, Eid, Father's Day, Diwali, Hanukkah and Communion. No words in them, so that a tag works in every language. `scenes.ts` holds these layouts and `art.ts` the drawings; a new one is a drawing and a line in `SCENES`, plus its name in `FRAME_GROUPS`. The frame picker has groups since then.
- **Negative** (white on black) for the text's own box, a block, or the whole label. Luka loves this one.

## QR codes

- **Always black on white**, also on a negative label, where the code gets a white panel. Inverted codes are in the standard but many scanners cannot read them.
- Whole printer dots per square, never scaled. Quiet border of 4 squares next to black or a frame, 2 on plain white paper.
- The strongest error correction that does not make the code larger.
- **Text under the code:** nothing, the code's own content, or the user's own text. **No font options**, by request: one fixed face (Barlow 600), the largest size that costs the code least, up to 5 lines, then cut off with a note.

## Storage

- **Undo and redo cover all work on the label**, 200 steps, and survive a refresh. They are stored with the label.
- **Each browser or app has a permanent ID**, and its label and history are stored under it. The label had to move under the ID as well, or undo in one browser would overwrite another's work. Tabs of one browser share the ID and follow each other. Saved labels and pictures are shared by everyone.
- Plain files in one folder that can be mounted, so everything survives restarts and rebuilds.

## Printing

- **Copies print one at a time, each confirmed by the printer.** Sending several labels in one job had produced garbled labels with an earlier tool.
- Before printing, the app asks the printer which roll is loaded and refuses if it is the wrong one.
- We write Brother's raster format ourselves from their published reference, which avoids the GPL library.
- WebUSB for the page without a back end, instead of a helper program to install.

## Usage counts

Plain Umami Cloud, which Luka already uses, with nothing fancy around it and no opt-out (12-24). A privacy policy says so. Tacky adds two events: opened and printed, with the kind of Tacky, version, printer model, USB or network, and the number of labels.

**In the Mac App Store** (12-25): the same counts straight to Umami, but it asks first and can be turned off, because Apple's rules want that even for anonymous counts.

## Daily use

Luka uses the web version at http://localhost:5055 and wanted to "just refresh" to get a new version. Since 12-24 the page does that by itself. It runs outside Docker because containers on a Mac cannot reach USB printers.

## Publishing

- **MIT licence, public repo `allixsenos/tacky`, hosted on GitHub Pages** (12-24). The build puts all licence texts, the fonts' included, in `licences.txt` next to the page.
- The full history and these notes are public too.
