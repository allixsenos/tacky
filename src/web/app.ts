import {
  type Block, blocks, findBlock, FRAME_GROUPS, FRAMES, type FrameStyle, imageBlock, type Label, moveBlock, newId, newLabel,
  type Node, place, qrBlock, removeBlock, replaceBlock, setRatio, type Side, textBlock,
} from '../shared/label.ts';
import { DOTS_PER_MM, FEED, geometry, getRoll, isContinuous, MIN_LINES, ROLLS } from '../shared/rolls.ts';
import { message, type PrinterState } from '../shared/printer.ts';
import { type Backend, serverBackend, type State, type Templates } from './backend.ts';
import { exportAll, freeName, importAll } from './backup.ts';
import { browserBackend } from './browser.ts';
import { type Drawing, drawLabel, imagesFrom, prepare, type Rect, toBits } from './draw.ts';
import { showConnect, updateConnect } from './connect.ts';
import { el } from './el.ts';
import { canReadLocalFonts, type Font, localFonts, suggestedFonts } from './fonts.ts';
import { toPdf } from './pdf.ts';
import { renderMarkdown } from './markdown.ts';
import { mustAsk, share, shares, startCounting, track } from './usage.ts';
import { closePicker, openDialog, openPicker, type Option, thumbnails } from './picker.ts';

declare const STANDALONE: boolean; // set by build.mjs: no server, everything in the browser
declare const VERSION: string;     // set by build.mjs: different for every build
declare const RELEASE: string;     // the version and date people see, like "v0.2.0 Dec 24 2026"
declare const CHANGELOG: string;   // CHANGELOG.md
declare const PRIVACY: string;     // PRIVACY.md
const backend: Backend = STANDALONE ? browserBackend() : serverBackend();
imagesFrom(backend.image);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bench = $('bench'), stock = $('stock'), sheet = $('sheet'), messageLine = $('message');
const printButton = $<HTMLButtonElement>('print'), copies = $<HTMLInputElement>('copies');

let label: Label = newLabel();
let selected = label.root.kind === 'split' ? '' : label.root.id;
let scope: 'block' | 'label' = 'block'; // what the side panel is about
let remember = true;
let templates: Templates = {};
let drawing: Drawing | null = null;
let printer: PrinterState = { connected: false };
let printing = false;
let past: Label[] = [], future: Label[] = [];

function say(text: string, bad = false) {
  messageLine.textContent = text;
  messageLine.classList.toggle('bad', bad);
}
const complain = (e: unknown) => say(message(e), true);

// --- keeping it -------------------------------------------------------------------

let changedAt = 0, storedAt = 0; // the newest change, and the newest one that is surely stored
const state = () => ({ remember, label, past, future, at: changedAt }) satisfies State;

// Tabs of one browser share its ID, so they show the same label and history. When
// two change it at the same time, the newest change wins in both.
const tabs = new BroadcastChannel('label-maker');
tabs.onmessage = ({ data }: MessageEvent<ReturnType<typeof state>>) => {
  if (!(data.at > changedAt)) return;
  ({ remember, past = [], future = [], at: changedAt } = data);
  run = { name: '', at: 0 };
  if (document.querySelector('#picker .tiles')) closePicker(); // it would bring back the old label
  show(data.label, false, false);
  showApp();
};

let saveTimer = 0, writing = false;
function save() {
  // The fraction tells two tabs apart. The clock may have been set back.
  changedAt = Math.max(Date.now(), changedAt + 1) + Math.random();
  tabs.postMessage(state());
  saveSoon(400);
}
function saveSoon(ms: number) {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(store, ms);
}
/** One at a time, or an older label could arrive last. */
async function store() {
  if (writing || changedAt <= storedAt) return;
  const { at } = state();
  writing = true;
  let again = 400; // for what changed in the meantime
  try {
    await backend.setState(state());
    storedAt = at;
    if (changedAt <= at) try { while (spares.length) localStorage.removeItem(spares.pop()!); } catch {}
  } catch (e) {
    complain(e);
    // No connection may solve itself. After any other answer the next change tries again.
    again = e instanceof TypeError ? 5000 : 0;
  }
  writing = false;
  if (changedAt > at || again > 400) saveSoon(again || 400);
}

/** A page that closes cannot wait for the storage. What is not stored yet stays
 *  in localStorage, which is immediate, and the next start picks it up. Each page
 *  has a name of its own there, or an older one could replace a newer one. */
