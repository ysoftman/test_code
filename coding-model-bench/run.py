#!/usr/bin/env python3
"""Benchmark harness for local coding models served by Ollama or MLX.

A reference model (Claude through the Claude Code CLI) solves the same tasks once and is
shown next to the local models as a baseline; it is not ranked.

Usage (from this directory, always through the system interpreter; the MLX backend
re-executes itself under the mlx-lm tool interpreter when mlx_lm is not importable):

    python3 run.py selftest [--tasks GLOB]
    python3 run.py bench --model KEY [--tasks GLOB] [--force]
    python3 run.py speed --model KEY
    python3 run.py regrade [--tasks GLOB] [--model KEY,...] [--dry-run]
    python3 run.py aggregate

The task layout and the grading contract are described in tasks/README.md.
aggregate writes results.json next to this file; the comparison page in
test_pages/local-coding-model-comparison shows a copy of it.
Only the standard library is used; mlx_lm is imported lazily for MLX models.
"""

from __future__ import annotations

import argparse
import contextlib
import ctypes
import datetime
import fnmatch
import gc
import hashlib
import http.client
import json
import os
import re
import shutil
import signal
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Self

BENCH_DIR = Path(__file__).resolve().parent

# Generation settings shared by every model. They are copied into results.json.
SEED = 42
NUM_CTX = 16384
# Tasks are generated with each model's own `sampling` (models.json). Every key is sent
# on every request, so nothing an Ollama package ships with leaks in.
SAMPLING_KEYS = (
    "temperature",
    "top_p",
    "top_k",
    "min_p",
    "repeat_penalty",
    "presence_penalty",
)
# The penalty window and the unused frequency penalty are the same on both backends.
REPEAT_LAST_N = 64
FREQUENCY_PENALTY = 0
# The speed test and the warm-up decode greedily: throughput does not depend on the text.
GREEDY: dict[str, float] = {
    "temperature": 0.0,
    "repeat_penalty": 1.0,
    "presence_penalty": 0.0,
}
GEN_TIMEOUT_S = float(os.environ.get("BENCH_GEN_TIMEOUT_S", "600"))
DEFAULT_MAX_TOKENS = 4096
SYSTEM_PROMPT = (
    "You are an experienced software developer. Reply with the complete contents of the "
    "requested file in a single fenced code block and nothing else."
)
PROMPT_SUFFIX = (
    "Return the complete contents of `<solution_file>` in a single fenced code block. "
    "Do not add explanations."
)

# Reference model: one Claude Code CLI call per task, retried when the call itself fails.
# A usage limit is not retried: the run stops there.
CLAUDE_BIN = os.environ.get("BENCH_CLAUDE_BIN", "claude")
CLAUDE_RETRIES = 2
CLAUDE_USAGE_LIMIT = re.compile(
    r"usage limit|rate limit|hit your limit|limit reached|out of (extra )?usage|"
    r"credit balance|quota",
    re.IGNORECASE,
)
# Speed test: generated tokens, warm-up runs and measured runs per prompt size.
SPEED_GEN_TOKENS = 256
SPEED_WARMUP = 1
SPEED_TRIALS = 3
SPEED_LONG_NOTES = 34

OLLAMA_URL = os.environ.get("BENCH_OLLAMA_URL", "http://localhost:11434")
OLLAMA_KEEP_ALIVE = "30m"
MLX_PYTHON = os.environ.get(
    "BENCH_MLX_PYTHON", str(Path.home() / ".local/share/uv/tools/mlx-lm/bin/python")
)
REEXEC_ENV = "LLMBENCH_REEXEC"

# Another heavy GPU job on this machine, named by its script file; generation waits
# until no Python process is running it.
DEFAULT_BUSY_PATTERN = "generate_image.py"
# Measured on the M1 Max: after some minutes on battery power generation became 4-6
# times slower, so runs wait for the power adapter. BENCH_ALLOW_BATTERY=1 measures
# anyway and flags the result as contended.
ALLOW_BATTERY = os.environ.get("BENCH_ALLOW_BATTERY") == "1"
# macOS thermal pressure: 0 nominal, 1 moderate, 2 heavy, 3 trapping, 4 sleeping.
# On AC power levels up to heavy cost nothing measurable and long runs reach heavy on
# their own, so runs only wait (and flag) at THERMAL_LIMIT or above.
THERMAL_KEY = "com.apple.system.thermalpressurelevel"
THERMAL_NAMES = ["nominal", "moderate", "heavy", "trapping", "sleeping"]
THERMAL_LIMIT = 3
THERMAL_WAIT_S = 900
# After waiting this long the model is warmed up again before measuring.
REWARM_AFTER_S = 60
BUSY_POLL_S = 10
MONITOR_INTERVAL_S = 2.0

LANGS = ["go", "rust", "cpp", "python", "javascript"]
KINDS = ["idiom", "common"]
DIFFICULTIES = ["easy", "medium", "hard"]
SOLUTION_EXT = {
    "go": ".go",
    "rust": ".rs",
    "cpp": ".cpp",
    "python": ".py",
    "javascript": ".mjs",
}
LANG_TAGS = {
    "go": {"go", "golang"},
    "rust": {"rust", "rs"},
    "cpp": {"cpp", "c++", "cc", "cxx", "hpp", "c"},
    "python": {"python", "py", "python3"},
    "javascript": {"javascript", "js", "mjs", "node", "nodejs", "jsx"},
}
# Files of a task directory that never reach the grading directory.
TASK_PRIVATE = {"task.json", "prompt.md", "reference"}

