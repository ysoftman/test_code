# Lazy merge and tumbling windows

Write `solution.py` for Python 3.15 using only the standard library. An event is a tuple `(timestamp, value)`: `timestamp` is an `int`, `value` is any object. Both functions return iterators and must be lazy, because their inputs can be infinite or one-shot iterators.

```python
def merge_streams(*streams: Iterable[tuple[int, T]]) -> Iterator[tuple[int, T]]
def tumbling_windows(events: Iterable[tuple[int, T]], size: int) -> Iterator[tuple[int, list[T]]]
```

## merge_streams

Every stream is expected to be sorted by timestamp (equal timestamps are fine). The result yields the events of all streams in non-decreasing timestamp order.

- Ties: events with equal timestamps come out in the order of the `streams` arguments, and events of one stream keep their order.
- Values are opaque. Never compare or hash them; they may be dicts.
- Read at most one event ahead per stream: whenever a result is handed out, the events read from a stream so far are the ones already yielded plus at most one more.
- If an event's timestamp is smaller than the previous timestamp in the same stream, raise `ValueError` when that event is read. Events yielded before that must still be correct.
- No streams, or only empty streams, yields nothing.

## tumbling_windows

Events arrive in non-decreasing timestamp order. The window starting at `w` (a multiple of `size`) covers `w <= timestamp < w + size`, so an event belongs to window `timestamp // size * size`. This is floor division, also for negative timestamps.

- Yield tuples `(window_start, values)` in increasing order of `window_start`. `values` is a new list holding the window's values in arrival order.
- The first window is the one of the first event and the last window is the one of the last event. Every window in between is yielded too, with `[]` when it has no events. No events yields nothing.
- A window is yielded as soon as the first event of a later window has been read. Never read further ahead than that one event. When the input ends, yield the last window.
- If an event's timestamp is smaller than the previous event's, raise `ValueError` when that event is read. Windows yielded before that stay yielded.
- `size < 1` raises `ValueError` immediately when `tumbling_windows(...)` is called, not at the first `next()`. Otherwise the call itself reads nothing from `events`; reading starts with the first `next()`.
