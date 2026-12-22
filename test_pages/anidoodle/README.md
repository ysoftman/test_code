# anidoodle

[alexgreensh/anidoodle](https://github.com/alexgreensh/anidoodle) (코드로 그리는 손그림 Agent Skill) 소개 · 데모 페이지다. 32가지 화풍마다 들어 있는 「그려지는 과정」 필름을 엔진이 내보낸 HTML 그대로 재생하고, 이 저장소에서 직접 쓴 필름 「ysoftman 두들」(기본 예시)과 「묵매 (墨梅)」도 같은 스튜디오에서 재생한다. 원래 무음인 필름에 엔진의 효과음 키트로 합성한 소리를 붙여 들을 수 있다.

빌드 없는 정적 페이지 묶음이다. GitHub Pages 배포 시 디렉토리를 복사하고 `README.md` 와 `_` 로 시작하는 작업용 파일 · 디렉토리는 지운다. 소개 페이지(`index.html`)는 test_pages 공용 `../common/doc.css` 를 불러쓰므로 `common/` 이 이 디렉토리와 같은 깊이에 함께 있어야 한다.

## 구성

| 경로                         | 내용                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `index.html` · `app.js`      | 소개 페이지. 스튜디오 하나(34개 필름 선택 · 재생 · 프레임 이동 · 결정성 확인 · 효과음, 기본: `ysoftman`) |
| `films/<화풍 id>.html`       | 엔진 `tools/build-page.mjs` 가 내보낸 자체 완결형 필름 플레이어 34개 (30–90 KB, 외부 요청 0). 단독으로 열어도 재생된다   |
| `thumbs/<화풍 id>.webp`      | 각 필름의 마지막 프레임(= 완성 그림) 썸네일                                                                                |
| `styles.json`                | 원본 `styles.gen.json` + 한국어 이름 + 필름 길이                                                                           |
| `src/ysoftman.ts`            | 이 저장소에서 쓴 기본 예시 필름 「ysoftman 두들」. `core.ts` · `gallery.ts` · `sumiEKit.ts` 의 `runProcess` · `timeline` · `fit` 사용 |
| `src/page-ysoftman.ts`       | ysoftman 두들의 호스트 페이지 엔트리 (엔진 규칙: `src/hosts/page-<film>.ts`)                                               |
| `src/mukmae.ts`              | 이 저장소에서 쓴 필름 「묵매」. 원본 `sumiEKit.ts` 의 `brush` · `timeline` · `runProcess` · `fit` 만 쓴다               |
| `src/page-mukmae.ts`         | 묵매의 호스트 페이지 엔트리 (엔진 규칙: `src/hosts/page-<film>.ts`)                                                        |
| `sfx/cues.json`              | 필름 34개의 효과음 큐 시트 (큐 865개, 필름별 게인). `_build/sfx.mjs` 가 만든다                                            |
| `sfx/worker.js`              | 엔진 효과음 키트(`renderSfx`)로 큐를 합성하는 Web Worker (44 KB). 원본은 `src/sfx-worker.ts`                               |
| `LICENSE` · `NOTICE`         | anidoodle Apache License 2.0 원문과 NOTICE. 필름 HTML 안에 엔진 코드가 번들되어 있다                                       |
| `_build/build.mjs`           | 위 산출물을 원본 엔진으로 다시 만드는 스크립트 (배포 제외)                                                                 |
| `_build/sfx.mjs`             | 프레임 변화량 → 효과음 큐 변환과 화풍별 소리 표, 믹스 음량 측정 (배포 제외)                                               |
| `_build/export.mjs`          | 필름을 한 프레임씩 그려 MP4 · GIF 로 내보내는 스크립트 (배포 제외)                                                        |

원본 버전은 0.10.1, 커밋 `4ae27d2` 다. 필름은 엔진 출력 그대로이고 `films/halftone.html` 만 다르다. 원본 `inkDots` 는 판 한 장의 점을 path 하나로 칠해 Chrome 에서 페이지가 약 12초 멈추므로, `_build/build.mjs` 가 점 400개마다 끊어 칠하게 고쳐 내보낸다(M1 Max 에서 약 0.7초). 픽셀은 GPU 로 그리는 Chrome 에서 원본과 같고, 소프트웨어 렌더링(headless shell)에서는 점 가장자리가 아주 조금 다르다.

## 페이지가 필름을 다루는 방식

필름 HTML 은 `window.FILM` 계약(`ready` · `mount(scale)` · `seek(frame)` · `hash()` · `meta`)을 노출한다. 소개 페이지는 iframe 에 `?adapter=page` 를 붙여 파일 자체 플레이어(클릭 · 스페이스)를 끄고, 지금 시각에 해당하는 프레임 번호를 직접 `seek` 한다. 프레임은 `(frame, env)` 의 순수 함수라 재생 · 되감기 · 임의 프레임 이동이 모두 같은 호출이다.

- 무대 크기 × `devicePixelRatio` 에 맞춰 `mount(scale)` 한다(최대 1 = 1080px). 재생 중 한 프레임 평균이 50 ms 를 넘으면 해상도를 한 단계씩(0.75 → 0.5) 낮춘다.
- 픽셀 아트는 120×120 격자라 한 칸이 정수 픽셀이 되는 배율(1080 의 n/9)로만 맞추고 `image-rendering: pixelated` 로 그린다.
- 화면 밖의 플레이어는 멈춘다(IntersectionObserver). `prefers-reduced-motion` 이면 자동 재생하지 않고 완성 프레임을 보여 준다.
- 「다시 그려서 비교」는 현재 프레임 해시를 구하고 `mount` 로 캐시를 버린 뒤 같은 프레임을 다시 그려 해시를 비교한다. 같은 브라우저 · 같은 해상도 안에서의 결정성이다.
- iframe 주소는 확장자 없이(`films/x?adapter=page`) 요청한다. `bunx serve` 는 `films/x.html?…` 을 `films/x` 로 리다이렉트하면서 쿼리를 버리고, GitHub Pages 와 serve 모두 `films/x` 를 `films/x.html` 로 서빙한다.
- 필름은 `iframe.contentWindow.location.replace()` 로 바꾼다. `src` 를 바꾸면 필름을 고를 때마다 뒤로 가기 기록이 쌓이고, 뒤로 가면 무대만 이전 필름으로 돌아간다.
- `?style=<화풍 id>` 로 스튜디오의 첫 필름을 고를 수 있다 (예: `?style=ysoftman`, `?style=pixelArt`, `?style=mukmae`).
- 재생 루프의 프레임은 시작 프레임 아래로 내려가지 않게 막는다. `requestAnimationFrame` 의 타임스탬프가 `play()` 에서 잰 시각보다 이를 수 있어 음수 프레임을 `seek` 하게 되는데, `charcoalErasure` 필름은 음수 프레임에서 예외를 던지고 재생이 멈췄다.

## 스튜디오 효과음

anidoodle 에는 효과음 키트가 들어 있다 (`engine/src/canvas-core/music/sfxKit.ts`, 원본 문서 `references/music/sound-design.md`). 녹음 없이 코드로 합성하는 14가지 종류(`scratch` · `ink` · `paper` · `press` · `brick` · `thread` · `tick` · `pop` …)가 있고, 같은 (종류, 변형, 시드, 옵션)은 언제 합성해도 같은 샘플이다. 원래는 런치 영상처럼 장면마다 사람이 큐를 적는 용도라 그려지는 필름에는 큐가 없다. 그래서 큐 시트를 만들어 붙였다.

1. 필름을 216px 로 한 프레임씩 그려 바뀐 픽셀의 양 · 바뀐 픽셀의 채도 · 가로 위치를 잰다 (`_build/build.mjs` 5단계).
2. 그 곡선에서 획이 그어지는 구간과 정점을 찾고, 화풍마다 고른 소리로 바꾼다 (`_build/sfx.mjs` 의 `STYLE_SFX`). 연필 · 펜 · 붓처럼 이어지는 획은 구간을 0.7–1.5 초 조각으로 나눠 조각마다 `scratch`(`lengthS` = 조각 길이), 블록 · 종이 조각 · 판 찍기는 정점마다 한 번(`brick:snap` · `paper:slide` · `press:thock`), 점묘 · 픽셀은 일정 간격(`tick:soft`). 연필 밑그림 위 수채처럼 채도가 높은 조각은 그 화풍의 색 재료 소리(`ink:bloom`), 먹 그림 끝의 붉은 낙관은 `press:soft` 로 바꾼다. 소리 크기는 활동량을 따라간다.
3. 필름마다 큐를 전부 합성해 겹친 믹스의 음량을 재고(엔진 `meter.ts` 의 `loudness`), -20 LUFS 에 맞출 게인을 큐 시트에 넣는다. 엔진의 `mixSfx` 는 마지막에 믹스 전체를 라우드니스 목표에 맞추는데, 페이지는 큐를 하나씩 예약하므로 그 몫을 게인 하나로 대신한다.

페이지에서는 「효과음 켜기」를 누르면 `sfx/worker.js` 가 지금 프레임 이후의 큐부터 하나씩 합성해 돌려주고(큐 하나 5–100 ms, 필름 하나 0.3–1.5 초), 받은 큐를 `AudioContext` 시계로 그 프레임에 예약한다. 겹친 봉우리는 `DynamicsCompressorNode` 리미터가 누른다. 32 kHz 로 합성하고, 1× 에서만 재생한다. 큐 시트의 위치와 화풍별 소리 선택은 이 저장소에서 정한 것이고, 소리 자체는 엔진 키트 그대로다.

## 확인 (로컬)

`fetch` 와 ES module 을 쓰므로 파일로 직접 열면 동작하지 않는다. 상위 `test_pages` 를 루트로 정적 서버를 띄운다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/anidoodle/
```

작업 중에는 엔진에 들어 있는 playwright-core 와 headless Chromium 으로 확인했다.

- 필름 33개를 모두 열어 페이지 에러 0, 마지막 프레임 캡처
- 소개 페이지 1440×900(라이트 · 다크)과 390×844 모바일: 콘솔 에러 0, 실패한 요청 0, 가로 넘침 없음, 스튜디오 재생, 묵매 소스 링크, 결정성 확인 해시 동일
- 효과음: 33개 필름을 차례로 골라 큐 전부가 Worker 에서 합성되는 것(에러 0)과, 큐가 지금 프레임 기준 시각에 예약되는 것을 확인했다. 소리를 사람 귀로 들어 보는 확인은 하지 않았다
- 콘솔에는 엔진이 해시용으로 `getImageData` 를 부르는 데 대한 Chrome 의 `willReadFrequently` 성능 경고만 남는다

## 묵매 검사 결과

엔진 디렉토리에 `src/mukmae.ts` 를 넣고 엔진 도구를 그대로 돌린 결과다.

- `node tools/gate.mjs mukmae`: 14/14 통과 (결정성: 프레임 12개를 페이지 1개 · 3개, 정방향 · 역방향으로 그려 해시 동일 / 계약: 시계 · `Math.random` · 네트워크 없음, 모든 난수가 `rng(seed)` / 정지 구간: `render.mjs` 로 만든 MP4 에서 30프레임 창마다 0.02% 이상 변화 / 산출물: 외부 참조 0). 정지 구간 검사를 통과하려고 `meta.kind: "drawing"` 과 끝 30프레임 `holds` 를 선언하고, 타임라인을 프레임 0 에서 시작하게 했다.
- `node tools/emit.mjs mukmae`: 15개 중 14개 통과. 실패한 1개 「the file on disk is the file that was built」 는 원본 플레이트 `sumiE` 에서도 똑같이 실패한다. `build-page.mjs` 가 돌려주는 `bytes` 가 `html.length`(UTF-16 문자 수)라서, 제목의 `·` 같은 비 ASCII 문자가 있으면 디스크의 바이트 수와 달라지는 엔진 쪽 검사 문제다.
- `node tools/still.mjs mukmae --frames 539`: 두 번 그려 md5 가 같다는 `reproducible` 출력.

## 영상으로 내보내기 (MP4 · GIF)

`_build/export.mjs` 는 headless Chrome 으로 필름을 열고 `FILM.seek(frame)` → `FILM.png()` 를 0번부터 마지막 프레임까지 불러 PNG 를 ffmpeg 에 넘긴다. 화면 녹화가 아니라 프레임마다 그리므로 빠지는 프레임이 없다. GIF 는 만든 MP4 에서 팔레트를 뽑아 만든다.

```bash
# films/ysoftman.html 을 MP4 · GIF 로
bun test_pages/anidoodle/_build/export.mjs ysoftman --out /tmp/anidoodle-export
# 전체, 절반 크기, MP4 만
bun test_pages/anidoodle/_build/export.mjs --all --scale 0.5 --no-gif
```

- 인자는 `films/<id>.html` 의 필름 id 다. id 를 여러 개 주면 필름마다 따로 만든다. `pixelArt` 도 화풍 옵션이 아니라 필름 하나라서 `ysoftman pixelArt` 는 두 필름을 각각 내보낸다.
- 옵션: `--out <dir>`(기본 `./anidoodle-export`) · `--scale <0–1>`(기본 1 = 원본 크기) · `--gif-width <px>`(기본 480) · `--gif-fps <n>`(기본 15) · `--no-gif`
- MP4 는 H.264 · yuv420p · CRF 18, 필름의 fps(30) 그대로다. 원본 크기에서 540 프레임 필름 하나가 약 45 초 걸린다.
- 픽셀 아트는 스튜디오와 같이 배율을 1080 의 n/9 로 내려 맞추고, GIF 로 줄일 때 보간 없이(`neighbor`) 줄인다.
- bun · ffmpeg · playwright-core 가 필요하다. playwright-core 는 `ANIDOODLE_ENGINE`(엔진 디렉토리) · 일반 모듈 해석 · bun 전역 설치 순으로 찾고, 브라우저는 설치된 Chrome 을 먼저 쓰고 없으면 playwright Chromium 을 쓴다.
- 효과음은 페이지에서 실시간으로 합성하므로 영상에는 소리가 없다.

## 다시 만들기 (엔진 갱신)

```bash
git clone --depth 1 https://github.com/alexgreensh/anidoodle /tmp/anidoodle
(cd /tmp/anidoodle/skills/anidoodle/engine && bun install)
node test_pages/anidoodle/_build/build.mjs /tmp/anidoodle/skills/anidoodle/engine
cp /tmp/anidoodle/LICENSE /tmp/anidoodle/NOTICE test_pages/anidoodle/
```

스크립트는 `films/` · `styles.json` · `thumbs/` · `sfx/` 를 덮어쓴다. 썸네일 변환에 ImageMagick(`magick`)이 필요하다. 새 화풍이 추가되면 스크립트의 `KO` 표와 `_build/sfx.mjs` 의 `STYLE_SFX` 표에 항목이 없다며 멈추니 채워 넣는다. 갱신 후 `index.html` 과 `app.js` 의 버전 · 커밋 표기(`REPO` 상수의 커밋 해시 포함)를 맞춘다.

`films/` 와 `sfx/worker.js` 는 minify 된 번들이라 저장소 `typos.toml` 에서 검사 제외한다.
