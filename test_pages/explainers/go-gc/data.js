/*
 * Go GC 편의 대본. 모델(model.js)을 끝까지 돌린 결과에 화면 시각을 붙이고, 거기서 단계 · 자막 · 코드 창 · 로그 ·
 * 상태 줄 값을 만든다. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 화면의 색 상태 · work queue · 색별 개수 · heap 목표는 여기서 손으로 적지 않고 전부 모델에서 읽는다.
 * 실측값(gctrace 줄, GC 횟수)은 예시 프로그램을 실제로 돌린 출력에서 그대로 옮겼다 (MEASURED).
 */
import {
	countColors,
	heapGoal,
	OBJECT_IDS,
	POINTERS,
	ROOTS,
	reachable,
	simulate,
	WRITES,
} from "./model.js";

export const DURATION = 96.6;

export const STEPS = [
	{
		id: "heap",
		label: "01",
		title: "heap 과 root",
		start: 0,
		end: 9.7,
		poster: 9.3,
	},
	{
		id: "mark",
		label: "02",
		title: "세 가지 색으로 mark 한다",
		start: 9.7,
		end: 25.6,
		poster: 25.2,
	},
	{
		id: "race",
		label: "03",
		title: "mark 도중에 pointer 가 바뀌면",
		start: 25.6,
		end: 42,
		poster: 41.6,
	},
	{
		id: "barrier",
		label: "04",
		title: "write barrier",
		start: 42,
		end: 61.5,
		poster: 61.2,
	},
	{
		id: "sweep",
		label: "05",
		title: "STW 와 sweep",
		start: 61.5,
		end: 71.1,
		poster: 70.8,
	},
	{
		id: "pacer",
		label: "06",
		title: "pacer: 다음 GC 는 언제",
		start: 71.1,
		end: 87,
		poster: 86.7,
	},
	{
		id: "recap",
		label: "07",
		title: "정리",
		start: 87,
		end: DURATION,
		poster: 95.8,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 단계 안에서 자막이 바뀌는 시각(초). 자막마다 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)을 채우도록 잡았고,
// 아래 사건 시각표(PLAN)를 여기에 맞춘다
export const CUT = {
	root: 3.9,
	grey: 13.9,
	scan: 17.9,
	black: 21.5,
	moved: 30.6,
	noRescan: 33.8,
	lost: 38.4,
	shade: 46.1,
	hybrid: 49.7,
	done: 54.9,
	sweep: 66.3,
	goal: 75.6,
	limit: 81.3,
	greenTea: 91.2,
};

const need = (value, what) => {
	if (value == null) throw new Error(`go-gc 대본: ${what} 이(가) 없다`);
	return value;
};

// ───────── 모델 실행 ─────────
// 두 번 돌린다. 하나는 "write barrier 가 없다면" 의 가정(03), 하나는 실제(04 · 05)다.
// 둘은 program 의 첫 쓰기 전까지 똑같이 흘러가므로 그 앞부분(02)은 한 번만 보인다
const RUN_RACE = simulate({ writes: true, barrier: false });
const RUN = simulate({ writes: true, barrier: true, sweep: true });

// pointer 를 따라 점이 날아가는 시간. 사건 시각은 점이 닿는 순간이다
export const FLY = 0.5;

// 사건 시각표: [사건 종류, 화면 시각]. 모델이 낸 사건 순서와 종류가 다르면 바로 알린다 (모델을 고쳤는데
// 시각표를 그대로 두면 자막과 그림이 따로 논다)
const PLAN = {
	// 02: 모두 흰색 → root 가 가리키는 둘이 회색 → 첫 object 를 scan
	common: [
		["start", S.mark + 1.2],
		["root", CUT.grey + 0.9],
		["root", CUT.grey + 2.1],
		["scanStart", CUT.scan + 0.3],
		["visit", CUT.scan + 1.4],
		["scanEnd", CUT.scan + 2.2],
	],
	// 03: program 의 쓰기 둘, 그리고 write barrier 없이 끝까지 간 mark
	race: [
		["store", CUT.moved + 0.4],
		["store", CUT.moved + 1.8],
		["scanStart", CUT.noRescan + 0.3],
		["visit", CUT.noRescan + 0.9],
		["scanEnd", CUT.noRescan + 1.2],
		["scanStart", CUT.noRescan + 1.4],
		["visit", CUT.noRescan + 2.0],
		["scanEnd", CUT.noRescan + 2.3],
		["scanStart", CUT.noRescan + 2.5],
		["visit", CUT.noRescan + 3.0],
		["scanEnd", CUT.noRescan + 3.3],
		["scanStart", CUT.noRescan + 3.5],
		["scanEnd", CUT.noRescan + 4.1],
		["markDone", CUT.lost + 0.1],
	],
	// 04: 같은 쓰기에 write barrier 가 끼어든다. 05: sweep
	barrier: [
		["barrier", CUT.shade + 1.0],
		["store", CUT.shade + 1.8],
		["barrier", CUT.hybrid + 1.0],
		["store", CUT.hybrid + 1.6],
		["scanStart", CUT.done + 0.3],
		["visit", CUT.done + 0.9],
		["scanEnd", CUT.done + 1.2],
		["scanStart", CUT.done + 1.4],
		["visit", CUT.done + 2.0],
		["scanEnd", CUT.done + 2.3],
		["scanStart", CUT.done + 2.5],
		["scanEnd", CUT.done + 3.1],
		["scanStart", CUT.done + 3.3],
		["visit", CUT.done + 3.8],
		["scanEnd", CUT.done + 4.1],
		["scanStart", CUT.done + 4.3],
		["scanEnd", CUT.done + 4.9],
		["markDone", CUT.done + 5.6],
		["sweep", CUT.sweep + 0.8],
		["sweep", CUT.sweep + 1.5],
		["sweepDone", CUT.sweep + 3.1],
	],
};

const stamp = (events, plan, branch) => {
	if (events.length !== plan.length) {
		throw new Error(
			`go-gc 대본: ${branch} 의 사건은 ${events.length}개인데 시각표는 ${plan.length}개다`,
		);
	}
	return events.map((e, i) => {
		const [type, t] = plan[i];
		if (e.type !== type) {
			throw new Error(
				`go-gc 대본: ${branch} ${i}번째 사건은 ${e.type} 인데 시각표는 ${type} 이다`,
			);
		}
		return { ...e, t, branch };
	});
};

const firstWrite = (run) =>
	run.events.findIndex((e) => e.type === "barrier" || e.type === "store");
const SPLIT = firstWrite(RUN);
if (
	SPLIT !== firstWrite(RUN_RACE) ||
	JSON.stringify(RUN.events.slice(0, SPLIT)) !==
		JSON.stringify(RUN_RACE.events.slice(0, SPLIT))
) {
	throw new Error("go-gc 대본: 두 실행의 앞부분이 같아야 한다");
}
const COMMON = stamp(RUN.events.slice(0, SPLIT), PLAN.common, "common");
// 04 는 03 의 쓰기 직전(첫 scan 이 끝난 때)으로 되돌아가 다시 시작한다
const REWIND = {
	type: "rewind",
	t: S.barrier,
	branch: "barrier",
	after: COMMON[COMMON.length - 1].after,
};

// 화면에 차례로 보이는 사건. 각 사건의 after 가 그 뒤의 화면 상태다
export const SEQ = [
	...COMMON,
	...stamp(RUN_RACE.events.slice(SPLIT), PLAN.race, "race"),
	REWIND,
	...stamp(RUN.events.slice(SPLIT), PLAN.barrier, "barrier"),
];
for (let i = 1; i < SEQ.length; i++) {
	if (SEQ[i].t < SEQ[i - 1].t) {
		throw new Error(`go-gc 대본: 사건 시각이 거꾸로다 (${SEQ[i].t})`);
	}
}

// t 에 화면에 있는 사건(그 after 가 지금 상태). GC 가 시작하기 전이면 null
export function eventAt(t) {
	let hit = null;
	for (const e of SEQ) {
		if (t < e.t) break;
		hit = e;
	}
	return hit;
}
export const stateAt = (t) => eventAt(t)?.after ?? null;

const pick = (branch, type, test = () => true) =>
	need(
		SEQ.find((e) => e.branch === branch && e.type === type && test(e)),
		`${branch} 의 ${type} 사건`,
	);
const all = (branch, type) =>
	SEQ.filter((e) => e.branch === branch && e.type === type);

// 그림 · 자막 · 로그가 기대는 사건
export const E = {
	start: pick("common", "start"),
	roots: all("common", "root"),
	scanFirst: pick("common", "scanStart"),
	visitFirst: pick("common", "visit"),
	blackFirst: pick("common", "scanEnd"),
	raceStores: all("race", "store"),
	raceDone: pick("race", "markDone"),
	rewind: REWIND,
	barriers: all("barrier", "barrier"),
	stores: all("barrier", "store"),
	done: pick("barrier", "markDone"),
	sweeps: all("barrier", "sweep"),
	sweepDone: pick("barrier", "sweepDone"),
};

// 이 편의 그림 · 자막은 아래 배역을 전제로 썼다. 모델의 graph 나 쓰기를 바꿔 배역이 달라지면 바로 알린다
export const CAST = {
	rootA: ROOTS[0].to, // stack 의 a 가 가리키는 object
	rootB: ROOTS[1].to, // global 의 cache 가 가리키는 object
	child: E.visitFirst.to, // 첫 scan 에서 회색이 되는 object
	moved: E.raceStores[0].val, // program 이 옮기는 pointer 가 가리키는 object
	garbage: RUN.garbage, // root 에서 닿지 않는 object
};
{
	const [s0, s1] = E.raceStores;
	const [b0, b1] = E.barriers;
	const checks = [
		[
			E.scanFirst.obj === CAST.rootA,
			"첫 scan 은 stack 의 root 가 가리키는 object 여야 한다",
		],
		[
			s0.slot.obj === CAST.rootA && s0.ownerColor === "black",
			"첫 쓰기는 검정 object 에 써야 한다",
		],
		[
			s0.valColor === "white",
			"첫 쓰기가 넣는 pointer 는 흰색 object 를 가리켜야 한다",
		],
		[
			s1.slot.obj === CAST.rootB && s1.old === CAST.moved && s1.val == null,
			"둘째 쓰기는 옛 pointer 를 지워야 한다",
		],
		[
			RUN_RACE.lost.length === 1 && RUN_RACE.lost[0] === CAST.moved,
			"write barrier 가 없으면 옮긴 object 하나를 놓쳐야 한다",
		],
		[
			RUN.lost.length === 0,
			"write barrier 가 있으면 놓치는 object 가 없어야 한다",
		],
		[
			b0.marks.length === 1 && b0.marks[0].role === "new" && b0.marks[0].shaded,
			"첫 barrier 는 새 값을 회색으로 칠해야 한다",
		],
		[
			b1.marks.length === 1 &&
				b1.marks[0].role === "old" &&
				!b1.marks[0].shaded,
			"둘째 barrier 의 옛 값은 이미 회색이어야 한다",
		],
		[
			E.sweeps.map((e) => e.obj).join() === CAST.garbage.join(),
			"sweep 은 쓰레기를 차례로 해제해야 한다",
		],
	];
	for (const [ok, message] of checks) {
		if (!ok) throw new Error(`go-gc 대본: ${message}`);
	}
}

// ───────── 그림이 쓰는 값: 모델 사건에서 뽑는다 ─────────

// object 의 색이 바뀐 시각들. 색이 없던(GC 전) 것이 흰색이 되는 것, 되돌림으로 바뀌는 것도 넣는다
export const COLOR_CHANGES = Object.fromEntries(
	OBJECT_IDS.map((id) => [id, []]),
);
{
	let prev = null;
	for (const e of SEQ) {
		for (const id of OBJECT_IDS) {
			const from = prev?.color[id] ?? null;
			const to = e.after.color[id] ?? null;
			if (from !== to) COLOR_CHANGES[id].push({ t: e.t, from, to });
		}
		prev = e.after;
	}
}

// scan 한 번: [꺼낸 때, 검정이 된 때)
export const SCANS = SEQ.filter((e) => e.type === "scanStart").map((e) => ({
	obj: e.obj,
	branch: e.branch,
	from: e.t,
	to: need(
		SEQ.find((x) => x.type === "scanEnd" && x.obj === e.obj && x.t > e.t),
		`${e.obj} 의 scanEnd`,
	).t,
}));

// pointer 를 따라가는 점: root → object (root), object → object (visit). 닿는 시각이 사건 시각이다
export const FLIGHTS = SEQ.filter(
	(e) => e.type === "root" || e.type === "visit",
).map((e) => ({
	key: e.type === "root" ? `root:${e.root}` : `${e.obj}.${e.field}`,
	to: e.type === "root" ? e.obj : e.to,
	from: e.t - FLY,
	t: e.t,
	shaded: e.shaded,
}));

// pointer(화살표)가 그려져 있는 구간. key 는 "object.field", to 는 가리키는 object 다.
// 처음부터 있던 pointer 는 on 이 -Infinity 다 (그림이 01 에서 그리는 시각을 따로 정한다).
// danger: 검정 object 가 흰색 object 를 가리키게 된 pointer (write barrier 없는 03 에서만 생긴다)
export const EDGES = (() => {
	const edges = new Map();
	const edge = (obj, field, to) => {
		const key = `${obj}.${field}>${to}`;
		if (!edges.has(key)) edges.set(key, { key, obj, field, to, spans: [] });
		return edges.get(key);
	};
	const on = (state, obj, field) => {
		const to = state.heap[obj]?.[field];
		return to != null && state.alive.includes(to) ? to : null;
	};
	const open = new Map();
	for (const [obj, field, to] of POINTERS) {
		const span = {
			on: Number.NEGATIVE_INFINITY,
			off: Number.POSITIVE_INFINITY,
		};
		edge(obj, field, to).spans.push(span);
		open.set(`${obj}.${field}`, { to, span });
	}
	for (const e of SEQ) {
		for (const obj of OBJECT_IDS) {
			for (const field of ["left", "right"]) {
				const slot = `${obj}.${field}`;
				const now = on(e.after, obj, field);
				const was = open.get(slot);
				if ((was?.to ?? null) === now) continue;
				if (was) {
					was.span.off = e.t;
					open.delete(slot);
				}
				if (now != null) {
					const span = {
						on: e.t,
						off: Number.POSITIVE_INFINITY,
						danger:
							e.type === "store" &&
							e.ownerColor === "black" &&
							e.valColor === "white",
					};
					edge(obj, field, now).spans.push(span);
					open.set(slot, { to: now, span });
				}
			}
		}
	}
	return [...edges.values()];
})();

// ───────── 실측: 예시 프로그램을 실제로 돌린 값 ─────────
// 프로그램은 go.dev/doc/gc-guide 의 예(live heap 8 MiB · goroutine stack 1 MiB · global 의 pointer 1 MiB)를 흉내 내어
// 400 MiB 를 할당하고 버린다. go1.27.3 darwin/arm64 (P 10개)에서 아래 두 명령으로 돌린 출력의 한 줄씩이다.
// 줄은 실행마다 조금씩 다르다 (시간은 물론이고, 목표도 17~19 MB 사이로 흔들린다). 화면에는 가장 흔한 값의 줄을 골랐다
export const MEASURED = {
	go: "go1.27.3",
	commands: [
		"$ GODEBUG=gctrace=1 ./app",
		"$ GOMEMLIMIT=24MiB GODEBUG=gctrace=1 ./app",
	],
	traces: [
		"gc 11 @0.231s 0%: 0.038+0.40+0.016 ms clock, 0.38+0.040/0.76/0.44+0.16 ms cpu, 18->18->8 MB, 18 MB goal, 1 MB stacks, 1 MB globals, 10 P",
		"gc 16 @0.172s 0%: 0.031+0.39+0.010 ms clock, 0.31+0.039/0.75/0.24+0.10 ms cpu, 14->14->8 MB, 14 MB goal, 1 MB stacks, 1 MB globals, 10 P",
	],
	// 그 두 실행에서 프로그램이 끝날 때까지 돈 GC 횟수 (gctrace 줄 수)
	cycles: [36, 75],
	limitMiB: 24,
	allocMiB: 400,
	// GOGC 만 바꿔 돌린 실행(GOGC=50 · GOGC=200)의 gctrace 에서 가장 흔한 goal (MB)
	otherGoals: [
		{ gogc: 50, goal: 13 },
		{ gogc: 200, goal: 29 },
	],
	// gctrace 는 MiB 아래를 버리고 찍는다 (runtime/mgc.go 가 값을 `>>20` 해서 찍는다). 버리기 전 값은 같은 app 을
	// GOGC=100 으로 한 번 더 돌려 runtime/metrics 로 읽었다 (bytes): /gc/heap/live · /gc/scan/stack ·
	// /gc/scan/globals. 그 실행의 /gc/heap/goal 은 이 셋을 식에 넣은 값과 byte 단위까지 같았다.
	// live heap 은 실행 · cycle 마다 조금씩 다르다 (잰 값은 대개 8.3~8.5 MiB)
	exact: { live: 8769928, stack: 1066960, globals: 1100946 },
};

// gctrace 한 줄을 읽는다. 형식은 runtime 문서(runtime/extern.go 의 gctrace 설명) 그대로다:
//   gc # @#s #%: #+#+# ms clock, #+#/#/#+# ms cpu, #->#-># MB, # MB goal, # MB stacks, # MB globals, # P
// clock 의 세 값은 STW sweep termination · concurrent mark and scan · STW mark termination 의 wall-clock 시간이다
const TRACE_RE =
	/^(gc \d+ @[\d.]+s \d+%:) (([\d.]+)\+([\d.]+)\+([\d.]+) ms clock,) ([\d.+/]+ ms cpu,) ((\d+)->(\d+)->(\d+) MB, (\d+) MB goal,) ((\d+) MB stacks, (\d+) MB globals, (\d+) P)$/;
function parseTrace(line) {
	const m = need(TRACE_RE.exec(line), `gctrace 형식의 줄 (${line})`);
	// 화면의 코드 창은 한 줄이 좁아, 한 줄을 다섯 줄로 나눠 적는다 (이어지는 줄은 들여 쓴다)
	const parts = [m[1], m[2], m[6], m[7], m[12]];
	if (parts.join(" ") !== line) {
		throw new Error("go-gc 대본: gctrace 줄을 나눈 조각이 원문과 다르다");
	}
	return {
		lines: [parts[0], ...parts.slice(1).map((p) => `  ${p}`)],
		clock: [m[3], m[4], m[5]], // ms. 문자열 그대로 화면에 쓴다
		heapStart: Number(m[8]),
		heapEnd: Number(m[9]),
		live: Number(m[10]),
		goal: Number(m[11]),
		stacks: Number(m[13]),
		globals: Number(m[14]),
		procs: Number(m[15]),
	};
}
export const TRACES = MEASURED.traces.map(parseTrace);

// ───────── pacer (06) ─────────
// live heap · root 크기는 gctrace 가 찍은 값(MiB 아래를 버린 정수)이고, 화면의 식은 그 정수로 적는다.
// GOGC=100 일 때는 정수로 계산한 목표가 gctrace 의 goal 과 같다 (아래에서 확인한다).
// GOGC 가 다를 때의 목표(others)는 정수로 계산하면 실제와 어긋난다 (GOGC=200: 정수로는 28, 실제는 29).
// 그래서 버리기 전 값(MEASURED.exact)을 식에 넣고 runtime 처럼 MiB 아래를 버려 구하고, 그 실행의 gctrace 값과
// 같은지 확인한다. limit 이 걸렸을 때의 목표(limitGoal)는 식으로 나오지 않는다: limit 에서 heap 밖의 runtime memory 와
// 여유분(headroom)을 뺀 값이라(runtime/mgcpacer.go 의 memoryLimitHeapGoal) 실측값을 쓴다
const MIB = 2 ** 20;
export const PACER = (() => {
	const [base, limited] = TRACES;
	const sizes = { live: base.live, stack: base.stacks, globals: base.globals };
	const goal = heapGoal({ ...sizes, gogc: 100 });
	if (goal !== base.goal) {
		throw new Error(
			`go-gc 대본: 식으로 계산한 목표 ${goal} 이 gctrace 의 ${base.goal} 과 다르다`,
		);
	}
	const floorMiB = (bytes) => Math.floor(bytes / MIB);
	const { exact } = MEASURED;
	for (const key of ["live", "stack", "globals"]) {
		if (floorMiB(exact[key]) !== sizes[key]) {
			throw new Error(
				`go-gc 대본: 버리기 전 ${key} 값이 gctrace 의 ${sizes[key]} MB 와 맞지 않는다`,
			);
		}
	}
	// 화면에 적는 버리기 전 값 (MiB, 소수 둘째 자리). 보는 사람이 이 숫자로 계산해도 같은 목표가 나와야 한다
	const exactMiB = Object.fromEntries(
		Object.entries(exact).map(([key, bytes]) => [
			key,
			(bytes / MIB).toFixed(2),
		]),
	);
	const shown = Object.fromEntries(
		Object.entries(exactMiB).map(([key, text]) => [key, Number(text)]),
	);
	const goalOf = (gogc) => {
		const fromBytes = floorMiB(heapGoal({ ...exact, gogc }));
		const fromShown = Math.floor(heapGoal({ ...shown, gogc }));
		if (fromBytes !== fromShown) {
			throw new Error(
				`go-gc 대본: GOGC=${gogc} 의 목표가 화면의 숫자로 계산한 값(${fromShown})과 다르다 (${fromBytes})`,
			);
		}
		return fromBytes;
	};
	if (goalOf(100) !== base.goal) {
		throw new Error(
			"go-gc 대본: 버리기 전 값으로 계산한 목표가 gctrace 와 다르다",
		);
	}
	const others = MEASURED.otherGoals.map(({ gogc, goal: measured }) => {
		if (goalOf(gogc) !== measured) {
			throw new Error(
				`go-gc 대본: GOGC=${gogc} 의 목표 ${goalOf(gogc)} 이 gctrace 의 ${measured} 과 다르다`,
			);
		}
		return { gogc, goal: measured };
	});
	if (
		limited.live !== base.live ||
		!(limited.goal < goal) ||
		!(limited.goal < MEASURED.limitMiB)
	) {
		throw new Error("go-gc 대본: limit 을 건 실행의 값이 그림의 전제와 다르다");
	}
	return {
		...sizes,
		roots: sizes.stack + sizes.globals,
		gogc: 100,
		goal,
		others,
		exactMiB,
		limit: MEASURED.limitMiB,
		limitGoal: limited.goal,
		axisMax: 30,
	};
})();

// 06 의 톱니: heap 은 할당으로 자라다가 GC 가 돌면 live heap 만 남는다.
// 실제 runtime 은 mark 가 목표에서 끝나도록 그보다 조금 앞에서 GC 를 시작한다. 이 그림은 gctrace 가 찍은 값
// (18->18->8, 14->14->8: mark 시작 · mark 끝 · live)대로 목표에 닿으면 바로 live 로 떨어지게 그렸다.
// 가로는 화면 시간이고 실제 시간과 비례하지 않는다
export const SAW = (() => {
	const t0 = S.pacer + 0.9;
	const end = S.recap;
	// GOGC=100 일 때 GC 사이가 화면 2.2초가 되는 할당 속도 (MiB/초)
	const rate = (PACER.goal - PACER.live) / 2.2;
	// 자막이 GOMEMLIMIT 을 말하기 시작한 바로 뒤에 limit 이 걸린다
	const limitAt = CUT.limit + 0.1;
	const goalAt = (t) => (t >= limitAt ? PACER.limitGoal : PACER.goal);
	const points = [{ t: t0, heap: PACER.live }];
	const gcs = [];
	let t = t0;
	let heap = PACER.live;
	for (let guard = 0; guard < 100 && t < end; guard++) {
		const hit = t + (goalAt(t) - heap) / rate;
		if (t < limitAt && hit > limitAt) {
			// 목표에 닿기 전에 limit 이 걸린다. 여기서부터 목표가 낮아진다
			heap += (limitAt - t) * rate;
			t = limitAt;
			points.push({ t, heap });
			if (heap >= goalAt(t)) {
				throw new Error(
					"go-gc 대본: limit 이 걸리는 순간 heap 이 새 목표보다 작아야 한다",
				);
			}
			continue;
		}
		if (hit >= end) {
			points.push({ t: end, heap: heap + (end - t) * rate });
			break;
		}
		const goal = goalAt(t);
		points.push({ t: hit, heap: goal }, { t: hit, heap: PACER.live });
		gcs.push({ t: hit, goal });
		t = hit;
		heap = PACER.live;
	}
	return { t0, end, rate, limitAt, points, gcs, goalAt };
})();

// terminal 의 두 명령: [명령을 치기 시작, 다 침, 출력이 찍힘]. 둘째는 limit 이 걸리는 순간부터 친다.
// 코드 창(stage.js)과 로그가 같이 쓴다
export const TERM_AT = [
	[S.sweep + 0.2, S.sweep + 0.8, S.sweep + 1.0],
	[SAW.limitAt, CUT.limit + 0.6, CUT.limit + 0.7],
];

// 06 의 연출 시각. 그림(stage.js) · 로그 · 상태 줄이 같이 쓴다
export const PT = {
	goalIn: S.pacer + 1.9, // 목표 선이 나타난다 (톱니가 처음 닿기 전)
	formula: CUT.goal + 0.2, // 목표를 정하는 식
	result: CUT.goal + 1.0, // 식에 숫자를 넣은 줄
	others: CUT.goal + 3.4, // GOGC 가 다를 때의 목표
	// limit 때문에 목표가 내려간다. 선은 0.6초(motion.move)에 걸쳐 내려오는데, 새 목표의 첫 GC(SAW.gcs)는
	// 그 끝보다 조금 먼저 닿는다 (그때 선은 거의 다 내려와 있다)
	goalDrop: SAW.limitAt + 0.2,
	// 내려가는 선이 절반쯤 왔을 때 목표의 숫자가 바뀐다 (그림의 이름표와 상태 줄이 같은 순간에 바뀐다)
	goalFlip: SAW.limitAt + 0.5,
	cycles: CUT.limit + 3.5, // GC 횟수 비교
};

// ───────── 자막 ─────────
const n = (x) => `<em>${x}</em>`;
const em = (cls, x) => `<em class="${cls}">${x}</em>`;
const { rootA: A, rootB: B, child: CH, moved: MV } = CAST;

// 다음 자막이 시작할 때까지 보인다. object 이름과 숫자는 모델에서 읽는다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `Go 의 object 는 heap 에 놓이고 ${em("cyan", "pointer")}&nbsp;로 서로 이어진다.`,
	},
	{
		start: CUT.root,
		html: `GC(Garbage Collector) 는 goroutine stack 과 global 변수 같은 ${n("root")}&nbsp;에서 pointer 를 따라간다.`,
	},
	{
		// 안 닿는 object 가 red 로 드러나는 때 (stage.js 의 TL.unreach). 앞 자막이 풀이를 넣고 세 줄이 되어 나눴다
		start: CUT.root + 4.1,
		html: `닿는 object 만 ${em("green", "살린다")}.`,
	},
	{
		start: S.mark + 0.1,
		html: "mark 는 진행을 세 가지 색으로 기록한다. 처음에는 모두 흰색, 아직 못 본 object 다.",
	},
	{
		start: CUT.grey,
		html: `root 가 가리키는 ${A} 와 ${B} 는 ${em("yellow", "회색")}이 된다. 봤지만 그 안의 pointer 는 아직 안 봤다.`,
	},
	{
		start: CUT.scan,
		html: `회색 ${A} 를 꺼내 ${n("scan")}&nbsp;한다. ${A} 가 가리키는 ${CH} 가 회색이 되고 ${A} 는 ${em("green", "검정")}이 된다.`,
	},
	{
		start: CUT.black,
		html: "검정은 안의 pointer 까지 다 본 object 다. 회색이 없어질 때까지 되풀이한다.",
	},
	{
		start: S.race + 0.1,
		// goroutine 은 제 stack 이 scan 될 때 잠깐 멈추고, 할당이 빠르면 mark 를 거든다 (assist). 멈추지 않는 것은
		// program 전체다 (go.dev/doc/gc-guide 의 Latency 절)
		html: `mark 동안 program 전체를 멈추지는 않는다. 그&nbsp;사이 ${em("blue", "program")}&nbsp;이 pointer 를 바꾼다.`,
	},
	{
		start: CUT.moved,
		html: `${MV} 를 가리키는 pointer 가 회색 ${B} 에서 검정 ${A} 로 옮겨졌다.`,
	},
	{
		start: CUT.noRescan,
		html: `write barrier 가 없다면 GC 는 검정 ${A} 를 다시 scan&nbsp;하지 않는다. ${B} 에는 이제 ${MV} 가 없다.`,
	},
	{
		start: CUT.lost,
		html: `${MV} 는 살아 있는데 ${em("red", "흰색")}으로 남아 쓰레기로 지워진다.`,
	},
	{
		start: S.barrier + 0.1,
		html: `실제로는 mark 동안 ${n("write barrier")}&nbsp;가 켜져 있다. 같은&nbsp;쓰기를 다시 보자.`,
	},
	{
		start: CUT.shade,
		html: `pointer 를 쓰기 직전에 끼어들어 옛 값과 새 값을 둘 다 ${em("yellow", "회색")}으로 칠한다.`,
	},
	{
		start: CUT.hybrid,
		// 옛 값을 칠하는 쪽이 삭제 barrier(Yuasa), 새 값을 칠하는 쪽이 삽입 barrier(Dijkstra)다 (runtime/mbarrier.go)
		// 괄호 앞을 띄우고 &nbsp; 로 묶었다. 붙여 쓰면 "삭제" 와 "(옛 값)" 사이에서 줄이 갈린다
		html: "Go 1.8 부터 쓰는 hybrid write barrier 는 삭제&nbsp;(옛&nbsp;값)와 삽입&nbsp;(새&nbsp;값) barrier 를 합쳤다.",
	},
	{
		start: CUT.done,
		html: `이제 ${MV} 를 놓치지 않는다. 회색이 다 없어지면 mark 가 끝나고, 남은 흰색이 ${em("red", "쓰레기")}다.`,
	},
	{
		start: S.sweep + 0.1,
		html: `program 을 멈추는 ${em("red", "STW")}(Stop-The-World)&nbsp;는 mark 의 시작과 끝 두&nbsp;번이다. Go 1.8 부터 보통 100µs 아래다.`,
	},
	{
		start: CUT.sweep,
		html: `${n("sweep")}&nbsp;은 다시 program 과 함께 돈다. 흰색 object 의 memory 를 거둬 다음 할당에 쓴다.`,
	},
	{
		start: S.pacer + 0.1,
		html: `다음 GC 의 시작은 ${n("pacer")}&nbsp;가 정한다. heap 이 목표&nbsp;크기에 닿기 전에 mark 를 끝내려 한다.`,
	},
	{
		start: CUT.goal,
		html: `GOGC=${PACER.gogc} 이면 목표는 live heap 에 live heap 과 root 의 ${PACER.gogc}% 를 더한 값이다. 여기서는 ${n(`${PACER.goal} MiB`)}&nbsp;다.`,
	},
	{
		start: CUT.limit,
		html: `${em("red", "GOMEMLIMIT")}&nbsp;는 runtime 의 memory 에 soft limit 을 건다. 가까워지면 목표를 낮춰 GC 가 더 자주 돈다.`,
	},
	{
		start: S.recap + 0.1,
		html: `program 은 아주 잠깐만 멈춘다. 대신 mark 동안 GC 가 CPU(Central Processing Unit) 의 ${em("red", "25%")}&nbsp;를 쓴다.`,
	},
	{
		start: CUT.greenTea,
		// Green Tea 도 object 마다 mark 됨 · scan 됨 두 bit 로 세 색을 적는다 (runtime/mgcmark_greenteagc.go)
		html: "Go 1.26 부터 기본인 Green Tea 는 작은 object 를 page 단위로 모아 scan 한다. 세 색은 그대로다.",
	},
].map((c, i, list) => ({
	...c,
	// 마지막 자막은 end 를 duration 뒤로 두어 끝 화면(t = duration)에도 남게 한다
	end: i + 1 < list.length ? list[i + 1].start : DURATION + 1,
}));
// 단계 경계에서는 앞 자막이 단계 끝에 맞춰 사라지고 새 자막이 0.1초 뒤에 뜬다
for (const c of CAPTIONS) {
	const step = STEPS.find((s) => Math.abs(s.start + 0.1 - c.end) < 1e-6);
	if (step) c.end = step.start;
}

