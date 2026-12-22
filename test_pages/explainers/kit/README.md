# kit: 새 편 작성 가이드

explainers 에 새 편을 만드는 사람을 위한 규칙이다. 배포에서는 빠진다 (pages.yml 이 README.md 를 지운다).

## 파일 구성

- `<편>/index.html`: `quicksort/index.html` 을 복사해 제목과 description 만 바꾼다. `../kit/theme.css` · `../kit/player.css` · `./stage.css` 를 링크하고 `mountPlayer(document.getElementById("player"), import("./stage.js"), { title })` 를 부른다.
- `<편>/stage.js`: `createStage(mountEl)` 을 export 한다. 길어지면 `data.js` 같은 하위 모듈로 나눈다.
- `<편>/stage.css`: selector 를 전부 편 class 아래로 스코프한다. `createStage` 가 `mountEl.classList.add(...)` 로 붙인다 (`.cnn` · `.bp` · `.bpe` · `.tf` · `.rag` · `.inv` · `.hnsw` · `.qs` · `.bloom` · `.bpt` · `.lsm` · `.ch` · `.kraft` · `.krep` · `.tls` · `.gogc` · `.ebpf` · `.ctr` · `.k8s` · `.nmem`).
- 다 만들면 `explainers/index.html` 목록(주제 흐름 순서)에 한 줄 더한다. 루트 `test_pages/index.html` 카드는 "… 등" 문구라 고치지 않아도 된다.

## createStage 계약

- 돌려주는 값: `{ duration, steps, seek, ready, cues? }`. `cues` 는 효과음 큐 목록이다 (아래 "효과음").
- `steps`: `[{ id, label: "01", title, start, end, poster? }]`. 0 부터 `duration` 까지 끊김 없이 이어지는 구간이다. `start` 는 실제 장면이 시작하는 시각과 정확히 같게 두고 반올림하지 않는다.
- `poster` (선택): 정지 상태에서 단계로 이동할 때 보여 줄 시각. 없으면 `start + motion.enter` 직후. 재생 중에는 `start` 로 간다. 멈춘 상태에서 단계로 옮기면 poster 를 보여 주고, 그대로 재생하면 그 단계 `start` 부터 재생한다 (처음부터 · Home 은 0초부터). 그 사이에 스크럽 · ←/→ 로 시각을 옮기면 옮긴 자리부터 재생한다.
- `seek(t)`: t 초의 화면을 동기적으로 그린다.
- `ready`: `loadFonts([화면에 나오는 모든 문자열])` 이 돌려주는 Promise.

## 결정성

- `seek` 는 t 만의 순수 함수다. 같은 t 는 어떤 순서로 불러도 같은 화면이다.
- rAF, 타이머, CSS transition · animation, `Math.random`, `Date.now` 를 쓰지 않는다. 난수는 `createStage` 때 `mulberry32(seed)` 로 뽑는다.
- 알고리즘과 시뮬레이션은 `createStage` 때 끝까지 돌려 이벤트 배열로 저장한다. `seek` 는 조회와 그리기만 한다.
- 동적 속성은 `put(el, prop, value)` 로 seek 마다 전부 다시 쓴다. 조건에 따라 일부만 쓰지 않는다.
- canvas 는 seek 마다 전부 지우고 다시 그린다.

## 값의 출처

- 색 · 글꼴 · 모서리 반경(`--xk-radius` · `--xk-radius-sm`) · glow 는 `theme.css` 토큰만 쓴다. CSS 는 `var(--xk-*)`, JS 는 `readTheme()`.
- `theme.css` 의 `:root[data-theme="light"]` 블록(라이트 팔레트)은 `explainers/index.html` 목록 페이지 전용이다. 편은 `<html data-theme>` 를 설정하지 않으므로 늘 다크 값(`:root`)을 쓴다. 편에서 `data-theme` 를 설정하지 않는다.
- 모션: 등장 · 퇴장 · 이동 같은 공통 전환은 `motion.*` 토큰을 쓴다. 날아가기 시간, 타이핑 속도 같은 장면 고유 연출 시간은 직접 적어도 된다.
- 레이아웃 px (위치 · 크기 · 간격 · line-height) 는 직접 적어도 된다. 스테이지가 1920×1080 고정 좌표다.
- 요소 상자의 테두리 굵기 · 색 · 배경색은 박스 토큰(`--xk-box-*`, JS 는 `readTheme().box`)과 kit 의 `.xk-box` · `putBox` · `drawBox` 로만 정한다 (아래 "박스").

## kit 도구 (`kit.js`)

- `createFrame(mountEl, { command, title, side, sideWidth, sideAt })`: 공통 화면 틀. `frame.main` · `frame.side` 만 채우고 seek 마다 `frame.update(t, { steps, duration })` · `setCaption` · `setStatus` 를 부른다. `sideWidth` 는 아래 "화면 틀과 여백" 을 본다. 정해진 틀 좌표는 `frame.layout` 에 있다.
  - `sideAt`: side 전체(바깥 테두리 + 안의 모든 상자)가 나타나는 시각(초). `frame.update(t)` 가 `applyAppear(frame.side, t, sideAt)` 와 같은 등장을 그리고, 그 전에는 side 를 그리지 않는다. 기본 0 이면 처음부터 보이고 side 의 style 을 건드리지 않는다. 편에서 `frame.side` 에 직접 `applyAppear` 를 걸지 않는다.
