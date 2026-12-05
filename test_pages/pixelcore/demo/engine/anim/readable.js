// @ts-check
// Figure readability check, at build time or in a test (not per frame): size against the role's minimum, head share,
// tones per part, value separation from the background behind it, and part sizes that vanish at 1×. It reads the
// figure's last finish() (createFigure, or createBiped / createQuadruped's .fig), so it measures what is drawn.
//
//   const rep = figureCheck(R.fig, { role: 'hero', bg: 0x3c4250 });
//   if (!rep.ok) console.log(rep.problems.join('\n'));
//
// figureCheck reads ALBEDO (the ramps before the scene light). Under a strong coloured key (a fire, a lamp, night)
// that is the wrong question: read the LIT frame instead. `figureCheckLit(img, box, o)` takes the final frame (RGBA,
// renderer.capture('final'), or the PNG a script captured) and an actor box in its pixels, and measures what a viewer
// sees: how much of the silhouette's edge stands off its LOCAL surroundings, the figure's value against the ring of
// pixels round it, the spread of values inside it, and the face's contrast. With a mask (figureMask(fig)) it knows the
// exact silhouette; without one it separates the figure from the ring's colours (enough for a script on any frame).
// `checkActorsLit(img, { camX, camY })` runs it on every box reported with actorBoxFrom (in the page, after a render).
//
//
// What a silhouette check cannot see (a figure can pass it with no readable face, with a cloth tail that vanishes
// into the background, or while hidden behind a nearer layer):
//   * the FACE: figureCheck(fig, { marks: R.faceMarks }) on the albedo, figureCheckLit(img, box, { role: 'hero' }) on
//     the frame: an eye-sized mark in the head, enough px of the tone round it, a value range inside the head.
//   * each PART against what is LOCALLY behind it: figureCheckLit(img, box, { mask, parts: partMasks(fig, ['cape']) })
//     for figure parts, ribbonCheckLit(img, xs, ys, n, { ox, oy }) for a cloth tail drawn outside the figure.
//   * OCCLUSION over a clip: per frame, figureCover(fig, x, y, cover) in the page (exact) or the `visible` /
//     `px` of figureCheckLit on a captured frame; occlusionOverClip(values) gives the share of frames the figure is
//     hidden by nearer layers, the longest hidden run and where it starts (createOcclusionMeter collects them per tick).
//
// Deterministic, Node-import-safe. Allocates its report (call it once, not every frame).

import { actorBoxes, actorFigure } from './sheet.js';
import { scaleOf } from '../core/scale.js';

/** minimum drawn height px at 640 × 360 per role (× 0.75 at 480 × 270, × 0.5 at 320 × 180; a game hero stays ≥ 16) */
export const FIGURE_MIN_H = Object.freeze({ hero: 24, actor: 14, subject: 40, crowd: 10, tiny: 6, closeup: 80 });
/**
 * THE height, in drawn px, from which a face is asked for. A face that reads is an eye with skin round it in a head
 * at least 7 px across, and a head is about 0.3 of a small figure: 24 px. ONE number: figureCheck (head size, head
 * share, skin px), figureCheckLit (the face test of a hero) and createBiped's face marks all use it. Under it a
 * figure is read by its silhouette, its values and its parts, and nothing here asks it for a face — so a hero that a
 * small frame scales to 20 … 23 px passes or fails on what it can show. Want a face at a small frame: draw the
 * figure 24 px tall there (its height is yours to give; nothing floors it for you).
 */
export const FACE_MIN_H = 24;

/** sRGB luma 0..1 of 0xRRGGBB @param {number} c */
const luma = (c) => (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;

/**
 * How far apart two colours read, 0..1 (a weighted RGB distance: value AND hue count, so a saturated orange stands
 * off a cream of the same value). Under 0.12 a part vanishes into what is behind it; 0.25+ reads at a glance.
 * @param {number} a 0xRRGGBB @param {number} b 0xRRGGBB
 */
export function colorDistance(a, b) {
  const dr = ((a >> 16) & 255) - ((b >> 16) & 255), dg = ((a >> 8) & 255) - ((b >> 8) & 255), db = (a & 255) - (b & 255);
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db) / 255;
}

/**
 * @typedef {Object} FigureReport
 * @property {boolean} ok
 * @property {string[]} problems         one plain line per failed rule
 * @property {number} h @property {number} w   drawn box px
 * @property {number} headH @property {number} headW   the head parts' box px, outline included (0 without one)
 * @property {number} headShare          headH / h
 * @property {number} colors @property {number} tones   from fig.stats()
 * @property {Record<string, { px: number, w: number, h: number, tones: number }>} parts   per part: pixels drawn,
 *           box, tones used (outline cells are not counted)
 * @property {number} figLuma            mean luma of the figure's interior (albedo, before the scene light)
 * @property {number} sep                |figLuma − luma(bg)| (NaN without bg)
 * @property {{ marks: number, mark: number, skinPx: number, hairSep: number }} [face]   with o.marks: marks drawn on
 *           the head's skin, the strongest one's luma step off the skin, px of skin showing, |skin − hair| luma (NaN: no hair)
 */

