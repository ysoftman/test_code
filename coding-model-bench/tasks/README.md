# 과제 형식

로컬 코딩 모델에게 풀게 하는 과제의 디렉터리 구성과 채점 규약입니다. 하니스(`coding-model-bench/run.py`)와
모든 과제가 이 규약을 따릅니다.

## 디렉터리

```text
coding-model-bench/tasks/<lang>/<task-id>/
  task.json            과제 정보
  prompt.md            모델에게 그대로 주는 지시문 (영어)
  run.sh               빌드 + 테스트 + 결과 한 줄 출력
  tests/               (선택) run.sh 가 쓰는 테스트 파일
  reference/solution.<ext>   전부 통과하는 정답
  reference/broken.<ext>     빌드는 되지만 일부 체크가 실패하는 오답
```

- `<lang>` 은 `go`, `rust`, `cpp`, `python`, `javascript` 중 하나입니다.
- 언어 고유 과제의 `<task-id>` 는 `<lang>-` 로 시작합니다 (예: `go-worker-pool`).
- 다섯 언어가 같은 문제를 푸는 공통 과제의 `<task-id>` 는 `common-` 으로 시작하고, 언어마다
  같은 id 로 둡니다 (예: `go/common-log-agg`, `rust/common-log-agg`).
- 공통 과제는 표준 입력을 읽어 표준 출력으로 답하는 완전한 프로그램입니다. 입력과 기대
  출력은 `tests/cases.json` 에 두고, 케이스 하나가 체크 하나입니다.
- 과제 디렉터리는 다른 과제의 파일에 기대지 않습니다. 케이스 실행기 같은 보조 스크립트도
  과제마다 `tests/` 안에 둡니다.

## task.json

```json
{
  "id": "go-worker-pool",
  "lang": "go",
  "kind": "idiom",
  "common_id": null,
  "title": "취소할 수 있는 워커 풀",
  "summary": "context 취소와 결과 순서 보장을 함께 다루는 제네릭 워커 풀",
  "difficulty": "medium",
  "solution_file": "solution.go",
  "total_checks": 8,
  "timeout_s": 120
}
```

| 필드 | 값 |
| --- | --- |
| `kind` | `idiom`(언어 고유) 또는 `common`(공통) |
| `common_id` | 공통 과제면 언어와 무관한 문제 id (예: `log-agg`), 아니면 `null` |
| `title`, `summary` | 결과 페이지 표에 그대로 나오는 한국어 문구. `title` 은 20자 안팎, `summary` 는 한 문장 |
| `difficulty` | `easy`, `medium`, `hard` |
| `solution_file` | 모델의 답을 저장할 파일 이름. 언어별로 `solution.go`, `solution.rs`, `solution.cpp`, `solution.py`, `solution.mjs` |
| `total_checks` | 서로 독립인 체크 수. `run.sh` 가 출력하는 `total` 과 같아야 합니다 |
| `timeout_s` | `run.sh` 전체 제한 시간(초). 기본 120 |

## 실행 규약

하니스는 과제마다 아래 순서로 채점합니다.

1. 저장소 밖에 빈 임시 디렉터리를 만듭니다.
2. 과제 디렉터리에서 `task.json`, `prompt.md`, `reference/` 를 뺀 나머지를 모두 복사합니다.
3. 모델의 답을 `<임시 디렉터리>/<solution_file>` 로 저장합니다.
4. 임시 디렉터리에서 `TASK_DIR=<과제 디렉터리 절대 경로> bash run.sh` 를 실행합니다.
   `timeout_s` 를 넘기면 프로세스 그룹을 종료합니다.

`run.sh` 는 표준 출력의 **마지막 줄**에 결과를 한 줄로 냅니다.

```text
RESULT build=ok passed=7 total=8
```

- `build` 는 `ok` 또는 `fail` 입니다. 컴파일, 문법, import 단계에서 실패하면 `fail` 이고
  `passed=0` 입니다.
- `passed`, `total` 은 통과한 체크 수와 전체 체크 수입니다. 체크 하나가 실패해도 나머지는
  계속 세어야 합니다(부분 점수).
- 종료 코드는 `build=ok` 이고 `passed == total` 일 때만 0 입니다.
- 정적 검사 도구가 있으면 `RESULT` 줄보다 앞에 `LINT warnings=<n>` 한 줄을 냅니다. 도구가
  없거나 실행할 수 없으면 `LINT warnings=NA` 입니다. 경고 수는 통과 여부에 영향을 주지
  않습니다.
