"""Checks for python-async-retry-pool.

Every `check_*` coroutine is one independent check. It receives the imported
solution module and fails by raising. No check waits for real time: the
injected sleep only records the requested delays.
"""

import asyncio
import time


async def settle(rounds: int = 100) -> None:
    """Let every task that is ready to run take its turns."""
    for _ in range(rounds):
        await asyncio.sleep(0)


async def until(predicate, what: str) -> None:
    """Wait until predicate() is true; fail if it never happens."""
    for _ in range(500):
        if predicate():
            return
        await asyncio.sleep(0)
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        if predicate():
            return
        await asyncio.sleep(0.005)
    raise AssertionError(f"timed out waiting for {what}")


class FakeSleep:
    """Stands in for asyncio.sleep: records each delay, optionally blocks on a gate."""

    def __init__(self, gate: asyncio.Event | None = None) -> None:
        self.delays: list[float] = []
        self.gate = gate

    async def __call__(self, delay: float) -> None:
        self.delays.append(delay)
        if self.gate is None:
            await asyncio.sleep(0)
        else:
            await self.gate.wait()


async def failure_of(awaitable) -> BaseException:
    """Await something that has to fail and return what it raised.

    An exception group holding a single exception counts as that exception
    here. Only check_failure_cancels_in_flight_jobs insists on the bare one.
    """
    try:
        await awaitable
    except BaseExceptionGroup as group:
        if len(group.exceptions) != 1:
            raise
        return group.exceptions[0]
    except Exception as exc:  # noqa: BLE001 - the caller inspects it
        return exc
    raise AssertionError("run_all returned although a job failed for good")


async def check_results_follow_input_order(sol):
    values = [0, None, "", "last", [1, 2]]
    count = len(values)

    def make(index):
        async def job():
            # Later jobs finish first.
            for _ in range((count - index) * 3):
                await asyncio.sleep(0)
            return values[index]

        return job

    result = await sol.run_all(
        [make(i) for i in range(count)], limit=count, sleep=FakeSleep()
    )
    assert isinstance(result, list), f"expected a list, got {type(result).__name__}"
    assert result == values, f"results out of order: {result!r}"


async def check_concurrency_limit_respected_and_reached(sol):
    active = 0
    peak = 0

    def make(index):
        async def job():
            nonlocal active, peak
            active += 1
            peak = max(peak, active)
            try:
                for _ in range(5):
                    await asyncio.sleep(0)
            finally:
                active -= 1
            return index

        return job

    result = await sol.run_all([make(i) for i in range(10)], limit=3, sleep=FakeSleep())
    assert result == list(range(10)), f"wrong results: {result!r}"
    assert peak == 3, f"with limit=3 and 10 jobs the peak concurrency was {peak}"


async def check_jobs_start_lazily_in_input_order(sol):
    calls = []
    gates = [asyncio.Event() for _ in range(5)]

    def make(index):
        async def job():
            await gates[index].wait()
            return index * 10

        def factory():
            calls.append(index)
            return job()

        return factory

    task = asyncio.create_task(
        sol.run_all([make(i) for i in range(5)], limit=2, sleep=FakeSleep())
    )
    await until(lambda: len(calls) >= 2, "the first two jobs to start")
    await settle()
    assert calls == [0, 1], f"with limit=2 the factories called first were {calls}"

    # A slot freed by job 1 goes to job 2 at once, while job 0 is still running.
    gates[1].set()
    await until(lambda: len(calls) >= 3, "job 2 to start after job 1 finished")
    await settle()
    assert calls == [0, 1, 2], f"factory calls after job 1 finished: {calls}"

    gates[0].set()
    await until(lambda: len(calls) >= 4, "job 3 to start after job 0 finished")
    await settle()
    assert calls == [0, 1, 2, 3], f"factory calls after job 0 finished: {calls}"

    for gate in gates:
        gate.set()
    result = await task
    assert result == [0, 10, 20, 30, 40], f"wrong results: {result!r}"
    assert calls == [0, 1, 2, 3, 4], f"factory calls at the end: {calls}"


