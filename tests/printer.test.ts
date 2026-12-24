import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { openNetwork } from '../src/server/links.ts';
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
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', roll: '62x29', fault: 'The printer cover is open.' });
  assert.match((await printer.state()).fault!, /does not answer/);
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', roll: '62x29' });
  assert.deepEqual(await printer.state(), { connected: true, model: 'QL-570', roll: '62x29' }, 'does not ask again');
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
