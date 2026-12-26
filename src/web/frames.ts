// Decorative frames, drawn as vectors in the current ink colour.
import type { FrameStyle } from '../shared/label.ts';
import { SCENES } from './art.ts';
import { drawScene, sceneMargins } from './scenes.ts';
import { drawSleigh, sleighHeight, snowDepth } from './sleigh.ts';

type Ctx = CanvasRenderingContext2D;
const ENDS = new Set<FrameStyle>(['vines', 'pixels', 'stars', 'hearts', 'dots', 'flowers']);

// Decorations stop growing at this height, so a label-sized frame keeps
// text-sized ornaments.
const unit = (h: number) => Math.min(h, 140);
const endZone = (h: number) => unit(h) * 0.62;

export type Margins = { l: number; t: number; r: number; b: number };

/** Room a frame needs between its outer edge and what it surrounds. `room` is the most width it can get. */
export function frameMargins(style: FrameStyle, h: number, room: number): Margins {
  if (style in SCENES) return sceneMargins(style, h, room);
  const u = unit(h);
  const even = (n: number): Margins => ({ l: n, t: n, r: n, b: n });
  if (ENDS.has(style)) return { l: endZone(h) + 14, r: endZone(h) + 14, t: 20, b: 20 };
  switch (style) {
    case 'none': return even(0);
    case 'underline': return { l: 4, r: 4, t: 0, b: 18 };
    case 'rails': return { l: 4, r: 4, t: 18, b: 18 };
    case 'thick': return even(24);
    case 'double': case 'rounded-double': return even(26);
    case 'curls': return even(34);
    case 'corners': return even(18);
    case 'tabs': return even(24);
    case 'ticket': return { l: 34, r: 34, t: 18, b: 18 };
    case 'hexagon': return { l: u * 0.3 + 16, r: u * 0.3 + 16, t: 20, b: 20 };
    case 'notebook': return { l: 52, r: 20, t: 18, b: 18 };
    case 'pencil': return { l: 26, r: u * 0.42 + 20, t: 20, b: 20 };
    case 'sleigh': {
      // Clear of the snow and the round corners even for a picture or a black block, which have no padding.
      const roof = sleighHeight(h);
      return { l: 22, r: 22, t: roof + 13 + 14 * snowDepth(roof), b: 20 };
    }
    default: return even(20);
  }
}

