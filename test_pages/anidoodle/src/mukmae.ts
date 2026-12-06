import { Gfx, rng, fractal, type Medium, type P } from "./core";
import type { Film } from "./film";
import { clamp } from "./gallery";
import { fit, strokeDraw, timeline, runProcess, JIAO, NONG, ZHONG, DAN, QING, type Brush, type Proc } from "./sumiEKit";

// 墨梅 · INK PLUM. An old plum branch in bloom, painted in sumi-e (수묵) on xuan paper.
// Written for ysoftman/test_code test_pages as an original piece built on anidoodle's sumi-e kit
// (sumiEKit.ts: runProcess, timeline, brush). Nothing here is copied from a plate.
//
// IDEA: old wood, new flowers. A gnarled trunk in dry, broken ink (飛白) and, out of it, one
// straight whip of this year's growth and a scatter of pale blossoms: the oldest and the newest
// thing in the picture touch.
// MEDIUM: one soft brush, five dilutions of ink (墨分五色), unsized absorbent paper. Blossoms by
// the ring-flower method (圈花法): each petal is one short curved stroke of light ink, the circle
// left open, the paper itself the white of the petal. Stamens and calyx dots in scorched ink.
// ORDER (the plum chapter of the Mustard Seed Garden manual): trunk, then the main branches, then
// the whip, then the small twigs in 丁 and 女 shapes, then the flowers, then the stamens and the
// calyx dots, then the moss dots (點苔) on the old wood, then the seal.
// LIGHT: sumi-e carries light by leaving paper. No cast shadow; depth is dilution.
// SEAL: cinnabar, white-line (白文): invented seal-script marks, deliberately not text.

const SUMI_M: Medium = { nib: 1, taper: 1, pressure: 1, retrace: false, wobble: 0, rough: 0 };
const PAPER = "#f4eee2";
const W = 1080, H = 1080;
const N = 540; // 18 s at 30 fps; the last 30 frames hold the finished painting

// ---------------------------------------------------------------- the paper
const ground = (g: Gfx) => {
  const c = g.cur, e = g.env; c.setTransform(e.scale, 0, 0, e.scale, 0, 0); c.fillStyle = PAPER; c.fillRect(0, 0, e.W, e.H);
  g.group("plain", () => {
    const k = g.cur, r = rng(1201); k.lineCap = "round";
    // long fibres laid in the vat, and a few flecks of bark never beaten out
    for (let i = 0; i < 320; i++) {
      const x = r() * e.W, y = r() * e.H, a = (fractal(1202, x, y, 0.004, 0.004, 2) - 0.5) * 5, L = 16 + r() * 64, bend = (r() - 0.5) * 0.5;
      k.strokeStyle = r() < 0.5 ? "#dbd0bd" : "#fbf8f0"; k.globalAlpha = 0.3 + r() * 0.35; k.lineWidth = 0.4 + r() * 0.6;
      k.beginPath(); k.moveTo(x, y); k.quadraticCurveTo(x + Math.cos(a + bend) * L * 0.5, y + Math.sin(a + bend) * L * 0.5, x + Math.cos(a) * L, y + Math.sin(a) * L); k.stroke();
    }
    for (let i = 0; i < 22; i++) { const x = r() * e.W, y = r() * e.H, a = r() * 6.28, L = 1.5 + r() * 4; k.strokeStyle = "#8f806b"; k.globalAlpha = 0.22 + r() * 0.3; k.lineWidth = 0.6 + r() * 0.5; k.beginPath(); k.moveTo(x, y); k.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); k.stroke(); }
    k.globalAlpha = 1; g.touch(0, 0, e.W, e.H);
  });
};
const finish = (g: Gfx) => { g.paper("paper", 0.1); g.paper("coldpress", 0.04); };

const rad = (d: number) => (d * Math.PI) / 180;
const pol = (c: P, r: number, deg: number): P => [c[0] + Math.cos(rad(deg)) * r, c[1] + Math.sin(rad(deg)) * r];

