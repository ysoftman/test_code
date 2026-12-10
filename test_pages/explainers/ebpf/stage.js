/*
 * eBPF 설명 스테이지 (1920x1080).
 *
 * 화면 = f(t). 이벤트 기록, verifier 가 따라가는 경로, 강조 줄이 옮겨 가는 시각은 createStage 때
 * 모두 시각표로 만들어 두고, seek(t) 는 그 표를 조회해 그리기만 한다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 * canvas 는 쓰지 않는다. 움직이는 것이 점 몇 개뿐이라 DOM 으로 충분하다.
 */
import {
	appear,
	applyAppear,
	createCodePane,
	createFrame,
	ease,
	flash,
	glowFilter,
	glowShadow,
	lerp,
	loadFonts,
	node,
	progress,
	pulse,
	put,
	putBox,
	readingStretch,
	readTheme,
	stepAt,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	BPFTRACE,
	buildEvents,
	CHECKS,
	CODE_DRAFT,
	CODE_FINAL,
	FIX_LINES,
	HOOKS,
	JIT_PAIRS,
	LIST_DRAFT,
	LIST_FINAL,
	PROCS,
	RECAP,
	REG_MAP,
	REGISTERS,
	SRC,
	TOOLS,
	VERIFIER_ERROR,
} from "./data.js";

const DURATION = 79.2;

const STEPS = [
	{
		id: "idea",
		label: "01",
		title: "커널 속 프로그램",
		start: 0,
		end: 9,
		poster: 6.4,
	},
	{
		id: "compile",
		label: "02",
		title: "bytecode 로 컴파일",
		start: 9,
		end: 21.9,
		poster: 13.9,
	},
	{
		id: "verify",
		label: "03",
		title: "verifier 검사",
		start: 21.9,
		end: 38.9,
		poster: 27.3,
	},
	{
		id: "jit",
		label: "04",
		title: "JIT 컴파일",
		start: 38.9,
		end: 46.9,
		poster: 45.1,
	},
	{
		id: "run",
		label: "05",
		title: "이벤트 실행과 map",
		start: 46.9,
		end: 61.9,
		poster: 58.1,
	},
	{
		id: "hooks",
		label: "06",
		title: "다른 hook 과 쓰임",
		start: 61.9,
		end: 70.2,
		poster: 66.8,
	},
	{
		id: "recap",
		label: "07",
		title: "장점과 한계",
		start: 70.2,
		end: DURATION,
		poster: 72.8,
	},
];

const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 연출 시각표 (초)
const TL = {
	// 01
	sysIn: 0.2,
	typeStart: 0.9,
	typeEnd: 3.9,
	questionIn: 2,
	tpIn: 3.2,
	slotIn: 3.6,
	flyStart: 4.7,
	// 02
	pipeIn: 9.3,
	arrowIn: 9.8,
	objIn: 10.5,
	listIn: 10.9,
	rowsIn: 11.2,
	rowGap: 0.16,
	regIn: 12.9,
	hlR0: 13.4,
	hlArgs: 14.9,
	hlFp: 17.8,
	// 03
	loadIn: 22.15,
	load1: 22.7,
	walk1: 23.3,
	gap1: 0.36,
	fix: 30.5,
	load2: 31.2,
	walk2: 31.7,
	gap2: 0.3,
	pathPause: 0.45,
	// 04
	jitIn: 39.2,
	pairIn: 39.8,
	pairGap: 0.55,
	regMapIn: 43.9,
	jitNoteIn: 44.5,
	// 05
	sys2In: 47.2,
	attach: 47.8,
	mapIn: 48.1,
	events: 48.9,
	fall: 0.5,
	read: 56.3,
	// 06
	hooksIn: 62.2,
	toolsIn: 65,
	oneLinerIn: 65.8,
	// 07
	recapIn: 70.5,
};

