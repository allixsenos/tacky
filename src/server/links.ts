// How the back end reaches a printer: USB on this machine, or the network.
import net from 'node:net';
import { WebUSB } from 'usb';
import { type Found, type Link, modelOf, openUsb } from '../shared/printer.ts';
import { MODELS } from '../shared/raster.ts';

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
export function openNetwork(host: string, port: number, patience = 60000): Promise<Link> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, timeout: 5000 });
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

/** `address`: "usb", or "tcp://host[:port]" with the printer's model name. */
export function finder(address = 'usb', modelName = 'QL-820NWB'): () => Promise<Found | null> {
  if (address === 'usb') return findUsb;
  const url = new URL(address), model = MODELS.find(m => m.name === modelName);
  if (!model) throw new Error(`Unknown printer model ${modelName}`);
  return async () => ({ key: address, model, answers: false, open: () => openNetwork(url.hostname, Number(url.port) || 9100) });
}
