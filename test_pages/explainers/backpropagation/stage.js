/*
 * Backpropagation 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 신경망의 forward · backward · update 는 model.js 가 createStage 전에 끝까지 계산해 둔다
 * (data.js 의 M). seek(t) 는 그 기록을 조회해 그리기만 한다. 그림의 상자 · 계산 줄 · 상태 줄 · 로그 · 자막의
 * 숫자는 모두 같은 M 에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 */
import {
	applyAppear,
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
	putBox,
	readingStretch,
	readTheme,
	setupCanvas,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	CAPTIONS,
	CHART_POINTS,
	CODE,
	CUES,
	DURATION,
	firstUpdateAt,
	GRAD_AT,
	gradAt,
	LOG_ENTRIES,
	loopLine,
	M,
	MARK_TIMES,
	markAt,
	nodeGradAt,
	RECAP,
	revealAt,
	S,
	STEPS,
	STRIPS,
	statusAt,
	stepsDone,
	T,
	TEXT,
	valueAt,
	weightAt,
} from "./data.js";
import { f1, f3, fw, N_STEPS, TARGET, W0, X } from "./model.js";

// 종류 → 색. 같은 종류는 편 안에서 늘 같은 색이다 (kit/README.md "박스")
//   input: 주어진 값 (x1 · x2 · 정답 t) = blue (입력 · 원본 값)
//   neuron: 계산하는 node (h1 · h2 · y) = violet
//   weight · loss · phase(정리의 네 일): 상태 색으로 자주 바뀌거나 줄지어 나오는 상자 = 회색
const KIND = {
	input: "blue",
	neuron: "violet",
	weight: "dim",
	loss: "dim",
	phase: "dim",
};
const boxClass = (kind) => `xk-box${kind === "dim" ? "" : ` xk-box-${kind}`}`;

// side 폭. 코드 창의 가장 긴 줄(37자)이 22px 글자로 들고 오른쪽 빈 띠가 32px 이하가 되는 폭이다.
// main 은 1824 − 572 − 40 = 1212 px 이다
const SIDE_W = 572;

// ───────── 배치 (main 안 px, main 은 1212 × 608) ─────────
// 위: 신경망 그림 (y 0 … 400). 아래 왼쪽: 계산 줄 4줄. 아래 오른쪽: loss 그래프.
// 열은 왼쪽부터 입력 · hidden · 출력 · loss 이고, weight 칩은 그 weight 가 곱해지는 선 위에 있다
const ROW = [70, 362]; // 위 · 아래 줄의 가운데 y
const MID = (ROW[0] + ROW[1]) / 2; // 출력 y · L 의 가운데 y
const IN_W = 112;
const ONE_H = 48; // 한 줄 상자 (이름 + 값)
const NODE_W = 168;
const NODE_H = 76; // 두 줄 상자 (이름 + 값, grad)
const OUT_W = 128;
const CHIP_W = 168;
const CHIP_H = 70; // weight 칩: 두 줄 (이름 + 값, grad)
const COL = { x: 0, h: 452, y: 868, l: 1084 };
// 상자: l · w · h 와 가운데 y
const GEO = {
	x1: { l: COL.x, cy: ROW[0], w: IN_W, h: ONE_H },
	x2: { l: COL.x, cy: ROW[1], w: IN_W, h: ONE_H },
	h1: { l: COL.h, cy: ROW[0], w: NODE_W, h: NODE_H },
	h2: { l: COL.h, cy: ROW[1], w: NODE_W, h: NODE_H },
	y: { l: COL.y, cy: MID, w: NODE_W, h: NODE_H },
	L: { l: COL.l, cy: MID, w: OUT_W, h: ONE_H },
	t: { l: COL.l, cy: ROW[1], w: OUT_W, h: ONE_H },
};
const right = (g) => [g.l + g.w, g.cy];
const left = (g) => [g.l, g.cy];
// 선: [시작점, 끝점]. e1 … e6 은 weight w1 … w6 이 곱해지는 선이다
const EDGES = {
	e1: [right(GEO.x1), left(GEO.h1)],
	e2: [right(GEO.x2), left(GEO.h1)],
	e3: [right(GEO.x1), left(GEO.h2)],
	e4: [right(GEO.x2), left(GEO.h2)],
	e5: [right(GEO.h1), left(GEO.y)],
	e6: [right(GEO.h2), left(GEO.y)],
	eL: [right(GEO.y), left(GEO.L)],
	eT: [
		[GEO.t.l + GEO.t.w / 2, GEO.t.cy - GEO.t.h / 2],
		[GEO.L.l + GEO.L.w / 2, GEO.L.cy + GEO.L.h / 2],
	],
};
const WEIGHT_EDGES = ["e1", "e2", "e3", "e4", "e5", "e6"];
// weight 칩이 선 위에 놓이는 자리 (0 = 시작점, 1 = 끝점). 엇갈리는 두 선의 칩은 교차점을 지나서 둔다
const CHIP_AT = { e1: 0.5, e2: 0.7, e3: 0.7, e4: 0.5, e5: 0.5, e6: 0.5 };
const pointOn = (edge, u) => [
	lerp(EDGES[edge][0][0], EDGES[edge][1][0], u),
	lerp(EDGES[edge][0][1], EDGES[edge][1][1], u),
];
// 계산 줄 (왼쪽 아래) 과 loss 그래프 (오른쪽 아래).
// 계산 줄 4줄의 바닥은 434 + 160 = 594 다. 줄이 나타날 때 아래에서 14px(motion.rise) 올라오므로 그만큼을 main 의
// 바닥(608) 위에 남긴다. 위로는 신경망 그림의 바닥(400)과 34px 떨어진다
const STRIP = { x: 0, y: 434, w: 836, line: 40, right: 620 };
const CHART = { x: 852, y: 448, w: 360, h: 160 };

