// A one-page PDF the size of the label, holding exactly the dots that print.
import type { Label } from '../shared/label.ts';
import { geometry } from '../shared/rolls.ts';

export async function toPdf(label: Label, canvas: HTMLCanvasElement): Promise<Blob> {
  const { width, height } = canvas, { totalWidth, totalHeight } = geometry(label.roll, label.lengthMm, label.turned);
  const stride = Math.ceil(width / 8), dots = new Uint8Array(stride * height);
  const px = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (px[(y * width + x) * 4] > 127) dots[y * stride + (x >> 3)] |= 0x80 >> (x & 7); // 1 is white
  const packed = new Uint8Array(await new Response(new Blob([dots]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

  const pt = (n: number) => (n * 72 / 300).toFixed(3);
  const draw = `q ${pt(width)} 0 0 ${pt(height)} ${pt((totalWidth - width) / 2)} ${pt((totalHeight - height) / 2)} cm /Label Do Q`;
  const objects: (string | [string, Uint8Array])[] = [
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(totalWidth)} ${pt(totalHeight)}] /Contents 4 0 R /Resources << /XObject << /Label 5 0 R >> >> >>`,
    [`<< /Length ${draw.length} >>`, new TextEncoder().encode(draw)],
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length ${packed.length} >>`, packed],
  ];
  const parts: Uint8Array[] = [], at: number[] = [];
  let size = 0;
  const add = (p: string | Uint8Array) => { const b = typeof p === 'string' ? new TextEncoder().encode(p) : p; parts.push(b); size += b.length; };
  add('%PDF-1.4\n');
  objects.forEach((o, i) => {
    at.push(size);
    add(`${i + 1} 0 obj\n`);
    if (typeof o === 'string') add(o); else { add(`${o[0]}\nstream\n`); add(o[1]); add('\nendstream'); }
    add('\nendobj\n');
  });
  const start = size;
  add(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts as Uint8Array<ArrayBuffer>[], { type: 'application/pdf' });
}