/**
 * @param {import('./figure.js').Figure} fig
 * @param {{ role?: keyof typeof FIGURE_MIN_H, minH?: number, head?: string[], bg?: number, scale?: number,
 *   marks?: { n: number, x: ArrayLike<number>, y: ArrayLike<number>, w: ArrayLike<number>, h: ArrayLike<number>, c: ArrayLike<number> },
 *   skin?: string[], hair?: string[] }} [o]
 *   role: sets the minimum height (FIGURE_MIN_H) · head: the parts that make the head (default ['head', 'hair', 'muzzle', 'snout'], those that exist) ·
 *   bg: the colour behind the figure (the wall's mid tone where it stands) · scale: the frame's size factor (0.75 at
 *   480 × 270, 0.5 at 320 × 180) · marks: the rects drawn over the head after the figure (createBiped's R.faceMarks:
 *   eyes, the white, the mouth): turns the FACE test on (a mark on the skin, ≥ 8 px of skin showing, hair off the
 *   skin's value) · skin / hair: the parts that are the face's skin (default ['head', 'face']) and the hair (['hair'])
 * @returns {FigureReport}
 */
export function figureCheck(fig, o = {}) {
  const G = fig.G, W = G.w, bb = G.bb, s = fig.stats();
  const names = Object.keys(fig.part), problems = [];
  /** @type {Record<string, { px: number, w: number, h: number, tones: number }>} */ const parts = {};
  const box = new Map(), seenTone = new Map();
  let sum = 0, cnt = 0;
  if (bb[2] >= bb[0]) {
    for (let y = bb[1]; y <= bb[3]; y++) for (let x = bb[0]; x <= bb[2]; x++) {
      const i = y * W + x, p = G.part[i], k = G.tone[i];
      if (!p || k === 1) continue;                               // empty or outline
      let b = box.get(p);
      if (!b) { b = [x, y, x, y, 0]; box.set(p, b); seenTone.set(p, new Set()); }
      if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; b[4]++;
      seenTone.get(p).add(k);
      sum += luma(fig.colors[k]); cnt++;
    }
  }
  for (const n of names) {
    const id = fig.part[n], b = box.get(id);
    parts[n] = b ? { px: b[4], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1, tones: seenTone.get(id).size } : { px: 0, w: 0, h: 0, tones: 0 };
  }
  // the head: the union of the head parts' boxes (default: 'head' and 'hair' when they exist)
  const heads = (o.head ?? ['head', 'hair', 'muzzle', 'snout']).filter((n) => fig.part[n] !== undefined && box.has(fig.part[n]));
  let hx0 = 1e9, hy0 = 1e9, hx1 = -1e9, hy1 = -1e9;
  for (const n of heads) { const b = box.get(fig.part[n]); hx0 = Math.min(hx0, b[0]); hy0 = Math.min(hy0, b[1]); hx1 = Math.max(hx1, b[2]); hy1 = Math.max(hy1, b[3]); }
  const hd = heads.length > 0;
  if (!hd && s.h >= FACE_MIN_H && o.head === undefined) problems.push(`no head part found (looked for ${['head', 'hair', 'muzzle', 'snout'].join(', ')}): pass head: ['<your part names>'] or the head is not measured`);
  const headH = hd ? hy1 - hy0 + 2 : 0, headW = hd ? hx1 - hx0 + 2 : 0;   // + the outline row / column it carries
  const scale = o.scale ?? 1, role = o.role ?? 'actor';
  const minH = o.minH ?? Math.round(FIGURE_MIN_H[role] * (role === 'hero' ? Math.max(scale, 16 / 24) : scale));
  if (s.h < minH) problems.push(`height ${s.h} px < ${minH} px for a ${role} (FIGURE_MIN_H): it reads as a placeholder`);
  if (hd && s.h >= FACE_MIN_H && (headH < 7 || headW < 7)) problems.push(`head ${headW}×${headH} px: under 7 px a face cannot read; raise the head share`);
  if (hd && s.h >= FACE_MIN_H && s.h <= 40 && headH / s.h < 0.22) problems.push(`head share ${(headH / s.h).toFixed(2)} < 0.22 at ${s.h} px: small figures need a big head`);
  if (s.h >= 24 && s.tones < 4) problems.push(`${s.tones} tones on the busiest part: a figure ≥ 24 px needs 4–5 (form shading is flat)`);
  for (const n of names) {
    const p = parts[n];
    if (s.h >= 24 && p.px >= 12 && p.tones === 1) problems.push(`part '${n}' is one flat tone over ${p.px} px`);
  }
  const figLuma = cnt ? sum / cnt : 0, sep = o.bg === undefined ? NaN : Math.abs(figLuma - luma(o.bg));
  if (o.bg !== undefined && sep < 0.1) problems.push(`value separation ${sep.toFixed(2)} < 0.10 from the background: the figure sinks into it (step its ramps 1–3 steps apart)`);
  /** @type {FigureReport['face']} */ let face;
  if (o.marks) {
    const skinIds = (o.skin ?? ['head', 'face']).map((n) => fig.part[n]).filter((id) => id !== undefined);
    const hairIds = (o.hair ?? ['hair']).map((n) => fig.part[n]).filter((id) => id !== undefined);
    /** @type {number[]} */ const sl = [];
    /** @type {number[]} */ const hl = [];
    if (bb[2] >= bb[0]) for (let y = bb[1]; y <= bb[3]; y++) for (let x = bb[0]; x <= bb[2]; x++) {
      const i = y * W + x, p = G.part[i], k = G.tone[i];
      if (!p || k === 1) continue;
      if (skinIds.includes(p)) sl.push(luma(fig.colors[k])); else if (hairIds.includes(p)) hl.push(luma(fig.colors[k]));
    }
    const skinL = quant(sl, 0.5), hairL = quant(hl, 0.5), m = o.marks;
    let nm = 0, best = 0;
    for (let k = 0; k < m.n; k++) {
      const gx = m.x[k] + G.ox, gy = m.y[k] + G.oy;
      if (gx < 0 || gy < 0 || gx >= W || gy >= G.h || !skinIds.includes(G.part[gy * W + gx])) continue;   // not on the skin
      nm++;
      const d = Math.abs(luma(m.c[k]) - skinL);
      if (d > best) best = d;
    }
    face = { marks: nm, mark: best, skinPx: sl.length, hairSep: hl.length ? Math.abs(skinL - hairL) : NaN };
    if (nm === 0 || best < 0.3) problems.push(`face: ${nm === 0 ? 'no mark is drawn on the skin' : `the strongest mark is only ${best.toFixed(2)} off the skin`}: the head is a blob (an eye in the outline colour, createBiped face: true)`);
    if (s.h >= FACE_MIN_H && sl.length < 8) problems.push(`face: only ${sl.length} px of skin show: too small to read (head share ≥ 0.3, a shorter hair cap, createBiped face: true)`);
    if (face.hairSep === face.hairSep && face.hairSep < 0.2) problems.push(`face: the hair is the same value as the skin (±${face.hairSep.toFixed(2)}): step the hair ramp 2+ steps darker or lighter`);
  }
  /** @type {FigureReport} */
  const rep = {
    ok: problems.length === 0, problems, h: s.h, w: s.w, headH, headW, headShare: s.h ? headH / s.h : 0,
    colors: s.colors, tones: s.tones, parts, figLuma, sep,
  };
  if (face) rep.face = face;
  return rep;
}

