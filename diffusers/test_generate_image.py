"""Self-check for prompt expansion. Run: .venv/bin/python test_generate_image.py"""

import builtins
import contextlib
import inspect
import io
import json
import logging
import os
import re
import sys
import tempfile
import threading
import time
import warnings
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast
from unittest import mock

import generate_image
import torch
from diffusers.modular_pipelines.components_manager import ComponentsManager
from diffusers.modular_pipelines.flux3.modular_pipeline import (
    Flux3DistilledModularPipeline,
)
from diffusers.modular_pipelines.modular_pipeline import ModularPipeline
from diffusers.modular_pipelines.modular_pipeline_utils import ComponentSpec
from diffusers.utils import logging as diffusers_logging
from generate_image import (
    C_ERROR,
    C_HEADING,
    C_MESSAGE,
    C_OPTION,
    C_RESET,
    C_VALUE,
    C_WARNING,
    GOOD_EXAMPLE,
    HISTORY_HEADER,
    MODELS,
    OPTION_WORD,
    PROMPT_MARKERS,
    SYSTEM_PROMPTS,
    LibraryFormatter,
    Loaded,
    PromptHistory,
    Spinner,
    StepCount,
    apply_model_defaults,
    build_metadata,
    build_pipe_kwargs,
    check_size,
    clock,
    counting_steps,
    denoiser,
    discard_typeahead,
    expand_prompt,
    fail,
    kitty_keys,
    kitty_sequences,
    line_reader,
    load_pipeline,
    message,
    parse_args,
    place_pipeline,
    progress_owners,
    prompt_session,
    resolve_dtype,
    resolve_model,
    run_batch,
    run_interactive,
    seed_arg,
    session_parser,
    setup_output,
    show_warning,
    unvis,
    use_color,
    vis,
    warn_prompt,
)
from generate_image import generate_image as generate
from PIL import Image
from prompt_toolkit.input import create_pipe_input
from prompt_toolkit.keys import Keys
from prompt_toolkit.output import DummyOutput

# markers must not be glued to their neighbours (the bug that produced
# "8k resolutionprofessional portrait photography" in earlier outputs)
out = expand_prompt("a woman{realism}{portrait}")
assert "woman Shot" in out, out
for name in ("realism", "portrait"):
    for word in PROMPT_MARKERS[name].split():
        assert word in out, (name, word)
assert ".Shot" not in out and ".A portrait" not in out, out
assert "  " not in out, out

# no marker -> unchanged, and unknown markers are left alone
assert expand_prompt("a woman") == "a woman"
assert expand_prompt("a woman {nope}") == "a woman {nope}"

# system prompt presets resolve by name, free-form strings pass through
assert SYSTEM_PROMPTS["aesthetics"].startswith("You are an assistant")
assert SYSTEM_PROMPTS.get("be nice", "be nice") == "be nice"

# --model picks the pipeline: preset names map to their repo, and a repo id or
# local snapshot path is recognised by its name; anything else stays Lumina-2
assert resolve_model("lumina2") == ("lumina2", "Alpha-VLLM/Lumina-Image-2.0")
assert resolve_model("z-image-turbo") == ("z-image-turbo", "Tongyi-MAI/Z-Image-Turbo")
assert resolve_model("Tongyi-MAI/Z-Image-Turbo")[0] == "z-image-turbo"
snapshot = "/hub/models--Tongyi-MAI--Z-Image-Turbo/snapshots/abc"
assert resolve_model(snapshot) == ("z-image-turbo", snapshot)
assert resolve_model("/some/dir") == ("lumina2", "/some/dir")

# Z-Image and Z-Image-Turbo share a name prefix but not their defaults, and the two
# klein generations need different pipelines: each repo id, and the Hub cache
# snapshot path it downloads to, must map back to its own preset
for kind, preset in MODELS.items():
    assert resolve_model(preset.repo) == (kind, preset.repo), kind
    owner, name = preset.repo.split("/")
    snapshot = f"/hub/models--{owner}--{name}/snapshots/abc"
    assert resolve_model(snapshot) == (kind, snapshot), kind
assert resolve_model("/models/z_image_turbo")[0] == "z-image-turbo"
assert resolve_model("/models/Z-Image")[0] == "z-image"
assert resolve_model("black-forest-labs/FLUX.2-klein-9B")[0] == "flux2-klein-4b"

# the undistilled klein checkpoints take 50 steps with CFG, so a distilled preset
# would load them wrongly - refuse them instead of guessing
for base in (
    "black-forest-labs/flux-3-image-klein-base",
    "/hub/models--black-forest-labs--FLUX.2-klein-base-4B/snapshots/abc",
):
    try:
        resolve_model(base)
    except SystemExit as e:
        assert "base checkpoint" in str(e), e
    else:
        raise AssertionError(base)


def parse(*argv: str):
    return apply_model_defaults(parse_args(list(argv)))


# steps/guidance default per model (the turbo model is distilled: 9 steps, no
# CFG), and an explicit value always wins. Z-Image-Turbo is the default model
args = parse()
assert (args.kind, args.model) == ("z-image-turbo", "Tongyi-MAI/Z-Image-Turbo")
assert (args.steps, args.guidance) == (9, 0.0)
args = parse("--model", "lumina2")
assert (args.model, args.steps, args.guidance) == (
    "Alpha-VLLM/Lumina-Image-2.0",
    50,
    4.0,
)
args = parse("--model", "z-image-turbo", "--steps", "4", "--guidance", "1.5")
assert (args.steps, args.guidance) == (4, 1.5)

