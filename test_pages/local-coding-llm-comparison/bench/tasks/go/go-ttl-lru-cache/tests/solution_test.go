package solution

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// tkClock is the injected clock. It only moves when a test says so.
type tkClock struct{ ns atomic.Int64 }

func tkNewClock() *tkClock {
	c := &tkClock{}
	c.ns.Store(time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC).UnixNano())
	return c
}

func (c *tkClock) Now() time.Time          { return time.Unix(0, c.ns.Load()) }
func (c *tkClock) Advance(d time.Duration) { c.ns.Add(int64(d)) }

func tkHit[K, V comparable](t *testing.T, c *Cache[K, V], key K, want V) {
	t.Helper()
	if got, ok := c.Get(key); !ok || got != want {
		t.Errorf("Get(%v) = (%v, %v), want (%v, true)", key, got, ok, want)
	}
}

func tkMiss[K, V comparable](t *testing.T, c *Cache[K, V], key K) {
	t.Helper()
	var zero V
	if got, ok := c.Get(key); ok || got != zero {
		t.Errorf("Get(%v) = (%v, %v), want (%v, false)", key, got, ok, zero)
	}
}

func tkLen[K, V comparable](t *testing.T, c *Cache[K, V], want int) {
	t.Helper()
	if got := c.Len(); got != want {
		t.Errorf("Len() = %d, want %d", got, want)
	}
}

func TestSetGetBasic(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](3, time.Minute, clock.Now)
	tkLen(t, c, 0)
	tkMiss(t, c, "a")

	c.Set("a", 1)
	c.Set("b", 2)
	tkHit(t, c, "a", 1)
	tkHit(t, c, "b", 2)
	tkMiss(t, c, "c")
	tkLen(t, c, 2)

	c.Set("a", 10)
	tkHit(t, c, "a", 10)
	tkLen(t, c, 2)

	names := New[int, string](2, time.Minute, clock.Now)
	names.Set(7, "seven")
	tkHit(t, names, 7, "seven")
	tkMiss(t, names, 8)
}

func TestEvictsLeastRecentlyUsed(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](3, time.Minute, clock.Now)
	c.Set("a", 1)
	c.Set("b", 2)
	c.Set("c", 3)
	tkHit(t, c, "a", 1) // "b" is now the least recently used

	c.Set("d", 4)
	tkLen(t, c, 3)
	tkMiss(t, c, "b")
	tkHit(t, c, "a", 1)
	tkHit(t, c, "c", 3)
	tkHit(t, c, "d", 4) // order from least recent: a, c, d

	c.Set("e", 5)
	tkLen(t, c, 3)
	tkMiss(t, c, "a")
	tkHit(t, c, "c", 3)
	tkHit(t, c, "d", 4)
	tkHit(t, c, "e", 5)
}

func TestUpdateRefreshesRecency(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](2, time.Minute, clock.Now)
	c.Set("a", 1)
	c.Set("b", 2)
	c.Set("a", 3) // update: nothing evicted, "b" becomes the least recently used
	tkLen(t, c, 2)

	c.Set("c", 4)
	tkLen(t, c, 2)
	tkMiss(t, c, "b")
	tkHit(t, c, "a", 3)
	tkHit(t, c, "c", 4)
}

func TestCapacityOne(t *testing.T) {
	clock := tkNewClock()
	c := New[string, string](1, time.Minute, clock.Now)
	c.Set("a", "x")
	tkHit(t, c, "a", "x")

	c.Set("b", "y")
	tkLen(t, c, 1)
	tkMiss(t, c, "a")
	tkHit(t, c, "b", "y")

	c.Set("b", "z")
	tkLen(t, c, 1)
	tkHit(t, c, "b", "z")
}

func TestExpiryBoundary(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](4, 10*time.Second, clock.Now)
	c.Set("a", 1)
	clock.Advance(10*time.Second - time.Nanosecond)
	tkHit(t, c, "a", 1)
	tkLen(t, c, 1)

	clock.Advance(time.Nanosecond) // exactly ttl after Set
	tkMiss(t, c, "a")
	tkLen(t, c, 0)

	// Len has to notice the expiry on its own, without a Get before it.
	c.Set("b", 2)
	clock.Advance(10 * time.Second)
	tkLen(t, c, 0)
	tkMiss(t, c, "b")
}