// ───────── side 의 코드 창 ─────────
// 셋을 같은 자리에서 바꿔 끼운다. 실제 Go code 와 실제 출력이다.
// - main.go: 예시 프로그램의 일부. gofmt 의 tab 대신 공백 네 칸으로 적었다. 쓰기 두 줄은 모델의 WRITES 와 같은 글자다
// - write barrier: cmd/compile/internal/ssa/writebarrier.go 의 주석에 있는 code 와 runtime/mbarrier.go 의
//   주석에 있는 pseudocode 그대로다 (go1.27.3). 한글 주석 두 줄만 이 편이 붙였다
// - terminal: 위 MEASURED 의 명령과 출력. 맨 위의 shell 주석 일곱 줄은 gctrace 한 줄을 읽는 법이다
export const CODE_MAIN = [
	"type Node struct {",
	"    left, right *Node",
	"}",
	"",
	"var cache *Node // global 변수: root",
	"",
	"func main() {",
	"    a := build() // stack 의 a: root",
	"    // mark 도중에도 program 은 돈다",
	...WRITES.map((w) => `    ${w.code}`),
	"    runtime.KeepAlive(a)",
	"}",
];
export const MAIN_LINE = { global: 4, stack: 7, writes: [9, 10] };

export const CODE_BARRIER = [
	"// compiler 가 pointer 쓰기 *ptr = val 을",
	"// 이렇게 바꾼다 (ssa/writebarrier.go)",
	"if writeBarrier.enabled {",
	"    buf := gcWriteBarrier2()",
	"    buf[0] = val",
	"    buf[1] = *ptr",
	"}",
	"*ptr = val",
	"",
	"// runtime/mbarrier.go 의 pseudocode",
	"writePointer(slot, ptr):",
	"    shade(*slot)",
	"    if current stack is grey:",
	"        shade(ptr)",
	"    *slot = ptr",
];
export const BARRIER_LINE = {
	guard: 2,
	record: [4, 5],
	store: 7,
	shades: [11, 13],
};

