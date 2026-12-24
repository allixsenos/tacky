// `npm run test:site`: uses the version without a back end like a person would,
// in a hidden Electron window with a pretend USB printer. Then moves the labels
// to the version with a back end, which prints to a pretend network printer.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { app, BrowserWindow } from 'electron';

const data = mkdtempSync(path.join(os.tmpdir(), 'label-maker-test-'));
let server;
const finish = code => { server?.kill(); rmSync(data, { recursive: true, force: true }); app.exit(code); };
setTimeout(() => { console.log('Gave up after 120 seconds.'); finish(1); }, 120000);
// Any free ports, so that this never talks to a copy that somebody is using.
process.env.PORT = '0';
let url, serverUrl;

/** A picture as text, a 1 for each black dot, to compare every dot in its place. */
const picture = (width, height, black) => Array.from({ length: width * height }, (_, i) => black(i % width, Math.floor(i / width)) ? 1 : 0).join('');
const same = (got, want, what) => assert.ok(got === want, `${what}: ${got.length} dots, ${want.length} wanted, ${[...got].filter((d, i) => d !== want[i]).length} differ`);

/** The dots a printer was sent for 62 mm rolls, all copies below each other. */
function printed(sent) {
  const lines = [];
  for (let i = 0; i < sent.length; i++) if (sent[i] === 0x67 && sent[i + 1] === 0 && sent[i + 2] === 90) { lines.push(sent.slice(i + 3, i + 93)); i += 92; }
  // The head has 720 pins, reads right to left, and leaves 12 on each side.
  const pin = (x, y) => lines[y][x >> 3] & 0x80 >> (x & 7);
  assert.ok(!lines.some((_, y) => [0, 11, 708, 719].some(x => pin(x, y))), 'nothing beside the label');
  return picture(696, lines.length, (x, y) => pin(12 + 695 - x, y));
}

/** Checks a PDF's page, the place of the picture and its dots. */
function checkPdf(base64, [pageW, pageH], [width, height], [left, bottom], dots) {
  const file = Buffer.from(base64, 'base64'), text = file.toString('latin1'), pt = n => n * 72 / 300;
  const near = (got, want) => got.forEach((n, i) => assert.ok(Math.abs(n - want[i]) < .01, `${got} is not ${want}`));
  near(text.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number), [pageW, pageH].map(pt));
  near(text.match(/q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/).slice(1).map(Number), [width, height, left, bottom].map(pt));
  assert.deepEqual(text.match(/Width (\d+) \/Height (\d+)/).slice(1).map(Number), [width, height]);
  const image = inflateSync(file.subarray(text.indexOf('stream\n', text.indexOf('FlateDecode')) + 7));
  const stride = Math.ceil(width / 8);
  assert.equal(image.length, stride * height);
  same(picture(width, height, (x, y) => !(image[y * stride + (x >> 3)] & 0x80 >> (x & 7))), dots, 'the PDF has the dots on the screen');
  const table = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith('xref', table));
  [...text.slice(table).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
}