// ---------------------------------------------------------------- old wood
// The trunk comes in from the lower left, kinks (plum wood never curves smoothly, it turns at
// knots), and climbs. Each segment is one stroke of a side-laid brush that runs dry along its
// length: the bark is the flying white, not a texture laid on afterwards.
const wood = (ctrl: P[], w: number, ink: number, seed: number, o: Partial<Brush> = {}): Brush => ({
  ctrl, w, ink, press: [[0, 0.92], [0.06, 1.05], [0.5, 0.94], [0.92, 0.9], [1, 0.78]], load: 1.05, dry: 0.27, edge: 0.5, split: 0.7, bleed: 0.4, streak: true, slow: [[0.02, 0.45], [0.98, 0.25]], seed, ...o,
});
// segments overlap at the knots, the way a painter re-touches the brush where the wood turns
const TRUNK: Brush[] = [
  wood([[10, 1116], [64, 1016], [124, 924], [204, 828]], 50, NONG, 10, { dry: 0.22 }),
  wood([[186, 852], [222, 792], [268, 744], [330, 700]], 40, NONG, 11),
  wood([[314, 716], [350, 664], [378, 612], [400, 552]], 30, NONG, 12),
];
// the bark: a dry, nearly empty brush dragged along the wood after it is laid, broken streaks
// that follow the grain; then a dark knot at each turn
const bark = (ctrl: P[], w: number, seed: number): Brush => ({ ctrl, w, ink: JIAO, press: [[0, 0.6], [0.2, 1], [0.8, 0.9], [1, 0.4]], load: 0.62, dry: 0.5, edge: 0.6, split: 0.95, bleed: 0.05, streak: true, slow: [], hairs: 16, seed });
const BARK: Brush[] = [
  bark([[30, 1096], [84, 1006], [140, 926]], 16, 15), bark([[96, 1060], [150, 960], [214, 870]], 12, 16),
  bark([[226, 810], [270, 762], [318, 726]], 12, 17), bark([[352, 650], [372, 606], [388, 566]], 10, 18),
];
const knot = (c: P, w: number, deg: number, seed: number): Brush => ({ ctrl: [pol(c, w * 0.32, deg - 30), pol(c, w * 0.36, deg), pol(c, w * 0.3, deg + 34)], w: w * 0.3, ink: JIAO, press: [[0, 0.7], [0.3, 1.05], [0.7, 0.9], [1, 0.5]], load: 1, dry: 0.1, edge: 0, split: 0.3, bleed: 0.7, slow: [[0.05, 0.5], [0.95, 0.4]], hairs: 12, seed });
const KNOTS: Brush[] = [knot([196, 840], 48, 10, 70), knot([322, 708], 38, -10, 71), knot([400, 552], 30, 0, 72)];
const BRANCHES: Brush[] = [
  // main branch reaching up and right, thinning as it goes, its ink thinning with it
  wood([[396, 560], [462, 506], [530, 448], [606, 400]], 20, NONG, 20),
  wood([[596, 408], [662, 372], [718, 326], [786, 290]], 13, ZHONG, 21, { dry: 0.16 }),
  wood([[782, 292], [832, 266], [884, 250], [938, 232]], 7, ZHONG, 22, { press: [[0, 0.9], [0.4, 1], [0.85, 0.6], [1, 0.15]], dry: 0.2, streak: false, edge: 0.1, slow: [[0.02, 0.5]] }),
  // the low branch, out of the trunk's first knot, level then drooping under its flowers
  wood([[210, 816], [300, 798], [382, 810], [456, 800]], 16, ZHONG, 23),
  wood([[448, 801], [522, 790], [586, 772], [652, 776]], 9, ZHONG, 24, { press: [[0, 0.9], [0.4, 1], [0.85, 0.6], [1, 0.2]], dry: 0.14, streak: false, edge: 0.1 }),
];
// the whip: this year's shoot, straight as a rod, laid in one fast stroke of thick ink. The
// brush barely slows, so it barely bleeds; it lifts to a point at the top.
const WHIP: Brush = { ctrl: [[404, 552], [418, 444], [433, 336], [448, 228], [460, 120]], w: 8.5, ink: NONG, press: [[0, 0.8], [0.06, 1], [0.7, 0.78], [0.95, 0.3], [1, 0.05]], load: 1.05, dry: 0.12, edge: 0, split: 0.4, bleed: 0.35, slow: [[0.01, 0.5]], hairs: 12, seed: 30 };
// small twigs in 丁 and 女 shapes, quick, thin, each lifting to a point
const twig = (ctrl: P[], w: number, ink: number, seed: number): Brush => ({ ctrl, w, ink, press: [[0, 0.9], [0.12, 1], [0.6, 0.7], [1, 0.12]], load: 0.95, dry: 0.16, edge: 0.1, split: 0.4, bleed: 0.4, slow: [[0.02, 0.5]], hairs: 9, seed });
const TWIGS: Brush[] = [
  twig([[540, 442], [558, 396], [564, 352]], 6, NONG, 40),
  twig([[662, 370], [692, 400], [734, 420]], 5, ZHONG, 41),
  twig([[722, 324], [740, 278], [742, 236]], 5, ZHONG, 42),
  twig([[438, 300], [478, 282], [522, 276]], 4.5, NONG, 43),
  twig([[426, 392], [398, 354], [382, 320]], 4.5, ZHONG, 44),
  twig([[522, 790], [546, 828], [556, 868]], 5, ZHONG, 45),
  twig([[330, 802], [346, 760], [372, 734]], 4.5, ZHONG, 46),
  twig([[856, 258], [884, 222], [900, 196]], 3.5, ZHONG, 47),
];

