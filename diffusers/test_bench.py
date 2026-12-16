"""Self-check for bench.py with fake pipelines and fake system output - no model is
loaded. Run: .venv/bin/python test_bench.py"""

import argparse
import contextlib
import inspect
import io
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest import mock

import bench
import torch
from bench import (
    GB,
    MODEL_ORDER,
    PROMPTS,
    ExternalModel,
    ProcessStats,
    StepTimer,
    SwapSampler,
    build_parser,
    component_weight_bytes,
    fill_command,
    measure_process,
    median_of,
    missing_contract,
    parse_mflux,
    parse_swap_used,
    parse_time_report,
    parse_tqdm,
    preflight,
    run_all,
    run_model,
)
from PIL import Image
from PIL.PngImagePlugin import PngInfo

# --- what importing bench.py pulls in --------------------------------------------

# Importing bench.py must not load torch or the Hugging Face libraries:
# - `run` sets HF_HUB_OFFLINE before it imports generate_image, and huggingface_hub
#   reads it only once, at its own import
# - the `all` parent would otherwise hold torch in memory beside every model it
#   measures
probe = (
    "import sys, bench; "
    "print(','.join(m for m in ('torch', 'diffusers', 'transformers', "
    "'huggingface_hub') if m in sys.modules))"
)
loaded = subprocess.run(
    [sys.executable, "-c", probe],
    cwd=bench.HERE,
    capture_output=True,
    text=True,
    check=True,
).stdout.strip()
assert loaded == "", loaded

# --- the prompt set --------------------------------------------------------------

# fixed ids in the page's order, and no glued words or doubled spaces from the
# implicit string concatenation
assert list(PROMPTS) == ["portrait", "text", "layout"]
for _task, text in PROMPTS.values():
    assert text is None or ("  " not in text and text == text.strip()), text
assert '"FRESH BREAD DAILY"' in str(PROMPTS["text"][1])
assert "edge of the frame." in str(PROMPTS["text"][1])
assert "yellow pencil lies horizontally" in str(PROMPTS["layout"][1])

# --- /usr/bin/time -l and sysctl parsing -------------------------------------------

# captured from `/usr/bin/time -l -o FILE /bin/echo hi` on the M1 Max
TIME_REPORT = """\
        0.00 real         0.00 user         0.00 sys
              983040  maximum resident set size
                   0  average shared memory size
                 209  page reclaims
                   0  swaps
            11684722  instructions retired
             6637718  cycles elapsed
             1032408  peak memory footprint
"""
assert parse_time_report(TIME_REPORT) == {"max_rss": 983040, "peak_footprint": 1032408}
assert parse_time_report("time: /nope: No such file or directory\n") == {}

swap = "total = 4096.00M  used = 2577.38M  free = 1518.62M  (encrypted)"
assert parse_swap_used(swap) == int(2577.38 * 2**20)
assert parse_swap_used(
    "vm.swapusage: total = 8.00G  used = 1.50G  free = 6.50G"
) == int(1.5 * GB)
assert parse_swap_used("total = 0.00M  used = 0.00M  free = 0.00M") == 0
assert parse_swap_used("garbage") is None


def sampler_over(values: list[int | None]) -> SwapSampler:
    """A SwapSampler that reads `values` in order: one read on entry, one per
    manual sample(), one on exit. interval=0 keeps the thread out of it."""
    feed = iter(values)
    sampler = SwapSampler(lambda: next(feed), interval=0)
    with sampler:
        for _ in values[2:]:
            sampler.sample()
    return sampler


# growth is measured from the start to the highest sample, even if swap later shrinks
s = sampler_over([100, 300, 200])
assert (s.start, s.peak, s.end, s.delta) == (100, 300, 200, 200)
assert sampler_over([500, 400, 450]).delta == 0
assert sampler_over([None, None]).delta is None
assert sampler_over([None, 7, 9]).start == 7

# the background thread samples while the block runs
reads: list[int] = []
with SwapSampler(lambda: reads.append(1) or len(reads), interval=0.01) as live:
    while len(reads) < 4:
        pass
assert live.peak is not None and live.peak >= 4 and live.start == 1

# --- tqdm progress bars from outside commands --------------------------------------

out = (
    "Loading checkpoint shards: 100%|##########| 5/5 [00:03<00:00,  1.50it/s]\n"
    "  0%|          | 0/4 [00:00<?, ?it/s]\r 25%|##5       | 1/4 [00:05<00:15,  5.00s/it]"
    "\r100%|##########| 4/4 [00:21<00:00,  5.30s/it]\n"
    "Decoding: 100%|##########| 1/1 [00:02<00:00,  2.00s/it]\n"
)
# the 4-step bar wins over the later 1-step one; 21s is long enough to divide
bar = parse_tqdm(out, 4)
assert bar is not None and (bar.total, bar.elapsed) == (4, 21)
assert bar.updates == ((0, 0), (1, 5), (4, 21))
assert bar.step_sec() == 5.25 and bar.first_step_sec == 5.0
# without a step count, the last finished bar
last = parse_tqdm(out)
assert last is not None and last.total == 1 and last.step_sec() == 2.0
# a short run: whole-second elapsed is too coarse, use the rate (it/s inverted)
short = parse_tqdm("100%|#| 4/4 [00:03<00:00,  1.25it/s]", 4)
assert short is not None and short.step_sec() == 0.8
long = parse_tqdm("100%|#| 9/9 [1:00:09<00:00, 401.0s/it]", 9)
assert long is not None and long.step_sec() == 401.0
assert parse_tqdm(" 50%|#| 2/4 [00:30<00:30, 15.0s/it]", 4) is None
assert parse_tqdm("no progress bar here") is None

