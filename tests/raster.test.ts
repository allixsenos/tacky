import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { encodeLabel, MODELS, parseStatus } from '../src/shared/raster.ts';
import { getRoll, isContinuous } from '../src/shared/rolls.ts';

// SHA-256 of the dot data an independent encoder (brother_ql) makes from the
// same test pattern. It is the same for every supported model.
const DOTS: Record<string, string> = {
  '12': 'f9ba1815df2c9db1b1db1caad691d8f99805e2adbfd7771feec030671cc36462',
  '29': '56e57838aca3fc6f31c63a8861f71ce7a22278292f4d7617f909fbdfe2d54e03',
  '38': 'd500cfb25a6fad55ff38bbd50f60ad3b66fa52d1d40972af462df1445318db95',
  '50': '3c3fb2c5ed24875327ed231ce00a6ed7b9d6acbcc7631aa29b85d2f133caaeac',
  '62': '23ca10c77f1d9e83b5798b7305937ebb51764d7aebc60376cc57fb45046e21b2',
  '62x29': '828d12c7734c27087413914c56008f2ae976d6f9f518298800bbc441870f264f',
  '62x100': '69821870aca3789acc72bd4d76ca81d49ed97e9177b342397218d37c7afda3c5',
  '29x90': '27b5bcbe989f571c572ac40405ce4a5d33e43449306d9cbeb60ee73267bde1b5',
  '38x90': '39466c22a604b8c03c8bb6e9b5051a6e9f280bb1afb02d64a6da4114ea85cde6',
  '17x54': 'f82a1348f11ce3319149262b75af27ab2fcd3794dd5597ee3529e1a6f8187a3d',
  '17x87': '41386476cf1f720a75f35d2f4a06889eace11ef95b4d3b3711d8e36d2a530547',
  '23x23': '4b892806967f6df6c13e65f6d0666e56ea9ccd8b0d07936bbc33668b852a7d23',
};

const pattern = (w: number, h: number) => {
  const stride = Math.ceil(w / 8), bits = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if ((x * 7 + y * 13) % 11 < 3 || x < 9 || y < 4) bits[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
  return bits;
};
const encode = (model: string, rollId: string) => {
  const roll = getRoll(rollId), [width, h] = roll.printable, height = isContinuous(roll) ? 400 : h;
  return Buffer.from(encodeLabel(MODELS.find(m => m.name === model)!, rollId, { width, height, bits: pattern(width, height) }));
};
const split = (data: Buffer) => { const at = data.indexOf(Buffer.from([0x67, 0, 0x5a])); return [data.subarray(0, at), data.subarray(at)]; };

test('dots match an independent encoder on every roll', () => {
  for (const [roll, sha] of Object.entries(DOTS))
    assert.equal(createHash('sha256').update(split(encode('QL-570', roll))[1]).digest('hex'), sha, roll);
});

test('commands for the QL-570', () => {
  const [head] = split(encode('QL-570', '62x29'));
  assert.equal(head.toString('hex'), '00'.repeat(200) + '1b40' + '1b697ace0b3e1d0f01000000' + '00' + '1b694d40' + '1b694101' + '1b694b08' + '1b69640000');
});

test('refuses an image that does not fit the roll', () => {
  const bits = new Uint8Array(87 * 100);
  assert.throws(() => encodeLabel(MODELS[0], '62x29', { width: 696, height: 100, bits }), /does not fit/);
  assert.throws(() => encodeLabel(MODELS[0], 'nope', { width: 696, height: 271, bits }), /Unknown roll/);
});

test('reads the printer status', () => {
  const p = new Uint8Array(32);
  p.set([0x80, 0x20, 0x42]); p[10] = 62; p[17] = 29;
  assert.deepEqual(parseStatus(p), { faults: [], widthMm: 62, lengthMm: 29, kind: 'reply', ready: false });
  p[9] = 0x10; p[18] = 2;
  assert.deepEqual(parseStatus(p)!.faults, ['The printer cover is open.']);
  assert.equal(parseStatus(new Uint8Array(5)), null);
});
