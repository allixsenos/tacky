import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHandler, knownHost } from '../src/server/handler.ts';
import type { Printer } from '../src/shared/printer.ts';
import { Store } from '../src/server/store.ts';
import { blocks, imageBlock, type Label, moveBlock, newLabel, place, qrBlock, removeBlock, replaceBlock, setRatio, type Split, textBlock } from '../src/shared/label.ts';
import type { Backend } from '../src/web/backend.ts';
import { exportAll, freeName, importAll } from '../src/web/backup.ts';
import { geometry } from '../src/shared/rolls.ts';

test('adding, moving and removing blocks', () => {
  const a = textBlock('a'), q = qrBlock(), c = textBlock('c');
  let root = replaceBlock(a, a.id, t => place(t, 'left', q, 0.4)) as Split;
  assert.deepEqual([root.dir, root.ratio, root.a, root.b], ['row', 0.4, q, a]);
  root = replaceBlock(root, a.id, t => place(t, 'below', c)) as Split;
  assert.deepEqual(blocks(root).map(b => b.id), [q.id, a.id, c.id]);
  const moved = moveBlock(root, q.id, c.id, 'right');
  assert.deepEqual(blocks(moved).map(b => b.id), [a.id, c.id, q.id]);
  assert.equal(moveBlock(root, q.id, q.id, 'left'), root);
  assert.deepEqual(removeBlock(removeBlock(moved, a.id), c.id), q);
  assert.deepEqual(removeBlock(q, q.id), q, 'the last block stays');
  assert.equal((setRatio(setRatio(root, '', now => now + 0.25), '', now => now - 0.05) as Split).ratio.toFixed(2), '0.60');
  assert.equal((setRatio(root, 'b', 0.99) as Split).b.kind === 'split' && ((setRatio(root, 'b', 0.99) as Split).b as Split).ratio, 0.92);
});

test('labels lie landscape and turn', () => {
  assert.deepEqual(geometry('62x29', 0, false), { width: 696, height: 271, totalWidth: 732, totalHeight: 341, rotate: false });
  assert.deepEqual(geometry('62x29', 0, true), { width: 271, height: 696, totalWidth: 341, totalHeight: 732, rotate: true });
  assert.equal(geometry('29x90', 0, false).width, 991);
  const g = geometry('62', 100, false); // 100 mm of 62 mm tape
  assert.deepEqual([g.width, g.height, g.rotate], [1111, 696, true]);
});

