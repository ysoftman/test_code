#!/usr/bin/env bash
# Python 타입 체커 6종(ty · Pyrefly · Zuban · Pyright · basedpyright · mypy)의 전체 검사 시간 · 최대 메모리 · 진단 수 벤치마크 → results.json
# 요구: uv, bun, node, hyperfine 2.x, git, jq, fd, perl, /usr/bin/time -l (macOS). biome 이 있으면 결과 JSON 을 그 포맷으로 맞춘다
# 환경변수: WORK=<작업 디렉터리>(기본 mktemp -d 로 만들고 끝나면 지운다. 지정하면 남겨 두고 다음 실행에서 클론 · 가상환경을 다시 쓴다),
#   RUNS=<조합별 실행 횟수>(기본 10), TIMEOUT=<1회 실행 제한(초)>(기본 600), PYTHON=<검사 대상 Python>(기본 3.13), OUT=<결과 경로>(기본 results.json),
#   LOAD_RATIO=<측정을 시작해도 되는 1분 load average 의 코어 수 대비 비율>(기본 0.5), LOAD_WAIT_MAX=<부하가 내려가길 기다리는 최대 시간(초)>(기본 300),
#   <체커>_VERSION=<체커 버전>(아래 기본값)
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)

# 2026-12-12 기준 PyPI · npm 최신 안정 버전
TY_VERSION=${TY_VERSION:-1.4.0}
PYREFLY_VERSION=${PYREFLY_VERSION:-1.5.3}
ZUBAN_VERSION=${ZUBAN_VERSION:-0.11.2}
MYPY_VERSION=${MYPY_VERSION:-2.4.1}
PYRIGHT_VERSION=${PYRIGHT_VERSION:-1.1.414}
BASEDPYRIGHT_VERSION=${BASEDPYRIGHT_VERSION:-1.40.2}

