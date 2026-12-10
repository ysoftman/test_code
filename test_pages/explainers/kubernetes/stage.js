/*
 * Kubernetes 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). Pod 마다 "언제 만들어지고, 언제 node 에 배정되고, 언제 Running 이 되는가" 를
 * createStage 때 시각표로 정해 두고, seek(t) 는 그 시각표를 조회해 그리기만 한다.
 * 상태 줄의 desired / current / ready 와 화면의 Pod 상자는 같은 podState() 에서 나온다.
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
	escapeHtml,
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
	putBox,
	readingStretch,
	readTheme,
	setupCanvas,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	CMD_SVC,
	CMD_WEB,
	IMPERATIVE,
	NODES,
	OUT_SVC,
	OUT_WEB,
	PODS,
	podName,
	RECAP,
	RS_NAME,
	SCORES,
	SERVICE,
	SVC_LINE,
	SVC_YAML,
	WEB_LINE,
	WEB_YAML,
} from "./data.js";

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 시각을 잡았다 (명세 12절)
const DURATION = 88.5;

const STEPS = [
	{
		id: "declare",
		label: "01",
		title: "원하는 상태를 선언한다",
		start: 0,
		end: 9.5,
		poster: 8.4,
	},
	{
		id: "control",
		label: "02",
		title: "기록하고 Pod 를 만든다",
		start: 9.5,
		end: 25.7,
		poster: 23.7,
	},
	{
		id: "schedule",
		label: "03",
		title: "scheduler 와 kubelet",
		start: 25.7,
		end: 43.25,
		poster: 31.9,
	},
	{
		id: "heal",
		label: "04",
		title: "스스로 복구한다",
		start: 43.25,
		end: 64.8,
		poster: 57.45,
	},
	{
		id: "service",
		label: "05",
		title: "요청을 나누는 Service",
		start: 64.8,
		end: 80.1,
		poster: 74.6,
	},
	{
		id: "recap",
		label: "06",
		title: "장점과 한계",
		start: 80.1,
		end: DURATION,
		poster: 83.1,
	},
];
const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 연출 시각표 (초)
const TL = {
	yaml: 0.4,
	cardL: 0.7,
	cardR: 2.5,
	type1: 6.2,
	legend: 7.6,
	clusterIn: 9.6,
	fly1: 10.35,
	applyOut1: 13.05,
	beatFrom: 39.95,
	beatGap: 1.2,
	beatDur: 0.55,
	nodeDown: 43.25,
	// node-monitor-grace-period(기본 50초)와 tolerationSeconds(기본 300초)를 몇 초로 줄여 보여 준다
	graceFrom: 43.7,
	graceTo: 45.3,
	notReady: 45.7,
	countFrom: 47.75,
	countTo: 49.35,
	evict: 49.55,
	codeSwap: 64.8,
	type2: 65,
	proxyLine: 65.3,
	// svc.yaml 타이핑(codeSwap + exit + enter 부터 약 1.3초)이 끝난 뒤에 보낸다
	fly2: 66.9,
	applyOut2: 68.2,
	svcIn: 68.35,
	clientIn: 68.55,
	endpoints: 68.85,
	// kube-proxy 자막이 보이는 동안 node 줄의 kube-proxy 를 강조한다
	proxyHot: 72,
	proxyCold: 76.2,
	reqStart: 72.2,
	reqGap: 0.42,
	reqCount: 16,
	reqLeg1: 0.28,
	reqLeg2: 0.5,
	recapIn: 80.4,
};
const FLY_DUR = 0.7;

// 구성 요소 사이 메시지. 모두 kube-apiserver(bar) 를 거친다. dur 는 선 길이에 맞춘 이동 시간
const MSG_SHORT = 0.35;
const MSG_LONG = 0.45;
const MSGS = [
	["bar", "etcd", 12.55],
	["bar", "cm", 16.8],
	["cm", "bar", 18],
	["bar", "etcd", 18.6],
	["bar", "cm", 20.95],
	["cm", "bar", 22],
	["cm", "bar", 22.2],
	["cm", "bar", 22.4],
	["bar", "etcd", 22.85],
	["bar", "sched", 25.8],
	["sched", "bar", 28.4],
	["sched", "bar", 31.6],
	["sched", "bar", 33.7],
	["bar", "n0", 34.9],
	["bar", "n1", 34.9],
	["bar", "n2", 34.9],
	["n0", "bar", 37.55],
	["n1", "bar", 38.15],
	["n2", "bar", 38.75],
	["bar", "cm", 44.6],
	["cm", "bar", 45.3],
	["cm", "bar", 49.15],
	["bar", "cm", 50.85],
	["cm", "bar", 53.05],
	["bar", "sched", 55.55],
	["sched", "bar", 57.15],
	["bar", "n2", 58.35],
	["n2", "bar", 60.1],
	["bar", "etcd", 67.7],
].map(([from, to, at]) => {
	const dur = from[0] === "n" || to[0] === "n" ? MSG_LONG : MSG_SHORT;
	return { from, to, at, dur, arrive: at + dur };
});
// etcd 에 저장되는 순간. 로그와 etcd 상자 글자를 이 시각에 맞춘다
const STORED = {
	deployment: MSGS[0].arrive,
	replicaset: MSGS[3].arrive,
	pods: MSGS[8].arrive,
	service: MSGS[28].arrive,
};

// Pod 상태가 바뀌는 시각. create · land · running 은 메시지가 API server 에 닿는 순간 (위 MSGS 의 도착 시각) 과 같다
const POD_TIMES = {
	a: { create: 22.35, land: 28.75, creating: 36, running: 38 },
	b: {
		create: 22.55,
		land: 31.95,
		creating: 36,
		running: 38.6,
		notReady: TL.notReady,
		terminating: TL.evict,
	},
	c: { create: 22.75, land: 34.05, creating: 36, running: 39.2 },
	d: { create: 53.4, land: 57.5, creating: 59.35, running: 60.55 },
};

// scheduler 가 Pod 하나를 배정하는 한 번. filter → score → 고름 → bind (land 에 도착)
const ROUNDS = [
	{ pod: "a", filter: 26.6, score: 27.4, pick: 28.2 },
	{ pod: "b", filter: 30.6, score: 31, pick: 31.4 },
	{ pod: "c", filter: 32.7, score: 33.1, pick: 33.5 },
	{ pod: "d", filter: 56.05, score: 56.55, pick: 56.95 },
];

// "지금 봐야 할 것" (lg glow 하나). [시작, 끝, 대상]
const FOCUS = [
	[TL.cardR, S.control, "cardR"],
	[TL.fly1 + FLY_DUR, STORED.deployment, "bar"],
	[STORED.deployment, MSGS[1].at, "etcd"],
	[MSGS[1].arrive, S.schedule, "cm"],
	[MSGS[9].arrive, POD_TIMES.c.land + 0.35, "sched"],
	[TL.notReady, MSGS[22].arrive, "n1"],
	[MSGS[22].arrive, MSGS[24].arrive, "cm"],
	[MSGS[24].arrive, POD_TIMES.d.land, "sched"],
	[60.95, 63.95, "cm"],
	[TL.svcIn, S.recap, "svc"],
];

// 자막. 다음 자막이 시작할 때까지 보인다
const CAPTIONS = [
	{
		start: 0.3,
		end: 4.8,
		html: 'Kubernetes 에는 할 일을 하나씩 시키지 않는다. 원하는 상태를 <em class="blue">선언</em>한다.',
	},
	{
		start: 4.8,
		end: TL.type1,
		html: 'web.yaml 에 "nginx 가 <em class="blue">3개</em> 떠 있어야 한다" 고 적는다.',
	},
	{
		// 프롬프트에 kubectl apply 를 치기 시작할 때 넘어간다. 범례의 YAML(7.6)보다 먼저 풀이한다
		start: TL.type1,
		end: 9.5,
		html: "YAML(YAML Ain't Markup Language) 파일을 kubectl&nbsp;apply 로 보낸다.",
	},
	{
		start: 9.6,
		end: 12.9,
		html: 'kubectl 의 요청은 <em class="cyan">kube-apiserver</em> 가 받는다.',
	},
	{
		start: 12.9,
		end: 14.8,
		html: '내용은 <em class="cyan">etcd</em> 에 저장한다.',
	},
	{
		start: 14.8,
		end: 16.8,
		html: "API(Application Programming Interface)&nbsp;server&nbsp;만 etcd 와 직접 말한다.",
	},
	{
		start: 16.8,
		end: 21.3,
		html: "<em>Deployment controller</em> 가 watch 로 보고 ReplicaSet&nbsp;을 만든다.",
	},
	{
		start: 21.3,
		end: 25.8,
		html: "<em>ReplicaSet controller</em> 가 Pod 3개를 만든다. 아직 Pending 이다.",
	},
	{
		start: 25.8,
		end: 30.5,
		html: "<em>kube-scheduler</em> 는 node 를 거르고(filter) 점수를 매겨(score) 고른다.",
	},
	{
		start: 30.5,
		end: 34.8,
		html: '같은 Pod 가 이미 있는 node 는 점수가 낮아져, Pod 들이 <em class="green">고르게</em> 퍼지기 쉽다.',
	},
	{
		start: 34.8,
		end: 39.25,
		html: "<em>kubelet</em> 이 watch 로 자기 Pod 를 받아 containerd&nbsp;에 CRI(Container Runtime Interface) 로 실행을 맡긴다.",
	},
	{
		start: 39.25,
		end: 43.25,
		html: '컨테이너가 뜨면 kubelet 이 API server 에 보고한다. 이제 <em class="green">ready 3</em>.',
	},
	{
		start: 43.25,
		end: 47.6,
		html: 'node-2 가 멈췄다. heartbeat 없이 기본 50초가 지나면 <em class="red">NotReady</em> 가 된다.',
	},
	{
		start: 47.6,
		end: 51.2,
		html: '그 뒤로도 기본 5분 동안 돌아오지 않으면 그 위의 Pod 는 <em class="red">지울 대상</em>이 된다.',
	},
	{
		start: 51.2,
		end: 55.9,
		html: "ReplicaSet controller 는 <em>관찰 → 비교 → 조치</em>를 반복한다. 2개뿐이니 하나 더 만든다.",
	},
	{
		start: 55.9,
		end: 60.55,
		html: 'scheduler 는 NotReady 인 node-2 를 <em class="red">걸러 내고</em> 다른 node 에 놓는다.',
	},
	{
		start: 60.55,
		end: 64.9,
		html: '아무도 손대지 않았는데 다시 <em class="green">원하는 상태</em>로 돌아왔다. 이것이 self-healing 이다.',
	},
	{
		start: 64.9,
		end: 68.45,
		html: 'Pod 는 다시 만들어지면 IP(Internet Protocol) 주소가 바뀐다. 그래서 <em class="cyan">Service</em>&nbsp;를 만든다.',
	},
	{
		start: 68.45,
		end: TL.proxyHot,
		html: 'Service 는 가상 IP 와 <span class="k8s-nowrap"><em class="cyan">바뀌지 않는 이름</em>(DNS, Domain Name System)을</span> 준다.',
	},
	{
		start: TL.proxyHot,
		end: TL.proxyCold,
		html: "Cilium&nbsp;등 eBPF(extended Berkeley Packet Filter) 도구나 <em>kube-proxy</em> 가 요청을 Ready&nbsp;Pod&nbsp;로 나눈다.",
	},
	{
		start: TL.proxyCold,
		end: S.recap,
		html: '요청은 Ready Pod 로만 간다. <em class="red">Terminating</em> Pod 는 받지 않는다.',
	},
	{
		start: S.recap + 0.1,
		end: 84.8,
		html: "Kubernetes 는 원하는 상태를 적어 두면 controller&nbsp;들이 <em>계속</em> 실제 상태를 맞춰 간다.",
	},
	{
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 캡션이 남게 한다
		start: 84.8,
		end: DURATION + 1,
		html: '대신 구성 요소가 많아, 배우고 운영하는 데 <em class="red">시간과 비용</em>이 든다.',
	},
];

// 구성 요소 상자의 둘째 줄. [시각, 글자, 사건 여부]. 사건이 아닌 줄은 역할 설명이라 흐리게 쓴다.
// etcd 는 이름(etcd)이 짧아 둘째 줄이 상자 폭을 채워야 하므로, 오래 보이는 줄은 가장 긴 줄과 길이를 비슷하게 맞춘다
const ROLE = {
	etcd: "클러스터의 상태 저장소",
	cm: "controller 모음",
	sched: "Pod → node 배정",
};
const ACTS = {
	etcd: [
		[0, ROLE.etcd, false],
		[STORED.deployment, "deployment/web 저장", true],
		[MSGS[1].at, ROLE.etcd, false],
		[STORED.replicaset, "replicaset 저장", true],
		[STORED.pods, "Pending Pod ×3 저장", true],
		[S.schedule, ROLE.etcd, false],
		[STORED.service, "service/web 저장", true],
		[STORED.service + 2.85, ROLE.etcd, false],
	],
	cm: [
		[0, ROLE.cm, false],
		[MSGS[1].arrive, "Deployment → ReplicaSet", true],
		[MSGS[4].arrive, "ReplicaSet → Pod ×3", true],
		[S.schedule, ROLE.cm, false],
		[MSGS[19].arrive, "node-2 heartbeat 없음", true],
		[MSGS[20].arrive, "node-2 → NotReady", true],
		[MSGS[21].at, "Pod 삭제 표시 (eviction)", true],
		[MSGS[24].arrive, ROLE.cm, false],
		[63.95, ROLE.cm, false],
	],
	sched: [
		[0, ROLE.sched, false],
		[MSGS[9].arrive, "Pending Pod 3개", true],
		[26.6, "filter → score", true],
		[28.4, "bind → node-1", true],
		[30.6, "filter → score", true],
		[31.6, "bind → node-2", true],
		[32.7, "filter → score", true],
		[33.7, "bind → node-3", true],
		[POD_TIMES.c.land + 0.35, "대기 Pod 없음", true],
		[37, ROLE.sched, false],
		[MSGS[24].arrive, "Pending Pod 1개", true],
		[56.05, "filter → score", true],
		[57.15, "bind → node-3", true],
		[58.25, ROLE.sched, false],
	],
};
// controller 의 반복 고리. 첫 번째는 차이를 메우고, 두 번째는 차이가 없어 그대로 둔다
const LOOPS = [
	{ from: 51.2, to: 55.9, at: [51.25, 52.05, 52.85], last: "조치" },
	{ from: 60.95, to: 63.95, at: [60.95, 61.65, 62.35], last: "유지" },
];

// 코드 창 강조 줄 [시각, 줄]. null 은 강조 없음
const WEB_MARKS = [
	[4, WEB_LINE.replicas],
	[5.3, WEB_LINE.image],
	[6.1, null],
	[MSGS[4].arrive, WEB_LINE.replicas],
	[STORED.pods, null],
	[POD_TIMES.a.creating, WEB_LINE.image],
	[POD_TIMES.a.running, null],
	[52.05, WEB_LINE.replicas],
	[POD_TIMES.d.create, null],
];
const SVC_MARKS = [
	[TL.fly2, SVC_LINE.kind],
	[TL.endpoints, SVC_LINE.selector],
	[TL.endpoints + 2.5, null],
];
const markAt = (marks, t) => {
	let line = null;
	for (const [at, l] of marks) if (t >= at) line = l;
	return line;
};
const markTimes = (marks) => marks.filter(([, l]) => l != null).map(([a]) => a);

// 구성 요소 이름과, 상자 안 가장 긴 줄의 폭(28px 글꼴로 잰 px). 상자 폭은 이 폭에 안쪽 여백을 더한 값이다.
// etcd 는 "클러스터의 상태 저장소", controller-manager 는 "Deployment → ReplicaSet", scheduler 는 "Pending Pod 3개"
const COMP_DEF = {
	etcd: { name: "etcd", text: 314 },
	cm: { name: "kube-controller-manager", text: 388 },
	sched: { name: "kube-scheduler", text: 246 },
};
const COMP_KEYS = Object.keys(COMP_DEF);
// 구성 요소의 강조색 (§14 의미색): etcd 는 저장소(cyan), controller · scheduler 는 지금 일하는 것(주황)
const COMP_HUE = { etcd: "cyan", cm: "accent", sched: "accent" };
// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태 색(green · red · yellow)과 accent 는 종류 색으로 쓰지 않는다. 강조될 때의 색은 따로 정한다 (COMP_HUE 등).
// Pod 는 상태(Pending yellow · Running green · Terminating red · endpoint green)가 주인공이라 종류 색 없이
// 회색(dim)으로 둔다. pink 는 red 상태(NotReady · Terminating · 제외)와 헷갈려서 이 편에서는 쓰지 않는다.
// 종류가 없는 명령형 카드도 회색이다
const KIND = {
	plane: "violet", // control plane 틀과 그 안에서 일하는 구성 요소 (controller-manager · scheduler)
	path: "cyan", // 데이터가 머물거나 지나는 곳 (§14 의 cyan): etcd, kube-apiserver, Service
	node: "indigo", // node (Pod 를 돌리는 기계)
	pod: "dim", // Pod. client Pod 와 scheduler 의 후보 칸도 Pod 다
	input: "blue", // 내가 적어 보내는 것 (§14 의 blue): 선언형 카드, kubectl 로 보내는 파일 조각
};
const COMP_KIND = { etcd: KIND.path, cm: KIND.plane, sched: KIND.plane };
// NotReady 가 초점에서 벗어난 뒤에도 남는 node 배경색의 세기 (0..1). 상태는 그대로지만 "지금 봐야 할 것" 은 아니다
const NODE_DOWN_FILL = 0.5;
const DOT_R = 5;
const BEAT_R = 3;

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;

export function createStage(mountEl) {
	mountEl.classList.add("k8s");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;

	const frame = createFrame(mountEl, {
		command: "explain kubernetes",
		title: "Kubernetes",
		side: true,
		// side 는 web.yaml 첫 줄이 쳐지기 시작할 때(TL.yaml) 함께 나타난다 (그 전에는 빈 테두리를 그리지 않는다)
		sideAt: TL.yaml,
	});
	const LM = frame.layout.main;
	const W = LM.w;
	const H = LM.h;
	const END_MAIN = S.recap + MO.exit;

	// ───────── 배치 (main 안 px) ─────────
	// 상자 안쪽 여백은 theme 토큰(--xk-box-pad-thick · --xk-box-border)에서 읽는다. 상자는 내용 크기에 맞추고,
	// node 세 칸과 control plane 이 main 폭을 다 쓰도록 남는 폭은 상자 사이 간격으로 나눈다.
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)는
	// 얇은 테두리 때와 같다
	const SP = theme.space;
	const BOX = theme.box;
	const PAD_X = SP.boxPadX - BOX.grow; // --xk-box-pad-thick-x
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const INSET = BOX.border + PAD_X; // 테두리 바깥선에서 안쪽 내용까지 (가로)
	const INSET_Y = BOX.border + PAD_Y; // (세로)
	// 윗선에 얹은 제목(.xk-pane-title)의 아래 절반 + 테두리. 제목이 있는 상자는 위쪽을 이만큼 비운다
	const TITLE_GAP = Math.round(
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	const LINE = 34; // 28px(body) 글자 한 줄. Pod · node · 구성 요소 · Service 가 같이 쓴다
	const BOX2 = 2 * LINE + 2 * INSET_Y; // 두 줄 상자 높이
	mountEl.style.setProperty("--k8s-line", px(LINE));
	mountEl.style.setProperty("--k8s-title-gap", px(TITLE_GAP));

	const PROMPT_H = 36;
	// control plane: 구성 요소 세 상자 + kube-apiserver 줄
	const CP = { x: 0, y: 58, w: W };
	const COMP_Y = CP.y + TITLE_GAP;
	const COMP_H = BOX2;
	const COMP = {};
	{
		const widths = COMP_KEYS.map((k) => COMP_DEF[k].text + 2 * INSET);
		const gap =
			(W - 2 * INSET - widths.reduce((a, b) => a + b, 0)) /
			(COMP_KEYS.length - 1);
		let x = INSET;
		COMP_KEYS.forEach((k, i) => {
			COMP[k] = { x: Math.round(x), w: widths[i], name: COMP_DEF[k].name };
			x += widths[i] + gap;
		});
	}
	const BAR = {
		x: INSET,
		y: COMP_Y + COMP_H + 24,
		w: W - 2 * INSET,
		h: LINE + 2 * INSET_Y,
	};
	CP.h = BAR.y + BAR.h + INSET_Y - CP.y;
	// Pending Pod 줄과 node 세 칸. Pod 카드는 이름(19자)이 28px 로 한 줄에 드는 폭이다
	const PEND_Y = CP.y + CP.h + 16;
	const NODE_GAP = 26;
	const NODE_W = (W - 2 * NODE_GAP) / 3;
	const NODE_X = [0, 1, 2].map((i) => Math.round(i * (NODE_W + NODE_GAP)));
	const NODE_PAD = INSET;
	const POD_W = NODE_W - 2 * NODE_PAD;
	const POD_H = BOX2;
	const NODE_Y = PEND_Y + POD_H + 22;
	// node 안: 제목 → kubelet 줄 → Pod 두 칸. 칸 높이는 장면 전체에서 한 node 에 앉는 Pod 의 최대 수(2)로 정한다
	// node 상자의 안쪽(테두리 안) 기준 좌표라 굵은 테두리만큼 뺀다. 바깥선 기준으로는 TITLE_GAP 그대로다
	const NODE_LINE_Y = TITLE_GAP - BOX.border;
	const SLOT_DY = [TITLE_GAP + LINE + SP.boxPadY];
	SLOT_DY.push(SLOT_DY[0] + POD_H + SP.gap);
	const NODE_H = SLOT_DY[1] + POD_H + INSET_Y;
	// 05: client 와 Service. Service 는 가운데 node 위에 두어 요청이 세 node 로 고르게 갈라지게 한다
	const CLIENT = { x: 0, y: PEND_Y, w: 252 + 2 * INSET, h: POD_H };
	const SVC_W = 487 + 2 * INSET;
	const SVC = {
		x: Math.round(NODE_X[1] + NODE_W / 2 - SVC_W / 2),
		y: PEND_Y,
		w: SVC_W,
		h: POD_H,
	};
	// 01: 카드 폭은 가장 긴 줄의 28px 폭에 안쪽 여백을 더한 값이다. 왼쪽은 "❯ ssh node-1 docker run -d nginx",
	// 오른쪽은 아래 설명 줄. 두 카드를 main 양 끝에 붙이고 남는 폭은 사이 간격이 된다
	// 카드 묶음과 범례는 프롬프트 아래에서 main 바닥까지 같은 간격 셋으로 나눠 놓아, 한쪽에 빈 띠가 몰리지 않게 한다
	const CARD = { h: 300, wL: 538 + 2 * INSET, wR: 518 + 2 * INSET };
	const LEGEND_LINE = 52;
	const LEGEND_H = 2 * LEGEND_LINE;
	const titleUp = TITLE_GAP - SP.border; // 윗선 위로 올라온 카드 제목의 위 절반
	const cardGap = (H - PROMPT_H - titleUp - CARD.h - LEGEND_H) / 3;
	CARD.y = Math.round(PROMPT_H + cardGap + titleUp);
	const LEGEND_Y = Math.round(CARD.y + CARD.h + cardGap);
	mountEl.style.setProperty("--k8s-legend-line", px(LEGEND_LINE));

	const compX = (k) => COMP[k].x + COMP[k].w / 2;
	const nodeCX = (i) => NODE_X[i] + NODE_W / 2;
	const slotPos = (i, slot) => ({
		x: NODE_X[i] + NODE_PAD,
		y: NODE_Y + SLOT_DY[slot],
	});

	// ───────── 미리 계산: Pod 상태 ─────────

	const POD_KEYS = PODS.map((p) => p.key);
	const podOf = Object.fromEntries(PODS.map((p) => [p.key, p]));

	// t 에서 Pod 하나의 상태. API server 가 아는 상태 그대로다 (kubectl get pods 와 같은 값)
	function podState(key, t) {
		const T = POD_TIMES[key];
		if (t < T.create) return "absent";
		if (T.terminating != null && t >= T.terminating) return "terminating";
		if (T.notReady != null && t >= T.notReady) return "notready";
		if (t >= T.running) return "running";
		if (t >= T.creating) return "creating";
		if (t >= T.land) return "bound";
		return "unbound";
	}
	// ReplicaSet 의 status.replicas (CURRENT) 는 지워지는 중(Terminating)인 Pod 를 세지 않는다
	const ACTIVE = new Set([
		"unbound",
		"bound",
		"creating",
		"running",
		"notready",
	]);
	function counts(t) {
		let current = 0;
		let ready = 0;
		for (const k of POD_KEYS) {
			const s = podState(k, t);
			if (ACTIVE.has(s)) current++;
			if (s === "running") ready++;
		}
		return { current, ready };
	}
	// 상태가 바뀐 시각 (값 반짝임용)
	const stateTimes = (key) =>
		Object.values(POD_TIMES[key]).filter((v) => Number.isFinite(v));
	const desiredAt = MSGS[0].arrive;
	const currentAt = [
		...POD_KEYS.map((k) => POD_TIMES[k].create),
		POD_TIMES.b.terminating,
	];
	const readyAt = [
		...POD_KEYS.map((k) => POD_TIMES[k].running),
		POD_TIMES.b.notReady,
	];

	// 각 Pod 가 node 에 앉는 칸. 먼저 앉은 Pod (Terminating 포함) 아래 칸을 쓴다
	const seat = {};
	{
		const used = [0, 0, 0];
		for (const k of POD_KEYS.slice().sort(
			(x, y) => POD_TIMES[x].land - POD_TIMES[y].land,
		)) {
			const n = podOf[k].node;
			seat[k] = { node: n, slot: used[n]++ };
		}
	}
	// 배정 전 Pending 자리. 세 칸은 node 열 위에 둔다. 새로 만드는 d 는 가운데에 둔다
	const PEND_X = { a: NODE_X[0], b: NODE_X[1], c: NODE_X[2], d: NODE_X[1] };

	// scheduler 한 판에서 node 마다 후보 칸이 어디인지 (그 시각에 이미 앉은 Pod 수)
	const rounds = ROUNDS.map((r) => {
		const land = POD_TIMES[r.pod].land;
		return {
			...r,
			land,
			winner: podOf[r.pod].node,
			scores: SCORES[r.pod],
			slots: NODES.map(
				(_, n) =>
					POD_KEYS.filter(
						(k) => podOf[k].node === n && POD_TIMES[k].land < land,
					).length,
			),
		};
	});
	// 한 판에서 node n 의 후보 칸이 나타나는 시각 (node 마다 조금씩 늦게). 그리기와 효과음 큐가 같이 쓴다
	const ghostAt = (r, n) => r.filter + n * MO.stagger;

	// 메시지가 도착한 시각 (대상별). 도착하는 순간 그 상자가 반짝인다
	const arrivals = { bar: [TL.fly1 + FLY_DUR, TL.fly2 + FLY_DUR] };
	for (const m of MSGS) {
		if (!arrivals[m.to]) arrivals[m.to] = [];
		arrivals[m.to].push(m.arrive);
	}

	// 요청 (05). 고정 seed 로 Ready 인 Pod 셋 중 하나를 고른다 (iptables 모드는 무작위로 고른다)
	const ENDPOINTS = ["a", "c", "d"];
	const rand = mulberry32(20261206);
	const REQS = [];
	for (let i = 0; i < TL.reqCount; i++) {
		const at = TL.reqStart + i * TL.reqGap;
		REQS.push({
			at,
			mid: at + TL.reqLeg1,
			end: at + TL.reqLeg1 + TL.reqLeg2,
			to: ENDPOINTS[Math.floor(rand() * ENDPOINTS.length)],
		});
	}
	const hitsAt = Object.fromEntries(
		ENDPOINTS.map((k) => [k, REQS.filter((r) => r.to === k).map((r) => r.end)]),
	);
	const reqDone = REQS[REQS.length - 1].end + 0.05;
	const reqSummary = ENDPOINTS.map(
		(k) => `${podOf[k].suffix} ${hitsAt[k].length}`,
	).join(" · ");

	// heartbeat (kubelet → API server). node-2 는 멈춘 뒤로 보내지 않는다
	const BEATS = [];
	for (let n = 0; n < NODES.length; n++) {
		for (let at = TL.beatFrom + n * 0.4; at < S.service; at += TL.beatGap) {
			if (n === 1 && at >= TL.nodeDown) break;
			BEATS.push({ n, at });
		}
	}

	// ───────── 미리 계산: 코드 창 타이핑 ─────────

	const typeLines = (lines, start, perChar) => {
		const events = [];
		let clock = start;
		for (const line of lines) {
			const dur = Math.max(0.08, [...line].length * perChar);
			events.push({ start: clock, end: clock + dur });
			clock += dur + 0.03;
		}
		return events;
	};
	// 파일 내용은 프롬프트 타이핑(MO.type)보다 빠르게 친다. svc.yaml 은 web.yaml 이 나가고 들어온 뒤에 친다
	const webEvents = typeLines(WEB_YAML, TL.yaml, MO.type / 3);
	const svcEvents = typeLines(
		SVC_YAML,
		TL.codeSwap + MO.exit + MO.enter,
		MO.type * 0.3,
	);
	function revealOf(events, t) {
		let reveal = 0;
		for (let i = 0; i < events.length; i++) {
			const ev = events[i];
			if (t >= ev.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= ev.start) reveal = i + progress(t, ev.start, ev.end);
			break;
		}
		return reveal;
	}

	// ───────── DOM: main ─────────

	const main = frame.main;
	const back = setupCanvas(main, {
		width: W,
		height: H,
		className: "k8s-canvas",
	});
	const box = (parent, className, x, y, w, h) => {
		const e = node(parent, "div", className);
		e.style.left = px(x);
		e.style.top = px(y);
		if (w != null) e.style.width = px(w);
		if (h != null) e.style.height = px(h);
		return e;
	};
	const title = (parent, text, extra = "") =>
		node(parent, "div", `xk-pane-title${extra}`, text);

	// 프롬프트 줄
	const prompt = box(main, "k8s-prompt", 0, 0, W, PROMPT_H);
	node(prompt, "span", "k8s-sign", "❯");
	const promptCmd = node(prompt, "span", "k8s-cmd");
	const promptCaret = node(prompt, "span", "k8s-caret", "█");
	const promptOut = node(prompt, "span", "k8s-out");

	// 01: 명령형과 선언형
	// 종류 색이 없는 상자라 kit 의 기본 회색 테두리다
	const cardL = box(
		main,
		"xk-box k8s-box k8s-card",
		0,
		CARD.y,
		CARD.wL,
		CARD.h,
	);
	title(cardL, "명령형 · imperative");
	const cardLLines = IMPERATIVE.map((line) => {
		const row = node(cardL, "div", "k8s-card-cmd");
		node(row, "span", "k8s-dim", "❯ ");
		node(row, "span", null, line);
		return row;
	});
	const cardLNote = node(
		cardL,
		"div",
		"k8s-card-note",
		"하나가 죽으면 사람이 다시 실행한다",
	);
	const cardR = box(
		main,
		"xk-box k8s-box k8s-card",
		W - CARD.wR,
		CARD.y,
		CARD.wR,
		CARD.h,
	);
	title(cardR, "선언형 · declarative");
	// 명령 세 줄과 나란히 선언도 세 줄로 둔다. 바꾸면 결과가 달라지는 값(replicas · image)만 강조색이다
	let cardRVal = null;
	const cardRLines = [
		["kind: ", "Deployment", false],
		["replicas: ", "3", true],
		["image: ", "nginx", true],
	].map(([k, v, hot]) => {
		const row = node(cardR, "div", "k8s-card-key");
		node(row, "span", null, k);
		const val = node(row, "span", hot ? "k8s-card-val" : null, v);
		if (v === "3") cardRVal = val;
		return row;
	});
	const cardRNote = node(
		cardR,
		"div",
		"k8s-card-note",
		"죽으면 Kubernetes 가 알아서 맞춘다",
	);
	// 상태 줄의 desired · current · ready 가 무엇인지 미리 알려 둔다
	const legend = box(main, "k8s-legend", 0, LEGEND_Y, W);
	const legendRows = [
		["desired", "원하는 상태. 내가 YAML 에 적는다"],
		["current · ready", "실제 상태. Kubernetes 가 desired 에 맞춰 간다"],
	].map(([k, v]) => {
		const row = node(legend, "div", "k8s-legend-row");
		node(row, "span", "k8s-legend-key", k);
		node(row, "span", "k8s-dim", v);
		return row;
	});

	// 02~05: 클러스터. 06 에서 통째로 사라진다
	const cluster = node(main, "div", "k8s-cluster");
	// 늘 평소 모양인 상자는 종류 색 class 만 붙인다 (t 에 따라 바뀌는 상자는 seek 에서 putBox 로 쓴다)
	const cpBox = box(
		cluster,
		`xk-box xk-box-${KIND.plane} k8s-box k8s-cp`,
		CP.x,
		CP.y,
		CP.w,
		CP.h,
	);
	title(cpBox, "control plane");
	const comps = {};
	for (const k of COMP_KEYS) {
		const c = COMP[k];
		const el = box(
			cluster,
			"xk-box k8s-box k8s-comp",
			c.x,
			COMP_Y,
			c.w,
			COMP_H,
		);
		node(el, "div", "k8s-comp-name", c.name);
		const act = node(el, "div", "k8s-comp-act");
		comps[k] = { el, act };
	}
	const bar = box(
		cluster,
		"xk-box k8s-box k8s-bar",
		BAR.x,
		BAR.y,
		BAR.w,
		BAR.h,
	);
	node(bar, "span", "k8s-bar-name", "kube-apiserver");
	node(bar, "span", "k8s-bar-note", "모든 요청과 watch 가 지나는 곳");

	const nodes = NODES.map((name, i) => {
		const el = box(
			cluster,
			"xk-box k8s-box k8s-node",
			NODE_X[i],
			NODE_Y,
			NODE_W,
			NODE_H,
		);
		title(el, name);
		const ready = title(el, "", " k8s-title-r");
		const line = node(el, "div", "k8s-node-line");
		line.style.top = px(NODE_LINE_Y);
		line.style.left = px(PAD_X);
		return { el, ready, line };
	});
	// Pod 가 앉을 수 있는 빈자리. 장식이라 faint 점선만 그리고 글자 · glow 는 없다. Pod 카드가 위를 덮는다
	const slots = NODES.flatMap((_, i) =>
		SLOT_DY.map((__, s) => {
			const p = slotPos(i, s);
			return { i, el: box(cluster, "k8s-slot", p.x, p.y, POD_W, POD_H) };
		}),
	);
	// scheduler 후보 칸 (node 마다 하나, 판마다 자리를 옮긴다). Pod 카드처럼 두 줄: 후보 Pod 이름, 판정
	const ghosts = NODES.map(() => {
		const el = box(cluster, "xk-box k8s-ghost", 0, 0, POD_W, POD_H);
		return {
			el,
			name: node(el, "div", "k8s-ghost-name"),
			text: node(el, "div", "k8s-ghost-text"),
		};
	});
	// node-2 가 멈춘 뒤 남은 시간 (기본값을 몇 초로 줄여 보여 준다)
	const countSlot = slotPos(1, 1);
	const countdown = box(
		cluster,
		"k8s-count",
		countSlot.x,
		countSlot.y,
		POD_W,
		POD_H,
	);
	const countTaint = node(countdown, "div", "k8s-count-taint");
	const countText = node(countdown, "div", "k8s-count-text");

	// 05: client 와 Service
	const client = box(
		cluster,
		// client 도 Pod 라 종류 색 class 없이 kit 의 기본 회색이다 (KIND.pod)
		"xk-box k8s-box k8s-client",
		CLIENT.x,
		CLIENT.y,
		CLIENT.w,
		CLIENT.h,
	);
	node(client, "div", "k8s-fg", "client Pod");
	node(client, "div", "k8s-dim", "curl http://web");
	const svc = box(
		cluster,
		"xk-box k8s-box k8s-svc",
		SVC.x,
		SVC.y,
		SVC.w,
		SVC.h,
	);
	const svcHead = node(svc, "div", "k8s-svc-head");
	node(svcHead, "span", "k8s-svc-kind", "Service/");
	node(svcHead, "span", "k8s-fg", SERVICE.name);
	node(svcHead, "span", "k8s-dim", `  ${SERVICE.clusterIP}`);
	node(svc, "div", "k8s-dim", SERVICE.dns);

	// Pod 상자
	const pods = {};
	for (const p of PODS) {
		const el = box(cluster, "xk-box k8s-pod is-absent", 0, 0, POD_W, POD_H);
		node(el, "div", "k8s-pod-name", podName(p));
		const st = node(el, "div", "k8s-pod-st");
		const phase = node(st, "span", "k8s-pod-phase");
		const extra = node(st, "span", "k8s-pod-extra");
		pods[p.key] = { el, phase, extra };
	}

	// kubectl 로 보내는 파일 조각
	const flyer = box(main, "xk-box k8s-flyer", 0, 0);

	const front = setupCanvas(main, {
		width: W,
		height: H,
		className: "k8s-canvas",
	});

	// 06: 정리. 줄 i 가 나타나는 시각과, 그 줄의 + · − 기호가 반짝이는 시각 (그리기와 효과음 큐가 같이 쓴다)
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = box(main, "k8s-recap", 0, 14, W);
	const recapRows = [];
	for (const group of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "k8s-recap-title", group.title),
		});
		for (const text of group.items) {
			const item = node(recapEl, "div", `k8s-recap-item k8s-${group.tone}`);
			const mark = node(item, "span", "k8s-recap-mark", group.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: group.tone });
		}
	}

	// ───────── DOM: side ─────────

	// 위: 코드 창, 아래: 로그. 코드 창은 파일 줄 수(maxLines)를 다 보이고 로그가 남은 높이를 쓴다.
	// web.yaml(15줄)과 svc.yaml(8줄)은 높이가 달라, 파일마다 [코드 창 + 로그] 한 벌을 두고 05 의 앞뒤 교체에서
	// 창이 비어 있는 순간에 벌째 바꾼다. 두 벌 다 늘 배치된 채(visibility 로만 숨김) 갱신해서 로그가 제 높이로
	// 밀려날 항목을 계산하고, 그 밖의 시각에는 어느 상자의 높이도 바뀌지 않는다.
	// 로그는 항목을 통째로 밀어내므로 목록 높이가 항목 높이 합과 맞아야 아래가 비지 않는다. 그래서 로그 목록
	// 높이를 내용이 다 나온 시각(web: 31.9 · 42.8 · 64.5 · 83.1, svc: 74.6 · 79.8)의 항목 합에 맞춰 정하고,
	// 코드 창은 fit 으로 나머지 높이를 줄 높이(1.4~2 배)로 채운다.
	// 테두리: side 의 바깥 테두리는 stage.css 에서 투명하게 두고, 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가
	// 제 테두리를 그린다. 그래야 로그가 아직 없는 01 에서 side 아래에 빈 테두리 상자가 남지 않는다
	const LOG_LIST = { web: 395, svc: 622 };
	const SIDE = frame.layout.side;
	const titleGap = Math.max(
		SP.panePad,
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	// 로그 상자에서 목록 바깥: 제목 자리(위, 구획선은 코드 창의 아랫변) + 안쪽 여백 + 아랫변
	const logChrome = titleGap + SP.panePad + SP.border;
	const deck = (filename, lines, listH) => {
		const el = node(frame.side, "div", "k8s-deck");
		const code = createCodePane(el, {
			filename,
			lang: "text",
			lines,
			maxLines: lines.length,
			fit: { width: SIDE.w, height: SIDE.h - listH - logChrome },
		});
		// Event 말고도 kubectl 출력 · EndpointSlice · curl 결과가 섞여 있어 제목은 log 로 둔다
		const log = createLog(el, { title: "log" });
		// 05 의 앞뒤 교체에서는 테두리는 두고 파일 이름과 내용만 흐려졌다 나타난다
		const fade = [...code.el.children];
		return { el, code, log, fade };
	};
	const webDeck = deck("web.yaml", WEB_YAML, LOG_LIST.web);
	const svcDeck = deck("svc.yaml", SVC_YAML, LOG_LIST.svc);
	const web = webDeck.code;
	const svcCode = svcDeck.code;

	const pod = (k) => `pod/${podName(podOf[k])}`;
	// 점 색은 §14 의미색: kubectl 요청 blue · 기다림 yellow · 성공 green · 실패와 삭제 red · 경로 cyan.
	// 나머지(controller · scheduler 가 남기는 평범한 Event)는 회색 점으로 둔다
	const LOG_ENTRIES = [
		{ t: TL.applyOut1, title: CMD_WEB, detail: OUT_WEB, tone: "blue" },
		{
			t: STORED.replicaset,
			title: "ScalingReplicaSet  deployment/web",
			detail: `Scaled up replica set ${RS_NAME} from 0 to 3`,
		},
		{
			t: STORED.pods,
			// ×3 을 붙이면 한 줄을 넘어서, 앞부분(web)을 줄이고 Pod 이름과 같은 해시만 남긴다
			title: `SuccessfulCreate ×3  replicaset/…-${RS_NAME.split("-").pop()}`,
			detail: `Created pod: ${podName(podOf.a)}`,
		},
		...["a", "b", "c"].map((k) => ({
			t: POD_TIMES[k].land,
			title: `Scheduled  ${pod(k)}`,
			detail: `Successfully assigned default/${podName(podOf[k])} to ${NODES[podOf[k].node]}`,
		})),
		{
			t: POD_TIMES.a.creating,
			title: "Pulling ×3  pods · kubelet → CRI",
			detail: 'Pulling image "nginx"',
			tone: "yellow",
		},
		{
			t: POD_TIMES.c.running,
			title: "Started ×3  pods",
			detail: "Container started",
			tone: "good",
		},
		{
			t: TL.notReady,
			title: "NodeNotReady  node/node-2",
			detail: "Node node-2 status is now: NodeNotReady",
			tone: "bad",
		},
		{
			t: TL.notReady + 0.5,
			title: `NodeNotReady  ${pod("b")}`,
			detail: "Node is not ready",
			tone: "bad",
		},
		{
			t: TL.evict,
			title: `TaintManagerEviction  pod/…-${podOf.b.suffix}`,
			detail: `Marking for deletion Pod default/${podName(podOf.b)}`,
			tone: "bad",
		},
		{
			t: POD_TIMES.d.create,
			title: `SuccessfulCreate  replicaset/${RS_NAME}`,
			detail: `Created pod: ${podName(podOf.d)}`,
		},
		{
			t: POD_TIMES.d.land,
			title: `Scheduled  ${pod("d")}`,
			detail: `Successfully assigned default/${podName(podOf.d)} to ${NODES[podOf.d.node]}`,
		},
		{
			t: POD_TIMES.d.running,
			title: `Started  ${pod("d")}`,
			detail: "Container started",
			tone: "good",
		},
		{ t: TL.applyOut2, title: CMD_SVC, detail: OUT_SVC, tone: "blue" },
		{
			t: TL.endpoints + 0.1,
			title: `EndpointSlice  ${SERVICE.slice} · Ready 3`,
			detail: ENDPOINTS.map((k) => podOf[k].ip).join(" · "),
			tone: "cyan",
		},
		{
			t: reqDone,
			title: `curl http://web ×${TL.reqCount}`,
			detail: reqSummary,
			tone: "good",
		},
		{
			t: S.recap + 0.9,
			title: "Done",
			detail: "desired 3 = ready 3",
			tone: "good",
		},
	];

	// ───────── 그리기 도우미 ─────────

	// 메시지 경로 양 끝. 구성 요소와 node 는 모두 bar(kube-apiserver) 하고만 이어진다
	function endpoint(name, toward) {
		if (name in COMP) return { x: compX(name), y: COMP_Y + COMP_H };
		if (name[0] === "n") return { x: nodeCX(Number(name[1])), y: NODE_Y };
		// bar: 상대가 위(구성 요소)면 윗변, 아래(node)면 아랫변
		if (toward in COMP) return { x: compX(toward), y: BAR.y };
		return { x: nodeCX(Number(toward[1])), y: BAR.y + BAR.h };
	}
	const msgPath = (m) => [endpoint(m.from, m.to), endpoint(m.to, m.from)];

	function focusAt(t) {
		for (const [a, b, key] of FOCUS) if (t >= a && t < b) return { key, a };
		return null;
	}
	const actAt = (list, t) => {
		let cur = list[0];
		for (const e of list) if (t >= e[0]) cur = e;
		return cur;
	};

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		const focus = focusAt(t);
		const lgK = (key) =>
			focus && focus.key === key ? 0.7 + 0.3 * pulse(t - focus.a) : 0;

		drawPrompt(t);
		drawCards(t, lgK("cardR"));

		// 클러스터 전체: 02 에서 나타나 06 에서 사라진다
		const fadeMain = 1 - tween(t, S.recap, MO.exit, ease.inCubic);
		const clusterOn = t >= S.control && t < END_MAIN;
		put(cluster, "visibility", clusterOn ? "inherit" : "hidden");
		put(cluster, "opacity", num(clusterOn ? fadeMain : 0));
		applyAppear(cpBox, t, TL.clusterIn);

		COMP_KEYS.forEach((k, i) => {
			drawComp(t, k, i, lgK(k));
		});
		drawBar(t, lgK("bar"));
		for (let i = 0; i < NODES.length; i++) drawNode(t, i, lgK(`n${i}`));
		drawGhosts(t);
		drawCountdown(t);
		drawService(t, lgK("svc"));
		for (const k of POD_KEYS) drawPod(t, k);
		drawFlyer(t);
		drawRecap(t);
		drawSide(t);
		drawBack(t, clusterOn ? fadeMain : 0);
		drawFront(t, clusterOn ? fadeMain : 0);
		frame.setStatus(statusAt(t), t);
	}

	function drawPrompt(t) {
		applyAppear(prompt, t, 0.1, END_MAIN);
		let cmd = "";
		let typing = false;
		if (t < TL.codeSwap + 0.1) {
			const n = Math.floor((t - TL.type1) / MO.type + 1e-9);
			cmd = CMD_WEB.slice(0, clamp(n, 0, CMD_WEB.length));
			typing = t < TL.type1 + CMD_WEB.length * MO.type;
		} else {
			const n = Math.floor((t - TL.type2) / MO.type + 1e-9);
			cmd = CMD_SVC.slice(0, clamp(n, 0, CMD_SVC.length));
			typing = t < TL.type2 + CMD_SVC.length * MO.type;
		}
		put(promptCmd, "text", cmd);
		// 입력을 기다릴 때는 깜빡이고, 치는 동안에는 켜 두고, 보낸 뒤에는 끈다
		const idle =
			(t < TL.type1 || (t >= TL.codeSwap + 0.1 && t < TL.type2)) &&
			Math.floor(t * 2) % 2 === 0;
		put(promptCaret, "visibility", typing || idle ? "inherit" : "hidden");
		let out = "";
		let outAt = Number.NaN;
		if (t >= TL.applyOut1 && t < TL.codeSwap + 0.1) {
			out = OUT_WEB;
			outAt = TL.applyOut1;
		} else if (t >= TL.applyOut2) {
			out = OUT_SVC;
			outAt = TL.applyOut2;
		}
		put(promptOut, "text", out);
		put(promptOut, "opacity", num(out ? tween(t, outAt, MO.enter) : 0));
	}

	function drawCards(t, lg) {
		const end = S.control + MO.exit;
		applyAppear(cardL, t, TL.cardL, end);
		cardLLines.forEach((row, i) => {
			applyAppear(row, t, TL.cardL + 0.3 + i * 0.25, end);
		});
		applyAppear(cardLNote, t, TL.cardL + 1.2, end);
		applyAppear(cardR, t, TL.cardR, end);
		cardRLines.forEach((row, i) => {
			applyAppear(row, t, TL.cardR + 0.3 + i * 0.2, end);
		});
		applyAppear(cardRNote, t, TL.cardR + 0.9, end);
		legendRows.forEach((row, i) => {
			applyAppear(row, t, TL.legend + i * 0.3, end);
		});
		// 선언형 상자는 01 의 "지금 봐야 할 것" 이다 (주황 테두리 · 배경색 · lg glow). 안의 값(replicas · image)은
		// 내가 적어 넣는 원하는 상태(입력)라 blue 다. 코드 창의 replicas 줄이 강조될 때 숫자가 한 번 반짝인다
		putBox(cardR, KIND.input, lg > 0 ? 1 : 0, {
			hot: "accent",
			glow: lg,
			glowSize: "lg",
		});
		put(
			cardRVal,
			"textShadow",
			glowShadow("blue", "sm", t >= TL.cardR ? 0.8 + flash(t, 4) : 0),
		);
	}

	function drawComp(t, k, i, lg) {
		const { el, act } = comps[k];
		applyAppear(el, t, TL.clusterIn + 0.15 + i * MO.stagger);
		// 평소에는 종류 색을 낮춘 테두리만 보인다. 초점일 때는 강조색 테두리와 배경색이 켜져 있고(pulse 는 glow
		// 세기에만 쓴다), 메시지가 도착한 순간에는 flash 만큼 강조색 쪽으로 갔다가 돌아온다.
		// 강조색은 구성 요소의 뜻을 따른다: etcd 는 저장소라 cyan, 일하는 controller · scheduler 는 주황
		const hue = COMP_HUE[k];
		const f = flash(t, arrivals[k] || []);
		putBox(el, COMP_KIND[k], lg > 0 ? 1 : f, {
			hot: hue,
			glow: lg > 0 ? lg : f,
			glowSize: lg > 0 ? "lg" : "md",
		});
		const loop = k === "cm" && LOOPS.find((l) => t >= l.from && t < l.to);
		if (loop) {
			let on = 0;
			loop.at.forEach((a, j) => {
				if (t >= a) on = j;
			});
			const words = ["관찰", "비교", loop.last];
			put(
				act,
				"html",
				words
					.map(
						(w, j) =>
							`<span class="${j === on ? "k8s-loop-on" : "k8s-dim"}">${w}</span>`,
					)
					.join('<span class="k8s-faint"> → </span>'),
			);
			put(act, "class", "k8s-comp-act is-event");
			put(act, "--xk-glow-k", num(0.8 + flash(t, loop.at)));
			return;
		}
		const [, text, event] = actAt(ACTS[k], t);
		put(act, "html", escapeHtml(text));
		put(act, "class", `k8s-comp-act${event ? " is-event" : ""}`);
		put(act, "--xk-glow-k", "1");
	}

	function drawBar(t, lg) {
		applyAppear(bar, t, TL.clusterIn + 0.35);
		// kube-apiserver 는 모든 요청이 지나는 길이라 cyan 이다 (메시지 점과 같은 색)
		const f = flash(t, arrivals.bar || []);
		putBox(bar, KIND.path, lg > 0 ? 1 : f, {
			glow: lg > 0 ? lg : f,
			glowSize: lg > 0 ? "lg" : "md",
		});
	}

	function drawNode(t, i, lg) {
		const n = nodes[i];
		const nodeIn = TL.clusterIn + 0.45 + i * MO.stagger * 2;
		applyAppear(n.el, t, nodeIn);
		for (const s of slots) if (s.i === i) applyAppear(s.el, t, nodeIn);
		const dead = i === 1 && t >= TL.nodeDown;
		const notReady = i === 1 && t >= TL.notReady;
		// 멈춘 node 는 종류 색을 잃고 회색 점선이 된다. API 가 NotReady 를 알게 되면 red 테두리와 배경색이 켜지고,
		// 초점이 다른 곳으로 옮겨 간 뒤에도 NotReady 인 동안 red 테두리와 옅은 배경색(NODE_DOWN_FILL)은 남는다
		put(n.el, "borderStyle", dead && !notReady ? "dashed" : "solid");
		putBox(n.el, dead ? "dim" : KIND.node, notReady ? 1 : 0, {
			hot: "red",
			fill: !notReady ? 0 : lg > 0 ? 1 : NODE_DOWN_FILL,
			glow: lg > 0 ? lg : notReady ? flash(t, TL.notReady) : 0,
			glowSize: lg > 0 ? "lg" : "md",
		});
		put(n.ready, "text", notReady ? "NotReady" : "Ready");
		// 늘 그대로인 Ready 는 회색으로 두고, 바뀐 NotReady 만 색을 쓴다
		put(
			n.ready,
			"class",
			`xk-pane-title k8s-title-r ${notReady ? "k8s-bad" : "k8s-dim"}`,
		);
		put(
			n.ready,
			"textShadow",
			glowShadow("red", "sm", notReady ? 0.8 + flash(t, TL.notReady) : 0),
		);
		// kubelet 은 watch 로 자기 Pod 를 받을 때, containerd 는 kubelet 이 CRI 로 실행을 맡길 때 빛난다
		const watchAt = MSGS.filter((m) => m.to === `n${i}`).map((m) => m.arrive);
		// kubelet 이 Pod 를 받는 순간과 CRI 로 넘기는 순간을 나눠, 한 node 에서 한 단어만 빛나게 한다
		const kubeletHot = watchAt.some((a) => t >= a && t < a + 0.6);
		const keys = POD_KEYS.filter((k) => seat[k].node === i);
		const creating = keys.some((k) => podState(k, t) === "creating");
		const proxy = t >= TL.proxyLine;
		let html;
		if (dead) {
			html =
				'<span class="k8s-dim">kubelet</span> <span class="k8s-bad">응답 없음</span>';
		} else {
			const rt = proxy ? "kube-proxy" : "containerd";
			const rtHot = proxy ? t >= TL.proxyHot && t < TL.proxyCold : creating;
			html = `<span class="${kubeletHot ? "k8s-hot" : "k8s-dim"}">kubelet</span><span class="k8s-faint"> · </span><span class="${rtHot ? "k8s-hot" : "k8s-dim"}">${rt}</span>`;
		}
		put(n.line, "html", html);
		const lineFlash = flash(t, [
			...watchAt,
			...keys.map((k) => POD_TIMES[k].creating),
			TL.proxyHot,
		]);
		put(n.line, "--xk-glow-k", num(0.8 + lineFlash));
	}

	function drawGhosts(t) {
		// 지금 진행 중인 판 하나만 후보 칸을 보인다
		const r = rounds.find((x) => t >= x.filter && t < x.land + MO.exit);
		ghosts.forEach((g, n) => {
			if (!r) {
				put(g.el, "visibility", "hidden");
				put(g.el, "opacity", "0");
				put(g.el, "transform", "none");
				put(g.name, "text", "");
				put(g.text, "text", "");
				put(g.el, "class", "xk-box k8s-ghost");
				putBox(g.el, KIND.pod, 0, { hot: "green", base: "bg", glow: 0 });
				return;
			}
			const at = ghostAt(r, n);
			const p = slotPos(n, r.slots[n]);
			const enter = tween(t, at, MO.enter);
			const leave = tween(t, r.land, MO.exit, ease.inCubic);
			const on = t >= at;
			put(g.el, "visibility", on ? "inherit" : "hidden");
			put(g.el, "opacity", num(on ? enter * (1 - leave) : 0));
			put(
				g.el,
				"transform",
				`translate(${px(p.x)}, ${px(p.y + (1 - enter) * MO.rise)})`,
			);
			const score = r.scores[n];
			const cut = score == null;
			const scored = t >= r.score + n * MO.stagger;
			const picked = t >= r.pick && n === r.winner;
			// 색만으로 뜻을 전하지 않도록 판정은 글자(통과 · 제외 · 선택)로도 다르게 쓴다.
			// ✓ ✗ 는 Fira Code 에 없어 대체 글꼴의 √ 처럼 보이므로 쓰지 않는다
			let text = cut ? "제외 · NotReady" : "통과";
			if (!cut && scored) text = `${picked ? "선택" : "통과"} · score ${score}`;
			put(g.name, "text", podName(podOf[r.pod]));
			put(g.text, "text", text);
			put(
				g.el,
				"class",
				`xk-box k8s-ghost${cut ? " is-cut" : " is-pass"}${picked ? " is-pick" : ""}`,
			);
			// 후보 칸은 Pod 의 종류 색 점선이다. 제외한 칸은 red 테두리(상태)만, 고른 칸은 green 실선 테두리에
			// 배경색과 glow 까지 켠다. 바탕(bg)을 채워 뒤의 빈자리 점선을 가린다
			putBox(g.el, KIND.pod, cut || picked ? 1 : 0, {
				hot: cut ? "red" : "green",
				base: "bg",
				fill: picked ? 1 : 0,
				// scheduler 상자가 lg 로 빛나는 중이라, 고른 칸은 flash 때도 lg 만큼 커지지 않게 한다
				glow: picked ? 0.6 + 0.6 * flash(t, r.pick) : 0,
			});
		});
	}

	// node-2 아래 칸의 기다림 두 번: NotReady 까지(grace period 50초), 그 뒤 eviction 까지(toleration 300초)
	const WAITS = [
		{
			show: TL.graceFrom - 0.2,
			from: TL.graceFrom,
			to: TL.graceTo,
			end: TL.notReady,
			seconds: 50,
			label: "grace period",
			what: "NotReady",
		},
		{
			show: TL.countFrom - 0.3,
			from: TL.countFrom,
			to: TL.countTo,
			end: TL.evict,
			seconds: 300,
			label: "taint: unreachable",
			what: "eviction",
		},
	];
	function drawCountdown(t) {
		const w = WAITS.find((x) => t >= x.show && t < x.end);
		put(countdown, "visibility", w ? "inherit" : "hidden");
		if (!w) {
			put(countdown, "opacity", "0");
			put(countTaint, "text", "");
			put(countText, "text", "");
			return;
		}
		const a = tween(t, w.show, MO.enter);
		const out = tween(t, w.end - MO.exit, MO.exit, ease.inCubic);
		put(countdown, "opacity", num(a * (1 - out)));
		const left = Math.ceil(w.seconds * (1 - progress(t, w.from, w.to)) - 1e-9);
		put(countTaint, "text", w.label);
		put(countText, "text", `${w.what} 까지 ${left}s`);
	}

	function drawService(t, lg) {
		const end = END_MAIN;
		applyAppear(client, t, TL.clientIn, end);
		applyAppear(svc, t, TL.svcIn, end);
		// Service 는 요청이 지나는 경로라 cyan. 나타난 때부터 05 의 "지금 봐야 할 것" 이라 배경색이 깔려 있다
		const hits = REQS.map((r) => r.mid);
		putBox(svc, KIND.path, t >= TL.svcIn ? 1 : 0, {
			base: "bg",
			glow: lg > 0 ? lg : flash(t, hits),
			glowSize: lg > 0 ? "lg" : "md",
		});
	}

	function drawPod(t, k) {
		const p = pods[k];
		const T = POD_TIMES[k];
		const state = podState(k, t);
		const s = seat[k];
		const on = state !== "absent";
		const enter = tween(t, T.create, MO.enter);
		const move = tween(t, T.land, MO.move, ease.inOutCubic);
		const from = { x: PEND_X[k] + NODE_PAD, y: PEND_Y };
		const to = slotPos(s.node, s.slot);
		const x = lerp(from.x, to.x, move);
		const y = lerp(from.y, to.y, move) + (1 - enter) * MO.rise;
		put(p.el, "visibility", on ? "inherit" : "hidden");
		put(p.el, "opacity", num(on ? enter : 0));
		put(p.el, "transform", `translate(${px(x)}, ${px(y)})`);
		put(p.el, "class", `xk-box k8s-pod is-${state}`);

		const nodeName = NODES[seat[k].node];
		const TEXT = {
			absent: ["", ""],
			unbound: ["Pending", "node 없음"],
			bound: ["Pending", nodeName],
			creating: ["ContainerCreating", ""],
			running: ["Running", podOf[k].ip],
			notready: ["Running", "ready 0/1"],
			terminating: ["Terminating", ""],
		}[state];
		put(p.phase, "text", TEXT[0]);
		put(p.extra, "text", TEXT[1]);

		// 상태 글자는 제 색으로 은은하게 빛나고, 상태가 바뀌는 순간 한 번 밝아진다.
		// 04 부터는 그대로인 Running 이 빛나지 않게 해 바뀌는 것(red · yellow)만 눈에 띄게 한다
		const tone = {
			unbound: "yellow",
			bound: "yellow",
			creating: "yellow",
			running: "green",
			notready: "red",
			terminating: "red",
		}[state];
		const f = flash(t, stateTimes(k));
		const base = state === "running" && t >= S.heal ? 0 : 0.5;
		const glow = tone ? glowShadow(tone, "sm", base + f) : "";
		put(p.phase, "textShadow", state === "notready" ? "" : glow);
		put(p.extra, "textShadow", state === "notready" ? glow : "");
		// 평소에는 Pod 의 종류 색을 낮춘 테두리다. 바탕(bg)을 채워 뒤의 연결선과 빈자리 점선을 가린다.
		// 05: Service 의 endpoint 인 Pod 는 green 테두리(선택됨)이고, 요청을 받는 순간 배경색과 glow 가 반짝인다.
		// Terminating 은 red 점선 테두리(상태)이고, 지울 대상이 된 순간에만 배경색이 한 번 깔렸다 빠진다
		const endpoint =
			ENDPOINTS.includes(k) && t >= TL.endpoints && state === "running";
		const hit = endpoint ? flash(t, hitsAt[k]) : 0;
		const gone = state === "terminating";
		putBox(p.el, KIND.pod, endpoint || gone ? 1 : 0, {
			hot: gone ? "red" : "green",
			base: "bg",
			fill: gone ? flash(t, T.terminating) : hit,
			glow: endpoint ? 0.25 + hit : 0,
		});
	}

	function drawFlyer(t) {
		const legs = [
			{ at: TL.fly1, text: "web.yaml" },
			{ at: TL.fly2, text: "svc.yaml" },
		];
		const leg = legs.find((l) => t >= l.at && t < l.at + FLY_DUR);
		put(flyer, "text", leg ? leg.text : "");
		put(flyer, "visibility", leg ? "inherit" : "hidden");
		if (!leg) {
			put(flyer, "opacity", "0");
			put(flyer, "transform", "none");
			put(flyer, "textShadow", glowShadow("blue", "md", 0));
			putBox(flyer, KIND.input, 0, { base: "bg" });
			return;
		}
		const p = ease.inOutCubic(progress(t, leg.at, leg.at + FLY_DUR));
		// 프롬프트 줄의 파일 이름 자리에서 kube-apiserver 가운데로 날아간다
		const sx = 330;
		const sy = 4;
		const ex = BAR.x + BAR.w / 2 - 60;
		const ey = BAR.y + 4;
		const x = lerp(sx, ex, p);
		const y = lerp(sy, ey, p) - Math.sin(Math.PI * p) * 40;
		const s = lerp(1, 0.6, p);
		put(
			flyer,
			"opacity",
			num(
				Math.min(1, progress(t, leg.at, leg.at + 0.12)) *
					(1 - progress(p, 0.85, 1)),
			),
		);
		put(flyer, "transform", `translate(${px(x)}, ${px(y)}) scale(${num(s)})`);
		// kubectl 이 보내는 요청(입력)이라 blue. 지금 움직이는 것이라 테두리가 종류 색 그대로이고 배경색이 깔린다
		put(flyer, "textShadow", glowShadow("blue", "md", 1));
		putBox(flyer, KIND.input, 1, { base: "bg" });
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		recapRows.forEach((row, i) => {
			const at = recapAt(i);
			applyAppear(row.el, t, at);
			if (row.mark) {
				put(
					row.mark,
					"textShadow",
					glowShadow(
						row.tone,
						"sm",
						t >= at ? 0.5 + flash(t, recapMarkAt(i)) : 0,
					),
				);
			}
		});
	}

	function drawSide(t) {
		// 두 파일이 겹쳐 보이지 않게 하나가 다 나간 뒤 다른 하나가 들어온다 (05 동안만 svc.yaml).
		// 벌(코드 창 + 로그)은 나가는 창이 다 사라진 순간(at + exit)에 바뀐다
		const swap = (at) => ({
			out: 1 - tween(t, at, MO.exit, ease.inCubic),
			in: tween(t, at + MO.exit, MO.enter),
		});
		let webOp = 1;
		let svcOp = 0;
		if (t >= S.recap) {
			const s = swap(S.recap);
			svcOp = s.out;
			webOp = s.in;
		} else if (t >= TL.codeSwap) {
			const s = swap(TL.codeSwap);
			webOp = s.out;
			svcOp = s.in;
		}
		const svcOn = t >= TL.codeSwap + MO.exit && t < S.recap + MO.exit;
		put(webDeck.el, "visibility", svcOn ? "hidden" : "inherit");
		put(svcDeck.el, "visibility", svcOn ? "inherit" : "hidden");
		for (const e of webDeck.fade) put(e, "opacity", num(webOp));
		for (const e of svcDeck.fade) put(e, "opacity", num(svcOp));
		web.update({
			reveal: revealOf(webEvents, t),
			highlight: markAt(WEB_MARKS, t),
			t,
			highlightAt: markTimes(WEB_MARKS),
		});
		svcCode.update({
			reveal: revealOf(svcEvents, t),
			highlight: markAt(SVC_MARKS, t),
			t,
			highlightAt: markTimes(SVC_MARKS),
		});
		// 로그 상자(테두리 · 제목 · 항목)는 kit(createLog 기본 appearAt "first")이 첫 항목과 함께 나타나게 한다.
		// 그 전에는 코드 창만 닫힌 상자로 보이고 side 아래는 비어 있다 (빈 테두리 상자를 미리 그려 두지 않는다)
		const logAt = LOG_ENTRIES[0].t;
		const r = px(theme.radius);
		for (const d of [webDeck, svcDeck]) {
			// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
			put(d.code.el, "borderRadius", t >= logAt ? `${r} ${r} 0 0` : r);
			d.log.update(t, LOG_ENTRIES);
		}
	}

	// 선: 구성 요소 ↔ bar, bar ↔ node, client → Service
	const LINE_GAP = 10;
	const COVERS = [
		{ box: CLIENT, at: TL.clientIn },
		{ box: SVC, at: TL.svcIn },
	];
	// 세로선 한 토막. 점선 무늬가 토막 사이에서 이어지도록 선 시작점(base)부터의 거리를 offset 으로 준다
	function strokeV(ctx, x, from, to, base) {
		ctx.lineDashOffset = from - base;
		ctx.beginPath();
		ctx.moveTo(x, from);
		ctx.lineTo(x, to);
		ctx.stroke();
	}

	function drawBack(t, fade) {
		back.clear();
		if (fade <= 0) return;
		const ctx = back.ctx;
		const lineIn = tween(t, TL.clusterIn + 0.5, MO.enter);
		ctx.lineCap = "butt";
		const segs = [
			...COMP_KEYS.map((k) => ({
				a: { x: compX(k), y: COMP_Y + COMP_H },
				b: { x: compX(k), y: BAR.y },
				key: k,
			})),
			...NODES.map((_, i) => ({
				a: { x: nodeCX(i), y: BAR.y + BAR.h },
				b: { x: nodeCX(i), y: NODE_Y },
				key: `n${i}`,
			})),
		];
		for (const s of segs) {
			const dead = s.key === "n1" && t >= TL.nodeDown;
			ctx.globalAlpha = fade * lineIn;
			ctx.setLineDash(dead ? [4, 6] : []);
			ctx.strokeStyle = dead ? C.faint : C.lineStrong;
			ctx.lineWidth = 1.5;
			// 메시지가 지나는 선은 apiserver 로 이어지는 경로라 cyan 으로 빛난다
			const m = MSGS.find(
				(x) =>
					(x.from === s.key || x.to === s.key) &&
					t >= x.at &&
					t < x.arrive + 0.2,
			);
			if (m) {
				const k = 0.6 * (1 - progress(t, m.arrive, m.arrive + 0.2));
				drawHalo(ctx, "cyan", "md", k, {
					type: "line",
					points: [
						[s.a.x, s.a.y],
						[s.b.x, s.b.y],
					],
					width: 3,
				});
				ctx.strokeStyle = mixColor(C.lineStrong, C.cyan, k / 0.6);
			}
			// 05: client · Service 상자가 선 위에 놓이면 선을 상자 높이에서 끊고 남은 토막도 흐리게 한다.
			// 그대로 두면 상자가 apiserver 와 node 사이에 붙은 것처럼 보인다
			const cover = COVERS.find(
				(c) => t >= c.at && s.a.x > c.box.x && s.a.x < c.box.x + c.box.w,
			);
			const cut = cover ? tween(t, cover.at, MO.enter) : 0;
			const y0 = PEND_Y - LINE_GAP;
			const y1 = PEND_Y + POD_H + LINE_GAP;
			if (cut > 0 && s.a.y < y0 && s.b.y > y1) {
				const alpha = ctx.globalAlpha;
				ctx.globalAlpha = alpha * (1 - 0.65 * cut);
				strokeV(ctx, s.a.x, s.a.y, y0, s.a.y);
				strokeV(ctx, s.a.x, y1, s.b.y, s.a.y);
				ctx.globalAlpha = alpha * (1 - cut);
				strokeV(ctx, s.a.x, y0, y1, s.a.y);
				ctx.globalAlpha = alpha;
			} else {
				strokeV(ctx, s.a.x, s.a.y, s.b.y, s.a.y);
			}
		}
		ctx.setLineDash([]);
		ctx.lineDashOffset = 0;
		// 05: client → Service
		const cl = tween(t, TL.clientIn + 0.2, MO.enter);
		if (t >= TL.clientIn && t < END_MAIN) {
			ctx.globalAlpha = fade * cl;
			ctx.strokeStyle = C.lineStrong;
			ctx.lineWidth = 1.5;
			const y = CLIENT.y + CLIENT.h / 2;
			ctx.beginPath();
			ctx.moveTo(CLIENT.x + CLIENT.w, y);
			ctx.lineTo(SVC.x, y);
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
	}

	// 작은 점은 빛이 약해 보이므로 겹을 늘리는 대신 빛 도형만 grow 만큼 키운다 (비용이 그대로다)
	function dot(ctx, x, y, color, k, r = DOT_R) {
		drawHalo(
			ctx,
			color,
			"md",
			k,
			{ type: "circle", cx: x, cy: y, r },
			{ layers: 1, grow: 3 },
		);
		ctx.fillStyle = C[color] ?? color;
		ctx.beginPath();
		ctx.arc(x, y, r, 0, Math.PI * 2);
		ctx.fill();
	}

	// 움직이는 점: 메시지, heartbeat, 요청
	function drawFront(t, fade) {
		front.clear();
		if (fade <= 0) return;
		const ctx = front.ctx;
		ctx.globalAlpha = fade;
		// heartbeat 는 회색 점이라 빛나지 않는다
		ctx.fillStyle = C.dim;
		for (const b of BEATS) {
			if (t < b.at || t >= b.at + TL.beatDur) continue;
			const p = progress(t, b.at, b.at + TL.beatDur);
			const x = nodeCX(b.n);
			const y = lerp(NODE_Y, BAR.y + BAR.h, p);
			ctx.globalAlpha = fade * (1 - 0.6 * p);
			ctx.beginPath();
			ctx.arc(x, y, BEAT_R, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = fade;
		for (const m of MSGS) {
			if (t < m.at || t >= m.arrive) continue;
			const [a, b] = msgPath(m);
			const p = ease.inOutCubic(progress(t, m.at, m.arrive));
			// apiserver 를 오가는 메시지와 Service 를 지나는 요청은 모두 경로 위의 흐름이라 cyan
			dot(ctx, lerp(a.x, b.x, p), lerp(a.y, b.y, p), "cyan", 1);
		}
		// 05: 요청 점. client → Service → (kube-proxy 규칙이 고른) Pod
		for (const r of REQS) {
			if (t < r.at || t >= r.end) continue;
			let x;
			let y;
			if (t < r.mid) {
				const p = progress(t, r.at, r.mid);
				x = lerp(CLIENT.x + CLIENT.w, SVC.x, p);
				y = CLIENT.y + CLIENT.h / 2;
			} else {
				const p = ease.inOutCubic(progress(t, r.mid, r.end));
				const s = seat[r.to];
				const target = slotPos(s.node, s.slot);
				const tx = target.x + POD_W / 2;
				const ty = target.y + POD_H / 2;
				const sx = SVC.x + SVC.w / 2;
				const sy = SVC.y + SVC.h;
				x = lerp(sx, tx, p);
				y = lerp(sy, ty, p) - Math.sin(Math.PI * p) * 46;
			}
			dot(ctx, x, y, "cyan", 0.9, 4);
		}
		ctx.globalAlpha = 1;
	}

	function statusAt(t) {
		const { current, ready } = counts(t);
		const hasDeploy = t >= desiredAt;
		const desired = hasDeploy ? 3 : null;
		const degraded = t >= TL.notReady && ready < 3;
		const items = [
			{
				label: "desired",
				value: desired == null ? "-" : String(desired),
				// 원하는 값(입력)은 blue. 01 의 replicas: 3 과 같은 색이다
				tone: desired == null ? undefined : "blue",
				changedAt: desiredAt,
			},
			{ label: "current", value: String(current), changedAt: currentAt },
			{
				label: "ready",
				value: String(ready),
				tone:
					desired != null && ready === desired
						? "good"
						: degraded
							? "bad"
							: undefined,
				changedAt: readyAt,
			},
		];
		if (t < S.control) {
			items.push({ label: "file", value: "web.yaml", tone: "blue" });
		} else if (t < S.service) {
			const up = t >= TL.notReady ? 2 : 3;
			items.push({
				label: "nodes",
				value: `${up}/3 Ready`,
				tone: up < 3 ? "bad" : undefined,
				changedAt: TL.notReady,
			});
			if (t >= S.schedule && t < S.heal) {
				// 실제 점수가 아니라 비교용으로 지어낸 값이라는 주의 표시라 yellow
				items.push({ label: "score", value: "예시값", tone: "yellow" });
			}
		} else if (t < S.recap) {
			const svcOn = t >= TL.endpoints;
			const served = REQS.filter((r) => t >= r.end).length;
			items.push({
				label: "endpoints",
				value: svcOn ? String(ENDPOINTS.length) : "-",
				tone: svcOn ? "cyan" : undefined,
				changedAt: TL.endpoints,
			});
			items.push({ label: "requests", value: String(served) });
		} else {
			items.push({ label: "상태", value: "원하는 상태 유지", tone: "good" });
		}
		return items;
	}

	// ───────── 효과음 큐 (명세 15절) ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 플레이어가 재생 중에 지나가는 큐만 낸다.
	// 시각은 그 사건을 그리는 타임라인 값(TL · MSGS · POD_TIMES · rounds · REQS …)을 그대로 쓴다.
	// 단계가 바뀌는 소리(step)는 플레이어가 steps[].start 에서 내므로 넣지 않고, 단계 시작 ±0.25초는 비운다.
	// 되풀이되는 사건(scheduler 의 세 판, 요청 16번)은 첫 번째만 제 세기로 두고 나머지는 줄이거나 뺀다.
	// apiserver 메시지 점 · heartbeat · 타이핑 · 로그 줄 · 자막에는 달지 않는다
	const replicasMarkAt = WEB_MARKS.find(([, l]) => l === WEB_LINE.replicas)[0];
	const healRound = rounds.find((r) => r.pod === "d");
	const cutNode = healRound.scores.findIndex((s) => s == null);
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const CUES = [
		// 01: 선언형 상자가 "지금 봐야 할 것" 으로 나타나고, replicas 줄 강조와 함께 값 3 이 반짝인다
		{ t: TL.cardR, id: "pop" },
		{ t: replicasMarkAt, id: "tick", gain: 0.7 },
		// 02: web.yaml 이 apiserver 로 날아가 받히고, etcd 에 저장되고, controller 가 watch 로 받아 Pod 를 만든다
		{ t: TL.fly1, id: "move" },
		{ t: TL.fly1 + FLY_DUR, id: "tick", gain: 0.6 },
		{ t: STORED.deployment, id: "tick" },
		{ t: MSGS[1].arrive, id: "tick", gain: 0.8 },
		{ t: POD_TIMES.a.create, id: "pop" },
		{ t: POD_TIMES.c.create, id: "pop", gain: 0.5 },
		// 03: scheduler 가 판마다 node 를 고르고, kubelet 이 받아 띄워 ready 3 이 된다
		...rounds
			.filter((r) => r !== healRound)
			.map((r, i) => ({ t: r.pick, id: "ok", gain: i === 0 ? 1 : 0.6 })),
		{ t: MSGS.find((m) => m.to[0] === "n").at, id: "move" },
		{ t: POD_TIMES.a.creating, id: "tick", gain: 0.7 },
		{ t: POD_TIMES.c.running, id: "ok" },
		// 04: node-2 NotReady, Pod 지움, 관찰 → 비교, 새 Pod, node-2 제외 · node-3 선택, 다시 ready 3
		{ t: TL.notReady, id: "err" },
		{ t: TL.evict, id: "err" },
		{ t: LOOPS[0].at[1], id: "tick", gain: 0.6 },
		{ t: POD_TIMES.d.create, id: "pop" },
		{ t: ghostAt(healRound, cutNode), id: "err", gain: 0.8 },
		{ t: healRound.pick, id: "ok", gain: 0.8 },
		{ t: POD_TIMES.d.running, id: "ok" },
		// 05: svc.yaml 이 날아가고, Service 가 나타나 Ready Pod 를 endpoint 로 잡고, 요청이 나뉘어 간다
		{ t: TL.fly2, id: "move" },
		{ t: TL.svcIn, id: "pop" },
		{ t: TL.endpoints, id: "ok", gain: 0.7 },
		{ t: REQS[0].at, id: "move", gain: 0.8 },
		{ t: REQS[1].at, id: "move", gain: 0.4 },
		// 06: 장점(+)과 한계(−) 목록의 첫 기호가 반짝인다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		WEB_YAML,
		SVC_YAML,
		LOG_ENTRIES,
		ACTS,
		ROLE,
		mountEl.textContent,
		"관찰비교조치유지 → · ×█❯…",
		"Pending node 없음 ContainerCreating Running Terminating ready 0/1",
		"통과 선택 · score 0123456789 제외 · NotReady eviction 까지 s grace period taint: unreachable log",
		"desired current ready nodes file endpoints requests 상태 원하는 상태 유지 예시값 -",
		"kubelet 응답 없음 containerd kube-proxy",
		CMD_WEB,
		CMD_SVC,
		OUT_WEB,
		OUT_SVC,
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
