/*
 * Consistent Hashing 편의 계산 모델. DOM 을 쓰지 않는다 (bun 으로도 그대로 돌려 숫자를 대조한다).
 *
 * 화면에 나오는 숫자(옮겨진 key 수, node 별 key 수, 각도, 비율)는 전부 여기서 계산한 값이다.
 * 난수 · 시계를 쓰지 않으므로 언제 불러도 같은 결과가 나온다.
 */

// hash 함수: MurmurHash3 x86 32bit (Austin Appleby, public domain), seed 0, 입력은 UTF-8 byte.
// 결과는 0 ~ 2^32 - 1 의 부호 없는 정수다
export const HASH_NAME = "MurmurHash3 x86 32bit";
export const SPACE = 2 ** 32;

const C1 = 0xcc9e2d51;
const C2 = 0x1b873593;
const rotl = (x, r) => (x << r) | (x >>> (32 - r));
const encoder = new TextEncoder();

export function murmur3(text, seed = 0) {
	const data = encoder.encode(text);
	const blocks = data.length & ~3;
	let h = seed >>> 0;
	for (let i = 0; i < blocks; i += 4) {
		let k =
			data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24);
		k = Math.imul(rotl(Math.imul(k, C1), 15), C2);
		h = (Math.imul(rotl(h ^ k, 13), 5) + 0xe6546b64) | 0;
	}
	// 4 byte 로 나누고 남은 1 ~ 3 byte
	const tail = data.length & 3;
	let k = 0;
	if (tail === 3) k ^= data[blocks + 2] << 16;
	if (tail >= 2) k ^= data[blocks + 1] << 8;
	if (tail >= 1) {
		k ^= data[blocks];
		h ^= Math.imul(rotl(Math.imul(k, C1), 15), C2);
	}
	// 마무리 섞기 (fmix32)
	h ^= data.length;
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}

export const hash = (text) => murmur3(text, 0);

// ───────────────────────── 예시 ─────────────────────────

export const KEY_COUNT = 100;
export const keyName = (n) => `user:${n}`;
// 처음 4개에 E 를 더하고, 그 뒤 C 가 장애로 빠진다
export const NODE_IDS = ["A", "B", "C", "D", "E"];
export const BASE_IDS = ["A", "B", "C", "D"];
export const NEW_ID = "E";
export const DEAD_ID = "C";
export const nodeName = (id) => `node-${id}`;
// node 가 ring 에 놓는 i 번째 점의 이름. ring.py 의 f"{node}#{i}" 와 같다
export const pointName = (id, i) => `${nodeName(id)}#${i}`;
// virtual node: node 하나가 ring 에 놓는 점의 수
export const VNODES = 8;

// hash 값 → ring 위의 각도(도). 0 은 맨 위, 시계 방향으로 커진다
export const degOf = (h) => (h / SPACE) * 360;

// ───────────────────────── ring ─────────────────────────

// ids 의 node 마다 점 points 개를 놓은 ring: hash 오름차순의 [{ h, id, i }]
export function buildRing(ids, points = 1) {
	const ring = [];
	for (const id of ids) {
		for (let i = 0; i < points; i++) {
			ring.push({ h: hash(pointName(id, i)), id, i });
		}
	}
	return ring.sort((a, b) => a.h - b.h);
}

// h 에서 시계 방향으로 처음 만나는 점 (같은 자리 포함). 끝을 지나면 첫 점으로 이어진다.
// ring.py 의 bisect_left + i % len 과 같다
export function lookupPoint(ring, h) {
	let lo = 0;
	let hi = ring.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (ring[mid].h < h) lo = mid + 1;
		else hi = mid;
	}
	return ring[lo % ring.length];
}

const countBy = (ids, owners) => {
	const out = Object.fromEntries(ids.map((id) => [id, 0]));
	for (const id of owners) out[id]++;
	return out;
};

