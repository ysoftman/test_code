/*
 * HNSW 편의 계산 모델. DOM 을 쓰지 않는다 (bun 으로도 그대로 돌려 숫자를 대조한다).
 *
 * 화면에 나오는 graph · 탐색 경로 · 거리 계산 수 · recall 은 전부 여기서 계산한 값이다.
 * 알고리즘은 Malkov & Yashunin, "Efficient and robust approximate nearest neighbor search using Hierarchical
 * Navigable Small World graphs" (arXiv 1603.09320) 의 Algorithm 1 (INSERT) · 2 (SEARCH-LAYER) · 4 (SELECT-NEIGHBORS-
 * HEURISTIC) · 5 (K-NN-SEARCH) 그대로다. Algorithm 4 도 논문 그대로이고 extendCandidates · keepPrunedConnections 는
 * 둘 다 끈다. hnswlib v0.9.0 의 getNeighborsByHeuristic2 와는 한 군데가 다르다: hnswlib 는 후보가 M 개 미만이면
 * 고르지 않고 전부 잇는다.
 * 난수는 mulberry32(seed) 뿐이고 시계를 쓰지 않으므로 언제 불러도 같은 결과가 나온다.
 *
 * 아래 CODE(hnsw.py)는 화면의 코드 창에 그대로 실린다. 같은 점 · 같은 난수를 주고 Python 으로 돌리면 이 파일이 만든
 * graph · 경로 · 숫자와 똑같이 나온다 (검증 스크립트가 CODE 를 그대로 실행해 대조한다).
 */
import { mulberry32 } from "../kit/kit.js";

// ───────────────────────── 예시 ─────────────────────────

export const N = 200; // vector 수
// vector 를 뽑는 2차원 상자 (화면 px 와 같은 단위). 거리는 이 좌표의 Euclidean 거리다
export const BOX = { w: 700, h: 520 };
// 서로 너무 붙은 점은 다시 뽑는다 (점이 겹쳐 보이지 않게). 고르게 흩은 점의 평균 간격의 0.55 배
const MIN_GAP = 0.55 * Math.sqrt((BOX.w * BOX.h) / N);

// 구축 parameter. 이름은 논문 Algorithm 1 의 것이다
export const M = 6; // 새 점이 층마다 잇는 이웃의 최대 수 = 위층의 이웃 한도 Mmax
export const M0 = 2 * M; // layer 0 의 이웃 한도 Mmax0 (논문 4.1절이 권하는 2·M)
export const EFC = 16; // efConstruction: 삽입할 때 층마다 찾는 후보 수
export const ML = 1 / Math.log(M); // 층을 뽑는 정규화 값 mL (논문 4.1절의 1/ln(M))

export const K = 1; // 찾을 이웃 수
export const EF = 4; // 03 의 탐색이 layer 0 에서 드는 후보 수
export const EF_LIST = [1, 2, 4, 8, 16, 32]; // 05 에서 재는 ef
export const QUERY_COUNT = 1000; // 05 에서 재는 query 수

// 난수 seed: 점, 층, query. 층이 3개이고 마지막 점이 layer 1 까지 올라가는 seed 를 골랐다 (값은 전부 실제 결과다)
export const SEED = { points: 1360, levels: 42165, queries: 9137 };
// 01~03 의 query: entry point 에서 먼 자리를 손으로 골랐다
export const DEMO_Q = [630, 70];
// 05 의 예시: 잰 query 가운데 ef = 1 이면 놓치고 ef = 4 면 찾는 것 (queries 의 번호)
export const EXAMPLE = 938;