/** The ways in which work could get lost, each of which did happen. */
async function work(base, window, run, open) {
  const text = { id: 'a', kind: 'text', text: 'One', font: 'Inter', weight: 700, size: 'fit', align: 'center', valign: 'middle', frame: 'none', frameAround: 'text', negative: 'off' };
  const label = { roll: '62x29', lengthMm: 40, turned: false, frame: 'none', negative: false, root: text };
  const start = async l => { await run(`await stored(${JSON.stringify(l)});`); await open(); };

  // A page that closes at once keeps what was just typed.
  await start(label);
  await run(`type('#settings-panel textarea', 'Typed just now');`);
  await open();
  assert.equal(await run(`return document.querySelector('#settings-panel textarea').value;`), 'Typed just now', 'closing at once');
  await run(`await wait(async () => (await stored()).label.root.text === 'Typed just now' && !Object.keys(localStorage).some(k => k.startsWith('unsaved')), 'it is stored after all');`);

  // Of two tabs that close at once, the newest work stays, whichever closes last.
  await run(`
    const now = await stored();
    now.label.root.text = 'Newer, from another tab';
    localStorage.setItem('unsaved another', JSON.stringify({ ...now, at: Date.now() + 200000 }));
    type('#settings-panel textarea', 'Older');`);
  await open();
  assert.equal(await run(`return document.querySelector('#settings-panel textarea').value;`), 'Newer, from another tab');

  // Changing the negative leaves a frame alone that the panel does not show.
  await start({ ...label, frame: 'double', root: { ...text, frame: 'stars' } });
  await run(`await pick('Negative', 'Just the text'); await wait(async () => (await stored()).label.root.negative === 'text', 'negative');`);
  assert.deepEqual(await run(`const l = (await stored()).label; return [l.frame, l.negative, l.root.frame];`), ['double', false, 'stars'], 'both frames stay');

  // Undo stays in the field that it was used in.
  await start({ ...label, root: { id: 'q', kind: 'qr', data: 'https://example.com', caption: 'own', ownCaption: 'Scan' } });
  assert.deepEqual(await run(`
    const fields = () => [...document.querySelectorAll('#settings-panel textarea')];
    fields()[1].focus();
    fields()[1].value = 'Scan me'; fields()[1].dispatchEvent(new Event('input', { bubbles: true }));
    fields()[1].setSelectionRange(2, 2);
    dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
    return [fields()[1].value, fields().indexOf(document.activeElement), document.activeElement.selectionStart];`), ['Scan', 1, 2], 'undo in the second field');

  // The length on the screen is the length that prints.
  await start({ ...label, roll: '62' });
  assert.deepEqual(await run(`
    const length = document.getElementById('length'), seen = [];
    length.focus(); type('#length', '10'); length.dispatchEvent(new Event('blur')); seen.push(length.value);
    length.focus(); type('#length', '60'); dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true })); seen.push(length.value);
    return seen;`), ['40', '40'], 'the length');

  // The border between two blocks moves with the arrow keys and keeps the focus.
  await start({ ...label, root: { kind: 'split', dir: 'row', ratio: .5, a: text, b: { ...text, id: 'b' } } });
  await run(`
    for (const now of ['52', '54']) {
      const bar = document.querySelector('.divider');
      if (now === '52') bar.focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await wait(() => document.activeElement.ariaValueNow === now, 'the border at ' + now);
    }`);

  // Also in a block so low that one step is less than a dot.
  const low = { kind: 'split', dir: 'col', ratio: .5, a: { ...text, id: 'c' }, b: { ...text, id: 'd' } };
  await start({ ...label, root: { kind: 'split', dir: 'col', ratio: .08, a: low, b: text } });
  await run(`
    const inner = () => [...document.querySelectorAll('.divider')].find(d => d.dataset.path === 'a');
    inner().focus();
    for (const now of ['52', '54', '56', '58']) {
      inner().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await wait(() => inner()?.ariaValueNow === now, 'the inner border at ' + now);
    }`);

  // A new version waits for an import to finish.
  await run(`
    window.old = true;
    const real = window.fetch, text = Blob.prototype.text;
    window.fetch = (url, o) => url === 'version.txt' ? Promise.resolve(new Response('new')) : real(url, o);
    Blob.prototype.text = async function () { await wait(() => window.go, 'go'); return text.call(this); };
    button('Import').click();
    give('backup', new File(['{}'], 'b.json'));`);
  await new Promise(r => setTimeout(r, 4100));
  await run(`
    for (let i = 0; i < 3; i++) { look(); await new Promise(r => setTimeout(r, 100)); }
    if (!window.old) throw new Error('refreshed during an import');
    window.go = true;
    await wait(() => /not a Tacky backup/.test(document.getElementById('message').textContent), 'the import ends');`);

  // Two tabs. Both change the label at the same moment, and agree afterwards.
  await start(label);
  const other = new BrowserWindow({ show: false, width: 1300, height: 900, webPreferences: { backgroundThrottling: false, contextIsolation: false, sandbox: false, partition: 'test' } });
  await other.loadURL(base);
  const there = code => other.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
  await there(helpers);
  await there(`await wait(() => document.querySelector('.block'), 'the second tab');`);
  const at = Date.now() + 300, both = async code => Promise.all([run(code('here')), there(code('there'))]);
  await both(name => `while (Date.now() < ${at}); type('#settings-panel textarea', '${name}');`);
  await new Promise(r => setTimeout(r, 900));
  const [one, two] = await both(() => `return document.querySelector('#settings-panel textarea').value;`);
  assert.equal(one, two, 'both tabs show the same');
  assert.equal((await run(`return stored();`)).label.root.text, one, 'and that is stored');

  // Choices that are open here do not bring back what the other tab changed.
  await run(`document.querySelector('.setting').click(); await wait(() => document.getElementById('picker').open, 'the fonts');`);
  await there(`type('#settings-panel textarea', 'Changed there');`);
  await run(`await wait(() => !document.getElementById('picker').open && document.querySelector('#settings-panel textarea').value === 'Changed there', 'the choices close');`);

  // Both save a label: two names stay two labels, and a name that is taken is not replaced unasked.
  await both(name => `document.getElementById('save').click(); type('#save-name', 'From ${name}'); button('Save').click(); await wait(() => button('From ${name}'), 'saved');`);
  const saveIt = (text, name) => `type('#settings-panel textarea', '${text}'); document.getElementById('save').click(); type('#save-name', '${name}'); button('Save').click();`;
  await there(`${saveIt('First', 'Drawer')} await wait(() => button('Drawer'), 'saved there');`);
  await run(`${saveIt('Second', 'Drawer')}
    await wait(() => button('Replace') && /already a saved label/.test(document.getElementById('message').textContent) && ['Drawer', 'From here', 'From there'].every(n => button(n)), 'refuses');
    button('Replace').click();
    await wait(() => document.getElementById('save').textContent === 'Saved as “Drawer”', 'replaces after all');`);
  // A name that comes back while the form is open: the button says that it replaces.
  await run(`
    const tile = [...document.querySelectorAll('.saved')].find(s => s.dataset.name === 'Drawer');
    tile.querySelector('.remove').click();
    const back = await wait(() => button('Undo', document.getElementById('saved')), 'deleted');
    type('#settings-panel textarea', 'Third'); document.getElementById('save').click(); type('#save-name', 'Drawer');
    if (!button('Save')) throw new Error('the name is free');
    back.click();
    await wait(() => button('Replace') && /replaces/.test(document.getElementById('save-note').textContent), 'says that it replaces');
    document.getElementById('save-form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));`);

  // When the last label cannot be read, nothing replaces it.
  let failing = true;
  await open('', serverUrl);
  await run(`type('#settings-panel textarea', 'Precious'); await new Promise(r => setTimeout(r, 700));`);
  window.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/state'] }, (_, answer) => answer({ cancel: failing }));
  await window.loadURL(serverUrl);
  await run(helpers);
  await run(`await wait(() => button('Start with a new label'), 'says so'); if (!document.querySelector('header').inert || blocks()) throw new Error('lets people work');`);
  failing = false;
  await run(`await wait(() => blocks() && !document.querySelector('header').inert, 'the label after all'); if (document.querySelector('#settings-panel textarea').value !== 'Precious') throw new Error('another label');`);
  // A tab that cannot read it takes the label from another tab that changes it.
  await other.loadURL(serverUrl);
  await there(helpers);
  await there(`await wait(() => blocks(), 'the second tab');`);
  failing = true;
  await window.loadURL(serverUrl);
  await run(helpers);
  await run(`await wait(() => button('Start with a new label'), 'says so again');`);
  await there(`type('#settings-panel textarea', 'From the other tab');`);
  await run(`await wait(() => blocks() && !document.querySelector('header').inert && document.querySelector('#settings-panel textarea').value === 'From the other tab', 'works with that');`);
  failing = false;
  other.destroy();
  window.webContents.session.webRequest.onBeforeRequest(null);
  await open();
}