test('the back end remembers labels and refuses strangers', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'label-maker-'));
  const jobs: unknown[] = [];
  const printer = { state: async () => ({ connected: true }), print: async (...a: unknown[]) => { jobs.push(a); return { printed: 1, confirmed: true }; } } as unknown as Printer;
  const handle = createHandler(dir, new Store(dir), printer);
  const send = async (method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-label-maker': 'a'.repeat(32) }) => {
    const res = await handle(new Request(`http://x${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const label = newLabel(), other = { 'x-label-maker': 'b'.repeat(32) };
  // A label from before there were IDs goes to the first editor that asks.
  await writeFile(path.join(dir, 'state.json'), JSON.stringify({ remember: true, label }));
  assert.deepEqual((await send('GET', '/state')).body, { remember: true, label });
  assert.deepEqual((await send('GET', '/state', undefined, other)).body, { remember: true, label: null });
  await send('PUT', '/state', { remember: true, label: { ...label, negative: true }, past: [label] }, other);
  assert.deepEqual((await send('GET', '/state')).body, { remember: true, label }, 'editors do not touch each other');
  assert.equal((await send('GET', '/state', undefined, { 'x-label-maker': '../templates' })).status, 403);
  await send('PUT', '/state', { remember: true, label });
  assert.deepEqual((await send('GET', '/state')).body.label, label);
  await send('PUT', '/state', { remember: true, label, past: [label], future: [] });
  assert.deepEqual((await send('GET', '/state')).body, { remember: true, label, past: [label], future: [] });
  await send('PUT', '/state', { remember: false, label, past: [label] });
  assert.deepEqual((await send('GET', '/state')).body, { remember: false, label: null });
  // An older change that arrives late does not replace a newer one.
  for (const at of [5, 9, 7]) await send('PUT', '/state', { remember: true, label: { ...label, lengthMm: at * 10 }, at });
  assert.equal((await send('GET', '/state')).body.label.lengthMm, 90);
  assert.deepEqual(Object.keys((await send('PUT', '/templates', { name: ' Spool ', label })).body), ['Spool']);
  assert.deepEqual((await send('PUT', '/templates', { name: 'Spool', label: null })).body, {});
  await send('PUT', '/templates', { name: 'Shelf', label });
  assert.equal((await send('PUT', '/templates', { name: 'Shelf', label })).status, 200, 'the same one again is fine');
  const refused = await send('PUT', '/templates', { name: 'Shelf', label: { ...label, negative: true } });
  assert.deepEqual([refused.status, refused.body.error], [409, 'There is already a saved label “Shelf”.']);
  assert.deepEqual((await send('PUT', '/templates', { name: 'Shelf', label: { ...label, negative: true }, replace: true })).body.Shelf.negative, true);
  assert.equal((await send('PUT', '/templates', { name: 'x'.repeat(81), label })).status, 400);
  assert.equal((await send('PUT', '/templates', { name: 'constructor', label })).status, 200);
  assert.equal((await send('POST', '/print', {}, {})).status, 403);
  assert.equal(jobs.length, 0);
  await send('POST', '/print', { roll: '62x29', width: 696, height: 271, bits: '', copies: 999 });
  assert.equal((jobs[0] as unknown[])[2], 100);
  // Files beside the page's folder stay private, also when the address hides the dots.
  await mkdir(path.join(dir, 'web'));
  await writeFile(path.join(dir, 'web/page.txt'), 'public');
  await writeFile(path.join(dir, 'web/index.html'), 'the page');
  await writeFile(path.join(dir, 'secret.txt'), 'private');
  const web = createHandler(path.join(dir, 'web'), new Store(dir), printer), read = async (url: string) => (await web(new Request(`http://x${url}`))).text();
  assert.equal(await read('/page.txt'), 'public');
  const { headers } = await web(new Request('http://x/'));
  assert.deepEqual([headers.get('content-security-policy'), headers.get('x-frame-options')], ["frame-ancestors 'none'", 'DENY'], 'no other site can show the page inside its own');
  for (const url of ['/..%2Fsecret.txt', '/x%2F..%2F..%2Fsecret.txt', '/%2e%2e%2fsecret.txt']) assert.doesNotMatch(await read(url), /private/, url);
  assert.equal((await send('GET', '/images/..%2Fstate.json')).status, 404);
  await rm(dir, { recursive: true });
});

test('answers only to addresses that another website cannot take over', () => {
  for (const host of ['localhost', 'localhost:5055', '127.0.0.1:5055', '192.168.1.20', '[::1]:5055', '[fd00::1]', 'raspberrypi:5055', 'homeassistant.local:8000', 'Pi.Home.Arpa', 'nas.lan', 'tacky.internal.', 'labels.example.com:443'])
    assert.ok(knownHost(host, 'Labels.example.com, other.example.org'), host);
  for (const host of ['evil.example', 'evil.example:5055', 'labels.example.com.evil.example', '127.0.0.1.evil.example', 'local.evil.example', 'evillocalhost.example', '1.2.3.4.5', 'evil.example#.local', 'evil.example/.lan', '[::1].evil.example'])
    assert.ok(!knownHost(host, 'labels.example.com'), host);
  assert.ok(!knownHost('evil.example'));
});

test('saved labels survive when several are saved at once, also by two copies of the app', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'label-maker-')), copies = [new Store(dir), new Store(dir)];
  await Promise.all(Array.from({ length: 24 }, (_, i) => copies[i % 2].setTemplate(`Label ${i}`, newLabel())));
  assert.equal(Object.keys(await copies[0].templates()).length, 24);
  // A copy that stopped halfway does not block the others for ever.
  await mkdir(path.join(dir, 'templates.lock'));
  await utimes(path.join(dir, 'templates.lock'), 1, 1);
  await copies[0].setTemplate('One more', newLabel());
  assert.equal(Object.keys(await copies[1].templates()).length, 25);
  assert.ok(!(await readdir(dir)).includes('templates.lock'));
  // One that was asleep for longer than that does not write over what happened meanwhile.
  const read = copies[0].templates;
  copies[0].templates = async () => {
    const all = await read();
    await utimes(path.join(dir, 'templates.lock'), 1, 1);
    await copies[1].setTemplate('Meanwhile', newLabel());
    return all;
  };
  await assert.rejects(copies[0].setTemplate('Too late', newLabel()), /Try again/);
  copies[0].templates = read;
  assert.ok(Object.hasOwn(await copies[0].templates(), 'Meanwhile'));
  // Something else under that name is an error, not an endless wait.
  await writeFile(path.join(dir, 'templates.lock'), '');
  await utimes(path.join(dir, 'templates.lock'), 1, 1);
  await assert.rejects(copies[0].setTemplate('No', newLabel()));
  await rm(dir, { recursive: true });
});

test('a backup keeps every picture, and only changes pictures', async () => {
  const old = 'aaaa.png', picture = { ...imageBlock(old), id: 'p' };
  const label: Label = { ...newLabel(), root: place(textBlock(`see ${old}`), 'right', picture) }, templates = { [old]: { ...label, root: picture } };
  const backend = (image: Backend['image']) => ({ image, addImage: async () => 'new.png' }) as unknown as Backend;
  const { file, lost } = await exportAll(backend(async () => new Blob(['png'])), label, templates);
  assert.equal(lost, 0);
  const got = await importAll(backend(async () => null), file);
  assert.deepEqual(blocks(got.label.root).map(b => b.kind === 'text' ? b.text : b.kind === 'image' && b.image), [`see ${old}`, 'new.png']);
  assert.deepEqual(got.templates, { [old]: { ...label, root: { ...picture, image: 'new.png' } } });
  await assert.rejects(exportAll(backend(async () => { throw new Error('No connection'); }), label, templates), /No connection/);
  assert.equal((await exportAll(backend(async () => null), label, templates)).lost, 1);
  const long = 'x'.repeat(80);
  assert.equal(freeName(long, n => n === long), `${'x'.repeat(76)} (2)`);
  assert.equal(freeName('Shelf', n => ['Shelf', 'Shelf (2)'].includes(n)), 'Shelf (3)');
});