# the new presets follow their model cards: Z-Image's usage example (50 steps,
# guidance 4), FLUX.2 klein 4B's (4 steps, guidance 1.0) and FLUX 3 Klein's
# distilled checkpoint (16 steps, no guidance)
for kind, repo, steps, guidance in (
    ("z-image", "Tongyi-MAI/Z-Image", 50, 4.0),
    ("flux2-klein-4b", "black-forest-labs/FLUX.2-klein-4B", 4, 1.0),
    ("flux3-klein", "black-forest-labs/flux-3-image-klein", 16, 0.0),
):
    args = parse("--model", kind)
    assert (args.kind, args.model, args.steps, args.guidance) == (
        kind,
        repo,
        steps,
        guidance,
    ), kind

# parse_args reads sys.argv only when it is given no argv
sys.argv = ["generate_image.py", "--model", "z-image", "--steps", "28"]
assert (parse_args().model, parse_args().steps) == ("z-image", 28)
assert parse_args([]).model == "z-image-turbo"

# FLUX 3 Klein has no guidance input, so an explicit --guidance is called out
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    parse("--model", "flux3-klein", "--guidance", "3.5")
assert "--guidance is ignored" in buf.getvalue(), buf.getvalue()
with contextlib.redirect_stdout(buf := io.StringIO()):
    parse("--model", "flux2-klein-4b", "--guidance", "3.5")
assert buf.getvalue() == "", buf.getvalue()

# each pipeline only receives the arguments it accepts
kw = build_pipe_kwargs(parse("--model", "z-image-turbo", "--width", "768"), "a cat")
assert kw == {
    "prompt": "a cat",
    "height": 1024,
    "width": 768,
    "num_inference_steps": 9,
    "guidance_scale": 0.0,
}
kw = build_pipe_kwargs(parse("--model", "lumina2", "--system-prompt", "be nice"), "a")
assert kw["system_prompt"] == "be nice" and kw["cfg_trunc_ratio"] == 0.25
assert kw["negative_prompt"] == "" and kw["cfg_normalization"] is True
assert (kw["num_inference_steps"], kw["guidance_scale"]) == (50, 4.0)

# Z-Image (unlike its turbo) runs CFG, so it takes the negative prompt; FLUX 3
# Klein's distilled pipeline has no guidance input at all
kw = build_pipe_kwargs(parse("--model", "z-image", "--negative-prompt", "blur"), "a")
assert (kw["negative_prompt"], kw["guidance_scale"]) == ("blur", 4.0)
kw = build_pipe_kwargs(parse("--model", "flux2-klein-4b"), "a cat")
assert "negative_prompt" not in kw and kw["guidance_scale"] == 1.0
kw = build_pipe_kwargs(parse("--model", "flux3-klein"), "a cat")
assert kw == {
    "prompt": "a cat",
    "height": 1024,
    "width": 1024,
    "num_inference_steps": 16,
}

# FLUX 3 Klein loads as a modular pipeline. Build it from a local copy of the gated
# repo's modular_model_index.json with every component faked, so no weights are
# read: the prompt upsampler (a separate 9B model) must be left out, the VAE kept in
# float32 as the model card loads it, and a component that fails to load must stop
# the script rather than surface inside the first generation
diffusers_logging.set_verbosity_error()
FLUX3_REPO = "black-forest-labs/flux-3-image-klein"
PUP_REPO = "black-forest-labs/flux-3-image-klein-pup"


def index_entry(library: str, cls: str, repo: str, subfolder: str) -> list[object]:
    spec = {
        "pretrained_model_name_or_path": repo,
        "revision": None,
        "subfolder": subfolder,
        "type_hint": [library, cls],
        "variant": None,
    }
    return [library, cls, spec]


# the repo's modular_model_index.json (snapshot 3b767ff9): the processor lives in
# text_encoder/, the upsampler and its processor come from a second repo, and there
# is no scheduler, guider or image_processor entry
FLUX3_INDEX = {
    "_blocks_class_name": "Flux3DistilledAutoBlocks",
    "_class_name": "Flux3DistilledModularPipeline",
    "_diffusers_version": "0.41.0.dev0",
    "text_encoder": index_entry(
        "transformers", "Qwen3VLForConditionalGeneration", FLUX3_REPO, "text_encoder"
    ),
    "tokenizer": index_entry(
        "transformers", "Qwen3VLProcessor", FLUX3_REPO, "text_encoder"
    ),
    "transformer": index_entry(
        "diffusers", "Flux3Transformer2DModel", FLUX3_REPO, "transformer"
    ),
    "vae": index_entry("diffusers", "AutoencoderKLFlux2", FLUX3_REPO, "vae"),
    "prompt_upsampler": index_entry(
        "transformers", "Qwen3_5ForConditionalGeneration", PUP_REPO, ""
    ),
    "prompt_upsampler_processor": index_entry(
        "transformers", "AutoProcessor", PUP_REPO, ""
    ),
}


class FakeModel(torch.nn.Linear):
    """Stands in for a diffusers/transformers model, which reports its own dtype."""

    dtype = torch.bfloat16


