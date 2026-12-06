# earshot

[Leonxlnx/earshot](https://github.com/Leonxlnx/earshot)(코딩 에이전트가 말로 요청하는 효과음 도구) 소개 · 데모 페이지다. 요청 한 줄이 어떤 디자인과 테이크가 되는지, 세트 한 번으로 앱 · 게임 · 영상 소리를 받는 모습, 그리고 [anidoodle 데모](../anidoodle/)의 그려지는 필름에 earshot 소리를 입힌 결과를 보여 준다.

빌드 없는 정적 페이지 묶음이다. 소리 파일은 `_build/build.py` 가 earshot 으로 미리 만들어 저장소에 둔다. GitHub Pages 배포 시 디렉토리를 복사하고 `README.md` 와 `_` 로 시작하는 작업용 파일 · 디렉토리는 지운다. `../common/doc.css` 와 `../anidoodle/`(필름 HTML · 효과음 큐 시트)을 같은 깊이에서 불러 쓴다.

## 구성

| 경로                                     | 내용                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `index.html` · `app.js`                  | 소개 페이지. 01 요청 카드 14개, 02 ui 세트 미니 앱과 game · arcade · film 사운드보드, 03 anidoodle 필름 2편, 04 원리 · 한계 |
| `data.json`                              | earshot 이 돌려준 디자인 · 근거 단어 · 대안 · 요약 줄, 테이크별 길이 · 음량 · 파형 봉우리, 세트 지도, 필름 트랙 정보           |
| `sounds/req/*.webm\|mp3`                 | 요청 14개의 테이크(루프는 1개, 나머지 3개)와 「also」 대안 42개 (대안이 3초를 넘으면 앞 3초)                                  |
| `sounds/set/<set>/sprite.webm\|mp3`      | 기본 세트 4개(ui 17 · game 22 · arcade 16 · film 17)를 한 파일씩 이어 붙인 스프라이트. 구간 지도는 `data.json`               |
| `sounds/film/<id>.webm\|mp3`             | anidoodle 필름 `pocketWatch` · `mukmae` 의 사운드트랙                                                                         |
| `_build/build.py`                        | 위 산출물을 earshot Python API 로 다시 만드는 스크립트 (배포 제외)                                                             |

원본 버전은 1.0.0, 커밋 `7a7f7c5` 다. earshot 이 렌더한 소리는 상업적 용도까지 출처 표시 없이 쓸 수 있고(원본 README 「Licence」), 코드는 MIT 다. 이 디렉토리에 earshot 코드는 없다.

## 페이지가 소리를 다루는 방식

- webm(Opus 64k)을 먼저 쓰고, `canPlayType` 이 Opus 를 못 튼다고 하거나 디코드에 실패하면 mp3(64k)를 쓴다. earshot README 가 웹용으로 권하는 `webm,mp3` 조합이다. mp3 는 예비라 earshot 기본(128k)의 절반으로 낮췄다.
- 모든 재생은 Web Audio 다. 브라우저 정책상 첫 클릭에서 `AudioContext` 를 켠다. 세트는 스프라이트 하나를 받아 두고 `start(0, 시작, 길이)` 로 구간만 재생한다 (howler.js 지도 형식 그대로).
- 03 의 필름은 `../anidoodle/films/<id>` 를 iframe 으로 띄우고 `window.FILM.seek(frame)` 을 부른다. 프레임은 `AudioContext` 시각에서 계산한다 (소리가 시계). 오디오 출력 장치가 없어 그 시계가 멈춰 있으면 0.4초 뒤 화면 시계로 넘어간다.

## 03 사운드트랙을 만든 방법

anidoodle 데모의 `sfx/cues.json` 은 필름을 한 프레임씩 그려 바뀐 픽셀로 획 구간을 찾은 큐 시트다. 그중 획(`scratch`) · 낙관(`press`) 큐 자리에 earshot 소리를 놓았다.

1. 에이전트가 하듯 말로 물었다. 첫 답이 틀리면 말을 바꿔 다시 물었고, 틀린 답도 페이지에 그대로 둔다.
   - `"a ballpoint pen drawing on paper"` → `pen/ballpoint` (볼펜 딸깍. drawing 은 이해하지 못함) → `"a pencil writing on paper"` → `pencil/write`
   - `"a soft brush painting ink on paper"` → `snare/brush` (드럼 브러시. 붓 소리는 카탈로그에 없어 earshot 이 추측이라고 밝힘) → `"a much softer, darker pencil writing on paper"` → `pencil/write` (느낌 축으로 더 부드럽고 어둡게)
   - 낙관은 `"a rubber stamp pressed on paper"` → `stamp/press`, 볼펜 필름의 첫 획 직전에는 `"a pen clicked"`
2. 획 큐마다 큐의 시드로 테이크를 하나 만들고, 소리가 가장 큰 구간을 큐 길이만큼 잘라 페이드를 건 뒤 큐의 게인으로 놓았다. earshot 의 `--dur` 는 `pencil/write` 길이를 바꾸지 않는다 (「this sound is made at its own length」).
3. 트랙 전체를 -20 LUFS 로 맞추고 피크는 -1 dBFS 에서 자른다 (묵매는 도장 소리 피크 때문에 -22.7 LUFS).

같은 큐 시트를 anidoodle 자체 효과음 키트로 합성한 소리는 anidoodle 데모 스튜디오에서 「효과음 켜기」로 들을 수 있다.

## 확인 (로컬)

`fetch` 와 ES module 을 쓰므로 파일로 직접 열면 동작하지 않는다. 상위 `test_pages` 를 루트로 정적 서버를 띄운다.

```bash
cd test_pages
bunx serve .    # http://localhost:3000/earshot/
```

작업 중에는 playwright-core 와 headless Chromium 으로 1440×900(라이트 · 다크)과 390×844 모바일에서 확인했다: 콘솔 에러 0, 실패한 요청 0, 가로 넘침 없음, 테이크 · 대안 · 미니 앱 조작 17종 · 사운드보드 재생, 필름 재생 시 오디오 시각에 맞춰 프레임 진행. 헤드리스 Chromium 은 오디오 출력 장치가 없으면 `AudioContext` 시계가 0 에 머물러 `--disable-audio-output`(가짜 출력)으로 실행했다. 소리를 사람 귀로 들어 보는 확인은 하지 않았다.

## 다시 만들기 (earshot 갱신)

```bash
python3.12 -m venv /tmp/earshot-venv
/tmp/earshot-venv/bin/pip install "earshot @ git+https://github.com/Leonxlnx/earshot@7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
/tmp/earshot-venv/bin/python test_pages/earshot/_build/build.py
```

PyPI 의 `earshot` 은 다른 프로젝트라 GitHub 에서 설치한다. 기본 설치(numpy · scipy · numba · soundfile · soxr, 약 280 MB)만 쓰고 듣기 모델(`[listen]`, 1.1 GB)은 쓰지 않는다. ffmpeg 가 PATH 에 있어야 한다. 스크립트는 `sounds/` 를 지우고 다시 만들며 `data.json` 을 덮어쓴다. 03 은 `../anidoodle/sfx/cues.json` 을 읽으므로 anidoodle 큐 시트가 바뀌면 다시 돌린다. 갱신 후 `index.html` 의 버전 · 커밋 표기와 footer 링크의 커밋 해시를 맞춘다.
