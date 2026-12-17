"""Benchmark local image models on this Mac: load time, time per step and per image,
weight memory, peak memory and swap growth, plus one image per fixed prompt.

Usage (from this directory):

    # every model, each in its own process under /usr/bin/time -l, merged into
    # bench/results/results.json
    .venv/bin/python bench.py all

    # some models; results.json keeps the entries of the models not run this time
    .venv/bin/python bench.py all --models z-image-turbo,flux2-klein-4b

    # quick check that a model loads and the step hooks fire (no memory figures),
    # written somewhere other than the real results
    .venv/bin/python bench.py run --model lumina2 --prompts portrait \
        --steps 2 --width 256 --height 256 --out-dir bench/smoke

    # the prompt set as the models receive it, and generate_image.py's contract
    .venv/bin/python bench.py preflight

Every image uses seed 42 at 1024x1024 with the model's default steps and guidance.
Loading uses only the local Hugging Face cache unless --online is given, so no
network request lands in the load time.

Files in --out-dir (default: bench/results next to this file):

    <model>_<prompt>.png   one image per prompt, with PNG text metadata
    <model>.json           what `run` measured inside the model's process
    <model>.log            the process output and its /usr/bin/time -l report (`all`)
    results.json           every model, for the comparison page (`all` only)

git keeps the JSON and PNG files of bench/results, so measurements can be
compared across commits, and test_pages/local-image-model-comparison shows these
PNGs as they are; logs and bench/smoke stay out of the repository.

What is measured:

    loadSec      generate_image.load_pipeline() to the end of pipe.to(device)
    stepSec      forward hooks on generate_image.denoiser(pipe): the span from the
                 start of its first call to the end of its last call, divided by
                 the number of scheduler steps (CFG may call the denoiser once or
                 twice per step, and Lumina-2 switches midway). Each hook
                 synchronizes MPS/CUDA before reading the clock.
    imageSec     the time generate_image() reports for one image
    weightsGb    parameter + buffer bytes of every torch module in pipe.components
    peakGb       "peak memory footprint" from /usr/bin/time -l (the process's
                 lifetime maximum phys_footprint)
    swapDeltaGb  sysctl vm.swapusage "used", sampled every --swap-interval seconds:
                 the highest value minus the value at the start

The first image of a process also pays for MPS warm-up, so it is marked
"warmup": true and left out of the medians whenever another image exists.

results.json (schema 1). Times are seconds, GB is 2**30 bytes, and a value that
could not be measured is null.

    {
      "schema": 1,
      "env": {
        "date": "2026-12-16T12:00:00Z",      # last time results.json was written
        "os": "macOS 27.2.1 (26B131)",
        "chip": "Apple M1 Max",
        "memoryGb": 32,
        "python": "3.12.11",
        "packages": {"torch": "2.15.0", "diffusers": "0.43.0", "transformers": "5.27.0"}
      },
      "prompts": [
        {"id": "portrait", "task": "photoreal portrait",
         "text": "<as written, with {realism}>", "expanded": "<what the model got>"}
      ],
      "results": [                            # one per model, in MODEL_ORDER
        {
          "id": "z-image-turbo",
          "status": "ok",                     # ok | failed | interrupted | skipped
          "error": null,                      # why the status is not ok
          "date": "2026-12-16T12:00:00Z",     # when this model was measured
          "runtime": "diffusers",             # runtime + precision = the run path
          "precision": "bfloat16",
          "repo": "Tongyi-MAI/Z-Image-Turbo",
          "device": "mps",
          "steps": 9, "guidance": 0.0,        # guidance null: the pipeline takes none
          "seed": 42, "width": 1024, "height": 1024,
          "overrides": false,                 # --steps/--width/--height/--seed changed
          "loadSec": 25.1,                    # null for outside commands
          "stepSec": 19.0,                    # median over images
          "imageSec": 171.0,                  # median over images
          "generateSec": null,                # outside commands: their own timing
          "medianExcludesWarmup": true,
          "imageIncludesLoad": false,         # true for outside commands
          "weightsGb": 20.5,
          "peakGb": 29.0,
          "swapDeltaGb": 11.0,
          "images": [
            {"prompt": "portrait", "file": "z-image-turbo_portrait.png",
             "warmup": true, "imageSec": 180.2, "stepSec": 19.5,
             "denoiseSec": 175.5, "steps": 9, "schedulerSteps": 9,
             "denoiserCalls": 9}
          ],
          "detail": {
            "weightsBytes": {"transformer": 0, "text_encoder": 0, "vae": 0},
            "denoiser": "ZImageTransformer2DModel", "scheduler": "...",
            "mpsDriverPeakBytes": 0,          # torch.mps.driver_allocated_memory() max
            "packages": {"torch": "2.15.0"},
            "wallSec": 700.0, "returncode": 0,
            "peakFootprintBytes": 0, "maxRssBytes": 0,
            "swapStartBytes": 0, "swapPeakBytes": 0, "swapEndBytes": 0,
            "swapDeltaBytes": 0,
            "log": "z-image-turbo.log",
            "hubOnline": true                 # only with --online: the Hub was reachable
          }
        }
      ]
    }

Models that diffusers does not run are described in EXTERNAL_MODELS: `all` runs
their command once per prompt, each under /usr/bin/time -l. For them:

    imageSec     the whole process: start-up, loading, text encoding, denoising,
                 decoding and saving ("imageIncludesLoad": true)
    stepSec      from the command's tqdm bar; with lazy_first_step, from the steps
                 after the first, which also reads the weights from disk
    images[]     also "firstStepSec" (tqdm, whole seconds), "generateSec" and
                 "mlxPeakBytes" from parse_output; "denoiseSec" is tqdm's elapsed
    generateSec  median of images[].generateSec - for mflux its
                 generation_time_seconds: tqdm start to the end of VAE decoding,
                 without text encoding, with the first step's weight loading
    detail.mlxPeakBytes  the largest "Peak MLX memory" mflux printed (10**9-byte GB
                 on its side, stored here in bytes)
"""

import argparse
import functools
import glob
import itertools
import json
import os
import platform
import re
import shlex
import shutil
import statistics
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from importlib import metadata
from pathlib import Path
from typing import IO, Any, Self

HERE = Path(__file__).resolve().parent
DEFAULT_OUT_DIR = HERE / "bench" / "results"
RESULTS_FILE = "results.json"
SCHEMA = 1
SEED = 42
SIZE = 1024
GB = 2**30
TIME_BIN = "/usr/bin/time"
PACKAGES = ("torch", "diffusers", "transformers")

