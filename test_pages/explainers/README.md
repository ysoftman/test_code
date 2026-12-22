# Explainers

기술 개념을 단계별 애니메이션으로 설명하는 페이지 모음이다. 영상 파일이 아니라 브라우저에서 바로 재생한다. 빌드 없는 정적 페이지(vanilla ES module)이고, GitHub Pages 배포 시 디렉터리를 그대로 복사한다. README.md 와 이름이 `_` 로 시작하는 파일 · 디렉터리는 배포하지 않는다.

`kit/` 는 모든 편이 함께 쓰는 디자인 설정 · 플레이어 · 스테이지 작성 도구다. 새 편을 만들 때는 [`kit/README.md`](kit/README.md) 를 본다.

## 사용 기술

- 글꼴 [Fira Code](https://github.com/tonsky/FiraCode): Google Fonts 에서 받는다.
- 한글 글꼴 [D2Coding](https://github.com/naver/d2-coding-font): 기기에 설치돼 있으면 쓰고, 없으면 [나눔고딕코딩](https://github.com/naver/nanumfont)(Nanum Gothic Coding)을 Google Fonts 에서 받는다.
- 외부 JS 라이브러리는 쓰지 않는다.
- 참고: 화면을 시간 t 의 함수로 그리는 방식은 코드로 영상을 만드는 [Remotion](https://github.com/remotion-dev/remotion), [HyperFrames](https://github.com/heygen-com/hyperframes) 와 같다.

## 효과음

모든 편이 같은 소리 6개를 쓴다. 파일은 `kit/sfx/<id>.webm` 과 `kit/sfx/<id>.mp3` 이고, 지금은 아래 후보 중 B 세트(유리 · 디지털)다.

| id     | 언제 나나                                                         |
| ------ | ----------------------------------------------------------------- |
| `step` | 단계가 바뀔 때. 플레이어가 단계 시작에 낸다                       |
| `tick` | 값 하나가 바뀌거나, 포인터가 한 칸 움직이거나, 비교를 한 번 할 때 |
| `pop`  | 새 요소가 나타날 때 (Pod 생성, token 추가, 새 칸 · 상자)          |
| `move` | 데이터가 이동할 때 (점 · 메시지 · 조각이 날아감)                  |
| `ok`   | 통과 · 선택 · 확정 · 최종 결과                                    |
| `err`  | 거절 · 버림 · 실패 · 위험                                         |

- 소리는 기본 꺼짐이다. 플레이어의 소리 토글(키 `m`)로 켜고, 설정은 브라우저에 기억한다. 꺼져 있으면 소리 파일을 받지 않는다.
- 소리는 재생 중에만 난다. 정지 · 스크럽 · 단계 이동 때 지나간 소리를 몰아서 내지 않는다. 화면은 소리와 상관없이 그대로다.
- 편은 `cues` 로 어느 시각에 어떤 소리를 낼지만 정하고, 소리는 플레이어가 낸다. 핵심 사건에만 단다. 세부 계약은 [`kit/README.md`](kit/README.md) 를 본다.

### 만든 방법

[earshot](https://github.com/Leonxlnx/earshot) 1.0.0(커밋 `7a7f7c5`)으로 만들었다. earshot 은 말로 요청하면 효과음을 만들어 주는 도구다. 파일을 만들 때만 쓰고 페이지는 earshot 을 불러오지 않는다. 듣기 모델(`[listen]`)은 쓰지 않았다.

후보는 세트 3개다. 한 세트 안의 6개가 한 가족(같은 재료 · 같은 음색 · 같은 방)처럼 들리게 earshot 의 세트 하나를 바탕으로 짰다. 칸은 earshot 이 고른 디자인과 준 말이다. "(이름)" 은 말로는 다른 디자인이 나와 `sound=` 로 디자인을 직접 고른 것이다.

| id     | A 나무 · 손 (`ui` 세트)                    | B 유리 · 디지털 (`digital` 테마)              | C 작은 클릭 (`film` 세트의 작은 소리)        |
| ------ | ------------------------------------------ | --------------------------------------------- | -------------------------------------------- |
| `step` | `back/turn` ← "back"                       | `next/step` ← "next" (이름)                   | `click/cursor` ← "a click" (이름)            |
| `tick` | `tick/wood` ← "a soft wooden tick" (이름)  | `tick/glass` ← "a soft glass tick", `ring=-1` | `tick/key` ← "a tick"                        |
| `pop`  | `receive/cork` ← "receive"                 | `tap/tone` ← "tap" (이름)                     | `thump/appear` ← "a new item appears" (이름) |
| `move` | `send/swoosh` ← "data sent"                | `send/lift` ← "send" (이름), `dur=0.45`       | `flick/thin` ← "a tiny swish"                |
| `ok`   | `success/shutter` ← "a soft success sound" | `success/rise` ← "success" (이름), `dur=0.45` | `success/click` ← "a success sound" (이름)   |
| `err`  | `error/knock` ← "an error sound"           | `error/fall` ← "error" (이름), `dur=0.4`      | `glitch/short` ← "an error sound" (이름)     |

- A 는 손이 물건에 하는 일(종이, 나무, 코르크, 막대, 카메라 셔터, 노크)을 녹음에서 배운 소리다. 악기 음이 없다.
- B 는 `digital` 테마(glass_pluck 음색, B 장조, 마른 방)로 연주한 음 있는 소리다. 한 번에 하나씩 만드는 `make` 에 테마를 줘도 "next" · "success" 같은 말에는 녹음 소리(`next/page`, `success/shutter`)가 나와서, 테마를 준 `ui` 세트의 음 있는 디자인을 이름으로 골랐다.
- C 는 마우스 버튼 · 키 윗면 · 가는 바람처럼 짧고 마른 소리다. 대부분 0.3 초 이하다.

물어봤지만 쓰지 않은 답도 있다. 전체 목록과 earshot 의 답 원문은 `_sfx/cand/data.json` 과 미리듣기 페이지에 있다.

- "a thin stick swung through the air": earshot 은 thin stick swung 을 만들지 않는다며 가장 가까운 `swish/stick` 을 줬다 (추측).
- "a rejection, two low dull knocks": earshot 은 rejection 을 만들지 않는다며 `door/knock` 을 줬다 (추측).
- "a new item appears": `chips/stack`(칩 쌓는 소리)을 주며 추측이라고 답했다. 그래서 대안 목록의 `thump/appear` 를 골랐다.
- "next": `next/page` 는 가장 큰 순간이 0.33 초 뒤라 단계 시작보다 늦게 들린다. 그래서 A 의 step 은 "back" 의 `back/turn` 을 썼다.
- "a soft wooden tick": `tick/soft` 는 0.04 초로 최소 길이보다 짧아 대안 목록의 `tick/wood` 를 골랐다.

### 다듬기 · 음량 · 형식

- mono 48 kHz 로 만들고, 앞뒤 무음(최대값 대비 -50 dB 아래)을 자르고 끝을 짧게 페이드했다.
- 길이 상한은 `tick` 0.25 초, `move` 0.6 초, 나머지 0.45 초다. 후보는 0.05 ~ 0.45 초이고, 지금 `kit/sfx/` 의 B 세트는 0.14 ~ 0.45 초다. `tick` 은 큐 최소 간격(0.25 초) 안에 끝나야 다음 `tick` 과 겹치지 않는다.
- 음량은 ITU-R BS.1770 의 K-weighting 을 그대로 쓰고 창만 400 ms 에서 100 ms 로 줄인 최대 음량(LUFS)으로 맞췄다. 표준 momentary(400 ms)는 0.1 초 안팎의 클릭을 창 안의 무음으로 묽혀 작게 잰다. 그 값에 맞추면 짧은 클릭이 피크 한도에 먼저 걸려 세트 안에서 3 dB 까지 어긋났다.
- `pop` · `move` · `ok` · `err` 는 -16 LUFS, `step` · `tick` 은 -20 LUFS 다. `step` 은 단계마다, `tick` 은 자주 나는 배경 소리라 4 dB 작게 둬서 핵심 사건 소리를 가리지 않게 했다. 표준 400 ms 값으로는 -19 ~ -26 LUFS 다.
- 모든 후보를 같은 목표에 맞췄으므로 세트를 섞어 골라도 음량이 맞는다. 피크 때문에 목표에 못 닿은 것은 C 의 `pop`(0.5 dB), `ok`(0.3 dB) 뿐이고, B 세트 6개는 모두 목표에 맞다.
- 피크: 인코딩한 webm · mp3 를 다시 디코드해 true peak 가 -1 dBTP 를 넘으면 그만큼 낮춰 다시 인코딩한다. 손실 인코딩이 피크를 1 dB 넘게 올리기도 해서다. 후보는 모두 -1.3 dBTP 이하이고, 지금 `kit/sfx/` 의 B 세트는 -4.0 dBTP 이하다.
- 형식은 webm(Opus 64k)과 mp3(64k)다. 플레이어는 webm 을 먼저 쓰고, Opus 를 못 틀거나 디코드에 실패하면 mp3 를 쓴다. earshot README 가 웹에 권하는 조합이다. 지금 `kit/sfx/` 의 B 세트는 파일 하나가 1.7 ~ 6.5 KB 이고, 12개를 합쳐 약 45 KB 다.

### 고르는 법

1. `_sfx/preview.html` 에서 후보 18개를 듣고 id 마다 하나씩 고른다. 세트마다 "이어 듣기" 가 실제 쓰임처럼 step → tick → tick → move → pop → ok → err 를 0.5 초 간격으로 낸다. 고른 결과는 `step=A tick=C pop=A move=B ok=A err=B` 같은 한 줄로 복사된다.
2. 고른 세트를 `_sfx/picks.json` 에 적는다.
3. `build.py --picks-only` 가 고른 후보를 `kit/sfx/<id>.webm|mp3` 로 복사한다.

사용자가 후보를 듣고 6개 id 모두 B 세트(유리 · 디지털)를 골랐다. 그래서 `picks.json` 은 `step=B tick=B pop=B move=B ok=B err=B` 이고, `kit/sfx/` 의 12개 파일은 `_sfx/cand/B/` 의 파일과 바이트까지 같다.

### 다시 만들기

```bash
cd test_pages
uv venv --python 3.12 ~/venvs/earshot        # 또는 python3.12 -m venv ~/venvs/earshot
uv pip install --python ~/venvs/earshot/bin/python \
  "earshot @ git+https://github.com/Leonxlnx/earshot@7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
~/venvs/earshot/bin/python -I explainers/_sfx/build.py               # 후보 18개 + kit/sfx
~/venvs/earshot/bin/python -I explainers/_sfx/build.py --picks-only  # picks.json 만 바꿨을 때
```

- PyPI 의 `earshot` 은 다른 프로젝트라 GitHub 커밋으로 설치한다. 기본 설치(numpy · scipy · numba · soundfile · soxr)만 쓴다.
- ffmpeg(libopus · libmp3lame)가 PATH 에 있어야 한다.
- 같은 earshot 커밋이면 같은 인자가 같은 샘플을 만든다. 인코딩도 bitexact 라 다시 만들어도 파일 바이트가 같다. earshot 이 표와 다른 디자인을 고르면 `build.py` 가 멈춘다.
- `--picks-only` 는 소리를 다시 만들지 않고 `_sfx/cand/` 의 후보를 복사만 한다. `build.py` 가 시작할 때 earshot 을 불러오므로 이때도 위 설치는 필요하다.

### 라이선스

earshot 코드는 MIT 다. earshot 이 렌더한 소리는 렌더한 사람의 것이라 상업적 용도까지 출처 표시 없이 쓸 수 있다 (earshot README 「Licence」). 배운 소리의 원본 녹음은 퍼블릭 도메인(CC0 등)이다. 이 디렉터리에 earshot 코드는 없다. 배포에서는 `_sfx/`(빌드 스크립트 · 후보 · 미리듣기)와 README 가 빠지고 `kit/sfx/` 의 최종 파일 12개만 나간다.

## 확인 (로컬)

ES module 이라 파일로 직접 열면 동작하지 않는다. `test_pages` 를 루트로 정적 서버를 띄운다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/explainers/
```
