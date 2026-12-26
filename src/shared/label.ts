// The label document: a roll plus a tree of blocks. A split shares its area
// between two children, so blocks never overlap and always fill the label.

export const FRAMES = [
  ['none', 'No frame'], ['underline', 'Underline'], ['rails', 'Over and under'],
  ['single', 'Single line'], ['thick', 'Thick line'], ['double', 'Double line'],
  ['rounded', 'Rounded'], ['rounded-double', 'Rounded double'], ['curls', 'Curled corners'],
  ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['corners', 'Corner marks'], ['tabs', 'Corner tabs'],
  ['ticket', 'Ticket'], ['hexagon', 'Hexagon'], ['notebook', 'Notebook'], ['pencil', 'Note and pencil'],
  ['vines', 'Vines'], ['pixels', 'Pixels'], ['stars', 'Stars'], ['hearts', 'Hearts'],
  ['dots', 'Dots'], ['flowers', 'Flowers'], ['sleigh', "Santa's sleigh"],
] as const;
export type FrameStyle = (typeof FRAMES)[number][0];

export type TextBlock = {
  id: string; kind: 'text'; text: string;
  font: string; weight: number; size: number | 'fit';
  align: 'left' | 'center' | 'right'; valign: 'top' | 'middle' | 'bottom';
  frame: FrameStyle; frameAround: 'text' | 'block';
  negative: 'off' | 'block' | 'text';
};
export type QrBlock = {
  id: string; kind: 'qr'; data: string;
  // Plain text under the code. Labels saved before this existed have neither.
  caption?: 'off' | 'content' | 'own'; ownCaption?: string;
};
export type ImageBlock = {
  id: string; kind: 'image'; image: string;
  scale: 'fit' | 'fill'; tone: 'threshold' | 'dither'; threshold: number; negative: boolean;
};
export type Block = TextBlock | QrBlock | ImageBlock;
export type Split = { kind: 'split'; dir: 'row' | 'col'; ratio: number; a: Node; b: Node };
export type Node = Block | Split;
export type Side = 'left' | 'right' | 'above' | 'below';

export type Label = {
  roll: string; lengthMm: number; turned: boolean;
  frame: FrameStyle; negative: boolean; root: Node;
};

export const newId = () => Math.random().toString(36).slice(2, 10);

export const textBlock = (text = ''): TextBlock => ({
  id: newId(), kind: 'text', text, font: 'Inter', weight: 700, size: 'fit',
  align: 'center', valign: 'middle', frame: 'none', frameAround: 'text', negative: 'off',
});
export const qrBlock = (): QrBlock => ({ id: newId(), kind: 'qr', data: '' });
export const imageBlock = (image: string): ImageBlock => ({
  id: newId(), kind: 'image', image, scale: 'fit', tone: 'threshold', threshold: 50, negative: false,
});
export const newLabel = (roll = '62x29'): Label => ({
  roll, lengthMm: 40, turned: false, frame: 'none', negative: false, root: textBlock('Label'),
});

export const blocks = (n: Node): Block[] => n.kind === 'split' ? [...blocks(n.a), ...blocks(n.b)] : [n];
export const findBlock = (n: Node, id: string) => blocks(n).find(b => b.id === id);

/** Replaces the block `id` with whatever `change` returns for it. */
export function replaceBlock(n: Node, id: string, change: (b: Block) => Node): Node {
  if (n.kind === 'split') return { ...n, a: replaceBlock(n.a, id, change), b: replaceBlock(n.b, id, change) };
  return n.id === id ? change(n) : n;
}

/** Puts `added` on one side of `target`; `share` is the part of the area it takes. */
export function place(target: Node, side: Side, added: Node, share = 0.5): Split {
  const first = side === 'left' || side === 'above';
  return {
    kind: 'split', dir: side === 'left' || side === 'right' ? 'row' : 'col',
    ratio: first ? share : 1 - share, a: first ? added : target, b: first ? target : added,
  };
}

/** Takes a block out; its neighbour grows into the space. The last block stays. */
export function removeBlock(n: Node, id: string): Node {
  if (n.kind !== 'split') return n;
  if (n.a.kind !== 'split' && n.a.id === id) return n.b;
  if (n.b.kind !== 'split' && n.b.id === id) return n.a;
  return { ...n, a: removeBlock(n.a, id), b: removeBlock(n.b, id) };
}

/** Moves a block to one side of another block. */
export function moveBlock(root: Node, id: string, targetId: string, side: Side): Node {
  const moving = findBlock(root, id);
  if (!moving || id === targetId || !findBlock(root, targetId)) return root;
  return replaceBlock(removeBlock(root, id), targetId, t => place(t, side, moving));
}

/** `path` is a string of a/b steps from the root to a split. The ratio may depend on the one it has. */
export function setRatio(n: Node, path: string, ratio: number | ((now: number) => number)): Node {
  if (n.kind !== 'split') return n;
  if (!path) return { ...n, ratio: Math.min(0.92, Math.max(0.08, typeof ratio === 'number' ? ratio : ratio(n.ratio))) };
  const step = path[0] as 'a' | 'b';
  return { ...n, [step]: setRatio(n[step], path.slice(1), ratio) };
}

// --- saved labels ---------------------------------------------------------------

export const MAX_NAME = 80;
export class NameTaken extends Error {}

/** The saved labels with one added, replaced or, without a label, taken out. */
export function withTemplate(all: Record<string, Label>, name: string, label: Label | null, replace = false): Record<string, Label> {
  if (label && !replace && Object.hasOwn(all, name) && JSON.stringify(all[name]) !== JSON.stringify(label))
    throw new NameTaken(`There is already a saved label “${name}”.`);
  const { [name]: _, ...rest } = all;
  return label ? { ...rest, [name]: label } : rest;
}
