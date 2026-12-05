// @ts-check
// pixelcore demo — "Riverside Night": a stone quay on a rainy night, the far bank's windows mirrored in the river.
// Built on the pixelcore engine (https://github.com/xikhar/pixelcore, MIT) from its general primitives: planes,
// surfaces (shape × form × material), computed 2D light and motion operators. Nothing is drawn from a sprite sheet.
//
// URL params (the engine's page contract, plus one of ours):
//   view=final|albedo|normal|light|occlusion|depth|material|bloom|shadow …   one light operator alone
//   weather=rain (default) | snow | none · seed=N · paused=1 · t=<seconds> · nohud=1 · mute=1 · scale=N
// Keys: ← → (or A / D) walk; the actor patrols by itself when left alone.

import {
  createApp, STEP, withUrlEnv, mergeEnv, setFrame,
  bakeScene, parseGrid, layerStack, Z, OCC_CAST,
  rampFrom, buildPalette, registerPalette, hexToLinear, mixRamps, createStepper,
  valueNoise, hash1, clamp, dampTo,
  shapeRect, shapePoly, shapeEllipse, shapeEdge, shapeFill, shapeFn, shapeMask,
  formFlat, formPlane, formRound, formBevel, formRidged, formRelief,
  patternOf, paintSurface, bakeOcclusion, bakeReflection, keyLight, windowGrid,
  createParticles, createTilemap, createCamera, createHero, createWind, createLife, bridgeLife, createCollider,
  defineEmitters, createBlades, createHanger, createLamp, createWeather, createCloudDrift,
  createField, createWarp, createReflection, createSpan, createDrifter,
  createUiTheme, panel, uiText, FACE_MIN_H, veilTones,
} from './engine/pixelcore.js';

// ---- THE FRAME: 480 × 270, shown at whole-number scales. Lengths are written as at a 360 px short side and go
//      through px() (whole px) or S.len() (speeds), so the same scene builds at any size.
const FRAME = { width: 480, height: 270 };
const S = setFrame(FRAME.width, FRAME.height), px = S.px;

// ---- 1. PALETTE: ramps dark → light, hue-shifted. Light is computed; these are unlit materials.
const STONE = rampFrom([0x06080e, 0x1a2130, 0x3a465c, 0x75859e, 0xc0ccdc], 18);   // cold wet stone: quay, bank, ridge
const WATER = rampFrom([0x03060d, 0x0b1828, 0x1d3a58, 0x41698e, 0x86aac6], 10);    // the river
const WOOD = rampFrom([0x140b07, 0x40271a, 0x7c5234, 0xbe9466], 8);                // crates, bench, posts' caps, hull
const PLASTER = rampFrom([0x14110e, 0x463c32, 0x86766a, 0xc4b49c], 8);             // far-bank facades
const ROOF = rampFrom([0x110a0c, 0x361e24, 0x643838, 0x96685a], 7);                // far-bank roofs, the scarf
const COAT = rampFrom([0x241606, 0x6e5020, 0xbe9034, 0xeccc6c], 6);                // the walker's raincoat
const WARM = rampFrom([0x8a4a20, 0xe09050, 0xffd090, 0xfff4e0], 5);                // lamp glass, lit windows
const MOON = rampFrom([0x7c8aa2, 0xd4dcea, 0xf8faff], 3);
const LAMP_HEX = 0xffb46a, LAMP_COLOR = hexToLinear(LAMP_HEX);
// The colours a warm lamp makes of cold stone and of wood: without them the snap turns lamp pools into rings.
const lampLevels = [0.5, 1.4].map((k) => LAMP_COLOR.map((c) => c * k));
const STONE_LIT = mixRamps([STONE.slice(4, 16)], lampLevels, { fill: [0.06, 0.07, 0.1], steps: 8 });
const WOOD_LIT = mixRamps([WOOD.slice(1, 7)], lampLevels, { fill: [0.06, 0.07, 0.1], steps: 8 });
const WATER_LIT = mixRamps([WATER.slice(2, 8)], [LAMP_COLOR.map((c) => c * 0.6)], { fill: [0.06, 0.07, 0.1], steps: 8 });
// The glow bloom lays over the dark river and sky: the warm-over-blue tones it makes, or each bulb gets a grey ring.
const GLOW_VEIL = veilTones([WATER[0], WATER[1], WATER[2], STONE[0], STONE[1], STONE[2]], LAMP_HEX, [0.12, 0.25, 0.4, 0.6], 'add');
registerPalette('riverside', buildPalette({
  ramps: [STONE, WATER, WOOD, PLASTER, ROOF, COAT, WARM, MOON, ...STONE_LIT, ...WOOD_LIT, ...WATER_LIT, GLOW_VEIL],
}));
const down = createStepper([STONE, WATER, WOOD, PLASTER, ROOF, WARM]);   // a colour → n ramp steps darker/lighter

