# Local Coding LLM Comparison

Apple M1 Max 32GB 맥에 받아 둔 로컬 LLM(Ollama, mlx-lm)에게 Go · Rust · C++ · Python · JavaScript 코딩 과제를 풀게 해, 답이 나오는 속도와 코드가 테스트를 통과하는 비율을 실측해 추천 순위와 함께 보여 주는 단일 정적 페이지.

- `index.html` — 추천 순위, 속도 · 품질 차트와 표, 과제 목록, 측정 방법, 용어 설명 (빌드 단계 없음)
- `results.json` — `bench/run.py aggregate` 가 만든 실측 결과. 페이지가 `fetch` 해서 렌더링한다
- `bench/run.py` — 모델에게 과제를 풀게 하고 채점하는 측정 스크립트. Python 표준 라이브러리만 쓴다
- `bench/models.json` — 측정 대상 모델 목록. `key` 가 명령의 `--model` 값이다. 만든 곳(`developer`), 내려받은 곳(`source`, `source_url`), 원본 모델(`base_model`, `base_model_url`), 라이선스(`license`, `license_url`)도 여기에 적으며, `aggregate` 가 `results.json` 의 `models[]` 로 그대로 옮겨 페이지의 "출처와 라이선스" 표가 된다. `reference: true` 인 항목(`claude-opus-5-5`)은 참고 기준선이고 로컬 모델이 아니라 샘플링, 크기, 라이선스 칸이 `null` 이다
- `bench/tasks/` — 언어별 과제(지시문, 채점 스크립트, 정답과 오답). 형식과 채점 규약은 `bench/tasks/README.md`
- `bench/results/` — 모델별 채점 결과. `aggregate` 가 이 파일들을 합쳐 `results.json` 을 만든다. 저장소에 넣는다
- `bench/raw/` — 과제별 프롬프트, 모델의 답, 채점 로그와 `results.json` 에서 뺀 결과(`<key>/_results.json`, 생각 모드 시범 측정). 저장소에는 넣지 않는다

페이지가 읽는 것은 `aggregate` 가 만든 `results.json` 하나다. `aggregate` 는 `bench/models.json` 의 모델 가운데 `bench/results/` 에 결과가 있는 것만 모은다. `bench/results/` 는 저장소에 있으므로 새로 clone 한 곳에서도 `aggregate` 로 `results.json` 을 다시 만들 수 있고, `bench` 는 결과가 있는 과제를 건너뛰어 빠진 과제만 이어서 잰다. `bench/raw/` 는 커밋하지 않는다. 그래서 저장된 답을 다시 채점하는 `regrade` 는 `bench/raw/` 가 남아 있는 측정 머신에서만 쓸 수 있다.

## 측정 방법