def load_fake_flux3(
    fail: str = "", offline: bool = False
) -> tuple[Any, dict[str, dict[str, Any]]]:
    """load_pipeline on the index above, with HF_HUB_OFFLINE set or not; returns the
    pipeline and, per component loaded, where it was loaded from and how."""
    loaded: dict[str, dict[str, Any]] = {}

    def fake_load(spec: ComponentSpec, **kwargs: Any) -> torch.nn.Module:
        if spec.name == fail:
            raise OSError("gated repo")
        hint = spec.type_hint
        loaded[str(spec.name)] = {
            "repo": spec.pretrained_model_name_or_path,
            "subfolder": spec.subfolder,
            "class": hint.__name__ if hint is not None else None,
            **kwargs,
        }
        return FakeModel(1, 1)

    with (
        tempfile.TemporaryDirectory() as repo,
        mock.patch.dict(os.environ, {"HF_HUB_OFFLINE": "1" if offline else ""}),
        mock.patch.object(ComponentSpec, "load", fake_load),
    ):
        index = Path(repo) / "modular_model_index.json"
        index.write_text(json.dumps(FLUX3_INDEX))
        pipe = load_pipeline("flux3-klein", repo, torch.bfloat16)
    return pipe, loaded


flux3, loaded = load_fake_flux3()
assert isinstance(flux3, Flux3DistilledModularPipeline)
# exactly the four components of the index that the blocks use, each from its own
# subfolder with the class the index names - the processor from text_encoder/
expected = {
    "text_encoder": ("text_encoder", "Qwen3VLForConditionalGeneration"),
    "tokenizer": ("text_encoder", "Qwen3VLProcessor"),
    "transformer": ("transformer", "Flux3Transformer2DModel"),
    "vae": ("vae", "AutoencoderKLFlux2"),
}
assert set(loaded) == set(expected), loaded
for name, (subfolder, cls) in expected.items():
    got = loaded[name]
    assert (got["repo"], got["subfolder"], got["class"]) == (FLUX3_REPO, subfolder, cls)
# neither upsampler entry may survive: offline it would fail, online it would fetch
# the 18.8GB upsampler repo
assert not any("upsampler" in name for name in flux3.components), flux3.components
for name in flux3.component_names:
    repo = flux3.get_component_spec(name).pretrained_model_name_or_path
    assert repo != PUP_REPO, name
# the index has no scheduler or image processor; the blocks create their own
for name in ("scheduler", "image_processor"):
    assert flux3.components[name] is not None and name not in loaded, name
assert loaded["vae"]["dtype"] == torch.float32
assert loaded["transformer"]["dtype"] == torch.bfloat16
assert loaded["text_encoder"]["dtype"] == torch.bfloat16
assert all(got["local_files_only"] is False for got in loaded.values()), loaded
# with HF_HUB_OFFLINE set, every component is loaded with local_files_only: without
# it diffusers asks the Hub for the sharded transformer's file list and fails
_, offline_loaded = load_fake_flux3(offline=True)
assert set(offline_loaded) == set(expected), offline_loaded
assert all(got["local_files_only"] is True for got in offline_loaded.values())
assert denoiser(flux3) is flux3.components["transformer"]

# the standard pipelines get local_files_only too: huggingface_hub reads
# HF_HUB_OFFLINE once at import, before --offline sets it
for kind, preset in MODELS.items():
    if issubclass(preset.pipeline, ModularPipeline):
        continue
    for offline in (False, True):
        with (
            mock.patch.dict(os.environ, {"HF_HUB_OFFLINE": "1" if offline else ""}),
            mock.patch.object(preset.pipeline, "from_pretrained") as from_pretrained,
        ):
            load_pipeline(kind, preset.repo, torch.bfloat16)
        from_pretrained.assert_called_once_with(
            preset.repo, dtype=torch.bfloat16, local_files_only=offline
        )
# a component that fails to load is named, and the message points at the warning
# that has the cause instead of guessing one
try:
    load_fake_flux3(fail="transformer")
except SystemExit as e:
    assert "transformer" in str(e) and "warning above" in str(e), e
else:
    raise AssertionError("a missing component was not reported")

# each pipeline only receives the arguments it accepts. A modular pipeline does not
# reject an unknown input (it warns and drops it), so its accepted inputs come from
# its blocks rather than a __call__ signature
for kind, preset in MODELS.items():
    if issubclass(preset.pipeline, ModularPipeline):
        accepted = {param.name for param in flux3.blocks.inputs} | {"output"}
    else:
        accepted = set(inspect.signature(preset.pipeline.__call__).parameters)
    kw = build_pipe_kwargs(parse("--model", kind), "a cat")
    assert set(kw) | {"generator"} <= accepted, (kind, set(kw) - accepted)

# a modular pipeline returns its state, so generate_image asks for the images
calls: list[dict[str, Any]] = []


def fake_modular_call(self: object, **kwargs: Any) -> list[Image.Image]:
    calls.append(kwargs)
    return [Image.new("RGB", (16, 16))]


with (
    mock.patch.object(Flux3DistilledModularPipeline, "__call__", fake_modular_call),
    contextlib.redirect_stdout(io.StringIO()),
):
    image, _ = generate(flux3, "a cat", parse("--model", "flux3-klein"), 7)
assert image.size == (16, 16) and calls[0]["output"] == "images", calls
assert isinstance(calls[0]["generator"], torch.Generator)
assert "guidance_scale" not in calls[0], calls

# --cpu-offload: a modular pipeline has no enable_model_cpu_offload and offloads
# through the components manager it was loaded with; the others keep theirs
mps = torch.device("mps")
with mock.patch.object(ComponentsManager, "enable_auto_cpu_offload") as offload:
    place_pipeline(flux3, mps, cpu_offload=True)
offload.assert_called_once_with(device=mps)
place_pipeline(flux3, torch.device("cpu"), cpu_offload=False)
standard = mock.Mock()
place_pipeline(standard, mps, cpu_offload=False)
standard.to.assert_called_once_with(mps)
place_pipeline(standard, mps, cpu_offload=True)
standard.enable_model_cpu_offload.assert_called_once_with()

