"""Run a stdin/stdout program against tests/cases.json.

Usage:
    python3 tests/run_cases.py --count          print the number of cases
    python3 tests/run_cases.py -- CMD [ARG...]  run CMD once per case

Each case is one check. A wrong answer, a crash or a timeout fails that case
only. The last line printed is `RESULT build=ok passed=<n> total=<n>` and the
exit code is 0 only when every case passed. Trailing whitespace on a line and
trailing blank lines are ignored when comparing output.
"""

import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

KEEP_BYTES = 64 * 1024  # output kept per stream, the rest is read and dropped


def normalize(text: str) -> list[str]:
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").split("\n")]
    while lines and not lines[-1]:
        lines.pop()
    return lines


def drain(stream, sink: bytearray) -> None:
    while chunk := stream.read(65536):
        if len(sink) < KEEP_BYTES:
            sink += chunk[: KEEP_BYTES - len(sink)]


def run_one(cmd: list[str], stdin_path: Path, timeout_s: float) -> tuple[str, str, str]:
    """Return (status, stdout, stderr); status is ok, timeout or exit=<code>."""
    out, err = bytearray(), bytearray()
    with stdin_path.open("rb") as stdin:
        try:
            proc = subprocess.Popen(
                cmd,
                stdin=stdin,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
        except OSError as exc:
            return f"cannot start: {exc}", "", ""
    readers = [
        threading.Thread(target=drain, args=(proc.stdout, out), daemon=True),
        threading.Thread(target=drain, args=(proc.stderr, err), daemon=True),
    ]
    for reader in readers:
        reader.start()
    status = "ok"
    try:
        code = proc.wait(timeout=timeout_s)
        if code != 0:
            status = f"exit={code}"
    except subprocess.TimeoutExpired:
        status = "timeout"
    # also stops anything the program left behind in its process group
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    proc.wait()
    for reader in readers:
        reader.join(timeout=5)
    return status, out.decode("utf-8", "replace"), err.decode("utf-8", "replace")


def short(text: str, limit: int = 200) -> str:
    text = text.strip().replace("\n", "\\n")
    return text if len(text) <= limit else text[:limit] + "..."


def main() -> int:
    here = Path(__file__).resolve().parent
    spec = json.loads((here / "cases.json").read_text(encoding="utf-8"))
    cases = spec["cases"]
    if sys.argv[1:] == ["--count"]:
        print(len(cases))
        return 0
    if len(sys.argv) < 3 or sys.argv[1] != "--":
        print(__doc__, file=sys.stderr)
        return 2
    cmd = sys.argv[2:]
    timeout_s = float(spec.get("timeout_s", 10))

    stdin_path = Path.cwd() / ".case_input.txt"
    passed = 0
    for index, case in enumerate(cases, 1):
        stdin_path.write_text(case["input"], encoding="utf-8")
        began = time.monotonic()
        status, out, err = run_one(cmd, stdin_path, timeout_s)
        took = time.monotonic() - began
        label = f"case {index:02d} {case['name']}"
        if status == "ok" and normalize(out) == normalize(case["expected"]):
            passed += 1
            print(f"{label}: ok ({took:.2f}s)")
        elif status == "ok":
            print(
                f"{label}: WRONG expected={short(case['expected'])!r} got={short(out)!r}"
            )
        elif status == "timeout":
            print(f"{label}: TIMEOUT after {timeout_s:g}s")
        else:
            print(f"{label}: CRASH {status} stderr={short(err)!r}")
    stdin_path.unlink(missing_ok=True)

    print(f"RESULT build=ok passed={passed} total={len(cases)}")
    return 0 if passed == len(cases) else 1


if __name__ == "__main__":
    sys.exit(main())
