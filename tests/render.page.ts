// Runs in a real browser engine: draws labels and reads them back.
import jsqr from 'jsqr';
import { type Block, FRAMES, type FrameStyle, imageBlock, type Label, newLabel, place, qrBlock, textBlock } from '../src/shared/label.ts';
import { ROLLS } from '../src/shared/rolls.ts';
import { SCENES } from '../src/web/art.ts';
import { drawLabel, imagesFrom, prepare, type Rect, toBits } from '../src/web/draw.ts';

// The package's types and its real shape disagree about `default`.
const jsQR = jsqr as unknown as typeof jsqr.default;
const failures: string[] = [];
let checks = 0;
const check = (ok: boolean, what: string) => { checks++; if (!ok) failures.push(what); };

/** What a scanner sees: the label's dots on a physical label with white edges. */
function scan(c: HTMLCanvasElement) {
  return read(c)?.data;
}
function read(c: HTMLCanvasElement) {
  const s = document.createElement('canvas');
  s.width = c.width + 80; s.height = c.height + 80;
  const x = s.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, s.width, s.height); x.drawImage(c, 40, 40);
  const d = x.getImageData(0, 0, s.width, s.height);
  return jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' });
}

/** How far ink stays from each side of an area, and how many lines it makes. */
function inkIn(c: HTMLCanvasElement, { x, y, w, h }: Rect, white: boolean) {
  [x, y, w, h] = [x, y, w, h].map(Math.round);
  const d = c.getContext('2d')!.getImageData(x, y, w, h).data;
  let left = w, right = w, top = h, bottom = h, lines = 0, before = false;
  for (let row = 0; row < h; row++) {
    let here = false;
    for (let col = 0; col < w; col++) if (d[(row * w + col) * 4] < 128 !== white) {
      here = true;
      left = Math.min(left, col); right = Math.min(right, w - 1 - col); top = Math.min(top, row); bottom = h - 1 - row;
    }
    if (here && !before) lines++;
    before = here;
  }
  return { left, right, top, bottom, lines, tall: h - top - bottom };
}

