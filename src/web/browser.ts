// The app without a server: labels live in this browser, and Chromium browsers
// print over USB themselves.
import { BROTHER, type Found, message, modelOf, openUsb, Printer } from '../shared/printer.ts';
import { withTemplate } from '../shared/label.ts';
import type { Backend, State, Templates } from './backend.ts';

// --- storage: one table of named values in IndexedDB -----------------------------

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const open = indexedDB.open('label-maker', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('values');
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(new Error('This browser does not let the app store anything, so labels are lost when you close it.'));
});
database.catch(() => {}); // reported by whoever uses it

async function table<T>(mode: IDBTransactionMode, use: (t: IDBObjectStore) => IDBRequest): Promise<T> {
  const t = (await database).transaction('values', mode);
  const request = use(t.objectStore('values'));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(request.result);
    t.onerror = t.onabort = () => reject(t.error ?? new Error('The label could not be stored.'));
  });
}
const get = <T>(key: string) => table<T | undefined>('readonly', t => t.get(key));
const put = (key: string, value: unknown) => table<void>('readwrite', t => t.put(value, key));
/** Reads and writes in one go, so that two tabs cannot undo each other's change. */
async function update<T>(key: string, change: (now: T | undefined) => T): Promise<T> {
  const t = (await database).transaction('values', 'readwrite'), values = t.objectStore('values');
  return new Promise((resolve, reject) => {
    let next: T, refused: unknown;
    const now = values.get(key);
    now.onsuccess = () => {
      try { values.put(next = change(now.result), key); } catch (e) { refused = e; t.abort(); }
    };
    t.oncomplete = () => resolve(next);
    t.onabort = () => reject(refused ?? t.error ?? new Error('The label could not be stored.'));
  });
}

// --- the printer -------------------------------------------------------------------

const keyOf = (d: USBDevice) => `${d.productId} ${d.serialNumber}`;

function fromBrowser(device: USBDevice): Found | null {
  const model = modelOf(device);
  return model ? {
    key: keyOf(device), model, answers: true,
    async open() {
      // A read cannot be given up, so one that is still waiting is used again.
      let waiting: Promise<Uint8Array | null> | null = null;
      try {
        return await openUsb(device, {
          out: (endpoint, data) => Promise.race([
            device.transferOut(endpoint, data as Uint8Array<ArrayBuffer>).then(r => r.status === 'ok' ? r.bytesWritten : 0),
            new Promise<never>((_, no) => setTimeout(no, 20000, new Error('The printer stopped taking data.'))),
          ]),
          in(endpoint, length, waitMs) {
            const read = waiting ??= device.transferIn(endpoint, length).then(
              r => { waiting = null; return r.data ? new Uint8Array(r.data.buffer) : null; },
              () => { waiting = null; return null; });
            return Promise.race([read, new Promise<null>(r => setTimeout(r, waitMs, null))]);
          },
        });
      } catch (e) {
        console.warn(message(e));
        throw new Error('Another program or the system’s printer driver is using it. You can still save a PDF.');
      }
    },
  } : null;
}

export function browserBackend(): Backend {
  const usb = navigator.usb as USB | undefined; // Chromium browsers only
  // The printer that was picked: the browser may know several. After a reload only a
  // serial number tells for sure which one it was.
  let picked: USBDevice | null = null, key: string | null = null;
  try { key = localStorage.getItem('printer'); } catch {} // storage is blocked
  const isPicked = (d: USBDevice) => d === picked || !!d.serialNumber && keyOf(d) === key;
  const printer = new Printer(async () => {
    for (const device of await usb?.getDevices() ?? []) {
      const found = !key || isPicked(device) ? fromBrowser(device) : null;
      if (found) return found;
    }
    return null;
  });
  let asked = false;
  const templates = async () => await get<Templates>('templates') ?? {};
  return {
    state: async () => await get<State>('state') ?? { remember: true, label: null },
    async setState(s) {
      // Tabs store the same label, and an older change can arrive last.
      await update<State>('state', now => s.at && now?.at && s.at < now.at ? now : s.remember ? s : { remember: false, label: null, at: s.at });
      if (!asked) navigator.storage?.persist?.(); // asks the browser not to clear this to save space
      asked = true;
    },
    templates,
    setTemplate: (name, label, replace) => update<Templates>('templates', now => withTemplate(now ?? {}, name, label, replace)),
    async addImage(png) {
      const id = `${[...crypto.getRandomValues(new Uint8Array(10))].map(n => n.toString(16).padStart(2, '0')).join('')}.png`;
      await put(`image ${id}`, png);
      return id;
    },
    image: async id => await get<Blob>(`image ${id}`) ?? null,
    printer: () => printer.state(),
    print: (roll, image, copies, id) => printer.print(roll, image, copies, id),
    connect: usb && (async () => {
      let device;
      try { device = await usb.requestDevice({ filters: [{ vendorId: BROTHER }] }); }
      catch (e) { if ((e as Error).name !== 'NotFoundError') throw e; return false; } // nothing picked
      if (!modelOf(device)) throw new Error(`Tacky cannot print on ${device.productName || 'this printer'}.`);
      picked = device;
      key = keyOf(device);
      try { localStorage.setItem('printer', key); } catch {}
      printer.forget();
      return true;
    }),
  };
}