# denoiser hands bench.py the module to hook for every pipeline, and says so when
# there is none rather than returning something unhookable
transformer = torch.nn.Linear(1, 1)
fake = SimpleNamespace(components={"transformer": transformer, "vae": None})
assert denoiser(cast(Any, fake)) is transformer
try:
    denoiser(cast(Any, SimpleNamespace(components={"transformer": None})))
except RuntimeError as e:
    assert "no transformer" in str(e), e
else:
    raise AssertionError("missing transformer")

# the PNG metadata records only what the pipeline received
meta = build_metadata(
    parse("--model", "flux3-klein"), "p", "p", 1, 1.0, mps, torch.bfloat16
)
assert "guidance" not in meta and "negative_prompt" not in meta, meta
meta = build_metadata(
    parse("--model", "z-image"), "p", "p", 1, 1.0, mps, torch.bfloat16
)
assert (meta["guidance"], meta["negative_prompt"]) == ("4.0", ""), meta
assert "system_prompt" not in meta, meta


def warnings_for(prompt: str, kind: str) -> str:
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        warn_prompt(prompt, kind)
    return buf.getvalue()


# the Korean-prompt warning cites Lumina-2's training captions, so it must not
# fire for other models
assert "Korean" in warnings_for("한국 여성", "lumina2")
assert warnings_for("한국 여성", "z-image-turbo") == ""
assert warnings_for("a woman", "lumina2") == ""

# FLUX 3 Klein runs without its prompt upsampler here, and the model card warns a
# short prompt sent as typed gives generic output
assert "short prompt" in warnings_for("a cute corgi puppy", "flux3-klein")
assert warnings_for(GOOD_EXAMPLE, "flux3-klein") == ""
assert warnings_for("a cute corgi puppy", "z-image") == ""

# Z-Image-Turbo's transformer overflows to NaN in float16 on MPS (black image),
# so it needs bfloat16 there, as do the newer models (their model cards load them
# in bfloat16); Lumina-2 keeps the float16 it was measured with
assert resolve_dtype(mps, "lumina2") == torch.float16
for kind in MODELS:
    if kind != "lumina2":
        assert resolve_dtype(mps, kind) == torch.bfloat16, kind
    assert resolve_dtype(torch.device("cuda"), kind) == torch.bfloat16
    assert resolve_dtype(torch.device("cpu"), kind) == torch.float32

# both pipelines reject sizes that are not a multiple of 16, but only after the
# model has loaded - the script must refuse them up front
check_size(1024, 768)
for width, height in ((1000, 1024), (1024, 1000)):
    try:
        check_size(width, height)
    except SystemExit as e:
        assert "multiple of 16" in str(e), e
    else:
        raise AssertionError((width, height))

# a shell variable that is not set in a new terminal ("$IMAGE_PROMPT") reaches
# --prompt as an empty string, and the pipeline then draws an unrelated image from
# no text at all - the script must refuse it before it spends time loading a model
for empty in ("", " \n "):
    sys.argv = ["generate_image.py", "--model", "z-image-turbo", "--prompt", empty]
    with (
        mock.patch.object(
            generate_image.ZImagePipeline,
            "from_pretrained",
            side_effect=AssertionError("model loaded for an empty prompt"),
        ),
        contextlib.redirect_stdout(io.StringIO()),
    ):
        try:
            generate_image.main()
        except SystemExit as e:
            assert "--prompt is empty" in str(e), e
        else:
            raise AssertionError(repr(empty))


class FakePipe:
    """Stands in for the slow diffusion pipeline; `script` says what each call does."""

    def __init__(self, script: list[str]) -> None:
        self.script = list(script)
        self.calls = 0
        self.prompts: list[object] = []
        self.components: dict[str, object] = {}

    def __call__(self, **kwargs: object) -> SimpleNamespace:
        self.calls += 1
        self.prompts.append(kwargs.get("prompt"))
        if self.script.pop(0) == "interrupt":
            raise KeyboardInterrupt
        return SimpleNamespace(images=[Image.new("RGB", (16, 16))])