- `frame.setStatus(items, t)`: 하단 상태 줄. 항목에 `changedAt` (값이 바뀐 시각, 배열 가능) 을 주면 그 순간 값이 반짝인다.
- `createCodePane(parent, { filename, lang, lines, maxLines, fit })` → `{ el, update, size }`. `update({ reveal, highlight, scroll, t, highlightAt })`. `highlightAt` 은 강조가 지금 줄로 옮겨 온 시각이다. `lang` 은 `"python"` · `"js"` · `"c"` · `"text"`(칠하지 않음, 기본값) 중 하나다. 그 밖의 값은 `"text"` 처럼 칠하지 않는다.
  - `maxLines`: 이 창이 한 번에 보여 줄 최대 줄 수(정적 값). 창 높이를 그 줄 수에 고정하고, side 안에서 남은 높이는 로그 등 다른 상자가 쓴다. `lines` 가 더 많으면 `update({ scroll })` 로 넘긴다.
  - `fit`: 코드 창만 있는 side 용. `true` 면 부모 상자 안쪽 전체를, `{ width, height }` 면 그 크기(창의 바깥 크기, 스테이지 px)를 `maxLines` 줄이 채우도록 글자 크기(`--xk-size-small` ~ `--xk-size-body`)와 줄 높이(1.4 ~ 2 배)를 고른다. 가장 긴 줄이 폭에 들어가는 크기를 넘지 않는다. 창의 바깥 높이는 준 `height` 와 같다. side 안의 fit 창은 아래에 무엇이 붙든 아래 여백이 늘 제목 간격(`--xk-pane-title-gap`, 16.4px)이므로, 아래 상자의 제목 자리를 따로 빼지 않는다.
  - `size`: `{ rows, font, leading, slack }`. `slack` 은 한계에 걸려 남은 높이(px)다. 음수면 `maxLines` 줄이 다 들어가지 않는다.
- `createLog(parent, { title, size, appearAt })` → `{ el, update, font }`. `update(t, entries)`. 높이를 주지 않으면 side 의 남은 높이를 다 쓴다. 로그가 든 상자의 높이는 t 에 따라 바뀌면 안 되고, `entries` 는 `t` 오름차순이다.
  - `appearAt`: 로그 상자(네 변 · 제목)가 나타나는 시각. `"first"`(기본)면 첫 항목의 `t`, 숫자면 그 시각에 `motion.enter` 동안 함께 나타나고, 그 전에는 아무것도 그리지 않는다. `0` 이면 늘 보인다. 등장은 opacity 만 쓴다. side(`sideAt`)나 상자가 나타나는 중에는 흐림이 곱해지지 않게 kit 이 나눠 준다 (상자 · 항목이 제 곡선대로 보인다). 편에서 `log.el` 에 opacity · visibility 를 따로 쓰지 않는다.
  - `size: "small" | "body" | 숫자(22~28 로 clamp)`. 기본은 `"small"`. 숫자 범위는 `--xk-size-small` ~ `--xk-size-body` 이고, 코드 창 fit 처럼 범위 안 연속값(예: 25)을 인라인 font-size 로 쓴다. 범위를 벗어난 숫자는 끝값으로 맞추고, 숫자가 아닌 값은 `"small"` 로 쓰며, 둘 다 콘솔에 한 번 경고한다. `font` 는 실제로 쓴 글자 크기(px)다.
  - 줄 높이는 kit 기본값(`--xk-leading-code` 배수, 한 줄 = 글자 크기 × `readTheme().leadingCode`)이다. 편이 stage.css 에서 line-height 를 레이아웃 px 로 바꿔도 된다. 윗선의 제목 크기는 그대로다.
  - 로그가 넓은 상자(main 등)에 있어 오른쪽이 비거나 side 를 채우려면 `size` 를 키운다. 편에서 `--xk-size-*` 토큰이나 로그 font-size 를 덮어 쓰지 않는다.
