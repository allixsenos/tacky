// How the back end reaches a printer: USB on this machine, or the network.
import dns from 'node:dns';
import net from 'node:net';
import { WebUSB } from 'usb';
import { type Found, type Link, modelOf, openUsb, type PrinterChoice } from '../shared/printer.ts';
import { MODELS } from '../shared/raster.ts';
import type { Store } from './store.ts';

const usb = new WebUSB({ allowAllDevices: true });

async function findUsb(): Promise<Found | null> {
  for (const device of await usb.getDevices()) {
    const model = modelOf(device);
    if (model) return {
      key: device.handle, model, answers: true,
      open: () => openUsb(device, {
        out: (endpoint, data) => device.nativeTransferOut(endpoint, 20000, data),
        in: (endpoint, length, waitMs) => device.nativeTransferIn(endpoint, Math.max(1, waitMs), length).catch(() => null),
        // On Linux the system's own printer driver holds the port.
        beforeClaim: async n => { if (process.platform === 'linux') await device.detachKernelDriver(n).catch(() => {}); },
      }),
    };
  }
  return null;
}

/** Gives up when the printer takes nothing for `patience`, or later jobs would wait for ever. */
export function openNetwork(host: string, port: number, patience = 60000, lookup?: net.LookupFunction): Promise<Link> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, timeout: 5000, lookup });
    let failed = new Error(`The printer at ${host} does not answer.`);
    socket.once('timeout', () => socket.destroy(failed));
    socket.on('error', e => { failed = e; reject(e); });
    socket.once('connect', () => {
      failed = new Error('The printer stopped taking data.');
      socket.setTimeout(patience);
      resolve({
        read: null,
        write: data => new Promise((ok, no) => socket.write(data, e => e || socket.destroyed ? no(failed) : ok())),
        close: () => new Promise(ok => socket.end(() => ok())),
      });
    });
  });
}

// Addresses that only exist inside a network, and never on the internet.
const inside = new net.BlockList();
for (const [ip, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) inside.addSubnet(ip, bits);
for (const [ip, bits] of [['fc00::', 7], ['fe80::', 10], ['::1', 128]] as const) inside.addSubnet(ip, bits, 'ipv6');

type Setup = { address: string; model: string };
/** `anywhere`: set by whoever runs the server. What people choose in the app must be in
 *  their own network, or anybody could have the labels of the others sent to them. */
function network({ address, model: name }: Setup, anywhere = false): Found {
  const [, host, port] = address.match(/^([\w.-]+|\[[\da-f:.]+\])(?::(\d+))?$/i) ?? fail('That is not an address. It looks like 192.168.1.50 or printer.local.');
  const model = MODELS.find(m => m.name === name);
  if (!model) throw new Error(`Unknown printer model ${name}`);
  const plain = host.replace(/^\[|\]$/g, '');
  return { key: `${name} ${address}`, model, answers: false, at: address, async open() {
    if (!anywhere && net.isIP(plain) && !isInside(plain)) throw new Outside(plain);
    return openNetwork(plain, Number(port) || 9100, undefined, anywhere ? undefined : lookupInside);
  } };
}
const isInside = (ip: string) => inside.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
/** Looks a name up, but only gives the addresses in the own network. */
const lookupInside: net.LookupFunction = (host, options, done) => dns.lookup(host, { ...options, all: true }, (e, all) => {
  if (e) return done(e, []);
  const near = all.filter(a => isInside(a.address));
  if (!near.length) return done(new Outside(host), []);
  if (options.all) done(null, near); else done(null, near[0].address, near[0].family);
});
class Outside extends Error {
  constructor(host: string) { super(`${host} is not in your own network. To use it anyway, start Tacky with LABEL_PRINTER.`); }
}

/** Which printer to use. The settings LABEL_PRINTER ("usb", or "tcp://host[:port]")
 *  and LABEL_PRINTER_MODEL decide, or else what was chosen in the app. */
export function choices(store: Store, setting?: string, model = 'QL-820NWB') {
  const fixed = setting ? { address: setting === 'usb' ? '' : setting.replace(/^tcp:\/\//, '').replace(/\/$/, ''), model } : null;
  if (fixed && setting !== 'usb') network(fixed, true); // complains right at the start, and never takes USB instead
  let turn: Promise<unknown> = Promise.resolve(); // one choice after the other, so that the last one stays
  return {
    async find(): Promise<Found | null> {
      const now = fixed ?? await store.printer();
      return now.address || fixed && setting !== 'usb' ? network(now, !!fixed) : findUsb();
    },
    get: async (): Promise<PrinterChoice> => fixed ? { ...fixed, fixed: true } : store.printer(),
    set(wanted: Setup): Promise<PrinterChoice> {
      const run = turn.then(() => this.take(wanted));
      turn = run.catch(() => {});
      return run;
    },
    async take({ address, model }: Setup): Promise<PrinterChoice> {
      if (fixed) throw new Error('The printer is set with LABEL_PRINTER.');
      const now = { address: String(address).trim().replace(/^tcp:\/\//, '').replace(/\/$/, ''), model: String(model) };
      if (address !== '') {
        // Anyone who can open the app can set this, so it must not reach just any program.
        const found = network(now), port = now.address.match(/:(\d+)$/)?.[1];
        if (port && !/^910\d$/.test(port)) fail('Label printers do not use that port. Leave it out, or use one from 9100 to 9109.');
        const link = await found.open().catch(e => { if (e instanceof Outside) throw e; return fail(`Nothing answers at ${now.address}. Check the address, and that the printer is on and in the same network.`); });
        await link.close();
      }
      await store.setPrinter(now);
      return now;
    },
  };
}
const fail = (text: string): never => { throw new Error(text); };
