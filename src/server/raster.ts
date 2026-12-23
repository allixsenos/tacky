// Brother's QL raster language, from their "Raster Command Reference".
import { FEED, getRoll, isContinuous, MAX_LINES, MIN_LINES } from '../shared/rolls.ts';

export type Model = { name: string; productId: number; cutter: boolean; switchMode: boolean; resetBytes: number };
const model = (name: string, productId: number, o: Partial<Model> = {}): Model =>
  ({ name, productId, cutter: true, switchMode: false, resetBytes: 200, ...o });

export const MODELS: Model[] = [
  model('QL-500', 0x2015, { cutter: false }), model('QL-550', 0x2016), model('QL-560', 0x2027),
  model('QL-570', 0x2028), model('QL-700', 0x2042),
  model('QL-600', 0x20c0, { switchMode: true }),
  model('QL-710W', 0x2043, { switchMode: true }), model('QL-720NW', 0x2044, { switchMode: true }),
  model('QL-800', 0x209b, { switchMode: true, resetBytes: 400 }),
  model('QL-810W', 0x209c, { switchMode: true, resetBytes: 400 }),
  model('QL-820NWB', 0x209d, { switchMode: true, resetBytes: 400 }),
];

const HEAD_BYTES = 90; // 720 pins
const ESC = 0x1b;

/** Clears whatever the printer was in the middle of, and starts afresh. */
const rasterMode = (m: Model) => m.switchMode ? [ESC, 0x69, 0x61, 1] : [];
export const reset = (m: Model) => [...rasterMode(m), ...new Array(m.resetBytes).fill(0), ESC, 0x40, ...rasterMode(m)];
export const ASK_STATUS = [ESC, 0x69, 0x53];

export type Bitmap = { width: number; height: number; bits: Uint8Array };

/** One label. `bits`: 1 = black, rows along the head, rows byte-aligned. */
export function encodeLabel(m: Model, rollId: string, { width, height, bits }: Bitmap): Uint8Array {
  const roll = getRoll(rollId), endless = isContinuous(roll);
  if (roll.id !== rollId) throw new Error(`Unknown roll ${rollId}`);
  if (width !== roll.printable[0] || (endless ? height < MIN_LINES || height > MAX_LINES : height !== roll.printable[1]))
    throw new Error(`A ${width} × ${height} image does not fit the ${roll.name} roll.`);
  const stride = Math.ceil(width / 8);
  if (bits.length !== stride * height) throw new Error('The image data is incomplete.');

  const head = [
    ...reset(m),
    // Media: check type, width and length, favour quality, recover from errors.
    ESC, 0x69, 0x7a, 0xce, endless ? 0x0a : 0x0b, roll.mm[0], roll.mm[1],
    height & 255, height >> 8 & 255, height >> 16 & 255, height >> 24 & 255, 0, 0,
    ...(m.cutter ? [ESC, 0x69, 0x4d, 0x40, ESC, 0x69, 0x41, 1, ESC, 0x69, 0x4b, 0x08] : []),
    ESC, 0x69, 0x64, endless ? FEED : 0, 0,
  ];
  const out = new Uint8Array(head.length + height * (HEAD_BYTES + 3) + 1);
  out.set(head);
  let at = head.length;
  for (let y = 0; y < height; y++, at += HEAD_BYTES + 3) {
    out[at] = 0x67; out[at + 2] = HEAD_BYTES;
    // The head reads right to left, starting `inset` pins in.
    for (let x = 0; x < width; x++) {
      if (!(bits[y * stride + (x >> 3)] & 0x80 >> (x & 7))) continue;
      const pin = roll.inset + width - 1 - x;
      out[at + 3 + (pin >> 3)] |= 0x80 >> (pin & 7);
    }
  }
  out[at] = 0x1a;
  return out;
}

const FAULTS = [
  'There is no roll in the printer.', 'The roll is finished.', 'The cutter is jammed.', '', 'The printer is busy.', 'The printer is turning off.', '', '',
  'The loaded roll does not match.', 'The printer ran out of memory.', 'The printer reported a communication error.', 'The printer ran out of memory.',
  'The printer cover is open.', 'Printing was cancelled on the printer.', 'The roll does not feed.', 'The printer reported a system error.',
];

export type Status = { faults: string[]; widthMm: number; lengthMm: number; kind: 'reply' | 'printed' | 'error' | 'phase' | 'other'; ready: boolean };

export function parseStatus(p: Uint8Array): Status | null {
  if (p.length < 32 || p[0] !== 0x80 || p[1] !== 0x20) return null;
  const flags = p[8] | p[9] << 8;
  return {
    faults: FAULTS.filter((text, i) => text && flags >> i & 1),
    widthMm: p[10], lengthMm: p[17],
    kind: ({ 0: 'reply', 1: 'printed', 2: 'error', 6: 'phase' } as const)[p[18] as 0 | 1 | 2 | 6] ?? 'other',
    ready: p[18] === 6 && p[19] === 0,
  };
}