// hnsw.py: 코드 창에 그대로 실린다. dist(a, b) · rand() · pts · ids · links · entry · top 은 실행 환경이 준다
// (dist 는 거리 계산 수를 세고, rand 는 0 이상 1 미만의 난수다)
export const CODE = [
	"import math",
	`M, M0, EFC = ${M}, ${M0}, ${EFC}`,
	"mL = 1 / math.log(M)",
	"def brute(q, k):",
	"    d = [(dist(q, pts[e]), e) for e in ids]",
	"    return sorted(d)[:k]",
	"def search_layer(q, ep, ef, lc):  # Alg. 2",
	"    seen = {e for _, e in ep}",
	"    C, W = set(ep), set(ep)",
	"    while C:",
	"        c = min(C)",
	"        C.remove(c)",
	"        if c[0] > max(W)[0]:",
	"            break",
	"        for e in links[lc][c[1]]:",
	"            if e in seen:",
	"                continue",
	"            seen.add(e)",
	"            d = dist(q, pts[e])",
	"            if len(W) < ef or d < max(W)[0]:",
	"                C.add((d, e))",
	"                W.add((d, e))",
	"            if len(W) > ef:",
	"                W.remove(max(W))",
	"    return sorted(W)",
	"def search(q, k, ef):  # Alg. 5",
	"    ep = [(dist(q, pts[entry]), entry)]",
	"    for lc in range(top, 0, -1):",
	"        ep = search_layer(q, ep, 1, lc)[:1]",
	"    return search_layer(q, ep, ef, 0)[:k]",
	"def insert(i):  # Alg. 1",
	"    global entry, top",
	"    q = pts[i]",
	"    l = int(-math.log(rand()) * mL)",
	"    ep = [(dist(q, pts[entry]), entry)]",
	"    for lc in range(top, l, -1):",
	"        ep = search_layer(q, ep, 1, lc)[:1]",
	"    for lc in range(l, -1, -1):",
	"        links[lc][i] = []",
	"        if lc > top:",
	"            continue",
	"        W = search_layer(q, ep, EFC, lc)",
	"        near = [e for _, e in W]",
	"        for e in select(i, near, M):",
	"            link(lc, i, e)",
	"            link(lc, e, i)",
	"        ep = W",
	"    if l > top:",
	"        entry, top = i, l",
	"def gap(a, b):",
	"    return dist(pts[a], pts[b])",
	"def select(a, cand, m):  # Alg. 4",
	"    d = {e: gap(a, e) for e in cand}",
	"    R = []",
	"    for e in sorted(cand, key=d.get):",
	"        if all(d[e] < gap(e, r) for r in R):",
	"            R.append(e)",
	"    return R[:m]",
	"def link(lc, a, b):",
	"    nb = links[lc][a]",
	"    nb.append(b)",
	"    cap = M0 if lc == 0 else M",
	"    if len(nb) > cap:",
	"        nb[:] = select(a, nb, cap)",
];
// 코드 줄 번호(0부터). stage 가 강조 줄과 넘김(scroll)에 쓴다
const lineOf = (text) => {
	const index = CODE.findIndex((line) => line.includes(text));
	if (index < 0) throw new Error(`hnsw.py 에 없는 줄: ${text}`);
	return index;
};
export const LINE = {
	params: lineOf("M, M0, EFC"),
	mL: lineOf("mL = 1"),
	brute: lineOf("def brute"),
	bruteDist: lineOf("for e in ids"),
	layer: lineOf("def search_layer"),
	pick: lineOf("c = min(C)"),
	stop: lineOf("if c[0] > max(W)[0]"),
	visit: lineOf("d = dist(q, pts[e])"),
	keep: lineOf("if len(W) < ef"),
	trim: lineOf("if len(W) > ef"),
	layerEnd: lineOf("return sorted(W)"),
	search: lineOf("def search(q"),
	upper: lineOf("search_layer(q, ep, 1, lc)[:1]"),
	base: lineOf("search_layer(q, ep, ef, 0)"),
	insert: lineOf("def insert"),
	level: lineOf("l = int("),
	descend: CODE.indexOf("        ep = search_layer(q, ep, 1, lc)[:1]", 30),
	found: lineOf("search_layer(q, ep, EFC, lc)"),
	choose: lineOf("for e in select(i, near, M)"),
	linkOut: lineOf("link(lc, i, e)"),
	linkIn: lineOf("link(lc, e, i)"),
	insertEnd: lineOf("entry, top = i, l"),
	gap: lineOf("def gap"),
	select: lineOf("def select"),
	heuristic: lineOf("if all(d[e] < gap(e, r)"),
	link: lineOf("def link"),
	cap: lineOf("cap = M0 if"),
	shrink: lineOf("nb[:] = select"),
};

