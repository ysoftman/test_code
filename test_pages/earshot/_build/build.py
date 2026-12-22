"""earshot 데모 페이지의 소리 파일과 data.json 을 earshot 으로 다시 만든다. 배포하지 않는 작업용 스크립트다.

    python3.12 -m venv /tmp/earshot-venv
    /tmp/earshot-venv/bin/pip install "earshot @ git+https://github.com/Leonxlnx/earshot@7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
    /tmp/earshot-venv/bin/python test_pages/earshot/_build/build.py

ffmpeg 가 PATH 에 있어야 한다 (webm · mp3 인코딩). 모델(listen extra)은 쓰지 않는다.

하는 일
  1. REQUESTS 의 말 그대로 earshot make 를 불러 테이크 3개(루프는 1개)를 만들고, 「also」 로 받은 대안도 하나씩
     → sounds/req/*.webm|mp3, 파형 봉우리와 earshot 이 돌려준 요약 줄은 data.json
  2. 기본 세트 4개(ui · game · arcade · film)를 스프라이트 한 파일씩 → sounds/set/<set>/sprite.webm|mp3 + 지도
  3. anidoodle 데모의 효과음 큐 시트(../anidoodle/sfx/cues.json)에서 획 · 낙관 큐를 골라 earshot 소리를 그 프레임에
     놓은 사운드트랙 → sounds/film/<id>.webm|mp3. 어떤 말로 물었고 무엇이 나왔는지(틀린 답 포함)도 data.json
같은 earshot 버전이면 같은 인자가 같은 샘플을 만든다 (earshot README 「Takes」).
"""

import itertools
import json
import os
import re
import shutil
import sys
import tempfile

import earshot
import numpy as np
import soundfile as sf
from earshot.features import integrated_lufs
from earshot.make import make, make_set
from earshot.synth import master

DEMO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANIDOODLE = os.path.join(os.path.dirname(DEMO), "anidoodle")
SR = 48000
FORMATS = (
    "webm",
    "mp3",
)  # earshot README: 웹에는 webm,mp3 (Safari 18.4 이전은 Ogg Vorbis 를 못 튼다)
# mp3 는 webm(Opus)을 못 트는 브라우저용 예비라 earshot 기본(128k)의 절반으로 쓴다. webm 은 earshot 기본 64k
BITRATE = {"webm": None, "mp3": "64k"}
ALT_MAX_S = 3.0  # 「also」 대안은 미리듣기라 앞 3초만 (앰비언스 대안은 8–20초 루프다)

# 01 말로 요청하기: README 「How to ask」 의 각 줄을 하나씩 보여 주는 요청. (말, 무엇을 보여 주나, make 옵션)
REQUESTS = [
    (
        "a soft success sound for a finance app",
        "일(job) 이름",
        "「success」 라는 일로 디자인을 고른다. 앱 이름 같은 장소 말은 아무것도 고르지 않는다",
        {},
    ),
    (
        "a notification",
        "일(job) 이름",
        "인터페이스 소리는 악기 없이 손이 하는 일(노크)로 만든다",
        {},
    ),
    (
        "the opposite of a success sound",
        "부정 · 비교",
        "「~의 반대」 를 읽어 error 쪽으로 간다",
        {},
    ),
    (
        "a much bigger, darker whoosh",
        "느낌 → 8개 축",
        "bigger 는 size, darker 는 bright 축의 오프셋이 된다",
        {},
    ),
    (
        "rain on a tarp",
        "표면 · 장소",
        "on 뒤의 표면(방수포)이 없으면 가장 가까운 표면을 쓰고 그렇다고 말한다",
        {"dur": 6, "n": 1},
    ),
    ("a footstep on gravel", "한 번", "단수는 사건 한 번 (발자국 하나)", {}),
    ("footsteps on gravel", "동작", "복수는 사람이 하는 동작 전체 (걷기)", {}),
    ("three knocks", "횟수", "숫자는 사건 수가 된다", {}),
    (
        "a notification on a harp",
        "악기(voice)",
        "음악을 청하는 말이 있을 때만 악기로 연주한다",
        {},
    ),
    (
        "8-bit coin pickup",
        "재료",
        "8-bit · retro · chiptune 은 칩 사운드만 허락한다",
        {},
    ),
    ("a kalimba note in E", "숫자 · 음높이", "음 이름(E)이 음높이가 된다", {}),
    (
        "a fire alarm",
        "카탈로그에 없는 것",
        "화재경보기는 없다. 가장 가까운 소리를 주되 「추측」 이라고 밝히고, build 로 만들 길을 알려 준다",
        {},
    ),
    (
        "a car crash",
        "레시피",
        "없는 소리를 요리책 레시피(녹음 학습 소리 다섯 개를 겹친 JSON)로 만든다",
        {},
    ),
    ("a campfire", "루프", "앰비언스는 이음매 없는 루프로 만든다", {"dur": 8, "n": 1}),
]

