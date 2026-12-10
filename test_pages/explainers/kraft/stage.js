/*
 * KRaft 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 누가 언제 leader 가 되고 log · epoch · high watermark 가 어떻게 변하는지는 model.js 가
 * createStage 전에 끝까지 계산해 둔다 (data.js 의 SIM). seek(t) 는 그 기록을 조회해 그리기만 한다.
 * node 상자 · log 칸 · high watermark 선 · 상태 줄 · 로그 · 자막의 숫자는 모두 같은 SIM 에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 */
import {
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
	CAPTIONS,
	CAST,
	CONFIG,
	CONFIG_LINE,
	CUT,
	DURATION,
	E,
	LOG_ENTRIES,
	MAX_LOG,
	RECAP,
	S,
	SCRIPT,
	SIM,
	STEPS,
	statusAt,
} from "./data.js";
import { NODE_IDS, OBSERVERS, VOTERS } from "./model.js";

// 연출 시각표 (초). 시뮬레이션에 없는, 화면에만 있는 시각이다
const TL = {
	// side 는 설정 첫 줄이 쳐지기 시작할 때 함께 나타난다
	config: 0.4,
	cardL: 0.7,
	cardR: CUT.quorum,
	versions: CUT.quorum + 2.6,
	clusterIn: S.elect + 0.1,
	chipIn: S.replicate + 0.15,
	// "commit 된 record 는 그대로다": 남아 있는 commit 칸이 한 번 반짝인다
	keep: CUT.kept + 0.3,
	recapIn: S.recap + 0.3,
};
const REQ = SCRIPT.requests[0];
const REQ_FLY = { from: REQ.t, to: REQ.t + SCRIPT.flight.request };
// 응답 없는 요청이 죽은 node 앞에서 사라지는 시간
const LOST_FADE = 0.45;

// 코드 창 강조 줄 [시각, 줄 목록]. null 은 강조 없음
const MARKS = [
	[TL.cardR, [CONFIG_LINE.controllerRole]],
	[S.elect + 0.3, CONFIG_LINE.quorum],
	[E.boot.t, [CONFIG_LINE.electionTimeout]],
	[E.leader1.t, null],
	[S.broker + 0.3, [CONFIG_LINE.brokerRole]],
	[E.applies[E.applies.length - 1].t + 1.5, null],
	[E.crash.t + 0.9, [CONFIG_LINE.fetchTimeout]],
	[E.leader2.t, null],
];
const markAt = (t) => {
	let lines = null;
	for (const [at, l] of MARKS) if (t >= at) lines = l;
	return lines;
};
const MARK_TIMES = MARKS.filter(([, l]) => l != null).map(([a]) => a);

// "지금 봐야 할 것" (lg glow 하나). [시작, 끝, 부분, node]. 부분은 node 상자(box), 그 node 의 timeout 막대(timer),
// 그 node 의 high watermark 선(hw) 가운데 하나다
const FOCUS = [
	// 02 의 처음은 timeout 막대다: 자막이 "controller 2 의 timeout 이 먼저 끝난다" 고 말하는 동안 먼저 끝나는
	// 막대 하나만 빛난다. 그 controller 가 candidate 가 되면 초점이 상자로 옮겨 가 yellow 로, leader 가 되면
	// 주황으로 이어진다
	[S.elect, E.cand1.t, "timer", E.cand1.node],
	[E.cand1.t, CUT.pull, "box", CAST.leader1],
	[CUT.pull, E.hwCreate.t, "box", E.pull.node],
	[E.hwCreate.t, S.broker, "hw", CAST.leader1],
	[S.broker + 0.2, S.failover, "box", OBSERVERS[0]],
	[E.crash.t, E.cand2.t, "box", CAST.leader1],
	[E.cand2.t, E.restart.t, "box", CAST.leader2],
	[E.restart.t, S.recap, "box", CAST.leader1],
];

// 상태 이름은 Kafka 의 quorum 상태 이름 그대로다. 돌아온 옛 leader 만 이름을 붙이지 않고 "재시작" 이라 적는다.
// 표를 준 voter 는 상태가 바뀌지 않고 unattached 로 남는다 (누구에게 투표했는지는 이름 옆에 적는다)
const ROLE_TEXT = {
	unattached: "unattached",
	restarted: "재시작",
	candidate: "candidate",
	leader: "leader",
	follower: "follower",
	observer: "observer",
	down: "응답 없음",
};
// 역할의 색 (의미색): 기다리는 candidate 는 yellow, 지금 일하는 leader 는 주황, 죽은 node 는 red.
// 그 밖의 역할(unattached · follower · observer)은 색을 쓰지 않는다. 초점을 받아도 제 종류 색으로 강조되고,
// node 상자의 주황은 leader 만 쓴다
const ROLE_HUE = { candidate: "yellow", leader: "accent", down: "red" };

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태(candidate yellow · leader 주황 · 죽음 red)와 commit(green)은 종류 색이 아니라 강조색(hot)으로만 쓴다.
// record 칸은 여러 개가 줄지어 나오고 상태 색(아직 commit 전 yellow · commit 됨 green)이 주인공이라 회색이다.
// 01 의 바깥 카드와 버전 칸은 종류가 없어 회색(kit 기본값)이다
const KIND = {
	controller: "violet", // controller (voter). 01 의 controller ×3 상자도 같다
	broker: "indigo", // broker (observer). 01 의 broker 상자도 같다
	store: "cyan", // 저장소 (의미색 cyan): 01 의 ZooKeeper
	input: "blue", // 밖에서 들어오는 요청 (의미색 blue): CreateTopics 이름표
	record: "dim", // log 의 record 칸
};
// 죽은 node 가 초점에서 벗어난 뒤에도 남는 배경색의 세기 (0..1). 상태는 그대로지만 "지금 봐야 할 것" 은 아니다
const DOWN_FILL = 0.5;

const RECORD_TEXT = {
	leaderChange: (r) => ["LeaderChange", `epoch ${r.epoch}`],
	topic: (r) => ["Topic", r.topic],
	partition: (r) => ["Partition", `${r.topic}-${r.partition}`],
};

