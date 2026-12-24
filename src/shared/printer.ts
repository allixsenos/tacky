// Prints labels over any connection that can carry bytes. The connections
// themselves are elsewhere: server/links.ts for Node, web/browser.ts for browsers.
import { ASK_STATUS, type Bitmap, encodeLabel, type Model, MODELS, parseStatus, reset, type Status } from './raster.ts';
import { getRoll, ROLLS } from './rolls.ts';

export type Link = {
  write(data: Uint8Array): Promise<void>;
  read: ((waitMs: number) => Promise<Uint8Array | null>) | null; // null: cannot answer
  close(): Promise<void>;
};
/** A printer that is there but not opened yet. `key` changes when it is another one. */
export type Found = { key: string; model: Model; answers: boolean; at?: string; open(): Promise<Link> };

/** `silent`: a printer that takes labels but never says how it is. `id`: which
 *  printer, or just "usb" while there is none. A label is only printed on the one that was shown. */
export type PrinterState = { connected: boolean; model?: string; roll?: string; fault?: string; silent?: boolean; id?: string; at?: string };
/** What was chosen on the "Connect printer" screen. No address: USB. `fixed`: with settings, so not there. */
export type PrinterChoice = { address: string; model: string; fixed?: boolean };
export type PrintResult = { printed: number; confirmed: boolean };

export const message = (e: unknown) => e instanceof Error ? e.message : String(e);

// --- USB, which Node's usb package and Chromium offer through the same calls ---

export const BROTHER = 0x04f9;
export const modelOf = (d: { vendorId: number; productId: number }) =>
  d.vendorId === BROTHER ? MODELS.find(m => m.productId === d.productId) : undefined;

type Transfers = {
  out(endpoint: number, data: Uint8Array): Promise<number>; // how many bytes the printer took
  in(endpoint: number, length: number, waitMs: number): Promise<Uint8Array | null>;
  beforeClaim?(interfaceNumber: number): Promise<unknown>;
};

export async function openUsb(device: USBDevice, transfers: Transfers): Promise<Link> {
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const port = device.configuration!.interfaces.find(i => i.alternate.interfaceClass === 7);
    if (!port) throw new Error('The printer has no printing interface.');
    await transfers.beforeClaim?.(port.interfaceNumber);
    await device.claimInterface(port.interfaceNumber);
    const end = (direction: 'in' | 'out') => port.alternate.endpoints.find(e => e.direction === direction)!.endpointNumber;
    const [into, from] = [end('out'), end('in')];
    return {
      async write(data) {
        for (let i = 0; i < data.length; i += 16384) {
          const part = data.subarray(i, i + 16384);
          // What follows a gap would print as garbage.
          if (await transfers.out(into, part) !== part.length) throw new Error('The printer stopped taking data.');
        }
      },
      async read(waitMs) {
        const until = Date.now() + waitMs;
        while (Date.now() < until) {
          const got = await transfers.in(from, 32, Math.min(500, until - Date.now()));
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

// --- the printer ---------------------------------------------------------------

export class Printer {
  private turn: Promise<unknown> = Promise.resolve();
  private seen = '';   // the printer whose roll we asked about
  private roll?: string;
  private find: () => Promise<Found | null>;

  constructor(find: () => Promise<Found | null>) { this.find = find; }

  private alone<T>(job: () => Promise<T>): Promise<T> {
    const run = this.turn.then(job, job);
    this.turn = run.catch(() => {});
    return run;
  }

  /** Throws what is wrong with the printer, also when it does not say anything. */
  /** Another one was picked, which can look just the same. */
  forget() { this.seen = ''; }

  private idOf = (found: Found) => found.answers ? `usb ${found.key}` : found.key;

  private async ask(model: Model, link: Link): Promise<Status> {
    await link.write(Uint8Array.from([...reset(model), ...ASK_STATUS]));
    const packet = await link.read!(1500), status = packet && parseStatus(packet);
    if (!status) throw new Error('The printer does not answer. Turn it off and on again.');
    this.roll = ROLLS.find(r => r.mm[0] === status.widthMm && r.mm[1] === status.lengthMm)?.id;
    if (status.faults.length || status.kind === 'error') throw new Error(status.faults.join(' ') || 'The printer reported an error.');
    return status;
  }

  state(): Promise<PrinterState> {
    return this.alone(async () => {
      const found = await this.find();
      if (!found) { this.seen = ''; this.roll = undefined; return { connected: false, id: 'usb' }; }
      const model = found.model.name, id = this.idOf(found);
      if (!found.answers) { this.seen = ''; this.roll = undefined; } // what a USB printer said before is not about this one
      if (found.answers && found.key !== this.seen) {
        this.roll = undefined;
        this.seen = '';
        let link;
        try { link = await found.open(); } catch (e) { return { connected: false, model, id, fault: message(e) }; }
        // With a fault it is asked again the next time, to see when that is solved.
        try { await this.ask(found.model, link); this.seen = found.key; }
        catch (e) { return { connected: true, model, id, roll: this.roll, fault: message(e) }; }
        finally { await link.close().catch(() => {}); }
      }
      return { connected: true, model, id, roll: this.roll, ...(!found.answers && { silent: true, at: found.at }) };
    });
  }

  /** Prints copies one at a time and waits for each, so one never runs into the next. */
  print(rollId: string, image: Bitmap, copies: number, id?: string): Promise<PrintResult> {
    return this.alone(async () => {
      const found = await this.find();
      if (!found) throw new Error('No printer found. Check that it is on and connected.');
      if (id && id !== this.idOf(found)) throw new Error('The printer changed in the meantime. Look which one it is, and print again.');
      const data = encodeLabel(found.model, rollId, image);
      const link = await found.open();
      try {
        const before = link.read && await this.ask(found.model, link), want = getRoll(rollId);
        if (before && (before.widthMm !== want.mm[0] || before.lengthMm !== want.mm[1])) {
          const has = this.roll ? `a ${getRoll(this.roll).name} roll` : `a ${before.widthMm} × ${before.lengthMm} mm roll`;
          throw new Error(`The printer has ${has}, but this label is for ${want.name}.`);
        }
        for (let i = 0; i < copies; i++) {
          await link.write(data);
          if (link.read) await finish(link, i);
        }
        return { printed: copies, confirmed: !!link.read };
      } catch (e) { this.seen = ''; throw e; } // state() looks what is wrong
      finally { await link.close().catch(() => {}); }
    });
  }
}

async function finish(link: Link, done: number) {
  const so = done ? ` ${done} printed before that.` : '';
  const until = Date.now() + 20000;
  for (let printed = false; Date.now() < until;) {
    const packet = await link.read!(until - Date.now()), s = packet && parseStatus(packet);
    if (!s) continue;
    if (s.kind === 'error' || s.faults.length) throw new Error((s.faults.join(' ') || 'The printer reported an error.') + so);
    if (s.kind === 'printed') printed = true;
    if (printed && s.ready) return;
  }
  throw new Error(`The printer did not confirm the label, so check what came out.${so}`);
}