# mflux reads the transformer from disk during the first step, so the step time
# comes from the steps after it; tqdm redraws the finished bar once more on close
redraws = [(1, 12), (2, 17), (3, 22), (4, 27), (5, 32), (6, 37), (7, 42), (8, 47)]
mflux_out = "  0%|          | 0/8 [00:00<?, ?it/s]" + "".join(
    f"\r{n * 100 // 8:3d}%|#| {n}/8 [00:{e:02d}<00:10,  5.00s/it]" for n, e in redraws
)
mflux_out += "\r100%|#| 8/8 [00:47<00:00,  5.00s/it]\nPeak MLX memory: 14.83 GB\n"
bar = parse_tqdm(mflux_out, 8)
assert bar is not None and bar.elapsed == 47 and len(bar.updates) == 10
assert bar.first_step_sec == 12.0
assert bar.step_sec(skip_first=True) == 5.0  # (47 - 12) / 7
assert bar.step_sec() == 5.88  # the first step's loading spread over all eight
# a later run in the same output is a new bar: the count drops back to 0
again = parse_tqdm(mflux_out + mflux_out.replace("00:47", "00:50"), 8)
assert again is not None and again.elapsed == 50
# without a redraw at step 1, from the first one after it; nothing after it: None
gap = parse_tqdm("0/8 [00:00<?, ?it/s]\r2/8 [00:17<, 8.0s/it]\r8/8 [00:47<, 5.0s/it]")
assert gap is not None and gap.first_step_sec is None
assert gap.step_sec(skip_first=True) == 5.0  # (47 - 17) / 6
one = parse_tqdm("0/1 [00:00<?, ?it/s]\r1/1 [00:20<00:00, 20.00s/it]", 1)
assert one is not None and one.step_sec(skip_first=True) is None

# mflux's own figures: the peak it prints and --make-conf's generation time
with tempfile.TemporaryDirectory() as tmp:
    image = Path(tmp) / "x.png"
    assert parse_mflux("no figures", image) == {
        "mlxPeakBytes": None,
        "generateSec": None,
    }
    (Path(tmp) / "x.metadata.json").write_text('{"generation_time_seconds": 41.237}')
    assert parse_mflux(mflux_out, image) == {
        "mlxPeakBytes": 14_830_000_000,
        "generateSec": 41.24,
    }

# --- external command templates ----------------------------------------------------

tricky = 'a sign that reads "OPEN {seed}" in {braces}'
cmd = fill_command(
    (
        "~/bin/gen",
        "--prompt",
        "{prompt}",
        "--size",
        "{width}x{height}",
        "-o",
        "{output}",
    ),
    prompt=tricky,
    width=1024,
    height=768,
    output=Path("/tmp/x.png"),
    seed=42,
)
# one argv element per template element, the prompt untouched (no shell, no second
# substitution of the {seed} inside it), unknown placeholders left alone
assert cmd == [
    str(Path.home() / "bin/gen"),
    "--prompt",
    tricky,
    "--size",
    "1024x768",
    "-o",
    "/tmp/x.png",
]

# --- medians -----------------------------------------------------------------------

images: list[dict[str, Any]] = [
    {"warmup": True, "imageSec": 50.0},
    {"warmup": False, "imageSec": 10.0},
    {"warmup": False, "imageSec": 12.0},
]
assert median_of(images, "imageSec") == (11.0, True)
assert median_of(images[:1], "imageSec") == (50.0, False)
assert median_of([], "imageSec") == (None, False)
assert median_of([{"warmup": False, "stepSec": None}], "stepSec") == (None, False)

# --- fakes standing in for torch pipelines -----------------------------------------


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class TinyDenoiser(torch.nn.Module):
    """Each forward call costs 1s on the fake clock; the very first costs 2s more
    (MPS warm-up)."""

    def __init__(self, clock: FakeClock) -> None:
        super().__init__()
        self.clock = clock
        self.warm = False
        self.proj = torch.nn.Linear(4, 4)  # 16 + 4 float32 = 80 bytes
        self.register_buffer("scale", torch.zeros(3, dtype=torch.float16))  # 6 bytes

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        self.clock.advance(1.0 if self.warm else 3.0)
        self.warm = True
        return self.proj(x)


