/*
 * Consistent Hashing 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). key 100개와 node 의 hash, 담당 node, 옮겨진 key 는 createStage 때 model.js 로 모두 계산해
 * 두고 (hash 는 MurmurHash3 x86 32bit), seek(t) 는 "t 에 key 마다 담당이 누구인가" 를 조회해 그리기만 한다.
 * 자막 · 오른쪽 상자 · 로그 · 상태 줄의 숫자는 전부 그 조회 결과이거나 model 의 값이다 (직접 적은 숫자가 없다).
 * seek 가 건드리는 속성은 매번 전부 다시 쓰고, canvas 는 매번 지우고 다시 그린다.
 *
 * 색: node 는 뜻이 정해지지 않은 토큰(violet · pink · orange · indigo)과 회색으로 구분하고 이름 글자를 늘 함께 쓴다
 * (아래 NODE_HUE). 의미색은 뜻대로만 쓴다: red 옮겨진 key · 장애 · 쏠림, green 그대로인 key · 찾은 node · 고른 결과,
 * blue lookup 하는 key(입력), cyan ring 위의 자리와 시계 방향 경로, accent 지금 보는 것(N, 새 node 가 가져갈 구간).
 * 새 node 의 상자는 accent 가 아니라 자기 식별 색으로 강조한다 (accent 는 D 의 orange 와 같은 색으로 보인다).
 * 상자(node 칸 머리 · node 이름표 · key 칸 · 정보 상자)의 테두리와 배경색은 kit 의 박스 규칙(.xk-box · putBox · drawBox)을 쓴다.
 */
import {
	applyAppear,
	clamp,
	createCodePane,
	createFrame,
	createLog,
	drawBox,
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
	putBox,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	buildEvents,
	buildModel,
	DEAD_ID,
	degOf,
	HASH_NAME,
	hex,
	KEY_COUNT,
	keyName,
	NEW_ID,
	NODE_IDS,
	nodeName,
	pointName,
	SPACE,
	VNODES,
} from "./model.js";

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 시각을 잡았다
const DURATION = 90;

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각)
const S = { mod: 0, ring: 15, add: 36, fail: 50.4, vnode: 60.4, recap: 80 };

// 연출 시각표 (초)
const TL = {
	sideIn: 0.3,
	// 01 나머지 방식
	formula: 0.2,
	heads: 0.5,
	chips: 0.8,
	chipGap: 0.012,
	log1: 2.4,
	n5: 5.6,
	fly: 9.2,
	flyGap: 0.014,
	flyDur: 0.8,
	// 02 hash ring
	ringDur: 1,
	zero: 15.9,
	code2: 19.6,
	nodes: 19.8,
	nodeGap: 0.4,
	log3: 21.3,
	keys: 21.6,
	keyGap: 0.012,
	code3: 23,
	demo: 24.4,
	path: 25.6,
	pathDur: 1.4,
	demoOut: 29.4,
	own: 29.8,
	ownDur: 1.4,
	// 03 node 추가
	rows5: 36.2,
	eIn: 36.5,
	arcHint: 40.3,
	add: 40.8,
	addDur: 1.2,
	mean: 45.8,
	// 04 node 장애
	fail: 50.9,
	failSweep: 52.2,
	failDur: 1.6,
	stay: 56.2,
	// 05 virtual node
	share: 61,
	skew: 65.4,
	vIn: 69.9,
	vGap: 0.16,
	vSweep: 0.3,
	// 06 정리
	recapIn: 80.3,
};
// 01: 마지막 칸이 새 자리에 닿는 시각
const FLY_END = TL.fly + (KEY_COUNT - 1) * TL.flyGap + TL.flyDur;
// 02: lookup 경로가 node 에 닿는 시각, 구간 색이 다 칠해지는 시각
const FOUND = TL.path + TL.pathDur;
const OWN_END = TL.own + TL.ownDur;
const ADD_END = TL.add + TL.addDur;
const FAIL_END = TL.failSweep + TL.failDur;

// side 폭: 가장 긴 코드 줄(40자)에 줄 번호 칸 · 창 안쪽 여백 · 테두리를 더한 값(약 596) + 오른쪽 여유
const SIDE_W = 620;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 그 색을 낮춘 테두리만 보인다.
// 상태 색(green · red)은 종류 색으로 쓰지 않고 강조될 때의 색(hot)으로만 쓴다. accent 는 상자에 쓰지 않는다.
//   card: 오른쪽 열의 정보 상자. 종류가 따로 없어 회색이다
//   key:  01 의 key 칸. 100개가 줄지어 나오고 옮겨지면 red 상태가 되므로 회색이다 (종류 색과 상태 색이 다투지 않게)
const KIND = { card: "dim", key: "dim" };
// node 의 식별 색 (theme 색 이름). node 다섯은 같은 종류지만, 이 편은 "어느 key 를 어느 node 가 맡는가" 를 색으로
// 보여 주므로 node 마다 색이 달라야 한다. ring 의 구간 띠 · key 점 · 막대 · 이름 글자와 node 상자의 테두리가 같이 쓴다.
// 뜻이 정해지지 않은 네 색만 쓰고, 장애로 빠지는 C 는 회색이다 (색을 쓰는 것은 넷).
//   옮겨진 key(red 고리)를 받는 A · E 는 red 와 먼 violet · indigo, red 상태가 되지 않는 B · D 가 pink · orange 다.
//   E 를 놓은 뒤에는 구간이 A-E-B-D 순으로 맞닿아 가까운 색인 violet 과 pink 사이에 indigo 가 낀다. E 를 놓기 전
//   (02 전체와 03 에서 E 구간이 칠해지기 전)에는 A 구간과 B 구간이 138° 에서 맞닿고, "node 별 key 수" 의 A · B 줄과
//   01 의 A · B 열은 늘 이웃한다.
//   kit 박스 규칙 "violet 과 pink 를 이웃한 종류에 쓰지 않는다" 의 예외다: 이름 글자(A · B)가 늘 함께 보이고 평소 테두리가 ΔE 16.8 로 갈린다
const NODE_HUE = { A: "violet", B: "pink", C: "fg", D: "orange", E: "indigo" };
// node 상자의 종류 색: 식별 색 그대로. 회색 node 는 kit 의 기본 회색(dim)이다
const nodeKind = (id) => (NODE_HUE[id] === "fg" ? "dim" : NODE_HUE[id]);
// 요소 상자의 class. 회색은 종류 색 class 가 없다
const boxClass = (kind) =>
	kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`;

// ring.py: 화면의 계산과 같은 일을 하는 코드. 줄 번호(0부터)는 아래 CODE_MARKS 가 쓴다.
// hash 는 Python 내장 hash 가 아니라 MurmurHash3 임이 코드에 보이게 둘째 줄에서 이름을 다시 붙인다
// (murmur3 의 구현은 화면에 싣지 않는다. 그 함수만 주면 이 15줄이 그대로 돌고 화면의 숫자가 나온다)
const CODE = [
	"from bisect import bisect_left",
	`hash = murmur3  # ${HASH_NAME}`,
	"def lookup_mod(key, nodes):",
	"    return nodes[hash(key) % len(nodes)]",
	"ring = {}  # ring 위의 점: hash → node",
	"def add(node, points=1):",
	"    for i in range(points):",
	'        ring[hash(f"{node}#{i}")] = node',
	"def lookup(key):",
	"    hs = sorted(ring)",
	"    i = bisect_left(hs, hash(key))",
	"    return ring[hs[i % len(hs)]]",
	"def remove(node, points=1):",
	"    for i in range(points):",
	'        del ring[hash(f"{node}#{i}")]',
];
// 코드 한 글자를 치는 시간. 줄이 장면보다 먼저 다 나오도록 kit 의 기본 타이핑(motion.type)보다 빠르게 친다
const TYPE = 0.02;