// ---- 2. LAYOUT + STACK. A collision grid (8 px tiles) gives the bake its surface fields; world 1.5 × the view.
/** @param {number} W @param {number} H */
function makeLayout(W, H) {
  const cols = Math.ceil((W * 1.5) / 8), rows = Math.ceil(H / 8);
  const ground = rows - Math.max(5, Math.round(rows * 0.16));
  const grid = [];
  for (let y = 0; y < rows; y++) grid.push((y >= ground ? '#' : '.').repeat(cols));
  const worldW = cols * 8, floorY = ground * 8;
  return {
    grid: parseGrid(grid), worldW, worldH: rows * 8, floorY,
    deck: px(10),                                               // the wet paving on top of the quay wall
    walkMin: Math.max(px(40), Math.round(W * 0.28)), walkMax: worldW - Math.round(W * 0.2),
    postA: Math.round(worldW * 0.33), postB: Math.round(worldW * 0.6),   // the two lamp posts (world px)
    crates: Math.round(worldW * 0.43), barrel: Math.round(worldW * 0.49),
    bench: Math.round(worldW * 0.75),
    bollards: [Math.round(worldW * 0.16), Math.round(worldW * 0.54), Math.round(worldW * 0.9)],
    grassL: px(14), grassR: Math.round(worldW * 0.83),
  };
}

const STACK = layerStack({
  planes: [{ name: 'mid', z: 0.8 }, { name: 'far', z: 0.92 }],  // parallax follows z
  near: 1,                                                       // one framing plane in front: 'fore'
  haze: { color: [0.05, 0.07, 0.115], near: [0.025, 0.03, 0.05], to: 0.6 },
});
const MID = STACK.planes[0], FAR = STACK.planes[1];

// ---- 3. SURFACES. Every mass is a SHAPE × a FORM × a MATERIAL through paintSurface.
/** @param {number[]} ramp @param {number} body @param {string} kind @param {number[]} cell @param {number} seed @param {Record<string, any>} [more] */
const stuff = (ramp, body, kind, cell, seed, more) => ({ ramp, body, pattern: patternOf(kind, { cell, seed }), wear: 0.25, seed, ...more });

/** A box: the front face-on, top and side as tilted planes (each face takes its own light).
 * @param {any} pb @param {number} x @param {number} y @param {number} w @param {number} h @param {number | undefined} z
 * @param {(body: number) => any} mat */
function paintBox(pb, x, y, w, h, z, mat) {
  const ex = Math.round(w * 0.3), ey = Math.round(w * 0.22), front = shapeRect(x, y, w, h);
  paintSurface(pb, front, formBevel(front, { width: 1 }), mat(4), { z });
  paintSurface(pb, shapePoly([x, y, x + w, y, x + w + ex, y - ey, x + ex, y - ey]),
    formPlane({ origin: [x, y], axes: [1, 0, -ex / w, ey / w], normal: [0, -0.8] }), mat(6), { z });
  paintSurface(pb, shapePoly([x + w, y, x + w + ex, y - ey, x + w + ex, y + h - ey, x + w, y + h]),
    formPlane({ origin: [x + w, y], axes: [ex / w, -ey / w, 0, 1], normal: [0.7, 0] }), mat(3), { z });
}

