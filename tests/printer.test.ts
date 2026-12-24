import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { choices, openNetwork } from '../src/server/links.ts';
import { Store } from '../src/server/store.ts';
import { type Found, openUsb, Printer } from '../src/shared/printer.ts';
import { MODELS } from '../src/shared/raster.ts';

const QL570 = MODELS.find(m => m.name === 'QL-570')!;
const image = { width: 696, height: 271, bits: new Uint8Array(87 * 271) };
const packet = (set: Record<number, number> = {}) => Object.assign(new Uint8Array(32), { 0: 0x80, 1: 0x20, 10: 62, 17: 29, ...set });

/** A printer that gives these answers in turn, and then none. */
function pretend(answers: (Uint8Array | null)[], sent: Uint8Array[] = []) {
  const found: Found = { key: 'one', model: QL570, answers: true, open: async () => ({
    write: async data => { sent.push(data); }, read: async () => answers.shift() ?? null, close: async () => {},
  }) };
  return { printer: new Printer(async () => found), sent };
}
const labels = (sent: Uint8Array[]) => sent.filter(d => d.length > 1000).length;

test('prints nothing before the printer has said which roll it has', async () => {
  for (const [what, answer] of [['no answer', null], ['half an answer', packet().slice(0, 9)], ['an error without a reason', packet({ 18: 2 })],
    ['an open cover', packet({ 9: 0x10 })], ['another roll', packet({ 17: 100 })]] as const) {
    const { printer, sent } = pretend([answer]);
    await assert.rejects(printer.print('62x29', image, 1), Error, what);
    assert.equal(labels(sent), 0, what);
  }
  const { printer, sent } = pretend([packet(), packet({ 18: 1 }), packet({ 18: 6 })]);
  assert.deepEqual(await printer.print('62x29', image, 1), { printed: 1, confirmed: true });
  assert.equal(labels(sent), 1);
});

test('shows what is wrong with the printer, and notices when it is solved', async () => {
  const { printer } = pretend([packet({ 9: 0x10 }), null, packet()]);
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', id: 'usb one', roll: '62x29', fault: 'The printer cover is open.' });
  assert.match((await printer.state()).fault!, /does not answer/);
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', id: 'usb one', roll: '62x29' });
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', id: 'usb one', roll: '62x29' }, 'does not ask again');
});

test('a failed print is looked into', async () => {
  const { printer } = pretend([packet(), packet({ 9: 0x10, 18: 2 }), packet({ 9: 0x10 })]);
  await assert.rejects(printer.print('62x29', image, 1), /cover is open/);
  assert.equal((await printer.state()).fault, 'The printer cover is open.');
});

test('a USB printer that takes only a part stops the job', async () => {
  const port = { interfaceNumber: 0, alternate: { interfaceClass: 7, endpoints: [{ direction: 'in', endpointNumber: 1 }, { direction: 'out', endpointNumber: 2 }] } };
  const device = { configuration: { interfaces: [port] }, open: async () => {}, close: async () => {}, claimInterface: async () => {}, releaseInterface: async () => {} } as unknown as USBDevice;
  let taken = 0;
  const link = await openUsb(device, { out: async (_, data) => ++taken === 1 ? data.length : 0, in: async () => null });
  await link.write(new Uint8Array(100));
  taken = 0;
  await assert.rejects(link.write(new Uint8Array(50000)), /stopped taking data/);
  assert.equal(taken, 2);
});

test('a network printer that takes no more data does not hold up the next job', { timeout: 10000 }, async t => {
  const stuck: net.Socket[] = [];
  const server = net.createServer(s => { s.pause(); s.on('error', () => {}); stuck.push(s); }).listen(0, '127.0.0.1');
  t.after(() => { stuck.forEach(s => s.destroy()); server.close(); });
  await new Promise(r => server.once('listening', r));
  const link = await openNetwork('127.0.0.1', (server.address() as net.AddressInfo).port, 300);
  await assert.rejects((async () => { for (;;) await link.write(new Uint8Array(4 << 20)); })(), /stopped taking data/);
  await link.close();
});

