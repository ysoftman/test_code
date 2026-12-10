/*
 * Go GC 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 어느 object 가 언제 어떤 색이 되고 work queue 에 무엇이 있는지는 model.js 가 createStage 전에
 * 끝까지 계산해 둔다 (data.js 의 SEQ). seek(t) 는 그 기록을 조회해 그리기만 한다.
 * object 상자 · 화살표 · work queue · 상태 줄 · 로그 · 자막의 값은 모두 같은 SEQ 에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 */
import {
	alphaColor,
	applyAppear,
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
	BARRIER_LINE,
	barrierParts,
	CAPTIONS,
	CAST,
	CODE_BARRIER,
	CODE_MAIN,
	CODE_TERM,
	COLOR_CHANGES,
	CUT,
	DURATION,
	E,
	EDGES,
	FLIGHTS,
	FLY,
	LOG_ENTRIES,
	MAIN_LINE,
	MEASURED,
	PACER,
	PHASES,
	PT,
	phaseAt,
	RECAP,
	S,
	SAW,
	SCANS,
	SEQ,
	STEPS,
	stateAt,
	statusAt,
	TERM_AT,
	TERM_LINE,
	TERM_ROWS,
	TERM_SCROLL,
	TRACES,
	VERSIONS,
} from "./data.js";
import { OBJECT_IDS, ROOTS, traceLevels } from "./model.js";

// 연출 시각표 (초). 모델에 없는, 화면에만 있는 시각이다
const TL = {
	// side 는 main.go 의 첫 줄이 쳐지기 시작할 때 함께 나타난다
	code: 0.4,
	heapIn: 0.5,
	objects: 0.7,
	objectGap: 0.08,
	// 01: pointer 화살표가 차례로 그려진다
	arrows: 1.6,
	arrowGap: 0.22,
	arrowDraw: 0.45,
	rootsIn: CUT.root + 0.2,
	rootGap: 0.2,
	rootArrows: CUT.root + 0.6,
	// 01: root 에서 pointer 를 따라가 본다 (한 단계씩)
	trace: CUT.root + 1.6,
	traceGap: 0.65,
	unreach: CUT.root + 4.1,
	strip: S.mark + 0.2,
	legend: E.start.t + 0.4,
	queue: E.start.t + 1.5,
	// 03: GC 쪽 묶음(work queue · scan)이 오른쪽으로 비켜 선 뒤에 write barrier 칩과 program 칩이 들어온다
	barrierChip: S.race + 0.6,
	program: S.race + 0.9,
	barrierOn: S.barrier + 0.3,
	// 05: 둘째 STW 가 시작한다 (data.js 의 PHASE_AT 과 같은 시각). 조금 뒤 gctrace 의 시간이 phase 아래에 적힌다
	stw: S.sweep + 0.4,
	times: S.sweep + 1.2,
	pacerIn: S.pacer + 0.3,
	recapIn: S.recap + 0.3,
};
// 04: program 의 쓰기가 write barrier 를 거쳐 색칠(barrier 사건)이 되기까지.
// 사건의 LEAD 초 앞에서 program 칩이 쓰기를 내놓고, 점이 barrier 로 갔다가(HOP) work queue 로 간다(HOP)
const LEAD = 0.6;
const HOP = 0.3;
// pointer 를 따라간 뒤 화살표의 cyan 이 남는 시간, 이미 본 object 에 닿았을 때 고리가 퍼지는 시간
const FLIGHT_TAIL = 0.35;
const RING = 0.4;
// 06 의 덧붙이는 말이 나오는 시각 (pacer 장면이 떠오른 뒤)
const PACER_NOTE_AT = TL.pacerIn + 0.3;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// object 는 GC 의 색(상태)이 주인공이라 종류 색이 없다 (회색). phase 칩 · work queue 칸 · write barrier 칩 · 06 의
// 이름표도 상태 색으로 자주 바뀌어 회색이다
const KIND = {
	root: "violet", // root: goroutine stack 과 global 변수
	heap: "cyan", // heap 틀 (의미색 cyan: 저장소)
	input: "blue", // program 의 pointer 쓰기 (의미색 blue: 입력)
	object: "dim",
	cell: "dim",
	phase: "dim",
	chip: "dim",
	label: "dim",
};
/*
 * 세 가지 색을 화면의 무슨 색으로 그리나.
 * 이 편의 바탕은 검정(#000)이다. 글자 그대로 흰 · 회 · 검정으로 칠하면 검정 object 는 보이지 않고, 채운 상자는
 * kit 의 박스 규칙(평소에는 배경 없음, 강조 배경은 강조색 × 0.16)과 "회색은 빛나지 않는다" 를 어긴다.
 * 그래서 색 이름은 글자로 적고(흰색 · 회색 · 검정), 상자는 그 색이 뜻하는 상태를 kit 의 의미색으로 그린다:
 *   흰색 = 아직 못 봄         → 평소 상자 (회색 테두리, 배경 없음)
 *   회색 = 봤고 scan 을 기다림 → yellow (대기)
 *   검정 = 안의 pointer 까지 봄 → green (확정: 살아 있다)
 *   지금 scan 하는 object      → 주황 + lg glow (지금 봐야 할 것 하나)
 *   놓친 object · 쓰레기        → red
 * 같은 뜻은 자막 · 로그 점 · 상태 줄에도 같은 색으로 쓴다
 */
const HUE = { grey: "yellow", black: "green" };
const COLOR_NAME = { white: "흰색", grey: "회색", black: "검정" };
// 색 상태가 이어지는 동안의 배경색 세기 (0..1). 바뀐 순간에만 1 로 반짝인다
const STATE_FILL = 0.6;

// object 를 놓는 칸 [열, 행]. 모델은 모양을 모른다. 화살표가 오른쪽이나 위아래로만 가게 놓았다
const PLACE = {
	A: [0, 0],
	B: [0, 2],
	C: [1, 0],
	D: [1, 1],
	E: [1, 2],
	F: [2, 1],
	G: [3, 0],
	H: [3, 2],
};
for (const id of OBJECT_IDS) {
	if (!PLACE[id]) throw new Error(`go-gc: object ${id} 를 놓을 자리가 없다`);
}

const [G0, G1] = CAST.garbage;
const [TRACE0] = TRACES;
const TEXT = {
	rootTitle: "root",
	heapTitle: "heap",
	freed: "해제됨",
	// 03 의 끝: 살아 있는데 흰색으로 남은 object 옆에 붙는 말
	lost: "놓침",
	tagAssume: "가정: write barrier 가 없다면",
	tagRewind: `scan ${E.blackFirst.obj} 직후로 되돌렸다`,
	// phase 칩 아래: program 이 멈추는지
	subStw: "STW: program 멈춤",
	subRun: "program 과 함께 돈다",
	// 아래 줄: program → write barrier → work queue → scan
	program: "program",
	barrier: "write barrier",
	queue: "work queue",
	scan: "scan 중",
	running: "실행 중",
	stopped: "멈춤 (STW)",
	barrierOn: "켜짐",
	barrierOff: "꺼짐",
	barrierNone: "없음 (가정)",
	// 01 의 범례: [표본 글자, 뜻]
	intro: {
		reach: ["닿음", "root 에서 pointer 를 따라가면 닿는다"],
		unreach: ["안 닿음", "어느 root 에서도 닿지 않는다"],
	},
	// 02~05 의 범례
	legend: {
		white: "아직 못 봤다",
		grey: "봤다 · scan 을 기다린다",
		black: "안의 pointer 까지 다 봤다",
	},
	// 덧붙이는 말 (두 줄). 단계마다 다르다 (NOTES)
	noteRoots:
		"root 는 둘만 그렸다. 실제로는 모든 goroutine 의 stack 과 global 변수가 root 다.",
	noteIsland: `${G0} 와 ${G1} 는 서로를 가리키지만 root 에서 닿지 않는다. 살릴 이유가 없는 쓰레기다.`,
	noteOrder:
		"object 를 하나씩, queue 에 들어온 순서대로 scan 하는 것은 그림을 위한 단순화다.",
	noteWorkers:
		"실제로는 여러 mark worker 가 나눠 scan 한다. 새로 할당한 object 는 바로 검정이 된다.",
	noteAssume:
		"가정이다. 실제 Go 는 mark 동안 write barrier 를 늘 켜 둔다 (다음 단계).",
	noteInvariant:
		"검정이 흰색을 가리키는데 그 흰색에 닿는 회색이 하나도 없으면 GC 는 그 object 를 놓친다.",
	// P 는 Go runtime 의 processor 다. 괄호 뒤 조사를 띄우면 이 줄이 main 폭을 넘는다
	noteBuffer:
		"실제 barrier 는 두 pointer 를 P(processor)마다 있는 buffer 에 적어 두고, GC 가 모아서 칠한다.",
	noteAlways:
		"설계는 stack 을 scan 한 뒤에는 새 값을 안 칠해도 된다고 하지만, 지금 구현은 늘 둘 다 칠한다.",
	noteDijkstra:
		"삽입 barrier 만 쓰던 Go 1.7 은 mark 끝에 program 을 멈추고 stack 을 다시 scan 했다.",
	noteHybrid:
		"hybrid barrier 는 stack 을 다시 scan 할 필요를 없앴다. 그래서 STW 가 더 짧아졌다 (Go 1.8).",
	noteTrace: `위의 세 시간은 이 app(main.go 와 다른 program)을 한 번 돌린 gctrace 의 값이다 (${MEASURED.go}).`,
	noteSweep:
		"sweep 은 할당할 때와 background 에서 조금씩 한다. 다음 cycle 은 다시 모두 흰색이다.",
	notePacerRoot:
		"GC root 는 goroutine stack 과 global 변수의 pointer 다. Go 1.18 부터 목표 계산에 넣는다.",
	notePacerSrc: `숫자는 app 의 gctrace 에서 읽었다 (${TRACE0.heapStart}->${TRACE0.heapEnd}->${TRACE0.live} MB, ${TRACE0.goal} MB goal). 톱니는 도식이다.`,
	// 식의 숫자는 gctrace 의 정수다. 그 정수로 GOGC=200 을 계산하면 28 이 나와 화면의 29 와 어긋나므로 버리기 전 값을 밝힌다
	notePacerExact: `식의 숫자는 gctrace 처럼 MiB 아래를 버린 값이다. 버리기 전은 ${PACER.exactMiB.live} · ${PACER.exactMiB.stack} · ${PACER.exactMiB.globals} MiB 쯤이다.`,
	// runtime/mgcpacer.go 의 memoryLimitHeapGoal: limit 에서 heap 이 아닌 memory 를 빼고, 여유분(headroom)을 더 뺀다
	noteLimit: `limit 에서 heap 밖의 runtime memory 와 여유분을 뺀 값이 heap 목표다. 여기서는 ${PACER.limitGoal} MiB 다.`,
	noteCycles: `이 실행에서 GC 는 ${MEASURED.cycles[0]}회에서 ${MEASURED.cycles[1]}회로 늘었다. 수십 MiB 아래의 limit 은 잘 안 지켜질 수 있다.`,
	// 06
	goal: "목표",
	live: `live heap ${PACER.live} MiB`,
	limit: `GOMEMLIMIT=${PACER.limit}MiB`,
	gogcOnly: `GOGC=${PACER.gogc} 만이면 ${PACER.goal} MiB`,
	gc: "GC",
	axisX: "시간 → program 이 계속 할당한다",
	unit: "MiB",
	versions: "Go 버전",
	arrow: "→",
};
// 덧붙이는 말: [시작 시각, 두 줄]
const NOTES = [
	[TL.rootsIn + 0.2, [TEXT.noteRoots, ""]],
	[TL.unreach, [TEXT.noteRoots, TEXT.noteIsland]],
	[S.mark, [TEXT.noteOrder, TEXT.noteWorkers]],
	[S.race, [TEXT.noteAssume, TEXT.noteInvariant]],
	[S.barrier, [TEXT.noteBuffer, TEXT.noteAlways]],
	[CUT.hybrid, [TEXT.noteDijkstra, TEXT.noteHybrid]],
	[S.sweep, [TEXT.noteTrace, TEXT.noteSweep]],
	[PACER_NOTE_AT, [TEXT.notePacerRoot, TEXT.notePacerSrc]],
	// 식에 숫자가 들어올 때부터 GOGC 가 다를 때의 목표가 보이는 동안
	[PT.result, [TEXT.notePacerRoot, TEXT.notePacerExact]],
	[SAW.limitAt, [TEXT.noteLimit, TEXT.noteCycles]],
];

