// Everything the app remembers, as plain files in one folder:
//   state.json      the label being edited
//   templates.json  saved labels by name
//   images/         uploaded pictures, named by their content
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Label } from '../shared/label.ts';

/** `past` and `future` are the labels undo and redo go through, nearest last. */
export type State = { remember: boolean; label: Label | null; past?: Label[]; future?: Label[] };

export class Store {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }

  private async load<T>(name: string, fallback: T): Promise<T> {
    try { return JSON.parse(await readFile(path.join(this.dir, name), 'utf8')); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
      throw e;
    }
  }

  private async save(name: string, data: string | Uint8Array) {
    const file = path.join(this.dir, name), temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(temp, data);
    await rename(temp, file);
  }

  state = () => this.load<State>('state.json', { remember: true, label: null });
  setState = (s: State) => this.save('state.json', JSON.stringify(s.remember ? s : { remember: false, label: null }));

  templates = () => this.load<Record<string, Label>>('templates.json', {});
  async setTemplate(name: string, label: Label | null) {
    const { [name]: _, ...rest } = await this.templates();
    await this.save('templates.json', JSON.stringify(label ? { ...rest, [name]: label } : rest, null, 1));
  }

  async addImage(png: Uint8Array) {
    const id = `${createHash('sha256').update(png).digest('hex').slice(0, 20)}.png`;
    await this.save(`images/${id}`, png);
    return id;
  }
  image = (id: string) => /^[0-9a-f]{20}\.png$/.test(id) ? readFile(path.join(this.dir, 'images', id)).catch(() => null) : null;
}