test('remembers the network printer that was chosen, if something answers there', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tacky-choice-'));
  // One port where something answers, and one of which we know that nothing does.
  const servers: net.Server[] = [], ports: number[] = [];
  for (let port = 9100; ports.length < 2 && port < 9110; port++) await new Promise<void>(r => {
    const s = net.createServer(c => c.end()).listen(port, '127.0.0.1');
    s.once('listening', () => { servers.push(s); ports.push(port); r(); }).once('error', () => r());
  });
  t.after(() => { servers[0]?.close(); return rm(dir, { recursive: true }); });
  assert.equal(ports.length, 2, 'two free ports from 9100 to 9109');
  await new Promise(r => servers[1].close(r));
  const usb = { address: '', model: 'QL-820NWB' }, mine = { address: `127.0.0.1:${ports[0]}`, model: 'QL-810W' };

  const choice = choices(new Store(dir));
  assert.deepEqual(await choice.get(), usb);
  for (const [address, why] of [['127.0.0.1:22', /do not use that port/], ['127.0.0.1:80/x', /not an address/], ['user@host', /not an address/], ['no such printer', /not an address/], ['tcp://', /not an address/], ['  ', /not an address/], ['8.8.8.8', /not in your own network/], ['[2001:4860:4860::8888]', /not in your own network/], [`localhost:${ports[1]}`, /Nothing answers/], [`127.0.0.1:${ports[1]}`, /Nothing answers/]] as const)
    await assert.rejects(choice.set({ ...mine, address }), why, address);
  await assert.rejects(choice.set({ ...mine, model: 'QL-1' }), /Unknown printer model/);
  assert.deepEqual(await choice.get(), usb, 'nothing wrong is remembered');

  await choice.set({ ...mine, address: ` tcp://${mine.address}/ ` });
  assert.deepEqual(await choices(new Store(dir)).get(), mine, 'also after a restart');
  const found = await choice.find();
  assert.deepEqual([found?.model.name, found?.answers], ['QL-810W', false]);
  await choice.set({ ...mine, address: `localhost:${ports[0]}` });
  await Promise.all([choice.set({ ...mine, model: 'QL-720NW' }), choice.set(usb)]);
  assert.deepEqual(await choice.get(), usb, 'the last choice stays, also if an earlier one takes longer');

  const fixed = choices(new Store(dir), `tcp://${mine.address}`, 'QL-720NW');
  assert.deepEqual(await fixed.get(), { ...mine, model: 'QL-720NW', fixed: true });
  await assert.rejects(fixed.set(usb), /LABEL_PRINTER/);
  assert.equal((await choices(new Store(dir), 'usb').get()).fixed, true);
  assert.throws(() => choices(new Store(dir), 'tcp://192.168.1.50', 'QL-1'), /Unknown printer model/);
  assert.throws(() => choices(new Store(dir), 'tcp://'), /not an address/, 'and does not take USB instead');
});

test('prints only on the printer that was shown, and knows nothing about the next one', async () => {
  const { printer: first, sent } = pretend([packet()]);
  assert.equal((await first.state()).roll, '62x29');
  const found: Found = { key: 'QL-810W 192.168.1.50', model: MODELS.find(m => m.name === 'QL-810W')!, answers: false, at: '192.168.1.50', open: async () => ({ write: async d => { sent.push(d); }, read: null, close: async () => {} }) };
  let now: Found = found;
  const usb: Found = { key: 'one', model: QL570, answers: true, open: async () => ({ write: async () => {}, read: async () => packet(), close: async () => {} }) };
  const printer = new Printer(async () => now);
  now = usb;
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', id: 'usb one', roll: '62x29' });
  now = found;
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-810W', id: 'QL-810W 192.168.1.50', roll: undefined, silent: true, at: '192.168.1.50' }, 'not the roll of the one before');
  const before = labels(sent);
  await assert.rejects(printer.print('62x29', image, 1, 'usb one'), /printer changed/);
  now = { ...usb, key: 'two' };
  await assert.rejects(printer.print('62x29', image, 1, 'usb one'), /printer changed/, 'also from one USB printer to another');
  now = found;
  assert.equal(labels(sent), before);
  await printer.print('62x29', image, 1, 'QL-810W 192.168.1.50');
  assert.equal(labels(sent), before + 1);
});