/** @param {ReturnType<typeof makeLayout>} L @param {number} seed @param {[number, number]} view */
function bake(L, seed, view) {
  /** @type {{ wl: number, midW: number, midH: number }} */ const midInfo = { wl: 0, midW: 0, midH: 0 };
  const baked = bakeScene({
    seed, view, grid: L.grid,
    layers: STACK.layers,
    stages: [
      {
        // FAR: a mountain ridge in its own layer px (rigid), a relief form for the moon to model; the moon itself.
        name: 'far', paint(ctx) {
          const F = ctx.layers.far, top = new Int16Array(F.w);
          for (let x = 0; x < F.w; x++) {
            const h = 0.36 + 0.2 * valueNoise((x * 0.009) / S.k, 0, seed) + 0.05 * valueNoise((x * 0.045) / S.k, 3, seed);
            top[x] = Math.round(F.h * (1 - h));
          }
          const ridge = shapeFn(0, 0, F.w, F.h, (x, y) => (y >= top[x] ? 1 : 0));
          paintSurface(F, ridge, formRelief({ shape: ridge, round: px(40), bumps: [[0.012 / S.k, S.len(14)], [0.04 / S.k, S.len(6)]], seed }),
            { ramp: STONE, body: 8, pattern: patternOf('grain', { cell: [px(56), px(5)], small: 0, seed: seed + 5 }), detail: FAR.detail, seed });
          // the moon: unlit (it keeps its own tone), emissive so it blooms
          const mx = Math.round(F.w * 0.2), my = Math.round(F.h * 0.15), mr = px(11);
          paintSurface(F, shapeEllipse(mx, my, mr, mr), formRound({ of: 'sphere', box: [mx - mr, my - mr, 2 * mr, 2 * mr] }),
            { ramp: MOON, body: 1, emis: 60, light: { unlit: true } }, { z: 0.95, shade: { light: [0.5, -0.4], steps: 1 } });
        },
      },
      {
        // MID: the far bank. A stone bank at the waterline, houses with lit windows, the river below them; the river
        // mirrors this plane in its own px (bakeReflection: rigid, it scrolls with the plane).
        name: 'mid', paint(ctx) {
          const M = ctx.layers.mid, detail = MID.detail, wl = Math.round(M.h * 0.6), bankH = px(7);
          Object.assign(midInfo, { wl, midW: M.w, midH: M.h });
          paintSurface(M, shapeRect(0, wl - bankH, M.w, bankH), formFlat({ origin: [0, wl - bankH] }),
            stuff(STONE, 6, 'courses', [px(16), px(5)], seed + 3, { detail }));
          for (let i = 0, x = px(2); x < M.w - px(8); i++) {
            const tall = hash1(i + 33, seed) < 0.25, w = (tall ? px(26) : px(34)) + Math.round(hash1(i, seed) * px(30)), h = (tall ? px(52) : px(18)) + Math.round(hash1(i + 20, seed) * px(22));
            const base = wl - bankH, top = base - h;
            // facade: face-on, boards or courses
            paintSurface(M, shapeRect(x, top, w, h), formFlat({ origin: [x, top] }),
              stuff(PLASTER, 3 + (i % 3), i % 2 ? 'boards' : 'courses', i % 2 ? [px(30), px(4)] : [px(12), px(5)], seed + i, { detail }));
            // roof: eave toward the viewer, a pitched plane with tile courses; sometimes a chimney
            const rh = Math.round(px(10) + hash1(i + 40, seed) * px(14)), over = px(3), inset = Math.round(rh * 0.5);
            paintSurface(M, shapePoly([x - over, top, x + w + over, top, x + w - inset, top - rh, x + inset, top - rh]),
              formPlane({ origin: [x, top - rh], pitch: 35 + Math.round(hash1(i + 50, seed) * 20) }),
              stuff(ROOF, 3 + (i % 2), 'tiles', [px(7), px(4)], seed + 60 + i, { detail }));
            if (hash1(i + 70, seed) < 0.5) {
              const cx = x + Math.round(w * (0.2 + 0.5 * hash1(i + 80, seed))), cw = px(6), ch = px(10);
              paintSurface(M, shapeRect(cx, top - rh - ch + px(4), cw, ch), formFlat(), stuff(STONE, 5, 'courses', [px(6), px(3)], seed + 90 + i, { detail }));
            }
            // windows: emissive panes that cluster by floor; glow without a light pool each (many small emitters)
            M.brush({ z: MID.z - 0.012, occ: 0 });
            windowGrid(M, x, top, w, h - px(3), { colors: [WARM[2], WARM[1]], dark: PLASTER[1], pw: px(3), ph: px(4), gx: px(9), gy: px(11), margin: px(6), lit: 0.4, dim: 0.4, emis: 70, emisGI: 0, seed: seed * 31 + i });
            M.brush({ z: MID.z });
            x += w + px(6) + Math.round(hash1(i + 9, seed) * px(26));
          }
          // the river: a surface that faces up, mostly mirror (reflect), keeps its own ramp under light (receive)
          paintSurface(M, shapeRect(0, wl, M.w, M.h - wl), formPlane({ pitch: 80 }),
            { ramp: WATER, body: 3, pattern: patternOf('streaks', { cell: [px(40), px(2)], along: 'u', seed: seed + 7 }), occ: 0, detail,
              light: { reflect: 0.85, receive: 0.35, gloss: 0.5 } });
          bakeReflection(M, M, { line: wl, x: 0, y: wl, w: M.w, h: M.h - wl, onMat: true, gap: 0.5, jitter: 1, row: 1, fade: 0.7, strength: 0.8, stretch: 0.8, emis: 0.8,
            tone: (c) => down(c, -4), seed });
          bakeOcclusion(M);
        },
      },
      {
        // PLAY PLANE: the quay. Its wall is stone courses (occ 255: it blocks lamps); its top is wet paving, a pitched
        // plane that mirrors what stands on it (reflect + low receive + gloss: the live reflection lands here).
        name: 'surface', paint(ctx) {
          const P = ctx.layers.surface, s = /** @type {NonNullable<typeof ctx.surface>} */ (ctx.surface);
          const body = shapeMask(s.solid, s.w, s.h);
          paintSurface(P, body, formRidged(formFlat({ origin: [0, L.floorY] }), { along: 'v', period: px(11), profile: 'step' }),
            stuff(STONE, 9, 'courses', [px(26), px(11)], seed + 1, { occ: 255 }), { z: Z.SURFACE });
          paintSurface(P, shapeRect(0, L.floorY, s.w, L.deck), formPlane({ origin: [0, L.floorY], pitch: 70 }),
            { ramp: STONE, body: 9, pattern: patternOf('tiles', { cell: [px(18), px(5)], seed: seed + 2 }), occ: 255, seed: seed + 2,
              light: { reflect: 0.55, receive: 0.6, gloss: 0.45 } }, { z: Z.SURFACE, ztest: false });
          // the curb: one lit edge course at the quay's lip
          paintSurface(P, shapeRect(0, L.floorY + L.deck, s.w, px(3)), formPlane({ pitch: 20 }), { ramp: STONE, body: 9, occ: 255 }, { z: Z.SURFACE, ztest: false });

          // bollards: short round posts at the edge, a cap on each (form casters: they keep their light and cast)
          for (const bx of L.bollards) {
            const bw = px(8), bh = px(11), box = [bx - (bw >> 1), L.floorY - bh, bw, bh];
            paintSurface(P, shapeRect(box[0], box[1], box[2], box[3]), formRound({ of: 'cylinder', box }), stuff(STONE, 4, 'none', [8, 8], seed, { occ: OCC_CAST }), { z: Z.PROP });
            const cap = [bx - (bw >> 1) - 1, L.floorY - bh - px(3), bw + 2, px(4)];
            paintSurface(P, shapeEllipse(bx, cap[1] + (cap[3] >> 1), cap[2] / 2, cap[3] / 2), formRound({ of: 'dome', box: cap }), stuff(STONE, 6, 'none', [8, 8], seed, { occ: OCC_CAST }), { z: Z.PROP - 0.01 });
          }
          // crates stacked by the first lamp, a barrel beside them: boards, form casters
          const slats = (/** @type {number} */ b, /** @type {number} */ sd) => stuff(WOOD, b, 'boards', [8, 8], sd, { occ: OCC_CAST, pattern: patternOf('boards', { cell: [px(6), px(40)], along: 'v', seed: sd }) });
          paintBox(P, L.crates, L.floorY - px(22), px(24), px(22), Z.PROP, (b) => slats(b, seed + 60 + b));
          paintBox(P, L.crates + px(5), L.floorY - px(22) - px(16), px(16), px(16), Z.PROP - 0.01, (b) => slats(b - 1, seed + 70 + b));
          const brl = [L.barrel, L.floorY - px(20), px(15), px(20)];
          const bulge = shapeFn(brl[0], brl[1], brl[2], brl[3], (x, y) => { const f = 0.82 + 0.18 * Math.sin(Math.PI * (y - brl[1] + 0.5) / brl[3]), c = brl[0] + brl[2] / 2; return Math.abs(x + 0.5 - c) <= (brl[2] / 2) * f ? 1 : 0; });
          paintSurface(P, bulge, formRidged(formRound({ of: 'cylinder', box: brl }), { along: 'u', period: px(7), profile: 'round' }),
            stuff(WOOD, 4, 'boards', [px(4), px(30)], seed + 80, { occ: OCC_CAST }), { z: Z.PROP });
          // a bench: boards seat and back on two dark legs (occ 0: light lands on it)
          const bx0 = L.bench, bw0 = px(46), seatY = L.floorY - px(11);
          P.brush({ z: Z.PROP + 0.02, occ: 0 });
          for (const lx of [bx0 + px(4), bx0 + bw0 - px(6)]) P.rect(lx, seatY, 2, L.floorY - seatY, STONE[2]);
          paintSurface(P, shapeRect(bx0, seatY - px(3), bw0, px(3)), formPlane({ pitch: 60 }), stuff(WOOD, 5, 'boards', [px(30), px(2)], seed + 90, { occ: 0 }), { z: Z.PROP });
          paintSurface(P, shapeRect(bx0 + px(2), seatY - px(14), bw0 - px(4), px(7)), formRidged(formFlat(), { along: 'v', period: px(3), profile: 'round' }),
            stuff(WOOD, 4, 'boards', [px(30), px(3)], seed + 91, { occ: 0 }), { z: Z.PROP + 0.01 });
          P.brush({ z: Z.SURFACE, occ: 255 });
        },
      },
      {
        // LAMP POSTS: post A carries a steady lamp head; post B a bracket that a lantern hangs from (section 5).
        name: 'lamps', paint(ctx) {
          const P = ctx.layers.surface, y = L.floorY;
          P.brush({ z: Z.PROP, occ: 0 });                        // fixtures occ 0, or a post casts a black wedge
          for (const x of [L.postA, L.postB]) {
            const box = [x - 2, y - px(66), 4, px(66)];
            paintSurface(P, shapeRect(box[0], box[1], box[2], box[3]), formRound({ of: 'cylinder', box }), stuff(STONE, 3, 'none', [8, 8], seed, { occ: 0 }), { z: Z.PROP });
            P.brush({ z: Z.PROP - 0.01, occ: 0 }); P.rect(x - 4, y - px(6), 8, px(6), STONE[4]);   // a foot
          }
          // post A: the lamp head (a small housing, emissive glass under it)
          const ax = L.postA, ay = y - px(66);
          paintBox(P, ax - px(6), ay - px(7), px(12), px(5), Z.PROP - 0.02, (b) => stuff(STONE, b - 1, 'none', [8, 8], seed, { occ: 0 }));
          P.brush({ z: Z.PROP - 0.02, occ: 0, emis: 230 }); P.rect(ax - px(4), ay - px(2), px(8), px(4), WARM[3]);
          // post B: a bracket arm to the right
          P.brush({ z: Z.PROP, occ: 0, emis: 0 }); P.rect(L.postB, y - px(64), px(22), 2, STONE[4]);
          P.rect(L.postB + 2, y - px(60), px(8), 1, STONE[3]);
          P.brush({ z: Z.SURFACE, occ: 255, emis: 0 });
          bakeOcclusion(P);
        },
      },
      {
        // FRAMING INK in front of everything: one flat silhouette per bottom corner, stepped like reed clumps.
        name: 'fore', paint(ctx) {
          const N = ctx.layers.fore, w = Math.round(N.w * 0.1), tall = Math.round(N.h * 0.24);
          for (const [x0, x1] of [[-4, w], [N.w + 4, N.w - w]]) {
            const wedge = shapePoly([x0, N.h, x0, N.h - tall, (x0 + x1) / 2, N.h - tall * 0.55, x1, N.h - px(8), x1, N.h]);
            shapeFill(N, shapeEdge(wedge, { kind: 'step', sides: 'top', amp: px(12), cell: px(6), seed }), STONE[0]);
          }
        },
      },
    ],
  });
  return { baked, midInfo };
}

