#!/usr/bin/env bash
# Builds solution.cpp together with the test driver, runs every check in its own
# process (so a crash or a hang costs only that check) and prints the RESULT line.
set -u

CHECKS=(
    lifetime
    copy_ctor
    copy_assign
    self_copy_assign
    move_ctor
    move_assign
    self_move_assign
    copy_assign_strong
    release_reset_swap
    vector_growth
)
TOTAL=${#CHECKS[@]}
CHECK_TIMEOUT=6

tests_dir="tests"
[ -d "$tests_dir" ] || tests_dir="${TASK_DIR:-.}/tests"

# Run a command with a time limit in seconds. Exit status is 137 or 142 on timeout.
run_limited() {
    local secs=$1
    shift
    if command -v timeout >/dev/null 2>&1; then
        timeout -s KILL "$secs" "$@"
    elif command -v gtimeout >/dev/null 2>&1; then
        gtimeout -s KILL "$secs" "$@"
    else
        perl -e 'alarm shift; exec @ARGV or exit 127' "$secs" "$@"
    fi
}

build_fail() {
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$TOTAL"
    exit 1
}

if [ ! -f solution.cpp ]; then
    echo "solution.cpp not found"
    build_fail
fi

if ! clang++ -std=c++20 -Wall -Wextra -O0 -fsanitize=address,undefined \
    -fno-sanitize-recover=undefined -I. "$tests_dir/test_main.cpp" -o test_bin 2>build.log; then
    grep -E 'error' build.log | head -n 20
    build_fail
fi
lint=$(grep -E 'solution\.cpp:[0-9]+:[0-9]+: warning:' build.log | sort -u | wc -l | tr -d ' ')

# Exit instead of abort() on sanitizer errors so macOS writes no crash report.
export ASAN_OPTIONS="abort_on_error=0"
export UBSAN_OPTIONS="halt_on_error=1"
export MallocNanoZone=0

# The first launch of a fresh binary can be slow on macOS; keep that out of the checks.
run_limited 20 ./test_bin __warmup__ >/dev/null 2>&1

passed=0
for name in "${CHECKS[@]}"; do
    run_limited "$CHECK_TIMEOUT" ./test_bin "$name" >check.log 2>&1
    rc=$?
    if [ "$rc" -eq 0 ]; then
        passed=$((passed + 1))
        echo "ok      $name"
    elif [ "$rc" -eq 137 ] || [ "$rc" -eq 142 ]; then
        echo "TIMEOUT $name (over ${CHECK_TIMEOUT}s)"
    else
        echo "FAIL    $name (exit $rc)"
        head -n 8 check.log | sed 's/^/        /'
    fi
done

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$TOTAL"
[ "$passed" -eq "$TOTAL" ]
