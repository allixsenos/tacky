// Pictures for the holiday and occasion frames, and the four ways they go
// around a text. The drawings themselves are in art.ts.
import { SCENES } from './art.ts';

type Ctx = CanvasRenderingContext2D;

/** One step of a drawing: k = ink, w = paper with an ink outline, l = ink line,
 *  p = paper line, b = paper; or a group that is moved, scaled, turned and mirrored. */
export type Op = readonly ['k' | 'w' | 'l' | 'p' | 'b', string, number?]
  | { x: number; y: number; s: number; turn: number; flip: boolean; ops: readonly Op[] };
/** A drawing `w` units wide and 100 high, that stands on y = 0. */
export type Piece = { w: number; ops: readonly Op[] };
export type Ground = 'snow' | 'grass' | 'plain' | 'cloud' | 'sand';
export type Scene =
  // Stands on top of the box. `fill` repeats as often as there is room, on both sides of `mid`.
  | { kind: 'top'; ground: Ground; left?: Piece[]; mid?: Piece[]; right?: Piece[]; fill: Piece[]; most?: number; sky?: Piece; line?: number }
  // One large picture inside the box, to the left of the text.
  | { kind: 'side'; art: Piece }
  // Small ones all around, in turn, on the line of the box.
  | { kind: 'around'; motifs: Piece[] }
  // Small ones that hang from a string along the top. They hang from y = -100.
  | { kind: 'string'; motifs: Piece[] }
  // At both ends of the text, mirrored, without a box.
  | { kind: 'ends'; art: Piece };

export type Margins = { l: number; t: number; r: number; b: number };

const roofOf = (h: number) => Math.min(150, Math.max(h * 0.28, h * 0.5 - 27));
const depthOf = (roof: number) => Math.min(1, roof / 80);
/** Scale of a picture beside the text: as high as fits, but never most of the width. */
const scaleOf = (kind: 'side' | 'ends', art: Piece, h: number, room: number) =>
  kind === 'side' ? Math.min((Math.min(h, 270) - 26) / 100, room * 0.45 / art.w) : Math.min((Math.min(h, 236) - 26) / 100, room * 0.27 / art.w);
const motifOf = (h: number) => Math.min(46, Math.max(16, h * 0.17));
const dropOf = (h: number) => Math.min(84, Math.max(h * 0.28, h * 0.4 - 18));

/** Room a scene needs at height `h`, with at most `room` for its width. Includes 8 dots that blocks give back, as they pad themselves. */
export function sceneMargins(name: string, h: number, room: number): Margins {
  const scene = SCENES[name];
  switch (scene.kind) {
    case 'top': { const roof = roofOf(h); return { l: 22, r: 22, t: roof + 13 + 14 * depthOf(roof), b: 20 }; }
    case 'side': return { l: 14 + scaleOf('side', scene.art, h, room) * scene.art.w + 14, r: 22, t: 20, b: 20 };
    case 'around': { const n = motifOf(h) + 11; return { l: n, r: n, t: n, b: n }; }
    case 'string': return { l: 22, r: 22, t: dropOf(h) + 14, b: 20 };
    case 'ends': { const n = scaleOf('ends', scene.art, h, room) * scene.art.w + 14; return { l: n, r: n, t: 20, b: 20 }; }
  }
}