// 01 의 구성 요소 상자. key 가 있는 상자는 자막이 말하는 동안 강조된다 (drawIntro).
// 한 카드 안의 두 상자는 폭이 같으므로(넓은 쪽에 맞춘다) 설명 줄의 길이를 서로 비슷하게 두어야 상자 안에 빈 띠가 남지 않는다.
// ZooKeeper 의 쓰임은 KIP-500 "Kafka uses ZooKeeper to store its metadata about partitions and brokers, and to
// elect a broker to be the Kafka Controller" 그대로다
const INTRO = [
	{
		key: "zk",
		title: "ZooKeeper 모드 · 예전",
		boxes: [
			{
				key: "store",
				name: "ZooKeeper ×3",
				text: "metadata 저장과 controller 선출에 쓴다",
				kind: KIND.store,
			},
			{
				name: "broker ×3",
				text: "그중 broker 하나가 controller 를 맡는다",
				kind: KIND.broker,
			},
		],
		note: "두 시스템을 함께 운영한다",
	},
	{
		key: "kraft",
		title: "KRaft 모드",
		boxes: [
			{
				key: "quorum",
				name: "controller ×3",
				text: "Raft quorum 이 metadata log 를 복제한다",
				kind: KIND.controller,
			},
			{
				name: "broker ×2",
				text: "투표하지 않고 그 log 를 Fetch 로 따라간다",
				kind: KIND.broker,
			},
		],
		note: "Kafka 만 운영한다",
	},
];
// 3.3 의 production ready 는 새 cluster 에 한해서다 (KIP-833 "production-ready for new clusters")
const VERSIONS = [
	["3.3", "KRaft production ready (새 cluster)"],
	["3.5", "ZooKeeper 모드 deprecated"],
	["4.0", "ZooKeeper 모드 제거"],
];

const TEXT = {
	band: "broker · observer",
	bandNote: "투표하지 않고 과반에도 세지 않는다. 같은 log 를 Fetch 한다",
	legendHw: "high watermark",
	legendCommit: "commit 된 record",
	legendPending: "아직 commit 전",
	// 범례 아래에 덧붙이는 말 (두 줄). 단계마다 다르다 (NOTES)
	notePreVote:
		"4.0 부터는 epoch 를 올리기 전에 Pre-Vote 로 먼저 묻는다. 이 그림에서는 생략했다.",
	noteRecords:
		"control record 는 LeaderChange 만 그렸다. 실제 offset 은 이 그림보다 크다.",
	noteLog:
		"이 log 의 topic 이름은 __cluster_metadata 다. Fetch 는 계속 이어진다 (일부만 그렸다).",
	noteOld:
		"이 선출은 3.9 방식이다. 4.0 부터는 epoch 를 올리기 전에 Pre-Vote 로 먼저 묻는다.",
	noteDeny:
		"leader 에게서 fetch 해 온 follower 는 이를 거절한다. 그래서 선출이 이 그림보다 늦어진다.",
	chip: `${REQ.name} · ${REQ.topic}`,
	versions: "Apache Kafka 버전",
	arrow: "→",
};
// 덧붙이는 말: [시작 시각, 두 줄]. 02 는 처음 선출, 03 · 04 는 복제, 05 는 leader 가 죽은 뒤의 선거다.
// - 02: 아무도 leader 에게서 fetch 한 적이 없어 Pre-Vote 가 있어도 선출 순서는 같다. 생략했다는 것만 밝힌다.
// - 02~04: dynamic quorum 의 첫 leader 는 LeaderChangeMessage 와 함께 KRaftVersionRecord · VotersRecord 도 쓰고
//   (Kafka 소스 LeaderState.appendStartOfEpochControlRecords) controller 가 쓰는 다른 record 도 있어 실제 offset 은 더 크다.
// - 05: 이 그림의 선출은 3.9 의 동작이다 (3.9.0 KafkaRaftClient.handleVoteRequest 는 더 큰 epoch 의 Vote 를 받으면
//   fetch timeout 이 남았어도 표를 준다. 근거는 model.js 머리말).
//   Pre-Vote 가 있으면 순서가 달라진다. 화면의 controller 1 은 죽은 leader 에게서 fetch 해 온 follower 라
//   Pre-Vote 를 거절하고(KIP-996 의 "Nodes in Follower state": "These nodes will deny Pre-Votes if they have fetched
//   from the leader successfully at least once", 소스 FollowerState.canGrantVote), 자기 fetch timeout 이 끝나
//   follower 에서 벗어난 뒤에야 승낙할 수 있다. 그래서 4.0 부터는 선거가 이 그림보다 늦게 끝난다
const NOTES = [
	[S.elect, [TEXT.notePreVote, TEXT.noteRecords]],
	[S.replicate, [TEXT.noteLog, TEXT.noteRecords]],
	[S.failover, [TEXT.noteOld, TEXT.noteDeny]],
];

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;

