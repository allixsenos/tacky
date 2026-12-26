// Draws a label at printer resolution. The editor shows this same canvas, so
// the preview is the print.
import qrcode from 'qrcode-generator';
import type { Block, ImageBlock, Label, Node, QrBlock, TextBlock } from '../shared/label.ts';
import { blocks } from '../shared/label.ts';
import { geometry } from '../shared/rolls.ts';
import { hasFont } from './fonts.ts';
import { drawFrame, frameMargins } from './frames.ts';

export type Rect = { x: number; y: number; w: number; h: number };
export type Drawing = {
  canvas: HTMLCanvasElement;
  boxes: Map<string, Rect>;
  splits: { path: string; dir: 'row' | 'col'; ratio: number; area: Rect; at: number }[];
  textSizes: Map<string, number>;
  problems: { id: string; text: string }[]; // stop printing; without an id it is about the label
  notes: { id: string; text: string }[];    // worth knowing
};

const PAD = 8;
const MIN_TEXT = 10, MAX_TEXT = 700;
const BLACK = '#000', WHITE = '#fff';
qrcode.stringToBytes = text => [...new TextEncoder().encode(text)];

// --- things that load asynchronously -----------------------------------------

const images = new Map<string, HTMLImageElement>();
let fetchImage = (_id: string): Promise<Blob | null> => Promise.resolve(null);
export const imagesFrom = (source: typeof fetchImage) => { fetchImage = source; };

async function loadImage(id: string) {
  if (images.has(id)) return;
  try {
    const png = await fetchImage(id), img = new Image();
    if (!png) return;
    const url = img.src = URL.createObjectURL(png);
    try { await img.decode(); } finally { URL.revokeObjectURL(url); }
    images.set(id, img);
  } catch {} // counts as missing now, and the next drawing tries again
}

/** Loads the fonts and images a label needs; call before drawLabel. */
export async function prepare(label: Label) {
  await Promise.all(blocks(label.root).map(b =>
    b.kind === 'qr' && captionOf(b) ? document.fonts.load(captionFont(40), captionOf(b)).catch(() => {})
      : b.kind === 'text' ? document.fonts.load(`${b.weight} 40px "${b.font}"`, b.text || 'a').catch(() => {})
      : b.kind === 'image' ? loadImage(b.image) : null));
}

// --- the label ----------------------------------------------------------------

export function drawLabel(label: Label): Drawing {
  const geo = geometry(label.roll, label.lengthMm, label.turned);
  const canvas = document.createElement('canvas');
  canvas.width = geo.width;
  canvas.height = geo.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const out: Drawing = { canvas, boxes: new Map(), splits: [], textSizes: new Map(), problems: [], notes: [] };

  const paper = label.negative ? BLACK : WHITE, ink = label.negative ? WHITE : BLACK;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, geo.width, geo.height);

  let area: Rect = { x: 0, y: 0, w: geo.width, h: geo.height };
  if (label.frame !== 'none') {
    const e = 3, m = frameMargins(label.frame, geo.height - 2 * e, geo.width - 2 * e);
    // Blocks pad themselves, so the frame margin can give that much back.
    const gap = (n: number) => e + Math.max(0, n - PAD);
    const inside = { x: gap(m.l), y: gap(m.t), w: geo.width - gap(m.l) - gap(m.r), h: geo.height - gap(m.t) - gap(m.b) };
    if (Math.min(inside.w, inside.h) < 2 * PAD + MIN_TEXT) out.problems.push({ id: '', text: 'This frame leaves no room on this label. Choose another one.' });
    else {
      drawFrame(ctx, label.frame, e, e, geo.width - 2 * e, geo.height - 2 * e, ink, paper, geo.width - 2 * e);
      area = inside;
    }
  }

  const all: [Block, Rect][] = [];
  const walk = (n: Node, r: Rect, path: string) => {
    if (n.kind === 'split') {
      const row = n.dir === 'row', cut = Math.round((row ? r.w : r.h) * n.ratio);
      out.splits.push({ path, dir: n.dir, ratio: n.ratio, area: r, at: (row ? r.x : r.y) + cut });
      walk(n.a, row ? { ...r, w: cut } : { ...r, h: cut }, path + 'a');
      walk(n.b, row ? { ...r, x: r.x + cut, w: r.w - cut } : { ...r, y: r.y + cut, h: r.h - cut }, path + 'b');
      return;
    }
    out.boxes.set(n.id, r);
    all.push([n, r]);
  };
  walk(label.root, area, '');
  for (const [n, r] of all) {
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    if (n.kind === 'text') drawText(ctx, n, r, label, out);
    else if (n.kind === 'qr') {
      // Always black on white, with a white border so scanners find the edge. Next
      // to black it needs the full 4 squares; on white paper 2 are enough.
      const black = label.negative || label.frame !== 'none' || all.some(([b, o]) => touch(o, r) && maybeBlack(b));
      drawQr(ctx, n, r, black ? 4 : 2, label, out);
    }
    else drawImageBlock(ctx, n, r, label, out);
    ctx.restore();
  }
  toBlackAndWhite(ctx, geo.width, geo.height);
  return out;
}

