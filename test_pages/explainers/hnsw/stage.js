/*
 * HNSW 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 점 200개의 graph, 탐색이 지나간 길, 거리 계산 수, recall 은 createStage 때 model.js 로 모두 계산해
 * 두고, seek(t) 는 "t 까지 일어난 일" 을 조회해 그리기만 한다. 자막 · 오른쪽 상자 · 로그 · 상태 줄의 숫자는 전부
 * model 의 값이다 (직접 적은 숫자가 없다). seek 가 건드리는 속성은 매번 전부 다시 쓰고, canvas 는 매번 지우고 다시 그린다.
 *
 * 그림: 점 하나가 vector 하나다. link 는 방향이 있어서 "그 점에서 가운데까지의 반쪽 선" 으로 그린다. 양쪽이 서로를
 * 이웃으로 두면 온전한 선이고, 한쪽만 두면 반쪽만 남는다 (04 에서 이웃을 다시 고를 때 반쪽이 사라진다).
 * 01 · 02 · 05 는 위에서 본 평면이고, 03 · 04 는 층을 쌓아 비스듬히 본 그림이다 (위층일수록 작게 그린다).
 *
 * 색: blue query 와 새로 넣는 점(입력), cyan 탐색이 지나간 길과 아래층으로 내려가는 선, yellow 지금 거리를 재는 점과
 * 들고 있는 후보, green 찾은 점 · 고른 이웃 · 새 link, red 비용(전부 잰 횟수) · 놓친 결과 · 건너뛴 후보 · 끊은 link,
 * accent 지금 펼치는 점 하나. 층 평면의 테두리는 종류 색 indigo 이고 오른쪽 열의 정보 상자는 회색이다 (아래 KIND).
 */
import {
	applyAppear,
	boxStyle,
	clamp,
	createCodePane,
	createFrame,
	createLog,
	drawHalo,
	ease,
	flash,
	glowShadow,
	lerp,
	loadFonts,
	mixColor,
	node,
	progress,
	pulse,
	put,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	buildModel,
	CODE,
	EF,
	EFC,
	LINE,
	M,
	M0,
	ML,
	N,
	QUERY_COUNT,
	BOX as SPACE,
} from "./model.js";

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 시각을 잡았다
const DURATION = 102;

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각)
const S = {
	problem: 0,
	greedy: 13.2,
	layers: 26.7,
	insert: 44.2,
	ef: 74,
	recap: 93.6,
};

// 연출 시각표 (초)
const TL = {
	sideIn: 0.3,
	// 01 전부 재기
	points: 0.4,
	pointGap: 0.004,
	query: 1.8,
	brute: 5.2,
	bruteGap: 0.017, // 점 하나를 재는 시간
	// 02 한 층에서 greedy
	links: 13.5,
	linksCool: 15.4, // 자막이 짚는 동안 accent 였던 link 가 회색으로 식기 시작하는 시각
	from: 16.4, // 출발하는 점의 이름표
	greedy: 16.9,
	greedyHop: 0.34, // 점 하나를 펼치는 시간
	// 03 층 구조
	tilt: 27,
	tiltDur: 1.2,
	rise: 28.1,
	riseDur: 1,
	entry: 31.5,
	descend: 31.8,
	hop: [0.8, 0.5, 0.55], // 층마다 점 하나를 펼치는 시간 (index = layer)
	drop: 0.45, // 아래층으로 내려가는 시간
	base: 37.2,
	// 04 삽입
	mark: 44.8,
	remove: 46.4,
	pillar: 47.3,
	level: 48.9,
	insDescend: 54.3,
	insHop: 0.45,
	found1: 57,
	foundHop1: 0.13,
	pick1: 59.3,
	pickSlow1: 0.42,
	pickFast1: 0.1,
	link1: 63.8,
	flatten: 67.9,
	flattenDur: 1.2,
	found0: 69.4,
	foundHop0: 0.08,
	pick0: 70.9,
	pickSlow0: 0.3,
	pickFast0: 0.04,
	link0: 72.9,
	// 05 ef 와 recall
	// 자막은 사건 시각에서 바뀐다: ef = 1 이 멈출 때, ef = 4 가 출발할 때 · 찾을 때, 표가 나올 때
	exQuery: 74.5,
	exLow: 75.1,
	exHigh: 79.8,
	table: 86.2,
	tableGap: 0.45,
	tableBest: 90.1,
	// 06 정리
	recapIn: 93.9,
};

// side 폭: 가장 긴 코드 줄(44자)이 최소 글자 크기로 한 줄에 드는 폭
const SIDE_W = 672;
// 코드 창이 한 번에 보여 주는 줄 수. hnsw.py 는 64줄이라 단계마다 넘긴다
const CODE_ROWS = 21;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이다.
//   card:  오른쪽 열의 정보 상자. 종류가 따로 없어 회색이다
//   layer: 층 평면. 뜻이 정해지지 않은 색 가운데 indigo 를 쓴다. 지금 탐색하는 층만 강조된다 (종류 색 그대로)
// 점과 고리는 상자가 아니라 표시라서 의미색(blue · cyan · yellow · green · red · accent)을 뜻대로 쓴다
const KIND = { card: "dim", layer: "indigo" };

// 코드 한 묶음을 치는 데 걸리는 시간은 아래 CODE_PLAN 에 묶음마다 적는다

// ── main 배치 (스테이지 px. main 왼쪽 위가 원점)
const PADC = 20; // canvas 를 그림 영역보다 사방으로 이만큼 넓게 둔다 (가장자리 요소의 빛이 잘리지 않게)
const GW = 700; // 왼쪽 그림 영역의 폭
const COL_GAP = 28; // 그림과 오른쪽 열 사이
const TOP_H = 36; // 평면으로 볼 때 위 한 줄 (범례)
// 평면으로 볼 때의 층 평면. 점은 그 안에 INSET 배율로 줄여 넣어 가장자리 점의 고리가 테두리에 닿지 않게 한다
const FLAT = { x: 0, y: 40, w: GW, h: 520 };
const INSET = 0.94;
// 쌓아서 볼 때: 위층일수록 작게 그린다 (멀리 있는 것처럼). 층 사이 간격과 맨 아래 층의 기울기
const LAYER_SCALE = [1, 0.7, 0.5];
const LAYER_GAP = 10;
const SKEW = 124;
// 점과 고리의 반지름: [평면으로 볼 때, 쌓아서 볼 때]
const DOT_R = [3.4, 2.7];
const RING_R = [8, 6.5];
const VISIT_FLASH = 0.3; // 거리를 잰 순간의 반짝임이 남는 시간
const TAU = Math.PI * 2;

// 조건에 맞는 마지막 원소의 index (없으면 -1)
function lastIndexWhere(list, test) {
	for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return i;
	return -1;
}

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
const fix1 = (v) => v.toFixed(1);
// 평균(합 / 개수)을 소수 한 자리로. 정수 연산으로 반올림해서 48.05 같은 값이 2진 오차로 48.0 이 되지 않게 한다
const mean1 = (sum, count) => (Math.round((sum * 10) / count) / 10).toFixed(1);
const fix3 = (v) => v.toFixed(3);

// ───────────────────────── 기록에 시각 붙이기 ─────────────────────────

// 탐색 기록(model 의 enter · expand · visit · stop · found · down)을 시간에 펼친다.
//   enter:   출발하는 점까지 거리를 잰다
//   hop(lc): 그 층에서 점 하나를 펼치는 시간. 그 점의 이웃은 앞쪽 절반 남짓에 차례로 잰다
//   drop:    아래층으로 내려가는 시간
//   startOf: { 층: 시각 }. 그 층의 탐색을 이 시각까지 기다렸다가 시작한다
//   ep:      enter 없이 시작하는 탐색(삽입)이 처음 들고 있는 후보
// 돌려주는 marks 는 시각 순서다. expand 에는 parent(그 점을 찾아낸 점)가 붙는다
function timeSearch(
	events,
	start,
	{ enter = 0.3, hop, drop = 0.4, startOf = {}, ep = null },
) {
	const marks = [];
	const parent = new Map();
	let clock = start;
	let layer = null;
	if (ep) marks.push({ type: "seed", lc: events[0].lc, ids: ep, at: start });
	for (let i = 0; i < events.length; ) {
		const ev = events[i];
		if (ev.type === "enter") {
			marks.push({ ...ev, at: clock });
			clock += enter;
			i++;
		} else if (ev.type === "expand") {
			if (ev.lc !== layer) {
				layer = ev.lc;
				if (startOf[layer] != null) clock = Math.max(clock, startOf[layer]);
			}
			const dur = hop(ev.lc);
			let j = i + 1;
			while (j < events.length && events[j].type === "visit") j++;
			const visits = events.slice(i + 1, j);
			marks.push({
				...ev,
				at: clock,
				dur,
				parent: parent.get(ev.lc * N + ev.c) ?? null,
			});
			visits.forEach((v, n) => {
				if (v.kept) parent.set(v.lc * N + v.e, v.c);
				marks.push({
					...v,
					at: clock + dur * (0.08 + (0.5 * (n + 0.5)) / visits.length),
				});
			});
			clock += dur;
			i = j;
		} else if (ev.type === "down") {
			marks.push({ ...ev, at: clock, dur: drop });
			clock += drop;
			i++;
		} else {
			if (ev.type === "stop" || ev.type === "found") {
				marks.push({ ...ev, at: clock });
			}
			i++;
		}
	}
	return { marks, start, end: clock };
}

// t 까지 일어난 일. 층마다 { seen: 거리를 잰 점 → 시각, expanded: 펼친 점, visits, W: 들고 있는 후보, calls },
// 전체 거리 계산 수, 지금 펼치는 점(cur), 아래층으로 내려간 기록(downs), 곧 펼칠 점(next)
function scan(tl, t) {
	const layers = new Map();
	const layerOf = (lc) => {
		let L = layers.get(lc);
		if (!L) {
			L = { seen: new Map(), expanded: [], visits: [], W: new Set(), calls: 0 };
			layers.set(lc, L);
		}
		return L;
	};
	let calls = 0;
	let cur = null;
	let next = null;
	const downs = [];
	for (const m of tl.marks) {
		if (m.at > t) {
			if (m.type === "expand") {
				next = m;
				break;
			}
			continue;
		}
		const L = layerOf(m.lc);
		if (m.type === "seed") {
			for (const e of m.ids) L.W.add(e);
		} else if (m.type === "enter") {
			calls++;
			L.calls++;
			L.seen.set(m.e, m.at);
			L.W.add(m.e);
		} else if (m.type === "expand") {
			cur = m;
			L.expanded.push(m);
		} else if (m.type === "visit") {
			calls++;
			L.calls++;
			L.seen.set(m.e, m.at);
			L.visits.push(m);
			if (m.kept) L.W.add(m.e);
			if (m.out != null) L.W.delete(m.out);
		} else if (m.type === "down") {
			downs.push(m);
			layerOf(m.lc - 1).W.add(m.e);
		}
	}
	return {
		layers,
		calls,
		cur,
		next,
		downs,
		active: t >= tl.start && t < tl.end,
	};
}

// 이웃 고르기 기록(select 의 picks)에 시각을 붙인다. 앞의 slowCount 개는 천천히, 나머지는 빠르게 본다
function timePicks(picks, start, slowCount, slow, fast) {
	let clock = start;
	return picks.map((p, k) => {
		const dur = k < slowCount ? slow : fast;
		const at = clock;
		clock += dur;
		return { ...p, at, dur };
	});
}

// link · shrink 기록에 시각을 붙인다. 새 점 쪽 반쪽이 먼저, 이웃 쪽 반쪽이 half 뒤에 이어지고 pair 마다 한 쌍이다.
// 이웃을 다시 고르면(shrink) hold 동안 멈춰서 끊기는 link 를 보여 준다
function timeLinks(events, start, self, { pair, half, hold }) {
	const marks = [];
	let clock = start;
	for (const ev of events) {
		if (ev.type === "shrink") {
			marks.push({ ...ev, at: clock, hold });
			clock += hold;
		} else if (ev.a === self) {
			marks.push({ ...ev, at: clock });
		} else {
			marks.push({ ...ev, at: clock + half });
			clock += pair;
		}
	}
	return { marks, end: clock };
}