// Run in the page.
const helpers = `
  window.wait = async (test, what) => { for (let i = 0; i < 100; i++) { const r = await test(); if (r) return r; await new Promise(r => setTimeout(r, 50)); } throw new Error('Never happened: ' + what); };
  window.button = (text, where = document) => [...where.querySelectorAll('button')].find(b => b.textContent === text);
  window.type = (selector, text) => { const f = document.querySelector(selector); f.value = text; f.dispatchEvent(new Event('input', { bubbles: true })); };
  window.give = (id, file) => { const t = new DataTransfer(); t.items.add(file); const f = document.getElementById(id); f.files = t.files; f.dispatchEvent(new Event('change')); };
  window.connect = () => { button('Connect printer').click(); button('Choose a USB printer').click(); };
  window.saved = [];
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type !== 'file') click.call(this); }; // no real file windows
  HTMLAnchorElement.prototype.click = function () { saved.push({ name: this.download, blob: fetch(this.href).then(r => r.blob()) }); };
  window.bytes = async s => { let t = ''; for (const b of new Uint8Array(await (await s.blob).arrayBuffer())) t += String.fromCharCode(b); return btoa(t); };
  window.picture = () => { const c = document.querySelector('#sheet canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let t = ''; for (let i = 0; i < d.length; i += 4) t += d[i] < 128 ? 1 : 0; return t; };
  window.dots = () => { const c = document.querySelector('#sheet canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] < 128; return n; };
  // What is stored, or with a label: starts from that one after the next reload.
  window.stored = label => new Promise((done, no) => { const open = indexedDB.open('label-maker'); open.onerror = no; open.onsuccess = () => {
    const t = open.result.transaction('values', 'readwrite').objectStore('values');
    const r = label ? t.put({ remember: true, label, past: [], future: [], at: Date.now() + 100000 }, 'state') : t.get('state');
    r.onsuccess = () => { open.result.close(); done(r.result); }; }; });
  window.pick = async (setting, option) => {
    [...document.querySelectorAll('.setting')].find(b => b.textContent.startsWith(setting)).click();
    await wait(() => document.getElementById('picker').open, 'the choices for ' + setting);
    [...document.querySelectorAll('#picker .tile')].find(b => b.textContent === option).click(); };
  window.look = () => document.dispatchEvent(new Event('visibilitychange'));
  window.blocks = () => document.querySelectorAll('.block').length;
`;