# 03 anidoodle 필름: 물어본 순서 그대로. role 은 큐 시트의 어떤 큐에 쓰나 (stroke = 획, seal = 낙관, click = 첫 획 직전)
FILMS = {
    "pocketWatch": [
        (
            "a ballpoint pen drawing on paper",
            None,
            "고른 것은 볼펜을 딸깍 누르는 소리다. drawing 은 이해하지 못했다",
        ),
        (
            "a pencil writing on paper",
            "stroke",
            "고쳐 물으니 종이에 연필로 쓰는 녹음에서 배운 소리. 획 큐마다 다른 시드로 한 테이크씩",
        ),
        (
            "a pen clicked",
            "click",
            "처음에 잘못 받은 그 소리는 첫 획 직전에 펜을 누르는 소리로 쓴다",
        ),
    ],
    "mukmae": [
        (
            "a soft brush painting ink on paper",
            None,
            "붓 소리는 카탈로그에 없다. 스네어 드럼 브러시를 고르고 「추측」 이라고 밝혔다",
        ),
        (
            "a much softer, darker pencil writing on paper",
            "stroke",
            "가장 가까운 연필 소리를 더 부드럽고 어둡게 (느낌 축). 붓 대신이다",
        ),
        ("a rubber stamp pressed on paper", "seal", "마지막 낙관 큐에 고무 도장"),
    ],
}
FILM_LUFS = -20.0


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def peaks(y, bins=72):
    """파형 그림용: 구간마다 두 채널 절댓값의 최대 (0–100)"""
    a = np.abs(y).max(axis=1) if y.ndim == 2 else np.abs(y)
    edges = np.linspace(0, len(a), bins + 1).astype(int)
    m = max(float(a.max()), 1e-9)
    return [
        round(100 * float(a[s:e].max()) / m) if e > s else 0
        for s, e in itertools.pairwise(edges)
    ]


def encode(y, base):
    """earshot 의 writer(ffmpeg)로 webm(Opus 64k) · mp3(BITRATE) 두 포맷을 쓴다. base 는 확장자 없는 경로"""
    for f in FORMATS:
        master.write(f"{base}.{f}", y, sr=SR, bitrate=BITRATE[f])
    return os.path.relpath(base, DEMO)


def fade(y, a=0.015, b=0.04):
    """앞 a 초 페이드인, 끝 b 초 페이드아웃 (잘라 쓴 조각의 클릭을 막는다)"""
    y = y.copy()
    na, nb = min(len(y), int(a * SR)), min(len(y), int(b * SR))
    if na:
        y[:na] *= np.linspace(0, 1, na)[:, None]
    if nb:
        y[len(y) - nb :] *= np.linspace(1, 0, nb)[:, None]
    return y


def put(mix, y, at, gain_db=0.0):
    """y 를 mix 의 at 초 자리에 gain_db 만큼 더한다. 앞뒤로 넘치는 부분은 버린다"""
    i = round(at * SR)
    if i < 0:
        y, i = y[-i:], 0
    m = min(len(y), len(mix) - i)
    if m > 0:
        mix[i : i + m] += y[:m] * 10 ** (gain_db / 20)


def read_json(path):
    with open(path) as fh:
        return json.load(fh)