def session(mode: str, pipe_script: list[str], *argv: str, typed: tuple = ()):
    """Run one session against a FakePipe; `typed` is what the user enters at the
    prompt, with KeyboardInterrupt standing for Ctrl+C. Returns (pipe calls, images
    saved, entries never read, exit code)."""
    feed = list(typed)

    def fake_input(prompt: object = "", /) -> str:
        item = feed.pop(0)
        if item is KeyboardInterrupt:
            raise KeyboardInterrupt
        return item

    pipe, code = FakePipe(pipe_script), None
    cpu = torch.device("cpu")
    with tempfile.TemporaryDirectory() as tmp:
        args = parse("--output", f"{tmp}/x.png", *argv)
        history = Path(tmp) / ".prompt_history"
        with (
            mock.patch.object(builtins, "input", fake_input),
            mock.patch.object(generate_image, "HISTORY_FILE", history),
            mock.patch.object(generate_image, "discard_typeahead", lambda: False),
            mock.patch.object(generate_image, "line_reader", lambda: input),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            try:
                if mode == "interactive":
                    loaded = Loaded(cast(Any, pipe), cpu, torch.float32, 0.0)
                    run_interactive(args, lambda _: loaded)
                else:
                    run_batch(cast(Any, pipe), args, cpu, torch.float32)
            except SystemExit as e:
                code = e.code
        saved = len(list(Path(tmp).glob("*.png")))
    return pipe.calls, saved, feed, code


# Ctrl+C must never cost the loaded model: at the prompt it only clears the input,
# and during a generation it only drops that image - the session keeps going
typed = (KeyboardInterrupt, "first", "second", "exit")
assert session("interactive", ["interrupt", "ok"], typed=typed) == (2, 1, [], None)

# ...but two Ctrl+C in a row at the prompt still quit, without reading any further
typed = (KeyboardInterrupt, KeyboardInterrupt, "never read")
assert session("interactive", [], typed=typed) == (0, 0, ["never read"], None)

# a prompt typed in between resets that count
typed = (KeyboardInterrupt, "one", KeyboardInterrupt, "two", "exit")
assert session("interactive", ["ok", "ok"], typed=typed) == (2, 2, [], None)


def interactive(
    typed: tuple, *argv: str, broken: tuple[str, ...] = (), typeahead: bool = False
) -> SimpleNamespace:
    """An interactive session with every model load faked; `broken` names presets
    that fail to load, and the input runs out as Ctrl+D does. Returns what it
    printed (out, err), the presets loaded in order, how often memory was handed
    back, the image seeds, the files saved, the pipeline calls, the prompts the
    pipelines got and what was not read."""
    feed = list(typed)

    def fake_input(prompt: object = "", /) -> str:
        if not feed:
            raise EOFError
        item = feed.pop(0)
        if item is KeyboardInterrupt:
            raise KeyboardInterrupt
        return item

    loads: list[str] = []
    pipes: list[FakePipe] = []

    def fake_load(args: Any) -> Loaded:
        loads.append(args.kind)
        if args.kind in broken:
            raise OSError(f"{args.model} is not in the local cache")
        pipes.append(FakePipe(["ok"] * 20))
        return Loaded(cast(Any, pipes[-1]), torch.device("cpu"), torch.float32, 0.0)

    released: list[torch.device] = []
    out, err = io.StringIO(), io.StringIO()
    with tempfile.TemporaryDirectory() as tmp:
        args = parse("--output", f"{tmp}/x.png", *argv)
        with (
            mock.patch.object(builtins, "input", fake_input),
            mock.patch.object(generate_image, "HISTORY_FILE", Path(tmp) / "history"),
            mock.patch.object(generate_image, "release_memory", released.append),
            mock.patch.object(generate_image, "discard_typeahead", lambda: typeahead),
            mock.patch.object(generate_image, "line_reader", lambda: input),
            contextlib.redirect_stdout(out),
            contextlib.redirect_stderr(err),
        ):
            run_interactive(args, fake_load)
        files = sorted(path.name for path in Path(tmp).glob("*.png"))
    text = out.getvalue()
    return SimpleNamespace(
        out=text,
        err=err.getvalue(),
        loads=loads,
        released=len(released),
        seeds=[int(seed) for seed in re.findall(r"\[info\] seed=(\d+)", text)],
        files=files,
        calls=sum(pipe.calls for pipe in pipes),
        prompts=[prompt for pipe in pipes for prompt in pipe.prompts],
        feed=feed,
    )


# an empty line - an Enter pressed while a slow image was generating - is not a
# quit any more, so with -n every prompt typed gets its images; Ctrl+D still quits
run = interactive(("first", "", "second", "   ", "exit"), "-n", "2")
assert (run.calls, len(run.files), run.feed) == (4, 4, []), run
run = interactive(("first",))
assert run.calls == 1 and run.out.rstrip().endswith("[info] bye"), run.out

# a line that starts with - sets options, as on the command line, for the prompts
# after it; a seed set there is the next image's, and 'random' takes it back
run = interactive(
    ("-n 3", "a", "--seed 42 -n 2", "b", "c", "--seed random", "d", "exit")
)
assert run.calls == 3 + 2 + 2 + 2, run.calls
assert run.seeds[3:7] == [42, 43, 44, 45], run.seeds
assert "model=z-image-turbo n=2 steps=9 guidance=0.0 seed=42 size=1024x1024" in run.out
assert "n=2 steps=9 guidance=0.0 seed=random" in run.out
run = interactive(('-n 2 --prompt "a red bicycle"', "settings", "exit"))
assert run.calls == 2 and run.out.count("n=2 steps=9") == 2, run.out

# a different model frees the current one first (two of the 20GB models do not
# fit in 32GB together) and brings its own steps and guidance; steps given on the
# same line win, and naming the model in use loads nothing
run = interactive(("--steps 4", "--model lumina2", "a", "exit"))
assert (run.loads, run.released, run.calls) == (["z-image-turbo", "lumina2"], 1, 1)
assert "model=lumina2 n=1 steps=50 guidance=4.0" in run.out, run.out
run = interactive(("--model lumina2 --steps 20", "--model lumina2", "exit"))
assert run.loads == ["z-image-turbo", "lumina2"], run.loads
assert run.out.count("model=lumina2 n=1 steps=20") == 2, run.out

# a model that will not load leaves the session on the one it had
run = interactive(("--model flux2-klein-4b", "a", "exit"), broken=("flux2-klein-4b",))
assert run.loads == ["z-image-turbo", "flux2-klein-4b", "z-image-turbo"], run.loads
assert "could not load black-forest-labs/FLUX.2-klein-4B: OSError" in run.err
assert run.calls == 1 and "loading Tongyi-MAI/Z-Image-Turbo again" in run.out

# what cannot be used is said and changes nothing - a bad value, an unknown
# option, a prompt mixed in, an open quote - and -h shows every option
run = interactive(
    (
        "--steps x",
        "-n 0",
        "--stepz 3",
        "-n 2 a cat",
        '--prompt "a cat',
        "-h",
        "a",
        "exit",
    )
)
assert "argument --steps: invalid int value: 'x'" in run.err, run.err
assert "[error] --count must be >= 1" in run.err
assert "not an option: --stepz 3" in run.err and "not an option: a cat" in run.err
assert "could not read the options" in run.err
assert "usage:" in run.out and "--seed SEED" in run.out
assert run.calls == 1 and run.loads == ["z-image-turbo"]

# what was typed while generating is dropped, with a word, not read as a prompt;
# on anything but a terminal (prompts piped in) nothing is dropped
run = interactive(("a", "exit"), typeahead=True)
assert "dropped what was typed while generating" in run.out
with mock.patch.object(sys, "stdin", io.StringIO("piped prompt\n")):
    assert discard_typeahead() is False

# a prompt of several lines reaches the pipeline as it was typed; its lines are
# joined only where the prompt is expanded for the model
run = interactive(("A red bicycle.\n\nMorning light.", "exit"))
assert run.prompts == ["A red bicycle. Morning light."], run.prompts


def typed_at_prompt(keys: str) -> str:
    """What the terminal prompt returns for these keys, as a terminal sends them;
    the name of the exception it raises instead (Ctrl+C, Ctrl+D)."""
    with create_pipe_input() as pipe:
        pipe.send_text(keys)
        session = prompt_session(input=pipe, output=DummyOutput())
        try:
            return session.prompt("prompt> ")
        except (KeyboardInterrupt, EOFError) as e:
            return type(e).__name__


# Shift+Enter starts a new line where Enter sends the prompt: as the kitty keyboard
# protocol reports it, in xterm's modifyOtherKeys form, as ESC Enter (Alt+Enter,
# or a terminal set up to send that) - and Ctrl+J does too
for shift_enter in ("\x1b[13;2u", "\x1b[27;2;13~", "\x1b\r", "\n"):
    assert typed_at_prompt(f"first{shift_enter}second\r") == "first\nsecond"
# a paste stays whole, whatever its line ends, and waits for Enter
paste = "\x1b[200~para one\r\rpara two\r\nend\x1b[201~"
assert typed_at_prompt(f"{paste}\r") == "para one\n\npara two\nend"
# with the kitty protocol on, Ctrl and Alt keys come as CSI u codes and still
# do what they do; a code with no use is ignored, not typed in
assert typed_at_prompt("abc\x1b[99;5u") == "KeyboardInterrupt"
assert typed_at_prompt("\x1b[100;5u") == "EOFError"
assert typed_at_prompt("abc\x1b[117;5uxyz\r") == "xyz"
assert typed_at_prompt("one two\x1b[98;3uX\r") == "one Xtwo"
assert typed_at_prompt("a\x1b[120;6ub\r") == "ab"
table = kitty_sequences()
assert table["\x1b[13;2u"] == table["\x1b[57414;2u"] == (Keys.Escape, Keys.ControlM)
assert table["\x1b[99;5u"] == Keys.ControlC and table["\x1b[27u"] == Keys.Escape
# prompts piped in are read a line at a time with input(), without asking the
# terminal anything
with (
    mock.patch.object(sys, "stdin", io.StringIO("piped\n")),
    contextlib.redirect_stdout(io.StringIO()),
):
    assert kitty_keys() is False
    assert line_reader()("prompt> ") == "piped"

# the history file keeps the format readline (libedit) wrote, so the prompts in it
# stay: spaces, newlines, tabs and backslashes as octal escapes, a prompt a line
assert vis("a b\nc\t\\ 한글") == b"a\\040b\\012c\\011\\134\\040" + "한글".encode()
assert unvis(vis("two\nlines \\ 한글")) == "two\nlines \\ 한글"
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "outputs" / ".prompt_history"
    history = PromptHistory(path)
    assert list(history.load_history_strings()) == []
    history.store_string("first")
    history.store_string("second\nline")
    lines = path.read_bytes().splitlines()
    assert lines == [HISTORY_HEADER, b"first", b"second\\012line"], lines
    # newest first, as prompt_toolkit wants them
    assert list(PromptHistory(path).load_history_strings()) == ["second\nline", "first"]
    # a file GNU readline wrote has no header and a prompt a line, kept that way
    plain = Path(tmp) / "plain"
    plain.write_bytes(b"old one\nold two\n")
    PromptHistory(plain).store_string("new\nprompt")
    assert plain.read_bytes() == b"old one\nold two\nnew prompt\n"
    loaded = list(PromptHistory(plain).load_history_strings())
    assert loaded == ["new prompt", "old two", "old one"], loaded

# the parser for those lines returns only the options given on them
assert vars(session_parser().parse_args([])) == {}
assert vars(session_parser().parse_args(["-n", "3", "--seed", "random"])) == {
    "count": 3,
    "seed": None,
}
assert (seed_arg("random"), seed_arg("RANDOM"), seed_arg("42")) == (None, None, 42)

# outside interactive mode Ctrl+C stops the run: images already saved stay, the
# rest are not generated, and the exit code is the conventional 130
assert session("batch", ["ok", "interrupt", "ok"], "-n", "3") == (2, 1, [], 130)
assert session("batch", ["ok", "ok"], "-n", "2") == (2, 2, [], None)


# the spinner line: which image of --count (only with more than one), the phase,
# the time so far and, once a step has finished, the time left
assert (clock(0), clock(65.9), clock(3723)) == ("0:00", "1:05", "1:02:03")
spinner = Spinner(io.StringIO(), "image 2/3")
spinner.start = 0.0
assert spinner.status(5.0) == "image 2/3 · encoding prompt · 0:05 elapsed"
spinner.total, spinner.denoise_start = 9, 10.0
assert spinner.status(12.0) == "image 2/3 · step 0/9 · 0:12 elapsed"
# 3 steps in 30s -> 10s a step, 6 to go, 5s into the next
spinner.step, spinner.step_time = 3, 40.0
assert spinner.status(45.0) == "image 2/3 · step 3/9 · 0:45 elapsed · ~0:55 left"
spinner.decoding = True
assert Spinner(io.StringIO()).enabled is False
assert spinner.status(100.0) == "image 2/3 · decoding · 1:40 elapsed"


class FakeTerminal(io.StringIO):
    def isatty(self) -> bool:
        return True


# on a terminal the line is redrawn in place until the image is done, then cleared
# for the next print; anywhere else nothing is drawn
with (
    mock.patch.object(generate_image, "SPINNER_INTERVAL", 0.01),
    Spinner(term := FakeTerminal(), "image 1/2"),
):
    time.sleep(0.1)
frames = term.getvalue().split("\r\033[K")
assert len(frames) > 3 and frames[-1] == "", frames[-3:]
assert all("image 1/2 · encoding prompt" in f for f in frames[1:-1]), frames[1]
assert len({f.split(" ")[0] for f in frames[1:-1]}) > 1, "the frame never turned"
with Spinner(quiet := io.StringIO()):
    pass
assert quiet.getvalue() == ""


class StepPipe(FakePipe):
    """A FakePipe that reports its denoising steps the way the pipelines do."""

    def __init__(self, script: list[str], steps: int = 3) -> None:
        super().__init__(script)
        self.steps = steps
        self.bars: list[str] = []

    def progress_bar(self, iterable: object = None, total: int | None = None):
        return contextlib.nullcontext(SimpleNamespace(update=lambda n=1: None))

    def __call__(self, **kwargs: object) -> SimpleNamespace:
        with self.progress_bar(total=self.steps) as bar:
            self.bars.append(type(bar).__name__)
            for _ in range(self.steps):
                bar.update()
        return super().__call__(**kwargs)


# the spinner counts the steps through the pipeline's progress bar, in either of
# the ways tqdm is used, and the pipeline gets its own progress bar back after
pipe = StepPipe(["ok"])
spinner = Spinner(io.StringIO())
with counting_steps(cast(Any, pipe), spinner):
    with pipe.progress_bar(total=4) as bar:
        assert isinstance(bar, StepCount) and spinner.total == 4
        bar.update()
        bar.update(2)
    assert (spinner.step, spinner.decoding) == (3, True)
    assert list(pipe.progress_bar(range(5))) == list(range(5))
    assert (spinner.total, spinner.step, spinner.decoding) == (5, 5, True)
assert "progress_bar" not in vars(pipe)
# a modular pipeline makes its bars in the denoise loop blocks deep in its block
# tree (the text-to-image and the image-conditioned one), which get it there
owners = progress_owners(flux3)
assert sorted(type(o).__name__ for o in owners) == ["Flux3DistilledDenoiseStep"] * 2
with counting_steps(flux3, spinner):
    assert all(isinstance(o.progress_bar(total=2), StepCount) for o in owners)
assert not any("progress_bar" in vars(o) for o in owners)

# generate_image draws the spinner, with "image i/n" for -n above 1, only when
# stdout is a terminal; otherwise the pipeline keeps its own (tqdm) progress bar
for out, count, bar in (
    (FakeTerminal(), "3", "StepCount"),
    (FakeTerminal(), "1", "StepCount"),
    (io.StringIO(), "3", "SimpleNamespace"),
):
    pipe = StepPipe(["ok"])
    with contextlib.redirect_stdout(out):
        generate(cast(Any, pipe), "a cat", parse("-n", count), 42, 1)
    assert pipe.bars == [bar] and "progress_bar" not in vars(pipe), (count, bar)
    drawn = out.getvalue()
    if not out.isatty():
        assert drawn == "", drawn
        continue
    assert drawn.endswith("\r\033[K") and "encoding prompt" in drawn, drawn
    assert ("image 2/3 · " in drawn) == (count == "3"), drawn

# Ctrl+C mid-image still stops the spinner, clears its line and gives the pipeline
# its progress bar back, so an interactive session can go on to the next prompt
pipe = StepPipe(["interrupt"])
with contextlib.redirect_stdout(out := FakeTerminal()):
    try:
        generate(cast(Any, pipe), "a cat", parse(), 42)
    except KeyboardInterrupt:
        pass
    else:
        raise AssertionError("the interrupt was swallowed")
assert out.getvalue().endswith("\r\033[K") and "progress_bar" not in vars(pipe)
assert not any(t.name == "spinner" for t in threading.enumerate())

# messages take colors by the rule Python colors -h by: PYTHON_COLORS first, then
# NO_COLOR, FORCE_COLOR and TERM=dumb, then whether the stream is a terminal
COLOR_ENV = ("PYTHON_COLORS", "NO_COLOR", "FORCE_COLOR", "TERM")
plain_env = {k: v for k, v in os.environ.items() if k not in COLOR_ENV}
for env, stream, expected in (
    ({}, FakeTerminal(), True),
    ({}, io.StringIO(), False),
    ({"TERM": "dumb"}, FakeTerminal(), False),
    ({"NO_COLOR": "1"}, FakeTerminal(), False),
    ({"FORCE_COLOR": "1"}, io.StringIO(), True),
    ({"NO_COLOR": "1", "FORCE_COLOR": "1"}, io.StringIO(), False),
    ({"PYTHON_COLORS": "1", "NO_COLOR": "1"}, io.StringIO(), True),
    ({"PYTHON_COLORS": "0", "FORCE_COLOR": "1"}, FakeTerminal(), False),
):
    with mock.patch.dict(os.environ, {**plain_env, **env}, clear=True):
        assert use_color(stream) is expected, env

# without colors a message reads as it always did; given no values, braces stay as
# written (a marker such as {realism}, or the {} of a library's own message)
with mock.patch.dict(os.environ, plain_env, clear=True):
    out = io.StringIO()
    assert message("info", "device={} model={}", "mps", "x", stream=out) == (
        "[info] device=mps model=x"
    )
    assert message("info", "\nstopped", stream=out) == "\n[info] stopped"
    assert message("warn", "{product} vs {}", stream=out) == "[warn] {product} vs {}"
    try:
        message("info", "a={} b={}", 1)
    except ValueError:
        pass
    else:
        raise AssertionError("a missing value went unnoticed")

    # on a terminal, colored as -h is: the tag by level, a --flag or the key of
    # key=value like an option, a value like a default, and the text of a warning
    # or an error like argparse's own. A hyphenated word is no flag
    assert OPTION_WORD.findall("comma-separated, --flag, -n, key=v") == [
        "--flag",
        "-n",
        "key",
    ]
    R, term = C_RESET, FakeTerminal()
    assert message("info", "seed={} - generating", 42, stream=term) == (
        f"{C_HEADING}[info]{R} {C_OPTION}seed{R}={C_VALUE}42{R} - generating"
    )
    got = message("warn", "{} takes no --guidance", "flux3-klein", stream=term)
    assert got == (
        f"{C_WARNING}[warn]{R} {C_VALUE}flux3-klein{R}{C_MESSAGE} takes no {R}"
        f"{C_OPTION}--guidance{R}"
    ), got

    # an error is raised as SystemExit, which Python prints to stderr - so stderr
    # decides its colors, not stdout
    with mock.patch.object(sys, "stderr", FakeTerminal()):
        assert str(fail("--count must be >= {}", 1)) == (
            f"{C_ERROR}[error]{R} {C_OPTION}--count{R}{C_MESSAGE} must be >= {R}"
            f"{C_VALUE}1{R}"
        )
    with mock.patch.object(sys, "stderr", io.StringIO()):
        assert str(fail("--count must be >= {}", 1)) == "[error] --count must be >= 1"

    # what the libraries print reads the same way: a Python warning, such as
    # diffusers' FutureWarning for torch_dtype, and their log records
    show_warning(
        FutureWarning("`torch_dtype` is deprecated"),
        FutureWarning,
        "/site-packages/diffusers/utils/deprecation_utils.py",
        23,
        file=(buf := io.StringIO()),
    )
    assert buf.getvalue() == (
        "[warn] FutureWarning: `torch_dtype` is deprecated (deprecation_utils.py:23)\n"
    )
    record = logging.LogRecord(
        "diffusers.pipelines", logging.WARNING, "x.py", 1, "no %s", ("vae",), None
    )
    assert LibraryFormatter(io.StringIO()).format(record) == "[warn] no vae"
    record.levelno, record.levelname = logging.INFO, "INFO"
    assert LibraryFormatter(FakeTerminal()).format(record) == (
        f"{C_HEADING}[info]{R} no vae"
    )

# main() sets that up for real: a warning raised and a record logged by a library
# both come out as [warn] lines
LIBRARIES = ("diffusers", "transformers", "huggingface_hub")
handlers = [h for name in LIBRARIES for h in logging.getLogger(name).handlers]
formatters = [h.formatter for h in handlers]
with (
    mock.patch.dict(os.environ, {**plain_env, "NO_COLOR": "1"}, clear=True),
    warnings.catch_warnings(),
    mock.patch.object(sys, "stderr", buf := io.StringIO()),
):
    warnings.simplefilter("always")
    setup_output()
    assert all(isinstance(h.formatter, LibraryFormatter) for h in handlers)
    warnings.warn("old argument", FutureWarning, stacklevel=1)
    # the FLUX 3 checks above silenced diffusers' warnings
    verbosity = diffusers_logging.get_verbosity()
    diffusers_logging.set_verbosity_warning()
    diffusers_handler = logging.getLogger("diffusers").handlers[0]
    stream = diffusers_handler.setStream(buf)
    try:
        logging.getLogger("diffusers.pipelines").warning("could not reach the Hub")
    finally:
        diffusers_handler.setStream(stream)
        diffusers_logging.set_verbosity(verbosity)
for handler, formatter in zip(handlers, formatters, strict=True):
    handler.setFormatter(formatter)
lines = buf.getvalue().splitlines()
assert lines[0].startswith("[warn] FutureWarning: old argument (test_"), lines
assert lines[1] == "[warn] could not reach the Hub", lines

# main() loads through load_pipeline and places through place_pipeline, the same
# path bench.py takes, for every preset
for kind in MODELS:
    pipe = FakePipe(["ok"])
    with tempfile.TemporaryDirectory() as tmp:
        sys.argv = ["generate_image.py", "--model", kind, "--device", "cpu"]
        sys.argv += ["--prompt", GOOD_EXAMPLE, "--output", f"{tmp}/x.png"]
        with (
            mock.patch.object(
                generate_image, "load_pipeline", return_value=pipe
            ) as load,
            mock.patch.object(generate_image, "place_pipeline") as place,
            contextlib.redirect_stdout(io.StringIO()),
        ):
            generate_image.main()
        assert (Path(tmp) / "x.png").exists(), kind
    load.assert_called_once_with(kind, MODELS[kind].repo, torch.float32)
    place.assert_called_once_with(pipe, torch.device("cpu"), False)
    assert pipe.calls == 1, kind

print("ok")
