"""Plausible but wrong: the slot is freed during backoff and siblings are never cancelled."""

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
    if limit < 1:
        raise ValueError("limit must be at least 1")
    if retries < 0:
        raise ValueError("retries must not be negative")

    semaphore = asyncio.Semaphore(limit)

    async def run_job(factory: Callable[[], Awaitable[T]]) -> T:
        retry = 0
        while True:
            try:
                # Bug: the semaphore guards a single attempt, not the whole job.
                async with semaphore:
                    return await factory()
            except retry_on:
                if retry == retries:
                    raise
                await sleep(min(base_delay * 2**retry, max_delay))
                retry += 1

    # Bug: when one job fails, gather raises but the other jobs keep running.
    return await asyncio.gather(*(run_job(factory) for factory in factories))
