// 스튜디오 효과음 Worker. _build/build.mjs 가 엔진의 src/hosts/ 에 복사해 esbuild 로 sfx/worker.js 한 파일로 묶는다.
// anidoodle 효과음 키트(renderSfx)만 쓴다: 녹음 파일 없이 (kind, variant, seed, 옵션) 으로 소리를 합성하고,
// 같은 큐는 언제 합성해도 같은 샘플이다. 페이지가 보낸 순서(지금 프레임 이후의 큐부터)대로 하나씩 합성해서
// 돌려보내고, 새 요청이 오면 하던 일을 버린다 (필름을 바꾸거나 다른 프레임으로 옮긴 경우).
import { renderSfx, type SfxKind } from "../canvas-core/music/sfxKit";

type Cue = {
  i: number;
  f: number;
  k: SfxKind;
  v: string;
  s: number;
  l?: number;
  p?: number;
  g?: number;
  d?: 1 | -1;
};
type Job = { film: string; fps: number; sr: number; cues: Cue[] };

let gen = 0;
const post = (m: unknown, t: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Job>) => {
  const { film, fps, sr, cues } = e.data;
  const mine = ++gen;
  for (const c of cues) {
    await new Promise((r) => setTimeout(r, 0)); // 새 요청(onmessage)이 끼어들 틈
    if (mine !== gen) return;
    const t0 = performance.now();
    const s = renderSfx(
      c.k,
      {
        variant: c.v,
        seed: c.s,
        lengthS: c.l,
        pitch: c.p,
        gainDb: c.g,
        dir: c.d,
        sfxVersion: 2,
      },
      sr,
    );
    // L 과 R 이 한 버퍼를 나눠 쓸 수 있어 복사본을 넘긴다
    const L = new Float32Array(s.L),
      R = new Float32Array(s.R);
    post(
      {
        film,
        i: c.i,
        at: c.f / fps - s.hit / sr,
        L,
        R,
        ms: performance.now() - t0,
      },
      [L.buffer, R.buffer],
    );
  }
  if (mine === gen) post({ film, done: true });
};
