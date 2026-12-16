//! Wrong on purpose: compiles and evicts, but `get` does not refresh recency (it
//! behaves like a FIFO cache) and every operation scans a Vec.

use std::hash::Hash;

pub struct LruCache<K, V> {
    capacity: usize,
    // most recently inserted first
    entries: Vec<(K, V)>,
}

impl<K: Hash + Eq + Clone, V> LruCache<K, V> {
    pub fn new(capacity: usize) -> Self {
        LruCache {
            capacity,
            entries: Vec::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    fn position(&self, key: &K) -> Option<usize> {
        self.entries.iter().position(|(k, _)| k == key)
    }

    pub fn put(&mut self, key: K, value: V) -> Option<(K, V)> {
        if let Some(i) = self.position(&key) {
            self.entries.remove(i);
        }
        self.entries.insert(0, (key, value));
        if self.entries.len() > self.capacity {
            self.entries.pop()
        } else {
            None
        }
    }

    pub fn get(&mut self, key: &K) -> Option<&V> {
        // bug: the entry should move to the front
        self.peek(key)
    }

    pub fn peek(&self, key: &K) -> Option<&V> {
        self.position(key).map(|i| &self.entries[i].1)
    }

    pub fn remove(&mut self, key: &K) -> Option<V> {
        let i = self.position(key)?;
        Some(self.entries.remove(i).1)
    }

    pub fn pop_lru(&mut self) -> Option<(K, V)> {
        self.entries.pop()
    }

    pub fn keys(&self) -> Vec<K> {
        self.entries.iter().map(|(k, _)| k.clone()).collect()
    }
}
