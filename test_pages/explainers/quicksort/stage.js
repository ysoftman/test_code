/*
 * QuickSort 설명 스테이지 (1920x1080).
 *
 * 화면 = f(t). 알고리즘 실행 기록(trace.js)을 createStage 때 끝까지 만들어 두고,
 * seek(t) 는 t 가 속한 beat 를 찾아 "직전 상태 → 현재 상태" 사이를 보간해 그리기만 한다.
 * 이전 프레임의 결과를 읽지 않으므로 어떤 순서로 seek 해도 같은 화면이 된다.
 */

import {
	applyAppear,
	clamp,
	createCodePane,
	createFrame,
	createLog,
	ease,
	escapeHtml,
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
	readTheme,
	tween,
} from "../kit/kit.js";
import {
	buildCues,
	buildTimeline,
	buildTrace,
	CODE,
	INPUT,
	measure,
} from "./trace.js";

const N = INPUT.length;

// main 안 세로 배치 (배열 묶음의 위쪽 top 기준 px).
// 위에서부터 비교 라벨(높이는 글자 크기에서 계산), 포인터 글자, 위 통로, 값 상자, 아래 통로(index 숫자), 구역 괄호.
// swap 하는 두 상자는 위 · 아래 통로로 다른 상자를 완전히 넘어 지나간다.
const POINTER_H = 32;
const LANE_PAD = 8; // 통로를 지나는 상자와 다른 상자 · 글자 사이 여백
const INDEX_GAP = 10; // 상자 아래 끝 → index 숫자
const REGION_H = 12 + 6 + 36; // 괄호 + 글자
const LEGEND_H = 44;
const POINTER_ROOM = 14; // index -1 에 선 i 글자의 반폭 여유
const GAP_RATIO = 0.12; // 칸 사이 틈 / 칸 크기

// side(코드 창 테두리 포함)가 나타나며 코드가 타이핑되기 시작하는 시각. 그 전에는 빈 상자를 그리지 않는다
const SIDE_AT = 0.2;
// 배열 상자가 왼쪽부터 차례로 올라오기 시작하는 시각 (첫 효과음 pop 도 이 시각이다)
const BOXES_AT = 0.2;
// beat 마다 색 · 투명도가 바뀌는 시간 (빠른 beat 에서는 beat 길이 안에 끝낸다)
const FX_DUR = 0.24;
// 정리 단계에서 호출 트리 첫 줄이 들어오기 시작하는 시각 (정리 단계 시작 기준)
const TREE_DELAY = 0.4;
// 마지막 return 으로 스택이 빈 동안 상자 첫 줄 자리에 두는 문구
const STACK_EMPTY = "# 비어 있음 · 모든 호출이 return";

const STATUS_LABELS = ["compares", "swaps", "구간", "depth"];

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태 색(yellow · green)과 accent 는 종류 색으로 쓰지 않고, 강조될 때의 색으로만 쓴다 (createStage 의 TONE).
// 배열 칸은 상태(pivot accent · 비교와 swap yellow · 확정 green)가 주인공이고 여러 개가 줄지어 나오므로 종류 색
// 없이 회색(dim)으로 둔다. 비교 라벨은 뜻이 정해진 색이 없는 종류라 violet 이다. indigo 는 바로 옆의 blue
// (i 포인터 · 작은 쪽 구역 · 라벨 안의 "작은 쪽으로")와, orange · pink 는 pivot 의 accent 와 헷갈려서 쓰지 않는다
const KIND = {
	cell: "dim", // 배열 칸. 범례의 표본 칸도 같은 종류다
	label: "violet", // 비교 라벨 (a[j] 와 pivot 을 견준 결과)
};
// 현재 구간 밖의 칸은 같은 종류지만 지금 다루지 않는 칸이라, 종류 색(dim)보다 한 단계 어두운 회색으로 물러난다
const CELL_OUT = "faint";
// 확정된 칸에 남기는 배경색의 세기 (0..1). 확정되는 순간에만 1 이고 그 뒤에는 이 값이다.
// 확정 칸은 끝까지 남아 점점 늘어나므로, 지금 봐야 할 pivot · 비교 칸(1)보다 옅게 둔다
const FIXED_FILL = 0.6;

// 한글은 반각의 두 배 폭이다. 글꼴 로드 전후로 배치가 달라지지 않도록 측정하지 않고 추정한다.
function textWidth(str, size) {
	let w = 0;
	for (const ch of str) w += /[ᄀ-ￜ]/.test(ch) ? 1 : 0.6;
	return w * size;
}

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
const move = (x, y) => `translate(${px(x)},${px(y)})`;

// ───────────────────────── 상태 해석 ─────────────────────────

function boxTone(s, id, pos) {
	const P = s.part;
	if (P && P.pivotId === id && P.phase !== "done") return "pivot";
	if (s.focus.cmp === id) return "focus";
	if (s.focus.swap?.includes(id)) return "focus";
	if (s.fixed[id]) return "fixed";
	if (s.range && (pos < s.range.lo || pos > s.range.hi)) return "out";
	return "base";
}

const showI = (s) =>
	!!s.part &&
	(s.part.phase === "init" ||
		s.part.phase === "loop" ||
		s.part.phase === "final");
const showJ = (s) => !!s.part && s.part.phase === "loop";
const showPivot = (s) => !!s.part && s.part.phase !== "done";

/*
 * partition 진행 중의 세 구역 (slot 좌표, 칸 가운데가 정수).
 * le: pivot 이하로 확인된 칸, gt: pivot 보다 크다고 확인된 칸, un: 아직 안 본 칸.
 * 마지막 swap 뒤에는 pivot 자리를 사이에 두고 le / gt 만 남는다.
 */
function regionsOf(s) {
	const P = s.part;
	if (!P || P.phase === "pivot") return null;
	if (P.phase === "final" || P.phase === "done") {
		const p = P.phase === "done" ? P.p : P.i + 1;
		return {
			le: [P.lo - 0.5, p - 0.5],
			gt: [p + 0.5, P.hi + 0.5],
			un: [P.hi + 0.5, P.hi + 0.5],
		};
	}
	return {
		le: [P.lo - 0.5, P.leEnd + 0.5],
		gt: [P.leEnd + 0.5, P.gtEnd + 0.5],
		un: [P.unStart - 0.5, P.hi - 0.5],
	};
}

function frameText(f) {
	if (f.kind === "part") {
		return { code: `partition(a, ${f.lo}, ${f.hi})`, note: "" };
	}
	let note = "";
	if (f.lo > f.hi) note = "# 빈 구간";
	else if (f.lo === f.hi) note = "# 길이 1";
	else if (f.p != null) note = `# p=${f.p}`;
	return { code: `quicksort(a, ${f.lo}, ${f.hi})`, note };
}

