#!/usr/bin/env bash
# common-log-agg (C++): builds solution.cpp, runs it on every case in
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

if [ ! -f solution.cpp ]; then
    echo "solution.cpp not found" >build.log
    build_fail
fi

limit "$BUILD_TIMEOUT" clang++ -std=c++20 -O2 -Wall -Wextra -o solution_bin solution.cpp 2>build.log || build_fail

# warnings of the build itself, each place counted once
lint=$(grep -E '^[^ ]+:[0-9]+:[0-9]+: warning:' build.log | sort -u | wc -l | tr -d ' ')

# the first launch of a fresh binary can be slow on macOS; keep that out of the cases
limit "$WARMUP_TIMEOUT" ./solution_bin </dev/null >/dev/null 2>&1

# a wrong answer, a crash or a timeout fails only its own case
python3 tests/run_cases.py run ./solution_bin | tee cases.log
passed=$(tail -n 1 cases.log | sed -n 's/^CASES passed=\([0-9]*\) total=[0-9]*$/\1/p')
passed=${passed:-0}

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$total"
[ "$passed" -eq "$total" ]
