// Runs in a real browser engine: draws labels and reads them back.
import jsqr from 'jsqr';
import { FRAMES, type Label, newLabel, place, qrBlock, textBlock } from '../src/shared/label.ts';
import { ROLLS } from '../src/shared/rolls.ts';
import { drawLabel, prepare, toBits } from '../src/web/draw.ts';

// The package's types and its real shape disagree about `default`.
const jsQR = jsqr as unknown as typeof jsqr.default;
const failures: string[] = [];
let checks = 0;
const check = (ok: boolean, what: string) => { checks++; if (!ok) failures.push(what); };

/** What a scanner sees: the label's dots on a physical label with white edges. */
function scan(c: HTMLCanvasElement) {
  const s = document.createElement('canvas');
  s.width = c.width + 80; s.height = c.height + 80;
  const x = s.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, s.width, s.height); x.drawImage(c, 40, 40);
  const d = x.getImageData(0, 0, s.width, s.height);
  return jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' })?.data;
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

  // A fitted text stays inside its block, on one line, whatever is around it.
  for (const [frame] of FRAMES) for (const frameAround of ['text', 'block'] as const) for (const negative of ['off', 'block', 'text'] as const) {
    const t = { ...textBlock('Spool gj'), frame, frameAround, negative }, label = { ...newLabel(), root: place(t, 'below', textBlock(' ')) };
    const d = drawLabel(label), box = d.boxes.get(t.id)!;
    const px = d.canvas.getContext('2d')!.getImageData(0, box.h, d.canvas.width, d.canvas.height - box.h).data;
    check(!px.some((v, i) => i % 4 === 0 && v < 128), `${frame}/${frameAround}/${negative} leaks into the next block`);
    check((d.textSizes.get(t.id) ?? 0) >= 20 && !d.notes.length, `${frame}/${frameAround}/${negative}: text only ${d.textSizes.get(t.id)}`);
  }

  // Every roll, both ways round, gives the printer exactly the size it expects.
  for (const r of ROLLS) for (const turned of [false, true]) {
    const { width, height, bits } = toBits({ ...newLabel(r.id), turned }, drawLabel({ ...newLabel(r.id), turned }).canvas);
    check(width === r.printable[0] && (!r.printable[1] || height === r.printable[1]), `${r.id} turned ${turned}: ${width}×${height}`);
    check(bits.length === Math.ceil(width / 8) * height && bits.some(Boolean), `${r.id}: empty`);
  }
  return { checks, failures };
}
(window as unknown as { result: unknown }).result = run();
