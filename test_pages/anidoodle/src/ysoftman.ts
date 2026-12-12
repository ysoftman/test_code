import { type Ctx, type Env, fractal, type Gfx, heart, type Medium, oval, type P, rng, sample, turn } from "./core";
import type { Film } from "./film";
import { clamp, lerp, mix } from "./gallery";
import { fit, type Proc, runProcess, timeline } from "./sumiEKit";

// YSOFTMAN DOODLE. A playful hand-lettered Google-Doodle-style sketchbook piece for ysoftman/test_code.
// Built on anidoodle's deterministic Gfx core and sumiEKit's runProcess cache.
//
// MEDIUM: blue-grey construction pencil, soft graphite sketch, layered pan watercolour washes,
//   and crisp dark ink outlines with pencil-hatch drop shadows on warm cold-press sketchbook paper.
// ORDER:
//   1. construction: faint notebook baseline, x-height, cap-height, and loose guide ovals;
//   2. pencil: light graphite underdrawing of "ysoftman", the "sentimental programmer" subtitle,
//      and the surrounding maker doodles;
//   3. washes: soft pastel backdrop clouds, vibrant watercolour fills for each letter (y-s-o-f-t-m-a-n)
//      spreading from brush touch, then washes for the terminal buddy, bulb, mug, plane, pencil, and tags;
//   4. ink & shading: pencil-hatch drop shadows, seamless outer ink contours around each letter,
//      glossy white highlights, the subtitle written letter by letter in ink (its i dotted with a
//      heart), cute doodle faces, dashed flight loop, wavy underline, and sparkles.

const DOODLE_M: Medium = { nib: 1.15, taper: 0.7, pressure: 0.65, retrace: true, wobble: 0.85, rough: 0.7 };
const PAPER = "#fbf6ea";
const INK = "#292327";
const PENCIL_COL = "#6d6467";
const GUIDE_COL = "#8b92ab";
const W = 1080, H = 1080;
const N = 540; // 18 s at 30 fps; last 30 frames hold the completed doodle

// ---------------------------------------------------------------- paper ground & finish
const ground = (g: Gfx) => {
  const c = g.cur, e = g.env;
  c.setTransform(e.scale, 0, 0, e.scale, 0, 0);
  c.fillStyle = PAPER;
  c.fillRect(0, 0, e.W, e.H);
  g.group("plain", () => {
    const k = g.cur, r = rng(4201);
    // subtle sketchbook dot grid
    k.fillStyle = "#d8cebc";
    for (let y = 72; y <= e.H - 72; y += 54) {
      for (let x = 72; x <= e.W - 72; x += 54) {
        k.globalAlpha = 0.34;
        k.beginPath();
        k.arc(x, y, 1.35, 0, Math.PI * 2);
        k.fill();
      }
    }
    // subtle paper fibres
    k.lineCap = "round";
    for (let i = 0; i < 180; i++) {
      const x = r() * e.W, y = r() * e.H;
      const a = (fractal(4202, x, y, 0.005, 0.005, 2) - 0.5) * 6;
      const L = 12 + r() * 38;
      k.strokeStyle = r() < 0.5 ? "#e2d7c5" : "#ffffff";
      k.globalAlpha = 0.25 + r() * 0.28;
      k.lineWidth = 0.5 + r() * 0.5;
      k.beginPath();
      k.moveTo(x, y);
      k.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
      k.stroke();
    }
    k.globalAlpha = 1;
    g.touch(0, 0, e.W, e.H);
  });
};

const finish = (g: Gfx) => {
  g.paper("paper", 0.11);
  g.paper("coldpress", 0.14);
  g.vignette("rgba(85, 65, 45, 0.08)");
};

// ---------------------------------------------------------------- geometry helpers
const rad = (d: number) => (d * Math.PI) / 180;
const pol = (c: P, r: number, deg: number): P => [c[0] + Math.cos(rad(deg)) * r, c[1] + Math.sin(rad(deg)) * r];

const slicePath = (pts: P[], p: number): P[] => {
  if (p <= 0) return [];
  if (p >= 1) return pts;
  const lens = [0];
  for (let i = 1; i < pts.length; i++) {
    lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const target = lens[lens.length - 1] * p;
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (lens[i] <= target) {
      out.push(pts[i]);
    } else {
      const span = lens[i] - lens[i - 1] || 1;
      const f = clamp((target - lens[i - 1]) / span);
      out.push([lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)]);
      break;
    }
  }
  return out.length >= 2 ? out : pts.slice(0, 2);
};

const traceStroke = (c: Ctx, pts: P[], w: number, color: string, alpha = 1) => {
  if (pts.length < 2) return;
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = color;
  c.lineWidth = w;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.stroke();
  c.restore();
};

const boundsOf = (strokes: P[][], pad = 32): [number, number, number, number] => {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const s of strokes) {
    for (const [x, y] of s) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
};

const seqStrokes = (strokes: P[][], p: number): P[][] => {
  const n = strokes.length;
  const out: P[][] = [];
  for (let i = 0; i < n; i++) {
    const q = p >= 1 ? 1 : clamp(p * n - i);
    if (q <= 0) break;
    out.push(slicePath(strokes[i], q));
  }
  return out;
};

const spreadClip = (g: Gfx, at: P, reach: number, p: number, seed: number, fn: () => void) => {
  if (p >= 1) return fn();
  const c = g.cur, r = rng(seed), R = reach * p ** 0.82 + 4;
  c.save();
  c.beginPath();
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2;
    const rr = R * (0.82 + 0.34 * r());
    const px = at[0] + Math.cos(a) * rr, py = at[1] + Math.sin(a) * rr;
    k ? c.lineTo(px, py) : c.moveTo(px, py);
  }
  c.closePath();
  c.clip();
  fn();
  c.restore();
};

