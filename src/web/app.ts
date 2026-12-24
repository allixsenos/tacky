import {
  type Block, blocks, findBlock, FRAMES, type FrameStyle, imageBlock, type Label, moveBlock, newLabel,
  type Node, place, qrBlock, removeBlock, replaceBlock, setRatio, type Side, textBlock,
} from '../shared/label.ts';
import { DOTS_PER_MM, FEED, geometry, getRoll, isContinuous, MIN_LINES, ROLLS } from '../shared/rolls.ts';
import type { PrinterState } from '../server/printer.ts';
import type { State } from '../server/store.ts';
import { type Drawing, drawLabel, prepare, type Rect, toBits } from './draw.ts';
import { el } from './el.ts';
import { canReadLocalFonts, type Font, localFonts, suggestedFonts } from './fonts.ts';
import { closePicker, openPicker, type Option } from './picker.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bench = $('bench'), stock = $('stock'), sheet = $('sheet'), messageLine = $('message');
const printButton = $<HTMLButtonElement>('print'), copies = $<HTMLInputElement>('copies');

let label: Label = newLabel();
let selected = label.root.kind === 'split' ? '' : label.root.id;
let scope: 'block' | 'label' = 'block'; // what the side panel is about
let remember = true;
let templates: Record<string, Label> = {};
let drawing: Drawing | null = null;
let printer: PrinterState = { connected: false };
let printing = false;

// --- talking to the back end ----------------------------------------------------

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(url, {
    method, headers: { 'x-label-maker': '1', ...(raw ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `The app answered with an error (${res.status}).` }));
  if (!res.ok) throw new Error(data.error);
  return data as T;
}

function say(text: string, bad = false) {
  messageLine.textContent = text;
  messageLine.classList.toggle('bad', bad);
}
const complain = (e: unknown) => say(e instanceof Error ? e.message : String(e), true);

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => call('PUT', '/state', { remember, label } satisfies State).catch(complain), 400);
}

// --- changing the label -----------------------------------------------------------

/** `quiet` leaves the side panel alone, so typing keeps its place. */
function change(next: Label, { quiet = false } = {}) {
  label = next;
  if (!findBlock(label.root, selected)) selected = blocks(label.root)[0].id;
  if (label.root.kind !== 'split') scope = 'block';
  say('');
  save();
  if (!quiet) showPanels();
  redraw();
}
const withRoot = (root: Node): Label => ({ ...label, root });
const withBlock = <T extends Block>(b: T, patch: Partial<T>): Label =>
  withRoot(replaceBlock(label.root, b.id, now => ({ ...now, ...patch }) as Block));

function select(id: string, about: typeof scope = 'block') {
  if (id === selected && about === scope) return;
  selected = id;
  scope = about;
  showPanels();
  showOverlay();
}

function add(targetId: string, side: Side, added: Block) {
  const box = drawing!.boxes.get(targetId)!;
  // A QR code or picture starts out about square; text gets half.
  const share = added.kind === 'text' ? 0.5
    : side === 'left' || side === 'right' ? Math.min(0.5, box.h / box.w) : Math.min(0.6, Math.max(0.3, box.w / box.h));
  selected = added.id;
  scope = 'block';
  change(withRoot(replaceBlock(label.root, targetId, t => place(t, side, added, share))));
  $('settings-panel').querySelector<HTMLElement>('textarea')?.focus();
}

function pickFile(): Promise<File | null> {
  const input = $<HTMLInputElement>('file');
  input.value = '';
  return new Promise(done => {
    input.onchange = () => done(input.files?.[0] ?? null);
    input.oncancel = () => done(null);
    input.click();
  });
}