// ───────────────────────── 점 ─────────────────────────

const hypot = (a, b) => {
	const dx = a[0] - b[0];
	const dy = a[1] - b[1];
	return Math.sqrt(dx * dx + dy * dy);
};

export function makePoints() {
	const rand = mulberry32(SEED.points);
	const pts = [];
	while (pts.length < N) {
		const x = rand() * BOX.w;
		const y = rand() * BOX.h;
		if (pts.every((a) => hypot([x, y], a) >= MIN_GAP)) pts.push([x, y]);
	}
	return pts;
}

export function makeQueries() {
	const rand = mulberry32(SEED.queries);
	const queries = [];
	for (let n = 0; n < QUERY_COUNT; n++) {
		const x = rand() * BOX.w;
		const y = rand() * BOX.h;
		queries.push([x, y]);
	}
	return queries;
}

// ───────────────────────── HNSW ─────────────────────────

// (거리, 번호) 쌍의 순서: 가까운 것 먼저, 같으면 번호가 작은 것 먼저 (Python 의 tuple 비교와 같다)
const byNear = (a, b) => a[0] - b[0] || a[1] - b[1];

// rec(event) 를 주면 탐색 · 삽입이 한 일을 순서대로 알려 준다. stage 가 그 기록을 시간에 펼쳐 그린다.
//   enter  { lc, e, d }                 탐색을 시작하는 점 (거리 계산 1번)
//   expand { lc, c, d }                 후보 c 를 꺼내 이웃을 본다
//   visit  { lc, c, e, d, kept, out }   c 의 이웃 e 까지 거리를 잰다 (거리 계산 1번). kept: 후보 목록에 넣었나,
//                                       out: 그 바람에 목록에서 밀려난 점
//   stop   { lc, c }                    꺼낸 후보가 목록의 가장 먼 점보다 멀어 그 층의 탐색을 끝낸다
//   found  { lc, W }                    그 층에서 찾은 가까운 점 목록 [[d, e], ...] (가까운 순)
//   down   { lc, e }                    lc 층에서 가장 가까운 점 e 를 들고 아래층으로 내려간다
//   level  { u, l }                     삽입: 뽑은 난수와 층
//   select { lc, picks, chosen }        삽입: 후보를 가까운 순으로 본 결과. picks: [{ e, d, by }] (by: 그 후보를 막은 이웃,
//                                       없으면 null), chosen: 고른 이웃
//   link   { lc, a, b }                 삽입: a 의 이웃 목록에 b 를 더한다
//   shrink { lc, a, kept, cut }         삽입: a 의 이웃이 한도를 넘어 다시 골랐다. cut: 목록에서 빠진 이웃
export function createIndex(pts, rand) {
	const links = []; // links[lc]: Map(번호 → 이웃 번호 배열)
	const levels = []; // 점마다 뽑힌 층
	const draws = []; // 점마다 뽑은 난수 U
	let entry = -1;
	let top = -1;
	let calls = 0;

	const dist = (a, b) => {
		calls++;
		return hypot(a, b);
	};
	const gap = (a, b) => dist(pts[a], pts[b]);

	// Algorithm 2. ep 는 [[거리, 번호], ...]. 가까운 ef 개를 가까운 순으로 돌려준다
	function searchLayer(q, ep, ef, lc, rec) {
		const seen = new Set(ep.map((p) => p[1]));
		const C = ep.slice();
		const W = ep.slice().sort(byNear);
		while (C.length > 0) {
			C.sort(byNear);
			const c = C.shift();
			if (c[0] > W[W.length - 1][0]) {
				rec?.({ type: "stop", lc, c: c[1] });
				break;
			}
			rec?.({ type: "expand", lc, c: c[1], d: c[0] });
			for (const e of links[lc].get(c[1])) {
				if (seen.has(e)) continue;
				seen.add(e);
				const d = dist(q, pts[e]);
				let kept = false;
				let out = null;
				if (W.length < ef || d < W[W.length - 1][0]) {
					C.push([d, e]);
					W.push([d, e]);
					W.sort(byNear);
					kept = true;
				}
				if (W.length > ef) out = W.pop()[1];
				rec?.({ type: "visit", lc, c: c[1], e, d, kept, out });
			}
		}
		rec?.({ type: "found", lc, W: W.map((p) => p.slice()) });
		return W;
	}

	// Algorithm 5. 위층은 ef = 1 로 내려오고 layer 0 에서 ef 개를 찾아 가까운 k 개를 돌려준다
	function search(q, k, ef, rec) {
		let ep = [[dist(q, pts[entry]), entry]];
		rec?.({ type: "enter", lc: top, e: entry, d: ep[0][0] });
		for (let lc = top; lc > 0; lc--) {
			ep = searchLayer(q, ep, 1, lc, rec).slice(0, 1);
			rec?.({ type: "down", lc, e: ep[0][1] });
		}
		return searchLayer(q, ep, ef, 0, rec).slice(0, k);
	}

	// Algorithm 4. 가까운 후보부터 보며, 이미 고른 이웃 어느 것보다도 a 에 더 가까운 후보만 고른다
	function select(a, cand, m, picks) {
		const d = new Map(cand.map((e) => [e, gap(a, e)]));
		const near = cand.slice().sort((x, y) => d.get(x) - d.get(y));
		const R = [];
		for (const e of near) {
			let by = null;
			for (const r of R) {
				if (!(d.get(e) < gap(e, r))) {
					by = r;
					break;
				}
			}
			if (by === null) R.push(e);
			picks?.push({ e, d: d.get(e), by });
		}
		return R.slice(0, m);
	}

	function link(lc, a, b, rec) {
		const nb = links[lc].get(a);
		nb.push(b);
		rec?.({ type: "link", lc, a, b });
		const cap = lc === 0 ? M0 : M;
		if (nb.length > cap) {
			const kept = select(a, nb, cap);
			const cut = nb.filter((e) => !kept.includes(e));
			nb.length = 0;
			nb.push(...kept);
			rec?.({ type: "shrink", lc, a, kept: kept.slice(), cut });
		}
	}

	// Algorithm 1
	function insert(i, rec) {
		const q = pts[i];
		const u = rand();
		const l = Math.floor(-Math.log(u) * ML);
		draws.push(u);
		levels.push(l);
		while (links.length <= l) links.push(new Map());
		if (entry < 0) {
			// 첫 점: 이을 이웃이 없다. 그대로 entry point 가 된다
			for (let lc = l; lc >= 0; lc--) links[lc].set(i, []);
			entry = i;
			top = l;
			return;
		}
		rec?.({ type: "level", u, l });
		let ep = [[dist(q, pts[entry]), entry]];
		rec?.({ type: "enter", lc: top, e: entry, d: ep[0][0] });
		for (let lc = top; lc > l; lc--) {
			ep = searchLayer(q, ep, 1, lc, rec).slice(0, 1);
			rec?.({ type: "down", lc, e: ep[0][1] });
		}
		for (let lc = l; lc >= 0; lc--) {
			links[lc].set(i, []);
			if (lc > top) continue;
			const W = searchLayer(q, ep, EFC, lc, rec);
			const picks = [];
			const chosen = select(
				i,
				W.map((p) => p[1]),
				M,
				picks,
			);
			rec?.({ type: "select", lc, picks, chosen: chosen.slice() });
			for (const e of chosen) {
				link(lc, i, e, rec);
				link(lc, e, i, rec);
			}
			ep = W;
		}
		if (l > top) {
			entry = i;
			top = l;
		}
	}

	return {
		insert,
		search,
		searchLayer,
		dist,
		// 거리 계산 수를 0 으로 돌리고 fn 을 돌린 뒤, 그동안의 거리 계산 수를 돌려준다
		count(fn) {
			calls = 0;
			const result = fn();
			return { result, calls };
		},
		snapshot: () => ({
			entry,
			top,
			links: links.map(
				(layer) => new Map([...layer].map(([id, nb]) => [id, nb.slice()])),
			),
		}),
		levels,
		draws,
	};
}

