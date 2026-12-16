"""Lazy merge and tumbling windows over timestamped event streams."""

import heapq
from collections.abc import Iterable, Iterator
from operator import itemgetter

type Event[T] = tuple[int, T]


def _in_order[T](stream: Iterable[Event[T]]) -> Iterator[Event[T]]:
    """Pass events through, failing on the first one that goes back in time."""
    previous: int | None = None
    for event in stream:
        if previous is not None and event[0] < previous:
            raise ValueError(f"timestamp {event[0]} comes after {previous}")
        previous = event[0]
        yield event


def merge_streams[T](*streams: Iterable[Event[T]]) -> Iterator[Event[T]]:
    """Merge streams sorted by timestamp; ties keep the order of the arguments."""
    # heapq.merge is lazy and stable, holds one event per stream, and with a key
    # it compares timestamps only, never the values.
    return heapq.merge(*map(_in_order, streams), key=itemgetter(0))


def tumbling_windows[T](
    events: Iterable[Event[T]], size: int
) -> Iterator[tuple[int, list[T]]]:
    """Group events into windows [w, w + size), including empty ones in between."""
    # Not a generator itself, so the size is checked when the function is called.
    if size < 1:
        raise ValueError("size must be at least 1")
    return _windows(_in_order(events), size)


def _windows[T](events: Iterable[Event[T]], size: int) -> Iterator[tuple[int, list[T]]]:
    start: int | None = None
    values: list[T] = []
    for timestamp, value in events:
        window = timestamp // size * size
        if start is None:
            start = window
        # The event belongs to a later window: everything before it is complete.
        while start < window:
            yield start, values
            start += size
            values = []
        values.append(value)
    if start is not None:
        yield start, values
