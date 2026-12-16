#!/usr/bin/env bash
# python-decimal-settlement: import solution.py, count lint warnings, run the checks.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1
export PYTHONDONTWRITEBYTECODE=1

TOTAL=$(python3 tests/run_checks.py --count) || TOTAL=10

# Number of ruff diagnostics for solution.py, or NA when ruff cannot run.
lint_warnings() {
    local out
    out=$(ruff check --isolated --no-cache --exit-zero --output-format json solution.py 2>/dev/null) || {
        echo NA
        return
    }
    printf '%s' "$out" | python3 -c 'import json, sys; print(len(json.load(sys.stdin)))' 2>/dev/null || echo NA
}

# A syntax error, a missing module or any other failure while importing is a build failure.
if ! python3 tests/run_checks.py --build; then
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
fi

echo "LINT warnings=$(lint_warnings)"

# Prints one line per check, then the RESULT line; exits 0 only when every check passes.
python3 tests/run_checks.py