export function drawFrame(ctx: Ctx, style: FrameStyle, x: number, y: number, w: number, h: number, ink: string, paper: string, room: number) {
  if (style === 'none') return;
  const u = unit(h), cy = h / 2;
  ctx.save();
  ctx.translate(x, y);
  if (style in SCENES) { drawScene(ctx, style, w, h, ink, paper, room); ctx.restore(); return; }
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineJoin = 'round';

  const box = (inset: number, width: number, radius = 0) => {
    ctx.lineWidth = width;
    const o = inset + width / 2;
    ctx.beginPath();
    ctx.roundRect(o, o, w - 2 * o, h - 2 * o, radius);
    ctx.stroke();
  };
  const line = (width: number, ...pts: number[]) => {
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) i ? ctx.lineTo(pts[i], pts[i + 1]) : ctx.moveTo(pts[0], pts[1]);
    ctx.stroke();
  };
  const shape = (...pts: number[]) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) i ? ctx.lineTo(pts[i], pts[i + 1]) : ctx.moveTo(pts[0], pts[1]);
    ctx.closePath();
    ctx.fill();
  };
  // Runs `draw` at the left edge and again mirrored at the right edge.
  const bothEnds = (draw: () => void) => {
    draw();
    ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); draw(); ctx.restore();
  };
  const bothCorners = (draw: () => void) => {
    draw();
    ctx.save(); ctx.translate(w, h); ctx.rotate(Math.PI); draw(); ctx.restore();
  };

  const radius = Math.min(28, h * 0.22);
  switch (style) {
    case 'underline': line(5, 0, h - 4, w, h - 4); break;
    case 'rails': line(5, 0, 4, w, 4); line(5, 0, h - 4, w, h - 4); break;
    case 'single': box(1, 4); break;
    case 'thick': box(0, 11); break;
    case 'double': box(0, 4); box(10, 3); break;
    case 'rounded': box(1, 5, radius); break;
    case 'rounded-double': box(0, 4, radius); box(10, 3, Math.max(4, radius - 10)); break;
    case 'dashed': ctx.setLineDash([22, 12]); box(1, 5); break;
    case 'dotted': ctx.lineCap = 'round'; ctx.setLineDash([0.1, 13]); box(1, 7); break;
    case 'curls':
      box(1, 4, radius);
      bothCorners(() => {
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i <= 60; i++) {
          const a = Math.PI + i / 60 * Math.PI * 4, r = 14 * (1 - i / 68);
          ctx.lineTo(22 + r * Math.cos(a), 22 + r * Math.sin(a));
        }
        ctx.stroke();
      });
      break;
    case 'corners': {
      const a = Math.max(18, u * 0.28);
      bothEnds(() => { line(6, 3, a, 3, 3, a, 3); line(6, 3, h - a, 3, h - 3, a, h - 3); });
      break;
    }
    case 'tabs': {
      const a = Math.max(28, u * 0.36), t = Math.max(9, u * 0.1);
      bothCorners(() => shape(0, 0, a, 0, a - t, t, t, t, t, a - t, 0, a));
      break;
    }
    case 'ticket': {
      const teeth = Math.max(3, Math.round(h / 34)), d = 14;
      const pts: number[] = [];
      for (let i = 0; i <= teeth * 2; i++) pts.push(i % 2 ? d + 2 : 2, 2 + (h - 4) * i / (teeth * 2));
      bothEnds(() => line(4, ...pts));
      line(4, 2, 2, w - 2, 2); line(4, 2, h - 2, w - 2, h - 2);
      break;
    }
    case 'hexagon': {
      const tip = u * 0.3, t = Math.max(12, u * 0.13);
      bothEnds(() => shape(tip, 0, 0, cy, tip, h, tip + t, h, t, cy, tip + t, 0));
      line(4, tip, 2, w - tip, 2); line(4, tip, h - 2, w - tip, h - 2);
      break;
    }
    case 'notebook': {
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(18, 2, w - 20, h - 4, 8); ctx.stroke();
      const rings = Math.max(2, Math.round(h / 42));
      for (let i = 0; i < rings; i++) {
        const ry = h * (i + 0.5) / rings;
        ctx.beginPath(); ctx.arc(34, ry, 6, 0, 7); ctx.fill();
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(18, ry - 3, 15, 9, 0, Math.PI * 0.1, Math.PI * 1.9); ctx.stroke();
      }
      break;
    }
    case 'pencil': {
      const page = w - u * 0.42, fold = Math.min(26, h * 0.25);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fold, 2); ctx.lineTo(page, 2); ctx.lineTo(page, h - 2); ctx.lineTo(2, h - 2); ctx.lineTo(2, fold);
      ctx.closePath(); ctx.stroke();
      shape(2, fold, fold, 2, fold, fold);
      const len = Math.min(h * 0.92, 130), wd = len * 0.17;
      ctx.translate(page + u * 0.09, h - 4);
      ctx.rotate(0.35);
      shape(0, 0, wd / 2, -len * 0.2, wd / 2, -len, -wd / 2, -len, -wd / 2, -len * 0.2);
      ctx.strokeStyle = paper;
      line(3, -wd / 2, -len * 0.2, wd / 2, -len * 0.2);
      line(3, -wd / 2, -len * 0.87, wd / 2, -len * 0.87);
      break;
    }
    case 'sleigh': {
      // A box around the text, with a roof of snow for the sleigh to ride on.
      const roof = sleighHeight(h);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(2, roof, w - 4, h - roof - 2, [0, 0, radius, radius]); ctx.stroke();
      // The lower edge of the snow: uneven drips, as [width, depth].
      const drips = [[58, 14], [34, 8], [46, 12], [26, 6], [64, 13], [38, 9]];
      const less = snowDepth(roof);
      let end = 0, count = 0;
      while (end < w - 4) end += drips[count++ % drips.length][0];
      const fit = (w - 4) / end;
      let at = 2;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(at, roof + 5);
      for (let i = 0; i < count; i++) {
        const [wide, deep] = drips[i % drips.length], next = at + wide * fit, low = roof + deep * less * 1.32;
        ctx.bezierCurveTo(at + 3, low, next - 3, low, next, roof + 5);
        at = next;
      }
      ctx.stroke();
      drawSleigh(ctx, w, roof, ink, paper);
      break;
    }
    default: ends(style);
  }
  ctx.restore();

  function ends(kind: FrameStyle) {
    const z = endZone(h);
    if (kind === 'pixels' || kind === 'flowers' || kind === 'vines') {
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(z, 4, w - 2 * z, h - 8, kind === 'vines' ? radius : 0); ctx.stroke();
    } else {
      line(4, z, 3, w - z, 3); line(4, z, h - 3, w - z, h - 3);
    }
    bothEnds(() => {
      switch (kind) {
        case 'stars': star(z * 0.56, cy - u * 0.09, u * 0.26); star(z * 0.17, cy + u * 0.23, u * 0.12); break;
        case 'hearts': heart(z * 0.56, cy - u * 0.07, u * 0.25, -0.2); heart(z * 0.18, cy + u * 0.23, u * 0.12, -0.35); break;
        case 'flowers': flower(z * 0.62, cy - u * 0.26, u * 0.14); flower(z * 0.3, cy + u * 0.02, u * 0.11); flower(z * 0.62, cy + u * 0.29, u * 0.125); break;
        case 'dots': {
          const r = u * 0.075;
          for (const [px, py, solid] of [[0.75, -0.3, 1], [0.42, -0.3, 0], [0.75, 0, 1], [0.75, 0.3, 0], [0.42, 0.3, 1]]) {
            ctx.beginPath(); ctx.arc(z * px, cy + u * py, solid ? r : Math.max(0, r - 2), 0, 7);
            ctx.lineWidth = 4;
            solid ? ctx.fill() : ctx.stroke();
          }
          break;
        }
        case 'pixels': {
          const s = u * 0.095;
          for (const [px, py] of [[0, -2], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [1, 1], [0, 2]])
            ctx.fillRect(z * 0.47 + (px - 0.5) * s, cy + (py - 0.5) * s, s, s);
          break;
        }
        case 'vines': {
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(z, cy);
          ctx.bezierCurveTo(z * 0.7, cy + u * 0.16, z * 0.5, cy - u * 0.18, z * 0.2, cy - u * 0.02);
          ctx.stroke();
          ctx.beginPath(); ctx.arc(z * 0.2, cy + u * 0.05, u * 0.07, -Math.PI / 2, Math.PI * 0.9, true); ctx.stroke();
          leaf(z * 0.78, cy + u * 0.05, u * 0.27, 1.9);
          leaf(z * 0.6, cy, u * 0.27, -1.95);
          leaf(z * 0.38, cy - u * 0.07, u * 0.23, 2.1);
          leaf(z * 0.3, cy - u * 0.06, u * 0.2, -2.2);
          break;
        }
      }
    });
  }
  function star(px: number, py: number, r: number) {
    const pts: number[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.42 : r;
      pts.push(px + q * Math.cos(a), py + q * Math.sin(a));
    }
    shape(...pts);
  }
  function heart(px: number, py: number, r: number, angle: number) {
    ctx.save(); ctx.translate(px, py); ctx.rotate(angle); ctx.scale(r, r);
    ctx.beginPath();
    ctx.moveTo(0, 0.95);
    ctx.bezierCurveTo(-1.5, -0.15, -0.8, -1.15, 0, -0.45);
    ctx.bezierCurveTo(0.8, -1.15, 1.5, -0.15, 0, 0.95);
    ctx.fill(); ctx.restore();
  }
  function flower(px: number, py: number, r: number) {
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 0.4;
      ctx.beginPath(); ctx.arc(px + r * 0.58 * Math.cos(a), py + r * 0.58 * Math.sin(a), r * 0.42, 0, 7); ctx.fill();
    }
    ctx.fillStyle = paper;
    ctx.beginPath(); ctx.arc(px, py, r * 0.27, 0, 7); ctx.fill();
    ctx.fillStyle = ink;
  }
  function leaf(px: number, py: number, len: number, angle: number) {
    ctx.save(); ctx.translate(px, py); ctx.rotate(angle);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, -len * 0.42, len, 0);
    ctx.quadraticCurveTo(len * 0.45, len * 0.42, 0, 0);
    ctx.fill(); ctx.restore();
  }
}
