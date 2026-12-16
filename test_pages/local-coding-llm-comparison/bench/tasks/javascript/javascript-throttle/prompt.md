# throttle

Implement `solution.mjs`, an ES module for Node.js 26 that uses only the standard library and has one named export:

```js
export function throttle(fn, wait, options)
```

It returns a function `throttled` that forwards calls to `fn` at most once per `wait` milliseconds. `options` is optional and defaults to `{ leading: true, trailing: true }`.

Observe time only through the global `setTimeout`, `clearTimeout` and `Date.now()`. They are replaced by fake timers when the module is tested, so do not import timer functions and do not use `performance.now()`.

## Windows

`throttled` is either idle or inside a window. A window lasts exactly `wait` ms from the moment it opens. Calls made during a window never extend it.

- A call while idle opens a window. With `leading: true` it also invokes `fn` synchronously with the `this` value and arguments of that call. With `leading: false` the call becomes the pending call instead.
- A call during a window does not invoke `fn`. With `trailing: true` it becomes the pending call, replacing an earlier one, so only the `this` value and arguments of the latest call are kept. With `trailing: false` it is dropped.
- When a window ends and there is a pending call, `fn` is invoked with it, the pending call is cleared and a new window opens at that moment. When a window ends with no pending call, `throttled` becomes idle. A single call therefore never invokes `fn` twice.

The combination `leading: false, trailing: false` is unspecified.

## Return value

`throttled(...)` returns the return value of the most recent `fn` invocation, or `undefined` if `fn` has not been invoked yet. A call that is not forwarded therefore returns the previous result.

## Methods

- `throttled.cancel()`: discards the pending call and ends the current window without invoking `fn`. `throttled` is idle afterwards, so the next call opens a new window.
- `throttled.flush()`: if there is a pending call, invokes `fn` with it immediately, clears it and opens a new window that starts now; the timer of the old window must no longer have any effect. If nothing is pending, it does nothing. In both cases it returns the most recent `fn` result.