// ---------------------------------------------------------------- blossoms
// kind "open": five petals round, seen face on; "side": three petals and a calyx, seen from the
// side, cup up; "bud": a single dab and its calyx. `a` turns the flower, `r` is its radius.
type Bloom = { c: P; r: number; kind: "open" | "side" | "bud"; a: number; ink: number };
const BLOOMS: Bloom[] = [
  // along the whip, smaller toward the tip, buds at the very top
  { c: [462, 132], r: 10, kind: "bud", a: -90, ink: ZHONG },
  { c: [452, 188], r: 17, kind: "side", a: -60, ink: DAN },
  { c: [430, 260], r: 26, kind: "open", a: 10, ink: DAN },
  { c: [520, 270], r: 22, kind: "open", a: 40, ink: DAN },
  { c: [380, 314], r: 16, kind: "side", a: -130, ink: DAN },
  { c: [416, 420], r: 27, kind: "open", a: -20, ink: ZHONG },
  // the main branch: the densest flowering, at its joints
  { c: [566, 344], r: 25, kind: "open", a: 25, ink: DAN },
  { c: [606, 392], r: 29, kind: "open", a: -15, ink: ZHONG },
  { c: [652, 356], r: 18, kind: "side", a: -70, ink: DAN },
  { c: [742, 226], r: 20, kind: "open", a: 5, ink: DAN },
  { c: [736, 420], r: 21, kind: "side", a: 120, ink: DAN },
  { c: [790, 282], r: 26, kind: "open", a: 30, ink: DAN },
  { c: [868, 244], r: 14, kind: "side", a: -40, ink: QING },
  { c: [902, 192], r: 9, kind: "bud", a: -60, ink: DAN },
  { c: [940, 230], r: 9, kind: "bud", a: 10, ink: DAN },
  // the low branch, a few, hanging
  { c: [452, 800], r: 26, kind: "open", a: 15, ink: ZHONG },
  { c: [372, 732], r: 20, kind: "open", a: -35, ink: DAN },
  { c: [560, 872], r: 17, kind: "side", a: 100, ink: DAN },
  { c: [604, 776], r: 20, kind: "open", a: 50, ink: DAN },
  { c: [656, 778], r: 9, kind: "bud", a: 20, ink: DAN },
];
// one petal: a short arc round the petal's outer edge, left open at the heart. The brush touches
// at one side, swells over the round, lifts at the other.
const petal = (center: P, pr: number, facing: number, ink: number, seed: number): Brush => {
  const span = 108, ctrl: P[] = [];
  for (let k = 0; k <= 4; k++) ctrl.push(pol(center, pr, facing - span + (2 * span * k) / 4));
  return { ctrl, w: 3.1, ink: clamp(ink + (rng(seed)() - 0.5) * 0.12), press: [[0, 0.3], [0.3, 1], [0.72, 0.9], [1, 0.2]], load: 1, dry: 0.08, edge: -0.1, split: 0.3, bleed: 0.5, slow: [[0.03, 0.35]], hairs: 7, seed };
};
const bloomStrokes = (b: Bloom, seed: number): Brush[] => {
  const r = rng(seed);
  if (b.kind === "bud") return [{ ctrl: [pol(b.c, b.r * 0.5, b.a + 180), pol(b.c, b.r * 0.5, b.a)], w: b.r * 1.5, ink: b.ink, press: [[0, 0.7], [0.5, 1], [1, 0.6]], load: 1, dry: 0.02, edge: -0.2, split: 0.1, bleed: 0.7, slow: [[0.5, 0.6]], hairs: 10, seed }];
  if (b.kind === "side") {
    // three petals fanned above the calyx: the middle one in front, two behind at the sides
    return [-46, 0, 46].map((d, i) => petal(pol(b.c, b.r * 0.42, b.a + d), b.r * 0.52 * (i === 1 ? 1.05 : 0.92), b.a + d * 1.1, b.ink, seed + i));
  }
  // five petals, never a perfect star: each sits a little off its ideal angle and size
  return [0, 1, 2, 3, 4].map((i) => { const d = b.a + i * 72 + (r() - 0.5) * 14; return petal(pol(b.c, b.r * 0.5, d), b.r * (0.48 + r() * 0.08), d, b.ink, seed + i); });
};
// stamens: fine scorched hairlines from the heart, each ending in a dot (點蕊); the calyx of a
// side flower or bud: two or three scorched dabs at its base
const dot = (p: P, w: number, seed: number): Brush => ({ ctrl: [p, [p[0] + w * 0.25, p[1] + w * 0.18]], w, ink: JIAO, press: [[0, 0.9], [1, 0.8]], load: 1, dry: 0, edge: 0, split: 0, bleed: 0.5, slow: [[0.5, 0.35]], hairs: 7, seed });
const hair = (a: P, b: P, seed: number): Brush => ({ ctrl: [a, [(a[0] + b[0]) / 2 + 0.8, (a[1] + b[1]) / 2 - 0.8], b], w: 1.15, ink: JIAO, press: [[0, 0.5], [0.4, 1], [1, 0.4]], load: 1, dry: 0.02, edge: 0, split: 0, bleed: 0.15, slow: [], hairs: 4, seed });
const heartStrokes = (b: Bloom, seed: number): Brush[] => {
  const r = rng(seed), out: Brush[] = [];
  if (b.kind === "open") {
    const n = 6 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) { const d = b.a + (i / n) * 360 + (r() - 0.5) * 22, L = b.r * (0.42 + r() * 0.2), tip = pol(b.c, L, d); out.push(hair(pol(b.c, 2, d), tip, seed + i * 2)); out.push(dot(tip, 2.6 + r() * 1.2, seed + i * 2 + 1)); }
  } else {
    const base = b.kind === "bud" ? pol(b.c, b.r * 0.75, b.a + 180) : pol(b.c, b.r * 0.15, b.a + 180), n = b.kind === "bud" ? 2 : 3;
    for (let i = 0; i < n; i++) out.push(dot(pol(base, b.r * 0.22, b.a + 180 + (i - (n - 1) / 2) * 55), 4.2 + r() * 1.6, seed + i));
    if (b.kind === "side") for (let i = 0; i < 3; i++) { const d = b.a + (i - 1) * 24, tip = pol(b.c, b.r * (0.55 + r() * 0.15), d); out.push(hair(pol(b.c, b.r * 0.1, d), tip, seed + 10 + i * 2)); out.push(dot(tip, 2.4, seed + 11 + i * 2)); }
  }
  return out;
};