- 과제는 언어마다 언어 고유 과제(그 언어의 관용 표현과 표준 라이브러리)와 공통 과제(다섯 언어가 같은 문제를 표준 입력 · 표준 출력으로 푼다)로 이루어진다. 지시문은 영어이고 표준 라이브러리만 쓰게 한다
- 모든 모델에 같은 시스템 프롬프트와 과제 지시문을 주고, 지시문 끝에 "파일 전체를 코드 블록 하나로 답하라"는 문장을 붙인다. seed 를 고정하고 과제마다 한 번만 생성해 첫 답만 채점한다
- 샘플링 값(temperature, top_p, top_k, 벌점)은 모델과 생각 모드마다 개발사가 권장한 값을 쓴다. `bench/models.json` 의 `sampling` 에 적고 근거를 `sampling_source`, `sampling_source_url` 에 남기며, `aggregate` 가 `results.json` 의 `models[]` 로 옮겨 페이지의 "모델별 샘플링 값" 표가 된다. seed, `num_ctx` 처럼 모든 모델에 똑같이 주는 값은 `results.json` 의 `settings` 에 남는다
- 모든 모델을 temperature 0 으로 맞추지 않은 이유는 두 가지다. Qwen3 모델 카드는 생각 모드에 탐욕적 디코딩을 쓰지 말라고 적고 있고 Gemma 4 모델 카드는 모든 용도에 같은 샘플링 값을 쓰라고 한다. 그리고 temperature 0 으로도 완전한 재현은 되지 않았다(Ollama 의 mlx 실행 엔진은 temperature 0, seed 고정에서도 실행할 때마다 출력이 조금 달랐다). 속도 측정만 temperature 0 으로 잰다(`speed.sampling` 이 `greedy`)
- 생각(thinking) 기능을 켠 상태의 항목(`think: true`, `key` 는 끈 항목의 `key` 에 `-think` 를 붙인 것)은 `bench/models.json` 에 있지만, 6개 모델 × 5과제 시범 측정 30건 중 24건이 답을 끝내기 전에 중단돼 `results.json` 에 넣지 않았다. 그 결과는 `bench/raw/<key>/_results.json` 에 보관한다(`aggregate` 는 `bench/results/` 에 있는 모델만 모은다). 결과에 들어간 항목은 모두 생각을 끈 상태다. `bench/models.json` 의 `think` 로 켜고 끄며 `max_tokens` 로 최대 생성 토큰을 항목마다 정한다
- 답에서 코드 블록을 꺼내 과제가 정한 파일 이름으로 저장하고, 저장소 밖의 빈 임시 디렉터리에서 과제의 `run.sh` 로 빌드와 테스트를 실행한다. `run.sh` 는 빌드 성공 여부, 통과한 체크 수, 정적 검사 경고 수를 한 줄씩 출력한다
- 품질 지표는 체크 통과율이다(`summary.checks_passed` / `checks_total`). 일부만 맞힌 과제도 맞힌 체크만큼 반영된다. 과제 통과는 체크를 모두 통과한 경우만 세는 보조 지표다(`tasks_passed`). 과제별 `wall_s`(요청부터 마지막 토큰까지, 생각 토큰 시간 포함, 모델 로딩과 컴파일 · 테스트 시간 제외)는 속도를 보여 줄 뿐 점수에는 반영하지 않는다
- 같은 과제를 Claude Opus 5.5 에게도 한 번씩 풀게 해 참고 기준선으로 보여 준다(순위에는 넣지 않는다). Claude Code CLI 의 헤드리스 호출(`claude -p --model claude-opus-5-5 --effort medium`)을 저장소 밖 빈 디렉터리에서 실행하고, 도구, 사용자 · 프로젝트 설정, MCP 서버를 모두 끄고 세션도 저장하지 않는다. 시스템 프롬프트와 과제 지시문은 로컬 모델과 같다. 다만 Claude Code 가 요청마다 붙이는 약 750토큰의 머리말(SDK 정체성 문장, 조직 관리자 지침, 계정 안내, 실행 환경)은 끌 수 없어 함께 들어간다. `wall_s` 는 CLI 가 보고한 API 시간(`duration_api_ms`), `ttft_s` 는 첫 답 글자까지의 시간(`ttft_ms`, 생각 시간 포함), `gen_tokens` 는 생각 토큰을 포함한 출력 토큰 수, `think_tokens` 는 그중 생각 토큰 수다. 호출 자체가 실패하면(오류 응답, 네트워크) 두 번까지 다시 부르고, 사용량 한도 오류가 나면 다시 부르지 않고 멈춘다. 속도와 메모리는 재지 않는다. CLI 결과의 세션 id 같은 계정 관련 값은 `bench/raw/` 에도 남기지 않는다. 기준선 항목(`reference: true`, backend `claude_cli`)은 순위와 본 비교의 표, 차트에 넣지 않고 페이지의 "기준선(클라우드)" 블록에서만 보여 준다
- 속도는 `speed` 명령이 잰다. 모델을 내렸다가 새로 올리는 시간을 로딩 시간으로 적고, 짧은 프롬프트(약 60토큰)와 긴 프롬프트(약 2,000토큰) 각각에 대해 준비 실행 1회 뒤 3회를 재어 중앙값을 쓴다. 답의 길이는 256토큰으로 고정한다
- 최대 메모리는 속도 측정 동안의 최댓값이다. mlx-lm 은 MLX 프레임워크가 보고한 최대 할당량(`mlx_peak`)을 쓴다. Ollama 는 모델을 실행하는 프로세스의 상주 메모리와 물리 메모리를 주기적으로 읽어 둘 중 큰 쪽을 쓰고(`runner_rss` 또는 `phys_footprint`, 둘 다 못 읽으면 `api_ps`), 어느 방법인지는 `speed.peak_mem_source` 에 남는다. GGUF 모델은 가중치 파일을 디스크에서 그대로 매핑해 쓰므로 실제로 읽힌 부분만 잡혀 파일 크기보다 작게 나올 수 있고, 그 밖의 모델은 파일 크기보다 크게 나올 수 있다. 재는 방법이 달라 두 런타임의 메모리 값은 그대로 맞비교하기 어렵다
- 모델마다 실제로 계산을 맡은 실행 엔진은 `models[].runner` 에 남는다 (Ollama 는 `ollama ps` 가 알려 주는 값, mlx-lm 은 `mlx_lm`)
- 이 머신에서 다른 무거운 GPU 작업이 돌고 있으면 끝날 때까지 기다리고, 배터리 전원에서는 생성이 크게 느려질 수 있어 전원 어댑터가 연결될 때까지 기다린 뒤 측정한다. 그래도 다른 GPU 작업과 겹쳤거나 배터리 전원 또는 심한 발열 상태에서 잰 결과의 `flags` 에는 `contended` 를 남긴다. 이 표시가 있는 결과는 시간과 속도 수치만 믿기 어렵고 통과 여부는 그대로 유효하다. 측정 때의 전원은 `env.power_source` 에 남는다
- 샘플링에는 무작위성이 있고 과제마다 한 번만 생성하므로 체크 통과율 몇 %p 차이는 우연일 수 있고, 다시 돌리면 결과가 조금 달라질 수 있다. 같은 모델도 양자화와 런타임에 따라 속도와 답이 달라진다

