/*
 * Go GC 편의 모델. 작은 object graph 위에서 tri-color mark 와 sweep 을 끝까지 돌려 사건 목록으로 만든다.
 * 화면은 이 결과만 조회해 그린다. DOM · 난수 · 시계를 쓰지 않으므로 bun 으로 따로 돌려 검증할 수 있다.
 *
 * 무엇을 따랐나 (Go 소스는 go1.27.3 기준)
 * - 세 가지 색: 흰색(아직 못 봄) · 회색(봤지만 안의 pointer 는 아직 안 봄) · 검정(안의 pointer 까지 봄).
 *   cycle 이 시작할 때 모두 흰색이고, root 가 가리키는 object 를 회색으로 칠한 뒤, 회색을 하나씩 scan 해
 *   가리키는 흰색을 회색으로 칠하고 자신은 검정이 된다. 회색이 없으면 mark 가 끝나고 남은 흰색을 해제한다
 *   (proposal 17503 "Background", runtime/mgc.go:46-59 의 2c · 2d · 2e).
 * - write barrier: compiler 는 pointer 쓰기 `*ptr = val` 앞에 "새 값 val 과 옛 값 *ptr 을 buffer 에 적는" code 를
 *   넣고(cmd/compile/internal/ssa/writebarrier.go:151-160), GC 는 그 pointer 들을 칠한다
 *   (runtime/mgc.go:41-43 "The write barrier shades both the overwritten pointer and the new pointer value
 *   for any pointer writes"). 옛 값을 칠하는 쪽이 Yuasa 식 삭제 barrier, 새 값을 칠하는 쪽이 Dijkstra 식 삽입
 *   barrier 다 (runtime/mbarrier.go:24-27). barrier 는 쓰기보다 먼저 일한다 (mbarrier.go:116-118 "pre-publication").
 *   nil 은 칠할 것이 없다 (새 값이 nil 인 쓰기에서 compiler 는 옛 값 하나만 적는다. 예시 프로그램의
 *   `cache.left = nil` 은 arm64 에서 gcWriteBarrier1 호출로 번역된다).
 * - sweep: mark 되지 않은 object 의 memory 를 다음 할당에 쓸 수 있게 한다 (go.dev/doc/gc-guide "Tracing Garbage
 *   Collection"). sweep 이 끝나면 mark 표시는 지워져 다음 cycle 은 다시 모두 흰색에서 시작한다
 *   (proposal 17503 "At the beginning of a GC cycle, all objects are white").
 * - heap 목표: runtime/mgcpacer.go:1295
 *     gcPercentHeapGoal = heapMarked + (heapMarked + lastStackScan + globalsScan) * gcPercent / 100
 *   go.dev/doc/gc-guide 의 "Target heap memory = Live heap + (Live heap + GC roots) * GOGC / 100" 과 같다.
 *
 * 무엇을 줄였나 (교육용 단순화. 화면 각주에 밝힌다)
 * - object 를 하나씩, work queue 에 들어온 순서대로(FIFO) scan 한다. 실제 runtime 은 여러 worker 가 나눠 scan 하고
 *   순서도 다르다 (object 단위 work queue 는 LIFO 이고, Go 1.26 부터 기본인 Green Tea 는 작은 object 를 span 단위로
 *   모아 scan 한다. runtime/mgcmark_greenteagc.go:5-28).
 * - root 는 goroutine stack 하나와 global 변수 하나뿐이다. stack 과 global 의 scan 을 mark 의 맨 앞에 차례로 둔다.
 * - write barrier 가 적은 pointer 를 바로 칠한다. 실제로는 P 마다 있는 buffer 에 모았다가 칠한다
 *   (runtime/mwbbuf.go:5-21).
 * - 설계(mbarrier.go:31-35 의 pseudocode)는 goroutine 의 stack 이 scan 된 뒤에는 새 값을 칠하지 않아도 된다고
 *   하지만, 지금 구현은 늘 둘 다 칠한다 (mgc.go:41-43, mwbbuf.go:221-227 의 TODO). 이 모델도 늘 둘 다 칠한다.
 * - mark 도중에 새로 할당되는 object(바로 검정이 된다. mgc.go:43-44)는 다루지 않는다.
 */

