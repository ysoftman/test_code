# Cheapest path on a weighted grid

Write a complete JavaScript program for Node.js 26 (a single ES module file `solution.mjs`, so use `import`, not `require`) that solves the puzzle below. Use only the modules built into Node.js. It is run with `node solution.mjs`.

The program reads one puzzle from standard input and prints the answer to standard output.

## Input

The first line has three integers `H W T` separated by single spaces (1 ≤ H, W ≤ 200, 0 ≤ T ≤ 1000). Each of the next `H` lines has exactly `W` characters and is one row of the grid:

- `#` is a wall. It can never be entered.
- `S` is the start and `E` is the goal. Each appears exactly once.
- A digit `1` to `9` is an open cell that costs that many units to enter.
- A lowercase letter `a` to `z` is a teleport pad. Every letter that occurs in the grid occurs exactly twice.

Entering `S`, `E` or a pad on foot costs 1.

## Moves

You begin on `S` with cost 0. There are two kinds of move:

- Step: go to the cell directly above, below, left or right of the current cell. The target must be inside the grid and must not be a wall. A step costs the entry cost of the target cell.
- Jump: while standing on a pad, go to the other pad with the same letter. A jump costs exactly `T` whatever the distance, and the entry cost of the destination pad is not added. Jumping is optional: a pad can also be walked across like any open cell. Pads work in both directions.

The cost of a path is the sum of the costs of its moves.

## Output

Print one line with two integers separated by a single space: the minimum cost of a path from `S` to `E`, then the smallest number of moves (steps and jumps both count) among all paths that have that minimum cost. If `E` cannot be reached, print `-1` alone.

Each run must finish within 10 seconds, including on a 200 × 200 grid.

## Example

```text
3 5 5
Sa#1E
1##a1
11111
```

The answer is `8 4`: step onto `a`, jump, step twice costs 1 + 5 + 1 + 1 = 8 in 4 moves. Walking along the bottom row also costs 8 but takes 8 moves.
