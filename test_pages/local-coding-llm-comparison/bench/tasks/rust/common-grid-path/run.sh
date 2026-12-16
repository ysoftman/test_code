#!/usr/bin/env bash
# common-grid-path (Rust): build solution.rs, count lint warnings, run the cases.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=$(python3 tests/run_cases.py --count) || TOTAL=10

build_failed() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

rustc --edition 2024 -O -o solution_bin solution.rs || build_failed

if command -v clippy-driver >/dev/null 2>&1 && mkdir -p .lint_out &&
    lint_out=$(clippy-driver --edition 2024 --error-format=short --emit=metadata --out-dir .lint_out solution.rs 2>&1); then
    echo "LINT warnings=$(printf '%s\n' "$lint_out" | grep -cE '^solution\.rs:[0-9]+:[0-9]+: (warning|error)')"
else
    echo "LINT warnings=NA"
fi

python3 tests/run_cases.py -- ./solution_bin