// ---- 4. LIGHT. Colours are linear rgb. A cold moon from the upper left, low fill, warm lamps, glowing windows.
const KEY = keyLight({ azimuth: 128, elevation: 40, color: [0.52, 0.64, 0.92], intensity: 0.6 });
const ENV = withUrlEnv(STACK.apply(mergeEnv({
  palette: 'riverside',
  sky: { top: [0.004, 0.006, 0.014], bottom: [0.03, 0.045, 0.08] },
  ambient: { near: [0.085, 0.095, 0.13], far: [0.13, 0.16, 0.23] },
  sun: { cast: { floor: 0.3, floorFar: 0.6 } },
  gi: { sky: [0.025, 0.035, 0.055], skyBelow: 0.15, emissiveGain: 1.6 },
  rim: { plane: true, width: 1, color: [0.5, 0.6, 0.86], gain: 0.8 },
  areas: [],                                                   // life.areas(env) writes the lamps' spill here
  bloom: { threshold: 0.85, intensity: 1.3, radius: S.len(7), halo: 0, quant: 0.05, emissive: 0.3, glow: { gain: 0.7, radius: S.len(4), window: S.len(6) } },
  lights: { wobble: 0.2, dither: 0.02 },
  grade: { dither: 0.04, ditherFar: 0 },
  frame: [0.008, 0.01, 0.018], toe: [0.012, 0.014, 0.024, 5], actorLight: [0.1, 0.11, 0.15],
  litClamp: 0.6, emissiveGain: 0.6,
}, KEY)));