function toBlackAndWhite(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const px = ctx.getImageData(0, 0, w, h), d = px.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = d[i] < 128 ? 0 : 255;
  ctx.putImageData(px, 0, 0);
}

// Sides that meet can differ a little, because a frame leaves broken numbers.
const touch = (a: Rect, b: Rect) => a.x < b.x + b.w + 1 && b.x < a.x + a.w + 1 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1;
/** Whether a block can have more black at its edge than plain text. */
const maybeBlack = (b: Block) => b.kind === 'image' || b.kind === 'text' && (b.negative !== 'off' || b.frame !== 'none');

const inset = (r: Rect, n: number): Rect => ({ x: r.x + n, y: r.y + n, w: Math.max(1, r.w - 2 * n), h: Math.max(1, r.h - 2 * n) });

// --- text ---------------------------------------------------------------------

type Lines = { size: number; w: number; h: number; top: number; pitch: number; rows: { text: string; left: number; w: number }[] };

function setLines(ctx: CanvasRenderingContext2D, b: TextBlock, size: number, wrapAt: number | null): Lines {
  ctx.font = `${b.weight} ${size}px "${b.font}", sans-serif`;
  let texts = b.text.split('\n');
  if (wrapAt !== null) texts = texts.flatMap(t => wrap(ctx, t, wrapAt));
  const pitch = size * 1.12;
  let top = Infinity, bottom = -Infinity;
  const rows = texts.map((text, i) => {
    const m = ctx.measureText(text);
    if (text.trim()) {
      top = Math.min(top, i * pitch - m.actualBoundingBoxAscent);
      bottom = Math.max(bottom, i * pitch + m.actualBoundingBoxDescent);
    }
    return { text, left: m.actualBoundingBoxLeft, w: Math.max(0, m.actualBoundingBoxLeft + m.actualBoundingBoxRight) };
  });
  return { size, w: Math.max(...rows.map(r => r.w)), h: bottom - top, top, pitch, rows };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  return [...out, line];
}

function drawText(ctx: CanvasRenderingContext2D, b: TextBlock, r: Rect, label: Label, out: Drawing) {
  const dark = label.negative !== (b.negative === 'block');
  const ink = dark ? WHITE : BLACK, paper = dark ? BLACK : WHITE;
  if (b.negative === 'block') { ctx.fillStyle = paper; ctx.fillRect(r.x, r.y, r.w, r.h); }
  if (!b.text.trim()) return;
  if (!hasFont(b.font)) out.notes.push({ id: b.id, text: `This computer does not have ${b.font}, so the label uses another font.` });

  const room = inset(r, PAD);
  const hug = b.negative === 'text' ? 12 : 0; // the text's own black box
  const around = b.frame !== 'none' && b.frameAround === 'text';
  const margins = (textHeight: number) => {
    if (b.frame === 'none') return { l: hug, t: hug, r: hug, b: hug };
    let h = room.h;
    if (around) {
      const flat = frameMargins(b.frame, 0, room.w);
      h = textHeight + flat.t + flat.b + 2 * hug;
      // A margin above or below can grow with the frame, so settle on a height.
      for (let i = 0; i < 12; i++) { const g = frameMargins(b.frame, h, room.w); h = textHeight + g.t + g.b + 2 * hug; }
    }
    const m = frameMargins(b.frame, h, room.w);
    return { l: m.l + hug, t: m.t + hug, r: m.r + hug, b: m.b + hug };
  };

  // Largest size, up to the one asked for, at which text and frame fit. "fit"
  // keeps each typed line on one line; a chosen size wraps at the block's width.
  const fits = (l: Lines) => {
    const m = margins(l.h);
    return l.w + m.l + m.r <= room.w && l.h + m.t + m.b <= room.h;
  };
  const at = (size: number) => {
    const probe = setLines(ctx, b, size, null);
    if (b.size === 'fit') return probe;
    // More lines can make the frame's sides wider, which can take more lines again.
    let lines = probe;
    for (let i = 0, h = NaN; i < 6 && lines.h !== h; i++) {
      h = lines.h;
      const m = margins(h);
      lines = setLines(ctx, b, size, room.w - m.l - m.r);
    }
    return lines;
  };
  let lo = MIN_TEXT, hi = b.size === 'fit' ? MAX_TEXT : b.size, best = at(lo);
  if (!fits(best)) out.notes.push({ id: b.id, text: 'The text does not fit. Make the block larger or shorten the text.' });
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, trial = at(mid);
    if (fits(trial)) { best = trial; lo = mid + 1; } else hi = mid - 1;
  }
  out.textSizes.set(b.id, best.size);

  const m = margins(best.h);
  const outer = { w: best.w + m.l + m.r, h: best.h + m.t + m.b };
  const spot = (lines: string, free: number) => lines === 'left' || lines === 'top' ? 0 : lines === 'right' || lines === 'bottom' ? free : free / 2;
  const x = room.x + spot(b.align, room.w - outer.w), y = room.y + spot(b.valign, room.h - outer.h);
  if (b.frame !== 'none') {
    const f = around ? { x, y, ...outer } : room;
    drawFrame(ctx, b.frame, f.x, f.y, f.w, f.h, ink, paper, room.w);
  }
  const tx = Math.round(x + m.l), ty = Math.round(y + m.t);
  ctx.fillStyle = ink;
  if (hug) {
    ctx.fillRect(tx - hug, ty - hug, best.w + 2 * hug, best.h + 2 * hug);
    ctx.fillStyle = paper;
  }
  ctx.font = `${b.weight} ${best.size}px "${b.font}", sans-serif`;
  best.rows.forEach((row, i) => ctx.fillText(row.text, tx + spot(b.align, best.w - row.w) + row.left, ty - best.top + i * best.pitch));
}

