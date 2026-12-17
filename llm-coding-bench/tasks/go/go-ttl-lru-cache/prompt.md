# LRU cache with expiring entries

Write `solution.go` for Go 1.27 using only the standard library. Use
`package solution`.

## API

```go
type Cache[K comparable, V any] struct { /* unexported fields */ }

func New[K comparable, V any](capacity int, ttl time.Duration, now func() time.Time) *Cache[K, V]

func (c *Cache[K, V]) Get(key K) (V, bool)
func (c *Cache[K, V]) Set(key K, value V)
func (c *Cache[K, V]) Delete(key K) bool
func (c *Cache[K, V]) Len() int
```

`capacity` is at least 1 and `ttl` is positive. `now` is the cache's only
clock: call it whenever the current time is needed and never call `time.Now`.

## Behavior

- An entry stored at time `t` is live while `now() < t+ttl`. From
  `now() == t+ttl` on it is expired, and an expired entry behaves as if it were
  not in the cache.
- `Set` stores the value, restarts the entry's time to live and makes the entry
  the most recently used one. This holds for a new key and for a key that is
  already present. Updating a present key never evicts anything.
- When `Set` adds a new key and the cache already holds `capacity` entries, it
  first removes every expired entry. Only if the cache is still full does it
  evict the least recently used entry.
- `Get` returns the value and `true` for a live entry and makes it the most
  recently used one. It does not extend the time to live. For a missing or
  expired key it returns the zero value of `V` and `false`.
- `Delete` removes the entry and reports whether a live entry was removed
  (`false` for a missing or expired key).
- `Len` returns the number of live entries.
- Only `Set` and a successful `Get` count as use. `Len` and `Delete` do not
  change the recency order of other entries.
- All methods are safe for concurrent use by multiple goroutines. The tests run
  with the race detector.