/** Asks for a picture and stores it as a PNG no larger than a label needs. */
async function uploadImage(): Promise<string | null> {
  const file = await pickFile();
  if (!file) return null;
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    try { await img.decode(); } catch { throw new Error('That file is not a picture this app can read.'); }
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el('canvas', { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const png = await new Promise<Blob | null>(done => c.toBlob(done, 'image/png'));
    if (!png) throw new Error('That picture could not be read.');
    return (await call<{ id: string }>('POST', '/images', png)).id;
  } finally { URL.revokeObjectURL(url); }
}

// --- the label on the bench ---------------------------------------------------------

let drawTurn = 0;
async function redraw() {
  const turn = ++drawTurn, wanted = label;
  await prepare(wanted);
  if (turn !== drawTurn) return;
  drawing = drawLabel(wanted);
  sheet.querySelector('canvas')?.remove();
  sheet.prepend(drawing.canvas);
  fitStock();
  showOverlay();
  showNotes();
}

function fitStock() {
  const g = geometry(label.roll, label.lengthMm, label.turned);
  const style = getComputedStyle(bench);
  const roomW = bench.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const roomH = Math.max(180, bench.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 60);
  const k = Math.min(roomW / g.totalWidth, roomH / g.totalHeight, 1.4);
  stock.style.width = `${g.totalWidth * k}px`;
  stock.style.height = `${g.totalHeight * k}px`;
  const left = (g.totalWidth - g.width) / 2 * k, top = (g.totalHeight - g.height) / 2 * k;
  sheet.style.inset = `${top}px ${left}px`;
}
new ResizeObserver(() => drawing && fitStock()).observe(bench);

const percent = (r: Rect) => {
  const { width, height } = drawing!.canvas;
  return { left: `${r.x / width * 100}%`, top: `${r.y / height * 100}%`, width: `${r.w / width * 100}%`, height: `${r.h / height * 100}%` };
};
const KIND = { text: 'Text', qr: 'QR code', image: 'Picture' } as const;

function showOverlay() {
  if (!drawing) return;
  const focused = document.activeElement?.classList.contains('block');
  sheet.querySelectorAll(':scope > :not(canvas)').forEach(n => n.remove());

  for (const [id, box] of drawing.boxes) {
    const b = findBlock(label.root, id)!;
    const node = el('button', { type: 'button', className: `block${id === selected && scope === 'block' ? ' selected' : ''}` });
    node.dataset.id = id;
    node.setAttribute('aria-label', `${KIND[b.kind]} block`);
    Object.assign(node.style, percent(box));
    const empty = b.kind === 'qr' && !b.data.trim() ? 'Empty QR code' : b.kind === 'text' && !b.text.trim() ? 'Empty text' : '';
    if (empty) node.append(el('span', { className: 'hint' }, empty));
    node.onfocus = () => select(id);
    node.onpointerdown = e => startMove(e, id);
    node.onkeydown = e => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && drawing!.boxes.size > 1) { e.preventDefault(); change(withRoot(removeBlock(label.root, id))); }
    };
    node.ondblclick = () => $('settings-panel').querySelector<HTMLElement>('textarea')?.focus();
    sheet.append(node);
    if (id === selected && focused && scope === 'block') node.focus();
  }

  for (const s of drawing.splits) {
    const row = s.dir === 'row';
    const bar = el('div', { className: `divider ${s.dir}` });
    const { left, top, width, height } = percent(row ? { ...s.area, x: s.at } : { ...s.area, y: s.at });
    Object.assign(bar.style, row ? { left, top, height } : { left, top, width });
    bar.onpointerdown = e => {
      e.preventDefault();
      follow(at => {
        const ratio = row ? (at.x - s.area.x) / s.area.w : (at.y - s.area.y) / s.area.h;
        change(withRoot(setRatio(label.root, s.path, ratio)), { quiet: true });
      });
    };
    sheet.append(bar);
  }

  sheet.classList.toggle('whole', scope === 'label');
  const box = drawing.boxes.get(selected);
  if (!box || scope === 'label') return;
  const spots: [Side, number, number][] = [
    ['left', box.x, box.y + box.h / 2], ['right', box.x + box.w, box.y + box.h / 2],
    ['above', box.x + box.w / 2, box.y], ['below', box.x + box.w / 2, box.y + box.h],
  ];
  for (const [side, x, y] of spots) {
    const plus = el('button', { type: 'button', className: 'add', title: `Add a block ${side === 'left' || side === 'right' ? `on the ${side}` : side}` }, '+');
    plus.setAttribute('aria-label', plus.title);
    const { left, top } = percent({ x, y, w: 0, h: 0 });
    Object.assign(plus.style, { left, top });
    plus.onclick = () => showMenu(side, left, top);
    sheet.append(plus);
  }
}

