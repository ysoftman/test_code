// Broken on purpose: breadth-first search picks the route with the fewest
// moves and reports its cost, so weights and the jump cost never steer the route.
package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	in := bufio.NewReader(os.Stdin)
	var h, w, t int
	fmt.Fscan(in, &h, &w, &t)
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

	cost := make([]int, h*w)
	moves := make([]int, h*w)
	for i := range moves {
		moves[i] = -1
	}
	moves[start] = 0
	queue := []int{start}
	visit := func(from, to, step int) {
		if moves[to] < 0 {
			cost[to], moves[to] = cost[from]+step, moves[from]+1
			queue = append(queue, to)
		}
	}
	dr := [4]int{-1, 1, 0, 0}
	dc := [4]int{0, 0, -1, 1}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		r, c := cur/w, cur%w
		for d := 0; d < 4; d++ {
			nr, nc := r+dr[d], c+dc[d]
			if nr < 0 || nr >= h || nc < 0 || nc >= w || grid[nr][nc] == '#' {
				continue
			}
			step := 1
			if ch := grid[nr][nc]; ch >= '1' && ch <= '9' {
				step = int(ch - '0')
			}
			visit(cur, nr*w+nc, step)
		}
		if partner[cur] >= 0 {
			visit(cur, partner[cur], t)
		}
	}
	if moves[goal] < 0 {
		fmt.Println(-1)
		return
	}
	fmt.Println(cost[goal], moves[goal])
}
