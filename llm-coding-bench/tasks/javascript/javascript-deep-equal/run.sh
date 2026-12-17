#!/usr/bin/env bash
# javascript-deep-equal: imports solution.mjs, counts biome lint diagnostics and runs
# every check of tests/solution.test.mjs in its own node process.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=10

if ! command -v node >/dev/null 2>&1; then
    echo "node not found" >&2
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
fi

# Prints the CHECK lines, the LINT line and the RESULT line, and sets the exit code.
node tests/run-checks.mjs "$TOTAL" deepEqual
