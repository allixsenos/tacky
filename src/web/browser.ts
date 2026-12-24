// The app without a server: labels live in this browser, and Chromium browsers
// print over USB themselves.
import { BROTHER, type Found, message, modelOf, openUsb, Printer } from '../shared/printer.ts';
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

// --- the printer -------------------------------------------------------------------

function fromBrowser(device: USBDevice): Found | null {
  const model = modelOf(device);
  return model ? {
    key: `${device.productId} ${device.serialNumber}`, model, answers: true,
    async open() {
      // A read cannot be given up, so one that is still waiting is used again.
      let waiting: Promise<Uint8Array | null> | null = null;
      try {
        return await openUsb(device, {
          out: (endpoint, data) => Promise.race([
            device.transferOut(endpoint, data as Uint8Array<ArrayBuffer>),
            new Promise((_, no) => setTimeout(no, 20000, new Error('The printer stopped taking data.'))),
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
  const printer = new Printer(async () => {
    for (const device of await usb?.getDevices() ?? []) {
      const found = fromBrowser(device);
      if (found) return found;
    }
    return null;
  });
  let asked = false;
  const templates = async () => await get<Templates>('templates') ?? {};
  return {
    state: async () => await get<State>('state') ?? { remember: true, label: null },
    async setState(s) {
      await put('state', s.remember ? s : { remember: false, label: null });
      if (!asked) navigator.storage?.persist?.(); // asks the browser not to clear this to save space
      asked = true;
    },
    templates,
    async setTemplate(name, label) {
      const { [name]: _, ...rest } = await templates();
      const next = label ? { ...rest, [name]: label } : rest;
      await put('templates', next);
      return next;
    },
    async addImage(png) {
      const id = `${[...crypto.getRandomValues(new Uint8Array(10))].map(n => n.toString(16).padStart(2, '0')).join('')}.png`;
      await put(`image ${id}`, png);
      return id;
    },
    async image(id) {
      const png = await get<Blob>(`image ${id}`);
      if (!png) throw new Error('The image file is missing.');
      return png;
    },
    printer: () => printer.state(),
    print: (roll, image, copies) => printer.print(roll, image, copies),
    connect: usb && (async () => {
      try { await usb.requestDevice({ filters: [{ vendorId: BROTHER }] }); }
      catch (e) { if ((e as Error).name !== 'NotFoundError') throw e; } // nothing picked
    }),
  };
}
