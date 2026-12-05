# pixelcore

[xikhar/pixelcore](https://github.com/xikhar/pixelcore) 에 들어 있는 WebGL2 픽셀아트 엔진으로 직접 만든 데모 장면 「Riverside Night」다. 비 오는 밤의 돌 선착장, 건너편 마을 창문이 비치는 강, 다가가면 켜지는 등불, 등불을 단 배가 나오고, 캐릭터를 ← → (A / D) 로 걸게 할 수 있다. 스프라이트 시트나 미리 그린 이미지는 쓰지 않았다. 평면(레이어), 모양 × 형태 × 재질로 칠한 표면, 엔진이 계산하는 빛, 모션 연산자로만 그렸다.

pixelcore 는 Agent Skill(`SKILL.md` + references + Node 스크립트 + 엔진)이다. 이 디렉토리에는 스킬을 설치하지 않았고, 엔진 사본과 장면 파일만 있다. 장면은 스킬의 grey starter 구조(`assets/starter/main.js`)를 바탕으로 내용을 전부 새로 짰다.

빌드 없는 정적 페이지 묶음이다. GitHub Pages 배포 시 디렉토리를 그대로 복사한다. 소개 페이지(`index.html`)는 test_pages 공용 `../common/doc.css` 를 불러쓰므로 `common/` 이 이 디렉토리와 같은 깊이에 함께 있어야 한다.

## 구성

| 경로                 | 내용                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `index.html`         | 소개 페이지. 데모를 iframe 으로 띄우고 디버그 뷰 · 날씨 · 일시정지를 바꾼다. 장면 구성과 pixelcore 개념 설명         |
| `demo/index.html`    | 캔버스 하나짜리 데모 페이지. 단독으로 열어도 된다                                                                    |
| `demo/main.js`       | 장면 전체(팔레트, 평면, 표면, 빛, 모션, 캐릭터). 이 저장소에서 작성                                                  |
| `demo/engine/`       | 원본 `skills/pixelcore/assets/engine/` 사본(0.1.0, `0f42933`). 수정하지 않는다. ES module 146개, 의존성 없음          |
| `demo/engine/LICENSE`| pixelcore MIT License                                                                                                 |

소개 페이지의 View 버튼은 iframe 안 엔진의 page contract(`window.__px.set({ view })`, `__px.pause()`)를 불러 다시 불러오지 않고 바꾼다. 날씨는 장면을 만들 때 읽는 URL 파라미터라 iframe 을 다시 불러온다. `demo/engine/` 은 저장소 `typos.toml` 에서 검사 제외한다.

## URL 파라미터

`demo/` 에 붙인다. 엔진 page contract 의 파라미터와 장면 자체 파라미터(`weather`)다.

| 파라미터  | 값                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------ |
| `view`    | `final`(기본) `albedo` `normal` `depth` `light` `sun` `gi` `occlusion` `emissive` `material` `bloom` 등 |
| `weather` | `rain`(기본) `snow` `none`                                                                             |
| `seed`    | 장면 seed(기본 1). 집 크기 · 창문 · 바람이 바뀐다                                                      |
| `paused`  | `1` 이면 멈춘 채 시작                                                                                  |
| `t`       | 그 시각(초)의 상태로 이동. 같은 seed · t 는 같은 화면                                                   |
| `nohud`   | `1` 이면 왼쪽 위 제목 패널을 숨긴다                                                                    |

## 확인 (로컬)

ES module 이라 파일로 직접 열면 동작하지 않는다. `../common/doc.css` 도 불러쓰므로 상위 `test_pages` 를 루트로 정적 서버를 띄운다. WebGL2 가 되는 브라우저가 필요하다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/pixelcore/
```

작업 중에는 스킬의 Node 스크립트(`shot.mjs`, `harness.mjs`)로 headless Chrome 캡처를 찍어 확인했다(콘솔 · GL 에러 0, 60 fps). 스크립트는 이 디렉토리에 옮기지 않았다.

## 엔진 갱신

원본을 받아 엔진과 LICENSE 만 다시 복사한다.

```bash
git clone --depth 1 https://github.com/xikhar/pixelcore /tmp/pixelcore
rm -rf test_pages/pixelcore/demo/engine
cp -r /tmp/pixelcore/skills/pixelcore/assets/engine test_pages/pixelcore/demo/engine
cp /tmp/pixelcore/LICENSE test_pages/pixelcore/demo/engine/
```

갱신 후 `index.html` 과 이 README 의 버전 · 커밋 표기를 맞추고, 엔진 API 가 바뀌었으면 `demo/main.js` 를 고친다.
