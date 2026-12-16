# mapLimit

Implement `solution.mjs`, an ES module for Node.js 26 that uses only the standard library and has one named export:

```js
export function mapLimit(items, limit, mapper, options)
```

`mapLimit` maps the array `items` through an asynchronous `mapper` while running at most `limit` mapper calls at the same time. It always returns a promise and never throws synchronously: every failure described below is reported by rejecting that promise.

## Arguments

- `items`: an array.
- `limit`: a positive integer. For anything else (`0`, `-1`, `1.5`, `NaN`) the promise rejects with a `RangeError` and `mapper` is never called.
- `mapper(item, index)`: returns a value or a promise. A synchronous `throw` inside `mapper` counts as a failure of that call, exactly like a rejected promise.
- `options.signal` (optional): an `AbortSignal`.

## Behaviour

- The promise fulfils with a new array in which `result[i]` is the value produced for `items[i]`, whatever order the calls finish in. An empty array gives `[]`.
- Items are started in input order, each exactly once. A call is "in flight" from the moment `mapper` is called until its promise settles. There are never more than `limit` calls in flight.
- Sliding window, not batches: whenever fewer than `limit` calls are in flight and unstarted items remain, the next item is started right away. Do not wait for a whole group of calls to finish before starting more.
- First failure wins: as soon as one mapper call fails, the returned promise rejects with that error, without waiting for the calls still in flight. This is the failure that happens first in time, not the one with the lowest index. After it, no further mapper call is started. Calls already in flight are left alone; their results are ignored, and if they reject later this must not cause an unhandled promise rejection.
- Abort: if `options.signal` is already aborted when `mapLimit` is called, the promise rejects with `signal.reason` and `mapper` is never called. If the signal aborts while calls are in flight, the promise rejects with `signal.reason` immediately, without waiting for those calls, and no further mapper call is started.
