"""Generate an image with a local text-to-image model (Lumina-Image-2.0, Z-Image,
FLUX.2 klein, FLUX 3 Image Klein) using Hugging Face Diffusers."""

import argparse
import contextlib
import gc
import io
import itertools
import logging
import os
import random
import re
import select
import shlex
import shutil
import sys
import textwrap
import threading
import time
import warnings
from collections.abc import Callable, Iterable, Iterator, Sized
from datetime import datetime
from pathlib import Path
from typing import Any, NamedTuple, Self, TextIO

import torch
from diffusers.modular_pipelines.components_manager import ComponentsManager
from diffusers.modular_pipelines.flux3.modular_blocks_flux3_distilled import (
    Flux3DistilledAutoBlocks,
)
from diffusers.modular_pipelines.flux3.modular_pipeline import (
    Flux3DistilledModularPipeline,
)
from diffusers.modular_pipelines.modular_pipeline import ModularPipeline
from diffusers.pipelines.flux2.pipeline_flux2_klein import Flux2KleinPipeline
from diffusers.pipelines.lumina2.pipeline_lumina2 import Lumina2Pipeline
from diffusers.pipelines.z_image.pipeline_z_image import ZImagePipeline
from PIL import Image
from PIL.PngImagePlugin import PngInfo
from prompt_toolkit import PromptSession
from prompt_toolkit.history import History
from prompt_toolkit.input.ansi_escape_sequences import ANSI_SEQUENCES
from prompt_toolkit.key_binding import KeyBindings, KeyPressEvent
from prompt_toolkit.keys import Keys

Pipeline = (
    Lumina2Pipeline
    | ZImagePipeline
    | Flux2KleinPipeline
    | Flux3DistilledModularPipeline
)


class ModelPreset(NamedTuple):
    repo: str
    pipeline: type[Pipeline]
    steps: int
    guidance: float
    mps_dtype: torch.dtype


# --model presets. steps/guidance are each model card's recommended defaults.
# Z-Image-Turbo, FLUX.2 klein and FLUX 3 Klein are step-distilled: Z-Image-Turbo's
# 9 steps are 8 transformer passes with no CFG, FLUX.2 klein's guidance 1.0 leaves
# CFG off, and FLUX 3 Klein's pipeline takes no guidance at all.
MODELS = {
    "lumina2": ModelPreset(
        "Alpha-VLLM/Lumina-Image-2.0", Lumina2Pipeline, 50, 4.0, torch.float16
    ),
    # float16 overflows to NaN in the Z-Image transformer on MPS (black image), so
    # it and the newer models run in the bfloat16 their model cards load them in
    "z-image-turbo": ModelPreset(
        "Tongyi-MAI/Z-Image-Turbo", ZImagePipeline, 9, 0.0, torch.bfloat16
    ),
    # the undistilled base of Z-Image-Turbo: CFG and negative prompts, and the
    # model card recommends 28-50 steps at guidance 3.0-5.0 (its example: 50, 4)
    "z-image": ModelPreset(
        "Tongyi-MAI/Z-Image", ZImagePipeline, 50, 4.0, torch.bfloat16
    ),
    "flux2-klein-4b": ModelPreset(
        "black-forest-labs/FLUX.2-klein-4B", Flux2KleinPipeline, 4, 1.0, torch.bfloat16
    ),
    # gated: accept the license on the model page and `hf auth login` first.
    # Its guidance is never passed on (see build_pipe_kwargs)
    "flux3-klein": ModelPreset(
        "black-forest-labs/flux-3-image-klein",
        Flux3DistilledModularPipeline,
        16,
        0.0,
        torch.bfloat16,
    ),
}
# A repo id or local path is matched to a preset by the model name in it (a Hub
# cache snapshot keeps the repo name in a parent directory), first match wins:
# "z-image-turbo" also contains "z-image".
MODEL_NAMES = (
    ("z-image-turbo", "z-image-turbo"),
    ("z-image", "z-image"),
    ("flux-2-klein", "flux2-klein-4b"),
    ("flux-3-image-klein", "flux3-klein"),
)
# models whose pipeline has no guidance_scale input
NO_GUIDANCE = frozenset({"flux3-klein"})
# models whose pipeline takes a negative prompt (the others run without CFG)
NEGATIVE_PROMPT = frozenset({"lumina2", "z-image"})
# FLUX 3 Klein is trained on full scene captions and runs here without its prompt
# upsampler (see load_pipeline), so a prompt shorter than this gets a warning
FLUX3_MIN_PROMPT_WORDS = 30
DEFAULT_OUTPUT = Path("outputs/lumina2_demo.png")
HISTORY_FILE = Path("outputs/.prompt_history")
# the first line of a history file in the format readline (libedit) writes
HISTORY_HEADER = b"_HiStOrY_V2_"
DEFAULT_NEGATIVE_PROMPT = (
    ""  # official recommendation for Lumina-Image-2.0 (empty string)
)
# Colors by role: the ones argparse gives -h from Python 3.14 (the default theme
# of its _colorize module), so that every message reads like the help
C_RESET = "\033[0m"
C_HEADING = "\033[1;34m"  # [info] and titles, as usage: and options:
C_OPTION = "\033[1;36m"  # a --flag, the key of key=value, a key to press
C_LABEL = "\033[1;33m"  # a prompt marker, as the MODEL of --model MODEL
C_VALUE = "\033[33m"  # a value, as the one in (default: z-image-turbo)
C_WARNING = "\033[1;33m"  # [warn], as warning:
C_ERROR = "\033[1;35m"  # [error], as error:
C_MESSAGE = "\033[35m"  # what a warning or an error says
C_GOOD = "\033[32m"  # the good example prompt
TAG_COLORS = {
    "info": C_HEADING,
    "timing": C_HEADING,
    "warn": C_WARNING,
    "error": C_ERROR,
}
# a --flag, or the key of key=value, in the text of a message
OPTION_WORD = re.compile(r"(?<![\w-])(--?[a-z][a-z0-9-]*|[a-z_]+(?==))")
# what the libraries log, as the tag of this script's messages
LOG_TAGS = {"WARNING": "warn", "ERROR": "error", "CRITICAL": "error"}


def use_color(stream: TextIO) -> bool:
    """Whether text for `stream` gets colors, decided as Python decides for its own
    colored output, -h included (_colorize.can_colorize): PYTHON_COLORS=0 or 1
    first, then NO_COLOR turns colors off, FORCE_COLOR on and TERM=dumb off, and
    otherwise only a terminal gets them."""
    env = os.environ
    if not sys.flags.ignore_environment and env.get("PYTHON_COLORS") in ("0", "1"):
        return env["PYTHON_COLORS"] == "1"
    if env.get("NO_COLOR"):
        return False
    if env.get("FORCE_COLOR"):
        return True
    if env.get("TERM") == "dumb":
        return False
    try:
        return stream.isatty()
    except (AttributeError, ValueError):
        return False