# id -> (what the prompt tests, prompt). None stands for generate_image.GOOD_EXAMPLE,
# the README's tuned portrait prompt, so the two never drift apart.
PROMPTS: dict[str, tuple[str, str | None]] = {
    "portrait": ("photoreal portrait", None),
    "text": (
        "text rendering",
        (
            "A photograph of a hand-painted wooden sign hanging outside a small "
            'bakery on a sunny morning. The sign reads "FRESH BREAD DAILY" in large '
            'cream letters on a dark green background, with "Open 7am - 3pm" in '
            "smaller letters underneath. Red brick wall behind it, a potted plant at "
            "the bottom edge of the frame."
        ),
    ),
    "layout": (
        "multi-object layout",
        (
            "A top-down photograph of a wooden desk. A red apple sits at the top "
            "left, a blue ceramic mug at the top right, three stacked books in the "
            "center, and a yellow pencil lies horizontally along the bottom edge. "
            "Soft daylight from the left casts short shadows to the right."
        ),
    ),
}

# generate_image.py presets, measured in-process through CONTRACT
DIFFUSERS_MODELS = (
    "flux3-klein",
    "z-image-turbo",
    "flux2-klein-4b",
    "z-image",
    "lumina2",
)

# What bench.py needs from generate_image.py
CONTRACT = (
    "parse_args",  # parse_args(argv: list[str] | None = None) -> Namespace
    "apply_model_defaults",  # (args) -> args with kind, model (repo), steps, guidance
    "resolve_device",  # (device: str) -> torch.device
    "resolve_dtype",  # (device, kind) -> torch.dtype
    "load_pipeline",  # (kind, model, dtype) -> pipe, not yet on the device
    "generate_image",  # (pipe, prompt, args, seed) -> (PIL image, seconds)
    "denoiser",  # (pipe) -> the torch.nn.Module called once or twice per step
    "expand_prompt",  # (prompt) -> prompt with {realism}-style markers expanded
    "MODELS",  # preset name -> preset
    "GOOD_EXAMPLE",  # the README's portrait prompt
)


@dataclass(frozen=True)
class ExternalModel:
    """A model run by an outside command, one process per image."""

    runtime: str
    precision: str
    repo: str = ""
    steps: int = 0
    guidance: float = 0.0
    device: str = "gpu"
    command: tuple[str, ...] = ()
    weights_glob: str = ""
    lazy_first_step: bool = False
    parse_output: Callable[[str, Path], dict[str, Any]] | None = None


MLX_PEAK_RE = re.compile(r"Peak MLX memory: ([\d.]+) GB")


def parse_mflux(output: str, image: Path) -> dict[str, Any]:
    """mflux's own figures for one image: the MLX peak it prints at exit (mflux
    divides by 10**9) and, with --make-conf, generation_time_seconds from the
    <image>.metadata.json beside it (tqdm start to the end of VAE decoding, so text
    encoding is not in it)."""
    peaks = MLX_PEAK_RE.findall(output)
    meta = read_json(image.with_suffix(".metadata.json"))
    seconds = meta.get("generation_time_seconds") if isinstance(meta, dict) else None
    return {
        "mlxPeakBytes": round(float(peaks[-1]) * 10**9) if peaks else None,
        "generateSec": rounded(float(seconds))
        if isinstance(seconds, int | float)
        else None,
    }


# The one place to describe models that diffusers does not run.
# - command: argv template. {prompt} {seed} {steps} {guidance} {width} {height}
#   {output} are replaced inside each element, and a leading ~ is expanded. Point
#   it at the installed executable itself (for example ~/.local/bin/<tool> after
#   `uv tool install`), not at a launcher such as uvx or `uv run`: /usr/bin/time -l
#   reports only its direct child, so a launcher would hide the model's memory.
# - weights_glob: optional glob of the weight files; their total size stands in for
#   weight memory (a leading ~ is expanded, ** matches subdirectories).
# - lazy_first_step: the weights are read from disk during the first step, so the
#   step time comes from the steps after it (tqdm's progress updates)
# - parse_output: (output, image path) -> extra per-image figures (generateSec,
#   mlxPeakBytes)
# An empty command makes `all` record the model as skipped.
EXTERNAL_MODELS: dict[str, ExternalModel] = {
    # mflux 0.24.0 (`uv tool install mflux`) with a pre-quantized 4-bit pack: the
    # transformer and the text encoder are already 4-bit, so no --quantize; the
    # turbo scheduler needs guidance 1 exactly
    "qwen-image-2.1-turbo": ExternalModel(
        runtime="mflux",
        precision="4-bit MLX",
        repo="OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit",
        steps=8,
        guidance=1.0,
        command=(
            "~/.local/bin/mflux-generate-qwen-2.1",
            "--model",
            "OsaurusAI/Qwen-Image-2.1-Turbo-mflux-4bit",
            "--base-model",
            "qwen-image-2.1-turbo",
            "--prompt",
            "{prompt}",
            "--seed",
            "{seed}",
            "--steps",
            "{steps}",
            "--width",
            "{width}",
            "--height",
            "{height}",
            "--guidance",
            "1",
            "--output",
            "{output}",
            # writes <output>.metadata.json with generation_time_seconds
            "--make-conf",
        ),
        weights_glob="~/.cache/huggingface/hub/"
        "models--OsaurusAI--Qwen-Image-2.1-Turbo-mflux-4bit/snapshots/*/**/*.safetensors",
        lazy_first_step=True,
        parse_output=parse_mflux,
    ),
}

# Order of results.json "results" (the comparison page's table order) and the
# default order of `all`
MODEL_ORDER = (
    "flux3-klein",
    "qwen-image-2.1-turbo",
    "z-image-turbo",
    "flux2-klein-4b",
    "z-image",
    "lumina2",
)

# Commands that start the real program as their own child, out of /usr/bin/time's view
LAUNCHERS = {"uv", "uvx", "pipx", "npx", "bunx", "conda", "mamba", "poetry", "pdm"}

TIME_FIELDS = {
    "maximum resident set size": "max_rss",
    "peak memory footprint": "peak_footprint",
}
SWAP_RE = re.compile(r"used\s*=\s*([\d.]+)([KMGT]?)")
SWAP_UNITS = {"": 1, "K": 2**10, "M": 2**20, "G": 2**30, "T": 2**40}
# tqdm: " 9/9 [02:51<00:00, 19.03s/it]" (elapsed may also be H:MM:SS)
TQDM_RE = re.compile(
    r"(\d+)/(\d+) \[(?:(\d+):)?(\d+):(\d+)<[^,\]]*, *(\?|[\d.]+)(s/it|it/s)"
)