// =====================================================================================================
// the lit frame
// =====================================================================================================

/** @typedef {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} RGBAImage */
/** @typedef {{ w: number, h: number, bits: Uint8Array }} FigureMask */

/**
 * The silhouette of a figure's last finish() as a mask aligned with fig.bounds (1 = figure, outline included); with
 * part names, only the INSIDE of those parts (outline cells excluded): figureMask(fig, ['head', 'face']) is the face's
 * skin (faceMask(fig) picks the parts that exist).
 * @param {import('./figure.js').Figure} fig @param {string[]} [parts]
 * @returns {FigureMask}
 */
export function figureMask(fig, parts) {
  const G = fig.G, bb = G.bb, W = G.w;
  if (bb[2] < bb[0]) return { w: 0, h: 0, bits: new Uint8Array(0) };
  const w = bb[2] - bb[0] + 1, h = bb[3] - bb[1] + 1, bits = new Uint8Array(w * h);
  const ids = parts ? parts.map((n) => fig.part[n]).filter((id) => id !== undefined) : null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y + bb[1]) * W + x + bb[0], p = G.part[i];
    bits[y * w + x] = !p ? 0 : !ids ? 1 : ids.includes(p) && G.tone[i] !== 1 ? 1 : 0;
  }
  return { w, h, bits };
}

/** luma 0..1 of the pixel at i (RGBA index) @param {RGBAImage} img @param {number} i */
const lumaAt = (img, i) => (0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2]) / 255;
/** @param {number[]} a @param {number} q */
const quant = (a, q) => { if (!a.length) return NaN; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.max(0, Math.round(q * (b.length - 1))))]; };

/**
 * @typedef {Object} LitReport
 * @property {boolean} ok
 * @property {string[]} problems
 * @property {number} px          figure pixels measured
 * @property {number} edge        share 0..1 of the silhouette's edge pixels ≥ 0.08 in luma off the pixel beside them
 * @property {number} figLuma @property {number} bgLuma   medians: the figure, the ring of pixels round its box
 * @property {number} sep         |figLuma − bgLuma|
 * @property {number} range       p90 − p10 luma inside the figure (its form and value plan under this light)
 * @property {number} faceLuma    the face's median luma (NaN without a face)
 * @property {number} faceMark    the strongest mark in the face: how far a pixel sits under the middle of its 8 neighbours
 *                                (an eye, a brow; a shading band does not count); it must reach max(0.15, 0.5 × faceLuma)
 * @property {number} faceSep     |face median − the figure px round the face (hair, collar, top)|: does the face stand
 *                                off the head and body round it (NaN without a face)
 * @property {number} visible     with a mask: share 0..1 of the silhouette's px that are unlike every colour of the ring
 *                                round the box (a figure behind a nearer prop shows the prop's colours: ≈ 0); NaN without
 * @property {number} headMark    the strongest eye inside the head (the top `headShare` of the figure): a dark px this
 *                                far in luma under the middle of its 8 neighbours, ≥ 5 of them lighter skin (0 = none)
 * @property {number} skinPx      px of the head that carry the tone round that mark (the face's area)
 * @property {number} headRange   p90 − p10 luma inside the head (hair, skin and eye as one value ≈ 0)
 * @property {Record<string, { px: number, contrast: number, ok: boolean }>} parts   with o.parts: each part's colour
 *                                distance (colorDistance of the medians) from the non-figure px within 3 px of it
 */