RESULT_RE = re.compile(r"^RESULT build=(ok|fail) passed=(\d+) total=(\d+)\s*$")
LINT_RE = re.compile(r"^LINT warnings=(\d+|NA)\s*$")
FENCE_OPEN_RE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)[^`]*$")


class HarnessError(Exception):
    """A problem the user has to fix (bad model key, missing interpreter, ...)."""


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def now_iso() -> str:
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, obj: Any) -> None:
    """Write JSON through a temporary file so an interrupted run never truncates it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    tmp.replace(path)


def rnd(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


def print_table(headers: list[str], rows: list[list[Any]]) -> None:
    cells = [headers] + [[str(c) for c in row] for row in rows]
    widths = [max(len(row[i]) for row in cells) for i in range(len(headers))]
    for n, row in enumerate(cells):
        print("  ".join(c.ljust(w) for c, w in zip(row, widths, strict=True)).rstrip())
        if n == 0:
            print("  ".join("-" * w for w in widths))
    sys.stdout.flush()


# --------------------------------------------------------------------------- paths


@dataclass(frozen=True)
class Paths:
    tasks_dir: Path
    models_file: Path
    raw_dir: Path
    results_dir: Path
    results_json: Path


def make_paths(args: argparse.Namespace) -> Paths:
    out = Path(args.out_dir).resolve() if args.out_dir else None
    return Paths(
        tasks_dir=Path(args.tasks_dir).resolve()
        if args.tasks_dir
        else BENCH_DIR / "tasks",
        models_file=Path(args.models_file).resolve()
        if args.models_file
        else BENCH_DIR / "models.json",
        raw_dir=(out or BENCH_DIR) / "raw",
        results_dir=(out or BENCH_DIR) / "results",
        results_json=(out or BENCH_DIR) / "results.json",
    )


# --------------------------------------------------------------------------- tasks


@dataclass(frozen=True)
class Task:
    uid: str
    id: str
    lang: str
    kind: str
    common_id: str | None
    title: str
    summary: str
    difficulty: str
    solution_file: str
    total_checks: int
    timeout_s: int
    dir: Path

    def prompt(self) -> str:
        return (self.dir / "prompt.md").read_text(encoding="utf-8").strip()

    def user_prompt(self) -> str:
        suffix = PROMPT_SUFFIX.replace("<solution_file>", self.solution_file)
        return f"{self.prompt()}\n\n{suffix}"

    def reference(self, name: str) -> Path:
        return self.dir / "reference" / (name + Path(self.solution_file).suffix)

    def content_hash(self) -> str:
        """Hash of everything that decides the prompt and the grading of this task."""
        digest = hashlib.sha256()
        for path in sorted(self.dir.rglob("*")):
            rel = path.relative_to(self.dir)
            if (
                rel.parts[0] == "reference"
                or "__pycache__" in rel.parts
                or not path.is_file()
            ):
                continue
            digest.update(str(rel).encode())
            digest.update(b"\0")
            digest.update(path.read_bytes())
            digest.update(b"\0")
        return digest.hexdigest()

    def meta(self) -> dict[str, Any]:
        return {
            "id": self.uid,
            "dir_id": self.id,
            "lang": self.lang,
            "kind": self.kind,
            "common_id": self.common_id,
            "title": self.title,
            "summary": self.summary,
            "difficulty": self.difficulty,
            "total_checks": self.total_checks,
        }


def task_uid(lang: str, task_id: str) -> str:
    """Key used in results. Common tasks share one id across languages, so prefix them."""
    return task_id if task_id.startswith(f"{lang}-") else f"{lang}-{task_id}"


def load_task(task_dir: Path) -> tuple[Task | None, list[str]]:
    """Load one task. Returns (task or None when unusable, convention problems)."""
    problems: list[str] = []
    lang = task_dir.parent.name
    try:
        data = read_json(task_dir / "task.json")
    except FileNotFoundError:
        return None, ["task.json is missing"]
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        return None, [f"task.json is not valid JSON: {exc}"]
    if not isinstance(data, dict):
        return None, ["task.json is not an object"]

    def field(name: str, kind: type, default: Any = None) -> Any:
        value = data.get(name, default)
        if not isinstance(value, kind) or isinstance(value, bool):
            problems.append(
                f"task.json: `{name}` must be {kind.__name__}, got {value!r}"
            )
            return None
        return value

    task_id = field("id", str)
    solution_file = field("solution_file", str)
    total_checks = field("total_checks", int)
    timeout_s = field("timeout_s", int, 120)
    title = field("title", str)
    summary = field("summary", str)
    if (
        not task_id
        or not solution_file
        or not total_checks
        or total_checks < 1
        or not timeout_s
    ):
        return None, [
            *problems,
            "task.json: id, solution_file, total_checks are required",
        ]

    kind = data.get("kind")
    common_id = data.get("common_id")
    difficulty = data.get("difficulty")
    if lang not in LANGS:
        problems.append(f"directory `{lang}` is not one of {LANGS}")
    if data.get("lang") != lang:
        problems.append(
            f"task.json: lang {data.get('lang')!r} does not match directory `{lang}`"
        )
    if task_id != task_dir.name:
        problems.append(
            f"task.json: id {task_id!r} does not match directory `{task_dir.name}`"
        )
    if kind not in KINDS:
        problems.append(f"task.json: kind must be one of {KINDS}, got {kind!r}")
    elif kind == "idiom":
        if not task_id.startswith(f"{lang}-"):
            problems.append(f"idiom task id must start with `{lang}-`")
        if common_id is not None:
            problems.append("idiom task must have common_id null")
    else:
        if not task_id.startswith("common-"):
            problems.append("common task id must start with `common-`")
        if not isinstance(common_id, str) or not common_id:
            problems.append("common task needs a common_id string")
    if difficulty not in DIFFICULTIES:
        problems.append(
            f"task.json: difficulty must be one of {DIFFICULTIES}, got {difficulty!r}"
        )
    expected = "solution" + SOLUTION_EXT.get(lang, "")
    if solution_file != expected:
        problems.append(
            f"task.json: solution_file should be `{expected}`, got {solution_file!r}"
        )
    for name in ("prompt.md", "run.sh"):
        if not (task_dir / name).is_file():
            problems.append(f"{name} is missing")

    task = Task(
        uid=task_uid(lang, task_id),
        id=task_id,
        lang=lang,
        kind=str(kind),
        common_id=common_id if isinstance(common_id, str) else None,
        title=title or task_id,
        summary=summary or "",
        difficulty=str(difficulty),
        solution_file=solution_file,
        total_checks=total_checks,
        timeout_s=timeout_s,
        dir=task_dir,
    )
    if not (task_dir / "prompt.md").is_file() or not (task_dir / "run.sh").is_file():
        return None, problems
    return task, problems


def task_sort_key(task: Task) -> tuple[int, int, str]:
    lang = LANGS.index(task.lang) if task.lang in LANGS else len(LANGS)
    kind = KINDS.index(task.kind) if task.kind in KINDS else len(KINDS)
    return (lang, kind, task.uid)


def discover_tasks(tasks_dir: Path) -> tuple[list[Task], dict[str, list[str]]]:
    """Return usable tasks and the problems found, keyed by `<lang>/<dir>`."""
    tasks: list[Task] = []
    problems: dict[str, list[str]] = {}
    if not tasks_dir.is_dir():
        return tasks, {str(tasks_dir): ["tasks directory does not exist"]}
    for lang_dir in sorted(p for p in tasks_dir.iterdir() if p.is_dir()):
        if lang_dir.name.startswith((".", "_")):
            continue
        for task_dir in sorted(p for p in lang_dir.iterdir() if p.is_dir()):
            if task_dir.name.startswith((".", "_")):
                continue
            task, issues = load_task(task_dir)
            if task is not None:
                tasks.append(task)
            if issues:
                problems[f"{lang_dir.name}/{task_dir.name}"] = issues
    seen: dict[str, Task] = {}
    for task in tasks:
        if task.uid in seen:
            problems.setdefault(f"{task.lang}/{task.dir.name}", []).append(
                f"result key `{task.uid}` collides with {seen[task.uid].dir}"
            )
        seen[task.uid] = task
    tasks = sorted(seen.values(), key=task_sort_key)
    return tasks, problems


def _matches(pattern: str | None, *names: str) -> bool:
    """True when any name matches one of the comma separated globs (no pattern: always)."""
    if not pattern:
        return True
    globs = [g.strip() for g in pattern.split(",") if g.strip()]
    return any(fnmatch.fnmatchcase(name, g) for g in globs for name in names)


def select_tasks(tasks: list[Task], pattern: str | None) -> list[Task]:
    """Filter by globs matched against the result key, the task id or `<lang>/<dir>`."""
    return [
        t for t in tasks if _matches(pattern, t.uid, t.id, f"{t.lang}/{t.dir.name}")
    ]


# --------------------------------------------------------------------------- grading


class _Capture(threading.Thread):
    """Drain a pipe while keeping only the head and the tail of what was written."""

    HEAD = 256 * 1024
    TAIL = 64 * 1024

    def __init__(self, stream: Any) -> None:
        super().__init__(daemon=True)
        self.stream = stream
        self.head = bytearray()
        self.tail = bytearray()
        self.dropped = 0
        self.start()

    def run(self) -> None:
        try:
            while chunk := self.stream.read1(65536):
                room = self.HEAD - len(self.head)
                if room > 0:
                    self.head += chunk[:room]
                    chunk = chunk[room:]
                if chunk:
                    self.tail += chunk
                    extra = len(self.tail) - self.TAIL
                    if extra > 0:
                        self.dropped += extra
                        del self.tail[:extra]
        except (OSError, ValueError):
            pass

    def text(self) -> str:
        text = self.head.decode("utf-8", "replace")
        if self.dropped:
            text += f"\n... [{self.dropped} bytes omitted] ...\n"
        return text + self.tail.decode("utf-8", "replace")


def _kill_group(pgid: int, sig: int) -> None:
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(pgid, sig)


def run_group(
    cmd: list[str], cwd: Path, env: dict[str, str], timeout_s: float
) -> dict[str, Any]:
    """Run a command in its own process group and kill the whole group afterwards."""
    start = time.perf_counter()
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    )
    out, err = _Capture(proc.stdout), _Capture(proc.stderr)
    timed_out = False
    try:
        proc.wait(timeout=timeout_s)
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill_group(proc.pid, signal.SIGTERM)
        with contextlib.suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=3)
    finally:
        # Also reaps children the command left behind after a normal exit.
        _kill_group(proc.pid, signal.SIGKILL)
        proc.wait()
    duration = time.perf_counter() - start
    out.join(5)
    err.join(5)
    return {
        "exit_code": proc.returncode,
        "timed_out": timed_out,
        "duration_s": duration,
        "stdout": out.text(),
        "stderr": err.text(),
    }


def _repo_root(start: Path) -> Path | None:
    for parent in [start, *start.parents]:
        if (parent / ".git").exists():
            return parent
    return None


def make_grading_root() -> Path:
    """Create an empty temporary directory that is guaranteed to be outside the repo."""
    repo = _repo_root(BENCH_DIR)
    for base in (tempfile.gettempdir(), "/tmp"):
        root = Path(tempfile.mkdtemp(prefix="llmbench-", dir=base)).resolve()
        if repo is None or not root.is_relative_to(repo):
            return root
        shutil.rmtree(root, ignore_errors=True)
    raise HarnessError("no temporary directory outside the repository is available")


def grade(task: Task, code: str) -> dict[str, Any]:
    """Grade one answer the way tasks/README.md prescribes."""
    root = make_grading_root()
    try:
        work = root / "work"

        def ignore(directory: str, names: list[str]) -> set[str]:
            return TASK_PRIVATE & set(names) if Path(directory) == task.dir else set()

        shutil.copytree(task.dir, work, ignore=ignore)
        (work / task.solution_file).write_text(code, encoding="utf-8")
        env = dict(os.environ, TASK_DIR=str(task.dir))
        run = run_group(["bash", "run.sh"], work, env, task.timeout_s)
    finally:
        shutil.rmtree(root, ignore_errors=True)

    lines = [line for line in run["stdout"].splitlines() if line.strip()]
    result = RESULT_RE.match(lines[-1]) if lines else None
    lint: int | None = None
    for line in lines:
        if m := LINT_RE.match(line):
            lint = None if m.group(1) == "NA" else int(m.group(1))

    notes: list[str] = []
    reported_total: int | None = None
    if result:
        build = result.group(1)
        reported_total = int(result.group(3))
        passed = int(result.group(2)) if build == "ok" else 0
        if reported_total != task.total_checks:
            notes.append(
                f"run.sh reported total={reported_total}, task.json says {task.total_checks}"
            )
        if passed > task.total_checks:
            notes.append(f"run.sh reported passed={passed} above total_checks")
            passed = task.total_checks
        clean = build == "ok" and int(result.group(2)) == reported_total
        if clean != (run["exit_code"] == 0):
            notes.append(
                f"exit code {run['exit_code']} does not agree with the RESULT line"
            )
    else:
        build, passed = "unknown", 0
        notes.append("no RESULT line at the end of stdout")
    if run["timed_out"]:
        notes.append(
            f"run.sh exceeded {task.timeout_s}s and its process group was killed"
        )

    log_text = (
        f"$ TASK_DIR={task.dir} bash run.sh\n"
        f"--- stdout ---\n{run['stdout']}\n--- stderr ---\n{run['stderr']}\n"
        f"--- exit code {run['exit_code']}, {run['duration_s']:.1f}s"
        f"{', timed out' if run['timed_out'] else ''} ---\n"
    )
    return {
        "build": build,
        "passed": passed,
        "total": task.total_checks,
        "reported_total": reported_total,
        "lint_warnings": lint,
        "exit_code": run["exit_code"],
        "timed_out": run["timed_out"],
        "duration_s": round(run["duration_s"], 2),
        "notes": notes,
        "log": log_text,
    }


# --------------------------------------------------------------------------- code extraction


def split_thinking(
    text: str,
    start: str = "<think>",
    end: str = "</think>",
    open_at_start: bool = False,
) -> tuple[str, str]:
    """Split raw model text into (answer, thinking).

    `open_at_start` is for chat templates that already opened the thinking block in
    the prompt, so the output begins inside it. An unterminated block (the token
    limit hit while thinking) leaves an empty answer.
    """
    thinking: list[str] = []
    answer: list[str] = []
    rest = text
    if open_at_start or (end in rest and start not in rest.split(end, 1)[0]):
        head, sep, rest = rest.partition(end)
        thinking.append(head)
        if not sep:
            return "", head
    while True:
        head, sep, tail = rest.partition(start)
        answer.append(head)
        if not sep:
            break
        thought, sep, rest = tail.partition(end)
        thinking.append(thought)
        if not sep:
            break
    return "".join(answer).strip(), "\n".join(t.strip() for t in thinking if t.strip())


def fenced_blocks(text: str) -> list[tuple[str, str]]:
    """Return (tag, body) for every fenced code block. A block cut off at the end counts."""
    blocks: list[tuple[str, str]] = []
    fence = ""
    tag = ""
    body: list[str] = []
    for line in text.splitlines():
        if not fence:
            if m := FENCE_OPEN_RE.match(line):
                fence = m.group(1)
                found = re.match(r"[A-Za-z0-9+#]+", m.group(2).lstrip("{."))
                tag = found.group(0).lower() if found else ""
                body = []
            continue
        stripped = line.strip()
        if (
            len(stripped) >= len(fence)
            and stripped == stripped[0] * len(stripped)
            and stripped[0] == fence[0]
        ):
            blocks.append((tag, "\n".join(body)))
            fence = ""
            continue
        body.append(line)
    if fence:
        blocks.append((tag, "\n".join(body)))
    return blocks


def extract_code(answer: str, lang: str) -> tuple[str, dict[str, Any]]:
    """Pick the code to grade from an answer that no longer contains thinking."""
    blocks = fenced_blocks(answer)
    info: dict[str, Any] = {"blocks": len(blocks), "tags": [t for t, _ in blocks]}
    if not blocks:
        info.update(no_fence=True, chosen_tag=None)
        code = answer
    else:
        tagged = [b for b in blocks if b[0] in LANG_TAGS.get(lang, set())]
        tag, code = max(tagged or blocks, key=lambda b: len(b[1].strip()))
        info.update(no_fence=False, chosen_tag=tag, lang_tag_matched=bool(tagged))
    code = code.strip("\n")
    return (code + "\n" if code else ""), info


# --------------------------------------------------------------------------- machine state


_PYTHON_EXE = re.compile(r"(?:python|pypy)[\d.]*[dtw]?", re.IGNORECASE)
_ERE_SPECIAL = re.compile(r"[.^$*+?()\[\]{}|\\]")
_CTL_KERN = 1
_KERN_PROCARGS2 = 49
_ARG_MAX = 1 << 20


def runs_script(argv: list[str], script: str) -> bool:
    """True when `argv` is a Python interpreter with the file `script` as an argument.

    The executable has to be Python and one whole argument has to be that file, so a
    shell, an editor or a search whose command line merely mentions the name does
    not match. Runners such as `python -m pdb <script>` still do.
    """
    if not argv or not _PYTHON_EXE.fullmatch(os.path.basename(argv[0])):
        return False
    return any(arg == script or arg.endswith("/" + script) for arg in argv[1:])


def process_argv(pid: int) -> list[str]:
    """Argument vector of a process, or [] when the process is gone.

    `kern.procargs2` (macOS) keeps the arguments apart, so a path with spaces stays
    one argument. It only answers for the caller's own processes; for the others the
    `ps` text is split on whitespace.
    """
    try:
        libc = ctypes.CDLL(None)
        libc.sysctl.argtypes = (
            ctypes.POINTER(ctypes.c_int),
            ctypes.c_uint,
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_size_t),
            ctypes.c_void_p,
            ctypes.c_size_t,
        )
        mib = (ctypes.c_int * 3)(_CTL_KERN, _KERN_PROCARGS2, pid)
        buf = ctypes.create_string_buffer(_ARG_MAX)
        size = ctypes.c_size_t(_ARG_MAX)
        if libc.sysctl(mib, 3, buf, ctypes.byref(size), None, 0) == 0:
            # Layout: int argc, the executable path, NUL padding, then argv[0..argc).
            data = ctypes.string_at(buf, size.value)
            argc = int.from_bytes(data[:4], sys.byteorder)
            args = data[4:].partition(b"\0")[2].lstrip(b"\0").split(b"\0")
            if 0 < argc <= len(args):
                return [a.decode("utf-8", "replace") for a in args[:argc]]
    except (OSError, AttributeError):
        pass
    out = subprocess.run(
        ["ps", "-o", "args=", "-p", str(pid)],
        capture_output=True,
        text=True,
        check=False,
    )
    return out.stdout.split()


def busy_pids(pattern: str) -> list[int]:
    """PIDs of Python processes running the script `pattern` (empty: no check).

    `pgrep -f` only shortlists candidates: it also matches every shell, editor or
    search whose command line mentions the name, so the arguments are checked.
    """
    if not pattern:
        return []
    out = subprocess.run(
        ["pgrep", "-f", _ERE_SPECIAL.sub(r"\\\g<0>", pattern)],
        capture_output=True,
        text=True,
        check=False,
    )
    own = {os.getpid(), os.getppid()}
    pids = [int(p) for p in out.stdout.split() if p.isdigit() and int(p) not in own]
    return [pid for pid in pids if runs_script(process_argv(pid), pattern)]


def wait_for_idle_gpu(pattern: str) -> float:
    """Block until no other heavy GPU job is running. Returns the seconds waited."""
    start = time.perf_counter()
    while pids := busy_pids(pattern):
        waited = time.perf_counter() - start
        log(f"waiting for `{pattern}` (pid {pids}) to finish, {waited:.0f}s so far")
        time.sleep(BUSY_POLL_S)
    return time.perf_counter() - start


def thermal_level() -> int | None:
    """macOS thermal pressure level (see THERMAL_NAMES), None where it cannot be read."""
    try:
        out = subprocess.run(
            ["notifyutil", "-g", THERMAL_KEY],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return None
    last = out.stdout.split()[-1:]
    return int(last[0]) if last and last[0].isdigit() else None


def thermal_name(level: int | None) -> str:
    if level is None:
        return "unknown"
    return THERMAL_NAMES[level] if level < len(THERMAL_NAMES) else str(level)


def wait_for_cool_machine() -> float:
    """Block while the machine is thermally trapped, THERMAL_WAIT_S at most. Returns the seconds waited."""
    start = time.perf_counter()
    while (level := thermal_level()) is not None and level >= THERMAL_LIMIT:
        waited = time.perf_counter() - start
        if waited >= THERMAL_WAIT_S:
            log(
                f"warning: thermal pressure still {thermal_name(level)} ({level}) after "
                f"{waited:.0f}s; measuring anyway, the result gets the contended flag"
            )
            break
        log(
            f"thermal pressure is {thermal_name(level)} ({level}): "
            f"cooling down, {waited:.0f}s so far"
        )
        time.sleep(BUSY_POLL_S)
    return time.perf_counter() - start


def power_source() -> str | None:
    """`AC` or `Battery` on macOS, None where it cannot be read."""
    try:
        out = subprocess.run(
            ["pmset", "-g", "batt"], capture_output=True, text=True, check=False
        )
    except OSError:
        return None
    m = re.search(r"drawing from '([^']+)'", out.stdout)
    if not m:
        return None
    return "Battery" if "Battery" in m.group(1) else "AC"


def wait_for_ac_power() -> float:
    """Block while the machine runs on battery. Returns the seconds waited."""
    start = time.perf_counter()
    while not ALLOW_BATTERY and power_source() == "Battery":
        waited = time.perf_counter() - start
        log(
            f"on battery power: waiting for the power adapter, {waited:.0f}s so far "
            "(BENCH_ALLOW_BATTERY=1 measures anyway)"
        )
        time.sleep(BUSY_POLL_S)
    return time.perf_counter() - start


def machine_state() -> dict[str, Any]:
    """Power source and thermal level at the start of a run; warns when on battery."""
    state = {"power_source": power_source(), "thermal_start": thermal_level()}
    if state["power_source"] == "Battery":
        log(
            "warning: on battery power; "
            + (
                "the results get the contended flag"
                if ALLOW_BATTERY
                else "the run waits for the power adapter"
            )
        )
    return state


def swap_used_mb() -> float | None:
    out = subprocess.run(
        ["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True, check=False
    )
    m = re.search(r"used = ([\d.]+)([MG])", out.stdout)
    if not m:
        return None
    return round(float(m.group(1)) * (1024 if m.group(2) == "G" else 1), 1)


class Monitor:
    """Watch competing GPU jobs, power, thermal pressure and backend memory while a model generates."""

    def __init__(self, pattern: str, backend: Any) -> None:
        self.pattern = pattern
        self.backend = backend
        self.gpu_job = False
        self.on_battery = False
        self.thermal_start = thermal_level()
        self.thermal_max = self.thermal_start
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True)

    def _check(self) -> None:
        if busy_pids(self.pattern):
            self.gpu_job = True
        if power_source() == "Battery":
            self.on_battery = True
        if (level := thermal_level()) is not None:
            self.thermal_max = max(self.thermal_max or 0, level)
        self.backend.sample_memory()

    @property
    def contended(self) -> bool:
        """True when the speed cannot be trusted: a GPU job ran, battery power or thermal trapping."""
        return (
            self.gpu_job or self.on_battery or (self.thermal_max or 0) >= THERMAL_LIMIT
        )

    def state(self) -> dict[str, Any]:
        return {
            "contended": self.contended,
            "gpu_job_seen": self.gpu_job,
            "on_battery_seen": self.on_battery,
            "thermal_start": self.thermal_start,
            "thermal_max": self.thermal_max,
        }

    def _loop(self) -> None:
        while not self._stop.wait(MONITOR_INTERVAL_S):
            self._check()

    def __enter__(self) -> Self:
        self._check()
        self._thread.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self._stop.set()
        self._thread.join()
        self._check()


def machine_note(record: dict[str, Any]) -> str:
    """Log fragment: power source, thermal level at the start and its highest, seconds waited."""
    waited = sum(v for k, v in record.items() if k.endswith("wait_s"))
    return (
        f"{record['power_source']} thermal {record['thermal_start']}>{record['thermal_max']}"
        + (f" waited {waited:.0f}s" if waited >= 1 else "")
    )


# --------------------------------------------------------------------------- backends


def model_sampling(model: dict[str, Any]) -> dict[str, float]:
    """The model's `sampling` from models.json. Every key is required: there is no default."""
    key = model.get("key")
    sampling = model.get("sampling")
    if not isinstance(sampling, dict):
        raise HarnessError(
            f"model {key}: `sampling` is missing; it must define {', '.join(SAMPLING_KEYS)}"
        )
    bad = [
        k
        for k in SAMPLING_KEYS
        if isinstance(sampling.get(k), bool)
        or not isinstance(sampling.get(k), (int, float))
    ]
    if bad:
        raise HarnessError(
            f"model {key}: `sampling` needs a number for {', '.join(bad)}"
        )
    if unknown := sorted(set(sampling) - set(SAMPLING_KEYS)):
        raise HarnessError(f"model {key}: unknown `sampling` keys {unknown}")
    out = {k: float(sampling[k]) for k in SAMPLING_KEYS}
    out["top_k"] = int(sampling["top_k"])
    return out


def ollama_options(
    sampling: dict[str, float] | None, max_tokens: int
) -> dict[str, Any]:
    """Request options: the model's sampling in full, or greedy decoding when None."""
    return {
        **(sampling or GREEDY),
        "frequency_penalty": FREQUENCY_PENALTY,
        "repeat_last_n": REPEAT_LAST_N,
        "seed": SEED,
        "num_ctx": NUM_CTX,
        "num_predict": max_tokens,
    }


def _empty_generation() -> dict[str, Any]:
    return {
        "raw": "",
        "answer": "",
        "thinking": "",
        "prompt_tokens": None,
        "gen_tokens": None,
        "think_tokens": 0,
        "request": None,
        "ttft_s": None,
        "prompt_tps": None,
        "gen_tps": None,
        "wall_s": None,
        "finish": "error",
        "error": None,
        "stats": {},
    }


class _RusageInfoV4(ctypes.Structure):
    """`struct rusage_info_v4` of <sys/resource.h>: a 16 byte uuid, then 35 counters."""

    _fields_ = (("uuid", ctypes.c_uint8 * 16), ("counters", ctypes.c_uint64 * 35))


# Positions of the counters used below inside rusage_info_v4.
_RI_RESIDENT_SIZE = 6
_RI_PHYS_FOOTPRINT = 7
_RI_LIFETIME_MAX_PHYS_FOOTPRINT = 28
_RUSAGE_INFO_V4 = 4


def process_memory(pid: int) -> tuple[float, float] | None:
    """(resident size, peak physical footprint) of a process in GB, or None.

    Reads the kernel's per-process ledger through libproc (macOS). Neither number
    is complete on its own: the resident size misses memory the GPU driver owns,
    the physical footprint misses clean file pages such as mmap-ed model weights.
    """
    try:
        libproc = ctypes.CDLL("/usr/lib/libproc.dylib")
        info = _RusageInfoV4()
        if libproc.proc_pid_rusage(pid, _RUSAGE_INFO_V4, ctypes.byref(info)) != 0:
            return None
    except (OSError, AttributeError):
        return None
    counters = info.counters
    footprint = max(
        counters[_RI_PHYS_FOOTPRINT], counters[_RI_LIFETIME_MAX_PHYS_FOOTPRINT]
    )
    return counters[_RI_RESIDENT_SIZE] / 1e9, footprint / 1e9


def ollama_loaded_models() -> list[dict[str, Any]]:
    """Models Ollama currently holds in memory (empty when the server is not reachable)."""
    try:
        with urllib.request.urlopen(OLLAMA_URL + "/api/ps", timeout=5) as resp:
            return json.loads(resp.read()).get("models", [])
    except (OSError, ValueError):
        return []


class OllamaBackend:
    """Talks to a running `ollama serve` over its HTTP API."""

    name = "ollama"

    def __init__(self, model: dict[str, Any]) -> None:
        self.model = model["model"]
        self.blob: str | None = None
        self.runner_pid: int | None = None
        self.max_rss_gb: float | None = None
        self.max_footprint_gb: float | None = None
        self.ps_size_gb: float | None = None

    def _call(
        self, path: str, body: dict[str, Any] | None = None, timeout: float = 30
    ) -> Any:
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(
            OLLAMA_URL + path, data=data, headers={"Content-Type": "application/json"}
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:500]
            raise HarnessError(
                f"ollama {path} failed: HTTP {exc.code} {detail}"
            ) from exc
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            raise HarnessError(f"ollama {path} failed: {exc}") from exc

    def versions(self) -> dict[str, str | None]:
        return {"ollama": self._call("/api/version").get("version")}

    def _ps_entry(self) -> dict[str, Any] | None:
        for entry in ollama_loaded_models():
            if self.model in (entry.get("name"), entry.get("model")):
                return entry
        return None

    def other_loaded(self) -> list[str]:
        return [
            str(e.get("name"))
            for e in ollama_loaded_models()
            if self.model not in (e.get("name"), e.get("model"))
        ]

    def load(self) -> dict[str, Any]:
        """Load the model with the context size used for generation."""
        show = self._call("/api/show", {"model": self.model})
        found = re.search(r"^FROM\s+(/\S+)", show.get("modelfile", ""), re.MULTILINE)
        self.blob = found.group(1) if found else None
        start = time.perf_counter()
        self._call(
            "/api/generate",
            {
                "model": self.model,
                "keep_alive": OLLAMA_KEEP_ALIVE,
                "stream": False,
                "options": {"num_ctx": NUM_CTX},
            },
            timeout=900,
        )
        load_s = time.perf_counter() - start
        self.runner_pid = None
        self.sample_memory()
        entry = self._ps_entry() or {}
        if entry.get("context_length") not in (None, NUM_CTX):
            log(
                f"warning: {self.model} runs with context {entry['context_length']}, "
                f"not the requested {NUM_CTX}"
            )
        return {
            "load_s": load_s,
            "runner": entry.get("runner"),
            "runtime": {
                "ollama_context_length": entry.get("context_length"),
                "ollama_format": (show.get("details") or {}).get("format"),
                "ollama_capabilities": show.get("capabilities"),
                "ollama_parameters": " | ".join(
                    " ".join(line.split())
                    for line in show.get("parameters", "").splitlines()
                ),
            },
        }

    def unload(self) -> None:
        """Ask Ollama to drop the model and wait until it is gone from /api/ps."""
        try:
            if self._ps_entry() is None:
                return
            self._call(
                "/api/generate", {"model": self.model, "keep_alive": 0, "stream": False}
            )
            deadline = time.perf_counter() + 60
            while self._ps_entry() is not None and time.perf_counter() < deadline:
                time.sleep(0.5)
        except HarnessError as exc:
            log(f"warning: could not unload {self.model}: {exc}")
        self.runner_pid = None

    def _find_runner(self) -> int | None:
        """PID of the process `ollama serve` started to run this model."""
        out = subprocess.run(
            ["ps", "-axo", "pid=,ppid=,command="],
            capture_output=True,
            text=True,
            check=False,
        )
        rows = [line.split(None, 2) for line in out.stdout.splitlines()]
        rows = [r for r in rows if len(r) == 3 and r[0].isdigit() and r[1].isdigit()]
        servers = {
            pid
            for pid, _, command in rows
            if command.split()[:2][-1] == "serve"
            and Path(command.split()[0]).name == "ollama"
        }
        runners = [(int(pid), cmd) for pid, ppid, cmd in rows if ppid in servers]
        for marker in (self.blob, self.model):
            for pid, command in runners:
                if marker and marker in command:
                    return pid
        return runners[0][0] if len(runners) == 1 else None

    def sample_memory(self) -> None:
        """Track the runner process; /api/ps is kept only for reference."""
        if entry := self._ps_entry():
            self.ps_size_gb = max(self.ps_size_gb or 0.0, entry.get("size", 0) / 1e9)
        self.runner_pid = self.runner_pid or self._find_runner()
        if self.runner_pid is None:
            return
        sample = process_memory(self.runner_pid)
        if sample is None:
            self.runner_pid = None
            return
        self.max_rss_gb = max(self.max_rss_gb or 0.0, sample[0])
        self.max_footprint_gb = max(self.max_footprint_gb or 0.0, sample[1])

    def memory(self) -> dict[str, Any]:
        """Peak memory: the larger of resident size and physical footprint.

        A llama.cpp runner maps the weights from the file, so they show up in the
        resident size only. A runner that keeps weights in GPU buffers shows them
        in the physical footprint only. The larger number is the closer estimate.
        """
        rss, footprint = self.max_rss_gb or 0.0, self.max_footprint_gb or 0.0
        detail = {
            "runner_rss_gb": rnd(self.max_rss_gb, 2),
            "runner_phys_footprint_gb": rnd(self.max_footprint_gb, 2),
            "ollama_ps_size_gb": rnd(self.ps_size_gb, 2),
        }
        if rss or footprint:
            source = "phys_footprint" if footprint > rss else "runner_rss"
            return {
                "peak_mem_gb": round(max(rss, footprint), 2),
                "peak_mem_source": source,
                **detail,
            }
        return {
            "peak_mem_gb": rnd(self.ps_size_gb, 2),
            "peak_mem_source": "api_ps",
            **detail,
        }

    def generate(
        self,
        system: str | None,
        user: str,
        max_tokens: int,
        think: bool | None,
        timeout_s: float,
        sampling: dict[str, float] | None = None,
    ) -> dict[str, Any]:
        """Stream one chat completion; `sampling` None decodes greedily."""
        gen = _empty_generation()
        messages = [{"role": "system", "content": system}] if system else []
        messages.append({"role": "user", "content": user})
        body: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": True,
            "keep_alive": OLLAMA_KEEP_ALIVE,
            "options": ollama_options(sampling, max_tokens),
        }
        if think is not None:
            body["think"] = think
        # What was actually sent, for the record.
        gen["request"] = {"options": body["options"], "think": think}

        url = urllib.parse.urlsplit(OLLAMA_URL)
        conn = http.client.HTTPConnection(url.hostname or "localhost", url.port or 80)
        content: list[str] = []
        thinking: list[str] = []
        final: dict[str, Any] | None = None
        start = time.perf_counter()
        deadline = start + timeout_s
        try:
            conn.connect()
            sock = conn.sock
            sock.settimeout(timeout_s)
            conn.request(
                "POST",
                "/api/chat",
                json.dumps(body),
                {"Content-Type": "application/json"},
            )
            resp = conn.getresponse()
            if resp.status != 200:
                detail = resp.read().decode("utf-8", "replace")[:500]
                raise HarnessError(f"HTTP {resp.status} {detail}")
            while final is None:
                remaining = deadline - time.perf_counter()
                if remaining <= 0:
                    raise TimeoutError
                sock.settimeout(remaining)
                line = resp.readline()
                if not line:
                    raise HarnessError("stream ended without a final message")
                if not line.strip():
                    continue
                chunk = json.loads(line)
                if chunk.get("error"):
                    raise HarnessError(str(chunk["error"]))
                message = chunk.get("message") or {}
                if message.get("thinking") or message.get("content"):
                    if gen["ttft_s"] is None:
                        gen["ttft_s"] = time.perf_counter() - start
                    if message.get("thinking"):
                        thinking.append(message["thinking"])
                    if message.get("content"):
                        content.append(message["content"])
                if chunk.get("done"):
                    final = chunk
            gen["finish"] = "length" if final.get("done_reason") == "length" else "stop"
        except TimeoutError:
            gen["finish"] = "timeout"
            gen["error"] = f"generation exceeded {timeout_s:.0f}s"
        except (HarnessError, OSError, ValueError, http.client.HTTPException) as exc:
            gen["finish"] = "error"
            gen["error"] = f"{type(exc).__name__}: {exc}"
        finally:
            # Closing the connection also cancels a generation that is still running.
            conn.close()
        gen["wall_s"] = time.perf_counter() - start
        raw = "".join(content)
        # Models without a server-side parser can still inline their thinking.
        answer, inline = split_thinking(raw)
        gen.update(raw=raw, answer=answer, thinking="".join(thinking) or inline)

        if final is not None:
            stats = {
                k: v
                for k, v in final.items()
                if k not in ("message", "model", "created_at")
            }
            evals = final.get("eval_count")
            eval_ns = final.get("eval_duration")
            prompts = final.get("prompt_eval_count")
            cached = final.get("prompt_eval_cached_count") or 0
            prompt_ns = final.get("prompt_eval_duration")
            gen["stats"] = stats
            gen["prompt_tokens"] = prompts
            gen["gen_tokens"] = evals
            if evals and eval_ns:
                gen["gen_tps"] = evals / (eval_ns / 1e9)
            if prompts and prompt_ns and prompts > cached:
                gen["prompt_tps"] = (prompts - cached) / (prompt_ns / 1e9)
            if thinking and evals:
                # Ollama reports one total. Split it by the share of streamed chunks:
                # a chunk is one token on the llama.cpp runner and a few on the MLX one.
                share = len(thinking) / (len(thinking) + len(content))
                gen["think_tokens"] = round(evals * share)
                gen["stats"]["think_tokens_source"] = (
                    "eval_count x thinking chunk share"
                )
        else:
            # No final statistics (timeout or error): fall back to counting chunks.
            chunks = len(content) + len(thinking)
            gen["gen_tokens"] = chunks or None
            gen["think_tokens"] = len(thinking)
            gen["stats"] = {"estimated_from_chunks": True}
            if (
                chunks > 1
                and gen["ttft_s"] is not None
                and gen["wall_s"] > gen["ttft_s"]
            ):
                gen["gen_tps"] = chunks / (gen["wall_s"] - gen["ttft_s"])
        return gen


class MlxBackend:
    """Runs mlx_lm inside this process, reading models from the local HF cache only."""

    name = "mlx"

    def __init__(self, model: dict[str, Any]) -> None:
        self.repo = model["model"]
        self.model: Any = None
        self.tokenizer: Any = None

    def versions(self) -> dict[str, str | None]:
        return mlx_versions()

    def other_loaded(self) -> list[str]:
        return [str(e.get("name")) for e in ollama_loaded_models()]

    def load(self) -> dict[str, Any]:
        from mlx_lm import load

        start = time.perf_counter()
        try:
            self.model, self.tokenizer = load(self.repo)[:2]
        except Exception as exc:
            raise HarnessError(
                f"cannot load {self.repo} from the local Hugging Face cache: {exc}"
            ) from exc
        return {
            "load_s": time.perf_counter() - start,
            "runner": "mlx_lm",
            "runtime": {},
        }

    def unload(self) -> None:
        if self.model is None:
            return
        import mlx.core as mx

        self.model = None
        self.tokenizer = None
        gc.collect()
        mx.clear_cache()

    def sample_memory(self) -> None:
        """Nothing to sample: MLX keeps its own peak counter."""

    def memory(self) -> dict[str, Any]:
        import mlx.core as mx

        return {
            "peak_mem_gb": round(mx.get_peak_memory() / 1e9, 2),
            "peak_mem_source": "mlx_peak",
        }

    def generate(
        self,
        system: str | None,
        user: str,
        max_tokens: int,
        think: bool | None,
        timeout_s: float,
        sampling: dict[str, float] | None = None,
    ) -> dict[str, Any]:
        """Generate one chat completion; `sampling` None decodes greedily."""
        import mlx.core as mx
        from mlx_lm import stream_generate
        from mlx_lm.sample_utils import make_logits_processors, make_sampler

        gen = _empty_generation()
        chosen = sampling or GREEDY
        tok = self.tokenizer
        messages = [{"role": "system", "content": system}] if system else []
        messages.append({"role": "user", "content": user})
        # Leaving enable_thinking out keeps the template's own default.
        template_args = {} if think is None else {"enable_thinking": bool(think)}
        pieces: list[str] = []
        tokens: list[int] = []
        last: Any = None
        start = time.perf_counter()
        prompt_ids: list[int] = []
        try:
            prompt = tok.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True, **template_args
            )
            prompt_ids = tok.encode(prompt, add_special_tokens=False)
            sampler_args: dict[str, Any] = {
                "temp": chosen["temperature"],
                "top_p": chosen.get("top_p", 0.0),
                "min_p": chosen.get("min_p", 0.0),
                "top_k": int(chosen.get("top_k", 0)),
            }
            # A penalty at its neutral value is left out instead of applied as a no-op.
            penalty_args: dict[str, Any] = {
                "repetition_penalty": None
                if chosen["repeat_penalty"] == 1.0
                else chosen["repeat_penalty"],
                "repetition_context_size": REPEAT_LAST_N,
                "presence_penalty": chosen["presence_penalty"] or None,
                "presence_context_size": REPEAT_LAST_N,
            }
            # What was actually used, for the record.
            gen["request"] = {
                "sampler": sampler_args,
                "logits_processors": penalty_args,
                "seed": SEED,
                "enable_thinking": think,
            }
            sampler = make_sampler(**sampler_args)
            processors = make_logits_processors(**penalty_args)
            mx.random.seed(SEED)
            start = time.perf_counter()
            finish = None
            for resp in stream_generate(
                self.model,
                tok,
                prompt_ids,
                max_tokens=max_tokens,
                sampler=sampler,
                logits_processors=processors,
            ):
                now = time.perf_counter()
                if gen["ttft_s"] is None:
                    gen["ttft_s"] = now - start
                pieces.append(resp.text)
                tokens.append(resp.token)
                last = resp
                finish = resp.finish_reason
                if finish is None and now - start > timeout_s:
                    finish = "timeout"
                    gen["error"] = f"generation exceeded {timeout_s:.0f}s"
                    break
            gen["finish"] = finish or "error"
        except Exception as exc:  # noqa: BLE001 - any failure inside MLX is a generation error
            gen["finish"] = "error"
            gen["error"] = f"{type(exc).__name__}: {exc}"
        gen["wall_s"] = time.perf_counter() - start
        raw = "".join(pieces)
        gen["raw"] = raw
        gen["prompt_tokens"] = len(prompt_ids) or None

        if getattr(tok, "has_thinking", False):
            gen["think_tokens"], opened = mlx_think_tokens(tok, prompt_ids, tokens)
            gen["answer"], gen["thinking"] = split_thinking(
                raw, tok.think_start, tok.think_end, opened
            )
        else:
            gen["answer"], gen["thinking"] = split_thinking(raw)

        if last is not None:
            gen["gen_tokens"] = last.generation_tokens
            gen["gen_tps"] = last.generation_tps
            gen["prompt_tps"] = last.prompt_tps
            gen["stats"] = {
                "prompt_tokens": last.prompt_tokens,
                "prompt_tps": last.prompt_tps,
                "generation_tokens": last.generation_tokens,
                "generation_tps": last.generation_tps,
                "peak_memory_gb": last.peak_memory,
                "finish_reason": last.finish_reason,
            }
        return gen


def mlx_think_tokens(
    tok: Any, prompt_ids: list[int], tokens: list[int]
) -> tuple[int, bool]:
    """Count generated tokens up to the end of thinking.

    Returns (think tokens, whether the prompt already opened the thinking block).
    A block that never closes (token limit hit while thinking) counts in full.
    """
    opened = tok.rfind_think_start(prompt_ids) > tok.rfind_think_end(prompt_ids)
    begin = tok.find_think_start(tokens)
    end = tok.find_think_end(tokens)
    if end >= 0 and (opened or 0 <= begin < end):
        return end + len(tok.think_end_tokens), opened
    if end < 0 and (opened or begin >= 0):
        return len(tokens), opened
    return 0, opened


def mlx_versions() -> dict[str, str | None]:
    """Versions of mlx-lm and mlx, asking the MLX interpreter when needed."""
    code = "import importlib.metadata as m; print(m.version('mlx-lm')); print(m.version('mlx'))"
    for python in (sys.executable, MLX_PYTHON):
        try:
            out = subprocess.run(
                [python, "-c", code],
                capture_output=True,
                text=True,
                check=False,
                timeout=60,
            )
        except (OSError, subprocess.TimeoutExpired):
            continue
        lines = out.stdout.split()
        if out.returncode == 0 and len(lines) == 2:
            return {"mlx_lm": lines[0], "mlx": lines[1]}
    return {"mlx_lm": None, "mlx": None}


def ensure_mlx_runtime() -> None:
    """Make mlx_lm importable, re-executing under the mlx-lm tool interpreter if needed."""
    # Read models from the local cache only; must be set before huggingface_hub loads.
    os.environ["HF_HUB_OFFLINE"] = "1"
    try:
        import mlx_lm  # noqa: F401
    except ImportError:
        pass
    else:
        return
    if os.environ.get(REEXEC_ENV) == "1":
        raise HarnessError(f"mlx_lm cannot be imported even under {sys.executable}")
    if not Path(MLX_PYTHON).is_file():
        raise HarnessError(
            f"mlx_lm is not importable and {MLX_PYTHON} does not exist; "
            "install it with `uv tool install mlx-lm` or set BENCH_MLX_PYTHON"
        )
    log(f"re-executing under {MLX_PYTHON} for the MLX backend")
    sys.stdout.flush()
    env = dict(os.environ, **{REEXEC_ENV: "1"})
    os.execve(
        MLX_PYTHON, [MLX_PYTHON, str(Path(__file__).resolve()), *sys.argv[1:]], env
    )


class ClaudeCliBackend:
    """Reference model behind the Claude Code CLI: one headless call per task.

    Nothing is loaded and no local resource is measured. Claude Code adds its own
    preamble to every request (its agent identity line, the organization's managed
    instructions, an environment block, the account's e-mail note), so the input is
    the benchmark's system prompt and task plus roughly 750 tokens.
    """

    name = "claude_cli"
    # What a call records from the CLI's result object; the answer text is kept apart.
    STATS = (
        "subtype",
        "is_error",
        "api_error_status",
        "stop_reason",
        "terminal_reason",
        "num_turns",
        "duration_ms",
        "duration_api_ms",
        "time_to_request_ms",
        "ttft_ms",
        "ttft_stream_ms",
        "total_cost_usd",
        "usage",
    )

    def __init__(self, model: dict[str, Any]) -> None:
        self.model = model["model"]
        self.effort = model.get("effort")

    def versions(self) -> dict[str, str | None]:
        return {
            "claude_code": _first_match(
                r"(\d+\.\d+\.\d+)", _command_output([CLAUDE_BIN, "--version"])
            )
        }

    def command(self, system: str) -> list[str]:
        """No tools, no user or project settings, no MCP servers, no stored session."""
        effort = ["--effort", self.effort] if self.effort else []
        return [
            CLAUDE_BIN,
            "--print",
            "--model",
            self.model,
            *effort,
            "--tools",
            "",
            "--setting-sources",
            "",
            "--strict-mcp-config",
            "--no-session-persistence",
            "--system-prompt",
            system,
            "--output-format",
            "json",
        ]

    def generate(
        self, system: str, user: str, timeout_s: float, cwd: Path
    ) -> dict[str, Any]:
        """One call from the empty directory `cwd`; the prompt goes to stdin.

        Only whitelisted fields of the CLI's result (STATS) are kept: the session id,
        message uuid and credential expiry never reach the stored files.
        """
        gen = _empty_generation()
        cmd = self.command(system)
        gen["request"] = {
            "argv": ["<system prompt>" if arg == system else arg for arg in cmd],
            "cwd": "empty directory outside the repository",
            "stdin": "user prompt",
        }
        # A parent Claude Code session exports its own settings (effort, session socket);
        # the call must not inherit them. Authentication comes from the stored login.
        env = {
            k: v
            for k, v in os.environ.items()
            if not k.startswith(("CLAUDE", "ANTHROPIC"))
        }
        start = time.perf_counter()
        try:
            proc = subprocess.run(
                cmd,
                input=user,
                capture_output=True,
                text=True,
                cwd=cwd,
                env=env,
                timeout=timeout_s,
                check=False,
            )
            out = json.loads(proc.stdout)
            if not isinstance(out, dict):
                raise TypeError("the result is not a JSON object")
        except subprocess.TimeoutExpired:
            gen["finish"] = "timeout"
            gen["error"] = f"generation exceeded {timeout_s:.0f}s"
            gen["wall_s"] = time.perf_counter() - start
            return gen
        except (OSError, ValueError, TypeError) as exc:
            gen["error"] = f"{type(exc).__name__}: {exc}"
            gen["wall_s"] = time.perf_counter() - start
            return gen

        gen["stats"] = {k: out.get(k) for k in self.STATS}
        text = out.get("result")
        if proc.returncode != 0 or out.get("is_error") or not isinstance(text, str):
            detail = text if isinstance(text, str) else proc.stderr
            gen["error"] = f"exit {proc.returncode}: {detail.strip()[:500]}"
            gen["wall_s"] = time.perf_counter() - start
            gen["usage_limit"] = out.get("api_error_status") == 429 or bool(
                CLAUDE_USAGE_LIMIT.search(detail)
            )
            return gen

        usage = out.get("usage") or {}
        api_ms, turn_ms = out.get("duration_api_ms"), out.get("duration_ms")
        first_ms, stream_ms = out.get("ttft_ms"), out.get("ttft_stream_ms")
        gen.update(raw=text, answer=text)
        gen["prompt_tokens"] = sum(
            usage.get(k) or 0
            for k in (
                "input_tokens",
                "cache_creation_input_tokens",
                "cache_read_input_tokens",
            )
        )
        # output_tokens counts the thinking too; the thinking text is never returned.
        gen["gen_tokens"] = usage.get("output_tokens")
        gen["think_tokens"] = (usage.get("output_tokens_details") or {}).get(
            "thinking_tokens"
        )
        # wall_s is the API time; ttft_s runs from the start of the turn to the first
        # answer text, so it includes the thinking.
        gen["wall_s"] = api_ms / 1000 if api_ms else time.perf_counter() - start
        gen["ttft_s"] = first_ms / 1000 if first_ms else None
        if gen["gen_tokens"] and turn_ms and stream_ms and turn_ms > stream_ms:
            gen["gen_tps"] = gen["gen_tokens"] / ((turn_ms - stream_ms) / 1000)
            gen["stats"]["gen_tps_source"] = (
                "output_tokens / (duration_ms - ttft_stream_ms)"
            )
        stop = out.get("stop_reason")
        gen["finish"] = {"end_turn": "stop", "max_tokens": "length"}.get(
            stop, stop or "stop"
        )
        return gen


def load_models(paths: Paths) -> list[dict[str, Any]]:
    models = read_json(paths.models_file)
    if not isinstance(models, list):
        raise HarnessError(f"{paths.models_file} must be a JSON array")
    return models


def find_model(paths: Paths, key: str) -> dict[str, Any]:
    models = load_models(paths)
    for model in models:
        if model.get("key") == key:
            if model.get("backend") not in ("ollama", "mlx", "claude_cli"):
                raise HarnessError(
                    f"model {key}: unknown backend {model.get('backend')!r}"
                )
            if is_reference(model) != (model["backend"] == "claude_cli"):
                raise HarnessError(
                    f"model {key}: `reference: true` goes with backend claude_cli only"
                )
            if not is_reference(model):
                model_sampling(model)
            return model
    raise HarnessError(
        f"unknown model key {key!r}; known: {[m.get('key') for m in models]}"
    )


def is_reference(model: dict[str, Any]) -> bool:
    """A hosted model measured for comparison: no sampling, no speed test, no machine gate."""
    return model.get("reference") is True


def make_backend(model: dict[str, Any]) -> OllamaBackend | MlxBackend:
    if model["backend"] == "mlx":
        ensure_mlx_runtime()
        return MlxBackend(model)
    return OllamaBackend(model)


def warm_up(backend: Any) -> None:
    """Tiny greedy generation: the next request pays no start-up cost (or reload on Ollama)."""
    gen = backend.generate(None, "Say OK.", 8, None, GEN_TIMEOUT_S)
    if gen["finish"] == "error":
        raise HarnessError(f"warm-up generation failed: {gen['error']}")


def load_warm(backend: Any) -> dict[str, Any]:
    """Load the model and warm it up so the first task pays no start-up cost."""
    info = backend.load()
    warm_up(backend)
    return info


def gate(backend: Any, pattern: str, loaded: bool) -> dict[str, float]:
    """Wait for a quiet machine: no competing GPU job, AC power, no thermal trapping.

    The model gives its memory to a competing GPU job; it stays loaded through the other waits.
    """
    waits = {"gpu_wait_s": 0.0, "power_wait_s": 0.0, "thermal_wait_s": 0.0}
    while True:
        if busy_pids(pattern):
            if loaded:
                log("another GPU job is running: unloading the model until it finishes")
                backend.unload()
            waits["gpu_wait_s"] += wait_for_idle_gpu(pattern)
            if loaded:
                load_warm(backend)
        on_battery = wait_for_ac_power()
        too_hot = wait_for_cool_machine()
        waits["power_wait_s"] += on_battery
        waits["thermal_wait_s"] += too_hot
        if loaded and on_battery + too_hot > REWARM_AFTER_S:
            warm_up(backend)
        if not busy_pids(pattern):
            return {k: round(v, 1) for k, v in waits.items()}


# --------------------------------------------------------------------------- result files


def model_results_path(paths: Paths, key: str) -> Path:
    return paths.results_dir / f"{key}.json"


def load_model_results(paths: Paths, model: dict[str, Any]) -> dict[str, Any]:
    path = model_results_path(paths, model["key"])
    if path.is_file():
        data = read_json(path)
        data.setdefault("tasks", {})
        data.setdefault("speed", None)
        return data
    return {"key": model["key"], "model": model, "env": {}, "speed": None, "tasks": {}}


def save_model_results(
    paths: Paths, model: dict[str, Any], data: dict[str, Any]
) -> None:
    data["key"] = model["key"]
    data["model"] = model
    data["updated_at"] = now_iso()
    write_json(model_results_path(paths, model["key"]), data)


def config_hash(task: Task, model: dict[str, Any]) -> str:
    """Changes whenever a stored result no longer describes the current task or settings.

    Only what shapes the generation counts; labels, licences and sources do not.
    """
    if is_reference(model):
        reference = [
            task.content_hash(),
            SYSTEM_PROMPT,
            PROMPT_SUFFIX,
            model["backend"],
            model["model"],
            model.get("effort"),
        ]
        return hashlib.sha256(json.dumps(reference).encode()).hexdigest()[:16]
    parts = [
        task.content_hash(),
        SYSTEM_PROMPT,
        PROMPT_SUFFIX,
        SEED,
        NUM_CTX if model["backend"] == "ollama" else None,
        REPEAT_LAST_N,
        FREQUENCY_PENALTY,
        GEN_TIMEOUT_S,
        model["backend"],
        model["model"],
        model.get("think"),
        model.get("max_tokens", DEFAULT_MAX_TOKENS),
        model_sampling(model),
    ]
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()[:16]


# --------------------------------------------------------------------------- selftest


def selftest_task(task: Task) -> dict[str, Any]:
    problems: list[str] = []
    warnings: list[str] = []
    outcomes: dict[str, dict[str, Any] | None] = {}
    for name in ("solution", "broken"):
        path = task.reference(name)
        if not path.is_file():
            problems.append(f"reference/{path.name} is missing")
            outcomes[name] = None
            continue
        res = grade(task, path.read_text(encoding="utf-8"))
        outcomes[name] = res
        for note in res["notes"]:
            if (
                "task.json says" in note
                or "does not agree" in note
                or "above total" in note
            ):
                problems.append(f"{name}: {note}")
        if res["timed_out"]:
            problems.append(f"{name}: run.sh timed out after {task.timeout_s}s")
        if name == "solution":
            if res["build"] != "ok" or res["passed"] != task.total_checks:
                problems.append(
                    f"solution: expected build=ok {task.total_checks}/{task.total_checks}, "
                    f"got build={res['build']} {res['passed']}/{res['total']}"
                )
            if res["duration_s"] > 30:
                warnings.append(
                    f"solution run took {res['duration_s']:.0f}s (target: under 30s)"
                )
        elif res["build"] != "ok" or res["passed"] >= task.total_checks:
            problems.append(
                f"broken: expected build=ok and passed<{task.total_checks}, "
                f"got build={res['build']} {res['passed']}/{res['total']}"
            )
    words = len(task.prompt().split())
    if not 150 <= words <= 400:
        warnings.append(f"prompt.md has {words} words (guideline: 150-400)")
    log(f"  {task.uid}: {'FAIL' if problems else 'ok'}")
    return {
        "task": task,
        "outcomes": outcomes,
        "problems": problems,
        "warnings": warnings,
    }


def cmd_selftest(args: argparse.Namespace) -> int:
    paths = make_paths(args)
    all_tasks, layout_problems = discover_tasks(paths.tasks_dir)
    tasks = select_tasks(all_tasks, args.tasks)
    # Directories that could not be loaded as a task at all (and match --tasks).
    loadable = {f"{t.lang}/{t.dir.name}" for t in all_tasks}
    unusable = {
        key: issues
        for key, issues in layout_problems.items()
        if key not in loadable
        and _matches(
            args.tasks, key, key.partition("/")[2], task_uid(*key.split("/", 1))
        )
    }
    if not tasks and not unusable:
        print(f"no tasks match {args.tasks!r} under {paths.tasks_dir}")
        return 1
    log(f"selftest: {len(tasks)} task(s) from {paths.tasks_dir}")
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        reports = list(pool.map(selftest_task, tasks))

    def cell(res: dict[str, Any] | None) -> str:
        if res is None:
            return "missing"
        flag = " TIMEOUT" if res["timed_out"] else ""
        return f"{res['build']} {res['passed']}/{res['total']} {res['duration_s']:.1f}s{flag}"

    rows: list[list[Any]] = []
    failed = 0
    for report in reports:
        task = report["task"]
        key = f"{task.lang}/{task.dir.name}"
        issues = report["problems"] + layout_problems.pop(key, [])
        report["problems"] = issues
        failed += bool(issues)
        sol = report["outcomes"]["solution"]
        lint = (
            "-" if sol is None or sol["lint_warnings"] is None else sol["lint_warnings"]
        )
        rows.append(
            [
                task.uid,
                task.lang,
                task.kind,
                cell(sol),
                cell(report["outcomes"]["broken"]),
                lint,
                "FAIL" if issues else "PASS",
            ]
        )
    if rows:
        print_table(
            ["task", "lang", "kind", "solution", "broken", "lint", "status"], rows
        )

    for report in reports:
        for warning in report["warnings"]:
            print(f"warn  {report['task'].uid}: {warning}")
    for report in reports:
        task = report["task"]
        if not report["problems"]:
            continue
        print(f"\nFAIL  {task.uid} ({task.dir})")
        for problem in report["problems"]:
            print(f"  - {problem}")
        for name, res in report["outcomes"].items():
            if res is None or not any(p.startswith(name) for p in report["problems"]):
                continue
            tail = (
                res["log"].splitlines()
                if args.verbose
                else res["log"].splitlines()[-25:]
            )
            print(f"  --- {name} log ---")
            print("\n".join(f"  | {line}" for line in tail))
    for key, issues in sorted(unusable.items()):
        failed += 1
        print(f"\nFAIL  {key}")
        for issue in issues:
            print(f"  - {issue}")

    passed = sum(not r["problems"] for r in reports)
    print(f"\nselftest: {passed} passed, {failed} failed")
    return 1 if failed else 0


def cmd_grade(args: argparse.Namespace) -> int:
    """Grade an arbitrary answer file for one task (debugging aid)."""
    paths = make_paths(args)
    tasks = select_tasks(discover_tasks(paths.tasks_dir)[0], args.task)
    if len(tasks) != 1:
        raise HarnessError(
            f"--task must select exactly one task, got {[t.uid for t in tasks]}"
        )
    res = grade(tasks[0], Path(args.file).read_text(encoding="utf-8"))
    log_text = res.pop("log")
    if args.verbose:
        print(log_text)
    print(json.dumps({"task": tasks[0].uid, **res}, ensure_ascii=False))
    return 0


# --------------------------------------------------------------------------- bench


def task_flags(
    gen: dict[str, Any], info: dict[str, Any], graded: dict[str, Any] | None
) -> list[str]:
    flags = []
    if graded and graded["timed_out"]:
        flags.append("timeout")
    if gen["finish"] == "timeout":
        flags.append("gen_timeout")
    if info.get("no_fence") and gen["finish"] != "error":
        flags.append("no_fence")
    if gen["finish"] == "length":
        flags.append("truncated")
    if gen.get("contended"):
        flags.append("contended")
    if gen["finish"] == "error":
        flags.append("error")
    return flags


def prompt_record(user: str) -> str:
    """The text run_task keeps as prompt.txt next to every stored answer."""
    return f"### system\n{SYSTEM_PROMPT}\n\n### user\n{user}\n"


def run_task(
    task: Task, model: dict[str, Any], backend: Any, paths: Paths, pattern: str
) -> dict[str, Any]:
    """Generate, extract, grade and store the raw material for one task."""
    started = now_iso()
    waits = gate(backend, pattern, loaded=True)
    swap = swap_used_mb()
    power = power_source()
    user = task.user_prompt()
    max_tokens = int(model.get("max_tokens", DEFAULT_MAX_TOKENS))
    sampling = model_sampling(model)
    with Monitor(pattern, backend) as monitor:
        gen = backend.generate(
            SYSTEM_PROMPT,
            user,
            max_tokens,
            model.get("think"),
            GEN_TIMEOUT_S,
            sampling,
        )
    state = monitor.state()
    gen["contended"] = state["contended"]

    code, info = extract_code(gen["answer"], task.lang)
    graded = None if gen["finish"] == "error" else grade(task, code)
    flags = task_flags(gen, info, graded)
    result = {
        "build": graded["build"] if graded else "unknown",
        "passed": graded["passed"] if graded else 0,
        "total": task.total_checks,
        "lint_warnings": graded["lint_warnings"] if graded else None,
        "prompt_tokens": gen["prompt_tokens"],
        "gen_tokens": gen["gen_tokens"],
        "think_tokens": gen["think_tokens"],
        "ttft_s": rnd(gen["ttft_s"], 3),
        "gen_tps": rnd(gen["gen_tps"], 2),
        "wall_s": rnd(gen["wall_s"], 2),
        "finish": gen["finish"],
        "flags": flags,
        "config_hash": config_hash(task, model),
        "measured_at": started,
        # Machine state, kept next to the result for the log line and for aggregate.
        "power_source": power,
        "thermal_start": state["thermal_start"],
        "thermal_max": state["thermal_max"],
        "wait_s": round(sum(waits.values()), 1),
    }

    out = paths.raw_dir / model["key"] / task.uid
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    (out / "prompt.txt").write_text(
        f"### system\n{SYSTEM_PROMPT}\n\n### user\n{user}\n", encoding="utf-8"
    )
    (out / "response.txt").write_text(gen["raw"], encoding="utf-8")
    if gen["thinking"]:
        (out / "thinking.txt").write_text(gen["thinking"], encoding="utf-8")
    (out / task.solution_file).write_text(code, encoding="utf-8")
    if graded:
        (out / "grade.log").write_text(graded["log"], encoding="utf-8")
    tokens = (gen["prompt_tokens"] or 0) + (gen["gen_tokens"] or 0)
    meta = {
        "task": task.uid,
        "task_dir": str(task.dir),
        "model": model,
        "started_at": started,
        "sampling": sampling,
        **waits,
        "swap_used_mb_before": swap,
        "power_source": power,
        "gpu_job_seen": state["gpu_job_seen"],
        "on_battery_seen": state["on_battery_seen"],
        "thermal_start": state["thermal_start"],
        "thermal_max": state["thermal_max"],
        "generation": {
            k: gen[k]
            for k in (
                "prompt_tokens",
                "gen_tokens",
                "think_tokens",
                "ttft_s",
                "prompt_tps",
                "gen_tps",
                "wall_s",
                "finish",
                "error",
                "contended",
                "request",
                "stats",
            )
        },
        "context_overflow": model["backend"] == "ollama" and tokens >= NUM_CTX,
        "memory": backend.memory(),
        "extraction": info,
        "grading": {k: v for k, v in graded.items() if k != "log"} if graded else None,
        "result": result,
    }
    write_json(out / "meta.json", meta)
    if meta["context_overflow"]:
        log(f"warning: {task.uid} used {tokens} tokens, at or above num_ctx {NUM_CTX}")
    return result


def run_reference_task(
    task: Task, model: dict[str, Any], backend: ClaudeCliBackend, paths: Paths
) -> dict[str, Any]:
    """Call the reference model for one task, then extract, grade and store like run_task.

    A call that fails as a call (CLI error, network) is repeated up to CLAUDE_RETRIES times.
    A usage limit stops the run instead: nothing is stored for the task.
    The call runs in BENCH_CLAUDE_CWD/<task> when that is set, else in a temporary directory.
    """
    started = now_iso()
    user = task.user_prompt()
    base = os.environ.get("BENCH_CLAUDE_CWD")
    if base:
        cwd = Path(base) / task.uid
        cwd.mkdir(parents=True, exist_ok=True)
        if any(cwd.iterdir()):
            raise HarnessError(f"{cwd} must be empty")
    else:
        cwd = make_grading_root()
    failed_calls: list[str] = []
    try:
        while True:
            gen = backend.generate(SYSTEM_PROMPT, user, GEN_TIMEOUT_S, cwd)
            if gen.get("usage_limit"):
                raise HarnessError(
                    f"{task.uid}: usage limit reached, stopping ({gen['error']})"
                )
            if gen["finish"] != "error" or len(failed_calls) == CLAUDE_RETRIES:
                break
            failed_calls.append(str(gen["error"]))
            log(f"{task.uid}: call failed ({gen['error']}); trying again")
    finally:
        if not base:
            shutil.rmtree(cwd, ignore_errors=True)

    code, info = extract_code(gen["answer"], task.lang)
    graded = None if gen["finish"] == "error" else grade(task, code)
    result = {
        "build": graded["build"] if graded else "unknown",
        "passed": graded["passed"] if graded else 0,
        "total": task.total_checks,
        "lint_warnings": graded["lint_warnings"] if graded else None,
        "prompt_tokens": gen["prompt_tokens"],
        "gen_tokens": gen["gen_tokens"],
        "think_tokens": gen["think_tokens"],
        "ttft_s": rnd(gen["ttft_s"], 3),
        "gen_tps": rnd(gen["gen_tps"], 2),
        "wall_s": rnd(gen["wall_s"], 2),
        "finish": gen["finish"],
        "flags": task_flags(gen, info, graded),
        "config_hash": config_hash(task, model),
        "measured_at": started,
        "failed_calls": len(failed_calls),
        # What the CLI reported for the successful call (failed calls are not counted).
        "cost_usd": gen["stats"].get("total_cost_usd"),
    }

    out = paths.raw_dir / model["key"] / task.uid
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    (out / "prompt.txt").write_text(prompt_record(user), encoding="utf-8")
    (out / "response.txt").write_text(gen["raw"], encoding="utf-8")
    (out / task.solution_file).write_text(code, encoding="utf-8")
    if graded:
        (out / "grade.log").write_text(graded["log"], encoding="utf-8")
    meta = {
        "task": task.uid,
        "task_dir": str(task.dir),
        "model": model,
        "started_at": started,
        "failed_calls": failed_calls,
        "generation": {
            k: gen[k]
            for k in (
                "prompt_tokens",
                "gen_tokens",
                "think_tokens",
                "ttft_s",
                "gen_tps",
                "wall_s",
                "finish",
                "error",
                "request",
                "stats",
            )
        },
        "extraction": info,
        "grading": {k: v for k, v in graded.items() if k != "log"} if graded else None,
        "result": result,
    }
    write_json(out / "meta.json", meta)
    return result


def bench_reference(
    todo: list[Task],
    model: dict[str, Any],
    backend: ClaudeCliBackend,
    paths: Paths,
    data: dict[str, Any],
) -> int:
    """Measure the reference model on `todo`, one call at a time; returns the failed tasks."""
    # No runner, sampling or speed: the model runs on Anthropic's servers.
    data["env"] = {**data.get("env", {}), **backend.versions()}
    data["runtime"] = {"effort": model.get("effort")}
    data["sampling"] = None
    errors = 0
    for n, task in enumerate(todo, 1):
        result = run_reference_task(task, model, backend, paths)
        data["tasks"][task.uid] = result
        save_model_results(paths, model, data)
        errors += "error" in result["flags"]
        tps = "-" if result["gen_tps"] is None else f"{result['gen_tps']:.1f}"
        log(
            f"[{n}/{len(todo)}] {task.uid}: build={result['build']} "
            f"{result['passed']}/{result['total']} lint={result['lint_warnings']} | "
            f"{result['gen_tokens']} tok (think {result['think_tokens']}) {tps} tok/s "
            f"{result['wall_s']}s ttft {result['ttft_s']}s finish={result['finish']} "
            f"flags={result['flags'] or '-'} failed calls {result['failed_calls']}"
        )
    done = list(data["tasks"].values())
    solved = sum(r["build"] == "ok" and r["passed"] == r["total"] for r in done)
    log(f"bench {model['key']}: {solved}/{len(done)} tasks fully passed")
    return errors


def needs_run(
    task: Task, model: dict[str, Any], stored: dict[str, Any] | None
) -> str | None:
    """Reason to (re)run a task, or None when the stored result is still good."""
    if stored is None:
        return "new"
    if "error" in stored.get("flags", []):
        return "previous attempt failed"
    if stored.get("config_hash") != config_hash(task, model):
        return "task or settings changed"
    return None


def cmd_bench(args: argparse.Namespace) -> int:
    paths = make_paths(args)
    model = find_model(paths, args.model)
    backend = None if is_reference(model) else make_backend(model)
    all_tasks, problems = discover_tasks(paths.tasks_dir)
    for key, issues in problems.items():
        log(f"warning: task {key}: {'; '.join(issues)}")
    tasks = select_tasks(all_tasks, args.tasks)
    if not tasks:
        raise HarnessError(f"no tasks match {args.tasks!r} under {paths.tasks_dir}")

    data = load_model_results(paths, model)
    todo: list[Task] = []
    for task in tasks:
        reason = (
            "forced"
            if args.force
            else needs_run(task, model, data["tasks"].get(task.uid))
        )
        if reason:
            todo.append(task)
            if reason not in ("new", "forced"):
                log(f"{task.uid}: rerunning ({reason})")
    log(
        f"bench {model['key']}: {len(todo)} to run, {len(tasks) - len(todo)} already done"
    )
    if not todo:
        return 0
    if backend is None:
        reference = ClaudeCliBackend(model)
        return 1 if bench_reference(todo, model, reference, paths, data) else 0

    state = machine_state()
    gate(backend, args.busy_pattern, loaded=False)
    if others := backend.other_loaded():
        log(
            f"warning: Ollama also holds {others} in memory; unload them for clean numbers"
        )
    errors = 0
    try:
        info = load_warm(backend)
        log(f"loaded {model['model']} in {info['load_s']:.1f}s")
        data["env"] = {**data.get("env", {}), **backend.versions(), **state}
        data["runner"] = info["runner"]
        data["runtime"] = info["runtime"]
        data["sampling"] = model_sampling(model)
        for n, task in enumerate(todo, 1):
            result = run_task(task, model, backend, paths, args.busy_pattern)
            data["tasks"][task.uid] = result
            save_model_results(paths, model, data)
            errors += "error" in result["flags"]
            tps = "-" if result["gen_tps"] is None else f"{result['gen_tps']:.1f}"
            log(
                f"[{n}/{len(todo)}] {task.uid}: build={result['build']} "
                f"{result['passed']}/{result['total']} lint={result['lint_warnings']} | "
                f"{result['gen_tokens']} tok (think {result['think_tokens']}) {tps} tok/s "
                f"{result['wall_s']}s finish={result['finish']} flags={result['flags'] or '-'} | "
                f"{machine_note(result)}"
            )
    finally:
        backend.unload()

    done = [data["tasks"][t.uid] for t in tasks if t.uid in data["tasks"]]
    solved = sum(r["build"] == "ok" and r["passed"] == r["total"] for r in done)
    log(f"bench {model['key']}: {solved}/{len(done)} tasks fully passed")
    contended = [
        t.uid
        for t in tasks
        if "contended" in data["tasks"].get(t.uid, {}).get("flags", [])
    ]
    if contended:
        log(f"contended tasks, rerun with: --force --tasks '{','.join(contended)}'")
    return 1 if errors else 0


# --------------------------------------------------------------------------- regrade

# What grading decides in a stored result. The rest was measured while generating.
REGRADED_FIELDS = ("build", "passed", "total", "lint_warnings", "flags", "config_hash")


def regrade_refusal(
    task: Task, model: dict[str, Any], stored: dict[str, Any], paths: Paths
) -> str | None:
    """Why the stored answer of a task cannot be graded again, or None when it can.

    The answer has to come from the current prompt and model settings; only then
    does a new grading describe what a fresh run would store. Harness-wide
    constants (seed, context size) are not rechecked.
    """
    out = paths.raw_dir / model["key"] / task.uid
    prompt_path = out / "prompt.txt"
    if "error" in stored.get("flags", []):
        return "the stored attempt failed before grading"
    if not ((out / task.solution_file).is_file() and prompt_path.is_file()):
        return f"no stored answer in {out}"
    if prompt_path.read_text(encoding="utf-8") != prompt_record(task.user_prompt()):
        return "the prompt changed since the answer was generated"
    try:
        stored_model = read_json(out / "meta.json")["model"]
        same_settings = config_hash(task, stored_model) == config_hash(task, model)
    except (OSError, ValueError, KeyError, TypeError, HarnessError):
        same_settings = False
    if not same_settings:
        return "the model settings changed since the answer was generated"
    return None


def regrade_task(
    task: Task, model: dict[str, Any], stored: dict[str, Any], paths: Paths
) -> dict[str, Any]:
    """Grade the stored answer of one task again and return the new result.

    Only what grading decides is replaced (REGRADED_FIELDS; of the flags only
    `timeout`). Every value measured during generation stays as stored. Call it
    only when regrade_refusal() returned None.
    """
    out = paths.raw_dir / model["key"] / task.uid
    meta_path = out / "meta.json"
    meta = read_json(meta_path)
    graded = grade(task, (out / task.solution_file).read_text(encoding="utf-8"))
    flags = [flag for flag in stored.get("flags", []) if flag != "timeout"]
    if graded["timed_out"]:
        flags.insert(0, "timeout")
    result = {
        **stored,
        "build": graded["build"],
        "passed": graded["passed"],
        "total": task.total_checks,
        "lint_warnings": graded["lint_warnings"],
        "flags": flags,
        "config_hash": config_hash(task, model),
        "regraded_at": now_iso(),
    }
    log_path = out / "grade.log"
    if log_path.is_file():
        log_path.replace(out / "grade.prev.log")
    log_path.write_text(graded["log"], encoding="utf-8")
    meta["grading"] = {k: v for k, v in graded.items() if k != "log"}
    meta["result"] = result
    meta.setdefault("regrades", []).append(
        {
            "at": result["regraded_at"],
            "previous": {k: stored.get(k) for k in REGRADED_FIELDS},
        }
    )
    write_json(meta_path, meta)
    return result


def cmd_regrade(args: argparse.Namespace) -> int:
    """Grade stored answers again where the task changed after the run.

    For a change to a task's tests: the answers are kept and only their scores are
    refreshed. Do not run it while `bench` is writing the same results file.
    """
    paths = make_paths(args)
    all_tasks, problems = discover_tasks(paths.tasks_dir)
    for key, issues in problems.items():
        log(f"warning: task {key}: {'; '.join(issues)}")
    tasks = select_tasks(all_tasks, args.tasks)
    if not tasks:
        raise HarnessError(f"no tasks match {args.tasks!r} under {paths.tasks_dir}")
    if args.model:
        keys = [key.strip() for key in args.model.split(",") if key.strip()]
        models = [find_model(paths, key) for key in keys]
    else:
        models = load_models(paths)

    score = "build={build} {passed}/{total} lint={lint_warnings}"
    regraded = changed = refused = 0
    for model in models:
        if not model_results_path(paths, model["key"]).is_file():
            continue
        data = load_model_results(paths, model)
        for task in tasks:
            stored = data["tasks"].get(task.uid)
            if stored is None:
                continue
            if not args.force and stored.get("config_hash") == config_hash(task, model):
                continue
            name = f"{model['key']}/{task.uid}"
            before = score.format(**stored)
            if why := regrade_refusal(task, model, stored, paths):
                refused += 1
                log(f"{name}: cannot be graded again, {why}; run bench for it")
                continue
            regraded += 1
            if args.dry_run:
                log(f"{name}: would be graded again, now {before}")
                continue
            result = regrade_task(task, model, stored, paths)
            data["tasks"][task.uid] = result
            save_model_results(paths, model, data)
            after = score.format(**result)
            changed += before != after
            log(f"{name}: {before} -> {'same' if before == after else after}")
    if args.dry_run:
        log(f"regrade (dry run): {regraded} to grade again, {refused} left for bench")
    else:
        log(
            f"regrade: {regraded} graded again, {changed} with a different score, "
            f"{refused} left for bench"
        )
    return 1 if refused else 0


# --------------------------------------------------------------------------- speed

_SPEED_NOTES = [
    (
        "A hash table stores key and value pairs in an array of buckets and uses a hash function "
        "to turn each key into a bucket index. When two keys land in the same bucket the table "
        "must resolve the collision, either by chaining entries in a small list or by probing for "
        "another free slot in the array."
    ),
    (
        "The load factor is the number of stored entries divided by the number of buckets. As it "
        "grows, lookups slow down because chains or probe sequences get longer, so most "
        "implementations allocate a larger array and rehash every entry once the load factor "
        "crosses a fixed threshold."
    ),
    (
        "Open addressing keeps every entry inside the bucket array itself, which is friendly to "
        "the processor cache because a probe usually touches memory next to the previous one. "
        "Deleting entries is harder, and implementations often leave a tombstone marker so that "
        "later probes do not stop too early."
    ),
    (
        "Separate chaining tolerates high load factors and makes deletion simple, at the cost of "
        "an extra pointer per entry and worse locality. Some libraries replace long chains with "
        "balanced trees so that a flood of colliding keys degrades lookups to logarithmic rather "
        "than linear time."
    ),
    (
        "A good hash function spreads keys evenly and is cheap to compute. Tables that accept "
        "untrusted input usually mix a random seed into the hash so that an attacker cannot "
        "precompute a set of keys that all collide and turn every operation into a slow scan."
    ),
    (
        "Resizing is expensive because every entry moves, so some designs spread the work out by "
        "migrating a few buckets on each insert. Others keep two tables alive during the "
        "transition and consult both, which keeps the worst case pause short for latency "
        "sensitive services."
    ),
    (
        "Iteration order in a hash table is normally unspecified and can change after a resize. "
        "Languages that promise insertion order keep a second compact array of entries and store "
        "only small indices in the sparse bucket array, which also reduces memory use for small "
        "tables."
    ),
    (
        "Concurrent hash tables partition the buckets into independently locked stripes or use "
        "lock free techniques based on compare and swap. Readers often proceed without locks at "
        "all, relying on atomic pointer updates and deferred reclamation to stay safe while "
        "writers modify a bucket."
    ),
]
_SPEED_TASK = (
    "Write a long, detailed technical essay about how hash tables work: hashing, collisions, "
    "load factors and resizing. Write at least 800 words."
)
# A different first word per run keeps the server from reusing the previous prompt's cache.
_SPEED_RUN_WORDS = [
    "Alpha",
    "Bravo",
    "Charlie",
    "Delta",
    "Echo",
    "Foxtrot",
    "Golf",
    "Hotel",
    "India",
    "Juliett",
    "Kilo",
    "Lima",
    "Mike",
    "November",
    "Oscar",
    "Papa",
]


def speed_prompt(kind: str, run: int) -> str:
    """Deterministic prompt of about 60 (short) or about 2000 (long) tokens."""
    word = _SPEED_RUN_WORDS[run % len(_SPEED_RUN_WORDS)]
    if kind == "short":
        return f"{word} run. {_SPEED_TASK}"
    notes = "\n\n".join(
        f"Note {i + 1}. {_SPEED_NOTES[i % len(_SPEED_NOTES)]}"
        for i in range(SPEED_LONG_NOTES)
    )
    return f"{word} run. Read the notes below, then follow the instruction after them.\n\n{notes}\n\n{_SPEED_TASK}"


def _median(values: list[Any], digits: int) -> float | None:
    numbers = [v for v in values if isinstance(v, (int, float))]
    return round(statistics.median(numbers), digits) if numbers else None


def cmd_speed(args: argparse.Namespace) -> int:
    paths = make_paths(args)
    model = find_model(paths, args.model)
    if is_reference(model):
        raise HarnessError("the speed test measures local models only")
    backend = make_backend(model)
    pattern = args.busy_pattern
    state = machine_state()
    gate(backend, pattern, loaded=False)
    if others := backend.other_loaded():
        log(
            f"warning: Ollama also holds {others} in memory; unload them for clean numbers"
        )

    speed: dict[str, Any] = {}
    trials: list[dict[str, Any]] = []
    flags: set[str] = set()
    try:
        backend.unload()  # make the load below a fresh one
        info = backend.load()
        log(f"speed {model['key']}: loaded in {info['load_s']:.1f}s")
        speed["load_s"] = round(info["load_s"], 2)
        for kind in ("short", "long"):
            measured: list[dict[str, Any]] = []
            for run in range(SPEED_WARMUP + SPEED_TRIALS):
                waits = gate(backend, pattern, loaded=True)
                swap = swap_used_mb()
                power = power_source()
                with Monitor(pattern, backend) as monitor:
                    # Greedy on purpose: throughput does not depend on the text.
                    gen = backend.generate(
                        None,
                        speed_prompt(kind, run),
                        SPEED_GEN_TOKENS,
                        model.get("think"),
                        GEN_TIMEOUT_S,
                    )
                warmup = run < SPEED_WARMUP
                trial = {
                    "kind": kind,
                    "run": run,
                    "warmup": warmup,
                    **monitor.state(),
                    **waits,
                    "power_source": power,
                    "swap_used_mb_before": swap,
                    **{
                        k: gen[k]
                        for k in (
                            "prompt_tokens",
                            "gen_tokens",
                            "think_tokens",
                            "ttft_s",
                            "prompt_tps",
                            "gen_tps",
                            "wall_s",
                            "finish",
                            "error",
                            "request",
                            "stats",
                        )
                    },
                }
                trials.append(trial)
                if gen["finish"] in ("error", "timeout"):
                    raise HarnessError(f"speed run failed: {gen['error']}")
                if not warmup:
                    measured.append(trial)
                    flags.update(["contended"] if monitor.contended else [])
                log(
                    f"  {kind} {'warm-up' if warmup else f'trial {len(measured)}'}: "
                    f"prompt {gen['prompt_tokens']} tok {gen['prompt_tps'] or 0:.0f} tok/s, "
                    f"ttft {gen['ttft_s'] or 0:.2f}s, gen {gen['gen_tokens']} tok "
                    f"{gen['gen_tps'] or 0:.1f} tok/s | {machine_note(trial)}"
                )
            speed[kind] = {
                "prompt_tokens": _median([t["prompt_tokens"] for t in measured], 0),
                "gen_tokens": _median([t["gen_tokens"] for t in measured], 0),
                "ttft_s": _median([t["ttft_s"] for t in measured], 3),
                "prompt_tps": _median([t["prompt_tps"] for t in measured], 1),
                "gen_tps": _median([t["gen_tps"] for t in measured], 1),
                "trials": len(measured),
            }
            for name in ("prompt_tokens", "gen_tokens"):
                value = speed[kind][name]
                speed[kind][name] = None if value is None else int(value)
        memory = backend.memory()
        versions = backend.versions()
    finally:
        backend.unload()

    speed = {
        "load_s": speed["load_s"],
        "peak_mem_gb": memory["peak_mem_gb"],
        "peak_mem_source": memory["peak_mem_source"],
        "sampling": "greedy",
        "short": speed["short"],
        "long": speed["long"],
        "flags": sorted(flags),
        **state,
        "measured_at": now_iso(),
    }
    # Backend specific detail (both runner figures, the /api/ps size) for the record.
    speed.update({k: v for k, v in memory.items() if k not in speed})
    data = load_model_results(paths, model)
    data["speed"] = speed
    data["runner"] = info["runner"]
    data["runtime"] = info["runtime"]
    data["env"] = {**data.get("env", {}), **versions}
    save_model_results(paths, model, data)
    write_json(paths.raw_dir / model["key"] / "_speed" / "trials.json", trials)
    if flags:
        log(
            "warning: a GPU job, battery power or thermal trapping disturbed the "
            "measured trials; consider rerunning"
        )
    print(json.dumps(speed, ensure_ascii=False, indent=2))
    return 0


# --------------------------------------------------------------------------- aggregate


def _command_output(cmd: list[str]) -> str:
    try:
        out = subprocess.run(
            cmd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            check=False,
            timeout=60,
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return (out.stdout or out.stderr).strip()


def _first_match(pattern: str, text: str) -> str | None:
    m = re.search(pattern, text)
    return m.group(1) if m else None


def collect_env(recorded: dict[str, Any]) -> dict[str, Any]:
    """Describe the machine and tool versions; `recorded` holds versions seen while measuring."""
    mem = _command_output(["sysctl", "-n", "hw.memsize"])
    ram = int(mem) / 2**30 if mem.isdigit() else None
    try:
        with urllib.request.urlopen(OLLAMA_URL + "/api/version", timeout=5) as resp:
            ollama = json.loads(resp.read()).get("version")
    except (OSError, ValueError):
        ollama = _first_match(
            r"(\d+\.\d+\.\d+)", _command_output(["ollama", "--version"])
        )
    mlx = mlx_versions()
    clang = _first_match(
        r"(Apple clang) version (\S+)", _command_output(["clang++", "--version"])
    )
    clang_version = _first_match(
        r"clang version (\S+)", _command_output(["clang++", "--version"])
    )
    return {
        "machine": _command_output(["sysctl", "-n", "machdep.cpu.brand_string"])
        or None,
        "ram_gb": None
        if ram is None
        else (int(ram) if ram == int(ram) else round(ram, 1)),
        "os": f"macOS {_command_output(['sw_vers', '-productVersion'])}".strip(),
        "ollama": ollama or recorded.get("ollama"),
        "mlx_lm": mlx["mlx_lm"] or recorded.get("mlx_lm"),
        "mlx": mlx["mlx"] or recorded.get("mlx"),
        # The CLI that served the reference model, when one was measured.
        "claude_code": recorded.get("claude_code"),
        "toolchains": {
            "go": _first_match(r"go(\d[\w.]*)", _command_output(["go", "version"])),
            "rust": _first_match(
                r"rustc (\S+)", _command_output(["rustc", "--version"])
            ),
            "cpp": f"{clang} {clang_version}"
            if clang and clang_version
            else clang_version,
            "python": _first_match(
                r"Python (\S+)", _command_output(["python3", "--version"])
            ),
            "node": _first_match(r"v(\S+)", _command_output(["node", "--version"])),
        },
    }


def _count(
    tasks: list[Task], results: dict[str, Any], *, build: bool
) -> dict[str, Any]:
    rows = [results[t.uid] for t in tasks]
    out = {
        "tasks_total": len(rows),
        "tasks_passed": sum(
            r["build"] == "ok" and r["passed"] == r["total"] for r in rows
        ),
        "checks_total": sum(r["total"] for r in rows),
        "checks_passed": sum(r["passed"] for r in rows),
    }
    if build:
        out["build_ok"] = sum(r["build"] == "ok" for r in rows)
    return out


def summarize(tasks: list[Task], results: dict[str, Any]) -> dict[str, Any]:
    """Summary over the tasks that have a result (strict: a task passes when every check does)."""
    done = [t for t in tasks if t.uid in results]
    rows = [results[t.uid] for t in done]
    lint = [r["lint_warnings"] for r in rows if isinstance(r.get("lint_warnings"), int)]
    walls = [r["wall_s"] for r in rows if isinstance(r.get("wall_s"), (int, float))]
    summary = _count(done, results, build=True)
    summary.update(
        lint_warnings=sum(lint) if lint else None,
        median_gen_tps=_median([r.get("gen_tps") for r in rows], 1),
        median_wall_s=_median(walls, 1),
        total_wall_s=round(sum(walls), 1) if walls else None,
        by_lang={
            lang: _count([t for t in done if t.lang == lang], results, build=True)
            for lang in LANGS
            if any(t.lang == lang for t in done)
        },
        by_kind={
            kind: _count([t for t in done if t.kind == kind], results, build=False)
            for kind in KINDS
            if any(t.kind == kind for t in done)
        },
    )
    return summary


TASK_RESULT_FIELDS = [
    "build",
    "passed",
    "total",
    "lint_warnings",
    "prompt_tokens",
    "gen_tokens",
    "think_tokens",
    "ttft_s",
    "gen_tps",
    "wall_s",
    "finish",
    "flags",
]
SPEED_FIELDS = [
    "load_s",
    "peak_mem_gb",
    "peak_mem_source",
    "sampling",
    "short",
    "long",
    "flags",
]


def cmd_aggregate(args: argparse.Namespace) -> int:
    paths = make_paths(args)
    tasks, problems = discover_tasks(paths.tasks_dir)
    for key, issues in problems.items():
        log(f"warning: task {key}: {'; '.join(issues)}")
    uids = {t.uid for t in tasks}

    models_out: list[dict[str, Any]] = []
    recorded_env: dict[str, Any] = {}
    power: set[str] = set()
    for model in load_models(paths):
        path = model_results_path(paths, model["key"])
        if not path.is_file():
            log(f"warning: no results for {model['key']}; left out")
            continue
        data = read_json(path)
        recorded_env.update({k: v for k, v in data.get("env", {}).items() if v})
        stored = data.get("tasks", {})
        results: dict[str, Any] = {}
        for task in tasks:
            if task.uid not in stored:
                continue
            results[task.uid] = {k: stored[task.uid].get(k) for k in TASK_RESULT_FIELDS}
            if stored[task.uid].get("config_hash") != config_hash(task, model):
                log(
                    f"warning: {model['key']}/{task.uid} was measured with an older task or settings"
                )
        if missing := sorted(uids - set(results)):
            shown = ", ".join(missing[:5]) + (", ..." if len(missing) > 5 else "")
            log(
                f"warning: {model['key']} has no result for {len(missing)} task(s): {shown}"
            )
        if dropped := sorted(set(stored) - uids):
            log(
                f"warning: {model['key']} has results for unknown tasks, ignored: {dropped}"
            )
        speed = data.get("speed")
        if speed and speed.get("flags"):
            log(f"warning: {model['key']} speed test is flagged {speed['flags']}")
        measured = [stored[uid] for uid in results] + ([speed] if speed else [])
        sources = {m["power_source"] for m in measured if m.get("power_source")}
        if "Battery" in sources:
            log(f"warning: {model['key']} has measurements taken on battery power")
        power |= sources
        # Everything models.json says about the model, then what was measured.
        entry: dict[str, Any] = dict(model)
        entry["runner"] = data.get("runner")
        entry["speed"] = {k: speed.get(k) for k in SPEED_FIELDS} if speed else None
        entry["tasks"] = results
        entry["summary"] = summarize(tasks, results)
        models_out.append(entry)

    out = {
        "generated_at": now_iso(),
        "env": {
            **collect_env(recorded_env),
            # Power source during the measurements: AC, Battery or mixed.
            "power_source": "mixed" if len(power) > 1 else next(iter(power), None),
        },
        # Global settings only: each model's sampling is in models[].sampling.
        "settings": {
            "seed": SEED,
            "num_ctx": NUM_CTX,
            "repeat_last_n": REPEAT_LAST_N,
            "frequency_penalty": FREQUENCY_PENALTY,
            "gen_timeout_s": GEN_TIMEOUT_S,
            "default_max_tokens": DEFAULT_MAX_TOKENS,
            "speed_sampling": "greedy",
            "system_prompt": SYSTEM_PROMPT,
            "prompt_suffix": PROMPT_SUFFIX,
        },
        "tasks": [t.meta() for t in tasks],
        "models": models_out,
    }
    write_json(paths.results_json, out)
    log(f"wrote {paths.results_json}: {len(tasks)} task(s), {len(models_out)} model(s)")
    rows = [
        [
            m["key"],
            f"{m['summary']['tasks_passed']}/{m['summary']['tasks_total']}",
            f"{m['summary']['checks_passed']}/{m['summary']['checks_total']}",
            m["summary"]["build_ok"],
            m["summary"]["median_gen_tps"],
            (m["speed"] or {}).get("peak_mem_gb"),
        ]
        for m in models_out
    ]
    if rows:
        print_table(
            ["model", "tasks", "checks", "build_ok", "median tok/s", "peak GB"], rows
        )
    return 0


# --------------------------------------------------------------------------- CLI


def build_parser() -> argparse.ArgumentParser:
    hidden = argparse.SUPPRESS
    common = argparse.ArgumentParser(add_help=False)
    # Development overrides: point the harness at other tasks, models or output directories.
    common.add_argument("--tasks-dir", help=hidden)
    common.add_argument("--models-file", help=hidden)
    common.add_argument("--out-dir", help=hidden)
    common.add_argument("--busy-pattern", default=DEFAULT_BUSY_PATTERN, help=hidden)

    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser(
        "selftest", parents=[common], help="grade every reference answer"
    )
    p.add_argument("--tasks", help="comma separated globs over task ids, e.g. 'go-*'")
    p.add_argument(
        "--jobs", type=int, default=1, help="tasks graded in parallel (default 1)"
    )
    p.add_argument(
        "-v", "--verbose", action="store_true", help="print full logs of failures"
    )
    p.set_defaults(func=cmd_selftest)

    p = sub.add_parser(
        "bench", parents=[common], help="solve and grade tasks with one model"
    )
    p.add_argument("--model", required=True, help="model key from models.json")
    p.add_argument("--tasks", help="comma separated globs over task ids")
    p.add_argument(
        "--force", action="store_true", help="rerun tasks that already have a result"
    )
    p.set_defaults(func=cmd_bench)

    p = sub.add_parser(
        "speed", parents=[common], help="standard speed test for one model"
    )
    p.add_argument("--model", required=True, help="model key from models.json")
    p.set_defaults(func=cmd_speed)

    p = sub.add_parser(
        "regrade",
        parents=[common],
        help="grade stored answers again after a task's tests changed",
    )
    p.add_argument("--tasks", help="comma separated globs over task ids")
    p.add_argument(
        "--model", help="comma separated model keys (default: all with results)"
    )
    p.add_argument(
        "--force", action="store_true", help="also regrade up-to-date results"
    )
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="list what would be graded, write nothing",
    )
    p.set_defaults(func=cmd_regrade)

    p = sub.add_parser(
        "aggregate", parents=[common], help="merge results/*.json into results.json"
    )
    p.set_defaults(func=cmd_aggregate)

    p = sub.add_parser(
        "grade", parents=[common], help="grade one answer file (debugging)"
    )
    p.add_argument("--task", required=True, help="glob selecting exactly one task")
    p.add_argument("--file", required=True, help="answer to grade")
    p.add_argument("-v", "--verbose", action="store_true", help="print the grading log")
    p.set_defaults(func=cmd_grade)
    return parser


def _on_sigterm(signum: int, frame: object) -> None:
    """Treat SIGTERM like Ctrl-C so the model is unloaded on the way out."""
    raise KeyboardInterrupt


def main() -> int:
    args = build_parser().parse_args()
    signal.signal(signal.SIGTERM, _on_sigterm)
    try:
        return args.func(args)
    except HarnessError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("interrupted", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