## 재측정

Ollama 서버가 떠 있어야 하고, mlx-lm 으로 돌리는 모델을 재려면 `uv tool install mlx-lm` 으로 `mlx-lm` 을 설치해 둔다. 채점에는 `go`, `rustc` 와 clippy, `clang++`, `python3` 와 `ruff`, `node` 와 `biome` 이 필요하다. 모델은 미리 받아 두고 `bench/models.json` 에 적는다.

측정 스크립트는 모델이 만든 코드를 채점하려고 로컬에서 그대로 컴파일하고 실행한다(임시 디렉터리에서, 사용자 권한으로). 신뢰할 수 없는 모델로 돌릴 때는 격리된 환경에서 실행한다.

```bash
cd test_pages/local-coding-llm-comparison

# 정답과 오답으로 과제와 채점 스크립트가 맞는지 확인
python3 bench/run.py selftest

# Claude Opus 5.5 기준선 (claude CLI 로그인이 필요하고, 과제마다 한 번씩 호출해 사용량이 든다)
python3 bench/run.py bench --model claude-opus-5-5

# 모델 하나로 코딩 과제 풀기 (key 는 bench/models.json 참고)
python3 bench/run.py bench --model qwen3-coder-30b-mlx

# 같은 모델의 속도 측정
python3 bench/run.py speed --model qwen3-coder-30b-mlx

# 모델별 결과(bench/results/*.json)를 합쳐 results.json 생성
python3 bench/run.py aggregate
```

`bench` 는 이미 결과가 있는 과제를 건너뛴다(과제나 설정이 바뀐 과제, 이전 시도가 실패한 과제는 다시 잰다). 옵션과 환경변수로 동작을 바꾼다.

