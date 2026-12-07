/*
 * B+tree 편의 모델. 화면에 나오는 트리 모양 · 찾기 경로 · split · 범위 검색 결과와 01 의 계산은 모두 여기서 나온다.
 * DOM 을 쓰지 않으므로 bun · node 에서 그대로 돌려 독립 구현과 대조할 수 있다.
 *
 * 이 예시의 규칙 (화면에서도 밝힌다):
 *   - node 하나에 key 는 최대 MAX_KEYS(3)개다. leaf 와 internal node 가 같다.
 *   - 길잡이 key K 의 왼쪽 자식에는 K 보다 작은 key, 오른쪽 자식에는 K 이상인 key 가 있다.
 *   - leaf 가 넘치면(key 4개) 앞의 2개는 남기고 뒤의 2개를 새 leaf 로 옮긴 뒤, 새 leaf 의 첫 key 를 부모에 복사한다.
 *   - internal node 가 넘치면(key 4개) 앞의 2개는 남기고, 셋째 key 는 부모로 옮기고(어느 쪽에도 남지 않는다),
 *     넷째 key 는 새 node 로 옮긴다.
 *   - 나눌 부모가 없으면(root 가 나뉘면) 새 root 를 만든다. 높이가 1 늘어난다.
 * 출처: Silberschatz · Korth · Sudarshan, Database System Concepts 7판 14장 슬라이드 14.30(leaf: 앞의 ⌈n/2⌉ 개를 남기고
 * 새 node 의 가장 작은 key 를 부모에 넣는다) · 14.33 의 그림(internal: Adams Brandt | Califieri ↑ | Crick), Comer 1979
 * "The Ubiquitous B-Tree" 126 · 130쪽. 나누는 자리는 교재마다 조금씩 달라서 이 편은 위 한 가지로 정했다.
 */

// node 하나에 담는 key 의 최대 개수
export const MAX_KEYS = 3;
// split 때 원래 node 에 남기는 key 수. key 4개 중 앞의 2개다 (⌈(MAX_KEYS + 1) / 2⌉)
export const KEEP = Math.ceil((MAX_KEYS + 1) / 2);

// 02 에서 보여 줄 트리를 만드는 삽입 순서. 화면에 나오는 삽입과 같은 insert 로 넣는다
export const BUILD_KEYS = [10, 20, 30, 40, 50, 60, 25];
// 03 에서 찾는 key
export const FIND_KEY = 40;
// 04 · 05 에서 넣는 key: 자리가 있는 leaf, leaf split, leaf split 에 이은 root split
export const INSERT_KEYS = [45, 35, 15];
// 06 의 범위 검색: lo 이상 hi 이하
export const SCAN = { lo: 25, hi: 40 };

/*
 * 01 의 계산. 가정은 화면에 그대로 적는다: key 8 byte + pointer 8 byte, page header 는 무시,
 * node 는 가득 찼다. pageBytes 는 InnoDB 의 innodb_page_size 기본값(16384)이다.
 *   fanout       page 하나에 드는 (key, pointer) 쌍의 수
 *   levels       key `keys` 개를 담는 데 필요한 B+tree 의 단 수 (가득 찬 h 단 tree 의 leaf 에는 fanout^h 쌍이 든다)
 *   binLevels    같은 수의 key 를 담는 이진 트리의 최소 단 수 (h 단이면 최대 2^h − 1 개)
 *   halfFanout   page 가 절반만 찼을 때의 갈래 수. halfCapacity 는 그때 levels 단에 드는 key 수다
 * 실제 page 는 가득 차지 않는다 (InnoDB 는 1/2 ~ 15/16 만 찬다: MySQL 8.4 문서 17.6.2.2). 그래서 key 수는
 * 절반만 차도 같은 단 수에 드는 값으로 골랐다: 1억 개는 512³ ≈ 1.34억 안에 든다. 결론(levels)이 채움률에 흔들리지 않는다.
 */
