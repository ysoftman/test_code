# LRU cache without unsafe

Write `solution.rs`, a Rust library module (edition 2024, built with plain `rustc`, standard library only). It is loaded with `mod solution;` and compiled with `-F unsafe_code`, so any `unsafe` is a compile error. No `main` is needed.

Implement a generic least-recently-used cache with exactly this public API:

```rust
pub struct LruCache<K, V> { /* private fields */ }

impl<K: std::hash::Hash + Eq + Clone, V> LruCache<K, V> {
    pub fn new(capacity: usize) -> Self;
    pub fn len(&self) -> usize;
    pub fn is_empty(&self) -> bool;
    pub fn put(&mut self, key: K, value: V) -> Option<(K, V)>;
    pub fn get(&mut self, key: &K) -> Option<&V>;
    pub fn peek(&self, key: &K) -> Option<&V>;
    pub fn remove(&mut self, key: &K) -> Option<V>;
    pub fn pop_lru(&mut self) -> Option<(K, V)>;
    pub fn keys(&self) -> Vec<K>;
}
```

`V` has no bounds: values are never cloned.

Behaviour:

- An entry becomes the most recently used when it is inserted or updated by `put`, or found by `get`. `peek`, `keys`, `len` and `is_empty` never change the order, and a miss changes nothing.
- `put` with a key that is already cached replaces its value and returns `None`; nothing is evicted, even when the cache is full.
- `put` with a new key inserts it. If the cache already held `capacity` entries, the least recently used entry is removed and returned as `Some((key, value))`; otherwise `put` returns `None`.
- With `capacity == 0` nothing is ever stored: `put` hands the given pair straight back as `Some((key, value))`.
- `remove` deletes the entry and returns its value, or `None` if the key is absent.
- `pop_lru` removes and returns the least recently used entry, or `None` when the cache is empty.
- `keys` returns clones of all keys, ordered from most to least recently used.

Complexity: every operation except `keys` must take O(1) time on average, however many entries are cached. One test runs hundreds of thousands of operations on a cache holding tens of thousands of entries in an unoptimized build; scanning or shifting a `Vec` or `VecDeque` per operation will time out. A common safe design is a `HashMap<K, usize>` pointing into a `Vec` of nodes linked by `prev`/`next` indices.