// gctrace 한 줄을 읽는 법 (shell 주석). runtime 문서(runtime/extern.go 의 gctrace 설명)를 옮겼다:
//   #+#+# ms clock  phase 마다의 wall-clock 시간: STW sweep termination · concurrent mark and scan · STW mark termination
//   #+#/#/#+# ms cpu  같은 phase 의 CPU 시간 (mark 는 assist / background / idle 로 나눠 적는다)
//   #->#-># MB  heap size at GC start, at GC end, and live heap
//   # MB goal  goal heap size
//   # MB stacks · # MB globals  estimated scannable stack size · scannable global size
// 한 줄은 terminal 에서 가장 긴 줄(둘째 명령)보다 길면 안 된다 (코드 창의 글자 크기가 그 줄에 맞춰져 있다)
export const TERM_LEGEND = [
	"# gctrace 는 GC 한 번에 한 줄을 찍는다",
	"# (화면에는 다섯 줄로 나눠 적었다)",
	"#   a+b+c ms clock: STW · 동시 mark · STW",
	"#   cpu: 같은 구간의 CPU 시간",
	"#   x->y->z MB: GC 시작 · 끝 · live heap",
	"#   goal: 이 cycle 의 heap 목표",
	"#   stacks · globals: scan 할 root 크기",
];
// terminal 의 app 은 위 main.go 와 다른 program 이다 (MEASURED 의 설명). 명령 바로 위의 shell 주석으로 그 점을 밝힌다
export const TERM_NOTE = `# app: ${TRACES[0].live} MiB 를 쥐고 ${MEASURED.allocMiB} MiB 를 할당한다`;
export const CODE_TERM = [
	...TERM_LEGEND,
	TERM_NOTE,
	MEASURED.commands[0],
	...TRACES[0].lines,
	"",
	MEASURED.commands[1],
	...TRACES[1].lines,
];
// 창은 한 번에 TERM_ROWS 줄을 보인다. 05 에는 읽는 법부터 첫 출력까지가 창을 채우고, 06 에서 둘째 명령을 칠 때
// TERM_SCROLL 줄을 위로 밀어 app 주석부터 둘째 출력까지가 창을 채운다
export const TERM_SCROLL = TERM_LEGEND.length;
export const TERM_ROWS = CODE_TERM.length - TERM_SCROLL;
const TERM_FIRST = TERM_LEGEND.length + 1;
const TERM_SECOND = TERM_FIRST + TRACES[0].lines.length + 2;
export const TERM_LINE = {
	command: [TERM_FIRST, TERM_SECOND],
	clock: TERM_FIRST + 2,
	goal: [TERM_FIRST + 4, TERM_FIRST + 5],
	limitGoal: TERM_SECOND + 4,
	// 명령 하나와 그 출력이 차지하는 줄 범위 [명령 줄, 끝 줄 다음)
	blocks: [
		[TERM_FIRST, TERM_FIRST + TRACES[0].lines.length + 1],
		[TERM_SECOND, TERM_SECOND + TRACES[1].lines.length + 1],
	],
};
{
	// 줄 번호가 가리키는 줄이 맞는지 확인한다 (줄을 더하거나 빼면 바로 알린다)
	const checks = [
		[CODE_TERM[TERM_LINE.command[0]] === MEASURED.commands[0], "첫 명령"],
		[CODE_TERM[TERM_LINE.command[1]] === MEASURED.commands[1], "둘째 명령"],
		[CODE_TERM[TERM_LINE.clock].includes("ms clock"), "clock 줄"],
		[
			CODE_TERM[TERM_LINE.goal[0]].includes(`${TRACES[0].goal} MB goal`),
			"goal 줄",
		],
		[CODE_TERM[TERM_LINE.goal[1]].includes("MB stacks"), "stacks 줄"],
		[
			CODE_TERM[TERM_LINE.limitGoal].includes(`${TRACES[1].goal} MB goal`),
			"limit 의 goal 줄",
		],
		[
			TERM_LINE.blocks[0][1] === TERM_ROWS,
			"첫 화면(읽는 법 + 첫 명령과 출력)의 줄 수",
		],
		[TERM_LINE.blocks[1][1] === CODE_TERM.length, "둘째 출력의 끝"],
	];
	for (const [ok, what] of checks) {
		if (!ok) throw new Error(`go-gc 대본: terminal 의 ${what} 번호가 틀렸다`);
	}
}

