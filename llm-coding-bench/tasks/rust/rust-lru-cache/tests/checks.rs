// Checks for rust-lru-cache. Every `fn check_*` is one check; run.sh runs
// each in its own process, so a panic or a hang costs only that check.
#[path = "../solution.rs"]
mod solution;

use solution::LruCache;

/// A value type that is neither Clone nor Copy.
#[derive(Debug, PartialEq)]
struct Val(u32);

fn key(s: &str) -> String {
    s.to_string()
}

#[test]
fn check_put_get_len() {
    let mut c: LruCache<String, Val> = LruCache::new(3);
    assert!(c.is_empty());
    assert_eq!(c.len(), 0);
    assert_eq!(c.put(key("a"), Val(1)), None);
    assert_eq!(c.put(key("b"), Val(2)), None);
    assert_eq!(c.len(), 2);
    assert!(!c.is_empty());
    assert_eq!(c.get(&key("a")), Some(&Val(1)));
    assert_eq!(c.get(&key("b")), Some(&Val(2)));
    assert_eq!(c.get(&key("zzz")), None);
    assert_eq!(c.peek(&key("b")), Some(&Val(2)));
    assert_eq!(c.peek(&key("zzz")), None);
    assert_eq!(c.len(), 2);
}

#[test]
fn check_evicts_least_recently_used() {
    let mut c = LruCache::new(2);
    assert_eq!(c.put(1, "one"), None);
    assert_eq!(c.put(2, "two"), None);
    assert_eq!(c.put(3, "three"), Some((1, "one")));
    assert_eq!(c.put(4, "four"), Some((2, "two")));
    assert_eq!(c.len(), 2);
    assert_eq!(c.peek(&1), None);
    assert_eq!(c.peek(&2), None);
    assert_eq!(c.peek(&3), Some(&"three"));
    assert_eq!(c.keys(), [4, 3]);
}

#[test]
fn check_get_refreshes() {
    let mut c = LruCache::new(3);
    for k in 1..=3 {
        c.put(k, k * 10);
    }
    assert_eq!(c.keys(), [3, 2, 1]);
    assert_eq!(c.get(&1), Some(&10));
    assert_eq!(c.keys(), [1, 3, 2]);
    assert_eq!(c.get(&3), Some(&30));
    assert_eq!(c.keys(), [3, 1, 2]);
    // misses change nothing
    assert_eq!(c.get(&9), None);
    assert_eq!(c.keys(), [3, 1, 2]);
    assert_eq!(c.put(4, 40), Some((2, 20)));
    assert_eq!(c.keys(), [4, 3, 1]);
}

#[test]
fn check_peek_keys_len_do_not_refresh() {
    let mut c = LruCache::new(2);
    c.put(key("a"), 1);
    c.put(key("b"), 2);
    assert_eq!(c.peek(&key("a")), Some(&1));
    assert_eq!(c.keys(), ["b", "a"]);
    assert_eq!(c.len(), 2);
    assert_eq!(c.peek(&key("a")), Some(&1));
    assert_eq!(c.put(key("c"), 3), Some((key("a"), 1)));
    assert_eq!(c.keys(), ["c", "b"]);
}

#[test]
fn check_put_existing_updates_and_refreshes() {
    let mut c = LruCache::new(2);
    assert_eq!(c.put(1, Val(1)), None);
    assert_eq!(c.put(2, Val(2)), None);
    // full cache, existing key: nothing is evicted
    assert_eq!(c.put(1, Val(100)), None);
    assert_eq!(c.len(), 2);
    assert_eq!(c.keys(), [1, 2]);
    assert_eq!(c.peek(&1), Some(&Val(100)));
    assert_eq!(c.put(3, Val(3)), Some((2, Val(2))));
    assert_eq!(c.put(3, Val(33)), None);
    assert_eq!(c.keys(), [3, 1]);
}

#[test]
fn check_remove() {
    let mut c = LruCache::new(4);
    for k in 1..=4 {
        c.put(k, Val(k * 10));
    }
    assert_eq!(c.remove(&2), Some(Val(20)));
    assert_eq!(c.remove(&2), None);
    assert_eq!(c.remove(&99), None);
    assert_eq!(c.len(), 3);
    assert_eq!(c.keys(), [4, 3, 1]);
    // most recent, then least recent
    assert_eq!(c.remove(&4), Some(Val(40)));
    assert_eq!(c.keys(), [3, 1]);
    assert_eq!(c.remove(&1), Some(Val(10)));
    assert_eq!(c.keys(), [3]);
    // the freed room is usable again
    for k in 5..=7 {
        assert_eq!(c.put(k, Val(k * 10)), None);
    }
    assert_eq!(c.keys(), [7, 6, 5, 3]);
    assert_eq!(c.put(8, Val(80)), Some((3, Val(30))));
    assert_eq!(c.get(&6), Some(&Val(60)));
    assert_eq!(c.keys(), [6, 8, 7, 5]);
    for k in [6, 5, 8, 7] {
        assert_eq!(c.remove(&k), Some(Val(k * 10)));
    }
    assert!(c.is_empty());
    assert!(c.keys().is_empty());
    assert_eq!(c.put(9, Val(90)), None);
    assert_eq!(c.keys(), [9]);
}