const spareName = `unsaved ${newId()}`;
let spares: string[] = []; // what can go once everything is stored
function leaveBehind() {
  if (changedAt <= storedAt) return;
  spares.push(spareName);
  try { localStorage.setItem(spareName, JSON.stringify(remember ? state() : { remember, label: null, at: changedAt } satisfies State)); } catch {} // no room, or blocked
  store();
}
/** The newest that earlier pages left behind. */
function leftBehind(): State | null {
  try {
    spares = Object.keys(localStorage).filter(k => k.startsWith('unsaved '));
    return spares.map(k => JSON.parse(localStorage.getItem(k)!) as State).sort((a, b) => b.at! - a.at!)[0] ?? null;
  } catch { return null; }
}
addEventListener('pagehide', leaveBehind);
document.addEventListener('visibilitychange', () => { if (document.hidden) leaveBehind(); });

// --- changing the label -----------------------------------------------------------

const KEEP = 200; // undo steps
let run = { name: '', at: 0 };

/** `quiet` leaves the side panel alone, so typing keeps its place. Changes with
 *  the same `step` in quick succession, like typing or one drag, undo together. */
function change(next: Label, { quiet = false, step = '' } = {}) {
  if (JSON.stringify(next) === JSON.stringify(label)) return;
  const now = Date.now();
  if (!step || step !== run.name || now - run.at > 1500) past = [...past, label].slice(-KEEP);
  run = { name: step, at: now };
  future = [];
  show(next, quiet);
}

function show(next: Label, quiet = false, own = true) {
  label = next;
  if (!findBlock(label.root, selected)) selected = blocks(label.root)[0].id;
  if (label.root.kind !== 'split') scope = 'block';
  say('');
  if (own) save();
  showHistory();
  showSaved();
  if (!quiet) showPanels();
  redraw();
}

/** Steps back or forward and selects the block that this changed. */
function travel(from: Label[], to: Label[]) {
  const next = from.pop();
  if (!next) return;
  to.push(label);
  run = { name: '', at: 0 };
  const before = new Map(blocks(label.root).map(b => [b.id, JSON.stringify(b)]));
  const changed = blocks(next.root).find(b => before.get(b.id) !== JSON.stringify(b));
  if (changed) { selected = changed.id; scope = 'block'; }
  const field = document.activeElement as HTMLTextAreaElement, n = fields().indexOf(field), caret = field?.selectionStart;
  show(next);
  if (n >= 0) typeIn(n, caret);
}
/** The text fields in the side panel. A QR code can have two. */
const fields = () => [...$('settings-panel').querySelectorAll('textarea')];
function typeIn(n: number, caret: number) {
  const field = fields()[n];
  field?.focus();
  field?.setSelectionRange(caret, caret);
}
const undo = () => travel(past, future), redo = () => travel(future, past);
function showHistory() {
  $<HTMLButtonElement>('undo').disabled = !past.length;
  $<HTMLButtonElement>('redo').disabled = !future.length;
}
$('undo').onclick = undo;
$('redo').onclick = redo;
// Fields outside the label (a name, an exact size) keep their own undo.
const ownUndo = () => $<HTMLDialogElement>('picker').open || !!document.activeElement?.closest('#save-form, #copies');
addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (!(e.metaKey || e.ctrlKey) || e.altKey || (key !== 'z' && key !== 'y') || ownUndo()) return;
  e.preventDefault();
  if (key === 'y' || e.shiftKey) redo(); else undo();
});
// The same from the Edit menu.
addEventListener('beforeinput', e => {
  if (!e.inputType.startsWith('history') || ownUndo()) return;
  e.preventDefault();
  if (e.inputType === 'historyRedo') redo(); else undo();
});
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

let working = 0; // files that are being picked, read or stored
/** Does something with files, during which the page must not refresh itself. */
async function withFiles(job: () => Promise<void>) {
  working++;
  try { await job(); } catch (e) { complain(e); }
  working--;
}
function pickFile(id: 'file' | 'backup'): Promise<File | null> {
  const input = $<HTMLInputElement>(id);
  input.value = '';
  return new Promise(done => {
    input.onchange = () => done(input.files?.[0] ?? null);
    input.oncancel = () => done(null);
    input.click();
  });
}

/** Asks for a picture and stores it as a PNG no larger than a label needs. */
async function uploadImage(): Promise<string | null> {
  const file = await pickFile('file');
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
    return await backend.addImage(png);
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
// On a phone the bar and the message lie over the page, which leaves this much room for them.
const covers = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--bar', `${$('bar').offsetHeight}px`);
  document.documentElement.style.setProperty('--said', `${messageLine.offsetHeight}px`);
});
// The border box, because the room for the phone's own controls is padding.
covers.observe($('bar'), { box: 'border-box' });
covers.observe(messageLine, { box: 'border-box' });

const percent = (r: Rect) => {
  const { width, height } = drawing!.canvas;
  return { left: `${r.x / width * 100}%`, top: `${r.y / height * 100}%`, width: `${r.w / width * 100}%`, height: `${r.h / height * 100}%` };
};
const TRASH = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
const KIND = { text: 'Text', qr: 'QR code', image: 'Picture' } as const;