/**
 * Read a figure on the LIT frame. img: the final frame at 1× (view px, top row first); box: where the actor is in
 * those px ({ x, y, w, h }, e.g. a box from __px.boxes() at vx, vy). o.mask: figureMask(fig), aligned with the box
 * (without it, pixels unlike every colour of the ring round the box count as figure); o.face: the face's skin as a
 * mask aligned with the box (faceMask(fig): the inside of the 'head' and 'face' parts, outline excluded — NOT
 * figureMask(fig, ['head']) alone: with `face: true` the skin is the 'face' part); o.ring: px
 * of surroundings sampled round the box (default 4).
 * o.role 'hero' (or o.features: true) turns the FACE test on without any mask: an eye-sized mark in the head, ≥ 8 px
 * of the tone round it, a value range inside the head (o.headShare: the head's share of the figure's height, default
 * 0.34; o.minMark: the luma step the eye needs under the skin round it, default 0.25). o.parts: masks of parts aligned with the box (partMasks(fig, ['cape', 'hat'])): each must stand ≥ o.minPart
 * (default 0.12, colorDistance) off what is locally behind it.
 * @param {RGBAImage} img @param {{ x: number, y: number, w: number, h: number }} box
 * @param {{ mask?: FigureMask, face?: FigureMask, ring?: number, role?: string, features?: boolean, headShare?: number, minMark?: number,
 *   parts?: Record<string, FigureMask>, minPart?: number, partRing?: number }} [o]
 * @returns {LitReport}
 */