// ───────── 07 의 정리 ─────────
// 한 줄은 40px 글자로 main 폭(1144px) 안에 들어가야 한다
export const RECAP = [
	{
		title: "얻는 것",
		mark: "+",
		tone: "good",
		items: [
			// goroutine 하나하나는 stack scan · assist 로 잠깐씩 멈춘다. 멈추지 않는 것은 program 전체다
			"mark 와 sweep 동안 program 전체를 멈추지는 않는다",
			"STW 는 cycle 마다 두 번, 보통 100µs 아래다",
		],
	},
	{
		title: "치르는 값",
		mark: "−",
		tone: "bad",
		items: [
			"mark 동안 GC 가 CPU 의 25% 를 쓴다",
			// 검사(`if writeBarrier.enabled`)는 늘 붙고, 두 pointer 를 적는 일은 mark 동안만 한다.
			// stack 에 쓰는 pointer 에는 붙지 않는다 (ssa/writebarrier.go 의 needwb: IsStackAddr 이면 barrier 없음)
			"stack 밖의 pointer 쓰기에 barrier 검사가 붙는다",
		],
	},
	{
		title: "조절",
		mark: "·",
		tone: "info",
		items: ["GOGC 를 올리면 GC 는 드물어지고 memory 는 더 쓴다"],
	},
];
// Go release notes 에서 확인한 버전
export const VERSIONS = [
	["1.5", "concurrent GC"],
	["1.8", "hybrid write barrier"],
	["1.19", "GOMEMLIMIT"],
	["1.26", "Green Tea 가 기본"],
];

