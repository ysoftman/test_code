// Cheapest path on a weighted grid with teleport pads (reference solution).
import { readFileSync } from "node:fs";

/** Binary min-heap of [cost, moves, cell], ordered by cost then moves. */
class MinHeap {
	#items = [];

	get size() {
		return this.#items.length;
	}

	static #less(a, b) {
		return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1];
	}

	push(item) {
		const items = this.#items;
		let i = items.length;
		items.push(item);
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (!MinHeap.#less(item, items[parent])) break;
			items[i] = items[parent];
			i = parent;
		}
		items[i] = item;
	}

	pop() {
		const items = this.#items;
		const top = items[0];
		const last = items.pop();
		const n = items.length;
		if (n > 0) {
			let i = 0;
			for (;;) {
				let child = 2 * i + 1;
				if (child >= n) break;
				if (child + 1 < n && MinHeap.#less(items[child + 1], items[child])) {
					child += 1;
				}
				if (!MinHeap.#less(items[child], last)) break;
				items[i] = items[child];
				i = child;
			}
			items[i] = last;
		}
		return top;
	}
}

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

	const bestCost = new Float64Array(h * w).fill(Infinity);
	const bestMoves = new Int32Array(h * w);
	const heap = new MinHeap();
	const relax = (cell, cost, moves) => {
		if (
			cost < bestCost[cell] ||
			(cost === bestCost[cell] && moves < bestMoves[cell])
		) {
			bestCost[cell] = cost;
			bestMoves[cell] = moves;
			heap.push([cost, moves, cell]);
		}
	};
	bestCost[start] = 0;
	heap.push([0, 0, start]);
	const deltas = [
		[-1, 0],
		[1, 0],
		[0, -1],
		[0, 1],
	];
	while (heap.size > 0) {
		const [cost, moves, cur] = heap.pop();
		if (cost !== bestCost[cur] || moves !== bestMoves[cur]) continue;
		if (cur === goal) return `${cost} ${moves}`;
		const r = Math.floor(cur / w);
		const c = cur % w;
		for (const [dr, dc] of deltas) {
			const nr = r + dr;
			const nc = c + dc;
			if (nr < 0 || nr >= h || nc < 0 || nc >= w) continue;
			const ch = grid[nr][nc];
			if (ch === "#") continue;
			const step = ch >= "1" && ch <= "9" ? Number(ch) : 1;
			relax(nr * w + nc, cost + step, moves + 1);
		}
		if (partner[cur] >= 0) relax(partner[cur], cost + t, moves + 1);
	}
	return "-1";
}

console.log(solve(readFileSync(0, "utf8")));