// ---------------------------------------------------------------- moss dots on the old wood
const MOSS: P[] = [[60, 1060], [104, 996], [120, 968], [166, 900], [238, 786], [258, 770], [292, 734], [362, 642], [376, 616], [300, 806], [496, 480], [690, 352]];

// ---------------------------------------------------------------- the seal
const SEAL = { x: 880, y: 884, s: 64 };
const GLYPHS: [number, number][][][] = [
  [[[0.12, 0.14], [0.88, 0.14], [0.88, 0.5], [0.36, 0.5], [0.36, 0.32], [0.64, 0.32]], [[0.12, 0.14], [0.12, 0.86], [0.88, 0.86], [0.88, 0.68], [0.36, 0.68]]],
  [[[0.5, 0.1], [0.5, 0.42]], [[0.14, 0.26], [0.86, 0.26]], [[0.14, 0.42], [0.14, 0.9], [0.4, 0.9], [0.4, 0.6], [0.6, 0.6], [0.6, 0.9], [0.86, 0.9], [0.86, 0.42]]],
];
const seal = (g: Gfx, press: number) => {
  if (press <= 0) return;
  const { x, y, s } = SEAL, r = rng(1900);
  g.group("plain", () => {
    const k = g.cur; g.touch(x - 4, y - 4, x + s + 4, y + s * 2 + 4);
    // a tall two-character seal, its edge worn uneven
    const h = s * 1.7; k.fillStyle = "#b8352b"; k.globalAlpha = 0.92; k.beginPath();
    for (let i = 0; i < 40; i++) { const t = i / 10, side = Math.floor(t), f = t - side, j = (fractal(1901, i, 0, 0.7, 0.7, 2) - 0.5) * 2.2; const [px, py] = side === 0 ? [x + s * f, y + j] : side === 1 ? [x + s + j, y + h * f] : side === 2 ? [x + s * (1 - f), y + h + j] : [x + j, y + h * (1 - f)]; i ? k.lineTo(px, py) : k.moveTo(px, py); }
    k.closePath(); k.fill();
    k.globalCompositeOperation = "destination-out"; k.globalAlpha = 1; k.lineCap = "square"; k.lineJoin = "miter";
    const cw = s - 12, ch = (h - 12) / 2;
    GLYPHS.forEach((gl, gi) => { const ox = x + 6, oy = y + 6 + gi * ch; gl.forEach((line) => { k.lineWidth = cw * 0.1 * (0.9 + r() * 0.25); k.beginPath(); line.forEach(([u, v], i) => { const px = ox + cw * (0.08 + u * 0.84) + (r() - 0.5) * 0.8, py = oy + ch * (0.08 + v * 0.84) + (r() - 0.5) * 0.8; i ? k.lineTo(px, py) : k.moveTo(px, py); }); k.stroke(); }); });
    k.lineWidth = 1.5; k.strokeRect(x + 3, y + 3, s - 6, h - 6);
    for (let i = 0; i < 80; i++) { const px = x + r() * s, py = y + r() * h, lighter = fractal(1902, px, py, 0.06, 0.06, 2); if (lighter < 0.52) continue; k.globalAlpha = (lighter - 0.5) * 1.4; k.beginPath(); k.arc(px, py, 0.5 + r() * 1.3, 0, 6.28); k.fill(); }
    k.globalCompositeOperation = "source-over"; k.globalAlpha = 1;
  }, { blend: "multiply", alpha: clamp(0.35 + 0.65 * press), textures: ["risoSpeck"] });
};