// ───────── write barrier 가 한 일 ─────────
// barrier 사건 하나를 옛 값 · 새 값의 두 부분으로 푼다 (자막이 말하는 순서). write barrier 칩(stage.js)과 로그가 같이 쓴다.
// kind: shade 방금 회색으로 칠함 · seen 이미 칠해져 있음 · skip nil 이라 칠할 것이 없음.
// nil 은 건너뛴다: runtime 은 buffer 를 비울 때 nil pointer 를 걸러 내고 (runtime/mwbbuf.go "nil pointers are very
// common, especially for the "old" values. Filter out these"), 새 값이 nil 인 쓰기는 compiler 가 옛 값 하나만 적게 한다
const BARRIER_ROLES = [
	["old", "옛 값", (e) => e.old],
	["new", "새 값", (e) => e.val],
];
export const barrierParts = (e) =>
	BARRIER_ROLES.map(([role, name, valueIn]) => {
		const obj = valueIn(e);
		const mark = e.marks.find((m) => m.role === role);
		if (obj == null) {
			return { role, name, obj, kind: "skip", text: `${name} nil 건너뜀` };
		}
		const m = need(mark, `${e.code} 의 ${name} 기록`);
		return m.shaded
			? {
					role,
					name,
					obj,
					kind: "shade",
					was: m.was,
					text: `${name} ${obj} → 회색`,
				}
			: {
					role,
					name,
					obj,
					kind: "seen",
					was: m.was,
					text: `${name} ${obj} 이미 회색`,
				};
	});

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 회색이 됨(대기) yellow · 검정이 됨(확정) green · program 의 쓰기 blue · 놓침 · 해제 · STW red ·
// 지금 봐야 할 값 accent · 따라간 경로 cyan. 그 밖은 회색 점이다
const list = (ids) => ids.join(" · ");
const COLOR_NAME = { white: "흰색", grey: "회색", black: "검정" };
const rootOf = (id) =>
	need(
		ROOTS.find((r) => r.id === id),
		`root ${id}`,
	);

