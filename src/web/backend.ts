// Where labels are kept and how they are printed. The page works with either
// of two: the app's server, or the browser alone.
import type { Label } from '../shared/label.ts';
import type { PrinterChoice, PrinterState, PrintResult } from '../shared/printer.ts';
import type { Bitmap } from '../shared/raster.ts';

/** `past` and `future` are the labels undo and redo go through, nearest last.
 *  `at` is when it last changed: the newest wins. */
export type State = { remember: boolean; label: Label | null; past?: Label[]; future?: Label[]; at?: number };
export type Templates = Record<string, Label>;

export type Backend = {
  state(): Promise<State>;
  setState(s: State): Promise<unknown>;
  templates(): Promise<Templates>;
  /** Null deletes. Refuses a name that is in use, unless told to `replace`. */
  setTemplate(name: string, label: Label | null, replace?: boolean): Promise<Templates>;
  addImage(png: Blob): Promise<string>;
  image(id: string): Promise<Blob | null>; // null: there is no such picture
  printer(): Promise<PrinterState>;
  print(roll: string, image: Bitmap, copies: number, id?: string): Promise<PrintResult>;
  /** Back end only: whether to use USB or a printer on the network. */
  choice?: () => Promise<PrinterChoice>;
  choose?: (c: PrinterChoice) => Promise<PrinterChoice>;
  /** Browser only: asks the person to pick a printer. Missing if it cannot print. */
  connect?: () => Promise<boolean>; // false: nothing was picked
};

/** This browser's (or app's) permanent ID. Its label and undo steps are kept
 *  under it; saved labels and pictures are shared by everyone. */
function editorId() {
  const fresh = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('');
  try {
    const id = localStorage.getItem('editor') ?? fresh();
    localStorage.setItem('editor', id);
    return id;
  } catch { return fresh(); } // storage is blocked: lasts until the page closes
}

export function serverBackend(): Backend {
  const editor = editorId();
  async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
    const raw = body instanceof Blob;
    const res = await fetch(url, {
      method, headers: { 'x-label-maker': editor, ...(raw ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: `The app answered with an error (${res.status}).` }));
    if (!res.ok) throw new Error(data.error);
    return data as T;
  }
  return {
    state: () => call('GET', '/state'),
    setState: s => call('PUT', '/state', s),
    templates: () => call('GET', '/templates'),
    setTemplate: (name, label, replace) => call('PUT', '/templates', { name, label, replace }),
    addImage: async png => (await call<{ id: string }>('POST', '/images', png)).id,
    async image(id) {
      const res = await fetch(`/images/${id}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`A picture could not be read (${res.status}).`);
      return res.blob();
    },
    printer: () => call('GET', '/printer'),
    choice: () => call('GET', '/printer/choice'),
    choose: c => call('PUT', '/printer/choice', c),
    print: (roll, { width, height, bits }, copies, id) => call('POST', '/print', { roll, width, height, bits: toBase64(bits), copies, id }),
  };
}

export function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