function showMenu(side: Side, left: string, top: string) {
  sheet.querySelector('.menu')?.remove();
  const target = selected;
  const item = (name: string, make: () => Block | Promise<Block | null>) => el('button', {
    type: 'button', onclick: async () => {
      menu.remove();
      try { const b = await make(); if (b) add(target, side, b); } catch (e) { complain(e); }
    },
  }, name);
  const menu = el('div', { className: 'menu' },
    item('Text', () => textBlock('Text')), item('QR code', qrBlock),
    item('Picture', async () => { const id = await uploadImage(); return id ? imageBlock(id) : null; }));
  Object.assign(menu.style, { left, top: `calc(${top} + 20px)` });
  menu.onkeydown = e => { if (e.key === 'Escape') menu.remove(); };
  sheet.append(menu);
  menu.querySelector('button')!.focus();
}
// Clicking beside the blocks is about the label itself.
bench.addEventListener('pointerdown', e => {
  if ((e.target === bench || e.target === stock) && label.root.kind === 'split') select(selected, 'label');
});
document.addEventListener('pointerdown', e => {
  if (!(e.target as Element).closest('.menu, .add')) sheet.querySelector('.menu')?.remove();
});

/** Reports pointer positions in label dots until the button is let go. */
function follow(move: (at: { x: number; y: number }, e: PointerEvent) => void, end?: () => void) {
  const stop = new AbortController();
  const onMove = (e: PointerEvent) => {
    const r = sheet.getBoundingClientRect(), { width, height } = drawing!.canvas;
    move({ x: (e.clientX - r.left) / r.width * width, y: (e.clientY - r.top) / r.height * height }, e);
  };
  const finish = () => { stop.abort(); end?.(); };
  addEventListener('pointermove', onMove, { signal: stop.signal });
  addEventListener('pointerup', finish, { signal: stop.signal });
  addEventListener('pointercancel', () => stop.abort(), { signal: stop.signal });
}

/** Dragging a block onto another drops it at the nearest side. */
function startMove(down: PointerEvent, id: string) {
  if (down.button) return;
  select(id);
  let goal: { id: string; side: Side } | null = null;
  const mark = el('div', { className: 'drop' });
  follow((at, e) => {
    if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6 && !mark.isConnected) return;
    goal = null;
    mark.remove();
    for (const [other, r] of drawing!.boxes) {
      if (other === id || at.x < r.x || at.y < r.y || at.x > r.x + r.w || at.y > r.y + r.h) continue;
      const px = (at.x - r.x) / r.w, py = (at.y - r.y) / r.h;
      const [side] = ([['left', px], ['right', 1 - px], ['above', py], ['below', 1 - py]] as [Side, number][]).sort((a, b) => a[1] - b[1])[0];
      goal = { id: other, side };
      const half = side === 'left' || side === 'right' ? { ...r, w: r.w / 2 } : { ...r, h: r.h / 2 };
      if (side === 'right') half.x += r.w / 2;
      if (side === 'below') half.y += r.h / 2;
      Object.assign(mark.style, percent(half));
      sheet.append(mark);
    }
  }, () => {
    mark.remove();
    if (goal) change(withRoot(moveBlock(label.root, id, goal.id, goal.side)));
  });
}

// --- the side panel -------------------------------------------------------------------

