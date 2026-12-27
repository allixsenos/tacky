# Status

Snapshot of 2026-12-24, written by the session that built the app as it handed over. Update this file whenever something here changes.

Public at https://github.com/allixsenos/tacky since 2026-12-24, MIT. A push to `main` runs the tests and publishes https://allixsenos.github.io/tacky/.

## Finished and in daily use (up to `8b7285e`)

Block editor with text, QR and picture blocks; dividers, dragging with feedback, trash button; 81 frames; negative; Fit; preview pickers; 33 bundled fonts plus stock suggestions; text under QR codes; undo and redo; per-browser label and history; saved labels; roll check and confirmed copies; container; Mac app.

- **Live copy:** http://localhost:5055, started by hand with `nohup ./live.sh > live/server.log 2>&1 &`. It stops when the Mac restarts; starting it at login was offered, not requested. It restarts itself after `npm run live`. Its data is in `~/Library/Application Support/label-maker/labels`, shared with the Mac app.
- **Mac app:** the latest build is `release/0.1.1`. It lacks text under QR codes, undo, per-browser IDs, drag feedback, PDF, backup, the theme, drawings of saved labels and refreshing itself. Each release has a new `.dmg`, for Apple silicon, signed and notarized since 0.4.0.
- **Container:** built for Intel and ARM and started on 12-24; the page and the USB library load. Published as `ghcr.io/allixsenos/tacky` with each release.

## Finished on 2026-12-24: "this can be just a web app"

1. **Save PDF** (`src/web/pdf.ts`), in every version: written in the browser, one page exactly the size of the label, with the same 1-bit dots that print. No library.
2. **A version without a back end** (`dist/site`, `src/web/browser.ts`): IndexedDB for labels, pictures and undo. `npm run site` serves it at http://localhost:5056. It is hosted on GitHub Pages.
3. **Export and import** in one JSON file (`src/web/backup.ts`), in every version, because clearing site data deletes everything. It holds the current label, the saved labels and their pictures, not the undo steps. Importing replaces the current label (undo brings it back). A saved label with a name already in use is added as "Name (2)".
4. **WebUSB printing** with a "Connect printer" button. Safari and Firefox only get the PDF, and say so.
5. **Slopstrap theme** (`src/web/slopstrap.css`). Later that day it became the default and the picker went away; `localStorage.theme = 'standard'` still gives the plain look. After https://slopstrap.mikelacher.com by Mike Lacher (MIT, credited in the CSS and the README). Visual style only.

After the handover, the same day: saved labels as small drawings, with replace, a mark on the open one and undo for a delete; and a page that refreshes itself when a new version is live.

**Review of the whole code, the same day:** another model listed 35 findings. What was real is fixed on the branch `fix/codebase-review`, most of it with a test. It was about wrong or unsafe prints, lost work, and other websites reaching the local server. See the commits.

The checklist from before the handover, with how each point was checked:

- [x] Type check and all test suites pass; PDF, backup and WebUSB printing have tests with a pretend printer (`npm run test:site`)
- [x] PDF has the right size, position and dots, also for a turned label. The test reads the file itself; one PDF was also opened with Poppler
- [x] A backup with pictures survives the trip between the two versions, both ways
- [x] Label, pictures and undo survive a reload without a back end
- [x] Work already on Luka's disk still opens: tried on a copy, 3 blocks and 38 undo steps. There were no saved labels in it to try
- [x] `dist/site` is kept out of the Mac app package. A trial package was built outside the repo, inspected and started
- [x] Committed and `npm run live`. Luka is told to refresh in the handover message

### Known gaps

- If the label changes during the few milliseconds between clicking Print or Save PDF and the drawing being ready, the previous drawing can be used: `redraw()` in `app.ts` returns early when a newer redraw has started.
- Pictures that no label uses any more are never deleted, in any version.
- A saved label or template in a backup is trusted once the file says it is ours; a hand-edited file can fail in odd ways.
- When two tabs change the label within the same few milliseconds, the newest change wins and the other one is gone, also from undo.
- The Mac app 0.1.1 does not know the lock on the saved labels. If it and another copy save one at the very same moment, one of the two can still be lost. The next Mac build solves this.
- The page without a back end cannot forbid other sites to show it inside their own page, because GitHub Pages sends no such header.
- Blocks can be resized with the keyboard, but not moved.
- In a window a little wider than 800 px, or with a long printer message, the Print button wraps to a second line.

## Next step

The Mac App Store. The version for it is built and works in Apple's sandbox. The certificates and the profile exist, and `npm run package:mas` makes a signed package (12-25). In the store it is called "Tacky Label Maker", because "Tacky" was taken; the app itself stays Tacky. Support is through GitHub issues. Luka installed 0.5.0 through TestFlight and printed a label with it (12-25). The text and pictures for the store are in `release/app-store`, which is not in the repo. Still to do: filling them in, a video of a print for the reviewer, and the review itself.

## Not verified

- Printing on paper from a Mac in the browser or from the copy on port 5055. Luka printed on the QL-570 from an Android phone with the public page (12-24) and from the TestFlight version on a Mac (12-25), both over USB.
- The container printing over USB on the Raspberry Pi. It needs a 64-bit OS.
- Any model other than the QL-570, and any network printer.
- The stricter printer checks of 12-24 (no answer, a part taken) with the real QL-570: only with pretend printers.
- The stock font names on Windows and Linux.
- WebUSB on Windows and Linux.
- The version without a back end in Safari and Firefox. Only a Chromium without WebUSB was tried.
- A PDF printed on paper, or opened in anything but Poppler.
- The Slopstrap theme while dragging a block, and its reduced-motion mode. The main screen, the frame picker and a narrow window were looked at.

## Later

Ideas mentioned but not requested: custom label sizes and A4 sheets of labels, for people with other printers; a USB bridge for Docker on the Mac; Windows and Linux desktop builds by whoever wants them.
