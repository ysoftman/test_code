#!/usr/bin/env bash
# common-grid-path (C++): build solution.cpp, count lint warnings, run the cases.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=$(python3 tests/run_cases.py --count) || TOTAL=10

build_failed() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

clang++ -std=c++20 -O2 -o solution_bin solution.cpp || build_failed

if lint_out=$(clang++ -std=c++20 -Wall -Wextra -fsyntax-only solution.cpp 2>&1); then
    echo "LINT warnings=$(printf '%s\n' "$lint_out" | grep -cE ':[0-9]+:[0-9]+: warning: ')"
else
    echo "LINT warnings=NA"
fi

python3 tests/run_cases.py -- ./solution_bin