export function figureCheckLit(img, box, o = {}) {
  // the rings are px of THE IMAGE (4 and 3 at 640 × 360): they follow its size, so a half-size frame or a 2× capture is read alike
  const W = img.width, H = img.height, IS = scaleOf([W, H]), R = o.ring ?? IS.px(4, 3);
  const bx = Math.round(box.x), by = Math.round(box.y), bw = Math.round(box.w), bh = Math.round(box.h);
  const inImg = (/** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < W && y < H;
  // the ring of surroundings
  /** @type {number[]} */ const ringL = [];
  /** @type {number[]} */ const ringC = [];
  for (let y = by - R; y < by + bh + R; y++) for (let x = bx - R; x < bx + bw + R; x++) {
    if (x >= bx && x < bx + bw && y >= by && y < by + bh) continue;
    if (!inImg(x, y)) continue;
    const i = (y * W + x) * 4;
    ringL.push(lumaAt(img, i)); ringC.push((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
  }
  // which box pixels are figure
  const fig = new Uint8Array(Math.max(0, bw * bh));
  const m = o.mask;
  const uniq = [...new Set(ringC)];
  /** is the box pixel (x, y) ≥ 20 RGB units from every colour of the ring? */
  const unlikeRing = (/** @type {number} */ x, /** @type {number} */ y) => {
    const i = ((by + y) * W + bx + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    let best = 1e9;
    for (const c of uniq) { const dr = r - (c >> 16), dg = g - ((c >> 8) & 255), db = b - (c & 255), d = dr * dr + dg * dg + db * db; if (d < best) best = d; if (best < 400) break; }
    return best >= 400;
  };
  let visible = NaN;
  if (m && m.w === bw && m.h === bh) {
    fig.set(m.bits);
    let tot = 0, vis = 0;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (fig[y * bw + x] && inImg(bx + x, by + y)) { tot++; if (unlikeRing(x, y)) vis++; }
    visible = tot ? vis / tot : 0;
  } else {
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!inImg(bx + x, by + y)) continue;
      fig[y * bw + x] = unlikeRing(x, y) ? 1 : 0;
    }
  }
  /** @type {number[]} */ const figL = [];
  let edges = 0, strong = 0;
  const NX = [-1, 1, 0, 0], NY = [0, 0, -1, 1];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!fig[y * bw + x] || !inImg(bx + x, by + y)) continue;
    const L = lumaAt(img, ((by + y) * W + bx + x) * 4);
    figL.push(L);
    let edge = false, maxD = 0;
    for (let k = 0; k < 4; k++) {
      const xx = x + NX[k], yy = y + NY[k];
      const inside = xx >= 0 && yy >= 0 && xx < bw && yy < bh;
      if (inside && fig[yy * bw + xx]) continue;
      if (!inImg(bx + xx, by + yy)) continue;
      edge = true;
      const d = Math.abs(L - lumaAt(img, ((by + yy) * W + bx + xx) * 4));
      if (d > maxD) maxD = d;
    }
    if (edge) { edges++; if (maxD >= 0.08) strong++; }
  }
  const figLuma = quant(figL, 0.5), bgLuma = quant(ringL, 0.5), sep = Math.abs(figLuma - bgLuma);
  const range = quant(figL, 0.9) - quant(figL, 0.1), edge = edges ? strong / edges : 0;
  let faceMark = NaN, faceSep = NaN, faceLuma = NaN;
  const fm = o.face;
  if (fm && fm.w === bw && fm.h === bh) {
    /** @type {number[]} */ const fl = [];
    /** @type {number[]} */ const near = [];
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (fm.bits[y * bw + x] && inImg(bx + x, by + y)) {
      fl.push(lumaAt(img, ((by + y) * W + bx + x) * 4));
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (fl.length >= 6) {
      const med = quant(fl, 0.5);
      faceLuma = med; faceMark = 0;
      // a mark (an eye, a brow, a mouth) is a pixel darker than the middle of its 8 neighbours: shading bands are not
      const nb = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (!fm.bits[y * bw + x] || !inImg(bx + x, by + y)) continue;
        let k = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (!(dx || dy)) continue;
          if (xx < 0 || yy < 0 || xx >= bw || yy >= bh || !fm.bits[yy * bw + xx] || !inImg(bx + xx, by + yy)) continue;
          nb[k++] = lumaAt(img, ((by + yy) * W + bx + xx) * 4);   // face neighbours only: the outline is not skin
        }
        if (k < 5) continue;
        const sub = nb.slice(0, k).sort((p, q) => p - q), d = sub[k >> 1] - lumaAt(img, ((by + y) * W + bx + x) * 4);
        if (d > faceMark) faceMark = d;
      }
      // the figure round the face: hair, ears, collar, the top under the chin (3 px round the face's box)
      for (let y = y0 - 3; y <= y1 + 3; y++) for (let x = x0 - 3; x <= x1 + 3; x++) {
        if (x < 0 || y < 0 || x >= bw || y >= bh || fm.bits[y * bw + x] || !fig[y * bw + x] || !inImg(bx + x, by + y)) continue;
        near.push(lumaAt(img, ((by + y) * W + bx + x) * 4));
      }
      if (near.length >= 4) faceSep = Math.abs(med - quant(near, 0.5));
    }
  }
  // the head without a mask: the top share of the figure's rows; the face is the px that carry the tone round the eye
  let headMark = 0, skinPx = 0, headRange = NaN, figH = 0;
  {
    let fy0 = bh, fy1 = -1;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (fig[y * bw + x]) { if (y < fy0) fy0 = y; if (y > fy1) fy1 = y; }
    figH = fy1 >= fy0 ? fy1 - fy0 + 1 : 0;
    const hy1 = fy0 + Math.ceil(figH * (o.headShare ?? 0.34));
    /** @type {number[]} */ const hl = [];
    const at = (/** @type {number} */ x, /** @type {number} */ y) => lumaAt(img, ((by + y) * W + bx + x) * 4);
    const inner = (/** @type {number} */ x, /** @type {number} */ y) => x > 0 && y > 0 && x < bw - 1 && y < bh - 1 && inImg(bx + x, by + y)
      && fig[y * bw + x] && fig[y * bw + x - 1] && fig[y * bw + x + 1] && fig[(y - 1) * bw + x] && fig[(y + 1) * bw + x];
    for (let y = fy0; y < hy1 && y < bh; y++) for (let x = 0; x < bw; x++) if (inner(x, y)) hl.push(at(x, y));
    // an eye: a dark px with lighter skin round it (≥ 5 of its 8 neighbours in the lighter half of the head's values);
    // a hair line, a seam or a shadow band has dark neighbours along it and does not count
    const mid = hl.length >= 4 ? (quant(hl, 0.1) + quant(hl, 0.9)) / 2 : 0;
    let around = NaN;
    const nb = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let y = fy0; y < hy1 && y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!inner(x, y)) continue;
      const L = at(x, y);
      if (L > mid) continue;
      let k = 0, light = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!(dx || dy)) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= bw || yy >= bh || !fig[yy * bw + xx] || !inImg(bx + xx, by + yy)) continue;
        const q = at(xx, yy);
        nb[k++] = q; if (q > mid) light++;
      }
      if (k < 7 || light < 5) continue;
      const sub = nb.slice(0, k).sort((p, q) => p - q), med = sub[k >> 1], d = med - L;
      if (d > headMark) { headMark = d; around = med; }
    }
    if (hl.length >= 4) headRange = quant(hl, 0.9) - quant(hl, 0.1);
    if (around === around) for (let i = 0; i < hl.length; i++) if (Math.abs(hl[i] - around) <= 0.08) skinPx++;
  }
  // parts against what is locally behind them
  /** @type {Record<string, { px: number, contrast: number, ok: boolean }>} */ const parts = {};
  const minPart = o.minPart ?? 0.12, PR = o.partRing ?? IS.px(3, 2);
  if (o.parts) for (const name of Object.keys(o.parts)) {
    const pm = o.parts[name];
    if (!pm || pm.w !== bw || pm.h !== bh) { parts[name] = { px: 0, contrast: NaN, ok: true }; continue; }
    const EW = bw + 2 * PR, seen = new Uint8Array(EW * (bh + 2 * PR));
    /** @type {number[][]} */ const pc = [[], [], []];
    /** @type {number[][]} */ const bc = [[], [], []];
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!pm.bits[y * bw + x] || !inImg(bx + x, by + y)) continue;
      const i = ((by + y) * W + bx + x) * 4;
      pc[0].push(img.data[i]); pc[1].push(img.data[i + 1]); pc[2].push(img.data[i + 2]);
      for (let dy = -PR; dy <= PR; dy++) for (let dx = -PR; dx <= PR; dx++) {
        const xx = x + dx, yy = y + dy, e = (yy + PR) * EW + xx + PR;
        if (seen[e] || !inImg(bx + xx, by + yy)) continue;
        seen[e] = 1;
        if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && fig[yy * bw + xx]) continue;   // the figure itself is not "behind"
        const j = ((by + yy) * W + bx + xx) * 4;
        bc[0].push(img.data[j]); bc[1].push(img.data[j + 1]); bc[2].push(img.data[j + 2]);
      }
    }
    const med = (/** @type {number[][]} */ c) => (Math.round(quant(c[0], 0.5)) << 16) | (Math.round(quant(c[1], 0.5)) << 8) | Math.round(quant(c[2], 0.5));
    const contrast = pc[0].length >= 2 && bc[0].length >= 4 ? colorDistance(med(pc), med(bc)) : NaN;
    parts[name] = { px: pc[0].length, contrast, ok: !(contrast < minPart) };
  }
  /** @type {string[]} */ const problems = [];
  if (figL.length < 8) problems.push(`only ${figL.length} figure px found in the box: pass o.mask (figureMask) or check the box`);
  else {
    if ((o.features ?? o.role === 'hero') && figH >= FACE_MIN_H) {
      if (headMark < (o.minMark ?? 0.25)) problems.push(`face: no eye with skin round it in the head (the top ${Math.round((o.headShare ?? 0.34) * 100)} % of the figure; strongest dark mark ${headMark.toFixed(2)} < ${o.minMark ?? 0.25}): it reads as a blob (an eye in the outline colour on a lighter face patch: createBiped face: true, head share ≥ 0.3)`);
      else if (skinPx < 8) problems.push(`face: the tone round the eye covers only ${skinPx} px: the face is too small to read (head share ≥ 0.3, a shorter hair cap, createBiped face: true)`);
      if (headRange === headRange && headRange < 0.15) problems.push(`head: its inside spans only ${headRange.toFixed(2)} in luma: hair, skin and eye are one value under this light (hair 2+ steps off the skin, a lighter face patch)`);
    }
    for (const name of Object.keys(parts)) {
      const q = parts[name];
      if (!q.ok) problems.push(`part '${name}': only ${q.contrast.toFixed(2)} (colour distance) from what is behind it: it vanishes (contrastRamp(color, against), or a hue the background does not have)`);
    }
    if (edge < 0.55) problems.push(`silhouette: only ${Math.round(edge * 100)} % of its edge stands ≥ 0.08 off what is beside it: it melts into the surroundings (darken the outline side away from the key, add a rim on the lit side, or move it off a same-value area)`);
    if (sep < 0.05 && edge < 0.75) problems.push(`value: the figure (${figLuma.toFixed(2)}) sits on the same value as its surroundings (${bgLuma.toFixed(2)}): step its ramps apart or put it on a lighter / darker area`);
    if (range < 0.1) problems.push(`form: the inside spans only ${range.toFixed(2)} in luma under this light: the key flattens it (a ramp with more value range, a lit edge, less ambient on it)`);
    if (faceMark === faceMark && faceMark < Math.max(0.15, 0.5 * faceLuma)) problems.push(`face: the darkest marks sit only ${faceMark.toFixed(2)} under the skin (${faceLuma.toFixed(2)}): the eye and brow do not read (an eye in the outline colour, a brow mark, form tones turned to the light, characters.md §0.6)`);
    if (faceSep === faceSep && faceSep < 0.1) problems.push(`face: the skin (±${faceSep.toFixed(2)}) is the same value as the hair and top round it under this light: the head reads as one blob (hair 2+ steps darker, a top off the key's hue, characters.md §0.6)`);
  }
  return { ok: problems.length === 0, problems, px: figL.length, edge, figLuma, bgLuma, sep, range, faceLuma, faceMark, faceSep,
    visible, headMark, skinPx, headRange, parts };
}