const rootEntry = (e) => {
	const r = rootOf(e.root);
	return {
		t: e.t,
		tone: "yellow",
		title: `root  ${r.id} 의 ${r.name} → ${e.obj}`,
		detail: `${e.obj}  ${COLOR_NAME[e.was]} → ${COLOR_NAME[e.after.color[e.obj]]}`,
	};
};
// scan 한 번을 한 항목으로: 따라간 pointer 마다 무슨 일이 있었는지 적는다
const scanEntries = (branch) =>
	SCANS.filter((s) => s.branch === branch).map((s) => {
		const visits = SEQ.filter(
			(e) =>
				e.type === "visit" && e.obj === s.obj && e.t >= s.from && e.t <= s.to,
		);
		const found = visits.length
			? visits
					.map((v) =>
						v.shaded
							? `${v.to} ${COLOR_NAME[v.was]} → 회색`
							: `${v.to} 는 이미 ${COLOR_NAME[v.was]}`,
					)
					.join(" · ")
			: "pointer 없음";
		return {
			t: s.to,
			tone: "good",
			title: `scan ${s.obj}  회색 → 검정`,
			detail: found,
		};
	});
const barrierEntry = (e) => ({
	t: e.t,
	tone: "yellow",
	title: `barrier  ${e.code}`,
	detail: barrierParts(e)
		.map((p) =>
			p.kind === "shade"
				? `${p.name} ${p.obj} ${COLOR_NAME[p.was]} → 회색`
				: p.text,
		)
		.join(" · "),
});
const storeEntry = (e) => ({
	t: e.t,
	tone: "blue",
	title: `store  ${e.slot.obj}.${e.slot.field} = ${e.val ?? "nil"}`,
	detail:
		e.val == null
			? `${e.slot.obj} → ${e.old} pointer 가 사라진다`
			: `${COLOR_NAME[e.ownerColor]} ${e.slot.obj} → ${COLOR_NAME[e.valColor]} ${e.val}`,
});
const [raceS0, raceS1] = E.raceStores;
const LIVE0 = reachable(E.start.after.heap);
const counts = (e) => countColors(e.after);

