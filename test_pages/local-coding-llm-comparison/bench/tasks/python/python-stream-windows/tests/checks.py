"""Checks for python-stream-windows.

Every `check_*` function is one independent check. It receives the imported
solution module and fails by raising.
"""

import itertools


class Counting:
    """One-shot iterator that counts how many items have been read from it."""

    def __init__(self, iterable) -> None:
        self._iterator = iter(iterable)
        self.read = 0

    def __iter__(self):
        return self

    def __next__(self):
        item = next(self._iterator)
        self.read += 1
        return item


def every(first: int, step: int, label: str):
    """Infinite sorted stream: (first, label0), (first + step, label1), ..."""
    for number in itertools.count():
        yield (first + number * step, f"{label}{number}")


def expect_value_error(action, what: str) -> None:
    try:
        action()
    except ValueError:
        return
    raise AssertionError(f"no ValueError for {what}")


def check_merge_orders_by_timestamp(sol):
    odd = [(1, "a"), (5, "b"), (9, "c")]
    even = ((t, f"e{t}") for t in (2, 4, 6, 8))
    late = iter([(7, "x"), (20, "y")])
    merged = list(sol.merge_streams(odd, even, late))
    expected = [
        (1, "a"),
        (2, "e2"),
        (4, "e4"),
        (5, "b"),
        (6, "e6"),
        (7, "x"),
        (8, "e8"),
        (9, "c"),
        (20, "y"),
    ]
    assert merged == expected, f"merged: {merged!r}"

    assert list(sol.merge_streams()) == [], "no streams should yield nothing"
    assert list(sol.merge_streams([], iter([]))) == [], (
        "empty streams should yield nothing"
    )
    single = list(sol.merge_streams([], [(3, "only"), (3, "twice")], []))
    assert single == [(3, "only"), (3, "twice")], f"one non-empty stream: {single!r}"


def check_merge_ties_keep_stream_order_without_comparing_values(sol):
    # dicts cannot be ordered or hashed, so any comparison of values raises TypeError.
    first = [(1, {"id": "a1"}), (1, {"id": "a2"}), (3, {"id": "a3"})]
    second = [
        (1, {"id": "b1"}),
        (2, {"id": "b2"}),
        (3, {"id": "b3"}),
        (3, {"id": "b4"}),
    ]
    third = [(0, {"id": "c0"}), (1, {"id": "c1"}), (3, {"id": "c3"})]
    merged = [(t, value["id"]) for t, value in sol.merge_streams(first, second, third)]
    expected = [
        (0, "c0"),
        (1, "a1"),
        (1, "a2"),
        (1, "b1"),
        (1, "c1"),
        (2, "b2"),
        (3, "a3"),
        (3, "b3"),
        (3, "b4"),
        (3, "c3"),
    ]
    assert merged == expected, f"merged: {merged!r}"


def check_merge_is_lazy_on_infinite_streams(sol):
    sources = [
        Counting(every(0, 3, "a")),
        Counting(every(1, 3, "b")),
        Counting(every(100, 1, "c")),
    ]
    merged = sol.merge_streams(*sources)
    taken = [next(merged) for _ in range(7)]
    expected = [
        (0, "a0"),
        (1, "b0"),
        (3, "a1"),
        (4, "b1"),
        (6, "a2"),
        (7, "b2"),
        (9, "a3"),
    ]
    assert taken == expected, f"first seven events: {taken!r}"
    # At most one event read ahead per stream.
    reads = [source.read for source in sources]
    assert reads[0] <= 5 and reads[1] <= 4 and reads[2] <= 1, (
        f"events read per stream after 7 results: {reads} (allowed at most [5, 4, 1])"
    )


def check_merge_rejects_unsorted_stream(sol):
    good = [(2, "x"), (4, "y")]
    bad = iter([(1, "a"), (5, "b"), (3, "c"), (9, "d")])
    merged = sol.merge_streams(good, bad)
    seen = []
    while True:
        try:
            event = next(merged)
        except ValueError:
            break
        except StopIteration:
            raise AssertionError(
                f"no ValueError for an unsorted stream, got {seen!r}"
            ) from None
        seen.append(event)
    full = [(1, "a"), (2, "x"), (4, "y"), (5, "b")]
    assert seen and seen == full[: len(seen)], f"events before the error: {seen!r}"

    # Equal timestamps inside one stream are not an error.
    repeated = list(sol.merge_streams([(1, "p"), (1, "q")], [(1, "r")]))
    assert repeated == [(1, "p"), (1, "q"), (1, "r")], f"merged: {repeated!r}"


