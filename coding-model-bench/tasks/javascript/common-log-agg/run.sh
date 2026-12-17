#!/usr/bin/env bash
# common-log-agg (JavaScript): checks solution.mjs, runs it on every case in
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

if [ ! -f solution.mjs ]; then
    echo "solution.mjs not found" >build.log
    build_fail
fi

# "build": the file must parse and load as an ES module. The load is probed with
# empty input; an unresolved import, a missing export or a CommonJS require() at
# load time counts as a build failure, any other error is left to the cases.
limit "$BUILD_TIMEOUT" node --check solution.mjs 2>build.log || build_fail
limit "$WARMUP_TIMEOUT" node solution.mjs </dev/null >/dev/null 2>probe.log
if grep -qE 'ERR_MODULE_NOT_FOUND|does not provide an export named|require is not defined in ES module scope' probe.log; then
    cp probe.log build.log
    build_fail
fi

lint=NA
if command -v biome >/dev/null 2>&1; then
    limit "$LINT_TIMEOUT" biome lint --reporter=github solution.mjs >lint.log 2>&1
    lint_rc=$?
    count=$(grep -cE '^::(error|warning) ' lint.log)
    if [ "$lint_rc" -eq 0 ] || [ "$count" -gt 0 ]; then
        lint=$count
    fi
fi

# a wrong answer, a crash or a timeout fails only its own case
python3 tests/run_cases.py run node solution.mjs | tee cases.log
passed=$(tail -n 1 cases.log | sed -n 's/^CASES passed=\([0-9]*\) total=[0-9]*$/\1/p')
passed=${passed:-0}

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$total"
[ "$passed" -eq "$total" ]