export function createStage(mountEl) {
	mountEl.classList.add("kraft");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;

	const frame = createFrame(mountEl, {
		command: "explain kraft",
		title: "KRaft",
		side: true,
		sideAt: TL.config,
	});
	const LM = frame.layout.main;
	const W = LM.w;
	const H = LM.h;
	const END_MAIN = S.recap + MO.exit;

	// ───────── 배치 (main 안 px) ─────────
	// 줄 하나 = node 하나. 왼쪽부터 통신 길(bus), node 상자, 그 node 의 log 칸들이다.
	// 위 세 줄이 voter(controller), 띠 아래 두 줄이 observer(broker)다
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)는
	// 얇은 테두리 때와 같다 (kit/README.md "박스")
	const BOX = theme.box;
	const PAD_X = SP.boxPadX - BOX.grow; // --xk-box-pad-thick-x
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const INSET = BOX.border + PAD_X;
	const INSET_Y = BOX.border + PAD_Y;
	const L1 = 34; // 28px(body) 글자 한 줄
	const L2 = 30; // 22px(small) 글자 한 줄
	const ROW_H = L1 + L2 + 2 * INSET_Y;
	const CELL_LINE = (ROW_H - 2 * INSET_Y) / 2;
	const HEAD_H = 34;
	const ROW_GAP = 14;
	const BAND_H = 36;
	const LANE_W = 46;
	const BUS_X = LANE_W / 2;
	const BUS_SHIFT = 6; // 올라가는 요청과 내려가는 요청이 겹치지 않게 길을 둘로 나눈다
	const NODE_X = LANE_W;
	const NODE_W = 356;
	// 칸 사이 간격. high watermark 선이 이 사이에 서므로 양옆 칸의 굵은 테두리와 붙어 보이지 않을 만큼 띄운다
	const CELL_GAP = 8;
	const LOG_X = NODE_X + NODE_W + CELL_GAP;
	const HW_W = 3;
	// high watermark 선이 줄 위아래로 나오는 길이. 줄 사이(ROW_GAP)에서 위아래 줄의 선 끝이 이어져 보이지 않을 만큼만 낸다
	const HW_OVER = 5;
	// 얇은 선(timeout 막대 · high watermark 선)이 초점일 때 빛 원천을 사방으로 넓히는 크기 (drawHalo 의 grow).
	// 3px 선은 box-shadow 만으로는 lg glow 가 묽어서, 맨 위 canvas 에 넓힌 빛을 한 번 더 얹는다
	const THIN_GROW = 3;
	// 마지막 칸 뒤에 서는 high watermark 선까지 main 폭 안에 들어가게 칸 폭을 잡는다.
	// 이 폭은 더 넓힐 수 없고 글자는 최소 크기(22px)인데, 가장 긴 종류 이름(LeaderChange, 12자)이 보통 여백으로는
	// 들어가지 않는다. 그래서 칸의 좌우 여백은 kit 의 좁은 칸 토큰을 쓴다 (stage.css 의 .kraft-cell)
	const CELL_W = Math.floor(
		(W - LOG_X - MAX_LOG * CELL_GAP + (CELL_GAP - HW_W) / 2) / MAX_LOG,
	);
	const TIMER_W = NODE_W - 2 * INSET;
	// timeout 막대의 높이와, 상자 바깥 아래 선에서 막대 아래까지의 거리 (stage.css 의 .kraft-timer 와 같은 값)
	const TIMER_H = 3;
	const TIMER_UP = BOX.border + 2 - BOX.grow;
	// 초점이 아닌 선거 timeout 막대의 색: yellow 를 평소 테두리와 같은 비율로 낮춘다
	const TIMER_LOW = mixColor(C.bg, C.yellow, BOX.dim);
	const ROW_Y = {};
	{
		let y = HEAD_H + 2;
		for (const id of VOTERS) {
			ROW_Y[id] = y;
			y += ROW_H + ROW_GAP;
		}
		y += BAND_H - ROW_GAP;
		for (const id of OBSERVERS) {
			ROW_Y[id] = y;
			y += ROW_H + ROW_GAP;
		}
	}
	const BAND_Y = ROW_Y[VOTERS[VOTERS.length - 1]] + ROW_H;
	const ROWS_END = ROW_Y[OBSERVERS[OBSERVERS.length - 1]] + ROW_H;
	// 범례 한 줄 + 덧붙이는 말 두 줄. 줄들 아래 남는 높이의 가운데에 둔다
	const FOOT_LINE = 30;
	const FOOT_LINES = 3;
	const FOOT_Y = Math.round(
		ROWS_END + (H - ROWS_END - FOOT_LINES * FOOT_LINE) / 2,
	);
	const rowCY = (id) => ROW_Y[id] + ROW_H / 2;
	const cellX = (k) => LOG_X + k * (CELL_W + CELL_GAP);
	const hwX = (hw) => cellX(hw) - CELL_GAP / 2 - HW_W / 2;
	mountEl.style.setProperty("--kraft-l1", px(L1));
	mountEl.style.setProperty("--kraft-l2", px(L2));
	mountEl.style.setProperty("--kraft-cell-line", px(CELL_LINE));
	mountEl.style.setProperty("--kraft-foot-line", px(FOOT_LINE));

	// 01: 카드 둘과 버전 띠. 세 간격(위 · 사이 · 아래)을 같게 나눠 한쪽에 빈 띠가 몰리지 않게 한다.
	// 가로 폭은 CSS 가 내용에 맞춘다 (상자마다 제 내용 폭. stage.css 의 .kraft-intro-body). 여기서는 높이만 정한다
	const TITLE_GAP = Math.round(
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	const titleUp = TITLE_GAP - SP.border;
	const BOX_H = L1 + L2 + 2 * INSET_Y;
	const LINK_H = 22;
	const NOTE_H = 40 + SP.boxPadX + SP.border;
	const CARD_H =
		TITLE_GAP + BOX_H + LINK_H + BOX_H + 14 + NOTE_H + SP.boxPadY + SP.border;
	const VER_LABEL = 32;
	const VER_H = VER_LABEL + BOX_H;
	const introGap = (H - titleUp - CARD_H - VER_H) / 3;
	const CARD_Y = Math.round(introGap + titleUp);
	const VER_Y = Math.round(CARD_Y + CARD_H + introGap);
	// 화살표 칸의 최소 폭. 버전 줄(상자 셋 + 화살표 둘)이 main 폭 안에 들어가는 값이다
	const ARROW_W = 32;
	mountEl.style.setProperty("--kraft-title-gap", px(TITLE_GAP));
	mountEl.style.setProperty("--kraft-link-h", px(LINK_H));
	mountEl.style.setProperty("--kraft-arrow-w", px(ARROW_W));

	// ───────── 미리 계산: SIM 에서 뽑는 값 ─────────

	// node 상태의 한 항목이 바뀐 시각들 (값 반짝임용)
	const changes = (id, pick) => {
		const out = [];
		const h = SIM.hist[id];
		for (let i = 1; i < h.length; i++) {
			const a = pick(h[i - 1]);
			const b = pick(h[i]);
			if (a !== b) out.push({ t: h[i].t, from: a, to: b });
		}
		return out;
	};
	const CH = {};
	for (const id of NODE_IDS) {
		CH[id] = {
			role: changes(id, (s) => s.role).map((c) => c.t),
			epoch: changes(id, (s) => s.epoch).map((c) => c.t),
			note: [
				...changes(id, (s) => s.votes.length),
				...changes(id, (s) => s.votedFor),
				...changes(id, (s) => s.topics.length),
				...changes(id, (s) => s.leaderId),
			].map((c) => c.t),
			hw: changes(id, (s) => s.hw),
		};
	}
	// 칸 k 가 node 에서 commit 된 시각 (그 node 가 아는 high watermark 가 k 를 넘은 때)
	const commitAt = (id, k) => {
		const c = CH[id].hw.find((x) => x.to > k);
		return c ? c.t : Number.POSITIVE_INFINITY;
	};
	// leader 가 표 수를 보이다가 "active" 로 바꾸는 시각: BeginQuorumEpoch 가 닿을 때
	const activeAt = {
		[CAST.leader1]: E.begin1.t + SCRIPT.flight.begin,
		[CAST.leader2]: E.begin2.t + SCRIPT.flight.begin,
	};
	// 요청이 닿아 받는 쪽 상자가 반짝이는 시각
	const arrivals = Object.fromEntries(NODE_IDS.map((id) => [id, []]));
	for (const m of SIM.msgs) if (!m.lost) arrivals[m.to].push(m.arriveAt);
	arrivals[CAST.leader1].push(REQ_FLY.to);

	// ───────── 미리 계산: 코드 창 타이핑 ─────────

	const typeEvents = [];
	{
		let clock = TL.config;
		for (const line of CONFIG) {
			const dur = Math.max(0.08, ([...line].length * MO.type) / 3);
			typeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.03;
		}
	}
	function revealAt(t) {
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

	// ───────── DOM: main ─────────

	const main = frame.main;
	const box = (parent, className, x, y, w, h) => {
		const e = node(parent, "div", className);
		e.style.left = px(x);
		e.style.top = px(y);
		if (w != null) e.style.width = px(w);
		if (h != null) e.style.height = px(h);
		return e;
	};
	const title = (parent, text) => node(parent, "div", "xk-pane-title", text);

	// 01: 예전 구조와 KRaft 구조. 카드 줄과 버전 줄을 한 묶음에 넣는다 (폭은 CSS 가 내용으로 정한다)
	const intro = node(main, "div", "kraft-intro");
	const introBody = node(intro, "div", "kraft-intro-body");
	introBody.style.top = px(CARD_Y);
	const cardRow = node(introBody, "div", "kraft-cards");
	cardRow.style.height = px(CARD_H);
	const cards = INTRO.map((def, i) => {
		const arrow =
			i > 0 ? node(cardRow, "div", "kraft-arrow", TEXT.arrow) : null;
		// 바깥 카드는 종류가 없어 kit 의 기본 회색 테두리다. 늘 평소 모양이라 class 만 붙인다
		const el = node(cardRow, "div", "xk-box kraft-card");
		title(el, def.title);
		const parts = [];
		def.boxes.forEach((b, j) => {
			if (j > 0) parts.push({ el: node(el, "div", "kraft-link") });
			const item = node(el, "div", `xk-box xk-box-${b.kind} kraft-mini`);
			node(item, "div", "kraft-mini-name", b.name);
			node(item, "div", "kraft-mini-text", b.text);
			parts.push({ el: item, kind: b.kind, key: b.key });
		});
		const note = node(el, "div", "kraft-card-note", def.note);
		return { el, arrow, parts, note, key: def.key };
	});
	const verLabel = node(introBody, "div", "kraft-ver-label", TEXT.versions);
	verLabel.style.marginTop = px(VER_Y - CARD_Y - CARD_H);
	verLabel.style.height = px(VER_LABEL);
	const verRow = node(introBody, "div", "kraft-vers");
	verRow.style.height = px(BOX_H);
	const verEls = VERSIONS.map(([v, text], i) => {
		const arrow = i > 0 ? node(verRow, "div", "kraft-arrow", TEXT.arrow) : null;
		const el = node(verRow, "div", "xk-box kraft-ver");
		node(el, "div", "kraft-ver-no", v);
		node(el, "div", "kraft-ver-text", text);
		return { el, arrow };
	});

	// 02~05: 클러스터. 06 에서 통째로 사라진다
	const cluster = node(main, "div", "kraft-cluster");
	const back = setupCanvas(cluster, {
		width: W,
		height: H,
		className: "kraft-canvas",
	});
	const colEls = [];
	for (let k = 0; k < MAX_LOG; k++) {
		const el = box(cluster, "kraft-col", cellX(k), 0, CELL_W, HEAD_H);
		el.textContent = `offset ${k}`;
		colEls.push(el);
	}
	const band = box(cluster, "kraft-band", NODE_X, BAND_Y, W - NODE_X, BAND_H);
	const bandName = node(band, "span", "kraft-band-name", TEXT.band);
	bandName.style.width = px(LOG_X - NODE_X);
	node(band, "span", "kraft-dim", TEXT.bandNote);

	const nodes = {};
	for (const id of NODE_IDS) {
		const isBroker = OBSERVERS.includes(id);
		const kind = isBroker ? KIND.broker : KIND.controller;
		const y = ROW_Y[id];
		const el = box(
			cluster,
			`xk-box xk-box-${kind} kraft-node`,
			NODE_X,
			y,
			NODE_W,
			ROW_H,
		);
		const l1 = node(el, "div", "kraft-node-l1");
		node(
			l1,
			"span",
			"kraft-node-name",
			`${isBroker ? "broker" : "controller"} ${id}`,
		);
		const note = node(l1, "span", "kraft-node-note");
		const l2 = node(el, "div", "kraft-node-l2");
		const role = node(l2, "span", "kraft-role");
		const sep = node(l2, "span", "kraft-faint", " · ");
		const epoch = node(l2, "span", "kraft-epoch");
		const timer = node(el, "div", "kraft-timer");
		timer.style.left = px(PAD_X);
		// log: 빈자리(장식) 위에 high watermark 선, 그 위에 record 칸이 놓인다. 선이 칸보다 뒤에 있어서 옆 칸 경계로
		// 미끄러지는 동안 칸의 글자를 가리지 않는다 (칸 사이와 줄 위아래로 나온 끝만 보인다)
		const logRow = box(cluster, "kraft-log", 0, y, W, ROW_H);
		for (let k = 0; k < MAX_LOG; k++) {
			box(logRow, "kraft-slot", cellX(k), 0, CELL_W, ROW_H);
		}
		const hw = box(logRow, "kraft-hw", 0, -HW_OVER, HW_W, ROW_H + 2 * HW_OVER);
		const cells = [];
		for (let k = 0; k < MAX_LOG; k++) {
			const rec = SIM.logs[id][k];
			if (!rec) continue;
			const cell = box(logRow, "xk-box kraft-cell", cellX(k), 0, CELL_W, ROW_H);
			const [type, info] = RECORD_TEXT[rec.type](rec);
			node(cell, "div", "kraft-cell-type", type);
			node(cell, "div", "kraft-cell-info", info);
			cells.push({ el: cell, k, at: rec.at, commitAt: commitAt(id, k) });
		}
		nodes[id] = {
			id,
			isBroker,
			kind,
			el,
			note,
			role,
			sep,
			epoch,
			timer,
			logRow,
			cells,
			hw,
		};
	}

	// 범례와 덧붙이는 말
	const foot = box(cluster, "kraft-foot", NODE_X, FOOT_Y, W - NODE_X);
	const legend = node(foot, "div", "kraft-legend");
	for (const [cls, text] of [
		["kraft-key-hw", TEXT.legendHw],
		["kraft-key-commit", TEXT.legendCommit],
		["kraft-key-pending", TEXT.legendPending],
	]) {
		const item = node(legend, "span", "kraft-legend-item");
		node(item, "span", `kraft-key ${cls}`);
		node(item, "span", null, text);
	}
	const footNotes = [0, 1].map(() => node(foot, "div", "kraft-foot-note"));

	// 03: active controller 로 가는 요청의 이름표. 머리 줄 왼쪽(node 줄 밖)에 서 있어 아무것도 가리지 않고,
	// 요청 자체는 bus 를 따라 점으로 간다 (drawFront)
	const chip = box(cluster, "xk-box kraft-chip", NODE_X, 0);
	chip.textContent = TEXT.chip;

	const front = setupCanvas(cluster, {
		width: W,
		height: H,
		className: "kraft-canvas",
	});

	// 06: 정리. 줄 i 가 나타나는 시각과 그 줄의 기호가 반짝이는 시각 (그리기와 효과음 큐가 같이 쓴다)
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = box(main, "kraft-recap", 0, 0, W);
	const recapRows = [];
	for (const group of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "kraft-recap-title", group.title),
		});
		for (const text of group.items) {
			const item = node(recapEl, "div", `kraft-recap-item kraft-${group.tone}`);
			const mark = node(item, "span", "kraft-recap-mark", group.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: group.tone });
		}
	}

	// ───────── DOM: side ─────────

	// 위: 설정 파일(코드 창), 아래: 로그. 로그 목록 높이는 항목 다섯 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
	// side 의 바깥 테두리는 stage.css 에서 투명하게 두고 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가 제 테두리를
	// 그린다. 그래야 로그가 아직 없는 01 에서 side 아래에 빈 테두리 상자가 남지 않는다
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
	const deck = node(frame.side, "div", "kraft-deck");
	const code = createCodePane(deck, {
		filename: "controller · broker 설정 (일부)",
		lang: "text",
		lines: CONFIG,
		maxLines: CONFIG.length,
		fit: { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome },
	});
	const log = createLog(deck, { title: "log" });

	// ───────── 그리기 도우미 ─────────

	function focusAt(t) {
		for (const [a, b, part, id] of FOCUS) {
			if (t >= a && t < b) return { part, id, a };
		}
		return null;
	}

	// high watermark 선의 왼쪽 x 와 마지막으로 움직인 시각. 값이 바뀌면 그 칸 경계로 미끄러진다
	function hwAt(id, t) {
		let x = hwX(0);
		let moved = Number.NaN;
		for (const c of CH[id].hw) {
			if (t < c.t) break;
			x = lerp(hwX(c.from), hwX(c.to), tween(t, c.t, MO.move, ease.inOutCubic));
			moved = c.t;
		}
		return { x, moved };
	}

	// 요청 하나가 지나는 길: 보내는 node 상자 왼쪽 → bus → 받는 node 상자 왼쪽
	function pathOf(m) {
		const y0 = rowCY(m.from);
		const y1 = rowCY(m.to);
		const x = BUS_X + (y1 < y0 ? -BUS_SHIFT : BUS_SHIFT);
		return [
			[NODE_X, y0],
			[x, y0],
			[x, y1],
			[NODE_X, y1],
		];
	}
	const pathLength = (pts) => {
		let len = 0;
		for (let i = 1; i < pts.length; i++) {
			len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
		}
		return len;
	};
	function pointAt(pts, dist) {
		let left = Math.max(0, dist);
		for (let i = 1; i < pts.length; i++) {
			const seg = Math.hypot(
				pts[i][0] - pts[i - 1][0],
				pts[i][1] - pts[i - 1][1],
			);
			if (left <= seg || i === pts.length - 1) {
				const p = seg > 0 ? Math.min(1, left / seg) : 0;
				return [
					lerp(pts[i - 1][0], pts[i][0], p),
					lerp(pts[i - 1][1], pts[i][1], p),
				];
			}
			left -= seg;
		}
		return pts[pts.length - 1];
	}
	const PATHS = SIM.msgs.map((m) => {
		const pts = pathOf(m);
		return { pts, len: pathLength(pts) };
	});
	// CreateTopics 요청이 지나는 길: 이름표 왼쪽 → bus → active controller 상자 왼쪽
	const REQ_PATH = (() => {
		const y0 = HEAD_H / 2;
		const y1 = rowCY(CAST.leader1);
		const x = BUS_X + BUS_SHIFT;
		const pts = [
			[NODE_X, y0],
			[x, y0],
			[x, y1],
			[NODE_X, y1],
		];
		return { pts, len: pathLength(pts) };
	})();
	// 이름표의 불투명도: 03 이 시작하며 나타나고 요청이 닿으면 사라진다
	const chipAlpha = (t) =>
		t >= TL.chipIn && t < REQ_FLY.to + MO.exit
			? tween(t, TL.chipIn, MO.enter) *
				(1 - tween(t, REQ_FLY.to, MO.exit, ease.inCubic))
			: 0;
	// 요청의 색과 크기 (의미색): Vote 는 기다리는 물음 yellow, 표를 준 응답은 green, leader 의 알림은 주황,
	// Fetch 와 record 를 실은 응답은 데이터 흐름 cyan, high watermark 만 새로 알리는 응답은 green.
	// 빈 응답은 회색이라 빛나지 않는다. CreateTopics 요청(blue)은 drawFront 가 따로 그린다
	function dotOf(m) {
		if (m.kind === "vote") return { hue: "yellow", r: 6, k: 1 };
		if (m.kind === "voteReply") {
			return { hue: m.data.granted ? "green" : "red", r: 6, k: 1 };
		}
		if (m.kind === "begin") return { hue: "accent", r: 6, k: 1 };
		if (m.kind === "fetch") return { hue: "cyan", r: 4, k: 0.6 };
		if (m.got?.records)
			return { hue: "cyan", r: 6, k: 1, records: m.got.records };
		// 낮은 epoch 로 온 Fetch 에 지금 leader · epoch 를 알리는 응답. 거절이지만 화면에서 뜻하는 것은
		// BeginQuorumEpoch 와 같은 "leader 의 알림" 이라 주황이다
		if (m.got?.told) return { hue: "accent", r: 5, k: 0.9 };
		if (m.got?.hwUp) return { hue: "green", r: 5, k: 0.9 };
		return { hue: null, r: 4, k: 0 };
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

		drawIntro(t);

		// 클러스터 전체: 02 에서 나타나 06 에서 사라진다
		const fade = 1 - tween(t, S.recap, MO.exit, ease.inCubic);
		const on = t >= S.elect && t < END_MAIN;
		put(cluster, "visibility", on ? "inherit" : "hidden");
		put(cluster, "opacity", num(on ? fade : 0));
		colEls.forEach((el, k) => {
			applyAppear(el, t, TL.clusterIn + 0.2 + k * MO.stagger);
		});
		applyAppear(band, t, TL.clusterIn + 0.45);
		applyAppear(foot, t, TL.clusterIn + 0.7);
		let notes = NOTES[0][1];
		for (const [at, lines] of NOTES) if (t >= at) notes = lines;
		footNotes.forEach((el, i) => {
			put(el, "text", notes[i]);
		});

		const states = {};
		NODE_IDS.forEach((id, i) => {
			states[id] = SIM.stateAt(id, t);
			drawNode(t, id, i, states[id], lgK("box", id));
		});
		drawChip(t);
		drawBack(t, states);
		drawFront(t, states, focus ? lgK(focus.part, focus.id) : 0, focus);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	function drawIntro(t) {
		const end = S.elect + MO.exit;
		const on = t < end;
		put(intro, "visibility", on ? "inherit" : "hidden");
		cards.forEach((card, i) => {
			const at = i === 0 ? TL.cardL : TL.cardR;
			applyAppear(card.el, t, at, end);
			if (card.arrow) applyAppear(card.arrow, t, at, end);
			card.parts.forEach((p, j) => {
				const partAt = at + 0.25 + j * 0.2;
				applyAppear(p.el, t, partAt, end);
				if (!p.key) return;
				// 자막이 말하는 상자 하나만 강조한다 (lg glow 는 화면에 하나). 처음에는 metadata 를 두던 ZooKeeper 이고
				// (저장소라 종류 색 cyan 그대로), KRaft 카드가 나오면 controller quorum 이다 (이 편이 설명할 것이라 주황)
				const isQuorum = p.key === "quorum";
				const from = isQuorum ? TL.cardR : partAt;
				const hot = isQuorum ? t >= TL.cardR : t >= partAt && t < TL.cardR;
				putBox(p.el, p.kind, hot ? 1 : 0, {
					hot: isQuorum ? "accent" : undefined,
					glow: hot ? 0.7 + 0.3 * pulse(t - from) : 0,
					glowSize: "lg",
				});
			});
			applyAppear(card.note, t, at + 1.1, end);
		});
		applyAppear(verLabel, t, TL.versions, end);
		verEls.forEach((v, i) => {
			const at = TL.versions + 0.15 + i * 0.3;
			applyAppear(v.el, t, at, end);
			if (v.arrow) applyAppear(v.arrow, t, at, end);
		});
	}

	function noteOf(n, st, t) {
		if (!st.alive) return ["", null];
		if (n.isBroker) {
			return st.topics.length
				? [`topics: ${st.topics.join(" · ")}`, "green"]
				: ["topics: -", null];
		}
		const votes = `표 ${st.votes.length}/${VOTERS.length}`;
		if (st.role === "candidate") return [votes, "yellow"];
		if (st.role === "leader") {
			return t < activeAt[n.id] ? [votes, "accent"] : ["active", "accent"];
		}
		if (st.role === "follower") return [`leader ${st.leaderId}`, null];
		if (st.votedFor != null && st.votedFor !== n.id) {
			return [`${st.votedFor} 에 투표`, "green"];
		}
		return ["", null];
	}

	function drawNode(t, id, index, st, lg) {
		const n = nodes[id];
		const ch = CH[id];
		applyAppear(n.el, t, TL.clusterIn + 0.1 + index * MO.stagger * 2);

		// 상자: 평소에는 종류 색(controller violet · broker indigo)을 낮춘 테두리만 보인다. 강조색은 역할(candidate ·
		// leader · 죽음)과 초점이 정하고(불리언), pulse · flash 는 glow 와 배경색의 세기에만 쓴다.
		// 뒤로 bus 의 선이 닿으므로 바탕(base)을 깐다
		const hue = ROLE_HUE[st.role] ?? null;
		const roleFlash = flash(t, ch.role);
		const hit = flash(t, arrivals[id]);
		put(n.el, "borderStyle", st.alive ? "solid" : "dashed");
		if (lg > 0) {
			// "지금 봐야 할 것": 강조색 테두리 + 배경색 + lg glow. 역할 색이 없으면(unattached · follower · observer)
			// hot 을 주지 않아 제 종류 색 그대로 강조된다. 그래야 leader 의 주황과 겹치지 않는다
			putBox(n.el, n.kind, 1, {
				hot: hue,
				base: "bg",
				glow: lg,
				glowSize: "lg",
			});
		} else if (hue) {
			// 역할이 이어지는 동안은 강조색 테두리만 남기고, 배경색은 역할이 바뀐 순간에만 깔린다.
			// 죽은 node 만 낮춘 배경색이 남는다
			putBox(n.el, n.kind, 1, {
				hot: hue,
				base: "bg",
				fill: Math.max(roleFlash, st.alive ? 0 : DOWN_FILL),
				glow: 0.35 + roleFlash,
			});
		} else {
			// 역할 색이 없는 node 는 요청이 닿은 순간에만 제 종류 색으로 짧게 강조된다
			putBox(n.el, n.kind, hit, { base: "bg", glow: 0.6 * hit });
		}

		put(n.role, "text", ROLE_TEXT[st.role]);
		put(n.role, "class", `kraft-role is-${st.role}`);
		put(
			n.role,
			"textShadow",
			hue ? glowShadow(hue, "sm", 0.8 + roleFlash) : "",
		);
		put(n.sep, "visibility", st.alive ? "inherit" : "hidden");
		put(n.epoch, "text", st.alive ? `epoch ${st.epoch}` : "");
		// epoch 가 오르는 순간만 강조색으로 물들었다 돌아온다
		const ef = flash(t, ch.epoch);
		put(n.epoch, "color", ef > 0 ? mixColor(C.dim, C.accent, ef) : "");
		put(n.epoch, "textShadow", glowShadow("accent", "sm", ef));

		const [noteText, noteHue] = noteOf(n, st, t);
		put(n.note, "text", noteText);
		put(n.note, "color", noteHue ? C[noteHue] : "");
		put(
			n.note,
			"textShadow",
			noteHue ? glowShadow(noteHue, "sm", 0.7 + flash(t, ch.note)) : "",
		);

		// timeout 막대: 선거 timeout 이나 fetch timeout 이 끝날 때까지 줄어든다. 응답을 기다리는 동안만 yellow 다.
		// 처음의 선거 timeout 은 셋이 함께 줄어든다. 그중 먼저 끝나는 하나만 yellow 로 빛나고(초점의 넓은 빛은
		// drawFront 가 얹는다), 나머지 둘은 yellow 를 낮추고 빛을 꺼서 어느 막대가 먼저 끝나는지 보이게 한다
		const tm = st.alive ? st.timer : null;
		const wait = tm != null && st.waiting;
		const low = wait && tm.kind === "election" && id !== E.cand1.node;
		put(n.timer, "visibility", tm ? "inherit" : "hidden");
		put(n.timer, "width", px(timerW(st, t)));
		put(n.timer, "background", !wait ? C.faint : low ? TIMER_LOW : C.yellow);
		put(
			n.timer,
			"boxShadow",
			glowShadow("yellow", "sm", wait && !low ? 0.9 : 0),
		);

		// log 칸: 받은 순간 나타나고, high watermark 가 넘어가면 commit 된 칸이 된다. 테두리는 늘 상태 색이고
		// (아직 commit 전 yellow 점선 · commit 됨 green 실선), 배경색은 받은 순간 · commit 된 순간에만 깔린다.
		// 바탕(base)은 아래의 빈자리 점선과 뒤를 지나는 high watermark 선을 가린다
		put(n.logRow, "opacity", st.alive ? "1" : "0.45");
		for (const c of n.cells) {
			applyAppear(c.el, t, c.at);
			const commit = st.hw > c.k;
			put(c.el, "class", `xk-box kraft-cell${commit ? " is-commit" : ""}`);
			const kept = commit && st.alive && c.commitAt < TL.keep;
			const f = commit
				? flash(t, c.commitAt) + (kept ? flash(t, TL.keep) : 0)
				: flash(t, c.at);
			putBox(c.el, KIND.record, 1, {
				hot: commit ? "green" : "yellow",
				base: "bg",
				fill: Math.min(1, f),
				glow: commit ? f : 0.35 + f,
			});
		}

		// high watermark 선: 이 node 가 아는 값. 바뀌면 그 칸 경계로 미끄러진다 (칸 뒤로 지나가므로 칸 사이에서만 보인다).
		// 칸이 이 선의 빛도 가리므로, 선이 초점일 때의 넓은 빛은 drawFront 가 칸 위에 얹는다
		const first = n.cells[0];
		const shown = first && t >= first.at;
		const { x, moved } = hwAt(id, t);
		put(n.hw, "visibility", shown ? "inherit" : "hidden");
		put(n.hw, "opacity", num(shown ? tween(t, first.at, MO.enter) : 0));
		put(n.hw, "transform", `translateX(${px(x)})`);
		put(
			n.hw,
			"boxShadow",
			glowShadow("green", "md", st.alive ? 0.6 + flash(t, moved) : 0),
		);
	}

	// timeout 막대의 지금 길이
	function timerW(st, t) {
		const tm = st.alive ? st.timer : null;
		return tm ? TIMER_W * (1 - progress(t, tm.from, tm.to)) : 0;
	}

	// 얇은 선이 초점일 때의 빛 (lg). 선 자체는 DOM 이 그리고, 여기서는 맨 위 canvas 에 빛만 얹는다
	function drawThinFocus(ctx, t, states, k, focus) {
		if (k <= 0) return;
		if (focus.part === "timer") {
			const w = timerW(states[focus.id], t);
			if (w <= 0) return;
			const x = NODE_X + INSET;
			const y = ROW_Y[focus.id] + ROW_H - TIMER_UP - TIMER_H / 2;
			drawHalo(
				ctx,
				"yellow",
				"lg",
				k,
				{
					type: "line",
					points: [
						[x, y],
						[x + w, y],
					],
					width: TIMER_H,
				},
				{ layers: 2, grow: THIN_GROW },
			);
		} else if (focus.part === "hw") {
			// 선이 미끄러지는 동안에는 빛을 끄고, 제자리에 거의 닿았을 때(이동의 80%, 남은 거리 3%)부터 켠다.
			// 빛이 칸의 글자 위를 지나가지 않는다
			const { x: left, moved } = hwAt(focus.id, t);
			const arrive = Number.isFinite(moved)
				? tween(t, moved + MO.move * 0.8, MO.move * 0.4)
				: 1;
			const x = left + HW_W / 2;
			const y = ROW_Y[focus.id];
			drawHalo(
				ctx,
				"green",
				"lg",
				k * arrive,
				{
					type: "line",
					points: [
						[x, y - HW_OVER],
						[x, y + ROW_H + HW_OVER],
					],
					width: HW_W,
				},
				{ layers: 2, grow: THIN_GROW },
			);
		}
	}

	function drawChip(t) {
		const a = chipAlpha(t);
		put(chip, "visibility", a > 0 ? "inherit" : "hidden");
		put(chip, "opacity", num(a));
		// 밖에서 들어오는 요청(입력)이라 blue. 요청이 떠나는 순간 한 번 더 빛난다
		putBox(chip, KIND.input, a > 0 ? 1 : 0, {
			base: "bg",
			glow: a > 0 ? 0.6 + flash(t, REQ_FLY.from) : 0,
		});
	}

	// bus: 모든 node 가 요청을 주고받는 길
	function drawBack(t, states) {
		back.clear();
		if (t < S.elect || t >= END_MAIN) return;
		const ctx = back.ctx;
		const a = tween(t, TL.clusterIn + 0.3, MO.enter);
		ctx.globalAlpha = a;
		ctx.lineWidth = 1.5;
		ctx.lineCap = "butt";
		ctx.strokeStyle = C.lineStrong;
		ctx.beginPath();
		ctx.moveTo(BUS_X, rowCY(NODE_IDS[0]));
		ctx.lineTo(BUS_X, rowCY(NODE_IDS[NODE_IDS.length - 1]));
		ctx.stroke();
		for (const id of NODE_IDS) {
			const dead = !states[id].alive;
			ctx.setLineDash(dead ? [4, 6] : []);
			ctx.strokeStyle = dead ? C.faint : C.lineStrong;
			ctx.beginPath();
			ctx.moveTo(BUS_X, rowCY(id));
			ctx.lineTo(NODE_X, rowCY(id));
			ctx.stroke();
		}
		ctx.setLineDash([]);
		// 요청 이름표에서 bus 로 이어지는 선. 이름표가 보이는 동안만 있다
		const ca = chipAlpha(t);
		if (ca > 0) {
			ctx.globalAlpha = a * ca;
			ctx.strokeStyle = C.lineStrong;
			ctx.beginPath();
			ctx.moveTo(NODE_X, HEAD_H / 2);
			ctx.lineTo(BUS_X, HEAD_H / 2);
			ctx.lineTo(BUS_X, rowCY(NODE_IDS[0]));
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
	}

	// 움직이는 점: Vote · BeginQuorumEpoch · Fetch 와 그 응답
	function drawFront(t, states, lgThin, focus) {
		front.clear();
		if (t < S.elect || t >= END_MAIN) return;
		const ctx = front.ctx;
		drawThinFocus(ctx, t, states, lgThin, focus);
		SIM.msgs.forEach((m, i) => {
			if (t < m.sendAt) return;
			const { pts, len } = PATHS[i];
			if (t >= m.arriveAt) {
				// 응답 없는 요청: 죽은 node 앞에서 red 고리로 흩어진다
				if (!m.lost || t >= m.arriveAt + LOST_FADE) return;
				const p = progress(t, m.arriveAt, m.arriveAt + LOST_FADE);
				const [x, y] = pts[pts.length - 1];
				ctx.globalAlpha = 1 - p;
				ctx.strokeStyle = C.red;
				ctx.lineWidth = 2;
				drawHalo(ctx, "red", "md", 1 - p, {
					type: "circle",
					cx: x - 8,
					cy: y,
					r: 5 + 9 * p,
				});
				ctx.beginPath();
				ctx.arc(x - 8, y, 5 + 9 * p, 0, Math.PI * 2);
				ctx.stroke();
				ctx.globalAlpha = 1;
				return;
			}
			const p = ease.inOutCubic(progress(t, m.sendAt, m.arriveAt));
			const d = dotOf(m);
			const [x, y] = pointAt(pts, p * len);
			// 죽은 node 로 가는 요청은 끝에 가까워질수록 흐려진다
			ctx.globalAlpha = m.lost ? 1 - 0.6 * progress(p, 0.6, 1) : 1;
			if (d.hue) {
				drawHalo(
					ctx,
					d.hue,
					"md",
					d.k,
					{ type: "circle", cx: x, cy: y, r: d.r },
					{ layers: 1, grow: 3 },
				);
			}
			ctx.fillStyle = d.hue ? C[d.hue] : C.dim;
			ctx.beginPath();
			ctx.arc(x, y, d.r, 0, Math.PI * 2);
			ctx.fill();
			// record 를 실은 응답은 record 수만큼 작은 칸이 뒤따른다
			for (let k = 1; k <= (d.records ?? 0); k++) {
				const [rx, ry] = pointAt(pts, p * len - k * 15);
				ctx.fillRect(rx - 4, ry - 4, 8, 8);
			}
			ctx.globalAlpha = 1;
		});
		// CreateTopics 요청: 이름표에서 나와 bus 를 따라 active controller 로 간다. 밖에서 들어오는 입력이라 blue 다
		if (t >= REQ_FLY.from && t < REQ_FLY.to) {
			const p = ease.inOutCubic(progress(t, REQ_FLY.from, REQ_FLY.to));
			const [x, y] = pointAt(REQ_PATH.pts, p * REQ_PATH.len);
			drawHalo(
				ctx,
				"blue",
				"md",
				1,
				{ type: "circle", cx: x, cy: y, r: 6 },
				{ layers: 1, grow: 3 },
			);
			ctx.fillStyle = C.blue;
			ctx.beginPath();
			ctx.arc(x, y, 6, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		recapRows.forEach((row, i) => {
			const at = recapAt(i);
			applyAppear(row.el, t, at);
			if (!row.mark) return;
			// 다른 점(info)은 사실 설명이라 회색 기호로 두고 빛나지 않는다
			const hue = { good: "green", bad: "red" }[row.tone];
			put(
				row.mark,
				"textShadow",
				hue
					? glowShadow(hue, "sm", t >= at ? 0.5 + flash(t, recapMarkAt(i)) : 0)
					: "",
			);
		});
	}

	function drawSide(t) {
		code.update({
			reveal: revealAt(t),
			highlight: markAt(t),
			t,
			highlightAt: MARK_TIMES,
		});
		// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
		const r = px(theme.radius);
		put(code.el, "borderRadius", t >= LOG_ENTRIES[0].t ? `${r} ${r} 0 0` : r);
		log.update(t, LOG_ENTRIES);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(E · TL · SCRIPT)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 Fetch 는 단계마다 대표 한 번만 달고, 타이핑 · 로그 줄 · 자막 · timeout 막대에는 달지 않는다
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const firstLost = E.lost.find((l) => l.kind === "fetch");
	const brokerFetch = SIM.msgs.find(
		(m) =>
			m.kind === "fetch" && OBSERVERS.includes(m.from) && m.sendAt > S.broker,
	);
	const pullFetch = SIM.msgs.find(
		(m) => m.kind === "fetch" && m.sendAt > S.replicate,
	);
	const CUES = [
		// 01: KRaft 카드의 controller quorum 상자가 "지금 봐야 할 것" 으로 나타난다
		{ t: TL.cardR, id: "pop" },
		// 02: controller 가 candidate 가 되어 epoch 가 오르고(yellow), Vote 가 날아가고, 과반을 얻어 leader 가 되고(주황),
		// LeaderChange 칸이 생기고, BeginQuorumEpoch 가 날아가고, high watermark 선이 처음 움직인다
		{ t: E.cand1.t, id: "tick" },
		{ t: E.vote1.t, id: "move" },
		{ t: E.leader1.t, id: "ok" },
		{ t: E.lc1.t, id: "pop", gain: 0.7 },
		{ t: E.begin1.t, id: "move", gain: 0.7 },
		{ t: E.hwLc1.t, id: "tick", gain: 0.6 },
		// 03: 요청(blue 점)이 날아가 record 칸 둘이 생기고(yellow), follower 의 Fetch 가 날아가고, high watermark 선이 3 으로 간다(green)
		{ t: REQ_FLY.from, id: "move" },
		{ t: E.create.t, id: "pop" },
		{ t: pullFetch.sendAt, id: "move", gain: 0.7 },
		{ t: E.hwCreate.t, id: "ok" },
		// 04: broker 의 Fetch 가 날아가고, topics: orders 가 green 으로 바뀐다
		{ t: brokerFetch.sendAt, id: "move", gain: 0.7 },
		{ t: E.applies[0].t, id: "ok" },
		// 05: leader 상자가 red 점선이 되고, 응답 없는 Fetch 가 red 고리로 흩어지고, 새 candidate 의 epoch 가 오르고,
		// Vote 가 날아가고, 새 leader 가 나오고, 새 LeaderChange 칸이 생기고, high watermark 선이 4 로 가고,
		// 옛 leader 가 돌아와 follower 가 된다
		{ t: E.crash.t, id: "err" },
		{ t: firstLost.t, id: "err", gain: 0.6 },
		{ t: E.cand2.t, id: "tick" },
		{ t: E.vote2.t, id: "move", gain: 0.7 },
		{ t: E.leader2.t, id: "ok" },
		{ t: E.lc2.t, id: "pop", gain: 0.7 },
		{ t: E.hwLc2.t, id: "tick", gain: 0.6 },
		{ t: E.restart.t, id: "pop", gain: 0.7 },
		{ t: E.rejoin.t, id: "ok", gain: 0.7 },
		// 06: 얻는 것(+)과 주의할 점(−)의 첫 기호가 반짝인다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		CONFIG,
		LOG_ENTRIES,
		INTRO,
		VERSIONS,
		TEXT,
		ROLE_TEXT,
		mountEl.textContent,
		"표 0123456789/ 에 투표 active leader topics: - epoch offset controller · broker 설정 (일부)",
		"LeaderChange Topic Partition",
		"leader epoch log end offset high watermark voter 응답 없음 대 -",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