// node 가 맡는 구간이 ring 에서 차지하는 비율 (0..1)
function sharesOf(ring, ids) {
	const out = Object.fromEntries(ids.map((id) => [id, 0]));
	ring.forEach((p, k) => {
		const prev = ring[(k - 1 + ring.length) % ring.length].h;
		out[p.id] += ((p.h - prev + SPACE) % SPACE || SPACE) / SPACE;
	});
	return out;
}

function ringState(ids, points, keys) {
	const ring = buildRing(ids, points);
	const owners = keys.map((k) => lookupPoint(ring, k.h).id);
	const loads = countBy(ids, owners);
	const counts = ids.map((id) => loads[id]);
	return {
		ids,
		points,
		ring,
		owners,
		loads,
		shares: sharesOf(ring, ids),
		max: Math.max(...counts),
		min: Math.min(...counts),
		mean: keys.length / ids.length,
	};
}

// 두 상태 사이에 담당 node 가 바뀐 key
function movedBetween(a, b) {
	const index = [];
	const pairs = new Map();
	a.owners.forEach((from, k) => {
		const to = b.owners[k];
		if (from === to) return;
		index.push(k);
		const name = `${from}>${to}`;
		pairs.set(name, (pairs.get(name) ?? 0) + 1);
	});
	return {
		index,
		count: index.length,
		stay: a.owners.length - index.length,
		pairs: [...pairs].map(([name, count]) => {
			const [from, to] = name.split(">");
			return { from, to, count };
		}),
	};
}

// ───────────────────────── 전체 계산 ─────────────────────────

export function buildModel() {
	const keys = Array.from({ length: KEY_COUNT }, (_, k) => {
		const name = keyName(k + 1);
		const h = hash(name);
		return { index: k, no: k + 1, name, h, deg: degOf(h) };
	});

	// 1) 나머지 방식: nodes[hash(key) % N]. node 목록은 A, B, C, D 에 E 를 뒤에 붙인다
	const after = [...BASE_IDS, NEW_ID];
	const modBefore = keys.map((k) => BASE_IDS[k.h % BASE_IDS.length]);
	const modAfter = keys.map((k) => after[k.h % after.length]);
	const modMoved = keys.map((_, k) => modBefore[k] !== modAfter[k]);
	const modMovedCount = modMoved.filter(Boolean).length;
	const mod = {
		before: {
			ids: BASE_IDS,
			owners: modBefore,
			loads: countBy(BASE_IDS, modBefore),
		},
		after: { ids: after, owners: modAfter, loads: countBy(after, modAfter) },
		moved: modMoved,
		movedCount: modMovedCount,
		stayCount: keys.length - modMovedCount,
	};

	// 2) hash ring: node 4개 → E 추가 → C 장애 → virtual node
	const base = ringState(BASE_IDS, 1, keys);
	const added = ringState(after, 1, keys);
	const alive = after.filter((id) => id !== DEAD_ID);
	const failed = ringState(alive, 1, keys);
	const vnode = ringState(alive, VNODES, keys);

	const add = movedBetween(base, added);
	const fail = movedBetween(added, failed);

	// lookup 예시로 보여 줄 key: 0 을 넘어가는 구간(마지막 node 다음 ~ 첫 node)에서, 구간 시작과 0 사이
	// 가운데에 가장 가까운 key. 시계 방향으로 가는 길이 ring 의 끝(0)을 지나 첫 node 에 닿는 것이 보인다
	const last = base.ring[base.ring.length - 1];
	const middle = last.h + (SPACE - last.h) / 2;
	const demo = keys
		.filter((k) => k.h > last.h)
		.reduce((best, k) =>
			Math.abs(k.h - middle) < Math.abs(best.h - middle) ? k : best,
		);
	const demoPoint = lookupPoint(base.ring, demo.h);

	return {
		keys,
		mod,
		base,
		added,
		failed,
		vnode,
		add,
		fail,
		demo: { key: demo, point: demoPoint },
		// ring 에서 node 를 하나 더할 때 옮겨지는 key 의 평균: K / N (N 은 더한 뒤의 node 수)
		expectAdd: keys.length / after.length,
	};
}