function showOverlay() {
  if (!drawing) return;
  const active = document.activeElement as HTMLElement | null, focused = active?.classList.contains('block'), held = active?.dataset.path;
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
    const bar = el('div', { className: `divider ${s.dir}`, tabIndex: 0, role: 'separator', ariaLabel: 'Border between blocks', ariaOrientation: row ? 'vertical' : 'horizontal' });
    bar.dataset.path = s.path;
    const { left, top, width, height } = percent(row ? { ...s.area, x: s.at } : { ...s.area, y: s.at });
    Object.assign(bar.style, row ? { left, top, height } : { left, top, width });
    bar.ariaValueNow = String(Math.round(s.ratio * 100));
    bar.onkeydown = e => {
      const by = { [row ? 'ArrowLeft' : 'ArrowUp']: -.02, [row ? 'ArrowRight' : 'ArrowDown']: .02 }[e.key];
      if (!by) return;
      e.preventDefault();
      change(withRoot(setRatio(label.root, s.path, now => now + by)), { quiet: true, step: `divider ${s.path}` });
    };
    bar.onpointerdown = e => {
      e.preventDefault();
      const step = `divider ${Date.now()}`;
      follow(at => {
        const ratio = row ? (at.x - s.area.x) / s.area.w : (at.y - s.area.y) / s.area.h;
        change(withRoot(setRatio(label.root, s.path, ratio)), { quiet: true, step });
      });
    };
    sheet.append(bar);
    if (s.path === held) bar.focus();
  }

  sheet.classList.toggle('whole', scope === 'label');
  const box = drawing.boxes.get(selected);
  if (!box || scope === 'label') return;
  const spots: [Side, number, number][] = [
    ['left', box.x, box.y + box.h / 2], ['right', box.x + box.w, box.y + box.h / 2],
    ['above', box.x + box.w / 2, box.y], ['below', box.x + box.w / 2, box.y + box.h],
  ];
  if (label.root.kind === 'split') {
    const trash = el('button', { type: 'button', className: 'trash', title: 'Remove this block', onclick: () => change(withRoot(removeBlock(label.root, selected))) });
    trash.setAttribute('aria-label', trash.title);
    trash.innerHTML = TRASH;
    const { left, top } = percent({ x: box.x + box.w, y: box.y, w: 0, h: 0 });
    Object.assign(trash.style, { left, top });
    sheet.append(trash);
  }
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
    type: 'button', onclick: () => withFiles(async () => {
      menu.remove();
      const b = await make();
      if (b) add(target, side, b);
    }),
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

/** Reports pointer positions in label dots until the button is let go.
 *  Returns a function that stops early. */
function follow(move: (at: { x: number; y: number }, e: PointerEvent) => void, end?: (cancelled: boolean) => void) {
  const stop = new AbortController();
  const onMove = (e: PointerEvent) => {
    const r = sheet.getBoundingClientRect(), { width, height } = drawing!.canvas;
    move({ x: (e.clientX - r.left) / r.width * width, y: (e.clientY - r.top) / r.height * height }, e);
  };
  const finish = (e: PointerEvent) => { stop.abort(); end?.(e.type === 'pointercancel'); };
  const quit = () => stop.abort();
  addEventListener('pointermove', onMove, { signal: stop.signal });
  addEventListener('pointerup', finish, { signal: stop.signal });
  addEventListener('pointercancel', finish, { signal: stop.signal });
  return quit;
}

/** Dragging a block onto another drops it at the nearest side. Meanwhile the
 *  others dim, the one below the pointer shows its four sides, and a small
 *  drawing shows the label as it would become. */
