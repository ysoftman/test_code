"""Broken on purpose: the rate is rounded instead of truncated, and p95 is read
at the 0-based index floor(0.95 * count), one too far when count is a multiple of 20."""

import sys

LEVELS = {"DEBUG", "INFO", "WARN", "ERROR"}


def main() -> None:
    latencies: dict[str, list[int]] = {}
    errors: dict[str, int] = {}
    valid = invalid = 0
    for line in sys.stdin:
        fields = line.split()
        if not fields:
            continue
        if (
            len(fields) < 4
            or fields[1] not in LEVELS
            or not (fields[3].isascii() and fields[3].isdigit())
        ):
            invalid += 1
            continue
        valid += 1
        service = fields[2]
        latencies.setdefault(service, []).append(int(fields[3]))
        if fields[1] == "ERROR":
            errors[service] = errors.get(service, 0) + 1

    rows = []
    for service, values in latencies.items():
        values.sort()
        count = len(values)
        failed = errors.get(service, 0)
        rate = (failed * 20000 + count) // (2 * count)  # BUG: rounds half up
        index = min(
            95 * count // 100, count - 1
        )  # BUG: should be ceil(0.95 * count) - 1
        rows.append((-rate, service, count, failed, values[index]))
    rows.sort()

    out = [
        f"{service} {count} {failed} {-key // 100}.{-key % 100:02d} {p95}"
        for key, service, count, failed, p95 in rows
    ]
    out.append(f"valid={valid} invalid={invalid}")
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
