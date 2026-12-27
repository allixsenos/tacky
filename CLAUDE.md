# Tacky

Called Label Maker until 2026-12-24. The old name stays in what is stored or sent (data folders, IndexedDB, `x-label-maker`, the `app` field of a backup): changing those would lose people's labels.

A block-based label editor for Brother QL printers. TypeScript, one codebase, several forms: a web app with a small Node back end (container or plain Node), a Mac Electron app, and a static web page with no back end. Luka owns it and uses it daily.

Read `README.md` for what it does and how to run it. Then, as needed:

- `docs/status.md`: what is finished, in progress, untested and still to do. **Start here, and keep it current.**
- `docs/decisions.md`: what Luka decided and why. Do not reopen these without asking.
- `docs/platform-notes.md`: printer protocol, WebUSB, Electron, Docker and font traps, each learned the hard way.
- `docs/testing.md`: how to test without touching the real printer or the copy in daily use.

These files were written on 2026-12-24, and checked by the session that built the app when it handed over. Where they disagree with the code, the code is right: fix the file.

## Commands

| | |
|---|---|
| `npx tsc` | type check (no output files) |
| `npm test` | printer data, block tree, back end; a few seconds |
| `npm run test:render` | draws labels in hidden Electron and scans the QR codes back; a few seconds |
| `npm run test:site` | builds, then uses the app in hidden Electron with pretend USB and network printers: storage, undo, saved labels, refreshing to a new version, PDF, backup, printing, theme; under a minute |
| `npm run build` | type check and bundle to `dist/` |
| `npm run site` | serves the version without a back end at http://localhost:5056 |
| `npm run live` | build and hand the new version to **the copy Luka is using** at http://localhost:5055 |
| `npm run package:mac` | `.dmg` in `release/<version>/`, only for this Mac; `package:mac:signed` makes one for others, see `docs/platform-notes.md` |
| `npm run package:mas` | the package for the Mac App Store; needs Luka's certificates and `TACKY_PROFILE` |

Node runs the TypeScript directly (type stripping), so only erasable syntax: no enums, no constructor parameter properties, `import type` for types, and `.ts` in import paths.

## Rules for this repo

- **Physical prints need Luka's go.** Tests must never reach the printer. Start test copies with `LABEL_PRINTER=tcp://127.0.0.1:9` on another port; see `docs/testing.md`.
- **Never break the live copy.** `npm run live` ships whatever is in the working tree, so run all the checks above and look at the change in a browser first. Then commit, run `npm run live`, and tell Luka. Open pages refresh themselves. That is the normal end of a feature.
- **Never touch Luka's label data in tests.** Use a separate `LABEL_DATA`. To test a storage change, copy the data and test on the copy.
- Labels, undo steps and saved labels already exist on disk. New fields in the label must be optional, or old labels must be converted when loaded.
- **A push to `main` publishes.** The repo is public (`allixsenos/tacky`) and GitHub Actions puts `dist/site` on https://allixsenos.github.io/tacky/. Push and release only with Luka's explicit go-ahead.
- **Releases go through release-please.** Commit messages are conventional (`feat:`, `fix:`, `docs:`, `chore:`), and `feat:`/`fix:` end up in the public changelog. Never change the version by hand. release-please keeps a pull request open. Merging it makes the release, the container on ghcr and the `.dmg`; only Luka decides that. The release also goes to TestFlight; App Review is always started by hand. `gh workflow run release.yml` builds everything without publishing. Dependabot calls updates of Electron and the fonts `chore`, but they are part of what people use: squash those with a `fix:` title, or no release gets them.
- Do not copy code from `brother_ql_app` (CC BY-NC-SA) or `brother_ql` (GPL). The second may be run as a reference to compare output with.
- **Work that Luka has not approved stays on a branch.** Once he approves it, squash it into one commit on `main` and push; no need to ask about the git steps themselves (12-24). git-governor allows this through `.claude/git-governor.json`, which is not in the repo. Commit signing stays on.
- **Codex reviews every change before it goes to `main`** (12-24): commit on the branch, run `codex exec review --base main -m gpt-6.3-astra -c model_reasoning_effort='"high"' -c sandbox_mode='"read-only"'`, check each finding, fix what is real, commit, and review again. Three rounds at most. Then only trifles may be left, or Luka decides. Findings about code that the change does not touch go to a separate Claude agent on its own branch.
- Say plainly what was not tested. Rendering checks are not paper.