/** Draws a scene at 0, 0. `room` is the same as for its margins. */
export function drawScene(ctx: Ctx, name: string, w: number, h: number, ink: string, paper: string, room: number) {
  const scene = SCENES[name], radius = Math.min(28, h * 0.22);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;

  const run = (ops: readonly Op[]) => {
    for (const op of ops) {
      if ('ops' in op) {
        ctx.save();
        ctx.translate(op.x, op.y); ctx.rotate(op.turn); ctx.scale(op.flip ? -op.s : op.s, op.s);
        run(op.ops);
        ctx.restore();
        continue;
      }
      const [kind, d, line] = op, path = new Path2D(d);
      if (kind === 'k' || kind === 'w' || kind === 'b') { ctx.fillStyle = kind === 'k' ? ink : paper; ctx.fill(path); }
      if (line) { ctx.lineWidth = line; ctx.strokeStyle = kind === 'p' || kind === 'b' ? paper : ink; ctx.stroke(path); }
    }
  };
  const put = (p: Piece, x: number, y: number, s: number, flip = false) => {
    ctx.save(); ctx.translate(flip ? x + p.w * s : x, y); ctx.scale(flip ? -s : s, s); run(p.ops); ctx.restore();
  };
  const box = (y: number, top = radius) => {
    ctx.lineWidth = 4; ctx.strokeStyle = ink;
    ctx.beginPath(); ctx.roundRect(2, y, w - 4, h - y - 2, [top, top, radius, radius]); ctx.stroke();
  };

  if (scene.kind === 'top') top(scene);
  else if (scene.kind === 'side') {
    const s = scaleOf('side', scene.art, h, room);
    box(2);
    put(scene.art, 14, h / 2 + 50 * s, s);
  } else if (scene.kind === 'ends') {
    const s = scaleOf('ends', scene.art, h, room), y = h / 2 + 50 * s;
    put(scene.art, 2, y, s);
    put(scene.art, w - 2 - scene.art.w * s, y, s, true);
  } else if (scene.kind === 'string') hang(scene.motifs);
  else around(scene.motifs);
  ctx.restore();

  function top(sc: Extract<Scene, { kind: 'top' }>) {
    const roof = roofOf(h), room = w * 0.94, sum = (ps: Piece[]) => ps.reduce((n, p) => n + p.w, 0);
    const left = sc.left ?? [], mid = sc.mid ?? [], right = sc.right ?? [];
    let s = roof / 100;
    const fixed = sum(left) + sum(mid) + sum(right), row = (n: number) => Array.from({ length: n }, (_, i) => sc.fill[i % sc.fill.length]);
    const make = (n: number): [Piece, boolean][] => mid.length
      ? [...left.map(p => [p, false] as [Piece, boolean]), ...row(n).reverse().map(p => [p, false] as [Piece, boolean]), ...mid.map(p => [p, false] as [Piece, boolean]), ...row(n).map(p => [p, true] as [Piece, boolean]), ...right.map(p => [p, false] as [Piece, boolean])]
      : [...left, ...row(n), ...right].map(p => [p, false] as [Piece, boolean]);
    const wide = (n: number) => fixed + sum(row(n)) * (mid.length ? 2 : 1);
    let n = 0;
    while (n < (sc.most ?? 40) && wide(n + 1) * s <= room) n++;
    // Without a middle, the repeated part is what the scene is about: rather a smaller scene than none of it.
    if (!n && !mid.length) n = 1;
    s = Math.min(s, room / wide(n));
    const all = make(n), free = w - wide(n) * s;
    ground(roof, sc.ground);
    if (sc.line !== undefined) { ctx.lineWidth = 3.5 * s; ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(2, roof + sc.line * s); ctx.lineTo(w - 2, roof + sc.line * s); ctx.stroke(); }
    const side = free / 2;
    if (sc.sky && side > 42 * s) for (const from of [0, w - side]) for (const [px, py, q] of [[0.3, 0.6, 0.26], [0.72, 0.28, 0.17], [0.76, 0.86, 0.12]]) {
      const size = q * Math.min(1, side / (70 * s)) * s;
      put(sc.sky, from + side * px - sc.sky.w * size / 2, roof * py + 50 * size, size);
    }
    let x = side;
    for (const [p, flip] of all) { put(p, x, roof, s, flip); x += p.w * s; }
  }

  // The top line of the box, and what is on it. Nothing comes lower than the margin allows.
  function ground(y: number, kind: Ground) {
    box(y, 0);
    const deep = depthOf(y);
    ctx.lineWidth = 3; ctx.strokeStyle = ink;
    const waves = (sizes: number[][], base: number) => {
      let end = 0, count = 0, at = 2;
      while (end < w - 4) end += sizes[count++ % sizes.length][0];
      const fit = (w - 4) / end;
      ctx.beginPath(); ctx.moveTo(at, y + base);
      for (let i = 0; i < count; i++) {
        const [wide, low] = sizes[i % sizes.length], next = at + wide * fit, bottom = y + low * deep * 1.32;
        ctx.bezierCurveTo(at + 3, bottom, next - 3, bottom, next, y + base);
        at = next;
      }
      ctx.stroke();
    };
    if (kind === 'snow') waves([[58, 14], [34, 8], [46, 12], [26, 6], [64, 13], [38, 9]], 5);
    if (kind === 'cloud') waves([[30, 13], [40, 14], [26, 11]], 3);
    if (kind === 'grass') {
      ctx.beginPath();
      const blades = Math.round((w - 20) / 13);
      for (let i = 0; i <= blades; i++) {
        const x = 10 + (w - 20) * i / blades, up = [8, 5, 9, 4, 7][i % 5] * deep;
        ctx.moveTo(x, y + 2); ctx.lineTo(x + [-3, 2, 3, -2, 0][i % 5] * deep, y + 4 + up);
      }
      ctx.stroke();
    }
    if (kind === 'sand') {
      ctx.fillStyle = ink;
      for (let i = 0, x = 14; x < w - 14; i++, x += 11) { ctx.beginPath(); ctx.arc(x, y + (5 + [3, 7, 4, 8][i % 4]) * deep, 1.6, 0, 7); ctx.fill(); }
    }
  }

  function hang(motifs: Piece[]) {
    const drop = dropOf(h), sag = drop * 0.2, s = drop * 0.7 / 100;
    box(2, 0);
    const widest = Math.max(...motifs.map(m => m.w)) * s, swags = Math.max(1, Math.round(w / Math.max(150, widest * 4.4))), step = (w - 4) / swags;
    ctx.lineWidth = 3; ctx.strokeStyle = ink;
    ctx.beginPath(); ctx.moveTo(2, 4);
    for (let i = 0; i < swags; i++) ctx.quadraticCurveTo(2 + step * (i + 0.5), 4 + sag * 2, 2 + step * (i + 1), 4);
    ctx.stroke();
    const each = Math.max(1, Math.min(4, Math.floor(step * 0.9 / (widest * 1.12))));
    let turn = 0;
    for (let i = 0; i < swags; i++) for (let j = 0; j < each; j++) {
      const t = (j + 0.5) / each, m = motifs[turn++ % motifs.length];
      put(m, 2 + step * (i + t) - m.w * s / 2, 4 + sag * 4 * t * (1 - t) + 100 * s, s);
    }
  }

  function around(motifs: Piece[]) {
    const u = motifOf(h), s = u / 100, a = u / 2 + 1;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.roundRect(a, a, w - 2 * a, h - 2 * a, u * 0.3); ctx.stroke();
    // Along the line, starting in a corner, so that every corner has one.
    const nx = Math.max(1, Math.round((w - 2 * a) / (u * 1.75))), ny = Math.max(1, Math.round((h - 2 * a) / (u * 1.75)));
    const spots: [number, number][] = [];
    for (let i = 0; i < nx; i++) spots.push([a + (w - 2 * a) * i / nx, a]);
    for (let i = 0; i < ny; i++) spots.push([w - a, a + (h - 2 * a) * i / ny]);
    for (let i = 0; i < nx; i++) spots.push([w - a - (w - 2 * a) * i / nx, h - a]);
    for (let i = 0; i < ny; i++) spots.push([a, h - a - (h - 2 * a) * i / ny]);
    spots.forEach(([x, y], i) => {
      const m = motifs[i % motifs.length], q = s * Math.min(1, 100 / m.w);
      ctx.fillStyle = paper;
      ctx.fillRect(x - m.w * q / 2 - 3, y - u / 2 - 1, m.w * q + 6, u + 2);
      put(m, x - m.w * q / 2, y + 50 * q, q);
    });
  }
}