export function pageCalc() {
	const pageBytes = 16384;
	const keyBytes = 8;
	const ptrBytes = 8;
	const entry = keyBytes + ptrBytes;
	const fanout = Math.floor(pageBytes / entry);
	const keys = 1e8;
	let levels = 1;
	while (fanout ** levels < keys) levels++;
	let binLevels = 1;
	while (2 ** binLevels - 1 < keys) binLevels++;
	const halfFanout = fanout / 2;
	const halfCapacity = halfFanout ** levels;
	if (halfCapacity < keys) {
		throw new Error("page 가 절반만 차면 단 수가 달라진다");
	}
	return {
		pageBytes,
		keyBytes,
		ptrBytes,
		entry,
		fanout,
		keys,
		levels,
		capacity: fanout ** levels,
		binLevels,
		halfFanout,
		halfCapacity,
	};
}

// node 와 key 에는 화면에서 따라갈 id 를 붙인다. node.from 은 split 으로 갈라져 나온 원래 node,
// key.from 은 복사해 올린 key 의 원본(leaf 에 남은 key)이다
function createTree() {
	let nodeSeq = 0;
	let keySeq = 0;
	const nodes = new Map();
	const mkNode = (leaf, from = null) => {
		const n = {
			id: `n${nodeSeq++}`,
			leaf,
			keys: [],
			kids: [],
			next: null,
			from,
		};
		nodes.set(n.id, n);
		return n;
	};
	const mkKey = (v, from = null) => ({ id: `k${keySeq++}`, v, from });
	let root = mkNode(true);
	// 위(root)에서 아래(leaf)로, 단마다 node id 를 왼쪽부터
	const levels = [[root.id]];
	// split 뒤 아직 부모에 들어가지 않은 key (internal split 에서 위로 옮기는 key)
	let float = null;

	const snap = () => ({
		root: root.id,
		levels: levels.map((l) => l.slice()),
		nodes: Object.fromEntries(
			[...nodes].map(([id, n]) => [
				id,
				{
					id,
					leaf: n.leaf,
					from: n.from,
					keys: n.keys.map((k) => ({ ...k })),
					kids: n.kids.slice(),
					next: n.next,
				},
			]),
		),
		float: float ? { ...float } : null,
	});

	// key 가 내려갈 자식의 번호: key 이하인 길잡이 key 의 수 (Python 의 bisect_right 와 같다)
	const slotOf = (node, key) => {
		let i = 0;
		while (i < node.keys.length && key >= node.keys[i].v) i++;
		return i;
	};

	// root 에서 leaf 까지. path 는 지나간 internal node 와 고른 자식, 그 자식의 범위 [lo, hi)
	function descend(key) {
		const path = [];
		let node = root;
		while (!node.leaf) {
			const slot = slotOf(node, key);
			path.push({
				id: node.id,
				slot,
				lo: slot > 0 ? node.keys[slot - 1].v : null,
				hi: slot < node.keys.length ? node.keys[slot].v : null,
			});
			node = nodes.get(node.kids[slot]);
		}
		return { path, leaf: node };
	}

	function find(key) {
		const { path, leaf } = descend(key);
		const index = leaf.keys.findIndex((k) => k.v === key);
		return {
			kind: "find",
			key,
			path,
			leaf: leaf.id,
			index,
			found: index >= 0,
			keyId: index >= 0 ? leaf.keys[index].id : null,
			pagesRead: path.length + 1,
		};
	}

	function insert(key) {
		const before = snap();
		const { path, leaf } = descend(key);
		const stack = path.map((p) => nodes.get(p.id));
		const written = new Set();
		const phases = [];
		const leafKeysBefore = leaf.keys.map((k) => k.v);

		const placed = mkKey(key);
		let index = 0;
		while (index < leaf.keys.length && leaf.keys[index].v < key) index++;
		leaf.keys.splice(index, 0, placed);
		written.add(leaf.id);
		phases.push({
			type: "place",
			node: leaf.id,
			key: placed.id,
			index,
			overflow: leaf.keys.length > MAX_KEYS,
			snap: snap(),
		});

		let node = leaf;
		while (node.keys.length > MAX_KEYS) {
			const right = mkNode(node.leaf, node.id);
			right.keys = node.keys.splice(KEEP);
			let up;
			if (node.leaf) {
				// 새 leaf 의 첫 key 를 복사해 올린다. 원본은 leaf 에 남는다
				up = mkKey(right.keys[0].v, right.keys[0].id);
				right.next = node.next;
				node.next = right.id;
			} else {
				// 셋째 key 는 올리고 어느 쪽에도 남기지 않는다
				up = right.keys.shift();
				right.kids = node.kids.splice(KEEP + 1);
				float = up;
			}
			const level = levels.find((l) => l.includes(node.id));
			level.splice(level.indexOf(node.id) + 1, 0, right.id);
			written.add(node.id);
			written.add(right.id);
			phases.push({
				type: "split",
				node: node.id,
				right: right.id,
				leaf: node.leaf,
				up: { ...up },
				left: node.keys.map((k) => k.v),
				rightKeys: right.keys.map((k) => k.v),
				snap: snap(),
			});

			let parent = stack.pop();
			let newRoot = false;
			if (!parent) {
				// root 가 나뉘었다: 새 root 를 만든다 (높이 + 1)
				parent = mkNode(false);
				parent.kids = [node.id];
				root = parent;
				levels.unshift([parent.id]);
				newRoot = true;
			}
			const at = parent.kids.indexOf(node.id);
			parent.keys.splice(at, 0, up);
			parent.kids.splice(at + 1, 0, right.id);
			written.add(parent.id);
			float = null;
			phases.push({
				type: "raise",
				parent: parent.id,
				key: up.id,
				value: up.v,
				index: at,
				newRoot,
				overflow: parent.keys.length > MAX_KEYS,
				snap: snap(),
			});
			node = parent;
		}

		return {
			kind: "insert",
			key,
			path,
			leaf: leaf.id,
			leafKeysBefore,
			phases,
			before,
			after: snap(),
			pagesRead: path.length + 1,
			pagesWritten: written.size,
		};
	}

	// lo 이상 hi 이하. lo 가 있을 leaf 를 찾은 뒤 next 를 따라가고, hi 보다 큰 key 를 만나면 멈춘다
	function scan(lo, hi) {
		const { path, leaf } = descend(lo);
		const visits = [];
		const result = [];
		let stopped = false;
		for (let cur = leaf; cur && !stopped; cur = nodes.get(cur.next)) {
			const keys = [];
			for (const k of cur.keys) {
				if (k.v > hi) {
					keys.push({ id: k.id, v: k.v, act: "stop" });
					stopped = true;
					break;
				}
				if (k.v >= lo) {
					keys.push({ id: k.id, v: k.v, act: "take" });
					result.push(k.v);
				} else {
					keys.push({ id: k.id, v: k.v, act: "skip" });
				}
			}
			visits.push({ leaf: cur.id, keys });
		}
		return {
			kind: "scan",
			lo,
			hi,
			path,
			visits,
			result,
			pagesRead: path.length + visits.length,
		};
	}

	return { snap, find, insert, scan };
}