// ───────── 강조 시각표 ─────────

// 지금 봐야 할 것 하나 (lg glow). [시작, 끝, 상자, 강조색]
const FOCUS = [
	[T.goal, S.forward, "y", "accent"],
	[T.h1go, T.h2go, "h1", "accent"],
	[T.h2go, T.sigmoid, "h2", "accent"],
	[T.ygo, T.lgo - 0.3, "y", "accent"],
	[T.l, S.chain, "L", "red"],
	[T.slots, S.backward, "w5", "accent"],
	[S.backward, T.ghGo, "w6", "accent"],
	[T.ghGo, T.w1line - 0.3, "h1", "accent"],
	[T.w1line - 0.3, T.g2 - 0.4, "w1", "accent"],
	[T.rule + 0.5, T.updRest - 0.3, "w5", "accent"],
	[T.reL, T.loop0, "L", "red"],
	[T.done, S.recap, "L", "green"],
];
function focusOf(id, t) {
	for (const [from, to, target, hot] of FOCUS) {
		if (target === id && t >= from && t < to) return { from, hot };
	}
	return null;
}
// 그 상자가 지금 일한다 (종류 색으로 강조). 상자 → [[시작, 끝], …]
const INPUT_WORK = [
	[T.nodes + 0.6, T.chipsFocus],
	[T.h1go, T.h1],
	[T.h2go, T.h2],
	[T.re, T.reH],
];
const HIDDEN_WORK = [
	[T.sigmoid, T.ygo - 0.3],
	[T.ygo, T.y],
	[T.reH, T.reY],
];
const WORK = {
	x1: [...INPUT_WORK, [T.w1line - 0.3, T.g2 - 0.4]],
	x2: INPUT_WORK,
	t: [
		[T.goal, S.forward],
		[T.lgo - 0.3, S.chain],
		[T.gy - 0.3, T.local],
		[T.reY, T.loop0],
	],
	h1: [...HIDDEN_WORK, [T.local, T.g5line - 0.3], [T.w1line - 0.3, T.g2 - 0.4]],
	h2: [...HIDDEN_WORK, [T.ghGo, T.w1line - 0.3]],
	y: [
		[T.lgo - 0.3, T.l],
		[T.pathMid, T.local],
		[S.backward, T.gh],
		[T.reY, T.reL],
	],
	w1: [[T.h1go, T.h1]],
	w2: [[T.h1go, T.h1]],
	w3: [[T.h2go, T.h2]],
	w4: [[T.h2go, T.h2]],
	w5: [[T.ygo, T.y]],
	w6: [[T.ygo, T.y]],
};
const within = (t, spans) => spans.some(([a, b]) => t >= a && t < b);

