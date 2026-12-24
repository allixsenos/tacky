// The bundled fonts. All are free to redistribute and cover Croatian letters.
// Heavy weights, because thin strokes fade on a thermal print.
export type Font = { family: string; weight: number };

const parse = (list: string): Font[] => list.split(', ').map(f => {
  const cut = f.lastIndexOf(' ');
  return { family: f.slice(0, cut), weight: Number(f.slice(cut + 1)) };
});

const BUNDLED: Record<string, string> = {
  Sans: 'Inter 700, Nunito 800, Barlow 600, Barlow Condensed 700, Jost 600, Lato 900, Oswald 600, Archivo Black 400, Anton 400, Black Ops One 400, Righteous 400',
  Serif: 'Roboto Slab 700, Zilla Slab 700, Bitter 700, Libre Baskerville 700, Playfair Display 800, Alfa Slab One 400, Abril Fatface 400, Cinzel 700',
  Mono: 'JetBrains Mono 700, Courier Prime 700, Space Mono 700, Special Elite 400, Press Start 2P 400',
  Fun: 'Fredoka 600, Shantell Sans 700, Patrick Hand 400, Kalam 700, Caveat 700, Pacifico 400, Lobster 400, Bangers 400, Bungee 400',
};
const bundled = new Set(Object.values(BUNDLED).flatMap(parse).map(f => f.family));

// Good label fonts that come with macOS, Windows and Linux. Only the ones this
// computer has are offered.
const STOCK: Record<string, string[]> = {
  Sans: [
    'Helvetica Neue 700, Avenir Next 700, Futura 700, Gill Sans 700, Optima 700, DIN Condensed 700, Arial Rounded MT Bold 400',
    'Segoe UI 700, Bahnschrift 700, Franklin Gothic Medium 400, Candara 700, Arial Black 900, Impact 400, Tahoma 700',
    'Ubuntu 700, Cantarell 700, DejaVu Sans 700, Liberation Sans 700, Noto Sans 700',
  ],
  Serif: [
    'Baskerville 700, Didot 700, Rockwell 700, Copperplate 700, Charter 700',
    'Georgia 700, Cambria 700, Constantia 700, Palatino Linotype 700',
    'DejaVu Serif 700, Liberation Serif 700, Noto Serif 700',
  ],
  Mono: [
    'Menlo 700, American Typewriter 700',
    'Consolas 700, Cascadia Mono 700, Courier New 700',
    'Ubuntu Mono 700, DejaVu Sans Mono 700, Liberation Mono 700',
  ],
  Fun: [
    'Chalkboard SE 700, Marker Felt 700, Noteworthy 700, Bradley Hand 700, SignPainter 400, Chalkduster 400, Phosphate 400, Snell Roundhand 700',
    'Comic Sans MS 700, Ink Free 400, Segoe Print 700, Segoe Script 700, Gabriola 400',
    'Z003 500, Purisa 700',
  ],
};

const found = new Map<string, boolean>();
let ruler: CanvasRenderingContext2D | null = null;

/** Whether a font can be used here. An installed font measures differently from
 *  what the browser falls back to, so this needs no permission. */
export function hasFont(family: string): boolean {
  if (bundled.has(family)) return true;
  let has = found.get(family);
  if (has === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d')!;
    const width = (font: string) => { ruler!.font = `72px ${font}`; return ruler!.measureText('mmMWliI@Qg&14').width; };
    has = ['monospace', 'serif'].some(other => width(`"${family}", ${other}`) !== width(other));
    found.set(family, has);
  }
  return has;
}

export const suggestedFonts = (): [string, Font[]][] => Object.entries(BUNDLED).map(([group, list]) =>
  [group, [...parse(list), ...STOCK[group].flatMap(parse).filter(f => hasFont(f.family))]]);

type LocalFont = { family: string; style: string };
const desktop = () => location.protocol === 'app:';
export const canReadLocalFonts = () => desktop() || 'queryLocalFonts' in window;

/** Fonts installed on this computer, one entry per family, bold where it exists. */
export async function localFonts(): Promise<Font[]> {
  const families = new Map<string, number>();
  if (desktop()) {
    const list: Font[] = await fetch('/fonts').then(r => r.json());
    for (const f of list) families.set(f.family, f.weight);
  } else {
    const late = new Promise<never>((_, no) => setTimeout(() => no(new Error('The browser did not hand over its fonts. Try again.')), 20000));
    const ask = (window as unknown as { queryLocalFonts(): Promise<LocalFont[]> }).queryLocalFonts();
    for (const f of await Promise.race([ask, late])) {
      if (/bold/i.test(f.style)) families.set(f.family, 700);
      else if (!families.has(f.family)) families.set(f.family, 400);
    }
  }
  return [...families].filter(([family]) => !family.startsWith('.')).map(([family, weight]) => ({ family, weight }))
    .sort((a, b) => a.family.localeCompare(b.family));
}
