#!/usr/bin/env bash
# Builds solution.rs with tests/checks.rs, runs every check in its own process
# under a time limit, then prints the LINT line and the RESULT line.
set -u

# the prompt forbids unsafe: make it a compile error (also passed to clippy)
RUSTFLAGS_EXTRA=(-F unsafe_code)
BUILD_TIMEOUT=60
LINT_TIMEOUT=30
CHECK_TIMEOUT=10
TESTS=tests/checks.rs
BIN=./checks_bin

export PATH="$HOME/.cargo/bin:$PATH"

# limit <seconds> <command...>: kill the command when it runs too long
if command -v timeout >/dev/null 2>&1; then
    limit() { timeout -k 2 "$@"; }
elif command -v gtimeout >/dev/null 2>&1; then
    limit() { gtimeout -k 2 "$@"; }
else
    # no coreutils: alarm() survives exec, so SIGALRM ends the command
    limit() { perl -e 'alarm shift; exec @ARGV or exit 127' "$@"; }
fi

# one "fn check_*()" per check; the names come from the test file so a
# #[test] inside the answer is never counted
names=$(sed -n 's/^fn \(check_[a-z0-9_]*\)().*/\1/p' "$TESTS")
total=$(printf '%s\n' "$names" | grep -c .)

if ! limit "$BUILD_TIMEOUT" rustc --edition 2024 --test -C debuginfo=0 -A warnings \
    ${RUSTFLAGS_EXTRA[@]+"${RUSTFLAGS_EXTRA[@]}"} "$TESTS" -o "$BIN" 2>build.log; then
    head -n 60 build.log
    echo "LINT warnings=NA"
    echo "RESULT build=fail passed=0 total=$total"
    exit 1
fi

# clippy on the answer alone, as a library crate
lint=NA
if command -v clippy-driver >/dev/null 2>&1; then
    limit "$LINT_TIMEOUT" clippy-driver --edition 2024 --crate-type lib --crate-name solution \
        ${RUSTFLAGS_EXTRA[@]+"${RUSTFLAGS_EXTRA[@]}"} \
        --emit=metadata --error-format=short -o lint.rmeta solution.rs 2>lint.log
    lint_rc=$?
    count=$(grep -cE '^[^ ]+:[0-9]+:[0-9]+: (warning|error)' lint.log)
    if [ "$lint_rc" -eq 0 ] || [ "$count" -gt 0 ]; then
        lint=$count
    fi
fi

# checks run side by side, so answers that hang cost one time limit in total
mkdir -p out
for name in $names; do
    (
        limit "$CHECK_TIMEOUT" "$BIN" --exact "$name" >"out/$name.log" 2>&1 </dev/null
        echo $? >"out/$name.rc"
    ) &
done
wait

passed=0
for name in $names; do
    rc=$(cat "out/$name.rc" 2>/dev/null || echo 1)
    if [ "$rc" = 0 ] && grep -q "^test $name \.\.\. ok$" "out/$name.log"; then
        passed=$((passed + 1))
        echo "ok   $name"
    else
        echo "FAIL $name (exit $rc)"
        grep -v '^$' "out/$name.log" | head -n 8 | cut -c1-300 | sed 's/^/     /'
    fi
done

echo "LINT warnings=$lint"
echo "RESULT build=ok passed=$passed total=$total"
[ "$passed" -eq "$total" ]