// ---- 5. MOTION + the living scene: one wind, one life manager; all simulation in step(dt) so time(t) replays it.
const AH = px(26), ACTOR_H = AH >= 20 && AH < FACE_MIN_H ? FACE_MIN_H : AH;
const ACTOR = createHero({ H: ACTOR_H, skin: STONE.slice(13, 18), top: COAT, legs: STONE.slice(1, 6),
  hair: STONE.slice(1, 5), brow: STONE[1], outline: STONE[0], head: 0.32, z: Z.ACTOR, name: 'actor',
  face: true, states: { runSpeed: S.len(60) }, cloth: { joint: 'neck', ramp: ROOF, n: 7 },
  ground: () => FLOOR_Y });
let FLOOR_Y = 0;
const HEAD = new Float64Array(2);

const BRIDGE = {
  turn: { puff: [px(26), S.len(60), 0.3], burst: ['splash', 5, -90] },
  step: { disturb: [px(8), S.len(60)] },
  'lamp:lit': { burst: ['sparks', 5, -90] },
  'lamp:out': { puff: [px(30), S.len(40), 0.5] },
};

/** @param {ReturnType<typeof makeLayout>} L @param {ReturnType<typeof bake>} B @param {number} seed
 * @param {number} W @param {number} H @param {any} events @param {string} weather */
