package solution

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"
	"testing"
	"time"
)

// tkGuard bounds waits that a correct implementation ends almost at once. It
// only decides how fast a wrong implementation is reported.
const tkGuard = 3 * time.Second

var errTkBoom = errors.New("boom")

func tkInts(n int) []int {
	s := make([]int, n)
	for i := range s {
		s[i] = i
	}
	return s
}

// tkWait receives n values from ch and gives up after tkGuard.
func tkWait(ch <-chan struct{}, n int) {
	timer := time.NewTimer(tkGuard)
	defer timer.Stop()
	for range n {
		select {
		case <-ch:
		case <-timer.C:
			return
		}
	}
}

func TestResultsKeepInputOrder(t *testing.T) {
	items := tkInts(12)
	got, err := Map(context.Background(), items, 4, func(_ context.Context, n int) (string, error) {
		// Earlier items take longer, so they finish after later ones.
		time.Sleep(time.Duration(len(items)-n) * 3 * time.Millisecond)
		return fmt.Sprintf("v%d", n), nil
	})
	if err != nil {
		t.Fatalf("Map returned an error: %v", err)
	}
	if len(got) != len(items) {
		t.Fatalf("len(result) = %d, want %d", len(got), len(items))
	}
	for i, s := range got {
		if want := fmt.Sprintf("v%d", i); s != want {
			t.Fatalf("result[%d] = %q, want %q (full result: %v)", i, s, want, got)
		}
	}

	// More workers than items, and a single worker.
	for _, workers := range []int{16, 1} {
		lens, err := Map(context.Background(), []string{"a", "bb", "ccc"}, workers,
			func(_ context.Context, s string) (int, error) { return len(s), nil })
		if err != nil {
			t.Fatalf("workers=%d: Map returned an error: %v", workers, err)
		}
		if len(lens) != 3 || lens[0] != 1 || lens[1] != 2 || lens[2] != 3 {
			t.Fatalf("workers=%d: result = %v, want [1 2 3]", workers, lens)
		}
	}
}

func TestEmptyInput(t *testing.T) {
	var calls atomic.Int32
	fn := func(_ context.Context, n int) (int, error) {
		calls.Add(1)
		return n, nil
	}
	for _, items := range [][]int{nil, {}} {
		got, err := Map(context.Background(), items, 3, fn)
		if err != nil {
			t.Errorf("Map(%#v) returned an error: %v", items, err)
		}
		if len(got) != 0 {
			t.Errorf("Map(%#v) = %v, want an empty slice", items, got)
		}
	}
	if n := calls.Load(); n != 0 {
		t.Errorf("fn was called %d times for empty input", n)
	}
}

func TestInvalidWorkers(t *testing.T) {
	var calls atomic.Int32
	fn := func(_ context.Context, n int) (int, error) {
		calls.Add(1)
		return n, nil
	}
	if ErrInvalidWorkers == nil {
		t.Fatal("ErrInvalidWorkers is nil")
	}
	for _, workers := range []int{0, -1, -100} {
		got, err := Map(context.Background(), tkInts(5), workers, fn)
		if !errors.Is(err, ErrInvalidWorkers) {
			t.Errorf("workers=%d: err = %v, want ErrInvalidWorkers", workers, err)
		}
		if got != nil {
			t.Errorf("workers=%d: result = %v, want nil", workers, got)
		}
	}
	if n := calls.Load(); n != 0 {
		t.Errorf("fn was called %d times with an invalid worker count", n)
	}
}

func TestConcurrencyLimit(t *testing.T) {
	const workers, n = 3, 15
	var arrivals, inflight, maxSeen atomic.Int32
	gate := make(chan struct{})
	got, err := Map(context.Background(), tkInts(n), workers, func(_ context.Context, v int) (int, error) {
		cur := inflight.Add(1)
		defer inflight.Add(-1)
		for {
			m := maxSeen.Load()
			if cur <= m || maxSeen.CompareAndSwap(m, cur) {
				break
			}
		}
		// The first calls wait for each other, which only works when
		// `workers` of them really run at the same time.
		switch a := arrivals.Add(1); {
		case a == workers:
			close(gate)
		case a < workers:
			select {
			case <-gate:
			case <-time.After(tkGuard):
			}
		}
		time.Sleep(10 * time.Millisecond)
		return v * 2, nil
	})
	if err != nil {
		t.Fatalf("Map returned an error: %v", err)
	}
	if m := maxSeen.Load(); m != workers {
		t.Errorf("at most %d calls ran at the same time, want exactly %d", m, workers)
	}
	// Order is another check's business; here every item only has to be there.
	sum := 0
	for _, v := range got {
		sum += v
	}
	if want := n * (n - 1); len(got) != n || sum != want {
		t.Errorf("got %d results with sum %d, want %d results with sum %d", len(got), sum, n, want)
	}
}