// 전부 재기: 가까운 순 [[d, e], ...]. 거리 계산은 점 수만큼이다
export function bruteForce(pts, q) {
	return pts.map((p, e) => [hypot(q, p), e]).sort(byNear);
}

// ───────────────────────── 화면이 쓰는 값 ─────────────────────────

// fn(rec) 을 돌려 기록 · 결과 · 거리 계산 수를 모은다
function trace(index, fn) {
	const events = [];
	const { result, calls } = index.count(() => fn((e) => events.push(e)));
	return { events, result, calls };
}

export function buildModel() {
	const pts = makePoints();
	const index = createIndex(pts, mulberry32(SEED.levels));
	const LAST = N - 1;

	// 점을 번호 순으로 하나씩 넣는다. 마지막 점을 넣기 직전의 graph 와 그 삽입 기록을 따로 남긴다 (04)
	let before = null;
	const insertEvents = [];
	for (let i = 0; i < N; i++) {
		if (i === LAST) before = index.snapshot();
		index.insert(i, i === LAST ? (e) => insertEvents.push(e) : undefined);
	}
	const after = index.snapshot();
	const { entry, top } = after;
	const levels = index.levels.slice();
	// 층마다 있는 점 (번호 순)
	const layerIds = after.links.map((layer) =>
		[...layer.keys()].sort((a, b) => a - b),
	);

	// 01: 전부 재기
	const q = DEMO_Q;
	const bruteOrder = bruteForce(pts, q);
	const nearest = bruteOrder[0];

	// 02: layer 0 만으로 entry point 에서 greedy (ef = 1)
	const greedy = trace(index, (rec) => {
		const ep = [[index.dist(q, pts[entry]), entry]];
		rec({ type: "enter", lc: 0, e: entry, d: ep[0][0] });
		return index.searchLayer(q, ep, 1, 0, rec);
	});

	// 03: 층을 내려오는 탐색
	const search = trace(index, (rec) => index.search(q, K, EF, rec));

	// 05: ef 별 recall@1 과 평균 거리 계산 수
	const queries = makeQueries();
	const truth = queries.map((query) => bruteForce(pts, query)[0][1]);
	const table = EF_LIST.map((ef) => {
		let hits = 0;
		let calls = 0;
		queries.forEach((query, n) => {
			const run = index.count(() => index.search(query, K, ef));
			calls += run.calls;
			if (run.result[0][1] === truth[n]) hits++;
		});
		return {
			ef,
			hits,
			recall: hits / QUERY_COUNT,
			calls,
			mean: calls / QUERY_COUNT,
		};
	});

	// 05: ef = 1 이면 놓치는 query 하나
	const exQ = queries[EXAMPLE];
	const exTruth = bruteForce(pts, exQ)[0];
	const exLow = trace(index, (rec) => index.search(exQ, K, 1, rec));
	const exHigh = trace(index, (rec) => index.search(exQ, K, EF, rec));
	if (exLow.result[0][1] === exTruth[1] || exHigh.result[0][1] !== exTruth[1]) {
		throw new Error(
			"EXAMPLE query 가 ef 1 은 놓치고 ef 4 는 찾는 예시가 아니다",
		);
	}

	return {
		pts,
		levels,
		draws: index.draws.slice(),
		entry,
		top,
		layerIds,
		before: before.links,
		after: after.links,
		last: LAST,
		insertEvents,
		demo: { q, order: bruteOrder, nearest, greedy, search },
		queries,
		truth,
		table,
		example: { q: exQ, truth: exTruth, low: exLow, high: exHigh },
	};
}
