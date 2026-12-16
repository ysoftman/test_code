// Package solution provides a bounded parallel map.
//
// This version is wrong on purpose: results come back in completion order, and
// neither a failed call nor a canceled context stops the remaining items.
package solution

import (
	"context"
	"errors"
	"sync"
)

// ErrInvalidWorkers is returned by Map when workers is less than 1.
var ErrInvalidWorkers = errors.New("workers must be at least 1")

// Map calls fn for every item with at most workers calls running at once.
func Map[T, R any](
	ctx context.Context,
	items []T,
	workers int,
	fn func(ctx context.Context, item T) (R, error),
) ([]R, error) {
	if workers < 1 {
		return nil, ErrInvalidWorkers
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		mu       sync.Mutex
		results  []R
		firstErr error
		wg       sync.WaitGroup
	)
	sem := make(chan struct{}, workers)
	for _, item := range items {
		sem <- struct{}{}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			res, err := fn(ctx, item)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				if firstErr == nil {
					firstErr = err
					cancel()
				}
				return
			}
			results = append(results, res)
		}()
	}
	wg.Wait()

	if firstErr != nil {
		return nil, firstErr
	}
	return results, nil
}
