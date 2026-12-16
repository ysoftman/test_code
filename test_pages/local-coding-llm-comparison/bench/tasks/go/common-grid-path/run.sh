#!/usr/bin/env bash
# common-grid-path (Go): build solution.go, count lint warnings, run the cases.
# Last stdout line: RESULT build=<ok|fail> passed=<n> total=<n>
set -u
cd "$(dirname "$0")" || exit 1

TOTAL=$(python3 tests/run_cases.py --count) || TOTAL=10

build_failed() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

# no network: no module downloads, no toolchain switch
export GOFLAGS=-mod=mod GOPROXY=off GOTOOLCHAIN=local GO111MODULE=on
[ -f go.mod ] || printf 'module gridpath\n\ngo 1.27\n' >go.mod

go build -o solution_bin . || build_failed

if lint_out=$(go vet . 2>&1); then
    echo "LINT warnings=0"
else
    echo "LINT warnings=$(printf '%s\n' "$lint_out" | grep -cE '\.go:[0-9]+:[0-9]+: ')"
fi

python3 tests/run_cases.py -- ./solution_bin