// 화면이 쓰는 시나리오를 처음부터 끝까지 돌린다: 트리 만들기 → 찾기 → 삽입 3번 → 범위 검색
export function buildScenario() {
	const tree = createTree();
	const empty = tree.snap();
	for (const key of BUILD_KEYS) tree.insert(key);
	const built = tree.snap();
	const find = tree.find(FIND_KEY);
	const inserts = INSERT_KEYS.map((key) => tree.insert(key));
	const scan = tree.scan(SCAN.lo, SCAN.hi);
	return {
		calc: pageCalc(),
		empty,
		built,
		find,
		inserts,
		scan,
		final: tree.snap(),
	};
}

// 검증 · 글자 표시용: 단마다 node 의 key 를 적는다. 예: "[40] / [20 30] [50] / [10 15] [20 25] ..."
export function describe(snap) {
	return snap.levels
		.map((level) =>
			level
				.map((id) => `[${snap.nodes[id].keys.map((k) => k.v).join(" ")}]`)
				.join(" "),
		)
		.join(" / ");
}

export const heightOf = (snap) => snap.levels.length;
export const leafCount = (snap) => snap.levels[snap.levels.length - 1].length;
export const keyCount = (snap) =>
	snap.levels[snap.levels.length - 1].reduce(
		(sum, id) => sum + snap.nodes[id].keys.length,
		0,
	);
export const keysOf = (snap, id) => snap.nodes[id].keys.map((k) => k.v);
