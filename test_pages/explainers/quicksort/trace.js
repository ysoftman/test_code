/*
 * QuickSort (Lomuto partition, pivot = 구간의 마지막 원소) 를 실제로 실행하며
 * 모든 이벤트와 그 직후의 상태를 기록하고, 이벤트마다 화면 시간(beat)을 배정한다.
 *
 * 화면은 이 기록만 보고 그린다. 그래서 카운터, 포인터, 코드 강조 줄, 콜 스택이
 * 언제나 같은 순간의 기록과 일치한다. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 */

export const INPUT = [13, 8, 5, 3, 18, 10, 14, 7, 12];

export const CODE = [
	"def quicksort(a, lo, hi):",
	"    if lo < hi:",
	"        p = partition(a, lo, hi)",
	"        quicksort(a, lo, p - 1)",
	"        quicksort(a, p + 1, hi)",
	"",
	"def partition(a, lo, hi):",
	"    pivot = a[hi]",
	"    i = lo - 1",
	"    for j in range(lo, hi):",
	"        if a[j] <= pivot:",
	"            i += 1",
	"            a[i], a[j] = a[j], a[i]",
	"    a[i + 1], a[hi] = a[hi], a[i + 1]",
	"    return i + 1",
];

// 이벤트 종류별로 강조할 코드 줄 (CODE 의 index)
export const LINE = {
	check: 1,
	partcall: 2,
	recurseL: 3,
	recurseR: 4,
	pivot: 7,
	initI: 8,
	loop: 9,
	cmp: 10,
	inc: 11,
	swap: 12,
	final: 13,
	ret: 14,
};

function cloneState(s) {
	return {
		order: s.order.slice(),
		fixed: s.fixed.slice(),
		range: s.range ? { ...s.range } : null,
		part: s.part ? { ...s.part } : null,
		stack: s.stack.map((f) => ({ ...f })),
		compares: s.compares,
		swaps: s.swaps,
		line: s.line,
		label: s.label ? { ...s.label } : null,
		focus: {
			cmp: s.focus.cmp,
			swap: s.focus.swap ? s.focus.swap.slice() : null,
		},
		depth: s.depth,
	};
}

// 콜 스택에서 가장 위에 있는 quicksort 프레임
function topQs(stack) {
	for (let k = stack.length - 1; k >= 0; k--) {
		if (stack[k].kind === "qs") return stack[k];
	}
	return null;
}

function qsDepth(stack) {
	return stack.filter((f) => f.kind === "qs").length;
}

/*
 * 알고리즘을 끝까지 실행하며 이벤트를 기록한다.
 * events[k].state 는 그 이벤트가 끝난 직후의 상태다.
 * order[pos] = 그 자리에 있는 상자 id (상자 id = 입력 배열에서의 index).
 */
