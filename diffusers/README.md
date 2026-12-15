# Diffusers 이미지 생성 예시 (Lumina-Image-2.0 / Z-Image-Turbo)

[Hugging Face Diffusers](https://github.com/huggingface/diffusers) 로 텍스트 프롬프트에서
이미지를 만드는 스크립트입니다. 모델은 `--model` 옵션으로 고릅니다.

## 모델

| 항목 | `lumina2` (기본) | `z-image-turbo` |
| --- | --- | --- |
| Hub repo | [Alpha-VLLM/Lumina-Image-2.0](https://huggingface.co/Alpha-VLLM/Lumina-Image-2.0) | [Tongyi-MAI/Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) |
| 트랜스포머 크기 | 약 2.6B | 약 6.2B (적은 스텝용 증류 모델) |
| 기본 스텝 / guidance | 50 / 4.0 | 9 / 0.0 |
| 한 장 생성 (M1 Max, 1024x1024) | 약 12분 | 약 3분 |
| 메모리 | 가중치 약 10.6GB | 가중치 약 20.5GB, 실행 중 최대 약 29GB |
| 다운로드 크기 | 약 30GB | 약 33GB |
| 라이선스 | Apache-2.0 | Apache-2.0 |

## 설치

Python 3.12 이상과 [uv](https://docs.astral.sh/uv/) 가 필요합니다.

```bash
# 가상환경 생성 + 의존성 설치
uv sync

# Hugging Face CLI 설치
uv tool install "huggingface_hub[cli]"

# Lumina-Image-2.0 다운로드
hf download Alpha-VLLM/Lumina-Image-2.0

# Z-Image-Turbo 다운로드 (파이프라인에 필요한 파일만)
hf download Tongyi-MAI/Z-Image-Turbo \
  --include "model_index.json" "scheduler/*" "text_encoder/*" "tokenizer/*" "transformer/*" "vae/*"
```

모델은 `~/.cache/huggingface/hub/` 에 저장됩니다. 미리 받지 않아도 `--offline` 없이
실행하면 자동으로 받습니다.

## 실행

```bash
# Lumina-2 로 생성 (1024x1024, 50스텝)
.venv/bin/python generate_image.py --offline --prompt "a cute corgi puppy on a grassy hill"

# Z-Image-Turbo 로 생성 (1024x1024, 9스텝)
.venv/bin/python generate_image.py --model z-image-turbo --offline --prompt "a cute corgi puppy on a grassy hill"

# 인터랙티브 모드: 모델을 한 번만 로딩하고 프롬프트를 계속 입력
.venv/bin/python generate_image.py --model z-image-turbo --offline -i

# 프롬프트당 3장 (시드 42, 43, 44)
.venv/bin/python generate_image.py --offline -n 3 --seed 42 --prompt "a cute corgi puppy"

# 로딩과 생성만 빠르게 확인 (256x256, 3스텝)
.venv/bin/python generate_image.py --offline --steps 3 --width 256 --height 256 --output outputs/smoke.png
```

- 결과는 `outputs/<모델명>_<YYYY-MM-DD_hh-mm-ss>.png` 로 저장됩니다.
- 인터랙티브 모드에서는 `help` 로 안내를 다시 보고 `exit` 로 끝냅니다. 화살표 위/아래로
  이전 프롬프트를 불러올 수 있고, 파이프(`printf 'cat\nsunset\n' | ... -i`)로 여러
  프롬프트를 한 번에 넣을 수도 있습니다.

## 옵션

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `--model` | `lumina2` | `lumina2`, `z-image-turbo`, 또는 그 모델의 repo id / 로컬 경로 (이름에 `z-image` 가 있으면 Z-Image 로 로딩) |
| `--prompt` | 샘플 프롬프트 | 만들 이미지 설명 (영어 권장) |
| `--width` / `--height` | `1024` | 이미지 크기, 16의 배수만 가능 |
| `--steps` | `50` / `9` | 스텝 수 (모델별 기본값) |
| `--guidance` | `4.0` / `0.0` | 가이던스 스케일 (모델별 기본값) |
| `--seed` | 랜덤 | 같은 시드를 주면 같은 이미지를 다시 만듭니다 |
| `-n` / `--count` | `1` | 프롬프트당 이미지 수 |
| `--output` | 자동 | 저장 경로 |
| `--device` | `auto` | `cuda` / `mps` / `cpu` |
| `--offline` | 꺼짐 | 네트워크 없이 로컬 캐시만 사용 |
| `--timing` | 꺼짐 | 로딩/생성 시간 출력 |
| `-i` / `--interactive` | 꺼짐 | 인터랙티브 모드 |
| `--cpu-offload` | 꺼짐 | VRAM 부족 시 CPU 오프로드 |

`--negative-prompt`, `--system-prompt`(`aesthetics` 기본 / `alignment` / `superior`),
`--cfg-trunc-ratio` 는 Lumina 전용이며 Z-Image-Turbo 에서는 무시됩니다.

## Mac (M1 Max 32GB) 에서 쓸 때

| 항목 | Lumina-2 | Z-Image-Turbo |
| --- | --- | --- |
| 로딩 | 약 30초 | 약 25초 |
| 스텝당 시간 (1024x1024) | 약 15초 | 약 19초 |
| dtype (자동 선택) | float16 | bfloat16 |

- **Z-Image-Turbo 는 메모리를 거의 다 씁니다.** 생성 중 스왑이 약 11GB 늘었습니다.
  다른 앱이 떠 있으면 훨씬 느려지므로 가능한 한 닫고 실행합니다.
- **Z-Image-Turbo 는 float16 으로 돌리면 검은 이미지가 나옵니다.** 트랜스포머가 첫
  스텝부터 NaN 을 내기 때문이며, 그래서 MPS 에서는 bfloat16 을 씁니다.
- **Lumina-2 를 빠르게 돌리려면** 스텝을 50 → 30 으로 줄이거나(시간 약 절반, 품질 저하
  미미) 해상도를 1024 → 768 로 줄입니다. 768x768 30스텝은 약 4분입니다.
- Lumina-2 는 32GB 에서 `--cpu-offload` 가 필요 없고, 켜면 오히려 느립니다.

## 프롬프트 요령 (Lumina-2 기준)

인물이 인공적으로 보이는 원인은 거의 전부 프롬프트였습니다. 같은 시드와 설정에서
프롬프트만 바꿔 확인했습니다.

1. **영어로 씁니다.** 학습 캡션이 영어와 중국어뿐이라 한국어는 훨씬 약하게 반영됩니다.
   한국어가 섞이면 스크립트가 경고합니다.
2. **쉼표 태그 나열 대신 문장으로 장면을 설명합니다.** `raw photo, 8k, 85mm` 같은
   나열은 이 모델의 학습 방식과 맞지 않습니다.
3. **빛의 방향과 작은 결점을 적습니다.** 창에서 들어오는 빛, 주근깨, 흐트러진 머리카락
   같은 묘사가 사진처럼 보이게 합니다.
4. **마커를 씁니다.** `{realism}` `{portrait}` `{cinematic}` `{landscape}` `{product}`
   `{anime}` `{macro}` 를 프롬프트에 넣으면 해당 스타일의 설명 문장으로 바뀝니다.
   인물에는 `{product}` 를 쓰지 않습니다(광고컷 느낌이 피부 질감과 충돌).

```text
A candid photograph of a woman in her mid-twenties with fair skin and loosely curled
chestnut hair. She wears no makeup and glances just off camera with a small, unforced
smile. Late afternoon window light rakes across her face from the left. {realism}
```

float16 정밀도, 후처리 유무, 파라미터 차이는 원인이 아닌 것으로 확인했습니다. 다만
Lumina-2 는 작은 모델이라 프롬프트를 고쳐도 FLUX.1-dev 급 인물 실사에는 못 미칩니다.
근거는 [Lumina-Image 2.0 논문](https://arxiv.org/abs/2503.21758)을 참고하세요.

## 기타

생성에 쓴 프롬프트, 시드, 스텝 같은 정보는 PNG 파일 안에 함께 저장됩니다.

```bash
# 저장된 정보 전체 보기
.venv/bin/python png_info.py outputs/*.png

# 특정 항목만 보기 (--json 을 붙이면 JSON 으로 출력)
.venv/bin/python png_info.py -k seed -k prompt outputs/xxx.png

# 테스트
.venv/bin/python test_generate_image.py

# 의존성 새 버전 확인
uv tree --outdated --depth 1

# uv.lock 갱신 후 .venv 에 반영
uv lock -U && uv sync
```

`uv lock -U` 는 pyproject.toml 의 `>=x.y` 하한을 올리지 않습니다. 하한을 올리려면
`uv add "torch>=2.14"` 처럼 직접 지정합니다.
