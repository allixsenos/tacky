// Everything the app remembers, as plain files in one folder:
//   editors/        per browser or app: the label being edited and its undo steps
//   templates.json  saved labels by name
//   images/         uploaded pictures, named by their content
//   printer.json    the network printer that was chosen, if any
import { createHash } from 'node:crypto';
import { renameSync, rmdirSync, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type Label, withTemplate } from '../shared/label.ts';
import type { PrinterChoice } from '../shared/printer.ts';
import type { State } from '../web/backend.ts';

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

  /** `check` can still stop it, right before the new file takes the place of the old one. */
  private async save(name: string, data: string | Uint8Array, check?: () => void) {
    const file = path.join(this.dir, name), temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(temp, data);
    try { check?.(); renameSync(temp, file); } catch (e) { await rm(temp, { force: true }); throw e; }
  }

  /** `editor` is the permanent ID a browser or app gave itself. */
  async state(editor: string) {
    const file = `editors/${editor}.json`;
    const mine = await this.load<State | null>(file, null);
    if (mine) return mine;
    // Before there were IDs one label was kept for everybody. The first to ask gets it.
    await mkdir(path.join(this.dir, 'editors'), { recursive: true });
    await rename(path.join(this.dir, 'state.json'), path.join(this.dir, file)).catch(() => {});
    return this.load<State>(file, { remember: true, label: null });
  }
  /** Tabs of one browser store the same label, and an older change can arrive last. */
  setState = (editor: string, s: State) => this.inTurn(async () => {
    const file = `editors/${editor}.json`, now = await this.load<State | null>(file, null).catch(() => null);
    if (s.at && now?.at && s.at < now.at) return;
    await this.save(file, JSON.stringify(s.remember ? s : { remember: false, label: null, at: s.at }));
  });
  private turn: Promise<unknown> = Promise.resolve();
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.turn.then(job);
    this.turn = run.catch(() => {});
    return run;
  }

  templates = () => this.load<Record<string, Label>>('templates.json', {});
  /** The web version and the Mac app can share the folder. Only one of them can make
   *  the folder that serves as the lock, and the others wait. */
  async setTemplate(name: string, label: Label | null, replace = false) {
    const lock = path.join(this.dir, 'templates.lock');
    await mkdir(this.dir, { recursive: true });
    while (!await mkdir(lock).then(() => true, e => { if (e.code !== 'EEXIST') throw e; })) {
      // Whoever made it that long ago has stopped. Looks and removes in one go, or it
      // could remove one that was made in between.
      try { if (Math.abs(Date.now() - statSync(lock).mtimeMs) > 10000) rmdirSync(lock); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
      await new Promise(r => setTimeout(r, 10 + Math.random() * 20));
    }
    const mine = statSync(lock);
    const lost = () => { const now = statSync(lock, { throwIfNoEntry: false }); return now?.ino !== mine.ino || now.mtimeMs !== mine.mtimeMs; };
    try {
      const next = JSON.stringify(withTemplate(await this.templates(), name, label, replace), null, 1);
      // This computer may have been asleep in between.
      await this.save('templates.json', next, () => { if (lost()) throw new Error('Another copy of Tacky changed the saved labels. Try again.'); });
    } finally { if (!lost()) rmdirSync(lock); }
  }

  printer = () => this.load<PrinterChoice>('printer.json', { address: '', model: 'QL-820NWB' });
  setPrinter = (c: PrinterChoice) => this.save('printer.json', JSON.stringify(c));

  async addImage(png: Uint8Array) {
    const id = `${createHash('sha256').update(png).digest('hex').slice(0, 20)}.png`;
    await this.save(`images/${id}`, png);
    return id;
  }
  image = (id: string) => /^[0-9a-f]{20}\.png$/.test(id) ? readFile(path.join(this.dir, 'images', id)).catch(e => { if (e.code === 'ENOENT') return null; throw e; }) : null;
}