const setting = (name: string, value: string, onclick: () => void, id = '') =>
  el('button', { type: 'button', className: 'setting', onclick }, el('span', {}, name), el('span', { id }, value));
const frameName = (f: FrameStyle) => FRAMES.find(([id]) => id === f)![1];

/** Opens a picker whose tiles are this label with one thing changed. */
function choices<V>(title: string, list: readonly (readonly [V, string])[], now: V, make: (v: V) => Label, extras?: HTMLElement[]) {
  openPicker(title, [{ options: list.map(([v, name]) => ({ name, label: make(v), current: v === now })) }], change, extras);
}

function showPanels() {
  showSettings();
  const roll = getRoll(label.roll);
  $<HTMLSelectElement>('roll').value = roll.id;
  $('length-field').hidden = !isContinuous(roll);
  if (document.activeElement !== $('length')) $<HTMLInputElement>('length').value = String(label.lengthMm);
}

type Text = Extract<Block, { kind: 'text' }>;

/** Frame and negative as one setting each. A label with a single block has no
 *  use for "this block" next to "the whole label", so there they are the same;
 *  with more blocks the panel is about one or the other. */
function lookSettings(): HTMLElement[] {
  const block = findBlock(label.root, selected)!;
  type Around = 'text' | 'block' | 'label';
  type Look = { frame: FrameStyle; around: Around; negative: 'off' | Around };
  const ONLY_LABEL = scope === 'label', single = label.root.kind !== 'split';
  const whole = ['label', 'The whole label'] as const, text = ['text', 'Just the text'] as const;

  const read = (): Look => {
    const b = findBlock(label.root, block.id)!;
    const own = b.kind === 'text' ? b : null;
    const inverted = b.kind === 'text' ? b.negative === 'block' : b.kind === 'image' && b.negative;
    if (ONLY_LABEL) return { frame: label.frame, around: 'label', negative: label.negative ? 'label' : 'off' };
    if (!single) return { frame: own?.frame ?? 'none', around: own?.frameAround ?? 'block', negative: own?.negative === 'text' ? 'text' : inverted ? 'block' : 'off' };
    return {
      frame: label.frame !== 'none' ? label.frame : own?.frame ?? 'none',
      around: label.frame !== 'none' || own?.frameAround !== 'text' ? 'label' : 'text',
      negative: label.negative !== inverted ? 'label' : own?.negative === 'text' ? 'text' : 'off',
    };
  };
  const write = (l: Look): Label => {
    if (ONLY_LABEL) return { ...label, frame: l.frame, negative: l.negative === 'label' };
    const root = replaceBlock(label.root, block.id, b => {
      if (b.kind === 'image') return { ...b, negative: l.negative === 'block' };
      if (b.kind !== 'text') return b;
      const around = l.around === 'text' ? 'text' : 'block';
      return { ...b, frame: l.around === 'label' ? 'none' : l.frame, frameAround: around, negative: l.negative === 'label' ? 'off' : l.negative };
    });
    return single ? { ...label, root, frame: l.around === 'label' ? l.frame : 'none', negative: l.negative === 'label' } : { ...label, root };
  };

  const now = read(), out: HTMLElement[] = [];
  const places = block.kind !== 'text' || ONLY_LABEL ? [] : [text, single ? whole : ['block', 'This block'] as const];
  if (ONLY_LABEL || single || block.kind === 'text') {
    out.push(setting('Frame', frameName(now.frame), () => choices('Frame', FRAMES, read().frame, frame => write({ ...read(), frame }))));
    if (now.frame !== 'none' && places.length) out.push(setting('Frame around', places.find(([v]) => v === now.around)![1], () =>
      choices('Frame around', places, read().around, around => write({ ...read(), around }))));
  }
  if (ONLY_LABEL || single || block.kind !== 'qr') {
    const options: (readonly [Look['negative'], string])[] = places.length ? [['off', 'Off'], places[1], places[0]] : [['off', 'Off'], [ONLY_LABEL || single ? 'label' : 'block', 'On']];
    out.push(setting('Negative', options.find(([v]) => v === now.negative)![1], () =>
      choices('Negative', options, read().negative, negative => write({ ...read(), negative }))));
  }
  return out;
}

