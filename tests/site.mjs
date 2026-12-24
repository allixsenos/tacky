// `npm run test:site`: uses the version without a back end like a person would,
// in a hidden Electron window with a pretend USB printer. Then moves the labels
// to the version with a back end, which prints to a pretend network printer.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { app, BrowserWindow } from 'electron';

process.env.PORT = '5057';
const data = mkdtempSync(path.join(os.tmpdir(), 'label-maker-test-'));
let server;
const finish = code => { server?.kill(); rmSync(data, { recursive: true, force: true }); app.exit(code); };
setTimeout(() => { console.log('Gave up after 60 seconds.'); finish(1); }, 60000);
const url = 'http://localhost:5057/', serverUrl = 'http://localhost:5059/';

const ones = bytes => bytes.reduce((n, b) => { for (; b; b &= b - 1) n++; return n; }, 0);

/** Black dots and lines in what a printer was sent. */
function printed(sent) {
  let black = 0, lines = 0;
  for (let i = 0; i < sent.length; i++) if (sent[i] === 0x67 && sent[i + 1] === 0 && sent[i + 2] === 90) {
    black += ones(sent.slice(i + 3, i + 93)); lines++; i += 92;
  }
  return { black, lines };
}

/** Checks a PDF's page, the place of the picture and its dots. */
function checkPdf(base64, [pageW, pageH], [width, height], [left, bottom], dots) {
  const file = Buffer.from(base64, 'base64'), text = file.toString('latin1'), pt = n => n * 72 / 300;
  const near = (got, want) => got.forEach((n, i) => assert.ok(Math.abs(n - want[i]) < .01, `${got} is not ${want}`));
  near(text.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number), [pageW, pageH].map(pt));
  near(text.match(/q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/).slice(1).map(Number), [width, height, left, bottom].map(pt));
  assert.deepEqual(text.match(/Width (\d+) \/Height (\d+)/).slice(1).map(Number), [width, height]);
  const image = inflateSync(file.subarray(text.indexOf('stream\n', text.indexOf('FlateDecode')) + 7));
  assert.equal(image.length, Math.ceil(width / 8) * height);
  assert.equal(width * height - ones(image), dots, 'the PDF has the dots on the screen');
  const table = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.startsWith('xref', table));
  [...text.slice(table).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
}

// Run in the page.
const helpers = `
  window.wait = async (test, what) => { for (let i = 0; i < 100; i++) { const r = await test(); if (r) return r; await new Promise(r => setTimeout(r, 50)); } throw new Error('Never happened: ' + what); };
  window.button = (text, where = document) => [...where.querySelectorAll('button')].find(b => b.textContent === text);
  window.type = (selector, text) => { const f = document.querySelector(selector); f.value = text; f.dispatchEvent(new Event('input', { bubbles: true })); };
  window.give = (id, file) => { const t = new DataTransfer(); t.items.add(file); const f = document.getElementById(id); f.files = t.files; f.dispatchEvent(new Event('change')); };
  window.saved = [];
  HTMLAnchorElement.prototype.click = function () { saved.push({ name: this.download, blob: fetch(this.href).then(r => r.blob()) }); };
  window.bytes = async s => { let t = ''; for (const b of new Uint8Array(await (await s.blob).arrayBuffer())) t += String.fromCharCode(b); return btoa(t); };
  window.dots = () => { const c = document.querySelector('#sheet canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] < 128; return n; };
  window.blocks = () => document.querySelectorAll('.block').length;
`;