// ---------------------------------------------------------------- the process
// several small strokes as ONE op, laid one after another across its window: a flower's petals,
// a heart's stamens. Keeps the op count (and the one-frame minimum per op) down.
const seq = (bs: Brush[]) => { const ds = bs.map(strokeDraw), n = ds.length; return (g: Gfx, p: number) => { for (let i = 0; i < n; i++) { const q = p >= 1 ? 1 : clamp(p * n - i); if (q <= 0) break; ds[i](g, q); } }; };
const build = (k: number): Proc => {
  const tl = timeline(0, k);
  const dur = (b: Brush, speed: number, min = 3) => { let len = 0; for (let i = 1; i < b.ctrl.length; i++) len += Math.hypot(b.ctrl[i][0] - b.ctrl[i - 1][0], b.ctrl[i][1] - b.ctrl[i - 1][1]); return Math.max(min, len / speed); };
  // 1. old wood: the trunk, slow and heavy, then the dry bark drag and the knots
  TRUNK.forEach((b) => { tl.add(dur(b, 9) + 3, strokeDraw(b)); tl.wait(2); });
  tl.wait(3);
  BARK.forEach((b) => tl.add(dur(b, 16) + 1, strokeDraw(b)));
  tl.wait(6);
  // 2. the branches out of it
  BRANCHES.forEach((b) => { tl.add(dur(b, 13) + 2, strokeDraw(b)); tl.wait(1); });
  KNOTS.forEach((b) => tl.add(3, strokeDraw(b)));
  tl.wait(4);
  // 3. the whip, in one fast stroke
  tl.add(dur(WHIP, 30) + 2, strokeDraw(WHIP));
  tl.wait(6);
  // 4. the small twigs
  TWIGS.forEach((b) => tl.add(dur(b, 18) + 1, strokeDraw(b)));
  tl.wait(8);
  // 5. the flowers, petal by petal, in light ink
  BLOOMS.forEach((b, i) => { const s = bloomStrokes(b, 300 + i * 10); tl.add(2.4 * s.length, seq(s)); tl.wait(1); });
  tl.wait(8);
  // 6. the hearts: stamens and calyx dots in scorched ink, quick
  BLOOMS.forEach((b, i) => { const s = heartStrokes(b, 600 + i * 30); tl.add(0.55 * s.length, seq(s)); });
  tl.wait(8);
  // 7. moss dots on the old wood, pressed and lifted
  MOSS.forEach((p, i) => { const w = 10 + (i % 3) * 3; tl.add(1.6, strokeDraw({ ...dot(p, w, 950 + i), ctrl: [pol(p, w * 0.14, 200), pol(p, w * 0.16, 290), pol(p, w * 0.14, 20)], w: w * 0.8, bleed: 0.8, slow: [[0.5, 0.6]], hairs: 12 })); });
  tl.wait(10);
  // 8. the seal
  tl.add(6, (g, p) => seal(g, p));
  return { id: "mukmae", medium: SUMI_M, ground, ops: tl.ops, finish };
};
// author at a hand's pace, then fit: the whole process must finish 30 frames before the end
const PROC = fit(build, N - 31);
const END = PROC.ops[PROC.ops.length - 1].t1;
if (END > N - 30) throw new Error(`mukmae: process ends at frame ${END}, needs to end by ${N - 30}`);

export const mukmae: Film = {
  meta: { title: "Ink plum · 墨梅 (sumi-e)", W, H, fps: 30, bpm: 120, durationFrames: N, raster: "cpu", kind: "drawing", holds: [[END, N, "the painting rests"]] },
  assets: { images: {} },
  shots: [{ id: "paint", start: 0, end: N, draw: (ctx, f, env) => runProcess(PROC, ctx, Math.min(f, END), env) }],
};
