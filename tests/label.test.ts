import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHandler } from '../src/server/handler.ts';
import type { Printer } from '../src/server/printer.ts';
import { Store } from '../src/server/store.ts';
import { blocks, moveBlock, newLabel, place, qrBlock, removeBlock, replaceBlock, setRatio, type Split, textBlock } from '../src/shared/label.ts';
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
  assert.deepEqual(Object.keys((await send('PUT', '/templates', { name: ' Spool ', label })).body), ['Spool']);
  assert.deepEqual((await send('PUT', '/templates', { name: 'Spool', label: null })).body, {});
  assert.equal((await send('POST', '/print', {}, {})).status, 403);
  assert.equal(jobs.length, 0);
  await send('POST', '/print', { roll: '62x29', width: 696, height: 271, bits: '', copies: 999 });
  assert.equal((jobs[0] as unknown[])[2], 100);
  assert.equal((await send('GET', '/../../etc/passwd')).status, 404);
  assert.equal((await send('GET', '/images/..%2Fstate.json')).status, 404);
  await rm(dir, { recursive: true });
});