function startMove(down: PointerEvent, id: string) {
  if (down.button) return;
  select(id);
  if (label.root.kind !== 'split') return;
  const name = KIND[findBlock(label.root, id)!.kind];
  const zone = el('div', { className: 'drop' }, el('span', {}, `${name} goes here`));
  const result = el('div', { className: 'result' });
  let goal: { id: string; side: Side } | null = null, moving = false;

  const aim = (next: typeof goal) => {
    if (next?.id === goal?.id && next?.side === goal?.side) return;
    goal = next;
    sheet.querySelector('.block.target')?.classList.remove('target');
    zone.remove();
    result.replaceChildren(el('span', {}, 'Drop it on a side of another block'));
    if (!goal) return;
    sheet.querySelector(`.block[data-id="${goal.id}"]`)!.classList.add('target');
    const r = drawing!.boxes.get(goal.id)!;
    const half = goal.side === 'left' || goal.side === 'right' ? { ...r, w: r.w / 2 } : { ...r, h: r.h / 2 };
    if (goal.side === 'right') half.x += r.w / 2;
    if (goal.side === 'below') half.y += r.h / 2;
    Object.assign(zone.style, percent(half));
    sheet.append(zone);
    result.replaceChildren(el('span', {}, 'Result'), drawLabel(withRoot(moveBlock(label.root, id, goal.id, goal.side))).canvas);
  };
  const tidy = () => {
    moving = false;
    aim(null);
    result.remove();
    document.body.classList.remove('moving');
    removeEventListener('keydown', cancel, true);
  };
  const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') { tidy(); stop(); } };

  const stop = follow((at, e) => {
    if (!moving) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
      moving = true;
      document.body.classList.add('moving');
      goal = { id: '', side: 'left' }; // so that the first aim() always draws
      aim(null);
      bench.append(result);
      addEventListener('keydown', cancel, true);
    }
    const over = [...drawing!.boxes].find(([, r]) => at.x >= r.x && at.y >= r.y && at.x <= r.x + r.w && at.y <= r.y + r.h);
    if (!over || over[0] === id) return aim(null);
    const [other, r] = over, px = (at.x - r.x) / r.w, py = (at.y - r.y) / r.h;
    const [side] = ([['left', px], ['right', 1 - px], ['above', py], ['below', 1 - py]] as [Side, number][]).sort((a, b) => a[1] - b[1])[0];
    aim({ id: other, side });
  }, cancelled => {
    const drop = moving && !cancelled ? goal : null;
    tidy();
    if (drop) change(withRoot(moveBlock(label.root, id, drop.id, drop.side)));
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

/** All frames in groups, with a button for each group that goes there. */
function pickFrame(now: FrameStyle, make: (f: FrameStyle) => Label) {
  const jumps = FRAME_GROUPS.map(([title], i) => el('button', { type: 'button', onclick: () => {
    const head = document.querySelectorAll('#picker h3')[i];
    head.scrollIntoView();
    head.nextElementSibling!.querySelector('button')!.focus({ preventScroll: true });
  } }, title));
  openPicker('Frame', FRAME_GROUPS.map(([title, frames]) => ({ title, options: frames.map(([f, name]) => ({ name, label: make(f), current: f === now })) })), change, jumps);
}

function showPanels() {
  showSettings();
  const roll = getRoll(label.roll);
  $<HTMLSelectElement>('roll').value = roll.id;
  $('roll-short').textContent = roll.name.replace(/ \(.*/, '');
  $('length-field').hidden = !isContinuous(roll);
  $<HTMLInputElement>('length').value = String(label.lengthMm);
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
  // Changes only what was picked: a frame may sit somewhere this panel does not show.
  const write = (picked: Partial<Look>): Label => {
    const l = { ...read(), ...picked }, framing = !('negative' in picked);
    if (ONLY_LABEL) return { ...label, frame: l.frame, negative: l.negative === 'label' };
    const root = replaceBlock(label.root, block.id, b => {
      if (b.kind === 'image') return framing ? b : { ...b, negative: l.negative === 'block' };
      if (b.kind !== 'text') return b;
      if (!framing) return { ...b, negative: l.negative === 'label' ? 'off' : l.negative };
      return { ...b, frame: l.around === 'label' ? 'none' : l.frame, frameAround: l.around === 'text' ? 'text' : 'block' };
    });
    if (!single) return { ...label, root };
    return framing ? { ...label, root, frame: l.around === 'label' ? l.frame : 'none' } : { ...label, root, negative: l.negative === 'label' };
  };

  const now = read(), out: HTMLElement[] = [];
  const places = block.kind !== 'text' || ONLY_LABEL ? [] : [text, single ? whole : ['block', 'This block'] as const];
  if (ONLY_LABEL || single || block.kind === 'text') {
    out.push(setting('Frame', frameName(now.frame), () => pickFrame(read().frame, frame => write({ frame }))));
    if (now.frame !== 'none' && places.length) out.push(setting('Frame around', places.find(([v]) => v === now.around)![1], () =>
      choices('Frame around', places, read().around, around => write({ around }))));
  }
  if (ONLY_LABEL || single || block.kind !== 'qr') {
    const options: (readonly [Look['negative'], string])[] = places.length ? [['off', 'Off'], places[1], places[0]] : [['off', 'Off'], [ONLY_LABEL || single ? 'label' : 'block', 'On']];
    out.push(setting('Negative', options.find(([v]) => v === now.negative)![1], () =>
      choices('Negative', options, read().negative, negative => write({ negative }))));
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
      const text = el('textarea', { value: b.text, rows: 3, oninput: () => change(withBlock(b, { text: text.value }), { quiet: true, step: `text ${b.id}` }) });
      // Read the block afresh on click: typing does not rebuild this panel.
      const now = () => findBlock(label.root, b.id) as Text;
      parts.push(el('label', { className: 'stack' }, 'Text', text), el('div', { className: 'rows' },
        setting('Font', b.font, () => pickFont(now())),
        setting('Size', '', () => pickSize(now()), 'size-value'),
        setting('Position', `${b.valign === 'middle' ? '' : `${b.valign} `}${b.align}`.replace(/^./, c => c.toUpperCase()), () => pickPosition(now())),
        ...lookSettings()));
    } else if (b.kind === 'qr') {
      const data = el('textarea', { value: b.data, rows: 3, placeholder: 'https://', oninput: () => change(withBlock(b, { data: data.value }), { quiet: true, step: `data ${b.id}` }) });
      const now = () => findBlock(label.root, b.id) as typeof b;
      const captions = [['off', 'Nothing'], ['content', 'The link or text itself'], ['own', 'Your own text']] as const;
      const caption = b.caption ?? 'off';
      const own = el('textarea', { value: b.ownCaption ?? '', rows: 2, oninput: () => change(withBlock(b, { ownCaption: own.value }), { quiet: true, step: `caption ${b.id}` }) });
      parts.push(el('label', { className: 'stack' }, 'Link or text', data), el('div', { className: 'rows' },
        setting('Under the code', captions.find(([v]) => v === caption)![1], () => choices('Under the code', captions, now().caption ?? 'off', c =>
          withBlock(now(), { caption: c, ...(c === 'own' && !now().ownCaption ? { ownCaption: 'Scan me' } : {}) }))),
        ...(many ? [] : lookSettings())),
        caption === 'own' && el('label', { className: 'stack' }, 'Your text under the code', own));
    } else {
      const threshold = el('input', { type: 'range', min: '5', max: '95', value: String(b.threshold), oninput: () => change(withBlock(b, { threshold: Number(threshold.value) }), { quiet: true, step: `threshold ${b.id}` }) });
      const now = () => findBlock(label.root, b.id) as typeof b;
      parts.push(
        el('button', { type: 'button', onclick: () => withFiles(async () => { const image = await uploadImage(); if (image) change(withBlock(now(), { image })); }) }, 'Choose another picture'),
        el('div', { className: 'rows' },
          setting('Size', b.scale === 'fit' ? 'Show all of it' : 'Fill the block', () =>
            choices('Picture size', [['fit', 'Show all of it'], ['fill', 'Fill the block']] as const, now().scale, scale => withBlock(now(), { scale }))),
          setting('Shading', b.tone === 'dither' ? 'Dots, for photos' : 'Solid, for logos', () =>
            choices('Shading', [['threshold', 'Solid, for logos'], ['dither', 'Dots, for photos']] as const, now().tone, tone => withBlock(now(), { tone }))),
          ...lookSettings()),
        el('label', { className: 'stack' }, 'Darkness', threshold));
    }
  }
  $('settings-panel').replaceChildren(...parts.filter(p => p !== false), el('p', { className: 'note', id: 'block-note' }));
  showNotes();
}

function showNotes() {
  if (!drawing) return;
  const size = drawing.textSizes.get(selected), b = findBlock(label.root, selected);
  const value = document.getElementById('size-value');
  if (value && b?.kind === 'text') value.textContent = b.size === 'fit' ? `Fit${size ? ` (${size})` : ''}` : size && size < b.size ? `${b.size}, shrunk to ${size}` : String(b.size);
  const here = (n: { id: string }) => scope === 'label' || !n.id || n.id === selected;
  const note = $('block-note'), problem = drawing.problems.find(here);
  note.textContent = (problem ?? drawing.notes.find(here))?.text ?? '';
  note.classList.toggle('bad', !!problem);
  $<HTMLButtonElement>('pdf').disabled = drawing.problems.length > 0;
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

// --- saved labels -----------------------------------------------------------------------

const same = (a: Label, b: Label) => JSON.stringify(a) === JSON.stringify(b);
const savedAs = (l: Label) => Object.keys(templates).find(n => same(templates[n], l));
const taken = (name: string) => Object.hasOwn(templates, name);
/** The first line of text on the label, to name it by. */
const firstLine = () => (blocks(label.root).find(b => b.kind === 'text')?.text ?? '').trim().split('\n')[0].slice(0, 60);

const saveButton = $<HTMLButtonElement>('save'), saveForm = $<HTMLFormElement>('save-form'), saveName = $<HTMLInputElement>('save-name');
const thumbnail = thumbnails();
let thumbs = new Map<string, HTMLElement>(); // kept, so that a change to the list does not redraw them all
let removed: { name: string; label: Label } | null = null; // the last one deleted keeps its place until the list changes again

/** Others can change the saved labels too. */
let listTurn = 0; // counts what `templates` was set to, because an older list can arrive late
async function readTemplates() {
  const turn = listTurn, now = await backend.templates();
  if (turn !== listTurn) return;
  listTurn++;
  if (JSON.stringify(now) === JSON.stringify(templates)) return;
  templates = now;
  if (removed && taken(removed.name)) removed = null;
  showTemplates();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) readTemplates().catch(() => {}); });

async function saveAs(name: string, l: Label | null, replace = false) {
  try {
    if (!l) await readTemplates(); // to bring back what is deleted, not an older one
    const old = templates[name];
    templates = await backend.setTemplate(name, l, replace);
    listTurn++;
    removed = l || !old ? null : { name, label: old };
    showTemplates();
  } catch (e) {
    await readTemplates().catch(() => {}); // the name may have been taken meanwhile
    complain(e);
  }
}

function showTemplates() {
  const before = thumbs;
  thumbs = new Map();
  const names = [...Object.keys(templates), ...(removed ? [removed.name] : [])].sort((a, b) => a.localeCompare(b));
  $('saved').replaceChildren(...names.map(name => {
    if (!taken(name)) return el('div', { className: 'saved gone' }, el('span', {}, 'Deleted'),
      el('button', { type: 'button', onclick: () => saveAs(name, removed!.label) }, 'Undo'));
    const saved = templates[name], key = JSON.stringify(saved), drawn = before.get(key);
    const thumb = drawn?.firstChild && !thumbs.has(key) ? drawn : thumbnail(saved);
    thumbs.set(key, thumb);
    const tile = el('button', { type: 'button', className: 'tile', title: name, onclick: () => {
      const unsaved = savedAs(label) === undefined;
      change(saved);
      if (unsaved) say('Undo brings back the label you had.');
    } }, thumb, el('span', {}, name));
    const remove = el('button', { type: 'button', className: 'remove', title: `Delete “${name}”`, onclick: async () => {
      await saveAs(name, null);
      $('saved').querySelector<HTMLElement>('.gone button')?.focus();
    } });
    remove.setAttribute('aria-label', remove.title);
    remove.innerHTML = TRASH;
    const item = el('div', { className: 'saved' }, tile, remove);
    item.dataset.name = name;
    return item;
  }));
  if (!saveForm.hidden) showSaveNote(); // the name may be taken or free now
  showSaved();
}

/** Marks the saved label that is open now, if any. */
function showSaved() {
  const name = savedAs(label);
  saveButton.disabled = name !== undefined;
  saveButton.textContent = name === undefined ? 'Save this label' : `Saved as “${name}”`;
  if (name !== undefined) closeSave();
  for (const item of $('saved').querySelectorAll<HTMLElement>('[data-name]'))
    item.firstElementChild!.setAttribute('aria-pressed', String(same(templates[item.dataset.name!], label)));
}

function closeSave() { saveForm.hidden = true; saveButton.hidden = false; }
function showSaveNote() {
  const name = saveName.value.trim();
  $('save-go').textContent = taken(name) ? 'Replace' : 'Save';
  $('save-note').textContent = taken(name) ? `This replaces the saved “${name}”.` : '';
}
saveButton.onclick = () => {
  // Suggest the saved label this one started from, or else a new name.
  const name = [...past].reverse().map(savedAs).find(n => n !== undefined);
  saveName.value = name ?? freeName(firstLine(), taken);
  saveForm.hidden = false;
  saveButton.hidden = true;
  showSaveNote();
  saveName.select();
};
saveName.oninput = showSaveNote;
saveForm.onkeydown = e => { if (e.key === 'Escape') { closeSave(); saveButton.focus(); } };
saveForm.onsubmit = async e => {
  e.preventDefault();
  const name = saveName.value.trim();
  if (!name) return saveName.focus();
  await saveAs(name, label, $('save-go').textContent === 'Replace'); // only what it said
  $('saved').querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
};

// --- the top bar ------------------------------------------------------------------------

$('roll').append(...ROLLS.map(r => el('option', { value: r.id }, r.name)));
$('roll').onchange = () => change({ ...label, roll: $<HTMLSelectElement>('roll').value });
const shortest = Math.ceil((MIN_LINES + 2 * FEED) / DOTS_PER_MM);
$('length').oninput = () => {
  const mm = Number($<HTMLInputElement>('length').value);
  if (mm >= shortest && mm <= 1000) change({ ...label, lengthMm: mm }, { quiet: true, step: 'length' });
};
$('length').onblur = () => { $<HTMLInputElement>('length').value = String(label.lengthMm); }; // not a length that will not print
$('turn').onclick = () => change({ ...label, turned: !label.turned });

const canPrint = !STANDALONE || !!backend.connect;
printButton.hidden = $('copies-field').hidden = !canPrint;
$('pdf').classList.toggle('primary', !canPrint);
$('connect').onclick = $('printer').onclick = () => {
  if (printing) say('Wait until the label is printed.');
  else showConnect(backend, async () => { await checkPrinter(true); return printer; }, say);
};

function showPrinter() {
  $('connect').hidden = printer.connected;
  const line = $('printer'), roll = printer.roll && printer.roll !== label.roll ? getRoll(printer.roll) : null;
  line.classList.toggle('real', !printer.silent); // a printer's real state, not advice or a guess
  line.classList.toggle('bad', !printer.connected || !!printer.fault);
  line.textContent = printer.fault ? `${printer.model}: ${printer.fault}` : !printer.connected ? STANDALONE ? '' : 'No printer found' : roll ? `${printer.model} has ${roll.name}` : `${printer.model} ${printer.silent ? `at ${printer.at}` : 'ready'}`;
}
async function checkPrinter(now = false) {
  if (document.hidden && !now || printing) return;
  const before = printer;
  try { printer = await backend.printer(); } catch { printer = { connected: false }; }
  if (before.connected && printer.connected && before.id !== printer.id && !messageLine.classList.contains('bad')) say(`The printer is now ${printer.model}${printer.at ? ` at ${printer.at}` : ''}.`);
  showPrinter();
  updateConnect(printer);
}
setInterval(checkPrinter, 5000);
document.addEventListener('visibilitychange', () => checkPrinter());

printButton.onclick = async () => {
  if (!STANDALONE && !printer.id) { // never print on one that was not shown
    await checkPrinter(true);
    return say(printer.id ? 'Tacky just found the printer. Look if it is the right one, and print again.' : 'No printer found. Check that it is on and connected.', !printer.id);
  }
  const { id } = printer;
  await redraw();
  if (!drawing || drawing.problems.length) return;
  printing = true;
  let printed = 0;
  showNotes();
  say('Printing…');
  try {
    const { width, height, bits } = toBits(label, drawing.canvas);
    const count = Math.min(100, Math.max(1, Math.floor(Number(copies.value)) || 1));
    const done = await backend.print(label.roll, { width, height, bits }, count, id);
    const what = done.printed === 1 ? '1 label' : `${done.printed} labels`;
    say(done.confirmed ? `Printed ${what}.` : `Sent ${what} to the printer.`);
    printed = done.printed;
  } catch (e) { complain(e); }
  printing = false;
  showNotes();
  await checkPrinter(); // it may be another printer than the last time
  if (printed) count('printed', { labels: printed });
};

function download(file: Blob, name: string) {
  const link = el('a', { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

$('pdf').onclick = async () => {
  await redraw();
  if (!drawing || drawing.problems.length) return;
  const text = firstLine().replace(/[\\/:*?"<>|]/g, '-');
  try { download(await toPdf(label, drawing.canvas), `${text || 'label'}.pdf`); } catch (e) { complain(e); }
};

/** What happened, with what is good to know about it. Umami itself knows the system and the country. */
const count = (event: string, data = {}) => track(event, {
  flavor: mustAsk ? 'store' : location.protocol === 'app:' ? 'native' : STANDALONE ? 'web' : 'container', version: RELEASE.split(' ')[0],
  ...(printer.model && { printer: printer.model, connection: printer.silent ? 'lan' : 'usb' }), ...data,
});

// --- the app itself: what it keeps, and a copy of everything in it ---------------------------

function showApp() {
  const keep = el('input', { type: 'checkbox', checked: remember, onchange: () => { remember = keep.checked; save(); } });
  const sharing = el('input', { type: 'checkbox', checked: shares() === 'yes', onchange: () => share(sharing.checked) });
  $('app-panel').replaceChildren(
    el('h2', {}, 'Your work'),
    el('label', { className: 'line' }, keep, 'Reopen the last label next time'),
    el('p', { className: 'note' }, STANDALONE ? 'Your labels are kept only in this browser. Export them to keep a copy or to move them.' : 'All your labels and pictures in one file.'),
    el('div', { className: 'line' },
      el('button', { type: 'button', onclick: () => withFiles(exportWork) }, 'Export'),
      el('button', { type: 'button', onclick: () => withFiles(importWork) }, 'Import')),
    ...(mustAsk ? [el('label', { className: 'line' }, sharing, 'Share anonymous usage counts')] : []));
}
async function exportWork() {
  const now = label; // not what it becomes while this waits
  await readTemplates();
  const { file, lost } = await exportAll(backend, now, templates);
  download(file, 'tacky-backup.json');
  if (lost) say(`Exported without ${lost === 1 ? '1 picture that is' : `${lost} pictures that are`} missing. Look for a label that says so.`, true);
}
async function importWork() {
  const file = await pickFile('backup');
  if (!file) return;
  const got = await importAll(backend, file);
  await readTemplates();
  try {
    for (const [name, l] of Object.entries(got.templates)) {
      templates = await backend.setTemplate(freeName(name, n => taken(n) && !same(templates[n], l)), l);
      listTurn++;
    }
  } finally { showTemplates(); }
  change(got.label);
  say('Imported. Undo brings back the label you had.');
}

$('release').textContent = RELEASE;
$('release').onclick = () => openDialog('What is new', renderMarkdown(CHANGELOG));
$('privacy').onclick = () => openDialog('Privacy', renderMarkdown(PRIVACY));

// --- a new version ---------------------------------------------------------------------------

// The page refreshes itself once a newer build is there and nobody is in the
// middle of something. What only this page knows goes along in sessionStorage.
type Kept = State & { label: Label; selected: string; scope: 'block' | 'label'; copies: string; removed: { name: string; label: Label } | null; field?: number; caret: number | null; version: string; tries: number };
let lastTouch = 0, seen = '', leaving = false, tried = { version: '', tries: 0 };
for (const type of ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel']) addEventListener(type, () => { lastTouch = Date.now(); }, { capture: true, passive: true });

const busy = () => leaving || printing || working > 0 || Date.now() - lastTouch < 4000 || !saveForm.hidden || $<HTMLDialogElement>('picker').open
  || !!document.querySelector('.menu, .moving') || !!document.activeElement?.matches('header input');

async function checkVersion() {
  if (busy()) return;
  const version = await fetch('version.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : '', () => '');
  if (!/^[0-9a-z]{1,20}$/.test(version) || version === VERSION || busy()) return;
  // Only the second time: the server may be about to restart, and then there is no page to load.
  if (version !== seen) { seen = version; return; }
  // A cache on the way may keep handing out the old page, so do not go on for ever.
  const tries = version === tried.version ? tried.tries + 1 : 1;
  if (tries > 3) return;
  const field = fields().findIndex(f => f === document.activeElement), caret = field < 0 ? null : fields()[field].selectionStart;
  const kept: Kept = { ...state(), selected, scope, copies: copies.value, removed, field, caret, version, tries };
  try { sessionStorage.setItem('kept', JSON.stringify(kept)); } catch { return; } // no room: wait for a refresh by hand
  leaving = true; // two reloads at once can trip over each other
  location.reload();
}

function takeKept(): Kept | null {
  try {
    const kept = sessionStorage.getItem('kept');
    sessionStorage.removeItem('kept');
    return kept && JSON.parse(kept);
  } catch { return null; }
}

// --- start ----------------------------------------------------------------------------------

/** The label from last time. Until that is here nothing can be changed, because
 *  the change would be stored in its place. Another tab may bring it too. */
async function lastState(): Promise<State> {
  let startOver = false;
  for (let tries = 0; !startOver && !changedAt; tries++) {
    try { return await backend.state(); } catch (e) {
      console.warn(e);
      if (!tries) {
        say('Your last label could not be opened. Tacky keeps trying. ', true);
        messageLine.append(el('button', { type: 'button', onclick: () => { startOver = true; } }, 'Start with a new label'));
      }
    }
    for (let i = 0; i < 20 && !startOver && !changedAt; i++) await new Promise(r => setTimeout(r, 100));
  }
  return { remember: true, label: null };
}

const found = await lastState(), left = leftBehind();
const last = (left?.at ?? 0) > (found.at ?? 0) ? left! : found;
storedAt = found.at ?? 0;
if ((last.at ?? 0) >= changedAt) { // or else another tab was faster
  remember = last.remember;
  if (last.label) label = last.label;
  past = last.past ?? [];
  future = last.future ?? [];
  changedAt = last.at ?? 0;
}
const kept = takeKept();
if (kept) {
  if (!((kept.at ?? changedAt) < changedAt)) {
    ({ label, past = [], future = [] } = kept);
    if (kept.at) ({ at: changedAt, remember } = kept); // so that it is stored, if it was not yet
  }
  ({ removed, scope } = kept);
  copies.value = kept.copies;
  tried = kept;
}
selected = findBlock(label.root, kept?.selected ?? '')?.id ?? blocks(label.root)[0].id;
say('');
await readTemplates().catch(complain);
showPanels();
showTemplates();
showApp();
showHistory();
for (const part of document.querySelectorAll<HTMLElement>('[inert]')) part.inert = false;
store(); // what the last page left behind
await redraw();
if (kept && kept.caret !== null) typeIn(kept.field ?? 0, kept.caret);
if (kept?.version === VERSION) say('Refreshed to the new version.');
const asked = checkPrinter();
startCounting().then(() => { if (mustAsk) showApp(); return asked; }).then(() => count('opened'));
setInterval(checkVersion, STANDALONE ? 60000 : 5000);
document.addEventListener('visibilitychange', checkVersion);
