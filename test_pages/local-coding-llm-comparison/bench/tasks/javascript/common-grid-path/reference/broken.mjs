// Broken on purpose: breadth-first search picks the route with the fewest
// moves and reports its cost, so weights and the jump cost never steer the route.
import { readFileSync } from "node:fs";

function solve(text) {
	const lines = text.split("\n");
	const [h, w, t] = lines[0].trim().split(/\s+/).map(Number);
	const grid = lines.slice(1, 1 + h).map((line) => line.trimEnd());

	let start = -1;
	let goal = -1;
	const partner = new Int32Array(h * w).fill(-1);
	const firstPad = new Map();
	for (let r = 0; r < h; r++) {
		for (let c = 0; c < w; c++) {
			const ch = grid[r][c];
			const id = r * w + c;
			if (ch === "S") start = id;
			else if (ch === "E") goal = id;
			else if (ch >= "a" && ch <= "z") {
				const other = firstPad.get(ch);
				if (other === undefined) {
					firstPad.set(ch, id);
				} else {
					partner[id] = other;
					partner[other] = id;
				}
			}
		}
	}

	const cost = new Float64Array(h * w);
	const moves = new Int32Array(h * w).fill(-1);
	const queue = [start];
	moves[start] = 0;
	const visit = (from, to, step) => {
		if (moves[to] < 0) {
			cost[to] = cost[from] + step;
			moves[to] = moves[from] + 1;
			queue.push(to);
		}
	};
	const deltas = [
		[-1, 0],
		[1, 0],
		[0, -1],
		[0, 1],
	];
	for (let head = 0; head < queue.length; head++) {
		const cur = queue[head];
		const r = Math.floor(cur / w);
		const c = cur % w;
		for (const [dr, dc] of deltas) {
			const nr = r + dr;
			const nc = c + dc;
			if (nr < 0 || nr >= h || nc < 0 || nc >= w) continue;
			const ch = grid[nr][nc];
			if (ch === "#") continue;
			visit(cur, nr * w + nc, ch >= "1" && ch <= "9" ? Number(ch) : 1);
		}
		if (partner[cur] >= 0) visit(cur, partner[cur], t);
	}
	return moves[goal] < 0 ? "-1" : `${cost[goal]} ${moves[goal]}`;
}

console.log(solve(readFileSync(0, "utf8")));