async def check_backoff_delays_double_up_to_max(sol):
    def flaky(failures):
        attempts = 0

        async def job():
            nonlocal attempts
            attempts += 1
            if attempts <= failures:
                raise ValueError(f"attempt {attempts}")
            return attempts

        return job

    sleeper = FakeSleep()
    result = await sol.run_all(
        [flaky(4)], limit=1, retries=5, base_delay=0.5, max_delay=3.0, sleep=sleeper
    )
    assert result == [5], f"expected success on attempt 5, got {result!r}"
    assert sleeper.delays == [0.5, 1.0, 2.0, 3.0], f"delays: {sleeper.delays}"

    # Defaults: base_delay=1.0, max_delay=60.0.
    sleeper = FakeSleep()
    result = await sol.run_all([flaky(3)], limit=1, retries=3, sleep=sleeper)
    assert result == [4], f"expected success on attempt 4, got {result!r}"
    assert sleeper.delays == [1.0, 2.0, 4.0], f"delays with defaults: {sleeper.delays}"

    # Each job counts its own retries.
    sleeper = FakeSleep()
    result = await sol.run_all(
        [flaky(2), flaky(2)], limit=2, retries=2, base_delay=0.25, sleep=sleeper
    )
    assert result == [3, 3], (
        f"expected both jobs to succeed on attempt 3, got {result!r}"
    )
    assert sorted(sleeper.delays) == [0.25, 0.25, 0.5, 0.5], f"delays: {sleeper.delays}"


async def check_exhausted_retries_raise_last_exception(sol):
    raised = []

    async def always_fails():
        exc = RuntimeError(f"boom {len(raised)}")
        raised.append(exc)
        raise exc

    sleeper = FakeSleep()
    caught = await failure_of(
        sol.run_all([always_fails], limit=2, retries=2, sleep=sleeper)
    )
    assert len(raised) == 3, f"retries=2 means 3 attempts, saw {len(raised)}"
    assert caught is raised[-1], (
        f"expected the last attempt's exception, got {caught!r}"
    )
    # Two retries, two sleeps: there is none after the final attempt.
    assert len(sleeper.delays) == 2, f"delays: {sleeper.delays}"

    raised.clear()
    sleeper = FakeSleep()
    caught = await failure_of(sol.run_all([always_fails], limit=1, sleep=sleeper))
    assert len(raised) == 1, f"retries defaults to 0, saw {len(raised)} attempts"
    assert caught is raised[0], f"expected the original exception, got {caught!r}"
    assert sleeper.delays == [], f"delays: {sleeper.delays}"


async def check_retry_on_filters_exception_types(sol):
    calls = 0

    async def flaky_lookup():
        nonlocal calls
        calls += 1
        if calls == 1:
            raise KeyError("missing")
        return "found"

    # KeyError is a LookupError, so it matches.
    sleeper = FakeSleep()
    result = await sol.run_all(
        [flaky_lookup],
        limit=1,
        retries=3,
        retry_on=(OSError, LookupError),
        sleep=sleeper,
    )
    assert result == ["found"], f"wrong result: {result!r}"
    assert calls == 2, f"expected 2 attempts, saw {calls}"
    assert len(sleeper.delays) == 1, f"delays: {sleeper.delays}"

    calls = 0
    error = ValueError("not retryable")

    async def not_retryable():
        nonlocal calls
        calls += 1
        raise error

    sleeper = FakeSleep()
    caught = await failure_of(
        sol.run_all(
            [not_retryable],
            limit=1,
            retries=3,
            retry_on=(OSError, LookupError),
            sleep=sleeper,
        )
    )
    assert caught is error, f"expected the job's ValueError, got {caught!r}"
    assert calls == 1, (
        f"a non-matching exception must not be retried, saw {calls} attempts"
    )
    assert sleeper.delays == [], f"delays: {sleeper.delays}"


async def check_slot_is_held_during_backoff(sol):
    gate = asyncio.Event()
    sleeper = FakeSleep(gate)
    order = []
    attempts = 0

    async def flaky():
        nonlocal attempts
        attempts += 1
        order.append(f"first#{attempts}")
        if attempts == 1:
            raise ValueError("retry me")
        return "first"

    async def second():
        order.append("second")
        return "second"

    task = asyncio.create_task(
        sol.run_all([flaky, second], limit=1, retries=1, sleep=sleeper)
    )
    await until(lambda: sleeper.delays, "the backoff sleep of the first job")
    await settle()
    assert order == ["first#1"], (
        f"while the first job was backing off, order was {order}"
    )

    gate.set()
    result = await task
    assert result == ["first", "second"], f"wrong result: {result!r}"
    assert order == ["first#1", "first#2", "second"], f"order: {order}"


