// Brother DK rolls that fit the 62 mm QL printers. Sizes are dots at 300 dpi:
// `printable` is what the head can reach, `total` the physical label, `inset`
// the unused head pins at the right edge.

export type Roll = {
  id: string; name: string; mm: [number, number];
  printable: [number, number]; total: [number, number]; inset: number;
};

const roll = (id: string, name: string, mm: [number, number], printable: [number, number],
  total: [number, number], inset: number): Roll => ({ id, name, mm, printable, total, inset });

export const ROLLS: Roll[] = [
  roll('62x29', '62 × 29 mm (DK-11209)', [62, 29], [696, 271], [732, 341], 12),
  roll('62x100', '62 × 100 mm (DK-11202)', [62, 100], [696, 1109], [732, 1179], 12),
  roll('29x90', '29 × 90 mm (DK-11201)', [29, 90], [306, 991], [342, 1061], 6),
  roll('38x90', '38 × 90 mm (DK-11208)', [38, 90], [413, 991], [449, 1061], 12),
  roll('17x54', '17 × 54 mm (DK-11204)', [17, 54], [165, 566], [201, 636], 0),
  roll('17x87', '17 × 87 mm (DK-11203)', [17, 87], [165, 956], [201, 1026], 0),
  roll('23x23', '23 × 23 mm (DK-11221)', [23, 23], [202, 202], [272, 272], 42),
  roll('62', '62 mm continuous (DK-22205)', [62, 0], [696, 0], [732, 0], 12),
  roll('50', '50 mm continuous (DK-22223)', [50, 0], [554, 0], [590, 0], 12),
  roll('38', '38 mm continuous (DK-22225)', [38, 0], [413, 0], [449, 0], 12),
  roll('29', '29 mm continuous (DK-22210)', [29, 0], [306, 0], [342, 0], 6),
  roll('12', '12 mm continuous (DK-22214)', [12, 0], [106, 0], [142, 0], 29),
];

export const DOTS_PER_MM = 300 / 25.4;
export const FEED = 35; // blank dots fed before and after a continuous label
export const MIN_LINES = 150;
export const MAX_LINES = 11811;

export const getRoll = (id: string) => ROLLS.find(r => r.id === id) ?? ROLLS[0];
export const isContinuous = (r: Roll) => r.mm[1] === 0;

export type Geometry = { width: number; height: number; totalWidth: number; totalHeight: number; rotate: boolean };

/** The editing canvas for a label. It lies landscape unless turned; `rotate`
 *  says it must be turned back so that its width runs along the print head. */
export function geometry(rollId: string, lengthMm: number, turned: boolean): Geometry {
  const r = getRoll(rollId);
  let [w, h] = r.printable, [tw, th] = r.total;
  if (isContinuous(r)) {
    th = Math.round(lengthMm * DOTS_PER_MM);
    h = Math.min(MAX_LINES, Math.max(MIN_LINES, th - 2 * FEED));
    th = h + 2 * FEED;
  }
  const rotate = (w < h) !== turned && w !== h;
  return rotate
    ? { width: h, height: w, totalWidth: th, totalHeight: tw, rotate }
    : { width: w, height: h, totalWidth: tw, totalHeight: th, rotate };
}
