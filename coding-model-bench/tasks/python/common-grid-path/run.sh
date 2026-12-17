#!/usr/bin/env bash
# common-grid-path (Python): build solution.py, count lint warnings, run the cases.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=$(python3 tests/run_cases.py --count) || TOTAL=10

build_failed() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

# syntax check without running the program or writing a .pyc
python3 -c 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")' solution.py || build_failed

lint_out=$(ruff check --isolated --no-cache --output-format=concise solution.py 2>/dev/null)
lint_rc=$?
if [ "$lint_rc" -eq 0 ] || [ "$lint_rc" -eq 1 ]; then
    echo "LINT warnings=$(printf '%s\n' "$lint_out" | grep -cE '^solution\.py:[0-9]+:[0-9]+: ')"
else
    echo "LINT warnings=NA"
fi

PYTHONDONTWRITEBYTECODE=1 python3 tests/run_cases.py -- python3 solution.py