/**
 * One mask per named part (its inside, outline cells excluded), aligned with fig.bounds: figureCheckLit's o.parts.
 * @param {import('./figure.js').Figure} fig @param {string[]} names
 * @returns {Record<string, FigureMask>}
 */
export function partMasks(fig, names) {
  /** @type {Record<string, FigureMask>} */ const out = {};
  for (const n of names) if (fig.part[n] !== undefined) out[n] = figureMask(fig, [n]);
  return out;
}

/** Words of partGroups(): a part whose name holds one of them as a WORD (camelCase or _ - separated: 'legNear',
 *  'shoe_far', 'Hair'; 'armNear' holds no 'ear') is in that group, every other part is 'body'. */
export const PART_GROUPS = Object.freeze({
  head: Object.freeze(['head', 'face', 'hair', 'hat', 'hood', 'ear', 'ears', 'beak', 'snout', 'jaw', 'horn', 'horns', 'brow', 'eye', 'eyes']),
  legs: Object.freeze(['leg', 'legs', 'shoe', 'shoes', 'foot', 'feet', 'boot', 'boots', 'thigh', 'shin', 'knee', 'paw', 'paws', 'hoof', 'hooves']),
});

/**
 * A figure's parts in the three groups a viewer reads apart: { head, body, legs } → part names (PART_GROUPS by word;
 * an empty group is left out). The groups checkActorsLit measures against the local background; pass your own
 * { group: [names] } there for a body the patterns do not fit (a cape, a tail, a mount).
 * @param {import('./figure.js').Figure} fig @returns {Record<string, string[]>}
 */
export function partGroups(fig) {
  /** @type {Record<string, string[]>} */ const out = {};
  for (const n of Object.keys(fig.part)) {
    const words = n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/);
    const g = words.some((w) => PART_GROUPS.head.includes(w)) ? 'head' : words.some((w) => PART_GROUPS.legs.includes(w)) ? 'legs' : 'body';
    (out[g] || (out[g] = [])).push(n);
  }
  return out;
}

/**
 * Does a cloth tail (a ribbon drawn along a polyline: createClothTail, ribbonDraw, a chain) stand off what is behind
 * it on the LIT frame? At each point from `from` along it, the pixel on the line is compared (colorDistance) with the
 * pixels just off both of its edges; the nearer of the two counts. A tail the same colour as what is behind it fails.
 * @param {RGBAImage} img @param {ArrayLike<number>} xs @param {ArrayLike<number>} ys @param {number} n   points, world px
 * @param {{ ox?: number, oy?: number, w?: number, from?: number, min?: number, share?: number }} [o]
 *   ox, oy: subtracted from the points (Math.floor of the camera) · w: the ribbon's width px (default 4): the probes sit
 *   w / 2 + 2 px off the line · from: skip this share of the length at the anchor, where it lies on the figure (default
 *   0.25) · min: colour distance a point needs (default 0.12) · share: of the points that must reach it (default 0.6)
 * @returns {{ ok: boolean, problems: string[], points: number, share: number, contrast: number }}
 */
