# Diffusers 이미지 생성 예시 (Lumina-Image-2.0 / Z-Image / FLUX klein)

[Hugging Face Diffusers](https://github.com/huggingface/diffusers) 로 텍스트 프롬프트에서
이미지를 만드는 스크립트입니다. 모델은 `--model` 옵션으로 고르고, 주지 않으면
Z-Image-Turbo 를 씁니다. 이 맥에서 결과가
가장 좋았던 Qwen-Image-2.1-Turbo 는 diffusers 가 아니라 mflux 로 돌립니다(아래
"Qwen-Image-2.1-Turbo (mflux)" 참고).

## 모델

| 항목 | `lumina2` | `z-image-turbo` (기본) | Qwen-Image-2.1-Turbo (mflux) |
| --- | --- | --- | --- |
| Hub repo | [Alpha-VLLM/Lumina-Image-2.0](https://huggingface.co/Alpha-VLLM/Lumina-Image-2.0) | [Tongyi-MAI/Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) | [OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit](https://huggingface.co/OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit) (4-bit MLX 팩) |
| 트랜스포머 크기 | 약 2.6B | 약 6.2B (적은 스텝용 증류 모델) | 약 7.1B (텍스트 인코더 Qwen3-VL 약 8.8B) |
| 기본 스텝 / guidance | 50 / 4.0 | 9 / 0.0 | 8 / 1.0 |
| 한 장 생성 (M1 Max, 1024x1024) | 4분 42초 | 3분 6초 | 2분 53초 (로딩 포함) |
| 메모리 | 가중치 9.89GiB, 실행 중 최대 19.41GiB | 가중치 19.11GiB, 실행 중 최대 27.36GiB | 파일 9.9GiB(약 10.6GB), 실행 중 최대 24.23GiB |
| 다운로드 크기 | 약 30GB | 약 33GB | 약 10.6GB |
| 라이선스 | Apache-2.0 | Apache-2.0 | Qwen Research (연구 · 평가용) |

표의 시간과 메모리는 2026-12-16 에 이 맥(M1 Max 32GB, torch 2.15.0 · diffusers 0.43.0,
Qwen 은 mflux 0.24.0)에서 `bench.py` 로 잰 값입니다. 1024x1024, 시드 42, 시험 프롬프트
3장 중 첫 장을 뺀 중앙값이고, GiB 는 2^30 바이트입니다. 결과 이미지와 다른 모델과의
비교는 [Local Image Model Comparison](https://ysoftman.github.io/test_code/local-image-model-comparison/) 에 있습니다.

Qwen-Image-2.1-Turbo 는 `--model` 프리셋이 아닙니다. `generate_image.py` 가 아니라 mflux 로
실행하므로 아래 "Qwen-Image-2.1-Turbo (mflux)" 를 참고하세요.

아래 세 모델도 위 표와 같은 조건으로 실측했습니다. 기본 스텝과 guidance 는 각 모델
카드의 권장값입니다.

| 항목 | `z-image` | `flux2-klein-4b` | `flux3-klein` |
| --- | --- | --- | --- |
| Hub repo | [Tongyi-MAI/Z-Image](https://huggingface.co/Tongyi-MAI/Z-Image) | [black-forest-labs/FLUX.2-klein-4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | [black-forest-labs/flux-3-image-klein](https://huggingface.co/black-forest-labs/flux-3-image-klein) |
| 파이프라인 | `ZImagePipeline` | `Flux2KleinPipeline` | `Flux3DistilledModularPipeline` (modular) |
| 트랜스포머 크기 | 약 6.2B (Z-Image-Turbo 의 증류 전 원본) | 약 3.9B (증류 모델) | 약 5.6B (증류 모델) |
| 기본 스텝 / guidance | 50 / 4.0 | 4 / 1.0 | 16 / 없음 |
| 한 장 생성 (M1 Max, 1024x1024) | 30분 37초 | 1분 23초 | 4분 37초 |
| 스텝당 시간 | 36.0초 | 11.56초 | 13.59초 |
| 가중치 (bf16 합계) | 약 20.3GB | 약 15.8GB | 약 20.0GB |
| 실행 중 최대 메모리 / 스왑 증가 | 28.07GiB / +9.57GiB | 22.47GiB / +4.83GiB | 30.41GiB / +10.41GiB |
| 라이선스 | Apache-2.0 | Apache-2.0 | FLUX Kommunity |
| 받기 | 로그인 불필요 | 로그인 불필요 | Hub 로그인과 약관 동의 필요 |

- **Z-Image** 의 모델 카드 권장 범위는 28–50스텝, guidance 3.0–5.0 이고 기본값은 카드의
  예시(50, 4)입니다. CFG 를 쓰므로 스텝마다 계산이 두 배라 Turbo 보다 훨씬 느립니다. 이
  맥에서 스텝당 36.0초로 Z-Image-Turbo(18.07초)의 두 배였고, 50스텝 한 장이 30분 37초
  걸렸습니다. 빨리 보려면 `--steps 28` 을 줍니다.
- **FLUX.2 klein 4B** 의 guidance 1.0 은 CFG 를 끈다는 뜻입니다(증류 모델이라 1.0 보다
  크게 줘도 무시됩니다).
- **FLUX 3 Image Klein** 은 아래 "FLUX 3 Image Klein 을 쓸 때" 를 참고하세요.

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

# Z-Image 다운로드 (약 20GB)
hf download Tongyi-MAI/Z-Image \
  --include "model_index.json" "scheduler/*" "text_encoder/*" "tokenizer/*" "transformer/*" "vae/*"

# FLUX.2 klein 4B 다운로드 (저장소에 단일 파일 가중치가 중복으로 있어 필요한 폴더만, 약 16GB)
hf download black-forest-labs/FLUX.2-klein-4B \
  --include "model_index.json" "scheduler/*" "text_encoder/*" "tokenizer/*" "transformer/*" "vae/*"
```

모델은 `~/.cache/huggingface/hub/` 에 저장됩니다. 미리 받지 않아도 `--offline` 없이
실행하면 자동으로 받습니다. FLUX 3 Image Klein 은 받기 전에 로그인이 필요합니다(아래
"FLUX 3 Image Klein 을 쓸 때" 참고).

## 실행

프롬프트는 장면을 영어 문장으로 자세히 적습니다. 특히 Lumina-2 는 `a cute corgi puppy`
같은 짧은 프롬프트를 주면 단순한 클립아트풍 그림이 나옵니다.

```bash
# 예시 프롬프트: 인물, 머리, 피부, 표정, 빛, 배경을 문장으로 묘사
# 참고: zsh 에서 PROMPT 는 셸 프롬프트 모양을 정하는 변수(PS1 과 같은 변수)입니다.
# 쓰시는 zsh 에서는 프롬프트 테마가 명령마다 이 값을 다시 덮어써서, 다음 줄의 "$PROMPT" 에는
# 예시 문장이 아니라 테마의 프롬프트 문자열이 들어갑니다.
IMAGE_PROMPT="A quiet photograph of a Korean woman in her mid-twenties, shoulder-length dark
hair cut in a soft bob and tucked behind one ear, a few strands loose across her
forehead. Her face is bare, no makeup at all, and her skin is slightly uneven across
the cheeks. She looks straight into the lens with a calm, closed-mouth expression.
Cool overcast light from a large window on her right wraps softly around her face and
leaves the left side in gentle shadow. Plain pale wall behind her, slightly out of
focus. {realism}"

# Z-Image-Turbo(기본)로 생성 (1024x1024, 9스텝)
uv run generate_image.py --offline --prompt "$IMAGE_PROMPT"

# Lumina-2 로 생성 (1024x1024, 50스텝)
uv run generate_image.py --model lumina2 --offline --prompt "$IMAGE_PROMPT"

# Z-Image 로 생성 (50스텝, guidance 4.0, 네거티브 프롬프트 사용 가능)
uv run generate_image.py --model z-image --offline --prompt "$IMAGE_PROMPT" \
  --negative-prompt "blurry, oversaturated, plastic skin"

# FLUX.2 klein 4B 로 생성 (4스텝)
uv run generate_image.py --model flux2-klein-4b --offline --prompt "$IMAGE_PROMPT"

# FLUX 3 Image Klein 으로 생성 (16스텝, 처음 한 번은 --offline 없이)
uv run generate_image.py --model flux3-klein --prompt "$IMAGE_PROMPT"

# 프롬프트당 3장 (시드 42, 43, 44)
uv run generate_image.py --offline -n 3 --seed 42 --prompt "$IMAGE_PROMPT"

# 인터랙티브 모드: 모델을 한 번만 로딩하고 프롬프트를 계속 입력
uv run generate_image.py --offline -i

# 로딩과 생성만 빠르게 확인 (256x256, 3스텝)
uv run generate_image.py --offline --steps 3 --width 256 --height 256 --output outputs/smoke.png
```

- `uv run` 은 `.venv` 를 `uv.lock` 에 맞춘 뒤 그 환경의 Python 으로 스크립트를
  실행합니다. 이 디렉터리에서 실행하고, 다른 곳에서는 `uv run --project <이 디렉터리 경로>`
  처럼 경로를 줍니다.
- 프롬프트 안의 줄바꿈은 공백 하나로 합쳐지므로 여러 줄로 나눠 써도 됩니다.
- `{realism}` 같은 마커는 스타일 설명 문장으로 바뀝니다(아래 "프롬프트 요령" 참고).
- 결과는 `outputs/<모델명>_<YYYY-MM-DD_hh-mm-ss>.png` 로 저장됩니다.
- 터미널에서 실행하면 생성하는 동안 스피너가 도는 상태 줄 하나가 0.1초마다
  갱신됩니다(예: `⠹ image 2/3 · step 3/9 · 0:52 elapsed · ~1:45 left`). `image 2/3` 은
  `-n` 이 2 이상일 때만 붙고, 단계는 `encoding prompt` → `step k/n` → `decoding` 순으로
  바뀝니다. 남은 시간은 끝난 스텝의 평균으로 추정합니다. 출력을 파일이나 파이프로
  보내면 스피너 대신 diffusers 의 진행 막대가 그대로 나옵니다.
- `[info]` `[warn]` `[error]` 메시지는 `-h` 도움말과 같은 색으로 나옵니다(태그는 제목 색,
  `--옵션`과 `key=` 는 옵션 색, 값은 기본값 색). 라이브러리가 내는 경고와 로그도 같은
  `[warn]` 형식으로 바꿔 보여 줍니다. 색은 Python 이 `-h` 에 쓰는 규칙대로 터미널일 때만
  켜지고, `NO_COLOR=1` 이면 끄고 `FORCE_COLOR=1` 이면 켭니다.
- 생성 중에 `Ctrl+C` 를 누르면 중지합니다. 이미 저장된 이미지는 그대로 두고 남은 장수는
  만들지 않으며, 몇 장을 저장했는지 출력한 뒤 종료 코드 130 으로 끝납니다.

### 인터랙티브 모드에서 쓰는 키

프롬프트를 잘못 입력했을 때는 `Ctrl+U` 나 `Ctrl+C` 로 지우고 다시 입력합니다. 이미
Enter 를 눌러 생성이 시작됐다면 `Ctrl+C` 로 그 이미지만 중지할 수 있습니다. 어느 쪽이든
모델은 로딩된 채로 남습니다. 같은 안내가 실행할 때와 `help` 를 입력할 때 화면에
표시됩니다.

| 키 | 동작 |
| --- | --- |
| `Shift+Enter` | 프롬프트 안에서 줄 바꾸기(`Ctrl+J` 도 같음) |
| `Ctrl+U` | 커서 앞의 그 줄 내용을 지우기 |
| `Ctrl+W` | 바로 앞 단어 하나 지우기 |
| `Ctrl+A` / `Ctrl+E` | 줄의 처음 / 끝으로 이동 |
| `↑` / `↓` | 이전에 입력한 프롬프트 불러오기. 여러 줄 프롬프트에서는 줄 사이 이동 |
| `Ctrl+C` (생성 중) | 그 이미지를 중지하고 프롬프트 입력으로 복귀 |
| `Ctrl+C` (입력 중) | 입력한 내용을 지움. 연달아 두 번 누르면 종료 |
| `Ctrl+D` (입력 중) | 종료 |

`exit`, `quit` 또는 `Ctrl+D` 로 끝냅니다. 빈 줄은 무시하므로 Enter 를 잘못 눌러도
끝나지 않습니다.

- 터미널에서는 [prompt_toolkit](https://github.com/prompt-toolkit/python-prompt-toolkit)
  으로 입력을 받습니다. 여러 줄을 붙여 넣으면 길이와 줄 수에 상관없이 전부 입력창에
  들어가고, 확인하거나 고친 뒤 Enter 를 누르면 생성합니다. 줄바꿈과 빈 줄은 모델에 넘길 때
  공백 하나로 합칩니다.
- `Shift+Enter` 는 kitty 키보드 프로토콜을 지원하는 터미널(Ghostty, kitty, WezTerm, iTerm2
  등)에서 동작합니다. 입력을 받는 동안에만 프로토콜을 켜고, 지원하지 않는 터미널이면
  시작할 때 `Ctrl+J` 를 쓰라고 알려 줍니다. `Alt+Enter`(ESC Enter)도 줄을 바꿉니다.
- 입력 기록은 `outputs/.prompt_history` 에 이전과 같은 형식으로 쌓이므로 전에 입력한
  프롬프트도 `↑` 로 불러올 수 있습니다.
- 생성 중에 입력한 키(기다리다 누른 Enter, 그사이 붙여 넣은 텍스트)는 다음 프롬프트로
  쓰지 않고 버리며, 버렸다고 알려 줍니다.
- 파이프(`printf 'cat\nsunset\n' | ... -i`)로 넣은 입력은 지금처럼 한 줄에 한 프롬프트입니다.

### 인터랙티브 모드에서 옵션 바꾸기

`-` 로 시작하는 줄은 명령줄과 같은 옵션으로 읽고, 바꾼 값은 다음 프롬프트부터 계속
씁니다. 현재 값은 `settings` 로, 모든 옵션은 `-h` 로 봅니다.

```text
prompt> -n 3
prompt> --model lumina2
prompt> --seed 42 --steps 30
prompt> -n 2 --prompt "A quiet photograph of a red bicycle leaning against a white wall"
prompt> --seed random
```

- `--model` 로 모델을 바꾸면 지금 모델을 메모리에서 내린 뒤 새 모델을 로딩합니다. 스텝과
  guidance 는 새 모델의 기본값으로 돌아가고, 같은 줄에 준 값이 있으면 그 값을 씁니다.
  새 모델을 로딩하지 못하면(캐시에 없음 등) 이전 모델을 다시 로딩합니다.
- `--seed 42` 를 주면 다음 이미지부터 42, 43, 44 … 순서로 쓰고, `--seed random` 으로
  다시 이미지마다 무작위 시드를 씁니다.
- 옵션 줄에 `--prompt "..."` 를 넣으면 옵션을 바꾼 뒤 바로 그 프롬프트로 생성합니다.
  프롬프트를 옵션 뒤에 그냥 이어 쓰면 옵션이 아니라고 알려 주고 아무것도 바꾸지 않습니다.
- `--device`, `--cpu-offload` 를 바꿔도 모델을 다시 로딩합니다. 잘못된 값(`-n 0`,
  `--steps x` 등)은 오류만 알려 주고 이전 설정을 그대로 둡니다.

## 옵션

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `--model` | `z-image-turbo` | 프리셋 이름(`lumina2`, `z-image-turbo`, `z-image`, `flux2-klein-4b`, `flux3-klein`), 또는 그 모델의 repo id / 로컬 경로 (아래 설명 참고) |
| `--prompt` | 샘플 프롬프트 | 만들 이미지 설명 (영어 권장) |
| `--negative-prompt` | 빈 문자열 | 네거티브 프롬프트. `lumina2`, `z-image` 만 |
| `--width` / `--height` | `1024` | 이미지 크기, 16의 배수만 가능 |
| `--steps` | 모델별 | 스텝 수 (기본값은 위 "모델" 표) |
| `--guidance` | 모델별 | 가이던스 스케일 (기본값은 위 "모델" 표). `flux3-klein` 은 받지 않음 |
| `--seed` | 랜덤 | 같은 시드를 주면 같은 이미지를 다시 만듭니다. `random` 은 이미지마다 무작위 |
| `-n` / `--count` | `1` | 프롬프트당 이미지 수 |
| `--output` | 자동 | 저장 경로 |
| `--device` | `auto` | `cuda` / `mps` / `cpu` |
| `--offline` | 꺼짐 | 네트워크 없이 로컬 캐시만 사용 |
| `--timing` | 꺼짐 | 로딩/생성 시간 출력 |
| `-i` / `--interactive` | 꺼짐 | 인터랙티브 모드. `-` 로 시작하는 줄로 옵션을 바꿈 |
| `--cpu-offload` | 꺼짐 | VRAM 부족 시 CPU 오프로드 |

`--system-prompt`(`aesthetics` 기본 / `alignment` / `superior`), `--cfg-trunc-ratio` 는
Lumina 전용이며 다른 모델에서는 무시됩니다. `--negative-prompt` 는 CFG 를 쓰는 Lumina-2
와 Z-Image 에만 전달됩니다. `flux3-klein` 에 `--guidance` 를 주면 경고만 출력하고
무시합니다.

`--model` 에 repo id 나 로컬 경로를 주면 경로 안의 모델 이름으로 프리셋을 고릅니다.
Hub 캐시의 스냅샷 경로(`.../models--Tongyi-MAI--Z-Image/snapshots/<해시>`)도 됩니다.

| 경로 안의 이름 (대소문자, `.` `_` 구분 없음) | 프리셋 |
| --- | --- |
| `z-image-turbo` | `z-image-turbo` |
| `z-image` (turbo 가 아닌 것) | `z-image` |
| `flux-2-klein` (`FLUX.2-klein-4B` 등) | `flux2-klein-4b` |
| `flux-3-image-klein` | `flux3-klein` |
| 그 밖 (`Lumina-Image-2.0` 등) | `lumina2` |

`klein-base` 가 들어간 이름(증류 전 base 체크포인트)은 50스텝에 CFG 를 쓰는 다른
모델이라 거부합니다.

## Mac (M1 Max 32GB) 에서 쓸 때

수치는 위 "모델" 표와 같은 조건에서 잰 값입니다.

| 항목 | Lumina-2 | Z-Image-Turbo |
| --- | --- | --- |
| 로딩 | 17.4초 | 44.27초 |
| 스텝당 시간 (1024x1024) | 5.61초 | 18.07초 |
| dtype (자동 선택) | float16 | bfloat16 |

- **Z-Image-Turbo 는 메모리를 거의 다 씁니다.** 실행 중 최대 메모리가 27.36GiB 였고
  스왑이 4.17GiB 늘었습니다.
  다른 앱이 떠 있으면 훨씬 느려지므로 가능한 한 닫고 실행합니다.
- **Z-Image-Turbo 는 float16 으로 돌리면 검은 이미지가 나옵니다.** 트랜스포머가 첫
  스텝부터 NaN 을 내기 때문이며, 그래서 MPS 에서는 bfloat16 을 씁니다.
- **Lumina-2 를 빠르게 돌리려면** 스텝을 50 → 30 으로 줄이거나(시간 약 절반, 품질 저하
  미미) 해상도를 1024 → 768 로 줄입니다.
- Lumina-2 는 32GB 에서 `--cpu-offload` 가 필요 없고, 켜면 오히려 느립니다.
- 새 프리셋(`z-image`, `flux2-klein-4b`, `flux3-klein`)도 MPS 에서 bfloat16 으로
  돌립니다. 모델 카드가 모두 bfloat16 으로 로딩하고, 같은 계열인 Z-Image-Turbo 가
  float16 에서 NaN 을 냈기 때문입니다.

## FLUX 3 Image Klein 을 쓸 때

- **받기 전에 로그인합니다.** 모델 페이지에서 약관에 동의하고 `hf auth login` 을 한 뒤,
  처음 한 번은 `--offline` 없이 실행해 diffusers 가 컴포넌트별로 받게 합니다. 저장소에는
  FP8, NVFP4 변형 가중치도 들어 있어 저장소를 통째로 받지 않습니다. 컴포넌트를 하나라도
  못 받으면 생성 전에 어떤 컴포넌트인지 알리고 멈춥니다.
- **프롬프트 업샘플러를 빼고 돌립니다.** diffusers 의 기본 파이프라인은 생성 전에 별도
  9B 모델(`black-forest-labs/flux-3-image-klein-pup`, 18.8GB)로 프롬프트를 긴 장면
  캡션으로 늘립니다. 20GB 모델과 함께 32GB 에 들어가지 않아, 이 스크립트는 모델 카드가
  안내하는 대로 그 단계를 빼고 프롬프트를 그대로 넣습니다.
- **그래서 프롬프트는 장면 전체를 문장으로 씁니다.** 모델 카드는 짧은 프롬프트를 그대로
  보내면 평범한 결과가 나온다고 경고합니다. 위 "실행" 의 예시 프롬프트 정도 길이로 쓰고,
  30단어보다 짧으면 스크립트가 경고합니다.
- **메모리를 거의 다 씁니다.** 이 맥에서 실행 중 최대 메모리가 30.41GiB 였고 스왑이
  10.41GiB 늘었습니다(1024x1024). 다른 앱은 닫고 실행합니다. 모델 카드 기준 최대 메모리는
  업샘플러를 끈 상태에서 31GB 입니다(B200, 1024x1024, BF16).
- VAE 는 모델 카드대로 float32, 나머지는 bfloat16 으로 로딩합니다.
- 이 스크립트는 text-to-image 만 합니다. 참조 이미지 편집과 bounding box 레이아웃은 쓰지
  않습니다.

## Qwen-Image-2.1-Turbo (mflux)

이 맥(M1 Max 32GB)에서 잰 모델 중 추천 1순위입니다. 세 가지 시험 프롬프트를 가장 정확하게
그렸고 Z-Image-Turbo 보다 빠릅니다. 측정과 비교는
[Local Image Model Comparison](https://ysoftman.github.io/test_code/local-image-model-comparison/)
페이지에 있습니다.

- **`generate_image.py` 가 아니라 mflux 로 돌립니다.** bf16 가중치가 31.7GB 라 diffusers
  로는 32GB 맥에 들어가지 않습니다. 그래서 Apple Silicon 용 MLX 도구인
  [mflux](https://github.com/mflux-community/mflux) 와, 트랜스포머와 텍스트 인코더를 미리
  4-bit 로 양자화해 둔 팩(파일 약 10.6GB)을 씁니다. 팩이 이미 4-bit 라 `--quantize` 는
  주지 않습니다.
- **라이선스는 Qwen Research License 입니다.** 연구 · 평가 목적으로만 쓸 수 있고, 상업
  이용에는 별도 라이선스가 필요합니다. 상업 이용까지 생각하면 Apache-2.0 인 Z-Image-Turbo
  나 FLUX.2 klein 4B 를 씁니다.

```bash
# mflux 설치 (확인한 버전 0.24.0, 실행 파일은 ~/.local/bin/ 에 생김)
uv tool install mflux==0.24.0

# 4-bit 팩 다운로드 (약 10.6GB, ~/.cache/huggingface/hub/ 에 저장)
hf download OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit

# 예시 프롬프트: 간판 글씨가 들어간 장면 (mflux 는 {realism} 같은 마커를 바꾸지 않음)
QWEN_PROMPT='A photograph of a hand-painted wooden sign hanging outside a small bakery on a sunny morning. The sign reads "FRESH BREAD DAILY" in large cream letters on a dark green background, with "Open 7am - 3pm" in smaller letters underneath. Red brick wall behind it, a potted plant at the bottom edge of the frame.'

# Qwen-Image-2.1-Turbo 로 생성 (1024x1024, 8스텝, 로컬 캐시만 사용)
# --base-model: 서드파티 팩이라 어떤 내장 모델 기반인지 알려 줌
# --guidance 1.0: turbo 스케줄러는 정확히 1 이어야 함
HF_HUB_OFFLINE=1 ~/.local/bin/mflux-generate-qwen-2.1 \
  --model OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit --base-model qwen-image-2.1-turbo \
  --prompt "$QWEN_PROMPT" --steps 8 --guidance 1.0 --seed 42 \
  --width 1024 --height 1024 --output "outputs/qwen-image-2.1-turbo_{seed}.png" --make-conf
```

- `HF_HUB_OFFLINE=1` 은 네트워크 없이 로컬 캐시만 쓰게 합니다. 팩을 미리 받아 두었을 때
  붙입니다.
- `--output` 의 `{seed}` 는 시드 값으로 바뀝니다. 같은 이름의 파일이 있으면 덮어쓰지 않고
  `_1` 을 붙이고, 저장 폴더가 없으면 만듭니다.
- `--make-conf` 는 생성 설정을 `<출력 파일 이름>.metadata.json` 으로 따로 저장합니다.
  `-C <그 파일>` 로 같은 설정을 다시 불러올 수 있습니다.
- **프롬프트 변수가 비어 있지 않은지 확인합니다.** 새 터미널에서 `QWEN_PROMPT` 를 정의하지
  않고 실행하면 빈 프롬프트가 넘어가는데, mflux 는 `--prompt` 가 아예 없을 때만 막고 빈
  문자열은 그대로 받아 엉뚱한 그림을 그립니다. `generate_image.py` 는 빈 `--prompt` 를
  거부합니다.
- 위 "실행" 의 `$IMAGE_PROMPT` 를 넘기면 `{realism}` 이 바뀌지 않고 글자 그대로
  들어갑니다. 마커를 지우거나 그 자리에 문장을 직접 씁니다.

자주 쓸 만한 옵션(전체 목록은 `~/.local/bin/mflux-generate-qwen-2.1 --help`):

| 옵션 | 설명 |
| --- | --- |
| `--seed 42 43 44` | 시드를 여러 개 주면 모델을 한 번만 로딩하고 시드마다 한 장씩 만듭니다. 파일 이름은 `--output` 의 `{seed}` 로 구분됩니다 |
| `--low-ram` | 메모리를 덜 쓰는 모드입니다. 대신 느려질 수 있습니다 |
| `--prompt-file <파일>` | 프롬프트를 파일에서 읽습니다. 장마다 다시 읽으므로 여러 시드를 돌리는 중에 고치면 다음 장부터 반영됩니다 |

이 맥에서 잰 값입니다(위 "모델" 표와 같은 측정 조건, 8스텝).

| 항목 | 값 |
| --- | --- |
| 한 장 | 2분 53초 (프로세스 시작과 로딩 포함) |
| mflux 가 기록한 생성 시간 | 2분 36초 (디노이즈와 VAE 디코드, 텍스트 인코딩 제외) |
| 스텝당 | 19.43초 |
| 최대 메모리 | 24.23GiB |
| 스왑 증가 | 4.2GiB |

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

위 "실행" 의 예시 프롬프트는 문장마다 맡은 역할이 있습니다. 자기 장면에 맞게 문장별로
바꿔 쓰면 됩니다.

| 문장 | 역할 |
| --- | --- |
| `A quiet photograph of a Korean woman in her mid-twenties` | 무엇인지: 사진이라는 매체, 분위기, 인물 |
| `shoulder-length dark hair cut in a soft bob and tucked behind one ear, a few strands loose across her forehead` | 머리 모양과 살짝 흐트러진 부분 |
| `Her face is bare, no makeup at all, and her skin is slightly uneven across the cheeks` | 피부 상태. 일부러 넣은 작은 결점 |
| `She looks straight into the lens with a calm, closed-mouth expression` | 시선과 표정 |
| `Cool overcast light from a large window on her right wraps softly around her face and leaves the left side in gentle shadow` | 빛의 색과 방향, 그림자가 지는 쪽 |
| `Plain pale wall behind her, slightly out of focus` | 배경과 초점 |
| `{realism}` | 렌즈와 피부 질감을 설명하는 문장으로 바뀌는 마커 |

float16 정밀도, 후처리 유무, 파라미터 차이는 원인이 아닌 것으로 확인했습니다. 다만
Lumina-2 는 작은 모델이라 프롬프트를 고쳐도 FLUX.1-dev 급 인물 실사에는 못 미칩니다.
근거는 [Lumina-Image 2.0 논문](https://arxiv.org/abs/2503.21758)을 참고하세요.

## 기타

생성에 쓴 프롬프트, 시드, 스텝 같은 정보는 PNG 파일 안에 함께 저장됩니다.

```bash
# 저장된 정보 전체 보기
uv run png_info.py outputs/*.png

# 특정 항목만 보기 (--json 을 붙이면 JSON 으로 출력)
uv run png_info.py -k seed -k prompt outputs/xxx.png

# 테스트
uv run test_generate_image.py

# 의존성 새 버전 확인
uv tree --outdated --depth 1

# uv.lock 갱신 후 .venv 에 반영
uv lock -U && uv sync
```

`uv lock -U` 는 pyproject.toml 의 `>=x.y` 하한을 올리지 않습니다. 하한을 올리려면
`uv add "torch>=2.14"` 처럼 직접 지정합니다.