export function createStage(mountEl) {
	mountEl.classList.add("hnsw");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const FONT = theme.font.mono;
	const BODY = theme.size.body;
	const SMALL = theme.size.small;
	const LEAD = theme.leading;

	// ───────── 미리 계산: 모델 ─────────

	const model = buildModel();
	const { pts, entry, top, last, demo, example, table, layerIds } = model;
	const NEW_LEVEL = model.levels[last];
	// 시각표와 화면 배치는 "층 3개, 마지막 점이 layer 1 까지" 인 예시에 맞춰 잡았다
	if (top !== 2 || NEW_LEVEL !== 1) {
		throw new Error(
			"HNSW 예시가 바뀌었다: 층 3개 · 마지막 점 layer 1 이어야 한다",
		);
	}
	const LAYERS = top + 1;
	const COUNTS = layerIds.map((ids) => ids.length); // 층마다 점 수
	const ZERO_ONLY = model.levels.filter((l) => l === 0).length;
	const NEAREST = { d: demo.nearest[0], id: demo.nearest[1] };
	const lastOf = (list) => list[list.length - 1];

	// 02 · 03 의 결과가 전부 잰 결과와 같아야 자막("같은 점을 찾았다")이 맞다
	const GREEDY_FOUND = demo.greedy.result[0][1];
	const SEARCH_FOUND = demo.search.result[0][1];
	if (GREEDY_FOUND !== NEAREST.id || SEARCH_FOUND !== NEAREST.id) {
		throw new Error(
			"HNSW 예시가 바뀌었다: 01~03 의 탐색이 같은 점을 찾아야 한다",
		);
	}

	// 삽입 기록을 나눈다: 층 뽑기 · l 보다 위층을 내려오는 탐색 · 층마다 (후보 찾기, 이웃 고르기, link)
	const ins = model.insertEvents;
	const levelEv = ins.find((e) => e.type === "level");
	const lastDown = lastIndexWhere(ins, (e) => e.type === "down");
	const insUpper = ins.slice(
		ins.findIndex((e) => e.type === "enter"),
		lastDown + 1,
	);
	const insLayer = (lc) => {
		const evs = ins.slice(lastDown + 1).filter((e) => e.lc === lc);
		const select = evs.find((e) => e.type === "select");
		return {
			search: evs.filter((e) =>
				["expand", "visit", "stop", "found"].includes(e.type),
			),
			found: evs.find((e) => e.type === "found").W.map((p) => p[1]),
			picks: select.picks,
			chosen: select.chosen,
			links: evs.filter((e) => e.type === "link" || e.type === "shrink"),
		};
	};
	const INS = [insLayer(0), insLayer(1)];
	const shrinkEv = INS[1].links.find((e) => e.type === "shrink");
	for (const L of INS) {
		if (L.picks.filter((p) => p.by === null).length !== L.chosen.length) {
			throw new Error("HNSW 예시가 바뀌었다: 고른 이웃이 M 개를 넘는다");
		}
	}
	if (!shrinkEv || INS[0].links.some((e) => e.type === "shrink")) {
		throw new Error(
			"HNSW 예시가 바뀌었다: layer 1 에서만 이웃을 다시 골라야 한다",
		);
	}
	const SHRINK = {
		id: shrinkEv.a,
		from: shrinkEv.kept.length + shrinkEv.cut.length,
		to: shrinkEv.kept.length,
	};

	// 05 의 예시와 표
	const EX = {
		truth: { d: example.truth[0], id: example.truth[1] },
		low: { d: example.low.result[0][0], id: example.low.result[0][1] },
		high: { d: example.high.result[0][0], id: example.high.result[0][1] },
	};
	const BEST = table.find((r) => r.ef === EF);
	if (BEST.hits !== QUERY_COUNT) {
		throw new Error(
			"HNSW 예시가 바뀌었다: ef = 4 에서 모든 query 를 찾아야 한다",
		);
	}

	// ───────── 미리 계산: 시각 ─────────

	const BRUTE_END = TL.brute + N * TL.bruteGap;
	const bruteCount = (t) =>
		clamp(Math.floor((t - TL.brute) / TL.bruteGap + 1e-9) + 1, 0, N);

	const tlGreedy = timeSearch(demo.greedy.events, TL.greedy, {
		enter: 0.2,
		hop: () => TL.greedyHop,
	});
	const tlSearch = timeSearch(demo.search.events, TL.descend, {
		hop: (lc) => TL.hop[lc],
		drop: TL.drop,
		startOf: { 0: TL.base },
	});
	const tlInsUpper = timeSearch(insUpper, TL.insDescend, {
		hop: () => TL.insHop,
		drop: TL.drop,
	});
	const tlIns = [
		timeSearch(INS[0].search, TL.found0, {
			hop: () => TL.foundHop0,
			ep: INS[1].found,
		}),
		timeSearch(INS[1].search, TL.found1, {
			hop: () => TL.foundHop1,
			ep: [lastOf(insUpper).e],
		}),
	];
	const slowOf = (picks) => lastIndexWhere(picks, (p) => p.by === null) + 1;
	const PICKS = [
		timePicks(
			INS[0].picks,
			TL.pick0,
			slowOf(INS[0].picks),
			TL.pickSlow0,
			TL.pickFast0,
		),
		timePicks(
			INS[1].picks,
			TL.pick1,
			slowOf(INS[1].picks),
			TL.pickSlow1,
			TL.pickFast1,
		),
	];
	const pickOf = PICKS.map((list) => new Map(list.map((p) => [p.e, p])));
	const LINKS = [
		timeLinks(INS[0].links, TL.link0, last, { pair: 0.2, half: 0.1, hold: 0 }),
		timeLinks(INS[1].links, TL.link1, last, {
			pair: 0.6,
			half: 0.2,
			hold: 1.3,
		}),
	];
	const SHRINK_AT = LINKS[1].marks.find((m) => m.type === "shrink").at;
	const SHRINK_END = SHRINK_AT + 0.9; // 끊긴 link 가 사라지기 시작하는 시각
	// 새 점이 층에 놓이는 시각 = 그 층에서 첫 link 를 잇는 시각
	const JOIN = [TL.link0, TL.link1];
	// 04 에서 마지막 점을 빼고 그 층에 다시 넣을 때까지. 화면의 점 수에서 하나를 뺀다
	const missing = (lc, t) => lc <= NEW_LEVEL && t >= TL.remove && t < JOIN[lc];

	// 위층은 03 에서 본 길이라 빠르게 내려오고, 두 탐색이 갈리는 layer 0 은 천천히 펼친다
	const tlLow = timeSearch(example.low.events, TL.exLow, {
		enter: 0.15,
		hop: (lc) => (lc > 0 ? 0.15 : 0.4),
		drop: 0.05,
	});
	const tlHigh = timeSearch(example.high.events, TL.exHigh, {
		enter: 0.15,
		hop: (lc) => (lc > 0 ? 0.12 : 0.32),
		drop: 0.05,
	});
	const EX_MISS = tlLow.end + 0.15; // 놓친 점(진짜 가장 가까운 점)을 보여 주는 시각
	const tableAt = (k) => TL.table + k * TL.tableGap;

	// 층마다 한 일: 03 의 상자와 로그가 쓴다
	const searchDone = scan(tlSearch, DURATION);
	const hopsOf = (sc, lc) =>
		Math.max(0, (sc.layers.get(lc)?.expanded.length ?? 0) - 1);
	const callsOf = (sc, lc) => sc.layers.get(lc)?.calls ?? 0;
	const GREEDY_HOPS = hopsOf(scan(tlGreedy, DURATION), 0);
	// 층이 바뀌는 시각 (위층부터)
	const searchDowns = searchDone.downs.map((d) => d.at);
	const insDown = lastOf(tlInsUpper.marks);

	// ───────── 화면 틀 ─────────

	const frame = createFrame(mountEl, {
		command: "explain hnsw",
		title: "HNSW",
		side: true,
		sideWidth: SIDE_W,
		// side 는 hnsw.py 첫 줄이 쳐지기 시작할 때 나타난다. 그 전에는 빈 상자를 그리지 않는다
		sideAt: TL.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const X0 = GW + COL_GAP; // 오른쪽 열의 왼쪽 끝
	const RW = W - X0;

	// ───────── 미리 계산: 그림 좌표 ─────────

	// 층 평면 안의 자리 (평면 왼쪽 위가 원점, 크기 FLAT.w × FLAT.h)
	const IN_X = (FLAT.w - SPACE.w * INSET) / 2;
	const IN_Y = (FLAT.h - SPACE.h * INSET) / 2;
	const planeOf = (p) => [IN_X + p[0] * INSET, IN_Y + p[1] * INSET];
	const plane = pts.map(planeOf);
	// 평면 → 화면의 affine 변환 { a, b, c, d, e }: X = a·x + b·y + c, Y = d·y + e
	const FLAT_MAP = { a: 1, b: 0, c: FLAT.x, d: 1, e: FLAT.y };
	const STACK_H = H - SMALL - 8; // 맨 아래 한 줄(각주)을 뺀 높이
	const H0 =
		(STACK_H - LAYER_GAP * (LAYERS - 1)) /
		LAYER_SCALE.reduce((a, b) => a + b, 0);
	const STACK = LAYER_SCALE.map((s, lc) => {
		const w = GW * s;
		const h = H0 * s;
		const skew = SKEW * s;
		// 위층들의 높이와 간격만큼 내려온 자리
		let y = 0;
		for (let up = LAYERS - 1; up > lc; up--) {
			y += H0 * LAYER_SCALE[up] + LAYER_GAP;
		}
		return {
			a: (w - skew) / FLAT.w,
			b: -skew / FLAT.h,
			c: (GW - w) / 2 + skew,
			d: h / FLAT.h,
			e: y,
			h,
		};
	});
	const mixMap = (m, n, p) => ({
		a: lerp(m.a, n.a, p),
		b: lerp(m.b, n.b, p),
		c: lerp(m.c, n.c, p),
		d: lerp(m.d, n.d, p),
		e: lerp(m.e, n.e, p),
	});
	const mapXY = (m, p) => [m.a * p[0] + m.b * p[1] + m.c, m.d * p[1] + m.e];

	// 평면으로 보다가(0) 쌓아서 보고(1), 04 에서 layer 0 의 삽입을 볼 때 다시 평면으로 돌아온다
	const tiltAt = (t) =>
		tween(t, TL.tilt, TL.tiltDur, ease.inOutCubic) -
		tween(t, TL.flatten, TL.flattenDur, ease.inOutCubic);
	// 위층이 layer 0 자리에서 떠오르고(1), 평면으로 돌아올 때 다시 내려앉는다
	const riseAt = (t) =>
		tween(t, TL.rise, TL.riseDur, ease.outCubic) -
		tween(t, TL.flatten, TL.flattenDur * 0.8, ease.inCubic);
	const upperAlphaAt = (t) =>
		tween(t, TL.rise, 0.5) * (1 - tween(t, TL.flatten + 0.3, 0.6));

	// ───────── 미리 계산: link ─────────

	// 방향 link 를 층마다 셋으로 나눈다. stable: 마지막 점을 넣기 전에도 뒤에도 있다, added: 마지막 점을 넣으며 생겼다,
	// cut: 마지막 점을 넣으며 이웃을 다시 골라 끊겼다. 04 는 added 를 지웠다가 다시 잇고 cut 을 되살렸다가 끊는다
	const keyOf = (a, b) => a * N + b;
	const pairsOf = (layer) => {
		const out = [];
		for (const [a, nb] of layer) for (const b of nb) out.push([a, b]);
		return out;
	};
	const linkAt = [0, 1, 2].map(() => new Map());
	const cutAt = [0, 1, 2].map(() => new Map());
	LINKS.forEach((L, lc) => {
		for (const m of L.marks) {
			if (m.type === "link") linkAt[lc].set(keyOf(m.a, m.b), m.at);
			else for (const e of m.cut) cutAt[lc].set(keyOf(m.a, e), m.at);
		}
	});
	const GRAPH = [0, 1, 2].map((lc) => {
		const beforeList = pairsOf(model.before[lc]);
		const afterList = pairsOf(model.after[lc]);
		const before = new Set(beforeList.map(([a, b]) => keyOf(a, b)));
		const after = new Set(afterList.map(([a, b]) => keyOf(a, b)));
		const added = afterList
			.filter(([a, b]) => !before.has(keyOf(a, b)))
			.map(([a, b]) => ({ a, b, at: linkAt[lc].get(keyOf(a, b)) }));
		const cut = beforeList
			.filter(([a, b]) => !after.has(keyOf(a, b)))
			.map(([a, b]) => ({ a, b, at: cutAt[lc].get(keyOf(a, b)) }));
		if ([...added, ...cut].some((l) => !Number.isFinite(l.at))) {
			throw new Error(
				"HNSW 예시가 바뀌었다: 삽입 기록에 없는 link 변화가 있다",
			);
		}
		return {
			stable: afterList.filter(([a, b]) => before.has(keyOf(a, b))),
			added,
			cut,
		};
	});

	// ───────── DOM: main ─────────

	const main = frame.main;
	const paint = setupCanvas(main, {
		x: -PADC,
		y: -PADC,
		width: GW + 2 * PADC,
		height: H + 2 * PADC,
		className: "hn-canvas",
	});
	const ctx = paint.ctx;

	// 점 색: 아직 거리를 재지 않은 점은 어둡게, 잰 점은 본문색으로 밝힌다. link 는 그보다 어둡다
	const DOT_IDLE = mixColor(C.bg, C.fg, 0.42);
	const LINK = C.lineStrong;
	// link 가 처음 나타날 때 accent 를 섞는 정도
	const LINK_HOT = 0.7;

	// 위 한 줄: 평면으로 볼 때의 범례. canvas 의 점과 같은 색 · 크기다
	const legend = node(main, "div", "hn-legend");
	legend.style.height = px(TOP_H);
	for (const [color, text] of [
		[C.blue, "query"],
		[C.fg, "거리를 잰 점"],
		[DOT_IDLE, "재지 않은 점"],
	]) {
		const item = node(legend, "span", "hn-legend-item");
		const dot = node(item, "span", "hn-legend-dot");
		Object.assign(dot.style, {
			width: px(DOT_R[0] * 2 + 2),
			height: px(DOT_R[0] * 2 + 2),
			background: color,
		});
		node(item, "span", "", text);
	}
	// 05 에만 있는 항목: 평면으로 볼 때 위층에서 지나간 길은 cyan 점선이다 (drawSearch 의 dashUpper)
	const legendUpper = node(legend, "span", "hn-legend-item");
	node(legendUpper, "span", "hn-legend-dash");
	node(legendUpper, "span", "", "위층의 경로");
	// 아래 한 줄: 2차원은 단순화라는 각주. 그림이 보이는 동안 늘 있다
	const note = node(
		main,
		"div",
		"hn-note",
		"2차원 점은 단순화다. 실제 embedding 은 수백 ~ 수천 차원이다.",
	);
	note.style.top = px(H - SMALL);
	note.style.height = px(SMALL);

	// 오른쪽 열의 상자. 제목이 윗선에 얹히므로 상자는 제목이 위로 나온 만큼(TITLE_UP) 내려 둔다
	const TITLE_UP = (SMALL * LEAD) / 2;
	const CARD_GAP = 24;
	const boxClass = (kind) =>
		kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`;
	function cardAt(name, title, y, h) {
		const el = node(
			main,
			"div",
			`${boxClass(KIND.card)} hn-card hn-card-${name}`,
		);
		Object.assign(el.style, {
			left: px(X0),
			top: px(y),
			width: px(RW),
			height: px(h),
		});
		node(el, "div", "xk-pane-title", title);
		return el;
	}
	// rows: [{ label, bar, at }]. at 은 그 줄이 나타나는 시각. 값 · 색은 seek 마다 쓴다
	function card(name, title, y, h, rows) {
		const el = cardAt(name, title, y, h);
		return {
			el,
			rows: rows.map((r) => {
				const row = node(el, "div", "hn-row");
				node(row, "span", "hn-row-label", r.label);
				const track = node(row, "span", `hn-track${r.bar ? " has-bar" : ""}`);
				const bar = r.bar
					? node(track, "span", `hn-bar hn-bar-${r.bar}`)
					: null;
				const value = node(row, "span", "hn-row-value");
				return { row, bar, value, at: r.at };
			}),
		};
	}
	// 위 상자의 높이(단계마다 줄 수가 다르다)와 그 아래 상자의 자리
	const below = (h) => {
		const y = TITLE_UP + h + CARD_GAP + TITLE_UP;
		return [y, H - y];
	};
	const TOP_Y = TITLE_UP;
	const TOP_H4 = 262; // 네 줄
	const TOP_H6 = 340; // 여섯 줄
	const TOP_H3 = 190; // 세 줄

	// 01
	const cardBrute = card("brute", "전부 재기", TOP_Y, TOP_H4, [
		{ label: "vector 수", at: TL.query },
		{ label: "거리 계산", at: TL.brute - 0.2 },
		{ label: "가장 가까운 점", at: BRUTE_END },
		{ label: "거리", at: BRUTE_END },
	]);
	// 02
	const cardGreedy = card("greedy", "layer 0 만으로 greedy", TOP_Y, TOP_H4, [
		{ label: "지금 점", at: TL.from },
		{ label: "query 까지 거리", at: TL.from },
		{ label: "hop", at: TL.from },
		{ label: "거리 계산", at: TL.from },
	]);
	// 03
	const cardSearch = card("search", "층을 내려오는 탐색", TOP_Y, TOP_H4, [
		{ label: `layer ${top}`, at: TL.entry },
		{ label: `layer ${top - 1}`, at: searchDowns[0] + TL.drop },
		{ label: `layer 0 · ef ${EF}`, at: TL.base },
		{ label: "합계", at: TL.entry },
	]);
	// 01~03: 세 방법의 거리 계산 수. 결과가 나오는 대로 한 줄씩 는다. 막대는 전부 잰 횟수(N)가 폭 전체다
	const cardCompare = card("compare", "거리 계산 수", ...below(TOP_H4), [
		{ label: "전부 재기", bar: "red", at: BRUTE_END + 0.3 },
		{ label: "layer 0 greedy", bar: "yellow", at: TL.greedy },
		{ label: `층 구조 · ef ${EF}`, bar: "green", at: TL.descend },
	]);
	// 뒤 단계에 채울 줄의 자리 표시(1px faint 점선). 그 줄이 나오기 직전에 사라진다 (kit/README.md "박스": 요소 상자가 아닌 장식)
	const compareSlots = cardCompare.rows.map((r, k) => {
		r.row.style.gridRow = String(k + 1);
		if (k === 0) return null;
		const slot = node(cardCompare.el, "div", "hn-slot");
		slot.style.gridRow = String(k + 1);
		return slot;
	});
	// 04
	const cardInsert = card("insert", "삽입", TOP_Y, TOP_H6, [
		{ label: "넣을 점", at: S.insert + 0.3 },
		{ label: "U (난수)", at: TL.level },
		{ label: "l = ⌊−ln(U)·mL⌋", at: TL.level + 0.3 },
		{ label: `layer ${NEW_LEVEL} 이웃`, at: TL.found1 },
		{ label: `#${SHRINK.id} 다시 고름`, at: SHRINK_AT },
		{ label: "layer 0 이웃", at: TL.found0 },
	]);
	const cardParam = card("param", "parameter", ...below(TOP_H6), [
		{ label: "M · 이웃 한도", at: S.insert + 0.3 },
		{ label: "Mmax0 = 2·M", at: S.insert + 0.4 },
		{ label: "efConstruction", at: S.insert + 0.5 },
		{ label: "mL = 1/ln(M)", at: S.insert + 0.6 },
	]);
	// 05
	const cardExample = card("example", "query 하나로 비교", TOP_Y, TOP_H3, [
		{ label: "ef = 1", at: TL.exLow },
		{ label: "가장 가까운 점", at: EX_MISS },
		{ label: `ef = ${EF}`, at: TL.exHigh },
	]);
	// 05 의 표: ef 마다 recall@1 과 평균 거리 계산 수. 막대는 전부 잰 횟수(N)가 폭 전체다
	const cardTable = (() => {
		const el = cardAt(
			"table",
			`query ${QUERY_COUNT}개의 평균`,
			...below(TOP_H3),
		);
		const head = node(el, "div", "hn-row hn-head");
		node(head, "span", "hn-cell", "ef");
		node(head, "span", "hn-cell", "recall@1");
		node(head, "span", "hn-cell hn-cell-num", "거리 계산");
		const line = (name, recall, mean, text, tone, at) => {
			const row = node(el, "div", "hn-row");
			const cells = [
				node(row, "span", "hn-cell", name),
				node(row, "span", "hn-cell", recall),
			];
			const track = node(row, "span", "hn-track has-bar");
			const bar = node(track, "span", `hn-bar hn-bar-${tone}`);
			bar.style.width = `${num((mean / N) * 100)}%`;
			cells.push(node(row, "span", "hn-cell hn-cell-num", text));
			return { row, cells, at };
		};
		const rows = table.map((r, k) => ({
			...line(
				String(r.ef),
				fix3(r.recall),
				r.mean,
				mean1(r.calls, QUERY_COUNT),
				"dim",
				tableAt(k),
			),
			ef: r.ef,
		}));
		// 전부 재기: 늘 가장 가까운 점을 찾고 N 번 잰다
		const brute = line("brute", fix3(1), N, String(N), "red", S.ef + 0.5);
		// ef 줄이 나오기 전의 자리 표시(1px faint 점선). 줄과 같은 칸에 겹쳐 두고 그 줄이 나오기 직전에 지운다
		[head, ...rows.map((r) => r.row), brute.row].forEach((row, k) => {
			row.style.gridRow = String(k + 1);
		});
		const slots = rows.map((_, k) => {
			const slot = node(el, "div", "hn-slot");
			slot.style.gridRow = String(k + 2);
			return slot;
		});
		return { el, head, rows, brute, slots };
	})();

	// 상자가 보이는 구간. 위 상자는 다음 상자의 첫 줄이 나올 때까지 앞 단계의 결과를 그대로 보여 준다
	// (빈 상자를 미리 세워 두지 않는다)
	const BOXES = [
		[cardBrute, TL.query, TL.from],
		[cardGreedy, TL.from, TL.entry],
		[cardSearch, TL.entry, S.insert],
		[cardCompare, BRUTE_END + 0.3, S.insert],
		[cardInsert, S.insert, S.ef],
		[cardParam, S.insert, S.ef],
		[cardExample, S.ef, S.recap],
	];

	// 06: 정리. 한 줄씩이고, 가장 긴 줄이 main 폭에 닿도록 묶음 전체를 키운다 (ready 때 잰다)
	const RECAP = [
		{
			title: "쓰는 곳",
			mark: "·",
			tone: "use",
			items: [
				"hnswlib: header-only C++ 구현, Python binding",
				"Faiss 의 IndexHNSW, Lucene 의 HnswGraph, pgvector 의 hnsw index",
				"hnswlib 0.9.0 기본값: M = 16 · ef_construction = 200 · ef = 10",
			],
		},
		{
			title: "장점",
			mark: "+",
			tone: "good",
			items: [
				"전부 재지 않고 가까운 vector 를 찾는다",
				"ef 로 정확도와 속도를 맞바꾼다",
				"vector 를 하나씩 더할 수 있다",
			],
		},
		{
			title: "한계",
			mark: "−",
			tone: "bad",
			items: [
				"결과는 근사다. 가장 가까운 vector 를 놓칠 수 있다",
				"vector 마다 link 를 메모리에 둔다. M 에 비례한다",
			],
		},
	];
	const recapEl = node(main, "div", "hn-recap");
	const RECAP_LEAD = 1.5;
	recapEl.style.setProperty("--hn-recap-lead", String(RECAP_LEAD));
	const recapItems = [];
	const recapMarks = [];
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 기호가 빛나는 시각
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		recapItems.push(node(recapEl, "div", "hn-recap-title", group.title));
		for (const text of group.items) {
			const item = node(recapEl, "div", `hn-recap-item hn-recap-${group.tone}`);
			const mark = node(item, "span", "hn-recap-mark", group.mark);
			node(item, "span", "hn-recap-text", text);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}
	const nRecapItems = recapMarks.length;
	// 정리 아래 한 줄: 출처. 그림의 각주(note)와 같은 자리 · 같은 모양이고, 정리 줄이 다 나온 뒤에 나타난다
	const cite = node(
		main,
		"div",
		"hn-note",
		"논문: Malkov & Yashunin, arXiv 1603.09320",
	);
	cite.style.top = px(H - SMALL);
	cite.style.height = px(SMALL);
	// 정리 묶음이 쓰는 높이: 출처 한 줄과 그 위 간격을 뺀다
	const RECAP_H = H - 2 * SMALL;
	const recapFixed =
		RECAP.length * BODY * LEAD + nRecapItems * BODY * RECAP_LEAD;
	const recapGaps = nRecapItems + 2.5 * (RECAP.length - 1);
	function layoutRecap() {
		let natural = 0;
		for (const m of recapMarks) {
			natural = Math.max(natural, m.el.parentNode.offsetWidth);
		}
		const MIN_GAP = 12;
		const k = Math.max(
			1,
			Math.min(
				W / Math.max(1, natural),
				theme.size.caption / BODY,
				RECAP_H / (recapFixed + recapGaps * MIN_GAP),
			),
		);
		const gap = (RECAP_H / k - recapFixed) / recapGaps;
		put(recapEl, "width", px(W / k));
		put(recapEl, "height", px(RECAP_H / k));
		put(recapEl, "scale", num(k));
		put(recapEl, "--hn-recap-gap", px(gap));
		put(recapEl, "--hn-recap-group-gap", px(gap * 2.5));
	}
	layoutRecap();

	// ───────── DOM: side ─────────

	// 위: hnsw.py. 아래: 계산 결과 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고,
	// 코드 창은 side 의 나머지를 kit fit 으로 채운다
	const TITLE_IN = TITLE_UP + SP.border;
	const LOG_ROWS = 2;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "hnsw.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE_ROWS,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "계산 결과" });

	// 코드 줄이 쳐지는 시각: 장면이 그 코드를 쓰기 전에 묶음째로 나온다. [첫 줄, 끝 줄 다음, 시작 시각, 걸리는 시간]
	const CODE_PLAN = [
		[0, LINE.layer, TL.sideIn, 2.6], // import · parameter · brute
		[LINE.layer, LINE.search, S.greedy + 0.2, 3], // search_layer
		[LINE.search, LINE.insert, S.layers + 0.3, 1.6], // search
		[LINE.insert, LINE.gap, S.insert + 0.3, 3.6], // insert
		[LINE.gap, CODE.length, TL.found1, 1.6], // gap · select · link
	];
	const codeEvents = [];
	for (const [from, to, at, dur] of CODE_PLAN) {
		const lengths = CODE.slice(from, to).map((line) => [...line].length);
		const per = dur / lengths.reduce((a, b) => a + b, 0);
		let clock = at;
		for (const length of lengths) {
			codeEvents.push({ start: clock, end: clock + length * per });
			clock += length * per;
		}
	}
	function revealAt(t) {
		let reveal = 0;
		for (let i = 0; i < codeEvents.length; i++) {
			const ev = codeEvents[i];
			if (t >= ev.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= ev.start) reveal = i + progress(t, ev.start, ev.end);
			break;
		}
		return reveal;
	}
	// 코드 넘김 [시각, 맨 위 줄]. 그 시각부터 motion.move 동안 넘어간다
	const SCROLLS = [
		[0, 0],
		[S.greedy, LINE.layer - 2], // search_layer 전체
		[S.layers, LINE.search + 5 - CODE_ROWS], // search 의 끝 줄이 창의 끝 줄
		[S.insert, LINE.insert], // insert 전체
		[tlIns[1].end, CODE.length - CODE_ROWS], // 이웃을 고르고 잇는 줄부터 select · link 까지
		[S.ef, LINE.search + 5 - CODE_ROWS],
	];
	function scrollAt(t) {
		let scroll = SCROLLS[0][1];
		for (const [at, line] of SCROLLS) {
			scroll = lerp(scroll, line, tween(t, at, MO.move, ease.inOutCubic));
		}
		return scroll;
	}
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const LINK_LINES = [LINE.linkOut, LINE.linkIn];
	const CODE_MARKS = [
		[TL.brute, LINE.bruteDist],
		[BRUTE_END, LINE.bruteDist + 1],
		[S.greedy, null],
		[TL.greedy, LINE.pick],
		[TL.greedy + 1.2, LINE.visit],
		[tlGreedy.end, [LINE.stop, LINE.stop + 1]],
		[S.layers, null],
		[TL.descend, LINE.search + 1],
		[TL.descend + 0.3, LINE.upper],
		[TL.base, LINE.base],
		[S.insert, null],
		[TL.level, LINE.level],
		[TL.insDescend, LINE.descend],
		[TL.found1, LINE.found],
		[TL.pick1, LINE.heuristic],
		[TL.link1, LINK_LINES],
		[SHRINK_AT, [LINE.shrink - 1, LINE.shrink]],
		[
			SHRINK_AT + LINKS[1].marks.find((m) => m.type === "shrink").hold,
			LINK_LINES,
		],
		[TL.flatten, null],
		[TL.pick0, LINE.heuristic],
		[TL.link0, LINK_LINES],
		[S.ef, null],
		[TL.exLow, LINE.base],
		[tlLow.end, null],
		[TL.exHigh, LINE.base],
		[TL.table, null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	const LOG = [
		{
			t: BRUTE_END + 0.1,
			title: "brute(q, 1)",
			detail: `#${NEAREST.id} · 거리 ${fix1(NEAREST.d)} · 거리 계산 ${N}번`,
			tone: "bad",
		},
		{
			t: tlGreedy.end + 0.1,
			title: "search_layer(q, ep, 1, 0)",
			detail: `#${GREEDY_FOUND} · hop ${GREEDY_HOPS}번 · 거리 계산 ${demo.greedy.calls}번`,
			tone: "warn",
		},
		{
			t: tlSearch.end + 0.1,
			title: `search(q, 1, ${EF})`,
			detail: `#${SEARCH_FOUND} · layer 2 → 1 → 0 · 거리 계산 ${demo.search.calls}번`,
			tone: "good",
		},
		{
			t: TL.level + 0.4,
			title: `insert(${last})`,
			detail: `U = ${fix3(levelEv.u)} → l = ${levelEv.l}`,
			tone: "blue",
		},
		{
			// 끊은 link 가 사라지기 시작할 때 적는다. 이 층의 일이 거기서 끝난다
			t: SHRINK_END + 0.1,
			title: `layer ${NEW_LEVEL}: select → link`,
			detail: `후보 ${INS[1].found.length} → 이웃 ${INS[1].chosen.length} · #${SHRINK.id} 는 ${SHRINK.from} → ${SHRINK.to} (한도 ${M})`,
		},
		{
			// link 를 잇기 시작할 때 적는다. 단계가 끝나기 전에 항목이 다 떠오른다
			t: TL.link0 + 0.1,
			title: "layer 0: select → link",
			detail: `후보 ${INS[0].found.length} → 이웃 ${INS[0].chosen.length}`,
		},
		{
			t: tlLow.end + 0.1,
			title: "search(q, 1, 1)",
			detail: `#${EX.low.id} · 거리 ${fix1(EX.low.d)} · 거리 계산 ${example.low.calls}번 · 놓침`,
			tone: "bad",
		},
		{
			t: tlHigh.end + 0.1,
			title: `search(q, 1, ${EF})`,
			detail: `#${EX.high.id} · 거리 ${fix1(EX.high.d)} · 거리 계산 ${example.high.calls}번`,
			tone: "good",
		},
		{
			t: TL.tableBest + 0.1,
			title: `query ${QUERY_COUNT}개 · ef = ${EF}`,
			detail: `recall@1 ${fix3(BEST.recall)} · 평균 거리 계산 ${mean1(BEST.calls, QUERY_COUNT)}번`,
			tone: "good",
		},
	];

	// ───────── 자막 ─────────
	// 숫자는 model 에서 온다. &nbsp; 는 줄이 바뀔 때 조사나 한 묶음이 갈라지지 않게 묶는다
	// 05 · 06 에서 자막이 바뀌는 시각. 그림보다 0.2초 먼저 바뀐다 (멈춤 · 찾음은 그 순간에 바뀐다)
	const CAP = {
		high: TL.exHigh - 0.2,
		table: TL.table - 0.2,
		best: TL.tableBest - 0.2,
		close: S.recap + 4.4,
	};
	const CAPTIONS = [
		{
			start: 0.3,
			end: 5,
			html: 'vector DB(database) 는 <em class="blue">query</em> 와 가장 가까운 vector 를 찾는다. 점&nbsp;하나가 vector&nbsp;하나다.',
		},
		{
			start: 5,
			end: 8.8,
			html: '전부 재면 정확하다. 대신 vector 가 N 개면 거리&nbsp;계산도 <em class="red">N&nbsp;번</em>이다.',
		},
		// 이 두 자막이 짚는 그림은 따로 없어서(HNSW 의 link 는 02 에서 나온다) 앞 문장의 글자 비율(21 : 44)로 나눈다
		{
			start: 8.8,
			end: 10.2,
			html: `이 예시는 ${N}번이지만 1억 개면 1억 번이다.`,
		},
		{
			start: 10.2,
			end: S.greedy,
			html: "<em>HNSW</em>(Hierarchical Navigable Small World) 는 일부만&nbsp;잰다.",
		},
		{
			start: S.greedy,
			end: 16.6,
			// link 는 이 자막 동안 화면에서도 accent 로 나타났다가 회색으로 식는다 (drawLayer)
			html: "HNSW 는 가까운 점끼리 <em>link</em> 로 이어 graph 를 만들어&nbsp;둔다.",
		},
		{
			start: 16.6,
			end: 22.6,
			html: "<em>greedy</em> 탐색은 이웃 중 query 에 가장 가까운 점으로 옮겨&nbsp;간다. 더&nbsp;가까운 이웃이 없으면 멈춘다.",
		},
		{
			start: 22.6,
			end: S.layers,
			html: `이 예시에서 hop ${GREEDY_HOPS}번, 거리 계산 <em class="yellow">${demo.greedy.calls}번</em>이다. 멀리서 출발하면 hop&nbsp;이&nbsp;많다.`,
		},
		{
			start: S.layers,
			end: 31.5,
			html: "그래서 graph 를 <em>층</em>으로 쌓는다. 위층일수록 점이 적고 link&nbsp;가&nbsp;길다. skip&nbsp;list 와 닮았다.",
		},
		{
			start: 31.5,
			end: 37,
			html: '맨 위층의 entry point 에서 출발한다. 긴 link 로 크게 건너뛰고 아래층으로 <em class="cyan">내려간다</em>.',
		},
		{
			start: 37,
			end: 41,
			html: `layer 0 에서는 가까운 후보를 <em class="yellow">ef&nbsp;개</em> 들고 넓게 찾는다. 여기서는 ef&nbsp;=&nbsp;${EF}&nbsp;다.`,
		},
		{
			start: 41,
			end: S.insert,
			html: `이 예시에서 거리 계산 <em class="green">${demo.search.calls}번</em>에 전부 잰 것과 같은 점을&nbsp;찾았다.`,
		},
		{
			start: S.insert,
			end: 48.7,
			html: `graph 는 vector 를 하나씩 넣어 만든다. 마지막 <em class="blue">점&nbsp;#${last}</em> 를 넣기 전으로 돌려 다시&nbsp;넣는다.`,
		},
		{
			start: 48.7,
			end: 54.1,
			html: `올라갈 층 l 을 난수&nbsp;U&nbsp;로 뽑는다. <em>l&nbsp;=&nbsp;⌊−ln(U)·mL⌋</em>. 이 예시에서 ${N}개 중 ${ZERO_ONLY}개가 l&nbsp;=&nbsp;0&nbsp;이다.`,
		},
		{
			start: 54.1,
			end: 59.1,
			html: 'l 보다 위층은 greedy 로 내려온다. l 층부터는 가까운 후보를 <em class="yellow">efConstruction&nbsp;개</em>&nbsp;찾는다.',
		},
		{
			start: 59.1,
			end: 63.6,
			html: '가까운 후보부터 이웃을 최대 <em class="green">M&nbsp;개</em> 고른다. 새 점보다 이미 고른 이웃에 더 가까운 후보는 <em class="red">건너뛴다</em>.',
		},
		{
			start: 63.6,
			end: 68.2,
			html: '고른 이웃과 양방향 link 를 잇는다. link 가 <em class="red">한도</em>를 넘은 이웃은 같은 방법으로 다시&nbsp;고른다.',
		},
		{
			start: 68.2,
			end: S.ef,
			html: 'layer 0 에서도 똑같이 후보를 찾아 <em class="green">이웃</em>을 잇는다.',
		},
		// 05 의 자막은 그림의 사건에서 바뀐다: 멈춘 순간(tlLow.end), ef = 4 의 출발, 찾은 순간(tlHigh.end), 표
		{
			start: S.ef,
			end: tlLow.end,
			html: '<em class="yellow">ef&nbsp;=&nbsp;1</em> 이면 layer 0 도 greedy&nbsp;다.',
		},
		{
			start: tlLow.end,
			end: CAP.high,
			html: '이 query 는 더 가까운 점을 두고 <em class="red">멈춘다</em>.',
		},
		{
			start: CAP.high,
			end: tlHigh.end,
			html: `<em class="yellow">ef&nbsp;=&nbsp;${EF}</em> 면 후보를 더 들고&nbsp;간다.`,
		},
		{
			start: tlHigh.end,
			end: CAP.table,
			html: `이번에는 그 점을 <em class="green">찾는다</em>. 거리 계산은 ${example.low.calls}번에서 ${example.high.calls}번으로&nbsp;는다.`,
		},
		{
			start: CAP.table,
			end: CAP.best,
			html: `query ${QUERY_COUNT}개로 재면 ef 가 클수록 <em class="green">recall</em> 이 오르고 거리 계산도 <em class="red">는다</em>.`,
		},
		{
			start: CAP.best,
			end: S.recap,
			html: `이 예시는 ef = ${EF} 면 <em class="green">다 찾는다</em>. 평균 ${mean1(BEST.calls, QUERY_COUNT)}번이고 전부&nbsp;재면 ${N}번이다.`,
		},
		{
			start: S.recap,
			end: CAP.close,
			html: "<em>HNSW</em> 는 hnswlib, Faiss, Lucene, pgvector 에 구현돼&nbsp;있다.",
		},
		{
			// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
			start: CAP.close,
			end: DURATION + 1,
			html: '위층에서 크게 건너뛰고 layer 0 에서 넓게 찾는다. 빠른&nbsp;대신 결과는 <em class="red">근사</em>다.',
		},
	];

	// 정지 중에 단계로 옮겨 갈 때 보여 줄 시각: 그 단계의 핵심 장면과 숫자가 다 나온 뒤
	const POSTER = {
		problem: 12, // 200개를 다 재고 가장 가까운 점을 찾은 뒤
		greedy: 25.5, // greedy 가 query 옆에서 멈추고 hop · 거리 계산 수가 찍힌 뒤
		layers: 43.5, // 세 층을 내려와 layer 0 에서 찾고 세 방법의 수가 나란히 나온 화면
		insert: 73.6, // layer 1 과 layer 0 에서 이웃을 고르고 link 를 이은 뒤 (상자가 물러나기 직전)
		ef: 93, // ef 1 과 4 의 결과, 표가 다 나온 뒤
		recap: 101, // 정리 줄이 다 나온 뒤
	};
	const steps = [
		["problem", "문제: 가장 가까운 vector 찾기", S.problem, S.greedy],
		["greedy", "graph 를 따라가는 greedy 탐색", S.greedy, S.layers],
		["layers", "층 구조: 위층에서 크게 건너뛴다", S.layers, S.insert],
		["insert", "삽입: 층을 뽑고 이웃을 고른다", S.insert, S.ef],
		["ef", "ef 와 recall", S.ef, S.recap],
		["recap", "쓰는 곳, 장점과 한계", S.recap, DURATION],
	].map(([id, title, start, end], k) => ({
		id,
		label: String(k + 1).padStart(2, "0"),
		title,
		start,
		end,
		poster: POSTER[id],
	}));

	// ───────── 그리기 도우미 (canvas) ─────────

	const SMALL_FONT = `500 ${SMALL}px ${FONT}`;
	const SMALL_BOLD = `600 ${SMALL}px ${FONT}`;

	// seek 마다 다시 채운다: 층마다 평면 → 화면 변환과 점의 화면 좌표
	const maps = [FLAT_MAP, FLAT_MAP, FLAT_MAP];
	const PX = [0, 1, 2].map(() => new Float64Array(N));
	const PY = [0, 1, 2].map(() => new Float64Array(N));
	let dotR = DOT_R[0];
	let ringR = RING_R[0];
	// 지금 강조된 층 (없으면 -1). drawScene 이 seek 마다 정한다
	let activeNow = -1;
	// 강조된 평면의 채움색 (drawLayer 가 강조된 층에 칠하는 색). label 의 띠가 평면 위에서 같은 색을 덧칠한다
	const PLANE_FILL = boxStyle(KIND.layer, 1, { fill: 0.45 }).fill;

	const circle = (x, y, r) => {
		ctx.beginPath();
		ctx.arc(x, y, Math.max(0, r), 0, TAU);
	};
	function dot(x, y, r, color) {
		ctx.fillStyle = color;
		circle(x, y, r);
		ctx.fill();
	}
	function ring(x, y, r, color, width = 2, dash = null) {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.setLineDash(dash ?? []);
		circle(x, y, r);
		ctx.stroke();
		ctx.setLineDash([]);
	}
	function seg(x0, y0, x1, y1, color, width, dash = null) {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.lineCap = "round";
		ctx.setLineDash(dash ?? []);
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		ctx.stroke();
		ctx.setLineDash([]);
	}
	// 고리 바깥으로만 번지는 빛. 지금 봐야 할 것 하나에만 lg 를 쓴다
	function halo(x, y, r, color, size, k) {
		if (k <= 0) return;
		drawHalo(
			ctx,
			color,
			size,
			k,
			{ type: "circle", cx: x, cy: y, r },
			{ grow: 2 },
		);
	}
	// 층 평면의 테두리 길 (평행사변형)
	function planePath(lc) {
		const m = maps[lc];
		ctx.beginPath();
		[
			[0, 0],
			[FLAT.w, 0],
			[FLAT.w, FLAT.h],
			[0, FLAT.h],
		].forEach((p, i) => {
			const [x, y] = mapXY(m, p);
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		});
		ctx.closePath();
	}
	// 글자 뒤에 바탕색 띠를 깔아 link 와 점 위에서도 읽힌다.
	// 강조된 평면에 걸친 부분은 평면의 채움색을 덧칠해서, 띠가 검은 사각형으로 떠 보이지 않는다
	function label(text, x, y, color, align = "left", font = SMALL_FONT) {
		ctx.font = font;
		ctx.textAlign = align;
		ctx.textBaseline = "middle";
		const w = ctx.measureText(text).width;
		const left = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
		const band = [left - 3, y - SMALL * 0.6, w + 6, SMALL * 1.2];
		ctx.fillStyle = C.bg;
		ctx.fillRect(...band);
		if (activeNow >= 0) {
			ctx.save();
			planePath(activeNow);
			ctx.clip();
			ctx.fillStyle = PLANE_FILL;
			ctx.fillRect(...band);
			ctx.restore();
		}
		ctx.fillStyle = color;
		ctx.fillText(text, x, y);
	}
	// 작은 ✗: 건너뛴 후보
	function cross(x, y, r, color) {
		ctx.strokeStyle = color;
		ctx.lineWidth = 2;
		ctx.lineCap = "round";
		ctx.beginPath();
		ctx.moveTo(x - r, y - r);
		ctx.lineTo(x + r, y + r);
		ctx.moveTo(x + r, y - r);
		ctx.lineTo(x - r, y + r);
		ctx.stroke();
	}

	// 04 에서 마지막 점이 층 lc 의 graph 에 들어 있는 정도 (0..1). 뺐다가 그 층의 link 를 이을 때 다시 넣는다
	function memberAt(lc, t) {
		if (t < S.insert || t >= S.ef) return 1;
		return Math.max(1 - tween(t, TL.remove, 0.5), tween(t, JOIN[lc], 0.25));
	}

	// 층 하나의 바탕: 평면 · link · 점
	function drawLayer(lc, t, alpha, emph, linkShow) {
		if (alpha <= 0) return;
		const X = PX[lc];
		const Y = PY[lc];
		// 평면: 층 상자. 색은 kit 의 박스 규칙(boxStyle)이고 모양만 평행사변형이다.
		// 점과 함께 나타난다 (t = 0 에 빈 테두리만 서 있지 않게)
		const planeIn = tween(t, TL.points, 0.3);
		if (planeIn > 0) {
			ctx.globalAlpha = alpha * planeIn;
			const style = boxStyle(KIND.layer, emph, { fill: emph * 0.45 });
			planePath(lc);
			if (style.filled) {
				ctx.fillStyle = style.fill;
				ctx.fill();
			}
			ctx.strokeStyle = style.border;
			ctx.lineWidth = style.width;
			ctx.lineJoin = "round";
			ctx.stroke();
		}

		const half = (a, b) => {
			ctx.moveTo(X[a], Y[a]);
			ctx.lineTo((X[a] + X[b]) / 2, (Y[a] + Y[b]) / 2);
		};
		const G = GRAPH[lc];
		if (linkShow > 0) {
			// 02 의 첫 자막이 link 를 짚는 동안에는 accent 로 나타났다가 회색으로 식는다
			const fresh = LINK_HOT * (1 - tween(t, TL.linksCool, 1));
			const idle = fresh > 0 ? mixColor(LINK, C.accent, fresh) : LINK;
			ctx.globalAlpha = alpha * linkShow;
			ctx.strokeStyle = idle;
			ctx.lineWidth = 1;
			ctx.lineCap = "butt";
			ctx.beginPath();
			for (const [a, b] of G.stable) half(a, b);
			ctx.stroke();

			// 마지막 점의 link: 04 밖에서는 다른 link 와 같다. 04 에서는 blue 로 짚었다가 지우고, 다시 이을 때 green 이다
			const inInsert = t >= S.insert && t < S.ef;
			const gone = 1 - tween(t, TL.remove, 0.5);
			const marked = inInsert && t < TL.remove + 0.5;
			const settle = tween(t, S.ef, 0.4);
			for (const l of G.added) {
				let a = 1;
				let hot = null;
				let k = 0;
				if (marked) {
					a = gone;
					hot = C.blue;
					k = tween(t, TL.mark, 0.3);
				} else if (inInsert) {
					a = tween(t, l.at, 0.25);
					hot = C.green;
					k = 1;
				} else if (t >= S.ef && settle < 1) {
					hot = C.green;
					k = 1 - settle;
				}
				if (a <= 0) continue;
				ctx.globalAlpha = alpha * linkShow * a;
				ctx.strokeStyle = hot ? mixColor(LINK, hot, k) : idle;
				ctx.lineWidth = 1 + k;
				ctx.beginPath();
				half(l.a, l.b);
				ctx.stroke();
			}
			// 끊기는 link: 04 에서만 보인다. 마지막 점을 뺄 때 되살아났다가, 이웃을 다시 고르는 순간 red 로 바뀌고 사라진다
			if (inInsert) {
				for (const l of G.cut) {
					const a = tween(t, TL.remove, 0.5) * (1 - tween(t, SHRINK_END, 0.4));
					if (a <= 0) continue;
					const red = t >= l.at;
					ctx.globalAlpha = alpha * linkShow * a;
					ctx.strokeStyle = red ? C.red : LINK;
					ctx.lineWidth = red ? 2 : 1;
					ctx.beginPath();
					half(l.a, l.b);
					ctx.stroke();
				}
			}
		}

		// 점. 01 에서는 번호 순으로 나타난다
		ctx.globalAlpha = alpha;
		ctx.fillStyle = DOT_IDLE;
		ctx.beginPath();
		const shown =
			t >= TL.points + N * TL.pointGap
				? N
				: Math.floor((t - TL.points) / TL.pointGap);
		for (const id of layerIds[lc]) {
			if (id >= shown || id === last) continue;
			ctx.moveTo(X[id] + dotR, Y[id]);
			ctx.arc(X[id], Y[id], dotR, 0, TAU);
		}
		ctx.fill();
		if (layerIds[lc].includes(last) && last < shown) {
			ctx.globalAlpha = alpha * memberAt(lc, t);
			dot(X[last], Y[last], dotR, DOT_IDLE);
		}
		ctx.globalAlpha = 1;
	}

	// 탐색 하나가 t 까지 한 일을 그린다.
	//   alpha:      전체 불투명도 (장면이 바뀔 때 사라진다)
	//   byLayer:    위층의 것은 층이 보이는 만큼만 그린다 (쌓아서 볼 때)
	//   dashUpper:  위층에서 지나간 길을 점선으로 그린다 (평면으로 볼 때 위층의 길을 layer 0 과 구분한다)
	//   ringOf(lc, id): 그 층에서 들고 있는 후보의 고리 색. null 이면 그리지 않는다 (ef = 1 인 층은 지금 점이 곧 후보다)
	//   showCur:    지금 펼치는 점의 고리(accent, lg)를 그릴지
	//   pathAlpha:  지나간 길과 펼친 점(cyan)만 따로 흐리게 한다 (기본 1). 후보 고리와 잰 점은 그대로 둔다
	//   calm:       점을 빠르게 펼치는 탐색: 지금 점이 옮겨 갈 때마다 반짝이지 않는다
	function drawSearch(sc, t, o) {
		for (const [lc, L] of sc.layers) {
			const a = o.alpha * (o.byLayer && lc > 0 ? upperAlphaAt(t) : 1);
			if (a <= 0) continue;
			const X = PX[lc];
			const Y = PY[lc];
			const dashed = o.dashUpper && lc > 0;
			ctx.globalAlpha = a;
			// 거리를 잰 점은 밝아진다
			ctx.fillStyle = C.fg;
			ctx.beginPath();
			for (const id of L.seen.keys()) {
				ctx.moveTo(X[id] + dotR, Y[id]);
				ctx.arc(X[id], Y[id], dotR, 0, TAU);
			}
			ctx.fill();
			// 재는 순간: 펼친 점에서 이웃으로 가는 선과 고리가 yellow 로 반짝인다
			for (const v of L.visits) {
				const k = 1 - (t - v.at) / VISIT_FLASH;
				if (k <= 0) continue;
				ctx.globalAlpha = a * k;
				seg(X[v.c], Y[v.c], X[v.e], Y[v.e], C.yellow, 1.5);
				ring(X[v.e], Y[v.e], dotR + 2 + 3 * (1 - k), C.yellow, 1.5);
			}
			// 지나간 길: 펼친 점과 그 점을 찾아낸 점을 잇는다
			ctx.globalAlpha = a * (o.pathAlpha ?? 1);
			const path = dashed ? [5, 5] : null;
			for (const e of L.expanded) {
				if (e.parent == null) continue;
				seg(X[e.parent], Y[e.parent], X[e.c], Y[e.c], C.cyan, 2.5, path);
			}
			// 다음에 펼칠 점으로 길이 뻗는다
			const nx = sc.next;
			if (nx && nx.lc === lc && nx.parent != null) {
				const p = progress(t, nx.at - Math.min(0.22, nx.dur * 0.35), nx.at);
				if (p > 0) {
					const x0 = X[nx.parent];
					const y0 = Y[nx.parent];
					seg(
						x0,
						y0,
						lerp(x0, X[nx.c], p),
						lerp(y0, Y[nx.c], p),
						C.cyan,
						2.5,
						path,
					);
				}
			}
			for (const e of L.expanded) dot(X[e.c], Y[e.c], dotR + 0.8, C.cyan);
			ctx.globalAlpha = a;
			// 들고 있는 후보
			if (o.ringOf) {
				for (const id of L.W) {
					const color = o.ringOf(lc, id);
					if (color) ring(X[id], Y[id], ringR - 1, color, 2);
				}
			}
		}
		// 아래층으로 내려가는 선
		for (const d of sc.downs) {
			const a = o.alpha * (o.byLayer ? upperAlphaAt(t) : 1);
			const p = tween(t, d.at, d.dur, ease.inOutCubic);
			if (a <= 0 || p <= 0) continue;
			ctx.globalAlpha = a;
			const x0 = PX[d.lc][d.e];
			const y0 = PY[d.lc][d.e];
			seg(
				x0,
				y0,
				lerp(x0, PX[d.lc - 1][d.e], p),
				lerp(y0, PY[d.lc - 1][d.e], p),
				C.cyan,
				2.5,
			);
		}
		// 지금 펼치는 점: 이 화면에서 지금 봐야 할 것 하나다
		if (o.showCur && sc.cur && sc.active) {
			const { lc, c, at } = sc.cur;
			ctx.globalAlpha = o.alpha;
			const x = PX[lc][c];
			const y = PY[lc][c];
			halo(
				x,
				y,
				ringR,
				C.accent,
				"lg",
				o.calm ? 0.8 : 0.7 + 0.3 * pulse(t - at) + flash(t, at),
			);
			ring(x, y, ringR, C.accent, 2.5);
		}
		ctx.globalAlpha = 1;
	}

	// 찾은 점: green 고리와 번호. at 에 나타나며 한 번 빛난다
	function drawFound(lc, id, t, at, alpha, color = C.green, place = [0, -1]) {
		const a = alpha * tween(t, at, 0.3);
		if (a <= 0) return;
		ctx.globalAlpha = a;
		const x = PX[lc][id];
		const y = PY[lc][id];
		halo(x, y, ringR, color, "md", 0.7 + flash(t, at));
		ring(x, y, ringR, color, 2.5);
		const off = ringR + 14;
		label(
			`#${id}`,
			x + place[0] * (off + 4),
			y + place[1] * off,
			color,
			place[0] < 0 ? "right" : place[0] > 0 ? "left" : "center",
			SMALL_BOLD,
		);
		ctx.globalAlpha = 1;
	}

	// query 점: blue. 이름은 왼쪽에 둔다
	function drawQuery(xy, t, at, alpha, name, k = 0.6) {
		const a = alpha * tween(t, at, 0.3);
		if (a <= 0) return;
		ctx.globalAlpha = a;
		halo(xy[0], xy[1], dotR + 1.5, C.blue, "sm", k + flash(t, at));
		dot(xy[0], xy[1], dotR + 1.5, C.blue);
		if (name) label(name, xy[0] - dotR - 9, xy[1], C.blue, "right", SMALL_BOLD);
		ctx.globalAlpha = 1;
	}

	// ───────── seek ─────────

	const fadeOut = (t, at) => 1 - tween(t, at, MO.exit, ease.inCubic);
	const Q_PLANE = planeOf(demo.q);
	const NEW_PLANE = plane[last];
	const EX_PLANE = planeOf(example.q);

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		// t 까지 일어난 일
		const st = {
			brute: bruteCount(t),
			greedy: scan(tlGreedy, t),
			search: scan(tlSearch, t),
			insUpper: scan(tlInsUpper, t),
			ins: [scan(tlIns[0], t), scan(tlIns[1], t)],
			low: scan(tlLow, t),
			high: scan(tlHigh, t),
		};
		frame.update(t, { steps, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawCards(t, st);
		drawTop(t);
		drawRecap(t);
		code.update({
			reveal: revealAt(t),
			highlight: highlightAt(t),
			scroll: scrollAt(t),
			t,
			highlightAt: codeLineAt,
		});
		log.update(t, LOG);
		paint.clear();
		ctx.translate(PADC, PADC);
		drawScene(t, st);
		frame.setStatus(statusAt(t, st), t);
	}

	// 위 한 줄(범례)과 아래 한 줄(각주)
	function drawTop(t) {
		// 범례는 평면으로 query 를 찾는 단계(01 · 02 · 05)에만 있다
		const first = applyAppear(legend, t, TL.points, S.layers);
		if (!first.visible) applyAppear(legend, t, S.ef + 0.3, S.recap);
		applyAppear(legendUpper, t, S.ef + 0.3);
		applyAppear(note, t, TL.points, S.recap);
	}

	// 값 글자: 색 class 와 그 색의 빛. 회색 값은 빛나지 않는다
	function value(row, text, tone, k = 0) {
		put(row.value, "text", text);
		put(row.value, "class", `hn-row-value${tone ? ` hn-${tone}` : ""}`);
		put(
			row.value,
			"textShadow",
			tone ? glowShadow(tone, "sm", k) : glowShadow("fg", "sm", 0),
		);
	}
	const barTo = (row, count) =>
		put(row.bar, "width", `${num((count / N) * 100)}%`);

	function drawCards(t, st) {
		for (const [box, from, to] of BOXES) {
			applyAppear(box.el, t, from, to);
			for (const row of box.rows) applyAppear(row.row, t, row.at);
		}

		compareSlots.forEach((slot, k) => {
			if (slot) applyAppear(slot, t, BRUTE_END + 0.6, cardCompare.rows[k].at);
		});

		// 01 전부 재기
		const bruteDone = t >= BRUTE_END;
		let r = cardBrute.rows;
		value(r[0], String(N));
		value(r[1], `${st.brute}번`, "red", 0.5 + flash(t, BRUTE_END));
		value(r[2], `#${NEAREST.id}`, "green", 0.5 + flash(t, BRUTE_END));
		value(r[3], fix1(NEAREST.d));

		// 02 layer 0 만으로 greedy
		const g = st.greedy;
		const gDone = t >= tlGreedy.end;
		const gCur = g.cur ?? { c: entry, d: demo.greedy.events[0].d };
		r = cardGreedy.rows;
		value(
			r[0],
			`#${gCur.c}`,
			gDone ? "green" : "accent",
			0.5 + flash(t, tlGreedy.end),
		);
		value(r[1], fix1(gCur.d));
		value(r[2], `${hopsOf(g, 0)}번`);
		value(r[3], `${g.calls}번`, "yellow", 0.5 + flash(t, tlGreedy.end));

		// 03 층을 내려오는 탐색
		const s = st.search;
		const sDone = t >= tlSearch.end;
		r = cardSearch.rows;
		for (let lc = top; lc > 0; lc--) {
			value(r[top - lc], `hop ${hopsOf(s, lc)} · ${callsOf(s, lc)}번`);
		}
		value(r[top], `${callsOf(s, 0)}번`);
		value(
			r[top + 1],
			`${s.calls}번`,
			sDone ? "green" : null,
			0.5 + flash(t, tlSearch.end),
		);

		// 01~03 세 방법의 거리 계산 수
		r = cardCompare.rows;
		value(r[0], `${N}번`, "red", 0.5 + flash(t, BRUTE_END + 0.5));
		barTo(r[0], bruteDone ? N : 0);
		value(r[1], `${g.calls}번`, "yellow", 0.5 + flash(t, tlGreedy.end));
		barTo(r[1], g.calls);
		value(r[2], `${s.calls}번`, "green", 0.5 + flash(t, tlSearch.end));
		barTo(r[2], s.calls);

		// 04 삽입
		const chosenAt = (lc) =>
			PICKS[lc].filter((p) => p.by === null && t >= p.at).length;
		const lastPick = (lc) => PICKS[lc][slowOf(PICKS[lc]) - 1].at;
		r = cardInsert.rows;
		value(r[0], `#${last}`, "blue", 0.5 + flash(t, TL.mark));
		value(r[1], fix3(levelEv.u));
		value(r[2], String(levelEv.l), "blue", 0.5 + flash(t, TL.level + 0.5));
		value(
			r[3],
			`${INS[1].found.length} 중 ${chosenAt(1)}개`,
			"green",
			0.5 + flash(t, lastPick(1)),
		);
		value(
			r[4],
			`${SHRINK.from} → ${SHRINK.to}`,
			"red",
			0.5 + flash(t, SHRINK_AT + 0.2),
		);
		value(
			r[5],
			`${INS[0].found.length} 중 ${chosenAt(0)}개`,
			"green",
			0.5 + flash(t, lastPick(0)),
		);
		r = cardParam.rows;
		value(r[0], String(M));
		value(r[1], String(M0));
		value(r[2], String(EFC));
		value(r[3], fix3(ML));

		// 05 query 하나로 비교
		const lowDone = t >= tlLow.end;
		const highDone = t >= tlHigh.end;
		r = cardExample.rows;
		value(r[1], `#${EX.truth.id}`);
		value(
			r[0],
			lowDone ? `#${EX.low.id} ✗ · ${st.low.calls}번` : `${st.low.calls}번`,
			lowDone ? "red" : null,
			0.5 + flash(t, tlLow.end),
		);
		value(
			r[2],
			highDone ? `#${EX.high.id} ✓ · ${st.high.calls}번` : `${st.high.calls}번`,
			highDone ? "green" : null,
			0.5 + flash(t, tlHigh.end),
		);

		// 05 표: 줄이 차례로 나타나고, 03 에서 쓴 ef 의 줄이 green 으로 강조된다
		applyAppear(cardTable.el, t, S.ef + 0.3, S.recap);
		applyAppear(cardTable.head, t, S.ef + 0.3);
		applyAppear(cardTable.brute.row, t, cardTable.brute.at);
		cardTable.slots.forEach((slot, k) => {
			applyAppear(slot, t, cardTable.brute.at + 0.3, cardTable.rows[k].at);
		});
		for (const row of cardTable.rows) {
			applyAppear(row.row, t, row.at);
			const best = row.ef === EF && t >= TL.tableBest;
			for (const cell of row.cells) {
				put(cell, "color", best ? C.green : "");
				put(
					cell,
					"textShadow",
					glowShadow("green", "sm", best ? 0.5 + flash(t, TL.tableBest) : 0),
				);
			}
		}
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		for (let i = 0; i < recapItems.length; i++) {
			applyAppear(recapItems[i], t, recapAt(i));
		}
		applyAppear(cite, t, recapAt(recapItems.length));
		for (const m of recapMarks) {
			const tone =
				m.tone === "good" ? "green" : m.tone === "bad" ? "red" : null;
			put(
				m.el,
				"textShadow",
				tone
					? glowShadow(
							tone,
							"sm",
							t >= recapAt(m.index) ? 0.5 + flash(t, recapMarkAt(m.index)) : 0,
						)
					: "",
			);
		}
	}

	// 지금 탐색하는 층 (쌓아서 볼 때 그 층의 평면이 강조된다). 없으면 -1
	function activeLayer(t, st) {
		if (t >= TL.descend && t < S.insert) return st.search.cur?.lc ?? top;
		if (t >= TL.insDescend && t < tlInsUpper.end)
			return st.insUpper.cur?.lc ?? top;
		if (t >= tlInsUpper.end && t < TL.flatten) return NEW_LEVEL;
		return -1;
	}

	function drawScene(t, st) {
		const scene = fadeOut(t, S.recap);
		if (scene <= 0) return;
		const tilt = tiltAt(t);
		const rise = riseAt(t);
		const upper = upperAlphaAt(t);
		dotR = lerp(DOT_R[0], DOT_R[1], tilt);
		ringR = lerp(RING_R[0], RING_R[1], tilt);
		for (let lc = 0; lc < LAYERS; lc++) {
			const stacked = lc === 0 ? STACK[0] : mixMap(STACK[0], STACK[lc], rise);
			const m = mixMap(FLAT_MAP, stacked, tilt);
			maps[lc] = m;
			for (const id of layerIds[lc]) {
				PX[lc][id] = m.a * plane[id][0] + m.b * plane[id][1] + m.c;
				PY[lc][id] = m.d * plane[id][1] + m.e;
			}
		}

		// 바탕: 아래층부터. 평면으로 볼 때는 layer 0 하나만 보인다
		const active = tilt > 0.5 ? activeLayer(t, st) : -1;
		activeNow = active;
		const linkShow = tween(t, TL.links, 0.8);
		for (let lc = 0; lc < LAYERS; lc++) {
			drawLayer(
				lc,
				t,
				scene * (lc === 0 ? 1 : upper),
				lc === active ? 1 : 0,
				linkShow,
			);
		}
		// 층 이름과 점 수: 쌓아서 볼 때는 층의 왼쪽 위 · 오른쪽 아래, 평면으로 돌아오면 위 한 줄로 옮겨 간다
		const names = tween(t, TL.rise, 0.4) * fadeOut(t, S.ef) * scene;
		if (names > 0) {
			for (let lc = 0; lc < LAYERS; lc++) {
				ctx.globalAlpha = names * (lc === 0 ? 1 : upper);
				const yTop = lerp(TOP_H / 2, maps[lc].e + SMALL * 0.6, tilt);
				const yBottom = lerp(
					TOP_H / 2,
					maps[lc].e + STACK[lc].h - SMALL * 0.6,
					tilt,
				);
				label(`layer ${lc}`, 0, yTop, lc === active ? C.indigo : C.dim);
				label(
					`점 ${COUNTS[lc] - (missing(lc, t) ? 1 : 0)}개`,
					GW,
					yBottom,
					C.dim,
					"right",
				);
			}
			ctx.globalAlpha = 1;
		}

		if (t < S.greedy + MO.exit) drawProblem(t, scene);
		if (t >= S.greedy && t < S.layers + MO.exit) drawGreedy(t, st, scene);
		if (t >= S.layers && t < S.insert + MO.exit)
			drawLayers(t, st, scene, upper);
		if (t >= S.insert && t < S.ef + MO.exit) drawInsert(t, st, scene, upper);
		if (t >= S.ef) drawExample(t, st, scene);
	}

	// 01: query 에서 모든 점까지 거리를 잰다
	function drawProblem(t, scene) {
		const a = scene * fadeOut(t, S.greedy);
		const q = mapXY(maps[0], Q_PLANE);
		const X = PX[0];
		const Y = PY[0];
		const done = bruteCount(t);
		// 잰 점은 밝아지고, 재는 순간 query 와 이어진 선이 yellow 로 반짝인다
		ctx.globalAlpha = a;
		ctx.fillStyle = C.fg;
		ctx.beginPath();
		for (let id = 0; id < done; id++) {
			ctx.moveTo(X[id] + dotR, Y[id]);
			ctx.arc(X[id], Y[id], dotR, 0, TAU);
		}
		ctx.fill();
		const from = Math.max(0, done - Math.ceil(VISIT_FLASH / TL.bruteGap));
		for (let id = from; id < done; id++) {
			const k = 1 - (t - (TL.brute + id * TL.bruteGap)) / VISIT_FLASH;
			if (k <= 0) continue;
			ctx.globalAlpha = a * k;
			seg(q[0], q[1], X[id], Y[id], C.yellow, 1.5);
			ring(X[id], Y[id], dotR + 2 + 3 * (1 - k), C.yellow, 1.5);
		}
		drawQuery(q, t, TL.query, a, "q");
		drawFound(0, NEAREST.id, t, BRUTE_END, a);
	}

	// 02: layer 0 만으로 entry point 에서 greedy
	function drawGreedy(t, st, scene) {
		const a = scene * fadeOut(t, S.layers);
		const q = mapXY(maps[0], Q_PLANE);
		drawSearch(st.greedy, t, { alpha: a, showCur: true });
		drawQuery(q, t, 0, a, "q");
		// 출발하는 점
		const from = a * tween(t, TL.from, 0.3);
		if (from > 0) {
			ctx.globalAlpha = from;
			ring(PX[0][entry], PY[0][entry], ringR - 1, C.dim, 2);
			label(
				`출발 #${entry}`,
				PX[0][entry] + ringR + 8,
				PY[0][entry] - 2,
				C.dim,
			);
			ctx.globalAlpha = 1;
		}
		drawFound(0, GREEDY_FOUND, t, tlGreedy.end, a);
	}

	// 층마다 같은 자리에 놓인 표시(query · 새 점)를 잇는 선
	//   alphaOf(lc): 층 lc 와 그 아래층을 잇는 토막의 불투명도 (기본 1)
	function drawPillar(planeXY, alpha, color, alphaOf = null) {
		if (alpha <= 0) return;
		for (let lc = LAYERS - 1; lc > 0; lc--) {
			const a = alpha * 0.55 * (alphaOf ? alphaOf(lc) : 1);
			if (a <= 0) continue;
			ctx.globalAlpha = a;
			const p = mapXY(maps[lc], planeXY);
			const q = mapXY(maps[lc - 1], planeXY);
			seg(p[0], p[1], q[0], q[1], color, 1.5, [3, 5]);
		}
		ctx.globalAlpha = 1;
	}

	// 03: 맨 위층의 entry point 에서 내려온다
	function drawLayers(t, st, scene, upper) {
		const a = scene * fadeOut(t, S.insert);
		// query 는 모든 층의 같은 자리에 있다
		drawPillar(Q_PLANE, a * upper, C.blue);
		for (let lc = LAYERS - 1; lc >= 0; lc--) {
			drawQuery(
				mapXY(maps[lc], Q_PLANE),
				t,
				0,
				a * (lc === 0 ? 1 : upper),
				lc === top ? "q" : null,
			);
		}
		drawEntry(t, a * upper);
		drawSearch(st.search, t, {
			alpha: a,
			byLayer: true,
			showCur: true,
			ringOf: (lc) => (lc === 0 ? C.yellow : null),
		});
		drawFound(0, SEARCH_FOUND, t, tlSearch.end + 0.2, a, C.green, [0.9, -1.1]);
	}

	// 맨 위층의 entry point 이름표
	function drawEntry(t, alpha) {
		const a = alpha * tween(t, TL.entry, 0.4);
		if (a <= 0) return;
		ctx.globalAlpha = a;
		const x = PX[top][entry];
		const y = PY[top][entry];
		ring(x, y, ringR - 1, C.dim, 2);
		label("entry point", x - ringR - 6, y - 2, C.dim, "right");
		ctx.globalAlpha = 1;
	}

	// 04: 마지막 점을 뺐다가 다시 넣는다
	function drawInsert(t, st, scene, upper) {
		const a = scene * fadeOut(t, S.ef);
		const flat = tween(t, TL.flatten + 0.3, 0.6); // 평면으로 돌아왔는가
		// 새 점의 자리. 층을 뽑기 전에는 모든 층에 빈 고리, 뽑은 뒤에는 놓일 층(0..l)에 blue 점이다
		const marked = tween(t, TL.mark, 0.3) * (1 - tween(t, TL.remove, 0.5));
		const pillar = tween(t, TL.pillar, 0.4);
		const leveled = t >= TL.level;
		// l 이 정해지면 그보다 위층의 빈 고리 · 이름표 · 잇는 선은 지운다 (새 점은 그 층에 놓이지 않는다)
		const above = 1 - tween(t, TL.level, 0.4);
		drawPillar(NEW_PLANE, a * upper * pillar, C.blue, (lc) =>
			lc > NEW_LEVEL ? above : 1,
		);
		for (let lc = LAYERS - 1; lc >= 0; lc--) {
			const la = a * (lc === 0 ? 1 : upper);
			const p = mapXY(maps[lc], NEW_PLANE);
			const lives = lc <= NEW_LEVEL;
			// 지우기 전: 마지막 점을 blue 고리로 짚는다
			if (lives && marked > 0) {
				ctx.globalAlpha = la * marked;
				halo(p[0], p[1], ringR, C.blue, "md", 0.6 + flash(t, TL.mark));
				ring(p[0], p[1], ringR, C.blue, 2.5);
			}
			if (pillar <= 0) continue;
			if (lives && leveled) {
				drawQuery(p, t, TL.level, la, null, 0.5);
				ctx.globalAlpha = la;
				ring(p[0], p[1], ringR, C.blue, 2);
			} else {
				const k = la * pillar * (lives ? 1 : above);
				if (k <= 0) continue;
				ctx.globalAlpha = k;
				ring(p[0], p[1], dotR + 1.5, C.blue, 1.5, [3, 3]);
			}
		}
		// 이름표: 지우기 전에는 layer l 의 점 옆, 다시 넣을 때는 맨 위 표시 옆, l 이 정해지면 layer l 의 점 옆,
		// 평면으로 돌아오면 layer 0 의 점 옆
		const nameOf = (lc, alpha) => {
			if (alpha <= 0) return;
			const p = mapXY(maps[lc], NEW_PLANE);
			ctx.globalAlpha = alpha;
			label(
				`#${last}`,
				p[0] - ringR - 6,
				p[1] - 2,
				C.blue,
				"right",
				SMALL_BOLD,
			);
		};
		// 후보를 찾기 시작하면 그 자리에 후보 고리가 몰리므로 지운다 (값은 오른쪽 상자에 남는다)
		const settled =
			tween(t, TL.level, 0.3) * (1 - tween(t, TL.found1 - 0.4, 0.3));
		nameOf(NEW_LEVEL, a * upper * marked);
		nameOf(top, a * upper * pillar * (top > NEW_LEVEL ? above : 0));
		nameOf(NEW_LEVEL, a * upper * settled);
		// 평면에서는 후보를 찾기 시작하면 이름표 자리에 후보 고리가 몰리므로 그 전에 지운다
		nameOf(0, a * pillar * flat * (1 - tween(t, TL.found0 - 0.3, 0.3)));
		if (leveled) {
			const p = mapXY(maps[NEW_LEVEL], NEW_PLANE);
			ctx.globalAlpha = a * upper * settled;
			label(
				`l = ${NEW_LEVEL}`,
				p[0] + ringR + 8,
				p[1] - 2,
				C.blue,
				"left",
				SMALL_BOLD,
			);
		}
		ctx.globalAlpha = 1;
		drawEntry(t, a * upper * (1 - tween(t, tlInsUpper.end, 0.4)));

		// l 보다 위층: greedy 로 내려온다
		drawSearch(st.insUpper, t, {
			alpha: a * (1 - tween(t, TL.pick1 - 0.4, 0.4)),
			byLayer: true,
			showCur: true,
		});
		// l 층부터: 후보를 찾고, 가까운 순서로 보며 이웃을 고르고, link 를 잇는다
		for (const lc of [NEW_LEVEL, 0]) {
			if (t < tlIns[lc].start - 0.1) continue;
			const la = a * (lc === 0 ? 1 : upper);
			const picks = pickOf[lc];
			drawSearch(st.ins[lc], t, {
				alpha: la,
				showCur: true,
				calm: true,
				// link 를 잇기 시작하면 탐색이 지나간 길은 물러난다: 이 층에서 남는 결과는 새 link 다
				pathAlpha: 1 - 0.75 * tween(t, JOIN[lc], 0.4),
				// 후보: 아직 보지 않았으면 yellow, 골랐으면 green, 건너뛰었으면 고리를 지운다 (✗ 를 따로 그린다)
				ringOf: (_, id) => {
					const p = picks.get(id);
					if (!p || t < p.at) return C.yellow;
					return p.by === null ? C.green : null;
				},
			});
			drawPicks(lc, t, la);
			drawJoined(lc, t, la);
		}
		// 이웃을 다시 고른 점: 끊기는 link 가 red 인 동안 이름을 적는다 (이웃 수는 오른쪽 상자에 적는다)
		const cut =
			tween(t, SHRINK_AT, 0.25) * (1 - tween(t, SHRINK_END + 0.6, 0.4));
		if (cut > 0) {
			ctx.globalAlpha = a * upper * cut;
			const x = PX[NEW_LEVEL][SHRINK.id];
			const y = PY[NEW_LEVEL][SHRINK.id];
			halo(x, y, ringR, C.red, "md", 0.6 + flash(t, SHRINK_AT));
			ring(x, y, ringR, C.red, 2.5);
			label(`#${SHRINK.id}`, x + ringR + 8, y - 2, C.red, "left", SMALL_BOLD);
			ctx.globalAlpha = 1;
		}
	}

	// 이웃 고르기: 지금 보는 후보(accent), 건너뛴 후보의 ✗ 와 그 후보를 막은 이웃으로 가는 red 선
	function drawPicks(lc, t, alpha) {
		const X = PX[lc];
		const Y = PY[lc];
		for (const p of PICKS[lc]) {
			if (t < p.at) break;
			if (p.by === null) continue;
			ctx.globalAlpha = alpha;
			cross(X[p.e], Y[p.e], dotR + 1.5, C.red);
			const k = 1 - tween(t, p.at, Math.max(0.5, p.dur));
			if (k > 0) {
				ctx.globalAlpha = alpha * k;
				seg(X[p.e], Y[p.e], X[p.by], Y[p.by], C.red, 2);
			}
		}
		const now = PICKS[lc][lastIndexWhere(PICKS[lc], (p) => t >= p.at)];
		if (now && t < now.at + now.dur) {
			ctx.globalAlpha = alpha;
			halo(
				X[now.e],
				Y[now.e],
				ringR + 2,
				C.accent,
				"lg",
				0.7 + flash(t, now.at),
			);
			ring(X[now.e], Y[now.e], ringR + 2, C.accent, 2.5);
		}
		ctx.globalAlpha = 1;
	}

	// 새로 이은 link: 탐색 경로와 후보 고리를 다 그린 뒤 그 위에 green 으로 한 번 더 그린다.
	// drawLayer 의 link 는 같은 선분을 지나는 cyan 길 아래에 깔려서, 이은 결과가 읽히지 않는다.
	// 점과 고리는 덮지 않도록 시작점을 고리 반지름만큼 들인다
	function drawJoined(lc, t, alpha) {
		if (alpha <= 0 || t < JOIN[lc]) return;
		const X = PX[lc];
		const Y = PY[lc];
		ctx.strokeStyle = C.green;
		ctx.lineWidth = 3;
		ctx.lineCap = "round";
		for (const l of GRAPH[lc].added) {
			const k = tween(t, l.at, 0.25);
			if (k <= 0) continue;
			const dx = (X[l.b] - X[l.a]) / 2;
			const dy = (Y[l.b] - Y[l.a]) / 2;
			const len = Math.hypot(dx, dy);
			const inset = ringR + 1.5;
			if (len <= inset) continue;
			ctx.globalAlpha = alpha * k;
			ctx.beginPath();
			ctx.moveTo(X[l.a] + (dx * inset) / len, Y[l.a] + (dy * inset) / len);
			ctx.lineTo(X[l.a] + dx, Y[l.a] + dy);
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
	}

	// 05: query 하나를 ef = 1 과 ef = 4 로 찾는다
	function drawExample(t, st, scene) {
		const q = mapXY(maps[0], EX_PLANE);
		// ef = 1: 위층의 길은 점선이다. 멈춘 점은 red, 놓친 점(진짜 가장 가까운 점)은 green 점선 고리다
		const low = scene * fadeOut(t, TL.exHigh - 0.4);
		if (low > 0) {
			drawSearch(st.low, t, {
				alpha: low,
				dashUpper: true,
				showCur: true,
			});
			drawFound(0, EX.low.id, t, tlLow.end, low, C.red, [1, 0]);
			const miss = low * tween(t, EX_MISS, 0.3);
			if (miss > 0) {
				ctx.globalAlpha = miss;
				const x = PX[0][EX.truth.id];
				const y = PY[0][EX.truth.id];
				ring(x, y, ringR, C.green, 2, [4, 3]);
				label(
					`#${EX.truth.id}`,
					x - ringR - 6,
					y + 4,
					C.green,
					"right",
					SMALL_BOLD,
				);
				ctx.globalAlpha = 1;
			}
		}
		// ef = 4: 후보 넷을 들고 간다
		if (t >= TL.exHigh) {
			drawSearch(st.high, t, {
				alpha: scene,
				dashUpper: true,
				showCur: true,
				ringOf: (lc) => (lc === 0 ? C.yellow : null),
			});
			drawFound(0, EX.high.id, t, tlHigh.end, scene, C.green, [-1, 0.3]);
		}
		drawQuery(q, t, TL.exQuery, scene, null);
		const name = scene * tween(t, TL.exQuery, 0.3);
		if (name > 0) {
			ctx.globalAlpha = name;
			// query 바로 위에는 후보 고리가 놓이므로 이름표를 오른쪽 위로 비켜 둔다
			label(
				"q",
				q[0] + ringR + 10,
				q[1] - ringR - 6,
				C.blue,
				"center",
				SMALL_BOLD,
			);
			ctx.globalAlpha = 1;
		}
	}

	function statusAt(t, st) {
		const { step } = stepAt(steps, t);
		let ef = { label: "ef", value: "-" };
		let calls = { value: "-" };
		if (step.id === "problem") {
			if (t >= TL.brute) {
				calls = { value: String(st.brute), tone: "bad", changedAt: BRUTE_END };
			}
		} else if (step.id === "greedy") {
			ef = { label: "ef", value: "1" };
			if (t >= TL.greedy) {
				calls = {
					value: String(st.greedy.calls),
					tone: "warn",
					changedAt: tlGreedy.end,
				};
			}
		} else if (step.id === "layers") {
			ef = { label: "ef", value: t >= TL.base ? String(EF) : "1" };
			if (t >= TL.descend) {
				calls = {
					value: String(st.search.calls),
					tone: "good",
					changedAt: tlSearch.end,
				};
			}
		} else if (step.id === "insert") {
			ef =
				t >= TL.found1
					? { label: "efConstruction", value: String(EFC) }
					: { label: "ef", value: t >= TL.insDescend ? "1" : "-" };
		} else if (step.id === "ef") {
			if (t >= TL.exHigh) {
				ef = { label: "ef", value: String(EF) };
				// 05 의 색은 결과다: 찾았는지 놓쳤는지는 탐색이 끝나야 알므로 그때 칠한다
				calls = {
					value: String(st.high.calls),
					tone: t >= tlHigh.end ? "good" : undefined,
					changedAt: tlHigh.end,
				};
			} else if (t >= TL.exLow) {
				ef = { label: "ef", value: "1" };
				calls = {
					value: String(st.low.calls),
					tone: t >= tlLow.end ? "bad" : undefined,
					changedAt: tlLow.end,
				};
			}
		}
		return [
			{ label: "vectors", value: String(N - (missing(0, t) ? 1 : 0)) },
			{
				label: "layers",
				value: t >= TL.rise ? String(LAYERS) : "-",
			},
			{ label: "M", value: t >= TL.links ? String(M) : "-" },
			ef,
			{ label: "거리 계산", ...calls },
		];
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다. 시각은 그 장면 연출이 쓰는 값 그대로다.
	// 되풀이되는 사건(점 200개, hop, 후보)은 처음이나 끝에만 달아, 어느 1초에도 단계 소리를 포함해 2개를 넘지 않게 한다
	const firstMark = (tone) => recapMarks.find((m) => m.tone === tone).index;
	const firstPick = (lc, chosen) =>
		PICKS[lc].find((p) => (p.by === null) === chosen).at;
	const cues = [
		// 01: 점이 나타나기 시작하고, query 가 blue 로 켜지고, 전부 재기 시작하고(yellow 반짝임), 가장 가까운 점이 green 으로
		// 빛나고, "거리 계산 수" 의 전부 재기 줄이 red 로 빛난다
		{ t: TL.points, id: "pop", gain: 0.6 },
		{ t: TL.query, id: "pop" },
		{ t: TL.brute, id: "tick" },
		{ t: BRUTE_END, id: "ok" },
		{ t: BRUTE_END + 0.5, id: "err", gain: 0.6 },
		// 02: link 가 나타나고, entry point 를 펼치기 시작하고(accent 고리), 첫 hop 의 cyan 길이 뻗고, 찾은 점이 green 으로 빛난다
		{ t: TL.links, id: "pop", gain: 0.5 },
		{ t: TL.greedy, id: "tick" },
		{ t: TL.greedy + 0.2 + TL.greedyHop, id: "move", gain: 0.7 },
		{ t: tlGreedy.end, id: "ok" },
		// 03: 평면이 기울고, 위층이 떠오르고, entry point 에서 탐색이 시작하고(accent 고리), 층을 내려가는 cyan 선이 두 번 뻗고,
		// layer 0 에서 후보 고리(yellow)가 켜지고, 찾은 점이 green 으로 빛난다
		{ t: TL.tilt, id: "move", gain: 0.6 },
		{ t: TL.rise, id: "pop" },
		{ t: TL.descend, id: "tick" },
		{ t: searchDowns[0], id: "move" },
		{ t: searchDowns[1], id: "move" },
		{ t: TL.base, id: "tick" },
		{ t: tlSearch.end + 0.2, id: "ok" },
		// 04: 마지막 점이 blue 고리로 짚이고, 새 점의 자리가 나타나고, 뽑은 층이 blue 로 빛나고, 위층 탐색이 시작하고,
		// layer 1 로 내려가는 선이 뻗고, 첫 이웃이 green 으로 골라지고, 첫 후보가 red ✗ 로 건너뛰어지고, 첫 link 가 green 으로
		// 이어지고, #44 의 link 가 red 로 끊기고, 평면으로 돌아오고, layer 0 의 첫 이웃이 골라지고, layer 0 의 link 가 이어진다
		{ t: TL.mark, id: "tick" },
		{ t: TL.pillar, id: "pop" },
		{ t: TL.level + 0.5, id: "tick" },
		{ t: TL.insDescend, id: "tick", gain: 0.6 },
		{ t: insDown.at, id: "move" },
		{ t: firstPick(1, true), id: "ok", gain: 0.8 },
		{ t: firstPick(1, false), id: "err", gain: 0.7 },
		{ t: TL.link1, id: "pop" },
		{ t: SHRINK_AT, id: "err" },
		{ t: TL.flatten, id: "move", gain: 0.6 },
		{ t: firstPick(0, true), id: "ok", gain: 0.6 },
		{ t: TL.link0, id: "pop", gain: 0.7 },
		// 05: query 가 blue 로 켜지고, ef 1 탐색이 시작하고, 멈춘 점이 red 로 빛나고, ef 4 탐색이 시작하고, 찾은 점이 green 으로
		// 빛나고, 표의 첫 줄이 나타나고, ef 4 줄이 green 으로 빛난다
		{ t: TL.exQuery, id: "pop" },
		{ t: TL.exLow, id: "tick" },
		{ t: tlLow.end, id: "err" },
		{ t: TL.exHigh, id: "tick" },
		{ t: tlHigh.end, id: "ok" },
		{ t: TL.table, id: "pop", gain: 0.6 },
		{ t: TL.tableBest, id: "ok", gain: 0.8 },
		// 06: 장점(+, green) 첫 줄과 한계(−, red) 첫 줄의 기호가 빛난다
		{ t: recapMarkAt(firstMark("good")), id: "ok", gain: 0.8 },
		{ t: recapMarkAt(firstMark("bad")), id: "err", gain: 0.8 },
	].sort((a, b) => a.t - b.t);

	const ready = loadFonts([
		steps,
		CAPTIONS,
		RECAP,
		CODE,
		LOG,
		mountEl.textContent,
		// canvas 에만 그리는 글자와 seek 가 바꿔 쓰는 글자
		"q # layer 0123456789 점 개 번 중 entry point 출발 이웃 l = → ✗ ✓ · - efConstruction",
	]).then(layoutRecap);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
