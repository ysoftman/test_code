//! LRU cache: a HashMap from key to slot index plus a doubly linked list
//! whose nodes live in a Vec and point at each other by index.

use std::collections::HashMap;
use std::hash::Hash;

const NIL: usize = usize::MAX;

struct Node<K, V> {
    key: K,
    value: V,
    prev: usize,
    next: usize,
}

pub struct LruCache<K, V> {
    capacity: usize,
    map: HashMap<K, usize>,
    nodes: Vec<Node<K, V>>,
    head: usize, // most recently used
    tail: usize, // least recently used
}

impl<K: Hash + Eq + Clone, V> LruCache<K, V> {
    pub fn new(capacity: usize) -> Self {
        LruCache {
            capacity,
            map: HashMap::new(),
            nodes: Vec::new(),
            head: NIL,
            tail: NIL,
        }
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn put(&mut self, key: K, value: V) -> Option<(K, V)> {
        if let Some(&idx) = self.map.get(&key) {
            self.nodes[idx].value = value;
            self.touch(idx);
            return None;
        }
        if self.capacity == 0 {
            return Some((key, value));
        }
        let evicted = if self.nodes.len() == self.capacity {
            self.pop_lru()
        } else {
            None
        };
        let idx = self.nodes.len();
        self.nodes.push(Node {
            key: key.clone(),
            value,
            prev: NIL,
            next: NIL,
        });
        self.map.insert(key, idx);
        self.link_front(idx);
        evicted
    }

    pub fn get(&mut self, key: &K) -> Option<&V> {
        let idx = *self.map.get(key)?;
        self.touch(idx);
        Some(&self.nodes[idx].value)
    }

    pub fn peek(&self, key: &K) -> Option<&V> {
        self.map.get(key).map(|&idx| &self.nodes[idx].value)
    }

    pub fn remove(&mut self, key: &K) -> Option<V> {
        let idx = self.map.remove(key)?;
        Some(self.take_node(idx).1)
    }

    pub fn pop_lru(&mut self) -> Option<(K, V)> {
        let idx = self.tail;
        if idx == NIL {
            return None;
        }
        self.map.remove(&self.nodes[idx].key);
        Some(self.take_node(idx))
    }

    pub fn keys(&self) -> Vec<K> {
        let mut keys = Vec::with_capacity(self.nodes.len());
        let mut idx = self.head;
        while idx != NIL {
            keys.push(self.nodes[idx].key.clone());
            idx = self.nodes[idx].next;
        }
        keys
    }

    /// Points the neighbours of `idx` (or head/tail) at `prev` and `next`.
    fn set_neighbours(&mut self, idx: usize, prev: usize, next: usize) {
        let (before, after) = (self.nodes[idx].prev, self.nodes[idx].next);
        match before {
            NIL => self.head = next,
            p => self.nodes[p].next = next,
        }
        match after {
            NIL => self.tail = prev,
            n => self.nodes[n].prev = prev,
        }
    }

    fn link_front(&mut self, idx: usize) {
        self.nodes[idx].prev = NIL;
        self.nodes[idx].next = self.head;
        match self.head {
            NIL => self.tail = idx,
            h => self.nodes[h].prev = idx,
        }
        self.head = idx;
    }

    fn touch(&mut self, idx: usize) {
        if self.head != idx {
            let (prev, next) = (self.nodes[idx].prev, self.nodes[idx].next);
            self.set_neighbours(idx, prev, next);
            self.link_front(idx);
        }
    }

    /// Unlinks slot `idx` and frees it with `swap_remove`, then repairs the
    /// links and the map entry of the node that was moved into `idx`.
    fn take_node(&mut self, idx: usize) -> (K, V) {
        let (prev, next) = (self.nodes[idx].prev, self.nodes[idx].next);
        self.set_neighbours(idx, prev, next);
        let node = self.nodes.swap_remove(idx);
        if idx < self.nodes.len() {
            self.set_neighbours(idx, idx, idx);
            if let Some(slot) = self.map.get_mut(&self.nodes[idx].key) {
                *slot = idx;
            }
        }
        (node.key, node.value)
    }
}
