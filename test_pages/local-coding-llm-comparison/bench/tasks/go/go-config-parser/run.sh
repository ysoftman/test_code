#!/usr/bin/env bash
# Builds solution.go together with tests/solution_test.go, runs every check in
# its own process and prints the score. The last stdout line is always
#   RESULT build=<ok|fail> passed=<n> total=<n>
set -u

# One Go test function per check.
CHECKS=(
    TestParseBasic
    TestParseValueEdgeCases
    TestParseGlobalAndReopenedSections
    TestSyntaxErrorLineNumber
    TestSyntaxErrorVariants
    TestDuplicateKey
    TestParseErrorMethods
    TestReadError
    TestLongLine
    TestIntAccessor
)
TOTAL=${#CHECKS[@]}
# Limit for one check, so a solution that hangs cannot stall the whole run.
CHECK_TIMEOUT_S=5
# Budget for the whole script. It stays below timeout_s in task.json, so the
# RESULT line is printed even when every check hangs.
BUDGET_S=100
# 1 builds with the race detector (plain build when it is unavailable). This
# task has no concurrency, so a plain build is enough.
RACE=0

cd "$(dirname "$0")" || exit 2

lint=NA

finish() {
    echo "LINT warnings=${lint}"
    echo "RESULT build=$1 passed=$2 total=${TOTAL}"
    if [ "$1" = ok ] && [ "$2" -eq "$TOTAL" ]; then
        exit 0
    fi
    exit 1
}

# Seconds left in the budget, never less than 1.
remaining() {
    local left=$((BUDGET_S - SECONDS))
    if [ "$left" -lt 1 ]; then
        left=1
    fi
    echo "$left"
}

# Runs "$@" and kills it when it is still alive after $1 seconds.
run_limited() {
    local secs=$1
    shift
    "$@" &
    local pid=$!
    (sleep "$secs" && kill -9 "$pid") >/dev/null 2>&1 &
    local guard=$!
    wait "$pid" 2>/dev/null
    local rc=$?
    pkill -P "$guard" >/dev/null 2>&1
    kill "$guard" >/dev/null 2>&1
    wait "$guard" 2>/dev/null
    return "$rc"
}

# Runs one test function; called through run_limited. The file size limit keeps
# a solution that prints in a loop from filling the disk.
# shellcheck disable=SC2329
run_check() {
    ulimit -f 32768 2>/dev/null
    exec ./solution.test -test.run "^$1\$" -test.v -test.count=1 -test.timeout "$2s"
}

if ! command -v go >/dev/null 2>&1; then
    echo "go toolchain not found" >&2
    exit 2
fi
if [ ! -f solution.go ]; then
    echo "solution.go is missing"
    finish fail 0
fi

# No network, no toolchain download, no settings inherited from the caller.
export GOFLAGS='' GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOWORK=off GO111MODULE=on
if ! go env GOCACHE >/dev/null 2>&1; then
    export GOCACHE="$PWD/.gocache"
fi

gover=$(go env GOVERSION 2>/dev/null | sed -E 's/^go([0-9]+\.[0-9]+).*/\1/')
case "$gover" in
    [0-9]*.[0-9]*) ;;
    *) gover=1.27 ;;
esac
printf 'module bench\n\ngo %s\n' "$gover" >go.mod

# The tests live in the solution's package, whatever name it declares.
pkg=$(sed -nE 's/^package[[:space:]]+([A-Za-z_][A-Za-z0-9_]*).*$/\1/p' solution.go | head -n 1)
sed -E "s/^package solution\$/package ${pkg:-solution}/" tests/solution_test.go >solution_test.go

# go test would also run vet and turn its findings into a build failure, so
# vet is switched off here and reported separately as LINT.
built=0
if [ "$RACE" = 1 ] &&
    run_limited "$(remaining)" go test -c -vet=off -race -o solution.test . >build.log 2>&1; then
    built=1
elif run_limited "$(remaining)" go test -c -vet=off -o solution.test . >build.log 2>&1; then
    built=1
    if [ "$RACE" = 1 ]; then
        echo "note: race detector unavailable, built without -race"
    fi
fi
if [ "$built" -ne 1 ]; then
    echo "build failed:"
    head -n 40 build.log | cut -c1-300
    finish fail 0
fi

vet_limit=$(remaining)
if [ "$vet_limit" -gt 30 ]; then
    vet_limit=30
fi
run_limited "$vet_limit" go vet solution.go >vet.log 2>&1
vet_rc=$?
vet_lines=$(grep -cE '(^|/)solution\.go:[0-9]+' vet.log)
if [ "$vet_rc" -eq 0 ] || [ "$vet_lines" -gt 0 ]; then
    lint=$vet_lines
fi

passed=0
for name in "${CHECKS[@]}"; do
    limit=$(remaining)
    if [ "$limit" -le 1 ]; then
        echo "CHECK ${name} fail (time budget used up)"
        continue
    fi
    if [ "$limit" -gt "$CHECK_TIMEOUT_S" ]; then
        limit=$CHECK_TIMEOUT_S
    fi
    run_limited $((limit + 5)) run_check "$name" "$limit" >check.log 2>&1
    rc=$?
    if [ "$rc" -eq 0 ] && grep -q -- "--- PASS: ${name} " check.log; then
        passed=$((passed + 1))
        echo "CHECK ${name} pass"
    else
        echo "CHECK ${name} fail"
        head -n 30 check.log | cut -c1-300 | sed 's/^/    /'
    fi
done

finish ok "$passed"