// 06 의 식: 위 줄은 이름, 아래 줄은 이 예시의 값. 칸마다 위아래가 맞는다.
// tone 은 값의 색이다 (live heap green · root violet · 결과 주황)
const FORMULA = [
	{ top: "목표 heap", bottom: `${PACER.goal} MiB`, tone: "accent" },
	{ top: "=", bottom: "=" },
	{ top: "live heap", bottom: String(PACER.live), tone: "green" },
	{ top: "+", bottom: "+" },
	{ top: "(", bottom: "(" },
	{ top: "live heap", bottom: String(PACER.live), tone: "green" },
	{ top: "+", bottom: "+" },
	{
		top: "GC root",
		bottom: `${PACER.stack} + ${PACER.globals}`,
		tone: "violet",
	},
	{ top: ")", bottom: ")" },
	{ top: "×", bottom: "×" },
	{ top: "GOGC", bottom: String(PACER.gogc), tone: "fg" },
	{ top: "/ 100", bottom: "/ 100" },
];

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;

export function createStage(mountEl) {
	mountEl.classList.add("gogc");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;

	const frame = createFrame(mountEl, {
		command: "explain go-gc",
		title: "Go GC",
		side: true,
		sideAt: TL.code,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const main = frame.main;
	const END_GRAPH = S.pacer + MO.exit;
	const END_PACER = S.recap + MO.exit;
	// 06 에서 목표의 숫자(이름표 · 상태 줄)는 내려가는 선이 절반쯤 왔을 때 바뀐다 (data.js 의 PT.goalFlip)
	if (Math.abs(PT.goalFlip - (PT.goalDrop + MO.move / 2)) > 1e-6) {
		throw new Error(
			"go-gc: 목표 숫자가 바뀌는 시각이 선이 내려가는 중간이 아니다",
		);
	}

	// ───────── 배치 (main 안 px) ─────────
	// 위에서부터: phase 띠 → [root 열 | heap 틀] → 아래 줄(program → write barrier → work queue → scan) → 범례 →
	// 덧붙이는 말 두 줄
	const PHASE_H = 34;
	const SUB_Y = PHASE_H + 3;
	const PHASE_GAP = 36; // phase 칩 사이 화살표 칸
	// 폭은 칩 아래에 적는 말(가장 긴 것은 "program 과 함께 돈다")이 들어가게 잡고, 남는 폭은 이 편의 대부분인 mark 가 쓴다
	const PHASE_W = { sweepTerm: 250, markTerm: 236, sweep: 250 };
	PHASE_W.mark =
		W -
		PHASE_W.sweepTerm -
		PHASE_W.markTerm -
		PHASE_W.sweep -
		PHASE_GAP * (PHASES.length - 1);
	const ROOT_W = 110;
	const ROOT_H = 64;
	const HEAP_X = 150;
	const HEAP_Y = 82;
	const HEAP_PAD = 24;
	const OBJ_W = 108;
	const OBJ_H = 52;
	const COLS = 4;
	const ROW_CY = [HEAP_Y + 50, HEAP_Y + 156, HEAP_Y + 262];
	const HEAP_B = ROW_CY[2] + OBJ_H / 2 + 20;
	const colX = (c) =>
		Math.round(
			HEAP_X +
				HEAP_PAD +
				(c * (W - HEAP_PAD - OBJ_W - HEAP_X - HEAP_PAD)) / (COLS - 1),
		);
	const rect = (id) => {
		const [c, r] = PLACE[id];
		const x = colX(c);
		const y = ROW_CY[r] - OBJ_H / 2;
		return { x, y, w: OBJ_W, h: OBJ_H, cx: x + OBJ_W / 2, cy: ROW_CY[r] };
	};
	// 색 이름 칸: 한글 두 글자(small) + 이름과의 간격
	const STATUS_W = theme.size.small * 2 + 10;
	// 아래 줄: 이름표 한 줄 + 상자 한 줄
	const ROW_Y = HEAP_B + 12;
	const LABEL_H = 26;
	const CELL_H = 40;
	const CELL_W = 56;
	const CELL_GAP = 8;
	const LINK_W = 40; // 상자 사이 화살표 칸
	const QUEUE_SLOTS = 3;
	const BLOCK = {};
	{
		let x = 0;
		for (const [key, w] of [
			["program", 290],
			// write barrier 칩은 옛 값 · 새 값에 한 일을 한 줄로 적는다 (가장 긴 말에 맞춘 폭)
			["barrier", 460],
			["queue", QUEUE_SLOTS * CELL_W + (QUEUE_SLOTS - 1) * CELL_GAP],
			["scan", CELL_W],
		]) {
			BLOCK[key] = { x, w };
			x += w + LINK_W;
		}
	}
	const LINK_Y = ROW_Y + LABEL_H + CELL_H / 2;
	// 02 에는 GC 쪽 묶음(work queue · scan)만 있어 왼쪽 끝에 서 있다. 03 에서 program 과 write barrier 가
	// 왼쪽에 들어올 때 오른쪽 제자리로 비켜 선다. 돌려주는 값은 제자리에서 벗어난 거리(px)다
	const rowShift = (t) =>
		-BLOCK.queue.x * (1 - tween(t, S.race, MO.move, ease.inOutCubic));
	const LEGEND_Y = ROW_Y + LABEL_H + CELL_H + 14;
	const LEGEND_H = 30;
	const FOOT_LINE = 30;
	const FOOT_Y = LEGEND_Y + LEGEND_H + 10;
	mountEl.style.setProperty("--gogc-foot-line", px(FOOT_LINE));
	mountEl.style.setProperty("--gogc-status-w", px(STATUS_W));

	// 화살표: 오른쪽 열로 가는 pointer 는 상자의 오른쪽 변에서 나간다 (left 는 위쪽, right 는 아래쪽 자리).
	// 같은 열의 pointer 는 위아래 변에서 나가고, 마주 보는 둘은 좌우로 비켜 선다.
	// field 이름은 화살표의 출발 쪽에 얹는다 (LABEL_AT)
	const PORT = 11;
	const SIDE_SHIFT = 20;
	const LABEL_AT = 0.36;
	const ARROW_W = 2;
	const HEAD_LEN = 11;
	const HEAD_HALF = 5;
	// 평소 화살표의 색. 읽어야 하는 선이라 보조 글자색(dim)을 쓴다
	const ARROW_BASE = C.dim;
	const line = (p0, p1) => {
		const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
		return {
			p0,
			p1,
			len,
			ux: (p1[0] - p0[0]) / len,
			uy: (p1[1] - p0[1]) / len,
			label: [lerp(p0[0], p1[0], LABEL_AT), lerp(p0[1], p1[1], LABEL_AT)],
		};
	};
	function edgeGeo(obj, field, to) {
		const a = rect(obj);
		const b = rect(to);
		const [ca, ra] = PLACE[obj];
		const [cb, rb] = PLACE[to];
		if (ca === cb) {
			const down = rb > ra;
			const x = a.cx + (down ? -SIDE_SHIFT : SIDE_SHIFT);
			return line([x, down ? a.y + a.h : a.y], [x, down ? b.y : b.y + b.h]);
		}
		if (cb < ca) {
			throw new Error(`go-gc: ${obj} → ${to} 는 왼쪽으로 가는 화살표다`);
		}
		const y0 = a.cy + (field === "left" ? -PORT : PORT);
		const y1 = rb === ra ? y0 : b.cy + (rb > ra ? -PORT : PORT);
		return line([a.x + a.w, y0], [b.x, y1]);
	}

	// ───────── 미리 계산 ─────────

	// 01: root 에서 pointer 를 따라가 보는 순서 (GC 의 색과 상관없는 "닿는 object")
	const TRACE = [];
	const reachAt = {};
	const tracedAt = {};
	traceLevels().forEach((level, depth) => {
		const depart = TL.trace + depth * TL.traceGap;
		for (const s of level) {
			const key = s.root ? `root:${s.root}` : `${s.obj}.${s.field}>${s.to}`;
			TRACE.push({ key, depart, arrive: depart + FLY });
			tracedAt[key] = depart;
			if (s.fresh) reachAt[s.to] = depart + FLY;
		}
	});
	const traceEnd = Math.max(...TRACE.map((x) => x.arrive));

	// mark 도중 pointer 를 따라가는 점 (root → object, object → object)
	const flightKey = (f) =>
		f.key.startsWith("root:") ? f.key : `${f.key}>${f.to}`;
	const flightsOf = {};
	for (const f of FLIGHTS) {
		const key = flightKey(f);
		if (!flightsOf[key]) flightsOf[key] = [];
		flightsOf[key].push(f);
	}

	// work queue 의 칸 i 에 새 object 가 들어온 시각들 (꺼내서 앞으로 당겨지는 것은 세지 않는다)
	const queuePush = Array.from({ length: QUEUE_SLOTS }, () => []);
	{
		let prev = 0;
		for (const e of SEQ) {
			const len = e.after.queue.length;
			if (len > QUEUE_SLOTS) {
				throw new Error(`go-gc: work queue 가 ${len}칸까지 찬다`);
			}
			for (let i = prev; i < len; i++) queuePush[i].push(e.t);
			prev = len;
		}
	}
	const scanStarts = SCANS.map((s) => s.from);

	// program 칩에 적는 말: [시각, 글자, 종류]. code 는 방금 한 쓰기다
	const PROG = [
		[TL.program, TEXT.running, "idle"],
		...E.raceStores.map((e) => [e.t, e.code, "code"]),
		[CUT.noRescan, TEXT.running, "idle"],
		...E.barriers.map((e) => [e.t - LEAD, e.code, "code"]),
		[CUT.done, TEXT.running, "idle"],
		[TL.stw, TEXT.stopped, "stop"],
		[CUT.sweep, TEXT.running, "idle"],
	].sort((a, b) => a[0] - b[0]);
	// write barrier 칩에 적는 말 (html). fire 는 쓰기 하나에 한 일이다: 옛 값 · 새 값을 차례로 적고, 방금 칠한 것은
	// yellow, 이미 회색인 것은 흰 글자, nil 이라 건너뛴 것은 dim 이다 (모델의 barrier 사건에서 읽는다)
	const markText = (e) =>
		barrierParts(e)
			.map((p) => `<span class="gogc-chip-part is-${p.kind}">${p.text}</span>`)
			.join('<span class="gogc-chip-sep"> · </span>');
	const BARR = [
		[TL.barrierChip, TEXT.barrierNone, "none"],
		[S.barrier, TEXT.barrierOn, "on"],
		...E.barriers.map((e) => [e.t - HOP, markText(e), "fire"]),
		[CUT.done, TEXT.barrierOn, "on"],
		[CUT.sweep, TEXT.barrierOff, "off"],
	].sort((a, b) => a[0] - b[0]);
	const sayAt = (list, t) => {
		let hit = null;
		for (const [at, text, tone] of list) if (t >= at) hit = { at, text, tone };
		return hit;
	};
	// 아래 줄을 지나는 점: program → write barrier, write barrier → work queue (칠한 것이 있을 때만)
	const HOPS = E.barriers.flatMap((e) => [
		{ link: "program", from: e.t - LEAD, to: e.t - HOP, hue: "blue" },
		...(e.marks.some((m) => m.shaded)
			? [{ link: "barrier", from: e.t - HOP, to: e.t, hue: "yellow" }]
			: []),
	]);

	// heap 틀의 오른쪽 위에 얹는 말: [시작, 끝, 글자, 종류]
	const TAGS = [
		[TL.barrierChip, S.barrier, TEXT.tagAssume, "bad"],
		[S.barrier + 0.2, CUT.shade, TEXT.tagRewind, "note"],
	];

	// "지금 봐야 할 것" (lg glow 하나): [시작, 끝, 부분, 이름]
	const dangerEdge = EDGES.find((e) => e.spans.some((s) => s.danger));
	const FOCUS = [
		// 02: root 를 하나씩 본다 → 꺼낸 object 를 scan → 검정이 된 object
		...E.roots.map((e, i, list) => [
			e.t - FLY - 0.2,
			i + 1 < list.length ? list[i + 1].t - FLY - 0.2 : e.t + 0.5,
			"root",
			e.root,
		]),
		...SCANS.map((s) => [s.from, s.to, "obj", s.obj]),
		[CUT.black, S.race, "obj", E.blackFirst.obj],
		// 03: program → 검정에서 흰색으로 가는 pointer → 놓친 object
		[TL.program, E.raceStores[0].t, "chip", "program"],
		[E.raceStores[0].t, CUT.noRescan, "edge", dangerEdge.key],
		[E.raceDone.t, S.barrier, "obj", CAST.moved],
		// 04: write barrier
		[TL.barrierOn, CUT.done, "chip", "barrier"],
		// 05: 둘째 STW → sweep
		[TL.stw, CUT.sweep, "phase", "markTerm"],
		[CUT.sweep, S.pacer, "phase", "sweep"],
		// 06: 목표 → limit
		[PT.goalIn, SAW.limitAt, "pacer", "goal"],
		[SAW.limitAt, S.recap, "pacer", "limit"],
	];
	function focusAt(t) {
		for (const [a, b, part, id] of FOCUS) {
			if (t >= a && t < b) return { part, id, a };
		}
		return null;
	}

	// 덧붙이는 말의 줄마다: 글자가 바뀌는 시각만 남긴다 (같은 글자가 이어지면 다시 나타나지 않는다)
	const NOTE_TRACKS = [0, 1].map((i) => {
		const track = [];
		for (const [at, lines] of NOTES) {
			const text = lines[i];
			if (!track.length || track[track.length - 1].text !== text) {
				track.push({ at, text });
			}
		}
		return track;
	});

	// ───────── DOM: main ─────────

	const box = (parent, className, x, y, w, h) => {
		const e = node(parent, "div", className);
		e.style.left = px(x);
		e.style.top = px(y);
		if (w != null) e.style.width = px(w);
		if (h != null) e.style.height = px(h);
		return e;
	};

	// 01~05: object graph. 06 에서 통째로 사라진다
	const graph = node(main, "div", "gogc-graph");
	const back = setupCanvas(graph, {
		width: W,
		height: H,
		className: "gogc-canvas",
	});

	// phase 띠: runtime 의 GC 네 단계. 칩 아래에는 program 이 멈추는지를 적는다
	const phases = [];
	{
		let x = 0;
		PHASES.forEach((p, i) => {
			if (i > 0) {
				const arrow = box(
					graph,
					"gogc-phase-arrow",
					x - PHASE_GAP,
					0,
					PHASE_GAP,
					PHASE_H,
				);
				arrow.textContent = TEXT.arrow;
				phases[i - 1].arrow = arrow;
			}
			const w = PHASE_W[p.id];
			const el = box(graph, "xk-box gogc-phase", x, 0, w, PHASE_H);
			el.textContent = p.name;
			const sub = box(graph, "gogc-phase-sub", x, SUB_Y, w);
			phases.push({ ...p, el, sub, at: TL.strip + i * MO.stagger * 2 });
			x += w + PHASE_GAP;
		});
	}
	// phase 가 "지금" 이 된 시각 (칩이 반짝인다)
	const phaseSince = {
		sweepTerm: [S.mark + 0.4],
		mark: [E.start.t],
		markTerm: [TL.stw],
		sweep: [CUT.sweep],
	};
	const CLOCK = {
		sweepTerm: TRACE0.clock[0],
		mark: TRACE0.clock[1],
		markTerm: TRACE0.clock[2],
	};

	// root 열
	const rootTitle = box(graph, "gogc-col-title", 0, HEAP_Y - 14, ROOT_W);
	rootTitle.textContent = TEXT.rootTitle;
	const roots = ROOTS.map((r, i) => {
		const b = rect(r.to);
		const el = box(
			graph,
			`xk-box xk-box-${KIND.root} gogc-root`,
			0,
			b.cy - ROOT_H / 2,
			ROOT_W,
			ROOT_H,
		);
		node(el, "div", "gogc-root-place", r.id);
		node(el, "div", "gogc-root-name", r.name);
		return {
			id: r.id,
			el,
			at: TL.rootsIn + i * TL.rootGap,
			key: `root:${r.id}`,
			geo: line([ROOT_W, b.cy], [b.x, b.cy]),
			drawAt: TL.rootArrows + i * TL.rootGap,
		};
	});

	// heap 틀. 저장소라 cyan 종류 색이고 늘 평소 모양이다
	const heapEl = box(
		graph,
		`xk-box xk-box-${KIND.heap} gogc-heap`,
		HEAP_X,
		HEAP_Y,
		W - HEAP_X,
		HEAP_B - HEAP_Y,
	);
	node(heapEl, "div", "xk-pane-title", TEXT.heapTitle);
	const tagEl = node(heapEl, "div", "gogc-tag");

	// 해제된 자리 표시 (장식): sweep 이 거둔 object 의 자리
	const sweptAt = Object.fromEntries(E.sweeps.map((e) => [e.obj, e.t]));
	const slots = E.sweeps.map((e) => {
		const b = rect(e.obj);
		const el = box(graph, "gogc-slot", b.x, b.y, b.w, b.h);
		el.textContent = TEXT.freed;
		return { el, at: e.t + 0.15 };
	});
	// object 상자: 이름 + 색 이름
	const objects = OBJECT_IDS.map((id, i) => {
		const b = rect(id);
		const el = box(graph, "xk-box gogc-obj", b.x, b.y, b.w, b.h);
		node(el, "span", "gogc-obj-name", id);
		const statusWrap = node(el, "span", "gogc-obj-status");
		const status = node(statusWrap, "span", "gogc-obj-color");
		return {
			id,
			el,
			statusWrap,
			status,
			at: TL.objects + i * TL.objectGap,
			gone: sweptAt[id] != null ? sweptAt[id] + MO.exit : undefined,
			changes: COLOR_CHANGES[id].map((c) => c.t),
		};
	});

	// 03 의 끝: 놓친 object 의 오른쪽에 붙는 말. 상자 안의 색 이름은 그대로 "흰색" 이다 (자막 · 상태 줄과 같은 말)
	const lostTags = E.raceDone.lost.map((id) => {
		const b = rect(id);
		const el = box(graph, "gogc-lost", b.x + b.w + 10, b.cy - 15);
		el.textContent = TEXT.lost;
		return el;
	});

	// pointer 화살표의 자리와 field 이름표. 선은 canvas 가 그린다
	let initCount = 0;
	const edges = EDGES.map((e) => {
		const geo = edgeGeo(e.obj, e.field, e.to);
		const label = node(graph, "div", "gogc-field", e.field);
		label.style.left = px(geo.label[0]);
		label.style.top = px(geo.label[1]);
		const init = !Number.isFinite(e.spans[0].on);
		return {
			...e,
			geo,
			label,
			drawAt: init ? TL.arrows + initCount++ * TL.arrowGap : null,
		};
	});
	const geoOf = new Map([
		...roots.map((r) => [r.key, r.geo]),
		...edges.map((e) => [e.key, e.geo]),
	]);

	// 아래 줄: program → write barrier → work queue → scan. 묶음마다 이름표 한 줄과 상자 한 줄이다
	const group = (key, title, at) => {
		const el = box(graph, "gogc-block", BLOCK[key].x, ROW_Y, BLOCK[key].w);
		node(el, "div", "gogc-block-title", title);
		const body = node(el, "div", "gogc-block-body");
		body.style.height = px(CELL_H);
		return { el, body, at };
	};
	const prog = group("program", TEXT.program, TL.program);
	prog.chip = node(prog.body, "div", `xk-box xk-box-${KIND.input} gogc-chip`);
	prog.text = node(prog.chip, "span", "gogc-chip-text");
	const barr = group("barrier", TEXT.barrier, TL.barrierChip);
	barr.chip = node(barr.body, "div", "xk-box gogc-chip");
	barr.text = node(barr.chip, "span", "gogc-chip-text");
	const cellsIn = (parent, count) =>
		Array.from({ length: count }, (_, i) => {
			const x = i * (CELL_W + CELL_GAP);
			box(parent, "gogc-cell-slot", x, 0, CELL_W, CELL_H);
			return box(parent, "xk-box gogc-cell", x, 0, CELL_W, CELL_H);
		});
	const queue = group("queue", TEXT.queue, TL.queue);
	queue.cells = cellsIn(queue.body, QUEUE_SLOTS);
	const scan = group("scan", TEXT.scan, TL.queue);
	scan.cell = cellsIn(scan.body, 1)[0];
	// 묶음 사이의 화살표 자리
	const linkGeo = (from, to) =>
		line(
			[BLOCK[from].x + BLOCK[from].w + 6, LINK_Y],
			[BLOCK[to].x - 6, LINK_Y],
		);
	const LINKS = {
		program: { geo: linkGeo("program", "barrier"), at: TL.program },
		barrier: { geo: linkGeo("barrier", "queue"), at: TL.program },
		queue: { geo: linkGeo("queue", "scan"), at: TL.queue },
	};

	// 01 의 범례: root 에서 닿는 object(green 테두리)와 안 닿는 object(red 테두리). 02 가 시작하면 사라진다
	const legendIntro = box(graph, "gogc-legend", 0, LEGEND_Y, W, LEGEND_H);
	const introKeys = [
		["reach", "green", TL.trace],
		["unreach", "red", TL.unreach],
	].map(([key, hue, at]) => {
		const item = node(legendIntro, "span", "gogc-legend-item");
		const sample = node(
			item,
			"span",
			`xk-box gogc-key is-${key}`,
			TEXT.intro[key][0],
		);
		putBox(sample, KIND.object, 1, { hot: hue, fill: 0 });
		node(item, "span", null, TEXT.intro[key][1]);
		return { item, at };
	});
	// 02~05 의 범례: 표본은 object 상자와 같은 값(putBox)으로 그린다. t 에 따라 바뀌지 않아 여기서 한 번만 쓴다
	const legend = box(graph, "gogc-legend", 0, LEGEND_Y, W, LEGEND_H);
	for (const color of ["white", "grey", "black"]) {
		const item = node(legend, "span", "gogc-legend-item");
		const key = node(
			item,
			"span",
			`xk-box gogc-key is-${color}`,
			COLOR_NAME[color],
		);
		putBox(key, KIND.object, HUE[color] ? 1 : 0, {
			hot: HUE[color],
			fill: STATE_FILL,
		});
		node(item, "span", null, TEXT.legend[color]);
	}

	const front = setupCanvas(graph, {
		width: W,
		height: H,
		className: "gogc-canvas",
	});

	// 06: pacer. 위에 식, 아래에 heap 크기의 톱니 그림
	const pacerEl = node(main, "div", "gogc-pacer");
	const formula = box(pacerEl, "gogc-formula", 0, 0);
	const formulaCells = FORMULA.map((f) => ({
		...f,
		top: node(formula, "span", "gogc-f-top", f.top),
	}));
	for (const f of formulaCells) {
		f.bottom = node(
			formula,
			"span",
			`gogc-f-bottom${f.tone ? ` is-${f.tone}` : ""}`,
			f.bottom,
		);
	}
	const CHART_Y = 100;
	const PLOT_T = 12; // canvas 안에서 그림 위 끝
	const PLOT_H = 348;
	const PX0 = 100;
	const PX1 = W - 224;
	const chart = setupCanvas(pacerEl, {
		x: 0,
		y: CHART_Y,
		width: W,
		height: PLOT_T + PLOT_H + 8,
		className: "gogc-canvas",
	});
	// 그림 좌표 (canvas 안 px). DOM 이름표는 CHART_Y 를 더해 놓는다
	const yOf = (mib) => PLOT_T + PLOT_H * (1 - mib / PACER.axisMax);
	const xOf = (time) => lerp(PX0, PX1, progress(time, SAW.t0, SAW.end));
	const X_LIMIT = xOf(SAW.limitAt);
	const TAG_H = 34;
	// 선의 높이(mib)에 세로 가운데를 맞춘 이름표
	const tagAt = (cls, text, x, mib, w) => {
		const el = box(pacerEl, cls, x, CHART_Y + yOf(mib) - TAG_H / 2, w);
		el.textContent = text;
		return el;
	};
	for (const v of [0, 10, 20, 30]) {
		const text = v === PACER.axisMax ? `${v} ${TEXT.unit}` : String(v);
		tagAt("gogc-tick", text, 0, v, PX0 - 10);
	}
	box(pacerEl, "gogc-axis-x", PX0, CHART_Y + yOf(0) + 6).textContent =
		TEXT.axisX;
	const liveTag = tagAt("gogc-ptag is-green", TEXT.live, PX1 + 10, PACER.live);
	const goalChip = tagAt("xk-box gogc-pchip", "", PX1 + 10, PACER.goal);
	// 그림 안 오른쪽 끝, 선 바로 위(below 면 바로 아래)에 얹는 이름표
	const inside = (cls, text, mib, below = false) => {
		const wrap = box(
			pacerEl,
			"gogc-inside",
			PX1 - 8,
			CHART_Y + yOf(mib) + (below ? 4 : -TAG_H - 4),
		);
		return node(wrap, "div", cls, text);
	};
	const limitChip = inside("xk-box gogc-pchip", TEXT.limit, PACER.limit);
	const gogcOnlyTag = inside("gogc-ptag", TEXT.gogcOnly, PACER.goal);
	const otherTags = PACER.others.map((o) =>
		// 지금 목표보다 높은 선의 이름표는 선 아래에 둔다 (위에 두면 그림의 위 끝 눈금선에 걸친다)
		inside(
			"gogc-ptag",
			`GOGC=${o.gogc} 이면 ${o.goal} MiB`,
			o.goal,
			o.goal > PACER.goal,
		),
	);
	// GC 가 돈 자리: 톱니가 목표에 닿아 떨어지는 꼭대기 위
	const GC_W = 40;
	const gcTags = SAW.gcs.map((g) => {
		const el = box(
			pacerEl,
			"gogc-gc",
			xOf(g.t) - GC_W / 2,
			CHART_Y + yOf(g.goal) - 32,
			GC_W,
		);
		el.textContent = TEXT.gc;
		return { el, t: g.t };
	});

	// 덧붙이는 말 두 줄 (01~06 이 같은 자리를 쓴다)
	const foot = box(main, "gogc-foot", 0, FOOT_Y, W);
	const footLines = [0, 1].map(() => node(foot, "div", "gogc-foot-line"));

	// 07: 정리. 줄 i 가 나타나는 시각과 그 줄의 기호가 반짝이는 시각 (그리기와 효과음 큐가 같이 쓴다)
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = box(main, "gogc-recap", 0, 0, W);
	const recapRows = [];
	for (const part of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "gogc-recap-title", part.title),
		});
		for (const text of part.items) {
			const item = node(recapEl, "div", `gogc-recap-item gogc-${part.tone}`);
			const mark = node(item, "span", "gogc-recap-mark", part.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: part.tone });
		}
	}
	const versionsAt = recapAt(recapRows.length) + 0.2;
	const verLabel = node(recapEl, "div", "gogc-ver-label", TEXT.versions);
	const verRow = node(recapEl, "div", "gogc-vers");
	const verEls = VERSIONS.map(([v, text], i) => {
		const arrow =
			i > 0 ? node(verRow, "div", "gogc-ver-arrow", TEXT.arrow) : null;
		const el = node(verRow, "div", "xk-box gogc-ver");
		node(el, "div", "gogc-ver-no", v);
		node(el, "div", "gogc-ver-text", text);
		return { el, arrow, at: versionsAt + 0.15 + i * 0.25 };
	});
	const lastVersionAt = verEls[verEls.length - 1].at;

	// ───────── DOM: side ─────────

	// 위: 코드 창 셋이 같은 자리를 번갈아 쓴다 (main.go → write barrier → terminal). 아래: 로그.
	// 로그 목록 높이는 항목 다섯 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
	// side 의 바깥 테두리는 stage.css 에서 투명하게 두고 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가 제 테두리를
	// 그린다. 그래야 로그가 아직 없는 처음에 side 아래에 빈 테두리 상자가 남지 않는다
	const LOG_ROWS = 5;
	const LOG_LIST = Math.ceil(
		LOG_ROWS * (2 * theme.size.small * theme.leadingCode + SP.gap),
	);
	const SIDE = frame.layout.side;
	const titleGap = Math.max(
		SP.panePad,
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	const logChrome = titleGap + SP.panePad + SP.border;
	const deck = node(frame.side, "div", "gogc-deck");
	const fit = { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome };
	// kit 의 코드 창에는 Go 문법 색이 없어 "text" 로 둔다 (칠하지 않는다)
	const pane = (filename, lines, from, to, maxLines = lines.length) => ({
		...createCodePane(deck, {
			filename,
			lang: "text",
			lines,
			maxLines,
			fit,
		}),
		from,
		to,
	});
	const codeMain = pane("main.go (일부)", CODE_MAIN, 0, S.barrier);
	const codeBarrier = pane("write barrier", CODE_BARRIER, S.barrier, S.sweep);
	// terminal 은 창보다 길다. 한 번에 TERM_ROWS 줄을 보이고, 06 에서 위로 밀어 넘긴다 (termScroll)
	const codeTerm = pane(
		"terminal",
		CODE_TERM,
		S.sweep,
		DURATION + 1,
		TERM_ROWS,
	);
	const panes = [codeMain, codeBarrier, codeTerm];
	const log = createLog(deck, { title: "log" });

	// main.go 는 한 줄씩 쳐진다
	const typeEvents = [];
	{
		let clock = TL.code;
		for (const text of CODE_MAIN) {
			const dur = Math.max(0.08, ([...text].length * MO.type) / 3);
			typeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.03;
		}
	}
	function typedAt(t) {
		let reveal = 0;
		for (let i = 0; i < typeEvents.length; i++) {
			const e = typeEvents[i];
			if (t >= e.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= e.start) reveal = i + progress(t, e.start, e.end);
			break;
		}
		return reveal;
	}
	// terminal: 명령은 쳐지고 출력은 한꺼번에 찍힌다 (시각은 data.js 의 TERM_AT)
	function termAt(t) {
		// 첫 명령 앞의 줄(gctrace 를 읽는 법과 app 을 설명하는 주석)은 창과 함께 보인다
		let reveal = TERM_LINE.command[0];
		TERM_LINE.blocks.forEach(([first, end], i) => {
			const [start, typed, out] = TERM_AT[i];
			if (t >= out) reveal = end;
			else if (t >= start)
				reveal = first + Math.min(1, progress(t, start, typed));
		});
		return reveal;
	}

	// 맨 위에 보이는 줄. 05 와 06 의 앞부분은 읽는 법부터 첫 출력까지를 보이고, 둘째 명령을 치기 직전에
	// (GOGC 가 다를 때의 목표가 물러나는 동안) 읽는 법을 위로 밀어 내 둘째 명령과 출력이 들어올 자리를 낸다
	const TERM_SCROLL_AT = CUT.limit - MO.exit;
	const termScroll = (t) =>
		TERM_SCROLL * tween(t, TERM_SCROLL_AT, MO.move, ease.inOutCubic);
	if (!(TERM_SCROLL_AT + MO.move / 2 <= TERM_AT[1][0])) {
		throw new Error("go-gc: 둘째 명령을 칠 때 그 줄이 창 안에 있어야 한다");
	}

	// 코드 창 강조 줄 [시각, 줄 목록]. null 은 강조 없음
	const marksOf = (list) => {
		const sorted = [...list].sort((a, b) => a[0] - b[0]);
		return {
			at: (t) => {
				let lines = null;
				for (const [at, l] of sorted) if (t >= at) lines = l;
				return lines;
			},
			times: sorted.filter(([, l]) => l != null).map(([at]) => at),
		};
	};
	const [write0, write1] = MAIN_LINE.writes;
	const MARKS = {
		main: marksOf([
			[TL.rootsIn, [MAIN_LINE.global, MAIN_LINE.stack]],
			[S.mark, null],
			...E.roots.map((e) => [e.t - FLY, [MAIN_LINE[e.root]]]),
			[E.roots[E.roots.length - 1].t + 0.8, null],
			[E.raceStores[0].t, [write0]],
			[E.raceStores[1].t, [write1]],
			[CUT.noRescan, null],
		]),
		barrier: marksOf([
			[TL.barrierOn, [BARRIER_LINE.guard]],
			// 새 값이 nil 인 쓰기는 옛 값 하나만 적는다 (compiler 가 val 을 적는 줄을 뺀다)
			...E.barriers.map((e) => [
				e.t - LEAD,
				e.val == null ? [BARRIER_LINE.record[1]] : BARRIER_LINE.record,
			]),
			...E.stores.map((e) => [e.t, [BARRIER_LINE.store]]),
			[E.stores[E.stores.length - 1].t + 0.9, BARRIER_LINE.shades],
			[CUT.done, null],
		]),
		term: marksOf([
			[TL.times, [TERM_LINE.clock]],
			[CUT.sweep, null],
			[PT.result, TERM_LINE.goal],
			[TERM_AT[1][0], [TERM_LINE.command[1]]],
			[TERM_AT[1][2], [TERM_LINE.limitGoal]],
			// 07(정리)에서는 강조를 끈다
			[S.recap, null],
		]),
	};

	// ───────── 그리기 도우미 ─────────

	// 01 의 강조(따라간 pointer, 닿는 object)는 02 가 시작하면 사라진다
	const introFade = (t) => 1 - tween(t, S.mark, MO.move);

	// 화살표가 cyan 인 정도 (0..1): 01 에서 그려지는 동안과 root 에서 따라간 뒤, mark 도중 점이 지나가는 동안
	function cyanOf(key, t, drawAt) {
		let k = 0;
		if (t < S.mark + MO.move) {
			const drawn = drawAt != null && drawAt < CUT.root && t >= drawAt;
			const intro = drawn ? 1 - tween(t, CUT.root, MO.move) : 0;
			const traced = key in tracedAt ? tween(t, tracedAt[key], 0.2) : 0;
			k = Math.max(intro, traced) * introFade(t);
		}
		for (const f of flightsOf[key] ?? []) {
			if (t >= f.from && t < f.t + FLIGHT_TAIL) {
				k = Math.max(k, t < f.t ? 1 : 1 - progress(t, f.t, f.t + FLIGHT_TAIL));
			}
		}
		return k;
	}

	// pointer 화살표 하나의 지금 모양
	function edgeLook(e, t, lgK) {
		let hit = null;
		for (const s of e.spans) {
			const from = Number.isFinite(s.on) ? s.on : e.drawAt;
			if (t >= from && t < s.off + MO.exit) hit = { s, from };
		}
		if (!hit) return { alpha: 0, p: 0, hue: null, k: 0, lg: 0 };
		const p = tween(t, hit.from, TL.arrowDraw, ease.inOutCubic);
		const alpha = 1 - tween(t, hit.s.off, MO.exit, ease.inCubic);
		if (hit.s.danger) {
			return { alpha, p, hue: "red", k: 1, lg: lgK("edge", e.key) };
		}
		return { alpha, p, hue: "cyan", k: cyanOf(e.key, t, e.drawAt), lg: 0 };
	}

	function drawArrow(ctx, g, p, alpha, hue, k, lg) {
		const len = g.len * p;
		if (len < 1 || alpha <= 0) return;
		const tip = [g.p0[0] + g.ux * len, g.p0[1] + g.uy * len];
		const head = Math.min(HEAD_LEN, len);
		const neck = [tip[0] - g.ux * head, tip[1] - g.uy * head];
		const color = hue && k > 0 ? mixColor(ARROW_BASE, C[hue], k) : ARROW_BASE;
		ctx.globalAlpha = alpha;
		if (hue && k > 0) {
			drawHalo(
				ctx,
				hue,
				lg > 0 ? "lg" : "md",
				(lg > 0 ? lg : 0.6) * k,
				{ type: "line", points: [g.p0, tip], width: ARROW_W },
				{ grow: lg > 0 ? 2 : 0 },
			);
		}
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		ctx.lineWidth = ARROW_W;
		ctx.lineCap = "butt";
		ctx.setLineDash([]);
		ctx.beginPath();
		ctx.moveTo(g.p0[0], g.p0[1]);
		ctx.lineTo(neck[0], neck[1]);
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(tip[0], tip[1]);
		ctx.lineTo(neck[0] - g.uy * HEAD_HALF, neck[1] + g.ux * HEAD_HALF);
		ctx.lineTo(neck[0] + g.uy * HEAD_HALF, neck[1] - g.ux * HEAD_HALF);
		ctx.closePath();
		ctx.fill();
		ctx.globalAlpha = 1;
	}

	function drawDot(ctx, g, p, hue) {
		const d = g.len * ease.inOutCubic(p);
		const x = g.p0[0] + g.ux * d;
		const y = g.p0[1] + g.uy * d;
		drawHalo(
			ctx,
			hue,
			"md",
			1,
			{ type: "circle", cx: x, cy: y, r: 6 },
			{ layers: 1, grow: 3 },
		);
		ctx.fillStyle = C[hue];
		ctx.beginPath();
		ctx.arc(x, y, 6, 0, Math.PI * 2);
		ctx.fill();
	}

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		// 초점의 세기. 초점이 아니면 0 이다
		const focus = focusAt(t);
		const lgK = (part, id) =>
			focus && focus.part === part && focus.id === id
				? 0.7 + 0.3 * pulse(t - focus.a)
				: 0;
		const st = stateAt(t);

		drawGraph(t, st, lgK);
		drawBack(t, lgK);
		drawFront(t);
		drawPacer(t, lgK);
		drawNotes(t);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	function drawGraph(t, st, lgK) {
		const on = t < END_GRAPH;
		put(graph, "visibility", on ? "inherit" : "hidden");
		put(
			graph,
			"opacity",
			num(on ? 1 - tween(t, S.pacer, MO.exit, ease.inCubic) : 0),
		);

		drawPhases(t, lgK);

		// root: 01 에서 자막이 root 를 말하는 동안 둘 다 주황이고, 02 에서는 지금 보는 root 하나만 빛난다
		applyAppear(rootTitle, t, TL.rootsIn);
		const intro = t >= TL.rootsIn ? introFade(t) : 0;
		for (const r of roots) {
			applyAppear(r.el, t, r.at);
			const lg = lgK("root", r.id);
			putBox(r.el, KIND.root, lg > 0 ? 1 : intro, {
				hot: "accent",
				base: "bg",
				fill: lg > 0 ? 1 : STATE_FILL * intro,
				glow: lg > 0 ? lg : 0.5 * intro,
				glowSize: lg > 0 ? "lg" : "md",
			});
		}

		applyAppear(heapEl, t, TL.heapIn);
		let tag = null;
		for (const [a, b, text, tone] of TAGS) {
			if (t >= a && t < b) tag = { a, b, text, tone };
		}
		put(tagEl, "text", tag ? tag.text : "");
		put(tagEl, "class", `gogc-tag${tag ? ` is-${tag.tone}` : ""}`);
		applyAppear(tagEl, t, tag ? tag.a : 0, tag ? tag.b : 0);

		// 색 이름은 GC 가 시작할 때 함께 들어온다 (그 전에는 object 에 색이 없다)
		const named = tween(t, E.start.t, MO.enter);
		for (const o of objects) drawObject(t, o, st, lgK, named);
		for (const el of lostTags) {
			applyAppear(el, t, E.raceDone.t, S.barrier);
			put(
				el,
				"textShadow",
				glowShadow("red", "sm", 0.6 + flash(t, E.raceDone.t)),
			);
		}
		for (const s of slots) applyAppear(s.el, t, s.at);

		drawRow(t, st, lgK);
		for (const k of introKeys) applyAppear(k.item, t, k.at, S.mark + MO.exit);
		applyAppear(legend, t, TL.legend);
	}

	function drawPhases(t, lgK) {
		const now = phaseAt(t);
		// 05 의 첫 자막("STW 는 두 번")이 이어지는 동안은 STW 두 단계가 함께 red 다
		const bothStw = t >= TL.stw && t < CUT.sweep;
		const timed = t >= TL.times;
		for (const p of phases) {
			applyAppear(p.el, t, p.at);
			if (p.arrow) applyAppear(p.arrow, t, p.at);
			applyAppear(p.sub, t, p.at + 0.15);
			const current = now?.id === p.id;
			const on = current || (p.stw && bothStw);
			const hue = p.stw ? "red" : "accent";
			const f = flash(t, phaseSince[p.id]);
			const lg = lgK("phase", p.id);
			// 지금 단계는 강조색 테두리만 남는다 (오래 이어지는 상태). 배경색은 바뀐 순간과 초점일 때만 깔린다
			putBox(p.el, KIND.phase, on ? 1 : 0, {
				hot: hue,
				base: "bg",
				fill: lg > 0 ? 1 : current ? f : 0,
				glow: lg > 0 ? lg : on ? 0.35 + f : 0,
				glowSize: lg > 0 ? "lg" : "md",
			});
			put(p.el, "color", on ? C[hue] : "");
			// 칩 아래: 평소에는 program 이 멈추는지, 05 에서는 gctrace 가 잰 시간
			const clock = timed ? CLOCK[p.id] : null;
			put(
				p.sub,
				"text",
				clock
					? `${p.stw ? "STW " : ""}${clock} ms`
					: p.stw
						? TEXT.subStw
						: TEXT.subRun,
			);
			const tf = clock ? flash(t, TL.times + MO.enter * 0.5) : 0;
			put(p.sub, "color", clock ? (p.stw ? C.red : C.fg) : "");
			put(
				p.sub,
				"textShadow",
				clock && p.stw ? glowShadow("red", "sm", 0.6 + tf) : "",
			);
		}
	}

	function drawObject(t, o, st, lgK, named) {
		const id = o.id;
		applyAppear(o.el, t, o.at, o.gone);
		const color = st?.color[id] ?? null;
		const f = flash(t, o.changes);
		const raceOver = t >= E.raceDone.t && t < S.barrier;
		const lost = raceOver && E.raceDone.lost.includes(id);
		const trash =
			!lost &&
			((raceOver && E.raceDone.garbage.includes(id)) ||
				(t >= E.done.t && E.done.garbage.includes(id)));
		const doneAt = raceOver ? E.raceDone.t : E.done.t;
		const lg = lgK("obj", id);
		let hue = null;
		if (!st) {
			// 01: 색이 없다. root 에서 닿으면 green 테두리, 끝까지 안 닿으면 red 테두리 (02 가 시작하면 사라진다)
			const fade = introFade(t);
			if (t >= (reachAt[id] ?? Number.POSITIVE_INFINITY)) {
				const rf = flash(t, reachAt[id]);
				putBox(o.el, KIND.object, fade, {
					hot: "green",
					base: "bg",
					fill: rf,
					glow: (0.3 + rf) * fade,
				});
			} else if (!(id in reachAt) && t >= TL.unreach) {
				const rf = flash(t, TL.unreach);
				putBox(o.el, KIND.object, fade, {
					hot: "red",
					base: "bg",
					fill: rf,
					glow: (0.3 + rf) * fade,
				});
			} else {
				putBox(o.el, KIND.object, 0, { base: "bg", glow: 0 });
			}
		} else if (lost) {
			// 살아 있는데 흰색으로 남은 object: 지금 봐야 할 것
			hue = "red";
			putBox(o.el, KIND.object, 1, {
				hot: "red",
				base: "bg",
				glow: lg > 0 ? lg : 0.6,
				glowSize: "lg",
			});
		} else if (st.scanning === id) {
			// 지금 scan 하는 object (아직 회색이다)
			hue = HUE.grey;
			putBox(o.el, KIND.object, 1, {
				hot: "accent",
				base: "bg",
				glow: lg > 0 ? lg : 0.7,
				glowSize: "lg",
			});
		} else if (trash) {
			// mark 가 끝나고 남은 흰색: 테두리만 red (배경색은 그 순간에만)
			hue = "red";
			const df = flash(t, doneAt);
			putBox(o.el, KIND.object, 1, {
				hot: "red",
				base: "bg",
				fill: df,
				glow: 0.3 + df,
			});
		} else if (HUE[color]) {
			hue = HUE[color];
			putBox(o.el, KIND.object, 1, {
				hot: hue,
				base: "bg",
				fill: lg > 0 ? 1 : Math.max(STATE_FILL, f),
				glow: lg > 0 ? lg : 0.3 + f,
				glowSize: lg > 0 ? "lg" : "md",
			});
		} else {
			// 흰색: 평소 상자. 흰색이 된 순간만 테두리가 밝아진다
			putBox(o.el, KIND.object, f, { base: "bg", fill: 0, glow: 0 });
		}
		put(o.status, "text", color ? COLOR_NAME[color] : "");
		put(o.status, "color", hue ? C[hue] : "");
		put(o.status, "textShadow", hue ? glowShadow(hue, "sm", 0.6 + f) : "");
		put(o.statusWrap, "width", px(STATUS_W * named));
		put(o.statusWrap, "opacity", num(named));
	}

	// 아래 줄: program → write barrier → work queue → scan
	function drawRow(t, st, lgK) {
		for (const g of [prog, barr, queue, scan]) applyAppear(g.el, t, g.at);
		const shift = rowShift(t);
		put(queue.el, "left", px(BLOCK.queue.x + shift));
		put(scan.el, "left", px(BLOCK.scan.x + shift));

		// program: 밖에서 pointer 를 바꾸는 쪽이라 blue. 쓰기를 내놓는 순간 반짝이고, STW 동안은 red 다
		const say = sayAt(PROG, t);
		const stopped = say?.tone === "stop";
		const pf = say?.tone === "code" ? flash(t, say.at) : 0;
		const plg = lgK("chip", "program");
		put(prog.text, "text", say ? say.text : "");
		put(prog.text, "class", `gogc-chip-text is-${say?.tone ?? "idle"}`);
		putBox(prog.chip, KIND.input, stopped || plg > 0 ? 1 : pf, {
			hot: stopped ? "red" : undefined,
			base: "bg",
			fill: stopped ? 0.5 : plg > 0 ? 1 : pf,
			glow: plg > 0 ? plg : stopped ? 0.3 : 0.8 * pf,
			glowSize: plg > 0 ? "lg" : "md",
		});

		// write barrier: 03 은 "없다면" 의 가정이라 red 점선, 04 는 지금 봐야 할 것(주황), 그 뒤로는 평소 모양
		const bs = sayAt(BARR, t);
		const none = bs?.tone === "none";
		const fire = bs?.tone === "fire";
		const blg = lgK("chip", "barrier");
		// fire 의 말은 부분마다 색이 달라 html 이다. 같은 요소에 text 와 html 을 섞어 쓰지 않도록 늘 html 로 쓴다
		put(barr.text, "html", bs ? bs.text : "");
		put(barr.text, "class", `gogc-chip-text is-${bs?.tone ?? "off"}`);
		// 빛은 방금 칠한 부분(is-shade)만 받는다 (나머지 부분은 stage.css 에서 끈다)
		put(
			barr.text,
			"textShadow",
			fire ? glowShadow("yellow", "sm", 0.6 + flash(t, bs.at)) : "",
		);
		put(barr.chip, "borderStyle", none ? "dashed" : "solid");
		putBox(barr.chip, KIND.chip, none || blg > 0 ? 1 : 0, {
			hot: none ? "red" : "accent",
			base: "bg",
			fill: none ? 0.5 : blg > 0 ? 1 : 0,
			glow: none ? 0.3 : blg,
			glowSize: none ? "md" : "lg",
		});

		// work queue: 회색 object 가 scan 을 기다리는 줄. 새로 들어온 칸이 반짝인다
		queue.cells.forEach((cell, i) => {
			const id = st?.queue[i] ?? null;
			const f = id ? flash(t, queuePush[i]) : 0;
			put(cell, "visibility", id ? "inherit" : "hidden");
			put(cell, "text", id ?? "");
			putBox(cell, KIND.cell, 1, {
				hot: HUE.grey,
				base: "bg",
				fill: Math.max(STATE_FILL, f),
				glow: id ? 0.3 + f : 0,
			});
		});
		// scan 중: queue 에서 꺼낸 object 하나
		const scanning = st?.scanning ?? null;
		put(scan.cell, "visibility", scanning ? "inherit" : "hidden");
		put(scan.cell, "text", scanning ?? "");
		putBox(scan.cell, KIND.cell, 1, {
			hot: "accent",
			base: "bg",
			glow: scanning ? 0.5 + flash(t, scanStarts) : 0,
		});
	}

	// 뒤 canvas: pointer 화살표와 아래 줄의 연결선. field 이름표(DOM)도 화살표와 같이 움직인다
	function drawBack(t, lgK) {
		back.clear();
		const ctx = back.ctx;
		const on = t < END_GRAPH;
		for (const r of roots) {
			const p = tween(t, r.drawAt, TL.arrowDraw, ease.inOutCubic);
			if (on) drawArrow(ctx, r.geo, p, 1, "cyan", cyanOf(r.key, t, null), 0);
		}
		for (const e of edges) {
			const look = edgeLook(e, t, lgK);
			put(e.label, "opacity", num(look.alpha * progress(look.p, 0.35, 0.75)));
			put(
				e.label,
				"color",
				look.hue && look.k > 0 ? mixColor(C.dim, C[look.hue], look.k) : "",
			);
			if (on) {
				drawArrow(ctx, e.geo, look.p, look.alpha, look.hue, look.k, look.lg);
			}
		}
		if (!on) return;
		// 아래 줄의 연결선. write barrier 가 없다는 가정(03) 동안은 barrier 를 지나는 길이 흐리다
		const skipped = t >= S.race && t < S.barrier;
		const shift = rowShift(t);
		for (const [key, link] of Object.entries(LINKS)) {
			const own = key === "queue";
			const a = tween(t, link.at, MO.enter) * (skipped && !own ? 0.35 : 1);
			const g = link.geo;
			const geo =
				own && shift !== 0
					? {
							...g,
							p0: [g.p0[0] + shift, g.p0[1]],
							p1: [g.p1[0] + shift, g.p1[1]],
						}
					: g;
			drawArrow(ctx, geo, 1, a, null, 0, 0);
		}
	}

	// 앞 canvas: pointer 를 따라가는 점
	function drawFront(t) {
		front.clear();
		if (t >= END_GRAPH) return;
		const ctx = front.ctx;
		for (const tr of TRACE) {
			if (t >= tr.depart && t < tr.arrive) {
				drawDot(
					ctx,
					geoOf.get(tr.key),
					progress(t, tr.depart, tr.arrive),
					"cyan",
				);
			}
		}
		for (const f of FLIGHTS) {
			const g = geoOf.get(flightKey(f));
			if (t >= f.from && t < f.t) {
				drawDot(ctx, g, progress(t, f.from, f.t), "cyan");
			} else if (!f.shaded && t >= f.t && t < f.t + RING) {
				// 이미 본 object 에 닿았다: 색은 바뀌지 않고 회색 고리만 퍼졌다 사라진다
				const p = progress(t, f.t, f.t + RING);
				ctx.globalAlpha = 1 - p;
				ctx.strokeStyle = C.dim;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.arc(g.p1[0], g.p1[1], 6 + 12 * p, 0, Math.PI * 2);
				ctx.stroke();
				ctx.globalAlpha = 1;
			}
		}
		for (const h of HOPS) {
			if (t >= h.from && t < h.to) {
				drawDot(ctx, LINKS[h.link].geo, progress(t, h.from, h.to), h.hue);
			}
		}
	}

	function drawPacer(t, lgK) {
		const on = t >= TL.pacerIn && t < END_PACER;
		put(pacerEl, "visibility", on ? "inherit" : "hidden");
		put(
			pacerEl,
			"opacity",
			num(
				on
					? tween(t, TL.pacerIn, MO.enter) *
							(1 - tween(t, S.recap, MO.exit, ease.inCubic))
					: 0,
			),
		);

		// 식: 이름 줄이 먼저, 값 줄이 뒤에 나온다. 결과(목표)는 값이 나오는 순간 반짝인다.
		// limit 때문에 목표가 내려가면 식의 결과는 더는 지금의 목표가 아니다: 주황을 내려놓고 dim 으로 물러난다
		// (그림의 "GOGC=100 만이면" 이름표와 같은 색). 주황은 지금의 목표 이름표 하나에만 남는다
		const drop = tween(t, PT.goalDrop, MO.move, ease.inOutCubic);
		const resultFlash = flash(t, PT.result + MO.enter * 0.5);
		for (const f of formulaCells) {
			applyAppear(f.top, t, PT.formula);
			applyAppear(f.bottom, t, PT.result);
			if (f.tone && f.tone !== "fg") {
				const result = f.tone === "accent";
				const k = t >= PT.result ? 0.6 + (result ? resultFlash : 0) : 0;
				put(
					f.bottom,
					"textShadow",
					glowShadow(f.tone, "sm", result ? k * (1 - drop) : k),
				);
				if (result) {
					put(
						f.bottom,
						"color",
						drop > 0 ? mixColor(C.accent, C.dim, drop) : "",
					);
				}
			}
		}

		// 오른쪽 이름표
		applyAppear(liveTag, t, TL.pacerIn + 0.3);
		const goalNow = t >= PT.goalFlip ? PACER.limitGoal : PACER.goal;
		const glg = lgK("pacer", "goal");
		const gf = flash(t, [PT.goalIn + MO.enter * 0.5, PT.goalDrop + MO.move]);
		put(goalChip, "visibility", t >= PT.goalIn ? "inherit" : "hidden");
		put(goalChip, "opacity", num(tween(t, PT.goalIn, MO.enter)));
		put(
			goalChip,
			"top",
			px(
				CHART_Y + lerp(yOf(PACER.goal), yOf(PACER.limitGoal), drop) - TAG_H / 2,
			),
		);
		put(goalChip, "text", `${TEXT.goal} ${goalNow} ${TEXT.unit}`);
		putBox(goalChip, KIND.label, 1, {
			hot: "accent",
			base: "bg",
			fill: glg > 0 ? 1 : Math.max(STATE_FILL, gf),
			glow: glg > 0 ? glg : 0.4 + gf,
			glowSize: glg > 0 ? "lg" : "md",
		});
		const llg = lgK("pacer", "limit");
		applyAppear(limitChip, t, SAW.limitAt);
		putBox(limitChip, KIND.label, 1, {
			hot: "red",
			base: "bg",
			glow: llg,
			glowSize: "lg",
		});
		applyAppear(gogcOnlyTag, t, PT.goalDrop + MO.move);
		otherTags.forEach((el, i) => {
			applyAppear(el, t, PT.others + i * 0.15, CUT.limit);
		});
		for (const g of gcTags) {
			applyAppear(g.el, t, g.t);
			const f = flash(t, g.t);
			put(g.el, "color", f > 0 ? mixColor(C.dim, C.cyan, f) : "");
		}

		chart.clear();
		if (!on) return;
		const ctx = chart.ctx;
		const y0 = yOf(0);
		const hline = (xa, xb, y) => {
			ctx.beginPath();
			ctx.moveTo(xa, y);
			ctx.lineTo(xb, y);
			ctx.stroke();
		};
		// 격자와 축
		ctx.lineWidth = 1;
		ctx.strokeStyle = C.line;
		for (const v of [10, 20, 30]) hline(PX0, PX1, yOf(v));
		ctx.strokeStyle = C.lineStrong;
		hline(PX0, PX1, y0);
		ctx.beginPath();
		ctx.moveTo(PX0, yOf(PACER.axisMax));
		ctx.lineTo(PX0, y0);
		ctx.stroke();
		// live heap: GC 뒤에도 남는 부분 (검정 = 살아 있는 object 라 green)
		const yLive = yOf(PACER.live);
		ctx.fillStyle = alphaColor(C.green, 0.1);
		ctx.fillRect(PX0, yLive, PX1 - PX0, y0 - yLive);
		ctx.strokeStyle = C.green;
		ctx.lineWidth = 1.5;
		hline(PX0, PX1, yLive);
		// GOGC 가 다를 때의 목표 (회색 점선)
		const oa =
			tween(t, PT.others, MO.enter) *
			(1 - tween(t, CUT.limit - MO.exit, MO.exit, ease.inCubic));
		ctx.setLineDash([8, 6]);
		if (oa > 0) {
			ctx.globalAlpha = oa;
			ctx.strokeStyle = C.dim;
			for (const o of PACER.others) hline(PX0, PX1, yOf(o.goal));
			ctx.globalAlpha = 1;
		}
		// 목표 선 (주황 점선). limit 이 걸린 뒤로는 낮은 쪽이 목표이고, GOGC 만의 목표는 회색으로 물러난다
		const ga = tween(t, PT.goalIn, MO.enter);
		const yGoal = yOf(PACER.goal);
		const yLow = yOf(PACER.limitGoal);
		ctx.lineWidth = 2;
		ctx.globalAlpha = ga;
		ctx.strokeStyle = C.accent;
		hline(PX0, lerp(PX1, X_LIMIT, drop), yGoal);
		if (drop > 0) {
			ctx.strokeStyle = C.dim;
			hline(lerp(PX1, X_LIMIT, drop), PX1, yGoal);
			ctx.strokeStyle = C.accent;
			ctx.beginPath();
			ctx.moveTo(X_LIMIT, yGoal);
			ctx.lineTo(X_LIMIT, lerp(yGoal, yLow, drop));
			ctx.stroke();
			hline(X_LIMIT, lerp(X_LIMIT, PX1, drop), yLow);
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash([]);
		// limit 선 (red). 걸린 때부터 오른쪽으로 그려진다
		const lp = tween(t, SAW.limitAt, MO.move, ease.inOutCubic);
		if (lp > 0) {
			const xb = lerp(X_LIMIT, PX1, lp);
			const yLimit = yOf(PACER.limit);
			drawHalo(ctx, "red", "md", 0.6, {
				type: "line",
				points: [
					[X_LIMIT, yLimit],
					[xb, yLimit],
				],
				width: 2,
			});
			ctx.strokeStyle = C.red;
			ctx.lineWidth = 2;
			hline(X_LIMIT, xb, yLimit);
		}
		// 톱니: 지금까지의 heap 크기
		if (t >= SAW.t0) {
			const pts = [];
			for (let i = 0; i < SAW.points.length; i++) {
				const b = SAW.points[i];
				if (b.t <= t) {
					pts.push([xOf(b.t), yOf(b.heap)]);
					continue;
				}
				const a = SAW.points[i - 1];
				const p = progress(t, a.t, b.t);
				pts.push([xOf(t), yOf(lerp(a.heap, b.heap, p))]);
				break;
			}
			const head = pts[pts.length - 1];
			// live heap 위로 쌓인 새 할당 (heap 은 cyan: 저장소)
			ctx.fillStyle = alphaColor(C.cyan, 0.12);
			ctx.beginPath();
			ctx.moveTo(pts[0][0], yLive);
			for (const [x, y] of pts) ctx.lineTo(x, y);
			ctx.lineTo(head[0], yLive);
			ctx.closePath();
			ctx.fill();
			ctx.strokeStyle = C.cyan;
			ctx.lineWidth = 2.5;
			ctx.lineJoin = "round";
			ctx.beginPath();
			ctx.moveTo(pts[0][0], pts[0][1]);
			for (const [x, y] of pts) ctx.lineTo(x, y);
			ctx.stroke();
			drawHalo(
				ctx,
				"cyan",
				"md",
				1,
				{ type: "circle", cx: head[0], cy: head[1], r: 5 },
				{ layers: 1, grow: 3 },
			);
			ctx.fillStyle = C.cyan;
			ctx.beginPath();
			ctx.arc(head[0], head[1], 5, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	function drawNotes(t) {
		const on = t >= NOTES[0][0] && t < END_PACER;
		put(foot, "visibility", on ? "inherit" : "hidden");
		// graph 가 사라질 때(S.pacer) 같이 사라졌다가 pacer 의 글자로 돌아온다. 끝은 pacer 장면과 같이 사라진다
		const gap =
			t >= S.pacer && t < PACER_NOTE_AT
				? 1 - tween(t, S.pacer, MO.exit, ease.inCubic)
				: 1;
		put(
			foot,
			"opacity",
			num(on ? gap * (1 - tween(t, S.recap, MO.exit, ease.inCubic)) : 0),
		);
		footLines.forEach((el, i) => {
			let cur = null;
			for (const n of NOTE_TRACKS[i]) if (t >= n.at) cur = n;
			put(el, "text", cur ? cur.text : "");
			put(el, "opacity", num(cur ? tween(t, cur.at, MO.enter) : 0));
		});
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		recapRows.forEach((row, i) => {
			const at = recapAt(i);
			applyAppear(row.el, t, at);
			if (!row.mark) return;
			// 조절(info)은 사실 설명이라 회색 기호로 두고 빛나지 않는다
			const hue = { good: "green", bad: "red" }[row.tone];
			put(
				row.mark,
				"textShadow",
				hue
					? glowShadow(hue, "sm", t >= at ? 0.5 + flash(t, recapMarkAt(i)) : 0)
					: "",
			);
		});
		applyAppear(verLabel, t, versionsAt);
		for (const v of verEls) {
			applyAppear(v.el, t, v.at);
			if (v.arrow) applyAppear(v.arrow, t, v.at);
		}
		// 마지막 자막이 말하는 Green Tea 칸만 강조한다 (지금 봐야 할 것 하나)
		verEls.forEach((v, i) => {
			const last = i === verEls.length - 1;
			const hot = last && t >= CUT.greenTea;
			putBox(v.el, KIND.label, hot ? 1 : 0, {
				hot: "accent",
				glow: hot ? 0.7 + 0.3 * pulse(t - CUT.greenTea) : 0,
				glowSize: "lg",
			});
		});
	}

	function drawSide(t) {
		codeMain.update({
			reveal: typedAt(t),
			highlight: MARKS.main.at(t),
			t,
			highlightAt: MARKS.main.times,
		});
		codeBarrier.update({
			reveal: CODE_BARRIER.length,
			highlight: MARKS.barrier.at(t),
			t,
			highlightAt: MARKS.barrier.times,
		});
		codeTerm.update({
			reveal: termAt(t),
			highlight: MARKS.term.at(t),
			scroll: termScroll(t),
			t,
			highlightAt: MARKS.term.times,
		});
		// 같은 자리의 창 셋 가운데 하나만 보인다. 바뀔 때 새 창이 떠오른다.
		// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
		const r = px(theme.radius);
		const radius = t >= LOG_ENTRIES[0].t ? `${r} ${r} 0 0` : r;
		for (const p of panes) {
			const shown = t >= p.from && t < p.to;
			put(p.el, "display", shown ? "" : "none");
			put(
				p.el,
				"opacity",
				num(shown && p.from > 0 ? tween(t, p.from, MO.enter) : 1),
			);
			put(p.el, "borderRadius", radius);
		}
		log.update(t, LOG_ENTRIES);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(E · TL · PT · SAW)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 scan 은 대표만 달고, 타이핑 · 로그 줄 · 자막에는 달지 않는다
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const scanOf = (branch, obj) =>
		SCANS.find((s) => s.branch === branch && s.obj === obj);
	const CUES = [
		// 01: object 상자들이 나타나고, root 상자가 주황으로 나타나고, root 에서 점이 떠나고, 마지막 object 까지 닿고(green),
		// 끝까지 안 닿은 둘이 red 테두리가 된다
		{ t: TL.objects, id: "pop" },
		{ t: TL.rootsIn, id: "pop" },
		{ t: TL.trace, id: "move" },
		{ t: traceEnd, id: "ok", gain: 0.7 },
		{ t: TL.unreach, id: "err", gain: 0.6 },
		// 02: 색 이름이 들어오고(모두 흰색), root 에서 점이 떠나 첫 object 가 회색이 되고(yellow), 둘째도 회색이 되고,
		// 첫 object 를 꺼내 scan 하고(주황), 그 pointer 를 따라가 다음 object 가 회색이 되고, 첫 object 가 검정이 된다(green)
		{ t: E.start.t, id: "tick", gain: 0.7 },
		{ t: E.roots[0].t - FLY, id: "move" },
		{ t: E.roots[0].t, id: "tick" },
		{ t: E.roots[1].t, id: "tick", gain: 0.7 },
		{ t: E.scanFirst.t, id: "pop", gain: 0.7 },
		{ t: E.visitFirst.t - FLY, id: "move", gain: 0.7 },
		{ t: E.visitFirst.t, id: "tick" },
		{ t: E.blackFirst.t, id: "ok" },
		// 03: program 칩이 나타나고(blue), 검정 → 흰색 pointer 가 red 로 그려지고, 옛 pointer 가 사라지고,
		// 마지막 scan 이 끝나고, 놓친 object 가 red 로 빛난다
		{ t: TL.program, id: "pop" },
		{ t: E.raceStores[0].t, id: "err" },
		{ t: E.raceStores[1].t, id: "tick", gain: 0.7 },
		{ t: scanOf("race", CAST.rootB).to, id: "ok", gain: 0.5 },
		{ t: E.raceDone.t, id: "err" },
		// 04: write barrier 칩이 주황으로 켜지고, program 의 쓰기가 barrier 로 가고(blue 점), 새 값이 회색이 되고(yellow),
		// pointer 가 그려지고, 둘째 쓰기의 옛 값은 이미 회색이고, 옮긴 object 가 scan 되어 검정이 되고(green), mark 가 끝난다
		{ t: TL.barrierOn, id: "pop" },
		{ t: E.barriers[0].t - LEAD, id: "move" },
		{ t: E.barriers[0].t, id: "tick" },
		{ t: E.stores[0].t, id: "pop", gain: 0.6 },
		{ t: E.barriers[1].t - LEAD, id: "move", gain: 0.7 },
		{ t: E.barriers[1].t, id: "tick", gain: 0.6 },
		{ t: scanOf("barrier", CAST.moved).to, id: "ok" },
		{ t: E.done.t, id: "ok", gain: 0.7 },
		// 05: mark termination 칩이 red 가 되고(STW), gctrace 의 시간이 적히고, sweep 칩이 주황이 되고,
		// 쓰레기 둘이 차례로 해제되고, 남은 object 가 다시 흰색이 된다
		{ t: TL.stw, id: "err" },
		{ t: TL.times, id: "tick", gain: 0.6 },
		{ t: CUT.sweep, id: "pop", gain: 0.7 },
		{ t: E.sweeps[0].t, id: "err", gain: 0.7 },
		{ t: E.sweeps[1].t, id: "err", gain: 0.5 },
		{ t: E.sweepDone.t, id: "ok", gain: 0.7 },
		// 06: 목표 이름표가 나타나고(주황), 톱니가 처음 목표에 닿아 떨어지고, 식의 값이 나오고, limit 선이 그어지고(red),
		// 목표가 내려간다
		{ t: PT.goalIn, id: "pop" },
		{ t: SAW.gcs[0].t, id: "tick", gain: 0.6 },
		{ t: PT.result, id: "ok", gain: 0.7 },
		{ t: SAW.limitAt, id: "err", gain: 0.8 },
		{ t: PT.goalDrop + MO.move, id: "tick" },
		// 07: 얻는 것(+)과 치르는 값(−)의 첫 기호가 반짝이고, Green Tea 칸이 켜진다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
		{ t: CUT.greenTea, id: "pop", gain: 0.7 },
	].sort((x, y) => x.t - y.t);
	if (lastVersionAt >= CUT.greenTea) {
		throw new Error("go-gc: 버전 칸은 마지막 자막보다 먼저 다 나와야 한다");
	}

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		VERSIONS,
		CODE_MAIN,
		CODE_BARRIER,
		CODE_TERM,
		LOG_ENTRIES,
		TEXT,
		FORMULA,
		COLOR_NAME,
		PROG,
		BARR,
		PHASES,
		ROOTS,
		OBJECT_IDS,
		mountEl.textContent,
		"phase program write barrier 켜짐 꺼짐 없음 (가정) 실행 중 멈춤 (STW) 흰색 회색 검정 -",
		"GOGC live heap GC root heap 목표 GOMEMLIMIT MiB main.go (일부) terminal log left right",
		"STW 0123456789. ms",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
