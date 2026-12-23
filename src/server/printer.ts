// Finds the printer and prints on it. A connection is anything that can write
// bytes and maybe read them back, so other platforms only need a new `Link`.
import net from 'node:net';
import { WebUSB } from 'usb';
import { getRoll, ROLLS } from '../shared/rolls.ts';
import { ASK_STATUS, type Bitmap, encodeLabel, type Model, MODELS, parseStatus, reset, type Status } from './raster.ts';

const BROTHER = 0x04f9;

type UsbDevice = Awaited<ReturnType<WebUSB['getDevices']>>[number];

type Link = {
  model: Model;
  write(data: Uint8Array): Promise<void>;
  read: ((waitMs: number) => Promise<Uint8Array | null>) | null; // null: cannot answer
  close(): Promise<void>;
};

export type PrinterState = { connected: boolean; model?: string; roll?: string; fault?: string };

const usb = new WebUSB({ allowAllDevices: true });

async function findUsb() {
  for (const device of await usb.getDevices()) {
    const model = device.vendorId === BROTHER && MODELS.find(m => m.productId === device.productId);
    if (model) return { device, model };
  }
  return null;
}

async function openUsb(device: UsbDevice, model: Model): Promise<Link> {
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const port = device.configuration!.interfaces.find(i => i.alternate.interfaceClass === 7);
    if (!port) throw new Error('The printer has no printing interface.');
    // On Linux the system's own printer driver holds the port.
    if (process.platform === 'linux') await device.detachKernelDriver(port.interfaceNumber).catch(() => {});
    await device.claimInterface(port.interfaceNumber);
    const end = (direction: 'in' | 'out') => port.alternate.endpoints.find(e => e.direction === direction)!.endpointNumber;
    const [into, from] = [end('out'), end('in')];
    return {
      model,
      async write(data) {
        for (let i = 0; i < data.length; i += 16384) await device.nativeTransferOut(into, 20000, data.subarray(i, i + 16384));
      },
      async read(waitMs) {
        const until = Date.now() + waitMs;
        while (Date.now() < until) {
          const got = await device.nativeTransferIn(from, 500, 32).catch(() => null);
          if (got?.length) return got;
          await new Promise(r => setTimeout(r, 20));
        }
        return null;
      },
      async close() {
        await device.releaseInterface(port.interfaceNumber).catch(() => {});
        await device.close();
      },
    };
  } catch (e) { await device.close().catch(() => {}); throw e; }
}

function openNetwork(host: string, port: number, model: Model): Promise<Link> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, timeout: 5000 });
    socket.once('timeout', () => socket.destroy(new Error(`The printer at ${host} does not answer.`)));
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.setTimeout(0);
      resolve({
        model, read: null,
        write: data => new Promise((ok, no) => socket.write(data, e => e ? no(e) : ok())),
        close: () => new Promise(ok => socket.end(() => ok())),
      });
    });
  });
}

export class Printer {
  private turn: Promise<unknown> = Promise.resolve();
  private seen = '';   // the USB device whose roll we asked about
  private roll?: string;

  /** `address`: "usb", or "tcp://host[:port]" with the printer's model name. */
  private address: string;
  private modelName: string;
  constructor(address = 'usb', modelName = 'QL-820NWB') { this.address = address; this.modelName = modelName; }

  private alone<T>(job: () => Promise<T>): Promise<T> {
    const run = this.turn.then(job, job);
    this.turn = run.catch(() => {});
    return run;
  }

  private async open(): Promise<Link | null> {
    if (this.address === 'usb') {
      const found = await findUsb();
      return found && openUsb(found.device, found.model);
    }
    const url = new URL(this.address);
    const model = MODELS.find(m => m.name === this.modelName);
    if (!model) throw new Error(`Unknown printer model ${this.modelName}`);
    return openNetwork(url.hostname, Number(url.port) || 9100, model);
  }

  private note(s: Status) {
    this.roll = ROLLS.find(r => r.mm[0] === s.widthMm && r.mm[1] === s.lengthMm)?.id;
  }

  private async ask(link: Link): Promise<Status | null> {
    if (!link.read) return null;
    await link.write(Uint8Array.from([...reset(link.model), ...ASK_STATUS]));
    const packet = await link.read(1500);
    const status = packet && parseStatus(packet);
    if (status) this.note(status);
    return status || null;
  }

  state(): Promise<PrinterState> {
    return this.alone(async () => {
      if (this.address !== 'usb') return { connected: true, model: this.modelName };
      const found = await findUsb();
      if (!found) { this.seen = ''; this.roll = undefined; return { connected: false }; }
      if (found.device.handle !== this.seen) {
        this.seen = found.device.handle;
        this.roll = undefined;
        try {
          const link = await openUsb(found.device, found.model);
          try { await this.ask(link); } finally { await link.close(); }
        } catch (e) { this.seen = ''; return { connected: false, model: found.model.name, fault: message(e) }; }
      }
      return { connected: true, model: found.model.name, roll: this.roll };
    });
  }

  /** Prints copies one at a time and waits for each, so one never runs into the next. */
  print(rollId: string, image: Bitmap, copies: number): Promise<{ printed: number; confirmed: boolean }> {
    return this.alone(async () => {
      const link = await this.open();
      if (!link) throw new Error('No printer found. Check that it is on and connected.');
      try {
        const data = encodeLabel(link.model, rollId, image);
        const before = await this.ask(link);
        if (before?.faults.length) throw new Error(before.faults.join(' '));
        const want = getRoll(rollId);
        if (before && (before.widthMm !== want.mm[0] || before.lengthMm !== want.mm[1])) {
          const has = this.roll ? `a ${getRoll(this.roll).name} roll` : `a ${before.widthMm} × ${before.lengthMm} mm roll`;
          throw new Error(`The printer has ${has}, but this label is for ${want.name}.`);
        }
        for (let i = 0; i < copies; i++) {
          await link.write(data);
          if (link.read) await this.finish(link, i);
        }
        return { printed: copies, confirmed: !!link.read };
      } finally { await link.close().catch(() => {}); }
    });
  }

  private async finish(link: Link, done: number) {
    const so = done ? ` ${done} printed before that.` : '';
    const until = Date.now() + 20000;
    for (let printed = false; Date.now() < until;) {
      const packet = await link.read!(until - Date.now());
      const s = packet && parseStatus(packet);
      if (!s) continue;
      if (s.kind === 'error' || s.faults.length) throw new Error((s.faults.join(' ') || 'The printer reported an error.') + so);
      if (s.kind === 'printed') printed = true;
      if (printed && s.ready) return;
    }
    throw new Error(`The printer did not confirm the label, so check what came out.${so}`);
  }
}

export const message = (e: unknown) => e instanceof Error ? e.message : String(e);
