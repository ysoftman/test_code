"""Runs the checks in checks.py against ./solution.py.

Every check runs in its own process with a time limit, so an answer that is
wrong, crashes or hangs costs only that check. Run it from the directory that
holds solution.py.

    run_checks.py --count   print the number of checks
    run_checks.py --build   import solution.py once; exit 0 if that works
    run_checks.py           run every check and print the RESULT line
"""

import asyncio
import inspect
import os
import secrets
import subprocess
import sys
import threading
import time

import checks

IMPORT_TIMEOUT_S = 10.0
CHECK_TIMEOUT_S = 8.0
# All checks together must finish well inside task.json's timeout_s.
BUDGET_S = 95.0
TAIL_BYTES = 16384
REASON_CHARS = 300


def child(name: str) -> None:
    """Import the solution and run one check ("" means import only)."""
    try:
        sys.path.insert(0, os.getcwd())
        # solution.py exists only in the grading directory.
        import solution  # ty: ignore[import-not-found]

        if name:
            check = checks.CHECKS[name]
            if inspect.iscoroutinefunction(check):
                asyncio.run(check(solution))
            else:
                check(solution)
    except BaseException as exc:  # noqa: BLE001 - SystemExit and friends are failures too
        text = " ".join(str(exc).split())
        outcome = f"FAILED {type(exc).__name__}" + (f": {text}" if text else "")
        code = 1
    else:
        outcome = os.environ["CHECK_TOKEN"]
        code = 0
    sys.stdout.flush()
    sys.stderr.flush()
    os.write(1, f"\n{outcome}\n".encode())
    # Skip interpreter shutdown: leftover tasks or threads must not block the exit.
    os._exit(code)


def run_child(name: str, timeout: float) -> tuple[bool, str]:
    """Run one check in a child process. Returns (passed, reason)."""
    if timeout <= 0:
        return False, "skipped, time budget used up"
    token = secrets.token_hex(16)
    proc = subprocess.Popen(
        [sys.executable, "-u", "-B", os.path.abspath(__file__), "--child", name],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env=dict(os.environ, CHECK_TOKEN=token, PYTHONDONTWRITEBYTECODE="1"),
    )
    assert proc.stdout is not None
    fd = proc.stdout.fileno()
    tail = bytearray()

    def pump() -> None:
        # Keep only the end of the output so a chatty answer cannot eat memory.
        for chunk in iter(lambda: os.read(fd, 65536), b""):
            tail.extend(chunk)
            del tail[:-TAIL_BYTES]

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    try:
        code = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        reader.join(2)
        return False, f"timed out after {timeout:.0f}s"
    reader.join(2)

    lines = [line.strip() for line in tail.decode("utf-8", "replace").splitlines()]
    lines = [line for line in lines if line]
    if code == 0 and lines and lines[-1] == token:
        return True, ""
    reason = lines[-1] if lines else ""
    if not reason.startswith("FAILED "):
        reason = f"exit code {code}"
    return False, reason.removeprefix("FAILED ")[:REASON_CHARS]


def main(argv: list[str]) -> int:
    names = list(checks.CHECKS)
    if argv[:1] == ["--child"]:
        child(argv[1])
    if argv == ["--count"]:
        print(len(names))
        return 0
    if argv == ["--build"]:
        ok, reason = run_child("", IMPORT_TIMEOUT_S)
        print("BUILD ok" if ok else f"BUILD fail: {reason}")
        return 0 if ok else 1

    deadline = time.monotonic() + BUDGET_S
    passed = 0
    for name in names:
        ok, reason = run_child(name, min(CHECK_TIMEOUT_S, deadline - time.monotonic()))
        passed += ok
        print(f"ok   {name}" if ok else f"FAIL {name}: {reason}", flush=True)
    print(f"RESULT build=ok passed={passed} total={len(names)}")
    return 0 if passed == len(names) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
