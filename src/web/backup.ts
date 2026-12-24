// Everything in one file, to keep a copy or to move to another browser or computer.
import { blocks, type Label, MAX_NAME, type Node } from '../shared/label.ts';
import { type Backend, type Templates, toBase64 } from './backend.ts';

type Backup = { app: 'label-maker'; label: Label; templates: Templates; images: Record<string, string> };

/** `lost` pictures are gone from the storage too, which must not stop the backup.
 *  One that cannot be read just now does stop it. */
export async function exportAll(backend: Backend, label: Label, templates: Templates): Promise<{ file: Blob; lost: number }> {
  const images: Backup['images'] = {}, lost = new Set<string>();
  for (const { root } of [label, ...Object.values(templates)]) for (const b of blocks(root)) {
    if (b.kind !== 'image' || images[b.image] || lost.has(b.image)) continue;
    const png = await backend.image(b.image);
    if (png) images[b.image] = toBase64(new Uint8Array(await png.arrayBuffer())); else lost.add(b.image);
  }
  return { file: new Blob([JSON.stringify({ app: 'label-maker', label, templates, images } satisfies Backup)], { type: 'application/json' }), lost: lost.size };
}

/** Stores the pictures and returns the labels that use them. */
export async function importAll(backend: Backend, file: Blob): Promise<{ label: Label; templates: Templates }> {
  let data: Backup;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('This file is not a Tacky backup.'); }
  if (data?.app !== 'label-maker') throw new Error('This file is not a Tacky backup.');
  const ids = new Map<string, string>(); // a picture can get another name here
  for (const [id, base64] of Object.entries(data.images))
    ids.set(id, await backend.addImage(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], { type: 'image/png' })));
  const move = (n: Node): Node => n.kind === 'split' ? { ...n, a: move(n.a), b: move(n.b) } : n.kind === 'image' ? { ...n, image: ids.get(n.image) ?? n.image } : n;
  const moved = (l: Label): Label => ({ ...l, root: move(l.root) });
  return { label: moved(data.label), templates: Object.fromEntries(Object.entries(data.templates).map(([name, l]) => [name, moved(l)])) };
}

/** The name itself, or else "Name (2)" and so on, never too long. */
export function freeName(name: string, taken: (name: string) => boolean) {
  let free = name.trim().slice(0, MAX_NAME);
  for (let n = 2; taken(free); n++) free = `${name.trim().slice(0, MAX_NAME - ` (${n})`.length)} (${n})`;
  return free;
}