export function buildTrace(input = INPUT) {
	const n = input.length;
	const a = input.slice();
	const state = {
		order: input.map((_, k) => k),
		fixed: new Array(n).fill(false),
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
	const events = [];
	let partIndex = -1;
	let iter = -1;

	const emit = (type, data = {}) => {
		state.depth = qsDepth(state.stack);
		const top = topQs(state.stack);
		state.range = top ? { lo: top.lo, hi: top.hi } : null;
		events.push({
			type,
			partIndex,
			iter,
			...data,
			state: cloneState(state),
		});
	};

	const exchange = (x, y) => {
		[a[x], a[y]] = [a[y], a[x]];
		[state.order[x], state.order[y]] = [state.order[y], state.order[x]];
	};

	function partition(lo, hi) {
		partIndex += 1;
		iter = -1;
		const caller = topQs(state.stack);
		state.line = LINE.partcall;
		state.focus = { cmp: null, swap: null };
		state.label = null;
		emit("partcall", { lo, hi });

		state.stack.push({ kind: "part", lo, hi });
		caller.calling = true;
		const pivot = a[hi];
		state.part = {
			lo,
			hi,
			i: lo - 1,
			j: lo,
			pivotId: state.order[hi],
			pivotValue: pivot,
			phase: "pivot",
			p: null,
			// 구역 경계: [lo..leEnd] 는 pivot 이하, [leEnd+1..gtEnd] 는 pivot 보다 큼,
			// [unStart..hi-1] 은 아직 비교하지 않은 칸. leEnd 는 swap 때만 (i 가 느는 inc 때가 아니라),
			// gtEnd 는 a[j] > pivot 인 cmp 와 swap 때, unStart 는 cmp 마다 (j + 1 로) 바뀐다.
			leEnd: lo - 1,
			gtEnd: lo - 1,
			unStart: lo,
		};
		state.line = LINE.pivot;
		emit("pivot", { lo, hi, value: pivot });

		let i = lo - 1;
		// j 는 다음 줄의 for 가 처음 할당한다.
		state.part.phase = "init";
		state.part.i = i;
		state.part.j = lo;
		state.line = LINE.initI;
		emit("initI", { i, j: lo });

		for (let j = lo; j < hi; j++) {
			iter += 1;
			state.part.phase = "loop";
			state.part.j = j;
			state.part.unStart = j;
			state.label = null;
			state.focus = { cmp: null, swap: null };
			state.line = LINE.loop;
			emit("loop", { i, j });

			state.compares += 1;
			const le = a[j] <= pivot;
			state.focus = { cmp: state.order[j], swap: null };
			state.label = { value: a[j], pivot, le };
			state.part.unStart = j + 1;
			// 큰 값은 그 자리에서 큰 쪽 구역이 된다. 작은 값은 swap 으로 옮겨질 때 작은 쪽이 된다.
			if (!le) state.part.gtEnd = j;
			state.line = LINE.cmp;
			emit("cmp", { i, j, value: a[j], pivot, le });

			if (le) {
				i += 1;
				state.part.i = i;
				state.line = LINE.inc;
				emit("inc", { i, j });

				state.swaps += 1;
				const ids = [state.order[i], state.order[j]];
				exchange(i, j);
				state.part.leEnd = i;
				state.part.gtEnd = j;
				state.focus = { cmp: null, swap: ids };
				state.line = LINE.swap;
				emit("swap", { from: [i, j], ids });
			}
		}

		// 반복이 끝나면 j 는 더 이상 쓰이지 않는다.
		iter += 1;
		state.label = null;
		state.swaps += 1;
		const ids = [state.order[i + 1], state.order[hi]];
		exchange(i + 1, hi);
		state.part.phase = "final";
		state.part.j = hi;
		state.focus = { cmp: null, swap: ids };
		state.line = LINE.final;
		emit("final", { from: [i + 1, hi], ids });

		const p = i + 1;
		state.part.phase = "done";
		state.part.p = p;
		state.fixed[state.order[p]] = true;
		state.focus = { cmp: null, swap: null };
		state.stack.pop();
		caller.calling = false;
		caller.p = p;
		state.line = LINE.ret;
		emit("ret", { p });
		return p;
	}

	function quicksort(lo, hi, side) {
		if (side) {
			const caller = topQs(state.stack);
			caller.side = side;
			state.part = null;
			state.label = null;
			state.focus = { cmp: null, swap: null };
			state.line = side === "L" ? LINE.recurseL : LINE.recurseR;
			emit("recurse", { lo, hi, side });
		}
		state.stack.push({ kind: "qs", lo, hi, p: null, side: null });
		state.part = null;
		state.line = LINE.check;
		// 길이 1 구간은 이미 제자리다 (더 나눌 것이 없다).
		if (lo === hi) state.fixed[state.order[lo]] = true;
		emit("check", { lo, hi, ok: lo < hi });

		if (lo < hi) {
			const p = partition(lo, hi);
			quicksort(lo, p - 1, "L");
			quicksort(p + 1, hi, "R");
		}
		state.stack.pop();
		const caller = topQs(state.stack);
		state.part = null;
		state.line = caller
			? caller.side === "L"
				? LINE.recurseL
				: LINE.recurseR
			: null;
		emit("return", { lo, hi });
	}

	quicksort(0, n - 1, null);
	return { input: input.slice(), sorted: a, events, n };
}

// ───────────────────────── 시간표 ─────────────────────────

// tempo 1 에서 이벤트 한 개의 길이 (초)
const BASE = {
	check: 0.5,
	partcall: 0.5,
	pivot: 0.8,
	initI: 0.7,
	loop: 0.32,
	cmp: 0.62,
	inc: 0.32,
	swap: 0.72,
	final: 0.9,
	ret: 0.65,
	recurse: 0.45,
	return: 0.35,
};

// 이벤트 길이 하한. swap 은 호를 그리는 이동이 보여야 해서 더 길게 둔다.
const MIN = { swap: 0.34, final: 0.38 };
const MIN_ANY = 0.14;

// 첫 partition 의 앞 3번 비교는 천천히, 나머지는 보통 속도, 재귀는 점점 빠르게.
const SLOW_ITERS = 3;
const TEMPO_SLOW = 1.85;
const TEMPO_FIRST = 0.85;
const TEMPO_RECURSION = [1, 0.78, 0.56, 0.46, 0.4, 0.36];

function tempoOf(ev) {
	if (ev.partIndex < 0) return 1.6;
	if (ev.partIndex === 0) {
		if (ev.type === "partcall" || ev.type === "pivot" || ev.type === "initI")
			return 1.8;
		if (ev.type === "final" || ev.type === "ret") return 2.0;
		if (ev.type === "recurse" || ev.type === "check" || ev.type === "return")
			return TEMPO_RECURSION[1];
		return ev.iter < SLOW_ITERS ? TEMPO_SLOW : TEMPO_FIRST;
	}
	return TEMPO_RECURSION[Math.min(ev.partIndex, TEMPO_RECURSION.length - 1)];
}

export const INTRO = 1.6; // 상자 등장, 코드 창 표시
export const OUTRO = 11; // 정리 단계 길이

/*
 * 이벤트마다 { start, dur } 를 배정하고, 단계 경계와 연출용 시각표(marks)를 만든다.
 * hold: 특정 이벤트 뒤에 자막을 읽을 시간을 더 준다.
 */
export function buildTimeline(trace) {
	const { events } = trace;
	const firstOf = (pred) => events.findIndex(pred);
	const idx = {
		rootCheck: firstOf((e) => e.type === "check"),
		pivot0: firstOf((e) => e.type === "pivot"),
		init0: firstOf((e) => e.type === "initI"),
		final0: firstOf((e) => e.type === "final"),
		ret0: firstOf((e) => e.type === "ret"),
		recurse0: firstOf((e) => e.type === "recurse"),
	};
	const hold = new Map([
		[idx.rootCheck, 0.3],
		[idx.pivot0, 1.6],
		[idx.init0, 1.9],
		[idx.final0, 0.5],
		[idx.ret0, 2.8],
	]);
	// 첫 partition 의 비교 몇 개는 결과 라벨을 읽을 시간을 조금 더 준다.
	for (let k = 0; k < events.length; k++) {
		const e = events[k];
		if (e.partIndex === 0 && e.type === "cmp" && e.iter < SLOW_ITERS)
			hold.set(k, e.iter === 0 ? 0.9 : 0.4);
	}

	const beats = [];
	let t = INTRO;
	for (let k = 0; k < events.length; k++) {
		const e = events[k];
		const raw = BASE[e.type] * tempoOf(e);
		const dur = Math.max(raw, MIN[e.type] ?? MIN_ANY);
		const extra = hold.get(k) ?? 0;
		beats.push({ start: t, dur, move: dur, ev: e, index: k });
		// move 는 이동·전환에 쓰는 시간, 나머지(extra)는 정지해서 읽는 시간
		beats[k].dur = dur + extra;
		t += dur + extra;
	}
	const sortedAt = t; // 마지막 return 이 끝난 시각
	const summaryAt = round1(sortedAt + 1.4);
	const duration = round1(summaryAt + OUTRO);

	// 단계 경계는 장면(beat)이 실제로 시작하는 시각 그대로 둔다. 반올림하면 단계 줄과 자막 · 코드 강조가 어긋난다.
	const at = (k) => beats[k].start;
	// poster: 멈춘 채 단계로 건너뛸 때 보여 줄 대표 화면 시각 (kit 기본값은 단계 시작 + 등장 모션).
	// 단계 경계가 아니라 보여 줄 시각이라 0.1초 단위로 둔다. 주지 않은 단계는 kit 기본값을 쓴다.
	const finalLand = at(idx.final0) + beats[idx.final0].move;
	// pivot 강조가 끝까지 켜진 시각 (pivot beat 의 전환 끝). 자막 등장 · 핵심어 색 전환은 이보다 먼저 끝난다
	const pivotShown = at(idx.pivot0) + beats[idx.pivot0].move;
	const POSTER_SETTLE = 0.5; // 전환이 끝나고 화면이 가라앉을 여유 (등장 모션 0.45 보다 조금 길게)
	// 두 번째 partition(왼쪽 구간)의 첫 비교 장면. 그 장면이 끝나기 직전이면 비교 라벨 등장과 flash 가 끝나 있다
	const cmp1 = events.findIndex((e) => e.type === "cmp" && e.partIndex === 1);
	const cmp1Settled = at(cmp1) + beats[cmp1].move - 0.05;
	const steps = [
		{
			id: "pivot",
			label: "01",
			title: "pivot 고르기",
			start: 0,
			end: at(idx.init0),
			// pivot(마지막 원소)이 강조되고 "Lomuto 방식은 … pivot 으로 쓴다" 자막이 떠 있는 화면
			poster: round1(pivotShown + POSTER_SETTLE),
		},
		{
			id: "partition",
			label: "02",
			title: "partition: 둘로 나누기",
			start: at(idx.init0),
			end: at(idx.final0),
		},
		{
			id: "place",
			label: "03",
			title: "pivot 제자리",
			start: at(idx.final0),
			end: at(idx.recurse0),
			// 마지막 swap 으로 pivot 이 제자리에 착지한 직후, 확정 전
			poster: round1(finalLand + 0.3),
		},
		{
			id: "recursion",
			label: "04",
			title: "recursion: 양쪽에 반복",
			start: at(idx.recurse0),
			end: summaryAt,
			// 왼쪽 구간에서 같은 partition 이 다시 도는 화면 (pivot, i, j, 비교 라벨이 다 보인다).
			// 반올림(최대 0.05 올림)해도 그 장면 안에 든다
			poster: round1(cmp1Settled),
		},
		{
			id: "summary",
			label: "05",
			title: "정리",
			start: summaryAt,
			end: duration,
			// 정리 로그 4줄이 다 찬 화면 (stage.js 의 마지막 로그 줄 summaryAt + 5.8 + 등장 0.45 뒤)
			poster: round1(summaryAt + 6.3),
		},
	];

	return {
		beats,
		steps,
		duration,
		marks: { ...idx, sortedAt, summaryAt },
	};
}

function round1(x) {
	return Math.round(x * 10) / 10;
}

// ───────────────────────── 효과음 큐 ─────────────────────────

// 명세 15절의 밀도 규칙. player 가 steps[].start 에서 내는 단계 소리(t=0 제외)도 함께 센다.
const CUE_GAP = 0.25; // 소리 사이 최소 간격. 단계 시작 앞뒤도 이만큼 비운다
const CUE_WINDOW = 1; // 이 길이 안에 소리가 2개를 넘지 않는다
// 규칙 때문에 빼야 할 때 남기는 순서: 확정 → 이동 → 등장 → 비교
const CUE_RANK = { ok: 0, err: 0, move: 1, pop: 2, tick: 3 };

/*
 * 효과음 큐 [{ t, id, gain }] (t 오름차순). t 는 화면 연출이 쓰는 beat 시각 그대로다.
 * stage.js 의 비교 flash, swap 이동, pivot 강조, 확정 flash 가 모두 beat.start 에서 시작한다.
 * - 첫 partition: pivot 등장 pop, 비교 tick, swap move. 천천히 도는 앞 3번은 크게, 빠른 구간은 작게.
 * - 두 번째 partition: pivot pop 과 swap move 만 작게 (재귀가 같은 일을 되풀이한다는 걸 들려준다).
 * - 그 뒤 재귀는 사건이 빽빽해서 칸이 제자리에 확정되는 ok 만 남긴다.
 * introAt: 배열 상자가 나타나기 시작하는 시각 (stage.js 가 정한다).
 */
export function buildCues({ beats, steps, duration }, { introAt }) {
	const cand = [{ t: introAt, id: "pop", gain: 0.6 }];
	const add = (t, id, gain) => cand.push({ t, id, gain });
	let fixedBefore = 0;
	for (const b of beats) {
		const e = b.ev;
		const p = e.partIndex;
		const slow = p === 0 && e.iter < SLOW_ITERS;
		if (e.type === "pivot" && p <= 1) add(b.start, "pop", p === 0 ? 1 : 0.7);
		if (e.type === "cmp" && p === 0) add(b.start, "tick", slow ? 1 : 0.4);
		if (e.type === "swap" && p <= 1)
			add(b.start, "move", p === 1 ? 0.5 : slow ? 1 : 0.6);
		// 첫 partition 의 마지막 swap 은 단계 03 이 시작하는 순간이라 단계 소리가 대신한다 (간격 규칙에서 빠진다)
		if (e.type === "final" && p <= 1) add(b.start, "move", 0.6);
		const fixed = e.state.fixed.filter(Boolean).length;
		if (fixed > fixedBefore) {
			// 첫 pivot 확정과 마지막 칸(정렬 끝)은 크게, 재귀 안의 pivot 확정은 조금 작게,
			// 길이 1 구간이 저절로 확정되는 순간은 더 작게
			const last = fixed === e.state.fixed.length;
			let gain = 0.5;
			if (last || (e.type === "ret" && p === 0)) gain = 1;
			else if (e.type === "ret") gain = 0.8;
			add(b.start, "ok", gain);
		}
		fixedBefore = fixed;
	}

	const bells = steps.map((s) => s.start).filter((t) => t > 0);
	const kept = [];
	const fits = (t) => {
		if (t < 0 || t > duration) return false;
		const all = [...bells, ...kept.map((c) => c.t), t].sort((x, y) => x - y);
		for (let k = 0; k + 1 < all.length; k++)
			if (all[k + 1] - all[k] < CUE_GAP) return false;
		for (let k = 0; k + 2 < all.length; k++)
			if (all[k + 2] - all[k] <= CUE_WINDOW) return false;
		return true;
	};
	const byRank = cand
		.slice()
		.sort(
			(a, b) => CUE_RANK[a.id] - CUE_RANK[b.id] || b.gain - a.gain || a.t - b.t,
		);
	for (const c of byRank) if (fits(c.t)) kept.push(c);
	return kept.sort((a, b) => a.t - b.t);
}

// 이미 정렬된 배열에서 같은 코드가 몇 번 비교하고 얼마나 깊어지는지 (정리 단계에 쓰는 실측값)
export function measure(input) {
	const tr = buildTrace(input);
	const last = tr.events[tr.events.length - 1].state;
	let maxDepth = 0;
	let maxPartDepth = 0;
	const rootRet = tr.events.find((e) => e.type === "ret");
	for (const e of tr.events) {
		maxDepth = Math.max(maxDepth, e.state.depth);
		if (e.type === "partcall")
			maxPartDepth = Math.max(maxPartDepth, e.state.depth);
	}
	return {
		compares: last.compares,
		swaps: last.swaps,
		maxDepth,
		maxPartDepth,
		rootP: rootRet ? rootRet.p : null,
		sorted: tr.sorted,
	};
}