app.whenReady().then(async () => {
  app.dock?.hide();
  const site = (await import('../site.mjs')).server;
  if (!site.listening) await once(site, 'listening');
  url = `http://localhost:${site.address().port}/`;
  const window = new BrowserWindow({
    show: false, width: 1300, height: 900,
    webPreferences: { backgroundThrottling: false, contextIsolation: false, sandbox: false, preload: path.resolve('tests/fake-usb.cjs'), partition: 'test' },
  });
  // A page that reloads under a running script never answers, so say which one it was.
  const run = code => Promise.race([
    window.webContents.executeJavaScript(`(async () => { ${code} })()`, true),
    new Promise((_, no) => setTimeout(no, 20000, new Error(`No answer from the page: ${code.trim().slice(0, 200)}`))),
  ]);
  const open = async (query = '', base = url) => { await window.loadURL(base + query); await run(helpers); await run(`await wait(() => document.querySelector('.block'), 'the label shows')`); };

  // The page first, because it keeps what is not stored yet when it closes.
  const empty = async () => { await window.loadURL('about:blank'); await window.webContents.session.clearStorageData(); };

  // Text, a picture, a saved label; all still there after a reload.
  await open();
  const made = await run(`
    type('#settings-panel textarea', 'Šaht: 3/4');
    document.querySelectorAll('.add')[1].click();
    await wait(() => button('Picture', document.querySelector('.menu')), 'the menu');
    button('Picture').click();
    const c = new OffscreenCanvas(60, 60), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 60, 60); x.fillStyle = '#000'; x.fillRect(10, 10, 40, 40);
    give('file', new File([await c.convertToBlob()], 'square.png', { type: 'image/png' }));
    await wait(() => blocks() === 2, 'the picture block');
    button('Save this label').click();
    if (document.getElementById('save-name').value !== 'Šaht: 3/4') throw new Error('suggests the text as the name');
    type('#save-name', 'Shelf');
    button('Save').click();
    await wait(() => button('Shelf'), 'the saved label');
    await new Promise(r => setTimeout(r, 700));
    return dots();`);
  await open();
  assert.equal(await run(`await wait(() => blocks() === 2 && button('Shelf'), 'both blocks'); return dots();`), made, 'a reload keeps the label');
  await run(`
    document.getElementById('undo').click(); await wait(() => blocks() === 1, 'undo after a reload');
    document.getElementById('redo').click(); await wait(() => blocks() === 2 && dots() === ${made}, 'redo after a reload');`);

  // Saved labels: which one is open, replacing it, deleting it and taking that back.
  await run(`
    const save = document.getElementById('save'), open = () => document.querySelector('.saved [aria-pressed=true]')?.textContent;
    if (save.textContent !== 'Saved as “Shelf”' || !save.disabled || open() !== 'Shelf') throw new Error('Shelf is not marked as open');
    document.getElementById('turn').click();
    if (save.disabled || open()) throw new Error('a changed label counts as saved');
    save.click();
    if (document.getElementById('save-name').value !== 'Shelf' || !button('Replace')) throw new Error('does not offer to replace Shelf');
    button('Replace').click();
    await wait(() => open() === 'Shelf', 'replaced');
    document.getElementById('undo').click();
    button('Shelf').click();
    await wait(() => document.querySelector('#sheet canvas').width === 271, 'the replaced label opens');
    document.getElementById('undo').click();
    document.querySelector('.saved .remove').click();
    await wait(() => !button('Shelf') && button('Undo', document.getElementById('saved')), 'deleted');
    button('Undo', document.getElementById('saved')).click();
    await wait(() => button('Shelf'), 'Shelf is back');
    save.click(); type('#save-name', 'Shelf'); button('Replace').click();
    await wait(() => open() === 'Shelf' && dots() === ${made}, 'the first version again');`);

  // A new version: the page refreshes itself, but not under someone's hands, and
  // keeps its place even when it is told not to reopen the last label.
  const refreshed = new Promise((ok, no) => { window.webContents.once('did-finish-load', ok); setTimeout(no, 25000, new Error('Never happened: the page refreshes itself')); });
  const unsaved = await run(`
    document.querySelector('#app-panel input').click();
    const real = window.fetch;
    window.fetch = (url, o) => url === 'version.txt' ? Promise.resolve(new Response('${await fetch(`${url}version.txt`).then(r => r.text())}'.replace(/.$/, c => c === '0' ? '1' : '0'))) : real(url, o);
    window.old = true;
    document.querySelector('.block').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    dispatchEvent(new PointerEvent('pointerup'));
    const text = await wait(() => document.querySelector('#settings-panel textarea'), 'the text is selected');
    text.focus();
    type('#settings-panel textarea', 'Not saved');
    text.setSelectionRange(3, 3);
    document.getElementById('copies').value = 4;
    // It refreshes the second time it sees the new version, so look more often than that.
    for (let i = 0; i < 4; i++) { document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 200)); }
    if (!window.old) throw new Error('refreshed while typing');
    return dots();`);
  await new Promise(r => setTimeout(r, 4000));
  await run(`for (const ms of [50, 500]) setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), ms);`);
  await refreshed;
  await run(helpers);
  assert.deepEqual(await run(`
    await wait(() => document.querySelector('.block'), 'the label shows');
    const text = await wait(() => document.activeElement.matches('#settings-panel textarea') && document.activeElement, 'the cursor is back');
    return [window.old ?? false, text.value, text.selectionStart, document.getElementById('copies').value, blocks(), dots()];`),
  [false, 'Not saved', 3, '4', 2, unsaved], 'a refresh keeps everything');
  await run(`
    document.querySelector('#app-panel input').click();
    document.getElementById('copies').value = 1;
    document.getElementById('undo').click();
    await wait(() => dots() === ${made}, 'undo after a refresh');
    await new Promise(r => setTimeout(r, 700));`);

  await run(`if (document.getElementById('printer').textContent) throw new Error('a printer before connecting');`);

  // On a phone: one row on top and the bar at the bottom, with nothing sticking out.
  const phone = async (state, wanted, width = 360) => {
    // A scrollbar may take some of the window, but on a phone it does not.
    window.setContentSize(width, 700);
    const bar = await run(`await wait(() => innerWidth === ${width}, 'the narrow window'); return innerWidth - document.documentElement.clientWidth;`);
    window.setContentSize(width + bar, 700);
    assert.deepEqual(await run(`
      await wait(() => document.documentElement.clientWidth === ${width}, 'the width of a phone');
      await new Promise(r => setTimeout(r, 200));
      const box = e => e.getBoundingClientRect(), bar = document.getElementById('bar');
      const shown = [...document.querySelectorAll('header > *, #bar > *, #keys > *')].filter(e => e.offsetWidth);
      return { header: box(document.querySelector('header')).height < 70, bottom: Math.round(box(bar).bottom) === innerHeight, low: box(bar).height < 80,
        inside: shown.every(e => box(e).left >= 0 && box(e).right <= innerWidth) && document.documentElement.scrollWidth <= innerWidth,
        buttons: [...bar.querySelectorAll('button')].filter(b => b.offsetWidth && b.id !== 'printer').map(b => b.textContent) };`),
    { header: true, bottom: true, low: true, inside: true, buttons: wanted }, state);
  };
  await phone('before connecting', ['Connect printer', 'Save PDF']);
  // A printer that another program holds: the reason gets a row of its own, and nothing hides the end of the page.
  assert.deepEqual(await run(`
    window.usbFault = true;
    connect();
    const printer = document.getElementById('printer'), box = e => e.getBoundingClientRect();
    await wait(() => /Another program/.test(printer.textContent), 'the fault');
    const dialog = document.getElementById('picker');
    await wait(() => dialog.open && /Another program/.test(dialog.querySelector('.way').textContent), 'the reason on the screen itself');
    dialog.close();
    document.getElementById('message').textContent = 'A message that stays';
    await new Promise(r => setTimeout(r, 200));
    scrollTo(0, 99999);
    await new Promise(r => setTimeout(r, 200));
    const seen = { clear: box(printer).bottom <= box(document.getElementById('connect')).top, wide: box(printer).width > 300,
      room: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) >= innerHeight - box(document.getElementById('message')).top - 1,
      end: box(document.getElementById('release')).bottom <= box(document.getElementById('message')).top, dot: getComputedStyle(printer, '::before').animationName,
      names: ['roll', 'copies'].map(id => document.getElementById(id).ariaLabel) };
    scrollTo(0, 0);
    document.getElementById('message').textContent = '';
    window.usbFault = false;
    return seen;`), { clear: true, wide: true, room: true, end: true, dot: 'none', names: ['Roll', 'Copies'] });
  window.setContentSize(1300, 900);
  await run(`await wait(() => innerWidth === 1300, 'the wide window');`);

  // An open cover shows, and goes away once it is closed.
  await run(`
    const says = document.getElementById('printer');
    window.usbCover = true;
    connect();
    await wait(() => says.textContent === 'QL-570: The printer cover is open.' && says.classList.contains('bad'), 'the open cover');
    const screen = document.getElementById('picker'), way = () => screen.querySelector('.way').textContent;
    await wait(() => screen.open && /cover is open/.test(way()), 'the open cover on the screen');
    window.usbCover = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(() => says.textContent === 'QL-570 ready' && !says.classList.contains('bad'), 'the closed cover');
    await wait(() => /QL-570 is connected/.test(way()) && !/cover/.test(way()), 'the closed cover on the screen');
    // Closing the browser's own list without a choice is not a connection.
    window.usbCancel = true;
    button('Choose a USB printer').click();
    await new Promise(r => setTimeout(r, 300));
    if (!screen.open || /is connected/.test(document.getElementById('message').textContent)) throw new Error('says it is connected without a choice');
    window.usbCancel = false;
    screen.close();
    // The printer that was picked stays the one, whatever else the browser knows.
    window.usbOther = window.usbGone = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(() => !document.getElementById('connect').hidden && !says.textContent, 'offers to connect again');
    window.usbGone = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(() => says.textContent === 'QL-570 ready', 'the same printer again');
    // Two that look the same: only the one that is picked, and after a reload it must be picked again.
    makeTwins();
    look();
    await wait(() => !document.getElementById('connect').hidden, 'cannot tell which');
    connect();
    await wait(() => says.textContent === 'QL-570 ready', 'the second one');
    usbTwins.reverse();
    look();
    await new Promise(r => setTimeout(r, 200));
    if (says.textContent !== 'QL-570 ready') throw new Error('took the other one: ' + says.textContent);
    usbTwins.shift();
    look();
    await wait(() => !document.getElementById('connect').hidden, 'the other one is not the one');
    delete window.usbTwins;
    connect();
    await wait(() => says.textContent === 'QL-570 ready' && document.getElementById('connect').hidden, 'back to the first');`);

  // Printing: every dot on the screen reaches the printer, once per copy.
  const print = await run(`
    if (!document.getElementById('connect').hidden || document.getElementById('picker').open) throw new Error('still offers to connect');
    sent.length = 0;
    document.getElementById('copies').value = 2;
    button('Print').click();
    await wait(() => /^Printed/.test(document.getElementById('message').textContent), 'printed');
    return { says: document.getElementById('message').textContent, sent, shown: picture() };`);
  assert.equal(print.says, 'Printed 2 labels.');
  same(printed(print.sent), print.shown + print.shown, 'the printer gets the dots on the screen');
  const upright = await run(`
    sent.length = 0;
    document.getElementById('copies').value = 1;
    document.getElementById('turn').click();
    button('Print').click();
    await wait(() => document.getElementById('message').textContent === 'Printed 1 label.', 'printed');
    const shown = picture();
    document.getElementById('undo').click();
    await wait(() => dots() === ${made}, 'turned back');
    return { sent, shown };`);
  same(printed(upright.sent), picture(696, 271, (x, y) => upright.shown[(695 - x) * 271 + y] === '1'), 'a turned label is turned back');

  await phone('with a printer', ['Save PDF', 'Print']);
  // On the narrowest phones a long name gets its own row instead of running into the buttons.
  window.setContentSize(320, 700);
  assert.deepEqual(await run(`
    await wait(() => innerWidth === 320, 'the narrowest window');
    const printer = document.getElementById('printer'), keys = document.getElementById('keys').getBoundingClientRect.bind(document.getElementById('keys')), fits = [];
    for (const [text, bad] of [['QL-820NWB ready', false], ['QL-820NWB has 62 × 100 mm (DK-11202)', false], ['QL-820NWB: LIBUSB_ERROR_ACCESS', true]]) {
      printer.textContent = text;
      printer.classList.toggle('bad', bad);
      const range = document.createRange(); range.selectNodeContents(printer);
      const words = range.getBoundingClientRect(), k = keys();
      fits.push((words.right <= k.left || words.bottom <= k.top) && k.right <= innerWidth);
    }
    const short = document.getElementById('roll-short'), was = short.textContent;
    short.textContent = '62 × 100 mm';
    fits.push(short.scrollWidth <= short.clientWidth);
    short.textContent = was;
    return fits;`), [true, true, true, true], 'long printer names, and the size of the roll');
  window.setContentSize(1300, 900);
  await run(`await wait(() => innerWidth === 1300, 'the wide window');`);

  // The PDF holds the same dots on a page of 62 × 29 mm.
  const pdf = await run(`document.getElementById('pdf').click(); const s = await wait(() => saved[0], 'a PDF'); return { name: s.name, data: await bytes(s), shown: picture() };`);
  assert.equal(pdf.name, 'Šaht- 3-4.pdf');
  checkPdf(pdf.data, [732, 341], [696, 271], [18, 35], pdf.shown);
  const turned = await run(`
    saved.length = 0;
    document.getElementById('turn').click();
    await wait(() => document.querySelector('#sheet canvas').width === 271, 'the turned label');
    document.getElementById('pdf').click();
    const data = await bytes(await wait(() => saved[0], 'a PDF')), shown = picture();
    document.getElementById('undo').click();
    await wait(() => dots() === ${made}, 'turned back');
    return { data, shown };`);
  checkPdf(turned.data, [341, 732], [271, 696], [35, 18], turned.shown);

  // A backup restores into an empty browser, or into the version with a back end and back.
  const backup = await run(`saved.length = 0; button('Export').click(); return bytes(await wait(() => saved[0], 'a backup'));`);
  await empty();
  await open();
  const back = await run(`
    if (blocks() !== 1 || button('Shelf')) throw new Error('not empty');
    button('Import').click();
    give('backup', new File([Uint8Array.from(atob('${backup}'), c => c.charCodeAt(0))], 'b.json'));
    await wait(() => blocks() === 2 && button('Shelf'), 'the backup is back');
    await wait(() => dots() === ${made}, 'the same dots');
    button('Import').click();
    give('backup', new File(['{}'], 'b.json'));
    await wait(() => /not a Tacky backup/.test(document.getElementById('message').textContent), 'refuses other files');
    document.getElementById('undo').click();
    await wait(() => blocks() === 1, 'undo');
    return true;`);
  assert.ok(back);

  let job = [];
  // A pretend network printer, on one of the ports that may be chosen in the app.
  let lan;
  for (let port = 9100; !lan && port < 9110; port++) await new Promise(r => {
    const printer = net.createServer(s => s.on('data', d => job.push(...d)).on('end', () => s.end())).listen(port, '127.0.0.1');
    printer.once('listening', () => { lan = `127.0.0.1:${port}`; r(); }).once('error', r);
  });
  assert.ok(lan, 'a free port from 9100 to 9109');
  writeFileSync(path.join(data, 'printer.json'), JSON.stringify({ address: lan, model: 'QL-570' }));
  server = spawn('node', ['dist/main.mjs'], { stdio: ['ignore', 'pipe', 'inherit'], env: {
    ...process.env, HOST: '127.0.0.1', LABEL_DATA: data, LABEL_PRINTER: '',
  } });
  // Only the address that our own server says it has.
  serverUrl = await new Promise((ok, no) => {
    let said = '';
    server.stdout.on('data', d => { said += d; const at = said.match(/http:\S+:\d+/); if (at) ok(`${at[0]}/`); });
    server.once('exit', code => no(new Error(`The back end stopped with ${code}: ${said}`)));
  });
  const restore = file => run(`
    if (blocks() !== 1 || button('Shelf')) throw new Error('not empty');
    button('Import').click();
    give('backup', new File([Uint8Array.from(atob('${file}'), c => c.charCodeAt(0))], 'b.json'));
    await wait(() => blocks() === 2 && button('Shelf') && dots() === ${made}, 'the backup is back');
    const stored = async () => (await (await fetch('/state', { headers: { 'x-label-maker': localStorage.getItem('editor') } })).json()).label?.root.kind === 'split';
    await new Promise(r => setTimeout(r, 700));
    if (location.href.startsWith('${serverUrl}')) await wait(stored, 'the back end has the label');`);
  await open('', serverUrl);
  await restore(backup);
  await open('', serverUrl);
  const viaServer = await run(`
    await wait(() => blocks() === 2 && dots() === ${made}, 'the label after a reload');
    // First of all: without this it could be the real printer on this computer.
    await wait(() => document.getElementById('printer').textContent === 'QL-570 at ${lan}', 'the printer that was chosen, and not more than it says');
    button('Print').click();
    await wait(() => document.getElementById('message').textContent === 'Sent 1 label to the printer.', 'sent');
    // Another network printer, from the screen for it.
    const dialog = document.getElementById('picker');
    document.getElementById('printer').click();
    const network = await wait(() => [...dialog.querySelectorAll('.way')].find(w => w.querySelector('form')), 'the form');
    if (network.ariaCurrent !== 'true' || dialog.querySelector('input').value !== '${lan}') throw new Error('does not show what is used');
    const use = address => { dialog.querySelector('input').value = address; dialog.querySelector('select').value = 'QL-820NWB'; button('Use this printer').click(); };
    use('127.0.0.1:9');
    await wait(() => /do not use that port/.test(dialog.querySelector('[role=alert]').textContent), 'refuses other ports');
    use('${lan}');
    await wait(() => !dialog.open && document.getElementById('message').textContent === 'QL-820NWB is connected.', 'the other model');
    // Somebody else chooses the first one again: this page must say so.
    await fetch('/printer/choice', { method: 'PUT', headers: { 'x-label-maker': 'a'.repeat(32) }, body: JSON.stringify({ address: '${lan}', model: 'QL-570' }) });
    button('Print').click();
    await wait(() => /printer changed/.test(document.getElementById('message').textContent), 'does not print on another one');
    look();
    await wait(() => document.getElementById('printer').textContent === 'QL-570 at ${lan}', 'shows the other one');
    button('Export').click();
    return { file: await bytes(await wait(() => saved[0], 'a backup')), shown: picture() };`);
  same(printed(job), viaServer.shown, 'the network printer gets the dots on the screen');
  await empty();
  await open();
  await restore(viaServer.file);

  await work(url, window, run, open);

  // The version at the bottom of the sidebar opens the changelog.
  await run(`
    const release = document.getElementById('release'), dialog = document.getElementById('picker');
    const version = '${JSON.parse(readFileSync('package.json', 'utf8')).version}';
    if (!release.textContent.startsWith('v' + version + ' ') || !/ [A-Z][a-z]{2} \\d{1,2} \\d{4}$/.test(release.textContent)) throw new Error('the version: ' + release.textContent);
    release.click();
    const versions = [...dialog.querySelectorAll('h3')].map(h => h.textContent.split(' ')[0]);
    if (!dialog.open || versions.at(-1) !== '0.1.0' || !versions.includes(version)) throw new Error('the changelog: ' + versions);
    if (/\\*\\*|\\]\\(|^#/m.test(dialog.innerText)) throw new Error('raw Markdown in the changelog');
    dialog.close();`);

  // The privacy policy opens too.
  await run(`
    document.getElementById('privacy').click();
    const dialog = document.getElementById('picker');
    if (!dialog.open || !/have no setting to turn this off/.test(dialog.textContent) || /\\]\\(|^#/m.test(dialog.innerText)) throw new Error('the privacy policy');
    dialog.close();`);

  // Themes last, and never change the label. Without WebUSB there is only the PDF.
  const before = await run(`if (document.documentElement.dataset.theme !== 'slopstrap') throw new Error('the default theme'); localStorage.setItem('theme', 'standard'); return dots();`);
  await open('?no-usb');
  assert.deepEqual(await run(`return [document.documentElement.dataset.theme, dots(), document.getElementById('print').hidden, document.getElementById('printer').textContent];`),
    ['standard', before, true, '']);
  assert.match(await run(`document.getElementById('connect').click(); return document.getElementById('picker').textContent;`), /cannot use USB printers.*Chrome or Edge.*cannot reach a network printer/s);
  console.log('The version without a back end works, and backups move both ways.');
  finish(0);
}).catch(e => { console.log(e); finish(1); });