const sameFrame = (a, b) =>
	!!a && !!b && a.kind === b.kind && a.lo === b.lo && a.hi === b.hi;

function labelParts(lb) {
	return {
		expr: lb.le ? `${lb.value} <= ${lb.pivot}` : `${lb.value} > ${lb.pivot}`,
		res: lb.le ? "작은 쪽으로" : "그대로",
	};
}

// ───────────────────────── 스테이지 ─────────────────────────

export function createStage(mountEl) {
	mountEl.classList.add("qs");
	const theme = readTheme();
	const C = theme.color; // 색 문자열. 섞기는 kit mixColor 로 한다
	const M = theme.motion;
	const SP = theme.space; // { gap, border, panePad, boxPadX, boxPadY }
	// 요소 상자 토큰 { border, dim, fillAlpha, grow } (이 파일의 BOX 는 칸 크기라 이름을 달리 둔다).
	// 요소 상자는 테두리가 굵은 만큼(grow) 안쪽 여백을 줄여서, 바깥선에서 글자까지의 거리가 얇은 테두리 때와 같다
	const XB = theme.box;
	const BOX_PAD_X = SP.boxPadX - XB.grow; // --xk-box-pad-thick-x
	const BOX_PAD_Y = SP.boxPadY - XB.grow; // --xk-box-pad-thick-y
	const RISE = Number.isFinite(M.rise) ? M.rise : 14;

	const trace = buildTrace(INPUT);
	const { beats, steps, duration, marks } = buildTimeline(trace);
	// 효과음 큐 (명세 15절). 화면과 같은 beat 시각에서 한 번 만든다. seek 는 쓰지 않는다
	const cues = buildCues({ beats, steps, duration }, { introAt: BOXES_AT });
	const mine = measure(INPUT);
	const worst = measure(trace.sorted);

	// 상태마다 "상자 id → 자리" 표를 미리 만들어 seek 에서 indexOf 를 피한다.
	const initial = {
		order: INPUT.map((_, k) => k),
		fixed: new Array(N).fill(false),
		range: null,
		part: null,
		stack: [],
		compares: 0,
		swaps: 0,
		line: null,
		label: null,
		focus: { cmp: null, swap: null },
		depth: 0,
	};
	const withPos = (s) => {
		s.posOf = new Array(N);
		for (let pos = 0; pos < N; pos++) s.posOf[s.order[pos]] = pos;
	};
	withPos(initial);
	for (const b of beats) withPos(b.ev.state);
	const maxStack = Math.max(...beats.map((b) => b.ev.state.stack.length));

	// 칸의 상태 → 글자색과 상자 모양. 상자 모양은 kit putBox 의 인자다 (kit/README.md "박스"):
	//   kind: 종류 색, on: 강조 정도(0 평소 · 1 강조), hot: 강조색, fill: 배경색 세기(0..1).
	// 평소(base · out)에는 종류 색을 낮춘 테두리만 있고, 강조된 칸(pivot · focus · fixed)은 강조색 테두리에
	// 같은 색 배경이 깔린다. 테두리 굵기와 배경색의 불투명도는 kit 토큰(--xk-box-*)이 정한다
	const toneOf = (text, kind, hot, fill = 0) => ({
		text,
		kind,
		on: hot ? 1 : 0,
		hot, // 평소 칸에는 없다 (undefined)
		fill,
	});
	const TONE = {
		base: toneOf(C.fg, KIND.cell),
		out: toneOf(C.faint, CELL_OUT),
		pivot: toneOf(C.accent, KIND.cell, "accent", 1),
		focus: toneOf(C.yellow, KIND.cell, "yellow", 1),
		fixed: toneOf(C.green, KIND.cell, "green", FIXED_FILL),
	};

	// ── glow (명세 2-1절). 색을 쓰는 상자 · 글자만 그 색으로 빛난다. 세기는 kit glowShadow 가
	// theme 의 --xk-glow 배율 하나로 조절한다. flash 시각은 기록에서 미리 뽑아 seek 는 t 로만 계산한다.
	const G = theme.glow;
	const NO_GLOW = glowShadow("yellow", "sm", 0);
	const pivotSince = new Array(N).fill(0); // 상자가 pivot 이 된 시각 (pulse 위상 기준)
	const boxFlashes = Array.from({ length: N }, () => []); // [{ at, color, size }]
	const cmpAt = []; // 비교 라벨이 뜨는 시각 (= compares 가 늘어나는 시각)
	const swapAt = []; // swaps 가 늘어나는 시각
	// 코드 창 강조가 지금 줄로 옮겨 온 시각. 같은 줄이 이어지는 beat 는 처음 시각을 물려받는다.
	const lineSince = new Array(beats.length);
	const iAt = []; // i 가 바뀌는 시각
	const jAt = []; // j 가 바뀌는 시각
	let fixedBefore = initial.fixed;
	for (const b of beats) {
		const e = b.ev;
		const st = e.state;
		if (e.type === "pivot") pivotSince[st.part.pivotId] = b.start;
		if (e.type === "cmp") {
			cmpAt.push(b.start);
			boxFlashes[st.focus.cmp].push({
				at: b.start,
				color: C.yellow,
				size: G.md,
				gain: 1.3,
			});
		}
		if (e.type === "swap" || e.type === "final") swapAt.push(b.start);
		if (e.type === "initI" || e.type === "inc") iAt.push(b.start);
		if (e.type === "loop") jAt.push(b.start);
		// 자리에 닿는 순간. 마지막 swap 의 pivot 은 곧 확정 flash 를 받으므로 뺀다.
		if (e.type === "swap" || e.type === "final") {
			for (const id of e.ids) {
				if (e.type === "final" && id === st.part.pivotId) continue;
				boxFlashes[id].push({
					at: b.start + b.move,
					color: C.yellow,
					size: G.md,
					gain: 1.4,
				});
			}
		}
		for (let id = 0; id < N; id++) {
			if (st.fixed[id] && !fixedBefore[id])
				boxFlashes[id].push({
					at: b.start,
					color: C.green,
					size: G.lg,
					gain: 1.6,
				});
		}
		fixedBefore = st.fixed;
	}
	for (let k = 0; k < beats.length; k++) {
		const same = k > 0 && beats[k - 1].ev.state.line === beats[k].ev.state.line;
		lineSince[k] = same ? lineSince[k - 1] : beats[k].start;
	}
	// 상태 하나에서 상자가 갖는 평소 glow. 회색 상자(base, out)는 빛나지 않는다.
	function boxGlow(s, id, pos, t) {
		const name = boxTone(s, id, pos);
		if (name === "pivot") {
			// "지금 봐야 할 것" 은 pivot 을 고르는 · i 를 두는 · pivot 을 옮기는 동안만 lg
			const ph = s.part.phase;
			const now = ph === "pivot" || ph === "init" || ph === "final";
			const p = pulse(t - pivotSince[id]);
			return now
				? { color: C.accent, size: G.lg, k: 0.7 + 0.3 * p }
				: { color: C.accent, size: G.md, k: 0.45 + 0.25 * p };
		}
		if (name === "focus") return { color: C.yellow, size: G.md, k: 0.85 };
		// 확정 칸은 많아지므로 은은하게만 남긴다
		if (name === "fixed") return { color: C.green, size: G.sm, k: 0.6 };
		return null;
	}
	function mixGlow(a, b, u) {
		if (!a && !b) return null;
		if (!a) return { ...b, k: b.k * u };
		if (!b) return { ...a, k: a.k * (1 - u) };
		return {
			color: mixColor(a.color, b.color, u),
			size: lerp(a.size, b.size, u),
			k: lerp(a.k, b.k, u),
		};
	}
	const shadowOf = (g) => (g ? glowShadow(g.color, g.size, g.k) : NO_GLOW);
	// 상자의 flash 중 지금 가장 센 것
	function boxFlash(id, t) {
		let best = null;
		let k = 0;
		for (const f of boxFlashes[id]) {
			const v = flash(t, f.at);
			if (v > k) {
				k = v;
				best = f;
			}
		}
		return best
			? { color: best.color, size: best.size, gain: best.gain, k }
			: null;
	}

	// ── 화면 틀
	const frame = createFrame(mountEl, {
		command: "explain quicksort",
		title: "QuickSort",
		side: true,
		sideAt: SIDE_AT,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;

	// 칸 크기: index -1 (i 의 시작 자리)에 포인터 글자가 설 여유까지 main 폭을 꽉 채운다.
	const BOX = Math.floor((W - POINTER_ROOM - 6) / (N * (1 + GAP_RATIO) + 0.5));
	const GAP = Math.round(BOX * GAP_RATIO);
	const PITCH = BOX + GAP;
	const rowW = PITCH - BOX / 2 + POINTER_ROOM + N * PITCH - GAP;
	const slot0 = (W - rowW) / 2 + POINTER_ROOM + PITCH - BOX / 2;
	const cx = (k) => slot0 + k * PITCH + BOX / 2;
	// 통로 높이: 상자 하나를 완전히 넘을 만큼
	const LIFT = BOX + LANE_PAD;
	// 비교 라벨: caption 크기 글자 한 줄 + box-pad-thick + 굵은 테두리 (합은 얇은 테두리 때와 같다)
	const LABEL_H = Math.ceil(
		theme.size.caption * theme.leading + 2 * (BOX_PAD_Y + XB.border),
	);
	const POINTER_Y = LABEL_H + 12;
	const boxY = POINTER_Y + POINTER_H + 10 + LIFT;
	const blockH = boxY + BOX + LIFT + LANE_PAD + REGION_H;
	// 배열 묶음은 main 맨 위에 붙이고 범례는 맨 아래에 둔다. 남는 높이는 구역 괄호와 범례 사이로 간다
	// (위에 두면 비교 라벨이 없을 때 main 위쪽이 크게 빈다).
	const top = 0;
	const boxTop = top + boxY;
	const regionTop = boxTop + BOX + LIFT + LANE_PAD;

	// ── main
	const root = node(frame.main, "div", "qs-main");

	// 테두리 굵기 · 색 · 배경색은 kit 의 .xk-box 와 putBox 가 정한다. class 는 seek 전의 평소 모양(종류 색)이다
	const label = node(root, "div", `xk-box xk-box-${KIND.label} qs-cmp`);
	const labelExpr = node(label, "span", "qs-cmp-expr");
	node(label, "span", "qs-cmp-sep", "·");
	const labelRes = node(label, "span", "qs-cmp-res");
	label.style.top = px(top);
	label.style.height = px(LABEL_H);

	const ptr = {};
	const ptrText = {};
	const ptrTick = {};
	for (const name of ["i", "j", "pivot"]) {
		const el = node(root, "div", `qs-ptr qs-ptr-${name}`);
		ptrText[name] = node(el, "span", "qs-ptr-text", name);
		const tick = node(el, "span", "qs-ptr-tick");
		ptrTick[name] = tick;
		el.style.top = px(top + POINTER_Y);
		// 포인터 글자에서 상자 바로 위까지 내려오는 선. swap 하는 상자가 이 선 위로 지나간다.
		tick.style.top = px(POINTER_H + 2);
		tick.style.height = px(boxY - 8 - (POINTER_Y + POINTER_H + 2));
		ptr[name] = el;
	}

	const idxEls = [];
	for (let k = 0; k < N; k++) {
		const el = node(root, "div", "qs-idx", String(k));
		el.style.width = px(BOX);
		idxEls.push(el);
	}

	const boxes = INPUT.map((v) => {
		// 배열 칸은 회색 종류라 종류 색 class 가 없다 (KIND.cell)
		const el = node(root, "div", "xk-box qs-box");
		el.style.width = px(BOX);
		el.style.height = px(BOX);
		node(el, "span", "qs-box-num", String(v));
		return el;
	});

	const regionEls = {};
	for (const name of ["le", "gt", "un"]) {
		const el = node(root, "div", `qs-region qs-region-${name}`);
		el.style.top = px(regionTop);
		const text = node(el, "span", "qs-region-text");
		regionEls[name] = { el, text };
	}

	const legend = node(root, "div", "qs-legend");
	legend.style.height = px(LEGEND_H);
	// 범례는 main 맨 아래. 배열 묶음(구역 괄호까지)과 겹치지 않는 자리를 보장한다
	legend.style.top = px(Math.max(top + blockH, H - LEGEND_H));
	// 범례의 표본 칸은 배열 칸과 같은 표(TONE)로 그려서 실제 칸의 테두리 · 배경색과 늘 같다.
	// t 에 따라 바뀌지 않으므로 여기서 한 번만 쓴다 (seek 는 건드리지 않는다)
	for (const [tone, text] of [
		["pivot", "pivot"],
		["focus", "비교 · swap 중"],
		["fixed", "제자리 확정"],
		["out", "현재 구간 밖"],
	]) {
		const item = node(legend, "span", "qs-legend-item");
		const mark = node(item, "span", "xk-box qs-legend-mark");
		const look = TONE[tone];
		putBox(mark, look.kind, look.on, {
			hot: look.hot,
			base: "bg",
			fill: look.fill,
		});
		node(item, "span", "qs-legend-text", text);
	}

	// 정리 단계의 도구 출력 로그. 크기와 자리는 항목을 만든 뒤(logEntries) 정한다.
	const summary = node(root, "div", "qs-summary");
	const log = createLog(summary, { size: "body" });

	// ── side: 콜 스택(가장 깊을 때의 내용 높이) + 코드 창(나머지를 채운다)
	// 줄 높이는 글꼴과 무관하게 px 로 정한다 (웹폰트 도착 전후 · 대체 글꼴이 섞여도 높이가 같다).
	const FRAME_ROW = Math.round(theme.size.body * theme.leading);
	const LOCALS_ROW = Math.round(theme.size.small * theme.leading);
	const ROW_GAP = 2;
	const localsH = SP.gap + SP.border + SP.boxPadY + LOCALS_ROW;
	const stackContentH =
		maxStack * FRAME_ROW + (maxStack - 1) * ROW_GAP + localsH;
	// 제목이 윗선에 얹힌 상자의 위쪽 여백 (kit.css 의 --xk-pane-title-gap 과 같은 식)
	const titleGap = Math.max(
		SP.panePad,
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	const stackPaneH = SP.border + titleGap + stackContentH + SP.panePad;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "quicksort.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - stackPaneH,
		},
	});
	const stackPane = node(frame.side, "section", "xk-pane qs-stack");
	node(stackPane, "div", "xk-pane-title", "call stack");
	stackPane.style.setProperty("--qs-frame-row", px(FRAME_ROW));
	stackPane.style.setProperty("--qs-locals-row", px(LOCALS_ROW));
	stackPane.style.setProperty("--qs-row-gap", px(ROW_GAP));
	const stackRows = [];
	for (let k = 0; k < maxStack; k++) {
		const row = node(stackPane, "div", "qs-frame");
		const mark = node(row, "span", "qs-frame-mark", "❯");
		node(row, "span", "qs-frame-indent", "  ".repeat(k));
		const codeText = node(row, "span", "qs-frame-code");
		const note = node(row, "span", "qs-frame-note");
		stackRows.push({ row, mark, codeText, note });
	}
	// 맨 위 프레임의 지역 변수 (디버거의 locals 처럼)
	const localsEl = node(stackPane, "div", "qs-locals");
	// 스택이 빈 동안(마지막 return 뒤 ~ 호출 트리 전) 첫 프레임 줄 자리에 두는 회색 한 줄.
	// 프레임 줄과 같은 구조라 글자가 프레임 코드와 같은 열에서 시작한다
	const emptyRow = node(stackPane, "div", "qs-frame qs-stack-empty");
	emptyRow.style.top = px(titleGap);
	node(emptyRow, "span", "qs-frame-mark");
	node(emptyRow, "span", "qs-frame-code", STACK_EMPTY);
	// 정리 단계에서 스택 자리에 보여 줄 호출 트리: pivot 으로 나눈 호출만, 호출 순서대로
	const treeEl = node(stackPane, "div", "qs-tree");
	treeEl.style.top = px(titleGap);
	const treeItems = [];
	for (const b of beats) {
		const e = b.ev;
		if (e.type === "partcall") {
			treeItems.push({ lo: e.lo, hi: e.hi, depth: e.state.depth, p: null });
		} else if (e.type === "ret") {
			treeItems[treeItems.length - 1].p = e.p;
		}
	}
	const treeRows = [
		{
			code: `# partition 호출 ${treeItems.length}번 · 깊이 ${mine.maxPartDepth}`,
			note: "",
			head: true,
		},
		...treeItems.map((it) => ({
			code: `${"  ".repeat(it.depth - 1)}quicksort(a, ${it.lo}, ${it.hi})`,
			note: `# p=${it.p}`,
			head: false,
		})),
	].map((r) => {
		const row = node(treeEl, "div", `qs-frame${r.head ? " qs-tree-head" : ""}`);
		node(row, "span", "qs-frame-code", r.code);
		node(row, "span", "qs-frame-note", r.note);
		return row;
	});
	// 호출 트리 줄은 스택이 가장 깊을 때의 높이를 나눠 쓴다 (정리 단계에서 상자가 비지 않게)
	const treeRow = Math.floor(
		(stackContentH - (treeRows.length - 1) * ROW_GAP) / treeRows.length,
	);
	treeEl.style.setProperty("--qs-tree-row", px(treeRow));

	// ── 자막 (시각은 기록에서 찾는다)
	const startOf = (pred) => beats.find((b) => pred(b.ev))?.start ?? 0;
	const firstIter = (iter) =>
		startOf((e) => e.partIndex === 0 && e.iter === iter && e.type === "loop");
	const tPivot = beats[marks.pivot0].start;
	const tInit = beats[marks.init0].start;
	const tIter0 = firstIter(0);
	const tIter1 = firstIter(1);
	const tIter3 = firstIter(3);
	const tFinal = beats[marks.final0].start;
	const tRet = beats[marks.ret0].start;
	const tRec = beats[marks.recurse0].start;
	const tBase = startOf((e) => e.type === "check" && !e.ok);
	const tRet1 = startOf((e) => e.type === "ret" && e.partIndex === 1);
	const tRight = startOf(
		(e) => e.type === "recurse" && e.lo === mine.rootP + 1,
	);
	// "모든 칸이 확정되면" 자막은 마지막 칸이 실제로 확정되는 순간에 띄운다
	const tDone = startOf((e) => e.state.fixed.every(Boolean));
	const tSum = marks.summaryAt;
	// call stack 상자는 첫 프레임과 함께 나타난다 (그 전에는 빈 상자를 그리지 않는다)
	const tStackAt = startOf((e) => e.state.stack.length > 0);
	// 마지막 return 으로 맨 아래 프레임이 빠져 스택이 빈 시각 (프레임 줄이 다 사라진 뒤).
	// 그때부터 호출 트리가 들어오기 직전까지 빈 스택 문구를 둔다 (상태 줄의 depth 0 과 같은 뜻)
	const lastPop = beats.find(
		(b) => b.start > tStackAt && b.ev.state.stack.length === 0,
	);
	const tEmpty = lastPop
		? lastPop.start + Math.min(FX_DUR, lastPop.move)
		: duration;
	const tTree = tSum + TREE_DELAY;
	// 정리 로그 상자는 배열이 거의 다 올라간 뒤에 나타나고, 첫 항목도 그때 함께 자란다 (빈 상자가 보이지 않게).
	const tLog = tSum + M.move * 0.75;
	// 의미 단위가 두 줄로 갈라지지 않게 nw() 로 묶는다 (keep-all 은 띄어쓰기마다 줄을 바꿀 수 있다).
	const nw = (html) => `<span class="qs-nowrap">${html}</span>`;
	const captions = [
		[
			0,
			tPivot,
			`QuickSort 는 기준값 <em>pivot</em> 하나로 배열을 ${nw("둘로 나눈다")}`,
		],
		[
			tPivot,
			tInit,
			`Lomuto 방식은 구간의 <em>마지막 원소</em>를 ${nw("pivot 으로 쓴다")}`,
		],
		[
			tInit,
			tIter0,
			`<em class="blue">i</em> 는 작은 쪽 구역의 끝. 처음엔 비어 있어서 ${nw("lo - 1 에서")} 시작한다`,
		],
		[
			tIter0,
			tIter1,
			`j 가 하나씩 pivot 과 비교, 크면 ${nw('<em class="yellow">그대로</em> 둔다')}`,
		],
		[
			tIter1,
			tIter3,
			`pivot 이하이면 i 를 한 칸 늘리고 <em class="yellow">swap</em> 해서 ${nw("작은 쪽에 넣는다")}`,
		],
		[
			tIter3,
			tFinal,
			"작은 쪽 구역이 자라고, 큰 값은 그 뒤로 <em>밀려난다</em>",
		],
		[
			tFinal,
			tRet + 0.9,
			`마지막 swap 으로 pivot 이 작은 쪽 바로 뒤 ${nw('<em class="green">최종 위치</em>로 간다')}`,
		],
		[
			tRet + 0.9,
			tRec,
			`왼쪽은 모두 pivot 이하, 오른쪽은 모두 크다. ${nw('이 칸은 <em class="green">확정</em>이다')}`,
		],
		[
			tRec,
			tRet1,
			`왼쪽 구간과 오른쪽 구간에 같은 일을 ${nw('<em class="cyan">recursion</em> 으로 반복한다')}`,
		],
		[
			tRet1,
			tBase,
			`구간마다 마지막 원소가 새 pivot 이 되고, 끝나면 ${nw('<em class="green">제자리</em>에 고정된다')}`,
		],
		[
			tBase,
			tRight,
			`길이가 1 이하인 구간은 나눌 것이 없으니 ${nw('바로 <em class="cyan">return</em> 한다')}`,
		],
		[
			tRight,
			tDone,
			`왼쪽이 끝나면 콜 스택이 줄어들고 ${nw('<em class="cyan">오른쪽</em> 구간으로 넘어간다')}`,
		],
		[tDone, tSum, '모든 칸이 확정되면 <em class="green">정렬</em> 끝'],
		[
			tSum,
			tSum + 5.6,
			'pivot 이 <em class="green">고르게</em> 나눌수록 재귀가 얕아져 빠르다',
		],
		[
			tSum + 5.6,
			duration + 1,
			`그래서 실전에서는 pivot 을 <em class="blue">무작위</em>나 ${nw("median-of-three 로 고른다")}`,
		],
	].map(([start, end, html]) => ({ start, end, html }));

	const logEntries = [
		{
			t: tLog,
			title: "평균 O(n log n)",
			detail: `고르게 나누면 깊이 log n. 이번 ${N}개: 비교 ${mine.compares}번, partition 깊이 ${mine.maxPartDepth}`,
			tone: "good",
		},
		{
			t: tSum + 1.7,
			title: "최악 O(n²)",
			detail: `이미 정렬된 ${N}개 + 마지막 원소 pivot: 비교 ${worst.compares}번, partition 깊이 ${worst.maxPartDepth}`,
			tone: "bad",
		},
		{
			t: tSum + 2.9,
			title: "추가 공간 O(log n) 평균",
			detail: "제자리 swap 이라 재귀 스택만 쓴다. 최악이면 O(n)",
		},
		{
			t: tSum + 5.8,
			title: "최악 피하기",
			detail: "무작위 pivot, median-of-three 로 한쪽 쏠림을 줄인다",
			tone: "blue",
		},
	];

	// 정리 로그 상자: 항목(제목 줄 + 설명 줄)이 모두 꼭 들어가는 크기로 main 아래쪽에 붙인다.
	// kit createLog 는 상자 높이로 넘침을 미리 계산하므로 높이는 t 와 상관없이 고정한다.
	const logFont = log.font; // kit 이 실제로 쓴 글자 크기(px)
	const logLine = logFont * theme.leadingCode;
	const logH = Math.ceil(
		logEntries.length * (SP.gap + 2 * logLine) + 2 * (SP.panePad + SP.border),
	);
	// 폭: 가장 긴 줄(점 칸 2ch, 꺾쇠 칸 5ch + 글자)이 한 줄에 드는 만큼. 글자 폭은 추정이라 1% 여유를 둔다.
	const ch = 0.6 * logFont;
	const logTextW = Math.max(
		...logEntries.flatMap((e) => [
			2 * ch + textWidth(e.title, logFont),
			5 * ch + textWidth(e.detail, logFont),
		]),
	);
	const logW = Math.min(
		W,
		Math.ceil(logTextW * 1.01 + 2 * (SP.panePad + SP.border)),
	);
	summary.style.top = px(H - logH);
	summary.style.width = px(logW);
	summary.style.height = px(logH);
	// 배열(상자 + index 줄)은 로그 위 공간의 가운데로 올라간다.
	const idxRowH = INDEX_GAP + 28;
	const sumBoxTop = Math.round((H - logH - BOX - idxRowH) / 2);
	const SUMMARY_SHIFT = boxTop - sumBoxTop;

	// ───────────────────── seek ─────────────────────

	function locate(t) {
		if (t < beats[0].start) return -1;
		let lo = 0;
		let hi = beats.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (beats[mid].start <= t) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	}

	// t 에 화면이 그리는 기록 위치. 검증 도구가 카운터와 화면을 맞춰 보는 데 쓴다.
	function frameAt(tIn) {
		const t = clamp(tIn, 0, duration);
		const k = locate(t);
		const beat = k >= 0 ? beats[k] : null;
		return {
			t,
			k,
			beat,
			prev: k > 0 ? beats[k - 1].ev.state : initial,
			cur: beat ? beat.ev.state : initial,
		};
	}

	function seek(tIn) {
		const { t, k, beat, prev, cur } = frameAt(tIn);
		const u = beat ? t - beat.start : 0;
		const mv = beat ? beat.move : 1;
		const mp = beat ? clamp(u / mv, 0, 1) : 1;
		// 색과 투명도 전환. 빠른 beat 에서는 beat 길이 안에 끝낸다.
		const fx = beat ? tween(u, 0, Math.min(FX_DUR, mv)) : 1;
		const ev = beat ? beat.ev : null;

		frame.update(t, { steps, duration });
		frame.setCaption(t, captions);

		// 정리 단계: 배열을 위로 올리고 그 아래에 정리 로그를 편다.
		const sum = tween(t, tSum, M.move, ease.inOutCubic);
		const shift = -SUMMARY_SHIFT * sum;

		drawBoxes(t, ev, prev, cur, mp, fx, shift);
		drawPointers(t, prev, cur, mp, fx);
		drawLabel(t, prev, cur, fx);
		drawRegions(prev, cur, mp, fx, ev);
		drawLegend(t);
		log.update(t, logEntries);

		const reveal = lerp(0, CODE.length, tween(t, SIDE_AT, 1.1, ease.outCubic));
		code.update({
			reveal,
			highlight: cur.line,
			t,
			highlightAt: k >= 0 ? lineSince[k] : null,
		});
		applyAppear(stackPane, t, tStackAt);
		drawStack(prev, cur, fx);
		// 호출 트리 첫 줄이 들어오는 시각에 맞춰 퇴장을 끝낸다 (두 줄이 겹치지 않게)
		applyAppear(emptyRow, t, tEmpty, tTree);
		drawLocals(t, prev, cur, ev, beat ? beat.start : 0);
		drawTree(t);

		const swapping = ev && (ev.type === "swap" || ev.type === "final");
		frame.setStatus(
			[
				{
					label: STATUS_LABELS[0],
					value: String(cur.compares),
					tone: ev?.type === "cmp" ? "warn" : undefined,
					changedAt: cmpAt,
				},
				{
					label: STATUS_LABELS[1],
					value: String(cur.swaps),
					tone: swapping ? "warn" : undefined,
					changedAt: swapAt,
				},
				{
					label: STATUS_LABELS[2],
					value: cur.range ? `[${cur.range.lo}..${cur.range.hi}]` : "-",
				},
				{ label: STATUS_LABELS[3], value: String(cur.depth) },
			],
			t,
		);
	}

	/*
	 * swap 하는 상자의 경로: 통로 높이까지 올라가거나 내려간 뒤 가로로 옮기고 제자리로 돌아온다.
	 * 가로 이동은 수직 이동이 거의 끝난 뒤 시작해서, 옆 상자와 가로로 겹치기 시작할 때는 이미
	 * 상자 하나 높이 이상 떨어져 있다 (사이에 있는 상자, 맞바꾸는 상자 모두와 겹치지 않는다).
	 */
	function swapOffset(u, from, to) {
		const lift =
			ease.outCubic(progress(u, 0, 0.3)) *
			(1 - ease.inCubic(progress(u, 0.7, 1)));
		const slide = ease.inOutCubic(progress(u, 0.16, 0.84));
		// 오른쪽으로 가는 상자는 위 통로, 왼쪽으로 가는 상자는 아래 통로
		const dir = to >= from ? -1 : 1;
		return { x: lerp(from, to, slide), dy: dir * LIFT * lift };
	}

	function drawBoxes(t, ev, prev, cur, mp, fx, shift) {
		const swapIds =
			ev && (ev.type === "swap" || ev.type === "final") ? ev.ids : null;
		// 아래 통로를 지나는 상자의 가로 위치. 그 밑의 index 숫자를 흐리게 하는 데 쓴다.
		const lowLane = [];
		for (let id = 0; id < N; id++) {
			const el = boxes[id];
			// 등장: 왼쪽부터 차례로 아래에서 올라온다.
			const enter = tween(t, BOXES_AT + id * M.stagger, M.enter);
			const p0 = prev.posOf[id];
			const p1 = cur.posOf[id];
			const moving = !!swapIds && swapIds.includes(id);
			let x = cx(p1);
			let dy = 0;
			if (moving) {
				const path = swapOffset(mp, cx(p0), cx(p1));
				x = path.x;
				dy = path.dy;
				if (dy > 0) lowLane.push({ x, dy });
			}
			const toneA = boxTone(prev, id, p0);
			const toneB = boxTone(cur, id, p1);
			const a = TONE[toneA];
			const b = TONE[toneB];
			const y = boxTop + shift + (1 - enter) * RISE + dy;
			put(el, "transform", move(x - BOX / 2, y));
			put(el, "opacity", num(enter));
			// flash(비교 시작, 착지, 확정 순간)에는 테두리와 바탕도 그 색으로 잠깐 밝아진다 (highlight).
			const f = boxFlash(id, t);
			const fk = f ? f.k : 0;
			const fc = f ? f.color : C.fg;
			// 상자 모양: 직전 상태 → 현재 상태를 fx 로 옮겨 간다. 평소 ↔ 강조는 강조 정도(on)와 배경색 세기(fill)가,
			// 구간 안 ↔ 밖은 종류 색(두 회색)이 바뀐다. 강조색이 서로 다르면 색을 섞되, 확정 칸은 테두리 · 바탕도
			// 바로 초록이다 (주황 기운과 섞이면 탁해진다)
			const kind = a.kind === b.kind ? b.kind : mixColor(a.kind, b.kind, fx);
			let hot = b.hot ?? a.hot;
			if (toneB !== "fixed" && a.hot && b.hot && a.hot !== b.hot)
				hot = mixColor(a.hot, b.hot, fx);
			// flash 는 그 세기만큼 강조색을 flash 색으로, 강조 정도와 배경색 세기를 1 쪽으로 당겼다가 놓는다
			// (평소 칸이면 평소 모양으로, 확정 칸이면 옅은 배경색으로 돌아온다)
			if (f) hot = hot ? mixColor(hot, fc, fk) : fc;
			// 바탕(bg)을 채워, 통로를 지나는 칸이 뒤의 포인터 선 · index 숫자를 가린다
			putBox(el, kind, lerp(lerp(a.on, b.on, fx), 1, fk), {
				hot,
				base: "bg",
				fill: lerp(lerp(a.fill, b.fill, fx), 1, fk),
			});
			// 확정 칸의 글자는 섞지 않고 바로 초록이다 (주황 → 초록 중간색은 탁하다). flash 동안만 살짝 밝힌다.
			// 그 밖의 글자는 상태 색을 보간하고 flash 색(노랑) 쪽으로 끌어당긴다.
			const text =
				toneB === "fixed"
					? mixColor(b.text, C.fg, 0.25 * fk)
					: mixColor(mixColor(a.text, b.text, fx), fc, 0.5 * fk);
			put(el, "color", text);
			// 평소 glow(상태 색) 위에 flash glow 를 한 겹 더 얹는다 (k 는 평소 1, flash 순간 1 을 넘는다).
			const g = mixGlow(boxGlow(prev, id, p0, t), boxGlow(cur, id, p1, t), fx);
			const fg = f ? { ...f, k: f.k * f.gain } : null;
			put(el, "boxShadow", `${shadowOf(g)}, ${shadowOf(fg)}`);
			// 움직이는 상자가 다른 요소 위로 지나가게 한다.
			put(el, "zIndex", moving ? "3" : "2");
		}
		const inRange = (s, k) => !s.range || (k >= s.range.lo && k <= s.range.hi);
		for (let k = 0; k < N; k++) {
			const el = idxEls[k];
			const enter = tween(t, 0.35 + k * M.stagger, M.enter);
			const a0 = inRange(prev, k) ? 1 : 0.45;
			const a1 = inRange(cur, k) ? 1 : 0.45;
			// 지나가는 상자 가장자리에 숫자가 반쯤 걸쳐 보이지 않도록 가까워지면 미리 흐린다.
			let hide = 0;
			for (const box of lowLane) {
				const near = clamp((BOX / 2 + 30 - Math.abs(cx(k) - box.x)) / 16, 0, 1);
				const low = clamp((box.dy - INDEX_GAP) / 18, 0, 1);
				hide = Math.max(hide, near * low);
			}
			const y = boxTop + BOX + INDEX_GAP + shift;
			put(el, "transform", move(cx(k) - BOX / 2, y));
			put(el, "opacity", num(enter * lerp(a0, a1, fx) * (1 - hide)));
		}
	}

	// 포인터 하나의 자리와 투명도. 보이던 것은 이동, 새로 보이는 것은 그 자리에서 나타난다.
	function pointerAt(vis0, vis1, x0, x1, e, fx) {
		if (vis0 && vis1) return { x: lerp(x0, x1, e), a: 1 };
		if (vis1) return { x: x1, a: fx };
		if (vis0) return { x: x0, a: 1 - fx };
		return { x: x1, a: 0 };
	}

	function drawPointers(t, prev, cur, mp, fx) {
		const P0 = prev.part;
		const P1 = cur.part;
		const e = ease.outCubic(mp);
		const iPt = pointerAt(
			showI(prev),
			showI(cur),
			P0 ? cx(P0.i) : 0,
			P1 ? cx(P1.i) : 0,
			e,
			fx,
		);
		const jPt = pointerAt(
			showJ(prev),
			showJ(cur),
			P0 ? cx(P0.j) : 0,
			P1 ? cx(P1.j) : 0,
			e,
			fx,
		);
		// pivot 표시는 pivot 상자를 따라간다 (마지막 swap 에서 같은 곡선으로 이동).
		const pvX = (s) => (s.part ? cx(s.posOf[s.part.pivotId]) : 0);
		const pvPt = pointerAt(
			showPivot(prev),
			showPivot(cur),
			pvX(prev),
			pvX(cur),
			ease.inOutCubic(mp),
			fx,
		);
		// i 와 j 가 같은 칸에 오면 글자가 겹치지 않게 양옆으로 벌린다.
		const minSep = 40;
		const gap = Math.abs(jPt.x - iPt.x);
		const push = iPt.a > 0 && jPt.a > 0 ? Math.max(0, (minSep - gap) / 2) : 0;
		const place = (el, pt, dx) => {
			put(el, "transform", `translateX(${px(pt.x + dx)})`);
			put(el, "opacity", num(pt.a));
		};
		place(ptr.i, iPt, -push);
		place(ptr.j, jPt, push);
		place(ptr.pivot, pvPt, 0);
		// i 는 작은 쪽 구역의 끝이라 그 구역 괄호와 같은 파랑, j 는 회색이다. 둘 다 평소엔 빛나지 않고,
		// 값이 바뀌는 순간만 노랗게 짧게 빛난다.
		for (const [name, at, base] of [
			["i", iAt, C.blue],
			["j", jAt, C.fg],
		]) {
			const f = flash(t, at);
			put(ptrText[name], "color", mixColor(base, C.yellow, f));
			put(ptrText[name], "textShadow", glowShadow("yellow", "sm", f));
		}
		// pivot 표시는 pivot 상자와 같은 박자로 숨 쉰다
		const pvSrc = cur.part || prev.part;
		const pk = pvSrc ? 0.6 + 0.4 * pulse(t - pivotSince[pvSrc.pivotId]) : 0;
		put(ptrText.pivot, "textShadow", glowShadow("accent", "sm", pk));
		put(ptrTick.pivot, "boxShadow", glowShadow("accent", "sm", pk * 0.8));
	}

	function drawLabel(t, prev, cur, fx) {
		let a = 0;
		if (cur.label && prev.label) a = 1;
		else if (cur.label) a = fx;
		else if (prev.label) a = 1 - fx;
		const src = cur.label ? cur : prev;
		if (!src.label || !src.part) {
			// 보이지 않아도 모든 속성을 같은 값으로 둔다. 이전 seek 의 흔적이 DOM 에 남지 않게 한다.
			put(labelExpr, "text", "");
			put(labelRes, "text", "");
			put(labelRes, "color", C.dim);
			put(label, "width", px(0));
			put(label, "transform", move(0, 8));
			put(label, "opacity", "0");
			putBox(label, KIND.label, 0, { hot: "yellow", base: "bg", glow: 0 });
			put(labelRes, "textShadow", NO_GLOW);
			return;
		}
		const parts = labelParts(src.label);
		put(labelExpr, "text", parts.expr);
		put(labelRes, "text", parts.res);
		// "작은 쪽으로" 는 작은 쪽 구역(파랑)으로 간다는 뜻이라 같은 파랑이다
		put(labelRes, "color", src.label.le ? C.blue : C.dim);
		// 글자 폭(추정) + 좌우 box-pad-thick + 굵은 테두리 (합은 얇은 테두리 때와 같다).
		// 글자와 테두리 사이가 box-pad 안팎으로 남는다
		const w =
			textWidth(`${parts.expr} · ${parts.res}`, theme.size.caption) +
			2 * (BOX_PAD_X + XB.border);
		const center = clamp(cx(src.part.j), w / 2 + 2, W - w / 2 - 2);
		put(label, "width", px(w));
		put(label, "transform", move(center - w / 2, (1 - a) * 8));
		put(label, "opacity", num(a));
		// 라벨이 뜨는 순간(비교 한 번) 테두리 · 배경색 · glow 가 노랗게 켜졌다가 평소 모양(종류 색 테두리)으로 돌아온다.
		const f = flash(t, cmpAt);
		putBox(label, KIND.label, f, { hot: "yellow", base: "bg", glow: f });
		put(
			labelRes,
			"textShadow",
			glowShadow("blue", "sm", src.label.le ? 0.8 : 0),
		);
	}

	function drawRegions(prev, cur, mp, fx, ev) {
		const r0 = regionsOf(prev);
		const r1 = regionsOf(cur);
		const P = cur.part || prev.part;
		const pv = P ? P.pivotValue : 0;
		const texts = { le: `<= ${pv}`, gt: `> ${pv}`, un: "미확인" };
		// swap 중에는 상자 이동과 같은 곡선으로 구역 경계를 옮긴다.
		const swapLike = ev && (ev.type === "swap" || ev.type === "final");
		const e = swapLike ? ease.inOutCubic(mp) : ease.outCubic(mp);
		let groupA = 0;
		if (r0 && r1) groupA = 1;
		else if (r1) groupA = fx;
		else if (r0) groupA = 1 - fx;
		for (const name of ["le", "gt", "un"]) {
			const { el, text } = regionEls[name];
			let seg = null;
			if (r0 && r1) {
				seg = [
					lerp(r0[name][0], r1[name][0], e),
					lerp(r0[name][1], r1[name][1], e),
				];
			} else if (r1) seg = r1[name];
			else if (r0) seg = r0[name];
			if (!seg) {
				put(text, "text", "");
				put(text, "opacity", "0");
				put(el, "transform", "translateX(0px)");
				put(el, "width", px(0));
				put(el, "opacity", "0");
				continue;
			}
			const span = Math.max(0, seg[1] - seg[0]);
			// 칸 경계(slot 좌표 x.5)는 상자 사이 틈의 가운데다. 괄호는 상자 끝에 맞춘다.
			const xl = cx(seg[0]) + GAP / 2;
			const width = Math.max(0, span * PITCH - GAP);
			put(text, "text", texts[name]);
			put(text, "opacity", num(clamp((span - 0.55) / 0.3, 0, 1)));
			put(el, "transform", `translateX(${px(xl)})`);
			put(el, "width", px(width));
			put(el, "opacity", num(groupA * clamp((span - 0.15) / 0.5, 0, 1)));
		}
	}

	function drawLegend(t) {
		const enter = tween(t, 1.2, M.enter);
		// 정리 로그 상자가 범례 자리까지 내려오므로 로그가 뜨기(tLog) 전에 다 사라지게 한다.
		const leave = tween(t, tSum, M.exit);
		put(legend, "opacity", num(enter * (1 - leave)));
		put(legend, "transform", `translateY(${px((1 - enter) * RISE)})`);
	}

	function drawStack(prev, cur, fx) {
		const topIdx = cur.stack.length - 1;
		// 쌓일 때는 locals 가 먼저 한 줄 내려가 자리를 비운 뒤 새 프레임이 나타나고,
		// 빠질 때는 프레임이 먼저 사라진 뒤 locals 가 올라온다 (두 줄이 겹쳐 보이지 않게).
		const n0 = prev.stack.length;
		const n1 = cur.stack.length;
		const early = progress(fx, 0, 0.5);
		const late = progress(fx, 0.5, 1);
		for (let k = 0; k < maxStack; k++) {
			const r = stackRows[k];
			const f1 = cur.stack[k];
			const f0 = prev.stack[k];
			const f = f1 || f0;
			if (!f) {
				put(r.row, "opacity", "0");
				put(r.row, "transform", "translateY(0px)");
				put(r.codeText, "text", "");
				put(r.note, "text", "");
				put(r.mark, "opacity", "0");
				put(r.mark, "textShadow", NO_GLOW);
				put(r.codeText, "color", C.dim);
				continue;
			}
			// 새로 쌓인 프레임은 아래에서 나타나고, 빠진 프레임은 그 자리에서 사라진다.
			let a = 1;
			let rise = 0;
			if (f1 && !sameFrame(f0, f1)) {
				const p = k >= n0 ? late : fx;
				a = p;
				rise = (1 - p) * 8;
			} else if (!f1) {
				a = 1 - (n1 < n0 ? early : fx);
			}
			const txt = frameText(f);
			const isTop = !!f1 && k === topIdx;
			put(r.codeText, "text", txt.code);
			put(r.note, "text", txt.note);
			put(r.row, "opacity", num(a));
			put(r.row, "transform", `translateY(${px(rise)})`);
			put(r.mark, "opacity", isTop ? "1" : "0");
			put(r.mark, "textShadow", glowShadow("accent", "sm", isTop ? 1 : 0));
			put(r.codeText, "color", isTop ? C.fg : C.dim);
		}
		// locals 는 맨 위 프레임 바로 아래에 붙는다. 프레임이 쌓이거나 빠지는 동안 같이 내려가거나 올라간다.
		// 빈 자리는 아직 쌓이지 않은 프레임 자리라 상자 아래쪽에만 남는다.
		const n = lerp(n0, n1, n1 > n0 ? early : n1 < n0 ? late : fx);
		put(
			localsEl,
			"transform",
			`translateY(${px(-(maxStack - n) * (FRAME_ROW + ROW_GAP))})`,
		);
	}

	function localsOf(s) {
		const f = s.stack[s.stack.length - 1];
		if (!f) return null;
		const vars = [
			["lo", f.lo],
			["hi", f.hi],
		];
		if (f.kind === "qs") {
			if (f.p != null) vars.push(["p", f.p]);
		} else if (s.part) {
			vars.push(["pivot", s.part.pivotValue]);
			if (s.part.phase !== "pivot") vars.push(["i", s.part.i]);
			if (s.part.phase === "loop") vars.push(["j", s.part.j]);
		}
		return { frame: f, vars };
	}

	function drawLocals(t, prev, cur, ev, since) {
		const now = localsOf(cur);
		// 이번 줄이 바꾼 값(노랑)은 바뀌는 순간 빛났다가 약하게 남는다 (stage.css 의 is-changed 가 이 변수를 쓴다)
		put(
			localsEl,
			"--qs-changed-glow",
			glowShadow("yellow", "sm", 0.6 + flash(t, since)),
		);
		if (!now) {
			put(localsEl, "html", "");
			put(localsEl, "opacity", "0");
			return;
		}
		// 같은 프레임 안에서 이번 줄이 바꾼 변수만 강조한다.
		const before = localsOf(prev);
		const same = !!ev && !!before && sameFrame(before.frame, now.frame);
		const old = new Map(same ? before.vars : []);
		const html = now.vars
			.map(([name, value]) => {
				const changed = same && old.get(name) !== value;
				return `<span class="qs-var"><span class="qs-var-name">${name}</span>=<span class="qs-var-val${changed ? " is-changed" : ""}">${escapeHtml(value)}</span></span>`;
			})
			.join("");
		put(localsEl, "html", `<span class="qs-locals-title">locals</span>${html}`);
		put(localsEl, "opacity", "1");
	}

	function drawTree(t) {
		const on = t >= tSum;
		put(treeEl, "visibility", on ? "visible" : "hidden");
		for (let k = 0; k < treeRows.length; k++) {
			const p = tween(t, tTree + k * M.stagger * 2, M.enter);
			put(treeRows[k], "opacity", num(on ? p : 0));
			put(treeRows[k], "transform", `translateY(${px((1 - p) * RISE)})`);
		}
	}

	// ── 글꼴: 스테이지에 나오는 모든 글자를 미리 받는다.
	const ready = loadFonts([
		CODE,
		captions.map((c) => c.html.replace(/<[^>]+>/g, "")),
		logEntries.map((e) => [e.title, e.detail]),
		"작은 쪽으로 그대로 · <= > 미확인 pivot i j call stack",
		"# 빈 구간 # 길이 1 # p= quicksort(a, ) partition(a, )",
		treeRows.map((r) => r.textContent),
		STACK_EMPTY,
		"locals lo hi pivot = -",
		"비교 · swap 중 제자리 확정 현재 구간 밖",
		STATUS_LABELS,
		"explain quicksort QuickSort quicksort.py [..]",
		steps.map((s) => `${s.label} ${s.title}`),
	]);

	seek(0);
	return { duration, steps, seek, ready, frameAt, cues };
}
