"""Regenerate tests/cases.json for common-log-agg.

Usage: python3 tests/gen_cases.py > tests/cases.json

The file is identical in all five language directories. Small cases are written
by hand, the others come from fixed seeds. Expected outputs are computed by
solve() below and cross-checked against the five reference solutions.

Every case is built to catch one kind of mistake, so an answer with a single
bug keeps the other cases. BUGS lists the mistakes and the cases each one must
fail; check_design() verifies that table before anything is written.
"""

import json
import math
import random
import re
import sys

CASE_TIMEOUT_S = 10
LEVELS = ("DEBUG", "INFO", "WARN", "ERROR")

# mistake -> the only cases it may fail
BUGS = {
    "round": {"truncate-rate"},  # rate rounded instead of truncated
    "float-order": {
        "truncate-rate"
    },  # ordered by the exact ratio, not the integer rate
    "p95-floor": {"p95-rank"},  # 0-based index floor(0.95 * count)
    "text-sort": {"multi-service", "p95-rank", "large"},  # latencies sorted as strings
    "no-tiebreak": {"tie-order", "truncate-rate"},  # equal rates left in input order
    "caseless-order": {"tie-order"},  # names compared ignoring case
    "loose-int": {"strict-latency"},  # latency accepted when int() accepts it
    "prefix-int": {"strict-latency"},  # latency parsed from its leading digits
    "single-space": {"spacing"},  # split on every single space
    "blank-invalid": {"spacing"},  # blank lines counted as invalid
    "any-error": {"multi-service"},  # ERROR looked for anywhere in the line
}


def parse_latency(token: str, bug: str) -> int | None:
    if bug == "loose-int":
        try:
            return int(token) if int(token) >= 0 else None
        except ValueError:
            return None
    if bug == "prefix-int":
        digits = re.match(r"[0-9]+", token)
        return int(digits.group()) if digits else None
    return int(token) if re.fullmatch(r"[0-9]+", token) else None


def collect(
    text: str, bug: str = ""
) -> tuple[dict[str, tuple[int, list[int]]], int, int]:
    """Returns {service: (errors, latencies in input order)}, valid, invalid."""
    errors: dict[str, int] = {}
    latencies: dict[str, list[int]] = {}
    valid = invalid = 0
    lines = text.split("\n")
    if not lines[-1]:
        lines.pop()  # the piece after the last line ending is not a line
    for line in lines:
        if bug == "single-space":
            fields = line.strip(" ").split(" ") if line.strip(" ") else []
        else:
            fields = [f for f in line.split(" ") if f]
        if not fields:
            invalid += bug == "blank-invalid"
            continue
        latency = (
            parse_latency(fields[3], bug)
            if len(fields) >= 4 and fields[1] in LEVELS
            else None
        )
        if latency is None:
            invalid += 1
            continue
        valid += 1
        is_error = "ERROR" in fields if bug == "any-error" else fields[1] == "ERROR"
        errors[fields[2]] = errors.get(fields[2], 0) + is_error
        latencies.setdefault(fields[2], []).append(latency)
    return (
        {name: (errors[name], values) for name, values in latencies.items()},
        valid,
        invalid,
    )


