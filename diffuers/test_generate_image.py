"""Self-check for prompt expansion. Run: .venv/bin/python test_generate_image.py"""

import contextlib
import io
import sys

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
    warn_prompt,
)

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

print("ok")