def clean_summary(text, tmp):
    return text.replace(tmp + os.sep, "")


def also_ids(r):
    """「also」 후보. 고른 것이 추측이면 earshot 이 요약 줄에 r["also"] 와 다른 후보를 적으므로 그 줄을 따른다"""
    m = re.search(
        r"^also \(the pick is a guess: .*?\): (.*)\. Name one with",
        r["summary"],
        re.MULTILINE,
    )
    return [a.split(" (")[0] for a in m[1].split(", ")] if m else r["also"]


def requests(tmp):
    out = os.path.join(DEMO, "sounds", "req")
    os.makedirs(out, exist_ok=True)
    rows = []
    for want, tag, ko, opts in REQUESTS:
        kw = dict(opts)
        n = kw.pop("n", 3)
        s = slug(want)
        r = make(want, out=os.path.join(tmp, f"{s}.wav"), n=n, **kw)
        takes = []
        for i, (p, meta) in enumerate(zip(r["files"], r["takes"])):
            y, sr = sf.read(p, always_2d=True)
            assert sr == SR, sr
            takes.append(
                {
                    "file": encode(y, os.path.join(out, f"{s}-{i + 1}")),
                    "dur": round(meta["dur_s"], 2),
                    "peak": None
                    if meta.get("peak_s") is None
                    else round(meta["peak_s"], 2),
                    "lufs": round(meta["lufs_max"], 1),
                    "loop": bool(meta.get("loop")),
                    "w": peaks(y),
                }
            )
        also = []
        for alt in also_ids(r):
            a = make(
                want, sound=alt, out=os.path.join(tmp, f"{s}--{slug(alt)}.wav"), **kw
            )
            y, _ = sf.read(a["files"][0], always_2d=True)
            cut = len(y) > ALT_MAX_S * SR
            if cut:
                y = fade(y[: int(ALT_MAX_S * SR)], 0.0, 0.3)
            also.append(
                {
                    "sound": alt,
                    "cut": cut,
                    "file": encode(y, os.path.join(out, f"{s}--{slug(alt)}")),
                }
            )
        rows.append(
            {
                "want": want,
                "tag": tag,
                "ko": ko,
                "opts": {k: v for k, v in opts.items() if k != "n"},
                "sound": r["sound"],
                "why": r["why"],
                "unknown": r["unknown"],
                "notIn": r["not_in_sound"],
                "summary": clean_summary(r["summary"], tmp),
                "takes": takes,
                "also": also,
            }
        )
        print(
            f"req   {want!r:46} → {r['sound']:18} {len(takes)} takes, {len(also)} also"
        )
    return rows


def sets(tmp):
    res = {}
    for name in ("ui", "game", "arcade", "film"):
        work = os.path.join(tmp, f"set-{name}")
        # 스프라이트를 wav 로 받아 요청 소리와 같은 설정으로 인코딩한다 (make_set 은 mp3 를 128k 로 쓴다)
        make_set(name, out=work, fmt="wav", sprite="sprite")
        dst = os.path.join(DEMO, "sounds", "set", name)
        os.makedirs(dst, exist_ok=True)
        y, _ = sf.read(os.path.join(work, "sprite.wav"), always_2d=True)
        encode(y, os.path.join(dst, "sprite"))
        sprite = read_json(os.path.join(work, "sprite.json"))["sprite"]
        manifest = read_json(os.path.join(work, "manifest.json"))
        res[name] = {
            "file": os.path.relpath(os.path.join(dst, "sprite"), DEMO),
            "sounds": [
                {
                    "name": m["name"],
                    "sound": m["sound"],
                    "dur": round(m["dur_s"], 2),
                    "lufs": round(m["lufs_max"], 1),
                    "at": sprite[m["name"]],
                }
                for m in manifest["sounds"]
            ],
        }
        print(
            f"set   {name:8} {len(manifest['sounds'])} sounds → sounds/set/{name}/sprite.webm|mp3"
        )
    return res