function createWorld(L, B, seed, W, H, events, weather) {
  const wind = createWind({ x: S.len(12), gust: S.len(18), seed });
  const ps = createParticles({ capacity: 512, seed });
  const emit = defineEmitters(ps, { splash: { colors: [STONE[12], STONE[9]] }, sparks: { colors: [WARM[3], WARM[2], WARM[1]] } });
  const col = createCollider({ tilemap: createTilemap(L.grid, { walls: false }), rects: [] });
  const life = createLife({ wind, particles: ps, events, collider: col, emit, view: [W, H], seed });
  const mid = B.baked.buffers.mid, wl = B.midInfo.wl;
  const air = life.add(createField('wind', { amp: px(3) }));
  // the river's swell on the mid plane: its mirrored rows slide in whole px, held steps (rigid: the plane's own px)
  const swell = life.add(createField('wave', { amp: px(2), length: px(60), speed: S.len(10) }));
  const river = life.add(createWarp({ layer: mid, name: 'mid', x: 0, y: wl + 1, w: B.midInfo.midW, h: B.midInfo.midH - wl - 1,
    field: swell, axis: 'rows', pin: 'top', amp: px(2), gain: 1, plane: MID }));
  // a boat with a lantern crossing the river on the mid plane (its lamp is glass and spill only behind the play plane)
  const boat = life.add(createDrifter({ x: -px(40), y: wl + px(5), dx: B.midInfo.midW + px(80), speed: S.len(6), mode: 'ping', phase: 0.35,
    shape: 'hull', w: px(30), h: px(7), colors: WOOD.slice(0, 6), bob: { amp: 1, period: 3 }, plane: MID, pad: px(20) }));
  boat.carry(createLamp({ x: 0, y: 0, color: LAMP_COLOR, radius: px(28), intensity: 0.8, model: 'flame', fixture: 'lantern', palette: WARM }), px(6), -px(9));
  // the wet paving mirrors what stands on the quay (lamps, posts, the walker), its rows moved by the wind field
  const mirror = life.add(createReflection({ line: L.floorY, x: 0, y: L.floorY, w: L.worldW, h: L.deck, onMat: true, field: air, alpha: 0.7, fade: 0.5, seed }));
  life.add(createBlades({ x: L.grassL, y: L.floorY, w: px(70), colors: STONE.slice(5, 11), preset: 'reeds', seed }));
  life.add(createBlades({ x: L.grassR, y: L.floorY, w: px(50), colors: STONE.slice(5, 11), preset: 'grass', seed: seed + 1 }));
  // a string of bulbs between the posts, swaying in the shared wind
  life.add(createSpan({ x0: L.postA + 2, y0: L.floorY - px(62), x1: L.postB, y1: L.floorY - px(62), sag: px(14), preset: 'bulbs',
    colors: STONE.slice(1, 5), riders: Array.from({ length: 11 }, (_, k) => ({ u: (k + 1) / 12, kind: 'bulb', len: 2, color: WARM[2], emissive: 120 })) }));
  // lamp A: steady; lantern on post B kindles when the walker comes near, its spill lands on the planes behind
  const post = life.add(createLamp({ x: L.postA, y: L.floorY - px(66), color: LAMP_COLOR, intensity: 1.5, radius: px(120),
    model: 'steady', important: true, name: 'lamp' }));
  const lantern = life.add(createHanger({ x: L.postB + px(18), y: L.floorY - px(63), len: px(10), preset: 'lantern', colors: [STONE[2], STONE[4], STONE[6], WARM[2]],
    light: { color: LAMP_COLOR, radius: px(90), model: 'flame', lit: false, proximity: { radius: px(70), hold: 3 } } }));
  if (weather) life.add(createWeather(ps, { kind: weather, view: [W, H], colors: [STONE[14], STONE[11]], seed }));
  life.add(createCloudDrift({ x: 0, y: Math.round(H * 0.04), w: W * 2, h: Math.round(H * 0.2), count: 12, speed: S.len(6), kind: 'mix', size: [px(26), px(64)],
    colors: [STONE[2], STONE[3], STONE[4]], plane: FAR, seed }));
  const bridge = bridgeLife(events, life, BRIDGE);
  const dispose = () => { bridge.dispose(); river.remove(); };
  return { wind, ps, col, life, mirror, post, lantern, dispose };
}

