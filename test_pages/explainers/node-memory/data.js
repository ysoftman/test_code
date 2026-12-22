/*
 * Node Memory 편의 화면 내용과 시각표.
 *
 * 같은 k8s 노드의 메모리 사용률이 Grafana 대시보드(kubectl top pod 와 같은 기준)와 노드 알람에서 다르게 보이는 이유를 다룬다.
 *
 * 값의 출처:
 * - 대시보드 식: container_memory_working_set_bytes{container!=""} 의 노드별 합 / kube_node_status_allocatable{resource="memory"}.
 *   working set 은 cAdvisor 가 cgroup 의 메모리 사용량에서 inactive_file 을 뺀 값이다 (cAdvisor container/libcontainer).
 *   kubectl top pod 도 같은 컨테이너 working set 을 쓴다.
 * - 노드 working set: kubectl top node 는 kubelet 의 node_memory_working_set_bytes 를 쓴다 (metrics-server
 *   pkg/scraper/client/resource/decode.go). 노드 전체의 사용량에서 inactive_file 만 뺀 값이라 컨테이너 밖도 센다.
 *   kubelet eviction 의 memory.available 은 capacity − 노드 working set 이고, active_file 은 회수할 수 없는 것으로
 *   친다 (kubernetes.io "Node-pressure Eviction"). 그래서 MemAvailable 이 넉넉해도 eviction 이 먼저 날 수 있다.
 * - OOM 이 나는 때: cgroup v2 의 memory.max 는 사용량(memory.current)이 한도에 닿고 회수로 줄지 않을 때 OOM 을 낸다
 *   (Documentation/admin-guide/cgroup-v2.rst). active 파일 캐시도 inactive 로 내린 뒤 회수된다. working set ≤ 사용량 ≤ limit
 *   이므로 working set 은 OOM 기준이 아니라, limit 에 가까우면 위험하다는 신호다.
 * - 노드 알람 식: 1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes (node-exporter, /proc/meminfo).
 *   MemAvailable 은 커널이 "새로 쓸 수 있다" 고 어림한 양이다: MemFree + 파일 캐시 + 회수할 수 있는 slab 에서
 *   커널이 남겨 둘 몫을 뺀 값 (Documentation/filesystems/proc.rst, mm/show_mem.c 의 si_mem_available).
 * - active · inactive 목록: 처음 읽은 파일 페이지는 inactive 에 들어가고, 거기 있는 동안 다시 쓰이면 active 로 오른다.
 *   메모리가 모자라면 inactive 끝부터 회수하고, active 가 inactive 보다 너무 크면 active 끝을 inactive 로 내린다.
 *   dirty 페이지는 디스크에 먼저 쓴 뒤 회수한다 (mm/vmscan.c, mm/swap.c 의 mark_page_accessed). 실제 커널은 이보다
 *   복잡하다 (MGLRU, refault 거리 등). 이 편은 두 목록 모델만 그린다.
 * - 노드 값은 실제 노드(master 1대, worker 2대)를 같은 시각에 잰 값을 반올림한 예시다. anon 은 컨테이너의 anon(rss),
 *   active 는 working set − rss 로 근사한 컨테이너의 active 파일 캐시, "컨테이너 밖" 은 (MemTotal − MemAvailable) − rss 다.
 *   allocatable 과 MemTotal 의 차이(0.1G 안팎)는 무시했다.
 */

// ───────── 예시 값. 화면의 숫자는 전부 여기서 나온다 ─────────

// G 단위. dash = anon + active (대시보드), alarm = anon + outside (노드 알람)
export const NODES = [
	{
		key: "master",
		name: "master",
		note: "캐시 거의 없음",
		total: 11.5,
		anon: 3.8,
		active: 0.7,
		outside: 1.6,
	},
	{
		key: "wa",
		name: "worker A",
		note: "캐시 많음",
		total: 251,
		anon: 36,
		active: 20,
		outside: 10,
	},
	{
		key: "wb",
		name: "worker B",
		note: "캐시 적음",
		total: 251,
		anon: 32,
		active: 9,
		outside: 12,
	},
].map((n) => ({
	...n,
	dash: n.anon + n.active,
	alarm: n.anon + n.outside,
}));