def check_windows_group_events_by_boundary(sol):
    events = [(0, "a"), (4, "b"), (5, "c"), (5, "d"), (9, "e"), (10, "f")]
    windows = list(sol.tumbling_windows(iter(events), 5))
    expected = [(0, ["a", "b"]), (5, ["c", "d", "e"]), (10, ["f"])]
    assert windows == expected, f"windows: {windows!r}"

    assert list(sol.tumbling_windows([], 5)) == [], "no events should yield nothing"
    one = list(sol.tumbling_windows([(37, "solo")], 10))
    assert one == [(30, ["solo"])], f"single event: {one!r}"
    unit = list(sol.tumbling_windows([(7, "p"), (7, "q"), (8, "r")], 1))
    assert unit == [(7, ["p", "q"]), (8, ["r"])], f"size 1: {unit!r}"


def check_windows_include_empty_gaps(sol):
    events = [(13, "a"), (47, "b"), (49, "c"), (60, "d")]
    windows = list(sol.tumbling_windows(events, 10))
    expected = [
        (10, ["a"]),
        (20, []),
        (30, []),
        (40, ["b", "c"]),
        (50, []),
        (60, ["d"]),
    ]
    assert windows == expected, f"windows: {windows!r}"
    lists = [values for _, values in windows]
    assert len({id(values) for values in lists}) == len(lists), (
        "windows share a list object"
    )


def check_windows_floor_negative_timestamps(sol):
    events = [(-25, "a"), (-11, "b"), (-10, "c"), (-1, "d"), (0, "e"), (9, "f")]
    windows = list(sol.tumbling_windows(events, 10))
    expected = [(-30, ["a"]), (-20, ["b"]), (-10, ["c", "d"]), (0, ["e", "f"])]
    assert windows == expected, f"windows: {windows!r}"

    wide = list(sol.tumbling_windows([(-7, "x"), (-1, "y"), (6, "z")], 7))
    assert wide == [(-7, ["x", "y"]), (0, ["z"])], f"size 7: {wide!r}"


def check_windows_read_no_further_than_needed(sol):
    def events():
        yield from [(1, "a"), (2, "b"), (3, "c"), (12, "d")]
        yield from every(20, 1, "x")

    source = Counting(events())
    windows = sol.tumbling_windows(source, 10)
    assert source.read == 0, f"{source.read} events read before the first next()"

    # Each window needs exactly its own events plus the one event that follows it.
    first = next(windows)
    assert first == (0, ["a", "b", "c"]), f"first window: {first!r}"
    assert source.read == 4, (
        f"{source.read} events read for the first window, expected 4"
    )

    second = next(windows)
    assert second == (10, ["d"]), f"second window: {second!r}"
    assert source.read == 5, f"{source.read} events read for two windows, expected 5"

    third = next(windows)
    assert third == (20, [f"x{n}" for n in range(10)]), f"third window: {third!r}"
    assert source.read == 15, (
        f"{source.read} events read for three windows, expected 15"
    )


def check_windows_reject_out_of_order_events(sol):
    windows = sol.tumbling_windows(iter([(1, "a"), (12, "b"), (5, "c"), (30, "d")]), 10)
    first = next(windows)
    assert first == (0, ["a"]), f"window before the bad event: {first!r}"
    expect_value_error(lambda: next(windows), "timestamp 5 after 12")

    # Going backwards inside the same window is an error as well.
    same = sol.tumbling_windows(iter([(12, "b"), (11, "c"), (40, "z")]), 10)
    expect_value_error(lambda: next(same), "timestamp 11 after 12")


def check_windows_validate_size_at_call(sol):
    # The call itself must raise; the result is never iterated here.
    for size in (0, -5):
        expect_value_error(
            lambda size=size: sol.tumbling_windows([(1, "a")], size),
            f"size={size} at call time",
        )
    ok = list(sol.tumbling_windows([(1, "a")], 1))
    assert ok == [(1, ["a"])], f"size 1: {ok!r}"


CHECKS = {name: obj for name, obj in globals().items() if name.startswith("check_")}