export function ribbonCheckLit(img, xs, ys, n, o = {}) {
  const W = img.width, H = img.height, ox = o.ox ?? 0, oy = o.oy ?? 0, off = (o.w ?? scaleOf([img.width, img.height]).px(4, 2)) / 2 + 2, min = o.min ?? 0.12;
  const col = (/** @type {number} */ x, /** @type {number} */ y) => {
    const px = Math.round(x), py = Math.round(y);
    if (px < 0 || py < 0 || px >= W || py >= H) return -1;
    const i = (py * W + px) * 4;
    return (img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2];
  };
  /** @type {number[]} */ const ds = [];
  let good = 0;
  for (let i = Math.ceil((o.from ?? 0.25) * (n - 1)); i < n; i++) {
    const i0 = i > 0 ? i - 1 : i, i1 = i < n - 1 ? i + 1 : i;
    let dx = xs[i1] - xs[i0], dy = ys[i1] - ys[i0];
    const dl = Math.sqrt(dx * dx + dy * dy) || 1; dx /= dl; dy /= dl;
    const x = xs[i] - ox, y = ys[i] - oy, c = col(x, y), a = col(x - dy * off, y + dx * off), b = col(x + dy * off, y - dx * off);
    if (c < 0 || (a < 0 && b < 0)) continue;
    const d = Math.min(a < 0 ? 9 : colorDistance(c, a), b < 0 ? 9 : colorDistance(c, b));
    ds.push(d); if (d >= min) good++;
  }
  const share = ds.length ? good / ds.length : 0, contrast = quant(ds, 0.5);
  /** @type {string[]} */ const problems = [];
  if (!ds.length) problems.push('cloth: no point of it is inside the frame');
  else if (share < (o.share ?? 0.6)) problems.push(`cloth: only ${Math.round(share * 100)} % of its length stands ≥ ${min} (colour distance) off what is behind it (median ${contrast.toFixed(2)}): it vanishes (contrastRamp(color, against), a saturated hue the background does not have)`);
  return { ok: problems.length === 0, problems, points: ds.length, share, contrast };
}

// =====================================================================================================
// occlusion over a clip
// =====================================================================================================

/**
 * Share 0..1 of a figure's silhouette that a nearer layer covers, in the page, exactly: `cover(x, y)` says whether
 * something nearer than the figure is opaque at world px (x, y) (a fore layer's alpha at its own parallax, a prop's
 * box). Reads the last finish(); allocation-free (call it per frame and feed a createOcclusionMeter).
 * @param {import('./figure.js').Figure} fig @param {number} x @param {number} y   the root it is drawn at
 * @param {(x: number, y: number) => boolean} cover
 */
export function figureCover(fig, x, y, cover) {
  const G = fig.G, bb = G.bb, W = G.w, rx = Math.round(x) - G.ox, ry = Math.round(y) - G.oy;
  if (bb[2] < bb[0]) return 0;
  let tot = 0, cov = 0;
  for (let gy = bb[1]; gy <= bb[3]; gy++) for (let gx = bb[0]; gx <= bb[2]; gx++) {
    if (!G.part[gy * W + gx]) continue;
    tot++; if (cover(rx + gx, ry + gy)) cov++;
  }
  return tot ? cov / tot : 0;
}

/**
 * @typedef {Object} OcclusionReport
 * @property {boolean} ok @property {string[]} problems
 * @property {number} frames     frames measured          @property {number} hidden   frames the figure was hidden
 * @property {number} share      hidden / frames          @property {number} longest  the longest hidden run, frames
 * @property {number} longestAt  the frame that run starts at (−1: none)   @property {number} first  the first hidden frame (−1: none)
 * @property {number} ref        the visible amount a frame is measured against
 */

/**
 * Occlusion over a clip: the share of frames the figure is hidden by nearer layers. `visible` holds one number per
 * frame: how much of the figure shows (figureCheckLit's `visible` share or its `px` count on each captured frame, or
 * 1 − figureCover in the page). A frame is hidden when it shows less than `under` × the reference (o.expected, or the
 * clip's own 90th percentile: the figure in the open).
 * @param {ArrayLike<number>} visible
 * @param {{ expected?: number, under?: number, fps?: number, maxShare?: number, maxRun?: number }} [o]
 *   under: default 0.5 · fps: frames per second of the samples (default 60) · maxShare: hidden share that fails
 *   (default 0.15) · maxRun: seconds hidden in one run that fails (default 0.5)
 * @returns {OcclusionReport}
 */