- `RESULT` 줄이 없으면(충돌, 시간 초과) 하니스는 `build=unknown`, `passed=0`,
  `total=task.json 의 total_checks` 로 기록합니다.

## 테스트 작성 규칙

- 표준 라이브러리만 씁니다. 네트워크, 외부 패키지, 고정 포트, 임시 디렉터리 밖 쓰기는
  금지입니다. Rust 는 crate 없이 `rustc` 단일 파일로 빌드합니다.
- 결과가 매번 같아야 합니다. 시간에 기대는 체크는 측정 중 부하가 걸려도 통과하도록 여유를
  넉넉히 둡니다.
- 답이 멈춰도 `run.sh` 가 끝나도록 체크마다 제한 시간을 둡니다.
- 지시문에 없는 동작은 검사하지 않습니다. 테스트가 확인하는 공개 API, 경계 조건, 오류 처리는
  모두 `prompt.md` 에 적혀 있어야 합니다.
- 컴파일 타임 조건으로 검사 일부를 가릴 때(C++ 의 `if constexpr` 등)는 그 조건이 템플릿
  매개변수에 의존하게 둡니다. 템플릿 밖에서는 버려지는 가지도 컴파일되어, 체크 하나가 아니라
  빌드 전체가 실패합니다.
- 정답으로 `run.sh` 한 번이 30초 안에 끝나는 것을 목표로 합니다.

## prompt.md 작성 규칙

- 영어로 150~400단어. 그 글만 읽고 풀 수 있어야 하고 테스트 코드나 정답을 담지 않습니다.
- 언어 버전, 표준 라이브러리만 쓴다는 조건, 구현할 공개 API(이름과 시그니처), 동작 명세를
  적습니다.
- 출력 형식 안내는 넣지 않습니다. 하니스가 모든 과제에 같은 문장("`<solution_file>` 전체를
  코드 블록 하나로 답하라")을 덧붙입니다.

## 도구 버전

| 언어 | 도구 | 빌드/실행 기준 |
| --- | --- | --- |
| Go | go 1.27 | `go test`, 정적 검사는 `go vet` |
| Rust | rustc 1.100 | `rustc --edition 2024`, 정적 검사는 clippy |
| C++ | Apple clang 21 | `clang++ -std=c++20`, 정적 검사는 `-Wall -Wextra` 경고 수 |
| Python | python 3.15 | `python3`, 정적 검사는 `ruff check` |
| JavaScript | node 26 | ES 모듈(`solution.mjs`), `node --test`, 정적 검사는 `biome lint` |

## 과제를 추가하거나 고친 뒤 확인

아래 명령은 `coding-model-bench` 디렉터리에서 실행합니다.

```bash
# 정답과 오답을 하니스와 같은 경로로 채점
python3 run.py selftest
```

정답은 전부 통과하고, 오답은 `build=ok` 이면서 `passed < total` 이어야 합니다.

과제 디렉터리의 파일(`reference/` 제외)을 고치면 그 과제의 저장된 결과는 이전 과제로 측정한
것으로 취급되어, 다음 `bench` 가 답을 다시 생성합니다. 테스트나 `run.sh` 만 고쳤다면 답을
다시 만들지 않고 저장된 답을 다시 채점합니다.

```bash
# 다시 채점할 대상만 확인 (아무것도 쓰지 않음)
python3 run.py regrade --dry-run

# 과제가 바뀐 결과를 저장된 답으로 다시 채점
python3 run.py regrade

# 과제와 모델을 골라서 다시 채점
python3 run.py regrade --tasks cpp-ring-buffer --model qwen38-27b-mlx,qwen3-8b-mlx
```

- 바뀌는 값은 `build`, `passed`, `total`, `lint_warnings`, `timeout` 플래그뿐입니다. 생성 중에
  잰 값(토큰 수, 속도, 측정 시각, 나머지 플래그)은 그대로 두고 `regraded_at` 을 덧붙입니다.
- 지시문(`prompt.md`)이나 모델 설정이 바뀐 결과는 다시 채점하지 않고 `bench` 로 다시 재라고
  알립니다.
- 같은 모델의 `bench` 가 도는 동안에는 실행하지 않습니다. 두 명령이 같은 결과 파일을 씁니다.