- `pulse(t, period)` · `flash(t, at, duration)`: glow 세기용 0..1 값. 둘 다 t 의 함수다.
- `glowShadow(color, size, k)`: text-shadow · box-shadow 문자열. filter 에는 `glowFilter`.
- `withGlow(ctx, color, size, k, draw)`: canvas 에서 `draw()` 안에서 그린 것만 빛나게 한다.
- `drawHalo(ctx, color, size, k, shape, { layers, grow })`: canvas 도형(rect · circle · line) 바깥으로만 번지는 빛. 작은 점 · 얇은 선은 layers 대신 grow(px)로 빛 원천을 키운다. 편마다 glow 도구를 따로 만들지 않는다.
- `parseColor` · `alphaColor(color, alpha)` · `mixColor(a, b, u)`: CSS 색(#hex, rgb(), color-mix 등)을 읽고, 불투명도를 곱하고, 섞는다. 편마다 색 도구를 따로 두지 않는다.
- `inkFor(fill, a, b)`: 두 글자색 가운데 칸 색 `fill` 과 WCAG 대비가 큰 쪽을 고른다. 값에 따라 밝기가 바뀌는 숫자 칸에 쓰고, 밝기 단계별로 미리 계산해 둔다 (cnn · transformer).
- `boxStyle(kind, emph, { hot, base, fill })` · `putBox(el, kind, emph, opts)` · `drawBox(ctx, rect, kind, emph, opts)`: 요소 상자의 테두리 색 · 배경색 (아래 "박스"). `putBox` 는 DOM 요소에 쓰고, `drawBox` 는 canvas 에 같은 모양을 그린다. 편마다 상자 색 계산을 따로 만들지 않는다.
- `readingStretch(captions, duration)` → `[{ from, to, add }]`: 자막 읽기 시간 규칙(아래 "자막")에 모자란 자막 구간과 모자란 초. captions 는 `setCaption` 에 넘기는 `[{ start, end, html }]` 그대로다. duration 을 주면 마지막 자막의 노출이 duration 에서 끝난다고 본다 (end 가 duration 뒤인 편이 있다). 글자 수는 `captionChars(html)` (태그 · 공백 제외, 엔티티는 한 글자)로 센다.
- `stretchTime(stage, stretches)`: createStage 가 돌려줄 값을 감싸 `[from, to]` 구간을 `to − from + add` 초 동안 고르게 천천히 재생한다. 편 안의 seek · 자막 · 시각 상수는 원래 시각 그대로 쓰고, 플레이어가 보는 `duration` · `steps`(start · end · poster) · `cues` 만 늘인 시각으로 옮긴다. 구간이 겹치면 오류를 낸다. 화면 틀 상태 줄의 진행률(%)은 편 안의 원래 시각 기준이라 늘인 구간에서 플레이어 진행 막대와 조금 다를 수 있다.
- 그 밖에: `tween` · `ease` · `appear` · `applyAppear` · `stepAt` · `setupCanvas` · `mulberry32` · `node`.

## 화면 틀과 여백

- 틀 좌표는 `frameLayout(side, sideWidth)` 가 정한다 (기본 side 폭 640 일 때 main 1144×608 · side 640×936, 스테이지 테두리와 내용 사이 좌우 48 · 상하 40). 편은 이 값을 다시 적지 말고 `frame.main` · `frame.side` 의 크기(`frame.layout`)에 맞춘다.
- side 폭: `createFrame(mountEl, { side: true, sideWidth })` 로 편마다 정한다. 주지 않으면 640 이다. 범위는 480 ~ 744 정수(`SIDE_WIDTH` = `{ min, max, base }`)이고, 벗어나면 가까운 끝값으로 맞추고 콘솔에 한 번 경고한다. header · main · caption 폭은 남은 폭 `1824 − sideWidth − 40` 으로 자동 계산된다 (744 일 때 1040, 480 일 때 1304). 높이는 바뀌지 않는다.
  - 고르는 법: side 의 가장 긴 줄(코드 · 로그)의 폭에 창 안쪽 여백(`--xk-pane-pad`) 양쪽과 테두리를 더한 값. 그 줄 오른쪽 빈 띠가 32px 이하가 되게 한다. 코드 줄은 줄 번호 칸과 줄 좌우 여백까지 넣어 잰다. 코드 줄은 꺾이지 않으므로 이 폭보다 좁게 두지 않는다. 로그 줄은 꺾여도 되지만, 꺾이면 로그 높이 안에 든 줄 수가 줄어든다.
  - 최소 480 은 로그 한 줄(⏺ + 약 30자)이 꺾이지 않는 폭, 최대 744 는 caption 폭이 1040 아래로 내려가 자막이 세 줄로 넘치지 않게 하는 폭이다. side 를 바꾸면 main 폭도 바뀌므로 main 의 내용 배치와 자막 두 줄을 다시 확인한다.
- 상자 안쪽 여백은 토큰만 쓴다. kit 상자(코드 창 · 로그)는 `--xk-pane-pad`(12px), 편 안의 작은 상자 · 카드 · 표 칸은 `--xk-box-pad`(세로 6px · 가로 10px, 따로 쓰면 `--xk-box-pad-y` · `--xk-box-pad-x`). JS 는 `readTheme().space`. 테두리와 글자 사이가 한 글자 폭(약 12px)을 넘지 않게 한다.
  - 좁은 칸의 좌우 여백은 `--xk-box-pad-tight-x`(7px, JS 는 `space.boxPadTightX`)다. 셋이 모두 맞을 때만 쓴다: 칸 폭이 배치로 고정되어 넓힐 수 없다, 글자가 이미 최소 크기(`--xk-size-small`)다, 가장 긴 내용이 `--xk-box-pad-x` 로는 들어가지 않는다. 테두리 바깥선에서 글자까지가 `--xk-gap`(8px)이 되는 값이고 이보다 좁히지 않는다 (그래도 안 들어가면 내용을 줄이거나 배치를 바꾼다). 위아래는 `--xk-box-pad-y` 그대로다 (kraft 의 record 칸).
- 빈 띠 금지: 단계 poster 와 내용이 다 나온 시각에, 어느 상자에도 한 변에 한 줄 높이(약 32px)보다 큰 빈 띠가 없어야 한다. 상자를 내용 크기로 줄이거나 내용(글자 · 줄 높이 · 칸)을 키운다. 내용이 아직 등장하기 전의 빈 자리는 괜찮다.
- 상자 높이는 그 장면에 나올 내용의 최대 크기로 `createStage` 때 정하고 t 에 따라 바꾸지 않는다. 코드 창은 `maxLines` · `fit` 을 쓴다.
- side 는 첫 내용과 함께 나타난다 (`createFrame({ sideAt })`, 값은 side 에 첫 코드 줄이나 로그 항목이 나오는 시각). 로그 상자는 첫 항목과 함께 나타난다 (`createLog` 기본). t=0 에 빈 테두리 상자를 보이지 않는다.
- main 의 한쪽에 큰 빈 영역(main 폭 · 높이의 15% 이상)을 남기지 않는다.

## 자막

- 노출 구간(그 자막이 시작한 때부터 다음 자막이 시작할 때까지)은 `공백 뺀 글자 수 / 12 + 0.75` 초 이상이다. 못 맞추면 문장을 줄이거나 타임라인을 늘린다.
  - 타임라인을 늘릴 때는 편의 시각 상수를 고치지 않고 kit 의 `readingStretch` · `stretchTime` 으로 모자란 자막 구간만 천천히 재생한다. createStage 의 return 을 `return stretchTime({ duration, steps, seek, ready, cues }, readingStretch(CAPTIONS, DURATION))` 로 감싼다 (`kubernetes/stage.js`). 자막 문구를 고쳐 글자 수가 바뀌어도 늘일 구간이 저절로 다시 계산된다.
  - 늘인 구간은 그 안의 움직임이 모두 같은 비율로 느려진다. 한 자막에서 2초 넘게 모자라면 문장을 줄이거나 자막을 나눌 수 있는지 먼저 본다.
- 자막은 두 줄 이하다. 세 줄이 되면 문장 경계에서 자막 둘로 나눈다.
- 약자는 편마다 자막에서 처음 나올 때 한 번 `약자(풀이)` 로 적는다 (`CRI(Container Runtime Interface)`). 풀이는 영어 정식 이름이고, 약자가 `<em>` 안이면 풀이는 `</em>` 뒤에 둔다. 자막에 없고 화면 글자에만 나오는 약자는 그 편에서 처음 보이는 자리에서 풀이한다. 제품 이름, 코드 · 파일 · 설정 이름, 단위, 수식 기호는 풀지 않는다.
- 자막이 설명하는 대상은 그 시각에 화면에서 강조되어 있어야 한다. 자막이 그림보다 앞서거나 뒤처지지 않게 한다.
- 예시 모델에서 나온 결과(손으로 만든 가중치, seed 로 뽑은 값)는 자막에서 "이 예시에서" 라고 밝힌다.
- 핵심어는 `<em>` 으로 감싼다. 배경 막대 없이 글자색과 glow 로만 강조되고, 자막이 반쯤 떠오른 뒤 글자색이 본문색에서 강조색으로 바뀌며 glow 가 함께 켜진다.
- 강조색은 class 로 고른다. class 가 없으면 accent(주황)다. 예: `<em class="green">통과</em>`

  | class | 색 | 뜻 |
  |---|---|---|
  | (없음) | accent 주황 | 지금 봐야 할 것 하나 (현재 줄, 현재 포인터, 지금 움직이는 것) |
  | `green` | green | 성공 · 통과 · 선택됨 · 확정 · 최종 결과 · 정답 |
  | `red` | red | 실패 · 거절 · 버림 · 위험 · 한계 · 비용 |
  | `blue` | blue | 입력 · 질문 · 쿼리 · 원본 값 · 정보 |
  | `cyan` | cyan | 데이터 흐름 · 경로 · 주소 · 저장소 |
  | `yellow` | yellow | 비교 중 · 주의 · 대기 |

- 주황 `<em>`(class 없음)은 편마다 절반 이하로 둔다. 나머지는 뜻에 맞는 색을 쓴다. 같은 뜻은 편 안에서 늘 같은 색이고, 편 그림 · 상태 줄 · 로그 점에도 같은 뜻으로 쓴다.
- 색만으로 뜻을 전하지 않는다. 글자 · 기호(✓ ✗ + −) · 위치가 함께 뜻을 말해야 한다.

## glow

- 강조색과 의미색 요소만 빛난다. 회색 요소는 빛나지 않는다.
- 강조 여부는 불리언으로 색(강조색 또는 회색)을 고른다. `pulse` 는 glow 세기에만 쓰고 색을 바꾸지 않는다 (pulse 가 골일 때 요소가 회색으로 바뀌면 안 된다). `flash` 는 짧은 순간 색을 강조색 쪽으로 당기는 데 써도 된다.
- `lg` 는 한 화면에 하나, "지금 봐야 할 것" 에만 쓴다.
- 바탕 glow, 화면 전체 bloom 은 넣지 않는다. canvas 그림자는 수십 개 이하의 강조 요소에만 쓴다.
- 읽어야 할 보조 문구(면책 문구, 사실 설명)는 `dim` 이상을 쓴다. `faint` 는 장식이나 단위처럼 읽지 않아도 되는 것에만 쓴다.

## 박스

편이 그리는 요소 · 오브젝트 상자(구성 요소, 노드, 카드, 칸, 칩)의 규칙이다. 시범 적용은 `kubernetes/` 에 있다.

kit 부품(화면 틀 · 코드 창 · 로그 · 상태 줄 · 구분선)의 선은 `--xk-border`(1px, `line-strong`) 그대로이고 이 절의 대상이 아니다. 틀은 얇은 회색, 오브젝트는 굵은 색 테두리라서 둘이 한눈에 갈린다.

### 모양

| | 테두리 | 배경색 | glow |
|---|---|---|---|
| 평소 | 2px. 종류 색을 65% 남기고 바탕색과 섞은 색 | 없음 | 없음 |
| 강조 | 2px. 강조색 그대로 | 강조색 × 0.16 | 위 "glow" 규칙을 따른다 (`md`, 지금 봐야 할 것 하나만 `lg`) |

- 값은 토큰에 있다: `--xk-box-border`(2px) · `--xk-box-dim`(0.65) · `--xk-box-fill-alpha`(0.16). JS 는 `readTheme().box` = `{ border, dim, fillAlpha, grow }`. 편에 숫자를 다시 적지 않는다.
- 색은 kit 이 계산한다. DOM 은 class `xk-box` 와 `putBox`, canvas 는 `drawBox` 를 쓴다. 둘 다 `boxStyle` 의 값을 쓰므로 같은 색이 나온다.
- 굵기 토큰은 하한이다. 어떤 테두리도 이 규칙을 적용하기 전보다 얇아지면 안 된다. 원래 다른 상자보다 굵게 그리던 것은 한 단계 굵게 둔다: `width: box.border + box.grow` (3px). 숫자를 직접 적지 않는다. 한 단계 굵게는 원래 있던 굵기 차이를 지키는 데만 쓰고 새로 만들지 않는다. 경우는 둘이다.
  - 그 단계의 주인공임을 보이던 선택 틀 · 커서: 화면에 하나에만 쓴다 (cnn 의 kernel 창).
  - 굵기로 상태를 구분하던 상자 여럿: 그 상태인 상자 모두에 쓴다. 상태는 강조색 · 배경색이 먼저 말하고 굵기는 거든다. `emph` 와 함께 움직이게 `width: box.border + box.grow * emph` 로 주고, 범례의 표본도 같은 굵기로 맞춘다 (consistent-hashing 의 옮겨진 key 칸). 0.5px 처럼 토큰에 없는 중간 굵기는 만들지 않는다.
  - DOM 상자는 `border-width: calc(var(--xk-box-border) + var(--xk-box-grow))` 다. 크기가 내용에 따라 정해지는 상자는 안쪽 여백에서 `--xk-box-grow` 를 한 번 더 뺀다.
- 선은 실선이다. 점선은 아직 정해지지 않은 것(후보, 응답이 끊긴 것)에만 쓴다. DOM 은 `border-style: dashed`, canvas 는 `dash: true`.
- 모서리는 `--xk-radius`, 작은 칸 · 칩은 `--xk-radius-sm`.
- 요소 상자가 아닌 것은 그대로 둔다: 빈 자리 표시(1px `faint` 점선), 구분선, 연결선, 괄호.
- 물러난 상자(지금 범위 밖 · 비활성)는 종류 색을 한 단계 내린다: 색 종류는 회색(`dim`), 회색 종류는 `faint`. `emph` 는 0 이고 굵기는 그대로다. 예: kubernetes 의 응답 없는 node(indigo → 회색 점선), quicksort 의 현재 구간 밖 칸(회색 → `faint`).
  - 물러난 상자와 상태는 다르다. 응답이 끊긴 상자라도 자막 · 하단 수치가 그 죽음을 말하고 있어 계속 읽어야 하는 동안은 물러난 상자가 아니라 red 상태다: `hot: "red"` 에 `fill` 을 낮춰 둔다 (점선은 그대로 둬도 된다. kraft 05 의 죽은 controller). 회색 점선은 아직 아무도 그 상태를 말하지 않는 구간에만 쓴다 (kubernetes 의 node 는 API 가 NotReady 를 알기 전까지만 회색 점선이고, 알려진 뒤에는 red 상태다).
  - `faint` 테두리는 바탕 대비 1.66:1 로 3:1 아래다. 일부러 물러나게 한 상태라 예외로 둔다. 조건은 셋이다: 같은 화면에 평소 모양의 같은 종류 상자가 있어 차이가 "범위 밖" 으로 읽힌다, 그 상자를 지금 읽지 않아도 내용을 따라갈 수 있다, 범위 안으로 돌아오면 평소 모양으로 돌아온다.

### 종류 색 고르는 법

종류는 그 편에서 같은 역할을 하는 오브젝트의 묶음이다 (kubernetes 의 control plane 구성 요소 · node · Pod).

1. 화면에 나오는 상자를 종류로 묶는다. 색을 쓰는 종류는 편마다 3~4개 이하다. 더 많으면 묶거나 회색으로 둔다.
2. 종류마다 색을 고른다.
   - 뜻이 정해진 색은 그 뜻인 종류에만 쓴다. `blue` 는 입력 · 원본, `cyan` 은 데이터 흐름 · 경로 · 저장소다.
   - 뜻이 없는 종류는 `violet` · `indigo` · `pink` · `orange` 에서 고른다.
   - `green` · `red` · `yellow` · `accent` 는 종류 색으로 쓰지 않는다. 상태와 "지금 봐야 할 것" 을 말하는 강조색(`hot`)으로만 쓴다.
   - 회색(`dim`, 기본값)으로 두는 종류: 상태 색으로 자주 바뀌는 오브젝트(Pod, 정렬 칸)와 여러 개가 줄지어 나오는 칸. 종류 색과 상태 색이 한 상자에서 다투지 않는다.
3. 이웃한 상자끼리 색이 갈리는지 화면에서 확인한다. 평소 테두리는 어두워서 가까운 색이 비슷해 보인다. red 상태가 나오는 화면에서는 `pink` · `orange` 종류를 그 옆에 두지 않는다 (kubernetes 에서 pink Pod 가 Terminating 의 red 와 헷갈렸다). `indigo` 와 `blue`, `violet` 과 `pink` 도 이웃한 종류에 같이 쓰지 않는다.
   - `orange` 종류 색은 `accent` 와 색상이 같고 밝기만 다르다. `orange` 종류 상자와 이웃한 상자에는 `accent` 를 `hot` 으로 쓰지 않는다 (accent 강조 테두리와 orange 평소 테두리가 같은 색 상자로 보인다). 그 자리의 강조는 `hot` 을 주지 않고 종류 색으로 한다.
4. 같은 종류는 편 안에서 늘 같은 색이다. 종류 → 색 표를 `stage.js` 위쪽에 상수로 둔다 (`kubernetes/stage.js` 의 `KIND`).
5. 색만으로 종류를 전하지 않는다. 상자의 이름(제목 · label)이 함께 말한다.

### 강조

`putBox(el, kind, emph, opts)` · `drawBox(ctx, rect, kind, emph, opts)` 의 값이다.

- `emph`: 강조 정도 0..1. 불리언으로 0 이나 1 을 고른다. 순간 강조는 `flash(t, at)` 값을 넣는다 (강조색에서 평소 색으로 부드럽게 돌아온다). `pulse` 는 넣지 않고 glow 세기에만 쓴다.
  - 종류 색과 `hot` 의 색상이 다르면 `emph` 가 0 과 1 사이인 동안 테두리가 두 색의 중간색을 지난다 (violet → yellow 는 분홍빛 베이지, violet → accent 는 탁한 분홍). `flash` 의 0.2초 안팎은 괜찮지만, 중간색이 다른 뜻 색(red · orange)처럼 보이지 않는지 그 순간을 화면에서 확인한다. 거슬리면 `emph` 는 불리언으로 두고 `flash` 값은 `fill` · `glow` 에만 준다.
- `hot`: 강조될 때의 색. 뜻으로 고른다.

  | 경우 | `hot` | kubernetes 의 예 |
  |---|---|---|
  | 그 오브젝트가 지금 일한다 | 주지 않는다 (종류 색) | 요청이 닿은 kube-apiserver, 날아가는 `web.yaml` 조각 |
  | 지금 봐야 할 것 하나 | `accent` | 자막이 설명하는 구성 요소, 선언형 카드 |
  | 상태 | `green` · `red` · `yellow` | 고른 후보 칸, NotReady node, Terminating Pod |

- `fill`: 배경색 세기 0..1. 주지 않으면 `emph` 와 같다.
  - 오래 이어지는 상태는 낮춘다. NotReady node 는 설명하는 동안만 1 이고 그 뒤에는 0.5 다.
  - 테두리만 상태 색으로 두려면 0 (제외한 후보 칸).
  - 숫자 · 글자가 적힌 칸(행렬 칸, 계산 줄, 결과 칸) 위에 얹는 선택 틀 · 커서는 0. 값을 가리지 않는다. 색이 곧 읽어야 하는 수치인 격자(heatmap)도 0 이다.
  - 숫자 없이 밝기만 있는 격자(픽셀 그림) 위의 틀은 원본에 배경색이 있었을 때만 둔다. 세기는 토큰 그대로다 (cnn 의 kernel 창). 원본에 없었으면 새로 깔지 않는다.
  - 상태가 바뀐 순간만 배경색을 깔려면 `flash` 값을 준다.
- `base`: 뒤로 선이 지나가는 상자는 `"bg"` 를 준다. 바탕색 위에 배경색을 섞은 불투명한 색이 된다. 주지 않으면 배경이 비친다.
- `glow` · `glowSize`: 강조된 상자에만 준다 (평소에는 0). `hot` 색으로 빛난다. `glow` 를 주는 상자에는 seek 마다 준다.
- `halo` (`drawBox` 만): 빛을 진하게 할 때 `drawHalo` 의 `{ layers, grow }` 를 그대로 준다. 큰 상자는 `layers` 대신 `grow` 를 쓴다. 주지 않으면 한 겹이다.
- `width` (`drawBox` 만): 굵기를 바꿀 때만 준다. 주지 않으면 `box.border` 다. 한 단계 굵게는 `box.border + box.grow` (위 "모양" 의 하한 규칙), 크기가 변하는 상자는 `lerp` 한 값, 0 이면 테두리 없이 배경색만 그린다.
- `dash` (`drawBox` 만): 점선. `true` 면 CSS 의 `dashed` 와 비슷한 무늬, 배열이면 `setLineDash` 에 그대로 넘긴다.
- 테두리 · 배경색만 흐리게 하고 안의 글자는 그대로 둘 때 (상자가 갈라지거나 합쳐지는 장면): 요소 `opacity` 는 글자까지 흐리므로 쓰지 않는다. DOM 은 `putBox` 대신 `const s = boxStyle(kind, emph, opts)` 의 색에 `alphaColor(s.border, k)` · `alphaColor(s.fill, k)` 를 곱해 `put` 으로 쓴다 (rag 의 문서 상자 → chunk 카드). canvas 는 `drawBox` 를 부르는 쪽의 `ctx.globalAlpha` 를 쓴다.
- 강조된 상자 안의 글자색은 바꾸지 않아도 된다 (아래 "대비"). 상태를 말하는 글자만 그 상태 색으로 둔다.

### 대비

배경색 0.16 과 평소 테두리 0.65 는 아래 값이 나오는 한계다 (다크 팔레트, 바탕 `#000000`, WCAG 대비).

| 무엇 | 가장 낮은 값 | 기준 |
|---|---|---|
| 강조 배경색 위 `fg` 글자 | 11.08:1 (yellow 배경) | 4.5:1 |
| 강조 배경색 위 `dim` 글자 | 4.57:1 (yellow 배경) | 4.5:1 |
| 강조 배경색 위 색 글자 (10색 × 10색) | 5.01:1 (yellow 배경 위 accent 글자) | 4.5:1 |
| 평소 테두리와 바탕 | 3.04:1 (회색) | 3:1 |
| 강조 테두리와 바탕 | 6.67:1 (accent) | 3:1 |
| 물러난 테두리(`faint`)와 바탕 | 1.66:1 | 예외 (위 "모양" 의 물러난 상자) |

- 토큰을 올리면 깨진다. 배경색이 0.18 이면 yellow 배경 위 `dim` 글자가 4.30:1 이다.
- `faint` 글자는 배경색 위에서 2:1 안팎이다. 강조된 상자 안에서도 읽을 글자는 `dim` 이상이다.
- 토큰에 없는 색을 상자 글자에 쓰면 그 색으로 다시 계산한다.

### 크기와 글자 자리

테두리는 안쪽으로 굵어진다. 상자의 바깥 크기 · 위치와 안의 글자 자리는 1px 테두리 때와 같아야 한다.

- DOM: `.xk-stage` 안은 모두 `box-sizing: border-box` 다. 굵어진 만큼(`--xk-box-grow`, 1px)을 안쪽 값에서 뺀다.
  - `padding: var(--xk-box-pad)` 는 `var(--xk-box-pad-thick)` 으로 바꾼다 (따로 쓰면 `--xk-box-pad-thick-x` · `-y`). 좁은 칸("화면 틀과 여백" 의 `--xk-box-pad-tight-x`)은 `--xk-box-pad-thick-tight-x`(6px), JS 는 `space.boxPadTightX - box.grow` 다.
  - 그 밖의 padding 은 `calc(<값> - var(--xk-box-grow))`.
  - 상자 안의 `position: absolute` 자식은 `top` · `right` · `bottom` · `left` 에서 `var(--xk-box-grow)` 를 뺀다.
  - 이미 2px 인 상자는 뺄 것이 없다. 굵기만 토큰으로 바꾼다. 2px 보다 굵던 것은 위 "모양" 의 하한 규칙을 따른다.
- JS 로 크기 · 좌표를 계산하는 편: 테두리는 `space.border` 대신 `box.border`, 여백은 `space.boxPadX - box.grow` · `space.boxPadY - box.grow` 를 쓴다. 테두리 + 여백의 합이 전과 같은지 확인한다.
- canvas: `drawBox` 의 `rect` 는 바깥 크기다. 선은 그 안쪽에 그려진다. 값 격자를 감싸는 선택 틀처럼 안쪽을 덮으면 안 되는 상자는 `rect` 를 굵기만큼 넓혀서 준다.
- 윗선에 얹는 제목은 `.xk-pane-title` 을 상자의 직계 자식으로 둔다. kit 이 굵은 선 가운데에 맞춘다. 제목 바탕은 테두리와 그 아래 1px 까지 가린다 (여유가 없으면 배율에 따라 테두리가 글자 뒤로 비친다). 편에서 이 바탕을 덮어쓰지 않는다.
  - 예외: 제목이 상자보다 넓어 세로 테두리 위를 지나는 상자는 아래 절반이 비어 있어 테두리가 글자 뒤로 비친다. 그 상자에 배경색이 깔리지 않을 때에 한해 편에서 `background: var(--xk-bg)` 로 전부 채운다 (rag 의 문서 상자).

### DOM 예시

```css
/* stage.css: 테두리 · 배경색은 적지 않는다. 자리와 여백만 정한다 */
.k8s .k8s-comp {
  position: absolute;
  padding: var(--xk-box-pad-thick);
}
```

```js
import { flash, node, pulse, putBox } from "../kit/kit.js";

// 종류 → 색. 같은 종류는 편 안에서 늘 같은 색이다
const KIND = { plane: "violet", path: "cyan", pod: "dim" };

// createStage: class 로 종류 색을 정한다 (seek 전에도 평소 모양이다)
const sched = node(parent, "div", `xk-box xk-box-${KIND.plane} k8s-comp`);
const pod = node(parent, "div", "xk-box k8s-pod"); // 회색은 class 가 없다

// seek(t): 상자마다 매번 부른다
const focus = t >= T.schedOn && t < T.schedOff; // 불리언
putBox(sched, KIND.plane, focus ? 1 : 0, {
	hot: "accent", // 지금 봐야 할 것 하나
	glow: focus ? 0.6 + 0.4 * pulse(t, 1.6) : 0, // pulse 는 glow 세기에만
	glowSize: "lg",
});
putBox(pod, KIND.pod, running ? 1 : 0, {
	hot: "green", // 상태
	base: "bg", // 뒤의 연결선을 가린다
	fill: flash(t, T.running), // 바뀐 순간에만 배경색
	glow: running ? 0.25 : 0,
});
```

t 에 따라 바뀌지 않는 상자는 `putBox` 없이 class 와 변수만 쓴다: `--xk-box-on`(강조 0..1) · `--xk-box-hot`(강조색) · `--xk-box-fill`(배경색 세기 0..1, 기본은 `--xk-box-on`) · `--xk-box-base`(바탕). 예: `.<편> .is-done { --xk-box-on: 1; --xk-box-hot: var(--xk-green); --xk-box-fill: 0.6; }`. `putBox` 를 부르는 상자에는 변수를 쓰지 않는다 (인라인 값이 이긴다).

범례 표본처럼 t 에 따라 바뀌는 다른 상자와 같은 JS 상수를 써야 하는 정적 상자는 `createStage` 에서 `putBox` 를 한 번 불러도 된다 (같은 값을 CSS 에 따로 적지 않는다).

### canvas 예시

```js
import { drawBox } from "../kit/kit.js";

// seek(t): 전부 지운 뒤 다시 그린다. rect 는 바깥 크기 { x, y, w, h, r }
const rect = { x, y, w, h, r: theme.radius };
drawBox(ctx, rect, "indigo"); // 평소
drawBox(ctx, rect, "indigo", 1, { hot: "accent", glow: 0.8, glowSize: "lg" }); // 지금 봐야 할 것
drawBox(ctx, rect, "dim", 1, { hot: "green", base: "bg" }); // 상태 + 뒤를 가린다
drawBox(ctx, cursor, "yellow", 1, { fill: 0, glow: k, halo: { layers: 2 } }); // 값 격자 위 선택 틀
drawBox(ctx, slot, "dim", 0, { dash: true }); // 아직 정해지지 않은 것
```

글자는 `drawBox` 뒤에 그린다. 색만 필요하면 `boxStyle(kind, emph, opts)` 가 `{ width, border, fill, filled }` 를 돌려준다.

### 기존 편에 적용하는 순서

1. 테두리를 전부 찾는다: `rg -n "border|strokeRect|roundRect|lineWidth|borderColor" <편>/`.
2. 셋으로 나눈다: 요소 상자(이 절) · kit 부품과 구분선(그대로) · 빈 자리 표시 같은 장식(그대로).
3. 종류 → 색 표를 `stage.js` 위쪽에 만든다.
4. DOM 상자에 `xk-box` class 를 붙이고 stage.css 의 `border` · `background` 선언을 지운다. 안쪽 값에서 `--xk-box-grow` 를 뺀다.
5. `put(el, "borderColor" · "background" · "boxShadow", …)` 를 `putBox` 한 번으로 바꾼다. canvas 의 `strokeRect` · `roundRect` 는 `drawBox` 로 바꾼다.
6. 자막 · 타임라인 · 큐는 건드리지 않는다. 아래 "검증 체크리스트" 의 박스 항목을 확인한다.

## 효과음

소리는 화면의 일부가 아니다. `seek(t)` 와 결정성 규칙은 그대로이고, 소리는 플레이어가 재생 중에만 낸다. 기본은 꺼짐이다.

### 공통 소리 6개

id 는 `kit.js` 의 `SFX_IDS` 와 같다. 파일은 `kit/sfx/<id>.webm` 과 `kit/sfx/<id>.mp3` 이다. 파일은 `explainers/_sfx/build.py` 가 earshot 으로 만든다 (`_sfx/` 는 배포에서 빠진다).

| id | 언제 | 누가 |
|---|---|---|
| `step` | 단계가 바뀔 때 (`steps[].start`, t=0 제외) | 플레이어가 낸다. 편은 넣지 않는다 |
| `tick` | 값 하나가 바뀜, 포인터 한 칸 이동, 비교 한 번 (yellow · accent 의 작은 flash) | 편의 `cues` |
| `pop` | 새 요소가 나타남 (새 칸 · 상자 · token · Pod) | 편의 `cues` |
| `move` | 데이터가 이동함 (점 · 메시지 · 조각이 날아감, cyan 흐름) | 편의 `cues` |
| `ok` | 통과 · 선택 · 확정 · 최종 결과 (green) | 편의 `cues` |
| `err` | 거절 · 버림 · 실패 · 위험 (red) | 편의 `cues` |

### `cues` 계약

- 형식: `cues: [{ t, id, gain? }]`. 없으면 `step` 소리만 난다.
  - `t`: 초. `0 ≤ t ≤ duration`, 오름차순(같은 값은 괜찮다). 타임라인 상수로 계산한 부동소수(80.39999… 등)라도 된다. 플레이어는 범위 · 순서 · 이동 자리 비교에서 1µs 차이를 같은 시각으로 본다.
  - `id`: `tick` · `pop` · `move` · `ok` · `err` 중 하나. `step` 은 쓰지 않는다.
  - `gain`: 0.3 ~ 1, 기본 1 (1 이면 키를 빼도 된다). 마스터 음량(0.5)에 곱한다.
- 플레이어는 큐 객체를 읽기만 하고 고쳐 쓰지 않는다. freeze 하지 않아도 된다.
- `createStage` 때 한 번 계산하는 상수 배열이다. 난수 · 시계를 쓰지 않는다. `t` 는 그 사건의 시각 연출(flash · 등장 · 비행 시작)과 같은 타임라인 상수에서 계산하고, 숫자를 따로 다시 적지 않는다.
- "지금 봐야 할 사건" 에만 단다. lg glow · flash 가 붙는 순간이 기준이다.
- 밀도
  - 큐 사이는 최소 0.25초(1x 기준)다.
  - 어느 1초 구간에도 큐는 2개 이하다 (플레이어의 `step` 포함).
  - 같은 사건이 여러 번 반복되면 대표 1~2번에만 달고, 나머지는 빼거나 `gain` 을 낮춘다.
- 소리를 달지 않는 것: 코드 타이핑, 자막 등장, heartbeat · pulse 같은 반복 장식, 등장 모션만 있는 보조 문구.
- 잘못된 큐(모르는 id, 앞 큐보다 이른 t, 범위 밖 t · gain)는 그 큐만 건너뛰고, 페이지를 열 때 콘솔에 경고 한 줄로 모아 알린다. 소리가 꺼져 있어도 검사하므로 콘솔을 보면 바로 안다.

### 플레이어 동작

- 토글: 컨트롤 바의 소리 버튼(`꺼짐` · `켜짐` 글자, `aria-pressed`)과 키 `m`. 설정은 localStorage `xk-sound`(`"on"` · `"off"`)에 기억한다.
- 꺼져 있으면 AudioContext 를 만들지 않고 소리 파일도 받지 않는다(요청 0).
- 켜면 그 조작 안에서 AudioContext 를 만들고 6개 파일을 받아 decode 한다.
  - webm(Opus)을 먼저 쓴다. `canPlayType` 이 Opus 를 못 튼다고 하거나 받기 · decode 에 실패하면 mp3 를 쓴다.
  - `step` 파일이 두 형식 모두 안 되면 나머지는 받지 않는다.
- localStorage 가 켜짐이면 페이지를 연 뒤 첫 클릭이나 키 입력에서 AudioContext 를 만든다. 그 전에는 조용히 있다 (버튼 글자 `켜짐` 이 흐리게 보이고 title 이 이유를 말한다). 브라우저는 조작 없이 만든 AudioContext 를 막고 콘솔에 경고하기 때문이다.
- 쓸 수 없으면(Web Audio 없음, 파일을 받지 못함, 오디오 출력을 열지 못함) 버튼을 `aria-disabled` 로 두고 이유를 title 로 보인다. 설정은 꺼짐으로 바꾼다. 콘솔에는 아무것도 찍지 않는다 (404 요청 자체는 브라우저가 네트워크 오류로 보인다).
- 예약
  - 재생 중 시계가 앞으로 지나가는 구간의 큐만 낸다. 매 프레임 앞으로 0.15초(벽시계) 안에 올 큐를 AudioContext 시각에 예약한다.
  - 한 큐는 한 번만 난다. 반복 재생에서는 바퀴마다 한 번씩이고, 끝 → 0 경계를 넘는 큐도 미리 예약한다.
  - 재생 속도(0.5x · 2x)는 간격만 바꾼다. 음 높이는 그대로다.
  - 정지 · seek · 속도 바꿈 · 반복 바꿈 · 슬라이더 누름 때는 화면이 아직 닿지 않은 예약을 거둔다. 이미 시작된 소리는 끊지 않고 낸 것으로 친다.
- 건너뛰기: 스크럽, ←/→, 단계 칩 · 숫자키, Home · 처음부터, `?t=` 시작, 반복으로 0 으로 돌아감.
  - 지나간 큐를 몰아서 내지 않는다.
  - 이동한 자리에 놓인 큐는 낸다. 예: 재생 중 단계 칩을 누르면 그 단계의 `step` 소리가 난다.
  - 이동 직후 첫 프레임(약 16ms 안)에 낸다.

## 검증 체크리스트

- 결정성 쌍: 같은 t 를 다른 경로(처음부터 차례로, 거꾸로, 건너뛰기)로 seek 한 뒤 DOM(innerHTML) 과 canvas 픽셀이 같다.
- seek 한 번이 평균 4ms 이하다.
- 자막 읽기 속도: 모든 자막의 노출 구간이 `공백 뺀 글자 수 / 12 + 0.75` 초 이상이다 (`stretchTime` 으로 늘인 뒤의 재생 시각 기준). 자막은 두 줄 이하다.
- 단계 내용을 고친 뒤 그 단계의 poster 가 여전히 대표 화면이다 (등장과 핵심어 강조색 전환이 끝난 시각).
- 콘솔 오류 · 경고가 0 이다.
- 박스 모양: 요소 상자의 테두리가 `--xk-box-border` 굵기이고 종류 → 색 표대로다. 적용 전보다 얇아진 테두리가 없다. 평소에는 배경색 · glow 가 없고, 강조된 상자에만 있다. `lg` 는 화면에 하나다. 단계마다 poster 와 강조 순간을 눈으로 본다.
- 박스 크기: 테두리를 굵게 하기 전과 상자의 바깥 크기 · 위치, 안의 글자 자리가 같다 (전후 스크린샷을 겹쳐 본다). 글자가 테두리에 닿거나 잘리지 않는다.
- 박스 대비: 강조 배경색 위의 읽을 글자가 4.5:1 이상이다. 토큰 색 그대로면 `fg` · `dim` · 색 글자는 통과한다. `faint` 글자와 편이 따로 만든 색은 다시 계산한다.
- `cues`: 오름차순 · id · 범위 · 밀도 규칙을 지키고, 콘솔에 `stage.cues` 경고가 없다. 큐마다 그 시각에 화면에서 무엇이 빛나는지 적어 둔다.
- lint: `biome check --write <js>`, `bunx prettier --write <html·css>`, `rumdl fmt --extend-disable MD013 <md>`, `typos <파일>`.