export function occlusionOverClip(visible, o = {}) {
  const n = visible.length, fps = o.fps ?? 60, under = o.under ?? 0.5;
  /** @type {number[]} */ const v = [];
  for (let i = 0; i < n; i++) v.push(visible[i] === visible[i] ? visible[i] : 0);
  const ref = o.expected ?? (n ? quant(v, 0.9) : 0);
  let hidden = 0, run = 0, longest = 0, longestAt = -1, first = -1;
  for (let i = 0; i < n; i++) {
    if (v[i] < under * ref) {
      hidden++; run++;
      if (first < 0) first = i;
      if (run > longest) { longest = run; longestAt = i - run + 1; }
    } else run = 0;
  }
  const share = n ? hidden / n : 0;
  /** @type {string[]} */ const problems = [];
  if (n && !(ref > 0)) problems.push('occlusion: the figure never shows in this clip (every frame measured 0)');
  else {
    if (longest / fps > (o.maxRun ?? 0.5)) problems.push(`occlusion: the figure is hidden for ${(longest / fps).toFixed(1)} s from frame ${longestAt} (t = ${(longestAt / fps).toFixed(1)} s): move its start, its route or the prop in front of it`);
    if (share > (o.maxShare ?? 0.15)) problems.push(`occlusion: the figure is hidden in ${Math.round(share * 100)} % of the frames by nearer layers: thin the fore layer along its route`);
  }
  return { ok: problems.length === 0, problems, frames: n, hidden, share, longest, longestAt, first, ref };
}

/**
 * Collect one visible amount per frame without allocating (the page, every render or tick), then report:
 *   const occ = createOcclusionMeter({ expected: 1 });   occ.add(1 - figureCover(R.fig, x, y, cover));   occ.report()
 * @param {{ frames?: number, expected?: number, under?: number, fps?: number, maxShare?: number, maxRun?: number }} [o]
 *   frames: capacity (default 3600; later frames are counted in `dropped`)
 */
export function createOcclusionMeter(o = {}) {
  const cap = o.frames ?? 3600, buf = new Float32Array(cap);
  const meter = {
    n: 0, dropped: 0,
    /** @param {number} visible */
    add(visible) { if (meter.n < cap) buf[meter.n++] = visible; else meter.dropped++; },
    reset() { meter.n = 0; meter.dropped = 0; },
    /** @returns {OcclusionReport} */
    report() { return occlusionOverClip(buf.subarray(0, meter.n), o); },
  };
  return meter;
}

/** the parts that are a face's skin: createBiped's head, and its `face: true` panel (a part of its own; the eyes sit on it) */
export const FACE_PARTS = Object.freeze(['head', 'face']);

/**
 * The face's skin as a mask aligned with fig.bounds: the inside of the 'head' AND 'face' parts (those that exist), or
 * null when the figure has neither. With `face: true` the head part keeps only a few px of skin (the panel is the
 * 'face' part): the head alone is too small to measure, and the face test would never fail.
 * @param {import('./figure.js').Figure} fig @param {ReadonlyArray<string>} [parts]
 * @returns {FigureMask | null}
 */
export function faceMask(fig, parts = FACE_PARTS) {
  const have = parts.filter((n) => fig.part[n] !== undefined);
  return have.length ? figureMask(fig, have) : null;
}

/**
 * figureCheckLit on every actor box reported with actorBoxFrom (the exact silhouette from its figure, the face from
 * the inside of its 'head' and 'face' parts, where the eyes are drawn: faceMask). Call in the page after a render, with the final frame: checkActorsLit(renderer.capture('final'),
 * { camX, camY }) (boxes are world px; the capture is view px). Pass the camera as it is (a float is fine): the renderer
 * draws world px X at view px X − floor(camX), and so does this; a camera rounded first puts the mask 1 px off.
 * o.roles: { name: role } — role 'hero' adds the face test of figureCheckLit for that actor.
 * PARTS. Every row also carries `parts`: the figure's parts in groups (partGroups: head / body / legs by default;
 * o.parts = your own { group: [part names] }, false = none), each with its px and its colour distance from what is
 * LOCALLY behind it at this moment. They are reported, not judged here (`ok` and `problems` are the whole
 * figure's): one moment proves little, so scripts/round.mjs and record.mjs --game judge them per state over the clip
 * ("legs lost in 60 % of [run]": dark trousers crossing dark props).
 * @param {RGBAImage} img @param {{ camX?: number, camY?: number, names?: string[], roles?: Record<string, string> | null,
 *   parts?: Record<string, string[]> | false | null }} [o]
 * @returns {Array<LitReport & { name: string }>}
 */
export function checkActorsLit(img, o = {}) {
  const out = [], cx = Math.floor(o.camX ?? 0), cy = Math.floor(o.camY ?? 0);
  for (const b of actorBoxes()) {
    if (o.names && !o.names.includes(b.name)) continue;
    const fig = actorFigure(b.name);
    const box = { x: b.x - cx, y: b.y - cy, w: b.w, h: b.h };
    /** @type {{ mask?: FigureMask, face?: FigureMask, role?: string }} */ const opt = {};
    if (o.roles && o.roles[b.name]) opt.role = o.roles[b.name];
    if (fig) {
      opt.mask = figureMask(fig);
      const face = faceMask(fig);
      if (face) opt.face = face;
    }
    const rep = figureCheckLit(img, box, opt);
    if (fig && o.parts !== false) {
      const groups = o.parts || partGroups(fig);
      /** @type {Record<string, FigureMask>} */ const pm = {};
      for (const g of Object.keys(groups)) { const have = groups[g].filter((n) => fig.part[n] !== undefined); if (have.length) pm[g] = figureMask(fig, have); }
      if (Object.keys(pm).length) rep.parts = figureCheckLit(img, box, { mask: opt.mask, parts: pm }).parts;
    }
    out.push({ name: b.name, ...rep });
  }
  return out;
}
