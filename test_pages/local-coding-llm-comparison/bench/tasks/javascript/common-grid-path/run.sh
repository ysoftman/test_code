#!/usr/bin/env bash
# common-grid-path (JavaScript): check solution.mjs, count lint warnings, run the cases.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=$(python3 tests/run_cases.py --count) || TOTAL=10

build_failed() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

# syntax check only, the program is not run
node --check solution.mjs || build_failed

# errors and warnings both count, from the summary of biome's JSON report
lint_count=$(biome lint --reporter=json solution.mjs 2>/dev/null |
    python3 -c 'import json, sys; s = json.load(sys.stdin)["summary"]; print(s["errors"] + s["warnings"])' 2>/dev/null)
echo "LINT warnings=${lint_count:-NA}"

python3 tests/run_cases.py -- node solution.mjs