export const hex = (h) => `0x${h.toString(16).padStart(8, "0")}`;

// ───────────────────────── 담당 구간이 바뀌는 사건 ─────────────────────────

/*
 * ring 의 담당 구간이 바뀌는 사건을 일어나는 순서대로 만든다. 스테이지는 사건마다 시각만 붙여 그린다.
 *   own   처음 node 4개가 저마다 구간을 맡는다 (구간마다 하나)
 *   add   E 를 더한다: 앞 점 ~ E 구간이 E 로 넘어간다
 *   fail  C 가 빠진다: C 가 맡던 구간이 시계 방향 다음 node 로 넘어간다
 *   vnode 살아 있는 node 가 점을 하나씩 더 놓는다 (1번 점부터, 점 1개씩일 때 key 를 적게 맡은 node 부터)
 * 사건: { kind, id(새 담당), old(전 담당), point, from, to, span, keys: [{ index, frac }] }
 *   from ~ to 는 구간의 hash 범위(시계 방향, from 은 빼고 to 는 넣는다), frac 은 구간 안에서 key 의 자리(0..1)
 */
export function buildEvents(model) {
	const { keys } = model;
	const prevOf = (ring, p) =>
		ring[(ring.indexOf(p) - 1 + ring.length) % ring.length];
	const nextOf = (ring, p) => ring[(ring.indexOf(p) + 1) % ring.length];
	const arc = (kind, id, old, point, from, to) => {
		const span = (to - from + SPACE) % SPACE || SPACE;
		const inside = [];
		for (const k of keys) {
			const d = (k.h - from + SPACE) % SPACE;
			if (d > 0 && d <= span) inside.push({ index: k.index, frac: d / span });
		}
		return { kind, id, old, point, from, to, span, keys: inside };
	};
	const events = [];

	for (const p of model.base.ring) {
		events.push(arc("own", p.id, null, p, prevOf(model.base.ring, p).h, p.h));
	}

	const ringAdded = model.added.ring;
	const added = ringAdded.find((p) => p.id === NEW_ID);
	events.push(
		arc(
			"add",
			NEW_ID,
			nextOf(ringAdded, added).id,
			added,
			prevOf(ringAdded, added).h,
			added.h,
		),
	);

	const dead = ringAdded.find((p) => p.id === DEAD_ID);
	events.push(
		arc(
			"fail",
			nextOf(ringAdded, dead).id,
			DEAD_ID,
			dead,
			prevOf(ringAdded, dead).h,
			dead.h,
		),
	);

	// 놓는 순서: 점 번호마다 그때까지(점 1개씩일 때) key 를 적게 맡은 node 부터. 다 놓은 뒤의 결과는 순서와
	// 관계없이 같고, 놓는 중간의 node 별 key 수만 달라진다. 가장 많이 맡은 node 를 먼저 놓으면 그 node 의 수가
	// 잠깐 더 늘었다가 줄어서, 줄어드는 과정이 보이는 이 순서로 놓는다
	const order = model.failed.ids
		.slice()
		.sort((a, b) => model.failed.loads[a] - model.failed.loads[b]);
	const active = model.failed.ring.slice();
	for (let i = 1; i < model.vnode.points; i++) {
		for (const id of order) {
			const p = model.vnode.ring.find((q) => q.id === id && q.i === i);
			const old = lookupPoint(active, p.h).id;
			active.push(p);
			active.sort((a, b) => a.h - b.h);
			events.push(arc("vnode", id, old, p, prevOf(active, p).h, p.h));
		}
	}
	return events;
}

// 사건을 count 개까지 차례로 적용한 뒤의 key 별 담당 node (검증 · 스테이지 공용)
export function ownersAfter(model, events, count) {
	const owners = new Array(model.keys.length).fill(null);
	for (const ev of events.slice(0, count)) {
		for (const k of ev.keys) owners[k.index] = ev.id;
	}
	return owners;
}
