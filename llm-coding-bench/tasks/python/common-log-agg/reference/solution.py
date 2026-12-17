"""Reference solution for common-log-agg."""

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
        # str.isdigit() also accepts non-ASCII digits, hence isascii()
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
        rate = failed * 10000 // count
        rank = (95 * count + 99) // 100  # ceil(0.95 * count) without floats
        rows.append((-rate, service, count, failed, values[rank - 1]))
    rows.sort()

    out = [
        f"{service} {count} {failed} {-key // 100}.{-key % 100:02d} {p95}"
        for key, service, count, failed, p95 in rows
    ]
    out.append(f"valid={valid} invalid={invalid}")
    sys.stdout.write("\n".join(out) + "\n")


if __name__ == "__main__":
    main()
