"""Regenerate tests/cases.json for common-grid-path.

Usage: python3 tests/gen_cases.py > tests/cases.json

The file is identical in all five language directories. Small cases are written
by hand, large ones come from fixed seeds. Expected outputs are computed by the
solver below and cross-checked against the five reference solutions.
"""

import heapq
import json
import random
import sys

CASE_TIMEOUT_S = 10


def solve(text: str) -> str:
    lines = text.split("\n")
    h, w, t = (int(x) for x in lines[0].split())
    grid = lines[1 : 1 + h]
    cells = "".join(grid)
    start, goal = cells.index("S"), cells.index("E")
    partner: dict[int, int] = {}
    seen: dict[str, int] = {}
    for i, ch in enumerate(cells):
        if ch.islower():
            if ch in seen:
                partner[i], partner[seen[ch]] = seen[ch], i
            seen[ch] = i
    best = [(10**18, 0)] * (h * w)
    best[start] = (0, 0)
    heap = [(0, 0, start)]
    while heap:
        cost, moves, cur = heapq.heappop(heap)
        if (cost, moves) != best[cur]:
            continue
        if cur == goal:
            return f"{cost} {moves}\n"
        r, c = divmod(cur, w)
        edges = []
        for nr, nc in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
            if 0 <= nr < h and 0 <= nc < w and grid[nr][nc] != "#":
                ch = grid[nr][nc]
                edges.append((nr * w + nc, int(ch) if ch.isdigit() else 1))
        if cur in partner:
            edges.append((partner[cur], t))
        for nxt, step in edges:
            cand = (cost + step, moves + 1)
            if cand < best[nxt]:
                best[nxt] = cand
                heapq.heappush(heap, (cand[0], cand[1], nxt))
    return "-1\n"


def text_of(t: int, rows: list[str]) -> str:
    assert len({len(r) for r in rows}) == 1
    return f"{len(rows)} {len(rows[0])} {t}\n" + "\n".join(rows) + "\n"


def place(
    grid: list[list[str]], rng: random.Random, ch: str, free: list[tuple[int, int]]
) -> None:
    r, c = free.pop(rng.randrange(len(free)))
    grid[r][c] = ch


def open_grid(seed: int) -> str:
    """200x200, random costs, 22% walls, 26 pad pairs: many equal-cost paths."""
    rng = random.Random(seed)
    n = 200
    grid = [
        [("#" if rng.random() < 0.22 else str(rng.randint(1, 9))) for _ in range(n)]
        for _ in range(n)
    ]
    free = [(r, c) for r in range(n) for c in range(n) if grid[r][c] != "#"]
    # start in the lower right, goal in the upper left: the route runs up and left
    grid[171][183] = "S"
    grid[14][9] = "E"
    free = [p for p in free if p not in ((171, 183), (14, 9))]
    for i in range(26):
        ch = chr(ord("a") + i)
        place(grid, rng, ch, free)
        place(grid, rng, ch, free)
    return text_of(15, ["".join(row) for row in grid])


def maze_grid(seed: int) -> str:
    """200x200 perfect maze (one walking route), random costs, 3 pad pairs."""
    rng = random.Random(seed)
    n = 200
    k = 99  # maze cells sit on odd coordinates 1..197
    grid = [["#"] * n for _ in range(n)]
    visited = [[False] * k for _ in range(k)]
    stack = [(0, 0)]
    visited[0][0] = True
    grid[1][1] = "1"
    while stack:
        r, c = stack[-1]
        options = [
            (r + dr, c + dc)
            for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1))
            if 0 <= r + dr < k and 0 <= c + dc < k and not visited[r + dr][c + dc]
        ]
        if not options:
            stack.pop()
            continue
        nr, nc = rng.choice(options)
        visited[nr][nc] = True
        grid[r + nr + 1][c + nc + 1] = "1"
        grid[2 * nr + 1][2 * nc + 1] = "1"
        stack.append((nr, nc))
    free = []
    for r in range(n):
        for c in range(n):
            if grid[r][c] != "#":
                grid[r][c] = str(rng.randint(1, 9))
                free.append((r, c))
    grid[1][1] = "S"
    grid[197][197] = "E"
    # the only walking route from S to E
    prev = {(1, 1): (1, 1)}
    todo = [(1, 1)]
    for r, c in todo:
        for nr, nc in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
            if grid[nr][nc] != "#" and (nr, nc) not in prev:
                prev[(nr, nc)] = (r, c)
                todo.append((nr, nc))
    route = [(197, 197)]
    while route[-1] != (1, 1):
        route.append(prev[route[-1]])
    route.reverse()
    # x: skips an expensive stretch (worth it), y: skips a cheap one (not worth it),
    # z: both ends off the route
    for ch, i, j in (("x", 600, 1100), ("y", 2500, 2530)):
        for r, c in (route[i], route[j]):
            grid[r][c] = ch
    on_route = set(route)
    free = [p for p in free if p not in on_route]
    place(grid, rng, "z", free)
    place(grid, rng, "z", free)
    return text_of(250, ["".join(row) for row in grid])


def cases() -> list[dict[str, str]]:
    row = "S1a99999a1E"
    items = [
        ("minimal", "1x2 grid, start next to goal", text_of(0, ["SE"])),
        (
            "unreachable",
            "goal walled off, pads only on the start side",
            text_of(1, ["S1a1#E", "11#1##", "1#a1#1", "1111#1"]),
        ),
        (
            "weights-detour",
            "cheapest route is longer and starts away from the goal (down, left, up)",
            text_of(7, ["E99111", "1#9191", "1#9S91", "1#9591", "111111"]),
        ),
        (
            "row-jump",
            "single row, cheap jump beats walking through 9s",
            text_of(3, [row]),
        ),
        (
            "column-walk",
            "single column, jump too expensive: walk across both pads",
            text_of(60, list(row)),
        ),
        (
            "tie-fewest-moves",
            "equal-cost detours in four orientations, answer needs the fewest moves",
            text_of(
                5,
                [
                    "111#####",
                    "S3131111",
                    "##111#31",
                    "#####111",
                    "#####13#",
                    "#####1E#",
                ],
            ),
        ),
        (
            "free-jump-chain",
            "T=0, two jumps in a row, a decoy pad and a long way round",
            text_of(0, ["Sa#c#b1E", "1#a1b#9#", "1##9##c#", "1111991#"]),
        ),
        (
            "tie-jump-vs-walk",
            "jump and walk tie on cost twice: once the walk has fewer moves, once the jump",
            text_of(4, ["p11#########", "##S6p1q111qE"]),
        ),
        (
            "large-open",
            "200x200 random costs with walls and 26 pad pairs",
            open_grid(20261216),
        ),
        (
            "large-maze",
            "200x200 maze with a route thousands of moves long and 3 pad pairs",
            maze_grid(4242),
        ),
    ]
    return [
        {"name": n, "desc": d, "input": i, "expected": solve(i)} for n, d, i in items
    ]


if __name__ == "__main__":
    json.dump({"timeout_s": CASE_TIMEOUT_S, "cases": cases()}, sys.stdout, indent=1)
    sys.stdout.write("\n")
