# Bounded parallel map

Write `solution.go` for Go 1.27 using only the standard library (no
`golang.org/x/...` packages). Use `package solution`.

## API

```go
var ErrInvalidWorkers = errors.New("workers must be at least 1")

func Map[T, R any](
    ctx context.Context,
    items []T,
    workers int,
    fn func(ctx context.Context, item T) (R, error),
) ([]R, error)
```

## Behavior

- `Map` calls `fn` once for each item, with at most `workers` calls running at
  the same time. When there are at least `workers` items it must really reach
  `workers` simultaneous calls.
- On success it returns a slice of `len(items)` results where element `i` is
  the result for `items[i]`, whatever order the calls finish in. For nil or
  empty `items` it returns an empty slice and a nil error without calling `fn`.
- If `workers < 1` it returns `nil` and `ErrInvalidWorkers` without calling
  `fn`.
- `fn` receives a context derived from `ctx`. As soon as one call returns a
  non-nil error, `Map` cancels that derived context, skips every item whose
  call has not started yet, and returns `nil` and the error of the call that
  failed first. It must not return a `context.Canceled` that other calls
  report afterwards as a consequence of that cancellation.
- If `ctx` is already done when `Map` is called, it returns `nil` and
  `ctx.Err()` without calling `fn`.
- If `ctx` becomes done while `Map` is running, the context passed to `fn` is
  done as well. `Map` skips the items that have not started yet and returns
  `nil` and `ctx.Err()`.
- `Map` never returns while a call to `fn` is still running, even if `fn`
  ignores cancellation, and it leaves no goroutines behind.
- The code must be free of data races. It is tested with the race detector.