// 자막 핵심어 색은 그림과 같은 뜻으로 쓴다. class 없음(주황) = 지금 움직이는 것(프로그램 · 현재 레지스터 · JIT),
// cyan = hook · 경로 · map, blue = 사용자 공간의 입력 · 요청(.o · bpf() · bpftrace), yellow = 검사 중,
// green = 통과 · 결과, red = 거절 · 한계
const CAPTIONS = [
	// 첫 자막은 eBPF 풀이를 넣으면 세 줄이 되어 두 문장으로 나눈다. 오른쪽에 코드를 다 칠 때(TL.typeEnd)까지가
	// "작은 프로그램" 이고, 그 뒤가 "고치지 않는 커널 코드"
	[
		0.3,
		TL.typeEnd,
		"eBPF(extended Berkeley Packet Filter) 는 커널 안에서 <em>작은 프로그램</em>을 실행하는 방법이다.",
	],
	[TL.typeEnd, 4.6, "커널은 고치지 않는다."],
	[
		4.6,
		9,
		'커널 소스 수정이나 모듈 없이, 정해진 <em class="cyan">hook</em> 에 붙어 이벤트마다 실행된다.',
	],
	[
		9,
		13.3,
		'C 코드를 clang 으로 컴파일하면 <em class="blue">BPF bytecode</em> 가 담긴 .o 파일이 나온다.',
	],
	[
		13.3,
		17.7,
		"레지스터는 64bit 11개다. helper 인자는 r1~r5 로 넘기고 결과는 <em>r0</em> 로 받는다.",
	],
	[
		17.7,
		21.9,
		'r10 은 읽기 전용 frame pointer 이고, 스택도 최대&nbsp;<em class="red">512 바이트</em>로 작다.',
	],
	[
		21.9,
		26.4,
		'libbpf 가 bpf() 로 올리면 커널의 <em class="yellow">verifier</em> 가 명령을 하나씩 따라가며 검사한다.',
	],
	[
		26.4,
		30.5,
		'lookup 결과는 NULL 일 수 있는데 검사 없이 썼다. verifier 가 <em class="red">거절</em>한다.',
	],
	[
		30.5,
		34.7,
		'NULL 검사를 넣으면 verifier 는 갈라지는 경로를 <em class="cyan">각각</em> 따라간다.',
	],
	[
		34.7,
		38.9,
		'모든 경로가 안전하게 exit 에 닿아야 <em class="green">통과</em>한다. 통과해야 커널에 올라간다.',
	],
	// JIT · CPU 풀이를 넣으면 세 줄이 되어 문장마다 나눈다. 나누는 시각은 앞 문장의 글자 비율 (여섯째 쌍이 나올 때)
	[
		38.9,
		TL.pairIn + 5 * TL.pairGap,
		"통과한 bytecode 는 <em>JIT</em>(Just-In-Time) 이 CPU(Central Processing Unit) 기계어로 바꾼다.",
	],
	[TL.pairIn + 5 * TL.pairGap, 43.3, "레지스터도 하나씩 대응한다."],
	[
		43.3,
		46.9,
		'그래서 eBPF 프로그램은 <em class="green">네이티브 코드</em>에 가까운 속도로 돈다.',
	],
	[
		46.9,
		51.3,
		'attach 하면 openat() 마다 <em class="cyan">tracepoint</em> 에서 프로그램이 돈다.',
	],
	[
		51.3,
		56.3,
		'처음 보는 PID(Process ID) 는 map 에 넣고, 이미 있으면 1 을 더한다. 숫자는 커널 안의 <em class="cyan">map</em> 에 쌓인다.',
	],
	[
		56.3,
		61.9,
		'사용자 공간 도구는 <em class="blue">bpf()</em> 로 map 을 읽어 표로 보여&nbsp;준다. 대상 프로세스는 그대로 둔다.',
	],
	[
		61.9,
		65.8,
		'hook 은 더 있다. 커널 함수, 네트워크 경로, <em class="cyan">보안 검사</em> 지점에도 붙는다.',
	],
	[
		65.8,
		70.2,
		'같은 방식으로 관측, 네트워크, 보안 도구를 만든다. 이번 예는 <em class="blue">bpftrace</em> 한 줄로도 된다.',
	],
	[
		70.2,
		74.7,
		'eBPF 는 커널을 고치지 않고도 커널 안에서 <em class="green">안전하고 빠르게</em> 기능을 더한다.',
	],
	[
		74.7,
		DURATION + 1,
		'다만 verifier 제약과 커널 버전 차이를 감안해야 하고, 로드에는 <em class="red">권한</em>이 필요하다.',
	],
].map(([start, end, html]) => ({ start, end, html }));

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 자막 핵심어 · 글자색과 같은 뜻으로 골랐다: blue 는 사용자 공간의 입력 · 요청, cyan 은 hook · 경로 · map.
// accent 와 상태 색(green · red · yellow)은 종류 색으로 쓰지 않고 강조될 때의 색으로만 쓴다.
// 고치지 않는 커널 코드는 주인공이 아니라 회색(dim)이고, verifier 도 상태 색으로 자주 바뀌어서 회색이다.
// 뜻 없는 색 가운데 indigo 는 blue(user space)와, pink 는 violet 과, orange 는 accent 강조와 헷갈려 쓰지 않는다
const KIND = {
	user: "blue", // user space 에 있는 것: 프로세스, 내가 만든 파일(.c · .o), 내가 치는 명령, map 을 읽는 도구
	path: "cyan", // 커널 안에서 이벤트가 지나는 hook(tracepoint)과 값이 쌓이는 map
	prog: "violet", // 커널에 올린 eBPF 프로그램. 지금 움직일 때는 accent 로 강조한다
	kernel: "dim", // 고치지 않는 커널 코드(하위 시스템)와 verifier
	cell: "dim", // 줄지어 나오는 칸 (레지스터 대응)
};
// 종류 색 class. 회색은 kit 의 기본값이라 class 가 없다
const kindCls = (kind) => (kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`);

// ───────── 배치 도구 ─────────

// 상자 폭은 안에 들어갈 글자 수로 정한다. kit 코드 창 fit 과 같은 방식이다: 라틴은 Fira Code 의 0.6em,
// 한글 · 전각은 1em. 재지 않고 세므로 웹폰트가 오기 전후로 배치가 같다
const WIDE_CHAR = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const textW = (s, size) => {
	let em = 0;
	for (const ch of s) em += WIDE_CHAR.test(ch) ? 1 : 0.6;
	return em * size;
};

const TP_TEXT = "syscalls/sys_enter_openat";
// 01 의 2×2 는 두 줄의 폭이 같도록 짝짓는다 (VFS + network stack, scheduler + drivers)
const SUBSYS = ["VFS", "network stack", "scheduler", "drivers"];
// 01 의 2×2 아래 한 줄. 칩 옆에 풀이를 붙이면 2×2 가 오른쪽 칸을 넘친다 (05 의 한 줄 칩에서는 숨긴다)
const SUBSYS_NOTE = "VFS(Virtual File System)";
const MAP_HEAD = `${"pid".padEnd(6)}${"count".padStart(6)}`;
const OPEN_HEAD = `${"PID".padEnd(7)}${"COMM".padEnd(10)}${"OPENS".padStart(7)}`;
// 01 질문의 첫 줄. 질문 폭을 이 줄에 맞춘다
const QUESTION_LINE1 = "어떤 프로세스가 파일을";
// 이벤트가 tracepoint 에 닿는 x (tracepoint 폭에 대한 비율). 상자 제목("tracepoint")을 비킨 오른쪽 절반이다
const DOT_TO = [0.4, 0.65, 0.9];
const EVT_LABEL_PAD = 6; // 01 의 openat() 라벨 좌우 여백 (stage.css 의 .eb-evt-label 과 같다)
// 05 맨 아래 주석. main 가운데에 놓으려고 폭을 잰다
const NOTE_RUN =
	"PID · 횟수는 예시 값 · COMM 은 도구가 /proc/<pid>/comm 에서 읽는다";

const PROC_Y = 36; // 05 의 프로세스 top. 01 은 장면 안에서 세로 가운데에 놓는다
const PROC_H = 90;
const BOX_H = 84; // tracepoint · eBPF 상자
const ROW_H = 48; // map · opencount 표의 줄 높이. 05 의 표 · tracepoint 줄이 main 높이를 채우는 값
const TABLE_TOP = 16; // 표 머리줄의 top. 상자 제목이 윗선에 얹히므로 그 아래 절반만큼 띄운다
const DOT = 12;
const TOP_H = 52; // 02 · 03 위 줄(파이프라인 · 로드)의 칩 높이
const ARROW_Y = 36; // 위 줄 화살표. 글자는 그 위에 얹는다
const COL_GAP = 20; // 나란히 놓는 상자 사이
const LABEL_H = 28; // user space · kernel · 주석 한 줄

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;
const pct = (x) => `${num(x * 100)}%`;
const lines0 = (src) =>
	src == null ? null : (Array.isArray(src) ? src : [src]).map((n) => n - 1);
// [시각, 값] 표에서 t 의 값. 표는 시각 순서다
const valueAt = (list, t, init) => {
	let v = init;
	for (const [at, value] of list) if (t >= at) v = value;
	return v;
};
const timesOf = (list) => list.map(([at]) => at);

export function createStage(mountEl) {
	mountEl.classList.add("ebpf");
	const theme = readTheme();
	const M = theme.motion;

	const frame = createFrame(mountEl, {
		command: "explain ebpf",
		title: "eBPF",
		side: true,
		// t=0 에 빈 코드 창을 두지 않는다. 코드를 치기 시작할 때(TL.typeStart) 함께 들어온다
		sideAt: 0.95,
	});
	const main = frame.main;

	// ───────── main 배치 (main 안 좌표, px). main 크기는 kit 의 frameLayout 에서 읽는다 ─────────

	const { w: W, h: H } = frame.layout.main;
	const SMALL = theme.size.small;
	const BODY = theme.size.body;
	const { border: BD, panePad: PANE_PAD, boxPadX: PAD_X } = theme.space;
	const PAD_Y = theme.space.boxPadY;
	// 요소 상자(xk-box)는 테두리가 BOX.grow 만큼 굵고 안쪽 여백이 그만큼 줄어든다 (stage.css 의 --xk-box-pad-thick).
	// 테두리 + 여백의 합(바깥선에서 글자까지)은 얇은 테두리 때와 같아서, 아래의 크기 식(fitW · CHIP_H · titledH ·
	// TABLE_H)은 요소 상자와 kit 창(xk-pane)에 같이 쓴다. 상자 안쪽 좌표만 BOX.grow 를 뺀다 (ROW_TOP)
	const BOX = theme.box;
	// 제목이 윗선에 얹힌 상자의 위쪽 안 여백 (kit.css 의 xk-pane 과 같은 식)
	const PANE_TOP = Math.max(PANE_PAD, (SMALL * theme.leading) / 2 + BD);
	// 글자 폭 + 좌우 여백 + 테두리
	const fitW = (w, pad = PAD_X) => Math.ceil(w + 2 * pad + 2 * BD);
	const maxW = (list, size) => Math.max(...list.map((s) => textW(s, size)));
	const GAP = theme.space.gap;
	const CHIP_H = Math.ceil(SMALL * theme.leading + 2 * PAD_Y + 2 * BD);
	// 제목을 윗선에 얹은 작은 상자의 높이: 제목 자리 + 내용 + 아래 여백 + 테두리
	const titledH = (h) => Math.ceil(PANE_TOP + h + PAD_Y + 2 * BD);

	// 01 · 05 공통 크기
	const PROC_W = fitW(
		Math.max(
			maxW(
				PROCS.map((p) => p.name),
				BODY,
			),
			maxW(
				PROCS.map((p) => `PID ${p.pid}`),
				SMALL,
			),
		),
	);
	const TP_W = fitW(textW(TP_TEXT, BODY), PANE_PAD);
	const PROG_W = fitW(textW("count_open", BODY), PANE_PAD);
	const TABLE_H = Math.ceil(TABLE_TOP + 4 * ROW_H + PAD_Y + 2 * BD);
	// 표 줄의 top 은 상자 안쪽(테두리 안) 좌표라 굵어진 테두리만큼 뺀다. 바깥선 기준으로는 TABLE_TOP 그대로다
	const ROW_TOP = TABLE_TOP - BOX.grow;
	const MAP_W = fitW(textW(MAP_HEAD, BODY));
	const OPEN_W = fitW(textW(OPEN_HEAD, BODY));

	// 01: 왼쪽은 프로세스 → (openat) → tracepoint ← hook 자리, 오른쪽은 질문 · 주석 위, 고치지 않는 커널 코드 아래.
	// 프로그램 상자는 프로세스 옆에서 나타나 syscall 선을 지나 hook 자리로 내려가고, 지나온 길이 점선으로 남는다
	const L1 = (() => {
		// 프로세스 셋은 tracepoint 폭에 맞춰 놓는다. 이벤트 화살표가 프로세스에서 tracepoint 로 곧게 내려간다
		const procGap = (TP_W - 3 * PROC_W) / 2;
		const procX = [0, 1, 2].map((i) => i * (PROC_W + procGap));
		// 고치지 않는 커널 코드: 본문 크기 칩 두 개씩 두 줄. 상자 폭은 긴 줄에 맞춘다
		const bodyChipW = (t) => fitW(textW(t, BODY));
		const bodyChipH = Math.ceil(BODY * theme.leading + 2 * PAD_Y + 2 * BD);
		const subsysW = fitW(
			Math.max(
				bodyChipW(SUBSYS[0]) + GAP + bodyChipW(SUBSYS[1]),
				bodyChipW(SUBSYS[2]) + GAP + bodyChipW(SUBSYS[3]),
				textW(SUBSYS_NOTE, SMALL),
			),
		);
		// 칩 두 줄 + VFS 풀이 한 줄 (stage.css 의 .eb-subsys-note 줄 높이)
		const subsysH = titledH(2 * bodyChipH + 2 * GAP + SMALL * theme.leading);
		// 상자 제목이 윗선 위로 나오는 높이
		const titleOver = (SMALL * theme.leading) / 2;
		// hook 자리는 tracepoint 바로 오른쪽에 붙는다
		const prog = { x: TP_W + 24, w: PROG_W, h: BOX_H };
		const syscallLabelX = prog.x + prog.w + 60;
		const qW = Math.ceil(textW(QUESTION_LINE1, BODY)) + 4;
		const qH = SMALL * 1.6 + 2 * BODY * theme.leading;
		// 오른쪽 칸(질문 · 주석, syscall 선, 고치지 않는 커널 코드)의 세로 빈자리를 넷으로 고르게 나눈다.
		// 맨 위는 "예시 질문" 라벨이 짧아 그 오른쪽이 질문 첫 줄까지 비므로, 첫 줄 글자 top 까지를 한 칸으로 센다
		const qInset = SMALL * 1.6 + (BODY * theme.leading - BODY) / 2;
		const g = (H - (qH + GAP + LABEL_H) - (titleOver + subsysH) + qInset) / 4;
		const questionY = g - qInset;
		const noteY = questionY + qH + GAP;
		const syscallY = noteY + LABEL_H + g;
		const subsysY = syscallY + g + titleOver;
		// tracepoint · hook 자리는 고치지 않는 커널 코드와 바닥을 맞춘다
		const boxY = subsysY + subsysH - BOX_H;
		prog.y = boxY;
		// 이벤트 화살표: 프로세스 가운데에서 tracepoint 윗선으로. 05 의 점과 같은 곳(제목을 비킨 오른쪽)에 닿는다
		const evtFrom = procX.map((x) => x + PROC_W / 2);
		const evtTo = DOT_TO.map((f) => f * TP_W);
		return {
			procX,
			procY: PROC_Y,
			tp: { x: 0, y: boxY, w: TP_W, h: BOX_H },
			prog,
			fly: { x: prog.x, y: PROC_Y },
			trailX: prog.x + prog.w / 2,
			evtFrom,
			evtTo,
			// 질문 · 주석은 syscall 라벨과 같은 x 에서 시작한다
			question: { x: syscallLabelX, y: questionY, w: qW },
			noteX: syscallLabelX,
			noteY,
			syscallY,
			kernelY: syscallY + 14,
			syscallLabelX,
			// 고치지 않는 커널 코드도 질문 · 주석과 같은 x 에서 시작한다.
			// 프로그램이 지나온 길과 이 상자 사이가 벌어지지 않는다
			subsys: {
				x: syscallLabelX,
				y: subsysY,
				w: subsysW,
				h: subsysH,
				cls: `${kindCls(KIND.kernel)} eb-box eb-subsys is-grid`,
			},
		};
	})();

	// 05: 위는 프로세스와 opencount 표, 아래는 tracepoint → eBPF → map. map 을 읽는 화살표가 위로 간다
	const L5 = (() => {
		const gap = (W - TP_W - PROG_W - MAP_W) / 2;
		const open = { x: W - OPEN_W, y: 0, w: OPEN_W, h: TABLE_H };
		const syscallY = open.h + 22;
		const kernelY = syscallY + 14;
		const rowY = kernelY + 50;
		const prog = { x: TP_W + gap, y: rowY, w: PROG_W, h: BOX_H };
		const map = { x: W - MAP_W, y: rowY, w: MAP_W, h: TABLE_H };
		// 프로세스를 opencount 표 왼쪽까지 퍼뜨린다
		const step = (open.x - 100 - PROC_W) / 2;
		const mapBottom = map.y + map.h;
		return {
			procX: [0, step, 2 * step],
			tp: { x: 0, y: rowY, w: TP_W, h: BOX_H },
			prog,
			map,
			open,
			syscallY,
			kernelY,
			syscallLabelX: prog.x,
			// 고치지 않는 커널 코드는 tracepoint · eBPF 아래 한 줄로, map 바닥에 맞춘다
			subsys: {
				x: 0,
				y: mapBottom - titledH(CHIP_H),
				w: prog.x + prog.w,
				h: titledH(CHIP_H),
				cls: `${kindCls(KIND.kernel)} eb-box eb-subsys`,
			},
			// 프로세스는 syscall 선과의 사이가 main 15% 보다 좁게 내려 놓는다
			procY: syscallY - PROC_H - Math.floor(H * 0.14),
			noteY: mapBottom + (H - mapBottom - LABEL_H) / 2,
			// 주석은 가운데에 두어 map 아래 오른쪽과 고치지 않는 커널 코드 아래 왼쪽이 고르게 빈다
			noteX: (W - textW(NOTE_RUN, SMALL)) / 2,
			// 이벤트 점이 tracepoint 에 닿는 x. 상자 제목("tracepoint")을 피해 오른쪽 절반에 떨어진다
			dotTo: DOT_TO.map((f) => f * TP_W),
			// map 을 읽는 화살표 x. map 제목을 가로지르지 않게 오른쪽 빈 테두리에서 올라간다
			readX: map.x + map.w - 18,
		};
	})();

	// 02 · 03: 위 줄(칩 · 화살표 · 칩), 왼쪽 bytecode 목록, 오른쪽 상자
	const CHIP_GAP = theme.space.gap * 1.5;
	const LIST_Y = TOP_H + 24;
	const LIST_H = H - LIST_Y;
	const regRoleW = maxW(
		REGISTERS.flatMap((r) => [r.text, r.sub ?? ""]),
		SMALL,
	);
	// 레지스터 상자: 이름(3ch) · 묶음 괄호 · 역할
	const regContentW = textW("r10", SMALL) + 6 + 2 * 12 + regRoleW;
	// 검사 상자: 항목 + 오른쪽 끝의 결과(ok · fail), 또는 R0 타입
	const checkContentW = Math.max(
		maxW(
			CHECKS.map((c) => c.text),
			BODY,
		) +
			2 * GAP +
			textW("fail", BODY),
		textW("map_value_or_null", BODY),
	);
	const RIGHT_W = fitW(Math.max(regContentW, checkContentW), PANE_PAD);
	const LIST_W = W - RIGHT_W - COL_GAP;
	const RIGHT_X = LIST_W + COL_GAP;
	// 목록 12줄(초안 11줄 + 거절 메시지, 고친 코드 12줄)이 상자 높이를 채우는 줄 높이
	const LIST_ROW = Math.floor((LIST_H - 2 * BD - PANE_TOP - PANE_PAD) / 12);
	// 레지스터 11줄 + r10 보충 한 줄 + 합계 2줄 + 구분선이 상자를 채우는 줄 높이
	const regGridRows = REGISTERS.reduce(
		(n, r) => n + r.names.length + (r.sub ? 1 : 0),
		0,
	);
	const SEP_H = 2 * GAP + BD;
	const REG_ROW = Math.floor(
		(LIST_H - 2 * BD - PANE_TOP - PANE_PAD - SEP_H) / (regGridRows + 2),
	);
	// 검사 상자 줄 높이. 목록 높이에 맞추되 듬성해 보이지 않게 상한을 둔다
	const CHECK_ROW = Math.min(
		52,
		Math.floor(
			(LIST_H -
				2 * BD -
				PANE_TOP -
				PANE_PAD -
				SEP_H -
				SMALL * theme.leading -
				34) /
				(CHECKS.length + 2),
		),
	);

	// 04: JIT 표 상자, 레지스터 대응 상자, 주석 두 줄
	const JIT_HEAD = 36;
	const JIT_RIGHT = Math.ceil(
		maxW(
			JIT_PAIRS.map((p) => p.x86),
			SMALL,
		),
	);
	const JIT_LEFT = W - 2 * BD - 2 * PANE_PAD - JIT_RIGHT - 32;
	const REGMAP_H =
		PANE_TOP +
		Math.ceil(BODY * theme.leading + 2 * PAD_Y + 2 * BD) +
		PANE_PAD +
		2 * BD;
	const JIT_NOTE_H = 2 * SMALL * theme.leading;
	const JIT_FIXED = 2 * BD + PANE_TOP + PANE_PAD + JIT_HEAD;
	// 주석은 레지스터 대응 바로 밑에 gap 만큼만 띄운다. 주석 오른쪽은 비어 있으므로
	// 이 사이를 넓히면 그 빈 칸이 main 의 15% 를 넘는다
	const PAIR_ROW = Math.floor(
		(H - JIT_FIXED - REGMAP_H - JIT_NOTE_H - 24 - GAP - M.rise) /
			JIT_PAIRS.length,
	);
	const JIT_H = JIT_FIXED + PAIR_ROW * JIT_PAIRS.length;
	const REGMAP_Y = JIT_H + 24;
	// 주석은 main 바닥에 붙인다. 줄 높이를 정수로 내린 나머지는 레지스터 대응과 주석 사이로 간다
	// 등장할 때 아래에서 올라오므로(rise) 그만큼 main 바닥에서 띄운다
	const JIT_NOTE_Y = H - JIT_NOTE_H - M.rise;

	// 06: hook 표, 도구 줄, bpftrace 한 줄과 출력
	const ONE_LINES = 1 + PROCS.length;
	const ONE_H =
		2 * BD + PANE_TOP + PANE_PAD + ONE_LINES * SMALL * theme.leadingCode;
	const ONE_Y = H - ONE_H;
	const ONE_W = fitW(textW(`❯ ${BPFTRACE}`, SMALL), PANE_PAD);
	const TOOLS_Y = ONE_Y - 24 - SMALL * theme.leading;
	const HOOK_HEAD = 40;
	const HOOK_ROW = Math.floor((TOOLS_Y - 20 - HOOK_HEAD) / HOOKS.length);

	const box = (parent, cls, x, y, w, h) => {
		const el = node(parent, "div", cls);
		el.style.left = px(x);
		el.style.top = px(y);
		if (w != null) el.style.width = px(w);
		if (h != null) el.style.height = px(h);
		return el;
	};
	const paneTitle = (el, text) => node(el, "div", "xk-pane-title", text);
	const layer = () => node(main, "div", "eb-layer");
	// 01 과 05 에서 자리가 다른 요소는 seek 마다 그 장면의 자리를 넣는다
	const at = (el, x, y) => {
		put(el, "left", px(x));
		put(el, "top", px(y));
	};

	// ───────── 미리 계산: 이벤트 (05) ─────────

	const events = buildEvents(TL.events).map((e) => {
		const arrive = e.at + TL.fall;
		return { ...e, arrive, runAt: arrive + 0.06, mapAt: arrive + 0.18 };
	});
	const lastMapAt = events[events.length - 1].mapAt;
	// map 에 들어간 순서 (처음 이벤트 순)
	const insertOrder = [];
	for (const e of events) if (e.isNew) insertOrder.push(e.proc);
	const insertAt = PROCS.map(
		(_, p) => events.find((e) => e.proc === p && e.isNew).mapAt,
	);
	const mapAts = PROCS.map((_, p) =>
		events.filter((e) => e.proc === p).map((e) => e.mapAt),
	);
	const emitAts = PROCS.map((_, p) =>
		events.filter((e) => e.proc === p).map((e) => e.at),
	);
	const arriveAts = events.map((e) => e.arrive);
	const runAts = events.map((e) => e.runAt);
	const allMapAts = events.map((e) => e.mapAt);
	const finalCounts = PROCS.map((_, p) => mapAts[p].length);
	const openOrder = PROCS.map((_, p) => p).sort(
		(a, b) => finalCounts[b] - finalCounts[a],
	);

	// ───────── 미리 계산: verifier 경로 (03) ─────────

	const walk1 = LIST_DRAFT.slice(0, 9).map((_, k) => ({
		row: k,
		at: TL.walk1 + k * TL.gap1,
	}));
	const failRow = 8;
	const failAt = walk1[failRow].at + 0.3;

	// 고친 코드: 경로 1 (R0 != 0) 을 끝까지 간 뒤, 분기점으로 돌아와 경로 2 (R0 == 0)
	const PATH1 = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11];
	const PATH2 = [5, 8, 9, 10, 11];
	const walk2 = [];
	let clock = TL.walk2;
	for (const row of PATH1) {
		walk2.push({ row, at: clock, path: 1 });
		clock += TL.gap2;
	}
	clock += TL.pathPause;
	for (const row of PATH2) {
		walk2.push({ row, at: clock, path: 2 });
		clock += TL.gap2;
	}
	const passAt = clock + 0.05;
	const at2 = (row, path) =>
		walk2.find((w) => w.row === row && w.path === path).at;
	const branch1 = at2(5, 1);
	const branch2 = at2(5, 2);
	const exit1 = at2(11, 1);
	const exit2 = at2(11, 2);
	const R = 0.15; // 줄에 닿고 결과가 보이기까지

	// 검사 항목의 상태: wait | ok | half | fail
	const checkSched = {
		helper: [
			[walk1[0].at + R, "ok"],
			[TL.load2, "wait"],
			[walk2[0].at + R, "ok"],
		],
		stack: [
			[walk1[2].at + R, "ok"],
			[TL.load2, "wait"],
			[walk2[2].at + R, "ok"],
		],
		null: [
			[failAt, "fail"],
			[TL.load2, "wait"],
			[branch1 + R, "ok"],
		],
		mem: [
			[TL.load2, "wait"],
			[at2(6, 1) + R, "ok"],
		],
		exit: [
			[exit1 + R, "half"],
			[exit2 + R, "ok"],
		],
	};
	const checkFlash = Object.fromEntries(
		Object.entries(checkSched).map(([k, list]) => [
			k,
			list.filter(([, v]) => v !== "wait").map(([at]) => at),
		]),
	);
	const r0Sched = [
		[walk1[6].at + R, ["map_value_or_null", ""]],
		[failAt, ["map_value_or_null", "bad"]],
		[TL.load2, ["-", ""]],
		[at2(4, 1) + R, ["map_value_or_null", ""]],
		[branch1 + R, ["map_value", "good"]],
		[branch2 + R, ["0 (NULL)", ""]],
	];
	const pathSched = [
		// 처음 코드에는 갈라지는 명령이 없다
		[TL.walk1, "분기 없음 · 경로 1개"],
		[TL.load2, ""],
		[branch1, "경로 1 · R0 != 0"],
		[branch2, "경로 2 · R0 == 0"],
		[passAt, "모든 경로가 exit"],
	];
	const verdictSched = [
		[TL.walk1, ["검사 중", ""]],
		[failAt, ["거절", "bad"]],
		[TL.load2, ["검사 중", ""]],
		[passAt, ["통과", "good"]],
	];
	const resultSched = [
		[failAt, [" → EACCES", "bad"]],
		[TL.load2, ["", ""]],
		[passAt, [" → prog fd", "good"]],
	];

	// ───────── 미리 계산: 강조 줄 시각표 ─────────

	// bytecode 목록에서 강조할 줄
	const regSched = [
		[TL.hlR0, "r0"],
		[TL.hlArgs, "args"],
		[TL.hlFp, "fp"],
		[S.verify, null],
	];
	const REG_ROWS = { r0: [0, 1], args: [3, 4, 5, 6], fp: [2, 3] };
	const draftHl = [
		...regSched.map(([at, id]) => [at, id ? REG_ROWS[id] : null]),
		...walk1.map((w) => [w.at, [w.row]]),
	];
	const finalHl = [...walk2.map((w) => [w.at, [w.row]]), [passAt, null]];

	// 오른쪽 코드 창에서 강조할 줄. 같은 시각에 두 번 바뀌지 않게 시각 순서로 쌓는다
	const codeHl = [];
	const hl = (at, src) => codeHl.push([at, lines0(src)]);
	LIST_DRAFT.forEach((row, k) => {
		hl(TL.rowsIn + k * TL.rowGap, row.src);
	});
	hl(TL.hlR0, SRC.pidTgid);
	hl(TL.hlArgs, SRC.lookup);
	hl(TL.hlFp, SRC.shift);
	hl(S.verify, null);
	for (const w of walk1) hl(w.at, LIST_DRAFT[w.row].src);
	codeHl.push([TL.fix, FIX_LINES]);
	for (const w of walk2) hl(w.at, LIST_FINAL[w.row].src);
	hl(passAt, null);
	JIT_PAIRS.forEach((p, i) => {
		hl(TL.pairIn + i * TL.pairGap, p.src);
	});
	hl(TL.regMapIn, null);
	// 05: 처음 넷은 lookup → (update | add) 를 따라가고, 몰아치는 동안은 add 줄에 머문다
	for (const e of events) {
		if (e.slow) {
			hl(e.runAt, SRC.lookup);
			hl(e.mapAt, e.isNew ? SRC.update : SRC.add);
		}
	}
	hl(events.find((e) => !e.slow).runAt, SRC.add);
	hl(lastMapAt + 0.5, null);
	const codeHlAt = codeHl.filter(([, v]) => v).map(([at]) => at);

	// ───────── DOM: 01 · 05 두 층 ─────────

	const sys = layer();
	const userLabel = box(sys, "eb-band-label", 0, L1.procY - LABEL_H - 8);
	userLabel.textContent = "user space";
	const procs = PROCS.map((p, i) => {
		const el = box(
			sys,
			`${kindCls(KIND.user)} eb-box eb-proc`,
			L1.procX[i],
			L1.procY,
			PROC_W,
			PROC_H,
		);
		node(el, "div", "eb-proc-name", p.name);
		node(el, "div", "eb-proc-pid", `PID ${p.pid}`);
		return el;
	});
	const question = box(
		sys,
		"eb-question",
		L1.question.x,
		L1.question.y,
		L1.question.w,
	);
	node(question, "div", "eb-question-label", "예시 질문");
	node(
		question,
		"div",
		"eb-question-text",
		"어떤 프로세스가 파일을 가장 많이 열까?",
	);
	const syscallLine = box(sys, "eb-syscall", 0, L1.syscallY, W);
	const syscallLabel = box(
		sys,
		"eb-syscall-label",
		L1.syscallLabelX,
		L1.syscallY - 13,
	);
	syscallLabel.textContent = "syscall";
	const kernelLabel = box(sys, "eb-band-label", 0, L1.kernelY);
	kernelLabel.textContent = "kernel";

	const tpBox = box(
		sys,
		`${kindCls(KIND.path)} eb-box eb-tp`,
		0,
		L1.tp.y,
		TP_W,
		BOX_H,
	);
	paneTitle(tpBox, "tracepoint");
	node(tpBox, "div", "eb-box-main", TP_TEXT);
	// 01 에서 프로그램이 사용자 공간에서 hook 자리까지 지나온 길. 상자 밑에 깔려 상자가 지나간 만큼만 보인다
	const trail = box(
		sys,
		"eb-trail",
		L1.trailX,
		L1.procY,
		null,
		L1.prog.y - L1.procY,
	);
	const slot = box(sys, "eb-slot", L1.prog.x, L1.prog.y, PROG_W, BOX_H);
	node(slot, "div", "eb-slot-text", "hook");
	const progBox = box(
		sys,
		`${kindCls(KIND.prog)} eb-box eb-prog`,
		L1.prog.x,
		L1.prog.y,
		PROG_W,
		BOX_H,
	);
	paneTitle(progBox, "eBPF");
	node(progBox, "div", "eb-box-main", "count_open");

	const subsys = box(
		sys,
		L1.subsys.cls,
		L1.subsys.x,
		L1.subsys.y,
		L1.subsys.w,
		L1.subsys.h,
	);
	paneTitle(subsys, "고치지 않는 커널 코드");
	for (const name of SUBSYS) {
		node(subsys, "span", `${kindCls(KIND.kernel)} eb-chip`, name);
	}
	node(subsys, "div", "eb-subsys-note", SUBSYS_NOTE);

	const connY = L5.tp.y + BOX_H / 2;
	const connTp = box(sys, "eb-conn", TP_W, connY, L5.prog.x - TP_W);
	const connMap = box(
		sys,
		"eb-conn",
		L5.prog.x + PROG_W,
		connY,
		L5.map.x - L5.prog.x - PROG_W,
	);
	// map 은 늘 평소 모양이라 종류 색 class 만 붙인다 (t 에 따라 바뀌는 상자는 seek 에서 putBox 로 쓴다)
	const mapBox = box(
		sys,
		`${kindCls(KIND.path)} eb-box eb-map`,
		L5.map.x,
		L5.map.y,
		L5.map.w,
		L5.map.h,
	);
	paneTitle(mapBox, "map: counts");
	const mapHead = node(mapBox, "div", "eb-table-row eb-table-head");
	mapHead.textContent = MAP_HEAD;
	const mapRows = PROCS.map((p) => {
		const row = node(mapBox, "div", "eb-table-row");
		const key = node(row, "span", "eb-cell", String(p.pid).padEnd(6));
		const val = node(row, "span", "eb-cell eb-val");
		return { row, key, val };
	});
	const openBottom = L5.open.y + L5.open.h;
	const readConn = box(
		sys,
		"eb-vconn",
		L5.readX,
		openBottom,
		null,
		L5.map.y - openBottom,
	);
	const READ_LABEL_W = 228;
	const readLabel = box(
		sys,
		"eb-conn-label eb-read-label",
		L5.readX - 12 - READ_LABEL_W,
		L5.kernelY,
		READ_LABEL_W,
	);
	readLabel.textContent = "bpf() 로 map 읽기";
	const openBox = box(
		sys,
		`${kindCls(KIND.user)} eb-box eb-open`,
		L5.open.x,
		L5.open.y,
		L5.open.w,
		L5.open.h,
	);
	paneTitle(openBox, "❯ sudo ./opencount");
	const openHead = node(openBox, "div", "eb-table-row eb-table-head");
	openHead.textContent = OPEN_HEAD;
	const openRows = openOrder.map((p, i) => {
		const row = node(openBox, "div", "eb-table-row");
		row.style.top = px(ROW_TOP + ROW_H * (i + 1));
		row.textContent = `${String(PROCS[p].pid).padEnd(7)}${PROCS[p].name.padEnd(10)}${String(finalCounts[p]).padStart(7)}`;
		return row;
	});
	const dots = events.map(() => {
		const dot = node(sys, "div", "eb-dot");
		dot.style.width = px(DOT);
		dot.style.height = px(DOT);
		dot.style.boxShadow = glowShadow("cyan", "sm", 1);
		return dot;
	});
	// 01 주석은 프로세스 바로 아래, 05 주석은 맨 아래 한 줄
	const note = box(sys, "eb-note", L1.noteX, L1.noteY);
	// 01: 프로세스가 openat() 을 부르면 tracepoint 에 닿는다 (05 에서는 점이 같은 곳으로 떨어진다).
	// 세로 화살표를 위 끝을 축으로 돌려 비스듬히 놓는다. 회전은 만들 때 한 번만 넣는다
	const evtTop = PROC_Y + PROC_H;
	const evtDy = L1.tp.y - evtTop;
	const evtArrows = L1.evtFrom.map((x, i) => {
		const dx = L1.evtTo[i] - x;
		const el = box(sys, "eb-evt", x, evtTop, null, Math.hypot(dx, evtDy));
		el.style.transform = `rotate(${num((-Math.atan2(dx, evtDy) * 180) / Math.PI)}deg)`;
		return el;
	});
	// 라벨은 첫째 · 둘째 화살표가 syscall 선을 지나는 두 곳 사이에 얹는다 (내려오는 프로그램 상자 길을 비킨다)
	const evtCross = [0, 1].map((i) =>
		lerp(L1.evtFrom[i], L1.evtTo[i], (L1.syscallY - evtTop) / evtDy),
	);
	const EVT_LABEL_W = textW("openat()", SMALL) + 2 * EVT_LABEL_PAD;
	const evtLabel = box(
		sys,
		"eb-syscall-label eb-evt-label",
		(evtCross[0] + evtCross[1] - EVT_LABEL_W) / 2,
		L1.syscallY - 13,
	);
	evtLabel.textContent = "openat()";
	note.textContent = "프로세스 이름 · PID 는 예시 값";
	const note2 = box(sys, "eb-note", L5.noteX, L5.noteY);
	note2.textContent = NOTE_RUN;

	// ───────── DOM: 02 파이프라인 ─────────

	// 위 줄: 칩은 글자 폭에 맞추고, 화살표가 그 사이를 채운다. 칩의 종류 색은 왼쪽 · 오른쪽을 따로 받는다
	const topRow = (parent, leftW, rightW, leftKind, rightKind) => ({
		left: box(
			parent,
			`${kindCls(leftKind)} eb-box eb-chip-box`,
			0,
			0,
			leftW,
			TOP_H,
		),
		arrow: box(parent, "eb-conn", leftW + 16, ARROW_Y, W - rightW - leftW - 32),
		label: box(parent, "eb-conn-label", leftW + 16, 0, W - rightW - leftW - 32),
		right: box(
			parent,
			`${kindCls(rightKind)} eb-box eb-chip-box`,
			W - rightW,
			0,
			rightW,
			TOP_H,
		),
	});
	const pipe = layer();
	const pipeRow = topRow(
		pipe,
		fitW(textW("count.bpf.c", BODY)),
		fitW(textW("count.bpf.o", BODY) + CHIP_GAP + textW("BPF bytecode", SMALL)),
		KIND.user,
		KIND.user,
	);
	const srcChip = pipeRow.left;
	node(srcChip, "span", "eb-chip-main", "count.bpf.c");
	const pipeArrow = pipeRow.arrow;
	const pipeLabel = pipeRow.label;
	pipeLabel.textContent = "clang -O2 -g -target bpf";
	const objChip = pipeRow.right;
	node(objChip, "span", "eb-chip-main", "count.bpf.o");
	node(objChip, "span", "eb-chip-sub", "BPF bytecode");

	// ───────── DOM: 02 · 03 bytecode 목록 ─────────

	const lists = layer();
	lists.style.setProperty("--eb-list-row", px(LIST_ROW));
	lists.style.setProperty("--eb-reg-row", px(REG_ROW));
	function buildListing(rows, title, withError) {
		const el = box(lists, "xk-pane xk-code eb-list", 0, LIST_Y, LIST_W, LIST_H);
		// 줄 번호 칸은 그 목록의 가장 긴 번호에 맞춘다 (처음 목록 "11" 은 2ch, 고친 목록 "13–19" 는 5ch)
		const gutter = Math.max(...rows.map((r) => [...r.i].length));
		// 주석(; …) 칸: 가장 긴 주석이 상자 오른쪽 여백에 닿는 x (명령 글자 시작 기준).
		// 줄 번호와 명령 사이는 kit 코드 줄의 칸 사이(gap × 2)다
		const textAreaW =
			LIST_W -
			2 * BD -
			2 * PANE_PAD -
			textW("0".repeat(gutter), SMALL) -
			2 * GAP;
		const noteW = maxW(
			rows.filter((r) => r.note).map((r) => `; ${r.note}`),
			SMALL,
		);
		el.style.setProperty("--eb-gutter", `${gutter}ch`);
		el.style.setProperty("--eb-note-x", px(Math.floor(textAreaW - noteW - 2)));
		paneTitle(el, title);
		const body = node(el, "div", "xk-code-body");
		const linesEl = node(body, "div", "xk-code-lines");
		const rowEls = rows.map((r) => {
			const row = node(linesEl, "div", "xk-code-line");
			node(row, "span", "xk-code-no", r.i);
			const text = node(row, "span", "xk-code-text eb-asm");
			node(text, "span", "eb-asm-op", r.asm);
			if (r.note) node(text, "span", "eb-asm-note", `; ${r.note}`);
			return row;
		});
		let error = null;
		if (withError) {
			error = node(linesEl, "div", "xk-code-line eb-error");
			node(error, "span", "xk-code-no", "");
			node(error, "span", "xk-code-text", VERIFIER_ERROR);
		}
		return { el, linesEl, rowEls, error, rows };
	}
	const draftList = buildListing(
		LIST_DRAFT,
		"count.bpf.o · llvm-objdump -d --no-print-imm-hex",
		true,
	);
	const finalList = buildListing(
		LIST_FINAL,
		"고친 count.bpf.o · 같은 명령 (일부 접음)",
		false,
	);

	// 02 오른쪽: 레지스터 11개. 같은 역할은 괄호로 묶는다
	const regPane = box(lists, "xk-pane eb-side-pane", RIGHT_X, LIST_Y, RIGHT_W);
	paneTitle(regPane, "BPF 레지스터");
	const regGrid = node(regPane, "div", "eb-regs");
	let gridRow = 1;
	const regGroups = REGISTERS.map((r) => {
		const cells = [];
		const first = gridRow;
		for (const name of r.names) {
			const cell = node(regGrid, "span", "eb-reg-name", name);
			cell.style.gridRow = String(gridRow);
			cells.push({ el: cell, cls: "eb-reg-name", glow: true });
			gridRow += 1;
		}
		if (r.sub) gridRow += 1;
		const rows = `${first} / ${gridRow}`;
		if (r.names.length > 1) {
			const bracket = node(regGrid, "span", "eb-reg-bracket");
			bracket.style.gridRow = rows;
			cells.push({ el: bracket, cls: "eb-reg-bracket", glow: false });
		}
		const text = node(regGrid, "span", "eb-reg-text", r.text);
		text.style.gridRow = rows;
		if (r.sub) node(text, "span", "eb-reg-sub", r.sub);
		cells.push({ el: text, cls: "eb-reg-text", glow: true });
		return { id: r.id, cells };
	});
	node(regPane, "div", "eb-sep");
	node(regPane, "div", "eb-reg-sum", "64bit 레지스터 11개");
	const stackSum = node(regPane, "div", "eb-reg-sum", "stack 최대 512 B");

	// 03 위: 로드 줄
	const load = layer();
	// CAP_BPF · CAP_PERFMON 이 없으면 verifier 전에 EPERM 으로 끝나므로 sudo 로 띄운다
	const loadRow = topRow(
		load,
		fitW(textW("❯", BODY) + CHIP_GAP + textW("sudo ./opencount", BODY)),
		fitW(textW("verifier", BODY) + CHIP_GAP + textW("kernel", SMALL)),
		KIND.user,
		KIND.kernel,
	);
	const loaderChip = loadRow.left;
	node(loaderChip, "span", "eb-chip-prompt", "❯");
	node(loaderChip, "span", "eb-chip-main", "sudo ./opencount");
	const loadArrow = loadRow.arrow;
	const loadLabel = loadRow.label;
	node(loadLabel, "span", "", "bpf(BPF_PROG_LOAD)");
	const loadResult = node(loadLabel, "span", "eb-result");
	const verifierChip = loadRow.right;
	node(verifierChip, "span", "eb-chip-main", "verifier");
	node(verifierChip, "span", "eb-chip-sub", "kernel");

	// 03 오른쪽: 검사 항목. 높이는 내용(거절 · 통과 어느 쪽이든 같은 줄 수)에 맞춘다
	const checkPane = box(load, "xk-pane eb-side-pane", RIGHT_X, LIST_Y, RIGHT_W);
	paneTitle(checkPane, "verifier 가 보는 것");
	checkPane.style.setProperty("--eb-check-row", px(CHECK_ROW));
	// 항목은 왼쪽, 결과(ok · fail)는 오른쪽 끝에 붙여 줄이 상자 폭을 채운다
	const checkRows = CHECKS.map((c) => {
		const row = node(checkPane, "div", "eb-check");
		node(row, "span", "eb-check-text", c.text);
		const state = node(row, "span", "eb-check-state");
		return { id: c.id, row, state };
	});
	node(checkPane, "div", "eb-sep");
	node(checkPane, "div", "eb-state-label", "R0 의 타입");
	const r0Value = node(checkPane, "div", "eb-state-value");
	const pathText = node(checkPane, "div", "eb-path");
	const verdict = node(checkPane, "div", "eb-verdict");

	// ───────── DOM: 04 JIT ─────────

	const jit = layer();
	jit.style.setProperty("--eb-jit-left", px(JIT_LEFT));
	jit.style.setProperty("--eb-pair-row", px(PAIR_ROW));
	jit.style.setProperty("--eb-jit-head", px(JIT_HEAD));
	const jitPane = box(jit, "xk-pane xk-code eb-jit", 0, 0, W, JIT_H);
	paneTitle(jitPane, "x86-64 JIT 결과 예");
	const jitHead = node(jitPane, "div", "eb-pair eb-pair-head");
	node(jitHead, "span", "", "BPF bytecode");
	node(jitHead, "span", "", "x86-64 기계어");
	const pairList = node(jitPane, "div", "eb-pairs");
	const pairRows = JIT_PAIRS.map((p) => {
		const row = node(pairList, "div", "xk-code-line eb-pair");
		node(row, "span", "eb-pair-bpf", p.bpf);
		node(row, "span", "eb-pair-x86", p.x86);
		return row;
	});
	// 두 칸 사이 세로선 (상자 안 좌표: 줄의 왼쪽 여백 + 왼쪽 칸 + 칸 사이의 절반)
	const jitDivider = box(
		jitPane,
		"eb-divider",
		PANE_PAD + JIT_LEFT + 16,
		PANE_TOP + JIT_HEAD,
		null,
		PAIR_ROW * JIT_PAIRS.length,
	);
	const regMap = box(jit, "xk-pane eb-regmap", 0, REGMAP_Y, W, REGMAP_H);
	paneTitle(regMap, "레지스터 대응");
	const regMapChips = REG_MAP.map(([b, x]) => {
		const chip = node(regMap, "span", `${kindCls(KIND.cell)} eb-chip`);
		node(chip, "span", "", b);
		node(chip, "span", "eb-dim", " = ");
		node(chip, "span", "", x);
		return chip;
	});
	const jitNote = box(jit, "eb-jit-note", 0, JIT_NOTE_Y, W);
	node(
		jitNote,
		"div",
		"",
		"r1~r5 는 x86-64 의 함수 인자 레지스터와 순서가 같아, helper 를 그대로 call 한다.",
	);
	node(
		jitNote,
		"div",
		"",
		"arm64 같은 다른 CPU 에도 JIT 이 있고, JIT 이 없으면 interpreter 가 실행한다.",
	);

	// ───────── DOM: 06 hook 표 ─────────

	const hooks = layer();
	hooks.style.setProperty("--eb-hook-row", px(HOOK_ROW));
	const hookHead = box(hooks, "eb-hook-row eb-hook-head", 0, 0, W);
	node(hookHead, "span", "eb-hook-name", "hook");
	node(hookHead, "span", "eb-hook-where", "붙는 곳");
	node(hookHead, "span", "eb-hook-use", "쓰임");
	const hookRows = HOOKS.map((h, i) => {
		const glossed = Boolean(h.full || h.whereFull);
		const row = box(
			hooks,
			`eb-hook-row${h.current ? " is-current" : ""}${glossed ? " has-gloss" : ""}`,
			0,
			HOOK_HEAD + i * HOOK_ROW,
			W,
		);
		// 약자 풀이는 그 칸의 본문 아래 한 줄에 작게 붙인다. hook 이름 칸은 "(풀이)" 만 쓴다
		const name = node(row, "span", "eb-hook-name", h.hook);
		if (h.full) node(name, "span", "eb-hook-gloss", `(${h.full})`);
		const where = node(row, "span", "eb-hook-where", h.where);
		if (h.whereFull) node(where, "span", "eb-hook-gloss", h.whereFull);
		const use = node(row, "span", "eb-hook-use", h.use);
		const mark = h.current
			? node(use, "span", "eb-hook-mark xk-glow", " ← 이번 예")
			: null;
		return { row, mark };
	});
	const tools = box(hooks, "eb-tools", 0, TOOLS_Y, W);
	const toolEls = TOOLS.map(([domain, names]) => {
		const el = node(tools, "span", "eb-tool");
		node(el, "span", "eb-dim", domain);
		node(el, "span", "", ` ${names}`);
		return el;
	});
	const oneLiner = box(hooks, "xk-pane eb-oneliner", 0, ONE_Y, ONE_W, ONE_H);
	paneTitle(oneLiner, "같은 집계를 프로세스 이름별로, 한 줄로 · 출력은 예시");
	const oneLinerText = node(oneLiner, "div", "eb-oneliner-text");
	node(oneLinerText, "span", "eb-chip-prompt", "❯ ");
	node(oneLinerText, "span", "", BPFTRACE);
	// Ctrl-C 로 멈추면 bpftrace 가 map 을 값이 작은 것부터 찍는다. 횟수는 05 의 예시 값과 같다
	const oneLinerOut = [...openOrder]
		.reverse()
		.map((p) =>
			node(
				oneLiner,
				"div",
				"eb-oneliner-out",
				`@[${PROCS[p].name}]: ${finalCounts[p]}`,
			),
		);

	// ───────── DOM: 07 정리 ─────────

	const recap = layer();
	// 장점과 한계를 두 칸에 나란히 놓는다
	// 항목이 아래에서 올라오며 등장하므로(rise) 그만큼 main 바닥에서 띄운다
	const recapList = box(recap, "eb-recap", 0, 0, W, H - M.rise);
	const recapItems = [];
	const recapMarks = [];
	for (const group of RECAP) {
		const col = node(recapList, "div", "eb-recap-group");
		recapItems.push(node(col, "div", "eb-recap-title", group.title));
		for (const text of group.items) {
			const item = node(col, "div", `eb-recap-item eb-${group.tone}`);
			const mark = node(item, "span", "eb-recap-mark", group.mark);
			// [본문, 보충] 이면 보충을 본문 아래 한 줄에 dim 으로 붙인다.
			// 보충이 배열이면 조각을 띄어 쓰고, 조각 안에서는 줄을 바꾸지 않는다 (약자 풀이 한가운데에서 꺾이지 않게)
			const [body, sub] = Array.isArray(text) ? text : [text];
			const textEl = node(item, "span", "eb-recap-text", body);
			if (Array.isArray(sub)) {
				const subEl = node(textEl, "span", "eb-recap-sub");
				sub.forEach((part, k) => {
					if (k) subEl.append(" ");
					node(subEl, "span", "eb-nowrap", part);
				});
			} else if (sub) node(textEl, "span", "eb-recap-sub", sub);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}

	// ───────── DOM: side 코드 창 ─────────

	// 두 창은 글자 크기가 같아야 고치기 전후를 견주기 쉽다. fit 은 가장 긴 줄(두 코드에 같은 줄이 있다)이
	// 폭에 드는 크기로 글자를 정하므로 두 창의 글자 크기가 같고, 줄 높이만 줄 수에 맞춰 side 를 채운다
	const draftCode = createCodePane(frame.side, {
		filename: "count.bpf.c · include 생략",
		lang: "c",
		lines: CODE_DRAFT,
		maxLines: CODE_DRAFT.length,
		fit: true,
	});
	const finalCode = createCodePane(frame.side, {
		filename: "count.bpf.c · include 생략",
		lang: "c",
		lines: CODE_FINAL,
		maxLines: CODE_FINAL.length,
		fit: true,
	});

	// ───────── 미리 계산: 장면 안 시각 (그리기와 효과음 큐가 함께 쓴다) ─────────

	// 01: 이벤트 화살표가 그어지기 시작하는 시각, 프로그램 상자가 hook 자리에 꽂히는 시각
	const evtIn = TL.tpIn + 0.3;
	const flyEnd = TL.flyStart + M.move + 0.2;
	// 03: 처음 코드가 빠진 뒤 고친 코드가 들어오는 시각
	const fixIn = TL.fix + M.exit;
	// 04: BPF → x86 쌍이 한 줄씩 나오는 시각
	const pairAt = JIT_PAIRS.map((_, i) => TL.pairIn + i * TL.pairGap);
	// 05: 사용자 공간 도구의 표가 나오는 시각과 줄이 다 찬 시각
	const openAt = TL.read + 0.3;
	const openFullAt = openAt + 0.4 + openRows.length * 0.15;
	// 06: hook 표 줄이 나오는 시각. "← 이번 예" 는 줄이 나온 뒤 한 번 더 빛난다
	const hookAt = HOOKS.map((_, i) => TL.hooksIn + 0.15 + i * M.stagger * 3);
	const hookMarkAt = hookAt.map((a) => a + 0.5);
	// 07: 정리 항목이 차례로 올라오는 시각. 기호(+ −)는 항목보다 조금 늦게 빛난다
	const recapAt = recapItems.map(
		(_, i) => TL.recapIn + 0.15 + i * M.stagger * 3,
	);
	const recapMarkAt = (m) => recapAt[m.index] + 0.1;

	// ───────── 효과음 큐 (계약 15절) ─────────

	// 소리는 화면의 일부가 아니다. seek 는 cues 를 읽지 않고, 플레이어가 재생 중에 지나가는 큐만 낸다.
	// t 는 그 사건을 그리는 시각표에서 그대로 가져온다 (flash · lg · 색이 바뀌는 순간). 단계 소리(step)는 플레이어가 낸다.
	// 되풀이되는 사건(verifier 가 한 줄씩 따라가기, JIT 쌍, 이벤트 점)은 대표만 달고 나머지는 작게 하거나 뺀다
	const firstEvent = events[0];
	const firstAdd = events.find((e) => !e.isNew);
	const firstBurst = events.find((e) => !e.slow);
	const currentHook = HOOKS.findIndex((h) => h.current);
	const goodMark = recapMarks.find((m) => m.tone === "good");
	const badMark = recapMarks.find((m) => m.tone === "bad");
	const cues = [
		// 01: 이벤트 경로가 cyan 으로 그어진다 → 프로그램 상자가 내려온다 → hook 자리에 꽂혀 lg 로 빛난다
		{ t: evtIn, id: "move", gain: 0.6 },
		{ t: TL.flyStart, id: "move" },
		{ t: flyEnd, id: "pop" },
		// 02: clang 화살표 → .o 등장 (blue flash) → 지금 보는 레지스터가 r0 → r1~r5 → r10 으로 옮겨 간다
		{ t: TL.arrowIn, id: "move" },
		{ t: TL.objIn, id: "pop" },
		{ t: TL.hlR0, id: "tick" },
		{ t: TL.hlArgs, id: "tick" },
		{ t: TL.hlFp, id: "tick" },
		// 03: bpf(BPF_PROG_LOAD) → 거절 EACCES (red) → 고친 코드 → 경로 1 · 경로 2 → 통과 prog fd (green)
		{ t: TL.load1, id: "move" },
		{ t: failAt, id: "err" },
		{ t: fixIn, id: "pop" },
		{ t: branch1, id: "tick" },
		{ t: branch2, id: "tick" },
		{ t: passAt, id: "ok" },
		// 04: BPF → x86 쌍. 일곱 쌍 가운데 셋에 하나만, 첫 쌍 뒤로는 작게
		...pairAt
			.filter((_, i) => i % 3 === 0)
			.map((t, k) => ({ t, id: "tick", gain: k === 0 ? 1 : 0.5 })),
		// 05: 첫 이벤트 점 → map 에 새 줄 → 이미 있는 PID 에 +1 → 몰아치기 시작 → bpf() 로 읽기 → 표 완성 (green lg)
		{ t: firstEvent.at, id: "move" },
		{ t: firstEvent.mapAt, id: "pop" },
		{ t: firstAdd.mapAt, id: "tick" },
		{ t: firstBurst.at, id: "move", gain: 0.6 },
		{ t: TL.read, id: "move" },
		{ t: openFullAt, id: "ok" },
		// 06: "← 이번 예" (tracepoint) 가 빛난다 → bpftrace 한 줄 상자
		{ t: hookMarkAt[currentHook], id: "tick" },
		{ t: TL.oneLinerIn, id: "pop", gain: 0.7 },
		// 07: 장점의 첫 + (green), 한계의 첫 − (red)
		{ t: recapMarkAt(goodMark), id: "ok", gain: 0.7 },
		{ t: recapMarkAt(badMark), id: "err", gain: 0.5 },
	].sort((a, b) => a.t - b.t);

	// ───────── 그리기 ─────────

	// layer 는 보이기 · 숨기기만 한다. 등장 · 퇴장 모션은 안의 요소가 각자 한다
	// (layer 와 자식에 같은 창의 applyAppear 를 겹치면 뜨는 거리가 두 배, 불투명도가 p² 가 된다)
	const showLayer = (el, t, start, end = Number.POSITIVE_INFINITY) =>
		put(el, "visibility", t >= start && t < end ? "inherit" : "hidden");
	// 선 · 글자의 "지금 강조 중인가" 는 불리언으로 정하고 색은 강조색 아니면 기본색이다. flash 는 glow 세기에만 쓴다 (12절).
	// at(하나 또는 배열) 부터 dur 동안 강조 중이다.
	// 요소 상자는 putBox 가 그린다: 평소에는 종류 색을 낮춘 테두리만, 강조될 때는 강조색 테두리와 배경색이 켜진다.
	// 순간 강조는 flash 값을 그대로 넣어 강조색에서 평소 색으로 부드럽게 돌려놓는다 (kit/README.md "박스").
	// 상자는 모두 바탕(bg)을 채워 뒤의 선(지나온 길 · hook 자리 · 화살표)을 가린다
	const isHot = (t, at, dur = M.flash) =>
		(Array.isArray(at) ? at : [at]).some((a) => t >= a && t < a + dur);
	// clipPath 로 그어지는 선: 위로 뜨지 않고 같은 곡선으로 나타나고 사라지기만 한다
	const fade = (el, t, start, end) => {
		const a = appear(t, start, end);
		put(el, "visibility", a.visible ? "inherit" : "hidden");
		put(el, "opacity", num(a.opacity));
	};

	// 두 구간에 나오는 요소(01 과 05)는 지금 t 가 속한 구간의 시각과 배치로 그린다.
	// 02~04 가 사이에 있어 두 배치가 같은 화면에 함께 나오지 않는다
	const inRun = (t) => t >= (S.compile + S.run) / 2;

	function drawSys(t) {
		const run = inRun(t);
		const L = run ? L5 : L1;
		const [w0, w1] = run ? [TL.sys2In, S.hooks] : [TL.sysIn, S.compile];
		showLayer(sys, t, w0, w1);
		at(userLabel, 0, L.procY - LABEL_H - 8);
		applyAppear(userLabel, t, w0, w1);
		at(kernelLabel, 0, L.kernelY);
		applyAppear(kernelLabel, t, w0 + 0.1, w1);
		// syscall 경계선은 왼쪽에서 오른쪽으로 그어진다
		at(syscallLine, 0, L.syscallY);
		const line = tween(t, w0 + 0.1, M.move, ease.inOutCubic);
		put(syscallLine, "clipPath", `inset(-2px ${pct(1 - line)} -2px 0)`);
		fade(syscallLine, t, w0 + 0.1, w1);
		at(syscallLabel, L.syscallLabelX, L.syscallY - 13);
		applyAppear(syscallLabel, t, w0 + 0.4, w1);
		procs.forEach((el, i) => {
			at(el, L.procX[i], L.procY);
			applyAppear(el, t, w0 + 0.15 + i * M.stagger * 2, w1);
			// openat() 을 부르는 순간 테두리와 배경색이 종류 색(blue, 사용자 공간의 요청)으로 켜졌다가 돌아오고
			// 짧게 빛난다. 거기서 나온 이벤트 점과 tracepoint · map 은 커널 안의 데이터 흐름이라 cyan 이다
			const f = run ? flash(t, emitAts[i]) : 0;
			putBox(el, KIND.user, f, { base: "bg", glow: f, glowSize: "sm" });
		});
		applyAppear(question, t, TL.questionIn, run ? -1 : S.compile);

		// tracepoint 와 hook 자리
		at(tpBox, 0, L.tp.y);
		applyAppear(tpBox, t, run ? w0 + 0.2 : TL.tpIn, w1);
		// 이벤트 점이 닿는 순간 종류 색(cyan, 이벤트가 지나는 hook)으로 켜졌다가 돌아온다
		putBox(tpBox, KIND.path, run ? flash(t, arriveAts) : 0, { base: "bg" });
		at(subsys, L.subsys.x, L.subsys.y);
		put(subsys, "width", px(L.subsys.w));
		put(subsys, "height", px(L.subsys.h));
		put(subsys, "class", L.subsys.cls);
		applyAppear(subsys, t, w0 + 0.5, w1);

		// 프로그램 상자: 01 에서는 프로세스 줄에서 나타나 syscall 선을 지나 hook 자리에 꽂힌다 (flyEnd).
		// 05 에서는 처음부터 붙어 있다
		// hook 자리는 상자가 꽂힐 때까지 과녁으로 남는다. 내려앉는 상자는 배경이 불투명해 밑의 글자를 가린다
		applyAppear(slot, t, TL.slotIn, run ? -1 : flyEnd);
		// applyAppear 는 transform 을 덮어쓰므로 appear 값으로 직접 넣는다
		at(progBox, L.prog.x, L.prog.y);
		let fy = 0;
		let progOn;
		let progOpacity;
		if (run) {
			const a = appear(t, w0 + 0.3, w1);
			progOn = a.visible;
			progOpacity = a.opacity;
			fy = a.y;
		} else {
			const u = progress(t, TL.flyStart, flyEnd);
			const a = appear(t, TL.flyStart, w1);
			// 퇴장 때 형제들과 같이 살짝 위로 간다 (appear 의 퇴장 이동만 더한다)
			const q = tween(t, w1 - M.exit, M.exit, ease.inCubic);
			fy = lerp(L1.fly.y - L1.prog.y, 0, ease.inOutCubic(u)) - q * M.rise * 0.5;
			progOn = a.visible;
			progOpacity = a.opacity;
		}
		put(progBox, "visibility", progOn ? "inherit" : "hidden");
		put(progBox, "opacity", num(progOpacity));
		put(progBox, "transform", `translateY(${px(fy)})`);
		// 지나온 길: 위 끝에서 상자 가운데까지만 보인다 (나머지는 상자에 가려지거나 아직 안 지나왔다)
		const trailH = L1.prog.y - L1.procY;
		const trailShown = run ? 0 : L1.prog.y + fy + BOX_H / 2 - L1.procY;
		put(
			trail,
			"clipPath",
			`inset(0 -2px ${px(Math.max(0, trailH - trailShown))} -2px)`,
		);
		fade(trail, t, run ? -1 : TL.flyStart, run ? -1 : w1);
		// 이벤트 화살표는 tracepoint 와 함께 위에서 아래로 그어진다.
		// 이벤트가 지나는 경로라 그어지는 동안(닿은 직후까지) cyan 이다
		const ev = run ? 0 : tween(t, evtIn, M.move, ease.inOutCubic);
		const evtHot = !run && isHot(t, evtIn, M.move + M.flash);
		for (const el of evtArrows) {
			put(el, "clipPath", `inset(-2px -8px ${pct(1 - ev)} -8px)`);
			fade(el, t, run ? -1 : evtIn, run ? -1 : w1);
			put(el, "color", evtHot ? "var(--xk-cyan)" : "");
		}
		applyAppear(evtLabel, t, run ? -1 : evtIn + 0.3, run ? -1 : w1);
		// 프로그램 상자는 "지금 움직이는 것" 이라 accent 테두리와 배경색으로 강조한다 (종류 색 violet 은 평소에만).
		// 지금 봐야 할 것: 01 은 꽂힌 뒤, 05 는 이벤트가 몰아치는 동안 lg 로 숨 쉰다.
		// 05 에서 이벤트가 끝나면 평소 모양(violet 테두리, 배경색 · glow 없음)으로 돌아가고, 초점은 map 을 읽는 도구로 넘어간다
		let glowSize = "md";
		let k = progOn ? 1 : 0;
		let progHot = 1;
		if (!run && t >= flyEnd) {
			glowSize = "lg";
			k = 0.7 + 0.3 * pulse(t - flyEnd) + flash(t, flyEnd);
		} else if (run && t >= TL.events) {
			// 이벤트가 끝나면 강조를 끈다. 한 번에 바뀌면 튀어 보여 M.exit 동안 섞는다 (glow 는 lg → md 로 줄며 꺼진다)
			const u = tween(t, lastMapAt + 0.6, M.exit);
			glowSize = lerp(theme.glow.lg, theme.glow.md, u);
			const kLg = 0.7 + 0.3 * pulse(t - TL.events) + 0.5 * flash(t, runAts);
			k = lerp(kLg, 0, u);
			progHot = 1 - u;
		} else if (run) {
			k = 0.8 + flash(t, TL.attach);
		}
		putBox(progBox, KIND.prog, progHot, {
			hot: "accent",
			base: "bg",
			glow: k,
			glowSize,
		});

		// 05: tracepoint → 프로그램 → map 연결선. 이벤트가 지나가는 순간 cyan 으로 빛난다
		const c1 = run ? tween(t, TL.attach, M.enter, ease.inOutCubic) : 0;
		const c2 = run ? tween(t, TL.mapIn, M.enter, ease.inOutCubic) : 0;
		put(connTp, "clipPath", `inset(-8px ${pct(1 - c1)} -8px 0)`);
		put(connMap, "clipPath", `inset(-8px ${pct(1 - c2)} -8px 0)`);
		fade(connTp, t, run ? TL.attach : -1, run ? w1 : -1);
		fade(connMap, t, run ? TL.mapIn : -1, run ? w1 : -1);
		const runF = run ? flash(t, runAts) : 0;
		const mapF = run ? flash(t, allMapAts) : 0;
		const attachF = run ? flash(t, TL.attach + M.enter) : 0;
		const tpOn = run && isHot(t, [...runAts, TL.attach + M.enter]);
		const mapOn = run && isHot(t, allMapAts);
		put(connTp, "color", tpOn ? "var(--xk-cyan)" : "");
		put(connMap, "color", mapOn ? "var(--xk-cyan)" : "");
		put(connTp, "filter", glowFilter("cyan", "sm", Math.max(runF, attachF)));
		put(connMap, "filter", glowFilter("cyan", "sm", mapF));

		applyAppear(mapBox, t, run ? TL.mapIn : -1, run ? w1 : -1);
		PROCS.forEach((_, p) => {
			const r = mapRows[p];
			const slotIndex = insertOrder.indexOf(p);
			const ins = run ? insertAt[p] : Number.POSITIVE_INFINITY;
			applyAppear(r.row, t, ins);
			put(r.row, "top", px(ROW_TOP + ROW_H * (slotIndex + 1)));
			const n = mapAts[p].filter((a) => t >= a).length;
			put(r.val, "text", String(n).padStart(6));
			const f = run ? flash(t, mapAts[p]) : 0;
			put(r.val, "color", run && isHot(t, mapAts[p]) ? "var(--xk-cyan)" : "");
			put(r.val, "textShadow", glowShadow("cyan", "sm", f));
		});

		// 이벤트 점: 프로세스에서 떨어져 tracepoint 로 들어간다
		events.forEach((e, i) => {
			const el = dots[i];
			const on = run && t >= e.at && t < e.arrive;
			const p = ease.inCubic(progress(t, e.at, e.arrive));
			const x = lerp(L5.procX[e.proc] + PROC_W / 2, L5.dotTo[e.proc], p);
			const y = lerp(L5.procY + PROC_H, L5.tp.y, p);
			put(el, "visibility", on ? "inherit" : "hidden");
			put(el, "transform", `translate(${px(x - DOT / 2)}, ${px(y - DOT / 2)})`);
			put(
				el,
				"opacity",
				num(on ? Math.min(1, progress(t, e.at, e.at + 0.08)) : 0),
			);
		});

		// 05 끝: 사용자 공간 도구가 map 을 읽어 표로 보인다
		const readOn = run && t >= TL.read;
		const rc = readOn ? tween(t, TL.read, M.move, ease.inOutCubic) : 0;
		put(readConn, "clipPath", `inset(${pct(1 - rc)} -8px 0 -8px)`);
		fade(readConn, t, run ? TL.read : -1, run ? w1 : -1);
		// 사용자 공간 도구의 요청이다. 읽는 동안(그어지고 닿은 직후까지) blue
		const readHot = run && isHot(t, TL.read, M.move + M.flash);
		put(readConn, "color", readHot ? "var(--xk-blue)" : "");
		applyAppear(readLabel, t, run ? TL.read + 0.2 : -1, run ? w1 : -1);
		applyAppear(openBox, t, run ? openAt : -1, run ? w1 : -1);
		// 상자 안의 줄은 들어올 때만 따로 움직이고, 퇴장은 상자가 한다
		applyAppear(openHead, t, run ? openAt + 0.2 : -1);
		openRows.forEach((row, i) => {
			applyAppear(row, t, run ? openAt + 0.4 + i * 0.15 : -1);
		});
		// 다 채워진 표가 이 단계의 결과다 (green 테두리 · 배경색 · lg). 주황은 지금 도는 프로그램 하나에만 쓴다
		const openFull = run && t >= openFullAt;
		putBox(openBox, KIND.user, openFull ? 1 : 0, {
			hot: "green",
			base: "bg",
			glow: openFull ? 0.7 + 0.3 * pulse(t - openFullAt) : 0,
			glowSize: "lg",
		});

		applyAppear(note, t, run ? -1 : TL.questionIn + 0.4, run ? -1 : w1);
		applyAppear(note2, t, run ? TL.events : -1, run ? w1 : -1);
	}

	function drawPipe(t) {
		showLayer(pipe, t, TL.pipeIn, S.verify);
		applyAppear(srcChip, t, TL.pipeIn, S.verify);
		const a = tween(t, TL.arrowIn, M.move, ease.inOutCubic);
		put(pipeArrow, "clipPath", `inset(-8px ${pct(1 - a)} -8px 0)`);
		fade(pipeArrow, t, TL.arrowIn, S.verify);
		// .o 는 이제 커널에 넘길 입력(bytecode)이라 blue 로 쓴다. 그어지는 동안과 .o 가 나온 직후까지 blue
		const pipeHot = isHot(t, TL.arrowIn, TL.objIn + M.flash - TL.arrowIn);
		put(pipeArrow, "color", pipeHot ? "var(--xk-blue)" : "");
		applyAppear(pipeLabel, t, TL.arrowIn + 0.1, S.verify);
		applyAppear(objChip, t, TL.objIn, S.verify);
		// 새로 나온 .o 가 이 단계의 주인공이다. 종류 색(blue) 테두리와 배경색으로 강조하고, 나오는 순간 반짝인 뒤
		// 은은하게 빛난다. 주황은 지금 보는 줄 · 레지스터에 남긴다
		putBox(objChip, KIND.user, 1, {
			base: "bg",
			glow: 0.6 + flash(t, TL.objIn),
		});
	}

	function drawList(list, t, w0, w1, hlSched, revealRows) {
		applyAppear(list.el, t, w0, w1);
		const hlRows = valueAt(hlSched, t, null);
		const marks = new Set(hlRows ?? []);
		put(list.linesEl, "--xk-flash", num(flash(t, timesOf(hlSched))));
		list.rowEls.forEach((row, k) => {
			if (revealRows) applyAppear(row, t, TL.rowsIn + k * TL.rowGap);
			const bad = list.error && k === failRow && t >= failAt;
			let skip = false;
			if (list === finalList && t >= branch1 && t < passAt) {
				skip = t < branch2 ? k === 8 || k === 9 : k === 6 || k === 7;
			}
			const fold = list.rows[k].fold;
			put(
				row,
				"class",
				`xk-code-line eb-row${fold ? " is-fold" : ""}${marks.has(k) ? " is-hl" : ""}${bad ? " is-bad" : ""}${skip ? " is-skip" : ""}`,
			);
		});
		if (list.error) {
			// 목록 안의 줄이라 들어올 때만 따로 움직이고, 퇴장은 목록이 한다
			applyAppear(list.error, t, failAt + 0.1);
			put(
				list.error,
				"textShadow",
				glowShadow("red", "sm", 0.6 + flash(t, failAt + 0.1)),
			);
		}
	}

	function drawLists(t) {
		showLayer(lists, t, TL.listIn, S.jit);
		const fixList = TL.fix + 0.4;
		drawList(draftList, t, TL.listIn, fixList, draftHl, true);
		drawList(finalList, t, fixList, S.jit, finalHl, false);

		applyAppear(regPane, t, TL.regIn, S.verify);
		const reg = valueAt(regSched, t, null);
		const regK = num(0.7 + flash(t, timesOf(regSched)));
		for (const g of regGroups) {
			const on = g.id === reg;
			for (const c of g.cells) {
				put(
					c.el,
					"class",
					`${c.cls}${on ? ` is-on${c.glow ? " xk-glow" : ""}` : ""}`,
				);
				put(c.el, "--xk-glow-k", regK);
			}
		}
		// 스택 한도는 r10 과 같이 본다. 한계라 red 다 (r10 줄은 지금 보는 레지스터라 주황)
		const fpOn = reg === "fp";
		put(stackSum, "class", `eb-reg-sum${fpOn ? " is-limit xk-glow" : ""}`);
		put(stackSum, "--xk-glow-k", regK);
	}

	function drawLoad(t) {
		showLayer(load, t, TL.loadIn, S.jit);
		applyAppear(loaderChip, t, TL.loadIn, S.jit);
		const a = tween(t, TL.load1, M.move, ease.inOutCubic);
		put(loadArrow, "clipPath", `inset(-8px ${pct(1 - a)} -8px 0)`);
		fade(loadArrow, t, TL.load1, S.jit);
		// 사용자 공간에서 보내는 요청이다. 프로그램을 보내는 동안 blue
		const sendOn = isHot(t, TL.load1, M.move + M.flash) || isHot(t, TL.load2);
		const [res, resTone] = valueAt(resultSched, t, ["", ""]);
		put(loadArrow, "color", sendOn ? "var(--xk-blue)" : "");
		applyAppear(loadLabel, t, TL.load1, S.jit);
		put(loadResult, "text", res);
		put(
			loadResult,
			"class",
			`eb-result${resTone ? ` xk-tone-${resTone} xk-glow` : ""}`,
		);
		put(loadResult, "--xk-glow-k", num(0.6 + flash(t, [failAt, passAt])));
		applyAppear(verifierChip, t, TL.load1 + 0.3, S.jit);
		// verifier 가 검사하는 동안 yellow(검사 중), 끝나면 결과 색의 테두리와 배경색. 검사가 시작되기 전에는
		// 평소 모양(회색 테두리)이다. 주황은 지금 따라가는 줄에 남긴다
		const [vText, vTone] = valueAt(verdictSched, t, ["", ""]);
		const working = t >= TL.walk1 && vText === "검사 중";
		const vColor =
			vTone === "bad" ? "red" : vTone === "good" ? "green" : "yellow";
		const vOn = working || Boolean(vTone);
		putBox(verifierChip, KIND.kernel, vOn ? 1 : 0, {
			hot: vColor,
			base: "bg",
			glow: vOn ? 0.6 + flash(t, [failAt, passAt]) : 0,
		});

		applyAppear(checkPane, t, TL.loadIn + 0.2, S.jit);
		for (const c of checkRows) {
			const state = valueAt(checkSched[c.id], t, "wait");
			const label = { wait: "··", ok: "ok", half: "1/2", fail: "fail" }[state];
			// 한 경로만 확인한 항목(1/2)은 아직 검사 중이라 yellow
			const tone = { ok: "good", fail: "bad", half: "warn" }[state] ?? "";
			put(c.state, "text", label);
			put(
				c.state,
				"class",
				`eb-check-state${tone ? ` xk-tone-${tone} xk-glow` : ""}`,
			);
			put(c.state, "--xk-glow-k", num(0.5 + flash(t, checkFlash[c.id])));
			put(c.row, "color", state === "wait" ? "" : "var(--xk-fg)");
		}
		const [r0Text, r0Tone] = valueAt(r0Sched, t, ["-", ""]);
		put(r0Value, "text", r0Text);
		put(
			r0Value,
			"class",
			`eb-state-value${r0Tone ? ` xk-tone-${r0Tone} xk-glow` : ""}`,
		);
		put(r0Value, "--xk-glow-k", num(0.5 + flash(t, timesOf(r0Sched))));
		// 경로 줄은 늘 cyan 이고, 경로가 바뀌는 순간만 빛난다
		put(pathText, "text", valueAt(pathSched, t, ""));
		put(
			pathText,
			"textShadow",
			glowShadow("cyan", "sm", flash(t, timesOf(pathSched))),
		);
		put(verdict, "text", vText);
		// "검사 중" 은 yellow 글자만 (빛은 거절 · 통과 판정에만 쓴다)
		put(
			verdict,
			"class",
			`eb-verdict${vTone ? ` xk-tone-${vTone} xk-glow` : working ? " xk-tone-warn" : ""}`,
		);
		// 거절 · 통과 판정이 이 단계에서 가장 밝다 (lg)
		put(verdict, "--xk-glow-size", "var(--xk-glow-lg)");
		put(
			verdict,
			"--xk-glow-k",
			num(vTone ? 0.6 + flash(t, [failAt, passAt]) : 0),
		);
	}

	function drawJit(t) {
		showLayer(jit, t, TL.jitIn, S.run);
		applyAppear(jitPane, t, TL.jitIn, S.run);
		// 상자 안의 머리줄 · 세로선 · 줄은 들어올 때만 따로 움직이고, 퇴장은 상자가 한다
		applyAppear(jitHead, t, TL.jitIn + 0.1);
		applyAppear(jitDivider, t, TL.jitIn + 0.2);
		let current = -1;
		pairAt.forEach((at, i) => {
			if (t >= at && t < TL.regMapIn) current = i;
		});
		put(pairList, "--xk-flash", num(flash(t, pairAt)));
		pairRows.forEach((row, i) => {
			applyAppear(row, t, pairAt[i]);
			put(row, "class", `xk-code-line eb-pair${i === current ? " is-hl" : ""}`);
		});
		applyAppear(regMap, t, TL.regMapIn, S.run);
		// 칩은 상자 안에서 들어올 때만 따로 움직이고, 퇴장은 상자가 한다
		regMapChips.forEach((chip, i) => {
			applyAppear(chip, t, TL.regMapIn + 0.1 + i * M.stagger * 2);
		});
		applyAppear(jitNote, t, TL.jitNoteIn, S.run);
	}

	function drawHooks(t) {
		showLayer(hooks, t, TL.hooksIn, S.recap);
		applyAppear(hookHead, t, TL.hooksIn, S.recap);
		hookRows.forEach((h, i) => {
			applyAppear(h.row, t, hookAt[i], S.recap);
			if (h.mark) {
				put(h.mark, "--xk-glow-k", num(0.6 + flash(t, hookMarkAt[i])));
			}
		});
		toolEls.forEach((el, i) => {
			applyAppear(el, t, TL.toolsIn + i * M.stagger * 3, S.recap);
		});
		applyAppear(oneLiner, t, TL.oneLinerIn, S.recap);
		// 출력은 명령 뒤에 한 줄씩. 상자 안이라 들어올 때만 따로 움직인다
		oneLinerOut.forEach((el, i) => {
			applyAppear(el, t, TL.oneLinerIn + 0.3 + i * M.stagger * 2);
		});
	}

	function drawRecap(t) {
		showLayer(recap, t, TL.recapIn);
		recapItems.forEach((el, i) => {
			applyAppear(el, t, recapAt[i]);
		});
		for (const m of recapMarks) {
			const at = recapAt[m.index];
			put(
				m.el,
				"textShadow",
				glowShadow(m.tone, "sm", t >= at ? 0.5 + flash(t, recapMarkAt(m)) : 0),
			);
		}
	}

	function drawCode(t) {
		// 03 에서 코드를 고칠 때 처음 코드가 빠지고 고친 코드가 들어온다
		const draftOut = tween(t, TL.fix, M.exit, ease.inCubic);
		const finalIn = tween(t, fixIn, M.enter);
		const draftOn = t < fixIn;
		put(draftCode.el, "display", draftOn ? "" : "none");
		put(finalCode.el, "display", draftOn ? "none" : "");
		put(draftCode.el, "opacity", num(1 - draftOut));
		put(finalCode.el, "opacity", num(finalIn));
		const hlLines = valueAt(codeHl, t, null);
		const fixed = t >= TL.fix;
		const reveal = CODE_DRAFT.length * progress(t, TL.typeStart, TL.typeEnd);
		draftCode.update({
			reveal,
			highlight: fixed ? null : hlLines,
			t,
			highlightAt: codeHlAt,
		});
		finalCode.update({
			reveal: CODE_FINAL.length,
			highlight: fixed ? hlLines : null,
			t,
			highlightAt: codeHlAt,
		});
	}

	function statusAt(t) {
		const { step } = stepAt(STEPS, t);
		switch (step.id) {
			case "idea":
				return [
					{ label: "hook", value: "tracepoint" },
					{ label: "program", value: "count_open" },
					{ label: "커널 수정", value: "없음" },
				];
			case "compile": {
				const shown = LIST_DRAFT.filter(
					(_, k) => t >= TL.rowsIn + k * TL.rowGap,
				).length;
				return [
					{ label: "target", value: "bpf" },
					{ label: "명령", value: `${shown}/${LIST_DRAFT.length}` },
					{ label: "registers", value: "r0–r10" },
					{ label: "stack", value: "512 B" },
				];
			}
			case "verify": {
				const [vText, vTone] = valueAt(verdictSched, t, ["대기", ""]);
				const walk = t < TL.load2 ? walk1 : walk2;
				const rows = t < TL.load2 ? LIST_DRAFT : LIST_FINAL;
				const cur = walk.filter((w) => t >= w.at).pop();
				return [
					{
						label: "verifier",
						value: vText,
						tone: vTone || (vText === "검사 중" ? "warn" : undefined),
						changedAt: [failAt, passAt],
					},
					{ label: "시도", value: t < TL.load2 ? "1" : "2" },
					// insn 은 커널 verifier 가 쓰는 줄임말이다. 처음이자 유일하게 보이는 자리라 풀이를 붙인다
					{ label: "insn(instruction)", value: cur ? rows[cur.row].i : "-" },
				];
			}
			case "jit":
				return [
					{ label: "JIT", value: "x86-64" },
					{ label: "BPF → x86", value: "명령 단위로 번역" },
				];
			case "run": {
				const done = allMapAts.filter((a) => t >= a).length;
				const entries = insertAt.filter((a) => t >= a).length;
				return [
					{
						label: "openat",
						value: String(done),
						tone: done > 0 ? "cyan" : undefined,
						changedAt: allMapAts,
					},
					{ label: "map entries", value: String(entries) },
					{ label: "hook", value: "sys_enter_openat" },
				];
			}
			case "hooks":
				return [
					{ label: "hooks", value: String(HOOKS.length) },
					{ label: "이번 예", value: "tracepoint", tone: "accent" },
				];
			default:
				return [
					{ label: "커널 수정", value: "없음" },
					{ label: "안전", value: "verifier" },
					{ label: "속도", value: "JIT" },
					{ label: "공유", value: "map" },
				];
		}
	}

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawSys(t);
		drawPipe(t);
		drawLists(t);
		drawLoad(t);
		drawJit(t);
		drawHooks(t);
		drawRecap(t);
		drawCode(t);
		frame.setStatus(statusAt(t), t);
	}

	const ready = loadFonts([
		STEPS.map((s) => s.title),
		CAPTIONS.map((c) => c.html.replace(/<[^>]+>/g, "")),
		CODE_FINAL,
		CODE_DRAFT,
		mountEl.textContent,
		VERIFIER_ERROR,
		"··ok1/2fail 검사 중 거절 통과 대기 → EACCES prog fd map_value_or_null 0 (NULL) 경로 1 · R0 != 0 경로 2 · R0 == 0 모든 경로가 exit 분기 없음 · 경로 1개",
		"명령 단위로 번역 sys_enter_openat map entries openat 이번 예 공유 속도 안전 커널 수정 없음",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다. 마지막 자막은 DURATION 에서 끝난다고 본다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