def films(tmp):
    cues_all = read_json(os.path.join(ANIDOODLE, "sfx", "cues.json"))
    styles = {s["id"]: s for s in read_json(os.path.join(ANIDOODLE, "styles.json"))}
    out = os.path.join(DEMO, "sounds", "film")
    os.makedirs(out, exist_ok=True)
    res = {}
    for fid, asks in FILMS.items():
        fps, frames = (
            (styles[fid]["fps"], styles[fid]["frames"]) if fid in styles else (30, 540)
        )
        cues = cues_all[fid]["cues"]
        n = int((frames / fps + 0.6) * SR)
        mix = np.zeros((n, 2))
        rows, role_of = [], {}
        for want, role, ko in asks:
            r = make(want, out=os.path.join(tmp, f"{fid}-{slug(want)}.wav"))
            rows.append(
                {
                    "want": want,
                    "role": role,
                    "ko": ko,
                    "sound": r["sound"],
                    "summary": clean_summary(r["summary"], tmp),
                }
            )
            if role:
                role_of[role] = want
        strokes = [c for c in cues if c["k"] == "scratch"]
        seals = [c for c in cues if c["k"] == "press"]
        placed = {"stroke": 0, "seal": 0, "click": 0}
        for c in strokes:
            # 큐 시트의 획 조각 길이(l)만큼, 큐마다 다른 시드의 테이크에서 소리가 있는 곳을 잘라 쓴다
            r = make(
                role_of["stroke"],
                out=os.path.join(tmp, "stroke.wav"),
                seed=c["s"] % 9973,
            )
            y, _ = sf.read(r["files"][0], always_2d=True)
            L = int(c.get("l", 0.5) * SR)
            env = np.convolve(np.abs(y).max(axis=1), np.ones(2400) / 2400, mode="same")
            st = int(
                np.argmax(
                    [env[i : i + L].mean() for i in range(0, max(1, len(y) - L), 2400)]
                )
                * 2400
            )
            put(mix, fade(y[st : st + L]), c["f"] / fps, c.get("g", 0.0))
            placed["stroke"] += 1
        if "seal" in role_of:
            for c in seals:
                r = make(
                    role_of["seal"],
                    out=os.path.join(tmp, "seal.wav"),
                    seed=c["s"] % 9973,
                )
                y, _ = sf.read(r["files"][0], always_2d=True)
                put(mix, y, c["f"] / fps)
                placed["seal"] += 1
        if "click" in role_of and strokes:
            r = make(role_of["click"], out=os.path.join(tmp, "click.wav"))
            y, _ = sf.read(r["files"][0], always_2d=True)
            put(mix, y, strokes[0]["f"] / fps - 0.45, -2)
            placed["click"] += 1
        lufs = integrated_lufs(mix)
        g = 10 ** ((FILM_LUFS - lufs) / 20)
        pk = float(np.abs(mix).max()) * g
        if pk > 10 ** (-1 / 20):
            g *= 10 ** (-1 / 20) / pk
        mix *= g
        res[fid] = {
            "title": styles.get(fid, {}).get("ko", "묵매 (이 저장소에서 작성)"),
            "fps": fps,
            "frames": frames,
            "cues": len(cues),
            "placed": placed,
            "lufs": round(integrated_lufs(mix), 1),
            "file": encode(mix, os.path.join(out, fid)),
            "asks": rows,
        }
        print(
            f"film  {fid:12} strokes {placed['stroke']} seal {placed['seal']} click {placed['click']} → {res[fid]['lufs']} LUFS"
        )
    return res


def main():
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg 가 PATH 에 있어야 한다")
    shutil.rmtree(os.path.join(DEMO, "sounds"), ignore_errors=True)
    tmp = tempfile.mkdtemp(prefix="earshot-demo-")
    try:
        data = {
            "earshot": getattr(earshot, "__version__", "?"),
            "requests": requests(tmp),
            "sets": sets(tmp),
            "films": films(tmp),
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    with open(os.path.join(DEMO, "data.json"), "w") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    size = sum(
        os.path.getsize(os.path.join(d, f))
        for d, _, fs in os.walk(os.path.join(DEMO, "sounds"))
        for f in fs
    )
    print(f"data.json, sounds/ {size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
