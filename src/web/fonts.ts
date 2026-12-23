// The bundled fonts. All are free to redistribute and cover Croatian letters.
// Heavy weights, because thin strokes fade on a thermal print.
export type Font = { family: string; weight: number };

export const FONT_GROUPS: [string, Font[]][] = ([
  ['Sans', 'Inter 700, Nunito 800, Barlow 600, Barlow Condensed 700, Jost 600, Lato 900, Oswald 600, Archivo Black 400, Anton 400, Black Ops One 400, Righteous 400'],
  ['Serif', 'Roboto Slab 700, Zilla Slab 700, Bitter 700, Libre Baskerville 700, Playfair Display 800, Alfa Slab One 400, Abril Fatface 400, Cinzel 700'],
  ['Mono', 'JetBrains Mono 700, Courier Prime 700, Space Mono 700, Special Elite 400, Press Start 2P 400'],
  ['Fun', 'Fredoka 600, Shantell Sans 700, Patrick Hand 400, Kalam 700, Caveat 700, Pacifico 400, Lobster 400, Bangers 400, Bungee 400'],
] as const).map(([group, list]) => [group, list.split(', ').map(f => {
  const cut = f.lastIndexOf(' ');
  return { family: f.slice(0, cut), weight: Number(f.slice(cut + 1)) };
})]);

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
