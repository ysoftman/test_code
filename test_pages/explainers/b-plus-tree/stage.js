/*
 * B+tree 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 트리 만들기 · 찾기 · 삽입(split) · 범위 검색은 createStage 때 model.js 로 끝까지 돌려 두고
 * (단계마다의 트리 모양 = snapshot), seek(t) 는 "t 에 어느 두 snapshot 사이의 어디인가" 를 조회해 그리기만 한다.
 * 자막 · 카드 · 로그 · 상태 줄에 나오는 key 와 개수 · 높이 · page 수는 model 의 값에서 만든다 (따로 적어 두지 않는다).
 * seek 가 건드리는 속성은 매번 전부 다시 쓰고, canvas 는 매번 지우고 다시 그린다.
 *
 * 색: internal node 는 violet, leaf 는 cyan(값이 사는 곳 · leaf 연결 · 내려가는 경로)이고 이름 글자(root · internal · leaf)를
 * 늘 함께 쓴다. 의미색은 뜻대로만 쓴다: blue 찾거나 넣는 key(입력), accent 지금 읽는 node 와 올라가는 key,
 * green 찾음 · 넣음 · 결과, red 넘침 · 멈춤 · 비용, yellow 견주는 길잡이 key.
 * 상자(node · 올라가는 key 칸 · 찾는 key 칩 · 카드 · page)의 테두리와 배경색은 kit 의 박스 규칙(.xk-box · putBox · drawBox)을 쓴다.
 */
import {
	alphaColor,
	applyAppear,
	boxStyle,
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
	mulberry32,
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
	withGlow,
} from "../kit/kit.js";
import { blockOf, CODE, lineOf } from "./code.js";
import {
	BUILD_KEYS,
	buildScenario,
	heightOf,
	KEEP,
	keyCount,
	keysOf,
	leafCount,
	MAX_KEYS,
} from "./model.js";

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각). 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보인다
const S = {
	problem: 0,
	shape: 18.1,
	find: 28.9,
	leaf: 38.7,
	root: 53.9,
	scan: 69.9,
	recap: 80.6,
};
const DURATION = 91.2;

// 연출 시각표 (초). 단계 안의 시각은 그 단계가 시작한 시각에 더해 적는다
const TL = {
	sideIn: 0.3,
	// 01 문제
	page: 0.6, // page 상자
	// 계산 줄 4개. 셋째(fanout)는 "1,024갈래" 자막(9.4~)이 나오자마자 켜지고, 넷째는 "3단" 자막(14.1~)과 함께 나온다
	calc: [1.4, 9.45, 9.6, 14.5],
	calcFoot: 15.0, // 각주: 절반만 차도 같은 단 수
	bin: 4.5, // 이진 트리 열
	binWalk: 5.2, // 이진 트리를 내려가기 시작
	binWalkDur: 2.8,
	bpt: 9.5, // B+tree 제목. page 가 key 로 찬다
	fillDur: 0.9,
	pages: 14.2, // 둘째 · 셋째 page
	pageGap: 0.35,
	hop: 15.2, // B+tree 의 page 를 하나씩 읽는다
	hopGap: 0.45,
	// 02 구조
	tree: S.shape + 0.3,
	slots: S.shape + 0.4, // 빈 자리. "최대 3개" 자막(S.shape~)과 함께 켜진다
	inner: S.shape + 3.7, // internal node
	leaves: S.shape + 7.4, // leaf 와 값
	links: S.shape + 8.9, // leaf 연결
	linkGap: 0.3,
	// 03 찾기: 토큰이 나타나고, node 에 닿고(arrive), 길잡이 key 와 견주고(cmp), 떠난다(leave)
	find: {
		in: S.find + 0.6,
		arrive: [S.find + 1.0, S.find + 5.15],
		cmp: [S.find + 3.3],
		leave: [S.find + 4.3],
		found: S.find + 6.5,
		out: S.find + 9.6,
	},
	// 04 · 05 삽입. phases 는 model 의 phase(place · split · raise ...)마다 [시작, 길이]
	insert: [
		{
			in: S.leaf + 0.4,
			arrive: [S.leaf + 0.8, S.leaf + 2.2],
			cmp: [S.leaf + 1.1],
			leave: [S.leaf + 1.5],
			phases: [[S.leaf + 2.6, 0.45]],
			pageTo: S.leaf + 3.8,
		},
		// 35 는 바로 앞의 45 와 같은 길로 가므로 빨리 내려간다. leaf 가 넘친 red 가 "넘친다" 자막의 절반 넘게 보인다
		{
			in: S.leaf + 3.85,
			arrive: [S.leaf + 4.1, S.leaf + 4.85],
			cmp: [S.leaf + 4.15],
			leave: [S.leaf + 4.35],
			phases: [
				[S.leaf + 4.9, 0.4],
				[S.leaf + 7.6, 1.0],
				[S.leaf + 11.8, 1.0],
			],
			pageTo: S.root,
		},
		{
			in: S.root + 0.3,
			arrive: [S.root + 0.6, S.root + 1.5],
			cmp: [S.root + 0.7],
			leave: [S.root + 0.9],
			phases: [
				[S.root + 1.6, 0.4],
				[S.root + 2.2, 0.6],
				[S.root + 2.9, 0.7],
				[S.root + 7.3, 1.2],
				[S.root + 12.1, 1.2],
			],
			pageTo: S.scan,
		},
	],
	sameDepth: S.root + 14.4, // 모든 leaf 가 한 번 빛난다
	// 06 범위 검색
	scan: {
		in: S.scan + 0.4,
		arrive: [S.scan + 0.7, S.scan + 1.8, S.scan + 2.9],
		cmp: [S.scan + 0.9, S.scan + 2.0],
		leave: [S.scan + 1.1, S.scan + 2.2],
		visit: [S.scan + 3.5, S.scan + 5.0, S.scan + 6.4], // leaf 마다 첫 key 를 보는 시각
		keyGap: 0.3,
		moveLag: 0.5, // 마지막 key 를 본 뒤 옆 leaf 로 떠나기까지
		moveDur: 0.5,
		stop: S.scan + 7.3,
	},
	// 07 정리
	recap: S.recap + 0.3,
};
// 마지막 자막("B-tree 계열")이 시작하는 시각. 정리의 끝 줄이 이때 켜진다
const RECAP_KEY_AT = S.recap + 4.6;
const HOP_DUR = 0.2; // 토큰이 node 위에서 자식 pointer 로 내려오는 시간
const BIN_END = TL.binWalk + TL.binWalkDur;

// side 폭: 가장 긴 코드 줄(24.8em)에 줄 번호 칸 · 창 안쪽 여백 · 테두리를 더한 값
const SIDE_W = 640;
// 코드 창이 한 번에 보여 주는 줄 수와 로그가 한 번에 보여 주는 항목 수
const CODE_ROWS = 20;
const LOG_ROWS = 3;
// 코드 한 글자를 치는 시간. 줄이 장면보다 먼저 다 나오도록 kit 의 기본 타이핑(motion.type)보다 빠르게 친다
const TYPE = 0.011;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 그 색을 낮춘 테두리만 보인다.
// 상태 색(green · red · yellow)과 accent 는 종류 색으로 쓰지 않고 강조될 때의 색(hot)으로만 쓴다.
//   internal: 길잡이만 있는 node. 뜻이 정해진 색이 없는 종류라 violet 이다
//   leaf:     값이 사는 node. cyan(저장소 · 데이터 흐름)이고, leaf 연결과 내려가는 경로도 같은 cyan 이다
//   token:    찾거나 넣는 key 칩. blue(입력)
//   card:     글자 카드. 종류가 따로 없어 회색이다
//   bin:      01 의 이진 트리 node. 여러 개가 줄지어 나오고 읽으면 red 상태가 되므로 회색이다
const KIND = {
	internal: "violet",
	leaf: "cyan",
	token: "blue",
	card: "dim",
	bin: "dim",
};

// ── main 배치 (스테이지 px. main 왼쪽 위가 원점)
const PADC = 24; // canvas 를 main 보다 사방으로 이만큼 넓게 둔다 (가장자리 요소의 빛이 잘리지 않게)
const CELL = 62; // key 한 칸의 폭
const NODE_PAD = 6; // node 테두리 바깥선에서 첫 칸까지
const NODE_H = 64;
const nodeW = (slots) => slots * CELL + 2 * NODE_PAD;
const GAP_MAX = 110; // leaf 사이 틈의 최대값 (leaf 가 적을 때)
// 단 수에 따른 줄의 y. leaf 줄은 늘 같은 자리이고, 트리는 위로 자란다
const ROW_Y = { 1: [496], 2: [230, 496], 3: [140, 318, 496] };
const TOKEN_LIFT = 34; // 토큰 가운데: node 윗선에서 위로
const TOKEN_H = 40;
const PORT_DROP = 26; // 토큰이 자식 pointer 아래에 서는 자리: node 아랫선에서 아래로
const TAG_DROP = 22; // leaf 아래에 찍는 기호(✓ ✗)의 가운데: leaf 아랫선에서 아래로
// 카드 폭. 쪽마다 가장 긴 줄이 오른쪽 선에서 한 줄 높이(32px) 안에서 끝나도록 줄의 길이를 서로 맞춰 두었다
// (연산 카드는 값 칸의 글자 폭 281~291px, 규칙 카드는 356~361px). 줄을 고치면 이 폭도 다시 잰다
const CARD_W = 422;
const CARD_ROWS = 5;
const CARD_ROW_H = 32;
// 01: 왼쪽 이진 트리 열과 오른쪽 B+tree 열
const BIN_X = 100;
const BIN_Y = 112; // 첫 node (열 제목 세 줄 아래)
const BIN_BOTTOM = 552; // 마지막 node. 단 사이 간격은 단 수로 나눠 정한다
const BIN_SWAY = 44;
const BPT_X = 400;
const PAGE_W = 500;
const PAGE_H = 44;
const PAGE_Y = [96, 184, 272];
const PAGE_TICKS = 40;

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
const comma = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const ORDINAL = ["첫째", "둘째", "셋째", "넷째"];
const list = (values) => `[${values.join(" ")}]`;