async function run() {
  const url = 'http://homeassistant.local:8000/inventory?spool=13&ime=čokolada';
  for (const [frame] of FRAMES) for (const negative of [false, true]) {
    const label: Label = { ...newLabel(), frame, negative, root: place(textBlock('AzureFilm\n#13'), 'right', { ...qrBlock(), data: url }, 0.4) };
    await prepare(label);
    const d = drawLabel(label);
    check(!d.problems.length, `${frame} ${negative}: ${d.problems[0]?.text}`);
    check(scan(d.canvas) === url, `QR does not scan: frame ${frame}, negative ${negative}`);
  }

  await Promise.all(['700 40px Inter', '600 40px Barlow'].map(async font => check((await document.fonts.load(font)).length > 0, `${font} is not loaded`)));

  // Text under a code: the code still scans, and the text is really there, whole lines of it.
  for (const negative of [false, true]) for (const share of [0.3, 0.45, 1]) for (const [caption, ownCaption] of [['content', ''], ['own', 'Skeniraj me'], ['own', 'Prvi red\nDrugi red'], ['own', 'vrlo dugačak tekst '.repeat(60)]] as const) {
    const q = { ...qrBlock(), data: url, caption, ownCaption };
    const label: Label = { ...newLabel(), negative, root: share === 1 ? q : place(textBlock('A'), 'right', q, share) };
    await prepare(label);
    const d = drawLabel(label), what = `caption ${caption} "${ownCaption.slice(0, 12)}" at ${share}, negative ${negative}`;
    check(!d.problems.length && scan(d.canvas) === url, `QR does not scan: ${what} ${d.problems[0]?.text ?? ''}`);
    check(d.notes.some(n => n.text.includes('cut off')) === (ownCaption.length > 100), `wrong cut-off note: ${what}`);
    const box = d.boxes.get(q.id)!, code = read(d.canvas);
    if (!code) continue;
    // From the lower edge of the code, and on a negative label also of its white panel. The scan adds 40.
    const { bottomLeftCorner: a, bottomRightCorner: z } = code.location, square = (z.x - a.x) / (17 + 4 * code.version);
    const under = Math.round(Math.max(a.y, z.y) - 40 + (negative ? 4 * square : 0)) + 2;
    const ink = inkIn(d.canvas, { x: box.x, y: under, w: box.w, h: box.y + box.h - under }, negative);
    const wanted = caption === 'content' ? 1 : Math.min(5, ownCaption.split('\n').length);
    check(ink.lines >= wanted, `${ink.lines} lines under the code: ${what}`);
    check(ink.left >= 4 && ink.right >= 4 && ink.bottom >= 1, `the text under the code is cut: ${what}`);
  }

  // A fitted text stays inside its block, on one line, whatever is around it.
  for (const text of ['Spool gj', 'Spool gj, 13 of 25 on this shelf']) for (const [frame] of FRAMES) for (const frameAround of ['text', 'block'] as const) for (const negative of ['off', 'block', 'text'] as const) {
    const t = { ...textBlock(text), frame, frameAround, negative }, label = { ...newLabel(), root: place(t, 'below', textBlock(' ')) };
    await prepare(label);
    const d = drawLabel(label), box = d.boxes.get(t.id)!;
    // Whatever does not fit is cut at the edge of the block, so the edge must be clear.
    const all = inkIn(d.canvas, box, negative === 'block');
    check(Math.min(all.left, all.right, all.top, all.bottom) >= 1, `${frame}/${frameAround}/${negative}: cut at the edge ${JSON.stringify(all)}`);
    if (frame === 'none' && negative !== 'text') check(all.lines === 1 && all.tall < 1.3 * d.textSizes.get(t.id)!, `${negative}: not on one line`);
    const px = d.canvas.getContext('2d')!.getImageData(0, box.h, d.canvas.width, d.canvas.height - box.h).data;
    check(!px.some((v, i) => i % 4 === 0 && v < 128), `${frame}/${frameAround}/${negative} leaks into the next block`);
    check((d.textSizes.get(t.id) ?? 0) >= 20 && !d.notes.length, `${frame}/${frameAround}/${negative}: text only ${d.textSizes.get(t.id)}`);
  }

  // A QR code next to something black keeps 4 white squares around it, and 2 next to plain text.
  const black = document.createElement('canvas');
  black.width = black.height = 50;
  black.getContext('2d')!.fillRect(0, 0, 50, 50);
  imagesFrom(id => new Promise(done => id === 'black' ? black.toBlob(done) : done(null)));
  for (const [what, beside, quiet] of [
    ['plain text', textBlock('A'), 2], ['negative text', { ...textBlock('A'), negative: 'block' }, 4], ['framed text', { ...textBlock('A'), frame: 'thick', frameAround: 'block' }, 4],
    ['a black picture', { ...imageBlock('black'), scale: 'fill' }, 4],
  ] as const) for (const side of ['left', 'right'] as const) {
    const q = { ...qrBlock(), data: 'https://example.com' }, label = { ...newLabel(), root: place(beside, side, q, 0.39) };
    await prepare(label);
    const d = drawLabel(label), code = read(d.canvas)!, { topLeftCorner: a, topRightCorner: z } = code.location, box = d.boxes.get(q.id)!;
    const square = (z.x - a.x) / (17 + 4 * code.version), white = Math.min(a.x - 40 - box.x, box.x + box.w - (z.x - 40)) / square;
    check(!d.problems.length && white > quiet - 0.2 && (quiet === 4 || white < 4), `${white.toFixed(1)} white squares next to ${what}, ${side}`);
  }

  // Every scene can be picked, and every frame that can be picked is drawn.
  const picked = FRAMES.map(([f]) => f);
  check(new Set(picked).size === picked.length && Object.keys(SCENES).every(s => (picked as string[]).includes(s)), 'the list of frames and the scenes differ');
  for (const [frame] of FRAMES) if (frame !== 'none') {
    const label: Label = { ...newLabel(), frame, root: textBlock(' ') }, d = drawLabel(label);
    check(inkIn(d.canvas, { x: 0, y: 0, w: d.canvas.width, h: d.canvas.height }, false).lines > 0, `${frame} draws nothing`);
  }

  // The frames with pictures stay out of the blocks, because a picture or a black block fills its whole area.
  for (const frame of ['sleigh', ...Object.keys(SCENES)] as FrameStyle[]) for (const r of ROLLS) for (const turned of [false, true]) {
    const label: Label = { ...newLabel(r.id), turned, frame, root: textBlock(' ') }, d = drawLabel(label);
    const box = d.boxes.get((label.root as Block).id)!;
    if (!d.problems.length) check(inkIn(d.canvas, box, false).lines === 0, `${r.id} turned ${turned}: the frame ${frame} is inside the block`);
  }

  // A picture beside the text gets smaller in a narrow block, rather than push the text out.
  for (const [name, scene] of Object.entries(SCENES)) if (scene.kind === 'side' || scene.kind === 'ends') for (const frameAround of ['text', 'block'] as const) {
    const t = { ...textBlock('A'), frame: name as FrameStyle, frameAround }, label = { ...newLabel(), root: place(t, 'right', textBlock(' '), 0.75) };
    const d = drawLabel(label);
    check(d.boxes.get(t.id)!.w === 174 && !d.notes.length, `${name}/${frameAround}: no room for the text in a narrow block`);
  }

  // Text that wraps makes the picture beside it larger, and has to wrap again for that.
  {
    const t: Block = { ...textBlock('HELLO WORLD HELLO WORLD HELLO WORLD HELLO WORLD'), font: 'Press Start 2P', weight: 400, size: 10, frame: 'train-side', frameAround: 'text' }, label = { ...newLabel('23x23'), root: t };
    await prepare(label);
    const d = drawLabel(label);
    check(d.textSizes.get(t.id) === 10 && !d.notes.length, `wrapped text beside a picture: ${d.textSizes.get(t.id)} ${d.notes[0]?.text ?? ''}`);
  }

  // A frame that leaves no room stops the print, and the smallest block with any frame still draws.
  for (const r of ROLLS) for (const turned of [false, true]) for (const [frame] of FRAMES) {
    const label: Label = { ...newLabel(r.id), turned, frame }, d = drawLabel(label), box = d.boxes.get((label.root as Block).id)!;
    check(box.w >= 26 && box.h >= 26, `${r.id} turned ${turned}, ${frame}: ${box.w} × ${box.h} left`);
    if (r.id === '12' && turned && frame === 'stars') check(d.problems.length === 1, 'stars on a narrow label do not fit');
    if (!turned && r.id !== '23x23') check(!d.problems.length, `${r.id}, ${frame}: ${d.problems[0]?.text}`);
  }
  for (const [frame] of FRAMES) for (const frameAround of ['text', 'block'] as const) for (const ratio of [0.08, 0.92]) {
    const small = { ...textBlock('A'), frame, frameAround };
    try { drawLabel({ ...newLabel(), root: { ...place(small, 'below', textBlock('B')), ratio } }); checks++; }
    catch (e) { check(false, `${frame}/${frameAround} in a tiny block: ${e}`); }
  }

  // Every roll, both ways round, gives the printer exactly the size it expects. A new
  // label is 40 mm long, or 472 dots, and 35 at each end stay blank.
  for (const r of ROLLS) for (const turned of [false, true]) {
    const { width, height, bits } = toBits({ ...newLabel(r.id), turned }, drawLabel({ ...newLabel(r.id), turned }).canvas);
    check(width === r.printable[0] && height === (r.printable[1] || 402), `${r.id} turned ${turned}: ${width}×${height}`);
    check(bits.length === Math.ceil(width / 8) * height && bits.some(Boolean), `${r.id}: empty`);
  }
  return { checks, failures };
}
(window as unknown as { result: unknown }).result = run();