export const LOG_ENTRIES = [
	// 01: root 에서 닿는 object
	{
		t: CUT.root + 3.6,
		tone: "cyan",
		title: `root 에서 닿는 object  ${LIVE0.length}개`,
		detail: `${list(LIVE0)} · 안 닿음: ${list(CAST.garbage)}`,
	},
	// 02
	{
		t: E.start.t,
		title: "GC cycle 시작 · mark",
		detail: `object ${counts(E.start).white}개 모두 흰색`,
	},
	...E.roots.map(rootEntry),
	...scanEntries("common"),
	// 03: write barrier 가 없다는 가정
	{
		t: raceS0.t,
		tone: "bad",
		title: `program  ${raceS0.code}`,
		detail: `${COLOR_NAME[raceS0.ownerColor]} ${raceS0.slot.obj} → ${COLOR_NAME[raceS0.valColor]} ${raceS0.val} · barrier 없음`,
	},
	{
		t: raceS1.t,
		tone: "blue",
		title: `program  ${raceS1.code}`,
		detail: `${raceS1.slot.obj} → ${raceS1.old} pointer 가 사라진다`,
	},
	...scanEntries("race"),
	{
		t: E.raceDone.t,
		tone: "bad",
		title: `mark 끝 · 흰색 ${list(E.raceDone.garbage)}`,
		detail: `${list(E.raceDone.lost)} 는 root 에서 닿는다 · 놓침`,
	},
	// 04: write barrier
	{
		t: S.barrier + 0.3,
		tone: "accent",
		title: "write barrier 켜짐",
		detail: `scan ${E.blackFirst.obj} 직후로 되돌림`,
	},
	...E.barriers.map(barrierEntry),
	...E.stores.map(storeEntry),
	...scanEntries("barrier"),
	{
		t: E.done.t,
		tone: "good",
		title: `mark 끝 · 흰색 ${list(E.done.garbage)}`,
		detail: `놓친 object ${E.done.lost.length}개 · 흰색은 모두 쓰레기`,
	},
	// 05: STW 와 sweep
	{
		t: S.sweep + 1.2,
		tone: "bad",
		title: `STW  ${TRACES[0].clock[0]} ms · ${TRACES[0].clock[2]} ms`,
		detail: `그 사이 mark ${TRACES[0].clock[1]} ms (이 실행에서)`,
	},
	...E.sweeps.map((e) => ({
		t: e.t,
		tone: "bad",
		title: `sweep  ${e.obj} 해제`,
		detail: `남은 object ${e.after.alive.length}개`,
	})),
	{
		t: E.sweepDone.t,
		tone: "good",
		title: "sweep 끝",
		detail: `object ${E.sweepDone.kept.length}개 · 다시 모두 흰색`,
	},
	// 06: pacer
	{
		t: SAW.t0,
		title: `pacer  GOGC=${PACER.gogc}`,
		detail: `live ${PACER.live} · stack ${PACER.stack} · global ${PACER.globals} MiB`,
	},
	{
		t: PT.result,
		tone: "accent",
		title: `heap 목표  ${PACER.goal} MiB`,
		detail: `${PACER.live} + (${PACER.live} + ${PACER.stack} + ${PACER.globals}) × ${PACER.gogc} / 100`,
	},
	{
		t: PT.others,
		title: PACER.others
			.map((o) => `GOGC=${o.gogc} → ${o.goal} MiB`)
			.join(" · "),
		// 화면의 식은 MiB 아래를 버린 정수라, 그 정수로 계산하면 이 값과 어긋난다. 버리기 전 값을 같이 적는다.
		// 로그 한 줄에 들어가게 짧게 적었다 (내림 = MiB 아래를 버림)
		detail: `${PACER.exactMiB.live} · ${PACER.exactMiB.stack} · ${PACER.exactMiB.globals} MiB 로 계산 · 내림`,
	},
	{
		// terminal 에 둘째 실행의 출력이 찍힐 때 (그 출력에서 읽은 값이다)
		t: TERM_AT[1][2],
		tone: "bad",
		title: `GOMEMLIMIT=${PACER.limit}MiB`,
		detail: `heap 목표 ${PACER.goal} → ${PACER.limitGoal} MiB (이 실행에서)`,
	},
	{
		t: PT.cycles,
		title: `GC 횟수  ${MEASURED.cycles[0]} → ${MEASURED.cycles[1]}`,
		detail: `${MEASURED.allocMiB} MiB 를 할당하는 동안 (이 실행에서)`,
	},
	{
		t: S.recap + 0.9,
		tone: "good",
		title: "Done",
		detail: "mark · write barrier · sweep · pacer",
	},
].sort((a, b) => a.t - b.t);

