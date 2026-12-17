#!/usr/bin/env bash
# common-log-agg (Python): checks solution.py, runs it on every case in
# tests/cases.json, then prints the LINT line and the RESULT line.
set -u

BUILD_TIMEOUT=60
LINT_TIMEOUT=30
WARMUP_TIMEOUT=10
export PYTHONDONTWRITEBYTECODE=1

# limit <seconds> <command...>: stop a command that runs too long
if command -v timeout >/dev/null 2>&1; then
    limit() { timeout -k 2 "$@"; }
elif command -v gtimeout >/dev/null 2>&1; then
    limit() { gtimeout -k 2 "$@"; }
else
    # no coreutils: alarm() survives exec, so SIGALRM ends the command
    limit() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }
fi

total=$(python3 tests/run_cases.py count 2>/dev/null) || total=10

build_fail() {
    head -n 40 build.log | cut -c1-300
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$total"
    exit 1
}

if [ ! -f solution.py ]; then
    echo "solution.py not found" >build.log
    build_fail
fi

# "build": the file must compile and its top-level imports must exist; nothing is executed
limit "$BUILD_TIMEOUT" python3 - solution.py 2>build.log <<'EOF' || build_fail
import ast
import importlib.util
import sys

source = open(sys.argv[1], "rb").read()
compile(source, sys.argv[1], "exec")
for node in ast.parse(source).body:
    names = []
    if isinstance(node, ast.Import):
        names = [alias.name for alias in node.names]
    elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
        names = [node.module]
    for name in names:
        if importlib.util.find_spec(name.split(".")[0]) is None:
            sys.exit(f"{sys.argv[1]}:{node.lineno}: no module named {name!r}")
EOF

lint=NA
if command -v ruff >/dev/null 2>&1; then
    limit "$LINT_TIMEOUT" ruff check --isolated --no-cache --output-format=concise solution.py >lint.log 2>&1
    lint_rc=$?
    if [ "$lint_rc" -eq 0 ] || [ "$lint_rc" -eq 1 ]; then
        lint=$(grep -cE '^solution\.py:[0-9]+:[0-9]+: ' lint.log)
    fi
fi

# a wrong answer, a crash or a timeout fails only its own case
python3 tests/run_cases.py run python3 solution.py | tee cases.log
passed=$(tail -n 1 cases.log | sed -n 's/^CASES passed=\([0-9]*\) total=[0-9]*$/\1/p')
passed=${passed:-0}

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$total"
[ "$passed" -eq "$total" ]