// ---------------------------------------------------------------- ysoftman letters
type LetterDef = {
  ch: string;
  strokes: P[][];
  col: string;
  shade: string;
  hi: string;
  seed: number;
  cx: number;
  cy: number;
  deg: number;
  dy: number;
  shine?: P[];
};

const SW = 29; // inner stroke width
const BORDER = 5.2; // ink outline thickness outside the colour body

const xform = (pts: P[], cx: number, cy: number, deg: number, dx: number, dy: number): P[] =>
  turn(pts, cx, cy, deg).map(([x, y]) => [x + dx, y + dy] as P);

const makeLetter = (
  ch: string,
  rawStrokes: P[][],
  closedFlags: boolean[],
  col: string,
  shade: string,
  seed: number,
  deg: number,
  dy: number,
  rawShine?: P[],
): LetterDef => {
  const [x0, y0, x1, y1] = boundsOf(rawStrokes, 0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const dx = -21; // center across 1080px canvas
  const strokes = rawStrokes.map((s, idx) =>
    sample(xform(s, cx, cy, deg, dx, dy), closedFlags[idx] ?? false, 10),
  );
  const shine = rawShine ? sample(xform(rawShine, cx, cy, deg, dx, dy), false, 8) : undefined;
  return { ch, strokes, col, shade, hi: mix(col, "#fffaf0", 0.45), seed, cx: cx + dx, cy: cy + dy, deg, dy, shine };
};

const LETTERS: LetterDef[] = [
  makeLetter(
    "y",
    [
      [[112, 492], [122, 548], [148, 592], [176, 560], [186, 492]],
      [[186, 494], [182, 568], [174, 646], [148, 682], [112, 672]],
    ],
    [false, false],
    "#e65c53", "#b4362f", 101, -3.5, 4,
    [[118, 502], [126, 536]],
  ),
  makeLetter(
    "s",
    [
      [[294, 500], [268, 484], [240, 496], [240, 524], [270, 548], [296, 574], [288, 602], [254, 608], [230, 592]],
    ],
    [false],
    "#f2ae35", "#c47d14", 102, 2.5, -5,
    [[268, 488], [246, 496]],
  ),
  makeLetter(
    "o",
    [
      oval(384, 548, 37, 56, 12, -1.7),
    ],
    [true],
    "#4c84d6", "#2c589c", 103, -2.5, 5,
    [[356, 514], [368, 498], [386, 496]],
  ),
  makeLetter(
    "f",
    [
      [[528, 434], [502, 422], [488, 452], [488, 528], [488, 606]],
      [[464, 498], [492, 494], [526, 496]],
    ],
    [false, false],
    "#47a472", "#29744c", 104, 2, -4,
    [[498, 432], [490, 454]],
  ),
  makeLetter(
    "t",
    [
      [[600, 438], [600, 524], [602, 590], [620, 608], [638, 600]],
      [[574, 496], [604, 492], [636, 495]],
    ],
    [false, false],
    "#e65c53", "#b4362f", 105, -2, 3,
    [[600, 450], [600, 482]],
  ),
  makeLetter(
    "m",
    [
      [[686, 494], [686, 550], [686, 606]],
      [[686, 524], [706, 490], [730, 494], [738, 540], [738, 606]],
      [[738, 524], [758, 490], [782, 494], [790, 540], [790, 606]],
    ],
    [false, false, false],
    "#4c84d6", "#2c589c", 106, 1.5, -4,
    [[706, 496], [724, 496]],
  ),
  makeLetter(
    "a",
    [
      [[895, 520], [866, 490], [838, 508], [834, 554], [848, 598], [876, 606], [896, 578]],
      [[896, 498], [896, 550], [898, 594], [912, 608]],
    ],
    [false, false],
    "#f2ae35", "#c47d14", 107, -2.5, 4,
    [[848, 508], [868, 494]],
  ),
  makeLetter(
    "n",
    [
      [[958, 494], [958, 550], [958, 606]],
      [[958, 524], [978, 490], [1004, 494], [1012, 540], [1012, 606]],
    ],
    [false, false],
    "#8b68c9", "#5d3d96", 108, 2.5, -3,
    [[978, 496], [998, 498]],
  ),
];

// Draw letter watercolour body (step 3)
const drawLetterWash = (g: Gfx, L: LetterDef, p: number) => {
  if (p <= 0) return;
  const box = boundsOf(L.strokes, 34);
  const at: P = [L.cx - 24, L.cy - 28];
  const reach = Math.hypot(box[2] - box[0], box[3] - box[1]) * 0.85;
  g.group("paint", () => {
    g.touch(...box);
    const c = g.cur;
    spreadClip(g, at, reach, p, L.seed * 13, () => {
      // base silhouette
      for (const s of L.strokes) traceStroke(c, s, SW, L.col, 0.94);
      // watercolour shading & highlight gradient inside the silhouette via source-atop
      c.save();
      c.globalCompositeOperation = "source-atop";
      // top-left light wash
      c.translate(-5, -6);
      for (const s of L.strokes) traceStroke(c, s, SW * 0.72, L.hi, 0.55);
      c.translate(10, 12);
      // bottom-right rich pigment pooling
      for (const s of L.strokes) traceStroke(c, s, SW * 0.6, L.shade, 0.28);
      c.restore();
      // pigment blotches inside silhouette
      c.save();
      c.globalCompositeOperation = "source-atop";
      const r = rng(L.seed * 29);
      for (let i = 0; i < 6; i++) {
        const bx = lerp(box[0] + 20, box[2] - 20, r());
        const by = lerp(box[1] + 20, box[3] - 20, r());
        c.globalAlpha = 0.12 + r() * 0.14;
        c.fillStyle = i % 2 === 0 ? L.shade : L.hi;
        c.beginPath();
        c.arc(bx, by, 14 + r() * 20, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    });
  }, { alpha: 0.96 });
};

// Draw letter drop-shadow hatch + seamless outer ink outline + glossy highlight (step 4)
const drawLetterShadow = (g: Gfx, L: LetterDef, p: number) => {
  if (p <= 0) return;
  const box = boundsOf(L.strokes, 34);
  g.group("ink", () => {
    g.touch(...box);
    const c = g.cur;
    const part = seqStrokes(L.strokes, p);
    c.save();
    c.translate(7, 9);
    for (const s of part) traceStroke(c, s, SW + BORDER * 1.4, "#8c8279", 0.28);
    c.restore();
  });
};

const drawLetterOutline = (g: Gfx, L: LetterDef, p: number) => {
  if (p <= 0) return;
  const box = boundsOf(L.strokes, 34);
  // Seamless outer contour via destination-out inside a dedicated plain group
  g.group("plain", () => {
    g.touch(...box);
    const c = g.cur;
    const part = seqStrokes(L.strokes, p);
    for (const s of part) traceStroke(c, s, SW + BORDER * 2, INK, 1);
    c.save();
    c.globalCompositeOperation = "destination-out";
    for (const s of part) traceStroke(c, s, SW, "#000000", 1);
    c.restore();
  }, { textures: ["pencilTooth"] });
  // Glossy white doodle gleam once outline is nearly complete
  const shine = L.shine;
  if (shine && p > 0.65) {
    const sp = clamp((p - 0.65) / 0.35);
    g.group("plain", () => {
      g.touch(...box);
      const s = slicePath(shine, sp);
      traceStroke(g.cur, s, 4.2, "#fffdf8", 0.82);
    });
  }
};

// ---------------------------------------------------------------- "sentimental programmer" subtitle
// Monoline lowercase print, authored in em units: baseline y = 0, x-height y = -1 (y down),
// ascenders to -1.6, descenders to +0.66. Each glyph is the pen's centreline in writing order.
type Glyph = { w: number; s: P[][]; closed?: boolean[] };
const BOWL: P[] = [[0.56, -0.8], [0.4, -1.0], [0.16, -0.92], [0.04, -0.5], [0.12, -0.1], [0.32, 0.0], [0.5, -0.18], [0.56, -0.5]];
const ARCH = (x: number): P[] => [[x, -0.6], [x + 0.14, -0.92], [x + 0.32, -1.0], [x + 0.48, -0.88], [x + 0.52, -0.52], [x + 0.52, 0]];
const STEM: P[] = [[0.06, -1.0], [0.06, 0]];
const GLYPHS: Record<string, Glyph> = {
  s: { w: 0.56, s: [[[0.52, -0.86], [0.36, -1.0], [0.12, -0.94], [0.08, -0.72], [0.3, -0.54], [0.5, -0.36], [0.5, -0.1], [0.3, 0.02], [0.04, -0.08]]] },
  e: { w: 0.6, s: [[[0.06, -0.5], [0.56, -0.52], [0.52, -0.84], [0.3, -1.0], [0.08, -0.84], [0.02, -0.5], [0.1, -0.14], [0.32, 0.0], [0.56, -0.12]]] },
  n: { w: 0.62, s: [STEM, ARCH(0.06)] },
  m: { w: 1.12, s: [STEM, ARCH(0.06), ARCH(0.58)] },
  t: { w: 0.5, s: [[[0.2, -1.5], [0.2, -0.3], [0.26, -0.04], [0.42, 0.0], [0.52, -0.08]], [[0.0, -0.98], [0.44, -1.0]]] },
  i: { w: 0.2, s: [[[0.1, -1.0], [0.1, 0]]] },
  a: { w: 0.7, s: [BOWL, [[0.58, -1.0], [0.58, -0.2], [0.62, -0.02], [0.7, 0.0]]] },
  l: { w: 0.3, s: [[[0.12, -1.6], [0.12, -0.2], [0.18, -0.02], [0.3, 0.0]]] },
  p: { w: 0.66, s: [[[0.06, -1.0], [0.06, 0.62]], [[0.06, -0.66], [0.22, -0.94], [0.42, -1.0], [0.6, -0.82], [0.64, -0.42], [0.52, -0.08], [0.3, 0.0], [0.06, -0.2]]] },
  r: { w: 0.5, s: [STEM, [[0.06, -0.6], [0.2, -0.92], [0.38, -1.0], [0.52, -0.9]]] },
  o: { w: 0.62, s: [[[0.31, -1.0], [0.54, -0.86], [0.62, -0.5], [0.54, -0.14], [0.31, 0.0], [0.08, -0.14], [0.0, -0.5], [0.08, -0.86]]], closed: [true] },
  g: { w: 0.64, s: [BOWL, [[0.58, -1.0], [0.58, 0.38], [0.48, 0.6], [0.26, 0.66], [0.06, 0.52]]] },
  " ": { w: 0.34, s: [] },
};

const SUB_TEXT = "sentimental programmer";
const SUB_EM = 34; // x-height in px
const SUB_GAP = 0.17; // letter spacing in em
const SUB_SLANT = 0.1; // a light forward lean, as a hand writes
const SUB_BASE = 722; // baseline y
const SUB_W = [...SUB_TEXT].reduce((a, ch) => a + GLYPHS[ch].w, 0) + SUB_GAP * (SUB_TEXT.length - 1);
const SUB_X0 = 540 - (SUB_W * SUB_EM) / 2;

type SubGlyph = { strokes: P[][]; dot?: P; box: [number, number, number, number] };
const SUB: SubGlyph[] = (() => {
  const r = rng(5101), out: SubGlyph[] = [];
  let x = 0;
  for (const ch of SUB_TEXT) {
    const gl = GLYPHS[ch];
    if (ch !== " ") {
      // every letter a hair off the line and a degree or two off upright
      const dy = (r() - 0.5) * 0.08, deg = (r() - 0.5) * 5, k = 1 + (r() - 0.5) * 0.06;
      const cx = x + gl.w / 2;
      const T = ([px, py]: P): P => {
        const [tx, ty] = turn([[(px - gl.w / 2) * k, py * k + dy]], 0, -0.5, deg)[0];
        return [SUB_X0 + (cx + tx - ty * SUB_SLANT) * SUB_EM, SUB_BASE + ty * SUB_EM];
      };
      const strokes = gl.s.map((s, i) => sample(s.map(T), gl.closed?.[i] ?? false, 8));
      const dot = ch === "i" ? T([0.1, -1.56]) : undefined;
      out.push({ strokes, dot, box: boundsOf(dot ? [...strokes, [dot]] : strokes, 16) });
    }
    x += gl.w + SUB_GAP;
  }
  return out;
})();
// the subtitle's own ink, a touch lighter than the wordmark contours
const SUB_INK = "#3a3236";
const HEART_COL = "#e65c53";

// pencil underdrawing of one subtitle letter
const drawSubPencil = (g: Gfx, s: SubGlyph, i: number, p: number) =>
  g.group("ink", () => {
    g.touch(...s.box);
    const part = seqStrokes(s.strokes, p);
    for (let j = 0; j < part.length; j++) {
      g.pen(part[j], { w: 1.6, color: PENCIL_COL, opacity: 0.4, seed: 5200 + i * 11 + j, wobble: 0.9, retrace: false });
    }
  });

// ink writing of one subtitle letter; the i is dotted with a small watercolour heart
const drawSubInk = (g: Gfx, s: SubGlyph, i: number, p: number) => {
  const pen = s.dot ? Math.min(1, p / 0.6) : p;
  g.group("ink", () => {
    g.touch(...s.box);
    const part = seqStrokes(s.strokes, pen);
    for (let j = 0; j < part.length; j++) {
      g.pen(part[j], { w: 4.2, color: SUB_INK, seed: 5300 + i * 11 + j, wobble: 0.5, taper: 0.45, retrace: false });
    }
  });
  const dot = s.dot;
  if (dot && p > 0.6) {
    const q = clamp((p - 0.6) / 0.4);
    const hp = heart(dot[0], dot[1] + 2, 11);
    g.group("paint", () => {
      g.touch(dot[0] - 18, dot[1] - 18, dot[0] + 18, dot[1] + 20);
      spreadClip(g, [dot[0] - 3, dot[1] - 3], 24, q, 5401, () => {
        g.wash(hp, HEART_COL, { alpha: 0.92, seed: 5402, shrink: 0.97 });
      });
    });
    if (q > 0.5) {
      g.group("ink", () => {
        g.touch(dot[0] - 18, dot[1] - 18, dot[0] + 18, dot[1] + 20);
        g.pen(sample(hp, true, 4), { closed: true, w: 2.4, color: SUB_INK, seed: 5403, wobble: 0.4, retrace: false, progress: clamp((q - 0.5) * 2) });
      });
    }
  }
};

// ---------------------------------------------------------------- doodle props around ysoftman
// 1. Cute Retro Terminal Buddy (top-left: cx=295, cy=255, tilted -7 deg)
const TERM_C: P = [295, 255];
const tPt = (x: number, y: number): P => turn([[TERM_C[0] + x, TERM_C[1] + y]], TERM_C[0], TERM_C[1], -7)[0];
const tPts = (pts: P[]): P[] => pts.map(([x, y]) => tPt(x, y));

const TERM_BODY = sample(tPts([[-84, -64], [84, -64], [92, 46], [-92, 46]]), true, 8);
const TERM_SCREEN = sample(tPts([[-66, -46], [66, -46], [70, 28], [-70, 28]]), true, 6);
const TERM_BASE = sample(tPts([[-96, 50], [96, 50], [108, 78], [-108, 78]]), true, 6);
const TERM_ARM_L = sample(tPts([[-91, 14], [-124, -6], [-134, -34]]), false, 8);
const TERM_ARM_R = sample(tPts([[91, 14], [124, -12], [134, -40]]), false, 8);
const TERM_HAND_L = sample(tPts([[-144, -46], [-134, -34], [-122, -46]]), false, 4);
const TERM_HAND_R = sample(tPts([[124, -50], [134, -40], [146, -50]]), false, 4);

// 2. Lightbulb Idea Spark (top-center: cx=555, cy=235)
const BULB_C: P = [555, 232];
const bPt = (x: number, y: number): P => turn([[BULB_C[0] + x, BULB_C[1] + y]], BULB_C[0], BULB_C[1], 6)[0];
const bPts = (pts: P[]): P[] => pts.map(([x, y]) => bPt(x, y));
const BULB_GLASS = sample(
  bPts([
    [0, -64], [40, -56], [56, -22], [46, 12], [24, 34], [22, 54],
    [-22, 54], [-24, 34], [-46, 12], [-56, -22], [-40, -56],
  ]),
  true,
  6,
);
const BULB_BASE = sample(bPts([[-22, 56], [22, 56], [19, 82], [-19, 82]]), true, 5);

// 3. Steaming Coffee Mug (top-right: cx=800, cy=268, tilted +5 deg)
const MUG_C: P = [800, 268];
const mPt = (x: number, y: number): P => turn([[MUG_C[0] + x, MUG_C[1] + y]], MUG_C[0], MUG_C[1], 5)[0];
const mPts = (pts: P[]): P[] => pts.map(([x, y]) => mPt(x, y));
const MUG_BODY = sample(
  mPts([[-54, -44], [54, -44], [50, 46], [32, 60], [-32, 60], [-50, 46]]),
  true,
  6,
);
const MUG_HANDLE = sample(mPts([[52, -24], [84, -24], [88, 12], [78, 36], [50, 34]]), false, 8);
const MUG_STEAM_1 = sample(mPts([[-18, -62], [-30, -86], [-10, -108], [-22, -132]]), false, 8);
const MUG_STEAM_2 = sample(mPts([[18, -64], [8, -88], [26, -112], [14, -138]]), false, 8);

// 4. Folded Paper Airplane + Loop Trail (bottom-left)
const PLANE_WING_TOP = sample([[192, 790], [298, 766], [234, 830]], true, 4);
const PLANE_WING_BOT = sample([[234, 830], [298, 766], [260, 862]], true, 4);
const PLANE_FOLD = sample([[220, 822], [298, 766], [234, 850]], true, 4);
const PLANE_TRAIL = sample(
  [[72, 932], [124, 916], [168, 886], [150, 852], [116, 872], [134, 912], [186, 896], [216, 846]],
  false,
  10,
);

// 5. Sharp Wooden Doodle Pencil (bottom-right)
const PEN_C: P = [860, 835];
const pPt = (x: number, y: number): P => turn([[PEN_C[0] + x, PEN_C[1] + y]], PEN_C[0], PEN_C[1], -28)[0];
const pPts = (pts: P[]): P[] => pts.map(([x, y]) => pPt(x, y));
const PENCIL_BODY = sample(pPts([[-60, -14], [56, -14], [56, 14], [-60, 14]]), true, 4);
const PENCIL_BAND = sample(pPts([[-74, -14], [-60, -14], [-60, 14], [-74, 14]]), true, 4);
const PENCIL_ERASER = sample(pPts([[-96, -13], [-74, -13], [-74, 13], [-96, 13]]), true, 4);
const PENCIL_TIP = sample(pPts([[56, -14], [90, 0], [56, 14]]), true, 4);
const PENCIL_SQUIGGLE = sample([[780, 910], [820, 926], [858, 902], [896, 924], [936, 902]], false, 8);

// 6. Wavy underline beneath the subtitle, then code brackets { } and </> below it
const UNDERLINE = sample([[330, 766], [430, 756], [540, 768], [650, 756], [750, 766]], false, 10);
const BRACE_DY = 22; // braces sit a little lower to leave the subtitle room
const BRACE_L = sample([[410, 788], [392, 794], [392, 818], [378, 830], [392, 842], [392, 866], [410, 872]].map(([x, y]) => [x, y + BRACE_DY] as P), false, 6);
const BRACE_R = sample([[670, 788], [688, 794], [688, 818], [702, 830], [688, 842], [688, 866], [670, 872]].map(([x, y]) => [x, y + BRACE_DY] as P), false, 6);

// 7. Decorative Doodle Stars / Sparkles
const STAR_SPOTS: [number, number, number, string, number][] = [
  [124, 336, 18, "#f2ae35", 301],
  [448, 174, 14, "#e65c53", 302],
  [688, 162, 16, "#4c84d6", 303],
  [948, 378, 17, "#47a472", 304],
  [96, 754, 15, "#8b68c9", 305],
  [742, 796, 14, "#e65c53", 306],
  [340, 898, 16, "#47a472", 307],
  [946, 716, 14, "#f2ae35", 308],
];

const sparklePts = (cx: number, cy: number, r: number): P[] => [
  [cx, cy - r], [cx + r * 0.28, cy - r * 0.28], [cx + r, cy], [cx + r * 0.28, cy + r * 0.28],
  [cx, cy + r], [cx - r * 0.28, cy + r * 0.28], [cx - r, cy], [cx - r * 0.28, cy - r * 0.28],
];

// ---------------------------------------------------------------- process timeline
const build = (k: number): Proc => {
  const tl = timeline(0, k);
  const penOp = (pts: P[], o: Parameters<Gfx["pen"]>[1]) =>
    (g: Gfx, p: number) => g.group("ink", () => g.pen(pts, { ...o, progress: p }));

  // 1. Construction guidelines (light blue-grey pencil)
  tl.add(8, penOp([[76, 488], [540, 485], [1004, 488]], { w: 1.5, color: GUIDE_COL, opacity: 0.42, seed: 1, wobble: 0.7, retrace: false }));
  tl.add(8, penOp([[76, 608], [540, 605], [1004, 608]], { w: 1.5, color: GUIDE_COL, opacity: 0.42, seed: 2, wobble: 0.7, retrace: false }));
  tl.add(6, penOp([[440, 424], [550, 422], [650, 424]], { w: 1.3, color: GUIDE_COL, opacity: 0.36, seed: 3, wobble: 0.7, retrace: false }));
  tl.add(6, penOp(oval(TERM_C[0], TERM_C[1], 102, 74, 12), { closed: true, w: 1.3, color: GUIDE_COL, opacity: 0.26, seed: 4, retrace: false }));
  tl.add(5, penOp(oval(BULB_C[0] - 2, BULB_C[1] - 12, 52, 54, 12), { closed: true, w: 1.3, color: GUIDE_COL, opacity: 0.24, seed: 5, retrace: false }));
  tl.add(5, penOp(oval(MUG_C[0], MUG_C[1] + 4, 54, 52, 12), { closed: true, w: 1.3, color: GUIDE_COL, opacity: 0.24, seed: 6, retrace: false }));
  tl.wait(4);

  // 2. Graphite pencil underdrawing of ysoftman centerlines + props
  LETTERS.forEach((L) => {
    tl.add(5, (g, p) => {
      g.group("ink", () => {
        const part = seqStrokes(L.strokes, p);
        for (let i = 0; i < part.length; i++) {
          g.pen(part[i], { w: 2.1, color: PENCIL_COL, opacity: 0.44, seed: L.seed + i * 7, wobble: 1.1, retrace: false });
        }
      });
    });
  });
  // a quick light pencil pass of the subtitle so the ink has something to follow
  SUB.forEach((s, i) => {
    tl.add(0.6, (g, p) => drawSubPencil(g, s, i, p));
  });
  tl.add(6, penOp(TERM_BODY, { closed: true, w: 1.8, color: PENCIL_COL, opacity: 0.38, seed: 21, retrace: false }));
  tl.add(5, penOp(BULB_GLASS, { closed: true, w: 1.8, color: PENCIL_COL, opacity: 0.38, seed: 22, retrace: false }));
  tl.add(5, penOp(MUG_BODY, { closed: true, w: 1.8, color: PENCIL_COL, opacity: 0.38, seed: 23, retrace: false }));
  tl.add(5, penOp(PLANE_WING_TOP, { closed: true, w: 1.7, color: PENCIL_COL, opacity: 0.38, seed: 24, retrace: false }));
  tl.add(5, penOp(PENCIL_BODY, { closed: true, w: 1.7, color: PENCIL_COL, opacity: 0.38, seed: 25, retrace: false }));
  tl.wait(5);

  // 3. Soft pastel backdrop washes behind the wordmark
  const washBlob = (pts: P[], col: string, alpha: number, seed: number, at: P) => (g: Gfx, p: number) =>
    g.group("paint", () => {
      const box = boundsOf([pts], 20);
      g.touch(...box);
      spreadClip(g, at, Math.hypot(box[2] - box[0], box[3] - box[1]) * 0.75, p, seed, () => {
        g.wash(pts, col, { alpha, seed, shrink: 0.96, rim: false });
      });
    });
  tl.add(10, washBlob(oval(290, 540, 210, 120, 12), "#fbe2d6", 0.36, 51, [160, 480]));
  tl.add(10, washBlob(oval(560, 520, 230, 130, 12), "#dceaf8", 0.38, 52, [440, 450]));
  tl.add(10, washBlob(oval(820, 550, 190, 115, 12), "#f9eccd", 0.36, 53, [720, 490]));
  tl.wait(3);

  // 4. Watercolour washes for each letter y-s-o-f-t-m-a-n
  LETTERS.forEach((L) => {
    tl.add(11, (g, p) => drawLetterWash(g, L, p));
  });
  tl.wait(4);

  // 5. Watercolour washes for the doodles
  const propWash = (pts: P[], col: string, shade: string, seed: number, at: P) => (g: Gfx, p: number) =>
    g.group("paint", () => {
      const box = boundsOf([pts], 16);
      g.touch(...box);
      spreadClip(g, at, Math.hypot(box[2] - box[0], box[3] - box[1]) * 0.85, p, seed, () => {
        g.form(pts, col, shade, { seed, light: [-4, -5], alpha: 0.92 });
      });
    });
  tl.add(8, propWash(TERM_BODY, "#ebe2cf", "#cfc2a8", 61, tPt(-50, -40)));
  tl.add(7, propWash(TERM_BASE, "#d8ceba", "#b8ac94", 62, tPt(-60, 55)));
  tl.add(8, propWash(TERM_SCREEN, "#2b5b63", "#1d4047", 63, tPt(-40, -30)));
  tl.add(8, propWash(BULB_GLASS, "#f7d45c", "#dbad2b", 64, bPt(-25, -35)));
  tl.add(5, propWash(BULB_BASE, "#b9c0c9", "#8c95a3", 65, bPt(-12, 62)));
  tl.add(8, propWash(MUG_BODY, "#df6c55", "#b54935", 66, mPt(-30, -25)));
  tl.add(4, (g, p) =>
    g.group("paint", () => {
      g.touch(MUG_C[0] - 60, MUG_C[1] - 56, MUG_C[0] + 98, MUG_C[1] + 50);
      traceStroke(g.cur, slicePath(MUG_HANDLE, p), 9, "#df6c55", 0.9);
      const rim = sample(mPts([[-44, -40], [0, -33], [44, -40], [0, -47]]), true, 5);
      spreadClip(g, mPt(-20, -40), 90, p, 166, () => {
        g.wash(rim, "#4e3022", { alpha: 0.88, seed: 166, shrink: 0.96 });
      });
    }),
  );
  tl.add(7, propWash(PLANE_WING_TOP, "#76ace8", "#4d82c4", 67, [215, 795]));
  tl.add(6, propWash(PLANE_WING_BOT, "#bcd7f5", "#89b2e0", 68, [245, 825]));
  tl.add(4, propWash(PLANE_FOLD, "#578dd1", "#3a68a6", 168, [245, 815]));
  tl.add(7, propWash(PENCIL_BODY, "#f4bc46", "#cc8f1d", 69, pPt(-40, -6)));
  tl.add(4, propWash(PENCIL_BAND, "#cfd6de", "#99a3b0", 170, pPt(-67, -6)));
  tl.add(5, propWash(PENCIL_ERASER, "#ea8d9a", "#c46272", 70, pPt(-84, -6)));
  tl.add(5, propWash(PENCIL_TIP, "#edd2aa", "#caa675", 71, pPt(64, -4)));
  STAR_SPOTS.forEach(([sx, sy, sr, scol, sseed]) => {
    const pts = sparklePts(sx, sy, sr);
    tl.add(3, (g, p) =>
      g.group("paint", () => {
        g.touch(sx - sr - 6, sy - sr - 6, sx + sr + 6, sy + sr + 6);
        spreadClip(g, [sx - sr * 0.4, sy - sr * 0.4], sr * 2.2, p, sseed, () => {
          g.wash(pts, scol, { alpha: 0.9, seed: sseed, shrink: 0.95 });
        });
      }),
    );
  });
  tl.wait(5);

  // 6. Drop shadow + crisp ink outlines & highlights for y-s-o-f-t-m-a-n
  LETTERS.forEach((L) => {
    tl.add(4, (g, p) => drawLetterShadow(g, L, p));
    tl.add(10, (g, p) => drawLetterOutline(g, L, p));
  });
  tl.wait(3);

  // 6b. "sentimental programmer" written under the wordmark, one letter at a time
  SUB.forEach((s, i) => {
    tl.add(s.dot ? 4.5 : 3, (g, p) => drawSubInk(g, s, i, p));
  });
  tl.wait(4);

  // 7. Crisp ink outlines + playful details on all doodles
  // Terminal buddy
  tl.add(8, penOp(TERM_BODY, { closed: true, w: 3.6, color: INK, seed: 201 }));
  tl.add(6, penOp(TERM_SCREEN, { closed: true, w: 2.8, color: INK, seed: 202 }));
  tl.add(6, penOp(TERM_BASE, { closed: true, w: 3.4, color: INK, seed: 203 }));
  // Terminal keyboard ticks & cute >_ + smiling eyes
  tl.add(6, (g, p) =>
    g.group("ink", () => {
      g.touch(TERM_C[0] - 110, TERM_C[1] - 70, TERM_C[0] + 110, TERM_C[1] + 90);
      // ">_" prompt in bright mint
      g.pen(tPts([[-46, -24], [-30, -14], [-46, -4]]), { w: 3.4, color: "#7df2c6", seed: 204, progress: clamp(p * 2), retrace: false });
      if (p > 0.35) {
        g.pen(tPts([[-24, -4], [-4, -4]]), { w: 3.4, color: "#7df2c6", seed: 205, progress: clamp((p - 0.35) * 2), retrace: false });
      }
      // cute eyes & smile on right half of screen
      if (p > 0.55) {
        const q = clamp((p - 0.55) / 0.45);
        g.pen(tPts([[14, -22], [16, -18]]), { w: 4.5, color: "#fffaf0", seed: 206, progress: q, retrace: false });
        g.pen(tPts([[38, -22], [40, -18]]), { w: 4.5, color: "#fffaf0", seed: 207, progress: q, retrace: false });
        g.pen(tPts([[18, -4], [27, 4], [36, -4]]), { w: 2.6, color: "#fffaf0", seed: 208, progress: q, retrace: false });
      }
    }),
  );
  tl.add(5, penOp(TERM_ARM_L, { w: 3.4, color: INK, seed: 209 }));
  tl.add(3, penOp(TERM_HAND_L, { w: 2.8, color: INK, seed: 219, retrace: false }));
  tl.add(5, penOp(TERM_ARM_R, { w: 3.4, color: INK, seed: 210 }));
  tl.add(3, penOp(TERM_HAND_R, { w: 2.8, color: INK, seed: 229, retrace: false }));

  // Lightbulb outline + filament + rays
  tl.add(7, penOp(BULB_GLASS, { closed: true, w: 3.4, color: INK, seed: 211 }));
  tl.add(5, penOp(BULB_BASE, { closed: true, w: 3.2, color: INK, seed: 212 }));
  tl.add(6, (g, p) =>
    g.group("ink", () => {
      g.touch(BULB_C[0] - 90, BULB_C[1] - 95, BULB_C[0] + 90, BULB_C[1] + 95);
      // filament inside
      g.pen(bPts([[-12, 34], [-10, -4], [-4, -14], [0, -2], [6, -14], [10, -4], [12, 34]]), { w: 2.3, color: "#a65c14", seed: 213, progress: clamp(p * 1.4), retrace: false });
      // radiating spark rays around bulb
      const rayAngles = [-145, -118, -90, -62, -35];
      rayAngles.forEach((deg, idx) => {
        const rp = clamp(p * rayAngles.length - idx);
        if (rp <= 0) return;
        const a = pol(BULB_C, 72, deg), b = pol(BULB_C, 92, deg);
        g.pen([a, b], { w: 3.0, color: "#e67f22", seed: 220 + idx, progress: rp, retrace: false });
      });
    }),
  );

  // Coffee mug outline + handle + cute face + steam
  tl.add(7, penOp(MUG_BODY, { closed: true, w: 3.5, color: INK, seed: 231 }));
  tl.add(5, penOp(MUG_HANDLE, { w: 3.6, color: INK, seed: 232 }));
  tl.add(6, (g, p) =>
    g.group("ink", () => {
      g.touch(MUG_C[0] - 70, MUG_C[1] - 50, MUG_C[0] + 70, MUG_C[1] + 70);
      // dark coffee ellipse at rim
      g.pen(mPts([[-42, -36], [0, -30], [42, -36]]), { w: 3.2, color: "#4d2f24", seed: 233, progress: clamp(p * 1.5), retrace: false });
      if (p > 0.35) {
        const q = clamp((p - 0.35) / 0.65);
        g.pen(mPts([[-22, 6], [-15, 2], [-8, 6]]), { w: 2.6, color: INK, seed: 234, progress: q, retrace: false });
        g.pen(mPts([[8, 6], [15, 2], [22, 6]]), { w: 2.6, color: INK, seed: 235, progress: q, retrace: false });
        g.pen(mPts([[-7, 18], [0, 24], [7, 18]]), { w: 2.6, color: INK, seed: 236, progress: q, retrace: false });
      }
    }),
  );
  tl.add(5, penOp(MUG_STEAM_1, { w: 2.8, color: "#7a706b", opacity: 0.75, seed: 237, retrace: false }));
  tl.add(5, penOp(MUG_STEAM_2, { w: 2.8, color: "#7a706b", opacity: 0.75, seed: 238, retrace: false }));

  // Paper plane + dashed flight trail
  tl.add(6, penOp(PLANE_WING_TOP, { closed: true, w: 3.2, color: INK, seed: 241 }));
  tl.add(5, penOp(PLANE_WING_BOT, { closed: true, w: 3.2, color: INK, seed: 242 }));
  tl.add(4, penOp(PLANE_FOLD, { closed: true, w: 2.5, color: INK, seed: 243 }));
  tl.add(7, (g, p) =>
    g.group("ink", () => {
      g.touch(50, 820, 240, 960);
      const c = g.cur;
      c.save();
      c.strokeStyle = "#4c84d6";
      c.lineWidth = 3.2;
      c.lineCap = "round";
      c.setLineDash([8, 10]);
      const seg = slicePath(PLANE_TRAIL, p);
      if (seg.length >= 2) {
        c.beginPath();
        for (let i = 0; i < seg.length; i++) {
          const [x, y] = seg[i];
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      }
      c.restore();
    }),
  );

  // Wavy underline + code braces { } + </> pill
  tl.add(7, penOp(UNDERLINE, { w: 3.8, color: "#e65c53", seed: 251, retrace: false }));
  tl.add(6, penOp(BRACE_L, { w: 4.5, color: "#47a472", seed: 253 }));
  tl.add(6, penOp(BRACE_R, { w: 4.5, color: "#47a472", seed: 254 }));
  tl.add(8, (g, p) =>
    g.group("ink", () => {
      g.touch(430, 770 + BRACE_DY, 650, 890 + BRACE_DY);
      // "</>" centered between braces
      const parts: P[][] = [
        [[492, 812], [468, 830], [492, 848]], // <
        [[552, 804], [528, 856]],             // /
        [[588, 812], [612, 830], [588, 848]], // >
      ].map((s) => s.map(([x, y]) => [x, y + BRACE_DY] as P));
      const drawn = seqStrokes(parts, p);
      for (let i = 0; i < drawn.length; i++) {
        g.pen(drawn[i], { w: 4.4, color: INK, seed: 255 + i });
      }
    }),
  );

  // Pencil + squiggle
  tl.add(6, penOp(PENCIL_BODY, { closed: true, w: 3.2, color: INK, seed: 261 }));
  tl.add(4, penOp(pPts([[-56, 0], [52, 0]]), { w: 2.0, color: "#9e6b15", opacity: 0.7, seed: 266, retrace: false }));
  tl.add(4, penOp(PENCIL_BAND, { closed: true, w: 3.0, color: INK, seed: 267 }));
  tl.add(4, penOp(PENCIL_ERASER, { closed: true, w: 3.0, color: INK, seed: 262 }));
  tl.add(4, penOp(PENCIL_TIP, { closed: true, w: 3.0, color: INK, seed: 263 }));
  tl.add(3, penOp(pPts([[78, -5], [90, 0], [78, 5]]), { closed: true, w: 2.8, color: INK, seed: 264 }));
  tl.add(5, penOp(PENCIL_SQUIGGLE, { w: 3.0, color: "#8b68c9", seed: 265, retrace: false }));

  // Stars & sparkles ink outlines
  STAR_SPOTS.forEach(([sx, sy, sr, , sseed]) => {
    tl.add(2, penOp(sparklePts(sx, sy, sr), { closed: true, w: 2.5, color: INK, seed: sseed + 50, retrace: false }));
  });

  return { id: "ysoftman", medium: DOODLE_M, ground, ops: tl.ops, finish };
};

const PROC = fit(build, N - 31);
const END = PROC.ops[PROC.ops.length - 1].t1;
if (END > N - 30) throw new Error(`ysoftman: process ends at frame ${END}, needs to end by ${N - 30}`);

export const ysoftman: Film = {
  meta: {
    title: "ysoftman doodle · 두들",
    W,
    H,
    fps: 30,
    bpm: 120,
    durationFrames: N,
    raster: "cpu",
    kind: "drawing",
    holds: [[END, N, "the completed ysoftman doodle rests"]],
  },
  assets: { images: {} },
  shots: [
    {
      id: "draw",
      start: 0,
      end: N,
      draw: (ctx: Ctx, f: number, env: Env) => runProcess(PROC, ctx, Math.min(f, END), env),
    },
  ],
};