function showSettings() {
  const b = findBlock(label.root, selected)!, many = label.root.kind === 'split';
  const parts: (Element | false)[] = [];
  if (many) {
    const tab = (about: typeof scope, name: string) => {
      const t = el('button', { type: 'button', onclick: () => select(selected, about) }, name);
      t.setAttribute('aria-pressed', String(scope === about));
      return t;
    };
    parts.push(el('div', { className: 'tabs' }, tab('block', KIND[b.kind]), tab('label', 'Whole label')));
  }
  if (scope === 'label') {
    parts.push(el('div', { className: 'rows' }, ...lookSettings()));
  } else {
    if (b.kind === 'text') {
      const text = el('textarea', { value: b.text, rows: 3, oninput: () => change(withBlock(b, { text: text.value }), { quiet: true }) });
      // Read the block afresh on click: typing does not rebuild this panel.
      const now = () => findBlock(label.root, b.id) as Text;
      parts.push(el('label', { className: 'stack' }, 'Text', text), el('div', { className: 'rows' },
        setting('Font', b.font, () => pickFont(now())),
        setting('Size', '', () => pickSize(now()), 'size-value'),
        setting('Position', `${b.valign === 'middle' ? '' : `${b.valign} `}${b.align}`.replace(/^./, c => c.toUpperCase()), () => pickPosition(now())),
        ...lookSettings()));
    } else if (b.kind === 'qr') {
      const data = el('textarea', { value: b.data, rows: 3, placeholder: 'https://', oninput: () => change(withBlock(b, { data: data.value }), { quiet: true }) });
      const now = () => findBlock(label.root, b.id) as typeof b;
      const captions = [['off', 'Nothing'], ['content', 'The link or text itself'], ['own', 'Your own text']] as const;
      const caption = b.caption ?? 'off';
      const own = el('textarea', { value: b.ownCaption ?? '', rows: 2, oninput: () => change(withBlock(b, { ownCaption: own.value }), { quiet: true }) });
      parts.push(el('label', { className: 'stack' }, 'Link or text', data), el('div', { className: 'rows' },
        setting('Under the code', captions.find(([v]) => v === caption)![1], () => choices('Under the code', captions, now().caption ?? 'off', c =>
          withBlock(now(), { caption: c, ...(c === 'own' && !now().ownCaption ? { ownCaption: 'Scan me' } : {}) }))),
        ...(many ? [] : lookSettings())),
        caption === 'own' && el('label', { className: 'stack' }, 'Your text under the code', own));
    } else {
      const threshold = el('input', { type: 'range', min: '5', max: '95', value: String(b.threshold), oninput: () => change(withBlock(b, { threshold: Number(threshold.value) }), { quiet: true }) });
      const now = () => findBlock(label.root, b.id) as typeof b;
      parts.push(
        el('button', { type: 'button', onclick: async () => { try { const image = await uploadImage(); if (image) change(withBlock(now(), { image })); } catch (e) { complain(e); } } }, 'Choose another picture'),
        el('div', { className: 'rows' },
          setting('Size', b.scale === 'fit' ? 'Show all of it' : 'Fill the block', () =>
            choices('Picture size', [['fit', 'Show all of it'], ['fill', 'Fill the block']] as const, now().scale, scale => withBlock(now(), { scale }))),
          setting('Shading', b.tone === 'dither' ? 'Dots, for photos' : 'Solid, for logos', () =>
            choices('Shading', [['threshold', 'Solid, for logos'], ['dither', 'Dots, for photos']] as const, now().tone, tone => withBlock(now(), { tone }))),
          ...lookSettings()),
        el('label', { className: 'stack' }, 'Darkness', threshold));
    }
    parts.push(many && el('button', { type: 'button', onclick: () => change(withRoot(removeBlock(label.root, b.id))) }, `Remove this ${b.kind === 'text' ? 'text' : KIND[b.kind].replace('Picture', 'picture')}`));
  }
  $('settings-panel').replaceChildren(...parts.filter(p => p !== false), el('p', { className: 'note', id: 'block-note' }));
  showNotes();
}

