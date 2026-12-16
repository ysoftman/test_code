"""Cheapest path on a weighted grid with teleport pads (reference solution)."""

import heapq
import sys


def solve(text: str) -> str:
    lines = text.split("\n")
    h, w, t = (int(x) for x in lines[0].split())
    grid = [lines[1 + r].rstrip("\r") for r in range(h)]

    start = goal = -1
    pads: dict[str, list[int]] = {}
    for r in range(h):
        for c in range(w):
            ch = grid[r][c]
            if ch == "S":
                start = r * w + c
            elif ch == "E":
                goal = r * w + c
            elif "a" <= ch <= "z":
                pads.setdefault(ch, []).append(r * w + c)

    partner: dict[int, int] = {}
    for a, b in pads.values():
        partner[a] = b
        partner[b] = a

    inf = (float("inf"), 0)
    best: list[tuple[float, int]] = [inf] * (h * w)
    best[start] = (0, 0)
    heap: list[tuple[float, int, int]] = [(0, 0, start)]
    while heap:
        cost, moves, cur = heapq.heappop(heap)
        if (cost, moves) != best[cur]:
            continue
        if cur == goal:
            return f"{cost} {moves}"
        r, c = divmod(cur, w)
        for nr, nc in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
            if not (0 <= nr < h and 0 <= nc < w):
                continue
            ch = grid[nr][nc]
            if ch == "#":
                continue
            step = int(ch) if ch.isdigit() else 1
            cand = (cost + step, moves + 1)
            nxt = nr * w + nc
            if cand < best[nxt]:
                best[nxt] = cand
                heapq.heappush(heap, (cand[0], cand[1], nxt))
        if cur in partner:
            nxt = partner[cur]
            cand = (cost + t, moves + 1)
            if cand < best[nxt]:
                best[nxt] = cand
                heapq.heappush(heap, (cand[0], cand[1], nxt))
    return "-1"


if __name__ == "__main__":
    print(solve(sys.stdin.read()))