def c(text: str, *codes: str, stream: TextIO | None = None) -> str:
    """`text` in the colors `codes`, if the stream (stdout by default) gets them."""
    if not text or not "".join(codes) or not use_color(stream or sys.stdout):
        return text
    return "".join(codes) + text + C_RESET


def message(
    level: str, template: str, *values: object, stream: TextIO | None = None
) -> str:
    """'[level] template' with each {} filled by a value, colored as -h is: the tag
    by its level, a --flag or the key of key=value like an option, a value like a
    default, and the text of a warning or an error like argparse's own. Given no
    values the template is taken as written, so {realism} or a library's {} stay."""
    stream = stream or sys.stdout
    pieces = template.split("{}") if values else [template]
    if len(pieces) != len(values) + 1:
        raise ValueError(f"{len(values)} value(s) for {template!r}")
    # blank lines asked for before the message go before its tag
    body = pieces[0].lstrip("\n")
    lead, pieces[0] = pieces[0][: len(pieces[0]) - len(body)], body
    text = C_MESSAGE if level in ("warn", "error") else ""
    out = [lead, c(f"[{level}]", TAG_COLORS[level], stream=stream), " "]
    for i, piece in enumerate(pieces):
        # split() keeps the matched words at the odd positions
        for j, part in enumerate(OPTION_WORD.split(piece)):
            out.append(c(part, C_OPTION if j % 2 else text, stream=stream))
        if i < len(values):
            out.append(c(str(values[i]), C_VALUE, stream=stream))
    return "".join(out)


def info(template: str, *values: object) -> None:
    print(message("info", template, *values))


def warn(template: str, *values: object) -> None:
    print(message("warn", template, *values))


def fail(template: str, *values: object) -> SystemExit:
    """An error to raise. Python prints its message to stderr, so it is colored by
    what stderr is."""
    return SystemExit(message("error", template, *values, stream=sys.stderr))


def show_warning(
    msg: Warning | str,
    category: type[Warning],
    filename: str,
    lineno: int,
    file: TextIO | None = None,
    line: str | None = None,
) -> None:
    """warnings.showwarning for a Python warning, such as a library's
    FutureWarning: a [warn] message with what it says and where it comes from."""
    stream = file or sys.stderr
    where = f"{Path(filename).name}:{lineno}"
    text = f"{category.__name__}: {msg} ({where})"
    with contextlib.suppress(OSError):
        stream.write(message("warn", text, stream=stream) + "\n")


class LibraryFormatter(logging.Formatter):
    """Formats what diffusers, transformers and huggingface_hub log as this
    script's messages are: [info], [warn] or [error] and the text."""

    def __init__(self, stream: TextIO) -> None:
        super().__init__()
        self.stream = stream

    def format(self, record: logging.LogRecord) -> str:
        text = record.getMessage()
        if record.exc_info:
            text += "\n" + self.formatException(record.exc_info)
        level = LOG_TAGS.get(record.levelname, "info")
        return message(level, text, stream=self.stream)


def setup_output() -> None:
    """Make what the libraries print from the start, while loading and while
    generating, read like this script's messages: Python warnings and the log
    records of diffusers, transformers and huggingface_hub."""
    warnings.showwarning = show_warning
    for name in ("diffusers", "transformers", "huggingface_hub"):
        for handler in logging.getLogger(name).handlers:
            stream = getattr(handler, "stream", sys.stderr)
            handler.setFormatter(LibraryFormatter(stream))


# Lumina-2 was trained on UniCap's long descriptive captions, so the markers are
# written as sentences rather than comma-separated tags.
PROMPT_MARKERS = {
    "realism": (
        "Shot as a raw, unretouched photograph on an 85mm lens at f/1.8. The skin "
        "shows visible pores, fine lines and the soft translucency of subsurface "
        "scattering under gentle natural light, with small imperfections left in."
    ),
    "portrait": (
        "A portrait photograph taken on an 85mm lens at f/1.8, the background "
        "falling away into soft bokeh while the eyes stay sharp. Skin tones are "
        "natural and the light is soft and directional."
    ),
    "cinematic": (
        "A cinematic still shot on 35mm film through an anamorphic lens, with "
        "dramatic directional lighting, muted colour grading, a shallow plane of "
        "focus and fine grain."
    ),
    "landscape": (
        "A wide-angle landscape photograph taken in golden hour light, with a "
        "dramatic sky, rich fine detail across the frame and natural colour held "
        "in both the highlights and the shadows."
    ),
    "product": (
        "A commercial product photograph lit by a large softbox against a clean, "
        "seamless background, every surface detail sharp and evenly exposed."
    ),
    "anime": (
        "An anime illustration with clean line art, vibrant flat colours and "
        "carefully detailed eyes, in the style of a high-quality studio "
        "animation frame."
    ),
    "macro": (
        "A macro photograph taken extremely close to the subject, with a "
        "razor-thin plane of focus, natural light and fine surface texture "
        "filling the frame."
    ),
}

PROMPT_TIPS = (
    (
        "Write in English. UniCap captioned the training data in English and Chinese "
        "only, so Korean conditions the model far more weakly."
    ),
    (
        "Describe the whole scene in sentences, not comma-separated tags. Lumina-2 was "
        "trained on long captions and effectively gains capacity from longer ones."
    ),
    (
        "Say where the light comes from and what it does. Directional light is most of "
        "what separates a photograph from an AI-looking render."
    ),
    (
        "Name specific imperfections - uneven skin, freckles, stray hair, stubble. "
        "Flawless faces are what read as artificial."
    ),
    (
        "Skip {product} for people: its clean advertising look fights the skin texture "
        "{realism} and {portrait} ask for."
    ),
)

BAD_EXAMPLE = (
    "한국 20대 여성, 단발머리, 화장없이, 자연스러운, raw photo, 8k, {realism}{product}"
)

GOOD_EXAMPLE = (
    "A quiet photograph of a Korean woman in her mid-twenties, shoulder-length dark "
    "hair cut in a soft bob and tucked behind one ear, a few strands loose across "
    "her forehead. Her face is bare, no makeup at all, and her skin is slightly "
    "uneven across the cheeks. She looks straight into the lens with a calm, "
    "closed-mouth expression. Cool overcast light from a large window on her right "
    "wraps softly around her face and leaves the left side in gentle shadow. Plain "
    "pale wall behind her, slightly out of focus. {realism}"
)