/** @param {ReturnType<typeof makeLayout>} L @param {ReturnType<typeof bake>} B @param {any} app */
function createSim(L, B, app) {
  const W = app.width, H = app.height, seed = app.seed;
  const wp = String(app.param('weather', 'rain')), weather = wp === 'none' || wp === '0' ? '' : wp;
  FLOOR_Y = L.floorY;
  const EV = { x: 0, y: 0, dir: 1 };
  const sim = {
    x: 0, y: 0, vx: 0, vy: 0, dir: 1, phase: 0, foot: 0,
    anim: { x: 0, y: 0, vx: 0, vy: 0, facing: 1, grounded: true },
    world: /** @type {ReturnType<typeof createWorld>} */ (/** @type {any} */ (null)),
    cam: createCamera({ viewW: W, viewH: H, seed }),
    focus: { x: 0, y: 0, w: px(8), h: ACTOR_H + 2, vx: 0, onGround: true },
    aim() { sim.focus.x = sim.x - sim.focus.w / 2; sim.focus.y = L.floorY - sim.focus.h; sim.focus.vx = sim.vx; return sim.focus; },
    reset() {
      sim.x = L.walkMin; sim.y = sim.vx = sim.vy = 0; sim.dir = 1; sim.phase = 0; sim.foot = 0;
      ACTOR.reset(sim.x, L.floorY, 1); sim.pose(0);
      if (sim.world) sim.world.dispose();
      ENV.areas.length = 0;
      sim.world = createWorld(L, B, seed, W, H, app.events, weather);
      sim.cam.setScene({ pxW: L.worldW, pxH: L.worldH });
      sim.cam.snap(sim.aim());
    },
    /** @param {string} type */
    fact(type) { EV.x = sim.x; EV.y = L.floorY - 1; EV.dir = sim.dir; app.events.emit(type, EV); },
    /** @param {number} dt @param {any} input @param {any} [audio] */
    step(dt, input, audio) {
      const { life, ps, col, wind } = sim.world;
      const steer = input ? input.axisX() : 0;
      let want = steer !== 0 ? steer : sim.dir;
      if (!steer && (sim.x <= L.walkMin || sim.x >= L.walkMax)) want = sim.x <= L.walkMin ? 1 : -1;
      if (want !== sim.dir) {
        sim.dir = want; if (sim.y === 0) sim.vy = S.len(-150);
        sim.fact('turn');
        if (audio) audio.play('step', { x: sim.x, y: L.floorY, gain: 0.4 });
      }
      sim.vx = dampTo(sim.vx, sim.dir * S.len(44), 8, dt);
      sim.x = clamp(sim.x + sim.vx * dt, L.walkMin, L.walkMax);
      if (sim.vy !== 0 || sim.y < 0) { sim.vy += S.len(720) * dt; sim.y = Math.min(0, sim.y + sim.vy * dt); if (sim.y === 0) sim.vy = 0; }
      sim.phase += (Math.abs(sim.vx) * dt * 0.22) / S.k;
      const foot = Math.floor(sim.phase * 0.5 / Math.PI);
      if (foot !== sim.foot) { sim.foot = foot; sim.fact('step'); }
      sim.pose(dt, wind.sample);
      life.actor(sim.aim(), sim.vx, 0);
      life.update(dt, sim.cam);
      ps.update(dt, col, wind.sample);
      sim.cam.update(dt, sim.aim());
    },
    /** @param {number} dt @param {any} [windFn] */
    pose(dt, windFn) {
      const A = sim.anim, R = ACTOR.R;
      A.x = sim.x; A.y = L.floorY + sim.y; A.vx = sim.vx; A.vy = sim.vy; A.facing = sim.dir; A.grounded = sim.y === 0 && sim.vy === 0;
      if (dt > 0) ACTOR.update(dt, A, windFn);
      R.at(R.J.headU, R.J.headV + R.J.headR, HEAD);
    },
    headY() { return L.floorY + sim.y + HEAD[1]; },
    /** @param {any} r renderer */
    draw(r) {
      const { life, ps, mirror, post, lantern } = sim.world;
      life.draw(r.batch, 0, r.camera);
      ACTOR.draw(r);
      life.draw(r.batch, 1);
      ps.drawInto(r.batch, r.fx);
      mirror.light(post.x, post.y, LAMP_HEX, px(120));            // each lamp's streak in the wet paving
      if (lantern.lamp && lantern.lamp.lit !== false) mirror.light(L.postB + px(18), L.floorY - px(48), LAMP_HEX, px(90));
      life.drawFx(r.fx);
      life.lights(r);
      life.areas(ENV);
    },
  };
  sim.reset();
  return sim;
}

