// 그려지는 필름 33개의 효과음 큐 시트를 만든다. build.mjs 가 부른다 (배포하지 않는 작업용 코드).
//
// 그려지는 필름에는 소리가 없다. 그래서 필름을 한 프레임씩 그려 바뀐 픽셀의 양(a) · 채도(c) · 가로
// 위치(x)를 재고(activity), 그 곡선에서 획이 그어지는 구간과 정점을 찾아 anidoodle 효과음 키트
// (engine/src/canvas-core/music/sfxKit.ts)의 큐로 바꾼다. 소리 자체는 페이지에서 키트가 합성한다.
//
//   bed      활동 구간을 0.7–1.5 초 조각으로 나눠 조각마다 지속음 하나 (scratch: lengthS = 조각 길이)
//   peak     활동 정점마다 한 번 (gap 초 안에서는 가장 큰 정점만): 블록이 놓이고, 종이가 앉고, 판이 찍힌다
//   cadence  활동이 있는 동안 every 초마다 한 번: 점묘 펜이 찍고, 픽셀이 한 칸씩 놓인다
//   start    활동 구간이 시작할 때 한 번: 목판 · 리소 판 하나를 새로 찍기 시작한다
//
// 채도가 높은 조각은 그 화풍의 color 소리를 쓴다 (연필 밑그림 위의 수채 번짐, 먹 그림 끝의 붉은 낙관).
// 모든 값은 활동 곡선과 화풍 id 로 정해지는 시드에서 나오므로, 같은 필름은 언제 다시 만들어도 같은 큐다.

// 소리 하나: 키트의 kind · variant 와 옵션 (pitch 반음, gainDb 는 키트 기준 음량에 더하는 값)
const S = {
  pencil: { mode: "bed", k: "scratch", v: "pencil" },
  crayon: { mode: "bed", k: "scratch", v: "pencil", p: -4 },
  charcoal: { mode: "bed", k: "scratch", v: "pencil", p: -3 },
  chalk: { mode: "bed", k: "scratch", v: "pencil", p: -6, g: 1 },
  nib: { mode: "bed", k: "scratch", v: "nib" },
  ballpoint: { mode: "bed", k: "scratch", v: "nib", p: -3 },
  burin: { mode: "bed", k: "scratch", v: "nib", p: 2 },
  knife: { mode: "bed", k: "scratch", v: "nib", p: 3, g: 1 },
  marker: { mode: "bed", k: "scratch", v: "marker" },
  brush: { mode: "bed", k: "scratch", v: "marker", p: -7, g: -3 },
  glaze: { mode: "bed", k: "scratch", v: "marker", p: -8, g: -5 },
  sumi: { mode: "bed", k: "scratch", v: "marker", p: -9, g: -2 },
  baren: { mode: "bed", k: "scratch", v: "marker", p: -10, g: -5 },
  wash: { mode: "peak", k: "ink", v: "bloom", gap: 1.1, g: -6 },
  seal: { mode: "peak", k: "press", v: "soft", gap: 2 },
  paper: { mode: "peak", k: "paper", v: "slide", gap: 0.5, l: 0.4 },
  press: { mode: "peak", k: "press", v: "thock", gap: 0.3, g: -3 },
  block: { mode: "start", k: "press", v: "thock", gap: 1 },
  feed: { mode: "start", k: "paper", v: "slide", gap: 1, l: 0.45 },
  drum: { mode: "cadence", k: "tap", v: "tock", every: 0.42, g: -6 },
  pop: { mode: "peak", k: "pop", v: "tiny", gap: 0.3 },
  brick: { mode: "peak", k: "brick", v: "snap", gap: 0.3 },
  stitch: { mode: "cadence", k: "thread", v: "stitch", every: 0.45, g: -2 },
  dot: { mode: "cadence", k: "tick", v: "soft", every: 0.08 },
  cell: { mode: "cadence", k: "tick", v: "soft", every: 0.07, g: -2 },
};

