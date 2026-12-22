// anidoodle 데모 페이지의 산출물을 원본 엔진으로 다시 만든다. 배포하지 않는 작업용 스크립트다.
//
//   git clone https://github.com/alexgreensh/anidoodle /tmp/anidoodle
//   (cd /tmp/anidoodle/skills/anidoodle/engine && bun install)
//   node test_pages/anidoodle/_build/build.mjs /tmp/anidoodle/skills/anidoodle/engine
//
// 하는 일 (엔진 도구는 작업 디렉터리를 기준으로 src/ 를 찾으므로 엔진 디렉터리로 chdir 한다)
//   1. src/mukmae.ts · src/page-mukmae.ts 를 엔진의 src/canvas-core · src/hosts 에 복사
//   2. 32개 화풍의 그려지는 필름 + mukmae 를 tools/build-page.mjs 로 HTML 한 파일씩 → films/<id>.html
//      신문 망점(halftone)은 점을 나눠 칠하게 고쳐 내보낸다 (아래 chunkInkDots)
//   3. 화풍 메타데이터(styles.gen.json + 한국어 이름 + 필름 길이) → styles.json
//   4. headless Chromium 으로 각 필름의 마지막 프레임을 540px 로 캡처 → thumbs/<id>.webp (ImageMagick)
//   5. 각 필름을 216px 로 한 프레임씩 그려 바뀐 픽셀의 양 · 채도 · 위치를 재고, 화풍별 소리로 바꾼 큐 시트 → sfx/cues.json
//   6. 엔진 효과음 키트(renderSfx)로 큐를 합성하는 Web Worker → sfx/worker.js
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const DEMO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engine = resolve(process.argv[2] ?? "");
if (!existsSync(resolve(engine, "tools/build-page.mjs"))) {
  console.error(
    "usage: node _build/build.mjs <anidoodle>/skills/anidoodle/engine   (bun install 을 먼저)",
  );
  process.exit(1);
}
process.chdir(engine);
const require = createRequire(resolve(engine, "package.json"));

// ---------------------------------------------------------------- 1. 직접 쓴 필름을 엔진 트리에 넣는다
copyFileSync(
  resolve(DEMO, "src/mukmae.ts"),
  resolve(engine, "src/canvas-core/mukmae.ts"),
);
copyFileSync(
  resolve(DEMO, "src/page-mukmae.ts"),
  resolve(engine, "src/hosts/page-mukmae.ts"),
);
copyFileSync(
  resolve(DEMO, "src/ysoftman.ts"),
  resolve(engine, "src/canvas-core/ysoftman.ts"),
);
copyFileSync(
  resolve(DEMO, "src/page-ysoftman.ts"),
  resolve(engine, "src/hosts/page-ysoftman.ts"),
);
copyFileSync(
  resolve(DEMO, "src/sfx-worker.ts"),
  resolve(engine, "src/hosts/sfx-worker.ts"),
);

