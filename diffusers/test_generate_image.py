"""Self-check for prompt expansion. Run: .venv/bin/python test_generate_image.py"""

import builtins
import contextlib
import io
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast
from unittest import mock

import generate_image
import torch
from generate_image import (
    PROMPT_MARKERS,
    SYSTEM_PROMPTS,
    apply_model_defaults,
    build_pipe_kwargs,
    check_size,
    expand_prompt,
    parse_args,
    resolve_dtype,
    resolve_model,
    run_batch,
    run_interactive,
    warn_prompt,
)
from PIL import Image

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


def parse(*argv: str):
    sys.argv = ["generate_image.py", *argv]
    return apply_model_defaults(parse_args())


# steps/guidance default per model (the turbo model is distilled: 9 steps, no
# CFG), and an explicit value always wins
args = parse()
assert (args.kind, args.steps, args.guidance) == ("lumina2", 50, 4.0)
args = parse("--model", "z-image-turbo")
assert (args.model, args.steps, args.guidance) == ("Tongyi-MAI/Z-Image-Turbo", 9, 0.0)
args = parse("--model", "z-image-turbo", "--steps", "4", "--guidance", "1.5")
assert (args.steps, args.guidance) == (4, 1.5)

# each pipeline only receives the arguments it accepts
kw = build_pipe_kwargs(parse("--model", "z-image-turbo", "--width", "768"), "a cat")
assert kw == {
    "prompt": "a cat",
    "height": 1024,
    "width": 768,
    "num_inference_steps": 9,
    "guidance_scale": 0.0,
}
kw = build_pipe_kwargs(parse("--system-prompt", "be nice"), "a cat")
assert kw["system_prompt"] == "be nice" and kw["cfg_trunc_ratio"] == 0.25
assert kw["negative_prompt"] == "" and kw["cfg_normalization"] is True
assert (kw["num_inference_steps"], kw["guidance_scale"]) == (50, 4.0)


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

# Z-Image-Turbo's transformer overflows to NaN in float16 on MPS (black image),
# so it needs bfloat16 there; Lumina-2 keeps the float16 it was measured with
mps = torch.device("mps")
assert resolve_dtype(mps, "z-image-turbo") == torch.bfloat16
assert resolve_dtype(mps, "lumina2") == torch.float16
for kind in ("lumina2", "z-image-turbo"):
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

    def __call__(self, **kwargs: object) -> SimpleNamespace:
        self.calls += 1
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
    with tempfile.TemporaryDirectory() as tmp:
        args = parse("--output", f"{tmp}/x.png", *argv)
        history = Path(tmp) / ".prompt_history"
        with (
            mock.patch.object(builtins, "input", fake_input),
            mock.patch.object(generate_image, "HISTORY_FILE", history),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            try:
                run = run_interactive if mode == "interactive" else run_batch
                run(cast(Any, pipe), args, torch.device("cpu"), torch.float32)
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

# outside interactive mode Ctrl+C stops the run: images already saved stay, the
# rest are not generated, and the exit code is the conventional 130
assert session("batch", ["ok", "interrupt", "ok"], "-n", "3") == (2, 1, [], 130)
assert session("batch", ["ok", "ok"], "-n", "2") == (2, 2, [], None)

print("ok")
