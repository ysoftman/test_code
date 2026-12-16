"""Plausible but wrong: compares values on ties, never checks order, truncates toward zero."""

import heapq
from collections.abc import Iterable, Iterator


def merge_streams(*streams: Iterable[tuple]) -> Iterator[tuple]:
    # Bug: without a key the whole tuple is compared, so equal timestamps compare
    # the values. Bug: an unsorted stream is not detected.
    return heapq.merge(*streams)


def tumbling_windows(events: Iterable[tuple], size: int) -> Iterator[tuple[int, list]]:
    # Bug: this is a generator, so the check runs at the first next(), not at the call.
    if size < 1:
        raise ValueError("size must be at least 1")
    start = None
    values = []
    previous = None
    for timestamp, value in events:
        if previous is not None and timestamp < previous:
            raise ValueError("events out of order")
        previous = timestamp
        # Bug: int() truncates toward zero, which is wrong for negative timestamps.
        window = int(timestamp / size) * size
        if start is None:
            start = window
        while start < window:
            yield start, values
            start += size
            values = []
        values.append(value)
    if start is not None:
        yield start, values