// ---------------------------------------------------------------- 2. 필름
const KO = {
  balloon: ["크레용", "열기구"],
  blueprint: ["청사진 (시아노타입)", "시계 무브먼트 기어열, 평면도와 단면도"],
  brokenColour: ["분할 묘법 (인상주의 유화)", "해 뜨는 작은 항구"],
  charcoalErasure: ["목탄, 지우고 다시 그리기", "한 장에 담은 참나무의 사계절"],
  colouredPencil: [
    "색연필",
    "오르골을 고치는 태엽 로봇과 나사를 훔치는 까마귀",
  ],
  dreamGlaze: [
    "드림 글레이즈 (초현실 유화)",
    "물음표들이 받친 텅 빈 가면이 있는 사막",
  ],
  embroidery: ["손자수", "꿀벌이 앉은 식물 화환"],
  flatVector: ["플랫 벡터", "언덕 아래 만에서 열리는 요트 경주"],
  folkTale: ["민담 그림책", "수탉을 안고 텃밭을 지나는 소년"],
  fox: ["컷 페이퍼 콜라주", "해 질 녘 여우"],
  halftone: ["신문 망점 인쇄", "노을 속 돌 육교를 건너는 증기기관차"],
  isometric: ["아이소메트릭 단면도", "오븐 불빛만 켜진 밤의 2층 빵집"],
  koi: ["마커 코믹", "연잎 아래에서 몸을 트는 비단잉어"],
  lighthouse: ["리소그래프", "해 질 녘 등대, 드럼 한 장씩 겹쳐 찍기"],
  lowPoly: ["로우폴리", "새벽 산중 호수와 빨간 카누"],
  mellan: ["단선 판화 (한 줄 나선)", "한 줄의 나선으로 새긴 달"],
  midCentury: ["미드센추리 구아슈", "연 날리는 소녀가 있는 언덕 마을"],
  moonPhases: ["칠판 분필", "달의 위상, 수업 판서"],
  paintedOil: ["캔버스 유화", "창가의 배 두 개와 구리 냄비"],
  paperCraft: ["종이 극장 콜라주", "장난감 극장 무대 위 바닷가 마을"],
  pixelArt: ["픽셀 아트", "달밤 정원에서 반딧불이에게 뛰어드는 고양이"],
  pocketWatch: ["볼펜 스케치", "탁자 위 회중시계"],
  ranunculus: ["연필 + 수채", "활짝 핀 라넌큘러스"],
  rubberHose: ["러버호스 (1930년대 카툰)", "조리대 위에서 춤추는 커피포트"],
  scrapbook: ["빈티지 스크랩북", "꿀벌은 꽃을 어떻게 찾을까"],
  scratchboard: ["스크래치보드", "달빛 속 스라소니"],
  stipple: ["펜 점묘", "반으로 자른 앵무조개 껍데기"],
  storybook: ["그림책 연필 + 수채", "손 흔드는 로봇 Bit"],
  sumiE: ["수묵화", "바람 부는 대나무와 참새"],
  toyBrick: ["장난감 블록", "블록으로 쌓은 항구 예인선"],
  woodcut: ["우키요에 목판화", "빗속 북 모양 다리 위의 왜가리 두 마리"],
  wren: ["잉크 + 담채", "잔가지 위의 굴뚝새"],
};
const FAM = {
  "dry media": "건식 재료",
  "technical drawing": "제도",
  oil: "유화",
  paint: "물감",
  textile: "섬유",
  "modern flat illustration": "플랫 일러스트",
  collage: "콜라주",
  print: "판화 · 인쇄",
  digital: "디지털",
  "marker comic": "마커 코믹",
  "3D in code": "코드 3D",
  engraving: "판화 (인그레이빙)",
  "1950s-60s storybook": "1950-60년대 그림책",
  chalk: "분필",
  "pen & ink": "펜 · 잉크",
  watercolour: "수채",
  "1930s cartoon": "1930년대 카툰",
  "collage + print": "콜라주 + 인쇄",
  ink: "먹 · 잉크",
  rendered: "렌더링",
};

