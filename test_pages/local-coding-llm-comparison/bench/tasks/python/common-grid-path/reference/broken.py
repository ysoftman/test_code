"""Broken on purpose: breadth-first search picks the route with the fewest
moves and reports its cost, so weights and the jump cost never steer the route."""

import sys
from collections import deque


def solve(text: str) -> str:
    lines = text.split("\n")
    h, w, t = (int(x) for x in lines[0].split())
    grid = lines[1 : 1 + h]
    cells = "".join(grid)
    start, goal = cells.index("S"), cells.index("E")
    partner: dict[int, int] = {}
    first: dict[str, int] = {}
    for i, ch in enumerate(cells):
        if ch.islower():
            if ch in first:
                partner[i], partner[first[ch]] = first[ch], i
            first[ch] = i

    seen = {start: (0, 0)}
    queue = deque([start])
    while queue:
        cur = queue.popleft()
        cost, moves = seen[cur]
        r, c = divmod(cur, w)
        for nr, nc in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
            if not (0 <= nr < h and 0 <= nc < w) or grid[nr][nc] == "#":
                continue
            nxt = nr * w + nc
            if nxt not in seen:
                ch = grid[nr][nc]
                seen[nxt] = (cost + (int(ch) if ch.isdigit() else 1), moves + 1)
                queue.append(nxt)
        nxt = partner.get(cur, -1)
        if nxt >= 0 and nxt not in seen:
            seen[nxt] = (cost + t, moves + 1)
            queue.append(nxt)
    if goal not in seen:
        return "-1"
    return f"{seen[goal][0]} {seen[goal][1]}"


if __name__ == "__main__":
    print(solve(sys.stdin.read()))