// --- QR -----------------------------------------------------------------------

// The text under a code has one fixed face, narrow and clear when small.
const captionFont = (size: number) => `600 ${size}px Barlow, sans-serif`;
const CAPTION_SIZES = [34, 30, 26, 22, 19, 17]; // 17 dots is about 1.5 mm
const CAPTION_LINES = 5;
type Caption = { size: number; lines: string[]; h: number };
const captionOf = (b: QrBlock) => (b.caption === 'content' ? b.data : b.caption === 'own' ? b.ownCaption ?? '' : '').trim();

/** Breaks text to a width: at spaces, or after the signs in a web address, or
 *  anywhere if a piece is still too long. */
function breakLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const wide = (s: string) => ctx.measureText(s.trimEnd()).width > width;
  return text.split('\n').flatMap(typed => {
    const lines: string[] = [];
    let line = '';
    for (const piece of typed.split(/(?<=[\s/?&=._:-])/)) {
      if (line && wide(line + piece)) { lines.push(line); line = ''; }
      for (const ch of piece) {
        if (line && wide(line + ch)) { lines.push(line); line = ''; }
        line += ch;
      }
    }
    return [...lines, line].map(l => l.trim());
  });
}

function makeQr(data: string) {
  const make = (version: number, level: 'L' | 'M' | 'Q' | 'H') => {
    const q = qrcode(version as Parameters<typeof qrcode>[0], level);
    q.addData(data);
    q.make();
    return q;
  };
  let qr = make(0, 'L');
  const version = (qr.getModuleCount() - 17) / 4;
  // Use the strongest error correction that costs no extra squares.
  for (const level of ['M', 'Q', 'H'] as const) {
    try { qr = make(version, level); } catch { break; }
  }
  return qr;
}