function showNotes() {
  if (!drawing) return;
  const size = drawing.textSizes.get(selected), b = findBlock(label.root, selected);
  const value = document.getElementById('size-value');
  if (value && b?.kind === 'text') value.textContent = b.size === 'fit' ? `Fit${size ? ` (${size})` : ''}` : size && size < b.size ? `${b.size}, shrunk to ${size}` : String(b.size);
  const here = (n: { id: string }) => scope === 'label' || n.id === selected;
  const note = $('block-note'), problem = drawing.problems.find(here);
  note.textContent = (problem ?? drawing.notes.find(here))?.text ?? '';
  note.classList.toggle('bad', !!problem);
  printButton.disabled = printing || drawing.problems.length > 0;
  printButton.title = drawing.problems[0]?.text ?? '';
}

function pickFont(b: Text) {
  const suggested = suggestedFonts(), shown = new Set(suggested.flatMap(([, fonts]) => fonts.map(f => f.family)));
  const option = (f: Font): Option => ({ name: f.family, label: withBlock(b, { font: f.family, weight: f.weight }), current: f.family === b.font });
  const more = el('button', {
    type: 'button', hidden: !canReadLocalFonts(), onclick: async () => {
      more.disabled = true;
      more.textContent = 'Reading fonts…';
      try {
        const fonts = (await localFonts()).filter(f => !shown.has(f.family));
        if (!fonts.length) throw new Error('This browser did not share its fonts.');
        more.remove();
        picker.addGroup({ title: 'All other fonts on this computer', options: fonts.map(option) });
        [...document.querySelectorAll('#picker h3')].at(-1)?.scrollIntoView({ behavior: 'smooth' });
      } catch (e) { closePicker(); complain(e); }
    },
  }, 'Show all fonts');
  const picker = openPicker('Font', suggested.map(([title, fonts]) => ({ title, options: fonts.map(option) })), change, [more]);
}

const SIZES = [24, 36, 48, 64, 80, 100, 130, 160, 200];
function pickSize(b: Text) {
  const exact = el('input', { type: 'number', min: '10', max: '700', value: String(b.size === 'fit' ? drawing?.textSizes.get(b.id) ?? 60 : b.size) });
  const use = () => {
    const size = Math.round(Number(exact.value));
    if (!(size >= 10 && size <= 700)) { exact.focus(); return; }
    closePicker();
    change(withBlock(b, { size }));
  };
  exact.onkeydown = e => { if (e.key === 'Enter') use(); };
  choices('Size', [['fit', 'Fit: as large as possible'], ...SIZES.map(n => [n, String(n)] as const)] as const, b.size, size => withBlock(b, { size }),
    [el('label', { className: 'field' }, 'Exact size', exact), el('button', { type: 'button', onclick: use }, 'Use')]);
}

function pickPosition(b: Text) {
  const spots = (['top', 'middle', 'bottom'] as const).flatMap(valign => (['left', 'center', 'right'] as const).map(align => ({ valign, align })));
  openPicker('Position', [{
    options: spots.map(s => ({
      name: `${s.valign} ${s.align}`.replace('middle ', '').replace(/^./, c => c.toUpperCase()),
      label: withBlock(b, s), current: s.align === b.align && s.valign === b.valign,
    })),
  }], change);
  $('picker').querySelector<HTMLElement>('.tiles')!.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
}

