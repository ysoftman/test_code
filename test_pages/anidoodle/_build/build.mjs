// anidoodle 데모 페이지의 산출물을 원본 엔진으로 다시 만든다. 배포하지 않는 작업용 스크립트다.
//
//   git clone https://github.com/alexgreensh/anidoodle /tmp/anidoodle
//   (cd /tmp/anidoodle/skills/anidoodle/engine && bun install)
//   node test_pages/anidoodle/_build/build.mjs /tmp/anidoodle/skills/anidoodle/engine
//
// 하는 일 (엔진 도구는 작업 디렉터리를 기준으로 src/ 를 찾으므로 엔진 디렉터리로 chdir 한다)
//   1. src/mukmae.ts · src/page-mukmae.ts 를 엔진의 src/canvas-core · src/hosts 에 복사
//   2. 32개 화풍의 그려지는 필름 + mukmae 를 tools/build-page.mjs 로 HTML 한 파일씩 → films/<id>.html
//   3. 화풍 메타데이터(styles.gen.json + 한국어 이름 + 필름 길이) → styles.json
//   4. headless Chromium 으로 각 필름의 마지막 프레임을 540px 로 캡처 → thumbs/<id>.webp (ImageMagick)
//   5. form-mascot · scroll-hero 두 조각을 define() 한 번으로 등록하는 ES 모듈 → interactive/ani-doodle.mjs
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
import { gzipSync } from "node:zlib";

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
];
const meta = {};
for (const { id, film } of films) {
  const r = await buildPage({
    entry: `src/hosts/page-${film}.ts`,
    out: resolve(DEMO, `films/${id}.html`),
    title: film,
  });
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
await browser.close();
if (errors.length) throw new Error(`필름 페이지 에러: ${errors.join("; ")}`);
console.log(`thumbs ${films.length} → thumbs/*.webp (페이지 에러 0)`);

// ---------------------------------------------------------------- 5. 인터랙티브 모듈
// define() 은 <ani-doodle> 를 한 번만 등록한다 (두 번째 호출은 무시). 그래서 두 조각을 한 번에 넘긴다.
const { build } = require("esbuild");
const { overlay } = await import(
  pathToFileURL(resolve(engine, "tools/overlay.mjs")).href
);
const contents = `import { mount, define } from "./src/hosts/interactive";
import { formMascot } from "./src/canvas-core/formMascot";
import { scrollHero } from "./src/canvas-core/scrollHero";
export const pieces = { "form-mascot": formMascot, "scroll-hero": scrollHero };
export { mount, define };
define(pieces);`;
const r = await build({
  stdin: { contents, resolveDir: engine, loader: "ts" },
  bundle: true,
  format: "esm",
  target: "es2020",
  minify: true,
  write: false,
  legalComments: "none",
  plugins: [overlay],
});
const js = r.outputFiles[0].text,
  bad =
    js.match(
      /fetch\(|XMLHttpRequest|WebSocket|Math\.random|Date\.now|new Date/g,
    ) ?? [];
if (bad.length) throw new Error(`모듈에 금지 호출: ${bad.join(", ")}`);
mkdirSync(resolve(DEMO, "interactive"), { recursive: true });
writeFileSync(resolve(DEMO, "interactive/ani-doodle.mjs"), js);
console.log(
  `module interactive/ani-doodle.mjs ${(js.length / 1024).toFixed(1)} KB (${(gzipSync(js).length / 1024).toFixed(1)} KB gzip)`,
);