export const FIELDS = ["left", "right"];

// root: 어디에 있는 어떤 변수가 어느 object 를 가리키는가
export const ROOTS = [
	{ id: "stack", place: "goroutine stack", name: "a", to: "A" },
	{ id: "global", place: "global 변수", name: "cache", to: "B" },
];

export const OBJECT_IDS = ["A", "B", "C", "D", "E", "F", "G", "H"];

// heap 의 pointer: [가진 object, field, 가리키는 object]. G 와 H 는 서로 가리키지만 root 에서 닿지 않는다
export const POINTERS = [
	["A", "left", "C"],
	["B", "left", "D"],
	["B", "right", "E"],
	["C", "left", "F"],
	["E", "left", "F"],
	["G", "left", "H"],
	["H", "left", "G"],
];

// mark 도중에 program 이 하는 pointer 쓰기 (예시 프로그램 main.go 의 두 줄).
// slot 은 쓰는 자리, from 은 새 값을 읽어 오는 자리다. from 이 없으면 nil 을 쓴다
export const WRITES = [
	{
		code: "a.right = cache.left",
		slot: { obj: "A", field: "right" },
		from: { obj: "B", field: "left" },
	},
	{
		code: "cache.left = nil",
		slot: { obj: "B", field: "left" },
		from: null,
	},
];
// program 의 쓰기는 이만큼의 object 를 scan 한 뒤에 일어난다 (A 는 검정, B 는 회색, D 는 흰색인 때)
export const WRITES_AFTER_SCANS = 1;

const newHeap = () => {
	const heap = {};
	for (const id of OBJECT_IDS) heap[id] = { left: null, right: null };
	for (const [from, field, to] of POINTERS) heap[from][field] = to;
	return heap;
};
const copyHeap = (heap) => {
	const out = {};
	for (const [id, fields] of Object.entries(heap)) out[id] = { ...fields };
	return out;
};

// root 에서 pointer 를 따라가 닿는 object 들 (색과 상관없는 정의 그대로의 "살아 있는 object")
export function reachable(heap) {
	const seen = new Set();
	const todo = ROOTS.map((r) => r.to);
	while (todo.length) {
		const id = todo.shift();
		if (id == null || seen.has(id) || !heap[id]) continue;
		seen.add(id);
		for (const f of FIELDS) todo.push(heap[id][f]);
	}
	return OBJECT_IDS.filter((id) => seen.has(id));
}

// root 에서 pointer 를 따라가는 순서 (너비 우선). 단계마다 그때 따라가는 pointer 들을 돌려준다.
// fresh 는 그 pointer 로 object 에 처음 닿았는지다. 01 에서 "닿는 object" 를 보일 때 쓴다 (GC 의 색과는 상관없다)
export function traceLevels(heap = newHeap()) {
	const seen = new Set();
	const levels = [];
	let frontier = [];
	const first = [];
	for (const root of ROOTS) {
		const fresh = !seen.has(root.to);
		first.push({ root: root.id, to: root.to, fresh });
		if (fresh) {
			seen.add(root.to);
			frontier.push(root.to);
		}
	}
	levels.push(first);
	while (frontier.length) {
		const next = [];
		const edges = [];
		for (const id of frontier) {
			for (const field of FIELDS) {
				const to = heap[id][field];
				if (to == null) continue;
				const fresh = !seen.has(to);
				edges.push({ obj: id, field, to, fresh });
				if (fresh) {
					seen.add(to);
					next.push(to);
				}
			}
		}
		if (edges.length) levels.push(edges);
		frontier = next;
	}
	return levels;
}

/*
 * mark 를 끝까지 돌린다.
 *   writes:  program 의 쓰기(WRITES)를 mark 도중에 넣을지
 *   barrier: 그 쓰기에 write barrier 가 일하는지
 *   sweep:   mark 뒤에 sweep 까지 할지
 * 돌려주는 값: { events, garbage, lost, maxQueue }
 *   events: 일어난 순서의 사건. 사건마다 그 직후의 상태(after)가 붙는다
 *     after = { color: { id: "white" | "grey" | "black" }, queue: [id], heap: { id: { left, right } },
 *               scanning: id | null, alive: [id] }
 *   garbage: mark 가 끝났을 때 흰색인 object. lost: 그중 root 에서 닿는(살아 있는) object
 */