// 숫자 모양. 소수 한 자리까지 쓰고, 정수면 소수점을 뺀다 (11.5G, 0.9G, 10G). % 는 소수 한 자리
export const fmtNum = (g) => {
	const r = Math.round(g * 10) / 10;
	return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
export const fmtG = (g) => `${fmtNum(g)}G`;
export const pctOf = (g, total) => (g / total) * 100;
export const fmtPct = (p) => `${p.toFixed(1)}%`;

// ───────── 코드 창: 두 식과 /proc/meminfo ─────────
// 줄은 36칸(container_memory_working_set_bytes 줄) 안에서 끊었다. meminfo 값은 worker A 의 예시다

export const CODE = [
	"# 대시보드 (kubectl top pod 기준)",
	"sum by (node) (",
	"  container_memory_working_set_bytes",
	'    {container!=""})',
	"/ sum by (node) (",
	"  kube_node_status_allocatable",
	'    {resource="memory"})',
	"",
	"# 노드 알람 · 노드 사용률 스크립트",
	"1 - node_memory_MemAvailable_bytes",
	"  / node_memory_MemTotal_bytes",
	"",
	"# working set",
	"#   = 사용량 - inactive file",
	"# MemAvailable",
	"#   ≈ free + 파일 캐시",
	"#     + 회수 가능한 slab",
	"",
	"# /proc/meminfo (worker A, 예시)",
	"# MemTotal          251G",
	"# AnonPages          37G",
	"# Active(file)       25G",
	"# Inactive(file)    146G",
	"# MemAvailable      205G",
];
// 코드 창 줄 번호 (0부터). 줄 내용으로 찾으므로 CODE 에 줄을 더하거나 빼도 어긋나지 않는다
const lineOf = (head) => CODE.findIndex((l) => l.startsWith(head));
const lines = (from, to) =>
	Array.from({ length: to - from + 1 }, (_, i) => from + i);
export const LINE = {
	dash: lines(lineOf("# 대시보드"), lineOf('    {resource="memory"})')),
	alarm: lines(lineOf("# 노드 알람"), lineOf("  / node_memory_MemTotal")),
	wsDef: lines(lineOf("# working set"), lineOf("#   = 사용량")),
	availDef: lines(lineOf("# MemAvailable"), lineOf("#     + 회수")),
	wsMinus: lineOf("#   = 사용량"),
	availCache: lineOf("#   ≈ free"),
	anonPages: lineOf("# AnonPages"),
	fileLru: [lineOf("# Active(file)"), lineOf("# Inactive(file)")],
};

// ───────── 01 · 05: 노드 셋 ─────────

export const TAG = { dash: "대시보드", alarm: "노드 알람" };
export const LEGEND = {
	dash: "대시보드 · working set / allocatable",
	alarm: "노드 알람 · 1 − MemAvailable / MemTotal",
};
export const SCALE_MAX = 50; // 01 막대의 축 끝 (%)
export const AXIS = [0, 25, 50];
export const HIGHER = { dash: "대시보드가 높다", alarm: "노드 알람이 높다" };
export const INTRO_NOTE = "예시 값 · 같은 시각에 잰 노드 셋";

export const CASE_LEGEND = [
	{ kind: "anon", text: "anon" },
	{ kind: "active", text: "active 파일 캐시" },
	{ kind: "outside", text: "컨테이너 밖" },
];
export const CASE_NOTE = "예시 값 · 막대 축척은 줄마다 다르다";

// ───────── 02 ─────────

export const PROC = { name: "검색 엔진 process", note: "heap · stack 을 쓴다" };
export const DISK = { name: "disk", note: "색인 파일 (원본)" };
export const RAM_TITLE = "RAM · 노드 메모리";
export const RAM_COLS = 16;
export const RAM_ROWS = 3;
export const PAGES = RAM_COLS * RAM_ROWS;
// 처음 쓰는 anon 페이지, 읽어 들이는 파일 페이지 수. 나머지는 비어 있다
export const ANON1 = 12;
export const FILE_N = 20;
export const KINDS_LEGEND = [
	{ kind: "anon", text: "anon" },
	{ kind: "active", text: "페이지 캐시" },
	{ kind: "free", text: "free" },
];
export const CARDS = [
	{
		key: "anon",
		title: "anon (익명)",
		lines: [
			"heap · stack 같은 실행 중 데이터",
			"원본이 RAM 에만 있다",
			"swap 이 없으면 회수할 수 없다",
		],
	},
	{
		key: "file",
		title: "페이지 캐시 (파일)",
		lines: [
			"디스크에서 읽은 파일의 내용",
			"원본이 디스크에 있다",
			"버리고 필요하면 다시 읽는다",
		],
	},
];
// RAM 의 지금 상황 (범례 줄 오른쪽)
export const KINDS_STATE = {
	low: "free 가 바닥난다",
	reclaim: "페이지 캐시를 회수해 anon 에 준다",
	stuck: "회수할 캐시가 없다 · swap 도 없다",
	oom: "OOM kill → anon 이 풀린다",
};
export const OOM_NOTE = "OOM kill";

// ───────── 03 ─────────

export const LANES = { inactive: "Inactive(file)", active: "Active(file)" };
// 파일 페이지. idx 는 검색할 때마다 다시 읽는 색인, log 는 한 번 쓰고 마는 로그다.
// log-2 는 디스크에서 읽은 것이 아니라 process 가 새로 쓴(dirty) 페이지다
export const FPAGES = [
	{ key: "idx1", name: "idx-1", note: "색인" },
	{ key: "log1", name: "log-1", note: "로그" },
	{ key: "idx2", name: "idx-2", note: "색인" },
	{ key: "log2", name: "log-2", note: "쓴 로그", dirty: true },
];
export const LIST_TEXT = {
	head: "← 머리 (최근)",
	tail: "끝 (오래됨) →",
	pressure: "메모리 부족 → inactive 끝부터 회수",
	write: "디스크에 씀",
	read: "읽음",
	reclaim: "회수",
	dirty: "dirty",
	clean: "씀",
};
export const LIST_NOTES = [
	"/proc/meminfo 의 Active(file) · Inactive(file) 이 두 목록의 크기다",
	"anon 도 목록이 따로 있다 · 실제 커널의 규칙은 이보다 복잡하다",
];

// ───────── 04 ─────────

// 노드 메모리 조각. 폭은 그림용 비율이다 (실제 크기와 다르다). 순서는 두 식의 괄호가 이어지게 둔 것이다
export const SEGS = [
	{ key: "outside", name: "컨테이너 밖", note: "커널 · 데몬", w: 0.16 },
	{ key: "anon", name: "anon", note: "컨테이너", w: 0.2 },
	{ key: "active", name: "active", note: "파일 캐시", w: 0.19 },
	{ key: "inactive", name: "inactive", note: "파일 캐시", w: 0.27 },
	{ key: "free", name: "free", note: "", w: 0.18 },
];
export const BRACKETS = {
	dash: { label: "대시보드 · working set", from: "anon", to: "active" },
	alarm: {
		label: "노드 알람 · MemTotal − MemAvailable",
		from: "outside",
		to: "anon",
	},
};
// 표: 행마다 대시보드 · 노드 알람이 세는지
export const TABLE = [
	{ key: "anon", name: "anon (컨테이너)", dash: true, alarm: true },
	{
		key: "active",
		name: "active 파일 캐시",
		dash: true,
		alarm: false,
		diff: true,
	},
	{ key: "inactive", name: "inactive 파일 캐시", dash: false, alarm: false },
	{
		key: "outside",
		name: "컨테이너 밖 (slab · 페이지 테이블 · 데몬)",
		dash: false,
		alarm: true,
		diff: true,
	},
];
export const MARK = { yes: "센다", no: "안 센다" };
export const FORMULA_NOTE =
	"막대 폭은 그림용이다 · 분모 allocatable 과 MemTotal 은 거의 같다";

// ───────── 06 ─────────

export const RECAP_CARDS = [
	{
		kind: "alarm",
		title: "노드 알람 · 노드 사용률 스크립트",
		items: [
			["볼 때", "커널 기준 노드 여유"],
			["식", "1 − MemAvailable / MemTotal"],
			["세는 것", "anon + 컨테이너 밖"],
			["파일 캐시", "쓸 수 있는 메모리로 본다"],
		],
	},
	{
		kind: "dash",
		title: "대시보드 · kubectl top pod",
		items: [
			["볼 때", "pod 사용량 · limit 근접"],
			["식", "working set / allocatable"],
			["세는 것", "anon + active 파일 캐시"],
			["파일 캐시", "active 는 사용량으로 센다"],
		],
	},
];
export const RECAP_NOTES = [
	{
		name: "노드 working set 은 또 다르다",
		lines: [
			"노드 전체 사용량 − inactive file · kubectl top node 와 kubelet eviction 이 쓴다",
			"active 캐시를 사용량으로 세므로 MemAvailable 이 넉넉해도 eviction 이 먼저 날 수 있다",
		],
	},
	{
		name: "RSS 라는 이름",
		lines: [
			"ps · top 의 RSS = anon + mmap 한 파일 페이지",
			"container_memory_rss = anon 만",
		],
	},
	{
		name: "CPU 도 식이 다르다",
		lines: [
			"대시보드: irate · 마지막 두 샘플의 순간값",
			"노드 알람: rate 2분 평균 · iowait · steal 도 사용으로 센다",
		],
	},
];

// ───────── 시각표 ─────────

export const DURATION = 114.5;

export const STEPS = [
	{
		id: "intro",
		label: "01",
		title: "같은 노드, 다른 숫자",
		start: 0,
		end: 13.6,
		poster: 13.1,
	},
	{
		id: "kinds",
		label: "02",
		title: "anon 과 페이지 캐시",
		start: 13.6,
		end: 33.6,
		poster: 23.2,
	},
	{
		id: "lists",
		label: "03",
		title: "active 와 inactive",
		start: 33.6,
		end: 54,
		poster: 44,
	},
	{
		id: "formula",
		label: "04",
		title: "두 식이 세는 것",
		start: 54,
		end: 75.4,
		poster: 74.9,
	},
	{
		id: "nodes",
		label: "05",
		title: "노드마다 갈리는 방향",
		start: 75.4,
		end: 92,
		poster: 91.5,
	},
	{
		id: "recap",
		label: "06",
		title: "무엇을 볼까",
		start: 92,
		end: DURATION,
		poster: 114,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 연출 시각표 (초)
export const TL = {
	// 01
	codeIn: 0.4,
	legIn: 0.3,
	row: [0.6, 0.85, 1.1],
	barDur: 0.8,
	diff: [5.2, 7.1, 8.4], // master · worker A 는 둘째 자막이 말할 때, worker B 는 그 뒤
	introNote: 1.8,
	bothCode: 9.8, // "두 식이 세는 메모리가 다르다": 코드 창의 두 식이 켜진다
	// 02
	procIn: 13.9,
	diskIn: 14.05,
	ramIn: 14.2,
	anonCard: 14.5,
	anon0: 14.8,
	anonGap: 0.26,
	fileCard: 19.4,
	file0: 19.6,
	fileGap: 0.16,
	press0: 23.7, // 메모리가 모자라 간다: anon 이 남은 칸을 채운다
	pressGap: 0.1,
	rec0: 25.7, // 남은 칸이 없어 캐시를 회수하고 그 자리를 anon 이 쓴다
	recGap: 0.12,
	stuck: 28.6, // 회수할 캐시가 바닥났다
	oom: 30.3,
	oomFree: 31,
	fly: 0.45,
	// 03
	laneIn: 33.9,
	diskBox: 34.05,
	reads: [34.6, 35.2, 35.8, 36.4, 39.4, 40.6], // idx1 · log1 · idx2 · log2(새로 씀) · idx1 · idx2
	listNote: [37.4, 50.6],
	pressure: 43.4,
	reclaim1: 44.2, // log-1
	writeback: 45.3, // log-2 를 먼저 디스크에 쓴다
	writeDur: 0.7,
	reclaim2: 46.6, // log-2
	demote: 49.4, // idx-1 이 inactive 로 내려간다
	// 04
	segIn: 54.3,
	formulaNote: 55.6,
	tableIn: 56.4,
	dashOn: 59.7,
	alarmOn: 65.1,
	diffOn: 70.3,
	// 05
	caseIn: 75.7,
	case: [76, 81.1, 86.9], // 자막이 그 노드를 말하는 때
	caseDiff: 1.4, // 막대가 다 자란 뒤 차이 칸이 나오기까지
	caseNote: 76.8,
	// 06
	recapIn: 92.3,
	recapHot: [92.6, 97.3, 104.3, 109.2], // 노드 알람 · 노드 working set · 대시보드 · RSS 와 CPU
};

// 자막. 다음 자막이 시작할 때까지 보인다.
// 핵심어 색 (kit/README.md "자막"): class 없음(주황) = 지금 봐야 할 것 하나, blue = anon(원본이 RAM 에만 있는 값),
// cyan = 파일 캐시(디스크라는 저장소의 사본), yellow = 비교(inactive, 차이, 방향), green = 회수 · 올라감, red = OOM
export const CAPTIONS = [
	[
		0.3,
		4.7,
		"같은 노드인데 대시보드와 <em>노드 알람</em>의 메모리 사용률이 다르다.",
	],
	[
		4.7,
		9.6,
		'이 예시에서 master 는 대시보드가 <em class="yellow">낮고</em>, 캐시를 많이 쓰는 worker 는 대시보드가 <em class="yellow">높다</em>.',
	],
	[
		9.6,
		13.6,
		"두 식이 <em>세는 메모리</em>가 다르다. 먼저 메모리를 종류별로 나눠&nbsp;본다.",
	],
	[
		13.6,
		19.2,
		'process 가 heap 과 stack 으로 쓰는 메모리는 <em class="blue">anon</em>(anonymous) 이다. 원본이 RAM&nbsp;에만 있다.',
	],
	[
		19.2,
		23.4,
		'파일을 읽으면 그 내용이 RAM 에 남는다. 이것이 <em class="cyan">페이지 캐시</em>다.',
	],
	[
		23.4,
		28.2,
		'메모리가 모자라면 커널은 캐시를 <em class="green">회수</em>한다. 원본이 디스크에 있어서 버려도 된다.',
	],
	[
		28.2,
		33.6,
		'anon 은 swap 이 없으면 내려놓을 곳이 없다. 끝내 모자라면 OOM(Out Of Memory) killer&nbsp;가 <em class="red">죽인다</em>.',
	],
	[
		33.6,
		38.8,
		'커널은 파일 캐시를 두 목록으로 나눈다. 처음 읽은 페이지는 <em class="yellow">inactive</em> 에 들어간다.',
	],
	[
		38.8,
		43.2,
		'inactive 에 있는 동안 한 번 더 읽히면 <em class="green">active</em> 로 올라간다.',
	],
	[
		43.2,
		48.6,
		'메모리가 모자라면 inactive 끝부터 <em class="green">회수</em>한다. 고친(dirty) 페이지는 먼저 디스크에 쓴다.',
	],
	[
		48.6,
		54,
		'active 끝 페이지는 inactive 로 <em class="yellow">내려간다</em>. 그래서 자주 읽는 캐시는 오래 남는다.',
	],
	[
		54,
		59.4,
		"노드 메모리를 나눠 보면 이렇다. <em>컨테이너 밖</em>에는 커널 slab, 페이지 테이블, 시스템 데몬이&nbsp;있다.",
	],
	[
		59.4,
		64.8,
		'대시보드의 working set 은 컨테이너 사용량에서 <em class="yellow">inactive</em> 만 뺀다. active 캐시는 센다.',
	],
	[
		64.8,
		70,
		'노드 알람은 MemTotal 에서 MemAvailable 을 뺀다. 파일 캐시는 <em class="cyan">거의 다</em> 쓸 수 있는 메모리로 본다.',
	],
	[
		70,
		75.4,
		"그래서 차이는 inactive 가 아니라 <em>active 캐시</em>와 <em>컨테이너 밖</em>, 두 곳에서 난다.",
	],
	[
		75.4,
		80.8,
		'이 예시의 master 는 캐시가 거의 없어, 컨테이너 밖 몫만큼 노드 알람이 <em class="yellow">8%p 높다</em>.',
	],
	[
		80.8,
		86.6,
		'색인 파일을 반복해 읽는 검색 엔진 worker 는 active 캐시가 커서 대시보드가 <em class="yellow">10G 높다</em>.',
	],
	[
		86.6,
		92,
		'캐시가 적은 worker 는 컨테이너 밖 몫이 더 커서 노드 알람이 조금 높다. 노드마다 <em class="yellow">방향</em>이 갈린다.',
	],
	[
		92,
		97,
		"커널 기준으로 노드에 여유가 있는지는 노드 알람과 같은 <em>MemAvailable</em> 식으로 본다.",
	],
	[
		97,
		104,
		'kubelet 은 노드 working set 으로 eviction 을 정한다. active 캐시도 세서 여유를 <em class="yellow">더 적게</em> 본다.',
	],
	[
		104,
		109,
		'회수해도 줄지 않는 사용량이 limit 에 닿으면 <em class="red">OOM</em> 이 난다. working set 이 limit 에 가까우면 위험 신호다.',
	],
	[
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
		109,
		DURATION + 1,
		'ps 의 RSS(Resident Set Size) 는 mmap 한 파일까지 센다. 같은 RSS 라도 지표마다 범위가 <em class="yellow">다르다</em>.',
	],
].map(([start, end, html]) => ({ start, end, html }));