// 선을 따라 움직이는 점. a → b 는 선 위의 자리(0 … 1)다. 점은 [start, end] 동안 보이고, 지나간 자리는 색이 남는다.
// hold 가 있으면 그 시각까지 남고(설명하는 동안 켜 두는 경로), 없으면 도착한 뒤 곧 꺼진다(forward)
const FADE = 0.3;
const fly = (edge, a, b, start, end, hue, hold) => ({
	edge,
	a,
	b,
	start,
	end,
	hue,
	hold,
});
const forwardFlights = (inAt, hAt, yAt, lAt) => [
	...["e1", "e2", "e3", "e4"].map((e) => fly(e, 0, 1, inAt[e], hAt[e], "blue")),
	...["e5", "e6"].map((e) => fly(e, 0, 1, yAt[0], yAt[1], "blue")),
	...["eL", "eT"].map((e) => fly(e, 0, 1, lAt[0], lAt[1], "blue")),
];
const FLIGHTS = [
	// 02 forward: 입력 → h1, 입력 → h2, hidden → y, y · t → L
	...forwardFlights(
		{ e1: T.h1go, e2: T.h1go, e3: T.h2go, e4: T.h2go },
		{ e1: T.h1, e2: T.h1, e3: T.h2, e4: T.h2 },
		[T.ygo, T.y],
		[T.lgo, T.l],
	),
	// 03: w5 가 y 를 바꾸고 y 가 L 을 바꾼다 (w5 → y → L). 값이 흘러가는 쪽이라 forward 와 같은 blue 다.
	// 이 경로는 gradient 가 그 선을 거슬러 올 때까지 남는다
	fly("e5", CHIP_AT.e5, 1, T.pathGo, T.pathMid, "blue", T.g5 - 0.6),
	fly("eL", 0, 1, T.pathMid, T.pathMid + 0.6, "blue", T.gy - 0.6),
	// 그 경로를 gradient 가 거슬러 온다 (L → y → w5). 되돌아오는 쪽만 cyan 이다
	fly("eL", 1, 0, T.gy - 0.6, T.gy, "cyan", S.update),
	fly("e5", 1, CHIP_AT.e5, T.g5 - 0.6, T.g5, "cyan", S.update),
	// 04 backward: y → w6, y → h1 · h2, h1 → w1 · w2, h2 → w3 · w4
	fly("e6", 1, CHIP_AT.e6, T.g6 - 0.4, T.g6, "cyan", S.update),
	fly("e5", 1, 0, T.ghGo, T.gh, "cyan", S.update),
	fly("e6", 1, 0, T.ghGo, T.gh, "cyan", S.update),
	fly("e1", 1, CHIP_AT.e1, T.g1go, T.g1, "cyan", S.update),
	fly("e2", 1, CHIP_AT.e2, T.g2 - 0.5, T.g2, "cyan", S.update),
	fly("e3", 1, CHIP_AT.e3, T.g3 - 0.5, T.g3, "cyan", S.update),
	fly("e4", 1, CHIP_AT.e4, T.g4 - 0.5, T.g4, "cyan", S.update),
	// 05: 고친 weight 로 다시 forward, 이어서 backward
	...forwardFlights(
		{ e1: T.re, e2: T.re, e3: T.re, e4: T.re },
		{ e1: T.reH, e2: T.reH, e3: T.reH, e4: T.reH },
		[T.reH, T.reY],
		[T.reY, T.reL],
	),
	fly("eL", 1, 0, T.back1 - 0.6, T.back1 - 0.4, "cyan"),
	...["e5", "e6"].map((e) =>
		fly(e, 1, 0, T.back1 - 0.4, T.back1 - 0.2, "cyan"),
	),
	...["e1", "e2", "e3", "e4"].map((e) =>
		fly(e, 1, CHIP_AT[e], T.back1 - 0.2, T.back1, "cyan"),
	),
];

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);

