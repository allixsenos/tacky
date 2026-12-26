// Santa's sleigh on a snowy roof: the art for the "sleigh" frame. The drawings
// stand on y = 0 and are 100 units high.
type Ctx = CanvasRenderingContext2D;

const SLEIGH = 158, DEER = 86;

/** Height of the scene above the roof line, for a frame of height `h`. A low
 *  frame gives it a smaller share, so that the text stays readable. */
export const sleighHeight = (h: number) => Math.min(150, Math.max(h * 0.28, h * 0.5 - 27));
/** How thick the snow is, from 0 to 1. */
export const snowDepth = (roof: number) => Math.min(1, roof / 80);

/** Draws the scene with its feet on `ground`, as wide as fits in `w`. */
export function drawSleigh(ctx: Ctx, w: number, ground: number, ink: string, paper: string) {
  const room = w * 0.94, wide = (n: number) => SLEIGH + n * DEER;
  // More reindeer when there is room, a smaller scene when there is not even room for one.
  let s = ground / 100, n = Math.min(4, Math.floor((room / s - SLEIGH) / DEER));
  if (n < 1) { n = 1; s = room / wide(1); }
  const left = (w - wide(n) * s) / 2;

  const path = (d: string, fill: string | null, line = 0, stroke = ink) => {
    const p = new Path2D(d);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (line) { ctx.lineWidth = line; ctx.strokeStyle = stroke; ctx.stroke(p); }
  };
  const dot = (x: number, y: number, r: number, fill: string, line = 0) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = fill; ctx.fill();
    if (line) { ctx.lineWidth = line; ctx.strokeStyle = ink; ctx.stroke(); }
  };

  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';

  // Stars in the sky that is left over on both sides.
  for (const [from, to] of [[0, left], [w - left, w]]) {
    if (to - from < 45 * s) continue;
    for (const [px, py, r] of [[0.32, 0.62, 11], [0.72, 0.24, 7], [0.75, 0.8, 4.5]]) sparkle(from + (to - from) * px, ground * py, r * s);
  }

  ctx.translate(left, ground);
  ctx.scale(s, s);
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(SLEIGH + i * DEER, 0);
    deer(i === n - 1);
    ctx.restore();
  }
  santa();
  ctx.restore();

  function sparkle(x: number, y: number, r: number) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 - Math.PI / 2, q = i % 2 ? r * 0.32 : r;
      ctx.lineTo(x + q * Math.cos(a), y + q * Math.sin(a));
    }
    ctx.closePath(); ctx.fillStyle = ink; ctx.fill();
  }

  function santa() {
    // The sack, with a present on top.
    path('M22,-74 L38,-80 L44,-64 L28,-58 Z', paper, 3.5);
    path('M30,-77 L36,-61', null, 3);
    path('M30,-77 C22,-88 18,-82 30,-77 C32,-90 40,-86 30,-77', null, 2.5);
    path('M16,-34 C4,-52 14,-68 32,-67 C52,-68 62,-52 54,-34 Z', paper, 4);
    path('M27,-58 C23,-54 21,-49 22,-44 M40,-59 C43,-55 44,-51 44,-46', null, 2.5);
    // Santa: coat, arm with cuff and mitten, then beard, face and hat.
    path('M54,-30 C50,-50 60,-60 82,-60 C98,-60 102,-46 102,-30 Z', ink);
    path('M90,-52 C96,-48 102,-49 109,-53 L113,-45 C104,-37 94,-36 86,-42 Z', ink, 2, paper);
    path('M106,-57 L111,-59 L117,-46 L112,-44 Z', paper, 2.5);
    dot(119, -54, 5.5, ink);
    path('M66,-76 C59,-72 60,-65 63,-63 C59,-58 62,-51 67,-51 C67,-45 74,-42 78,-44 C81,-39 87,-39 90,-44 C95,-42 101,-46 100,-51 C105,-52 107,-59 103,-63 C107,-66 107,-73 101,-76 Z', paper, 3);
    path('M71,-78 L71,-68 C75,-63 92,-63 96,-68 L96,-78', null, 2);
    path('M83.5,-62 C78,-68 71,-64 68,-58 C74,-54 81,-55 83.5,-59 C86,-55 93,-54 99,-58 C96,-64 89,-68 83.5,-62 Z', paper, 2.4);
    dot(77.5, -71.5, 2, ink); dot(89.5, -71.5, 2, ink);
    dot(83.5, -66, 3, ink);
    path('M66,-80 C67,-94 77,-100 87,-97 C96,-95 100,-88 101,-80 Z', ink);
    path('M82,-98 C66,-102 54,-95 52,-82 C58,-89 66,-88 73,-84 Z', ink);
    dot(52, -78, 5.5, paper, 3);
    path('M67,-84 L100,-84 A3.8,3.8 0 0 1 100,-76 L67,-76 A3.8,3.8 0 0 1 67,-84 Z', paper, 2.8);
    // The sleigh and its runner.
    path('M8,-50 C2,-52 3,-60 10,-59 C18,-58 18,-46 22,-40 C34,-32 78,-30 106,-33 C120,-35 126,-40 129,-50 C131,-60 144,-60 144,-50 C144,-44 137,-43 136,-48 C137,-28 128,-14 112,-14 L34,-14 C18,-14 14,-34 8,-50 Z', ink);
    path('M24,-31 C40,-23 90,-22 118,-28', null, 2.8, paper);
    for (const x of [42, 58, 74, 90, 106]) dot(x, -19.2, 1.7, paper);
    path('M44,-14 L40,-3 M100,-14 L104,-3', null, 4);
    path('M10,-9 C12,-4 16,-2.5 22,-2.5 L130,-2.5 C146,-2.5 152,-14 146,-22 C142,-27 135,-23 138,-18', null, 4.5);
    // The reins, up to the first harness.
    path(`M121,-52 C134,-36 154,-36 ${SLEIGH + 22},-45`, null, 2.5);
  }

  function deer(leads: boolean) {
    // Legs in a gallop, tail, body with neck and head, ear, antlers.
    path('M17,-36 C10,-28 14,-22 6,-16 L1,-9 M22,-34 C20,-26 24,-20 18,-12 L14,-3', null, 5);
    path('M46,-34 C54,-30 60,-32 64,-26 L61,-17 M43,-32 C48,-24 56,-24 57,-16 L52,-8', null, 4.6);
    path('M13,-46 C8,-52 4,-52 3,-48 C5,-43 9,-41 13,-41 Z', ink);
    path('M11,-42 C12,-51 24,-51 34,-49 C44,-48 48,-54 52,-66 C54,-74 62,-76 68,-71 L79,-64 C82,-61 80,-57 76,-57 L66,-58 C62,-52 60,-44 55,-36 C50,-28 38,-31 30,-31 C22,-28 10,-28 11,-42 Z', ink);
    path('M55,-71 C48,-76 45,-75 43,-71 C47,-67 51,-66 55,-67 Z', ink);
    path('M59,-72 C58,-82 50,-84 47,-94 M55,-82 C50,-82 46,-82 42,-86 M62,-73 C64,-82 60,-88 64,-97 M62,-84 C67,-86 70,-88 71,-93', null, 3);
    dot(65, -67, 1.7, paper);
    // Collar with a bell, and a strap around the body.
    path('M47,-55 C51,-50 56,-49 61,-50', null, 2.8, paper);
    path('M26,-51 C24,-43 24,-36 27,-29', null, 2.8, paper);
    if (leads) {
      dot(81, -62, 4.5, ink);
    } else path(`M55,-44 C66,-37 78,-38 ${DEER + 22},-45`, null, 2.5);
  }
}
