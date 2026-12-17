"""Bounded-concurrency async runner with retries and exponential backoff."""

import asyncio
from collections.abc import Awaitable, Callable, Sequence


async def run_all[T](
    factories: Sequence[Callable[[], Awaitable[T]]],
    *,
    limit: int,
    retries: int = 0,
    base_delay: float = 1.0,
    max_delay: float = 60.0,
    retry_on: tuple[type[BaseException], ...] = (Exception,),
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> list[T]:
    """Run one job per factory, at most `limit` at a time, in input order."""
    if limit < 1:
        raise ValueError("limit must be at least 1")
    if retries < 0:
        raise ValueError("retries must not be negative")

    results: dict[int, T] = {}
    # Workers share one iterator, so jobs start lazily and in input order.
    queue = iter(enumerate(factories))

    async def run_job(factory: Callable[[], Awaitable[T]]) -> T:
        for retry in range(retries + 1):
            try:
                return await factory()
            except retry_on:
                if retry == retries:
                    raise
                await sleep(min(base_delay * 2**retry, max_delay))
        raise AssertionError("unreachable")

    async def worker() -> None:
        # A worker is one slot: it stays busy with its job through every retry.
        for index, factory in queue:
            results[index] = await run_job(factory)

    try:
        async with asyncio.TaskGroup() as group:
            for _ in range(min(limit, len(factories))):
                group.create_task(worker())
    except BaseExceptionGroup as failures:
        # The group has already cancelled the other workers and waited for them.
        raise failures.exceptions[0] from None
    return [results[index] for index in range(len(factories))]