const { buildPage } = await import(
  pathToFileURL(resolve(engine, "tools/build-page.mjs")).href
);
const styles = JSON.parse(
  readFileSync(resolve(engine, "styles.gen.json"), "utf8"),
);
mkdirSync(resolve(DEMO, "films"), { recursive: true });
const films = [
  ...styles.map((s) => ({ id: s.id, film: s.drawFilm })),
  { id: "mukmae", film: "mukmae" },
  { id: "ysoftman", film: "ysoftman" },
];
// halftoneKit 의 inkDots 는 판 한 장의 점을 모두 path 하나에 넣고 한 번에 칠한다. Chrome 은 그런 path 에
// 수 초씩 걸려 페이지가 멈춘다. 점 400개마다 끊어 칠하면 훨씬 빠르다.
// 픽셀은 GPU 로 그리는 Chrome 에서 같고, 소프트웨어 렌더링(headless shell)에서는 점 가장자리가 아주 조금 다르다.
// 엔진이 바뀌어 고칠 자리를 못 찾으면 멈춘다
const chunkInkDots = {
  name: "chunk-ink-dots",
  setup(b) {
    b.onLoad({ filter: /[\\/]halftoneKit\.ts$/ }, (a) => {
      const src = readFileSync(a.path, "utf8");
      const from =
        "  c.beginPath();\n  for (const [x, y, r] of dots) {\n    if (r < 0.35) continue;\n";
      if (src.split(from).length !== 2)
        throw new Error("halftoneKit.ts 의 inkDots 가 바뀌어 고칠 수 없다");
      const to =
        "  c.beginPath();\n  let drawn = 0;\n  for (const [x, y, r] of dots) {\n    if (r < 0.35) continue;\n" +
        "    if (++drawn % 400 === 0) { c.fill(); c.beginPath(); }\n";
      return { contents: src.replace(from, to), loader: "ts" };
    });
  },
};
const meta = {};
for (const { id, film } of films) {
  const r = await buildPage({
    entry: `src/hosts/page-${film}.ts`,
    out: resolve(DEMO, `films/${id}.html`),
    title: film,
    plugins: id === "halftone" ? [chunkInkDots] : [],
  });
  if (id === "halftone") {
    // Apache-2.0 4(b): 고친 파일이라는 표시를 남긴다
    const file = resolve(DEMO, `films/${id}.html`);
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(
        "<!doctype html>",
        "<!doctype html><!-- modified by ysoftman/test_code: inkDots fills in chunks of 400 dots (_build/build.mjs) -->",
      ),
    );
  }
  meta[id] = r.meta;
  console.log(
    `film   ${id.padEnd(16)} ${r.meta.W}x${r.meta.H} ${r.meta.durationFrames}f  ${(r.bytes / 1024).toFixed(0)} KB`,
  );
}

// ---------------------------------------------------------------- 3. styles.json
const out = styles.map((s) => {
  const [ko, heroKo] =
    KO[s.id] ??
    (() => {
      throw new Error(
        `KO 에 ${s.id} 의 한국어 이름이 없다 (새 화풍이 추가됐다)`,
      );
    })();
  const m = meta[s.id],
    drawSrc = `src/canvas-core/${s.drawFilm}.ts`;
  return {
    id: s.id,
    name: s.name,
    ko,
    family: s.family,
    familyKo: FAM[s.family] ?? s.family,
    medium: s.medium,
    hero: s.hero,
    heroKo,
    film: s.drawFilm,
    title: m.title,
    W: m.W,
    H: m.H,
    fps: m.fps,
    frames: m.durationFrames,
    source: existsSync(drawSrc)
      ? `skills/anidoodle/engine/${drawSrc}`
      : `skills/anidoodle/${s.module}`,
  };
});
writeFileSync(
  resolve(DEMO, "styles.json"),
  JSON.stringify(out, null, 1) + "\n",
);
console.log(`styles ${out.length} → styles.json`);

