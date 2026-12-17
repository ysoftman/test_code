// Package solution provides a bounded parallel map that keeps input order.
package solution

import (
	"context"
	"errors"
	"sync"
)

// ErrInvalidWorkers is returned by Map when workers is less than 1.
var ErrInvalidWorkers = errors.New("workers must be at least 1")

// Map calls fn for every item with at most workers calls running at once and
// returns the results in input order. The first failure cancels the context
// passed to fn, skips the items that have not started, and is returned once
// every running call has finished.
func Map[T, R any](
	ctx context.Context,
	items []T,
	workers int,
	fn func(ctx context.Context, item T) (R, error),
) ([]R, error) {
	if workers < 1 {
		return nil, ErrInvalidWorkers
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		once     sync.Once
		firstErr error
	)
	fail := func(err error) {
		once.Do(func() {
			firstErr = err
			cancel()
		})
	}

	results := make([]R, len(items))
	jobs := make(chan int)
	var wg sync.WaitGroup
	for range min(workers, len(items)) {
		wg.Go(func() {
			for i := range jobs {
				if err := ctx.Err(); err != nil {
					fail(err)
					continue
				}
				res, err := fn(ctx, items[i])
				if err != nil {
					fail(err)
					continue
				}
				results[i] = res
			}
		})
	}
feed:
	for i := range items {
		select {
		case jobs <- i:
		case <-ctx.Done():
			fail(ctx.Err())
			break feed
		}
	}
	close(jobs)
	wg.Wait()

	if firstErr != nil {
		return nil, firstErr
	}
	return results, nil
}