// 화풍 → 소리. line 은 기본, color 는 채도가 높은 조각, extra 는 함께 까는 소리 (styles.json 의 medium 을 보고 골랐다)
export const STYLE_SFX = {
  balloon: { line: "crayon", ko: "왁스 크레용" },
  blueprint: { line: "nib", ko: "괘선 펜" },
  brokenColour: { line: "brush", ko: "유화 붓" },
  charcoalErasure: { line: "charcoal", ko: "목탄" },
  colouredPencil: { line: "pencil", ko: "색연필" },
  dreamGlaze: { line: "glaze", ko: "부드러운 붓" },
  embroidery: { line: "stitch", ko: "바늘과 실" },
  flatVector: { line: "pop", ko: "패스가 닫히며 채워지는 면" },
  folkTale: { line: "pencil", color: "wash", ko: "연필 밑그림 + 물감" },
  fox: { line: "paper", ko: "찢은 종이 조각" },
  halftone: { line: "press", ko: "윤전기" },
  isometric: { line: "pop", ko: "벡터 면" },
  koi: { line: "marker", ko: "마커" },
  lighthouse: { line: "drum", extra: "feed", ko: "리소 드럼 + 급지" },
  lowPoly: { line: "pop", ko: "삼각형 면" },
  mellan: { line: "burin", ko: "조각칼 한 줄" },
  midCentury: { line: "brush", ko: "마른 붓" },
  moonPhases: { line: "chalk", ko: "분필" },
  paintedOil: { line: "brush", ko: "유화 붓" },
  paperCraft: { line: "paper", ko: "오린 종이" },
  pixelArt: { line: "cell", ko: "픽셀 한 칸" },
  pocketWatch: { line: "ballpoint", ko: "볼펜" },
  ranunculus: { line: "pencil", color: "wash", ko: "연필 + 수채 번짐" },
  rubberHose: { line: "nib", color: "brush", ko: "잉크 펜 + 셀 뒷면 칠" },
  scrapbook: { line: "nib", color: "paper", ko: "펜 + 붙이는 카드" },
  scratchboard: { line: "knife", ko: "긁는 칼" },
  stipple: { line: "dot", ko: "점 찍는 펜" },
  storybook: { line: "pencil", color: "wash", ko: "연필 + 수채 번짐" },
  sumiE: { line: "sumi", color: "seal", ko: "먹 붓 + 낙관" },
  toyBrick: { line: "brick", ko: "블록 끼우기" },
  woodcut: { line: "baren", extra: "block", ko: "바렌 문지르기 + 판 찍기" },
  wren: { line: "nib", color: "wash", ko: "펜 + 담채 번짐" },
  mukmae: { line: "sumi", color: "seal", ko: "먹 붓 + 낙관" },
  ysoftman: { line: "pencil", color: "wash", ko: "연필 + 수채 번짐" },
};

const mulberry = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (s) => {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};
const COLOR_CHROMA = 0.22;

