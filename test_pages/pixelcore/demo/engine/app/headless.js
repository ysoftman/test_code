// @ts-check
// A renderer stand-in for running a pixelcore app WITHOUT a GPU (Node, tests, scripts/node-run.mjs): every scene
// member runs (enter bakes, update simulates, render and drawUi are called) but nothing is drawn.
//
//   const app = await createApp({ renderer: createNullRenderer(640, 360), scenes, initial });   // explicit
//   globalThis.__PX_NODE_RUN__ = true   // or: createApp() picks it by itself when no renderer / canvas can exist
//
// Known members behave (begin/end keep camera and time, stats is an object, lightPending is false, capture returns
// null); any other member or chained call (r.batch.style(S).capsule(...), r.fx.veil(...), r.ui.rect(...)) is a no-op
// that returns a chainable stub, so drawing code needs no `if (headless)` branches. Reads of unknown numeric fields
// give 0 when used as numbers.

import { frameScale } from '../core/scale.js';

/** A no-op that returns itself for any property or call, and 0 as a number / '' as a string. */
function makeChain() {
  /** @type {any} */
  let chain;
  const target = function () {};
  chain = new Proxy(target, {
    get(_t, k) {
      if (k === Symbol.toPrimitive) return (/** @type {string} */ hint) => (hint === 'string' ? '' : 0);
      if (k === 'then') return undefined;              // never look like a Promise
      if (k === 'length') return 0;
      return chain;
    },
    apply() { return chain; },
    set() { return true; },
  });
  return chain;
}

/**
 * @param {number} [width] @param {number} [height]
 * @returns {any}
 */
export function createNullRenderer(width = frameScale().w, height = frameScale().h) {
  const chain = makeChain();
  const known = {
    headless: true,
    width, height,
    time: 0,
    camera: { x: 0, y: 0 },
    stats: { drawCalls: 0, lights: 0 },
    lightPending: false, skyPending: false, layersPending: false, contextLost: false,
    debugView: 'final',
    /** @type {any[]} */
    layers: [],
    env: /** @type {any} */ (null),
    batch: chain, fx: chain, ui: chain,
    /** @param {{ x: number, y: number }} cam @param {number} [t] */
    begin(cam, t) { known.camera.x = cam ? cam.x : 0; known.camera.y = cam ? cam.y : 0; if (t !== undefined) known.time = t; },
    end() {},
    /** @param {any[]} layers */
    setLayers(layers) { known.layers = layers; },
    /** @param {any} env */
    setEnvironment(env) { known.env = env; },
    preloadPalette() {},
    addLight() {},
    finishLight() {}, finishSky() {}, settle() {},
    capture() { return null; },
    captureDataURL() { return null; },
    setScreenShake() {},
    clientToView(/** @type {number} */ x, /** @type {number} */ y) { return { x, y }; },
    dispose() {},
  };
  return new Proxy(known, {
    get(t, k) { return k in t ? /** @type {any} */ (t)[k] : chain; },
  });
}
