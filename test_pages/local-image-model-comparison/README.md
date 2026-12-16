# Local Image Model Comparison

Apple M1 Max 32GB 맥에서 쓸 로컬 이미지 생성 모델(FLUX 3 Image Klein · Qwen-Image-2.1-Turbo · Z-Image-Turbo · FLUX.2 klein 4B · Z-Image · Lumina-Image-2.0 · MOSS-Image-SFT)을 비교하고 추천 순위를 매기는 단일 정적 페이지.

- `index.html` — 추천 순위, 비교표, 가중치 크기 차트, 모델별 카드, 실측 벤치마크, 공개 평가 인용 (빌드 단계 없음)
- `results.json` — `diffusers/bench.py all` 이 만든 실측 결과(schema 1). 페이지가 `fetch` 해서 측정 환경, 속도와 메모리 표, 결과 이미지 목록을 그린다
- `shots/<model>_<prompt>.webp` — 같은 프롬프트의 결과 이미지 썸네일. bench 결과 PNG 를 768×768 로 줄인 것
- `shots/full/<model>_<prompt>.webp` — 썸네일을 누르면 여는 원본 크기(1024×1024) 판. 원본 PNG(장당 1–2MB)는 저장소에 넣지 않는다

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

`diffusers/bench.py all` 이 `diffusers/outputs/bench/` 에 `results.json` 과 `<model>_<prompt>.png`(1024×1024, 장당 1–2MB)를 만든다. 측정 방법과 results.json 스키마는 `diffusers/bench.py` 의 docstring 에 있다.

```bash
cd test_pages/local-image-model-comparison
# 실측 결과를 그대로 복사한다. 페이지는 수정 없이 새 값을 그린다
cp ../../diffusers/outputs/bench/results.json results.json
# 이전 측정의 이미지가 남지 않게 지운다
rm -rf shots
mkdir -p shots/full
# 결과 PNG 마다 WebP 두 벌을 만든다. cwebp 는 brew install webp 로 설치
for f in ../../diffusers/outputs/bench/*.png; do
  name="$(basename "${f%.png}")"
  # 페이지에 싣는 썸네일: 768×768, 품질 85
  cwebp -quiet -q 85 -resize 768 0 "$f" -o "shots/$name.webp"
  # 누르면 여는 원본 크기: 1024×1024 그대로, 품질 90
  cwebp -quiet -q 90 "$f" -o "shots/full/$name.webp"
done
```

- 이미지 파일 이름은 results.json 의 `images[].file` 에서 확장자만 `.webp` 로 바꾼 것이다. 다른 형식으로 바꾸려면 `index.html` 의 `SHOT_EXT` 도 바꾼다
- 썸네일이 보이면 페이지가 `shots/full/` 의 같은 이름 파일을 HEAD 요청으로 확인하고, 있을 때만 링크를 원본 크기 판으로 바꾼다. 없으면 링크는 썸네일을 연다
- 메모리는 십진 GB 로 보여 준다. bench.py 의 `*Gb` 값은 GiB(2³⁰ 바이트)라서, 페이지는 `detail` 의 바이트 원값(`weightsBytes`, `peakFootprintBytes`, `swapDeltaBytes`)으로 다시 계산하고 원값이 없을 때만 GiB 로 적는다
- `status` 가 `ok` 가 아닌 모델은 표에 상태와 `error`, 멈추기 전까지 잰 값을 보여 주고, results.json 에 없는 모델은 "결과 없음"으로 보여 준다
- `--steps`, `--width` 등으로 조건을 바꾼 결과(`overrides: true`)가 들어 있으면 표 위에 경고가 뜬다
- mflux 와 torchvision 버전은 results.json 에 기록되지 않아 `index.html` 의 측정 환경 블록에 직접 적었다(mflux 0.24.0, torchvision 0.29.2). 올리면 함께 고친다
- 측정 조건의 예외(FLUX 3 Image Klein 은 업샘플러 없이 `--online` 으로 측정, 앞쪽 모델 측정 중 백그라운드 다운로드 등)는 `index.html` 의 "측정 방법" 블록에 적었다. 다시 측정하면 맞지 않는 항목을 고친다

## 수치 출처

- 저장소 생성일, 파일 크기, 라이선스, 게이트 여부: Hugging Face Hub API (2026-12-16 조회)
- 파라미터 수: 로그인 없이 읽을 수 있는 저장소의 safetensors 헤더를 range 요청으로 읽어 합산. 게이트 저장소는 파일 크기를 그대로 사용
- 가중치 크기: 파라미터 수 × 2바이트 (bfloat16), 십진 GB
- 품질 Elo: <https://artificialanalysis.ai/image/leaderboard/text-to-image> (2026-12-16 조회). 투표가 쌓이면 바뀌므로 실측 때 다시 조회한다
- 실측: `diffusers/bench.py` (이 맥에서 직접 측정)

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/local-image-model-comparison/
```