export function createStage(mountEl) {
	mountEl.classList.add("bpt");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const FONT = theme.font.mono;
	const BODY = theme.size.body;
	const SMALL = theme.size.small;
	const LEAD = theme.leading;
	const RISE = Number.isFinite(MO.rise) ? MO.rise : 14;

	// ───────── 미리 계산: 모델 ─────────

	const sc = buildScenario();
	const { calc, find, scan } = sc;
	const [ins45, ins35, ins15] = sc.inserts;
	const inserts = sc.inserts;
	const KEYS_TXT = `${calc.keys / 1e8}억`; // 1억
	const CAP_TXT = `${(calc.capacity / 1e8).toFixed(1)}억`; // 10.7억
	const HALF_TXT = `${(calc.halfCapacity / 1e8).toFixed(1)}억`; // 1.3억
	const BIN_PITCH = (BIN_BOTTOM - BIN_Y) / (calc.binLevels - 1);
	const FULL = MAX_KEYS + 1; // 넘친 node 의 key 수
	// 02 · 03 의 카드는 root 의 자식을 leaf 라고 적는다
	if (heightOf(sc.built) !== 2 || find.path.length !== 1) {
		throw new Error("처음 트리가 2단이 아니다");
	}

	// 트리 그림의 열쇠 장면: snapshot 과 그 모양으로 옮겨 가는 구간 [시작, 길이]
	const frames = [{ snap: sc.built, start: -1, dur: 0 }];
	inserts.forEach((op, k) => {
		const times = TL.insert[k].phases;
		if (times.length !== op.phases.length) {
			throw new Error(`insert(${op.key}) 의 phase 수가 시각표와 다르다`);
		}
		op.phases.forEach((ph, i) => {
			frames.push({
				snap: ph.snap,
				start: times[i][0],
				dur: times[i][1],
				op,
				phase: ph,
			});
		});
	});
	const frameOf = (op, type, nth = 0) => {
		const hit = frames.filter((f) => f.op === op && f.phase.type === type)[nth];
		if (!hit) throw new Error(`insert(${op.key}) 에 ${type} 이 없다`);
		return hit;
	};
	const endOf = (f) => f.start + f.dur;
	// 장면 이름으로 쓰는 시각
	const F = {
		place45: frameOf(ins45, "place"),
		place35: frameOf(ins35, "place"),
		split35: frameOf(ins35, "split"),
		raise35: frameOf(ins35, "raise"),
		place15: frameOf(ins15, "place"),
		split15: frameOf(ins15, "split"),
		raise15: frameOf(ins15, "raise"),
		rootSplit: frameOf(ins15, "split", 1),
		newRoot: frameOf(ins15, "raise", 1),
	};
	if (!F.newRoot.phase.newRoot || !F.raise15.phase.overflow) {
		throw new Error("시나리오가 root split 으로 끝나지 않는다");
	}

	// ───────── 화면 틀 ─────────

	const frame = createFrame(mountEl, {
		command: "explain b-plus-tree",
		title: "B+tree",
		side: true,
		sideWidth: SIDE_W,
		// side 는 bplustree.py 첫 줄이 쳐지기 시작할 때 나타난다. 그 전에는 빈 상자를 그리지 않는다
		sideAt: TL.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const END_PROBLEM = S.shape + MO.exit; // 01 의 요소가 다 사라지는 시각 (= 트리가 나타나기 시작하는 시각)
	const END_TREE = S.recap + MO.exit;

	// ───────── 미리 계산: 트리 배치 ─────────

	// snapshot 하나의 자리: node 상자, key 칸, 자식마다의 부모와 pointer 번호
	function layoutOf(snap) {
		const L = snap.levels.length;
		const ys = ROW_Y[L];
		const rect = new Map();
		const slotsOf = (id) => Math.max(MAX_KEYS, snap.nodes[id].keys.length);
		const leaves = snap.levels[L - 1];
		const widths = leaves.map((id) => nodeW(slotsOf(id)));
		const total = widths.reduce((a, b) => a + b, 0);
		const gap =
			leaves.length > 1
				? Math.min(GAP_MAX, (W - total) / (leaves.length - 1))
				: 0;
		let x = (W - total - gap * (leaves.length - 1)) / 2;
		leaves.forEach((id, i) => {
			rect.set(id, { x, y: ys[L - 1], w: widths[i], h: NODE_H });
			x += widths[i] + gap;
		});
		// 위 단은 자식들의 가운데에 둔다. 그 단에 node 가 하나뿐이면(root) main 의 가운데다
		for (let lv = L - 2; lv >= 0; lv--) {
			const solo = snap.levels[lv].length === 1;
			for (const id of snap.levels[lv]) {
				const n = snap.nodes[id];
				const w = nodeW(slotsOf(id));
				const a = rect.get(n.kids[0]);
				const b = rect.get(n.kids[n.kids.length - 1]);
				const cx = solo ? W / 2 : (a.x + a.w / 2 + b.x + b.w / 2) / 2;
				rect.set(id, { x: cx - w / 2, y: ys[lv], w, h: NODE_H });
			}
		}
		const keyPos = new Map();
		const parentOf = new Map();
		const title = new Map();
		for (const [id, r] of rect) {
			const n = snap.nodes[id];
			n.keys.forEach((k, i) => {
				keyPos.set(k.id, {
					x: r.x + NODE_PAD + i * CELL,
					y: r.y + NODE_PAD,
					leaf: n.leaf,
					v: k.v,
					from: k.from,
					node: id,
				});
			});
			n.kids.forEach((c, i) => {
				parentOf.set(c, { pid: id, idx: i });
			});
			const isRoot = id === snap.root && snap.levels[0].length === 1;
			title.set(id, isRoot ? "root" : n.leaf ? "leaf" : "internal");
		}
		if (snap.float) {
			// 위로 옮기는 key: 새 root 가 생길 자리(가운데 맨 위)의 첫 칸에 떠 있다
			if (snap.levels[0].length !== 2 || !ROW_Y[L + 1]) {
				throw new Error(
					"root 가 아닌 internal split 은 이 배치가 다루지 않는다",
				);
			}
			keyPos.set(snap.float.id, {
				x: W / 2 - nodeW(MAX_KEYS) / 2 + NODE_PAD,
				y: ROW_Y[L + 1][0] + NODE_PAD,
				leaf: false,
				v: snap.float.v,
				from: null,
				node: null,
			});
		}
		return { snap, rect, keyPos, parentOf, title };
	}
	for (const f of frames) f.lay = layoutOf(f.snap);
	// 이 장면으로 오면서 둘로 나뉘는 node (split 의 왼쪽). 나뉘는 동안 상자 폭을 따로 계산한다
	frames.forEach((f, i) => {
		f.lay.cut = new Set();
		if (i === 0) return;
		for (const n of Object.values(f.snap.nodes)) {
			if (n.from && !frames[i - 1].snap.nodes[n.id]) f.lay.cut.add(n.from);
		}
	});
	const LAY0 = frames[0].lay;
	const prevOf = (f) => frames[frames.indexOf(f) - 1];

	// t 의 트리: 두 장면 A → B 사이의 u (0..1). 머물러 있으면 A 와 B 가 같다. k 는 다 옮겨 온 장면의 번호
	function treeAt(t) {
		let i = 0;
		for (let n = 1; n < frames.length; n++) if (t >= frames[n].start) i = n;
		const f = frames[i];
		if (i > 0 && t < f.start + f.dur) {
			return {
				A: frames[i - 1].lay,
				B: f.lay,
				u: (t - f.start) / f.dur,
				k: i - 1,
			};
		}
		return { A: f.lay, B: f.lay, u: 1, k: i };
	}

	// ───────── 미리 계산: 강조 시각표 ─────────
	// node · key · 연결선이 언제 어떤 색으로 강조되는가. seek 는 이 표를 조회만 한다.

	const nodeMarks = new Map(); // id → [{ a, b, hot, size, fill, flashAt }]
	const keyMarks = new Map(); // key id → [{ a, b, color, glow }]
	const edgeMarks = new Map(); // 자식 id → [{ a, b }]
	const linkMarks = new Map(); // leaf id → [{ a, b }]
	const slotMarks = []; // { id, slot, a, b, color } slot 이 null 이면 그 node 의 빈 칸 전부
	const tags = []; // leaf 아래에 찍는 기호 { key, a, b, text, color }
	const reads = []; // page 를 읽는 순간 { t, op }
	const push = (map, id, value) => {
		if (!map.has(id)) map.set(id, []);
		map.get(id).push(value);
	};
	const markNode = (id, a, b, hot, size = "md", extra = {}) =>
		push(nodeMarks, id, { a, b, hot, size, fill: 1, ...extra });
	const markKey = (id, a, b, color, extra = {}) =>
		push(keyMarks, id, { a, b, color, ...extra });

	// 토큰(찾거나 넣는 key 칩)의 길. segs: [{ t0, t1, a, b }] (t0 전에는 a, t1 뒤에는 b 에 있다)
	const tokens = [];
	const above = (lay, id) => {
		const r = lay.rect.get(id);
		return { x: r.x + r.w / 2, y: r.y - TOKEN_LIFT };
	};
	// root 에서 leaf 까지 내려가는 길과 그 길의 강조. until 은 경로(연결선) 강조가 남아 있는 끝 시각
	function planDescent(op, lay, time, opId, until) {
		const ids = [...op.path.map((p) => p.id), op.leaf];
		const segs = [];
		ids.forEach((id, i) => {
			reads.push({ t: time.arrive[i], op: opId });
			if (i === ids.length - 1) return;
			const r = lay.rect.get(id);
			const p = op.path[i];
			const port = {
				x: r.x + NODE_PAD + p.slot * CELL,
				y: r.y + NODE_H + PORT_DROP,
			};
			const go = time.leave[i];
			segs.push({ t0: go, t1: go + HOP_DUR, a: above(lay, id), b: port });
			segs.push({
				t0: go + HOP_DUR,
				t1: time.arrive[i + 1],
				a: port,
				b: above(lay, ids[i + 1]),
			});
			// 지금 읽는 node (accent), 견주는 길잡이 key (yellow), 고른 자식으로 가는 연결선 (cyan)
			markNode(id, time.arrive[i], go + HOP_DUR, "accent", "lg");
			const keys = lay.snap.nodes[id].keys;
			for (const k of [keys[p.slot - 1], keys[p.slot]]) {
				if (k) markKey(k.id, time.cmp[i], time.cmp[i] + 0.9, "yellow");
			}
			push(edgeMarks, ids[i + 1], { a: go, b: until });
		});
		return { segs, start: above(lay, ids[0]), ids };
	}

	// 03 찾기
	{
		const time = TL.find;
		const plan = planDescent(find, LAY0, time, "find", time.out);
		const leafAt = time.arrive[time.arrive.length - 1];
		markNode(find.leaf, leafAt, time.found, "accent", "lg");
		markNode(find.leaf, time.found, time.out, "green", "md", {
			fill: 0.5,
			flashAt: time.found,
		});
		markKey(find.keyId, time.found, time.out, "green", { glow: true });
		tags.push({
			key: find.keyId,
			a: time.found,
			b: time.out,
			text: "✓",
			color: "green",
		});
		tokens.push({
			label: String(find.key),
			tIn: time.in,
			tOut: time.out,
			...plan,
		});
	}

	// 04 · 05 삽입
	inserts.forEach((op, k) => {
		const time = TL.insert[k];
		const mine = frames.filter((f) => f.op === op);
		const place = mine[0];
		const before = prevOf(place).lay;
		const opId = `insert${op.key}`;
		const last = mine[mine.length - 1];
		const plan = planDescent(op, before, time, opId, endOf(last) + 0.6);
		const leafAt = time.arrive[time.arrive.length - 1];
		// 넣을 자리로 내려앉는다
		const slot = place.lay.keyPos.get(place.phase.key);
		plan.segs.push({
			t0: place.start,
			t1: endOf(place),
			a: above(before, op.leaf),
			b: { x: slot.x + CELL / 2, y: slot.y + (NODE_H - 2 * NODE_PAD) / 2 },
		});
		tokens.push({
			label: String(op.key),
			tIn: time.in,
			tOut: endOf(place),
			sink: place.start + place.dur * 0.55, // 이때부터 칸에 스며들며 흐려진다
			...plan,
		});
		markNode(op.leaf, leafAt, endOf(place), "accent", "lg");
		if (place.phase.overflow) {
			// 넘친 leaf: split 이 시작되고 조금 뒤까지 red
			const split = mine[1];
			markNode(
				op.leaf,
				endOf(place),
				split.start + split.dur * 0.5,
				"red",
				"md",
				{
					flashAt: endOf(place),
					beat: true,
				},
			);
		} else {
			// 자리가 있었다: 넣을 칸을 미리 보이고, 넣은 뒤 green
			slotMarks.push({
				id: op.leaf,
				slot: place.phase.index,
				a: leafAt,
				b: place.start + place.dur * 0.6,
				color: "green",
			});
			markNode(op.leaf, endOf(place), endOf(place) + 1.0, "green", "md", {
				fill: 0.5,
				flashAt: endOf(place),
			});
			markKey(
				place.phase.key,
				endOf(place) - 0.1,
				endOf(place) + 1.0,
				"green",
				{
					glow: true,
				},
			);
		}
		for (const f of mine.slice(1)) {
			const ph = f.phase;
			if (ph.type === "split" && ph.leaf) {
				// 새 leaf 가 떨어져 나온 뒤 잠깐 자기 색으로 켜진다
				markNode(ph.right, f.start + f.dur * 0.5, endOf(f) + 1.6, undefined);
			} else if (ph.type === "split") {
				// internal split: 위로 옮기는 key 가 accent 로 떠오른다
				const next = mine[mine.indexOf(f) + 1];
				markKey(ph.up.id, f.start - 0.3, endOf(next) + 1.0, "accent", {
					glow: true,
				});
			} else if (ph.type === "raise") {
				// 부모에 key 가 들어간다. 복사해 올린 key 는 닿은 뒤에도 잠깐 accent 로 남는다
				// (04 의 복사는 그 단계가 끝날 때까지: leaf 에 남은 원본과 나란히 보인다)
				const until = f === F.raise35 ? S.root - 0.2 : endOf(f) + 1.4;
				markKey(ph.key, f.start, until, "accent", { glow: true });
				if (ph.overflow) {
					const split = mine[mine.indexOf(f) + 1];
					markNode(
						ph.parent,
						endOf(f),
						split.start + split.dur * 0.4,
						"red",
						"md",
						{
							flashAt: endOf(f),
							beat: true,
						},
					);
				} else if (ph.newRoot) {
					markNode(
						ph.parent,
						f.start + f.dur * 0.3,
						endOf(f) + 1.0,
						"accent",
						"lg",
						{
							flashAt: endOf(f),
						},
					);
				} else {
					markNode(ph.parent, endOf(f) - 0.1, endOf(f) + 1.6, "accent", "md", {
						flashAt: endOf(f),
					});
				}
			}
		}
	});
	// 04 의 끝: 복사한 key 의 원본이 leaf 에 남아 있다
	const KEPT_AT = endOf(F.raise35) + 0.8;
	{
		const copy = F.raise35.lay.keyPos.get(F.raise35.phase.key);
		markKey(copy.from, KEPT_AT, S.root - 0.2, "green", { glow: true });
	}
	// 05 의 끝: 모든 leaf 의 깊이가 같다
	for (const id of sc.final.levels[sc.final.levels.length - 1]) {
		markNode(id, TL.sameDepth, TL.sameDepth + 1.3, undefined, "md", {
			flashAt: TL.sameDepth,
		});
	}

	// 02 구조: internal node, leaf 와 값, leaf 연결
	markNode(sc.built.root, TL.inner, TL.leaves - 0.2, "accent", "lg");
	sc.built.levels[1].forEach((id, i) => {
		markNode(id, TL.leaves, S.find - 0.2, undefined, "md", { fill: 0.6 });
		if (sc.built.nodes[id].next) {
			push(linkMarks, id, {
				a: TL.links + i * TL.linkGap,
				b: S.find - 0.2,
			});
		}
		push(edgeMarks, id, { a: TL.inner + 0.3, b: TL.leaves - 0.2 });
	});
	for (const id of [sc.built.root, ...sc.built.levels[1]]) {
		slotMarks.push({
			id,
			slot: null,
			a: TL.slots,
			b: TL.inner - 0.2,
			color: "accent",
		});
	}

	// 06 범위 검색: lo 가 있을 leaf 로 내려간 뒤 leaf 연결을 따라간다
	const LAYF = frames[frames.length - 1].lay;
	const scanEvents = []; // key 를 하나씩 보는 순간 { t, id, v, act, leaf }
	const scanMoves = []; // 옆 leaf 로 가는 순간 { t0, t1, from, to }
	{
		const time = TL.scan;
		const out = time.stop + 0.4;
		// scan 은 내려간 leaf 를 visits 의 첫 항목으로 돌려준다
		const plan = planDescent(
			{ path: scan.path, leaf: scan.visits[0].leaf },
			LAYF,
			time,
			"scan",
			S.recap,
		);
		let leaveAt = 0;
		scan.visits.forEach((visit, v) => {
			const arriveAt =
				v === 0 ? time.arrive[time.arrive.length - 1] : scanMoves[v - 1].t1;
			if (v > 0) reads.push({ t: arriveAt, op: "scan" });
			let last = time.visit[v];
			visit.keys.forEach((k, i) => {
				const at =
					k.act === "stop" ? time.stop : time.visit[v] + i * time.keyGap;
				last = at;
				scanEvents.push({
					t: at,
					id: k.id,
					v: k.v,
					act: k.act,
					leaf: visit.leaf,
				});
				if (k.act === "take") {
					markKey(k.id, at, S.recap, "green", { glow: true });
					tags.push({
						key: k.id,
						a: at,
						b: S.recap,
						text: "✓",
						color: "green",
					});
				} else if (k.act === "stop") {
					markKey(k.id, at, S.recap, "red", { glow: true });
					tags.push({ key: k.id, a: at, b: S.recap, text: "✗", color: "red" });
				} else {
					markKey(k.id, at, S.recap, "faint");
				}
			});
			const stopped = visit.keys.some((k) => k.act === "stop");
			leaveAt = stopped ? out : last + time.moveLag;
			markNode(visit.leaf, arriveAt, leaveAt + 0.1, "accent", "lg");
			if (!stopped && v + 1 < scan.visits.length) {
				const to = scan.visits[v + 1].leaf;
				scanMoves.push({
					t0: leaveAt,
					t1: leaveAt + time.moveDur,
					from: visit.leaf,
					to,
				});
				plan.segs.push({
					t0: leaveAt,
					t1: leaveAt + time.moveDur,
					a: above(LAYF, visit.leaf),
					b: above(LAYF, to),
				});
				push(linkMarks, visit.leaf, { a: leaveAt - 0.1, b: S.recap });
			}
		});
		tokens.push({
			label: `${scan.lo}~${scan.hi}`,
			tIn: time.in,
			tOut: out + 0.3,
			...plan,
		});
	}
	const SCAN_STOP = scanEvents.find((e) => e.act === "stop");
	const SCAN_DONE = TL.scan.stop + 0.6; // 결과 줄이 나오는 시각
	reads.sort((a, b) => a.t - b.t);

	// 강조 조회
	const REST = { emph: 0, hot: undefined, fill: 0, glow: 0, size: "md" };
	function lookOf(id, t) {
		let m = null;
		for (const x of nodeMarks.get(id) ?? []) {
			if (t >= x.a && t < x.b && (!m || x.a >= m.a)) m = x;
		}
		if (!m) return REST;
		// emph 는 불리언이다 (0 아니면 1). 배경색과 빛만 부드럽게 켜지고 꺼진다. pulse 는 빛의 세기에만 쓴다
		const on = tween(t, m.a, 0.2) * (1 - tween(t, m.b - 0.25, 0.25));
		const beat = m.size === "lg" || m.beat ? 0.7 + 0.3 * pulse(t - m.a) : 0.55;
		return {
			emph: 1,
			hot: m.hot,
			fill: m.fill * on,
			glow: on * (beat + (m.flashAt != null ? flash(t, m.flashAt) : 0)),
			size: m.size,
		};
	}
	function keyLook(id, t) {
		let m = null;
		for (const x of keyMarks.get(id) ?? []) {
			if (t >= x.a && t < x.b && (!m || x.a >= m.a)) m = x;
		}
		if (!m) return null;
		const k = tween(t, m.a, 0.15) * (1 - tween(t, m.b - 0.3, 0.3));
		return { color: m.color, k, glow: m.glow ? k : 0, since: m.a };
	}
	const spanK = (marks, t) => {
		let k = 0;
		for (const m of marks ?? []) {
			if (t >= m.a && t < m.b) {
				k = Math.max(k, tween(t, m.a, 0.25) * (1 - tween(t, m.b - 0.3, 0.3)));
			}
		}
		return k;
	};
	const readsOf = (op, t) =>
		reads.filter((r) => r.op === op && t >= r.t).length;
	const readTimes = (op) => reads.filter((r) => r.op === op).map((r) => r.t);

	// ───────── 미리 계산: 01 의 이진 트리 경로 ─────────

	// 내려가는 길 하나. 갈림마다 왼쪽 · 오른쪽을 seed 로 고르고, 깊어질수록 옆으로 덜 벌어진다
	const binPath = (() => {
		const rand = mulberry32(20261207);
		const pts = [];
		let x = BIN_X;
		for (let i = 0; i < calc.binLevels; i++) {
			const step = Math.max(7, 30 * 0.72 ** i);
			let dir = rand() < 0.5 ? -1 : 1;
			// 길이 한쪽으로 쏠리지 않게 열의 가운데 띠 안에서만 오간다
			if (Math.abs(x + dir * step - BIN_X) > BIN_SWAY) dir = -dir;
			pts.push({ x, y: BIN_Y + i * BIN_PITCH, dir, step });
			x += dir * step;
		}
		return pts;
	})();
	// t 까지 읽은 node 수 (이진 트리) 와 page 수 (B+tree)
	const binCount = (t) =>
		t < TL.binWalk
			? 0
			: Math.min(
					calc.binLevels,
					1 +
						Math.floor(
							((t - TL.binWalk) / TL.binWalkDur) * (calc.binLevels - 1) + 1e-9,
						),
				);
	const HOPS = Array.from(
		{ length: calc.levels },
		(_, i) => TL.hop + i * TL.hopGap,
	);
	const HOP_END = HOPS[HOPS.length - 1];
	const bptCount = (t) => HOPS.filter((at) => t >= at).length;
	const pageAt = (i) => (i === 0 ? TL.page : TL.pages + (i - 1) * TL.pageGap);

	// ───────── DOM: main ─────────

	const main = frame.main;
	const paint = setupCanvas(main, {
		x: -PADC,
		y: -PADC,
		width: W + 2 * PADC,
		height: H + 2 * PADC,
		className: "bpt-canvas",
	});
	const ctx = paint.ctx;

	// 01: 두 열의 제목과 큰 숫자, 계산 줄
	const headOf = (cls, name, subs, x) => {
		const el = node(main, "div", `bpt-head ${cls}`);
		el.style.left = px(x);
		node(el, "div", "bpt-head-name", name);
		for (const sub of subs) node(el, "div", "bpt-head-sub", sub);
		return el;
	};
	const countOf = (cls, unit, x, y) => {
		const el = node(main, "div", `bpt-count ${cls}`);
		el.style.left = px(x);
		el.style.top = px(y);
		const line = node(el, "div", "bpt-count-line");
		const numEl = node(line, "span", "bpt-count-num");
		node(line, "span", "bpt-count-unit", unit);
		const sub = node(el, "div", "bpt-count-sub");
		return { el, numEl, sub };
	};
	// 두 열의 가정은 같다: node 하나를 읽는 데 page 읽기 한 번. 이진 트리 열은 폭이 좁아 두 줄로 적는다
	const binHead = headOf(
		"bpt-bin-head",
		"이진 트리",
		["node 하나에 key 1개", "node 하나 = page 하나"],
		0,
	);
	const bptHead = headOf(
		"bpt-bpt-head",
		"B+tree",
		["node 하나 = page 하나 · key 를 가득 담는다"],
		BPT_X,
	);
	const binCountEl = countOf("bpt-red", "단", 196, 252);
	const bptCountEl = countOf("bpt-green", "단", BPT_X + PAGE_W + 36, 150);
	const CALC_ROWS = [
		{
			label: "page",
			text: `${calc.pageBytes / 1024}KB = ${comma(calc.pageBytes)} byte`,
			note: "InnoDB 기본값",
		},
		{
			label: "key + pointer",
			text: `${calc.keyBytes} + ${calc.ptrBytes} = ${calc.entry} byte`,
			note: "가정",
		},
		{
			label: "fanout",
			text: `${comma(calc.pageBytes)} ÷ ${calc.entry} = ${comma(calc.fanout)}`,
			note: "갈래 (자식 수)",
			tone: "accent",
		},
		{
			label: `${calc.levels}단`,
			text: `${comma(calc.fanout)}³ ≈ ${CAP_TXT} key`,
			note: `${KEYS_TXT} 개가 들어간다`,
			tone: "green",
		},
	];
	const calcEl = node(main, "div", "bpt-calc");
	calcEl.style.left = px(BPT_X);
	calcEl.style.top = px(344);
	calcEl.style.width = px(W - BPT_X);
	const calcRows = CALC_ROWS.map((r, i) => {
		const row = node(calcEl, "div", "bpt-calc-row");
		node(row, "span", "bpt-calc-label", r.label);
		const text = node(
			row,
			"span",
			`bpt-calc-text${r.tone ? ` bpt-${r.tone}` : ""}`,
			r.text,
		);
		node(row, "span", "bpt-calc-note", r.note);
		return { row, text, tone: r.tone, at: TL.calc[i] };
	});
	// 각주: 위 계산은 page 가 가득 찼다고 본 값이다. 절반만 차도 같은 단 수에 든다 (model 이 확인한다)
	const calcNote = node(
		calcEl,
		"div",
		"bpt-calc-foot",
		`page 가 절반만 차도 ${calc.halfFanout}³ ≈ ${HALF_TXT} key 라서 ${calc.levels}단 그대로다`,
	);

	// 02~06: 왼쪽 위 "연산" 카드와 오른쪽 위 "규칙" 카드. 상자는 하나씩이고 안의 쪽(page)만 바뀐다
	const TITLE_UP = (SMALL * LEAD) / 2; // 제목이 윗선 위로 나온 만큼 상자를 내려 둔다
	const CARD_PAD_T = TITLE_UP + 4 - BOX.grow;
	const CARD_H = Math.ceil(
		2 * BOX.border +
			CARD_PAD_T +
			CARD_ROWS * CARD_ROW_H +
			(SP.boxPadY - BOX.grow),
	);
	const cardOf = (cls, title, x) => {
		const el = node(main, "div", `xk-box bpt-card ${cls}`);
		el.style.left = px(x);
		el.style.top = px(TITLE_UP);
		el.style.width = px(CARD_W);
		el.style.height = px(CARD_H);
		el.style.setProperty("--bpt-row-h", px(CARD_ROW_H));
		el.style.setProperty("--bpt-card-pad-t", px(CARD_PAD_T));
		const titleEl = node(el, "div", "xk-pane-title", title);
		return { el, titleEl, pages: [] };
	};
	const opCard = cardOf("bpt-op", "연산", 0);
	const ruleCard = cardOf("bpt-rule", "규칙", W - CARD_W);

	// 연산 카드의 쪽: 머리 한 줄(연산 이름) + 줄(이름 · 값). 줄은 그 일이 일어나는 시각에 나타난다
	const OP_LABEL_W = 104;
	function opPage({ from, to, head, rows }) {
		const el = node(opCard.el, "div", "bpt-page");
		node(el, "div", "bpt-op-head", head);
		const items = rows.map((r) => {
			const row = node(el, "div", "bpt-row");
			node(row, "span", "bpt-row-label", r.label);
			const text = node(
				row,
				"span",
				`bpt-row-text${r.tone ? ` bpt-${r.tone}` : ""}`,
				r.text,
			);
			return { row, text, at: r.at, tone: r.tone };
		});
		opCard.pages.push({ el, from, to, items });
	}
	opCard.el.style.setProperty("--bpt-label-w", px(OP_LABEL_W));
	const leafAfter = (f) => list(keysOf(f.snap, f.phase.node));
	const rootSlotText = (p, key) => `${p.lo ?? "−∞"} ≤ ${key} < ${p.hi ?? "∞"}`;
	opPage({
		from: TL.tree + 0.2,
		to: S.find,
		head: `key ${BUILD_KEYS.length}개를 차례로 insert`,
		rows: [
			{ label: "순서", text: BUILD_KEYS.join(" "), at: TL.tree + 0.5 },
			{
				label: "root",
				text: `${list(keysOf(sc.built, sc.built.root))} · 자식 leaf ${sc.built.nodes[sc.built.root].kids.length}개`,
				at: TL.tree + 0.8,
			},
			{
				label: "leaf",
				text: `${leafCount(sc.built)}개 · key ${keyCount(sc.built)}개`,
				at: TL.tree + 1.0,
			},
			{ label: "높이", text: String(heightOf(sc.built)), at: TL.tree + 1.2 },
		],
	});
	opPage({
		from: S.find,
		to: S.leaf,
		head: `find(${find.key})`,
		rows: [
			{
				label: "root",
				text: rootSlotText(find.path[0], find.key),
				at: TL.find.cmp[0],
				tone: "yellow",
			},
			{
				label: "자식",
				text: `${ORDINAL[find.path[0].slot]} 자식 leaf 로 내려감`,
				at: TL.find.leave[0],
				tone: "cyan",
			},
			{
				label: "leaf",
				text: `${list(keysOf(sc.built, find.leaf))} 에서 ${find.key} 찾음 ✓`,
				at: TL.find.found,
				tone: "green",
			},
			{
				label: "page",
				text: `${find.pagesRead}개 읽음 = 높이 ${heightOf(sc.built)}`,
				at: TL.find.found + 0.6,
			},
		],
	});
	opPage({
		from: S.leaf,
		to: TL.insert[0].pageTo,
		head: `insert(${ins45.key})`,
		rows: [
			{
				label: "root",
				text: rootSlotText(ins45.path[0], ins45.key),
				at: TL.insert[0].cmp[0],
				tone: "yellow",
			},
			{
				label: "leaf",
				text: `${list(ins45.leafKeysBefore)} · 자리 하나 있음`,
				at: TL.insert[0].arrive[1],
			},
			{
				label: "넣기",
				text: `${leafAfter(F.place45)} ✓`,
				at: endOf(F.place45),
				tone: "green",
			},
			{
				label: "page",
				text: `${ins45.pagesRead}개 읽고 ${ins45.pagesWritten}개 고침`,
				at: endOf(F.place45) + 0.3,
			},
		],
	});
	opPage({
		from: TL.insert[0].pageTo,
		to: TL.insert[1].pageTo,
		head: `insert(${ins35.key})`,
		rows: [
			{
				label: "leaf",
				text: `${leafAfter(F.place35)} · 넘침 ✗`,
				at: endOf(F.place35),
				tone: "red",
			},
			{
				label: "split",
				text: `${list(F.split35.phase.left)} | ${list(F.split35.phase.rightKeys)}`,
				at: F.split35.start + 0.4,
			},
			{
				label: "복사",
				text: `${F.raise35.phase.value} → root ${list(keysOf(F.raise35.snap, F.raise35.phase.parent))} ✓`,
				at: endOf(F.raise35),
				tone: "green",
			},
			{
				label: "page",
				text: `${ins35.pagesRead}개 읽고 ${ins35.pagesWritten}개 고침`,
				at: endOf(F.raise35) + 0.4,
			},
		],
	});
	opPage({
		from: TL.insert[1].pageTo,
		to: TL.insert[2].pageTo,
		head: `insert(${ins15.key})`,
		rows: [
			{
				label: "leaf",
				text: `${list(F.split15.phase.left)} | ${list(F.split15.phase.rightKeys)} 나뉨`,
				at: F.split15.start + 0.3,
			},
			{
				label: "복사",
				text: `${F.raise15.phase.value} → root · key ${FULL}개 ✗`,
				at: endOf(F.raise15),
				tone: "red",
			},
			{
				label: "split",
				text: `${list(F.rootSplit.phase.left)} ↑${F.rootSplit.phase.up.v} ${list(F.rootSplit.phase.rightKeys)}`,
				at: F.rootSplit.start + 0.4,
			},
			{
				label: "새 root",
				text: `${list(keysOf(F.newRoot.snap, F.newRoot.phase.parent))} · 높이 ${heightOf(F.newRoot.snap)} ✓`,
				at: endOf(F.newRoot),
				tone: "green",
			},
		],
	});
	opPage({
		from: S.scan,
		to: END_TREE,
		head: `scan(${scan.lo}, ${scan.hi})`,
		rows: [
			{
				label: "찾기",
				text: `${scan.lo} 가 있을 leaf ${list(keysOf(sc.final, scan.visits[0].leaf))}`,
				at: TL.scan.arrive[TL.scan.arrive.length - 1],
			},
			{
				label: "next",
				text: scan.visits
					.slice(1)
					.map((v) => list(keysOf(sc.final, v.leaf)))
					.join(" → "),
				at: scanMoves[0].t0,
				tone: "cyan",
			},
			{
				label: "멈춤",
				text: `${SCAN_STOP.v} > ${scan.hi} ✗`,
				at: SCAN_STOP.t,
				tone: "red",
			},
			{
				label: "결과",
				text: `${scan.result.join(" ")} · page ${scan.pagesRead}개`,
				at: SCAN_DONE,
				tone: "green",
			},
		],
	});

	// 규칙 카드의 쪽. no 는 차례 번호, sub 는 들여 쓴 보조 줄, mark 는 종류 색 표본
	function rulePage({ from, to, title, rows }) {
		const el = node(ruleCard.el, "div", "bpt-page");
		const items = rows.map((r) => {
			const row = node(
				el,
				"div",
				`bpt-rule-row${r.sub ? " is-sub" : ""}${r.tone ? ` bpt-${r.tone}` : ""}`,
			);
			if (r.mark) {
				node(row, "span", `xk-box xk-box-${r.mark} bpt-mark`);
			} else {
				node(row, "span", "bpt-rule-no", r.no ?? "");
			}
			const text = node(row, "span", "bpt-rule-text", r.text);
			return { row, text, at: r.at, tone: r.tone };
		});
		ruleCard.pages.push({ el, from, to, title, items });
	}
	rulePage({
		from: TL.tree,
		to: S.find,
		title: "구조",
		rows: [
			{
				text: `key 최대 ${MAX_KEYS}개 · 자식은 최대 ${FULL}개`,
				at: TL.slots,
				no: "·",
			},
			{ text: "internal node", at: TL.inner, mark: KIND.internal },
			{ text: "길잡이 key + 자식 pointer", at: TL.inner + 0.2, sub: true },
			{ text: "leaf node", at: TL.leaves, mark: KIND.leaf },
			{ text: "key + 값 · 옆 leaf 로 연결", at: TL.leaves + 0.2, sub: true },
		],
	});
	rulePage({
		from: S.find,
		to: S.leaf,
		title: "찾기",
		rows: [
			{ no: "1", text: "root 에서 시작한다", at: TL.find.in },
			{
				no: "2",
				text: "key < K 이면 K 의 왼쪽 자식",
				at: TL.find.cmp[0] - 0.3,
			},
			{
				text: "key ≥ K 이면 K 의 오른쪽 자식",
				at: TL.find.cmp[0] - 0.1,
				sub: true,
			},
			{
				no: "3",
				text: "leaf 에 닿으면 그 안에서 찾는다",
				at: TL.find.arrive[1],
			},
			{
				no: "=",
				text: "page 읽기 = 높이",
				at: TL.find.found + 0.6,
				tone: "green",
			},
		],
	});
	rulePage({
		from: S.leaf,
		to: endOf(F.raise15),
		title: "삽입 · leaf",
		rows: [
			{ no: "1", text: "들어갈 leaf 를 찾는다", at: TL.insert[0].in },
			{
				no: "2",
				text: "자리가 있으면 그대로 넣는다",
				at: TL.insert[0].arrive[1],
			},
			{
				no: "3",
				text: `key 가 ${FULL}개가 되면 split`,
				at: endOf(F.place35),
			},
			{
				text: `앞 ${KEEP}개는 남고 뒤 ${FULL - KEEP}개는 새 leaf`,
				at: F.split35.start,
				sub: true,
			},
			{
				text: "새 leaf 첫 key 를 부모에 복사",
				at: F.raise35.start - 0.3,
				sub: true,
			},
		],
	});
	rulePage({
		from: endOf(F.raise15),
		to: S.scan,
		title: "삽입 · internal node",
		rows: [
			{
				no: "4",
				text: `internal node 도 ${FULL}개면 split`,
				at: endOf(F.raise15) + 0.2,
			},
			{
				text: `앞 ${KEEP}개 · 올릴 1개 · 뒤 ${FULL - KEEP - 1}개`,
				at: F.rootSplit.start - 0.2,
				sub: true,
			},
			{
				// 올릴 key 의 자리는 교재마다 다르다. 이 편이 정한 자리임을 밝힌다
				text: `여기서는 ${ORDINAL[KEEP]} key 를 위로 옮긴다`,
				at: F.rootSplit.start + 0.3,
				sub: true,
			},
			{
				no: "5",
				text: "root 가 나뉘면 새 root 를 둔다",
				at: F.newRoot.start,
			},
			{
				text: "높이 + 1",
				at: endOf(F.newRoot),
				sub: true,
				tone: "green",
			},
		],
	});
	rulePage({
		from: S.scan,
		to: END_TREE,
		title: "범위 검색",
		rows: [
			{ no: "·", text: `lo = ${scan.lo} · hi = ${scan.hi}`, at: S.scan + 0.2 },
			{ no: "1", text: "lo 가 있을 leaf 를 찾는다", at: TL.scan.in },
			{
				no: "2",
				text: "leaf 의 key 를 왼쪽부터 읽는다",
				at: scanEvents[0].t - 0.1,
			},
			{ no: "3", text: "next 로 옆 leaf 로 간다", at: scanMoves[0].t0 - 0.1 },
			{
				no: "4",
				text: "hi 보다 큰 key 에서 멈춘다",
				at: SCAN_STOP.t,
				tone: "red",
			},
		],
	});

	// 07: 정리. 한 줄씩이고, 가장 긴 줄이 main 폭에 닿도록 묶음 전체를 키운다 (ready 때 잰다)
	const RECAP = [
		{
			title: "강점",
			mark: "+",
			tone: "good",
			items: [
				"찾기: root 에서 leaf 까지 한 경로다. page 읽기 = 높이",
				"범위 검색: 시작 leaf 를 찾은 뒤 leaf 연결만 따라간다",
				"균형: 높이는 root 가 나뉠 때만 늘어 모든 leaf 의 깊이가 같다",
			],
		},
		{
			title: "비용",
			mark: "−",
			tone: "bad",
			items: [
				"쓰기: 삽입마다 leaf page 를 찾아 고친다. split 이면 여러 page 다",
				// 약자 풀이를 붙이면 main 폭을 넘어서 \n 에서 두 줄로 나눈다
				"삽입이 조회보다 훨씬 많으면 변경을 모아 쓰는\nLSM-tree(Log-Structured Merge-tree) 가 유리하다",
			],
		},
		{
			title: "더 알아 둘 것",
			mark: "·",
			tone: "use",
			items: [
				// 빌리기 · 합치기는 교과서의 규칙이다. 실제 엔진은 다르게 하기도 한다 (PostgreSQL 은 다 빈 page 만 지운다: nbtree README)
				"교과서 B+tree 의 삭제: key 가 모자라면 이웃에서 빌리거나 합친다",
				// key: 마지막 자막이 이 말을 할 때 accent 로 켜지는 부분
				{
					text: "B-tree 계열을 쓰는 index: MySQL InnoDB · PostgreSQL · SQLite",
					key: "B-tree 계열",
				},
			],
		},
	];
	const recapEl = node(main, "div", "bpt-recap");
	const RECAP_LEAD = 1.5;
	recapEl.style.setProperty("--bpt-recap-lead", String(RECAP_LEAD));
	const recapItems = [];
	const recapMarks = [];
	const recapKeys = []; // 자막이 가리킬 때 켜지는 글자와 그 줄의 기호
	let nRecapLines = 0; // 정리 줄(제목 제외)의 글줄 수. 한 줄이 \n 으로 두 글줄이 되기도 한다
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 기호가 빛나는 시각
	const recapAt = (i) => TL.recap + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		recapItems.push(node(recapEl, "div", "bpt-recap-title", group.title));
		for (const entry of group.items) {
			const { text, key } = typeof entry === "string" ? { text: entry } : entry;
			nRecapLines += text.split("\n").length;
			const item = node(
				recapEl,
				"div",
				`bpt-recap-item bpt-recap-${group.tone}`,
			);
			const mark = node(item, "span", "bpt-recap-mark", group.mark);
			if (key) {
				const at = text.indexOf(key);
				if (at < 0) throw new Error(`정리 줄에 없는 말: ${key}`);
				const line = node(item, "span", "bpt-recap-text");
				node(line, "span", "", text.slice(0, at));
				recapKeys.push(node(line, "span", "bpt-recap-key", key), mark);
				node(line, "span", "", text.slice(at + key.length));
			} else {
				node(item, "span", "bpt-recap-text", text);
			}
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}
	const nRecapItems = recapMarks.length;
	const recapFixed =
		RECAP.length * BODY * LEAD + nRecapLines * BODY * RECAP_LEAD;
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
		put(recapEl, "--bpt-recap-gap", px(gap));
		put(recapEl, "--bpt-recap-group-gap", px(gap * 2.5));
	}
	layoutRecap();

	// ───────── DOM: side ─────────

	// 위: bplustree.py (CODE_ROWS 줄짜리 창을 넘겨 가며 본다). 아래: 연산 기록 로그.
	// 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고, 코드 창은 side 의 나머지를 kit fit 으로 채운다
	const TITLE_IN = TITLE_UP + SP.border;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "bplustree.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE_ROWS,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "연산 기록" });

	// 코드 줄이 쳐지는 시각: 장면이 그 코드를 쓰기 전에 함수째로 나온다
	const [, NODE_END] = blockOf("Node");
	const [FIND_LEAF_0] = blockOf("find_leaf");
	const [, FIND_END] = blockOf("find");
	const [INSERT_0, INSERT_END] = blockOf("insert");
	const [SPLIT_0, SPLIT_END] = blockOf("split");
	const [SCAN_0, SCAN_END] = blockOf("scan");
	const codeEvents = [];
	for (const [from, to, at] of [
		[0, NODE_END + 1, TL.sideIn],
		[FIND_LEAF_0, FIND_END + 1, TL.inner],
		[INSERT_0, INSERT_END + 1, TL.find.arrive[1]],
		[SPLIT_0, SPLIT_END + 1, endOf(F.place45) + 0.2],
		[SCAN_0, SCAN_END + 1, TL.sameDepth - 1.2],
	]) {
		let clock = at;
		for (let i = from; i < to; i++) {
			const dur = Math.max(1, [...CODE[i]].length) * TYPE;
			codeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.04;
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
	// 창의 맨 윗줄. 함수가 창에 다 들어오도록 넘긴다: 처음 · insert · split · scan
	const VIEW = {
		top: 0,
		insert: INSERT_0 - 3,
		split: SPLIT_END - CODE_ROWS + 1,
		scan: CODE.length - CODE_ROWS,
	};
	const SCROLLS = [
		[S.leaf - 0.3, VIEW.insert],
		[F.split35.start - 0.3, VIEW.split],
		[S.root - 0.3, VIEW.insert],
		[F.rootSplit.start - 0.4, VIEW.split],
		[F.newRoot.start - 0.4, VIEW.insert],
		[S.scan - 0.3, VIEW.scan],
	];
	function scrollAt(t) {
		let top = VIEW.top;
		for (const [at, to] of SCROLLS) {
			top = lerp(top, to, tween(t, at, MO.move, ease.inOutCubic));
		}
		return top;
	}
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const LN = {
		max: lineOf("MAX = 3"),
		fields: [lineOf("self.leaf, self.keys"), lineOf("self.kids, self.next")],
		bisect: lineOf("i = bisect_right"),
		down: lineOf("node = node.kids[i]"),
		leaf: lineOf("return node"),
		found: lineOf("return key in leaf.keys"),
		descend: lineOf("node = find_leaf(root, key, path)"),
		insort: lineOf("insort(node.keys, key)"),
		over: lineOf("while len(node.keys) > MAX"),
		callSplit: lineOf("up, right = split(node)"),
		newRoot: [
			lineOf("if not path:"),
			lineOf("root = Node(leaf=False)"),
			lineOf("root.kids = [node]"),
			lineOf("path = [root]"),
		],
		raise: [
			lineOf("parent.keys.insert(i, up)"),
			lineOf("parent.kids.insert(i + 1, right)"),
		],
		ret: lineOf("return root"),
		cut: [
			lineOf("right = Node(node.leaf)"),
			lineOf("right.keys = node.keys[2:]"),
			lineOf("del node.keys[2:]"),
		],
		copy: [
			lineOf("if node.leaf:"),
			lineOf("up = right.keys[0]"),
			lineOf("right.next = node.next"),
			lineOf("node.next = right"),
		],
		move: [
			lineOf("else:  #"),
			lineOf("up = right.keys.pop(0)"),
			lineOf("right.kids = node.kids[3:]"),
			lineOf("del node.kids[3:]"),
		],
		scanFind: lineOf("leaf = find_leaf(root, lo, [])"),
		scanStop: [lineOf("if k > hi:"), lineOf("return out")],
		scanSkip: lineOf("if k >= lo:"),
		scanTake: lineOf("out.append(k)"),
		scanNext: lineOf("leaf = leaf.next"),
	};
	const descentMarks = (time, first) => [
		[time.in, first],
		[time.cmp[0], LN.bisect],
		[time.leave[0], LN.down],
	];
	const CODE_MARKS = [
		[TL.slots, LN.max],
		[TL.inner, LN.fields],
		[S.find - 0.2, null],
		...descentMarks(TL.find, lineOf("leaf = find_leaf(root, key, [])")),
		[TL.find.arrive[1], LN.leaf],
		[TL.find.found, LN.found],
		[S.leaf - 0.2, null],
		[TL.insert[0].in, LN.descend],
		[F.place45.start, LN.insort],
		[endOf(F.place45) + 0.5, LN.ret],
		[TL.insert[1].in, LN.descend],
		[F.place35.start, LN.insort],
		[endOf(F.place35), LN.over],
		[F.split35.start, LN.cut],
		[endOf(F.split35) + 0.2, LN.copy],
		[F.raise35.start, LN.raise],
		[S.root - 0.2, null],
		[TL.insert[2].in, LN.descend],
		[F.place15.start, LN.insort],
		[endOf(F.place15), LN.over],
		[F.split15.start, LN.callSplit],
		[F.raise15.start, LN.raise],
		[endOf(F.raise15), LN.over],
		[F.rootSplit.start, LN.move],
		[F.newRoot.start, LN.newRoot],
		[endOf(F.newRoot), LN.raise],
		[TL.sameDepth, LN.ret],
		[S.scan - 0.2, null],
		[TL.scan.in, LN.scanFind],
		...scanEvents.map((e) => [
			e.t,
			e.act === "take"
				? LN.scanTake
				: e.act === "skip"
					? LN.scanSkip
					: LN.scanStop,
		]),
		...scanMoves.map((m) => [m.t0, LN.scanNext]),
		[S.recap, null],
	].sort((a, b) => a[0] - b[0]);
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	const LOG = [
		{
			t: TL.calc[2] + 0.3,
			title: `fanout ${comma(calc.pageBytes)} ÷ ${calc.entry} = ${comma(calc.fanout)}`,
			detail: `가정: key ${calc.keyBytes} + pointer ${calc.ptrBytes} byte`,
		},
		{
			t: HOP_END + 0.1,
			title: `key ${KEYS_TXT} 개`,
			detail: `이진 트리 ${calc.binLevels}단 · B+tree ${calc.levels}단`,
			tone: "good",
		},
		{
			t: TL.tree + 1.3,
			title: `build: key ${BUILD_KEYS.length}개`,
			detail: `root 1 · leaf ${leafCount(sc.built)} · 높이 ${heightOf(sc.built)}`,
		},
		{
			t: TL.find.found + 0.1,
			title: `find(${find.key})`,
			detail: `찾음 · page ${find.pagesRead}개 읽음`,
			tone: "good",
		},
		{
			t: endOf(F.place45) + 0.1,
			title: `insert(${ins45.key})`,
			detail: `자리 있음 · page ${ins45.pagesWritten}개 고침`,
		},
		{
			t: endOf(F.raise35) + 0.1,
			title: `insert(${ins35.key})`,
			detail: `leaf split · page ${ins35.pagesWritten}개 고침`,
		},
		{
			t: endOf(F.newRoot) + 0.1,
			title: `insert(${ins15.key})`,
			detail: `root split · 높이 ${heightOf(sc.final)} · page ${ins15.pagesWritten}개 고침`,
		},
		{
			t: SCAN_DONE + 0.1,
			title: `scan(${scan.lo}, ${scan.hi})`,
			detail: `${list(scan.result)} · page ${scan.pagesRead}개 읽음`,
			tone: "good",
		},
	];

	// ───────── 자막 ─────────
	// 숫자와 key 는 model 에서 온다. &nbsp; 는 줄이 바뀔 때 조사나 한 묶음이 갈라지지 않게 묶는다
	const fp = find.path[0];
	const CAPTIONS = [
		{
			start: 0.3,
			end: 4.4,
			html: `DB(database) 는 디스크를 <em class="cyan">page</em> 단위로 읽는다. InnoDB&nbsp;의 page 는 기본 ${calc.pageBytes / 1024}KB&nbsp;다.`,
		},
		{
			start: 4.4,
			end: 9.4,
			html: `이진 트리는 node 에 key 가 하나다. key&nbsp;${KEYS_TXT}&nbsp;개면 고르게 쌓아도 <em class="red">${calc.binLevels}단</em>, 단마다 page&nbsp;를 읽을 수 있다.`,
		},
		{
			start: 9.4,
			end: 14.1,
			html: `B+tree 는 page 하나를 key 로 채운다. 이 가정에서 node 하나가 <em>${comma(calc.fanout)}갈래</em>로 갈린다.`,
		},
		{
			start: 14.1,
			end: S.shape,
			html: `그래서 <em class="green">${calc.levels}단</em>이면 key ${KEYS_TXT} 개를 담는다. page 읽기 ${calc.binLevels}번이 ${calc.levels}번으로 줄어든다.`,
		},
		{
			start: S.shape,
			end: S.shape + 3.6,
			html: `작은 예시로 본다. 여기서는 node 하나에 key&nbsp;를 <em>최대 ${MAX_KEYS}개</em>만 담는다.`,
		},
		{
			start: S.shape + 3.6,
			end: S.shape + 7.3,
			html: "<em>internal node</em> 에는 길잡이 key&nbsp;와 자식&nbsp;pointer&nbsp;만&nbsp;있다.",
		},
		{
			start: S.shape + 7.3,
			end: S.find,
			html: '값은 모두 <em class="cyan">leaf</em> 에 있다. leaf 끼리는 옆으로 연결되어&nbsp;있다.',
		},
		{
			start: S.find,
			end: S.find + 3.2,
			html: `key <em class="blue">${find.key}</em> 을 찾는다. root 에서 길잡이 key&nbsp;와 견준다.`,
		},
		{
			start: S.find + 3.2,
			end: S.find + 6.4,
			html: `${find.key} 은 ${fp.lo} 이상이고 ${fp.hi} 보다 작다. <em class="cyan">${ORDINAL[fp.slot]}&nbsp;자식</em>으로&nbsp;내려간다.`,
		},
		{
			start: S.find + 6.4,
			end: S.leaf,
			html: `leaf 에서 <em class="green">${find.key}</em> 을 찾았다. 읽은 page 는 높이만큼인&nbsp;${find.pagesRead}개다.`,
		},
		{
			start: S.leaf,
			end: S.leaf + 3.8,
			html: `삽입도 찾기부터 한다. <em class="blue">${ins45.key}</em> 가 들어갈 leaf 에 자리가 있으면 그대로&nbsp;넣는다.`,
		},
		{
			start: S.leaf + 3.8,
			end: S.leaf + 7.1,
			html: `<em class="blue">${ins35.key}</em> 를 넣으면 key 가 ${FULL}개가 되어 leaf&nbsp;가 <em class="red">넘친다</em>.`,
		},
		{
			start: S.leaf + 7.1,
			end: S.leaf + 11.5,
			html: `leaf 를 둘로 나눈다(split). 여기서는 앞의 ${KEEP}개가 남고 뒤의&nbsp;${FULL - KEEP}개가 <em class="cyan">새&nbsp;leaf</em> 로&nbsp;간다.`,
		},
		{
			start: S.leaf + 11.5,
			end: S.root,
			html: `새 leaf 의 첫 key <em>${F.raise35.phase.value}</em> 을 부모에 복사한다. ${F.raise35.phase.value} 은 leaf&nbsp;에도 남는다.`,
		},
		{
			start: S.root,
			end: S.root + 3.4,
			html: `<em class="blue">${ins15.key}</em> 를 넣으면 leaf 가 또 나뉘고, ${F.raise15.phase.value} 이 root&nbsp;로&nbsp;복사된다.`,
		},
		{
			start: S.root + 3.4,
			end: S.root + 7.0,
			html: '이번에는 root 가 <em class="red">넘친다</em>. internal node 도 둘로&nbsp;나눈다.',
		},
		{
			start: S.root + 7.0,
			end: S.root + 11.8,
			html: `다만 ${ORDINAL[KEEP]} key <em>${F.rootSplit.phase.up.v}</em> 은 복사하지 않고 위로 옮긴다. internal&nbsp;node&nbsp;에는 값이 없기 때문이다.`,
		},
		{
			start: S.root + 11.8,
			end: S.scan,
			html: 'root 가 나뉘면 새 root 가 생기고 <em class="green">높이가 1</em> 늘어난다. 모든 leaf 의 깊이는 같다.',
		},
		{
			start: S.scan,
			end: S.scan + 3.4,
			html: `<em class="blue">${scan.lo} 이상 ${scan.hi} 이하</em>를 찾는다. 먼저 ${scan.lo} 가 있을 leaf&nbsp;로&nbsp;내려간다.`,
		},
		{
			start: S.scan + 3.4,
			end: S.scan + 7.0,
			html: '그다음은 <em class="cyan">leaf 연결</em>을 따라 옆으로 읽는다. 부모로&nbsp;되돌아가지&nbsp;않는다.',
		},
		{
			start: S.scan + 7.0,
			end: S.recap,
			html: `${scan.hi} 보다 큰 key 를 만나면 <em class="red">멈춘다</em>. key ${scan.result.length}개를 page&nbsp;${scan.pagesRead}개로 읽었다.`,
		},
		{
			start: S.recap,
			end: S.recap + 4.6,
			html: 'B+tree 는 key 가 있을 page 를 찾아 그&nbsp;자리에서&nbsp;고친다. <em class="green">읽기와 범위 검색</em>에 유리하다.',
		},
		{
			// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
			start: RECAP_KEY_AT,
			end: DURATION + 1,
			// 셋 다 문서에서는 B-tree 라고 부른다. 이 편에서 본 모양(값은 leaf 에만, leaf 끼리 연결)인 것은 앞의 둘이다.
			// InnoDB: "Index records are stored in the leaf pages" (MySQL 8.4 문서 17.6.2.2).
			// PostgreSQL: "Each leaf page contains tuples that point to table rows", 단마다 page 가 양쪽으로 연결된다
			// (PostgreSQL 문서 B-Tree Structure). SQLite 의 index b-tree 는 interior page 의 칸에도 key 가 그대로 들어 있고
			// leaf 끼리 잇는 pointer 가 없어(fileformat2 1.6) B+tree 꼴이라고 하지 않는다
			html: "MySQL InnoDB, PostgreSQL, SQLite 의 index 가 <em>B-tree 계열</em>이다. 앞의 둘은 B+tree&nbsp;꼴이다.",
		},
	];

	// 정지 중에 단계로 옮겨 갈 때 보여 줄 시각: 그 단계의 핵심 장면과 숫자가 다 나온 뒤
	const POSTER = {
		problem: 17.2, // 두 열과 계산 줄이 다 나오고 27 대 3 이 찍힌 뒤
		shape: S.find - 0.6, // 구조 세 가지(internal · leaf · 연결)가 다 켜진 화면
		find: S.leaf - 0.8, // 40 을 찾고 page 읽기 2 가 찍힌 뒤
		leaf: S.root - 0.6, // leaf 가 나뉘고 40 이 root 에 복사된 뒤
		root: S.scan - 0.8, // 새 root 가 생겨 높이 3 이 되고 모든 leaf 가 켜진 화면
		scan: S.recap - 1.2, // 결과 4개와 멈춘 자리가 찍힌 뒤
		recap: DURATION - 2, // 정리 줄이 다 나온 뒤
	};
	const steps = [
		["problem", "문제: page 읽기와 높이", S.problem, S.shape],
		["shape", "구조: 길잡이와 leaf", S.shape, S.find],
		["find", "찾기: root 에서 leaf 까지", S.find, S.leaf],
		["leaf", "삽입: 넘치면 leaf split", S.leaf, S.root],
		["root", "root split: 높이 + 1", S.root, S.scan],
		["scan", "범위 검색: leaf 연결", S.scan, S.recap],
		["recap", "강점과 비용, 쓰는 곳", S.recap, DURATION],
	].map(([id, title, start, end], k) => ({
		id,
		label: String(k + 1).padStart(2, "0"),
		title,
		start,
		end,
		poster: Math.round(POSTER[id] * 100) / 100,
	}));

	// ───────── 그리기 도우미 (canvas) ─────────

	const KEY_FONT = `500 ${BODY}px ${FONT}`;
	const TOKEN_FONT = `600 ${BODY}px ${FONT}`;
	const SMALL_FONT = `400 ${SMALL}px ${FONT}`;
	const TAG_FONT = `700 ${SMALL}px ${FONT}`;
	const CELL_H = NODE_H - 2 * NODE_PAD;
	const EDGE = mixColor(C.bg, C.dim, 0.75);
	const LINK = boxStyle(KIND.leaf).border; // leaf 연결은 leaf 테두리와 같은 색이다
	const BAR = mixColor(C.bg, C.cyan, 0.5); // leaf 의 값 막대
	// 고정폭 글자의 폭(라틴 0.6em). 글꼴을 받기 전에도 같은 값이 나오도록 재지 않고 센다
	const latinW = (text, size) => [...text].length * size * 0.6;

	function line(x0, y0, x1, y1) {
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		ctx.stroke();
	}
	const lerpRect = (a, b, e) => ({
		x: lerp(a.x, b.x, e),
		y: lerp(a.y, b.y, e),
		w: lerp(a.w, b.w, e),
		h: lerp(a.h, b.h, e),
	});
	// 상자 윗선에 얹는 이름표. kit 의 .xk-box > .xk-pane-title 과 같은 모양이다: 글자의 위 절반(상자 밖)부터
	// 테두리 선과 그 아래 1px 까지만 바탕색으로 가리고, 그 밑(상자 안쪽)은 비워 배경색이 그대로 보이게 한다
	function boxTitle(x, y, text, color) {
		const w = latinW(text, SMALL);
		const up = (SMALL * LEAD) / 2 - BOX.border / 2;
		ctx.fillStyle = C.bg;
		ctx.fillRect(x + 5, y - up, w + 2 * SP.gap, up + BOX.border + 1);
		ctx.font = SMALL_FONT;
		ctx.textAlign = "left";
		ctx.textBaseline = "middle";
		ctx.fillStyle = color;
		ctx.fillText(text, x + 13, y + BOX.border / 2);
	}

	// ───────── seek ─────────

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		frame.update(t, { steps, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawProblemText(t);
		drawCards(t);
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
		drawProblem(t);
		drawTree(t);
		frame.setStatus(statusAt(t), t);
	}

	// 01: 두 열의 제목 · 큰 숫자 · 계산 줄
	function drawProblemText(t) {
		applyAppear(binHead, t, TL.bin, END_PROBLEM);
		applyAppear(bptHead, t, TL.bpt, END_PROBLEM);
		const bin = binCount(t);
		applyAppear(binCountEl.el, t, TL.binWalk, END_PROBLEM);
		put(binCountEl.numEl, "text", String(Math.max(1, bin)));
		put(binCountEl.sub, "text", `page 읽기 ${Math.max(1, bin)}번`);
		// 다 내려간 순간 한 번 밝게 빛난다
		put(
			binCountEl.numEl,
			"textShadow",
			glowShadow("red", "md", 0.6 + flash(t, BIN_END)),
		);
		const bp = bptCount(t);
		applyAppear(bptCountEl.el, t, TL.hop, END_PROBLEM);
		put(bptCountEl.numEl, "text", String(Math.max(1, bp)));
		put(bptCountEl.sub, "text", `page 읽기 ${Math.max(1, bp)}번`);
		put(
			bptCountEl.numEl,
			"textShadow",
			glowShadow("green", "md", 0.6 + flash(t, HOP_END)),
		);
		for (const r of calcRows) {
			applyAppear(r.row, t, r.at, END_PROBLEM);
			if (r.tone) {
				put(
					r.text,
					"textShadow",
					glowShadow(r.tone, "sm", 0.6 + flash(t, r.at + 0.2)),
				);
			}
		}
		applyAppear(calcNote, t, TL.calcFoot, END_PROBLEM);
	}

	// 02~06: 카드. 상자는 트리와 함께 나타나고, 안의 쪽과 줄은 제 시각에 나타난다
	function drawCards(t) {
		for (const card of [opCard, ruleCard]) {
			applyAppear(card.el, t, TL.tree, END_TREE);
			for (const page of card.pages) {
				applyAppear(page.el, t, page.from, page.to);
				for (const item of page.items) {
					applyAppear(item.row, t, item.at);
					// 뜻이 있는 색의 줄만 나타나는 순간 한 번 빛난다. 회색 줄은 빛나지 않는다
					if (item.tone) {
						put(
							item.text,
							"textShadow",
							glowShadow(item.tone, "sm", 0.5 + flash(t, item.at + 0.2)),
						);
					}
				}
			}
		}
		let title = ruleCard.pages[0].title;
		for (const page of ruleCard.pages) if (t >= page.from) title = page.title;
		put(ruleCard.titleEl, "text", title);
	}

	function drawRecap(t) {
		const on = t >= TL.recap;
		put(recapEl, "visibility", on ? "visible" : "hidden");
		recapItems.forEach((el, i) => {
			applyAppear(el, t, recapAt(i));
		});
		for (const m of recapMarks) {
			if (m.tone === "use") continue;
			const tone = m.tone === "good" ? "green" : "red";
			put(
				m.el,
				"textShadow",
				glowShadow(tone, "sm", 0.6 + flash(t, recapMarkAt(m.index))),
			);
		}
		// 마지막 자막이 "B-tree 계열" 을 말하는 동안 끝 줄의 그 말과 기호가 accent 로 켜진다
		const k = tween(t, RECAP_KEY_AT, 0.3);
		for (const el of recapKeys) {
			put(el, "color", k > 0 ? mixColor(C.fg, C.accent, k) : "");
			put(
				el,
				"textShadow",
				glowShadow("accent", "sm", k * (0.6 + flash(t, RECAP_KEY_AT + 0.2))),
			);
		}
	}

	// 01: 이진 트리의 경로와 B+tree 의 page 세 개
	function drawProblem(t) {
		if (t >= END_PROBLEM) return;
		const out = 1 - tween(t, S.shape, MO.exit, ease.inCubic);

		// 이진 트리: 내려가는 길 하나. 읽은 node 는 red 로 남는다
		const binIn = tween(t, TL.bin, MO.enter);
		if (binIn > 0) {
			const n = binCount(t);
			const rest = boxStyle(KIND.bin).border;
			const read = boxStyle(KIND.bin, 1, { hot: "red" }).border;
			ctx.lineWidth = 1.5;
			binPath.forEach((p, i) => {
				const a = tween(t, TL.bin + i * 0.014, 0.3) * out;
				if (a <= 0) return;
				ctx.globalAlpha = a;
				const q = binPath[i + 1];
				if (q) {
					// 가지 않은 쪽 자식: 짧은 가지와 작은 점 (읽지 않는 node 라 faint 다). 맨 아래 node 에는 자식이 없다
					const sx = p.x - p.dir * Math.max(p.step, 11);
					const sy = p.y + BIN_PITCH * 0.85;
					ctx.strokeStyle = C.faint;
					line(p.x, p.y, sx, sy);
					ctx.beginPath();
					ctx.arc(sx, sy, 2, 0, Math.PI * 2);
					ctx.fillStyle = C.faint;
					ctx.fill();
					ctx.strokeStyle = i + 1 < n ? read : EDGE;
					line(p.x, p.y, q.x, q.y);
				}
			});
			binPath.forEach((p, i) => {
				const a = tween(t, TL.bin + i * 0.014, 0.3) * out;
				if (a <= 0) return;
				ctx.globalAlpha = a;
				ctx.beginPath();
				ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
				ctx.fillStyle = C.bg;
				ctx.fill();
				ctx.lineWidth = BOX.border;
				ctx.strokeStyle = i < n ? read : rest;
				ctx.stroke();
			});
			// 지금 읽는 node
			if (n > 0 && t < BIN_END + 0.6) {
				const p = binPath[n - 1];
				const k = (1 - tween(t, BIN_END + 0.2, 0.4)) * out;
				ctx.globalAlpha = k;
				drawHalo(
					ctx,
					"red",
					"md",
					0.9,
					{ type: "circle", cx: p.x, cy: p.y, r: 5 },
					{ layers: 2, grow: 2 },
				);
				ctx.beginPath();
				ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
				ctx.fillStyle = C.red;
				ctx.fill();
			}
		}

		// B+tree: page 세 개. 위 둘은 internal node, 맨 아래는 leaf 다
		const x = BPT_X;
		const cx = x + PAGE_W / 2;
		for (let i = 0; i < calc.levels; i++) {
			const at = pageAt(i);
			const a = tween(t, at, MO.enter) * out;
			if (a <= 0) continue;
			const y = PAGE_Y[i] + (1 - tween(t, at, MO.enter)) * RISE;
			const kind = i === calc.levels - 1 ? KIND.leaf : KIND.internal;
			const readAt = HOPS[i];
			const isRead = t >= readAt;
			// 처음 나온 page 는 "page 단위로 읽는다" 를 말하는 동안 accent 로 켜져 있다
			const intro = i === 0 && t < TL.bin;
			const introK = intro
				? tween(t, at + 0.2, 0.3) * (1 - tween(t, TL.bin - 0.3, 0.3))
				: 0;
			ctx.globalAlpha = a;
			// 아래 page 로 가는 자식 pointer 들: 한 갈래만 다음 page 로 이어진다
			if (i < calc.levels - 1) {
				const fan = tween(t, TL.bpt + 0.6 + i * 0.1, 0.5);
				if (fan > 0) {
					ctx.globalAlpha = a * fan;
					ctx.lineWidth = 1.5;
					const N = 11;
					for (let k = 0; k < N; k++) {
						const fx = x + 30 + (k * (PAGE_W - 60)) / (N - 1);
						const chosen = k === (N - 1) / 2;
						if (chosen) continue;
						ctx.strokeStyle = C.faint;
						line(fx, y + PAGE_H, fx + (fx - cx) * 0.12, y + PAGE_H + 20);
					}
					const nextIn = tween(t, pageAt(i + 1), MO.enter);
					if (nextIn > 0) {
						ctx.globalAlpha = a * nextIn;
						const went = t >= HOPS[i + 1];
						ctx.strokeStyle = went ? C.green : EDGE;
						ctx.lineWidth = went ? 2.5 : 1.5;
						line(cx, y + PAGE_H, cx, PAGE_Y[i + 1]);
					}
					ctx.globalAlpha = a;
				}
			}
			const rect = { x, y, w: PAGE_W, h: PAGE_H, r: theme.radius };
			drawBox(ctx, rect, kind, intro || isRead ? 1 : 0, {
				hot: isRead ? "green" : "accent",
				base: "bg",
				fill: isRead ? 0.6 : introK,
				glow: isRead
					? 0.5 + flash(t, readAt)
					: introK * (0.7 + 0.3 * pulse(t - at)),
				glowSize: isRead ? "md" : "lg",
			});
			// page 를 채운 key 들 (칸 구분선)
			const fill =
				i === 0 ? progress(t, TL.bpt + 0.2, TL.bpt + 0.2 + TL.fillDur) : 1;
			const shown = Math.floor(fill * PAGE_TICKS + 1e-9);
			ctx.strokeStyle = mixColor(C.bg, C[kind], 0.45);
			ctx.lineWidth = 1;
			for (let k = 1; k <= shown && k < PAGE_TICKS; k++) {
				const tx = Math.round(x + (k * PAGE_W) / PAGE_TICKS) + 0.5;
				line(tx, y + 9, tx, y + PAGE_H - 9);
			}
			boxTitle(
				x,
				y,
				i === 0 ? `page ${calc.pageBytes / 1024}KB` : "page",
				C.dim,
			);
		}
		ctx.globalAlpha = 1;
	}

	// 02~06: 트리
	function drawTree(t) {
		if (t < TL.tree || t >= END_TREE) return;
		const sceneOut = 1 - tween(t, S.recap, MO.exit, ease.inCubic);
		const { A, B, u } = treeAt(t);
		const e = ease.inOutCubic(u);
		const S0 = LAY0.snap;
		// 처음 등장: root 부터 한 단씩, 왼쪽부터 차례로 올라온다
		const enterAt = (id) => {
			const lv = S0.levels.findIndex((l) => l.includes(id));
			if (lv < 0) return null;
			return TL.tree + lv * 0.15 + S0.levels[lv].indexOf(id) * MO.stagger;
		};
		const enterOf = (id) => {
			const at = enterAt(id);
			return at == null ? 1 : tween(t, at, MO.enter);
		};
		const linesIn = tween(t, TL.tree + 0.5, MO.enter);

		// 1) node 의 지금 자리와 불투명도
		const now = new Map();
		const ids = new Set([...A.rect.keys(), ...B.rect.keys()]);
		for (const id of ids) {
			const a = A.rect.get(id);
			const b = B.rect.get(id);
			let r;
			let alpha = 1;
			if (a && b) {
				r = lerpRect(a, b, e);
				if (A !== B && B.cut.has(id)) {
					// 나뉘는 node: 남길 key 만큼으로 먼저 줄어든 뒤(갈라져 나가는 node 와 겹치지 않게) 제 폭으로 돌아온다
					const kept = nodeW(KEEP);
					r.w =
						lerp(a.w, kept, ease.outCubic(progress(u, 0, 0.25))) +
						(b.w - kept) * ease.inOutCubic(progress(u, 0.35, 1));
				}
			} else if (b) {
				const n = B.snap.nodes[id];
				const src = n.from ? A.rect.get(n.from) : null;
				if (src) {
					// split 으로 갈라져 나온 node: 원래 node 의 오른쪽 끝에서 떨어져 나온다
					const cut = n.leaf ? KEEP : KEEP + 1;
					const start = {
						x: src.x + cut * CELL,
						y: src.y,
						w: nodeW(n.keys.length),
						h: NODE_H,
					};
					r = lerpRect(start, b, e);
					alpha = clamp(u * 6, 0, 1);
				} else {
					// 새 root: 제자리에서 나타난다
					r = { ...b, y: b.y + (1 - e) * RISE };
					alpha = e;
				}
			} else {
				r = a;
				alpha = 1 - e;
			}
			const enter = enterOf(id);
			now.set(id, {
				x: r.x,
				y: r.y + (1 - enter) * RISE,
				w: r.w,
				h: r.h,
				alpha: alpha * enter,
			});
		}

		// 2) 자식으로 가는 연결선과 pointer 점
		const kids = new Set([...A.parentOf.keys(), ...B.parentOf.keys()]);
		for (const c of kids) {
			const pa = A.parentOf.get(c);
			const pb = B.parentOf.get(c);
			const child = now.get(c);
			let x;
			let y;
			let alpha;
			if (pa && pb) {
				const ra = A.rect.get(pa.pid);
				const rb = B.rect.get(pb.pid);
				x = lerp(
					ra.x + NODE_PAD + pa.idx * CELL,
					rb.x + NODE_PAD + pb.idx * CELL,
					e,
				);
				y = lerp(ra.y, rb.y, e) + NODE_H;
				alpha = 1;
			} else {
				const p = pb ?? pa;
				const r = now.get(p.pid);
				x = r.x + NODE_PAD + p.idx * CELL;
				y = r.y + NODE_H;
				alpha = pb ? progress(u, 0.45, 1) : 1 - progress(u, 0, 0.5);
			}
			alpha *= linesIn * Math.min(1, child.alpha) * sceneOut;
			if (alpha <= 0) continue;
			const k = spanK(edgeMarks.get(c), t);
			const tx = child.x + child.w / 2;
			const ty = child.y;
			ctx.globalAlpha = alpha;
			if (k > 0) {
				drawHalo(ctx, "cyan", "md", 0.8 * k, {
					type: "line",
					points: [
						[x, y],
						[tx, ty],
					],
					width: 2.5,
				});
			}
			ctx.strokeStyle = mixColor(EDGE, C.cyan, k);
			ctx.lineWidth = lerp(1.5, 2.5, k);
			line(x, y, tx, ty);
			ctx.beginPath();
			ctx.arc(x, y, lerp(3.5, 4.5, k), 0, Math.PI * 2);
			ctx.fillStyle = mixColor(LINK, C.cyan, k);
			ctx.fill();
		}

		// 3) leaf 연결 (→)
		const leaves = B.snap.levels[B.snap.levels.length - 1];
		for (const id of leaves) {
			const next = B.snap.nodes[id].next;
			if (!next) continue;
			const a = now.get(id);
			const b = now.get(next);
			const x0 = a.x + a.w + 5;
			const x1 = b.x - 5;
			if (x1 - x0 < 10) continue;
			const alpha =
				Math.min(a.alpha, b.alpha) *
				tween(t, TL.tree + 0.9, MO.enter) *
				sceneOut;
			if (alpha <= 0) continue;
			const y = (a.y + b.y) / 2 + NODE_H / 2;
			const k = spanK(linkMarks.get(id), t);
			ctx.globalAlpha = alpha;
			if (k > 0) {
				drawHalo(ctx, "cyan", "md", 0.9 * k, {
					type: "line",
					points: [
						[x0, y],
						[x1, y],
					],
					width: 3,
				});
			}
			ctx.strokeStyle = mixColor(LINK, C.cyan, k);
			ctx.lineWidth = lerp(2, 3, k);
			ctx.lineCap = "round";
			line(x0, y, x1 - 1, y);
			ctx.beginPath();
			ctx.moveTo(x1 - 8, y - 6);
			ctx.lineTo(x1, y);
			ctx.lineTo(x1 - 8, y + 6);
			ctx.stroke();
			ctx.lineCap = "butt";
		}

		// 새 root 가 생길 자리 (1px 점선): 올린 key 가 떠 있는 동안만 보이고, 새 root 상자가 나타나면 사라진다
		const seat = B.snap.float
			? progress(u, 0.3, 0.8)
			: A.snap.float
				? 1 - progress(u, 0, 0.4)
				: 0;
		if (seat > 0) {
			const w = nodeW(MAX_KEYS);
			ctx.globalAlpha = seat * sceneOut;
			ctx.strokeStyle = C.faint;
			ctx.lineWidth = 1;
			ctx.setLineDash([4, 4]);
			ctx.beginPath();
			ctx.roundRect(
				W / 2 - w / 2 + 0.5,
				ROW_Y[B.snap.levels.length + (B.snap.float ? 1 : 0)][0] + 0.5,
				w - 1,
				NODE_H - 1,
				theme.radius,
			);
			ctx.stroke();
			ctx.setLineDash([]);
		}

		// 4) node 상자
		const valueK = flash(t, TL.leaves + 0.2, 1.4);
		for (const id of ids) {
			const r = now.get(id);
			const alpha = r.alpha * sceneOut;
			if (alpha <= 0) continue;
			const n = B.snap.nodes[id] ?? A.snap.nodes[id];
			const kind = n.leaf ? KIND.leaf : KIND.internal;
			const look = lookOf(id, t);
			ctx.globalAlpha = alpha;
			drawBox(
				ctx,
				{ x: r.x, y: r.y, w: r.w, h: r.h, r: theme.radius },
				kind,
				look.emph,
				{
					hot: look.hot,
					base: "bg",
					fill: look.fill,
					glow: look.glow,
					glowSize: look.size,
					halo: look.size === "lg" ? { grow: 2 } : undefined,
				},
			);
			// 칸 구분선
			const slots = (r.w - 2 * NODE_PAD) / CELL;
			ctx.strokeStyle = C.lineStrong;
			ctx.lineWidth = 1;
			for (let i = 1; i < slots - 0.05; i++) {
				const sx = Math.round(r.x + NODE_PAD + i * CELL) + 0.5;
				line(sx, r.y + 9, sx, r.y + r.h - 9);
			}
			// 빈 칸 강조 (점선). 지금 node 에 든 key 수 다음 칸부터다
			const filled =
				(u < 0.5 ? A.snap.nodes[id] : n)?.keys.length ?? n.keys.length;
			for (const m of slotMarks) {
				if (m.id !== id || t < m.a || t >= m.b) continue;
				const k = tween(t, m.a, 0.25) * (1 - tween(t, m.b - 0.3, 0.3));
				const from = m.slot ?? filled;
				const to = m.slot ?? MAX_KEYS - 1;
				for (let i = from; i <= to; i++) {
					const cell = {
						x: r.x + NODE_PAD + i * CELL + 5,
						y: r.y + NODE_PAD + 5,
						w: CELL - 10,
						h: CELL_H - 10,
						r: theme.radiusSm,
					};
					ctx.globalAlpha = alpha * k;
					drawBox(ctx, cell, "dim", 1, {
						hot: m.color,
						fill: 0.5,
						dash: true,
						glow: 0.5 + 0.3 * pulse(t - m.a),
						glowSize: "sm",
					});
				}
				ctx.globalAlpha = alpha;
			}
			const title =
				(u < 0.5 ? A.title.get(id) : B.title.get(id)) ??
				B.title.get(id) ??
				A.title.get(id);
			boxTitle(r.x, r.y, title, C.dim);
		}

		// 5) key
		const keyIds = new Set([...A.keyPos.keys(), ...B.keyPos.keys()]);
		const floatA = A.snap.float?.id;
		const floatB = B.snap.float?.id;
		for (const kid of keyIds) {
			const a = A.keyPos.get(kid);
			const b = B.keyPos.get(kid);
			const info = b ?? a;
			let x;
			let y;
			let alpha = 1;
			// fly: 올라가는 key 를 따로 떨어진 칸(상자)으로 그리는 정도
			let fly =
				lerp(
					kid === floatA ? 1 : 0,
					kid === floatB ? 1 : 0,
					progress(u, 0, 0.25),
				) * (kid === floatA && kid !== floatB ? 1 - progress(u, 0.5, 1) : 1);
			if (kid === floatA && kid !== floatB) fly = 1 - progress(u, 0.5, 1);
			if (a && b) {
				// 자리만 옮긴다 (split 으로 옆 node 에 가는 key 도 여기다). 처음 등장할 때만 node 와 함께 올라온다
				const enter = b.node ? enterOf(b.node) : 1;
				x = lerp(a.x, b.x, e);
				y = lerp(a.y, b.y, e) + (1 - enter) * RISE;
				alpha = enter;
			} else if (b) {
				const src = b.from ? A.keyPos.get(b.from) : null;
				if (src) {
					// 복사해 올리는 key: 원본 칸에서 떨어져 나와 부모의 칸으로 간다
					x = lerp(src.x, b.x, e);
					y = lerp(src.y, b.y, e);
					alpha = clamp(u * 8, 0, 1);
					fly = alpha * (1 - progress(u, 0.8, 1));
				} else {
					// 토큰이 내려앉아 생기는 key
					x = b.x;
					y = b.y;
					alpha = progress(u, 0.55, 1);
				}
			} else {
				x = a.x;
				y = a.y;
				alpha = 1 - e;
			}
			alpha *= sceneOut;
			if (alpha <= 0) continue;
			const look = keyLook(kid, t);
			ctx.globalAlpha = alpha;
			if (fly > 0) {
				ctx.globalAlpha = alpha * fly;
				drawBox(
					ctx,
					{ x: x + 2, y: y + 2, w: CELL - 4, h: CELL_H - 4, r: theme.radiusSm },
					KIND.internal,
					1,
					{
						hot: "accent",
						base: "bg",
						glow: 0.7 + 0.3 * pulse(t - (look?.since ?? 0)),
						glowSize: "md",
					},
				);
				ctx.globalAlpha = alpha;
			} else if (look && look.k > 0 && look.color !== "faint") {
				// 칸 배경: 견주는 key(yellow), 찾은 · 넣은 key(green), 멈춘 key(red)
				ctx.fillStyle = alphaColor(C[look.color], BOX.fillAlpha * look.k);
				ctx.beginPath();
				ctx.roundRect(x + 3, y + 3, CELL - 6, CELL_H - 6, theme.radiusSm);
				ctx.fill();
			}
			const color = look ? mixColor(C.fg, C[look.color], look.k) : C.fg;
			const cy = y + CELL_H / 2 - (info.leaf ? 4 : 0);
			ctx.font = KEY_FONT;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillStyle = color;
			const write = () => ctx.fillText(String(info.v), x + CELL / 2, cy + 1);
			if (look && look.glow > 0)
				withGlow(ctx, look.color, "sm", look.glow, write);
			else write();
			if (info.leaf) {
				// 값 막대: 값은 leaf 에만 있다
				ctx.fillStyle = mixColor(BAR, C.cyan, valueK);
				const bar = () => {
					ctx.beginPath();
					ctx.roundRect(x + 14, y + CELL_H - 9, CELL - 28, 4, 2);
					ctx.fill();
				};
				if (valueK > 0) withGlow(ctx, "cyan", "sm", valueK, bar);
				else bar();
			}
		}

		// 6) leaf 아래의 기호 (✓ 찾음 · 결과, ✗ 멈춤)
		ctx.font = TAG_FONT;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		for (const tag of tags) {
			if (t < tag.a || t >= tag.b) continue;
			const p = B.keyPos.get(tag.key);
			if (!p) continue;
			const k = tween(t, tag.a, 0.25) * (1 - tween(t, tag.b - 0.3, 0.3));
			ctx.globalAlpha = k * sceneOut;
			ctx.fillStyle = C[tag.color];
			withGlow(ctx, tag.color, "sm", 0.6 + flash(t, tag.a + 0.1), () =>
				ctx.fillText(
					tag.text,
					p.x + CELL / 2,
					p.y - NODE_PAD + NODE_H + TAG_DROP,
				),
			);
		}

		// 7) 토큰: 찾거나 넣는 key
		for (const tk of tokens) {
			if (t < tk.tIn || t >= tk.tOut) continue;
			let pos = tk.start;
			for (const s of tk.segs) {
				if (t >= s.t0) {
					const p = ease.inOutCubic(progress(t, s.t0, s.t1));
					pos = { x: lerp(s.a.x, s.b.x, p), y: lerp(s.a.y, s.b.y, p) };
				}
			}
			const enter = tween(t, tk.tIn, 0.3);
			const leave =
				tk.sink != null
					? progress(t, tk.sink, tk.tOut)
					: tween(t, tk.tOut - 0.25, 0.25);
			const w = latinW(tk.label, BODY) + 2 * 13;
			ctx.globalAlpha = enter * (1 - leave) * sceneOut;
			drawBox(
				ctx,
				{
					x: pos.x - w / 2,
					y: pos.y - TOKEN_H / 2 - (1 - enter) * RISE,
					w,
					h: TOKEN_H,
					r: theme.radiusSm,
				},
				KIND.token,
				1,
				{ base: "bg", glow: 0.7, glowSize: "md" },
			);
			ctx.font = TOKEN_FONT;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillStyle = C.fg;
			ctx.fillText(tk.label, pos.x, pos.y - (1 - enter) * RISE + 1);
		}
		ctx.globalAlpha = 1;
	}

	function statusAt(t) {
		const { step } = stepAt(steps, t);
		if (step.id === "problem") {
			const bin = binCount(t);
			const bp = bptCount(t);
			const onBpt = t >= TL.hop;
			return [
				{ label: "key", value: t >= TL.bin ? `${KEYS_TXT} 개` : "-" },
				{
					label: "높이",
					value:
						t >= HOP_END
							? String(calc.levels)
							: t >= BIN_END
								? String(calc.binLevels)
								: "-",
					tone: t >= HOP_END ? "good" : t >= BIN_END ? "bad" : undefined,
					changedAt: [BIN_END, HOP_END],
				},
				{ label: "leaf", value: "-" },
				{
					label: "page 읽기",
					value: onBpt ? String(bp) : bin > 0 ? String(bin) : "-",
					tone: onBpt ? "good" : bin > 0 ? "bad" : undefined,
					changedAt: [BIN_END, HOP_END],
				},
				{
					label: "fanout",
					value: t >= TL.calc[2] ? comma(calc.fanout) : t >= TL.bin ? "2" : "-",
					tone: t >= TL.calc[2] ? "accent" : undefined,
					changedAt: TL.calc[2] + 0.2,
				},
			];
		}
		// 다 옮겨 온 장면의 값
		const snap = frames[treeAt(t).k].snap;
		let op = null;
		for (const r of reads) if (t >= r.t) op = r.op;
		const opEnd = {
			find: S.leaf,
			insert45: TL.insert[0].pageTo,
			insert35: TL.insert[1].pageTo,
			insert15: TL.insert[2].pageTo,
			scan: DURATION + 1,
		};
		if (op && t >= opEnd[op]) op = null;
		const grown = endOf(F.newRoot);
		return [
			{ label: "key", value: String(keyCount(snap)) },
			{
				label: "높이",
				value: String(heightOf(snap)),
				tone: t >= grown ? "good" : undefined,
				changedAt: grown,
			},
			{ label: "leaf", value: String(leafCount(snap)) },
			{
				label: "page 읽기",
				value: op ? String(readsOf(op, t)) : "-",
				// 07 에 들어서면 지금 하는 연산이 없다. 값은 마지막 연산의 것으로 남기고 accent 만 끈다
				tone: op && t < S.recap ? "accent" : undefined,
				changedAt: op ? readTimes(op) : null,
			},
			{ label: "fanout", value: String(FULL) },
		];
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다. 시각은 그 장면 연출이 쓰는 값 그대로다.
	// 되풀이되는 사건(내려가기, key 하나씩 읽기)은 대표 한두 번에만 달아, 어느 1초에도 단계 소리를 포함해 2개를 넘지 않게 한다
	const firstMark = (tone) => recapMarks.find((m) => m.tone === tone).index;
	const takes = scanEvents.filter((e) => e.act === "take");
	const cues = [
		// 01: page 상자가 accent 로 나타나고, 이진 트리를 내려가기 시작해 27 이 red 로 빛나고,
		// fanout 줄이 accent 로 빛나고, B+tree 를 내려가기 시작해 3 이 green 으로 빛난다
		{ t: TL.page, id: "pop" },
		{ t: TL.binWalk, id: "move", gain: 0.6 },
		{ t: BIN_END, id: "err" },
		{ t: TL.calc[2] + 0.2, id: "tick" },
		{ t: TL.hop, id: "move", gain: 0.6 },
		{ t: HOP_END, id: "ok" },
		// 02: 트리가 나타나고, root 가 accent 로 켜지고, leaf 의 값 막대가 cyan 으로 빛나고, leaf 연결이 켜진다
		{ t: TL.tree + 0.4, id: "pop" },
		{ t: TL.inner, id: "tick" },
		{ t: TL.leaves + 0.2, id: "tick", gain: 0.7 },
		{ t: TL.links, id: "move", gain: 0.6 },
		// 03: 찾는 key 칩이 나타나고, 길잡이 key 가 yellow 로 켜지고, cyan 경로로 내려가고, 찾은 key 가 green 으로 빛난다
		{ t: TL.find.in, id: "pop" },
		{ t: TL.find.cmp[0], id: "tick" },
		{ t: TL.find.leave[0], id: "move" },
		{ t: TL.find.found, id: "ok" },
		// 04: 넣을 key 칩이 나타나고, 빈 칸에 내려앉아 green 으로 빛난다. 다음 key 는 leaf 를 넘치게 해 red 로 켜지고,
		// leaf 가 둘로 갈라지고, 복사한 key 가 accent 로 떠올라 root 에 닿는다
		{ t: TL.insert[0].in, id: "pop" },
		{ t: endOf(F.place45), id: "ok" },
		{ t: TL.insert[1].in, id: "pop", gain: 0.7 },
		{ t: endOf(F.place35), id: "err" },
		{ t: F.split35.start, id: "move" },
		{ t: F.raise35.start, id: "move", gain: 0.8 },
		{ t: endOf(F.raise35), id: "ok", gain: 0.8 },
		// 05: 넣을 key 칩이 나타나고, leaf 가 갈라지고, root 가 넘쳐 red 로 켜지고, 셋째 key 가 accent 로 떠오르고,
		// 새 root 가 생겨 높이 3 이 green 으로 빛난다
		{ t: TL.insert[2].in, id: "pop", gain: 0.7 },
		{ t: F.split15.start, id: "move", gain: 0.6 },
		{ t: endOf(F.raise15), id: "err" },
		{ t: F.rootSplit.start, id: "move" },
		{ t: F.newRoot.start, id: "pop" },
		{ t: endOf(F.newRoot), id: "ok" },
		// 06: 범위 칩이 나타나고, 시작 leaf 에서 첫 결과가 green 으로 켜지고, leaf 연결(cyan)을 따라 옆으로 가고,
		// hi 를 넘는 key 가 red 로 켜지고, 결과 줄이 green 으로 빛난다
		{ t: TL.scan.in, id: "pop" },
		{ t: takes[0].t, id: "tick" },
		{ t: scanMoves[0].t0, id: "move" },
		{ t: scanMoves[scanMoves.length - 1].t0, id: "move", gain: 0.6 },
		{ t: SCAN_STOP.t, id: "err" },
		{ t: SCAN_DONE, id: "ok" },
		// 07: 강점(+, green) 첫 줄과 비용(−, red) 첫 줄의 기호가 빛난다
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
		"root internal leaf page KB 0123456789 ~ ✓ ✗",
	]).then(layoutRecap);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