class TinyVae(torch.nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.proj = torch.nn.Linear(2, 2, bias=False)  # 4 float32 = 16 bytes


class FakeScheduler:
    def step(self, noise_pred: Any, t: Any, latents: Any, return_dict: bool = False):
        """The real schedulers' step(); pipelines inspect its signature."""
        return (latents,)


class FakePipe:
    def __init__(self, clock: FakeClock, scheduler: bool = True) -> None:
        self.clock = clock
        self.denoiser = TinyDenoiser(clock)
        self.components: dict[str, Any] = {
            "transformer": self.denoiser,
            "text_encoder": self.denoiser,  # shares every tensor: counted once
            "vae": TinyVae(),
            "tokenizer": object(),
        }
        if scheduler:
            self.components["scheduler"] = FakeScheduler()
        self.moved_to: list[Any] = []

    def to(self, device: Any) -> "FakePipe":
        self.moved_to.append(device)
        self.clock.advance(2.0)
        return self


def denoise(pipe: FakePipe, steps: int) -> None:
    """Lumina-2's loop with cfg_trunc_ratio 0.25: CFG (a second denoiser call) only
    in the first quarter of the steps, then one call per step."""
    x = torch.zeros(1, 4)
    scheduler = pipe.components.get("scheduler")
    for step in range(steps):
        pipe.denoiser(x)
        if (step + 1) / steps <= 0.25:
            pipe.denoiser(x)
        if scheduler is not None:
            scheduler.step(None, step, x)


# --- StepTimer ---------------------------------------------------------------------

clock = FakeClock()
pipe = FakePipe(clock)
sched = pipe.components["scheduler"]
synced: list[int] = []
memory = iter(range(100, 10_000, 100))
timer = StepTimer(
    pipe.denoiser,
    sync=lambda: synced.append(1),
    clock=clock,
    memory=lambda: next(memory),
    scheduler=sched,
)
# the wrapper must not change what pipelines see when they inspect scheduler.step
params = list(inspect.signature(sched.step).parameters)
assert params == ["noise_pred", "t", "latents", "return_dict"], params

clock.advance(5.0)  # text encoding before the loop is not part of the span
denoise(pipe, 4)
clock.advance(5.0)  # neither is VAE decoding after it
# 5 calls (CFG on step 1 only), 3 + 1 + 1 + 1 + 1 = 7s, divided by the 4 steps
assert (timer.calls, timer.scheduler_steps) == (5, 4)
assert timer.denoise_sec == 7.0 and timer.step_sec(4) == 1.75
# one sync before the first call, one after every call
assert len(synced) == 1 + 5
assert timer.peak_memory == 500

timer.reset()
denoise(pipe, 8)  # CFG on steps 1-2: 10 calls of 1s over 8 steps
assert (timer.calls, timer.scheduler_steps, timer.denoise_sec) == (10, 8, 10.0)
assert timer.step_sec(8) == 1.25
# the configured count is only a fallback when the scheduler was counted
assert timer.step_sec(999) == 1.25

timer.remove()
assert "step" not in vars(sched)  # the class method shows through again
before = clock.now
pipe.denoiser(torch.zeros(1, 4))
assert timer.calls == 10 and timer.end is not None and timer.end < clock.now
assert clock.now == before + 1.0

# no scheduler to count: the configured step count is used
pipe2 = FakePipe(FakeClock(), scheduler=False)
timer2 = StepTimer(pipe2.denoiser, clock=pipe2.clock)
denoise(pipe2, 4)
assert timer2.scheduler_steps == 0 and timer2.step_sec(4) == 7.0 / 4
assert timer2.step_sec(None) is None
timer2.remove()
timer2.reset()
assert timer2.denoise_sec is None and timer2.step_sec(4) is None

# a scheduler whose step is an instance attribute gets that same object back
own = SimpleNamespace()
own.step = lambda *a, **k: None
original = own.step
timer3 = StepTimer(torch.nn.Identity(), scheduler=own)
own.step()
assert timer3.scheduler_steps == 1
timer3.remove()
assert own.step is original

# --- weight bytes ------------------------------------------------------------------

sizes = component_weight_bytes(FakePipe(FakeClock()))
assert sizes == {"transformer": 86, "text_encoder": 0, "vae": 16}, sizes
assert component_weight_bytes(torch.nn.Linear(2, 2, bias=False)) == {"pipeline": 16}
assert component_weight_bytes(object()) == {}

# --- run_model with a fake generate_image module -----------------------------------


def fake_generate_image_module(
    clock: FakeClock, pipes: list[FakePipe], interrupt_at: int | None = None
) -> SimpleNamespace:
    seen_argv: list[list[str]] = []
    calls = {"generate": 0}

    def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
        assert argv is not None
        seen_argv.append(list(argv))
        p = argparse.ArgumentParser()
        p.add_argument("--model")
        p.add_argument("--seed", type=int)
        p.add_argument("--width", type=int)
        p.add_argument("--height", type=int)
        p.add_argument("--steps", type=int, default=argparse.SUPPRESS)
        return p.parse_args(argv)

    def apply_model_defaults(args: argparse.Namespace) -> argparse.Namespace:
        args.kind = args.model
        args.model = "Fake/Repo-" + args.kind
        if "steps" not in args:
            args.steps = 8
        args.guidance = 4.0
        return args

    def load_pipeline(kind: str, model: str, dtype: torch.dtype) -> FakePipe:
        assert (kind, model, dtype) == ("lumina2", "Fake/Repo-lumina2", torch.float32)
        clock.advance(30.0)
        pipes.append(FakePipe(clock))
        return pipes[-1]

    def generate_image(
        pipe: FakePipe, prompt: str, args: argparse.Namespace, seed: int
    ) -> tuple[Image.Image, float]:
        calls["generate"] += 1
        if calls["generate"] == interrupt_at:
            raise KeyboardInterrupt
        assert seed == 42 and "{" not in prompt, prompt
        start = clock.now
        clock.advance(0.5)
        denoise(pipe, args.steps)
        clock.advance(0.5)
        return Image.new("RGB", (16, 16), "white"), clock.now - start

    return SimpleNamespace(
        parse_args=parse_args,
        apply_model_defaults=apply_model_defaults,
        resolve_device=lambda device: torch.device("cpu"),
        resolve_dtype=lambda device, kind: torch.float32,
        load_pipeline=load_pipeline,
        generate_image=generate_image,
        denoiser=lambda pipe: pipe.denoiser,
        expand_prompt=lambda text: text.replace("{realism}", "Shot on film."),
        MODELS={"lumina2": None, "z-image-turbo": None},
        GOOD_EXAMPLE="A quiet portrait. {realism}",
        seen_argv=seen_argv,
    )


def run_opts(tmp: str, *argv: str) -> argparse.Namespace:
    return build_parser().parse_args(
        ["run", "--model", "lumina2", "--device", "cpu", "--out-dir", tmp, *argv]
    )


# preflight: the prompts as the models get them, the presets, what is missing
gi = fake_generate_image_module(FakeClock(), [])
info = preflight(gi, ["portrait", "layout"])
assert info["missing"] == [] and info["models"] == ["lumina2", "z-image-turbo"]
assert [p["id"] for p in info["prompts"]] == ["portrait", "layout"]
assert info["prompts"][0]["text"] == "A quiet portrait. {realism}"
assert info["prompts"][0]["expanded"] == "A quiet portrait. Shot on film."
assert info["prompts"][1]["task"] == "multi-object layout"
del gi.GOOD_EXAMPLE
info = preflight(gi, ["portrait"])
assert info["missing"] == ["GOOD_EXAMPLE"] and info["prompts"] == []

with tempfile.TemporaryDirectory() as tmp:
    clock = FakeClock()
    pipes: list[FakePipe] = []
    gi = fake_generate_image_module(clock, pipes)
    with contextlib.redirect_stdout(io.StringIO()):
        record = run_model(gi, run_opts(tmp, "--steps", "4"), clock=clock)

    # generate_image.py got the fixed seed and size, and --steps only when given
    assert gi.seen_argv == [
        ["--model", "lumina2", "--seed", "42", "--width", "1024", "--height", "1024"]
        + ["--steps", "4"]
    ]
    assert pipes[0].moved_to == [torch.device("cpu")]
    assert record == json.loads((Path(tmp) / "lumina2.json").read_text())
    assert record["status"] == "ok" and record["error"] is None
    assert (record["runtime"], record["precision"], record["device"]) == (
        "diffusers",
        "float32",
        "cpu",
    )
    assert (record["repo"], record["steps"], record["guidance"]) == (
        "Fake/Repo-lumina2",
        4,
        4.0,
    )
    assert (record["seed"], record["width"], record["height"]) == (42, 1024, 1024)
    assert record["overrides"] is True  # --steps changed the defaults
    # load_pipeline (30s) through pipe.to (2s)
    assert record["loadSec"] == 32.0
    assert record["detail"]["weightsBytes"] == {
        "transformer": 86,
        "text_encoder": 0,
        "vae": 16,
    }
    assert record["weightsGb"] == round(102 / GB, 2)
    assert record["detail"]["denoiser"] == "TinyDenoiser"
    assert record["detail"]["scheduler"] == "FakeScheduler"
    assert record["detail"]["packages"]["torch"] == torch.__version__.split("+")[0]
    assert "hubOnline" not in record["detail"]  # offline unless --online

    # per image: 0.5s encode + denoise + 0.5s decode; the first denoiser call of the
    # process costs 2s more. 4 steps, CFG on the first: 5 calls
    shots = record["images"]
    assert [i["prompt"] for i in shots] == ["portrait", "text", "layout"]
    assert [i["warmup"] for i in shots] == [True, False, False]
    assert [i["denoiseSec"] for i in shots] == [7.0, 5.0, 5.0]
    assert [i["stepSec"] for i in shots] == [1.75, 1.25, 1.25]
    assert [i["imageSec"] for i in shots] == [8.0, 6.0, 6.0]
    assert {(i["steps"], i["schedulerSteps"], i["denoiserCalls"]) for i in shots} == {
        (4, 4, 5)
    }
    # medians leave the warm-up image out
    assert (record["imageSec"], record["stepSec"]) == (6.0, 1.25)
    assert record["medianExcludesWarmup"] is True
    # the process-level figures are filled in by `all`, not by `run`
    assert record["peakGb"] is None and record["swapDeltaGb"] is None

    # hooks are gone afterwards: another call no longer moves the timer
    sched = pipes[0].components["scheduler"]
    assert "step" not in vars(sched)

    # images carry their settings, and the portrait prompt got its marker expanded
    with Image.open(Path(tmp) / "lumina2_portrait.png") as im:
        text = dict(getattr(im, "text", {}))
    assert text["prompt"] == "A quiet portrait. Shot on film."
    assert text["prompt_raw"] == "A quiet portrait. {realism}"
    assert (text["bench_model"], text["bench_prompt_id"]) == ("lumina2", "portrait")
    assert (text["seed"], text["steps"], text["dtype"]) == ("42", "4", "float32")
    assert text["step_time_s"] == "1.75" and text["gen_time_s"] == "8.0"
    assert text["guidance"] == "4.0"
    assert {p.name for p in Path(tmp).glob("*.png")} == {
        "lumina2_portrait.png",
        "lumina2_text.png",
        "lumina2_layout.png",
    }

    # model defaults when nothing is overridden, and a subset of prompts. A preset
    # in NO_GUIDANCE (FLUX 3 Klein) records no guidance rather than an unused value
    clock = FakeClock()
    gi = fake_generate_image_module(clock, [])
    gi.NO_GUIDANCE = frozenset({"lumina2"})
    with contextlib.redirect_stdout(io.StringIO()):
        record = run_model(
            gi, run_opts(tmp, "--prompts", "text", "--online"), clock=clock
        )
    assert gi.seen_argv[0][-2:] == ["--height", "1024"]  # no --steps
    assert record["detail"]["hubOnline"] is True
    assert record["steps"] == 8 and record["overrides"] is False
    assert record["guidance"] is None
    with Image.open(Path(tmp) / "lumina2_text.png") as im:
        assert "guidance" not in getattr(im, "text", {})
    assert [i["prompt"] for i in record["images"]] == ["text"]
    # a lone image is both the warm-up and the median
    assert record["imageSec"] == record["images"][0]["imageSec"]
    assert record["medianExcludesWarmup"] is False

# Ctrl+C: what was done stays recorded, the exit code is 130, hooks come off
with tempfile.TemporaryDirectory() as tmp:
    pipes = []
    gi = fake_generate_image_module(FakeClock(), pipes, interrupt_at=2)
    with contextlib.redirect_stdout(io.StringIO()):
        try:
            run_model(gi, run_opts(tmp), clock=FakeClock())
        except SystemExit as e:
            assert e.code == 130
        else:
            raise AssertionError("no SystemExit")
    saved = json.loads((Path(tmp) / "lumina2.json").read_text())
    assert saved["status"] == "interrupted" and len(saved["images"]) == 1
    assert "step" not in vars(pipes[0].components["scheduler"])

# a load error is recorded for `all` to report, then raised as usual
with tempfile.TemporaryDirectory() as tmp:
    gi = fake_generate_image_module(FakeClock(), [])

    def not_cached(kind: str, model: str, dtype: torch.dtype) -> None:
        raise OSError("Fake/Repo-lumina2 is not in the local cache")

    gi.load_pipeline = not_cached
    with contextlib.redirect_stdout(io.StringIO()):
        try:
            run_model(gi, run_opts(tmp), clock=FakeClock())
        except OSError:
            pass
        else:
            raise AssertionError("no OSError")
    saved = json.loads((Path(tmp) / "lumina2.json").read_text())
    assert saved["status"] == "failed"
    assert saved["error"] == "OSError: Fake/Repo-lumina2 is not in the local cache"

# an incomplete generate_image.py is refused before anything loads
with tempfile.TemporaryDirectory() as tmp:
    gi = fake_generate_image_module(FakeClock(), [])
    del gi.load_pipeline, gi.denoiser
    assert missing_contract(gi) == ["load_pipeline", "denoiser"]
    try:
        run_model(gi, run_opts(tmp), clock=FakeClock())
    except SystemExit as e:
        assert "load_pipeline, denoiser" in str(e), e
    else:
        raise AssertionError("no SystemExit")
    assert not (Path(tmp) / "lumina2.json").exists()

    gi = fake_generate_image_module(FakeClock(), [])
    opts = run_opts(tmp)
    opts.model = "nope"
    try:
        run_model(gi, opts, clock=FakeClock())
    except SystemExit as e:
        assert "unknown model 'nope'" in str(e), e
    else:
        raise AssertionError("no SystemExit")

# --- the command line --------------------------------------------------------------

opts = build_parser().parse_args(["all", "--models", "z-image,lumina2,z-image"])
assert opts.models == ["z-image", "lumina2"]  # de-duplicated, order kept
assert opts.prompts == ["portrait", "text", "layout"] and opts.steps is None
assert (opts.seed, opts.width, opts.height) == (42, 1024, 1024)
assert opts.out_dir == bench.DEFAULT_OUT_DIR and not opts.online
assert build_parser().parse_args(["all"]).models == list(MODEL_ORDER)
for bad in (
    ["run", "--model", "lumina2", "--prompts", "portrait,nope"],
    ["run", "--model", "lumina2", "--steps", "0"],
    ["all", "--models", ","],
):
    with contextlib.redirect_stderr(io.StringIO()):
        try:
            build_parser().parse_args(bad)
        except SystemExit as e:
            assert e.code == 2, bad
        else:
            raise AssertionError(bad)
try:
    bench.check_size(1000, 1024)
except SystemExit as e:
    assert "multiples of 16" in str(e)
else:
    raise AssertionError("1000 accepted")
try:
    bench.cmd_run(build_parser().parse_args(["run", "--model", "qwen-image-2.1-turbo"]))
except SystemExit as e:
    assert "bench.py all --models qwen-image-2.1-turbo" in str(e), e
else:
    raise AssertionError("external model accepted by run")

# the machine description (read-only sysctl/sw_vers calls)
env = bench.environment()
assert set(env) == {"date", "os", "chip", "memoryGb", "python", "packages"}
assert set(env["packages"]) == {"torch", "diffusers", "transformers"}
if sys.platform == "darwin":
    assert env["os"].startswith("macOS ") and env["memoryGb"] and env["chip"]

# --- measure_process against the real /usr/bin/time --------------------------------

if sys.platform == "darwin" and Path(bench.TIME_BIN).exists():
    with tempfile.TemporaryDirectory() as tmp:
        log = Path(tmp) / "x.log"
        echoed = io.BytesIO()
        stats = measure_process(["/bin/echo", "hi"], log, echo=echoed)
        assert stats.returncode == 0 and not stats.interrupted
        assert stats.output == "hi\n" and echoed.getvalue() == b"hi\n"
        assert stats.peak_footprint_bytes and stats.peak_footprint_bytes > 0
        assert stats.max_rss_bytes and stats.max_rss_bytes > 0
        assert stats.wall_sec >= 0
        # the log keeps the output and the time report; the report file is gone
        logged = log.read_text()
        assert logged.startswith("hi\n") and "peak memory footprint" in logged
        assert not (Path(tmp) / "x.log.time").exists()
        stats = measure_process(["/bin/sh", "-c", "exit 3"], log, echo=io.BytesIO())
        assert stats.returncode == 3
        stats = measure_process(["/no/such/cmd"], log, echo=io.BytesIO())
        assert stats.returncode == 127 and "No such file" in stats.output

# --- run_all with fake processes ---------------------------------------------------

EXPANDED = {
    "portrait": "A quiet portrait. Shot on film.",
    "text": "A bakery sign.",
    "layout": "A desk.",
}


def fake_preflight(opts: argparse.Namespace) -> dict[str, Any]:
    return {
        "prompts": [
            {
                "id": pid,
                "task": PROMPTS[pid][0],
                "text": PROMPTS[pid][1] or "A quiet portrait. {realism}",
                "expanded": EXPANDED[pid],
            }
            for pid in opts.prompts
        ],
        "models": ["lumina2", "z-image-turbo", "z-image", "flux2-klein-4b"],
        "missing": [],
    }


def fake_env() -> dict[str, Any]:
    return {"date": "2000-01-01T00:00:00Z", "chip": "Fake M1", "memoryGb": 32}


def arg_after(cmd: list[str], flag: str) -> str:
    return cmd[cmd.index(flag) + 1]


class FakeProcesses:
    """Stands in for measure_process: writes what the real child would have written.
    `plan` maps a model to what its process does: ok, fail, crash, interrupt."""

    def __init__(self, plan: dict[str, str]) -> None:
        self.plan = plan
        self.commands: list[list[str]] = []
        self.envs: list[dict[str, str] | None] = []

    def __call__(
        self, cmd: list[str], log_path: Path, *, env: dict[str, str] | None = None
    ) -> ProcessStats:
        self.commands.append(list(cmd))
        self.envs.append(env)
        with log_path.open("a") as log:
            log.write("child output\n")
        if cmd[1].endswith("bench.py"):
            return self.diffusers(cmd)
        return self.external(cmd)

    def diffusers(self, cmd: list[str]) -> ProcessStats:
        assert cmd[0] == sys.executable and cmd[2] == "run"
        kind, out_dir = arg_after(cmd, "--model"), Path(arg_after(cmd, "--out-dir"))
        what = self.plan.get(kind, "ok")
        if what == "crash":  # killed before writing anything (e.g. out of memory)
            return ProcessStats(-9, 3.0, 30 * GB, 2 * GB, "Killed: 9\n")
        opts = build_parser().parse_args(cmd[2:])
        record = bench.base_record(
            kind,
            opts,
            runtime="diffusers",
            precision="bfloat16",
            device="mps",
            steps=9,
            guidance=0.0,
            loadSec=25.0,
            weightsGb=20.5,
        )
        record["images"] = [
            {"prompt": p, "warmup": i == 0, "imageSec": 170.0 + i, "stepSec": 19.0}
            for i, p in enumerate(opts.prompts)
        ]
        bench.summarize(record)
        if what == "fail":
            record.update(status="failed", error="OSError: not cached")
            rc = 1
        elif what == "interrupt":
            record.update(status="interrupted", error="stopped with Ctrl+C")
            rc = 130
        else:
            record["status"] = "ok"
            rc = 0
        bench.write_json(out_dir / f"{kind}.json", record)
        return ProcessStats(rc, 600.0, 29 * GB, 3 * GB, "loading...\n")

    def external(self, cmd: list[str]) -> ProcessStats:
        """Like mflux: an image with its own text and EXIF, a metadata sidecar,
        a tqdm bar whose first step is slow (weights read from disk), the peak."""
        output = Path(arg_after(cmd, "--output"))
        sidecar = output.with_suffix(".metadata.json")
        # what an earlier run left was cleared first
        assert not output.exists() and not sidecar.exists(), output
        info = PngInfo()
        info.add_text("tool", "fake-mflux")
        exif = Image.Exif()
        exif[0x010E] = "fake-mflux settings"  # ImageDescription
        Image.new("RGB", (8, 8)).save(output, pnginfo=info, exif=exif)
        sidecar.write_text(json.dumps({"generation_time_seconds": 30.456}))
        out = (
            "  0%|          | 0/4 [00:00<?, ?it/s]"
            "\r 25%|##5       | 1/4 [00:09<00:27,  9.00s/it]"
            "\r100%|##########| 4/4 [00:24<00:00,  5.10s/it]\n"
            "Peak MLX memory: 12.50 GB\n"
        )
        return ProcessStats(0, 40.0, 12 * GB, 11 * GB, out)


# the real Qwen entry: pre-quantized pack, guidance exactly 1, the installed
# executable rather than a launcher, mflux's own figures parsed
real = bench.EXTERNAL_MODELS["qwen-image-2.1-turbo"]
assert (real.steps, real.guidance, real.lazy_first_step) == (8, 1.0, True)
assert real.parse_output is parse_mflux
filled = fill_command(
    real.command,
    prompt="p",
    seed=42,
    steps=8,
    guidance=1.0,
    width=1024,
    height=1024,
    output="/o.png",
)
assert filled[0] == str(Path.home() / ".local/bin/mflux-generate-qwen-2.1")
assert arg_after(filled, "--model") == real.repo
assert arg_after(filled, "--guidance") == "1" and arg_after(filled, "--steps") == "8"
assert arg_after(filled, "--output") == "/o.png" and "--make-conf" in filled
assert "--quantize" not in filled and "--compute-precision" not in filled
assert "{" not in " ".join(filled)


# swap in use (GB) per read: one read when a model starts and one when it ends
swap_reads = iter(x * GB for x in [1, 3, 3, 5, 6, 6, 6, 6])

with tempfile.TemporaryDirectory() as tmp:
    results_path = Path(tmp) / "results.json"
    # an earlier run measured lumina2 and wrote the text prompt
    earlier = {
        "schema": 1,
        "env": {"chip": "old"},
        "prompts": [{"id": "text", "task": "text rendering", "text": "old"}],
        "results": [{"id": "lumina2", "status": "ok", "loadSec": 30.0}],
    }
    results_path.write_text(json.dumps(earlier))
    # a stale record must not pass for the crashed run
    stale = {"id": "flux2-klein-4b", "status": "ok"}
    (Path(tmp) / "flux2-klein-4b.json").write_text(json.dumps(stale))

    # an executable that is never run (measure is faked) but must exist
    stub = Path(tmp) / "bin" / "mflux-generate"
    stub.parent.mkdir()
    stub.write_text("#!/bin/sh\nexit 1\n")
    stub.chmod(0o755)
    # stale files from an earlier run, which must be cleared before it runs again
    (Path(tmp) / "qwen-image-2.1-turbo_layout.png").write_bytes(b"old")
    (Path(tmp) / "qwen-image-2.1-turbo_layout.metadata.json").write_text("{}")
    qwen = ExternalModel(
        runtime="mflux",
        precision="4-bit MLX",
        repo="Fake/Qwen",
        steps=4,
        guidance=1.0,
        lazy_first_step=True,
        parse_output=parse_mflux,
        command=(
            str(stub),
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
            "--output",
            "{output}",
        ),
        weights_glob=f"{tmp}/weights/**/*.safetensors",
    )
    (Path(tmp) / "weights" / "sub").mkdir(parents=True)
    (Path(tmp) / "weights" / "a.safetensors").write_bytes(b"x" * 1000)
    (Path(tmp) / "weights" / "sub" / "b.safetensors").write_bytes(b"x" * 24)
    (Path(tmp) / "weights" / "c.json").write_bytes(b"x" * 99)

    procs = FakeProcesses({"z-image": "fail", "flux2-klein-4b": "crash"})
    slept: list[float] = []
    opts = build_parser().parse_args(
        ["all", "--models", "z-image-turbo,qwen-image-2.1-turbo,z-image,flux2-klein-4b"]
        + ["--out-dir", tmp, "--swap-interval", "0"]
    )
    with (
        mock.patch.dict(bench.EXTERNAL_MODELS, {"qwen-image-2.1-turbo": qwen}),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        code = run_all(
            opts,
            measure=procs,
            read_swap=lambda: next(swap_reads),
            preflight_info=fake_preflight,
            env_info=fake_env,
            sleep=slept.append,
        )
    # two models failed, so not everything was measured
    assert code == 1
    assert slept == [10.0, 10.0, 10.0]  # between models, not before the first

    results = json.loads(results_path.read_text())
    assert results["schema"] == 1 and results["env"]["chip"] == "Fake M1"
    assert results["env"]["date"] != "2000-01-01T00:00:00Z"  # stamped at each write
    # every prompt, in the page's order, the new text prompt replacing the old one
    assert [p["id"] for p in results["prompts"]] == ["portrait", "text", "layout"]
    assert results["prompts"][1]["expanded"] == "A bakery sign."
    # rows in MODEL_ORDER, lumina2 from the earlier run kept as it was
    rows = {r["id"]: r for r in results["results"]}
    assert [r["id"] for r in results["results"]] == [
        "qwen-image-2.1-turbo",
        "z-image-turbo",
        "flux2-klein-4b",
        "z-image",
        "lumina2",
    ]
    assert rows["lumina2"] == earlier["results"][0]

    # a diffusers model: its own record plus the process figures
    zt = rows["z-image-turbo"]
    assert zt["status"] == "ok" and zt["error"] is None
    assert (zt["loadSec"], zt["stepSec"], zt["imageSec"]) == (25.0, 19.0, 171.5)
    assert (zt["weightsGb"], zt["peakGb"], zt["swapDeltaGb"]) == (20.5, 29.0, 2.0)
    assert zt["detail"]["peakFootprintBytes"] == 29 * GB
    assert zt["detail"]["maxRssBytes"] == 3 * GB
    assert (zt["detail"]["swapStartBytes"], zt["detail"]["swapPeakBytes"]) == (
        1 * GB,
        3 * GB,
    )
    assert zt["detail"]["log"] == "z-image-turbo.log"
    assert zt["detail"]["returncode"] == 0 and zt["detail"]["wallSec"] == 600.0

    cmd = procs.commands[0]
    assert cmd[:3] == [sys.executable, str(bench.HERE / "bench.py"), "run"]
    assert arg_after(cmd, "--model") == "z-image-turbo"
    assert arg_after(cmd, "--out-dir") == str(Path(tmp).resolve())
    assert arg_after(cmd, "--prompts") == "portrait,text,layout"
    assert arg_after(cmd, "--seed") == "42" and arg_after(cmd, "--device") == "auto"
    assert "--steps" not in cmd and "--online" not in cmd
    env = procs.envs[0] or {}
    assert env["HF_HUB_OFFLINE"] == "1" and env["PYTHONUNBUFFERED"] == "1"
    assert "child output" in (Path(tmp) / "z-image-turbo.log").read_text()

    # the outside command: one process per prompt, the filled template verbatim
    qw = rows["qwen-image-2.1-turbo"]
    assert qw["status"] == "ok", qw
    ext_cmds = procs.commands[1:4]
    assert ext_cmds[0] == [
        str(stub),
        "--prompt",
        "A quiet portrait. Shot on film.",
        "--seed",
        "42",
        "--steps",
        "4",
        "--width",
        "1024",
        "--height",
        "1024",
        "--output",
        str(Path(tmp).resolve() / "qwen-image-2.1-turbo_portrait.png"),
    ]
    assert [arg_after(c, "--prompt") for c in ext_cmds] == list(EXPANDED.values())
    assert (qw["runtime"], qw["precision"], qw["repo"]) == (
        "mflux",
        "4-bit MLX",
        "Fake/Qwen",
    )
    assert (qw["steps"], qw["guidance"], qw["device"]) == (4, 1.0, "gpu")
    assert qw["loadSec"] is None and qw["imageIncludesLoad"] is True
    assert [i["imageSec"] for i in qw["images"]] == [40.0, 40.0, 40.0]
    # steps after the first: (24 - 9) / 3
    assert qw["imageSec"] == 40.0 and qw["stepSec"] == 5.0
    assert qw["generateSec"] == 30.46
    shot = qw["images"][0]
    assert (shot["firstStepSec"], shot["denoiseSec"], shot["generateSec"]) == (
        9.0,
        24.0,
        30.46,
    )
    assert shot["mlxPeakBytes"] == 12_500_000_000
    assert qw["detail"]["mlxPeakBytes"] == 12_500_000_000
    assert qw["peakGb"] == 12.0 and qw["detail"]["maxRssBytes"] == 11 * GB
    assert qw["detail"]["wallSec"] == 120.0  # three processes
    assert qw["swapDeltaGb"] == 2.0  # 3GB at its start, 5GB at its end
    # the safetensors under the glob, not the json beside them
    assert qw["weightsGb"] == round(1024 / GB, 2)
    assert qw["detail"]["weightsBytes"] == {"files": 1024}
    with Image.open(Path(tmp) / "qwen-image-2.1-turbo_text.png") as im:
        text = dict(getattr(im, "text", {}))
        exif = im.getexif()
    # what the tool stored itself is kept, bench's settings are added
    assert text["tool"] == "fake-mflux"
    assert exif[0x010E] == "fake-mflux settings"
    assert (text["bench_prompt_id"], text["prompt"]) == ("text", "A bakery sign.")
    assert (text["runtime"], text["step_time_s"]) == ("mflux", "5.00")
    assert (Path(tmp) / "qwen-image-2.1-turbo_layout.png").read_bytes() != b"old"

    # a model whose run failed keeps the reason it gave
    zi = rows["z-image"]
    assert zi["status"] == "failed" and zi["error"] == "OSError: not cached"
    assert zi["detail"]["returncode"] == 1

    # a process killed before writing anything: failed (not the stale "ok" record),
    # with its exit code and last output line
    fk = rows["flux2-klein-4b"]
    assert fk["status"] == "failed", fk
    assert fk["error"] == "bench.py run wrote no results (exit code -9: Killed: 9)"
    assert fk["peakGb"] == 30.0 and fk["detail"]["returncode"] == -9

# Ctrl+C in a model stops the whole run with 130 after recording that model
with tempfile.TemporaryDirectory() as tmp:
    procs = FakeProcesses({"z-image": "interrupt"})
    opts = build_parser().parse_args(
        ["all", "--models", "z-image,lumina2", "--out-dir", tmp, "--cooldown", "0"]
        + ["--swap-interval", "0", "--prompts", "text"]
    )
    with contextlib.redirect_stdout(io.StringIO()):
        code = run_all(
            opts,
            measure=procs,
            read_swap=lambda: None,
            preflight_info=fake_preflight,
            env_info=fake_env,
        )
    assert code == 130 and len(procs.commands) == 1
    results = json.loads((Path(tmp) / "results.json").read_text())
    assert [r["id"] for r in results["results"]] == ["z-image"]
    assert results["results"][0]["status"] == "interrupted"
    assert results["results"][0]["swapDeltaGb"] is None  # swap could not be read
    assert [p["id"] for p in results["prompts"]] == ["text"]

# --online reaches the child: no offline switch, and the record says so
with tempfile.TemporaryDirectory() as tmp:
    procs = FakeProcesses({})
    opts = build_parser().parse_args(
        ["all", "--models", "lumina2", "--out-dir", tmp, "--cooldown", "0"]
        + ["--swap-interval", "0", "--prompts", "text", "--online"]
    )
    with contextlib.redirect_stdout(io.StringIO()):
        code = run_all(
            opts,
            measure=procs,
            read_swap=lambda: None,
            preflight_info=fake_preflight,
            env_info=fake_env,
        )
    assert code == 0 and "--online" in procs.commands[0]
    assert "HF_HUB_OFFLINE" not in (procs.envs[0] or {})
    results = json.loads((Path(tmp) / "results.json").read_text())
    assert results["results"][0]["detail"]["hubOnline"] is True

# an outside model without a command is skipped without running anything; an
# unreadable results.json is set aside rather than silently overwritten
with tempfile.TemporaryDirectory() as tmp:
    (Path(tmp) / "results.json").write_text("{not json")
    procs = FakeProcesses({})
    opts = build_parser().parse_args(
        ["all", "--models", "qwen-image-2.1-turbo,lumina2", "--out-dir", tmp]
        + ["--cooldown", "0", "--swap-interval", "0"]
    )
    empty = ExternalModel(runtime="mflux", precision="4-bit MLX")
    with (
        mock.patch.dict(bench.EXTERNAL_MODELS, {"qwen-image-2.1-turbo": empty}),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        code = run_all(
            opts,
            measure=procs,
            read_swap=lambda: None,
            preflight_info=fake_preflight,
            env_info=fake_env,
        )
    assert code == 1
    assert len(procs.commands) == 1 and "lumina2" in procs.commands[0]
    results = json.loads((Path(tmp) / "results.json").read_text())
    qw = results["results"][0]
    assert qw["id"] == "qwen-image-2.1-turbo" and qw["status"] == "skipped"
    assert "EXTERNAL_MODELS['qwen-image-2.1-turbo']" in qw["error"]
    assert results["results"][1]["status"] == "ok"
    assert (Path(tmp) / "results.json.bak").read_text() == "{not json"

# an outside command that is not installed fails before anything runs
with tempfile.TemporaryDirectory() as tmp:
    procs = FakeProcesses({})
    opts = build_parser().parse_args(
        ["all", "--models", "qwen-image-2.1-turbo", "--out-dir", tmp]
        + ["--swap-interval", "0"]
    )
    gone = ExternalModel(
        runtime="mflux", precision="4-bit MLX", steps=8, command=("/no/such/mflux",)
    )
    with (
        mock.patch.dict(bench.EXTERNAL_MODELS, {"qwen-image-2.1-turbo": gone}),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        code = run_all(
            opts,
            measure=procs,
            read_swap=lambda: None,
            preflight_info=fake_preflight,
            env_info=fake_env,
        )
    assert code == 1 and procs.commands == []
    qw = json.loads((Path(tmp) / "results.json").read_text())["results"][0]
    assert qw["status"] == "failed"
    assert qw["error"] == "command not found: /no/such/mflux"

# the preflight gate: a half-done generate_image.py stops `all` before any model,
# but an outside model only needs the prompts
with tempfile.TemporaryDirectory() as tmp:

    def half_done(opts: argparse.Namespace) -> dict[str, Any]:
        return {**fake_preflight(opts), "missing": ["load_pipeline", "denoiser"]}

    procs = FakeProcesses({})
    empty = ExternalModel(runtime="mflux", precision="4-bit MLX")
    for models, blocked in (("lumina2", True), ("qwen-image-2.1-turbo", False)):
        opts = build_parser().parse_args(
            ["all", "--models", models, "--out-dir", tmp, "--swap-interval", "0"]
        )
        with (
            mock.patch.dict(bench.EXTERNAL_MODELS, {"qwen-image-2.1-turbo": empty}),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            try:
                run_all(
                    opts,
                    measure=procs,
                    read_swap=lambda: None,
                    preflight_info=half_done,
                    env_info=fake_env,
                )
            except SystemExit as e:
                assert blocked and "load_pipeline, denoiser" in str(e), e
            else:
                assert not blocked, models
    assert procs.commands == []

    opts = build_parser().parse_args(["all", "--models", "sdxl", "--out-dir", tmp])
    try:
        run_all(opts, measure=procs, preflight_info=fake_preflight, env_info=fake_env)
    except SystemExit as e:
        assert "unknown model sdxl" in str(e), e
    else:
        raise AssertionError("unknown model accepted")

print("ok")