export function createStage(mountEl) {
	mountEl.classList.add("bp");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const SMALL = theme.size.small;
	const FONT = theme.font.mono;

	const frame = createFrame(mountEl, {
		command: "explain backpropagation",
		title: "Backpropagation",
		side: true,
		sideWidth: SIDE_W,
		sideAt: T.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const END_MAIN = S.recap + MO.exit;

	// ───────── DOM: 신경망 그림 ─────────

	const scene = node(frame.main, "div", "bp-scene");
	// 선 · 점 · loss 그래프는 canvas 에, 상자 · 글자는 그 위의 DOM 에 그린다
	const back = setupCanvas(scene, { x: 0, y: 0, width: W, height: H });
	const ctx = back.ctx;

	function place(el, g) {
		Object.assign(el.style, {
			left: px(g.l),
			top: px(g.cy - g.h / 2),
			width: px(g.w),
			height: px(g.h),
		});
	}
	// 상자 하나: 첫 줄은 이름 + 값, two 면 둘째 줄에 grad 가 붙는다
	function makeBox(g, kind, cls, name, two) {
		const el = node(scene, "div", `${boxClass(kind)} ${cls}`);
		place(el, g);
		const r1 = node(el, "div", "bp-r1");
		node(r1, "span", "bp-name", name);
		const val = node(r1, "span", "bp-val");
		let r2 = null;
		let gval = null;
		if (two) {
			r2 = node(el, "div", "bp-r2");
			node(r2, "span", "bp-name", TEXT.grad);
			gval = node(r2, "span", "bp-gval");
		}
		return { el, r1, val, r2, gval, kind };
	}
	// 열 머리글. 상자 바로 위에 가운데로 둔다
	const HEAD_H = 28;
	function makeHead(g, text) {
		const el = node(scene, "div", "bp-head", text);
		Object.assign(el.style, {
			left: px(g.l),
			top: px(g.cy - g.h / 2 - HEAD_H - 4),
			width: px(g.w),
		});
		return el;
	}

	const NODE_DEFS = [
		// [id, 종류, 이름, 두 줄인가, 나타나는 시각, 머리글]
		["x1", KIND.input, "x1", false, T.nodes, TEXT.heads.x],
		["x2", KIND.input, "x2", false, T.nodes, null],
		["h1", KIND.neuron, "h1", true, T.nodes + 0.1, TEXT.heads.h],
		["h2", KIND.neuron, "h2", true, T.nodes + 0.1, null],
		["y", KIND.neuron, "y", true, T.nodes + 0.2, TEXT.heads.y],
		["L", KIND.loss, "L", false, T.nodes + 0.3, TEXT.heads.l],
		["t", KIND.input, "t", false, T.nodes + 0.4, null],
	];
	const nodes = {};
	for (const [id, kind, name, two, at, head] of NODE_DEFS) {
		const box = makeBox(
			GEO[id],
			kind,
			`bp-node${two ? " bp-two" : ""}`,
			name,
			two,
		);
		nodes[id] = {
			...box,
			id,
			at,
			head: head ? makeHead(GEO[id], head) : null,
		};
	}
	// 주어진 값은 바뀌지 않는다
	nodes.x1.val.textContent = f1(X[0]);
	nodes.x2.val.textContent = f1(X[1]);
	nodes.t.val.textContent = f1(TARGET);
	// 정답 머리글은 t 상자 왼쪽에 둔다 (위로는 L 로 가는 선이 지난다)
	const targetHead = node(scene, "div", "bp-head bp-head-side", TEXT.heads.t);
	Object.assign(targetHead.style, {
		right: px(W - GEO.t.l + 12),
		top: px(GEO.t.cy - HEAD_H / 2),
	});

	// weight 칩 w1 … w6
	const chips = WEIGHT_EDGES.map((edge, i) => {
		const [cx, cy] = pointOn(edge, CHIP_AT[edge]);
		const id = `w${i + 1}`;
		const box = makeBox(
			{ l: cx - CHIP_W / 2, cy, w: CHIP_W, h: CHIP_H },
			KIND.weight,
			"bp-chip",
			id,
			true,
		);
		return { ...box, id, i, at: T.chips + i * T.chipGap };
	});
	// 두 줄 상자의 grad 줄은 03 에서 붙는다. 그 전에는 첫 줄이 상자 가운데에 있다
	const SHIFT_NODE = (NODE_H - ONE_H) / 2;
	const SHIFT_CHIP = (CHIP_H - 14 - 28) / 2;

	// 예시의 조건 (오른쪽 위)
	const legend = node(scene, "div", "bp-legend");
	for (const line of TEXT.legend) node(legend, "div", "", line);

	// ───────── DOM: 계산 줄 ─────────

	const strip = node(scene, "div", "bp-strip");
	Object.assign(strip.style, {
		left: px(STRIP.x),
		top: px(STRIP.y),
		width: px(STRIP.w),
		height: px(STRIP.line * 4),
	});
	const groups = STRIPS.map((g) => {
		const el = node(strip, "div", "bp-group");
		const lines = g.lines.map((def, i) => {
			const row = node(el, "div", `bp-line${def.cls ? ` ${def.cls}` : ""}`);
			row.style.top = px(i * STRIP.line);
			// 접두: 처음에는 폭 0 으로 접혀 있다가 pastAt 에 펴진다
			let pre = null;
			if (def.pre) {
				pre = node(row, "span", "bp-pre");
				pre.innerHTML = def.pre;
			}
			const a = node(row, "span", "bp-a");
			a.innerHTML = def.html;
			let b = null;
			if (def.html2) {
				b = node(row, "span", "bp-b");
				b.innerHTML = def.html2;
			}
			let side = null;
			if (def.right) {
				side = node(el, "div", "bp-line");
				side.style.top = px(i * STRIP.line);
				side.style.left = px(STRIP.right);
				side.innerHTML = def.right;
			}
			return { def, row, pre, a, b, side };
		});
		return { def: g, el, lines };
	});
	// 02 의 묶음: sigmoid 를 설명하는 동안 σ 가 주황으로 켜진다
	const forwardGroup = groups.find((g) => g.def.start === T.h1go);

	// ───────── DOM: 정리 (06) ─────────

	const recap = node(frame.main, "div", "bp-recap");
	const PHASE_W = 252;
	const PHASE_H = 80;
	const PHASE_GAP = (W - PHASE_W * RECAP.loop.length) / (RECAP.loop.length - 1);
	const PHASE_Y = 6;
	const phaseAt = (i) => T.recapIn + i * T.recapGap;
	const phases = RECAP.loop.map((def, i) => {
		const el = node(recap, "div", `${boxClass(KIND.phase)} bp-phase`);
		const l = i * (PHASE_W + PHASE_GAP);
		Object.assign(el.style, {
			left: px(l),
			top: px(PHASE_Y),
			width: px(PHASE_W),
			height: px(PHASE_H),
		});
		node(el, "div", `bp-phase-name xk-tone-${def.tone} xk-glow`, def.name);
		node(el, "div", "bp-phase-text", def.text);
		let arrow = null;
		if (i > 0) {
			arrow = node(recap, "div", "bp-arrow", "→");
			Object.assign(arrow.style, {
				left: px(l - PHASE_GAP),
				top: px(PHASE_Y),
				width: px(PHASE_GAP),
				height: px(PHASE_H),
			});
		}
		return { el, arrow, def, at: phaseAt(i) };
	});
	// 마지막 상자에서 첫 상자로 돌아가는 선과 "되풀이"
	const AGAIN_AT = phaseAt(RECAP.loop.length);
	const again = node(recap, "div", "bp-again");
	Object.assign(again.style, {
		left: px(PHASE_W / 2),
		top: px(PHASE_Y + PHASE_H + 8),
		width: px(W - PHASE_W),
	});
	node(again, "span", "bp-again-head");
	node(again, "span", "bp-again-text", RECAP.again);

	const ROWS_Y = 172;
	const ROW_H = 64;
	const rowAt = (i) =>
		i < 2 ? T.recapRows + i * 0.4 : T.recapRows2 + (i - 2) * 0.4;
	const recapRows = RECAP.rows.map((def, i) => {
		const el = node(recap, "div", "bp-row");
		el.style.top = px(ROWS_Y + i * ROW_H);
		const term = node(el, "span", `bp-term xk-tone-${def.tone}`, def.term);
		node(el, "span", "bp-row-text", def.text);
		return { el, term, def, at: rowAt(i) };
	});
	const NOTES_Y = ROWS_Y + RECAP.rows.length * ROW_H + 32;
	const notes = node(recap, "div", "bp-notes");
	notes.style.top = px(NOTES_Y);
	for (const line of RECAP.notes) node(notes, "div", "", line);

	// ───────── DOM: side ─────────

	// 위: train.py. 아래: 계산 결과 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고,
	// 코드 창은 side 의 나머지를 kit fit 으로 채운다
	const TITLE_IN = (SMALL * theme.leading) / 2 + SP.border;
	const LOG_ROWS = 4;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "train.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "계산 결과" });

	// ───────── 그리기: 상자 ─────────

	// 상자의 테두리 · 배경 · glow. 어느 경우에도 같은 속성을 다 쓴다
	//   지금 봐야 할 것 하나 > 고친 순간(green) > 일하는 중(종류 색) > 값이 나온 순간의 반짝임
	function paintBox(
		item,
		t,
		{ base, accent = false, fixed = Number.NaN } = {},
	) {
		const focus = focusOf(item.id, t);
		if (focus) {
			putBox(item.el, item.kind, 1, {
				hot: focus.hot,
				base,
				glow: 0.6 + 0.4 * pulse(t - focus.from, 1.6),
				glowSize: "lg",
			});
			return;
		}
		if (accent) {
			putBox(item.el, item.kind, 1, {
				hot: "accent",
				base,
				glow: 0.4,
				glowSize: "md",
			});
			return;
		}
		const fixedNow = flash(t, fixed, 0.9);
		if (fixedNow > 0) {
			putBox(item.el, item.kind, fixedNow, {
				hot: "green",
				base,
				glow: fixedNow,
				glowSize: "md",
			});
			return;
		}
		const working = within(t, WORK[item.id] ?? []);
		putBox(item.el, item.kind, working ? 1 : 0, {
			base,
			glow: working && item.kind !== "dim" ? 0.4 : 0,
			glowSize: "md",
		});
	}

	// 값 글자: 아직 모르면 "?" (회색). tone 이 있으면 그 색으로 적고 빛난다
	function paintValue(el, base, text, known, tone, glowK) {
		put(el, "text", known ? text : TEXT.unknown);
		put(
			el,
			"class",
			`${base}${known ? (tone ? ` is-${tone}` : "") : " is-unknown"}`,
		);
		put(
			el,
			"textShadow",
			known && tone && glowK > 0 ? glowShadow(tone, "sm", glowK) : "",
		);
	}

	// grad 줄이 붙는 정도 (0 = 첫 줄만 가운데에, 1 = 두 줄)
	const slotP = (t) => tween(t, T.slots, MO.move, ease.inOutCubic);
	function paintSlot(item, t, shift) {
		const p = slotP(t);
		put(item.r1, "transform", `translateY(${num((1 - p) * shift)}px)`);
		put(item.r2, "visibility", p > 0 ? "inherit" : "hidden");
		put(item.r2, "opacity", num(p));
	}

	function drawNodes(t) {
		for (const item of Object.values(nodes)) {
			applyAppear(item.el, t, item.at);
			if (item.head) applyAppear(item.head, t, item.at);
		}
		applyAppear(targetHead, t, nodes.t.at);
		paintBox(nodes.x1, t);
		paintBox(nodes.x2, t);
		paintBox(nodes.t, t);
		for (const id of ["h1", "h2", "y"]) {
			const item = nodes[id];
			const v = valueAt(id, t);
			// 되풀이하는 동안에는 값만 바뀌고 반짝이지 않는다 (0.6초마다 깜빡이지 않게)
			const fresh = v.step <= 1 ? flash(t, v.at) : 0;
			paintValue(
				item.val,
				"bp-val",
				v.v == null ? "" : f3(v.v),
				v.v != null,
				null,
				0,
			);
			const g = nodeGradAt(id, t);
			const gFresh = g.step <= 1 ? flash(t, g.at) : 0;
			paintValue(
				item.gval,
				"bp-gval",
				g.v == null ? "" : f3(g.v),
				g.v != null,
				"cyan",
				0.5 + gFresh,
			);
			paintSlot(item, t, SHIFT_NODE);
			paintBox(item, t);
			// 값이 나온 순간에는 글자가 잠깐 밝아진다
			put(item.val, "color", fresh > 0 ? mixColor(C.fg, "#fff", fresh) : "");
		}
		// loss: 값이 나오면 red (줄여야 할 비용), 다 줄어든 뒤에는 green
		const loss = valueAt("L", t);
		const known = loss.v != null;
		const tone = t >= T.done ? "green" : "red";
		const focus = focusOf("L", t);
		const fresh = loss.step <= 1 || t >= T.done ? flash(t, loss.at) : 0;
		const doneFlash = flash(t, T.done);
		paintValue(
			nodes.L.val,
			"bp-val",
			known ? f3(loss.v) : "",
			known,
			tone,
			0.5 + fresh + doneFlash,
		);
		putBox(nodes.L.el, KIND.loss, known ? 1 : 0, {
			hot: tone,
			// 설명하는 동안만 배경색을 다 깔고, 그 뒤에는 낮춰 둔다 (오래 이어지는 상태)
			fill: known ? (focus ? 1 : 0.5) : 0,
			glow: known
				? (focus ? 0.6 + 0.4 * pulse(t - focus.from, 1.6) : 0.25) + fresh
				: 0,
			glowSize: focus ? "lg" : "md",
		});
	}

	function drawChips(t) {
		const allAccent = t >= T.chipsFocus && t < T.goal;
		for (const item of chips) {
			applyAppear(item.el, t, item.at);
			const w = weightAt(item.i, t);
			// 처음 고쳐진 순간에만 green 으로 반짝인다
			const fixedAt = firstUpdateAt(item.i);
			const fixed = flash(t, fixedAt, 0.9);
			put(item.val, "text", fw(w.v, w.step));
			put(item.val, "color", fixed > 0 ? mixColor(C.fg, C.green, fixed) : "");
			put(
				item.val,
				"textShadow",
				fixed > 0 ? glowShadow("green", "sm", fixed) : "",
			);
			const g = gradAt(item.i, t);
			// gradient 가 나온 순간과, 여섯 개가 다 모인 순간에 반짝인다
			const gFresh =
				g.step === 0
					? flash(t, [GRAD_AT[item.i], T.all])
					: g.step === 1
						? flash(t, g.at)
						: 0;
			paintValue(
				item.gval,
				"bp-gval",
				g.v == null ? "" : f3(g.v),
				g.v != null,
				"cyan",
				0.5 + gFresh,
			);
			paintSlot(item, t, SHIFT_CHIP);
			paintBox(item, t, {
				base: "bg",
				// 01: weight 여섯 개가 차례로 켜진다
				accent: allAccent && t >= T.chipsFocus + item.i * T.chipGap,
				fixed: fixedAt,
			});
		}
	}

	// 접두가 다 펴졌을 때의 폭 한도 (실제 폭 179px 보다 넉넉하게. 글자 폭은 재지 않는다) 와 지난 줄의 밝기
	const PRE_MAX = 320;
	const PAST_ALPHA = 0.45;
	function drawStrips(t) {
		for (const g of groups) {
			for (const line of g.lines) {
				applyAppear(line.row, t, line.def.at, g.def.end);
				if (line.side) applyAppear(line.side, t, line.def.at, g.def.end);
				// 지난 계산이 된 줄: 접두가 왼쪽부터 펴지며 식을 밀고, 식은 흐려진다
				const past = line.pre
					? tween(t, line.def.pastAt, MO.move, ease.inOutCubic)
					: 0;
				const bright = lerp(1, PAST_ALPHA, past);
				if (line.pre) {
					put(line.pre, "maxWidth", px(past * PRE_MAX));
					put(line.pre, "opacity", num(past));
					put(line.a, "opacity", num(bright));
				}
				if (line.b) {
					// 결과는 점이 닿을 때 붙는다
					const on = t >= line.def.at2;
					put(line.b, "visibility", on ? "inherit" : "hidden");
					put(
						line.b,
						"opacity",
						num(tween(t, line.def.at2, MO.enter, ease.outCubic) * bright),
					);
				}
				if (line.def.loop) {
					put(line.a, "html", loopLine(clamp(stepsDone(t), 1, N_STEPS)));
				}
			}
		}
		const sig = t >= T.sigmoid && t < T.ygo - 0.3;
		put(forwardGroup.el, "class", `bp-group${sig ? " is-sig" : ""}`);
	}

	// ───────── 그리기: canvas (선 · 점 · loss 그래프) ─────────

	const EDGE_W = 2;
	const LIT_W = 3;
	const DOT_R = 6;
	function segment(edge, a, b, color, width, alpha) {
		const [x0, y0] = pointOn(edge, a);
		const [x1, y1] = pointOn(edge, b);
		ctx.globalAlpha = alpha;
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		ctx.stroke();
	}
	// 선 끝의 화살촉 (L 로 들어가는 두 선)
	function arrowHead(edge, color, alpha) {
		const [x0, y0] = EDGES[edge][0];
		const [x1, y1] = EDGES[edge][1];
		const len = Math.hypot(x1 - x0, y1 - y0);
		const ux = (x1 - x0) / len;
		const uy = (y1 - y0) / len;
		const size = 9;
		ctx.globalAlpha = alpha;
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(
			x1 - ux * size - uy * size * 0.55,
			y1 - uy * size + ux * size * 0.55,
		);
		ctx.lineTo(
			x1 - ux * size + uy * size * 0.55,
			y1 - uy * size - ux * size * 0.55,
		);
		ctx.closePath();
		ctx.fill();
	}

	function drawEdges(t) {
		const shown = tween(t, T.edges, MO.enter, ease.outCubic);
		if (shown <= 0) return;
		ctx.lineCap = "round";
		for (const edge of Object.keys(EDGES)) {
			segment(edge, 0, 1, C.faint, EDGE_W, shown);
		}
		arrowHead("eL", C.faint, shown);
		arrowHead("eT", C.faint, shown);
		// 지나간 자리와 점
		for (const f of FLIGHTS) {
			if (t < f.start) continue;
			const off = f.hold ?? f.end;
			const fade =
				f.hold == null ? FADE : MO.exit; /* 남는 경로는 단계가 끝날 때 꺼진다 */
			if (t >= off + fade) continue;
			const p = progress(t, f.start, f.end);
			const cur = lerp(f.a, f.b, p);
			const flying = t < f.end;
			const k =
				(flying ? 1 : f.hold == null ? 1 : 0.6) *
				(1 - progress(t, off, off + fade));
			const [x, y] = pointOn(f.edge, cur);
			const [x0, y0] = pointOn(f.edge, f.a);
			// 빛은 점이 지나가는 동안에만 낸다. 남아 있는 경로는 선만 그린다 (shadowBlur 를 아낀다)
			if (flying) {
				ctx.globalAlpha = shown;
				drawHalo(ctx, f.hue, "sm", 1, {
					type: "line",
					points: [
						[x0, y0],
						[x, y],
					],
					width: LIT_W,
				});
			}
			segment(f.edge, f.a, cur, C[f.hue], LIT_W, shown * k);
			if (flying) {
				ctx.globalAlpha = shown;
				drawHalo(
					ctx,
					f.hue,
					"md",
					1,
					{ type: "circle", cx: x, cy: y, r: DOT_R },
					{ layers: 2 },
				);
				ctx.fillStyle = C[f.hue];
				ctx.beginPath();
				ctx.arc(x, y, DOT_R, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		ctx.globalAlpha = 1;
	}

	// loss 그래프: 가로 update 를 마친 횟수 0 … N_STEPS, 세로 0 … 처음 loss
	// x0: 축 아래 "update 0" 이 계산 줄의 오른쪽 끝(836)과 떨어지게 잡은 자리다 (글자의 왼쪽 끝이 855)
	const PLOT = {
		x0: CHART.x + 102,
		x1: CHART.x + CHART.w - 14,
		y0: CHART.y + 14,
		y1: CHART.y + CHART.h - 34,
	};
	const L0 = M.hist[0].loss;
	const plotX = (step) => lerp(PLOT.x0, PLOT.x1, step / N_STEPS);
	const plotY = (loss) => lerp(PLOT.y1, PLOT.y0, loss / L0);
	const SMALL_FONT = `400 ${SMALL}px ${FONT}`;
	const X_TICKS = [0, N_STEPS / 2, N_STEPS];
	function drawChart(t) {
		const shown = tween(t, T.chart, MO.enter, ease.outCubic);
		if (shown <= 0) return;
		ctx.globalAlpha = shown;
		ctx.lineCap = "butt";
		// 축
		ctx.strokeStyle = C.faint;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(PLOT.x0, PLOT.y0 - 8);
		ctx.lineTo(PLOT.x0, PLOT.y1);
		ctx.lineTo(PLOT.x1 + 8, PLOT.y1);
		for (const step of X_TICKS) {
			ctx.moveTo(plotX(step), PLOT.y1);
			ctx.lineTo(plotX(step), PLOT.y1 + 5);
		}
		ctx.stroke();
		ctx.font = SMALL_FONT;
		ctx.fillStyle = C.dim;
		ctx.textBaseline = "middle";
		ctx.textAlign = "right";
		ctx.fillText(f3(L0), PLOT.x0 - 10, PLOT.y0);
		ctx.fillText("0", PLOT.x0 - 10, PLOT.y1);
		ctx.fillText(TEXT.chart, PLOT.x1, PLOT.y0);
		ctx.textBaseline = "top";
		// "update 0": 0 이 눈금 아래에 오게 오른쪽 끝을 맞춘다
		const zeroHalf = ctx.measureText("0").width / 2;
		ctx.fillText(`${TEXT.chartStep} 0`, PLOT.x0 + zeroHalf, PLOT.y1 + 8);
		ctx.textAlign = "center";
		for (const step of X_TICKS.slice(1)) {
			ctx.fillText(String(step), plotX(step), PLOT.y1 + 8);
		}
		// 지금까지의 점
		const points = CHART_POINTS.filter((p) => t >= p.at);
		if (points.length === 0) return;
		const done = t >= T.done;
		const last = points[points.length - 1];
		ctx.strokeStyle = C.red;
		ctx.lineWidth = 2;
		ctx.lineJoin = "round";
		ctx.globalAlpha = shown * 0.7;
		ctx.beginPath();
		points.forEach((p, i) => {
			if (i === 0) ctx.moveTo(plotX(p.step), plotY(p.loss));
			else ctx.lineTo(plotX(p.step), plotY(p.loss));
		});
		ctx.stroke();
		ctx.globalAlpha = shown;
		for (const p of points) {
			if (p === last) continue;
			ctx.fillStyle = C.red;
			ctx.beginPath();
			ctx.arc(plotX(p.step), plotY(p.loss), 3.5, 0, Math.PI * 2);
			ctx.fill();
		}
		// 가장 새 점: 되풀이하는 동안 여기가 지금 봐야 할 것이다. 끝나면 green
		const hue = done ? "green" : "red";
		const cx = plotX(last.step);
		const cy = plotY(last.loss);
		const k = 0.7 + flash(t, done ? T.done : last.at);
		drawHalo(
			ctx,
			hue,
			"md",
			k,
			{ type: "circle", cx, cy, r: 6 },
			{ layers: 2 },
		);
		ctx.fillStyle = C[hue];
		ctx.beginPath();
		ctx.arc(cx, cy, 6, 0, Math.PI * 2);
		ctx.fill();
		// 그 점의 값. 곡선이 오른쪽 아래로 내려가므로 점의 오른쪽 위에 적는다
		if (last.step > 0) {
			const text = f3(last.loss);
			const tw = ctx.measureText(text).width;
			ctx.textAlign = "left";
			ctx.textBaseline = "bottom";
			ctx.fillText(text, Math.min(cx + 12, CHART.x + CHART.w - tw), cy - 8);
		}
	}

	function drawScene(t) {
		const on = t < END_MAIN;
		put(scene, "visibility", on ? "inherit" : "hidden");
		put(scene, "opacity", num(1 - tween(t, S.recap, MO.exit, ease.inCubic)));
		drawNodes(t);
		drawChips(t);
		applyAppear(legend, t, T.legend);
		drawStrips(t);
		back.clear();
		if (!on) return;
		drawEdges(t);
		drawChart(t);
		ctx.globalAlpha = 1;
	}

	// ───────── 그리기: 정리 ─────────

	function drawRecap(t) {
		put(recap, "visibility", t >= S.recap ? "inherit" : "hidden");
		for (const p of phases) {
			applyAppear(p.el, t, p.at);
			if (p.arrow) applyAppear(p.arrow, t, p.at);
			// 나타나는 순간에만 테두리가 밝아진다
			putBox(p.el, KIND.phase, flash(t, p.at + MO.enter * 0.5));
		}
		applyAppear(again, t, AGAIN_AT);
		// 자막이 말하는 두 줄이 밝다: 앞 자막은 backpropagation · gradient descent, 뒤 자막은 autograd · cnn kernel
		const second = t >= S.recap + 6;
		recapRows.forEach((row, i) => {
			applyAppear(row.el, t, row.at);
			const active = second ? i >= 2 : i < 2;
			put(
				row.term,
				"textShadow",
				glowShadow(
					row.def.tone,
					"sm",
					(active ? 1 : 0.35) + flash(t, row.at + MO.enter * 0.5),
				),
			);
		});
		applyAppear(notes, t, T.recapNotes);
	}

	// ───────── 그리기: side ─────────

	function drawSide(t) {
		code.update({
			reveal: revealAt(t),
			highlight: markAt(t),
			t,
			highlightAt: MARK_TIMES,
		});
		log.update(t, LOG_ENTRIES);
	}

	function seek(time) {
		const t = clamp(Number(time) || 0, 0, DURATION);
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		frame.setStatus(statusAt(t), t);
		drawScene(t);
		drawRecap(t);
		drawSide(t);
	}

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		STRIPS,
		RECAP,
		TEXT,
		CODE,
		LOG_ENTRIES,
		mountEl.textContent,
		// 값에 따라 바뀌는 글자: 숫자, 부호, 상태 줄 이름
		"0123456789.−()[],/?× ÷ = ≈ → ← ∂ σ ² · —",
		"network weight 개 pass forward backward gradient update lr loss y t",
		"train.py 계산 결과 update 번 뒤: 정답",
		W0.map((v) => f1(v)),
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