func TestTTLRestartRules(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](4, 10*time.Second, clock.Now)

	// Get does not extend the time to live.
	c.Set("a", 1) // t = 0s
	clock.Advance(6 * time.Second)
	tkHit(t, c, "a", 1)
	clock.Advance(5 * time.Second) // t = 11s
	tkMiss(t, c, "a")

	// Set on an existing key restarts it.
	c.Set("b", 1) // t = 11s
	clock.Advance(6 * time.Second)
	c.Set("b", 2) // t = 17s
	clock.Advance(6 * time.Second)
	tkHit(t, c, "b", 2)            // t = 23s, the first Set alone would have expired at 21s
	clock.Advance(5 * time.Second) // t = 28s
	tkMiss(t, c, "b")

	// Set on an expired key stores it again.
	c.Set("c", 1)
	clock.Advance(15 * time.Second)
	c.Set("c", 9)
	tkHit(t, c, "c", 9)
	tkLen(t, c, 1)
}

func TestExpiredRemovedBeforeLiveEviction(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](2, 10*time.Second, clock.Now)
	c.Set("a", 1) // t = 0s, expires at 10s
	clock.Advance(5 * time.Second)
	c.Set("b", 2) // t = 5s, expires at 15s
	clock.Advance(time.Second)
	tkHit(t, c, "a", 1) // "b" is now the least recently used
	clock.Advance(5 * time.Second)

	// t = 11s: "a" has expired and "b" is live. The expired entry has to go,
	// not the live one that happens to be least recently used.
	c.Set("c", 3)
	tkHit(t, c, "b", 2)
	tkHit(t, c, "c", 3)
	tkMiss(t, c, "a")
	tkLen(t, c, 2)

	// When everything has expired, a new entry is the only one left.
	clock.Advance(time.Minute)
	c.Set("d", 4)
	tkLen(t, c, 1)
	tkHit(t, c, "d", 4)
}

func TestDelete(t *testing.T) {
	clock := tkNewClock()
	c := New[string, int](2, 10*time.Second, clock.Now)
	c.Set("a", 1)
	c.Set("b", 2)
	if !c.Delete("a") {
		t.Error("Delete of a live key returned false")
	}
	if c.Delete("a") {
		t.Error("second Delete of the same key returned true")
	}
	if c.Delete("never-set") {
		t.Error("Delete of a missing key returned true")
	}
	tkLen(t, c, 1)
	tkMiss(t, c, "a")

	// The deleted entry freed a slot, so nothing is evicted here.
	c.Set("c", 3)
	tkHit(t, c, "b", 2)
	tkHit(t, c, "c", 3)

	clock.Advance(11 * time.Second)
	if c.Delete("b") {
		t.Error("Delete of an expired key returned true")
	}
	tkLen(t, c, 0)
}

func TestConcurrentAccess(t *testing.T) {
	const capacity = 32
	clock := tkNewClock()
	c := New[int, int](capacity, 50*time.Millisecond, clock.Now)
	var wrongValue, wrongLen atomic.Int32
	var wg sync.WaitGroup
	for g := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range 3000 {
				key := (g*7 + i) % 64
				switch i % 8 {
				case 0, 1, 2:
					c.Set(key, key*10)
				case 3, 4, 5:
					if v, ok := c.Get(key); ok && v != key*10 {
						wrongValue.Add(1)
					}
				case 6:
					c.Delete(key)
				default:
					if n := c.Len(); n < 0 || n > capacity {
						wrongLen.Add(1)
					}
					clock.Advance(time.Millisecond)
				}
			}
		}()
	}
	wg.Wait()
	if n := wrongValue.Load(); n != 0 {
		t.Errorf("%d Get calls returned a value that was never stored for that key", n)
	}
	if n := wrongLen.Load(); n != 0 {
		t.Errorf("%d Len calls returned a value outside [0, capacity]", n)
	}

	// Readers alone also change the recency order, so they need the same care.
	clock.Advance(time.Second)
	tkLen(t, c, 0)
	for key := range 16 {
		c.Set(key, key*10)
	}
	var misses atomic.Int32
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range 2000 {
				if v, ok := c.Get(i % 16); !ok || v != (i%16)*10 {
					misses.Add(1)
				}
			}
		}()
	}
	wg.Wait()
	if n := misses.Load(); n != 0 {
		t.Errorf("%d concurrent Get calls missed a live key or returned a wrong value", n)
	}
	tkLen(t, c, 16)
}
