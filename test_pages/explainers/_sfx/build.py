"""explainers 공통 효과음 6종(step · tick · pop · move · ok · err)을 earshot 으로 만든다. 배포하지 않는 작업용 스크립트다.

다시 만드는 법 (test_pages 에서. <venv> 는 저장소 밖 아무 경로)

    uv venv --python 3.12 <venv>          # 또는 python3.12 -m venv <venv>
    uv pip install --python <venv>/bin/python \\
        "earshot @ git+https://github.com/Leonxlnx/earshot@7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
    <venv>/bin/python -I explainers/_sfx/build.py               # 후보 3세트 + kit/sfx 최종
    <venv>/bin/python -I explainers/_sfx/build.py --picks-only  # picks.json 만 바꿨을 때: kit/sfx 만 다시

PyPI 의 earshot 은 다른 프로젝트라 GitHub 커밋으로 설치한다. 기본 설치만 쓰고 듣기 모델([listen])은 쓰지 않는다.
ffmpeg(libopus · libmp3lame)가 PATH 에 있어야 한다. 중간 wav 는 TMPDIR 아래 임시 폴더에 두고 끝나면 지운다.

하는 일
  1. SETS 의 세트 3개(A · B · C) × id 6개 = 후보 18개를 earshot make 로 만든다.
     같은 earshot 버전이면 같은 인자가 같은 샘플을 만든다 (earshot README 「Takes」). seed 는 표에 고정했다.
     earshot 이 고른 디자인이 표의 design 과 다르면 멈춘다 (earshot 버전이 바뀐 것이다).
  2. 다듬기: mono 48 kHz, 앞뒤 무음 자르기(최대값 대비 -50 dB), 길이 상한(CAP)을 넘으면 잘라 페이드,
     끝에 짧은 페이드.
  3. 음량: BS.1770 K-weighting 그대로 창만 400 ms → 100 ms 로 줄인 최대 음량(LUFS, 아래 lufs_win)을 TARGET 에
     맞춘다. 표준 momentary(400 ms, earshot 요약 줄의 LUFS)는 0.1 초 안팎의 소리를 창 안의 무음으로 묽혀 실제보다
     작게 잰다. 그 값에 맞추면 짧은 클릭이 목표에 닿기 전에 피크 한도에 걸려 세트 안에서 3 dB 까지 어긋났다.
     100 ms 는 귀가 짧은 소리를 한 덩어리로 듣는 길이(시간 적분)에 가깝다. step · tick 은 배경이라 4 dB 작다.
     표준 400 ms 값도 data.json 에 남긴다 (lufsM).
  4. webm(Opus 64k) + mp3(64k) 로 인코딩 → cand/<세트>/<id>.webm|mp3. bitexact 로 써서 다시 돌려도 바이트가 같다.
     손실 인코딩은 피크를 1 dB 넘게 올리기도 해서, 두 파일을 디코드해 true peak 가 -1 dBTP 를 넘으면 그만큼
     낮춰 다시 인코딩한다.
  5. 인코딩한 파일을 다시 디코드해 길이 · LUFS · true peak · 최대 지점 · 크기를 재서 cand/data.json 에 쓴다.
     earshot 이 돌려준 디자인 이름과 요약 줄, 후보를 고르며 물었던 말(ASKS)의 답도 같이 쓴다.
  6. picks.json({"step": "A", ...})이 고른 후보를 ../kit/sfx/<id>.webm|mp3 로 복사한다 (플레이어가 쓰는 최종 파일).
     모든 후보를 같은 절대 목표에 맞췄으므로 세트를 섞어 골라도 음량이 맞는다.

후보는 preview.html 에서 듣고 고른다. 소리를 사람 귀로 고르는 것은 사용자다.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile

import earshot
import numpy as np
import soundfile as sf
from earshot.features import true_peak_dbtp
from earshot.make import make
from earshot.synth import master
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
CAND = os.path.join(HERE, "cand")
FINAL = os.path.join(os.path.dirname(HERE), "kit", "sfx")
PICKS = os.path.join(HERE, "picks.json")
COMMIT = "7a7f7c5c70d4a763a1eca4b3666af7c77e313f97"
SR = 48000
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"

# id 와 뜻 (팀 계약서 15절 표). 순서가 미리듣기 표의 행 순서다
IDS = [
    ("step", "단계 전환 (장 넘김). player 가 단계 시작에 낸다"),
    ("tick", "값 하나 바뀜 · 포인터 한 칸 이동 · 비교 한 번"),
    ("pop", "새 요소 등장 (Pod 생성, token 추가, 새 칸 · 상자)"),
    ("move", "데이터 이동 (점 · 메시지 · 조각이 날아감)"),
    ("ok", "통과 · 선택 · 확정 · 최종 결과"),
    ("err", "거절 · 버림 · 실패 · 위험"),
]
# 100 ms 창 최대 LUFS (lufs_win). step · tick 은 자주 나는 배경 소리라 4 dB 작게 둔다.
# -16 은 표준 400 ms 값으로 대략 -19 ~ -22 LUFS 다 (earshot 데모 사운드트랙 -20 LUFS 와 비슷한 크기)
TARGET = {
    "step": -20.0,
    "tick": -20.0,
    "pop": -16.0,
    "move": -16.0,
    "ok": -16.0,
    "err": -16.0,
}
WINDOW = 0.1
# 길이 상한(초). tick 은 큐 최소 간격 0.25 초 안에 끝나야 다음 tick 과 겹치지 않는다. move 만 날아가는 시간만큼 길다
CAP = {"step": 0.45, "tick": 0.25, "pop": 0.45, "move": 0.6, "ok": 0.45, "err": 0.45}
MIN_LEN = 0.05
FLOOR_DB = -50.0  # 최대값 대비 이보다 작은 앞뒤는 무음으로 보고 자른다
TP_MAX = -1.0  # 인코딩한 파일(디코드한 값)의 true peak 상한
# BS.1770 K-weighting 48 kHz 계수 (high shelf, RLB high-pass). 400 ms 창으로 재면 earshot master.loudness 와 같다
K_SHELF = (
    [1.53512485958697, -2.69169618940638, 1.19839281085285],
    [1.0, -1.69065929318241, 0.73248077421585],
)
K_HIGHPASS = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])

# 세트: 한 세트 안의 소리가 한 가족(같은 재료 · 같은 악기 · 같은 방)처럼 들리게 earshot 의 세트 하나를 바탕으로 짰다.
# 각 소리: want = earshot 에 준 말, design = earshot 이 고른(고르게 한) 디자인. sound 가 있으면 그 디자인을 이름으로 골랐다
# (말만으로는 다른 디자인이 나와서. 이유는 ko). 나머지 키는 make 인자 그대로
SETS = [
    {
        "key": "A",
        "name": "나무 · 손",
        "says": "earshot ui 세트 바탕. 손이 물건에 하는 일을 녹음에서 배운 소리 (종이, 나무, 코르크, 막대, 카메라 셔터, 노크). 악기 음이 없다",
        "theme": None,
        "sounds": {
            "step": {
                "want": "back",
                "design": "back/turn",
                "ko": "ui 세트의 back: 책장을 넘기는 소리를 어둡게 거꾸로. next/page 는 가장 큰 순간이 0.33 초 뒤라 단계 시작보다 늦게 들려 이쪽을 골랐다",
            },
            "tick": {
                "want": "a soft wooden tick",
                "sound": "tick/wood",
                "design": "tick/wood",
                "ko": "음이 되지 않아야 하는 탭용 나무 틱. 말로는 tick/soft(0.04 초, 최소 길이보다 짧음)가 나와 also 의 tick/wood 를 이름으로 골랐다",
            },
            "pop": {
                "want": "receive",
                "design": "receive/cork",
                "ko": "ui 세트의 receive: 작은 병에서 코르크를 뽑는 짧고 빈 퐁",
            },
            "move": {
                "want": "data sent",
                "design": "send/swoosh",
                "ko": "ui 세트의 send: 가는 막대를 빠르게 휘두르는 바람 소리",
            },
            "ok": {
                "want": "a soft success sound",
                "design": "success/shutter",
                "ko": "ui 세트의 success: 카메라 셔터의 짧은 두 마디 찰칵",
            },
            "err": {
                "want": "an error sound",
                "design": "error/knock",
                "ko": "ui 세트의 error: 문을 두 번 무겁게 두드리고 둘째가 더 낮다",
            },
        },
    },
    {
        "key": "B",
        "name": "유리 · 디지털",
        "says": "earshot digital 테마 (glass_pluck 음색, B 장조, 마른 방). ui 세트에 테마를 주면 나오는 음 있는 figure 들. earshot 은 유리 · 합성 음색이 인터페이스 소리로 귀 평가가 낮았다고 적어 두었다",
        "theme": "digital",
        "sounds": {
            "step": {
                "want": "next",
                "sound": "next/step",
                "design": "next/step",
                "ko": "테마 ui 세트의 next: 음 하나가 위로 한 걸음",
            },
            "tick": {
                "want": "a soft glass tick",
                "design": "tick/glass",
                "ring": -1,
                "ko": "유리 재료 틱. 울림을 가장 짧게(ring -1) 해서 0.7 초 → 0.2 초",
            },
            "pop": {
                "want": "tap",
                "sound": "tap/tone",
                "design": "tap/tone",
                "ko": "테마 ui 세트의 tap: 짧은 음 하나",
            },
            "move": {
                "want": "send",
                "sound": "send/lift",
                "design": "send/lift",
                "dur": 0.45,
                "ko": "테마 ui 세트의 send: 위로 들어 올리는 짧은 음형. 0.56 → 0.45 초",
            },
            "ok": {
                "want": "success",
                "sound": "success/rise",
                "design": "success/rise",
                "dur": 0.45,
                "ko": "테마 ui 세트의 success: 올라가는 두 음. 0.63 → 0.45 초",
            },
            "err": {
                "want": "error",
                "sound": "error/fall",
                "design": "error/fall",
                "dur": 0.4,
                "ko": "테마 ui 세트의 error: 내려가는 음형. 0.45 → 0.4 초",
            },
        },
    },
    {
        "key": "C",
        "name": "작은 클릭",
        "says": "earshot film 세트의 작은 소리 바탕. 마우스 버튼 · 키 윗면 · 작은 스위치 · 가는 바람처럼 짧고 마른 소리. 대부분 0.3 초 이하",
        "theme": None,
        "sounds": {
            "step": {
                "want": "a click",
                "sound": "click/cursor",
                "design": "click/cursor",
                "ko": "film 세트의 click: 마우스 버튼 하나를 누르고 떼는 소리 전체",
            },
            "tick": {
                "want": "a tick",
                "design": "tick/key",
                "ko": "film 세트의 tick: 기계식 키의 밝은 윗부분만",
            },
            "pop": {
                "want": "a new item appears",
                "sound": "thump/appear",
                "design": "thump/appear",
                "ko": "부드러운 킥 드럼 + 아주 작은 마우스 클릭, 50 ms 에서 자름. 말로는 추측(chips/stack)이 나와 also 의 thump/appear 를 골랐다",
            },
            "move": {
                "want": "a tiny swish",
                "design": "flick/thin",
                "ko": "1.5 kHz 아래가 없는 아주 짧고 가는 바람",
            },
            "ok": {
                "want": "a success sound",
                "sound": "success/click",
                "design": "success/click",
                "ko": "film 세트의 success: 짧은 확인 클릭",
            },
            "err": {
                "want": "an error sound",
                "sound": "glitch/short",
                "design": "glitch/short",
                "ko": "전기 버저 · 전자 스위치 · 마우스 클릭 조각을 빨라지는 게이트로. 말로는 error/knock(A 와 같음)이 나와 also 의 glitch/short 를 골랐다",
            },
        },
    },
]

# 후보를 고르며 물어본 말 중 쓰지 않은 것: 왜 안 썼나 (나온 디자인은 data.json 의 design).
# earshot 이 「만들지 않는다(makes no)」 · 「추측(guess)」 · 「따르지 못함(not followed)」 이라고 답한 것 포함
ASKS = [
    (
        "a page turning to the next chapter",
        "step",
        "1.11 초에 가장 큰 순간이 0.41 초. 너무 길고 늦다. chapter 는 이해하지 못했다 (not understood)",
    ),
    (
        "next",
        "step",
        "가장 큰 순간이 0.33 초 (seed 0 · 1 · 2 모두). 단계 시작보다 늦게 들린다",
    ),
    ("a soft wooden tick", "tick", "0.04 초. 최소 길이 0.05 초보다 짧다"),
    (
        "a new item appears",
        "pop",
        "칩 쌓는 소리. earshot 이 추측이라고 답했다 (다른 종류의 소리도 거의 같은 점수)",
    ),
    (
        "a thin stick swung through the air",
        "move",
        "추측. earshot 은 thin stick swung 을 만들지 않는다며 가장 가까운 소리를 줬다",
    ),
    (
        "a rejection, two low dull knocks",
        "err",
        "추측. earshot 은 rejection 을 만들지 않는다며 가장 가까운 소리(문 노크)를 줬다",
    ),
    (
        "a low muted double click for an error",
        "err",
        "추측이고, low · muted 는 따르지 못한다고 답했다 (not followed)",
    ),
    (
        "a short soft digital blip",
        "pop",
        "음 높이 있는 삐 소리. material digital 은 따르지 못한다고 답했다 (not followed)",
    ),
]


def clean(text, tmp):
    return text.replace(tmp + os.sep, "")


def shape(y, cap):
    """앞뒤 무음을 자르고, cap 초를 넘으면 잘라 페이드, 끝은 항상 짧게 페이드한다"""
    floor = np.abs(y).max() * 10 ** (FLOOR_DB / 20)
    start = max(0, int(np.argmax(np.abs(y) > floor)) - int(0.001 * SR))
    y = master.trim(y[start:], floor_db=FLOOR_DB, keep=0.01, fade=0.012)
    n = int(cap * SR)
    if len(y) > n:
        y = y[:n].copy()
        k = int(min(0.06, 0.25 * cap) * SR)
        y[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    if len(y) < int(MIN_LEN * SR):
        y = np.concatenate([y, np.zeros(int(MIN_LEN * SR) - len(y))])
    return y


def lufs_win(y, sec=WINDOW):
    """K-weighted 음량(LUFS)의 sec 초 창 최대값. 소리가 창보다 짧으면 뒤를 0 으로 채운다 (미터가 보이는 대로)"""
    p = np.asarray(signal.lfilter(*K_HIGHPASS, signal.lfilter(*K_SHELF, y))) ** 2
    n = int(sec * SR)
    c = np.concatenate([[0.0], np.cumsum(np.concatenate([p, np.zeros(n)]))])
    return float(-0.691 + 10 * np.log10(np.max(c[n:] - c[:-n]) / n + 1e-24))


def encode(y, base):
    """webm(Opus 64k) · mp3(64k) mono. bitexact · 메타데이터 없음: 같은 샘플이면 같은 바이트"""
    pcm = np.clip(y, -1, 1).astype("<f4").tobytes()
    for ext, codec, extra in (
        ("webm", "libopus", []),
        ("mp3", "libmp3lame", ["-id3v2_version", "0"]),
    ):
        cmd = [
            FFMPEG,
            "-v",
            "error",
            "-y",
            "-f",
            "f32le",
            "-ar",
            str(SR),
            "-ac",
            "1",
            "-i",
            "pipe:0",
        ]
        cmd += [
            "-c:a",
            codec,
            "-b:a",
            "64k",
            "-map_metadata",
            "-1",
            "-fflags",
            "+bitexact",
        ]
        cmd += ["-flags:a", "+bitexact", *extra, f"{base}.{ext}"]
        subprocess.run(cmd, input=pcm, check=True)


def level_encode(y, target, base):
    """lufs_win 을 target 에 맞춰 인코딩한다. 디코드한 webm · mp3 의 true peak 가 TP_MAX 를 넘으면 낮춰 다시 쓴다.
    돌려주는 값: 목표보다 얼마나 낮췄나 (dB, 피크 때문에 목표에 못 닿은 만큼)"""
    y = y * 10 ** ((target - lufs_win(y)) / 20)
    cut = 0.0
    for _ in range(4):
        encode(y, base)
        over = (
            max(true_peak_dbtp(decode(f"{base}.{e}")) for e in ("webm", "mp3")) - TP_MAX
        )
        if over <= 0:
            return cut
        g = over + 0.1
        y, cut = y * 10 ** (-g / 20), cut + g
    sys.exit(f"{base}: true peak 를 {TP_MAX} dBTP 아래로 내리지 못했다")


def decode(path):
    out = subprocess.run(
        [
            FFMPEG,
            "-v",
            "error",
            "-i",
            path,
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            str(SR),
            "pipe:1",
        ],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(out, "<f4").astype(np.float64)


def measure(base):
    """인코딩된 파일을 디코드해서 잰다 (페이지가 실제로 트는 소리의 값)"""
    y = decode(f"{base}.webm")
    m = decode(f"{base}.mp3")
    # 큐 시각과 소리가 맞는지 보는 값: 10 ms RMS 곡선에서 가장 큰 곳과, 그 -20 dB 안에 처음 드는 곳(들리기 시작)
    env = np.sqrt(np.convolve(y**2, np.ones(480) / 480, mode="same"))
    return {
        "dur": round(len(y) / SR, 3),
        "lufs": round(lufs_win(y), 1),
        "lufsM": round(master.loudness(y), 1),
        "tp": round(true_peak_dbtp(y), 1),
        "onset": round(int(np.argmax(env > env.max() * 0.1)) / SR, 3),
        "peakAt": round(int(np.argmax(env)) / SR, 3),
        "mp3": {"lufs": round(lufs_win(m), 1), "tp": round(true_peak_dbtp(m), 1)},
        "bytes": {e: os.path.getsize(f"{base}.{e}") for e in ("webm", "mp3")},
    }


def candidates(tmp):
    shutil.rmtree(CAND, ignore_errors=True)
    out = []
    for st in SETS:
        os.makedirs(os.path.join(CAND, st["key"]), exist_ok=True)
        row = {k: st[k] for k in ("key", "name", "says", "theme")}
        row["sounds"] = {}
        for sid, _ in IDS:
            spec = st["sounds"][sid]
            args = {k: v for k, v in spec.items() if k not in ("want", "design", "ko")}
            args.setdefault("seed", 0)
            wav = os.path.join(tmp, f"{st['key']}-{sid}.wav")
            r = make(spec["want"], out=wav, mono=True, theme=st["theme"], **args)
            if r["sound"] != spec["design"]:
                sys.exit(
                    f"{st['key']} {sid}: earshot 이 {r['sound']} 를 골랐다 (표는 {spec['design']}). earshot 버전을 확인한다"
                )
            y, sr = sf.read(r["files"][0])
            assert sr == SR and y.ndim == 1, (sr, y.shape)
            take = r["takes"][0]
            base = os.path.join(CAND, st["key"], sid)
            cut = level_encode(shape(y, CAP[sid]), TARGET[sid], base)
            row["sounds"][sid] = {
                "want": spec["want"],
                "args": args,
                "design": r["sound"],
                "ko": spec["ko"],
                "summary": clean(r["summary"], tmp),
                "also": r["also"],
                "raw": {
                    "dur": round(take["dur_s"], 2),
                    "lufs": round(take["lufs_max"], 1),
                },
                "file": os.path.relpath(base, HERE),
                "peakCut": round(cut, 1),
                **measure(base),
            }
            s = row["sounds"][sid]
            print(
                f"{st['key']} {sid:5} {r['sound']:16} {s['dur']:.3f} s  {s['lufs']:6.1f} LUFS (100 ms)  "
                f"{s['lufsM']:6.1f} (400 ms)  tp {s['tp']:5.1f} / mp3 {s['mp3']['tp']:5.1f}  "
                f"{s['bytes']['webm']:5d} B webm  {s['bytes']['mp3']:5d} B mp3"
            )
        out.append(row)
    return out


def asks(tmp):
    rows = []
    for want, sid, ko in ASKS:
        r = make(want, out=os.path.join(tmp, "ask.wav"), mono=True)
        t = r["takes"][0]
        rows.append(
            {
                "want": want,
                "id": sid,
                "design": r["sound"],
                "summary": clean(r["summary"], tmp),
                "dur": round(t["dur_s"], 2),
                "ko": ko,
            }
        )
    return rows


def export_picks(data):
    with open(PICKS) as fh:
        picks = json.load(fh)
    keys = {s["key"]: s for s in data["sets"]}
    if set(picks) != {sid for sid, _ in IDS} or not set(picks.values()) <= set(keys):
        sys.exit(
            f"picks.json 은 id 6개 모두에 세트 {'/'.join(keys)} 중 하나를 적는다: {picks}"
        )
    shutil.rmtree(FINAL, ignore_errors=True)
    os.makedirs(FINAL)
    for sid, _ in IDS:
        src = os.path.join(HERE, keys[picks[sid]]["sounds"][sid]["file"])
        for ext in ("webm", "mp3"):
            shutil.copyfile(f"{src}.{ext}", os.path.join(FINAL, f"{sid}.{ext}"))
    line = " ".join(f"{sid}={picks[sid]}" for sid, _ in IDS)
    print(f"kit/sfx ← {line}")


def main():
    if not shutil.which(FFMPEG):
        sys.exit("ffmpeg 가 PATH 에 있어야 한다")
    path = os.path.join(CAND, "data.json")
    if "--picks-only" in sys.argv:
        with open(path) as fh:
            export_picks(json.load(fh))
        return
    tmp = tempfile.mkdtemp(prefix="explainers-sfx-")
    try:
        data = {
            "earshot": getattr(earshot, "__version__", "?"),
            "commit": COMMIT,
            "ids": [{"id": sid, "ko": ko} for sid, ko in IDS],
            "target": TARGET,
            "window": WINDOW,
            "tpMax": TP_MAX,
            "cap": CAP,
            "sets": candidates(tmp),
            "asks": asks(tmp),
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    with open(path, "w") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    export_picks(data)


if __name__ == "__main__":
    main()