# Keys shown in interactive mode, as the prompt on a terminal (prompt_toolkit)
# handles them
EDIT_KEYS = (
    ("Shift+Enter", "start a new line in the prompt (Ctrl+J does too)"),
    ("Ctrl+U", "erase the line up to the cursor"),
    ("Ctrl+W", "erase the previous word"),
    ("Ctrl+A / Ctrl+E", "jump to the start / end of the line"),
    ("Up / Down", "bring back an earlier prompt, or move between its lines"),
)
CANCEL_KEYS = (
    ("Ctrl+C", "while generating: stop that image and return to the prompt"),
    ("", "at the prompt: clear the input (press twice in a row to quit)"),
    ("Ctrl+D", "at the prompt: quit, as 'exit' and 'quit' do"),
)
# Shown in interactive mode: a line that starts with - is read by the command-line
# parser, and what it sets holds for the prompts after it
OPTION_EXAMPLES = (
    ("--model lumina2", "switch the model; it loads, with its own steps and guidance"),
    ("-n 3", "images per prompt"),
    ("--seed 42", "the next image's seed, then 43, 44, ... ('--seed random' undoes)"),
    ("--steps 20 --guidance 3.5", "denoising steps and guidance scale"),
    ("--width 768 --height 1344", "image size"),
    ('-n 2 --prompt "..."', "set options and generate that prompt at once"),
    ("settings", "show the options in effect"),
    ("-h", "every option"),
)

# Prompt templates from the Lumina-Image-2.0 paper; the pipeline's own default is
# "superior". Pass a preset name or any free-form string to --system-prompt.
SYSTEM_PROMPTS = {
    "aesthetics": (
        "You are an assistant designed to generate high-quality images with "
        "highest degree of aesthetics based on user prompts."
    ),
    "alignment": (
        "You are an assistant designed to generate high-quality images with the "
        "highest degree of image-text alignment based on textual prompts."
    ),
    "superior": (
        "You are an assistant designed to generate superior images with the "
        "superior degree of image-text alignment based on textual prompts or "
        "user prompts."
    ),
}

try:
    import termios
except ImportError:
    termios = None  # Windows: what is typed ahead cannot be dropped


def resolve_device(device: str) -> torch.device:
    if device == "cuda":
        return torch.device("cuda")
    if device == "mps":
        return torch.device("mps")
    if device == "cpu":
        return torch.device("cpu")
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def resolve_dtype(device: torch.device, kind: str) -> torch.dtype:
    if device.type == "cuda":
        return torch.bfloat16
    if device.type == "mps":
        return MODELS[kind].mps_dtype
    return torch.float32


def check_size(width: int, height: int) -> None:
    if width % 16 != 0 or height % 16 != 0:
        raise fail(
            "width/height must be a multiple of 16 "
            "(VAE downscale factor 8 x transformer patch size 2)"
        )


def check_prompt(prompt: str) -> None:
    if not prompt.strip():
        raise fail(
            "--prompt is empty. A shell variable that is not set in this "
            'shell, such as "$IMAGE_PROMPT" in a new terminal, expands to nothing - '
            "set it first, or use -i to type prompts"
        )


def check_args(args: argparse.Namespace) -> None:
    check_size(args.width, args.height)
    if args.count < 1:
        raise fail("--count must be >= 1")


def resolve_model(model: str) -> tuple[str, str]:
    """Return (preset name, repo id or path) for a preset name, repo id or path."""
    if model in MODELS:
        return model, MODELS[model].repo
    # "FLUX.2-klein-4B", "models--Tongyi-MAI--Z-Image" -> "flux-2-klein-4b", ...
    name = re.sub(r"[^a-z0-9]+", "-", model.lower())
    if "klein-base" in name:
        # the undistilled klein checkpoints take 50 steps with CFG (FLUX 3's also
        # a different modular pipeline), so the distilled presets would misload them
        raise fail(
            "{} looks like a FLUX klein base checkpoint; the presets cover only the "
            "distilled klein models",
            model,
        )
    for pattern, kind in MODEL_NAMES:
        if pattern in name:
            return kind, model
    return "lumina2", model


def apply_model_defaults(args: argparse.Namespace) -> argparse.Namespace:
    args.kind, args.model = resolve_model(args.model)
    # steps/guidance are absent unless given (argparse.SUPPRESS)
    if "steps" not in args:
        args.steps = MODELS[args.kind].steps
    if "guidance" not in args:
        args.guidance = MODELS[args.kind].guidance
    elif args.kind in NO_GUIDANCE:
        warn("{} takes no guidance - --guidance is ignored", args.kind)
    return args


def seed_arg(value: str) -> int | None:
    """--seed: a number, or 'random' for a new random seed per image (the default),
    which takes a seed set in interactive mode back."""
    if value.lower() == "random":
        return None
    try:
        return int(value)
    except ValueError:
        raise argparse.ArgumentTypeError(
            f"{value!r} is neither a number nor 'random'"
        ) from None