def blocking_job(index, never, log, cleanup_turns=0):
    """A job that waits forever; its cleanup takes `cleanup_turns` more loop turns."""

    async def job():
        log.started.append(index)
        try:
            await never.wait()
            log.finished.append(index)
        finally:
            for _ in range(cleanup_turns):
                await asyncio.sleep(0)
            log.cleaned.append(index)

    return job


class JobLog:
    def __init__(self) -> None:
        self.started: list[int] = []
        self.cleaned: list[int] = []
        self.finished: list[int] = []


async def check_failure_cancels_in_flight_jobs(sol):
    never = asyncio.Event()
    log = JobLog()
    boom = RuntimeError("boom")

    async def failing():
        log.started.append(1)
        await asyncio.sleep(0)
        raise boom

    # Cancelled jobs need five more loop turns to clean up; run_all has to wait for that.
    factories = [blocking_job(0, never, log, cleanup_turns=5), failing]
    factories += [blocking_job(i, never, log, cleanup_turns=5) for i in range(2, 6)]
    try:
        await sol.run_all(factories, limit=2, sleep=FakeSleep())
    except RuntimeError as exc:
        caught = exc
    else:
        raise AssertionError("run_all returned although a job failed")
    # No await between the raise and these snapshots.
    started_at_raise = list(log.started)
    cleaned_at_raise = sorted(log.cleaned)

    assert caught is boom, f"expected the job's own exception object, got {caught!r}"
    assert 0 in started_at_raise, "job 0 never started"
    expected_cleaned = sorted(i for i in started_at_raise if i != 1)
    assert cleaned_at_raise == expected_cleaned, (
        f"run_all raised before cancelled jobs finished: started {started_at_raise}, "
        f"cleaned up {cleaned_at_raise}"
    )
    await settle()
    assert log.started == started_at_raise, (
        f"jobs started after run_all raised: {log.started}"
    )
    # Job 2 may have taken the slot freed by the failing job; nothing later may start.
    assert set(log.started) <= {0, 1, 2}, (
        f"jobs started after the failure: {log.started}"
    )
    assert log.finished == [], f"cancelled jobs ran to the end: {log.finished}"


async def check_cancelling_run_all_cancels_jobs(sol):
    never = asyncio.Event()
    log = JobLog()
    factories = [blocking_job(i, never, log) for i in range(4)]

    task = asyncio.create_task(
        sol.run_all(factories, limit=2, retries=2, sleep=FakeSleep())
    )
    await until(lambda: len(log.started) >= 2, "two jobs to start")
    await settle()
    assert log.started == [0, 1], f"jobs started with limit=2: {log.started}"

    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    else:
        raise AssertionError("run_all returned normally after being cancelled")
    cleaned_at_raise = sorted(log.cleaned)
    assert cleaned_at_raise == [0, 1], (
        f"in-flight jobs were not cancelled with run_all: cleaned up {cleaned_at_raise}"
    )
    await settle()
    # Nothing new starts and a cancelled job is not retried.
    assert log.started == [0, 1], (
        f"jobs started or retried after cancellation: {log.started}"
    )
    assert log.finished == [], f"cancelled jobs ran to the end: {log.finished}"


async def check_validation_and_empty_input(sol):
    result = await sol.run_all([], limit=1)
    assert result == [], f"empty input should give [], got {result!r}"

    calls = []

    async def job():
        calls.append(1)
        return "done"

    for kwargs in ({"limit": 0}, {"limit": -2}, {"limit": 1, "retries": -1}):
        try:
            await sol.run_all([job, job], sleep=FakeSleep(), **kwargs)
        except ValueError:
            pass
        else:
            raise AssertionError(f"no ValueError for {kwargs}")
    assert calls == [], "a factory was called although the arguments were invalid"

    # A limit larger than the number of jobs is fine.
    result = await sol.run_all([job, job], limit=50, sleep=FakeSleep())
    assert result == ["done", "done"], f"wrong result: {result!r}"


CHECKS = {name: obj for name, obj in globals().items() if name.startswith("check_")}