// ───────── GC phase ─────────
// runtime/mgc.go 머리말의 네 단계. stw 는 program 을 멈추는 단계다.
// 화면 시각: 첫 STW 는 mark 가 시작하기(E.start) 직전에 잠깐, 둘째 STW 는 05 의 첫 자막 동안 보인다
export const PHASES = [
	{ id: "sweepTerm", name: "sweep termination", stw: true },
	{ id: "mark", name: "mark", stw: false },
	{ id: "markTerm", name: "mark termination", stw: true },
	{ id: "sweep", name: "sweep", stw: false },
];
export const PHASE_AT = [
	[S.mark + 0.4, "sweepTerm"],
	[E.start.t, "mark"],
	[S.sweep + 0.4, "markTerm"],
	[CUT.sweep, "sweep"],
];
export function phaseAt(t) {
	let id = null;
	for (const [at, phase] of PHASE_AT) if (t >= at) id = phase;
	return id
		? need(
				PHASES.find((p) => p.id === id),
				`phase ${id}`,
			)
		: null;
}

// write barrier 의 상태. mark 동안 켜져 있고 sweep 으로 넘어가며 꺼진다 (mgc.go 의 2a · 4a).
// 03 은 "없다면" 의 가정이다
export function barrierAt(t) {
	if (t >= S.race && t < S.barrier) return "none";
	const phase = phaseAt(t);
	return phase && (phase.id === "mark" || phase.id === "markTerm")
		? "on"
		: "off";
}

// ───────── 하단 상태 줄 ─────────
const colorTimes = (to) =>
	OBJECT_IDS.flatMap((id) =>
		COLOR_CHANGES[id].filter((c) => c.to === to).map((c) => c.t),
	);
const changed = {
	phase: PHASE_AT.map(([at]) => at),
	barrier: [E.start.t, S.race, S.barrier, CUT.sweep],
	white: [E.start.t, E.sweepDone.t],
	grey: colorTimes("grey"),
	black: colorTimes("black"),
	goal: [PT.goalIn, PT.goalFlip],
	limit: [SAW.limitAt],
};
const BARRIER_TEXT = { on: "켜짐", off: "꺼짐", none: "없음 (가정)" };

export function statusAt(t) {
	if (t >= S.pacer) {
		const limited = t >= SAW.limitAt;
		const goalShown = t >= PT.goalIn;
		// 07(정리)에서는 06 의 마지막 값만 남기고 강조색을 뺀다. 지금 봐야 할 것은 main 의 정리다
		const tone = (name) => (t >= S.recap ? undefined : name);
		return [
			{ label: "GOGC", value: String(PACER.gogc) },
			{ label: "live heap", value: `${PACER.live} MiB`, tone: tone("good") },
			{ label: "GC root", value: `${PACER.roots} MiB` },
			{
				label: "heap 목표",
				value: goalShown
					? `${t >= PT.goalFlip ? PACER.limitGoal : PACER.goal} MiB`
					: "-",
				tone: goalShown ? tone("accent") : undefined,
				changedAt: changed.goal,
			},
			{
				label: "GOMEMLIMIT",
				value: limited ? `${PACER.limit}MiB` : "-",
				tone: limited ? tone("bad") : undefined,
				changedAt: changed.limit,
			},
		];
	}
	const phase = phaseAt(t);
	const st = stateAt(t);
	const c = st ? countColors(st) : null;
	const barrier = barrierAt(t);
	return [
		{
			label: "phase",
			value: phase ? phase.name : "-",
			tone: phase ? (phase.stw ? "bad" : "accent") : undefined,
			changedAt: changed.phase,
		},
		{
			label: "program",
			value: phase?.stw ? "멈춤 (STW)" : "실행 중",
			tone: phase?.stw ? "bad" : undefined,
			changedAt: changed.phase,
		},
		{
			label: "write barrier",
			value: BARRIER_TEXT[barrier],
			tone: barrier === "none" ? "bad" : undefined,
			changedAt: changed.barrier,
		},
		{
			label: "흰색",
			value: c ? String(c.white) : "-",
			changedAt: changed.white,
		},
		{
			label: "회색",
			value: c ? String(c.grey) : "-",
			tone: c?.grey ? "yellow" : undefined,
			changedAt: changed.grey,
		},
		{
			label: "검정",
			value: c ? String(c.black) : "-",
			tone: c?.black ? "good" : undefined,
			changedAt: changed.black,
		},
	];
}