def _noop() -> None:
    pass


def utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def to_gb(n: float | None) -> float | None:
    return None if n is None else round(n / GB, 2)


def rounded(x: float | None) -> float | None:
    return None if x is None else round(x, 2)


def run_text(cmd: Sequence[str]) -> str | None:
    try:
        proc = subprocess.run(
            cmd, capture_output=True, text=True, check=True, timeout=10
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return proc.stdout.strip()


def package_versions() -> dict[str, str | None]:
    versions: dict[str, str | None] = {}
    for name in PACKAGES:
        try:
            versions[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            versions[name] = None
    return versions


def environment() -> dict[str, Any]:
    memsize = run_text(["sysctl", "-n", "hw.memsize"])
    release = platform.mac_ver()[0]
    build = run_text(["sw_vers", "-buildVersion"])
    if release:
        os_name = f"macOS {release}" + (f" ({build})" if build else "")
    else:
        os_name = platform.platform()
    return {
        "date": utc_now(),
        "os": os_name,
        "chip": run_text(["sysctl", "-n", "machdep.cpu.brand_string"])
        or platform.processor(),
        "memoryGb": round(int(memsize) / GB) if memsize and memsize.isdigit() else None,
        "python": platform.python_version(),
        "packages": package_versions(),
    }


def id_list(choices: Sequence[str] | None = None) -> Callable[[str], list[str]]:
    """argparse type for "a,b,c": a de-duplicated list, checked against choices."""

    def parse(value: str) -> list[str]:
        ids = list(dict.fromkeys(v.strip() for v in value.split(",") if v.strip()))
        if not ids:
            raise argparse.ArgumentTypeError("empty list")
        if choices is not None:
            unknown = [i for i in ids if i not in choices]
            if unknown:
                raise argparse.ArgumentTypeError(
                    f"unknown {', '.join(unknown)} (choose from {', '.join(choices)})"
                )
        return ids

    return parse


def positive_int(value: str) -> int:
    n = int(value)
    if n < 1:
        raise argparse.ArgumentTypeError("must be >= 1")
    return n


def check_size(width: int, height: int) -> None:
    if width % 16 or height % 16:
        raise SystemExit("[error] --width/--height must be multiples of 16")


def has_overrides(opts: argparse.Namespace) -> bool:
    return (
        opts.steps is not None
        or opts.width != SIZE
        or opts.height != SIZE
        or opts.seed != SEED
    )


def missing_contract(gi: Any) -> list[str]:
    return [name for name in CONTRACT if not hasattr(gi, name)]


def prompt_set(gi: Any, ids: Sequence[str]) -> list[dict[str, str]]:
    prompts = []
    for pid in ids:
        task, text = PROMPTS[pid]
        text = gi.GOOD_EXAMPLE if text is None else text
        prompts.append(
            {"id": pid, "task": task, "text": text, "expanded": gi.expand_prompt(text)}
        )
    return prompts


def preflight(gi: Any, prompt_ids: Sequence[str]) -> dict[str, Any]:
    missing = missing_contract(gi)
    can_expand = "GOOD_EXAMPLE" not in missing and "expand_prompt" not in missing
    return {
        "prompts": prompt_set(gi, prompt_ids) if can_expand else [],
        "models": list(gi.MODELS) if "MODELS" not in missing else [],
        "missing": missing,
    }


def base_record(kind: str, opts: argparse.Namespace, **fields: Any) -> dict[str, Any]:
    record: dict[str, Any] = {
        "id": kind,
        "status": "running",
        "error": None,
        "date": utc_now(),
        "runtime": None,
        "precision": None,
        "repo": None,
        "device": None,
        "steps": None,
        "guidance": None,
        "seed": opts.seed,
        "width": opts.width,
        "height": opts.height,
        "overrides": has_overrides(opts),
        "loadSec": None,
        "stepSec": None,
        "imageSec": None,
        "generateSec": None,
        "medianExcludesWarmup": False,
        "imageIncludesLoad": False,
        "weightsGb": None,
        "peakGb": None,
        "swapDeltaGb": None,
        "images": [],
        # absent means the load used only the local Hugging Face cache
        "detail": {"hubOnline": True} if opts.online else {},
    }
    record.update(fields)
    return record


def median_of(images: list[dict[str, Any]], key: str) -> tuple[float | None, bool]:
    """Median of images[key], leaving out the warm-up image when another one has a
    value. Returns (median, whether the warm-up image was left out)."""
    warm = [i[key] for i in images if not i.get("warmup") and i.get(key) is not None]
    if warm:
        return round(statistics.median(warm), 2), True
    every = [i[key] for i in images if i.get(key) is not None]
    return (round(statistics.median(every), 2) if every else None), False


def summarize(record: dict[str, Any]) -> None:
    record["imageSec"], record["medianExcludesWarmup"] = median_of(
        record["images"], "imageSec"
    )
    record["stepSec"], _ = median_of(record["images"], "stepSec")
    record["generateSec"], _ = median_of(record["images"], "generateSec")


def write_json(path: Path, data: Any) -> None:
    """Write through a temporary file so a killed process never leaves half a file."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(
        json.dumps(data, ensure_ascii=False, indent="\t") + "\n", encoding="utf-8"
    )
    tmp.replace(path)


def read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def tail(text: str, lines: int = 3) -> str:
    parts = [p.strip() for p in re.split(r"[\r\n]+", text) if p.strip()]
    return " | ".join(parts[-lines:])[-300:]


# --- in-process measurement (bench.py run) -------------------------------------


class StepTimer:
    """Times the denoising loop through forward hooks on the denoiser module.

    The span runs from the start of the first denoiser call to the end of the last
    one and is divided by the number of steps, so it does not matter how many times
    a step calls the denoiser (CFG). Steps are counted by wrapping scheduler.step
    when the pipeline has a scheduler; otherwise the configured count is used.
    """

    def __init__(
        self,
        module: Any,
        *,
        sync: Callable[[], None] = _noop,
        clock: Callable[[], float] = time.perf_counter,
        memory: Callable[[], int] | None = None,
        scheduler: Any = None,
    ) -> None:
        self.sync = sync
        self.clock = clock
        self.memory = memory
        self.peak_memory: int | None = None
        self.calls = 0
        self.scheduler_steps = 0
        self.start: float | None = None
        self.end: float | None = None
        self._handles = [
            module.register_forward_pre_hook(self._before),
            module.register_forward_hook(self._after),
        ]
        self._scheduler: Any = None
        self._original_step: Any = None
        self._had_own_step = False
        step = getattr(scheduler, "step", None)
        if callable(step):
            self._scheduler = scheduler
            self._original_step = step
            self._had_own_step = "step" in getattr(scheduler, "__dict__", {})

            # wraps() keeps inspect.signature(scheduler.step) intact; some pipelines
            # look at it to decide which arguments to pass
            @functools.wraps(step)
            def counted(*args: Any, **kwargs: Any) -> Any:
                self.scheduler_steps += 1
                return step(*args, **kwargs)

            scheduler.step = counted

    def reset(self) -> None:
        self.calls = 0
        self.scheduler_steps = 0
        self.start = None
        self.end = None

    def _before(self, module: Any, args: Any) -> None:
        if self.start is None:
            # let queued work (the text encoder) finish so it is not counted
            self.sync()
            self.start = self.clock()
        self.calls += 1

    def _after(self, module: Any, args: Any, output: Any) -> None:
        self.sync()
        self.end = self.clock()
        self.sample_memory()

    def sample_memory(self) -> None:
        if self.memory is None:
            return
        value = self.memory()
        if value is not None:
            self.peak_memory = max(self.peak_memory or 0, value)

    @property
    def denoise_sec(self) -> float | None:
        if self.start is None or self.end is None:
            return None
        return self.end - self.start

    def step_sec(self, configured_steps: int | None) -> float | None:
        steps = self.scheduler_steps or configured_steps
        span = self.denoise_sec
        if span is None or not steps:
            return None
        return span / steps

    def remove(self) -> None:
        for handle in self._handles:
            handle.remove()
        self._handles = []
        if self._scheduler is not None:
            if self._had_own_step:
                self._scheduler.step = self._original_step
            else:
                delattr(self._scheduler, "step")
            self._scheduler = None


def pipeline_components(pipe: Any) -> dict[str, Any]:
    components = getattr(pipe, "components", None)
    return components if isinstance(components, dict) else {}


def component_weight_bytes(pipe: Any) -> dict[str, int]:
    """Parameter + buffer bytes of each torch module among the pipeline's components.
    A tensor shared between components is counted once, under the first one."""
    import torch

    components = pipeline_components(pipe)
    if not components and isinstance(pipe, torch.nn.Module):
        components = {"pipeline": pipe}
    seen: set[int] = set()
    sizes: dict[str, int] = {}
    for name, component in components.items():
        if not isinstance(component, torch.nn.Module):
            continue
        total = 0
        for tensor in itertools.chain(component.parameters(), component.buffers()):
            if id(tensor) in seen:
                continue
            seen.add(id(tensor))
            total += tensor.numel() * tensor.element_size()
        sizes[name] = total
    return sizes


def find_scheduler(pipe: Any) -> Any:
    scheduler = pipeline_components(pipe).get("scheduler")
    return scheduler if scheduler is not None else getattr(pipe, "scheduler", None)


def device_sync(device: Any) -> Callable[[], None]:
    import torch

    if device.type == "mps":
        return torch.mps.synchronize
    if device.type == "cuda":
        return torch.cuda.synchronize
    return _noop


def mps_memory(device: Any) -> Callable[[], int] | None:
    import torch

    return torch.mps.driver_allocated_memory if device.type == "mps" else None


def png_info(text: dict[str, str]) -> Any:
    from PIL.PngImagePlugin import PngInfo

    info = PngInfo()
    for key, value in text.items():
        info.add_text(key, value)
    return info


def save_png(image: Any, path: Path, text: dict[str, str]) -> None:
    image.save(path, pnginfo=png_info(text))


def annotate_png(path: Path, text: dict[str, str]) -> None:
    """Add text metadata to a PNG another program wrote, keeping what it stored."""
    from PIL import Image

    tmp = path.with_name(path.name + ".tmp")
    with Image.open(path) as im:
        im.load()
        merged = {**getattr(im, "text", {}), **text}
        # mflux also embeds its settings as EXIF
        extra = {key: im.info[key] for key in ("icc_profile", "exif") if key in im.info}
        im.save(tmp, format="PNG", pnginfo=png_info(merged), **extra)
    tmp.replace(path)


def image_metadata(
    record: dict[str, Any], prompt: dict[str, str], seconds: float, step: float | None
) -> dict[str, str]:
    """PNG text chunks, named like generate_image.py's own where they overlap. A
    value that does not apply (guidance for FLUX 3 Klein) is left out."""
    values = {
        "model": record["repo"] or record["id"],
        "bench_model": record["id"],
        "bench_prompt_id": prompt["id"],
        "prompt": prompt["expanded"],
        "prompt_raw": prompt["text"],
        "seed": record["seed"],
        "steps": record["steps"],
        "guidance": record["guidance"],
        "width": record["width"],
        "height": record["height"],
        "device": record["device"],
        "dtype": record["precision"],
        "runtime": record["runtime"],
        "generated_at": datetime.now().strftime("%Y-%m-%d_%H-%M-%S"),
        "gen_time_s": f"{seconds:.1f}",
        "step_time_s": None if step is None else f"{step:.2f}",
    }
    return {key: str(value) for key, value in values.items() if value is not None}


def run_model(
    gi: Any,
    opts: argparse.Namespace,
    *,
    clock: Callable[[], float] = time.perf_counter,
) -> dict[str, Any]:
    """Load one generate_image.py preset once, generate every prompt, and write
    <out-dir>/<model>.json after each step so a crash still leaves what was done."""
    missing = missing_contract(gi)
    if missing:
        raise SystemExit(
            f"[error] generate_image.py lacks {', '.join(missing)} (see CONTRACT)"
        )
    kind = opts.model
    if kind not in gi.MODELS:
        raise SystemExit(
            f"[error] unknown model {kind!r}; generate_image.py has "
            f"{', '.join(gi.MODELS)}"
        )
    argv = ["--model", kind, "--seed", str(opts.seed)]
    argv += ["--width", str(opts.width), "--height", str(opts.height)]
    if opts.steps is not None:
        argv += ["--steps", str(opts.steps)]
    args = gi.apply_model_defaults(gi.parse_args(argv))
    device = gi.resolve_device(opts.device)
    dtype = gi.resolve_dtype(device, args.kind)
    prompts = prompt_set(gi, opts.prompts)

    out_dir = Path(opts.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    json_path = out_dir / f"{kind}.json"
    record = base_record(
        kind,
        opts,
        runtime="diffusers",
        precision=str(dtype).removeprefix("torch."),
        repo=args.model,
        device=str(device),
        steps=args.steps,
        # null for a pipeline that takes no guidance (FLUX 3 Klein)
        guidance=None if args.kind in getattr(gi, "NO_GUIDANCE", ()) else args.guidance,
    )
    record["detail"]["packages"] = package_versions()
    write_json(json_path, record)

    sync = device_sync(device)
    timer: StepTimer | None = None
    try:
        print(
            f"[bench] {kind}: loading {args.model} ({record['precision']}, {device})",
            flush=True,
        )
        t0 = clock()
        pipe = gi.load_pipeline(args.kind, args.model, dtype)
        pipe.to(device)
        sync()
        record["loadSec"] = rounded(clock() - t0)
        weights = component_weight_bytes(pipe)
        record["weightsGb"] = to_gb(sum(weights.values())) if weights else None
        record["detail"]["weightsBytes"] = weights
        denoiser = gi.denoiser(pipe)
        scheduler = find_scheduler(pipe)
        record["detail"]["denoiser"] = type(denoiser).__name__
        record["detail"]["scheduler"] = (
            None if scheduler is None else type(scheduler).__name__
        )
        timer = StepTimer(
            denoiser,
            sync=sync,
            clock=clock,
            memory=mps_memory(device),
            scheduler=scheduler,
        )
        print(
            f"[bench] {kind}: loaded in {record['loadSec']}s, "
            f"weights {record['weightsGb']}GB",
            flush=True,
        )
        write_json(json_path, record)

        for index, prompt in enumerate(prompts):
            print(
                f"[bench] {kind}: {prompt['id']} ({index + 1}/{len(prompts)})",
                flush=True,
            )
            timer.reset()
            image, gen_time = gi.generate_image(
                pipe, prompt["expanded"], args, opts.seed
            )
            timer.sample_memory()
            if timer.calls == 0:
                print(
                    f"[warn] {kind}: the denoiser hooks never fired - "
                    "generate_image.denoiser() returned a module the pipeline "
                    "does not call",
                    flush=True,
                )
            step = timer.step_sec(args.steps)
            file = f"{kind}_{prompt['id']}.png"
            save_png(
                image, out_dir / file, image_metadata(record, prompt, gen_time, step)
            )
            record["images"].append(
                {
                    "prompt": prompt["id"],
                    "file": file,
                    "warmup": index == 0,
                    "imageSec": rounded(gen_time),
                    "stepSec": rounded(step),
                    "denoiseSec": rounded(timer.denoise_sec),
                    "steps": args.steps,
                    "schedulerSteps": timer.scheduler_steps or None,
                    "denoiserCalls": timer.calls,
                }
            )
            record["detail"]["mpsDriverPeakBytes"] = timer.peak_memory
            summarize(record)
            write_json(json_path, record)
            print(
                f"[bench] {kind}: {prompt['id']} took {gen_time:.1f}s "
                f"(step {rounded(step)}s) -> {out_dir / file}",
                flush=True,
            )
    except KeyboardInterrupt:
        record.update(status="interrupted", error="stopped with Ctrl+C")
        write_json(json_path, record)
        raise SystemExit(130) from None
    except Exception as e:
        record.update(status="failed", error=f"{type(e).__name__}: {e}"[:500])
        write_json(json_path, record)
        raise
    finally:
        if timer is not None:
            timer.remove()
    record["status"] = "ok"
    write_json(json_path, record)
    return record


# --- process measurement (bench.py all) ----------------------------------------


@dataclass
class ProcessStats:
    returncode: int
    wall_sec: float
    peak_footprint_bytes: int | None = None
    max_rss_bytes: int | None = None
    output: str = ""
    interrupted: bool = False


def parse_time_report(text: str) -> dict[str, int]:
    """The byte counts of interest from macOS `/usr/bin/time -l` output."""
    found: dict[str, int] = {}
    for line in text.splitlines():
        m = re.fullmatch(r"\s*(\d+)\s+(.+?)\s*", line)
        if m and m[2] in TIME_FIELDS:
            found[TIME_FIELDS[m[2]]] = int(m[1])
    return found


def parse_swap_used(text: str) -> int | None:
    """Bytes of swap in use from `sysctl vm.swapusage` output."""
    m = SWAP_RE.search(text)
    return int(float(m[1]) * SWAP_UNITS[m[2]]) if m else None


def read_swap_used() -> int | None:
    out = run_text(["sysctl", "-n", "vm.swapusage"])
    return parse_swap_used(out) if out else None


@dataclass(frozen=True)
class TqdmBar:
    """One finished tqdm progress bar from a command's output."""

    total: int
    elapsed: int  # whole seconds when it finished
    per_step: float | None  # the s/it tqdm showed when it finished
    updates: tuple[tuple[int, int], ...]  # (n, elapsed) of every redraw

    def step_sec(self, skip_first: bool = False) -> float | None:
        """Seconds per step. skip_first leaves out the steps up to the first redraw
        after step one, for a command that loads its weights during that step."""
        if skip_first:
            later = [(n, e) for n, e in self.updates if 1 <= n < self.total]
            if not later:
                return None
            n0, e0 = later[0]
            return round((self.elapsed - e0) / (self.total - n0), 2)
        # elapsed is whole seconds: precise enough once it is long, else the rate
        if self.elapsed >= 10 or self.per_step is None:
            return round(self.elapsed / self.total, 2)
        return round(self.per_step, 2)

    @property
    def first_step_sec(self) -> float | None:
        return next((float(e) for n, e in self.updates if n == 1), None)


def parse_tqdm(output: str, steps: int | None = None) -> TqdmBar | None:
    """The last finished tqdm bar in a command's output, preferring one whose total
    is the step count. A bar starts over where its count drops or its total
    changes."""
    bars: list[list[tuple[int, int, int, float | None]]] = []
    for m in TQDM_RE.finditer(output):
        n, total = int(m[1]), int(m[2])
        elapsed = int(m[3] or 0) * 3600 + int(m[4]) * 60 + int(m[5])
        rate = None if m[6] == "?" else float(m[6])
        per_step = (rate if m[7] == "s/it" else 1 / rate) if rate else None
        if not bars or total != bars[-1][-1][1] or n < bars[-1][-1][0]:
            bars.append([])
        bars[-1].append((n, total, elapsed, per_step))
    done = [b for b in bars if b[-1][1] and b[-1][0] == b[-1][1]]
    if steps:
        done = [b for b in done if b[-1][1] == steps] or done
    if not done:
        return None
    bar = done[-1]
    n, total, elapsed, per_step = bar[-1]
    return TqdmBar(total, elapsed, per_step, tuple((u[0], u[2]) for u in bar))


class SwapSampler:
    """Samples swap in use every `interval` seconds while the block runs."""

    def __init__(
        self,
        read: Callable[[], int | None] = read_swap_used,
        interval: float = 2.0,
    ) -> None:
        self.read = read
        self.interval = interval
        self.start: int | None = None
        self.peak: int | None = None
        self.end: int | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def sample(self) -> None:
        value = self.read()
        if value is None:
            return
        if self.start is None:
            self.start = value
        self.peak = value if self.peak is None else max(self.peak, value)
        self.end = value

    def _loop(self) -> None:
        while not self._stop.wait(self.interval):
            self.sample()

    def __enter__(self) -> Self:
        self.sample()
        if self.interval > 0:
            self._thread = threading.Thread(target=self._loop, daemon=True)
            self._thread.start()
        return self

    def __exit__(self, *exc: object) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join()
        self.sample()

    @property
    def delta(self) -> int | None:
        if self.start is None or self.peak is None:
            return None
        return max(0, self.peak - self.start)


def measure_process(
    cmd: Sequence[str],
    log_path: Path,
    *,
    env: dict[str, str] | None = None,
    echo: IO[bytes] | None = None,
    time_bin: str = TIME_BIN,
) -> ProcessStats:
    """Run cmd under `/usr/bin/time -l`, echoing its output as it arrives and
    appending it, then the time report, to log_path."""
    out = sys.stdout.buffer if echo is None else echo
    report = log_path.with_name(log_path.name + ".time")
    report.unlink(missing_ok=True)
    captured = bytearray()
    interrupted = False
    start = time.perf_counter()
    with log_path.open("ab") as log:
        proc = subprocess.Popen(
            [time_bin, "-l", "-o", str(report), *cmd],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            env=env,
        )
        assert proc.stdout is not None
        fd = proc.stdout.fileno()
        while True:
            try:
                chunk = os.read(fd, 65536)
                if not chunk:
                    break
                out.write(chunk)
                out.flush()
                log.write(chunk)
                captured += chunk
            except KeyboardInterrupt:
                # Ctrl+C reached the child as well (same process group). Keep
                # draining its output so it can record what it did and exit.
                interrupted = True
        while True:
            try:
                returncode = proc.wait()
                break
            except KeyboardInterrupt:
                interrupted = True
        proc.stdout.close()
        wall = time.perf_counter() - start
        text = report.read_text(errors="replace") if report.exists() else ""
        if text:
            log.write(b"\n---- /usr/bin/time -l ----\n" + text.encode())
    report.unlink(missing_ok=True)
    found = parse_time_report(text)
    return ProcessStats(
        returncode=returncode,
        wall_sec=wall,
        peak_footprint_bytes=found.get("peak_footprint"),
        max_rss_bytes=found.get("max_rss"),
        output=captured.decode("utf-8", errors="replace"),
        interrupted=interrupted,
    )


def fill_command(template: Sequence[str], **values: object) -> list[str]:
    """Replace {name} in each template element in one pass, so a value that itself
    contains braces (a prompt) is never substituted again."""

    def sub(m: re.Match[str]) -> str:
        return str(values[m[1]]) if m[1] in values else m[0]

    filled = []
    for part in template:
        part = re.sub(r"\{(\w+)\}", sub, part)
        filled.append(os.path.expanduser(part) if part.startswith("~") else part)
    return filled


def weights_from_files(pattern: str) -> int | None:
    if not pattern:
        return None
    files = glob.glob(os.path.expanduser(pattern), recursive=True)
    # Hugging Face cache snapshots are symlinks; stat() follows them to the blobs
    sizes = {
        os.path.realpath(f): os.stat(f).st_size for f in files if os.path.isfile(f)
    }
    return sum(sizes.values()) if sizes else None


def attach_process(
    record: dict[str, Any],
    stats: Sequence[ProcessStats],
    swap: SwapSampler,
    log_name: str,
) -> None:
    footprints = [s.peak_footprint_bytes for s in stats if s.peak_footprint_bytes]
    rss = [s.max_rss_bytes for s in stats if s.max_rss_bytes]
    peak = max(footprints) if footprints else None
    record["peakGb"] = to_gb(peak)
    record["swapDeltaGb"] = to_gb(swap.delta)
    record["detail"].update(
        {
            "wallSec": rounded(sum(s.wall_sec for s in stats)) if stats else None,
            "returncode": stats[-1].returncode if stats else None,
            "peakFootprintBytes": peak,
            "maxRssBytes": max(rss) if rss else None,
            "swapStartBytes": swap.start,
            "swapPeakBytes": swap.peak,
            "swapEndBytes": swap.end,
            "swapDeltaBytes": swap.delta,
            "log": log_name,
        }
    )


def settle_status(record: dict[str, Any], stats: ProcessStats) -> None:
    """Final status from the record and how its last process ended."""
    if stats.interrupted or stats.returncode == 130:
        record["status"] = "interrupted"
        record["error"] = record.get("error") or "stopped with Ctrl+C"
    elif stats.returncode != 0:
        record["status"] = "failed"
        record["error"] = (
            record.get("error") or f"exit code {stats.returncode}: {tail(stats.output)}"
        )
    elif record["status"] != "ok":
        record["status"] = "failed"
        record["error"] = record.get("error") or "the run ended before finishing"


def child_env(opts: argparse.Namespace) -> dict[str, str]:
    env = {**os.environ, "PYTHONUNBUFFERED": "1"}
    if not opts.online:
        env["HF_HUB_OFFLINE"] = "1"
    return env


def bench_diffusers(
    kind: str,
    opts: argparse.Namespace,
    out_dir: Path,
    measure: Callable[..., ProcessStats],
    read_swap: Callable[[], int | None],
) -> dict[str, Any]:
    json_path = out_dir / f"{kind}.json"
    log_path = out_dir / f"{kind}.log"
    # a record left by an earlier run must not pass for this one
    json_path.unlink(missing_ok=True)
    log_path.write_bytes(b"")
    cmd = [sys.executable, str(HERE / "bench.py"), "run", "--model", kind]
    cmd += ["--prompts", ",".join(opts.prompts), "--seed", str(opts.seed)]
    cmd += ["--width", str(opts.width), "--height", str(opts.height)]
    cmd += ["--device", opts.device, "--out-dir", str(out_dir)]
    if opts.steps is not None:
        cmd += ["--steps", str(opts.steps)]
    if opts.online:
        cmd.append("--online")
    print(f"[bench] $ {shlex.join(cmd)}", flush=True)
    with SwapSampler(read_swap, opts.swap_interval) as swap:
        stats = measure(cmd, log_path, env=child_env(opts))
    record = read_json(json_path)
    if not isinstance(record, dict):
        # killed before its first write, e.g. by the kernel when memory ran out
        record = base_record(
            kind,
            opts,
            runtime="diffusers",
            error=f"bench.py run wrote no results (exit code {stats.returncode}: "
            f"{tail(stats.output)})",
        )
    attach_process(record, [stats], swap, log_path.name)
    settle_status(record, stats)
    return record


def bench_external(
    kind: str,
    model: ExternalModel,
    opts: argparse.Namespace,
    prompts: list[dict[str, str]],
    out_dir: Path,
    measure: Callable[..., ProcessStats],
    read_swap: Callable[[], int | None],
) -> dict[str, Any]:
    steps = opts.steps or model.steps or None
    record = base_record(
        kind,
        opts,
        runtime=model.runtime,
        precision=model.precision,
        repo=model.repo or None,
        device=model.device,
        steps=steps,
        guidance=model.guidance,
        imageIncludesLoad=True,
    )
    if not model.command:
        record.update(
            status="skipped",
            error=f"no command template - fill EXTERNAL_MODELS[{kind!r}] in bench.py",
        )
        return record
    if steps is None and any("{steps}" in part for part in model.command):
        record.update(
            status="skipped",
            error=f"the command needs {{steps}} - set EXTERNAL_MODELS[{kind!r}].steps",
        )
        return record
    executable = fill_command(model.command[:1])[0]
    if shutil.which(executable) is None:
        record.update(status="failed", error=f"command not found: {executable}")
        return record
    launcher = Path(executable).name
    if launcher in LAUNCHERS:
        print(
            f"[warn] {kind}: {launcher} starts the model as its own child, so "
            "/usr/bin/time sees only the launcher's memory - call the installed "
            "executable directly",
            flush=True,
        )
    weights = weights_from_files(model.weights_glob)
    record["weightsGb"] = to_gb(weights)
    record["detail"]["weightsBytes"] = None if weights is None else {"files": weights}

    log_path = out_dir / f"{kind}.log"
    log_path.write_bytes(b"")
    all_stats: list[ProcessStats] = []
    with SwapSampler(read_swap, opts.swap_interval) as swap:
        for index, prompt in enumerate(prompts):
            output = out_dir / f"{kind}_{prompt['id']}.png"
            # files left by an earlier run must not pass for this one's; mflux
            # would also add _1 to the name of an image that is already there
            output.unlink(missing_ok=True)
            output.with_suffix(".metadata.json").unlink(missing_ok=True)
            cmd = fill_command(
                model.command,
                prompt=prompt["expanded"],
                seed=opts.seed,
                steps="" if steps is None else steps,
                guidance=model.guidance,
                width=opts.width,
                height=opts.height,
                output=output,
            )
            print(f"[bench] $ {shlex.join(cmd)}", flush=True)
            stats = measure(cmd, log_path, env=child_env(opts))
            all_stats.append(stats)
            if stats.interrupted or stats.returncode != 0:
                break
            if not output.exists():
                record.update(status="failed", error=f"no image at {output}")
                break
            bar = parse_tqdm(stats.output, steps)
            step = bar.step_sec(skip_first=model.lazy_first_step) if bar else None
            extra = (
                model.parse_output(stats.output, output) if model.parse_output else {}
            )
            annotate_png(output, image_metadata(record, prompt, stats.wall_sec, step))
            record["images"].append(
                {
                    "prompt": prompt["id"],
                    "file": output.name,
                    "warmup": index == 0,
                    "imageSec": rounded(stats.wall_sec),
                    "stepSec": step,
                    "firstStepSec": bar.first_step_sec if bar else None,
                    "generateSec": extra.get("generateSec"),
                    "denoiseSec": None if bar is None else float(bar.elapsed),
                    "steps": steps,
                    "schedulerSteps": None,
                    "denoiserCalls": None,
                    "mlxPeakBytes": extra.get("mlxPeakBytes"),
                }
            )
            peaks = [i["mlxPeakBytes"] for i in record["images"] if i["mlxPeakBytes"]]
            record["detail"]["mlxPeakBytes"] = max(peaks) if peaks else None
            summarize(record)
    attach_process(record, all_stats, swap, log_path.name)
    if record["status"] == "running":
        record["status"] = "ok"
    if all_stats:
        settle_status(record, all_stats[-1])
    return record


def load_preflight(opts: argparse.Namespace) -> dict[str, Any]:
    """Run `bench.py preflight` in a child so this parent never imports torch: its
    memory would sit beside every model being measured."""
    cmd = [sys.executable, str(HERE / "bench.py"), "preflight"]
    cmd += ["--prompts", ",".join(opts.prompts)]
    proc = subprocess.run(cmd, check=False, capture_output=True, text=True)
    lines = proc.stdout.strip().splitlines()
    if proc.returncode != 0 or not lines:
        raise SystemExit(f"[error] bench.py preflight failed:\n{proc.stderr.strip()}")
    return json.loads(lines[-1])


def load_results(path: Path) -> dict[str, Any]:
    empty: dict[str, Any] = {"schema": SCHEMA, "env": {}, "prompts": [], "results": []}
    if not path.exists():
        return empty
    data = read_json(path)
    if (
        not isinstance(data, dict)
        or data.get("schema") != SCHEMA
        or not isinstance(data.get("results"), list)
    ):
        backup = path.with_name(path.name + ".bak")
        path.replace(backup)
        print(
            f"[warn] {path} is not a schema {SCHEMA} results file - moved to {backup}"
        )
        return empty
    return data


def model_rank(kind: Any) -> int:
    return MODEL_ORDER.index(kind) if kind in MODEL_ORDER else len(MODEL_ORDER)


def merge_result(results: dict[str, Any], record: dict[str, Any]) -> None:
    rows = [r for r in results["results"] if r.get("id") != record["id"]]
    rows.append(record)
    rows.sort(key=lambda r: model_rank(r.get("id")))
    results["results"] = rows


def merge_prompts(old: list[dict[str, Any]], new: list[dict[str, Any]]) -> list:
    by_id = {p["id"]: p for p in old if isinstance(p, dict) and "id" in p}
    by_id.update({p["id"]: p for p in new})
    order = list(PROMPTS)
    return sorted(
        by_id.values(),
        key=lambda p: order.index(p["id"]) if p["id"] in order else len(order),
    )


def summary_line(record: dict[str, Any]) -> str:
    def show(key: str, unit: str) -> str:
        value = record.get(key)
        return "-" if value is None else f"{value}{unit}"

    line = (
        f"[bench] {record['id']}: {record['status']} load={show('loadSec', 's')} "
        f"step={show('stepSec', 's')} image={show('imageSec', 's')} "
        f"weights={show('weightsGb', 'GB')} peak={show('peakGb', 'GB')} "
        f"swap+={show('swapDeltaGb', 'GB')}"
    )
    return line + (f" ({record['error']})" if record.get("error") else "")


def run_all(
    opts: argparse.Namespace,
    *,
    measure: Callable[..., ProcessStats] = measure_process,
    read_swap: Callable[[], int | None] = read_swap_used,
    preflight_info: Callable[[argparse.Namespace], dict[str, Any]] = load_preflight,
    env_info: Callable[[], dict[str, Any]] = environment,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """Measure each model in its own process, one after another, merging every
    finished model into results.json at once. Returns the exit code."""
    out_dir = Path(opts.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    info = preflight_info(opts)
    needed = (
        CONTRACT
        if any(m not in EXTERNAL_MODELS for m in opts.models)
        else ("GOOD_EXAMPLE", "expand_prompt")
    )
    missing = [name for name in info["missing"] if name in needed]
    if missing:
        raise SystemExit(
            f"[error] generate_image.py lacks {', '.join(missing)} (see CONTRACT)"
        )
    known = [*info["models"], *EXTERNAL_MODELS]
    unknown = [m for m in opts.models if m not in known]
    if unknown:
        raise SystemExit(
            f"[error] unknown model {', '.join(unknown)} (choose from {', '.join(known)})"
        )

    results_path = out_dir / RESULTS_FILE
    results = load_results(results_path)
    results["env"] = env_info()
    results["prompts"] = merge_prompts(results.get("prompts", []), info["prompts"])
    write_json(results_path, results)

    code = 0
    try:
        for index, kind in enumerate(opts.models):
            if index and opts.cooldown > 0:
                print(f"[bench] cooling down {opts.cooldown:g}s", flush=True)
                sleep(opts.cooldown)
            print(f"[bench] === {kind} ({index + 1}/{len(opts.models)})", flush=True)
            if kind in EXTERNAL_MODELS:
                record = bench_external(
                    kind,
                    EXTERNAL_MODELS[kind],
                    opts,
                    info["prompts"],
                    out_dir,
                    measure,
                    read_swap,
                )
            else:
                record = bench_diffusers(kind, opts, out_dir, measure, read_swap)
            merge_result(results, record)
            results["env"]["date"] = utc_now()
            write_json(results_path, results)
            print(summary_line(record), flush=True)
            if record["status"] == "interrupted":
                return 130
            if record["status"] != "ok":
                code = 1
    except KeyboardInterrupt:
        print("\n[bench] stopped", flush=True)
        return 130
    print(f"[bench] wrote {results_path}", flush=True)
    return code


# --- command line --------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    prompt_ids = tuple(PROMPTS)
    prompts_help = f"comma-separated prompt ids ({', '.join(prompt_ids)})"
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument(
        "--prompts",
        type=id_list(prompt_ids),
        default=list(prompt_ids),
        help=prompts_help,
    )
    common.add_argument(
        "--steps",
        type=positive_int,
        default=None,
        help="override every model's default step count (smoke tests)",
    )
    common.add_argument("--width", type=int, default=SIZE)
    common.add_argument("--height", type=int, default=SIZE)
    common.add_argument("--seed", type=int, default=SEED)
    common.add_argument(
        "--device", choices=["auto", "cuda", "mps", "cpu"], default="auto"
    )
    common.add_argument(
        "--online",
        action="store_true",
        help="allow Hugging Face Hub requests while loading (default: local cache "
        "only, so the load time has no network in it)",
    )
    common.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)

    parser = argparse.ArgumentParser(
        description="Benchmark local image models (see the module docstring)"
    )
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser(
        "run",
        parents=[common],
        help="measure one generate_image.py preset in this process",
    )
    run.add_argument(
        "--model", required=True, help=f"preset name ({', '.join(DIFFUSERS_MODELS)})"
    )
    every = sub.add_parser(
        "all",
        parents=[common],
        help="measure each model in its own process under /usr/bin/time -l and "
        "merge results.json",
    )
    every.add_argument(
        "--models",
        type=id_list(),
        default=list(MODEL_ORDER),
        help=f"comma-separated, run in this order (default: {','.join(MODEL_ORDER)})",
    )
    every.add_argument(
        "--swap-interval",
        type=float,
        default=2.0,
        help="seconds between sysctl vm.swapusage samples",
    )
    every.add_argument(
        "--cooldown",
        type=float,
        default=10.0,
        help="seconds to wait between models so memory settles",
    )
    pre = sub.add_parser(
        "preflight",
        help="print the prompt set and check generate_image.py's contract (JSON)",
    )
    pre.add_argument(
        "--prompts",
        type=id_list(prompt_ids),
        default=list(prompt_ids),
        help=prompts_help,
    )
    return parser


def cmd_run(opts: argparse.Namespace) -> int:
    if opts.model in EXTERNAL_MODELS:
        raise SystemExit(
            f"[error] {opts.model} runs an outside command; measure it with "
            f"`bench.py all --models {opts.model}`"
        )
    # huggingface_hub reads this when it is imported, so set it before the import
    if not opts.online:
        os.environ["HF_HUB_OFFLINE"] = "1"
    import generate_image

    record = run_model(generate_image, opts)
    return 0 if record["status"] == "ok" else 1


def main(argv: list[str] | None = None) -> int:
    opts = build_parser().parse_args(argv)
    if opts.command == "preflight":
        import generate_image

        print(json.dumps(preflight(generate_image, opts.prompts), ensure_ascii=False))
        return 0
    check_size(opts.width, opts.height)
    opts.out_dir = Path(opts.out_dir).resolve()
    if opts.command == "run":
        return cmd_run(opts)
    return run_all(opts)


if __name__ == "__main__":
    sys.exit(main())