func TestFirstErrorWins(t *testing.T) {
	var calls atomic.Int32
	var notCanceled atomic.Bool
	started := make(chan struct{}, 64)
	got, err := Map(context.Background(), tkInts(8), 4, func(ctx context.Context, _ int) (int, error) {
		if calls.Add(1) == 1 {
			// Fail only after the other workers are busy.
			tkWait(started, 3)
			return 0, errTkBoom
		}
		started <- struct{}{}
		select {
		case <-ctx.Done():
			return 0, ctx.Err()
		case <-time.After(tkGuard):
			notCanceled.Store(true)
			return 0, errors.New("context was not canceled")
		}
	})
	if notCanceled.Load() {
		t.Error("the context passed to fn was not canceled after another call failed")
	}
	if !errors.Is(err, errTkBoom) {
		t.Errorf("err = %v, want the error of the call that failed first (%v)", err, errTkBoom)
	}
	if got != nil {
		t.Errorf("result = %v, want nil when a call failed", got)
	}
}

func TestErrorSkipsRemainingItems(t *testing.T) {
	const n = 1000
	var calls atomic.Int32
	failed := make(chan struct{})
	_, err := Map(context.Background(), tkInts(n), 4, func(_ context.Context, v int) (int, error) {
		if calls.Add(1) == 1 {
			close(failed)
			return 0, errTkBoom
		}
		<-failed
		// Ignores cancellation on purpose: Map itself has to skip the rest.
		time.Sleep(5 * time.Millisecond)
		return v, nil
	})
	if !errors.Is(err, errTkBoom) {
		t.Errorf("err = %v, want %v", err, errTkBoom)
	}
	if c := calls.Load(); c > n/2 {
		t.Errorf("fn was called %d times for %d items; items not started when a call failed must be skipped", c, n)
	}
}

func TestWaitsForRunningCalls(t *testing.T) {
	var calls, running atomic.Int32
	started := make(chan struct{}, 8)
	_, err := Map(context.Background(), tkInts(4), 4, func(_ context.Context, v int) (int, error) {
		if calls.Add(1) == 1 {
			tkWait(started, 3)
			return 0, errTkBoom
		}
		running.Add(1)
		defer running.Add(-1)
		started <- struct{}{}
		// Ignores cancellation on purpose: Map still has to wait for it.
		time.Sleep(50 * time.Millisecond)
		return v, nil
	})
	stillRunning := running.Load()
	if !errors.Is(err, errTkBoom) {
		t.Errorf("err = %v, want %v", err, errTkBoom)
	}
	if stillRunning != 0 {
		t.Errorf("Map returned while %d calls to fn were still running", stillRunning)
	}
}

func TestContextAlreadyDone(t *testing.T) {
	var calls atomic.Int32
	fn := func(_ context.Context, n int) (int, error) {
		calls.Add(1)
		return n, nil
	}

	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	got, err := Map(canceled, tkInts(10), 3, fn)
	if !errors.Is(err, context.Canceled) {
		t.Errorf("canceled context: err = %v, want context.Canceled", err)
	}
	if got != nil {
		t.Errorf("canceled context: result = %v, want nil", got)
	}

	expired, cancelExpired := context.WithDeadline(context.Background(), time.Now().Add(-time.Hour))
	defer cancelExpired()
	got, err = Map(expired, tkInts(10), 3, fn)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("expired context: err = %v, want context.DeadlineExceeded", err)
	}
	if got != nil {
		t.Errorf("expired context: result = %v, want nil", got)
	}

	if n := calls.Load(); n != 0 {
		t.Errorf("fn was called %d times although the context was already done", n)
	}
}

func TestCancelWhileRunning(t *testing.T) {
	const n = 100
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var calls atomic.Int32
	var notCanceled atomic.Bool
	started := make(chan struct{}, n)
	go func() {
		tkWait(started, 2)
		cancel()
	}()
	got, err := Map(ctx, tkInts(n), 2, func(ctx context.Context, _ int) (int, error) {
		calls.Add(1)
		started <- struct{}{}
		select {
		case <-ctx.Done():
			return 0, ctx.Err()
		case <-time.After(tkGuard):
			notCanceled.Store(true)
			return 0, nil
		}
	})
	if notCanceled.Load() {
		t.Error("the context passed to fn was not done after the caller's context was canceled")
	}
	if !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v, want context.Canceled", err)
	}
	if got != nil {
		t.Errorf("result = %v, want nil", got)
	}
	if c := calls.Load(); c > n/2 {
		t.Errorf("fn was called %d times for %d items; items not started at cancellation must be skipped", c, n)
	}
}