function drawQr(ctx: CanvasRenderingContext2D, b: QrBlock, r: Rect, quiet: number, label: Label, out: Drawing) {
  if (!b.data.trim()) { out.problems.push({ id: b.id, text: 'The QR code is empty.' }); return; }
  let qr;
  try { qr = makeQr(b.data); } catch { out.problems.push({ id: b.id, text: 'That is too much text for a QR code.' }); return; }
  const n = qr.getModuleCount();
  const dotFor = (h: number) => Math.floor(Math.min(r.w, h) / (n + 2 * quiet));

  // The caption that costs the code least, and of those the largest.
  const text = captionOf(b);
  let caption: Caption | null = null;
  if (text) {
    const options = CAPTION_SIZES.map((size): Caption => {
      ctx.font = captionFont(size);
      const lines = breakLines(ctx, text, r.w - 2 * PAD);
      return { size, lines, h: Math.ceil(lines.length * size * 1.1) + PAD };
    });
    const good = options.filter(o => o.lines.length <= CAPTION_LINES);
    caption = good.reduce<Caption | null>((best, o) => best && dotFor(r.h - best.h) >= dotFor(r.h - o.h) ? best : o, null);
    if (!caption) {
      caption = options.at(-1)!;
      caption.lines = caption.lines.slice(0, CAPTION_LINES);
      caption.lines[CAPTION_LINES - 1] = caption.lines[CAPTION_LINES - 1].slice(0, -1) + '…';
      caption.h = Math.ceil(CAPTION_LINES * caption.size * 1.1) + PAD;
      out.notes.push({ id: b.id, text: 'The text under the code is too long and was cut off.' });
    }
  }

  const below = caption?.h ?? 0, dot = dotFor(r.h - below);
  if (dot < 2) { out.problems.push({ id: b.id, text: 'The QR code is too small to scan. Give it more room.' }); return; }
  if (dot < 4) out.notes.push({ id: b.id, text: 'This QR code is small. Give it more room or shorten the content.' });
  const side = dot * (n + 2 * quiet);
  const x = Math.round(r.x + (r.w - side) / 2), y = Math.round(r.y + (r.h - side - below) / 2);
  ctx.fillStyle = WHITE;
  ctx.fillRect(x, y, side, side);
  ctx.fillStyle = BLACK;
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++)
    if (qr.isDark(row, col)) ctx.fillRect(x + (col + quiet) * dot, y + (row + quiet) * dot, dot, dot);

  if (caption) {
    ctx.fillStyle = label.negative ? WHITE : BLACK;
    ctx.font = captionFont(caption.size);
    ctx.textAlign = 'center';
    caption.lines.forEach((line, i) => ctx.fillText(line, r.x + r.w / 2, y + side + caption.size * (0.8 + i * 1.1)));
  }
}

// --- images -------------------------------------------------------------------

function drawImageBlock(ctx: CanvasRenderingContext2D, b: ImageBlock, r: Rect, label: Label, out: Drawing) {
  const img = images.get(b.image);
  if (!img) { out.problems.push({ id: b.id, text: 'The image file is missing.' }); return; }
  const room = b.scale === 'fill' ? r : inset(r, PAD);
  const pick = b.scale === 'fill' ? Math.max : Math.min;
  const k = pick(room.w / img.naturalWidth, room.h / img.naturalHeight);
  const w = Math.max(1, Math.round(Math.min(room.w, img.naturalWidth * k)));
  const h = Math.max(1, Math.round(Math.min(room.h, img.naturalHeight * k)));
  const tile = document.createElement('canvas');
  tile.width = w; tile.height = h;
  const t = tile.getContext('2d', { willReadFrequently: true })!;
  t.fillStyle = WHITE;
  t.fillRect(0, 0, w, h);
  t.imageSmoothingQuality = 'high';
  t.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);

  const px = t.getImageData(0, 0, w, h), d = px.data;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const cut = b.threshold / 100 * 255, flip = b.negative !== label.negative;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const white = grey[i] >= cut;
    if (b.tone === 'dither') { // Floyd-Steinberg
      const err = grey[i] - (white ? 255 : 0);
      if (x + 1 < w) grey[i + 1] += err * 7 / 16;
      if (y + 1 < h) {
        if (x) grey[i + w - 1] += err * 3 / 16;
        grey[i + w] += err * 5 / 16;
        if (x + 1 < w) grey[i + w + 1] += err / 16;
      }
    }
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = white !== flip ? 255 : 0;
    d[i * 4 + 3] = 255;
  }
  t.putImageData(px, 0, 0);
  ctx.drawImage(tile, Math.round(room.x + (room.w - w) / 2), Math.round(room.y + (room.h - h) / 2));
}

// --- for the printer ----------------------------------------------------------

/** One bit per dot, 1 = black, rows along the print head, rows byte-aligned. */
export function toBits(label: Label, canvas: HTMLCanvasElement) {
  const { rotate } = geometry(label.roll, label.lengthMm, label.turned);
  let src = canvas;
  if (rotate) {
    src = document.createElement('canvas');
    src.width = canvas.height; src.height = canvas.width;
    const c = src.getContext('2d', { willReadFrequently: true })!;
    c.translate(src.width, 0); c.rotate(Math.PI / 2);
    c.drawImage(canvas, 0, 0);
  }
  const { width, height } = src, stride = Math.ceil(width / 8);
  const d = src.getContext('2d')!.getImageData(0, 0, width, height).data;
  const bits = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (d[(y * width + x) * 4] < 128) bits[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
  return { width, height, bits };
}
