// A dialog that shows the real label once per option.
import type { Label } from '../shared/label.ts';
import { geometry } from '../shared/rolls.ts';
import { drawLabel, prepare } from './draw.ts';
import { el } from './el.ts';

export type Option = { name: string; label: Label; current?: boolean };
export type Group = { title?: string; options: Option[] };

const dialog = document.querySelector<HTMLDialogElement>('#picker')!;
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

let drawing: Promise<unknown> = Promise.resolve();

/** A long label has millions of dots, and a picker keeps a drawing of it for every option. */
function small(full: HTMLCanvasElement) {
  const q = Math.sqrt(500_000 / (full.width * full.height));
  if (q >= 1) return full;
  const c = el('canvas', { width: Math.max(1, Math.round(full.width * q)), height: Math.max(1, Math.round(full.height * q)) }), ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, c.width, c.height);
  return c;
}

/** Makes small drawings of labels, each drawn once it scrolls into view in `root`. */
export function thumbnails(root: Element | null = null) {
  const watcher = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      watcher.unobserve(e.target);
      const thumb = e.target as HTMLElement, label = labels.get(thumb)!;
      // One at a time, letting the page breathe in between.
      drawing = drawing.then(async () => {
        if (!thumb.isConnected) return;
        await prepare(label);
        thumb.replaceChildren(small(drawLabel(label).canvas));
        await new Promise(requestAnimationFrame);
      }).catch(console.error);
    }
  }, { root, rootMargin: '200px' });
  const labels = new WeakMap<HTMLElement, Label>();
  return (label: Label) => {
    const thumb = el('div', { className: 'thumb' });
    labels.set(thumb, label);
    watcher.observe(thumb);
    return thumb;
  };
}

export function openPicker(title: string, groups: Group[], choose: (label: Label) => void, extras: HTMLElement[] = []) {
  const thumbnail = thumbnails(dialog);

  const body = el('div', { className: 'picker-body' });
  const addGroup = (g: Group) => {
    if (!g.options.length) return;
    const tiles = el('div', { className: 'tiles' }, ...g.options.map(o => {
      const geo = geometry(o.label.roll, o.label.lengthMm, o.label.turned);
      const thumb = thumbnail(o.label);
      thumb.style.aspectRatio = `${geo.width} / ${geo.height}`;
      const tile = el('button', { type: 'button', className: 'tile', onclick: () => { dialog.close(); choose(o.label); } }, thumb, el('span', {}, o.name));
      tile.setAttribute('aria-pressed', String(!!o.current));
      return tile;
    }));
    const geo = geometry(g.options[0].label.roll, g.options[0].label.lengthMm, g.options[0].label.turned);
    tiles.style.setProperty('--tile', geo.width < geo.height ? '130px' : geo.width > geo.height * 5 ? '320px' : '220px');
    if (g.title) body.append(el('h3', {}, g.title));
    body.append(tiles);
  };
  groups.forEach(addGroup);

  openDialog(title, body, extras);
  body.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
  return { addGroup };
}
export function openDialog(title: string, body: HTMLElement, extras: HTMLElement[] = []) {
  dialog.replaceChildren(
    el('div', { className: 'picker-head' }, el('h2', {}, title), ...extras,
      el('button', { type: 'button', onclick: () => dialog.close() }, 'Close')),
    body);
  if (!dialog.open) dialog.showModal();
}
export const closePicker = () => dialog.close();