// ── main 배치 (스테이지 px. main 왼쪽 위가 원점)
const PADC = 20; // canvas 를 main 보다 사방으로 이만큼 넓게 둔다 (가장자리 요소의 빛이 잘리지 않게)
// 01: 위 한 줄(식) · node 칸 머리 · key 칸 · 범례
const TOP_H = 48;
const HEAD_Y = 62;
const HEAD_H = 40;
const GRID_Y = 114;
const LEGEND_H = 36;
const COL_GAP = 16;
const CHIP_W = 64;
const CHIP_MIN_GAP = 6;
// 02~05: ring
const R = 240; // ring 반지름
const RING_OUT = 62; // ring 바깥으로 나가는 요소(이름표, 바깥 글자 줄)의 최대 거리
const BAND_W = 10; // 담당 구간 띠의 두께
const BAND_MIX = 0.42; // 띠 색: 바탕에 node 색을 이만큼 섞는다
const KEY_R = 5;
const LIFT = 12; // 옮겨진 key 가 ring 바깥으로 떠오르는 거리
const TICK = 11; // 점의 눈금이 ring 안팎으로 나가는 길이 (key 점에 가려도 양 끝이 보이는 길이)
const MARK_AT = 34; // node 이름표(원)의 중심: ring 에서 바깥으로
const MARK_R = 16;
// virtual node 의 이름 글자가 서는 줄 (ring 반지름 기준). 가까운 점끼리 겹치면 다음 줄로 보낸다
const LETTER_ROWS = [27, -27, 50];
const LETTER_GAP = 21; // 같은 줄의 두 글자 사이 최소 거리
const TAU = Math.PI * 2;

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
// 정수면 그대로, 아니면 소수 한 자리
const short = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function createStage(mountEl) {
	mountEl.classList.add("ch");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	// 요소 상자: 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET_X)가 얇은 테두리 때와 같다
	const BOX = theme.box;
	const PAD_X = SP.boxPadX - BOX.grow;
	const INSET_X = BOX.border + PAD_X;
	const FONT = theme.font.mono;
	const BODY = theme.size.body;
	const SMALL = theme.size.small;
	const LEAD = theme.leading;

	// ───────── 미리 계산: 모델 ─────────

	const model = buildModel();
	const { keys, mod, demo } = model;
	const events = buildEvents(model);
	const addEv = events.find((e) => e.kind === "add");
	const failEv = events.find((e) => e.kind === "fail");
	const ALIVE = model.failed.ids; // 장애 뒤에 남는 node
	const N4 = mod.before.ids.length;
	const N5 = mod.after.ids.length;
	// node 의 식별 색 값 (NODE_HUE 의 theme 색)
	const HUE = Object.fromEntries(NODE_IDS.map((id) => [id, C[NODE_HUE[id]]]));
	const deg = (h) => Math.round(degOf(h));
	const loadsText = (state) =>
		state.ids.map((id) => `${id} ${state.loads[id]}`).join(" · ");
	const byLoad = model.failed.ids
		.slice()
		.sort((a, b) => model.failed.loads[b] - model.failed.loads[a]);
	const SKEW_MAX = byLoad[0];
	const SKEW_MIN = byLoad[byLoad.length - 1];
	const pct = (x) => Math.round(x * 100);
	const ratio = (state) => (state.max / state.mean).toFixed(2);
	// E 가 가져가는 구간의 시작 점(E 의 앞 node)
	const ADD_PREV = model.added.ring.find((p) => p.h === addEv.from).id;

	// ───────── 화면 틀 ─────────

	const frame = createFrame(mountEl, {
		command: "explain consistent-hashing",
		title: "Consistent Hashing",
		side: true,
		sideWidth: SIDE_W,
		// side 는 ring.py 첫 줄이 쳐지기 시작할 때 나타난다. 그 전에는 빈 상자를 그리지 않는다
		sideAt: TL.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const END_MOD = S.ring + MO.exit; // 01 의 요소가 다 사라지고 ring 이 그려지기 시작하는 시각
	const END_RING = S.recap + MO.exit;

	// ───────── 미리 계산: 01 의 칸 ─────────

	// node 가 n 개일 때 칸 묶음의 폭과 한 줄에 놓는 칸 수
	const geoOf = (n) => {
		const w = (W - (n - 1) * COL_GAP) / n;
		const per = Math.floor((w + CHIP_MIN_GAP) / (CHIP_W + CHIP_MIN_GAP));
		return {
			w,
			per,
			gap: per > 1 ? (w - per * CHIP_W) / (per - 1) : 0,
			x: (c) => c * (w + COL_GAP),
		};
	};
	const geo4 = geoOf(N4);
	const geo5 = geoOf(N5);
	// 칸 묶음에 쌓이는 줄 수: node 4개일 때와, 5개로 좁아진 뒤(옮기기 전 · 옮긴 뒤 가운데 많은 쪽).
	// 줄 간격은 그 줄 수가 범례 위까지 꼭 차게 잡고, 묶음이 좁아질 때 칸 높이와 함께 줄어든다
	const rowsOf = (g, loads) =>
		Math.max(...Object.values(loads).map((n) => Math.ceil(n / g.per)));
	const GRID_H = H - LEGEND_H - 8 - GRID_Y;
	const PITCH4 = GRID_H / rowsOf(geo4, mod.before.loads);
	const PITCH5 =
		GRID_H /
		Math.max(rowsOf(geo5, mod.before.loads), rowsOf(geo5, mod.after.loads));
	const slot = (g, pitch, c, j) => ({
		x: g.x(c) + (j % g.per) * (CHIP_W + g.gap),
		y: GRID_Y + Math.floor(j / g.per) * pitch,
	});
	const colOf = Object.fromEntries(NODE_IDS.map((id, c) => [id, c]));
	// 같은 node 의 key 가운데 몇 번째인가 (key 번호 순)
	const rankIn = (owners) => {
		const seen = {};
		return owners.map((id) => {
			seen[id] = (seen[id] ?? -1) + 1;
			return seen[id];
		});
	};
	const rank4 = rankIn(mod.before.owners);
	const rank5 = rankIn(mod.after.owners);
	const chips = keys.map((k, i) => {
		const from = mod.before.owners[i];
		const to = mod.after.owners[i];
		return {
			no: String(k.no),
			from,
			to,
			moved: mod.moved[i],
			p4: slot(geo4, PITCH4, colOf[from], rank4[i]), // node 4개일 때의 자리
			p5: slot(geo5, PITCH5, colOf[from], rank4[i]), // 칸 묶음이 5개로 좁아진 뒤, 아직 옮기기 전
			p6: slot(geo5, PITCH5, colOf[to], rank5[i]), // 옮긴 뒤
			inAt: TL.chips + i * TL.chipGap,
			flyAt: TL.fly + i * TL.flyGap,
		};
	});
	// 칸의 담당은 날아가는 길의 가운데에서 바뀐다 (머리의 개수와 옮겨진 key 수가 이 시각에 바뀐다)
	const modTimes = chips
		.filter((c) => c.moved)
		.map((c) => c.flyAt + TL.flyDur / 2);

	// ───────── 미리 계산: ring ─────────

	const RCX = RING_OUT + R;
	const RCY = H / 2;
	const X0 = 2 * (R + RING_OUT) + 28; // 오른쪽 열의 왼쪽 끝
	const RW = W - X0;
	const rad = (h) => (h / SPACE) * TAU;
	// 각도 a(0 은 맨 위, 시계 방향)와 반지름 r 의 자리
	const polar = (a, r) => [RCX + r * Math.sin(a), RCY - r * Math.cos(a)];
	const keyA = keys.map((k) => rad(k.h));

	// ring 위의 점과 그 점이 나타나는 시각
	const points = [];
	model.base.ids.forEach((id, n) => {
		const p = model.base.ring.find((q) => q.id === id);
		points.push({ id, i: 0, h: p.h, bornAt: TL.nodes + n * TL.nodeGap });
	});
	points.push({ id: NEW_ID, i: 0, h: addEv.point.h, bornAt: TL.eIn });
	events
		.filter((e) => e.kind === "vnode")
		.forEach((e, n) => {
			points.push({
				id: e.id,
				i: e.point.i,
				h: e.point.h,
				bornAt: TL.vIn + n * TL.vGap,
			});
		});
	for (const p of points) p.a = rad(p.h);
	const pointKey = (id, i) => `${id}#${i}`;
	const pointOf = new Map(points.map((p) => [pointKey(p.id, p.i), p]));
	// 마지막 virtual node 의 구간까지 다 칠해지는 시각
	const V_DONE = points[points.length - 1].bornAt + 0.1 + TL.vSweep;

	// 사건마다 시각을 붙인다. 구간은 from 에서 시계 방향으로 dur 동안 칠해지고, 그 앞머리가 지나갈 때 key 의 담당이 바뀐다.
	// liftEnd: 옮겨진 key 를 ring 밖으로 띄워 두는 끝 시각 (node 추가 · 장애 때만)
	const timed = events.map((e) => {
		let start = bornAtOf(e) + 0.1;
		let dur = TL.vSweep;
		let liftEnd = null;
		if (e.kind === "own") {
			start = TL.own;
			dur = TL.ownDur;
		} else if (e.kind === "add") {
			start = TL.add;
			dur = TL.addDur;
			liftEnd = S.fail;
		} else if (e.kind === "fail") {
			start = TL.failSweep;
			dur = TL.failDur;
			liftEnd = S.vnode;
		}
		return {
			...e,
			start,
			dur,
			liftEnd,
			a0: rad(e.from),
			sweep: (e.span / SPACE) * TAU,
		};
	});
	function bornAtOf(e) {
		return pointOf.get(pointKey(e.point.id, e.point.i)).bornAt;
	}
	// key 마다 담당이 바뀌는 기록 [{ t, id, kind, liftEnd }] (t 오름차순)
	const history = keys.map(() => []);
	for (const e of timed) {
		for (const k of e.keys) {
			const list = history[k.index];
			const last = list.length ? list[list.length - 1].t : 0;
			list.push({
				t: Math.max(last, e.start + k.frac * e.dur),
				id: e.id,
				kind: e.kind,
				liftEnd: e.liftEnd,
			});
		}
	}
	const timesOf = (kind) =>
		history
			.flatMap((list) => list.filter((h) => h.kind === kind).map((h) => h.t))
			.sort((a, b) => a - b);
	const addTimes = timesOf("add");
	const failTimes = timesOf("fail");
	const failSet = new Set(failEv.keys.map((k) => k.index));
	const countUntil = (times, t) => {
		let n = 0;
		while (n < times.length && times[n] <= t) n++;
		return n;
	};

	// node 하나가 맡는 key 수의 최대값: 담당이 바뀌는 시각 순서대로 따라가며 본다 (구간을 칠하는 중간 과정 포함).
	// "node 별 key 수" 막대의 눈금이 이 값을 쓰므로 어느 시각에도 막대가 자리를 넘지 않는다
	const PEAK_LOAD = (() => {
		const running = Object.fromEntries(NODE_IDS.map((id) => [id, 0]));
		const changes = history
			.flatMap((list) =>
				list.map((h, n) => ({
					t: h.t,
					to: h.id,
					from: n > 0 ? list[n - 1].id : null,
				})),
			)
			.sort((a, b) => a.t - b.t);
		let peak = 0;
		for (let n = 0; n < changes.length; ) {
			// 같은 시각의 변화는 한꺼번에 적용한 뒤에 센다
			const at = changes[n].t;
			for (; n < changes.length && changes[n].t === at; n++) {
				if (changes[n].from) running[changes[n].from]--;
				running[changes[n].to]++;
			}
			peak = Math.max(peak, ...Object.values(running));
		}
		return peak;
	})();

	// t 의 상태: key 마다 지금 담당(cur)과 그 전 담당(prev), node 별 key 수, 옮겨진 key 수, ring 위의 점 수
	function stateAt(t) {
		const loads = Object.fromEntries(NODE_IDS.map((id) => [id, 0]));
		const key = history.map((list) => {
			for (let n = list.length - 1; n >= 0; n--) {
				if (t >= list[n].t) {
					loads[list[n].id]++;
					return { cur: list[n], prev: n > 0 ? list[n - 1] : null };
				}
			}
			return { cur: null, prev: null };
		});
		let onRing = 0;
		for (const p of points) {
			if (t >= p.bornAt && !(p.id === DEAD_ID && t >= TL.fail)) onRing++;
		}
		return {
			key,
			loads,
			onRing,
			modMoved: countUntil(modTimes, t),
			addMoved: countUntil(addTimes, t),
			failMoved: countUntil(failTimes, t),
		};
	}

	// virtual node 이름 글자의 줄: 각도 순으로 보며, 이미 놓인 글자와 겹치지 않는 가장 앞 줄에 둔다
	const arcGap = (a, b) => {
		const d = Math.abs(a - b) % TAU;
		return Math.min(d, TAU - d);
	};
	const letterRow = new Map();
	{
		// 안쪽 줄에는 0° 눈금이 있으므로 그 자리를 미리 채워 둔다
		const placed = LETTER_ROWS.map((off) => (off < 0 ? [0] : []));
		for (const q of model.vnode.ring) {
			const a = rad(q.h);
			let row = LETTER_ROWS.length - 1;
			for (let l = 0; l < LETTER_ROWS.length; l++) {
				const r = R + LETTER_ROWS[l];
				if (placed[l].every((b) => arcGap(a, b) * r >= LETTER_GAP)) {
					row = l;
					break;
				}
			}
			placed[row].push(a);
			letterRow.set(pointKey(q.id, q.i), R + LETTER_ROWS[row]);
		}
	}

	// 장애 뒤(점 1개씩)의 구간과 그 비율: 05 에서 구간 크기를 글자로 보여 준다
	const shareLabels = model.failed.ring.map((p, k, ring) => {
		const prev = ring[(k - 1 + ring.length) % ring.length];
		const span = (p.h - prev.h + SPACE) % SPACE;
		return {
			id: p.id,
			a: rad(prev.h) + ((span / SPACE) * TAU) / 2,
			text: `${p.id} ${pct(model.failed.shares[p.id])}%`,
		};
	});

	// ───────── DOM: main ─────────

	const main = frame.main;
	const paint = setupCanvas(main, {
		x: -PADC,
		y: -PADC,
		width: W + 2 * PADC,
		height: H + 2 * PADC,
		className: "ch-canvas",
	});
	const ctx = paint.ctx;

	// 01: 위 한 줄. 식과 N, 오른쪽 끝에 옮겨진 key 수
	const formula = node(main, "div", "ch-formula");
	formula.style.height = px(TOP_H);
	node(formula, "span", "ch-dim", "node = ");
	node(formula, "span", "ch-fg", "nodes[ hash(key) % N ]");
	node(formula, "span", "ch-dim", "   N = ");
	const formulaN = node(formula, "span", "ch-n ch-accent");
	const counter = node(main, "div", "ch-counter");
	counter.style.height = px(TOP_H);
	node(counter, "span", "ch-dim", "옮겨진 key ");
	const counterNum = node(counter, "span", "ch-counter-num ch-red");
	node(counter, "span", "ch-dim", ` / ${KEY_COUNT}`);
	// 아래 범례: 칸 읽는 법은 칸과 함께, 빨간 테두리의 뜻은 칸이 옮겨지기 시작할 때 나타난다
	const legend = node(main, "div", "ch-legend");
	legend.style.height = px(LEGEND_H);
	const legendKey = node(legend, "span", "ch-legend-item");
	node(legendKey, "span", `${boxClass(KIND.key)} ch-legend-mark`);
	node(legendKey, "span", "", `칸의 숫자 n = key "${keyName("n")}"`);
	const legendMoved = node(legend, "span", "ch-legend-item");
	node(
		legendMoved,
		"span",
		`${boxClass(KIND.key)} ch-legend-mark ch-legend-moved`,
	);
	node(legendMoved, "span", "", "빨간 테두리 = 담당 node 가 바뀐 key");

	// 02~05 오른쪽 열: 위는 단계마다 바뀌는 정보 상자(네 줄), 아래는 node 별 key 수.
	// 제목이 윗선에 얹히므로 상자는 제목이 위로 나온 만큼(TITLE_UP) 내려 둔다
	const TITLE_UP = (SMALL * LEAD) / 2;
	const INFO_Y = TITLE_UP;
	const INFO_H = 254;
	const LOADS_Y = INFO_Y + INFO_H + 24 + TITLE_UP;
	const LOADS_H = H - LOADS_Y;

	function boxAt(className, y, h, title) {
		const el = node(main, "div", `${boxClass(KIND.card)} ch-box ${className}`);
		Object.assign(el.style, {
			left: px(X0),
			top: px(y),
			width: px(RW),
			height: px(h),
		});
		const head = node(el, "div", "xk-pane-title");
		for (const [cls, text] of title) node(head, "span", cls, text);
		return el;
	}
	// node 이름표: node 상자다. 테두리는 식별 색(평소에는 kit 이 낮춘 색), 글자는 식별 색 그대로다
	function badge(parent, id) {
		const el = node(parent, "span", `${boxClass(nodeKind(id))} ch-badge`, id);
		el.style.color = HUE[id];
		return el;
	}
	// rows: [{ label | badge, value, tone, bar, afterTone, at }]. at 은 그 줄이 나타나는 시각
	function infoBox(name, title, rows) {
		const el = boxAt(`ch-info ch-info-${name}`, INFO_Y, INFO_H, title);
		return {
			el,
			rows: rows.map((r) => {
				const row = node(el, "div", "ch-row");
				const label = node(row, "span", "ch-row-label", r.label ?? "");
				if (r.badge) badge(label, r.badge);
				const track = node(row, "span", `ch-track${r.bar ? " has-bar" : ""}`);
				const bar = r.bar
					? node(track, "span", `ch-bar ch-bar-${r.bar}`)
					: null;
				const value = node(row, "span", "ch-row-value");
				const text = node(value, "span", r.tone ? `ch-${r.tone}` : "", r.value);
				const after = node(
					value,
					"span",
					r.afterTone ? `ch-${r.afterTone}` : "",
				);
				return { row, bar, text, after, tone: r.tone, at: r.at };
			}),
		};
	}

	// ring 위의 자리(각도)를 읽는 법: hash 값 범위를 넷으로 나눈 자리. ring 의 눈금과 같은 값이다
	const QUARTERS = [0, 1, 2, 3].map((q, n) => {
		const h = (q * SPACE) / 4;
		return { h, a: rad(h), text: `${deg(h)}°`, at: TL.zero + n * 0.3 };
	});
	const spaceBox = infoBox(
		"space",
		[
			["ch-fg", "ring 위의 자리"],
			["ch-dim", " = hash ÷ 2³² × 360°"],
		],
		QUARTERS.map((q) => ({
			label: `hash ${hex(q.h)}`,
			value: q.text,
			tone: "cyan",
			at: q.at,
		})),
	);
	const placeBox = infoBox(
		"place",
		[
			["ch-fg", "node 의 자리"],
			["ch-dim", ` · 예: hash("${pointName(model.base.ids[0], 0)}")`],
		],
		model.base.ids.map((id, n) => ({
			badge: id,
			value: `${hex(pointOf.get(pointKey(id, 0)).h)} → ${deg(pointOf.get(pointKey(id, 0)).h)}°`,
			at: TL.nodes + n * TL.nodeGap,
		})),
	);
	const lookupBox = infoBox(
		"lookup",
		[["ch-fg", `lookup("${demo.key.name}")`]],
		[
			{
				label: "key",
				value: `"${demo.key.name}"`,
				tone: "blue",
				at: TL.demo,
			},
			{ label: "hash(key)", value: hex(demo.key.h), at: TL.demo + 0.3 },
			{
				label: "ring 위의 자리",
				value: `${deg(demo.key.h)}°`,
				tone: "cyan",
				at: TL.demo + 0.6,
			},
			{
				label: "담당 node",
				value: `${demo.point.id} (${deg(demo.point.h)}°)`,
				tone: "green",
				at: FOUND,
			},
		],
	);
	const addBox = infoBox(
		"add",
		[
			["ch-fg", "node 가 늘 때 옮겨진 key"],
			["ch-dim", ` · ${KEY_COUNT}개 중`],
		],
		[
			{
				label: `mod N · ${N4} → ${N5}`,
				bar: "red",
				tone: "red",
				at: S.add + 0.6,
			},
			{
				label: `ring · ${NEW_ID} 추가`,
				bar: "red",
				tone: "red",
				at: TL.arcHint,
			},
			{
				label: "옮겨진 구간",
				value: `${deg(addEv.from)}° ~ ${deg(addEv.to)}°`,
				at: TL.arcHint + 0.15,
			},
			{
				label: "ring 평균 K/N",
				value: `${KEY_COUNT}/${N5} = ${short(model.expectAdd)}`,
				tone: "green",
				at: TL.mean,
			},
		],
	);
	const failBox = infoBox(
		"fail",
		[
			["ch-fg", `node ${DEAD_ID} 장애`],
			["ch-dim", ` · key ${KEY_COUNT}개 중`],
		],
		[
			{
				label: `${DEAD_ID} 가 맡던 key`,
				value: String(model.added.loads[DEAD_ID]),
				at: S.fail + 0.55,
			},
			{
				label: "옮겨진 key",
				bar: "red",
				tone: "red",
				at: TL.failSweep - 0.2,
			},
			{
				label: "그대로인 key",
				bar: "green",
				tone: "green",
				at: TL.failSweep - 0.05,
			},
			{ label: `${failEv.id} 의 key 수`, at: FAIL_END },
		],
	);
	const vnodeBox = infoBox(
		"vnode",
		[
			["ch-fg", "virtual node"],
			["ch-dim", " · node 하나가 놓는 점"],
		],
		[
			{
				label: "node 당 점",
				value: "1",
				afterTone: "accent",
				at: S.vnode + 0.5,
			},
			{
				label: "ring 위의 점",
				value: String(ALIVE.length),
				afterTone: "accent",
				at: S.vnode + 0.6,
			},
			{
				label: "최대 · 최소",
				value: `${model.failed.max} · ${model.failed.min}`,
				tone: "red",
				afterTone: "green",
				at: S.vnode + 0.7,
			},
			{
				label: "최대 / 평균",
				value: ratio(model.failed),
				tone: "red",
				afterTone: "green",
				at: S.vnode + 0.8,
			},
		],
	);
	// 정보 상자가 보이는 구간. 앞 상자가 다 사라진 뒤에 다음 상자가 같은 자리에 나타난다
	const BOXES = [
		[spaceBox, TL.zero - 0.1, TL.nodes - 0.45],
		[placeBox, TL.nodes - 0.1, TL.demo - 0.15],
		[lookupBox, TL.demo - 0.1, S.add + MO.exit],
		[addBox, S.add + 0.4, S.fail + MO.exit],
		[failBox, S.fail + 0.4, S.vnode + MO.exit],
		[vnodeBox, S.vnode + 0.4, END_RING],
	];

	// node 별 key 수. 막대 폭 전체는 LOAD_MAX 개다
	const loadsBox = boxAt("ch-loads", LOADS_Y, LOADS_H, [
		["ch-fg", "node 별 key 수"],
		["ch-dim", ` · key ${KEY_COUNT}개`],
	]);
	// 줄은 테두리 안쪽에서 LOADS_TOP 만큼 내려 시작한다. 테두리가 굵어진 만큼 빼서 바깥선 기준 자리는 얇은 테두리 때와 같다
	const LOADS_PAD_T = TITLE_UP + 6;
	const LOADS_TOP = LOADS_PAD_T - BOX.grow;
	const ROWS_H = LOADS_H - 2 * BOX.border - LOADS_TOP - (SP.boxPadY - BOX.grow);
	const TRACK_W = RW - 2 * INSET_X - 40 - 64 - 24;
	const LOAD_MAX = Math.ceil(PEAK_LOAD / 10) * 10;
	const barW = (count) => (count / LOAD_MAX) * TRACK_W;
	const loadRows = NODE_IDS.map((id) => {
		const row = node(loadsBox, "div", "ch-load");
		const mark = badge(row, id);
		const track = node(row, "span", "ch-load-track");
		const ghost = node(track, "span", "ch-load-ghost");
		const bar = node(track, "span", "ch-load-bar");
		bar.style.backgroundColor = HUE[id];
		const note = node(track, "span", "ch-load-note", "장애");
		const count = node(row, "span", "ch-load-num");
		return { id, row, mark, ghost, bar, note, count };
	});
	const meanLine = node(loadsBox, "div", "ch-mean");
	meanLine.style.left = px(PAD_X + 40 + 12 + barW(model.failed.mean));
	meanLine.style.top = px(LOADS_TOP);
	meanLine.style.height = px(ROWS_H);
	node(meanLine, "span", "ch-mean-label", `평균 ${short(model.failed.mean)}`);
	// 줄의 자리: node 가 4개 → 5개(E 추가) → 4개(C 장애 뒤)로 바뀔 때마다 높이를 다시 나눠 갖는다
	const ROW_ORDERS = [model.base.ids, NODE_IDS, ALIVE];
	const loadRowAt = (id, t) => {
		const u1 = tween(t, TL.rows5, MO.move, ease.inOutCubic);
		const u2 = tween(t, S.vnode, MO.move, ease.inOutCubic);
		const [ia, ib, ic] = ROW_ORDERS.map((order) => order.indexOf(id));
		const p4 = ROWS_H / N4;
		const p5 = ROWS_H / N5;
		const yb = ib * p5;
		const ya = ia >= 0 ? ia * p4 : yb;
		const yc = ic >= 0 ? ic * p4 : yb;
		return {
			y: lerp(lerp(ya, yb, u1), yc, u2),
			h: lerp(lerp(p4, p5, u1), p4, u2),
		};
	};

	// 06: 정리. 한 줄씩이고, 가장 긴 줄이 main 폭에 닿도록 묶음 전체를 키운다 (ready 때 잰다)
	const RECAP = [
		{
			title: "쓰이는 곳",
			mark: "·",
			tone: "use",
			items: [
				"Amazon Dynamo: ring 의 다음 node 들에 복제본도 둔다",
				"Apache Cassandra: node 마다 token 을 여러 개 줄 수 있다 (vnode)",
				"memcached client 용 ketama: node 마다 점 100~200개를 놓는다",
			],
		},
		{
			title: "장점",
			mark: "+",
			tone: "good",
			items: [
				"node 가 늘거나 줄어도 평균 K/N 개의 key 만 옮긴다",
				"점의 수를 달리해 node 마다 맡는 비중을 조절할 수 있다",
			],
		},
		{
			title: "한계",
			mark: "−",
			tone: "bad",
			items: [
				"점이 적으면 구간 크기가 고르지 않아 부하가 쏠리기 쉽다",
				"요청이 한 key 에 몰리면(hot key) 그 key 를 맡은 node 에 쏠린다",
			],
		},
	];
	const recapEl = node(main, "div", "ch-recap");
	const RECAP_LEAD = 1.5;
	recapEl.style.setProperty("--ch-recap-lead", String(RECAP_LEAD));
	const recapItems = [];
	const recapMarks = [];
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 기호가 빛나는 시각
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		recapItems.push(node(recapEl, "div", "ch-recap-title", group.title));
		for (const text of group.items) {
			const item = node(recapEl, "div", `ch-recap-item ch-recap-${group.tone}`);
			const mark = node(item, "span", "ch-recap-mark", group.mark);
			node(item, "span", "ch-recap-text", text);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}
	const nRecapItems = recapMarks.length;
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
				H / (recapFixed + recapGaps * MIN_GAP),
			),
		);
		const gap = (H / k - recapFixed) / recapGaps;
		put(recapEl, "width", px(W / k));
		put(recapEl, "height", px(H / k));
		put(recapEl, "scale", num(k));
		put(recapEl, "--ch-recap-gap", px(gap));
		put(recapEl, "--ch-recap-group-gap", px(gap * 2.5));
	}
	layoutRecap();

	// ───────── DOM: side ─────────

	// 위: ring.py. 아래: 계산 결과 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고,
	// 코드 창은 side 의 나머지를 kit fit 으로 채운다
	const TITLE_IN = TITLE_UP + SP.border;
	const LOG_ROWS = 5;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "ring.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "계산 결과" });

	// 코드 줄이 쳐지는 시각: 장면이 그 코드를 쓰기 전에 묶음째로 나온다
	const codeEvents = [];
	for (const [from, to, at] of [
		[0, 4, TL.sideIn],
		[4, 8, TL.code2],
		[8, 12, TL.code3],
		[12, 15, TL.own + 0.2],
	]) {
		let clock = at;
		for (let i = from; i < to; i++) {
			const dur = Math.max(1, [...CODE[i]].length) * TYPE;
			codeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.06;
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
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const CODE_MARKS = [
		[codeEvents[3].end, 3],
		[S.ring, null],
		[codeEvents[7].end, 7],
		[TL.demo, 8],
		[TL.path, 10],
		[FOUND, 11],
		[TL.demoOut + 0.2, null],
		[TL.eIn, 7],
		[TL.mean - 0.2, null],
		[TL.failSweep + 0.3, 14],
		[TL.stay - 0.2, null],
		[TL.vIn, [6, 7]],
		[S.recap, null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	const LOG = [
		{
			t: TL.log1,
			title: `mod N: key ${KEY_COUNT}개 · node ${N4}개`,
			detail: loadsText(mod.before),
		},
		{
			t: FLY_END + 0.1,
			title: `mod N: node ${N4} → ${N5}개`,
			detail: `옮겨진 key ${mod.movedCount}/${KEY_COUNT} · cache 라면 miss`,
			tone: "bad",
		},
		{
			t: TL.log3,
			title: `ring 에 node ${N4}개`,
			detail: model.base.ring.map((p) => `${p.id} ${deg(p.h)}°`).join(" · "),
		},
		{
			t: FOUND + 0.1,
			title: `lookup("${demo.key.name}")`,
			detail: `${hex(demo.key.h)} · ${deg(demo.key.h)}° → node ${demo.point.id}`,
			tone: "blue",
		},
		{
			t: OWN_END + 0.1,
			title: "node 별 담당 구간",
			detail: loadsText(model.base),
		},
		{
			t: ADD_END + 0.1,
			title: `add("${nodeName(NEW_ID)}")`,
			detail: `옮겨진 key ${model.add.count}/${KEY_COUNT} · ${addEv.old} → ${addEv.id}`,
			// 옮겨진 key 는 상태 줄 · 막대 · 자막과 같은 red 다
			tone: "bad",
		},
		{
			t: FAIL_END + 0.1,
			title: `remove("${nodeName(DEAD_ID)}")`,
			detail: `옮겨진 key ${model.fail.count}/${KEY_COUNT} · ${failEv.old} → ${failEv.id}`,
			tone: "bad",
		},
		{
			t: TL.share + 0.4,
			title: `점 1개씩: 최대 ${model.failed.max} · 최소 ${model.failed.min}`,
			detail: loadsText(model.failed),
			tone: "bad",
		},
		{
			t: V_DONE + 0.1,
			title: `점 ${VNODES}개씩: 최대 ${model.vnode.max} · 최소 ${model.vnode.min}`,
			detail: loadsText(model.vnode),
			tone: "good",
		},
		{
			t: TL.recapIn + 0.5,
			title: `옮겨진 key · ${KEY_COUNT}개 중`,
			detail: `mod N ${mod.movedCount} · node 추가 ${model.add.count} · 장애 ${model.fail.count}`,
		},
	];

	// ───────── 자막 ─────────
	// 숫자와 node 이름은 model 에서 온다. &nbsp; 는 줄이 바뀔 때 조사나 한 묶음이 갈라지지 않게 묶는다
	const CAPTIONS = [
		{
			start: 0.3,
			end: 5.4,
			html: "key 를 여러 node 에 나누는 가장 쉬운 방법은 <em>hash(key) mod N</em> 이다. N 은 node 수다.",
		},
		{
			start: 5.4,
			end: 9,
			html: `node 가 하나 늘어 <em>N = ${N5}</em> 가 되면 나머지 연산의 결과가&nbsp;달라진다.`,
		},
		{
			start: 9,
			end: S.ring,
			html: `이 예시에서 key ${KEY_COUNT}개 중 <em class="red">${mod.movedCount}개</em>의 담당 node 가 바뀐다. 대부분을 옮겨야 한다.`,
		},
		{
			start: S.ring,
			end: 19.6,
			html: 'consistent hashing 은 hash 값 범위의 양 끝을 이어 <em class="cyan">ring</em> 으로 본다.',
		},
		{
			start: 19.6,
			end: 24.2,
			html: 'node 와 key 를 같은 hash 함수로 <em class="cyan">같은 ring</em>&nbsp;위에&nbsp;놓는다.',
		},
		{
			start: 24.2,
			end: 29.6,
			html: '<em class="blue">key</em> 는 <em class="cyan">시계 방향</em>으로 가다가 처음 만나는 node 가 맡는다.',
		},
		{
			start: 29.6,
			end: S.add,
			html: "그래서 node 는 앞 node 다음부터 자기 자리까지의 <em>구간</em>을&nbsp;맡는다. ring 의 끝은 0 으로 이어진다.",
		},
		{
			start: S.add,
			end: 40.2,
			html: `새 node <em>${NEW_ID}</em> 를 추가한다. ${NEW_ID} 도 hash 값이 가리키는&nbsp;자리에&nbsp;놓인다.`,
		},
		{
			start: 40.2,
			end: 45.6,
			html: `${NEW_ID} 와 그 앞 node ${ADD_PREV} 사이 구간의 key 만 ${addEv.old} 에서 ${NEW_ID} 로 옮겨진다. 이 예시에서 <em class="red">${model.add.count}개</em>다.`,
		},
		{
			start: 45.6,
			end: S.fail,
			html: `mod N 은 ${mod.movedCount}개였다. ring 은 평균 <em class="green">K/N 개</em>만 옮긴다. (K&nbsp;=&nbsp;key&nbsp;수,&nbsp;N&nbsp;=&nbsp;node&nbsp;수)`,
		},
		{
			start: S.fail,
			end: 56,
			html: `node ${DEAD_ID} 가 장애로 빠지면 ${DEAD_ID} 가 맡던 key 만 다음 node&nbsp;${failEv.id}&nbsp;로 넘어간다. 이 예시에서 <em class="red">${model.fail.count}개</em>다.`,
		},
		{
			start: 56,
			end: S.vnode,
			html: `나머지 <em class="green">${model.fail.stay}개</em>는 담당 node 가 그대로다.`,
		},
		{
			start: S.vnode,
			end: 65.2,
			html: '한계도 있다. node 마다 점이 하나뿐이면 구간 크기가 고르지 않아 부하가 <em class="red">쏠리기 쉽다</em>.',
		},
		{
			start: 65.2,
			end: 69.6,
			html: `이 예시에서 ${SKEW_MAX} 는 ring 의 ${pct(model.failed.shares[SKEW_MAX])}% 를 맡아 key <em class="red">${model.failed.max}개</em>, ${SKEW_MIN}&nbsp;는&nbsp;${pct(model.failed.shares[SKEW_MIN])}%&nbsp;를 맡아 ${model.failed.min}개다.`,
		},
		{
			start: 69.6,
			end: 73.5,
			html: "그래서 node 하나를 ring 위 여러 점, <em>virtual node</em>(vnode) 로 놓는다.",
		},
		{
			start: 73.5,
			end: 74.8,
			html: `여기서는 node 마다 ${VNODES}개다.`,
		},
		{
			start: 74.8,
			end: S.recap,
			html: `구간이 잘게 섞여 부하가 고르게 퍼지는 편이다. 이 예시에서 최대 ${model.failed.max}개가 <em class="green">${model.vnode.max}개</em>로 줄었다.`,
		},
		{
			start: S.recap,
			end: 84.8,
			html: "Dynamo, Cassandra, ketama 가 <em>consistent hashing</em>&nbsp;을 쓴다.",
		},
		{
			// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
			start: 84.8,
			end: DURATION + 1,
			html: 'node 가 바뀌어도 <em class="green">일부 key 만</em> 옮긴다. 다만 한 key 에 몰리는 요청은 그 key 를 맡은 node 에 <em class="red">쏠린다</em>.',
		},
	];

	// 정지 중에 단계로 옮겨 갈 때 보여 줄 시각: 그 단계의 핵심 장면과 숫자가 다 나온 뒤
	const POSTER = {
		mod: 13, // 칸이 다 옮겨지고 옮겨진 key 수가 찍힌 뒤
		ring: 33.5, // 구간이 node 색으로 칠해지고 node 별 key 수가 나온 뒤
		add: 48, // E 구간의 key 가 옮겨지고 mod N 과 나란히 비교되는 화면
		fail: 58, // C 의 key 가 다음 node 로 넘어가고 "그대로" 수가 찍힌 뒤
		vnode: 77.5, // virtual node 가 다 놓이고 최대 · 최소가 바뀐 뒤
		recap: 84, // 정리 줄이 다 나온 뒤
	};
	const steps = [
		["mod", "문제: hash(key) mod N", S.mod, S.ring],
		["ring", "hash ring: 시계 방향 첫 node", S.ring, S.add],
		["add", "node 추가: 일부만 옮긴다", S.add, S.fail],
		["fail", "node 장애: 다음 node 로", S.fail, S.vnode],
		["vnode", "한계와 virtual node", S.vnode, S.recap],
		["recap", "쓰이는 곳, 장점과 한계", S.recap, DURATION],
	].map(([id, title, start, end], k) => ({
		id,
		label: String(k + 1).padStart(2, "0"),
		title,
		start,
		end,
		poster: POSTER[id],
	}));

	// ───────── 그리기 도우미 (canvas) ─────────

	const BODY_FONT = `500 ${BODY}px ${FONT}`;
	const BODY_BOLD = `600 ${BODY}px ${FONT}`;
	const SMALL_FONT = `400 ${SMALL}px ${FONT}`;
	const SMALL_BOLD = `600 ${SMALL}px ${FONT}`;
	const MARK_FONT = `600 24px ${FONT}`;

	function line(from, to) {
		ctx.beginPath();
		ctx.moveTo(from[0], from[1]);
		ctx.lineTo(to[0], to[1]);
		ctx.stroke();
	}
	// ring 을 따라 a0 에서 a1 까지(시계 방향) 반지름 r 의 호
	function arc(r, a0, a1) {
		ctx.beginPath();
		ctx.arc(RCX, RCY, r, a0 - Math.PI / 2, a1 - Math.PI / 2);
		ctx.stroke();
	}
	const circle = (x, y, r) => {
		ctx.beginPath();
		ctx.arc(x, y, Math.max(0, r), 0, TAU);
	};

	const bandColor = Object.fromEntries(
		NODE_IDS.map((id) => [id, mixColor(C.bg, HUE[id], BAND_MIX)]),
	);

	// node 의 상태 강조. ring 의 이름표와 오른쪽 "node 별 key 수" 의 이름표가 같이 쓴다.
	//   찾은 node: green · 장애 node: red · 새 node: 자기 식별 색(hot 을 주지 않는다)
	// 새 node E 를 accent 로 강조하면 바로 옆 D 의 테두리(orange)와 같은 색으로 보이므로, E 는 자기 색 indigo 의
	// 테두리 · 배경색 · 빛으로 강조한다. ring 의 이름표 · 오른쪽 줄의 이름표 · 01 의 머리가 모두 같다.
	// emph 는 강조 정도, fill 은 배경색 세기(설명이 다른 데로 옮겨 간 뒤에는 낮춘다), now 는 지금 봐야 할 것(lg)인가,
	// k 는 glow 세기다. pulse 는 glow 세기에만 쓴다.
	// 회색 node(C)는 emph 를 부드럽게 바꾼다 (중간색이 흐린 상태 색이다). E 는 emph 를 0 이나 1 로만 둔다:
	// 배경색과 빛이 부드럽게 꺼진 뒤에 테두리가 평소 색으로 한 번에 돌아온다
	const REST = { emph: 0, fill: 0, now: false, k: 0 };
	function nodeFocus(id, t) {
		if (id === demo.point.id && t >= FOUND && t < TL.demoOut + 0.3) {
			const on = 1 - tween(t, TL.demoOut, 0.3);
			return {
				emph: on,
				hot: "green",
				fill: on,
				now: true,
				k: on * (0.7 + flash(t, FOUND)),
			};
		}
		if (id === NEW_ID && t >= TL.eIn && t < S.fail + 0.3) {
			const on = 1 - tween(t, S.fail, 0.3);
			const now = t < TL.add;
			return {
				emph: 1,
				fill: on * lerp(1, 0.5, tween(t, TL.add, 0.3)),
				now,
				k: on * (now ? 0.7 + 0.3 * pulse(t - TL.eIn) : 0.6),
			};
		}
		if (id === DEAD_ID && t >= TL.fail) {
			const on = tween(t, TL.fail, 0.3);
			return {
				emph: on,
				hot: "red",
				fill: on * lerp(1, 0.5, tween(t, TL.failSweep, 0.3)),
				now: t < TL.failSweep,
				k: on * (0.6 + flash(t, TL.fail)),
			};
		}
		return REST;
	}

	// ───────── seek ─────────

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		const st = stateAt(t);
		frame.update(t, { steps, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawTop(t, st);
		drawBoxes(t, st);
		drawLoads(t, st);
		drawRecap(t);
		code.update({
			reveal: revealAt(t),
			highlight: highlightAt(t),
			t,
			highlightAt: codeLineAt,
		});
		log.update(t, LOG);
		paint.clear();
		ctx.translate(PADC, PADC);
		drawBuckets(t);
		drawRing(t, st);
		frame.setStatus(statusAt(t, st), t);
	}

	// 01: 식 · 옮겨진 key 수 · 범례
	function drawTop(t, st) {
		applyAppear(formula, t, TL.formula, END_MOD);
		put(formulaN, "text", String(t >= TL.n5 ? N5 : N4));
		// N 이 바뀌는 순간 한 번 밝게 빛난다
		put(
			formulaN,
			"textShadow",
			glowShadow("accent", "sm", 0.6 + flash(t, TL.n5)),
		);
		applyAppear(counter, t, TL.fly, END_MOD);
		put(counterNum, "text", String(st.modMoved).padStart(2, " "));
		// 다 옮겨진 순간 한 번 밝게 빛난다
		put(
			counterNum,
			"textShadow",
			glowShadow("red", "sm", 0.6 + flash(t, FLY_END)),
		);
		applyAppear(legendKey, t, TL.chips, END_MOD);
		applyAppear(legendMoved, t, TL.fly + 0.3, END_MOD);
	}

	function drawBoxes(t, st) {
		for (const [boxEl, from, to] of BOXES) {
			applyAppear(boxEl.el, t, from, to);
			for (const row of boxEl.rows) applyAppear(row.row, t, row.at);
		}
		// 값이 뜻하는 색으로만 빛난다. 회색 값은 빛나지 않는다
		const glow = (row, tone, k) =>
			put(row.text, "textShadow", glowShadow(tone, "sm", k));
		const barPct = (row, count) =>
			put(row.bar, "width", `${num((count / KEY_COUNT) * 100)}%`);

		// lookup: key(blue) → ring 위의 자리(cyan) → 찾은 node(green)
		const look = lookupBox.rows;
		glow(look[0], "blue", 0.6 + flash(t, look[0].at + 0.2));
		glow(look[2], "cyan", 0.6 + flash(t, look[2].at + 0.2));
		glow(look[3], "green", 0.6 + flash(t, FOUND + 0.2));

		// node 추가: mod N 과 ring 의 옮겨진 key 수를 같은 눈금의 막대로 견준다
		const add = addBox.rows;
		const modGrow = tween(t, add[0].at + 0.1, MO.move);
		barPct(add[0], mod.movedCount * modGrow);
		put(add[0].text, "text", String(mod.movedCount));
		glow(add[0], "red", 0.6 + flash(t, TL.mean));
		barPct(add[1], st.addMoved);
		put(add[1].text, "text", String(st.addMoved));
		glow(add[1], "red", 0.6 + flash(t, ADD_END));
		glow(add[3], "green", 0.6 + flash(t, TL.mean + 0.2));

		// node 장애: 옮겨진 key 와 그대로인 key
		const fail = failBox.rows;
		barPct(fail[1], st.failMoved);
		put(fail[1].text, "text", String(st.failMoved));
		glow(fail[1], "red", 0.6 + flash(t, FAIL_END));
		barPct(fail[2], KEY_COUNT - st.failMoved);
		put(fail[2].text, "text", String(KEY_COUNT - st.failMoved));
		glow(fail[2], "green", 0.6 + flash(t, TL.stay));
		put(
			fail[3].text,
			"text",
			`${model.added.loads[failEv.id]} → ${st.loads[failEv.id]}`,
		);

		// virtual node: 놓기 전 값 뒤에 놓은 뒤 값이 이어 붙는다
		const vn = vnodeBox.rows;
		const after = (row, at, text) => {
			put(row.after, "text", t >= at ? text : "");
			put(row.after, "opacity", num(tween(t, at, MO.enter)));
		};
		after(vn[0], TL.vIn, ` → ${VNODES}`);
		after(vn[1], TL.vIn, ` → ${st.onRing}`);
		after(vn[2], V_DONE, ` → ${model.vnode.max} · ${model.vnode.min}`);
		after(vn[3], V_DONE, ` → ${ratio(model.vnode)}`);
		for (const row of [vn[2], vn[3]]) {
			glow(row, "red", 0.6 + flash(t, TL.skew));
			put(
				row.after,
				"textShadow",
				glowShadow("green", "sm", 0.6 + flash(t, V_DONE + 0.2)),
			);
		}
	}

	function drawLoads(t, st) {
		applyAppear(loadsBox, t, TL.nodes - 0.1, END_RING);
		const dead = t >= TL.fail;
		const gone = tween(t, S.vnode, MO.exit);
		// 구간을 칠하기(TL.own) 전에는 담당을 아직 세지 않았으므로 수 대신 "-" 를 둔다
		const counted = t >= TL.own;
		// virtual node 를 놓는 동안에는 놓기 전 값의 자리를 점선으로 남긴다
		const ghostOn = tween(t, TL.vIn, MO.enter);
		for (const r of loadRows) {
			const bornAt = pointOf.get(pointKey(r.id, 0)).bornAt;
			const isDead = r.id === DEAD_ID && dead;
			const { y, h } = loadRowAt(r.id, t);
			const shown =
				tween(t, bornAt, MO.enter) * (r.id === DEAD_ID ? 1 - gone : 1);
			put(r.row, "transform", `translateY(${px(LOADS_TOP + y)})`);
			put(r.row, "height", px(h));
			put(r.row, "opacity", num(shown));
			put(r.bar, "width", px(barW(st.loads[r.id])));
			put(r.count, "text", counted ? String(st.loads[r.id]) : "-");
			// 이름표(node 상자)는 ring 의 이름표와 같은 상태로 강조된다
			const focus = nodeFocus(r.id, t);
			putBox(r.mark, nodeKind(r.id), focus.emph, {
				hot: focus.hot,
				fill: focus.fill,
			});
			// 가장 많이 맡은 node 의 수는 쏠림을 말하는 동안 red 로 빛난다
			const skew = r.id === SKEW_MAX && t >= TL.share && t < TL.vIn;
			put(r.count, "color", skew || isDead ? C.red : counted ? C.fg : C.dim);
			put(
				r.count,
				"textShadow",
				glowShadow("red", "sm", skew ? 0.6 + flash(t, TL.skew) : 0),
			);
			put(r.note, "opacity", num(isDead ? tween(t, TL.fail, MO.enter) : 0));
			const ghost = ALIVE.includes(r.id) ? ghostOn : 0;
			put(r.ghost, "width", px(barW(model.failed.loads[r.id] ?? 0)));
			put(r.ghost, "opacity", num(ghost));
		}
		// 평균선은 node 가 4개로 정해진 05 에서만 보인다
		applyAppear(meanLine, t, TL.share, END_RING);
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		for (let i = 0; i < recapItems.length; i++) {
			applyAppear(recapItems[i], t, recapAt(i));
		}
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

	// 01: node 칸의 머리(이름 · key 수)와 key 칸 100개
	function drawBuckets(t) {
		const fade = 1 - tween(t, S.ring, MO.exit, ease.inCubic);
		if (fade <= 0) return;
		const grow = tween(t, TL.n5, MO.move, ease.inOutCubic);
		const colW = lerp(geo4.w, geo5.w, grow);
		const chipH = lerp(PITCH4, PITCH5, grow) - CHIP_MIN_GAP;
		// 칸의 지금 담당: 날아가는 길의 가운데를 지나면 새 node
		const counts = Object.fromEntries(NODE_IDS.map((id) => [id, 0]));
		const state = chips.map((c) => {
			const f = tween(t, c.flyAt, TL.flyDur, ease.inOutCubic);
			const owner = f >= 0.5 ? c.to : c.from;
			counts[owner]++;
			return { f, owner };
		});

		ctx.textBaseline = "middle";
		for (let col = 0; col < NODE_IDS.length; col++) {
			const id = NODE_IDS[col];
			const isNew = id === NEW_ID;
			const shown = tween(t, isNew ? TL.n5 : TL.heads + col * 0.1, MO.enter);
			if (shown <= 0) continue;
			// 새 node 의 머리도 같은 식을 쓴다: 열이 좁아지는 동안 앞 머리의 오른쪽 끝 + 열 간격을 따라 오른쪽에서
			// 밀려 들어오므로 머리끼리 겹치지 않는다 (처음부터 최종 자리에 그리면 아직 넓은 앞 머리와 겹친다)
			const x = lerp(geo4.x(col), geo5.x(col), grow);
			const y = HEAD_Y + (1 - shown) * MO.rise;
			// 머리는 node 상자다. 새 node 는 옮기기 시작할 때까지 자기 식별 색으로 강조된다 (nodeFocus 와 같은 규칙:
			// hot 을 주지 않는다). 배경색과 빛이 부드럽게 꺼진 뒤에 테두리가 평소 색으로 한 번에 돌아온다
			const focus = isNew ? 1 - tween(t, TL.fly, 0.3) : 0;
			ctx.globalAlpha = fade * shown;
			drawBox(
				ctx,
				{ x, y, w: colW, h: HEAD_H, r: theme.radius },
				nodeKind(id),
				focus > 0 ? 1 : 0,
				{
					fill: focus,
					glow: focus * (0.7 + 0.3 * pulse(t - TL.n5)),
					glowSize: "lg",
				},
			);
			ctx.font = BODY_BOLD;
			ctx.textAlign = "left";
			ctx.fillStyle = HUE[id];
			ctx.fillText(`node ${id}`, x + INSET_X, y + HEAD_H / 2 + 1);
			ctx.font = BODY_FONT;
			ctx.textAlign = "right";
			ctx.fillStyle = C.dim;
			ctx.fillText(`${counts[id]}개`, x + colW - INSET_X, y + HEAD_H / 2 + 1);
		}

		// 옮겨지는 칸이 다른 칸 위로 지나가게, 날아가는 중인 칸을 나중에 그린다
		ctx.font = BODY_FONT;
		ctx.textAlign = "center";
		for (const flying of [false, true]) {
			for (let i = 0; i < chips.length; i++) {
				const c = chips[i];
				const { f, owner } = state[i];
				if ((f > 0 && f < 1) !== flying) continue;
				const shown = tween(t, c.inAt, MO.enter);
				if (shown <= 0) continue;
				const x = lerp(lerp(c.p4.x, c.p5.x, grow), c.p6.x, f);
				const lift = c.moved ? Math.sin(Math.PI * f) * 18 : 0;
				const y =
					lerp(lerp(c.p4.y, c.p5.y, grow), c.p6.y, f) -
					lift +
					(1 - shown) * MO.rise;
				const moved = c.moved ? tween(t, c.flyAt, 0.25) : 0;
				ctx.globalAlpha = fade * shown;
				// key 칸은 회색 상자다. 옮겨진 칸만 red 테두리와 배경색이 켜진다. 바탕(bg)을 깔아 날아가는 칸이 뒤의 칸을 가린다.
				// 옮겨진 칸은 박스 규칙 전에도 다른 칸보다 굵었으므로 한 단계 굵게 둔다 (전보다 얇아지지 않게).
				// 숫자는 지금 담당 node 의 식별 색이다
				drawBox(
					ctx,
					{ x, y, w: CHIP_W, h: chipH, r: theme.radiusSm },
					KIND.key,
					moved,
					{ hot: "red", base: "bg", width: BOX.border + BOX.grow * moved },
				);
				ctx.fillStyle = HUE[owner];
				ctx.fillText(c.no, x + CHIP_W / 2, y + chipH / 2 + 1);
			}
		}
		ctx.globalAlpha = 1;
	}

	// 넘어갈 구간을 ring 안쪽에 가는 선으로 미리 보인다. 구간이 칠해지는 만큼 앞에서부터 사라진다
	function hintArc(t, e, at, color, dash) {
		const p = progress(t, e.start, e.start + e.dur);
		const shown = tween(t, at, 0.3);
		if (shown <= 0 || p >= 1) return 0;
		ctx.strokeStyle = color;
		ctx.lineWidth = 3;
		ctx.setLineDash(dash);
		arc(R - BAND_W / 2 - 7, e.a0 + e.sweep * p, e.a0 + e.sweep);
		ctx.setLineDash([]);
		return shown;
	}

	// node 이름표: ring 바깥의 둥근 node 상자와 이름 글자, ring 까지 내려오는 줄기.
	// 상자는 kit 의 박스 규칙대로다. 평소에는 식별 색을 낮춘 테두리만, 강조(focus)되면 상태 색 테두리 · 배경색 · 빛이 켜진다
	function bigMark(p, alpha, color, cross, focus) {
		const [mx, my] = polar(p.a, R + MARK_AT);
		ctx.globalAlpha = alpha;
		ctx.strokeStyle = color;
		ctx.lineWidth = BOX.border;
		line(polar(p.a, R + TICK + 2), polar(p.a, R + MARK_AT - MARK_R));
		drawBox(
			ctx,
			{
				x: mx - MARK_R,
				y: my - MARK_R,
				w: 2 * MARK_R,
				h: 2 * MARK_R,
				r: MARK_R,
			},
			nodeKind(p.id),
			focus.emph,
			{
				hot: focus.hot,
				base: "bg",
				fill: focus.fill,
				glow: focus.k,
				glowSize: focus.now ? "lg" : "md",
			},
		);
		ctx.font = MARK_FONT;
		// 장애: 이름표에 ✗ 를 긋는다 (색만으로 말하지 않는다). 이름 글자는 ✗ 위에 바탕색 테두리를 두르고 얹어 읽히게 둔다
		if (cross > 0) {
			const d = (MARK_R + 5) * cross;
			ctx.globalAlpha = alpha * cross;
			ctx.strokeStyle = C.red;
			ctx.lineWidth = 3;
			line([mx - d, my - d], [mx + d, my + d]);
			line([mx - d, my + d], [mx + d, my - d]);
			ctx.strokeStyle = C.bg;
			ctx.lineWidth = 6;
			ctx.lineJoin = "round";
			ctx.strokeText(p.id, mx, my + 1);
			ctx.lineJoin = "miter";
			ctx.globalAlpha = alpha;
		}
		ctx.fillStyle = color;
		ctx.fillText(p.id, mx, my + 1);
	}

	// 02~05: ring
	function drawRing(t, st) {
		const fade = 1 - tween(t, S.recap, MO.exit, ease.inCubic);
		if (t < END_MOD || fade <= 0) return;
		ctx.textBaseline = "middle";
		ctx.textAlign = "center";
		ctx.lineCap = "butt";

		// 바탕 원: 맨 위(0)에서 시계 방향으로 한 바퀴 그려진다
		ctx.globalAlpha = fade;
		ctx.strokeStyle = C.lineStrong;
		ctx.lineWidth = 2;
		arc(R, 0, TAU * tween(t, END_MOD, TL.ringDur, ease.inOutCubic));

		// 담당 구간 띠: 사건 순서대로 덧칠한다 (나중 사건이 앞 사건의 구간을 덮는다).
		// node 추가 · 장애로 넘어간 구간은 그 단계가 끝날 때까지 더 진하다
		ctx.lineWidth = BAND_W;
		for (const e of timed) {
			const p = progress(t, e.start, e.start + e.dur);
			if (p <= 0) continue;
			const focus =
				e.liftEnd == null
					? 0
					: tween(t, e.start, 0.3) * (1 - tween(t, e.liftEnd, 0.3));
			ctx.strokeStyle =
				focus > 0
					? mixColor(C.bg, HUE[e.id], BAND_MIX + 0.3 * focus)
					: bandColor[e.id];
			arc(R, e.a0, e.a0 + e.sweep * p);
		}
		// 새 node 가 가져갈 구간(accent 실선), 장애 node 가 놓친 구간(red 점선)
		ctx.globalAlpha = fade * tween(t, TL.arcHint, 0.3);
		hintArc(
			t,
			timed.find((e) => e.kind === "add"),
			TL.arcHint,
			C.accent,
			[],
		);
		ctx.globalAlpha = fade * tween(t, TL.fail + 0.2, 0.3);
		hintArc(
			t,
			timed.find((e) => e.kind === "fail"),
			TL.fail + 0.2,
			C.red,
			[7, 6],
		);

		// 눈금(0° · 90° · 180° · 270°)과 가운데 글자. 0° 밖의 눈금은 ring 안쪽에 구간 비율과
		// virtual node 글자가 들어서기 전(05)에 사라진다
		ctx.font = SMALL_FONT;
		ctx.strokeStyle = C.dim;
		ctx.fillStyle = C.dim;
		ctx.lineWidth = 2;
		const quarterOut = 1 - tween(t, S.vnode, MO.exit);
		for (const q of QUARTERS) {
			const shown = tween(t, q.at, MO.enter) * (q.h === 0 ? 1 : quarterOut);
			if (shown <= 0) continue;
			ctx.globalAlpha = fade * shown;
			line(polar(q.a, R - (q.h === 0 ? 38 : 30)), polar(q.a, R - 16));
			// 글자는 눈금 안쪽 끝에서 한 칸 띄운다 (옆 눈금은 글자 폭의 절반만큼 더 들어간다)
			const half =
				Math.abs(Math.sin(q.a)) * (ctx.measureText(q.text).width / 2) +
				Math.abs(Math.cos(q.a)) * 10;
			ctx.fillText(q.text, ...polar(q.a, R - 44 - half));
		}
		const zero = tween(t, TL.zero, MO.enter);
		if (zero > 0) {
			ctx.globalAlpha = fade * zero;
			ctx.fillText("hash 값 0 ~ 2³²−1", RCX, RCY - 17);
			ctx.fillText("시계 방향으로 커진다", RCX, RCY + 17);
		}

		// 05: 구간 크기(ring 에서 차지하는 비율). virtual node 를 놓기 전까지 보인다
		const shareOn =
			tween(t, TL.share, MO.enter) * (1 - tween(t, TL.vIn - 0.4, 0.3));
		if (shareOn > 0) {
			ctx.font = SMALL_BOLD;
			for (const s of shareLabels) {
				// 가장 넓은 구간은 쏠림을 말하는 동안 red 다
				const hot = s.id === SKEW_MAX ? tween(t, TL.skew, 0.3) : 0;
				ctx.globalAlpha = fade * shareOn;
				ctx.fillStyle = mixColor(HUE[s.id], C.red, hot);
				ctx.fillText(s.text, ...polar(s.a, R - 52));
			}
		}

		// 점: 눈금 · 이름표 · (virtual node) 작은 이름 글자
		const demoOn = tween(t, TL.demo, 0.3) * (1 - tween(t, TL.demoOut, 0.3));
		const found = t >= FOUND ? demoOn : 0;
		const morph = tween(t, TL.vIn - 0.2, 0.5, ease.inOutCubic);
		for (const p of points) {
			if (t < p.bornAt) continue;
			const isDead = p.id === DEAD_ID;
			const gone = isDead ? tween(t, S.vnode, MO.exit) : 0;
			if (gone >= 1) continue;
			const born = tween(t, p.bornAt, 0.35);
			const alpha = fade * born * (1 - gone);
			const deadK = isDead ? tween(t, TL.fail, 0.3) : 0;
			const isFound = p.i === 0 && p.id === demo.point.id ? found : 0;
			let color = HUE[p.id];
			if (deadK > 0) color = mixColor(color, C.red, deadK);
			if (isFound > 0) color = mixColor(color, C.green, isFound);
			ctx.globalAlpha = alpha;
			ctx.strokeStyle = color;
			ctx.lineWidth = 3;
			line(polar(p.a, R - TICK), polar(p.a, R + TICK));
			if (p.i === 0 && morph < 1) {
				// 이름표의 강조: 찾은 node(green), 새 node(자기 식별 색), 장애 node(red). 한 번에 하나만 lg 다
				bigMark(p, alpha * (1 - morph), color, deadK, nodeFocus(p.id, t));
			}
			if (!isDead) {
				const small = p.i === 0 ? morph : born;
				if (small > 0) {
					ctx.globalAlpha = fade * small;
					ctx.fillStyle = HUE[p.id];
					ctx.font = SMALL_BOLD;
					ctx.fillText(p.id, ...polar(p.a, letterRow.get(pointKey(p.id, p.i))));
				}
			}
		}

		// key: 담당 node 의 색. 담당이 없을 때(구간을 칠하기 전)는 회색이다
		const stayK = flash(t, TL.stay, 0.9);
		for (let i = 0; i < keys.length; i++) {
			const at = TL.keys + i * TL.keyGap;
			if (t < at) continue;
			const pop = tween(t, at, 0.3, ease.outBack);
			const { cur, prev } = st.key[i];
			let color = C.dim;
			let lift = 0;
			if (cur) {
				const turn = tween(t, cur.t, 0.25);
				color =
					turn < 1
						? mixColor(prev ? HUE[prev.id] : C.dim, HUE[cur.id], turn)
						: HUE[cur.id];
				if (cur.liftEnd != null) {
					lift = tween(t, cur.t, 0.3) * (1 - tween(t, cur.liftEnd, 0.3));
				}
			}
			const [x, y] = polar(keyA[i], R + LIFT * lift);
			ctx.globalAlpha = fade * Math.min(1, pop);
			circle(x, y, KEY_R * pop);
			ctx.fillStyle = color;
			ctx.fill();
			ctx.strokeStyle = C.bg;
			ctx.lineWidth = 1.5;
			ctx.stroke();
			// 옮겨진 key: ring 밖으로 떠오르고 빨간 고리가 둘린다
			if (lift > 0) {
				ctx.globalAlpha = fade * lift;
				ctx.strokeStyle = C.red;
				ctx.lineWidth = 2;
				circle(x, y, KEY_R + 4);
				ctx.stroke();
			}
			// 그대로인 key: "그대로" 를 말하는 순간 초록 고리가 한 번 켜진다
			if (stayK > 0 && !failSet.has(i)) {
				ctx.globalAlpha = fade * stayK;
				ctx.strokeStyle = C.green;
				ctx.lineWidth = 2;
				circle(x, y, KEY_R + 3);
				ctx.stroke();
			}
		}

		// 02: lookup 예시. key(blue)에서 시계 방향 경로(cyan)를 따라 처음 만나는 node 까지
		if (demoOn > 0) {
			const a0 = keyA[demo.key.index];
			const span =
				(((demo.point.h - demo.key.h + SPACE) % SPACE) / SPACE) * TAU;
			const pp = tween(t, TL.path, TL.pathDur, ease.inOutCubic);
			const rPath = R + BAND_W / 2 + 7;
			if (pp > 0) {
				const a1 = a0 + span * pp;
				const pts = [];
				const n = Math.max(2, Math.ceil((span * pp) / 0.05));
				for (let k = 0; k <= n; k++)
					pts.push(polar(a0 + (a1 - a0) * (k / n), rPath));
				ctx.globalAlpha = fade * demoOn;
				drawHalo(ctx, "cyan", "md", 0.8, {
					type: "line",
					points: pts,
					width: 4,
					cap: "butt",
				});
				ctx.strokeStyle = C.cyan;
				ctx.lineWidth = 4;
				arc(rPath, a0, a1);
				// 화살촉: 경로의 앞머리에서 진행 방향(접선)으로
				const [tx, ty] = polar(a1, rPath);
				const dx = Math.cos(a1);
				const dy = Math.sin(a1);
				ctx.beginPath();
				ctx.moveTo(tx + dx * 10, ty + dy * 10);
				ctx.lineTo(tx - dy * 7, ty + dx * 7);
				ctx.lineTo(tx + dy * 7, ty - dx * 7);
				ctx.closePath();
				ctx.fillStyle = C.cyan;
				ctx.fill();
			}
			const [kx, ky] = polar(a0, R);
			const r = lerp(KEY_R, 8, demoOn);
			ctx.globalAlpha = fade * demoOn;
			drawHalo(
				ctx,
				"blue",
				"md",
				0.7 + 0.3 * pulse(t - TL.demo),
				{ type: "circle", cx: kx, cy: ky, r },
				{ layers: 2, grow: 3 },
			);
			circle(kx, ky, r);
			ctx.fillStyle = C.blue;
			ctx.fill();
			ctx.font = SMALL_BOLD;
			ctx.fillText(demo.key.name, ...polar(a0, R - 34));
		}
		ctx.globalAlpha = 1;
	}

	function statusAt(t, st) {
		const { step } = stepAt(steps, t);
		let nodes = N4;
		let moved = "-";
		let movedAt = null;
		if (step.id === "mod") {
			nodes = t >= TL.n5 ? N5 : N4;
			if (t >= TL.fly) {
				moved = String(st.modMoved);
				movedAt = FLY_END;
			}
		} else if (step.id === "ring") {
			nodes = points.filter((p) => p.i === 0 && t >= p.bornAt).length;
		} else if (step.id === "add") {
			nodes = t >= TL.eIn ? N5 : N4;
			if (t >= TL.add) {
				moved = String(st.addMoved);
				movedAt = ADD_END;
			}
		} else if (step.id === "fail") {
			nodes = t >= TL.fail ? ALIVE.length : N5;
			if (t >= TL.failSweep) {
				moved = String(st.failMoved);
				movedAt = FAIL_END;
			}
		} else {
			nodes = ALIVE.length;
		}
		return [
			{ label: "keys", value: String(KEY_COUNT) },
			{ label: "nodes", value: String(nodes) },
			{
				label: "ring 위의 점",
				value: step.id === "mod" ? "-" : String(st.onRing),
			},
			{
				label: "옮겨진 key",
				value: moved,
				tone: moved === "-" ? undefined : "bad",
				// 다 옮겨진 순간 반짝인다
				changedAt: movedAt,
			},
			{ label: "hash", value: HASH_NAME },
		];
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다. 시각은 그 장면 연출이 쓰는 값 그대로다.
	// 되풀이되는 사건(칸 100개, node 4개, virtual node 28개)은 처음과 끝에만 달아, 어느 1초에도 단계 소리를
	// 포함해 2개를 넘지 않게 한다
	const firstMark = (tone) => recapMarks.find((m) => m.tone === tone).index;
	const cues = [
		// 01: key 칸이 나타나기 시작하고, 새 node 칸이 나타나며 N 이 빛나고, 칸이 옮겨지기 시작하고, 옮겨진 key 수가 red 로 빛난다
		{ t: TL.chips, id: "pop", gain: 0.6 },
		{ t: TL.n5, id: "pop" },
		{ t: TL.fly, id: "move" },
		{ t: FLY_END, id: "err", gain: 0.8 },
		// 02: 첫 node 와 마지막 node 가 ring 에 놓이고, key 점이 나타나기 시작하고, lookup 할 key 가 blue 로 켜지고,
		// cyan 경로가 출발해 node 에 닿으며 green 으로 빛나고, 구간이 node 색으로 칠해지기 시작한다
		{ t: TL.nodes, id: "pop" },
		{ t: TL.nodes + (N4 - 1) * TL.nodeGap, id: "pop", gain: 0.5 },
		{ t: TL.keys, id: "pop", gain: 0.5 },
		{ t: TL.demo, id: "tick" },
		{ t: TL.path, id: "move" },
		{ t: FOUND, id: "ok" },
		{ t: TL.own, id: "move", gain: 0.6 },
		// 03: 새 node E 가 자기 색으로 빛나며 나타나고, E 구간이 칠해지며 key 가 떠오르고, 다 옮겨져 옮겨진 key 수(red)가 빛나고,
		// 평균 K/N 줄이 green 으로 빛난다
		{ t: TL.eIn, id: "pop" },
		{ t: TL.add, id: "move" },
		{ t: ADD_END, id: "tick", gain: 0.8 },
		{ t: TL.mean + 0.2, id: "ok", gain: 0.8 },
		// 04: node C 에 red ✗ 가 그어지고, C 의 구간이 다음 node 로 넘어가기 시작하고, 다 넘어가 옮겨진 key 수(red)가 빛나고,
		// 그대로인 key 에 green 고리가 켜진다
		{ t: TL.fail, id: "err" },
		{ t: TL.failSweep, id: "move" },
		{ t: FAIL_END, id: "tick", gain: 0.6 },
		{ t: TL.stay, id: "ok", gain: 0.7 },
		// 05: 가장 많이 맡은 node 의 수와 구간 글자가 red 로 빛나고, virtual node 가 놓이기 시작하고, 다 놓여 최대 · 최소가 green 으로 빛난다
		{ t: TL.skew, id: "err", gain: 0.7 },
		{ t: TL.vIn, id: "pop" },
		{ t: V_DONE + 0.2, id: "ok" },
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
		// canvas 에만 그리는 글자
		"node ABCDE 0123456789개 % ° hash 값 0 ~ 2³²−1 시계 방향으로 커진다",
		keys.map((k) => k.name),
		"0123456789 → · -",
	]).then(layoutRecap);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