def solve(text: str, bug: str = "") -> str:
    services, valid, invalid = collect(text, bug)
    rows = []
    for name, (errors, values) in services.items():
        count = len(values)
        ordered = sorted(values, key=str) if bug == "text-sort" else sorted(values)
        rate = errors * 10000 // count
        if bug == "round":
            rate = (errors * 20000 + count) // (2 * count)
        rank = -(-95 * count // 100)
        index = min(95 * count // 100, count - 1) if bug == "p95-floor" else rank - 1
        key: tuple = (-rate, name.encode())
        if bug == "no-tiebreak":
            key = (-rate,)
        elif bug == "float-order":
            key = (-errors / count, name.encode())
        elif bug == "caseless-order":
            key = (-rate, name.lower(), name)
        rows.append(
            (
                key,
                f"{name} {count} {errors} {rate // 100}.{rate % 100:02d} {ordered[index]}\n",
            )
        )
    rows.sort(key=lambda row: row[0])
    return "".join(line for _, line in rows) + f"valid={valid} invalid={invalid}\n"


def rate_formulas(errors: int, count: int) -> set[int]:
    """The rate from the exact formula and from the usual floating-point ones."""
    ratio = errors / count
    return {
        errors * 10000 // count,
        math.floor(ratio * 10000),
        math.floor(ratio * 100 * 100),
        math.floor(errors * 100 / count * 100),
        math.floor(errors * 10000 / count),
    }


def rounds_same(errors: int, count: int) -> bool:
    return (errors * 20000 + count) // (2 * count) == errors * 10000 // count


def ts(i: int) -> str:
    """Timestamp i seconds after 2026-12-01T00:00:00Z."""
    return f"2026-12-01T{i // 3600:02d}:{i // 60 % 60:02d}:{i % 60:02d}Z"


def stamped(rows: list[str], start: int = 0) -> str:
    """Joins rows into input text; a leading '@' becomes a timestamp one second apart."""
    return "".join(
        (ts(start + i) + row[1:] if row.startswith("@") else row) + "\n"
        for i, row in enumerate(rows)
    )


def service_rows(
    rng: random.Random,
    name: str,
    errors: int,
    latencies: list[int],
    messages: tuple[str, ...] = ("",),
) -> list[str]:
    """One valid row per latency; the first `errors` of them are ERROR lines."""
    rows = []
    for i, latency in enumerate(latencies):
        level = "ERROR" if i < errors else rng.choice(("DEBUG", "INFO", "INFO", "WARN"))
        message = rng.choice(messages)
        rows.append(f"@ {level} {name} {latency}" + (f" {message}" if message else ""))
    return rows


SINGLE_SERVICE = stamped(
    [
        "@ INFO api 120 GET /health",
        "@ INFO api 340 GET /users",
        "@ ERROR api 910 GET /orders failed",
        "@ WARN api 250 GET /users slow",
    ],
    8 * 3600,
)

# four services with four different rates; neither first-seen nor name order is the answer
MULTI_SERVICE = stamped(
    [
        "@ INFO auth 120 login ok",
        "@ ERROR payments 950 card declined",
        "@ INFO search 35 query ERROR budget left",
        "@ WARN auth 480 slow login",
        "@ ERROR payments 1200 gateway timeout",
        "@ DEBUG search 12",
        "@ ERROR auth 30 bad password 3 times",
        "@ INFO cache 2 hit",
        "@ INFO auth 95 login ok",
        "@ ERROR search 60 index missing",
        "@ ERROR search 41 WARN shard 7 down",
        "@ INFO cache 3 hit",
        "@ DEBUG cache 1 miss",
    ],
    10 * 3600,
)

# runs of spaces, blank lines, lines of spaces only, no line ending at the end
SPACING = (
    "   2026-12-01T09:00:00Z   INFO    auth   120   login   ok   \n"
    "\n"
    "      \n"
    "2026-12-01T09:00:01Z ERROR auth 300\n"
    " 2026-12-01T09:00:02Z  WARN  db  45  slow   query\n"
    "    oops    \n"
    "\n"
    "\n"
    "2026-12-01T09:00:03Z INFO db 15 ok   "
)

INVALID_LINES = stamped(
    [
        "@ INFO api 100 started",
        "garbage",
        "@ ERROR",
        "@ ERROR api",
        "@ FATAL api 250 disk full",
        "@ error api 250 lowercase level",
        "@ Info api 250 mixed case level",
        "@ ERROR api abc latency is a word",
        "@ WARN api - latency is a dash",
        "ERROR api 300 timestamp is missing",
        "@ api ERROR 300 level and service swapped",
        "@ WARN 77 queue service and latency swapped",
        "@ ERROR ghost fast never valid",
        "@ ERROR api 400 real failure",
        "@ WARN queue 20",
        "@ DEBUG queue 30 tick",
        "@ INFO api 200 ok",
        "@ TRACE queue 5 unknown level",
    ],
    12 * 3600,
)

# every token that is not digits only must be rejected, digits with leading zeros accepted
STRICT_LATENCY = stamped(
    [
        "@ INFO edge 007 leading zeros",
        "@ INFO edge +5 plus sign",
        "@ INFO edge -5 minus sign",
        "@ ERROR edge 12ms unit suffix",
        "@ ERROR edge 1e3 exponent",
        "@ INFO edge 0x1F hex",
        "@ INFO edge 1_000 underscore",
        "@ INFO edge 3.5 decimal point",
        "@ INFO edge 1,000 comma",
        "@ ERROR edge 0 zero",
        "@ INFO edge 0097 more leading zeros",
        "@ INFO core 2147483647 largest value",
        "@ ERROR core 15",
        "@ INFO core .5",
        "@ INFO core 5.",
        "@ INFO core Infinity",
        "@ INFO edge 9",
    ],
    13 * 3600,
)


def tie_order() -> str:
    """Groups of equal rate whose byte order differs from caseless and first-seen order."""
    rng = random.Random(1101)
    specs = [  # (service, valid lines, errors); counts differ inside a group on purpose
        ("Zeta", 1, 1),
        ("alpha", 2, 2),
        ("AAA", 3, 3),
        ("api", 2, 1),
        ("API", 4, 2),
        ("Api", 2, 1),
        ("web_1", 2, 1),
        ("web-2", 6, 3),
        ("mid", 4, 1),
        ("svc9", 1, 0),
        ("svc10", 2, 0),
        ("svc2", 3, 0),
        ("batch", 1, 0),
        ("Batch", 2, 0),
        ("cron.daily", 1, 0),
        ("cron-hourly", 2, 0),
    ]
    rows = []
    for name, count, errors in specs:
        rows += service_rows(
            rng, name, errors, [rng.randrange(100, 1000) for _ in range(count)]
        )
    rng.shuffle(rows)
    return stamped(rows, 14 * 3600)


def truncate_rate() -> str:
    """Rates that change when rounded, plus three services whose rates differ only past the cut."""
    rng = random.Random(1502)
    specs = [  # (service, valid lines, errors)
        ("ingest", 3, 2),  # 66.66
        ("mailer", 6, 1),  # 16.66
        ("resize", 7, 5),  # 71.42
        ("thumbs", 7, 1),  # 14.28
        ("upload", 15, 1),  # 6.66
        ("render", 11, 1),  # 9.09
        ("export", 9, 8),  # 88.88
        ("import", 30, 29),  # 96.66
        ("probe", 150, 1),  # 0.66
        ("shard-a", 100, 33),  # 33.00 exactly
        ("shard-b", 203, 67),  # 33.0049..
        ("shard-c", 103, 34),  # 33.0097..
    ]
    rows = []
    for name, count, errors in specs:
        values = sorted(rng.randrange(100, 1000) for _ in range(count))
        if count % 20 == 0:  # keep this case out of reach of the p95-floor mistake
            values[95 * count // 100] = values[95 * count // 100 - 1]
        rng.shuffle(values)
        rows += service_rows(rng, name, errors, values)
    rng.shuffle(rows)
    return stamped(rows, 15 * 3600)


def p95_rank() -> str:
    """Counts around the multiples of 20, all latencies different, 1 to 5 digits long."""
    rng = random.Random(2202)
    pool = list(range(1, 10))
    for low, high, size in (
        (10, 100, 30),
        (100, 1000, 45),
        (1000, 10000, 45),
        (10000, 30000, 25),
    ):
        pool += rng.sample(range(low, high), size)
    specs = [
        ("n1", 1, 1),
        ("n2", 2, 1),
        ("n19", 19, 0),
        ("n20", 20, 1),
        ("n21", 21, 7),
        ("n40", 40, 4),
        ("n100", 100, 3),
    ]
    rows = []
    for name, count, errors in specs:
        rows += service_rows(rng, name, errors, rng.sample(pool, count))
    rng.shuffle(rows)
    return stamped(rows, 16 * 3600)


def large() -> str:
    """20,000 lines: 12 services, 19,600 valid lines and 400 plainly invalid ones."""
    rng = random.Random(20261216)
    plan = [  # (service, valid lines, lowest allowed rate in hundredths of a percent)
        ("auth", 4321, 250),
        ("billing", 3107, 700),
        ("cart", 2533, 0),
        ("catalog", 2011, 120),
        ("checkout", 1777, 1800),
        ("gateway", 1499, 50),
        ("inventory", 1213, 3300),
        ("notify", 997, 400),
        ("orders", 811, 6100),
        ("payments", 653, 1200),
        ("search", 431, 4800),
        ("users", 247, 2500),
    ]
    messages = ("", "", "ok", "hit", "miss", "retry", "slow", "queued", "id=42")

    def latency() -> int:
        low, high = rng.choices(
            ((1, 10), (10, 100), (100, 1000), (1000, 10000), (10000, 60000)),
            (8, 45, 35, 9, 3),
        )[0]
        return rng.randrange(low, high)

    rows = []
    for name, count, floor_rate in plan:
        errors = -(-count * floor_rate // 10000)
        while not rounds_same(errors, count) or len(rate_formulas(errors, count)) != 1:
            errors += 1
        rows += service_rows(
            rng, name, errors, [latency() for _ in range(count)], messages
        )
    for i in range(400):
        name = rng.choice(plan)[0]
        level = rng.choice(LEVELS)
        rows.append(
            (
                f"@ {level} {name}",
                f"@ {rng.choice(('FATAL', 'info', 'Warning', 'TRACE'))} {name} {latency()} oops",
                f"@ {level} {name} {rng.choice(('-', 'n/a', 'slow', 'NaN'))}",
                "--- log rotated ---",
            )[i % 4]
        )
    rng.shuffle(rows)
    return stamped(rows)


def cases() -> list[dict[str, str]]:
    items = [
        ("empty", "no input at all: only the summary line", ""),
        ("single-service", "one service, four valid lines", SINGLE_SERVICE),
        (
            "multi-service",
            "four services with different rates, level words inside messages",
            MULTI_SERVICE,
        ),
        (
            "spacing",
            "runs of spaces, blank lines, no line ending after the last line",
            SPACING,
        ),
        (
            "tie-order",
            "equal rates ordered by name in byte order, mixed-case names",
            tie_order(),
        ),
        (
            "truncate-rate",
            "rates are truncated, and ordered by the truncated value",
            truncate_rate(),
        ),
        (
            "p95-rank",
            "nearest-rank p95 for counts 1, 2, 19, 20, 21, 40 and 100",
            p95_rank(),
        ),
        (
            "invalid-lines",
            "missing fields, unknown levels, latencies that are words",
            INVALID_LINES,
        ),
        (
            "strict-latency",
            "latency tokens such as +5, 12ms, 1e3, 0x1F and 1_000 are invalid",
            STRICT_LATENCY,
        ),
        ("large", "20,000 lines across 12 services with 400 invalid lines", large()),
    ]
    return [
        {"name": n, "desc": d, "input": i, "expected": solve(i)} for n, d, i in items
    ]


def check_design(items: list[dict[str, str]]) -> None:
    for case in items:
        name, text = case["name"], case["input"]
        lines = text.split("\n")
        assert text.isascii() and "\t" not in text and "\r" not in text, name
        assert len(lines) <= 100_000 and max(map(len, lines)) <= 200, name
        services, _, _ = collect(text)
        for service, (errors, values) in services.items():
            # floating-point rate formulas must agree with the exact one everywhere
            assert len(rate_formulas(errors, len(values))) == 1, (name, service)
            assert max(values) < 2**31, (name, service)
    for bug, expected in BUGS.items():
        failed = {
            case["name"]
            for case in items
            if solve(case["input"], bug) != case["expected"]
        }
        assert failed == expected, (bug, sorted(failed))


if __name__ == "__main__":
    built = cases()
    check_design(built)
    json.dump({"timeout_s": CASE_TIMEOUT_S, "cases": built}, sys.stdout, indent=1)
    sys.stdout.write("\n")