## How it fits together

- **The page draws everything.** `src/web/draw.ts` draws the label on a canvas at printer resolution (300 dpi), thresholds it to pure black and white, and `toBits()` turns it into printer dots. The preview *is* the print. Keep it that way: no second renderer, no approximate preview.
- **A label is a tree** (`src/shared/label.ts`): a leaf is a text, QR or picture block, and a split divides its area between two children by `ratio`. Blocks therefore never overlap and always fill the label. All edits are pure functions that return a new tree.
- **Every change goes through `change()`** in `src/web/app.ts`. It records undo, saves, and redraws. Pass `step` so a burst of typing or one drag is a single undo step, and `quiet` so the panel is not rebuilt under the cursor.
- **Pickers show real labels** (`src/web/picker.ts`): each tile is the current label with one thing changed, drawn by the same `drawLabel()`, lazily and one at a time.
- `drawLabel()` returns `problems` (they block printing) and `notes` (worth knowing). Use these instead of failing silently.
- `src/shared` must stay free of Node and DOM imports, because both sides use it.
- `src/server/handler.ts` is one function from `Request` to `Response`. The web server and the Electron `app://` protocol share it.
- `src/web/backend.ts` is the only door from the page to storage and printing. `serverBackend()` calls the Node back end; `browserBackend()` in `browser.ts` uses IndexedDB and WebUSB. `build.mjs` builds the page twice and picks one with the `STANDALONE` constant: `dist/web` and `dist/site`.
- `src/shared/printer.ts` holds the print logic. A connection is a `Link`: `src/server/links.ts` for Node (USB, network), `browser.ts` for WebUSB. Both USB versions go through `openUsb()` in `printer.ts` and differ only in how they transfer bytes.
- **Which printer** (`choices()` in `links.ts`): the settings `LABEL_PRINTER` and `LABEL_PRINTER_MODEL`, or else what was chosen on the "Connect printer" screen (`connect.ts`), kept in `printer.json`. Without a back end only WebUSB. **Without `LABEL_PRINTER` a test copy finds the real printer**: always set it, or put a pretend address in `printer.json` first.
- With a back end, each browser has a permanent 32-hex ID in localStorage, sent as the header `x-label-maker`. Its label and undo history live under that ID. The header also stops other websites from printing, because they cannot send it without permission.

- `src/web/pdf.ts` writes the PDF by hand from the canvas; `src/web/backup.ts` is export and import, and works with either back end.
- **New versions:** `build.mjs` puts a `VERSION` in the page and in `version.txt`. `checkVersion()` in `app.ts` compares them and reloads when nobody is busy. What only the page knows goes along in sessionStorage (`Kept`): add to it when you add such state.
- **The version** at the bottom of the sidebar comes from `package.json`, and its date from `CHANGELOG.md`. It opens the changelog, drawn by `markdown.ts`. release-please adds the new entries on top; 0.1.0 was written by hand.
- **On a phone** (up to 800 px) `#bar` in the header is fixed to the bottom of the screen, and on a wide screen it is `display: contents`. A `filter` or `backdrop-filter` on the header would trap it there.
- **Usage counts** (`usage.ts`) are plain Umami Cloud: its script, plus the events `opened` and `printed` from `count()` in `app.ts`. Luka wants nothing fancier, and no opt-out (12-24). Only the Mac App Store version differs, because Apple demands it: it asks first, has a switch, and sends the counts itself instead of loading the script (12-25). `TACKY_STORE` makes that version. `PRIVACY.md` is shown in the app and must list all that is counted: change it together with `count()`. `build.mjs` adds the script only when `UMAMI_WEBSITE` is set, which the GitHub workflows do from the repository variable.
- **Themes** are CSS only: `data-theme` on `<html>`, `slopstrap` unless localStorage has another `theme`, set before the first paint. There is no picker. `style.css` holds the colours as variables, and `slopstrap.css` overrides them. `--select` is for marks drawn on the label, which is white in every theme. A theme must never change what is drawn on the label.

## Style

Small and plain: the whole app is under 3,000 lines and has two runtime dependencies. Vanilla TypeScript and DOM with the `el()` helper, no framework. Short comments that say why. Interface text is short, plain English, says what to do next, and never exposes internals.