/** act = { fps, frames, a[], c[], x[] } (activity.mjs 와 같은 모양). 반환: 키트 큐 목록과 요약 */
export const cuesFor = (id, act) => {
  const map = STYLE_SFX[id];
  if (!map) throw new Error(`STYLE_SFX 에 ${id} 가 없다 (새 화풍이 추가됐다)`);
  const { fps, frames: N, a, c, x } = act;
  const rnd = mulberry(hash(id));
  const nz = a.filter((v) => v > 0).sort((p, q) => p - q);
  const p95 = nz[Math.floor(nz.length * 0.95)] ?? 1;
  const med = nz[Math.floor(nz.length * 0.5)] ?? 1;
  // 가는 선만 남는 뒷부분(세부 묘사)도 들리게, 기준은 큰 면이 칠해지는 순간(p95)과 중간값 중 낮은 쪽에 둔다
  const floor = Math.max(1e-5, Math.min(0.04 * p95, 0.25 * med));
  const sm = a.map(
    (_, i) =>
      (a[i - 1] ?? a[i]) * 0.25 + a[i] * 0.5 + (a[i + 1] ?? a[i]) * 0.25,
  );
  const on = sm.map((v) => v > floor);
  // 활동 구간: 5 프레임 이하의 빈틈은 이어 붙인다 (획과 획 사이에 펜을 드는 짧은 틈)
  const segs = [];
  for (let i = 0; i < N; i++) {
    if (!on[i]) continue;
    const last = segs.at(-1);
    if (last && i - last[1] <= 6) last[1] = i;
    else segs.push([i, i]);
  }
  const gainOf = (lo, hi) => {
    let s = 0;
    for (let i = lo; i <= hi; i++) s += sm[i];
    const r = s / (hi - lo + 1) / p95;
    return (
      Math.round(
        Math.max(-10, Math.min(1, 7 * Math.log10(Math.max(r, 1e-3)))) * 10,
      ) / 10
    );
  };
  const chromaOf = (lo, hi) => {
    let w = 0,
      s = 0;
    for (let i = lo; i <= hi; i++) ((w += a[i]), (s += a[i] * c[i]));
    return w ? s / w : 0;
  };
  const cues = [];
  const push = (f, snd, extra = {}) => {
    const sp = S[snd];
    const cue = { f, k: sp.k, v: sp.v, s: hash(`${id}:${snd}:${f}`) % 1000003 };
    const g = (sp.g ?? 0) + (extra.g ?? 0);
    if (g) cue.g = Math.round(g * 10) / 10;
    if (sp.p) cue.p = sp.p;
    const l = extra.l ?? sp.l;
    if (l) cue.l = Math.round(l * 100) / 100;
    if (extra.d) cue.d = extra.d;
    cue.n = snd;
    cues.push(cue);
  };
  const pick = (lo, hi) =>
    map.color && chromaOf(lo, hi) >= COLOR_CHROMA ? map.color : map.line;

  for (const role of ["line", "extra"]) {
    const base = map[role];
    if (!base) continue;
    const mode = S[base].mode;
    if (mode === "bed") {
      for (const [lo, hi] of segs) {
        let i = lo;
        while (i <= hi) {
          let len = Math.round((0.7 + 0.8 * rnd()) * fps);
          if (hi - (i + len) < 0.35 * fps) len = hi - i + 1;
          const j = Math.min(hi, i + len - 1);
          const snd = role === "line" ? pick(i, j) : base;
          if (S[snd].mode === "bed") {
            if (j - i >= 3)
              push(i, snd, {
                l: Math.max(0.15, (j - i + 1) / fps + 0.05),
                g: gainOf(i, j),
                d: x[j] >= x[i] ? 1 : -1,
              });
          } else if (
            !cues.some(
              (q) => q.n === snd && Math.abs(q.f - i) < S[snd].gap * fps,
            )
          ) {
            // 채도가 높은 조각이 정점형 소리면 (번짐 · 낙관) 그 조각의 가장 큰 프레임에 한 번
            let m = i;
            for (let q = i; q <= j; q++) if (sm[q] > sm[m]) m = q;
            push(m, snd, { g: Math.min(0, gainOf(i, j) / 2) });
          }
          i = j + 1;
        }
      }
    } else if (mode === "peak") {
      const gap = Math.round(S[base].gap * fps);
      const peaks = [];
      for (let i = 1; i < N - 1; i++)
        if (on[i] && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1]) peaks.push(i);
      peaks.sort((p, q) => sm[q] - sm[p]);
      const keep = [];
      for (const p of peaks)
        if (keep.every((q) => Math.abs(q - p) >= gap)) keep.push(p);
      const pre = Math.ceil((S[base].l ?? 0) * fps);
      for (const p of keep.sort((u, v) => u - v)) {
        if (p < pre) continue;
        const snd =
          role === "line"
            ? pick(Math.max(0, p - 2), Math.min(N - 1, p + 2))
            : base;
        push(p, snd, {
          g: gainOf(Math.max(0, p - 2), Math.min(N - 1, p + 2)) / 2,
        });
      }
    } else if (mode === "cadence") {
      const step = S[base].every * fps;
      for (const [lo, hi] of segs)
        for (let t = lo; t <= hi; t += step) {
          const f = Math.round(t);
          push(f, base, {
            g: gainOf(Math.max(lo, f - 1), Math.min(hi, f + 1)) / 2,
          });
        }
    } else if (mode === "start") {
      const gap = S[base].gap * fps,
        pre = Math.ceil((S[base].l ?? 0) * fps);
      let last = -1e9;
      for (const [lo, hi] of segs) {
        if (hi - lo < 10 || lo - last < gap || lo < pre) continue;
        push(lo, base);
        last = lo;
      }
    }
  }
  cues.sort((p, q) => p.f - q.f || p.k.localeCompare(q.k));
  const count = {};
  for (const q of cues)
    count[`${q.k}:${q.v}`] = (count[`${q.k}:${q.v}`] ?? 0) + 1;
  for (const q of cues) delete q.n;
  return { ko: map.ko, count, cues };
};

// 필름 하나의 큐를 전부 합성해 겹쳐 보고 (M = 엔진의 renderSfx · loudness 번들), 페이지에서 걸 게인을 정한다.
// 키트의 큐마다 음량은 맞춰져 있지만 효과음만 있는 믹스는 -22~-34 LUFS 로 작다. 엔진의 mixSfx 는 마지막에
// 믹스 전체를 라우드니스 목표에 맞추는데, 페이지는 큐를 하나씩 예약하므로 그 몫을 여기서 게인 하나로 낸다.
// 목표 -20 LUFS, 피크는 -1 dBFS 를 4 dB 넘는 데까지만 (넘는 봉우리는 페이지의 리미터가 누른다).
export const TARGET_LUFS = -20;
export const levelFor = (M, cues, fps, frames, sr = 32000) => {
  const n = Math.round((frames / fps + 1) * sr);
  const L = new Float32Array(n),
    R = new Float32Array(n);
  for (const c of cues) {
    const x = M.renderSfx(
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
    const at = Math.round((c.f / fps) * sr) - x.hit;
    for (let i = Math.max(0, -at); i < x.L.length && at + i < n; i++) {
      L[at + i] += x.L[i];
      R[at + i] += x.R[i];
    }
  }
  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  const peak = 20 * Math.log10(Math.max(pk, 1e-9)),
    lufs = M.loudness([L, R], sr).integrated;
  const gain = Math.min(TARGET_LUFS - lufs, -1 - peak + 4);
  return {
    lufs: Math.round(lufs * 10) / 10,
    peak: Math.round(peak * 10) / 10,
    gain: Math.round(gain * 10) / 10,
  };
};