// ---------------------------------------------------------------- 4. 썸네일
const { chromium } = require("playwright-core");
const { detect } = await import(
  pathToFileURL(resolve(engine, "tools/detect.mjs")).href
);
const d = detect();
if (!d.browser.ok) throw new Error(`브라우저가 없다: ${d.report.browser}`);
mkdirSync(resolve(DEMO, "thumbs"), { recursive: true });
const browser = await chromium.launch({
  executablePath: d.browser.executablePath,
});
const page = await browser.newPage({ viewport: { width: 540, height: 540 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
for (const { id } of films) {
  await page.goto(
    pathToFileURL(resolve(DEMO, `films/${id}.html`)).href + "?adapter=thumb",
  );
  await page.evaluate(async () => {
    const F = window.FILM;
    await F.ready;
    F.mount(0.5);
    F.seek(F.meta.durationFrames - 1);
  });
  const png = resolve(DEMO, `thumbs/${id}.png`);
  await page.locator("canvas").screenshot({ path: png });
  execFileSync("magick", [
    png,
    "-resize",
    "320x320",
    "-quality",
    "78",
    resolve(DEMO, `thumbs/${id}.webp`),
  ]);
  execFileSync("rm", [png]);
}
console.log(`thumbs ${films.length} → thumbs/*.webp`);

// ---------------------------------------------------------------- 5. 효과음 큐 시트
// 그려지는 필름에는 소리가 없다. 프레임마다 바뀐 픽셀을 재서 획이 그어지는 구간을 찾는다 (_build/sfx.mjs)
const { cuesFor, levelFor } = await import(
  pathToFileURL(resolve(DEMO, "_build/sfx.mjs")).href
);
const sfx = {};
for (const { id } of films) {
  await page.goto(
    pathToFileURL(resolve(DEMO, `films/${id}.html`)).href + "?adapter=activity",
  );
  const act = await page.evaluate(async () => {
    const F = window.FILM;
    await F.ready;
    F.mount(216 / Math.max(F.meta.W, F.meta.H));
    const cv = document.querySelector("canvas");
    const off = new OffscreenCanvas(cv.width, cv.height);
    const ox = off.getContext("2d", { willReadFrequently: true });
    const N = F.meta.durationFrames;
    const a = [],
      c = [],
      x = [];
    let prev = null;
    for (let f = 0; f < N; f++) {
      F.seek(f);
      ox.clearRect(0, 0, off.width, off.height);
      ox.drawImage(cv, 0, 0);
      const d = ox.getImageData(0, 0, off.width, off.height).data;
      let n = 0,
        ch = 0,
        sx = 0;
      if (prev)
        for (let i = 0; i < d.length; i += 4) {
          const diff = Math.max(
            Math.abs(d[i] - prev[i]),
            Math.abs(d[i + 1] - prev[i + 1]),
            Math.abs(d[i + 2] - prev[i + 2]),
          );
          if (diff <= 10) continue;
          n++;
          ch +=
            (Math.max(d[i], d[i + 1], d[i + 2]) -
              Math.min(d[i], d[i + 1], d[i + 2])) /
            255;
          sx += (i / 4) % off.width;
        }
      a.push(n / (off.width * off.height));
      c.push(n ? ch / n : 0);
      x.push(n ? sx / n / off.width : 0.5);
      prev = d;
    }
    return { fps: F.meta.fps, frames: N, a, c, x };
  });
  const r = cuesFor(id, act);
  sfx[id] = {
    ko: r.ko,
    count: r.count,
    fps: act.fps,
    frames: act.frames,
    cues: r.cues,
  };
}
await browser.close();
if (errors.length) throw new Error(`필름 페이지 에러: ${errors.join("; ")}`);
// 필름마다 큐를 전부 합성해 믹스 음량을 재고 페이지에서 걸 게인을 정한다
const { build } = require("esbuild");
const lv = await build({
  stdin: {
    contents: `export { renderSfx } from "./src/canvas-core/music/sfxKit"; export { loudness } from "./src/canvas-core/music/meter";`,
    resolveDir: engine,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
});
const K = await import(
  "data:text/javascript;base64," +
    Buffer.from(lv.outputFiles[0].text).toString("base64")
);
for (const [id, s] of Object.entries(sfx)) {
  const { lufs, peak, gain } = levelFor(K, s.cues, s.fps, s.frames);
  s.gain = gain;
  delete s.fps;
  delete s.frames;
  console.log(
    `sfx    ${id.padEnd(16)} ${String(s.cues.length).padStart(3)} cues  ${lufs} LUFS  peak ${peak} dBFS  → +${gain} dB`,
  );
}
mkdirSync(resolve(DEMO, "sfx"), { recursive: true });
writeFileSync(resolve(DEMO, "sfx/cues.json"), JSON.stringify(sfx) + "\n");
console.log(
  `sfx    ${Object.values(sfx).reduce((n, s) => n + s.cues.length, 0)} cues → sfx/cues.json (페이지 에러 0)`,
);

// ---------------------------------------------------------------- 6. 효과음 Worker
const w = await build({
  entryPoints: [resolve(engine, "src/hosts/sfx-worker.ts")],
  bundle: true,
  format: "iife",
  target: "es2020",
  minify: true,
  write: false,
  legalComments: "none",
});
const js = w.outputFiles[0].text,
  bad =
    js.match(
      /fetch\(|XMLHttpRequest|WebSocket|Math\.random|Date\.now|new Date/g,
    ) ?? [];
if (bad.length) throw new Error(`Worker 에 금지 호출: ${bad.join(", ")}`);
writeFileSync(resolve(DEMO, "sfx/worker.js"), js);
console.log(`worker sfx/worker.js ${(js.length / 1024).toFixed(1)} KB`);