app.whenReady().then(async () => {
  app.dock?.hide();
  await import('../site.mjs');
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
  await run(`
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
    window.unsaved = dots();
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 500));
    if (!window.old) throw new Error('refreshed while typing');`);
  await new Promise(r => setTimeout(r, 4000));
  await run(`for (const ms of [50, 500]) setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), ms);`);
  await refreshed;
  await run(helpers);
  assert.deepEqual(await run(`
    await wait(() => document.querySelector('.block'), 'the label shows');
    const text = await wait(() => document.activeElement.matches('#settings-panel textarea') && document.activeElement, 'the cursor is back');
    return [window.old ?? false, text.value, text.selectionStart, document.getElementById('copies').value, blocks()];`),
  [false, 'Not saved', 3, '4', 2], 'a refresh keeps everything');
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
        buttons: [...bar.querySelectorAll('button')].filter(b => b.offsetWidth).map(b => b.textContent) };`),
    { header: true, bottom: true, low: true, inside: true, buttons: wanted }, state);
  };
  await phone('before connecting', ['Connect printer', 'Save PDF']);
  // A printer that another program holds: the reason gets a row of its own, and nothing hides the end of the page.
  assert.deepEqual(await run(`
    window.usbFault = true;
    button('Connect printer').click();
    const printer = document.getElementById('printer'), box = e => e.getBoundingClientRect();
    await wait(() => /Another program/.test(printer.textContent), 'the fault');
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

  // Printing: every dot on the screen reaches the printer, once per copy.
  const print = await run(`
    button('Connect printer').click();
    await wait(() => document.getElementById('printer').textContent === 'QL-570 ready', 'the printer is ready');
    if (!document.getElementById('connect').hidden) throw new Error('still offers to connect');
    sent.length = 0;
    document.getElementById('copies').value = 2;
    button('Print').click();
    await wait(() => /^Printed/.test(document.getElementById('message').textContent), 'printed');
    return { says: document.getElementById('message').textContent, sent };`);
  assert.equal(print.says, 'Printed 2 labels.');
  assert.deepEqual(printed(print.sent), { black: 2 * made, lines: 2 * 271 }, 'the printer gets the dots on the screen');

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
  const pdf = await run(`document.getElementById('pdf').click(); const s = await wait(() => saved[0], 'a PDF'); return { name: s.name, data: await bytes(s) };`);
  assert.equal(pdf.name, 'Šaht- 3-4.pdf');
  checkPdf(pdf.data, [732, 341], [696, 271], [18, 35], made);
  const turned = await run(`
    saved.length = 0;
    document.getElementById('turn').click();
    await wait(() => document.querySelector('#sheet canvas').width === 271, 'the turned label');
    document.getElementById('pdf').click();
    const data = await bytes(await wait(() => saved[0], 'a PDF')), n = dots();
    document.getElementById('undo').click();
    await wait(() => dots() === ${made}, 'turned back');
    return { data, dots: n };`);
  checkPdf(turned.data, [341, 732], [271, 696], [35, 18], turned.dots);

  // A backup restores into an empty browser, or into the version with a back end and back.
  const backup = await run(`saved.length = 0; button('Export').click(); return bytes(await wait(() => saved[0], 'a backup'));`);
  await window.webContents.session.clearStorageData();
  await open();
  const back = await run(`
    if (blocks() !== 1 || button('Shelf')) throw new Error('not empty');
    give('backup', new File([Uint8Array.from(atob('${backup}'), c => c.charCodeAt(0))], 'b.json'));
    await wait(() => blocks() === 2 && button('Shelf'), 'the backup is back');
    await wait(() => dots() === ${made}, 'the same dots');
    give('backup', new File(['{}'], 'b.json'));
    await wait(() => /not a Tacky backup/.test(document.getElementById('message').textContent), 'refuses other files');
    document.getElementById('undo').click();
    await wait(() => blocks() === 1, 'undo');
    return true;`);
  assert.ok(back);

  let job = [];
  const networkPrinter = net.createServer(s => s.on('data', d => job.push(...d)).on('end', () => s.end())).listen(0, '127.0.0.1');
  await new Promise(r => networkPrinter.once('listening', r));
  server = spawn('node', ['dist/main.mjs'], { stdio: 'inherit', env: {
    ...process.env, PORT: '5059', LABEL_DATA: data, LABEL_PRINTER_MODEL: 'QL-570', LABEL_PRINTER: `tcp://127.0.0.1:${networkPrinter.address().port}`,
  } });
  for (let i = 0; i < 100 && !await fetch(serverUrl).catch(() => null); i++) await new Promise(r => setTimeout(r, 100));
  const restore = file => run(`
    if (blocks() !== 1 || button('Shelf')) throw new Error('not empty');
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
    button('Print').click();
    await wait(() => document.getElementById('message').textContent === 'Sent 1 label to the printer.', 'sent');
    button('Export').click();
    return bytes(await wait(() => saved[0], 'a backup'));`);
  assert.deepEqual(printed(job), { black: made, lines: 271 }, 'the network printer gets the dots on the screen');
  await window.webContents.session.clearStorageData();
  await open();
  await restore(viaServer);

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

  // Themes last, and never change the label. Without WebUSB there is only the PDF.
  const before = await run(`if (document.documentElement.dataset.theme !== 'slopstrap') throw new Error('the default theme'); localStorage.setItem('theme', 'standard'); return dots();`);
  await open('?no-usb');
  assert.deepEqual(await run(`return [document.documentElement.dataset.theme, dots(), document.getElementById('print').hidden, document.getElementById('printer').textContent];`),
    ['standard', before, true, 'To print from here, use Chrome or Edge']);
  console.log('The version without a back end works, and backups move both ways.');
  finish(0);
}).catch(e => { console.log(e); finish(1); });