function showTemplates() {
  const keep = el('input', { type: 'checkbox', checked: remember, onchange: () => { remember = keep.checked; save(); } });
  const name = el('input', { placeholder: 'Name', maxLength: 80 });
  name.setAttribute('aria-label', 'Template name');
  const store = async (n: string, l: Label | null) => {
    try { templates = await call('PUT', '/templates', { name: n, label: l }); showTemplates(); } catch (e) { complain(e); }
  };
  $('template-panel').replaceChildren(el('h2', {}, 'Saved labels'),
    el('form', { className: 'line', onsubmit: (e: SubmitEvent) => { e.preventDefault(); if (name.value.trim()) store(name.value, label); else name.focus(); } },
      name, el('button', {}, 'Save this label')),
    ...Object.keys(templates).sort((a, b) => a.localeCompare(b)).map(n => {
      const remove = el('button', {
        type: 'button', onclick: () => { if (remove.textContent === 'Delete') { remove.textContent = 'Really delete?'; setTimeout(() => { remove.textContent = 'Delete'; }, 3000); } else store(n, null); },
      }, 'Delete');
      return el('div', { className: 'line' }, el('button', { type: 'button', className: 'name', onclick: () => change(templates[n]) }, n), remove);
    }), el('label', { className: 'line' }, keep, 'Reopen the last label next time'));
}

// --- the top bar ------------------------------------------------------------------------

$('roll').append(...ROLLS.map(r => el('option', { value: r.id }, r.name)));
$('roll').onchange = () => change({ ...label, roll: $<HTMLSelectElement>('roll').value });
const shortest = Math.ceil((MIN_LINES + 2 * FEED) / DOTS_PER_MM);
$('length').oninput = () => {
  const mm = Number($<HTMLInputElement>('length').value);
  if (mm >= shortest && mm <= 1000) change({ ...label, lengthMm: mm }, { quiet: true });
};
$('turn').onclick = () => change({ ...label, turned: !label.turned });

function showPrinter() {
  const line = $('printer'), roll = printer.roll && printer.roll !== label.roll ? getRoll(printer.roll) : null;
  line.classList.toggle('bad', !printer.connected);
  line.textContent = printer.fault ? `${printer.model}: ${printer.fault}` : !printer.connected ? 'No printer found' : roll ? `${printer.model} has ${roll.name}` : `${printer.model} ready`;
}
async function checkPrinter() {
  if (document.hidden || printing) return;
  try { printer = await call('GET', '/printer'); } catch { printer = { connected: false }; }
  showPrinter();
}
setInterval(checkPrinter, 5000);
document.addEventListener('visibilitychange', checkPrinter);

printButton.onclick = async () => {
  await redraw();
  if (!drawing || drawing.problems.length) return;
  printing = true;
  showNotes();
  say('Printing…');
  try {
    const { width, height, bits } = toBits(label, drawing.canvas);
    let binary = '';
    for (let i = 0; i < bits.length; i += 8192) binary += String.fromCharCode(...bits.subarray(i, i + 8192));
    const count = Math.min(100, Math.max(1, Math.floor(Number(copies.value)) || 1));
    const done = await call<{ printed: number; confirmed: boolean }>('POST', '/print', { roll: label.roll, width, height, bits: btoa(binary), copies: count });
    const what = done.printed === 1 ? '1 label' : `${done.printed} labels`;
    say(done.confirmed ? `Printed ${what}.` : `Sent ${what} to the printer.`);
  } catch (e) { complain(e); }
  printing = false;
  showNotes();
  checkPrinter();
};

// --- start ----------------------------------------------------------------------------------

try {
  const [state, saved] = await Promise.all([call<State>('GET', '/state'), call<Record<string, Label>>('GET', '/templates')]);
  remember = state.remember;
  templates = saved;
  if (state.label) label = state.label;
} catch (e) { complain(e); }
selected = blocks(label.root)[0].id;
showPanels();
showTemplates();
await redraw();
checkPrinter();
