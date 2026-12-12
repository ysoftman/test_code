# Python Type Checker Comparison

ty · Pyrefly · Zuban · Pyright · basedpyright · mypy 의 특징 비교와, 이 머신에서 실측한 전체 검사 시간 · 최대 메모리 · 진단 수를 보여 주는 단일 정적 페이지.

- `index.html` — 비교표, 도구별 카드, 벤치마크 차트 (빌드 단계 없음)
- `results.json` — `bench.sh` 가 만든 실측 결과. 페이지가 `fetch` 해서 렌더링한다
- `bench.sh` — 체커와 대상 프로젝트를 작업 디렉터리에 설치하고 측정하는 스크립트

## 측정 방법

- 대상: Flask 3.1.3(`src/flask`, 소), Rich v15.0.0(`rich`, 중), Django 6.1.4(`django`, 대)의 패키지 소스. 테스트 디렉터리는 뺀다
- 저장소의 mypy · pyright 설정이 특정 체커에만 영향을 주지 않도록, 패키지 소스만 설정 파일이 없는 디렉터리로 복사해 검사한다. 단 Pyrefly 는 설정 파일이 없으면 최소 검사 preset(basic)으로 동작하고 import 루트도 잡지 못하므로 빈 `pyrefly.toml` 을 둔다 (다른 체커는 이 파일을 읽지 않는다)
- 프로젝트마다 가상환경을 하나 만들어 PyPI 릴리스의 필수 의존성을 설치하고, 여섯 체커 모두 그 가상환경을 보게 한다. 선택 의존성(DB 드라이버, IPython 등)은 설치하지 않으므로 미해결 import 진단이 섞인다. 그 수는 `results[].importErrors` 에 따로 센다
- 체커 옵션은 대상 가상환경을 알려 주는 옵션 하나뿐이다. 병렬 옵션도 기본값 그대로 두며, 실제 명령은 `checkers[].command` 에 있다
- pyright · basedpyright 는 PyPI 의 Python 래퍼가 아니라 npm 패키지를 받아 `node` 로 바로 실행한다
- 시간은 hyperfine(워밍업 1회, 기본 10회, 1회가 60초를 넘는 조합은 3회)으로, 최대 RSS 는 `/usr/bin/time -l` 로 조합마다 1회 잰다
- 측정을 시작하기 전에 1분 load average 가 코어 수 × `LOAD_RATIO` 이하로 내려갈 때까지 15초 간격으로 최대 `LOAD_WAIT_MAX` 초 기다린다. 그래도 높으면 경고를 남기고 그대로 잰다. 기준값, 기다린 시간, 기준 아래에서 시작했는지는 `env.loadThreshold` · `env.loadWaitSec` · `env.loadBelowThreshold` 에, 측정 시작 · 끝의 load average 는 `env.loadAvg` · `env.loadAvgEnd` 에 남는다. ty · Pyrefly 처럼 여러 코어를 쓰는 체커일수록 다른 프로세스의 부하에 크게 흔들린다
- `cold` 는 매 실행 전에 그 체커의 디스크 캐시를 지우고 잰다. `warm` 은 디스크 캐시가 있는 mypy(`.mypy_cache`)만, 캐시를 둔 채 다시 잰다. 나머지 다섯 체커는 디스크 캐시가 없다
- `diagnostics` 는 체커가 보고한 error 수다. warning 은 `warnings` 에 따로 두며 warning 수준이 없는 mypy · Zuban 은 null 이다. 진단 수는 정확도가 아니라 기본 설정의 엄격도 차이를 보여 주는 참고값이다

## 재측정

`uv`, `bun`, `node`, `hyperfine` 2.x, `git`, `jq`, `fd`, `perl` 과 macOS 의 `/usr/bin/time` 이 필요하다. `biome` 이 있으면 결과 JSON 을 저장소의 JSON 포맷에 맞춘다. 체커, 대상 프로젝트, 가상환경, uv · bun 캐시는 모두 작업 디렉터리 안에 설치하고 전역 설치는 하지 않는다.

```bash
./bench.sh
```

환경변수로 설정을 바꾼다.

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `WORK` | `mktemp -d` (끝나면 지움) | 작업 디렉터리. 지정하면 남겨 두고, 다음 실행에서 클론 · 가상환경을 다시 쓴다 |
| `RUNS` | `10` | 조합별 hyperfine 실행 횟수 |
| `TIMEOUT` | `600` | 1회 실행 제한(초). 넘으면 그 조합은 `ok: false` 로 남긴다 |
| `PYTHON` | `3.13` | 대상 가상환경과 체커 가상환경의 Python |
| `OUT` | `results.json` | 결과 파일 경로 |
| `LOAD_RATIO` | `0.5` | 측정을 시작해도 되는 1분 load average 의 코어 수 대비 비율 (10코어면 5.0) |
| `LOAD_WAIT_MAX` | `300` | 부하가 내려가길 기다리는 최대 시간(초). `0` 이면 기다리지 않고 판단만 기록한다 |
| `TY_VERSION` · `PYREFLY_VERSION` · `ZUBAN_VERSION` · `MYPY_VERSION` | `1.4.0` · `1.5.3` · `0.11.2` · `2.4.1` | PyPI 체커 버전 |
| `PYRIGHT_VERSION` · `BASEDPYRIGHT_VERSION` | `1.1.414` · `1.40.2` | npm 체커 버전 |

```bash
WORK=/tmp/typecheck-bench RUNS=5 ./bench.sh
```

결과는 `results.json` 에 덮어쓰이고, 페이지는 수정 없이 새 값을 그린다. 이상치의 원인을 적은 `results[].note` 는 `bench.sh` 의 `NOTES` 에서 오므로, 체커 버전을 바꾸면 다시 확인한다.

## 로컬에서 보기

`results.json` 을 `fetch` 하므로 파일을 직접 열지 말고 정적 서버로 연다.

```bash
cd test_pages
python3 -m http.server 8000
# http://localhost:8000/python-type-checker-comparison/
```
