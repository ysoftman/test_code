"""Runs a stdin/stdout program against tests/cases.json.

Usage:
  python3 tests/run_cases.py count
  python3 tests/run_cases.py run <program> [args...]

`count` prints the number of cases. `run` starts the program once per case with
the case input on standard input and compares standard output with the expected
text; trailing spaces on a line and trailing blank lines are ignored. A wrong
answer, a non-zero exit or a timeout fails only that case. One status line is
printed per case and the last line is `CASES passed=<p> total=<n>`.
"""

import json
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CASES_FILE = Path(__file__).with_name("cases.json")
INPUT_DIR = Path("case_inputs")  # inside the scratch directory run.sh runs in
MAX_OUTPUT = 1 << 20  # bytes kept per stream; more output than this is a wrong answer
WORKERS = 4  # cases run side by side so a program that hangs costs few time limits


def normalize(text: str) -> list[str]:
    lines = [line.rstrip() for line in text.split("\n")]
    while lines and not lines[-1]:
        lines.pop()
    return lines


def drain(stream, kept: bytearray) -> None:
    """Reads to the end, keeping the first MAX_OUTPUT + 1 bytes."""
    while chunk := stream.read(65536):
        room = MAX_OUTPUT + 1 - len(kept)
        if room > 0:
            kept += chunk[:room]


def first_difference(expected: list[str], actual: list[str]) -> str:
    for i in range(max(len(expected), len(actual))):
        want = expected[i] if i < len(expected) else "<no line>"
        got = actual[i] if i < len(actual) else "<no line>"
        if want != got:
            return f"line {i + 1}: expected {want[:120]!r}, got {got[:120]!r}"
    return ""


def run_case(argv: list[str], case: dict, timeout_s: float) -> tuple[bool, str]:
    name = case["name"]
    input_path = INPUT_DIR / f"{name}.txt"
    input_path.write_bytes(case["input"].encode())
    out, err = bytearray(), bytearray()
    with input_path.open("rb") as stdin:
        try:
            proc = subprocess.Popen(
                argv, stdin=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE
            )
        except OSError as exc:
            return False, f"CRASH   {name} (cannot start: {exc})"
    readers = [
        threading.Thread(target=drain, args=(proc.stdout, out), daemon=True),
        threading.Thread(target=drain, args=(proc.stderr, err), daemon=True),
    ]
    for reader in readers:
        reader.start()
    try:
        code = proc.wait(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        return False, f"TIMEOUT {name} (over {timeout_s:g}s)"
    for reader in readers:
        reader.join(timeout=5)
    if code != 0:
        tail = normalize(err.decode(errors="replace"))
        return False, f"CRASH   {name} (exit {code})" + (
            f": {tail[-1][:200]}" if tail else ""
        )
    if len(out) > MAX_OUTPUT:
        return False, f"FAIL    {name}: more than {MAX_OUTPUT} bytes of output"
    difference = first_difference(
        normalize(case["expected"]), normalize(out.decode(errors="replace"))
    )
    if difference:
        return False, f"FAIL    {name}: {difference}"
    return True, f"ok      {name}"


def main() -> int:
    data = json.loads(CASES_FILE.read_text())
    cases = data["cases"]
    if sys.argv[1:] == ["count"]:
        print(len(cases))
        return 0
    if len(sys.argv) < 3 or sys.argv[1] != "run":
        print(__doc__, file=sys.stderr)
        return 2
    argv = sys.argv[2:]
    INPUT_DIR.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        results = list(
            pool.map(lambda case: run_case(argv, case, data["timeout_s"]), cases)
        )
    for _, status in results:
        print(status)
    passed = sum(ok for ok, _ in results)
    print(f"CASES passed={passed} total={len(cases)}")
    return 0 if passed == len(cases) else 1


if __name__ == "__main__":
    sys.exit(main())