| 옵션 · 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `--tasks` | 전체 | 과제를 고르는 glob. 쉼표로 여러 개를 적는다 (예: `'go-*,rust-*'`). `<lang>-<id>`, 디렉터리의 원래 id, `<lang>/<디렉터리>` 중 하나에 맞으면 선택된다. `selftest`, `bench` 에서 쓴다 |
| `--force` | 꺼짐 | `bench` 에서 이미 결과가 있는 과제도 다시 푼다 |
| `--jobs` | `1` | `selftest` 에서 동시에 채점할 과제 수 |
| `BENCH_OLLAMA_URL` | `http://localhost:11434` | Ollama 서버 주소 |
| `BENCH_MLX_PYTHON` | `~/.local/share/uv/tools/mlx-lm/bin/python` | `mlx_lm` 을 import 할 수 있는 Python. mlx-lm 모델을 잴 때 이 인터프리터로 다시 실행한다 |
| `BENCH_GEN_TIMEOUT_S` | `600` | 답 하나의 생성을 멈추는 안전장치(초). 생성이 멈추지 않을 때를 막는 값이고 점수 기준이 아니다. 넘으면 `flags` 에 `gen_timeout` 이 남는다 |
| `BENCH_CLAUDE_BIN` | `claude` | 기준선을 부를 Claude Code CLI |
| `BENCH_CLAUDE_CWD` | 임시 디렉터리 | 기준선 호출을 실행할 디렉터리. 정하면 그 아래 `<과제>/` 빈 디렉터리에서 부른다 |

## 페이지 갱신

`aggregate` 가 `results.json` 을 덮어쓰면 페이지는 수정 없이 새 값을 그린다. 수치, 표, 막대, 산점도는 모두 `results.json` 에서 나온다. `think: true` 항목과 `reference: true` 인 기준선은 순위, 표, 차트에 넣지 않는다. 기준선 값은 품질 절의 기준선 표, 결론 문장, 방법 절의 참고 기준선 블록에만 쓴다.

`results.json` 에 없는 것은 `index.html` 에서 직접 고친다.

- 추천 순위와 이유: 아래쪽 스크립트의 `RANKING` 배열. 순위마다 한 묶음으로 모델 `keys`(여럿이면 같은 순위), 한 줄 요약 `label`, 이유 문장을 돌려주는 함수 `why` 를 적는다. 표와 격자의 모델 순서도 이 순서를 따르고, 같은 순위 안에서는 체크 통과율이 높은 순서다. 순위 상수는 `TOP`, `ACCURATE`, `CODER`, `MID`, `HEAVY`, `SMALL` 이다. `RANKING` 에 없는 모델은 표 끝에 순위 없이 나온다
- 한 문단 결론: 같은 스크립트의 `VERDICT`. 문장마다 함수 하나인 배열이고, 값이 없어 만들지 못한 문장만 빠지고 나머지 문장은 그대로 이어 붙는다
- `why` 와 `VERDICT` 의 문장은 인자 `v` 로 `results.json` 의 값을 읽는다. `v.check`, `v.passed`, `v.tasks`, `v.lang` 은 체크 통과율, 전부 통과한 과제 수, 과제 수, 언어별 값이고, `v.checks` 는 통과한 체크 수, `v.near(a, b)` 는 두 모델의 체크 통과율 차이가 2%p 미만인지, `v.share(slow, fast)` 는 과제당 시간 비율("약 N분의 1", 1.5배 미만이면 그 문장을 뺀다), `v.base.*` 는 기준선 값이다. 수치는 이렇게 읽어 넣고 문장에 숫자를 직접 적지 않는다
- 제외한 모델과 이유: `id="excluded-list"` 목록
- 측정 방법과 한계의 설명 문장. 한계 목록의 생각 모드 시범 측정 문장(6개 모델 × 5과제, 30건 중 24건 중단)은 그 결과가 `results.json` 에 없어서 숫자를 직접 적었다

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/local-coding-llm-comparison/
```
