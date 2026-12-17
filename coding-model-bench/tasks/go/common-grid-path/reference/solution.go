// Cheapest path on a weighted grid with teleport pads (reference solution).
package main

import (
	"bufio"
	"container/heap"
	"fmt"
	"os"
)

type state struct {
	cost, moves, cell int
}

type minHeap []state

func (h minHeap) Len() int { return len(h) }
func (h minHeap) Less(i, j int) bool {
	if h[i].cost != h[j].cost {
		return h[i].cost < h[j].cost
	}
	return h[i].moves < h[j].moves
}
func (h minHeap) Swap(i, j int) { h[i], h[j] = h[j], h[i] }
func (h *minHeap) Push(x any)   { *h = append(*h, x.(state)) }
func (h *minHeap) Pop() any {
	old := *h
	last := old[len(old)-1]
	*h = old[:len(old)-1]
	return last
}

func main() {
	in := bufio.NewReader(os.Stdin)
	var h, w, t int
	if _, err := fmt.Fscan(in, &h, &w, &t); err != nil {
		fmt.Fprintln(os.Stderr, "bad header:", err)
		os.Exit(1)
	}
	grid := make([]string, h)
	for r := range grid {
		fmt.Fscan(in, &grid[r])
	}

	start, goal := -1, -1
	partner := make([]int, h*w)
	var firstPad [26]int
	for i := range firstPad {
		firstPad[i] = -1
	}
	for r := 0; r < h; r++ {
		for c := 0; c < w; c++ {
			id := r*w + c
			partner[id] = -1
			switch ch := grid[r][c]; {
			case ch == 'S':
				start = id
			case ch == 'E':
				goal = id
			case ch >= 'a' && ch <= 'z':
				if other := firstPad[ch-'a']; other >= 0 {
					partner[id], partner[other] = other, id
				} else {
					firstPad[ch-'a'] = id
				}
			}
		}
	}

	const inf = int(^uint(0) >> 1)
	bestCost := make([]int, h*w)
	bestMoves := make([]int, h*w)
	for i := range bestCost {
		bestCost[i] = inf
	}
	bestCost[start], bestMoves[start] = 0, 0
	pq := &minHeap{{0, 0, start}}
	relax := func(cell, cost, moves int) {
		if cost < bestCost[cell] || (cost == bestCost[cell] && moves < bestMoves[cell]) {
			bestCost[cell], bestMoves[cell] = cost, moves
			heap.Push(pq, state{cost, moves, cell})
		}
	}
	dr := [4]int{-1, 1, 0, 0}
	dc := [4]int{0, 0, -1, 1}
	for pq.Len() > 0 {
		cur := heap.Pop(pq).(state)
		if cur.cost != bestCost[cur.cell] || cur.moves != bestMoves[cur.cell] {
			continue
		}
		if cur.cell == goal {
			fmt.Println(cur.cost, cur.moves)
			return
		}
		r, c := cur.cell/w, cur.cell%w
		for d := 0; d < 4; d++ {
			nr, nc := r+dr[d], c+dc[d]
			if nr < 0 || nr >= h || nc < 0 || nc >= w || grid[nr][nc] == '#' {
				continue
			}
			step := 1
			if ch := grid[nr][nc]; ch >= '1' && ch <= '9' {
				step = int(ch - '0')
			}
			relax(nr*w+nc, cur.cost+step, cur.moves+1)
		}
		if partner[cur.cell] >= 0 {
			relax(partner[cur.cell], cur.cost+t, cur.moves+1)
		}
	}
	fmt.Println(-1)
}
