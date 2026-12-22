# Local Image Model Comparison

Apple M1 Max 32GB 맥에서 쓸 로컬 이미지 생성 모델(FLUX 3 Image Klein · Qwen-Image-2.1-Turbo · Z-Image-Turbo · FLUX.2 klein 4B · Z-Image · Lumina-Image-2.0 · MOSS-Image-SFT)을 비교하고 추천 순위를 매기는 단일 정적 페이지.

- `index.html` — 추천 순위, 비교표, 가중치 크기 차트, 모델별 카드, 실측 벤치마크, 공개 평가 인용 (빌드 단계 없음)
- `results.json` — `diffusers/bench.py all` 이 만든 실측 결과(schema 1). 페이지가 `fetch` 해서 측정 환경, 속도와 메모리 표, 결과 이미지 목록을 그린다
- `images` — `diffusers/bench/results` 를 가리키는 심볼릭 링크. 페이지는 여기서 bench 가 만든 원본 PNG(`<model>_<prompt>.png`, 1024×1024, 장당 1–2MB)를 줄이지 않고 그대로 싣는다. 배포할 때는 링크 대신 PNG 를 `images/` 로 복사한다(`.github/workflows/pages.yml`)

## 추천 기준

"32GB 맥에서 실사용" 을 기준으로 아래를 함께 본다. 모델을 미리 받아 두었는지, 받기 쉬운지, 라이선스는 순위에 넣지 않는다.

- 품질 — 이 맥에서 만든 이미지 3장(인물 실사, 글자, 사물 배치)이 프롬프트를 맞게 따랐는가. Artificial Analysis 의 블라인드 투표 Elo (AA-Image-T2I v2.1)는 보조 근거
- 속도 — 이 맥의 한 장 시간 (1024×1024)
- 메모리 — 이 맥의 최대 메모리와 스왑 증가. "32GB 맥"은 32GiB = 34.4 십진 GB 이고, 페이지의 GB 는 모두 십진이다

## 상태

여섯 모델(MOSS-Image-SFT 제외)을 2026-12-16 에 `diffusers/bench.py all` 로 실측해 추천 순위, 모델 카드, 벤치마크 절에 반영했다. 추천 순위의 품질 판단은 결과 이미지를 직접 보고 적은 것이라 `results.json` 에는 없다. 다시 측정하면 아래 "실측 결과 넣기" 뒤에 추천 순위 표와 카드의 "이 맥" 수치를 손으로 고친다.

```bash
# 손으로 적은 "이 맥" 수치 찾기
rg -n "이 맥에서" index.html
```

## 실측 결과 넣기

`diffusers/bench.py all` 이 `diffusers/bench/results/` 에 `results.json` 과 `<model>_<prompt>.png`(1024×1024, 장당 1–2MB)를 만든다. 측정 방법과 results.json 스키마는 `diffusers/bench.py` 의 docstring 에 있다. 이 디렉터리의 JSON 과 PNG 는 저장소에 커밋한다.

```bash
cd test_pages/local-image-model-comparison
# 실측 결과를 그대로 복사한다. 페이지는 수정 없이 새 값을 그린다
cp ../../diffusers/bench/results/results.json results.json
```

- 이미지는 따로 옮기지 않는다. 페이지가 `images/`(= `diffusers/bench/results/`)에서 results.json 의 `images[].file` 이름 그대로 읽는다. 다른 위치로 옮기려면 `index.html` 의 `IMAGE_DIR` 와 `.github/workflows/pages.yml` 의 복사 단계를 함께 바꾼다
- 이미지는 `loading="lazy"` 로 화면에 보일 때 받는다. 원본 그대로라 장당 1–2MB 이고, 결과 이미지 절을 끝까지 보면 모두 약 25MB 를 받는다. 파일이 없으면 그 자리에 "이미지 파일 없음"을 보여 준다
- 메모리는 십진 GB 로 보여 준다. bench.py 의 `*Gb` 값은 GiB(2³⁰ 바이트)라서, 페이지는 `detail` 의 바이트 원값(`weightsBytes`, `peakFootprintBytes`, `swapDeltaBytes`)으로 다시 계산하고 원값이 없을 때만 GiB 로 적는다
- `status` 가 `ok` 가 아닌 모델은 표에 상태와 `error`, 멈추기 전까지 잰 값을 보여 주고, results.json 에 없는 모델은 "결과 없음"으로 보여 준다
- `--steps`, `--width` 등으로 조건을 바꾼 결과(`overrides: true`)가 들어 있으면 표 위에 경고가 뜬다
- mflux 와 torchvision 버전은 results.json 에 기록되지 않아 `index.html` 의 측정 환경 블록에 직접 적었다(mflux 0.24.0, torchvision 0.29.2). 올리면 함께 고친다
- 측정 조건의 예외(FLUX 3 Image Klein 은 업샘플러 없이 `--online` 으로 측정, 앞쪽 모델 측정 중 백그라운드 다운로드 등)는 `index.html` 의 "측정 방법" 블록에 적었다. 다시 측정하면 맞지 않는 항목을 고친다

## 수치 출처

- 저장소 생성일, 파일 크기, 라이선스, 게이트 여부: Hugging Face Hub API (2026-12-16 조회, Fibo 2.0 과 Ideogram 4.0 은 2026-12-22 조회)
- 파라미터 수: 로그인 없이 읽을 수 있는 저장소의 safetensors 헤더를 range 요청으로 읽어 합산. 게이트 저장소는 파일 크기를 그대로 사용
- 가중치 크기: 파라미터 수 × 2바이트 (bfloat16), 십진 GB
- 품질 Elo: <https://artificialanalysis.ai/image/leaderboard/text-to-image> (2026-12-16 조회, Fibo 2.0 과 Ideogram 4.0 은 2026-12-22 조회). 투표가 쌓이면 바뀌므로 실측 때 다시 조회한다
- 실측: `diffusers/bench.py` (이 맥에서 직접 측정)

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다. `python3 -m http.server` 는 `images` 심볼릭 링크를 따라가므로 이미지도 그대로 보인다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/local-image-model-comparison/
```