// ---- 6. The scene and the app.
const theme = createUiTheme();
let lifeStats = () => /** @type {any} */ (null);

/** @param {any} app */
function riverScene(app) {
  const W = app.width, H = app.height, L = makeLayout(W, H);
  const B = bake(L, app.seed, [W, H]);
  const sim = createSim(L, B, app);
  lifeStats = () => sim.world.life.stats;
  return {
    camera: sim.cam,
    enter() {
      app.renderer?.setEnvironment(ENV);
      app.renderer?.preloadPalette('riverside');
      app.setLayers(B.baked);
    },
    update(/** @type {number} */ dt) { sim.step(dt, app.input, app.audio); },
    time(/** @type {number} */ t) {
      sim.reset();
      for (let i = 0, n = Math.round(t / STEP); i < n; i++) sim.step(STEP, null);
    },
    render(/** @type {any} */ r) { sim.draw(r); },
    drawUi(/** @type {any} */ ui) {
      panel(ui, 6, 6, 98, 15, theme.panels.tag);
      uiText(ui, 'RIVERSIDE NIGHT', 11, 9, theme);
    },
    inspect() { return { x: sim.x, y: sim.y, vx: sim.vx, dir: sim.dir, pose: ACTOR.states.state, particles: sim.world.ps.count, life: { ...sim.world.life.stats } }; },
    boxes() { const f = sim.aim(); return [{ name: 'actor', role: 'hero', state: ACTOR.states.state, x: f.x - 2, y: sim.headY() - 4, w: f.w + 4, h: L.floorY - sim.headY() + 4 }]; },
  };
}

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
const app = await createApp({
  canvas, ...FRAME, seed: 1,
  scenes: { river: riverScene },
  initial: 'river',
  input: { preset: 'platformer' },
  rendererOptions: { depth: STACK.depth },
  audio: { manifest: {}, storageKey: 'riverside.audio' },
});
if (/** @type {any} */ (globalThis).__px) /** @type {any} */ (globalThis).__px.life = () => lifeStats();
app.start();
// Opened on its own: take the keys at once. Inside the landing page's iframe: wait for a click, so the parent page
// keeps its own scrolling and focus.
if (window.top === window) canvas.focus();
else canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
