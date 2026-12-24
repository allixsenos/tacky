// Everything in one file, to keep a copy or to move to another browser or computer.
import { blocks, type Label } from '../shared/label.ts';
import { type Backend, type Templates, toBase64 } from './backend.ts';

type Backup = { app: 'label-maker'; label: Label; templates: Templates; images: Record<string, string> };

export async function exportAll(backend: Backend, label: Label, templates: Templates): Promise<Blob> {
  const images: Backup['images'] = {};
  for (const { root } of [label, ...Object.values(templates)]) for (const b of blocks(root)) {
    if (b.kind !== 'image' || images[b.image]) continue;
    const png = await backend.image(b.image).catch(() => null); // a lost picture must not stop the backup
    if (png) images[b.image] = toBase64(new Uint8Array(await png.arrayBuffer()));
  }
  return new Blob([JSON.stringify({ app: 'label-maker', label, templates, images } satisfies Backup)], { type: 'application/json' });
}

/** Stores the pictures and returns the labels that use them. */
export async function importAll(backend: Backend, file: Blob): Promise<{ label: Label; templates: Templates }> {
  let data: Backup;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('This file is not a Label Maker backup.'); }
  if (data?.app !== 'label-maker') throw new Error('This file is not a Label Maker backup.');
  let labels = JSON.stringify({ label: data.label, templates: data.templates });
  for (const [id, base64] of Object.entries(data.images)) {
    const png = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    labels = labels.replaceAll(id, await backend.addImage(new Blob([png], { type: 'image/png' })));
  }
  return JSON.parse(labels);
}