PYTHON=${PYTHON:-3.13}
RUNS=${RUNS:-10}
TIMEOUT=${TIMEOUT:-600}
LOAD_RATIO=${LOAD_RATIO:-0.5}
LOAD_WAIT_MAX=${LOAD_WAIT_MAX:-300}
LOAD_WAIT_STEP=15
OUT=${OUT:-$HERE/results.json}
[[ $OUT == /* ]] || OUT=$PWD/$OUT
WARMUP=1

for tool in uv bun node hyperfine git jq fd perl; do
    command -v "$tool" >/dev/null || {
        echo "$tool 이(가) 없음" >&2
        exit 1
    }
done
# 1.x 는 --export-json 형식이 다르다
[[ $(hyperfine --version) == "hyperfine 2."* ]] || {
    echo "hyperfine 2.x 가 필요함" >&2
    exit 1
}

if [[ -n ${WORK:-} ]]; then
    mkdir -p "$WORK"
else
    WORK=$(mktemp -d)
    trap 'rm -rf "$WORK"' EXIT
fi
trap 'exit 130' INT TERM
WORK=$(cd "$WORK" && pwd -P)
# 명령을 문자열로 hyperfine 에 넘기므로 경로에 공백이 있으면 안 된다
[[ $WORK != *[[:space:]]* ]] || {
    echo "WORK 경로에 공백이 있음: $WORK" >&2
    exit 1
}

# 작업 디렉터리의 상위나 사용자 설정에 체커 설정이 있으면 기본 설정 측정이 아니게 되므로 멈춘다
dir=$WORK
while [[ $dir != / ]]; do
    for f in pyproject.toml pyrightconfig.json mypy.ini .mypy.ini setup.cfg ty.toml pyrefly.toml; do
        [[ ! -e $dir/$f ]] || {
            echo "$dir/$f 의 설정이 섞일 수 있음. WORK 를 다른 곳으로 지정" >&2
            exit 1
        }
    done
    dir=$(dirname "$dir")
done
for f in "${XDG_CONFIG_HOME:-$HOME/.config}"/{ty/ty.toml,mypy/config} "$HOME/.mypy.ini"; do
    [[ ! -e $f ]] || {
        echo "사용자 설정 $f 이(가) 섞일 수 있음" >&2
        exit 1
    }
done

# uv · bun 의 캐시와 uv 가 내려받는 Python 을 작업 디렉터리 안에 두어 홈 디렉터리를 바꾸지 않는다
export UV_CACHE_DIR=$WORK/cache/uv UV_PYTHON_INSTALL_DIR=$WORK/python BUN_INSTALL_CACHE_DIR=$WORK/cache/bun
# 활성화된 가상환경이나 체커 환경변수가 import 해석 · 병렬 설정 · 출력 형식을 바꾸지 않게 한다
unset VIRTUAL_ENV CONDA_PREFIX PYTHONPATH MYPYPATH MYPY_CACHE_DIR MYPY_NUM_WORKERS \
    PYREFLY_THREADS PYREFLY_CONFIG TY_CONFIG_FILE TY_OUTPUT_FORMAT FORCE_COLOR CLICOLOR_FORCE
export NO_COLOR=1

# 크기가 다른 프로젝트 3개(작은 것부터). path 는 검사할 패키지 디렉터리, package 는 의존성을 설치할 때 쓰는 PyPI 릴리스
PROJECTS='[
  {"id": "flask", "name": "Flask", "repo": "https://github.com/pallets/flask", "ref": "3.1.3", "path": "src/flask", "package": "flask==3.1.3",
   "description": "WSGI 웹 프레임워크(소). 타입 표기가 잘 된 작은 패키지지만 Werkzeug · Jinja2 · Click 을 끌어와, 검사 대상보다 의존성 해석 비용이 큰 경우를 본다"},
  {"id": "rich", "name": "Rich", "repo": "https://github.com/Textualize/rich", "ref": "v15.0.0", "path": "rich", "package": "rich==15.0.0",
   "description": "터미널 서식 라이브러리(중). 타입 표기가 있는 중간 크기의 순수 Python 패키지이고 의존성이 Pygments · markdown-it-py 뿐이다"},
  {"id": "django", "name": "Django", "repo": "https://github.com/django/django", "ref": "6.1.4", "path": "django", "package": "django==6.1.4",
   "description": "웹 프레임워크(대). 타입 표기가 거의 없는 900여 파일짜리 코드베이스라 추론 위주 검사와 대량 진단 출력 비용을 본다"}
]'

# 체커 메타데이터. version 과 command 는 results.json 을 만들 때 채운다
CHECKERS='[
  {"id": "ty", "name": "ty", "runtime": "native", "cache": "none",
   "note": "Rust 바이너리. 기본으로 여러 스레드를 쓴다. 디스크 캐시가 없어 warm 은 재지 않았다. diagnostics 는 error 수준만 세고 warning 은 warnings 에 따로 둔다"},
  {"id": "pyrefly", "name": "Pyrefly", "runtime": "native", "cache": "none",
   "note": "Rust 바이너리. 스레드 수는 기본값 자동(--threads 0). 디스크 캐시가 없어 warm 은 재지 않았다. 설정 파일이 없으면 최소 검사 preset 인 basic 으로 동작해 대부분의 오류를 숨기고 import 루트도 잡지 못해 상대 import 가 풀리지 않으므로, 검사 디렉터리에 빈 pyrefly.toml 을 두어 preset default 로 쟀다. diagnostics 는 요약 줄의 error 수이고 warning 은 warnings 에 따로 둔다"},
  {"id": "zuban", "name": "Zuban", "runtime": "native", "cache": "none",
   "note": "Rust 바이너리. 기본으로 여러 스레드를 쓴다. 디스크 캐시가 없어 warm 은 재지 않았다. zuban check 의 기본 모드(mypy 호환 아님)라 타입 표기 없는 함수의 반환 타입도 추론한다. warning 수준이 없어 warnings 는 null"},
  {"id": "pyright", "name": "Pyright", "runtime": "node", "cache": "none",
   "note": "TypeScript 로 작성해 node 로 실행한다. 병렬 검사 옵션 --threads 는 기본으로 꺼져 있어 한 스레드로 검사한다. 디스크 캐시가 없어 warm 은 재지 않았다. diagnostics 는 요약 줄의 error 수이고 warning 은 warnings 에 따로 둔다"},
  {"id": "basedpyright", "name": "basedpyright", "runtime": "node", "cache": "none",
   "note": "Pyright 포크. 병렬 검사 옵션 --threads 는 기본으로 꺼져 있다. 디스크 캐시가 없어 warm 은 재지 않았다. 기본 typeCheckingMode 가 recommended 라 Pyright(standard)보다 켜진 규칙이 많고 대부분 warning 으로 보고한다. diagnostics 는 요약 줄의 error 수이고 warning 은 warnings 에 따로 둔다"},
  {"id": "mypy", "name": "mypy", "runtime": "python(mypyc)", "cache": ".mypy_cache (검사한 디렉터리 아래)",
   "note": "mypyc 로 컴파일한 Python 확장 모듈. 병렬 워커 옵션 --num-workers 는 기본 0 으로 꺼져 있어 한 프로세스로 검사한다. 타입 표기가 없는 함수의 본문은 기본으로 검사하지 않는다(check_untyped_defs 꺼짐). warning 수준이 없어 warnings 는 null"}
]'

# 이상치의 원인을 위 기본 버전으로 확인해 적어 둔 메모. 버전을 바꾸면 다시 확인한다.
# "프로젝트/체커/시나리오" 또는 "프로젝트/체커"(모든 시나리오) → results[].note
NOTES='{
  "flask/ty/cold": "basedpyright 를 뺀 다른 체커보다 error 가 많은 것은 89건 중 52건이 Flask 가 다른 체커용으로 단 억제 주석(# type: ignore[코드] 46건, # pyright: ignore 6건)이 있는 줄에서 나오기 때문이다. ty 는 코드가 붙은 # type: ignore[...] 와 # pyright: ignore 를 억제로 보지 않는다(코드 없는 # type: ignore 는 억제한다).",
  "django/mypy": "Django 는 타입 표기가 거의 없어, 타입 표기 없는 함수의 본문을 기본으로 검사하지 않는 mypy 의 error 가 가장 적다. 같은 버전에 --check-untyped-defs 만 주면 2,646건이다.",
  "flask/mypy": "Flask 는 저장소 설정에서 mypy strict 를 지키는 프로젝트라, 기본 설정 mypy 의 error 는 모두 설치하지 않은 선택 의존성(asgiref · python-dotenv · cryptography)의 import-not-found 다.",
  "rich/mypy": "Rich 는 저장소 설정에서 mypy strict 를 지키는 프로젝트라, 기본 설정 mypy 의 error 는 모두 import 오류다. 타입 정보(py.typed · 스텁)가 없는 Pygments 의 import-untyped 9건과 설치하지 않은 선택 의존성(IPython · ipywidgets · attrs)의 import-not-found 5건이다.",
  "rich/zuban/cold": "Django 보다 느린 것은 rich/syntax.py 와 rich/traceback.py 가 부르는 Pygments 의 타입 표기 없는 함수(guess_lexer_for_filename)의 반환 타입을 추론하기 때문이다. 이 호출 한 줄만 있는 파일도 약 1.1초가 걸리고, --untyped-function-return-mode any 로 그 추론을 끄면 Rich 전체가 약 0.15초에 끝난다.",
  "django/basedpyright/cold": "Pyright 보다 2배 넘게 느린 것은 기본 typeCheckingMode(recommended)가 켜는 reportUnknownMemberType 등의 규칙 때문이다. 같은 버전에 typeCheckingMode standard 만 주면 약 10.4초로 Pyright 와 같다. recommended 에서는 진단이 11만여 건이고 출력이 약 27MB 다."
}'

BIN=$WORK/checkers/bin
NM=$WORK/node/node_modules

log() { printf '%s\n' "$*" >&2; }

# 체커 실행 명령. $1=체커 id, $2=대상 가상환경의 python, $3=검사할 패키지 디렉터리 (cwd 는 깨끗한 소스 디렉터리)
# 대상 가상환경을 알려 주는 옵션 말고는 아무 옵션도 주지 않는다
checker_cmd() {
    case $1 in
        ty) echo "$BIN/ty check --python $2 $3" ;;
        pyrefly) echo "$BIN/pyrefly check --python-interpreter-path $2 $3" ;;
        zuban) echo "$BIN/zuban check --python-executable $2 $3" ;;
        # PyPI 의 Python 래퍼가 아니라 npm 패키지의 진입점을 node 로 바로 실행한다
        pyright | basedpyright) echo "node $NM/$1/index.js --pythonpath $2 $3" ;;
        mypy) echo "$BIN/mypy --python-executable $2 $3" ;;
    esac
}

# 그 체커의 디스크 캐시를 지우는 명령 (cwd 기준). 디스크 캐시가 없는 체커는 빈 문자열
cache_clear() {
    case $1 in
        mypy) echo "rm -rf .mypy_cache" ;;
    esac
}

# 체커 출력($2=stdout, $3=stderr)에서 "error 수<TAB>warning 수<TAB>검사한 파일 수" 를 뽑는다.
# 그 체커가 알려 주지 않는 값은 null, 요약 줄을 찾지 못하면 아무것도 출력하지 않는다
count_diag() {
    case $1 in
        ty)
            # 요약 줄(Found 97 diagnostics)은 수준을 나누지 않으므로 진단 머리줄을 수준별로 센다
            awk '/^error\[/ { e++ } /^warning\[/ { w++ }
                /^All checks passed!/ || /^Found [0-9]+ diagnostics?/ { ok = 1 }
                END { if (ok) printf "%d\t%d\tnull\n", e, w }' "$2"
            ;;
        pyrefly)
            # " INFO 3,159 errors (13 warnings)" 또는 " INFO 0 errors" (stderr)
            awk '/ INFO [0-9,]+ errors?/ {
                    gsub(/,/, "")
                    e = $0
                    sub(/.* INFO /, "", e)
                    w = match($0, /[0-9]+ warnings?/) ? substr($0, RSTART, RLENGTH) : 0
                    ok = 1
                }
                END { if (ok) printf "%d\t%d\tnull\n", e, w }' "$3"
            ;;
        zuban | mypy)
            # "Found 965 errors in 211 files (checked 909 source files)" 또는 "Success: no issues found in 909 source files"
            awk '/^Found [0-9]+ errors? in / { e = $2; f = $(NF - 2); ok = 1 }
                /^Success: no issues found in / { e = 0; f = $(NF - 2); ok = 1 }
                END { if (ok) printf "%d\tnull\t%d\n", e, f }' "$2"
            ;;
        pyright | basedpyright)
            # "3672 errors, 42 warnings, 0 information"
            awk '/^[0-9]+ errors?, [0-9]+ warnings?, / { e = $1; w = $3; ok = 1 }
                END { if (ok) printf "%d\t%d\tnull\n", e, w }' "$2"
            ;;
    esac
}

# 체커 stdout($2)에서 import 를 풀지 못했다는 error 수준 진단 수 (선택 의존성 미설치, 타입 정보 없는 패키지 등)
count_import_errors() {
    case $1 in
        ty) awk '/^error\[(unresolved-import|import-not-found)\]/ { n++ } END { print n + 0 }' "$2" ;;
        pyrefly) awk '/^ERROR .*\[missing-import\]$/ { n++ } END { print n + 0 }' "$2" ;;
        zuban | mypy) awk '/: error: .*\[import-(not-found|untyped)\]$/ { n++ } END { print n + 0 }' "$2" ;;
        pyright | basedpyright) awk '/ - error: .*\((reportMissingImports|reportMissingModuleSource)\)$/ { n++ } END { print n + 0 }' "$2" ;;
    esac
}

# 한 조합(프로젝트 × 체커 × 시나리오)을 재서 $WORK/out/results.jsonl 에 한 줄을 더한다
measure() {
    local project=$1 checker=$2 scenario=$3 cmd=$4 clear=$5
    local out=$WORK/out/$project-$checker-$scenario runs=$RUNS code=0 secs rss counts errors warnings files imports reason='' note=''
    local hf=(-N --style none --warmup "$WARMUP" --ignore-failure --export-json "$out.json")
    cd "$WORK/src/$project"
    if [[ $scenario == cold ]]; then
        # cold: 실행할 때마다 그 체커의 디스크 캐시를 지운다 (OS 파일 캐시는 그대로다)
        if [[ -n $clear ]]; then
            $clear
            hf+=(--prepare "$clear")
        fi
    else
        # warm: 직전 실행이 남긴 디스크 캐시를 둔 채, 소스를 바꾸지 않고 다시 잰다
        $cmd >/dev/null 2>&1 || true
    fi

    # 먼저 TIMEOUT 초 제한으로 1회 실행해 종료 코드 · 최대 RSS · 진단 수를 얻는다.
    # perl 의 alarm 은 exec 뒤에도 남으므로 /usr/bin/time 이 재는 프로세스가 곧 체커다
    # shellcheck disable=SC2086
    /usr/bin/time -l perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' "$TIMEOUT" $cmd >"$out.stdout" 2>"$out.stderr" || code=$?
    secs=$(awk '$2 == "real" && $4 == "user" { s = $1 } END { print s + 0 }' "$out.stderr")
    rss=$(awk '/maximum resident set size/ { r = $1 } END { print r + 0 }' "$out.stderr")
    counts=$(count_diag "$checker" "$out.stdout" "$out.stderr")
    # 체커는 오류를 찾으면 1 로 끝난다. 그 밖의 종료 코드는 크래시나 잘못된 실행이다 (142 = SIGALRM)
    if ((code == 142)); then
        reason="${TIMEOUT}초 안에 끝나지 않음"
    elif ((code > 1)); then
        reason="종료 코드 $code 로 실패"
    elif [[ -z $counts ]]; then
        reason="출력에서 요약 줄을 찾지 못함"
    fi

    if [[ -z $reason ]]; then
        # 1회가 60초를 넘는 조합은 3회만 잰다
        if ((runs > 3)) && awk -v s="$secs" 'BEGIN { exit !(s > 60) }'; then
            runs=3
            note="1회가 60초를 넘어 3회만 실행했다."
        fi
        hyperfine "${hf[@]}" --runs "$runs" "$cmd" >"$out.hyperfine.log" 2>&1 || reason="hyperfine 실패: $(tail -1 "$out.hyperfine.log")"
    fi
    # 측정 실행의 종료 코드가 첫 실행과 다르면 중간에 크래시가 섞인 것이다
    if [[ -z $reason ]] && ! jq -e --argjson code "$code" \
        '[.results[0].measurements[].exit_code] | unique == [$code]' "$out.json" >/dev/null; then
        reason="실행마다 종료 코드가 다름"
    fi

    if [[ -n $reason ]]; then
        log "  $scenario: 실패 ($reason)"
        jq -nc --arg project "$project" --arg checker "$checker" --arg scenario "$scenario" \
            --argjson code "$code" --arg note "$reason" \
            '{$project, $checker, $scenario, meanMs: null, medianMs: null, stddevMs: null, minMs: null, maxMs: null,
              userMs: null, systemMs: null, peakRssMb: null, runs: null, diagnostics: null, warnings: null, importErrors: null,
              filesChecked: null, exitCode: $code, ok: false, $note}' >>"$WORK/out/results.jsonl"
        return
    fi
    IFS=$'\t' read -r errors warnings files <<<"$counts"
    imports=$(count_import_errors "$checker" "$out.stdout")
    jq -c --arg project "$project" --arg checker "$checker" --arg scenario "$scenario" \
        --argjson rss "$rss" --argjson runs "$runs" --argjson code "$code" \
        --argjson errors "$errors" --argjson warnings "$warnings" --argjson imports "$imports" --argjson files "$files" \
        --arg note "$note" --argjson notes "$NOTES" \
        'def ms: . * 10000 | round / 10;
          .results[0].summary as $s | $s.time_wall_clock as $t
          | {$project, $checker, $scenario,
              meanMs: ($t.mean | ms), medianMs: ($t.median | ms), stddevMs: ($t.stddev // 0 | ms),
              minMs: ($t.min | ms), maxMs: ($t.max | ms),
              userMs: ($s.time_user.mean | ms), systemMs: ($s.time_system.mean | ms),
              peakRssMb: ($rss / 1048576 * 10 | round / 10), $runs,
              diagnostics: $errors, $warnings, importErrors: $imports, filesChecked: $files, exitCode: $code, ok: true,
              note: ([$notes["\($project)/\($checker)/\($scenario)"] // $notes["\($project)/\($checker)"] // "", $note]
                | map(select(. != "")) | join(" "))}' \
        "$out.json" >>"$WORK/out/results.jsonl"
    log "  $scenario: $(jq -r '.results[0].summary.time_wall_clock.mean * 1000 | round' "$out.json")ms, $((rss / 1048576))MB, error $errors"
}

mkdir -p "$WORK/out" "$WORK/node" "$WORK/repos"

log "== 체커 설치"
uv venv -q --allow-existing --python "$PYTHON" "$WORK/checkers"
uv pip install -q --python "$BIN/python" \
    "ty==$TY_VERSION" "pyrefly==$PYREFLY_VERSION" "zuban==$ZUBAN_VERSION" "mypy==$MYPY_VERSION"
[[ -f $WORK/node/package.json ]] || echo '{"private": true}' >"$WORK/node/package.json"
(cd "$WORK/node" && bun add --silent --exact "pyright@$PYRIGHT_VERSION" "basedpyright@$BASEDPYRIGHT_VERSION")

: >"$WORK/out/projects.jsonl"
while IFS=$'\t' read -r id repo ref path package <&3; do
    log "== $id 준비 ($ref)"
    pkg=${path##*/}
    py=$WORK/envs/$id/bin/python
    [[ -d $WORK/repos/$id ]] ||
        git -c advice.detachedHead=false clone -q --depth 1 --branch "$ref" "$repo" "$WORK/repos/$id"
    # 프로젝트에 든 mypy · pyright 설정이 특정 체커에만 영향을 주지 않도록, 패키지 소스만 설정 파일이 없는 디렉터리로 복사해 검사한다
    mkdir -p "$WORK/src/$id"
    [[ -d $WORK/src/$id/$pkg ]] || cp -R "$WORK/repos/$id/$path" "$WORK/src/$id/"
    # pyrefly 는 설정 파일이 없으면 최소 검사 preset(basic)으로 떨어지므로 빈 설정을 둔다 (= preset default). 다른 체커는 이 파일을 읽지 않는다
    : >"$WORK/src/$id/pyrefly.toml"
    # 모든 체커가 같은 가상환경을 본다. 릴리스의 필수 의존성만 남기고 프로젝트 자신은 뺀다 (검사 대상은 복사한 소스)
    uv venv -q --allow-existing --python "$PYTHON" "$WORK/envs/$id"
    uv pip install -q --python "$py" "$package"
    uv pip uninstall -q --python "$py" "${package%%=*}"
    uv pip list -q --python "$py" --format json >"$WORK/out/deps-$id.json"
    jq -c --arg id "$id" --slurpfile deps "$WORK/out/deps-$id.json" \
        --argjson files "$(($(fd -I -t f -e py . "$WORK/src/$id/$pkg" | wc -l)))" \
        --argjson loc "$(($(fd -I -t f -e py . "$WORK/src/$id/$pkg" -X cat | wc -l)))" \
        '.[] | select(.id == $id) | {id, name, repo, ref, path, $files, $loc, description, package, dependencies: $deps[0]}' \
        <<<"$PROJECTS" >>"$WORK/out/projects.jsonl"
done 3< <(jq -r '.[] | [.id, .repo, .ref, .path, .package] | @tsv' <<<"$PROJECTS")

# 다른 프로세스의 부하가 측정을 흔들지 않도록, 1분 load average 가 코어 수 × LOAD_RATIO 이하로 내려갈 때까지
# LOAD_WAIT_STEP 초 간격으로 기다린다. LOAD_WAIT_MAX 초가 지나도 높으면 경고를 남기고 그대로 잰다
load1() { sysctl -n vm.loadavg | awk '{ print $2 }'; }
threshold=$(awk -v c="$(getconf _NPROCESSORS_ONLN)" -v r="$LOAD_RATIO" 'BEGIN { print c * r }')
loadOk=true
SECONDS=0
while awk -v l="$(load1)" -v t="$threshold" 'BEGIN { exit !(l > t) }'; do
    if ((SECONDS >= LOAD_WAIT_MAX)); then
        loadOk=false
        log "경고: ${SECONDS}초를 기다려도 1분 load average $(load1) 이(가) 기준 $threshold 보다 높음. 그대로 잰다"
        break
    fi
    log "== 1분 load average $(load1) > 기준 $threshold, 기다림 (${SECONDS}/${LOAD_WAIT_MAX}초)"
    sleep "$LOAD_WAIT_STEP"
done
loadWait=$SECONDS
# 측정을 시작할 때와 끝낼 때의 부하를 측정 조건으로 남긴다
load=$(sysctl -n vm.loadavg)
SECONDS=0
: >"$WORK/out/results.jsonl"
while IFS=$'\t' read -r project pkg <&3; do
    for checker in $(jq -r '.[].id' <<<"$CHECKERS"); do
        log "== $project × $checker"
        cmd=$(checker_cmd "$checker" "$WORK/envs/$project/bin/python" "$pkg")
        clear=$(cache_clear "$checker")
        measure "$project" "$checker" cold "$cmd" "$clear"
        # warm 은 디스크 캐시가 있는 체커만 잰다
        [[ -z $clear ]] || measure "$project" "$checker" warm "$cmd" "$clear"
    done
done 3< <(jq -r '.[] | [.id, (.path | split("/") | last)] | @tsv' <<<"$PROJECTS")
elapsed=$SECONDS
loadEnd=$(sysctl -n vm.loadavg)

# 설치된 체커 버전과, 경로를 자리표시로 바꾼 실행 명령
uv pip list -q --python "$BIN/python" --format json >"$WORK/out/checkers.json"
versions=$(jq -c --arg pyright "$(jq -r .version "$NM/pyright/package.json")" \
    --arg basedpyright "$(jq -r .version "$NM/basedpyright/package.json")" \
    'map({(.name): .version}) | add + {$pyright, $basedpyright}' "$WORK/out/checkers.json")
commands=$(for id in $(jq -r '.[].id' <<<"$CHECKERS"); do
    cmd=$(checker_cmd "$id" "<venv>/bin/python" "<package>")
    cmd=${cmd//"$BIN/"/}
    jq -nc --arg id "$id" --arg cmd "${cmd//"$NM"/<node_modules>}" '{($id): $cmd}'
done | jq -sc add)

jq -n --tab \
    --arg date "$(date -u +%FT%TZ)" --arg os "macOS $(sw_vers -productVersion) ($(uname -m))" \
    --arg cpu "$(sysctl -n machdep.cpu.brand_string)" --argjson cores "$(getconf _NPROCESSORS_ONLN)" \
    --argjson memBytes "$(sysctl -n hw.memsize)" \
    --arg python "$("$WORK/envs/$(jq -r '.[0].id' <<<"$PROJECTS")/bin/python" --version)" \
    --arg node "$(node --version)" --arg hyperfine "$(hyperfine --version)" \
    --arg uv "$(uv --version)" --arg bun "$(bun --version)" \
    --argjson warmup "$WARMUP" --argjson runs "$RUNS" --argjson timeoutSec "$TIMEOUT" \
    --arg load "$load" --arg loadEnd "$loadEnd" --argjson elapsedSec "$elapsed" \
    --argjson loadThreshold "$threshold" --argjson loadWaitSec "$loadWait" --argjson loadWaitMaxSec "$LOAD_WAIT_MAX" \
    --argjson loadBelowThreshold "$loadOk" \
    --argjson checkers "$CHECKERS" --argjson versions "$versions" --argjson commands "$commands" \
    --slurpfile projects "$WORK/out/projects.jsonl" --slurpfile results "$WORK/out/results.jsonl" \
    '{env: {$date, $os, $cpu, $cores, memoryGb: ($memBytes / 1073741824),
        python: ($python | split(" ")[1]), node: $node[1:], hyperfine: ($hyperfine | split(" ")[1]), $warmup,
        $runs, $timeoutSec, uv: ($uv | split(" ")[1]), $bun,
        loadAvg: [$load | scan("[0-9.]+") | tonumber], loadAvgEnd: [$loadEnd | scan("[0-9.]+") | tonumber], $elapsedSec,
        $loadThreshold, $loadWaitSec, $loadWaitMaxSec, $loadBelowThreshold},
      checkers: ($checkers | map({id, name, version: $versions[.id], runtime, command: $commands[.id], cache, note})),
      $projects, $results}' >"$OUT"
# 저장소의 JSON 은 biome 기본 포맷(탭, 짧은 배열은 한 줄)을 따르므로 biome 이 있으면 맞춘다
if command -v biome >/dev/null; then
    biome format --write "$OUT" >/dev/null
fi

log "→ $OUT"
