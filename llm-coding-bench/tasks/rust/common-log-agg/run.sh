#!/usr/bin/env bash
# common-log-agg (Rust): builds solution.rs, runs it on every case in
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

if [ ! -f solution.rs ]; then
    echo "solution.rs not found" >build.log
    build_fail
fi

export PATH="$HOME/.cargo/bin:$PATH"
limit "$BUILD_TIMEOUT" rustc --edition 2024 -O -o solution_bin solution.rs 2>build.log || build_fail

lint=NA
if command -v clippy-driver >/dev/null 2>&1; then
    limit "$LINT_TIMEOUT" clippy-driver --edition 2024 --crate-name solution \
        --emit=metadata --error-format=short -o lint.rmeta solution.rs 2>lint.log
    lint_rc=$?
    count=$(grep -cE '^[^ ]+:[0-9]+:[0-9]+: (warning|error)' lint.log)
    if [ "$lint_rc" -eq 0 ] || [ "$count" -gt 0 ]; then
        lint=$count
    fi
fi

# the first launch of a fresh binary can be slow on macOS; keep that out of the cases
limit "$WARMUP_TIMEOUT" ./solution_bin </dev/null >/dev/null 2>&1

# a wrong answer, a crash or a timeout fails only its own case
python3 tests/run_cases.py run ./solution_bin | tee cases.log
passed=$(tail -n 1 cases.log | sed -n 's/^CASES passed=\([0-9]*\) total=[0-9]*$/\1/p')
passed=${passed:-0}

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$total"
[ "$passed" -eq "$total" ]
