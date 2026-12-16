// Package solution implements a fixed-size LRU cache whose entries expire.
package solution

import (
	"container/list"
	"sync"
	"time"
)

type entry[K comparable, V any] struct {
	key     K
	value   V
	expires time.Time
}

// Cache is an LRU cache with a time to live per entry. It is safe for
// concurrent use.
type Cache[K comparable, V any] struct {
	mu       sync.Mutex
	capacity int
	ttl      time.Duration
	now      func() time.Time
	order    *list.List // front is the most recently used entry
	items    map[K]*list.Element
}

// New returns a cache that holds up to capacity entries for ttl each and reads
// the time from now.
func New[K comparable, V any](capacity int, ttl time.Duration, now func() time.Time) *Cache[K, V] {
	return &Cache[K, V]{
		capacity: capacity,
		ttl:      ttl,
		now:      now,
		order:    list.New(),
		items:    make(map[K]*list.Element),
	}
}

func (c *Cache[K, V]) live(el *list.Element, now time.Time) bool {
	return now.Before(el.Value.(*entry[K, V]).expires)
}

func (c *Cache[K, V]) remove(el *list.Element) {
	c.order.Remove(el)
	delete(c.items, el.Value.(*entry[K, V]).key)
}

func (c *Cache[K, V]) dropExpired(now time.Time) {
	for el := c.order.Back(); el != nil; {
		prev := el.Prev()
		if !c.live(el, now) {
			c.remove(el)
		}
		el = prev
	}
}

// Get returns the live value stored for key and marks it as recently used.
func (c *Cache[K, V]) Get(key K) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var zero V
	el, ok := c.items[key]
	if !ok {
		return zero, false
	}
	if !c.live(el, c.now()) {
		c.remove(el)
		return zero, false
	}
	c.order.MoveToFront(el)
	return el.Value.(*entry[K, V]).value, true
}

// Set stores value for key, restarts its time to live and marks it as recently
// used. A full cache drops its expired entries first and only then the least
// recently used one.
func (c *Cache[K, V]) Set(key K, value V) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	expires := now.Add(c.ttl)
	if el, ok := c.items[key]; ok {
		e := el.Value.(*entry[K, V])
		e.value, e.expires = value, expires
		c.order.MoveToFront(el)
		return
	}
	if len(c.items) >= c.capacity {
		c.dropExpired(now)
	}
	if len(c.items) >= c.capacity {
		c.remove(c.order.Back())
	}
	c.items[key] = c.order.PushFront(&entry[K, V]{key: key, value: value, expires: expires})
}

// Delete removes key and reports whether a live entry was removed.
func (c *Cache[K, V]) Delete(key K) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	el, ok := c.items[key]
	if !ok {
		return false
	}
	wasLive := c.live(el, c.now())
	c.remove(el)
	return wasLive
}

// Len returns the number of live entries.
func (c *Cache[K, V]) Len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.dropExpired(c.now())
	return len(c.items)
}
