# Status

Snapshot of 2026-12-24, about 10:45. Update this file whenever something here changes.

## Read this first

This was written while the original session was still building the "just a web app" work described below, in this same folder and on this same branch. So check what really happened since:

```sh
git status --short && git log --oneline -10
```

- If the work below is committed, move it to "Finished" here.
- If there are uncommitted changes, they belong to that session. Ask Luka whether it is still running before you edit, commit, stash or discard anything. Two sessions must not work in this folder at the same time.

Branch `feature/block-editor`, no remote, nothing merged to `main`. `mr register` failed for lack of a remote; run it when there is one.

## Finished and in daily use (up to `8b7285e`)

Block editor with text, QR and picture blocks; dividers, dragging with feedback, trash button; 23 frames; negative; Fit; preview pickers; 33 bundled fonts plus stock suggestions; text under QR codes; undo and redo; per-browser label and history; saved labels; roll check and confirmed copies; container; Mac app.

- **Live copy:** http://localhost:5055, started by hand with `nohup ./live.sh > live/server.log 2>&1 &`. It stops when the Mac restarts; starting it at login was offered, not requested. It restarts itself after `npm run live`. Its data is in `~/Library/Application Support/label-maker/labels`, shared with the Mac app.
- **Mac app:** the latest build is `release/0.1.1`. It lacks text under QR codes, undo, per-browser IDs and drag feedback. Build a new one when Luka wants it.
- **Container:** last built and checked on 12-23, before most of these features.

## In progress: "this can be just a web app"

Luka approved all of this on 12-24. At the time of writing the code existed, uncommitted, and was being tested:

1. **Save PDF** (`src/web/pdf.ts`): written in the browser, one page exactly the size of the label, with the same 1-bit dots that print. No library.
2. **A version without a back end** (`dist/site`, `src/web/browser.ts`): IndexedDB for labels, pictures and undo. **Export and import** in one JSON file (`src/web/backup.ts`), because clearing site data deletes everything.
3. **WebUSB printing** with a "Connect printer" button. Safari and Firefox only get the PDF.
4. **Slopstrap theme** as an option (`src/web/slopstrap.css`), stored per browser under the localStorage key `theme`. After https://slopstrap.mikelacher.com by Mike Lacher (MIT, credited in the CSS and the README). Visual style only: no joke copy, badges or emoji. The label itself stays plain and readable.

Before calling it done:

- [ ] Type check and both test suites pass; PDF, backup and WebUSB printing have tests with a pretend printer
- [ ] PDF has the right size, position and dots, also for a turned label
- [ ] A backup with pictures survives the trip between the two versions, both ways
- [ ] Label, pictures and undo survive a reload without a back end
- [ ] Work already on Luka's disk still opens
- [ ] `dist/site` is kept out of the Mac app package, or knowingly left in
- [ ] Committed, `npm run live`, Luka told to refresh

## Not verified

- **A label printed on paper by this app.** Luka was asked twice and has not said. Everything so far was compared as data, or sent to a pretend printer. WebUSB has only read the printer's status. A real print needs Luka's go.
- The container printing over USB on the Raspberry Pi. It needs a 64-bit OS.
- Any model other than the QL-570, and any network printer.
- The stock font names on Windows and Linux.
- WebUSB on Windows and Linux.

## Later

Only with Luka's decision:

- Pick a licence. Then include the fonts' licence texts.
- Choose where to host the web page. Nothing goes public without an explicit go.

Ideas mentioned but not requested: custom label sizes and A4 sheets of labels, for people with other printers; a USB bridge for Docker on the Mac; signing the Mac app; Windows and Linux desktop builds by whoever wants them.