#[test]
fn check_pop_lru() {
    let mut c = LruCache::new(3);
    assert_eq!(c.pop_lru(), None);
    c.put(key("a"), Val(1));
    c.put(key("b"), Val(2));
    c.put(key("c"), Val(3));
    c.get(&key("a"));
    assert_eq!(c.pop_lru(), Some((key("b"), Val(2))));
    assert_eq!(c.pop_lru(), Some((key("c"), Val(3))));
    assert_eq!(c.len(), 1);
    assert_eq!(c.put(key("d"), Val(4)), None);
    assert_eq!(c.put(key("e"), Val(5)), None);
    assert_eq!(c.keys(), ["e", "d", "a"]);
    assert_eq!(c.pop_lru(), Some((key("a"), Val(1))));
    assert_eq!(c.pop_lru(), Some((key("d"), Val(4))));
    assert_eq!(c.pop_lru(), Some((key("e"), Val(5))));
    assert_eq!(c.pop_lru(), None);
    assert!(c.is_empty());
}

#[test]
fn check_capacity_zero_and_one() {
    let mut zero = LruCache::new(0);
    assert_eq!(zero.put(1, Val(1)), Some((1, Val(1))));
    assert_eq!(zero.put(1, Val(2)), Some((1, Val(2))));
    assert_eq!(zero.len(), 0);
    assert!(zero.is_empty());
    assert_eq!(zero.get(&1), None);
    assert_eq!(zero.peek(&1), None);
    assert_eq!(zero.remove(&1), None);
    assert_eq!(zero.pop_lru(), None);
    assert!(zero.keys().is_empty());

    let mut one = LruCache::new(1);
    assert_eq!(one.put(1, Val(1)), None);
    assert_eq!(one.put(1, Val(11)), None);
    assert_eq!(one.put(2, Val(2)), Some((1, Val(11))));
    assert_eq!(one.get(&2), Some(&Val(2)));
    assert_eq!(one.get(&1), None);
    assert_eq!(one.keys(), [2]);
    assert_eq!(one.len(), 1);
}

/// Small deterministic generator (64-bit LCG, high bits).
struct Rng(u64);

impl Rng {
    fn below(&mut self, n: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 33) % n
    }
}

/// Obviously correct model: a Vec ordered from most to least recently used.
struct Model {
    capacity: usize,
    entries: Vec<(u64, u64)>,
}

impl Model {
    fn take(&mut self, key: u64) -> Option<(u64, u64)> {
        let at = self.entries.iter().position(|e| e.0 == key)?;
        Some(self.entries.remove(at))
    }

    fn touch(&mut self, key: u64) -> Option<u64> {
        let entry = self.take(key)?;
        self.entries.insert(0, entry);
        Some(entry.1)
    }

    fn put(&mut self, key: u64, value: u64) -> Option<(u64, u64)> {
        self.take(key);
        self.entries.insert(0, (key, value));
        if self.entries.len() > self.capacity {
            self.entries.pop()
        } else {
            None
        }
    }
}

#[test]
fn check_random_operations_match_model() {
    for capacity in [1, 2, 5, 8] {
        let mut rng = Rng(capacity as u64);
        let mut cache = LruCache::new(capacity);
        let mut model = Model {
            capacity,
            entries: Vec::new(),
        };
        for step in 0..5000u64 {
            let k = rng.below(12);
            let what = format!("capacity {capacity}, step {step}, key {k}");
            match rng.below(8) {
                0..=2 => assert_eq!(cache.put(k, step), model.put(k, step), "put: {what}"),
                3 | 4 => assert_eq!(cache.get(&k).copied(), model.touch(k), "get: {what}"),
                5 => {
                    let expected = model.entries.iter().find(|e| e.0 == k).map(|e| e.1);
                    assert_eq!(cache.peek(&k).copied(), expected, "peek: {what}");
                }
                6 => assert_eq!(
                    cache.remove(&k),
                    model.take(k).map(|e| e.1),
                    "remove: {what}"
                ),
                _ => assert_eq!(cache.pop_lru(), model.entries.pop(), "pop_lru: {what}"),
            }
            let expected_keys: Vec<u64> = model.entries.iter().map(|e| e.0).collect();
            assert_eq!(cache.keys(), expected_keys, "keys after {what}");
            assert_eq!(cache.len(), expected_keys.len(), "len after {what}");
        }
    }
}

#[test]
fn check_large_workload_is_fast() {
    // With O(1) operations this takes well under a second; anything that
    // scans the entries per operation runs into the check's time limit.
    const N: u64 = 50_000;
    let mut rng = Rng(7);
    let mut cache = LruCache::new(N as usize);
    for k in 0..N {
        assert_eq!(cache.put(k, k), None);
    }
    assert_eq!(cache.len(), N as usize);

    // a hit on a random live key, then a new key that evicts the oldest
    let mut hits = 0u64;
    let mut evicted = 0u64;
    for fresh in N..N + 150_000 {
        let probe = fresh - 1 - rng.below(N / 2);
        if cache.get(&probe).is_some() {
            hits += 1;
        }
        if cache.put(fresh, fresh).is_some() {
            evicted += 1;
        }
    }
    assert_eq!(evicted, 150_000);
    assert_eq!(hits, 150_000);
    assert_eq!(cache.len(), N as usize);

    // remove half of what is left, refill, then drain from the old end
    let live = cache.keys();
    assert_eq!(live.len(), N as usize);
    let mut removed = 0usize;
    for k in live.iter().step_by(2) {
        assert_eq!(cache.remove(k), Some(*k));
        removed += 1;
    }
    assert_eq!(cache.len(), N as usize - removed);
    for k in 0..removed as u64 {
        assert_eq!(cache.put(1_000_000 + k, k), None);
    }
    assert_eq!(cache.len(), N as usize);
    let mut drained = 0usize;
    while cache.pop_lru().is_some() {
        drained += 1;
    }
    assert_eq!(drained, N as usize);
    assert!(cache.is_empty());
}
