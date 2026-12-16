# Bounded async runner with retries

Write `solution.py` for Python 3.15 using only the standard library. It must define:

```python
async def run_all(
    factories,             # Sequence[Callable[[], Awaitable[T]]]
    *,
    limit: int,
    retries: int = 0,
    base_delay: float = 1.0,
    max_delay: float = 60.0,
    retry_on: tuple[type[BaseException], ...] = (Exception,),
    sleep=asyncio.sleep,   # Callable[[float], Awaitable[None]]
) -> list[T]
```

Each factory is a zero-argument callable that returns a new awaitable, and each factory is one job. `run_all` runs every job and returns a list of their results in the order of `factories`, not in completion order. An empty `factories` gives `[]`.

**Concurrency.** At most `limit` jobs are in flight at once. A job is in flight from the start of its first attempt until it has finished for good, including the time it sleeps between attempts. Jobs start in input order, a waiting job starts as soon as a slot is free, and a factory is never called before its job has a slot.

**Retries.** One attempt is `await factory()`; the factory is called again for every attempt. If an attempt raises an exception that is an instance of one of the `retry_on` types and the job has made fewer than `retries` retries, the job awaits `sleep(delay)` and tries again. The delay before retry number `k` (starting at 1) is `min(base_delay * 2 ** (k - 1), max_delay)`. Wait only through the injected `sleep`, and never sleep after the last attempt. A job fails for good when an attempt raises a non-matching exception (no retry at all) or a matching one with no retries left.

**Failure.** When a job fails for good, `run_all` starts no more jobs, cancels every job still in flight, waits until those jobs have completely finished (their `finally` blocks may themselves await and must run to the end), and then raises the exception of the failed job's last attempt: that same exception object, not wrapped in an `ExceptionGroup`.

**Cancellation.** If the task awaiting `run_all` is cancelled, the in-flight jobs are cancelled and awaited in the same way, no more jobs start, and `asyncio.CancelledError` propagates. A cancelled job is never retried.

**Validation.** `limit < 1` or `retries < 0` raises `ValueError` before any factory is called.
