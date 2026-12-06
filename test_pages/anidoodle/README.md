# anidoodle

[alexgreensh/anidoodle](https://github.com/alexgreensh/anidoodle) (코드로 그리는 손그림 Agent Skill) 소개 · 데모 페이지다. 32가지 화풍마다 들어 있는 「그려지는 과정」 필름을 엔진이 내보낸 HTML 그대로 재생하고, 엔진의 수묵 키트로 직접 쓴 필름 「묵매 (墨梅)」 하나와 웹 인터랙션 조각(`<ani-doodle>`) 두 개를 함께 보여 준다.

빌드 없는 정적 페이지 묶음이다. GitHub Pages 배포 시 디렉토리를 복사하고 `README.md` 와 `_` 로 시작하는 작업용 파일 · 디렉토리는 지운다. 소개 페이지(`index.html`)는 test_pages 공용 `../common/doc.css` 를 불러쓰므로 `common/` 이 이 디렉토리와 같은 깊이에 함께 있어야 한다.

## 구성

| 경로                         | 내용                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `index.html` · `app.js`      | 소개 페이지. 스튜디오(33개 필름 선택 · 재생 · 프레임 이동 · 결정성 확인), Chalkboard · Pixel art 비교, 묵매, 웹 인터랙션 |
| `films/<화풍 id>.html`       | 엔진 `tools/build-page.mjs` 가 내보낸 자체 완결형 필름 플레이어 33개 (30–90 KB, 외부 요청 0). 단독으로 열어도 재생된다   |
| `thumbs/<화풍 id>.webp`      | 각 필름의 마지막 프레임(= 완성 그림) 썸네일                                                                                |
| `styles.json`                | 원본 `styles.gen.json` + 한국어 이름 + 필름 길이                                                                           |
| `interactive/ani-doodle.mjs` | `form-mascot` · `scroll-hero` 두 조각을 등록하는 ES 모듈 (60 KB, gzip 24 KB)                                              |
| `src/mukmae.ts`              | 이 저장소에서 쓴 필름 「묵매」. 원본 `sumiEKit.ts` 의 `brush` · `timeline` · `runProcess` · `fit` 만 쓴다               |
| `src/page-mukmae.ts`         | 묵매의 호스트 페이지 엔트리 (엔진 규칙: `src/hosts/page-<film>.ts`)                                                        |
| `LICENSE` · `NOTICE`         | anidoodle Apache License 2.0 원문과 NOTICE. 필름 HTML 안에 엔진 코드가 번들되어 있다                                       |
| `_build/build.mjs`           | 위 산출물을 원본 엔진으로 다시 만드는 스크립트 (배포 제외)                                                                 |

원본 버전은 0.10.1, 커밋 `4ae27d2` 다.

## 페이지가 필름을 다루는 방식

필름 HTML 은 `window.FILM` 계약(`ready` · `mount(scale)` · `seek(frame)` · `hash()` · `meta`)을 노출한다. 소개 페이지는 iframe 에 `?adapter=page` 를 붙여 파일 자체 플레이어(클릭 · 스페이스)를 끄고, 지금 시각에 해당하는 프레임 번호를 직접 `seek` 한다. 프레임은 `(frame, env)` 의 순수 함수라 재생 · 되감기 · 임의 프레임 이동이 모두 같은 호출이다.

- 무대 크기 × `devicePixelRatio` 에 맞춰 `mount(scale)` 한다(최대 1 = 1080px). 재생 중 한 프레임 평균이 50 ms 를 넘으면 해상도를 한 단계씩(0.75 → 0.5) 낮춘다.
- 픽셀 아트는 120×120 격자라 한 칸이 정수 픽셀이 되는 배율(1080 의 n/9)로만 맞추고 `image-rendering: pixelated` 로 그린다.
- 화면 밖의 플레이어는 멈춘다(IntersectionObserver). `prefers-reduced-motion` 이면 자동 재생하지 않고 완성 프레임을 보여 준다.
- 「다시 그려서 비교」는 현재 프레임 해시를 구하고 `mount` 로 캐시를 버린 뒤 같은 프레임을 다시 그려 해시를 비교한다. 같은 브라우저 · 같은 해상도 안에서의 결정성이다.
- iframe 주소는 확장자 없이(`films/x?adapter=page`) 요청한다. `bunx serve` 는 `films/x.html?…` 을 `films/x` 로 리다이렉트하면서 쿼리를 버리고, GitHub Pages 와 serve 모두 `films/x` 를 `films/x.html` 로 서빙한다.
- `?style=<화풍 id>` 로 스튜디오의 첫 필름을 고를 수 있다 (예: `?style=pixelArt`, `?style=mukmae`).

## 인터랙티브 모듈을 하나로 묶은 이유

엔진의 `define()` 은 `ani-doodle` 태그를 한 번만 등록하고, 이미 등록돼 있으면 아무것도 하지 않는다. `emit-interactive.mjs` 가 조각마다 만드는 모듈을 둘 다 불러오면 두 번째 조각이 등록되지 않으므로, 두 조각을 한 번의 `define({ "form-mascot", "scroll-hero" })` 에 넘기는 번들을 같은 esbuild 설정으로 만들었다. 조각별 모듈은 `emit-interactive.mjs` 로 각각 11/11 검사(외부 참조 0, 오프라인 실행, 스스로 움직임, 같은 tick 재현)를 통과하는 것을 확인했다.

## 확인 (로컬)

`fetch` 와 ES module 을 쓰므로 파일로 직접 열면 동작하지 않는다. 상위 `test_pages` 를 루트로 정적 서버를 띄운다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/anidoodle/
```

작업 중에는 엔진에 들어 있는 playwright-core 와 headless Chromium 으로 확인했다.

- 필름 33개를 모두 열어 페이지 에러 0, 마지막 프레임 캡처
- 소개 페이지 1440×900(라이트 · 다크)과 390×844 모바일: 콘솔 에러 0, 실패한 요청 0, 가로 넘침 없음, 스튜디오 · 단독 플레이어 3개 재생, 결정성 확인 해시 동일, 폼 검증과 마스코트 상태 전환, 스크롤 조각
- 콘솔에는 엔진이 해시용으로 `getImageData` 를 부르는 데 대한 Chrome 의 `willReadFrequently` 성능 경고만 남는다

## 묵매 검사 결과

엔진 디렉토리에 `src/mukmae.ts` 를 넣고 엔진 도구를 그대로 돌린 결과다.

- `node tools/gate.mjs mukmae`: 14/14 통과 (결정성: 프레임 12개를 페이지 1개 · 3개, 정방향 · 역방향으로 그려 해시 동일 / 계약: 시계 · `Math.random` · 네트워크 없음, 모든 난수가 `rng(seed)` / 정지 구간: `render.mjs` 로 만든 MP4 에서 30프레임 창마다 0.02% 이상 변화 / 산출물: 외부 참조 0). 정지 구간 검사를 통과하려고 `meta.kind: "drawing"` 과 끝 30프레임 `holds` 를 선언하고, 타임라인을 프레임 0 에서 시작하게 했다.
- `node tools/emit.mjs mukmae`: 15개 중 14개 통과. 실패한 1개 「the file on disk is the file that was built」 는 원본 플레이트 `sumiE` 에서도 똑같이 실패한다. `build-page.mjs` 가 돌려주는 `bytes` 가 `html.length`(UTF-16 문자 수)라서, 제목의 `·` 같은 비 ASCII 문자가 있으면 디스크의 바이트 수와 달라지는 엔진 쪽 검사 문제다.
- `node tools/still.mjs mukmae --frames 539`: 두 번 그려 md5 가 같다는 `reproducible` 출력.

## 다시 만들기 (엔진 갱신)

```bash
git clone --depth 1 https://github.com/alexgreensh/anidoodle /tmp/anidoodle
(cd /tmp/anidoodle/skills/anidoodle/engine && bun install)
node test_pages/anidoodle/_build/build.mjs /tmp/anidoodle/skills/anidoodle/engine
cp /tmp/anidoodle/LICENSE /tmp/anidoodle/NOTICE test_pages/anidoodle/
```

스크립트는 `films/` · `styles.json` · `thumbs/` · `interactive/ani-doodle.mjs` 를 덮어쓴다. 썸네일 변환에 ImageMagick(`magick`)이 필요하다. 새 화풍이 추가되면 스크립트의 `KO` 표에 한국어 이름이 없다며 멈추니 채워 넣는다. 갱신 후 `index.html` 과 `app.js` 의 버전 · 커밋 표기(`REPO` 상수의 커밋 해시 포함)를 맞춘다.

`films/` 와 `interactive/` 는 minify 된 번들이라 저장소 `typos.toml` 에서 검사 제외한다.