def build_parser(defaults: bool = True) -> argparse.ArgumentParser:
    """The command-line parser. Without defaults it returns only the options given,
    as for a line typed in interactive mode."""

    def default(value: object) -> object:
        return value if defaults else argparse.SUPPRESS

    parser = argparse.ArgumentParser(
        description="Generate an image with a local text-to-image model "
        "(Hugging Face Diffusers)",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument(
        "--model",
        default=default("z-image-turbo"),
        help=f"Model preset ({', '.join(MODELS)}), or a Hugging Face repo id / local "
        "model directory of one of them, recognised by the model name in it",
    )
    parser.add_argument(
        "--prompt",
        default=default(
            "A serene photograph capturing the golden reflection of the sun on a vast expanse of water. "
            "The sun is positioned at the top center, casting a brilliant, shimmering trail of light "
            "across the rippling surface. The water is textured with gentle waves. "
            "Golden hour, photorealistic, peaceful, visually harmonious."
        ),
        help="Text prompt for image generation",
    )
    parser.add_argument(
        "--negative-prompt",
        default=default(None),
        help=f"{', '.join(sorted(NEGATIVE_PROMPT))} only. Negative prompt "
        "(default: empty string, the official recommendation)",
    )
    parser.add_argument(
        "--system-prompt",
        default=default("aesthetics"),
        help=f"lumina2 only. Preset name ({', '.join(SYSTEM_PROMPTS)}) or a free-form system prompt",
    )
    parser.add_argument("--width", type=int, default=default(1024))
    parser.add_argument("--height", type=int, default=default(1024))
    parser.add_argument(
        "--steps",
        type=int,
        default=argparse.SUPPRESS,
        help="Number of inference steps (default: "
        + ", ".join(f"{kind} {preset.steps}" for kind, preset in MODELS.items())
        + ")",
    )
    parser.add_argument(
        "--guidance",
        type=float,
        default=argparse.SUPPRESS,
        help="Guidance scale (default: "
        + ", ".join(
            f"{kind} {preset.guidance}"
            for kind, preset in MODELS.items()
            if kind not in NO_GUIDANCE
        )
        + f"; none for {', '.join(sorted(NO_GUIDANCE))})",
    )
    parser.add_argument(
        "--cfg-trunc-ratio", type=float, default=default(0.25), help="lumina2 only"
    )
    parser.add_argument(
        "--seed",
        type=seed_arg,
        default=default(None),
        help="Seed for reproducibility, or 'random' for a new one per image "
        "(default: random)",
    )
    parser.add_argument(
        "-n",
        "--count",
        type=int,
        default=default(1),
        help="Number of images to generate per prompt (each with a different seed)",
    )
    parser.add_argument(
        "--device", choices=["auto", "cuda", "mps", "cpu"], default=default("auto")
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=default(None),
        help="Output image path (default: outputs/<model>_<timestamp>.png)",
    )
    parser.add_argument(
        "--cpu-offload",
        action="store_true",
        default=default(False),
        help="Offload models to CPU to save VRAM (requires accelerate)",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        default=default(False),
        help="Use only the locally cached model files (HF_HUB_OFFLINE=1)",
    )
    parser.add_argument(
        "--timing",
        action="store_true",
        default=default(False),
        help="Print load/generate timing",
    )
    parser.add_argument(
        "-i",
        "--interactive",
        action="store_true",
        default=default(False),
        help="Keep the pipeline loaded and accept prompts repeatedly from stdin; "
        "a line that starts with - changes these options for the prompts after it",
    )
    return parser


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse argv, or sys.argv when it is None."""
    return build_parser().parse_args(argv)


def session_parser() -> argparse.ArgumentParser:
    """The parser for a line typed in interactive mode: what it returns holds only
    the options on that line."""
    return build_parser(defaults=False)


def timestamp() -> str:
    return datetime.now().strftime("%Y-%m-%d_%H-%M-%S")


def model_short_name(model: str) -> str:
    name = Path(model).name or model
    return re.sub(r"[^A-Za-z0-9]+", "-", name).strip("-").lower()


def expand_prompt(prompt: str) -> str:
    for name, sentences in PROMPT_MARKERS.items():
        prompt = prompt.replace(f"{{{name}}}", f" {sentences} ")
    return re.sub(r"\s+", " ", prompt).strip()


def warn_prompt(prompt: str, kind: str) -> None:
    if kind == "lumina2" and re.search(r"[가-힣]", prompt):
        warn(
            "Korean text in prompt. Lumina-2 was captioned in English and Chinese "
            "only, so Korean conditions the model far more weakly - an English "
            "prompt gives noticeably better results."
        )
    if kind == "flux3-klein" and len(prompt.split()) < FLUX3_MIN_PROMPT_WORDS:
        warn(
            "short prompt. FLUX 3 Klein is trained on full scene captions and runs "
            "here without its prompt upsampler, so a short prompt gives generic "
            "output - describe the whole scene in sentences."
        )
    if "{product}" in prompt and ("{realism}" in prompt or "{portrait}" in prompt):
        warn(
            "{product} asks for a clean advertising shot, which fights the skin "
            "texture {realism}/{portrait} ask for. Drop {product} for people."
        )


def resolve_negative_prompt(args: argparse.Namespace) -> str:
    if args.negative_prompt is not None:
        return args.negative_prompt
    return DEFAULT_NEGATIVE_PROMPT


def resolve_system_prompt(args: argparse.Namespace) -> str:
    return SYSTEM_PROMPTS.get(args.system_prompt, args.system_prompt)


def resolve_seed(base_seed: int | None, offset: int) -> int:
    if base_seed is None:
        return random.randint(0, 2**32 - 1)
    return base_seed + offset


def build_metadata(
    args: argparse.Namespace,
    raw_prompt: str,
    expanded_prompt: str,
    seed: int,
    gen_time: float,
    device: torch.device,
    dtype: torch.dtype,
) -> dict[str, str]:
    # record only what the pipeline actually received (see build_pipe_kwargs)
    model_only: dict[str, str] = {}
    if args.kind in NEGATIVE_PROMPT:
        model_only["negative_prompt"] = resolve_negative_prompt(args)
    if args.kind == "lumina2":
        model_only["system_prompt"] = resolve_system_prompt(args)
        model_only["cfg_trunc_ratio"] = str(args.cfg_trunc_ratio)
    guidance = {} if args.kind in NO_GUIDANCE else {"guidance": str(args.guidance)}
    return {
        "model": args.model,
        "prompt": expanded_prompt,
        "prompt_raw": raw_prompt,
        **model_only,
        "seed": str(seed),
        "steps": str(args.steps),
        **guidance,
        "width": str(args.width),
        "height": str(args.height),
        "device": str(device),
        "dtype": str(dtype),
        "generated_at": timestamp(),
        "gen_time_s": f"{gen_time:.1f}",
    }


def build_pipe_kwargs(args: argparse.Namespace, prompt: str) -> dict[str, Any]:
    """Call arguments for the selected pipeline; each takes a different set."""
    kwargs: dict[str, Any] = {
        "prompt": prompt,
        "height": args.height,
        "width": args.width,
        "num_inference_steps": args.steps,
    }
    # a modular pipeline only warns about an input it does not take, so leave out
    # what it would silently ignore
    if args.kind not in NO_GUIDANCE:
        kwargs["guidance_scale"] = args.guidance
    if args.kind in NEGATIVE_PROMPT:
        kwargs["negative_prompt"] = resolve_negative_prompt(args)
    if args.kind == "lumina2":
        kwargs.update(
            system_prompt=resolve_system_prompt(args),
            cfg_trunc_ratio=args.cfg_trunc_ratio,
            cfg_normalization=True,
        )
    return kwargs


def hub_offline() -> bool:
    """Whether HF_HUB_OFFLINE is set in the environment, read now: huggingface_hub
    reads it only once, at import."""
    value = os.environ.get("HF_HUB_OFFLINE", "").strip().lower()
    return value in {"1", "on", "yes", "true"}


def load_pipeline(kind: str, model: str, dtype: torch.dtype) -> Pipeline:
    """Load a preset's pipeline from a repo id or local path. It stays where it was
    loaded; place_pipeline moves it to the device."""
    pipeline = MODELS[kind].pipeline
    # --offline sets HF_HUB_OFFLINE after huggingface_hub has read it, and a modular
    # pipeline, which loads each component from the repo id itself, asks the Hub for
    # a sharded model's file list even when it was set in time - so pass it on
    offline = hub_offline()
    if not issubclass(pipeline, ModularPipeline):
        return pipeline.from_pretrained(model, dtype=dtype, local_files_only=offline)
    # FLUX 3 ships only as a modular pipeline, and its default blocks run a prompt
    # upsampler first: a separate 9B model (18.8GB) that does not fit next to the
    # 20GB model in 32GB. Drop that step and encode the prompt as given, as the
    # model card does for prompts that already are full captions.
    blocks = Flux3DistilledAutoBlocks()
    blocks.sub_blocks.pop("prompt_upsampler")
    pipe = Flux3DistilledModularPipeline(
        blocks=blocks,
        pretrained_model_name_or_path=model,
        # a modular pipeline has no enable_model_cpu_offload; place_pipeline
        # offloads through this instead
        components_manager=ComponentsManager(),
        local_files_only=offline,
    )
    # the model card loads the VAE in float32
    pipe.load_components(
        dtype={"vae": torch.float32, "default": dtype}, local_files_only=offline
    )
    # load_components only logs a warning for a component it cannot load, so stop
    # here rather than inside the first generation
    missing = [
        name
        for name in pipe.pretrained_component_names
        if pipe.components.get(name) is None
    ]
    if missing:
        raise fail(
            "could not load {} from {} - the warning above for each one has the "
            "cause. FLUX 3 Image Klein is gated: its files need the license accepted "
            "on the model page and `hf auth login`",
            ", ".join(missing),
            model,
        )
    return pipe


def place_pipeline(pipe: Pipeline, device: torch.device, cpu_offload: bool) -> None:
    """Move the pipeline to the device, or offload its models to the CPU."""
    if not cpu_offload:
        pipe.to(device)
    elif isinstance(pipe, ModularPipeline):
        # moves each model to the device for its forward pass, like
        # enable_model_cpu_offload does for a standard pipeline
        manager = pipe._components_manager
        if manager is None:
            raise RuntimeError("modular pipeline was loaded without a manager")
        manager.enable_auto_cpu_offload(device=device)
    else:
        pipe.enable_model_cpu_offload()


def denoiser(pipe: Pipeline) -> torch.nn.Module:
    """The denoising transformer. Lumina-2 calls it twice per step (CFG as a second
    pass) for the first --cfg-trunc-ratio of the steps; the others once per step,
    Z-Image with CFG batched into that one call."""
    module = pipe.components.get("transformer")
    if isinstance(module, torch.nn.Module):
        return module
    raise RuntimeError(f"{type(pipe).__name__} has no transformer loaded")


SPINNER_FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
SPINNER_INTERVAL = 0.1  # seconds between redraws


def clock(seconds: float) -> str:
    """A duration as M:SS, or H:MM:SS from an hour up."""
    minutes, secs = divmod(int(seconds), 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes}:{secs:02d}"


class Spinner:
    """A status line redrawn in place while one image is generated: a spinner frame,
    which image of --count, the phase (prompt encoding, denoising step k/n,
    decoding), the time so far and the time left. A step takes 5-36s on the M1
    Max, so the spinner shows that the run is alive between steps. It draws only
    on a terminal; anywhere else, such as a bench.py log, the pipeline's tqdm bar
    stays."""

    def __init__(self, stream: TextIO, label: str = "") -> None:
        self.stream = stream
        self.label = label
        self.enabled = stream.isatty()
        self.start = time.perf_counter()
        self.total = 0
        self.step = 0
        self.denoise_start: float | None = None
        self.step_time = 0.0  # when the last step finished
        self.decoding = False
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="spinner", daemon=True)

    def __enter__(self) -> Self:
        self.start = time.perf_counter()
        if self.enabled:
            self._thread.start()
        return self

    def __exit__(self, *exc: object) -> None:
        if self.enabled:
            self._stop.set()
            self._thread.join()
            # an empty line for what is printed next
            self.stream.write("\r\033[K")
            self.stream.flush()

    def begin_steps(self, total: int) -> None:
        self.total, self.step, self.decoding = total, 0, False
        self.denoise_start = self.step_time = time.perf_counter()

    def advance(self, n: int = 1) -> None:
        self.step += n
        self.step_time = time.perf_counter()

    def end_steps(self) -> None:
        self.decoding = True

    def status(self, now: float) -> str:
        parts = [self.label] if self.label else []
        left = None
        if self.decoding:
            parts.append("decoding")
        elif self.denoise_start is None:
            parts.append("encoding prompt")
        else:
            parts.append(f"step {self.step}/{self.total}")
            if self.step:
                per_step = (self.step_time - self.denoise_start) / self.step
                left = per_step * (self.total - self.step) - (now - self.step_time)
        parts.append(f"{clock(now - self.start)} elapsed")
        if left is not None:
            parts.append(f"~{clock(max(left, 0))} left")
        return " · ".join(parts)

    def _run(self) -> None:
        for frame in itertools.cycle(SPINNER_FRAMES):
            # a line wider than the terminal wraps, and \r redraws only its last row
            width = shutil.get_terminal_size().columns - 3
            status = self.status(time.perf_counter())[:width]
            frame = c(frame, C_OPTION, stream=self.stream)
            self.stream.write(f"\r\033[K{frame} {status}")
            self.stream.flush()
            if self._stop.wait(SPINNER_INTERVAL):
                return


class StepCount:
    """Stands in for a pipeline's tqdm progress bar while the spinner draws: it
    passes the denoising steps on to the spinner and draws nothing itself."""

    def __init__(
        self,
        spinner: Spinner,
        iterable: Iterable[Any] | None = None,
        total: int | None = None,
    ) -> None:
        self.spinner = spinner
        self.iterable = iterable
        if total is None and isinstance(iterable, Sized):
            total = len(iterable)
        spinner.begin_steps(total or 0)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def __iter__(self) -> Iterator[Any]:
        for item in self.iterable or ():
            yield item
            self.update()
        self.close()

    def update(self, n: int = 1) -> None:
        self.spinner.advance(n)

    def close(self) -> None:
        self.spinner.end_steps()


def progress_owners(pipe: Pipeline) -> list[Any]:
    """What makes the pipeline's progress bars: a standard pipeline itself, or for
    a modular pipeline the loop blocks nested in the block tree it runs
    (pipe._blocks - pipe.blocks is a copy), which pipe.set_progress_bar_config
    does not reach."""
    if not isinstance(pipe, ModularPipeline):
        return [pipe] if hasattr(pipe, "progress_bar") else []
    owners: list[Any] = []
    todo: list[Any] = [pipe._blocks]
    while todo:
        block = todo.pop()
        if hasattr(block, "progress_bar"):
            owners.append(block)
        todo.extend(getattr(block, "sub_blocks", {}).values())
    return owners


@contextlib.contextmanager
def counting_steps(pipe: Pipeline, spinner: Spinner) -> Iterator[None]:
    """Send the pipeline's denoising steps to the spinner instead of a tqdm bar,
    for one generation."""
    owners = progress_owners(pipe)

    def progress_bar(
        iterable: Iterable[Any] | None = None, total: int | None = None
    ) -> StepCount:
        return StepCount(spinner, iterable, total)

    # an instance attribute shadows the progress_bar method until it is deleted
    for owner in owners:
        owner.progress_bar = progress_bar
    try:
        yield
    finally:
        for owner in owners:
            del owner.progress_bar


def generate_image(
    pipe: Pipeline,
    prompt: str,
    args: argparse.Namespace,
    seed: int,
    index: int = 0,
) -> tuple[Image.Image, float]:
    """Generate image `index` (0-based) of --count; returns it and the seconds the
    pipeline took."""
    generator = torch.Generator("cpu").manual_seed(seed)
    kwargs = build_pipe_kwargs(args, prompt)
    label = f"image {index + 1}/{args.count}" if args.count > 1 else ""
    # the pipeline's own prints are hidden below, so the spinner takes stdout first
    spinner = Spinner(sys.stdout, label)
    steps = (
        counting_steps(pipe, spinner) if spinner.enabled else contextlib.nullcontext()
    )
    with spinner, steps, contextlib.redirect_stdout(io.StringIO()):
        t1 = time.perf_counter()
        if isinstance(pipe, ModularPipeline):
            # a modular pipeline returns its state; output= picks one value of it
            image = pipe(**kwargs, generator=generator, output="images")[0]
        else:
            image = pipe(**kwargs, generator=generator).images[0]
    gen_time = time.perf_counter() - t1
    return image, gen_time


def save_image(
    image: Image.Image,
    output: Path,
    gen_time: float,
    count: int,
    index: int,
    metadata: dict[str, str] | None = None,
) -> None:
    stem = f"{output.stem}_{index:03d}" if count > 1 else output.stem
    output = output.with_name(stem + output.suffix)
    output.parent.mkdir(parents=True, exist_ok=True)
    if metadata:
        pnginfo = PngInfo()
        for key, value in metadata.items():
            pnginfo.add_text(key, value)
        image.save(output, pnginfo=pnginfo)
    else:
        image.save(output)
    info("generation took {} -> saved to {}", f"{gen_time:.1f}s", output)


def wrap(text: str, indent: int = 4) -> str:
    pad = " " * indent
    return textwrap.fill(
        text,
        width=78,
        initial_indent=pad,
        subsequent_indent=pad,
        break_on_hyphens=False,
    )


def marker_guide() -> str:
    lines = [c("[info] prompt markers (type 'help' to show this again):", C_HEADING)]
    for name, sentences in PROMPT_MARKERS.items():
        lines.append(f"  {c(f'{{{name}}}', C_LABEL)}")
        lines.append(wrap(sentences, indent=6))
    lines.append(f"  {c('exit', C_OPTION)} or {c('quit', C_OPTION)} to stop")
    lines.append("")
    lines.append(c("[info] how to write a prompt:", C_HEADING))
    for tip in PROMPT_TIPS:
        lines.append(f"  - {wrap(tip, indent=4).lstrip()}")
    lines.append("")
    lines.append(c("[info] bad - comma-separated tags, Korean:", C_HEADING))
    lines.append(c(wrap(BAD_EXAMPLE), C_MESSAGE))
    lines.append(c("[info] good - English, whole scene described:", C_HEADING))
    lines.append(c(wrap(GOOD_EXAMPLE), C_GOOD))
    lines.append("")
    lines.append(option_guide())
    lines.append("")
    lines.append(key_guide())
    return "\n".join(lines)


def option_guide() -> str:
    lines = [
        c(
            "[info] options - a line that starts with - sets them, as on the command "
            "line, for the prompts after it:",
            C_HEADING,
        )
    ]
    for example, what in OPTION_EXAMPLES:
        lines.append(f"  {c(f'{example:<27}', C_OPTION)}{what}")
    return "\n".join(lines)


def key_guide() -> str:
    keys = [*EDIT_KEYS, *CANCEL_KEYS]
    lines = [c("[info] keys while typing a prompt:", C_HEADING)]
    for key, what in keys:
        lines.append(f"  {c(f'{key:<16}', C_OPTION)}{what}")
    return "\n".join(lines)


class Loaded(NamedTuple):
    pipe: Pipeline
    device: torch.device
    dtype: torch.dtype
    seconds: float  # how long loading took


def open_pipeline(args: argparse.Namespace) -> Loaded:
    """Load args.model for args.device and place it there."""
    device = resolve_device(args.device)
    dtype = resolve_dtype(device, args.kind)
    info("device={} dtype={} model={}", device, dtype, args.model)
    if args.offline:
        os.environ["HF_HUB_OFFLINE"] = "1"
    t0 = time.perf_counter()
    pipe = load_pipeline(args.kind, args.model, dtype)
    seconds = time.perf_counter() - t0
    info("loaded pipeline in {}", f"{seconds:.1f}s")
    info("components: {}", ", ".join(pipe.components))
    place_pipeline(pipe, device, args.cpu_offload)
    return Loaded(pipe, device, dtype, seconds)


def release_memory(device: torch.device) -> None:
    """Hand back the memory of a pipeline nothing refers to any more, so the next
    model has room: two of the 20GB models do not fit in 32GB together."""
    gc.collect()
    if device.type == "mps":
        torch.mps.empty_cache()
    elif device.type == "cuda":
        torch.cuda.empty_cache()


def settings_message(args: argparse.Namespace) -> str:
    guidance = "none" if args.kind in NO_GUIDANCE else args.guidance
    seed = "random" if args.seed is None else args.seed
    return message(
        "info",
        "model={} n={} steps={} guidance={} seed={} size={}x{}",
        args.kind,
        args.count,
        args.steps,
        guidance,
        seed,
        args.width,
        args.height,
    )


def read_options(parser: argparse.ArgumentParser, line: str) -> dict[str, Any] | None:
    """The options on a line typed in interactive mode, read by the command-line
    parser. None when there are none to apply: the line asked for -h, or was
    wrong - which the parser, or this, has already said."""
    try:
        tokens = shlex.split(line)
    except ValueError as e:
        print(message("error", "could not read the options: {}", e), file=sys.stderr)
        return None
    try:
        given, extra = parser.parse_known_args(tokens)
    except SystemExit:
        return None
    if extra:
        print(
            message(
                "error",
                "not an option: {} - a prompt goes on a line of its own, or in "
                '--prompt "..."',
                " ".join(extra),
                stream=sys.stderr,
            ),
            file=sys.stderr,
        )
        return None
    return vars(given)


def apply_options(
    args: argparse.Namespace, given: dict[str, Any]
) -> tuple[argparse.Namespace, bool]:
    """A copy of args with the options typed in interactive mode applied, and
    whether the pipeline has to be loaded again for them. A value that cannot be
    used raises SystemExit and leaves args as it was."""
    given = {k: v for k, v in given.items() if k != "interactive"}
    new = argparse.Namespace(**vars(args))
    if "model" in given:
        new.kind, new.model = resolve_model(given.pop("model"))
        if new.kind != args.kind:
            # steps and guidance set for one model mean nothing for another
            new.steps = MODELS[new.kind].steps
            new.guidance = MODELS[new.kind].guidance
    for key, value in given.items():
        setattr(new, key, value)
    if "guidance" in given and new.kind in NO_GUIDANCE:
        warn("{} takes no guidance - --guidance is ignored", new.kind)
    check_args(new)
    reload = any(
        getattr(new, key) != getattr(args, key)
        for key in ("kind", "model", "device", "cpu_offload")
    )
    return new, reload


def switch_pipeline(
    load: Callable[[argparse.Namespace], Loaded],
    new: argparse.Namespace,
    old: argparse.Namespace,
) -> tuple[Loaded, argparse.Namespace]:
    """Load the pipeline for the new options, or, when it will not load, the one
    for the old options again; returns it with the options it was loaded for."""
    try:
        return load(new), new
    # loading fails many ways (not cached, out of memory, a bad config), and any
    # of them should leave the session with a model rather than end it
    except (Exception, SystemExit) as e:  # noqa: BLE001
        if not isinstance(e, SystemExit):
            reason = f"{type(e).__name__}: {e}"
            e = message(
                "error", "could not load {}: {}", new.model, reason, stream=sys.stderr
            )
        # a SystemExit comes from fail(), already an [error] message
        print(e, file=sys.stderr)
        info("loading {} again", old.model)
        return load(old), old


def vis(text: str) -> bytes:
    """A prompt as one line of the history file: spaces, control characters and
    backslashes as octal escapes (a space is \\040), as libedit writes them."""
    return b"".join(
        b"\\%03o" % byte if byte <= 32 or byte in (92, 127) else bytes([byte])
        for byte in text.encode()
    )


def unvis(line: bytes) -> str:
    """The prompt a line of the history file holds: vis() undone."""
    raw = re.sub(rb"\\([0-7]{3})", lambda m: bytes([int(m[1], 8)]), line)
    return raw.decode(errors="replace")


class PromptHistory(History):
    """The prompts typed before, in HISTORY_FILE. Kept in the format readline
    (libedit) wrote it in, so the prompts typed before prompt_toolkit read them
    are still there: a header line, then a prompt a line, written by vis(). A
    file without the header (GNU readline's) has a prompt a line as it is."""

    def __init__(self, path: Path) -> None:
        super().__init__()
        self.path = path

    def load_history_strings(self) -> Iterable[str]:
        try:
            lines = self.path.read_bytes().splitlines()
        except OSError:
            return []
        if lines and lines[0] == HISTORY_HEADER:
            prompts = [unvis(line) for line in lines[1:]]
        else:
            prompts = [line.decode(errors="replace") for line in lines]
        return [prompt for prompt in reversed(prompts) if prompt]  # newest first

    def store_string(self, string: str) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a+b") as f:
            f.seek(0)
            head = f.read(len(HISTORY_HEADER))
            if not head:
                f.write(HISTORY_HEADER + b"\n")
            if not head or head == HISTORY_HEADER:
                line = vis(string)
            else:
                line = " ".join(string.split()).encode()
            f.write(line + b"\n")


# the kitty keyboard protocol, at its first level ("disambiguate escape codes"):
# on, the terminal sends Shift+Enter and other keys with modifiers as CSI u codes
KITTY_KEYS_ON = "\x1b[>1u"
KITTY_KEYS_OFF = "\x1b[<u"
# what Shift+Enter becomes for the prompt: the keys of Alt+Enter, bound to a new
# line, so the terminals that send Shift+Enter as ESC Enter work as well
NEWLINE = (Keys.Escape, Keys.ControlM)


def kitty_sequences() -> dict[str, Keys | tuple[Keys | str, ...]]:
    """What the prompt makes of the CSI u codes a terminal sends once KITTY_KEYS_ON
    is written: Enter with Shift (or any modifier) starts a new line, Ctrl+letter
    and Alt+letter keep their usual meaning, Esc is Esc, and the rest are ignored
    rather than typed in as text."""
    table: dict[str, Keys | tuple[Keys | str, ...]] = {}
    for modifier in range(2, 9):  # 1 + the bits shift 1, alt 2, ctrl 4
        alt, ctrl = (modifier - 1) & 2, (modifier - 1) & 4
        for code in range(128):
            key: Keys | tuple[Keys | str, ...] = Keys.Ignore
            letter = chr(code).upper() if chr(code).isalpha() else ""
            if ctrl and letter:
                key = getattr(Keys, f"Control{letter}")
                if alt:
                    key = (Keys.Escape, key)
            elif alt and not ctrl and 32 < code < 127:
                key = (Keys.Escape, chr(code))
            table[f"\x1b[{code};{modifier}u"] = key
        # Enter, keypad Enter, and Enter in xterm's modifyOtherKeys form
        for enter in (f"13;{modifier}u", f"57414;{modifier}u", f"27;{modifier};13~"):
            table[f"\x1b[{enter}"] = NEWLINE
        table[f"\x1b[32;{modifier}u"] = Keys.ControlSpace if ctrl else Keys.Ignore
    table["\x1b[27u"] = Keys.Escape
    table["\x1b[57414u"] = Keys.ControlM
    table["\x1b[9;2u"] = Keys.BackTab
    table["\x1b[127;3u"] = (Keys.Escape, Keys.ControlH)
    return table


def kitty_keys() -> bool:
    """Whether the terminal can tell Shift+Enter from Enter. Asks it: a terminal
    that speaks the kitty keyboard protocol answers its query (CSI ? u) before the
    device attributes one (CSI c), which every terminal answers. Others send
    Shift+Enter as Enter."""
    if termios is None or not (sys.stdin.isatty() and sys.stdout.isatty()):
        return False
    fd = sys.stdin.fileno()
    saved = termios.tcgetattr(fd)
    raw = [*saved[:6], list(saved[6])]
    raw[3] &= ~(termios.ICANON | termios.ECHO)
    raw[6][termios.VMIN] = 0
    raw[6][termios.VTIME] = 0
    reply = b""
    termios.tcsetattr(fd, termios.TCSANOW, raw)
    try:
        sys.stdout.write("\x1b[?u\x1b[c")
        sys.stdout.flush()
        deadline = time.monotonic() + 0.5
        while not re.search(rb"\x1b\[\?[\d;]*c", reply):
            left = deadline - time.monotonic()
            if left <= 0 or not select.select([fd], [], [], left)[0]:
                break
            reply += os.read(fd, 1024)
    finally:
        termios.tcsetattr(fd, termios.TCSANOW, saved)
    return re.search(rb"\x1b\[\?\d+u", reply) is not None


def prompt_session(history: History | None = None, **io: Any) -> PromptSession:
    """The prompt for a terminal: a paste stays whole however many lines it has
    (bracketed paste), and Shift+Enter, Alt+Enter or Ctrl+J start a new line
    where Enter would send the prompt. `io` passes input and output on, for tests."""
    ANSI_SEQUENCES.update(kitty_sequences())
    keys = KeyBindings()

    @keys.add(*NEWLINE)
    @keys.add("c-j")
    def _newline(event: KeyPressEvent) -> None:
        event.current_buffer.insert_text("\n")

    return PromptSession(
        history=history,
        key_bindings=keys,
        prompt_continuation=lambda width, *_: " " * width,
        **io,
    )


def line_reader() -> Callable[[str], str]:
    """How run_interactive reads what is typed. On a terminal, prompt_session()
    with the history in HISTORY_FILE, and the kitty keyboard protocol on while it
    reads, so that the terminal reports Shift+Enter apart from Enter. Prompts piped
    in are read with input(), a line each."""
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        return lambda text: input(text)
    session = prompt_session(PromptHistory(HISTORY_FILE))
    kitty = kitty_keys()
    if not kitty:
        info("this terminal sends Shift+Enter as Enter - Ctrl+J starts a new line")

    def read(text: str) -> str:
        if kitty:
            sys.stdout.write(KITTY_KEYS_ON)
            sys.stdout.flush()
        try:
            return session.prompt(text)
        finally:
            if kitty:
                sys.stdout.write(KITTY_KEYS_OFF)
                sys.stdout.flush()

    return read


def discard_typeahead() -> bool:
    """Drop what was typed while the pipeline was busy - an Enter pressed while a
    step took long, or text pasted meanwhile - so that it is not taken as the next
    prompt; returns whether there was any. Only on a terminal: prompts piped in
    are all meant."""
    if termios is None or not sys.stdin.isatty():
        return False
    pending = bool(select.select([sys.stdin], [], [], 0)[0])
    termios.tcflush(sys.stdin, termios.TCIFLUSH)
    return pending


def run_interactive(
    args: argparse.Namespace,
    load: Callable[[argparse.Namespace], Loaded] = open_pipeline,
) -> None:
    """Load the pipeline once and generate for every prompt typed. A line that
    starts with - sets options, as on the command line, for the prompts after it;
    a different model is loaded in place of the current one."""
    # the only reference to the pipeline, so that switching models frees it
    loaded = load(args)
    info(
        "interactive mode - type a prompt and press Enter, or a line of options "
        "(see below). 'exit', 'quit' or Ctrl+D to stop."
    )
    print(marker_guide())
    print(settings_message(args))
    read = line_reader()
    parser = session_parser()
    counter = 0  # prompts generated, for the file names
    made = 0  # images since the seed was set, for the next seed
    quit_armed = False  # a second Ctrl+C in a row at the prompt quits
    try:
        while True:
            try:
                line = read("prompt> ").strip()
            except EOFError:
                break
            except KeyboardInterrupt:
                if quit_armed:
                    raise
                quit_armed = True
                # the prompt has already moved on to a new line
                info("input cleared. Ctrl+C again or 'exit' quits.")
                continue
            quit_armed = False
            # an empty line, such as an Enter pressed while waiting, is no command
            if not line:
                continue
            if line.lower() in ("exit", "quit", "q"):
                break
            if line.lower() == "help":
                print(marker_guide())
                continue
            if line.lower() == "settings":
                print(settings_message(args))
                continue
            prompt = line
            if line.startswith("-"):
                given = read_options(parser, line)
                if given is None:
                    continue
                try:
                    new, reload = apply_options(args, given)
                except SystemExit as e:
                    print(e, file=sys.stderr)
                    continue
                if reload:
                    device = loaded.device
                    del loaded  # free the current model before the next one loads
                    release_memory(device)
                    loaded, new = switch_pipeline(load, new, args)
                    discard_typeahead()
                if "seed" in given:
                    made = 0
                args = new
                print(settings_message(args))
                if "prompt" not in given:
                    continue
                prompt = args.prompt
            warn_prompt(prompt, args.kind)
            try:
                for i in range(args.count):
                    seed = resolve_seed(args.seed, made)
                    made += 1
                    info("seed={} - generating, Ctrl+C to stop", seed)
                    expanded_prompt = expand_prompt(prompt)
                    image, gen_time = generate_image(
                        loaded.pipe, expanded_prompt, args, seed, i
                    )
                    base = args.output or DEFAULT_OUTPUT
                    output = base.parent / (
                        f"{model_short_name(args.model)}_{timestamp()}_{counter:03d}"
                        f"{base.suffix}"
                    )
                    metadata = build_metadata(
                        args,
                        prompt,
                        expanded_prompt,
                        seed,
                        gen_time,
                        loaded.device,
                        loaded.dtype,
                    )
                    save_image(image, output, gen_time, args.count, i, metadata)
            except KeyboardInterrupt:
                info("\ngeneration stopped - back to the prompt")
            counter += 1
            if discard_typeahead():
                warn("dropped what was typed while generating - type it again")
    except KeyboardInterrupt:
        info("\ninterrupted")
    info("bye")


def run_batch(
    pipe: Pipeline,
    args: argparse.Namespace,
    device: torch.device,
    dtype: torch.dtype,
) -> float:
    """Generate --count images for --prompt; returns the total generation time."""
    warn_prompt(args.prompt, args.kind)
    total_gen = 0.0
    saved = 0
    try:
        for i in range(args.count):
            seed = resolve_seed(args.seed, i)
            info("seed={} - generating, Ctrl+C to stop", seed)
            expanded_prompt = expand_prompt(args.prompt)
            image, gen_time = generate_image(pipe, expanded_prompt, args, seed, i)
            output = args.output or Path("outputs") / (
                f"{model_short_name(args.model)}_{timestamp()}.png"
            )
            metadata = build_metadata(
                args, args.prompt, expanded_prompt, seed, gen_time, device, dtype
            )
            save_image(image, output, gen_time, args.count, i, metadata)
            total_gen += gen_time
            saved += 1
    except KeyboardInterrupt:
        info("\ngeneration stopped - saved {} of {} image(s)", saved, args.count)
        # 130 = 128 + SIGINT, what a shell reports for a command stopped by Ctrl+C
        raise SystemExit(130) from None
    info("total generation took {} for {} image(s)", f"{total_gen:.1f}s", args.count)
    return total_gen


def main() -> None:
    setup_output()
    args = apply_model_defaults(parse_args())
    check_args(args)
    if args.interactive:
        # it loads the pipeline itself, so that it alone holds it and can swap it
        run_interactive(args)
        return
    check_prompt(args.prompt)

    loaded = open_pipeline(args)
    load_time = loaded.seconds
    total_gen = run_batch(loaded.pipe, args, loaded.device, loaded.dtype)
    if args.timing:
        print(
            message(
                "timing",
                "load={} generate={} total={}",
                f"{load_time:.1f}s",
                f"{total_gen:.1f}s",
                f"{load_time + total_gen:.1f}s",
            )
        )


if __name__ == "__main__":
    main()