export function simulate({
	writes = false,
	barrier = false,
	sweep = false,
} = {}) {
	const heap = newHeap();
	const color = Object.fromEntries(OBJECT_IDS.map((id) => [id, "white"]));
	let alive = [...OBJECT_IDS];
	const queue = [];
	let scanning = null;
	let maxQueue = 0;
	const events = [];
	const emit = (e) => {
		maxQueue = Math.max(maxQueue, queue.length);
		events.push({
			...e,
			after: {
				color: { ...color },
				queue: [...queue],
				heap: copyHeap(heap),
				scanning,
				alive: [...alive],
			},
		});
	};
	// 흰색이면 회색으로 칠하고 work queue 에 넣는다. 칠했는지를 돌려준다
	const shade = (id) => {
		if (id == null || color[id] !== "white") return false;
		color[id] = "grey";
		queue.push(id);
		return true;
	};

	emit({ type: "start" });
	for (const root of ROOTS) {
		const was = color[root.to];
		emit({
			type: "root",
			root: root.id,
			obj: root.to,
			was,
			shaded: shade(root.to),
		});
	}

	const doWrites = () => {
		WRITES.forEach((w, index) => {
			const old = heap[w.slot.obj][w.slot.field];
			const val = w.from ? heap[w.from.obj][w.from.field] : null;
			if (barrier) {
				// compiler 가 적는 순서 그대로: 새 값, 옛 값. nil 은 적어도 칠할 것이 없다
				const marks = [
					{ role: "new", obj: val },
					{ role: "old", obj: old },
				]
					.filter((m) => m.obj != null)
					.map((m) => ({ ...m, was: color[m.obj], shaded: shade(m.obj) }));
				emit({ type: "barrier", index, code: w.code, old, val, marks });
			}
			heap[w.slot.obj][w.slot.field] = val;
			emit({
				type: "store",
				index,
				code: w.code,
				slot: { ...w.slot },
				old,
				val,
				// 쓰는 object 와 새 값의 색 (검정 → 흰색 pointer 가 생기는지 보려고 적어 둔다)
				ownerColor: color[w.slot.obj],
				valColor: val == null ? null : color[val],
			});
		});
	};

	let scans = 0;
	if (writes && WRITES_AFTER_SCANS === 0) doWrites();
	while (queue.length) {
		const id = queue.shift();
		scanning = id;
		emit({ type: "scanStart", obj: id });
		for (const field of FIELDS) {
			const to = heap[id][field];
			if (to == null) continue;
			const was = color[to];
			emit({ type: "visit", obj: id, field, to, was, shaded: shade(to) });
		}
		color[id] = "black";
		scanning = null;
		emit({ type: "scanEnd", obj: id });
		scans++;
		if (writes && scans === WRITES_AFTER_SCANS) doWrites();
	}

	const garbage = OBJECT_IDS.filter((id) => color[id] === "white");
	const live = reachable(heap);
	const lost = garbage.filter((id) => live.includes(id));
	emit({ type: "markDone", garbage: [...garbage], lost: [...lost], scans });

	if (sweep) {
		for (const id of garbage) {
			alive = alive.filter((x) => x !== id);
			delete heap[id];
			delete color[id];
			emit({ type: "sweep", obj: id });
		}
		// sweep 이 끝나면 mark 표시가 지워진다. 다음 cycle 은 다시 모두 흰색에서 시작한다
		for (const id of alive) color[id] = "white";
		emit({ type: "sweepDone", freed: [...garbage], kept: [...alive] });
	}
	return { events, garbage, lost, maxQueue };
}

// 색별 object 수
export function countColors(after) {
	const n = { white: 0, grey: 0, black: 0 };
	for (const id of after.alive) n[after.color[id]]++;
	return n;
}

// heap 목표 (MiB). runtime/mgcpacer.go:1295 의 식 그대로다
export function heapGoal({ live, stack, globals, gogc }) {
	return live + ((live + stack + globals) * gogc) / 100;
}
