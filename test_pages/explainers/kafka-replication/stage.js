/*
 * Kafka partition 복제 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 누가 언제 쓰고 당겨 가는지, log · log end offset · high watermark · ISR · leader epoch 가 어떻게
 * 변하는지는 model.js 가 createStage 전에 끝까지 계산해 둔다 (data.js 의 SIM). seek(t) 는 그 기록을 조회해
 * 그리기만 한다. broker 상자 · log 칸 · high watermark 선 · controller 의 기록 · 상태 줄 · 로그 · 자막의 숫자는
 * 모두 같은 SIM 에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 */
import {
	appear,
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
	ACKS,
	CAPTIONS,
	CAST,
	CONFIG,
	CONFIG_LINE,
	CUT,
	consumerAt,
	DURATION,
	E,
	LOG_ENTRIES,
	LOST_AT,
	LOST_SHOWN,
	MAX_LOG,
	NOTES,
	producerStateAt,
	RECAP,
	S,
	SIM,
	STEPS,
	statusAt,
} from "./data.js";
import { CTRL, PROD, REPLICAS } from "./model.js";

// 연출 시각표 (초). 시뮬레이션에 없는, 화면에만 있는 시각이다
const TL = {
	// side 는 설정 첫 줄이 쳐지기 시작할 때 함께 나타난다
	config: 0.4,
	clusterIn: 0.6,
	// 01: 역할(leader · follower)이 드러나고, 이어서 controller 와 ISR 이 나타난다
	roles: CUT.leader,
	isrIn: CUT.leader + 2.7,
	// 02: producer · consumer · 범례가 나타난다
	castIn: S.write + 0.15,
	// 04: 덧붙이는 말 자리에 acks 표가 온다. 06 에서 다시 덧붙이는 말로 바뀐다
	acksIn: S.acks + 0.3,
	acksOut: S.back + 0.3,
	recapIn: S.recap + 0.3,
};
// 응답 없는 요청이 죽은 broker 앞에서 사라지는 시간
const LOST_FADE = 0.45;
// 잘려 나간 칸이 red 로 반짝인 뒤 사라지기까지
const CUT_FADE = 0.6;

// 코드 창 강조 줄 [시각, 줄 목록]. null 은 강조 없음
const MARKS = [
	[CUT.leader, [CONFIG_LINE.replicas]],
	[TL.isrIn, [CONFIG_LINE.minIsr]],
	[S.write, null],
	[CUT.lag, [CONFIG_LINE.lagTime]],
	[E.shrink.t, [CONFIG_LINE.minIsr]],
	[CUT.rejoin, null],
	[TL.acksIn, [CONFIG_LINE.acksAll]],
	[CUT.acks1, [CONFIG_LINE.acks1]],
	[CUT.elect, [CONFIG_LINE.unclean]],
	[CUT.lost, [CONFIG_LINE.acks1]],
	[S.back, null],
];
const markAt = (t) => {
	let lines = null;
	for (const [at, l] of MARKS) if (t >= at) lines = l;
	return lines;
};
const MARK_TIMES = MARKS.filter(([, l]) => l != null).map(([a]) => a);

const L1 = CAST.leader1;
const L2 = CAST.leader2;
const SLOW = CAST.slow;
const LOST_K = E.lost.offset;

// "지금 봐야 할 것" (lg glow 하나). [시작, 끝, 부분, 대상, 칸 번호].
// 부분은 상자(box: broker · controller · producer · consumer), broker 의 lag 막대(timer), broker 의 high watermark
// 선(hw), broker 의 log 칸(cell), controller 가 기록한 ISR 칸(meta) 가운데 하나다
const FOCUS = [
	// 01: leader, 이어서 ISR
	[CUT.leader, TL.isrIn, "box", L1],
	[TL.isrIn, S.write, "meta", "isr"],
	// 02: producer 가 보내고, leader 가 붙이고, follower 가 당겨 가고, high watermark 가 가고, consumer 가 읽는다
	[S.write + 0.2, E.append[CAST.first].t, "box", PROD],
	[E.append[CAST.first].t, CUT.pull, "box", L1],
	[CUT.pull, E.hwFirst.t, "box", E.pull.node],
	[E.hwFirst.t, CUT.commit, "hw", L1],
	[CUT.commit, S.isr, "box", "consumer"],
	// 03: 멈춘 follower, 그 lag 막대, 줄어든 ISR, high watermark, 돌아온 follower, 다시 늘어난 ISR
	[E.stall.t, CUT.lag, "box", SLOW],
	[CUT.lag, E.shrink.t, "timer", SLOW],
	[E.shrink.t, E.hwShrink.t, "meta", "isr"],
	[E.hwShrink.t, CUT.rejoin, "hw", L1],
	[E.resume.t, E.expandSlow.t, "box", SLOW],
	[E.expandSlow.t, S.acks, "meta", "isr"],
	// 04: producer 의 설정, 이어서 leader 에만 있는 칸
	[S.acks + 0.2, E.append[CAST.lost].t, "box", PROD],
	[E.append[CAST.lost].t, E.crash.t, "cell", L1, LOST_K],
	// 05: 죽은 leader, controller, 새 leader, 잃은 칸
	[E.crash.t, CUT.elect, "box", L1],
	[CUT.elect, E.leader2.t, "box", CTRL],
	[E.leader2.t, CUT.lost, "box", L2],
	[CUT.lost, S.back, "cell", L1, LOST_K],
	// 06: 새 leader, 돌아온 옛 leader, 잘려 나가는 칸(잘라 낼 곳을 들은 때부터 칸이 사라질 때까지), 다시 옛 leader,
	// 다시 늘어난 ISR
	[S.back + 0.2, E.restart.t, "box", L2],
	[E.restart.t, E.diverge.t, "box", L1],
	[E.diverge.t, E.truncate.t + CUT_FADE, "cell", L1, LOST_K],
	[E.truncate.t + CUT_FADE, E.expandOld.t, "box", L1],
	[E.expandOld.t, S.recap, "meta", "isr"],
];

// 역할 글자. 돌아온 broker 는 metadata 를 받기 전까지 역할이 없어 "재시작" 이라 적는다
const ROLE_TEXT = {
	leader: "leader",
	follower: "follower",
	restarted: "재시작",
	down: "응답 없음",
};

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// controller · broker 는 KRaft 편과 같은 색이다. 상태(leader 주황 · 멈춤 yellow · 죽음 red)와 commit(green)은
// 종류 색이 아니라 강조색(hot)으로만 쓴다.
// log 칸 · controller 의 기록 칸 · consumer 는 상태 색이 주인공이라 회색이다.
// blue(producer)는 indigo(broker)와 이웃하지 않게 controller 줄 위에 둔다
const KIND = {
	controller: "violet",
	broker: "indigo",
	input: "blue", // 밖에서 들어오는 쓰기 (의미색 blue): producer 이름표
	record: "dim", // log 의 칸, consumer 가 읽은 칸
	meta: "dim", // controller 가 기록한 leader · leader epoch · replicas · ISR
	reader: "dim", // consumer
};
// 죽은 broker 가 초점에서 벗어난 뒤에도 남는 배경색의 세기 (0..1). 상태는 그대로지만 "지금 봐야 할 것" 은 아니다
const DOWN_FILL = 0.5;
// 죽은 broker 의 log 에서 다른 replica 에도 있는(commit 된) 칸은 흐리게 둔다. 그 broker 에만 있는 칸은 그대로 둔다
const DOWN_DIM = 0.45;

const TEXT = {
	band: `topic ${CAST.topic} · partition ${CAST.partition}`,
	controller: "controller",
	controllerJob: "leader · ISR 을 기록한다",
	// broker 는 controller 에 주기적으로 heartbeat 를 보낸다 (broker.heartbeat.interval.ms 기본 2000,
	// broker.session.timeout.ms 기본 9000: raft/.../KRaftConfigs.java)
	heartbeatOk: "heartbeat ✓",
	heartbeat: "heartbeat 대기",
	metaLeader: "leader",
	metaEpoch: "leader epoch",
	// replica 목록. kafka-topics.sh --describe 가 찍는 "Replicas:" · "Isr:" 와 같은 이름이다 (tools/.../TopicCommand.java)
	metaReplicas: "replicas",
	metaIsr: "ISR",
	inIsr: "ISR ✓",
	outIsr: "ISR 밖",
	stalled: "Fetch 멈춤",
	consumer: "consumer",
	waiting: "응답 대기",
	legendHw: "high watermark",
	legendCommit: "commit 됨",
	legendPending: "commit 전",
	activeMark: "❯",
};

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;
const list = (ids) => ids.join(" · ");

export function createStage(mountEl) {
	mountEl.classList.add("krep");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;

	const frame = createFrame(mountEl, {
		command: "explain kafka-replication",
		title: "Kafka 복제",
		side: true,
		// 코드 창에서 가장 긴 줄(설정 첫 줄, 558.8px)의 오른쪽 띠가 26px 로 32px 안이다. 더 좁히면(633 아래)
		// 로그에서 가장 긴 줄("leader 2 · leader epoch 1 · 잃은 메시지 1개")이 두 줄로 꺾인다
		sideWidth: 640,
		sideAt: TL.config,
	});
	const LM = frame.layout.main;
	const W = LM.w;
	const H = LM.h;
	const END_MAIN = S.recap + MO.exit;

	// ───────── 배치 (main 안 px) ─────────
	// 위에서부터 producer 이름표와 범례, controller 줄, topic 띠, broker 줄 셋, consumer 줄, 덧붙이는 말(또는 acks 표)이다.
	// 줄마다 왼쪽부터 통신 길(bus), 상자, 그 상자의 칸들이다.
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)는
	// 얇은 테두리 때와 같다 (kit/README.md "박스")
	const BOX = theme.box;
	const PAD_X = SP.boxPadX - BOX.grow; // --xk-box-pad-thick-x
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const INSET = BOX.border + PAD_X;
	const INSET_Y = BOX.border + PAD_Y;
	const LINE1 = 34; // 28px(body) 글자 한 줄
	const LINE2 = 30; // 22px(small) 글자 한 줄
	const ROW_H = LINE1 + LINE2 + 2 * INSET_Y;
	const CELL_LINE = (ROW_H - 2 * INSET_Y) / 2;
	const HEAD_H = 34;
	const ROW_GAP = 14;
	const BAND_H = 36;
	const LANE_W = 46;
	const BUS_X = LANE_W / 2;
	const BUS_SHIFT = 6; // 올라가는 요청과 내려가는 요청이 겹치지 않게 길을 둘로 나눈다
	const NODE_X = LANE_W;
	// 상자 폭: 가장 긴 줄(producer 이름표의 "producer A · acks=all" + "m0 응답 ✓")이 들어가는 폭이다
	const NODE_W = 432;
	// 칸 사이 간격. high watermark 선이 이 사이에 서므로 양옆 칸의 굵은 테두리와 붙어 보이지 않을 만큼 띄운다
	const CELL_GAP = 8;
	const LOG_X = NODE_X + NODE_W + CELL_GAP;
	const HW_W = 3;
	// high watermark 선이 줄 위아래로 나오는 길이. 줄 사이(ROW_GAP)에서 위아래 줄의 선 끝이 이어져 보이지 않을 만큼만 낸다
	const HW_OVER = 5;
	// 얇은 선(lag 막대 · high watermark 선)이 초점일 때 빛 원천을 사방으로 넓히는 크기 (drawHalo 의 grow)
	const THIN_GROW = 3;
	// 마지막 칸 뒤에 서는 high watermark 선까지 main 폭 안에 들어가게 칸 폭을 잡는다
	const CELL_W = Math.floor(
		(W - LOG_X - MAX_LOG * CELL_GAP + (CELL_GAP - HW_W) / 2) / MAX_LOG,
	);
	const LOG_END = LOG_X + MAX_LOG * CELL_W + (MAX_LOG - 1) * CELL_GAP;
	const TIMER_W = NODE_W - 2 * INSET;
	// 막대의 높이와, 상자 바깥 아래 선에서 막대 아래까지의 거리 (stage.css 의 .krep-timer 와 같은 값)
	const TIMER_H = 3;
	const TIMER_UP = BOX.border + 2 - BOX.grow;
	const CTRL_Y = HEAD_H + 2;
	const BAND_Y = CTRL_Y + ROW_H;
	const ROW_Y = {};
	REPLICAS.forEach((id, i) => {
		ROW_Y[id] = BAND_Y + BAND_H + i * (ROW_H + ROW_GAP);
	});
	const ROWS_END = ROW_Y[REPLICAS[REPLICAS.length - 1]] + ROW_H;
	// consumer 줄은 한 줄짜리 상자다
	const CONS_Y = ROWS_END + ROW_GAP;
	const CONS_H = LINE1 + 2 * INSET_Y;
	// 덧붙이는 말 두세 줄 또는 acks 표 세 줄. 세 줄 높이를 잡아 남는 높이의 가운데에 둔다
	const FOOT_LINE = 30;
	const FOOT_LINES = 3;
	const FOOT_Y = Math.round(
		CONS_Y + CONS_H + (H - CONS_Y - CONS_H - FOOT_LINES * FOOT_LINE) / 2,
	);
	// controller 가 기록한 값 네 칸: leader · leader epoch · replicas · ISR. log 칸들과 같은 폭을 나눠 쓴다.
	// 칸마다 가장 긴 글자(이름 또는 값)에 맞춘 폭이라 오른쪽에 빈 띠가 남지 않는다
	const META_W = [138, 190, 150];
	META_W.push(
		LOG_END - LOG_X - META_W.reduce((a, b) => a + b, 0) - 3 * CELL_GAP,
	);
	const rowCY = (id) => ROW_Y[id] + ROW_H / 2;
	const cellX = (k) => LOG_X + k * (CELL_W + CELL_GAP);
	// consumer 가 읽은 칸은 메시지 이름 한 줄("m0")뿐이다. log 칸 폭을 그대로 쓰면 오른쪽에 빈 띠가 남으므로
	// 폭을 글자에 맞추고 같은 offset 열의 가운데에 둔다. 글자 폭은 kit 처럼 좁은 글자 하나를 0.6em 으로 센다.
	// 가운데에 두었을 때 왼쪽 x 가 정수가 되도록(테두리가 흐려지지 않게) log 칸 폭과 홀짝을 맞춘다
	const READ_NEED = Math.ceil(
		Math.max(...SIM.readable.map((r) => r.msg.length)) *
			theme.size.small *
			0.6 +
			2 * INSET,
	);
	const READ_W = READ_NEED + ((CELL_W - READ_NEED) % 2);
	const readX = (k) => cellX(k) + (CELL_W - READ_W) / 2;
	const hwX = (hw) => cellX(hw) - CELL_GAP / 2 - HW_W / 2;
	// bus 에서 그 참여자의 줄 높이
	const busY = (who) =>
		who === PROD ? HEAD_H / 2 : who === CTRL ? CTRL_Y + ROW_H / 2 : rowCY(who);
	mountEl.style.setProperty("--krep-l1", px(LINE1));
	mountEl.style.setProperty("--krep-l2", px(LINE2));
	mountEl.style.setProperty("--krep-cell-line", px(CELL_LINE));
	mountEl.style.setProperty("--krep-head-h", px(HEAD_H));
	mountEl.style.setProperty("--krep-band-h", px(BAND_H));
	mountEl.style.setProperty("--krep-foot-line", px(FOOT_LINE));

	// ───────── 미리 계산: SIM 에서 뽑는 값 ─────────

	// 상태의 한 항목이 바뀐 시각들 (값 반짝임용)
	const changesOf = (hist, pick) => {
		const out = [];
		for (let i = 1; i < hist.length; i++) {
			const a = pick(hist[i - 1]);
			const b = pick(hist[i]);
			if (a !== b) out.push({ t: hist[i].t, from: a, to: b });
		}
		return out;
	};
	const CH = {};
	for (const id of REPLICAS) {
		const h = SIM.hist[id];
		CH[id] = {
			role: [
				...changesOf(h, (s) => s.role),
				...changesOf(h, (s) => s.stalled),
			].map((c) => c.t),
			epoch: changesOf(h, (s) => s.epoch).map((c) => c.t),
			isr: changesOf(h, (s) => s.inIsr).map((c) => c.t),
			hw: changesOf(h, (s) => s.hw),
		};
	}
	const CTRL_CH = {
		leader: changesOf(SIM.ctrlHist, (s) => s.leader).map((c) => c.t),
		epoch: changesOf(SIM.ctrlHist, (s) => s.leaderEpoch).map((c) => c.t),
		// heartbeat 가 끊긴 broker 를 뺀 때와 다시 넣은 때
		fenced: changesOf(SIM.ctrlHist, (s) => s.fenced.join(",")).map((c) => c.t),
		// ISR 이 바뀐 순간과 그 방향 (줄면 red, 늘면 green)
		isr: changesOf(SIM.ctrlHist, (s) => s.isr.join(",")).map((c) => ({
			t: c.t,
			shrink: c.to.split(",").length < c.from.split(",").length,
		})),
	};
	const ISR_TIMES = CTRL_CH.isr.map((c) => c.t);
	// 칸 k 가 broker 에서 commit 된 시각 (그 broker 가 아는 high watermark 가 k 를 넘은 때)
	const commitAt = (id, k) => {
		const c = CH[id].hw.find((x) => x.to > k);
		return c ? c.t : Number.POSITIVE_INFINITY;
	};
	// 요청이 닿아 받는 쪽 상자가 반짝이는 시각
	const arrivals = { [PROD]: [], [CTRL]: [] };
	for (const id of REPLICAS) arrivals[id] = [];
	for (const m of SIM.msgs) if (!m.lost) arrivals[m.to].push(m.arriveAt);
	// producer 가 보낸 시각, 응답을 받은 시각, consumer 가 읽을 수 있게 된 시각
	const SEND_TIMES = SIM.sends.map((s) => s.sentAt);
	const ACK_TIMES = SIM.sends
		.filter((s) => s.ackAt != null)
		.map((s) => s.ackAt);
	const READ_TIMES = [...new Set(SIM.readable.map((r) => r.t))];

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

	// 01~06: 클러스터. 07 에서 통째로 사라진다
	const cluster = node(main, "div", "krep-cluster");
	const back = setupCanvas(cluster, {
		width: W,
		height: H,
		className: "krep-canvas",
	});

	// producer 이름표. 밖에서 들어오는 쓰기라 blue 다. 쓰기 자체는 bus 를 따라 점으로 간다 (drawFront)
	const chip = box(
		cluster,
		`xk-box xk-box-${KIND.input} krep-chip`,
		NODE_X,
		0,
		NODE_W,
		HEAD_H,
	);
	const chipName = node(chip, "span", "krep-chip-name");
	const chipNote = node(chip, "span", "krep-chip-note");

	// 범례: high watermark 선과 칸의 두 상태
	const legend = box(cluster, "krep-legend", LOG_X, 0, null, HEAD_H);
	for (const [cls, text] of [
		["krep-key-hw", TEXT.legendHw],
		["krep-key-commit", TEXT.legendCommit],
		["krep-key-pending", TEXT.legendPending],
	]) {
		const item = node(legend, "span", "krep-legend-item");
		node(item, "span", `krep-key ${cls}`);
		node(item, "span", null, text);
	}

	// controller 와, controller 가 metadata 에 기록한 이 partition 의 leader · leader epoch · replicas · ISR
	const ctrlEl = box(
		cluster,
		`xk-box xk-box-${KIND.controller} krep-node`,
		NODE_X,
		CTRL_Y,
		NODE_W,
		ROW_H,
	);
	const ctrlL1 = node(ctrlEl, "div", "krep-node-l1");
	node(ctrlL1, "span", "krep-node-name", TEXT.controller);
	const ctrlNote = node(ctrlL1, "span", "krep-node-note");
	node(ctrlEl, "div", "krep-node-l2", TEXT.controllerJob);
	const ctrlTimer = node(ctrlEl, "div", "krep-timer");
	ctrlTimer.style.left = px(PAD_X);
	const meta = {};
	{
		let x = LOG_X;
		[
			["leader", TEXT.metaLeader],
			["epoch", TEXT.metaEpoch],
			["replicas", TEXT.metaReplicas],
			["isr", TEXT.metaIsr],
		].forEach(([key, label], i) => {
			const el = box(cluster, "xk-box krep-meta", x, CTRL_Y, META_W[i], ROW_H);
			node(el, "div", "krep-meta-label", label);
			const value = node(el, "div", "krep-meta-value");
			meta[key] = { el, value, index: i };
			x += META_W[i] + CELL_GAP;
		});
	}

	// topic 띠: 아래 세 줄이 이 partition 의 replica 다. 오른쪽은 log 칸의 offset 표시다
	const band = box(cluster, "krep-band", NODE_X, BAND_Y, NODE_W, BAND_H);
	band.textContent = TEXT.band;
	const colEls = [];
	for (let k = 0; k < MAX_LOG; k++) {
		const el = box(cluster, "krep-col", cellX(k), BAND_Y, CELL_W, BAND_H);
		el.textContent = `offset ${k}`;
		colEls.push(el);
	}

	const nodes = {};
	for (const id of REPLICAS) {
		const y = ROW_Y[id];
		const el = box(
			cluster,
			`xk-box xk-box-${KIND.broker} krep-node`,
			NODE_X,
			y,
			NODE_W,
			ROW_H,
		);
		const l1 = node(el, "div", "krep-node-l1");
		node(l1, "span", "krep-node-name", `broker ${id}`);
		const note = node(l1, "span", "krep-node-note");
		const l2 = node(el, "div", "krep-node-l2");
		const l2Left = node(l2, "span");
		const role = node(l2Left, "span", "krep-role");
		const sep = node(l2Left, "span", "krep-faint", " · ");
		const epoch = node(l2Left, "span", "krep-epoch");
		const state = node(l2, "span", "krep-state");
		const timer = node(el, "div", "krep-timer");
		timer.style.left = px(PAD_X);
		// log: 빈자리(장식) 위에 high watermark 선, 그 위에 칸이 놓인다. 선이 칸보다 뒤에 있어서 옆 칸 경계로
		// 미끄러지는 동안 칸의 글자를 가리지 않는다 (칸 사이와 줄 위아래로 나온 끝만 보인다)
		const logRow = box(cluster, "krep-log", 0, y, W, ROW_H);
		for (let k = 0; k < MAX_LOG; k++) {
			box(logRow, "krep-slot", cellX(k), 0, CELL_W, ROW_H);
		}
		const hw = box(logRow, "krep-hw", 0, -HW_OVER, HW_W, ROW_H + 2 * HW_OVER);
		// 칸은 이 broker 의 log 에 놓였던 record 마다 하나다. 잘려 나간 record 와 그 자리에 다시 받은 record 는 다른 칸이다
		const cells = SIM.cells[id].map((rec) => {
			const cell = box(
				logRow,
				"xk-box krep-cell",
				cellX(rec.k),
				0,
				CELL_W,
				ROW_H,
			);
			node(cell, "div", "krep-cell-msg", rec.msg);
			node(cell, "div", "krep-cell-info", `epoch ${rec.epoch}`);
			return {
				el: cell,
				k: rec.k,
				msg: rec.msg,
				at: rec.at,
				removedAt: rec.removedAt,
				commitAt: rec.removedAt == null ? commitAt(id, rec.k) : null,
			};
		});
		nodes[id] = {
			id,
			el,
			note,
			l2,
			role,
			sep,
			epoch,
			state,
			timer,
			logRow,
			cells,
			hw,
		};
	}

	// consumer: leader 의 high watermark 앞에 있는 메시지만 읽는다. 칸은 log 칸과 같은 열의 가운데에 놓는다
	const consEl = box(
		cluster,
		"xk-box krep-node krep-reader",
		NODE_X,
		CONS_Y,
		NODE_W,
		CONS_H,
	);
	const consL1 = node(consEl, "div", "krep-node-l1");
	node(consL1, "span", "krep-node-name", TEXT.consumer);
	const consNote = node(consL1, "span", "krep-node-note");
	const consRow = box(cluster, "krep-log", 0, CONS_Y, W, CONS_H);
	for (let k = 0; k < MAX_LOG; k++) {
		box(consRow, "krep-slot", readX(k), 0, READ_W, CONS_H);
	}
	const consCells = SIM.readable.map((r) => {
		const el = box(
			consRow,
			"xk-box krep-cell krep-read is-commit",
			readX(r.offset),
			0,
			READ_W,
			CONS_H,
		);
		node(el, "div", "krep-cell-msg", r.msg);
		return { el, at: r.t };
	});

	// 덧붙이는 말 두세 줄, 그리고 04 · 05 에 그 자리에 오는 acks 표
	const foot = box(cluster, "krep-foot", NODE_X, FOOT_Y, W - NODE_X);
	const footNotes = Array.from({ length: FOOT_LINES }, () =>
		node(foot, "div", "krep-foot-note"),
	);
	const acksEl = box(cluster, "krep-acks", NODE_X, FOOT_Y, W - NODE_X);
	const acksRows = ACKS.map((a) => {
		const row = node(acksEl, "div", "krep-acks-row");
		const mark = node(row, "span", "krep-acks-mark");
		const name = node(row, "span", "krep-acks-name", a.name);
		node(row, "span", "krep-acks-when", a.when);
		const risk = node(row, "span", "krep-acks-risk", a.risk);
		return { key: a.key, row, mark, name, risk };
	});

	const front = setupCanvas(cluster, {
		width: W,
		height: H,
		className: "krep-canvas",
	});

	// 07: 정리. 줄 i 가 나타나는 시각과 그 줄의 기호가 반짝이는 시각 (그리기와 효과음 큐가 같이 쓴다)
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = box(main, "krep-recap", 0, 0, W);
	const recapRows = [];
	for (const group of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "krep-recap-title", group.title),
		});
		for (const text of group.items) {
			const item = node(recapEl, "div", `krep-recap-item krep-${group.tone}`);
			const mark = node(item, "span", "krep-recap-mark", group.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: group.tone });
		}
	}

	// ───────── DOM: side ─────────

	// 위: 설정(코드 창), 아래: 로그. 로그 목록 높이는 항목 다섯 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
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
	const deck = node(frame.side, "div", "krep-deck");
	const code = createCodePane(deck, {
		filename: "topic · broker · producer 설정 (일부)",
		lang: "text",
		lines: CONFIG,
		maxLines: CONFIG.length,
		fit: { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome },
	});
	const log = createLog(deck, { title: "log" });

	// ───────── 그리기 도우미 ─────────

	function focusAt(t) {
		for (const [a, b, part, id, k] of FOCUS) {
			if (t >= a && t < b) return { part, id, k, a };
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

	// 요청 하나가 지나는 길: 보내는 쪽 상자 왼쪽 → bus → 받는 쪽 상자 왼쪽
	function pathOf(m) {
		const y0 = busY(m.from);
		const y1 = busY(m.to);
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
	// 요청의 색과 크기 (의미색): 쓰기는 밖에서 온 입력 blue, producer 로 가는 응답은 성공 green,
	// Fetch 와 record 를 실은 응답은 데이터 흐름 cyan, high watermark 만 새로 알리는 응답은 green,
	// 잘라 낼 곳을 알리는 응답(diverging epoch)은 red, ISR 변경 요청은 기다리는 물음 yellow, controller 의 기록 응답은
	// green, controller 가 알리는 새 leader 는 주황이다. 빈 응답은 회색이라 빛나지 않는다
	function dotOf(m) {
		if (m.kind === "produce") return { hue: "blue", r: 6, k: 1 };
		if (m.kind === "ack") return { hue: "green", r: 5, k: 0.9 };
		if (m.kind === "fetch") return { hue: "cyan", r: 4, k: 0.6 };
		if (m.kind === "alter") return { hue: "yellow", r: 5, k: 0.9 };
		if (m.kind === "alterReply") return { hue: "green", r: 5, k: 0.9 };
		if (m.kind === "meta") return { hue: "accent", r: 6, k: 1 };
		if (m.data.diverging) return { hue: "red", r: 6, k: 1 };
		if (m.got?.records)
			return { hue: "cyan", r: 6, k: 1, records: m.got.records };
		if (m.got?.hwUp) return { hue: "green", r: 5, k: 0.9 };
		return { hue: null, r: 4, k: 0 };
	}

	// 덧붙이는 말이 보이는 구간 둘(01~03, 06)과 acks 표가 보이는 구간(04~05). 서로 겹치지 않는다
	const notesIn = TL.clusterIn + 0.7;
	function footAt(t) {
		const table = appear(t, TL.acksIn, TL.acksOut);
		const notes =
			t < TL.acksIn ? appear(t, notesIn, TL.acksIn) : appear(t, TL.acksOut);
		return { table, notes };
	}

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		// 초점의 세기. 초점이 아니면 0 이다
		const focus = focusAt(t);
		const lgK = (part, id, k) =>
			focus &&
			focus.part === part &&
			focus.id === id &&
			(k == null || focus.k === k)
				? 0.7 + 0.3 * pulse(t - focus.a)
				: 0;

		// 클러스터 전체: 처음부터 있다가 07 에서 사라진다
		const fade = 1 - tween(t, S.recap, MO.exit, ease.inCubic);
		const on = t < END_MAIN;
		put(cluster, "visibility", on ? "inherit" : "hidden");
		put(cluster, "opacity", num(on ? fade : 0));
		applyAppear(band, t, TL.clusterIn);
		colEls.forEach((el, k) => {
			applyAppear(el, t, TL.clusterIn + 0.2 + k * MO.stagger);
		});

		const states = {};
		const ctrl = SIM.ctrlAt(t);
		drawChip(t, lgK("box", PROD));
		drawCtrl(t, ctrl, lgK("box", CTRL), lgK("meta", "isr"));
		REPLICAS.forEach((id, i) => {
			states[id] = SIM.stateAt(id, t);
			drawNode(t, id, i, states[id], lgK("box", id), (k) => lgK("cell", id, k));
		});
		drawConsumer(t, lgK("box", "consumer"));
		drawFoot(t);
		drawBack(t, states);
		drawFront(t, states, focus ? lgK(focus.part, focus.id, focus.k) : 0, focus);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	function drawChip(t, lg) {
		applyAppear(chip, t, TL.castIn);
		applyAppear(legend, t, TL.castIn + 0.2);
		const p = producerStateAt(t);
		put(chipName, "text", `producer ${p.name} · acks=${p.acks}`);
		// 기다리는 응답이 있으면 yellow, 마지막 응답을 받았으면 green ✓
		const hue = p.waiting ? "yellow" : p.acked ? "green" : null;
		put(
			chipNote,
			"text",
			p.waiting ? TEXT.waiting : p.acked ? `${p.acked} 응답 ✓` : "",
		);
		put(chipNote, "color", hue ? C[hue] : "");
		put(
			chipNote,
			"textShadow",
			hue
				? glowShadow(
						hue,
						"sm",
						0.7 + flash(t, p.waiting ? SEND_TIMES : ACK_TIMES),
					)
				: "",
		);
		// 평소에는 blue 를 낮춘 테두리만 보이고, 쓰기를 보내는 순간에만 제 종류 색으로 짧게 강조된다
		const sent = flash(t, SEND_TIMES);
		putBox(chip, KIND.input, lg > 0 ? 1 : sent, {
			base: "bg",
			glow: lg > 0 ? lg : 0.6 * sent,
			glowSize: lg > 0 ? "lg" : "md",
		});
	}

	function drawCtrl(t, ctrl, lg, lgIsr) {
		applyAppear(ctrlEl, t, TL.isrIn);
		// 요청(AlterPartition)이 닿은 순간에만 제 종류 색으로 짧게 강조된다. 초점일 때도 종류 색 그대로다
		const hit = flash(t, arrivals[CTRL]);
		putBox(ctrlEl, KIND.controller, lg > 0 ? 1 : hit, {
			base: "bg",
			glow: lg > 0 ? lg : 0.6 * hit,
			glowSize: lg > 0 ? "lg" : "md",
		});
		// broker 들의 heartbeat: 평소에는 ✓ (회색), 죽은 broker 의 heartbeat 를 session timeout 동안 기다릴 때는
		// yellow, timeout 이 지나 그 broker 를 뺀 뒤에는 돌아올 때까지 red ✗ 다
		const wait = ctrl.session;
		const out = ctrl.fenced.length > 0;
		const noteHue = out ? "red" : wait ? "yellow" : null;
		put(
			ctrlNote,
			"text",
			out
				? `broker ${list(ctrl.fenced)} ✗`
				: wait
					? TEXT.heartbeat
					: TEXT.heartbeatOk,
		);
		put(ctrlNote, "color", noteHue ? C[noteHue] : "");
		put(
			ctrlNote,
			"textShadow",
			noteHue
				? glowShadow(
						noteHue,
						"sm",
						0.7 + flash(t, out ? CTRL_CH.fenced : wait.from),
					)
				: "",
		);
		put(ctrlTimer, "visibility", wait ? "inherit" : "hidden");
		put(
			ctrlTimer,
			"width",
			px(wait ? TIMER_W * (1 - progress(t, wait.from, wait.to)) : 0),
		);
		put(ctrlTimer, "boxShadow", glowShadow("yellow", "sm", wait ? 0.9 : 0));

		// 기록한 값 네 칸. 값이 바뀐 순간에만 강조색으로 반짝인다: leader · leader epoch 는 주황,
		// ISR 은 줄면 red, 늘면 green 이다. ISR 칸이 초점이면 그 색으로 lg glow 를 받는다.
		// replicas (replica 목록)는 이 편에서 바뀌지 않아 늘 평소 모습이다
		const cells = [
			[
				"leader",
				`broker ${ctrl.leader}`,
				"accent",
				flash(t, CTRL_CH.leader),
				0,
			],
			["epoch", String(ctrl.leaderEpoch), "accent", flash(t, CTRL_CH.epoch), 0],
			["replicas", list(REPLICAS), "accent", 0, 0],
		];
		let shrunk = false;
		for (const c of CTRL_CH.isr) if (t >= c.t) shrunk = c.shrink;
		cells.push([
			"isr",
			list(ctrl.isr),
			shrunk ? "red" : "green",
			flash(t, ISR_TIMES),
			lgIsr,
		]);
		for (const [key, value, hue, f, focus] of cells) {
			const m = meta[key];
			applyAppear(m.el, t, TL.isrIn + 0.1 + m.index * 0.1);
			put(m.value, "text", value);
			put(m.value, "color", f > 0 ? mixColor(C.fg, C[hue], f) : "");
			put(m.value, "textShadow", glowShadow(hue, "sm", f));
			putBox(m.el, KIND.meta, focus > 0 ? 1 : f, {
				hot: hue,
				base: "bg",
				glow: focus > 0 ? focus : f,
				glowSize: focus > 0 ? "lg" : "md",
			});
		}
	}

	function drawNode(t, id, index, st, lg, lgCell) {
		const n = nodes[id];
		const ch = CH[id];
		const at = TL.clusterIn + 0.1 + index * 0.3;
		applyAppear(n.el, t, at);
		applyAppear(n.logRow, t, at + 0.15);
		// 역할 줄은 자막이 leader 를 말할 때, ISR 표시는 ISR 을 말할 때 나타난다
		applyAppear(n.l2, t, TL.roles + index * 0.12);
		applyAppear(n.note, t, TL.isrIn + 0.3 + index * 0.12);

		// 상자: 평소에는 종류 색(indigo)을 낮춘 테두리만 보인다. 강조색은 상태(leader 주황 · Fetch 가 멈춤 yellow ·
		// 죽음 red)와 초점이 정하고(불리언), pulse · flash 는 glow 와 배경색의 세기에만 쓴다.
		// 뒤로 bus 의 선이 닿으므로 바탕(base)을 깐다
		const stalled = st.alive && st.stalled;
		const hue = !st.alive
			? "red"
			: stalled
				? "yellow"
				: st.role === "leader" && t >= TL.roles
					? "accent"
					: null;
		const roleFlash = flash(t, [...ch.role, TL.roles]);
		const hit = flash(t, arrivals[id]);
		put(n.el, "borderStyle", st.alive ? "solid" : "dashed");
		if (lg > 0) {
			// "지금 봐야 할 것": 강조색 테두리 + 배경색 + lg glow. 상태 색이 없는 follower 는 hot 을 주지 않아
			// 제 종류 색 그대로 강조된다. 그래야 leader 의 주황과 겹치지 않는다
			putBox(n.el, KIND.broker, 1, {
				hot: hue,
				base: "bg",
				glow: lg,
				glowSize: "lg",
			});
		} else if (hue) {
			// 상태가 이어지는 동안은 강조색 테두리만 남기고, 배경색은 상태가 바뀐 순간에만 깔린다.
			// 죽은 broker 만 낮춘 배경색이 남는다
			putBox(n.el, KIND.broker, 1, {
				hot: hue,
				base: "bg",
				fill: Math.max(roleFlash, st.alive ? 0 : DOWN_FILL),
				glow: 0.35 + roleFlash,
				glowSize: "md",
			});
		} else {
			// 상태 색이 없는 follower 는 요청이 닿은 순간에만 제 종류 색으로 짧게 강조된다
			putBox(n.el, KIND.broker, hit, {
				base: "bg",
				glow: 0.6 * hit,
				glowSize: "md",
			});
		}

		put(n.role, "text", ROLE_TEXT[st.role]);
		put(n.role, "class", `krep-role is-${st.role}`);
		const roleHue = { leader: "accent", down: "red" }[st.role];
		put(
			n.role,
			"textShadow",
			roleHue ? glowShadow(roleHue, "sm", 0.8 + roleFlash) : "",
		);
		put(n.sep, "visibility", st.alive ? "inherit" : "hidden");
		put(n.epoch, "text", st.alive ? `epoch ${st.epoch}` : "");
		// leader epoch 가 오르는 순간만 강조색으로 물들었다 돌아온다
		const ef = flash(t, ch.epoch);
		put(n.epoch, "color", ef > 0 ? mixColor(C.dim, C.accent, ef) : "");
		put(n.epoch, "textShadow", glowShadow("accent", "sm", ef));
		put(n.state, "text", stalled ? TEXT.stalled : "");
		put(n.state, "textShadow", glowShadow("yellow", "sm", stalled ? 0.8 : 0));

		// ISR 에 있는지: controller 의 기록 그대로다. 글자(✓ · 밖)와 색(green · red)이 함께 말한다
		const isrHue = st.inIsr ? "green" : "red";
		put(n.note, "text", st.inIsr ? TEXT.inIsr : TEXT.outIsr);
		put(n.note, "color", C[isrHue]);
		put(
			n.note,
			"textShadow",
			glowShadow(isrHue, "sm", 0.7 + flash(t, [...ch.isr, TL.isrIn + 0.3])),
		);

		// lag 막대: 멈춘 follower 가 ISR 에서 빠지기까지 (replica.lag.time.max.ms) 줄어든다. 기다림이라 yellow 다.
		// 초점일 때의 넓은 빛은 drawFront 가 얹는다
		const lag = st.alive ? st.lag : null;
		put(n.timer, "visibility", lag ? "inherit" : "hidden");
		put(n.timer, "width", px(lagW(st, t)));
		put(n.timer, "boxShadow", glowShadow("yellow", "sm", lag ? 0.9 : 0));

		// log 칸: 받은 순간 나타나고, 그 broker 가 아는 high watermark 가 넘어가면 commit 된 칸이 된다. 테두리는 늘
		// 상태 색이고(commit 전 yellow 점선 · commit 됨 green 실선 · 잃음 red 점선), 배경색은 상태가 바뀐 순간과
		// 초점일 때만 깔린다. 바탕(base)은 아래의 빈자리 점선과 뒤를 지나는 high watermark 선을 가린다
		for (const c of n.cells) {
			const cutAt = c.removedAt;
			const a = appear(t, c.at, cutAt == null ? undefined : cutAt + CUT_FADE);
			const commit = cutAt == null && st.hw > c.k;
			const lost =
				cutAt != null && t >= (LOST_AT[c.msg] ?? Number.POSITIVE_INFINITY);
			const dim = !st.alive && commit ? DOWN_DIM : 1;
			put(c.el, "visibility", a.visible ? "inherit" : "hidden");
			put(c.el, "opacity", num(a.opacity * dim));
			put(c.el, "transform", `translateY(${px(a.y)})`);
			put(
				c.el,
				"class",
				`xk-box krep-cell${commit ? " is-commit" : ""}${lost ? " is-lost" : ""}`,
			);
			const f = commit
				? flash(t, c.commitAt)
				: lost
					? flash(t, [LOST_AT[c.msg], cutAt])
					: flash(t, c.at);
			const focus = a.visible ? lgCell(c.k) : 0;
			putBox(c.el, KIND.record, 1, {
				hot: lost ? "red" : commit ? "green" : "yellow",
				base: "bg",
				fill: focus > 0 ? 1 : Math.min(1, f),
				glow: focus > 0 ? focus : commit ? f : 0.35 + f,
				glowSize: focus > 0 ? "lg" : "md",
			});
		}

		// high watermark 선: 이 broker 가 아는 값. 바뀌면 그 칸 경계로 미끄러진다 (칸 뒤로 지나가므로 칸 사이에서만 보인다).
		// 칸이 이 선의 빛도 가리므로, 선이 초점일 때의 넓은 빛은 drawFront 가 칸 위에 얹는다
		const first = n.cells[0];
		const shown = first && t >= first.at;
		const { x, moved } = hwAt(id, t);
		put(n.hw, "visibility", shown ? "inherit" : "hidden");
		put(
			n.hw,
			"opacity",
			num(shown ? tween(t, first.at, MO.enter) * (st.alive ? 1 : DOWN_DIM) : 0),
		);
		put(n.hw, "transform", `translateX(${px(x)})`);
		put(
			n.hw,
			"boxShadow",
			glowShadow("green", "md", st.alive ? 0.6 + flash(t, moved) : 0),
		);
	}

	// lag 막대의 지금 길이
	function lagW(st, t) {
		const lag = st.alive ? st.lag : null;
		return lag ? TIMER_W * (1 - progress(t, lag.from, lag.to)) : 0;
	}

	function drawConsumer(t, lg) {
		applyAppear(consEl, t, TL.castIn + 0.1);
		applyAppear(consRow, t, TL.castIn + 0.25);
		const read = consumerAt(t);
		const f = flash(t, READ_TIMES);
		put(consNote, "text", `읽은 메시지 ${read.length}개`);
		put(consNote, "color", f > 0 ? mixColor(C.dim, C.green, f) : "");
		put(consNote, "textShadow", glowShadow("green", "sm", f));
		// consumer 는 commit 된 것만 읽으므로 강조색은 commit 과 같은 green 이다
		putBox(consEl, KIND.reader, lg > 0 ? 1 : f, {
			hot: "green",
			glow: lg > 0 ? lg : 0.6 * f,
			glowSize: lg > 0 ? "lg" : "md",
		});
		for (const c of consCells) {
			applyAppear(c.el, t, c.at);
			const cf = flash(t, c.at);
			putBox(c.el, KIND.record, 1, {
				hot: "green",
				base: "bg",
				fill: cf,
				glow: cf,
			});
		}
	}

	function drawFoot(t) {
		const { table, notes } = footAt(t);
		put(foot, "visibility", notes.visible ? "inherit" : "hidden");
		put(foot, "opacity", num(notes.opacity));
		put(foot, "transform", `translateY(${px(notes.y)})`);
		let lines = NOTES[0][1];
		for (const [at, l] of NOTES) if (t >= at) lines = l;
		// 두 줄일 때는 세 줄 높이의 가운데에 오도록 위를 반 줄 띄운다
		put(foot, "paddingTop", px(((FOOT_LINES - lines.length) * FOOT_LINE) / 2));
		footNotes.forEach((el, i) => {
			put(el, "text", lines[i] ?? "");
		});

		put(acksEl, "visibility", table.visible ? "inherit" : "hidden");
		put(acksEl, "opacity", num(table.opacity));
		put(acksEl, "transform", `translateY(${px(table.y)})`);
		// 이름표의 producer 가 쓰는 acks 줄만 밝다 (❯ 표시). 위험 칸의 색은 뜻을 따른다:
		// all 은 남는다 green, 1 은 주의 yellow 였다가 실제로 잃은 뒤에는 red
		const active = producerStateAt(t).acks;
		const lostT = LOST_AT[CAST.lost];
		for (const r of acksRows) {
			const on = r.key === active;
			const hue = !on
				? null
				: r.key === "all"
					? "green"
					: t >= lostT
						? "red"
						: "yellow";
			put(r.row, "class", `krep-acks-row${on ? " is-active" : ""}`);
			put(r.mark, "text", on ? TEXT.activeMark : "");
			put(r.name, "textShadow", glowShadow("accent", "sm", on ? 0.7 : 0));
			put(r.risk, "color", hue ? C[hue] : "");
			put(
				r.risk,
				"textShadow",
				hue
					? glowShadow(hue, "sm", 0.6 + (hue === "red" ? flash(t, lostT) : 0))
					: "",
			);
		}
	}

	// bus: producer · controller · broker 가 요청을 주고받는 길. 참여자가 나타나는 대로 길이 이어진다
	function drawBack(t, states) {
		back.clear();
		if (t >= END_MAIN) return;
		const ctx = back.ctx;
		ctx.lineWidth = 1.5;
		ctx.lineCap = "butt";
		const first = REPLICAS[0];
		const last = REPLICAS[REPLICAS.length - 1];
		const seg = (alpha, x0, y0, x1, y1, dead) => {
			if (alpha <= 0) return;
			ctx.globalAlpha = alpha;
			ctx.setLineDash(dead ? [4, 6] : []);
			ctx.strokeStyle = dead ? C.faint : C.lineStrong;
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.stroke();
		};
		const aBroker = tween(t, TL.clusterIn + 0.3, MO.enter);
		const aCtrl = tween(t, TL.isrIn, MO.enter);
		const aProd = tween(t, TL.castIn, MO.enter);
		seg(aBroker, BUS_X, rowCY(first), BUS_X, rowCY(last));
		seg(aCtrl, BUS_X, busY(CTRL), BUS_X, rowCY(first));
		seg(aProd, BUS_X, busY(PROD), BUS_X, busY(CTRL));
		for (const id of REPLICAS) {
			seg(aBroker, BUS_X, rowCY(id), NODE_X, rowCY(id), !states[id].alive);
		}
		seg(aCtrl, BUS_X, busY(CTRL), NODE_X, busY(CTRL));
		seg(aProd, BUS_X, busY(PROD), NODE_X, busY(PROD));
		ctx.setLineDash([]);
		ctx.globalAlpha = 1;
	}

	// 얇은 선이 초점일 때의 빛 (lg). 선 자체는 DOM 이 그리고, 여기서는 맨 위 canvas 에 빛만 얹는다
	function drawThinFocus(ctx, t, states, k, focus) {
		if (k <= 0) return;
		if (focus.part === "timer") {
			const w = lagW(states[focus.id], t);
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
			// 선이 미끄러지는 동안에는 빛을 끄고, 제자리에 거의 닿았을 때(이동의 80%)부터 켠다.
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

	// 움직이는 점: 쓰기와 그 응답, Fetch 와 그 응답, AlterPartition 과 그 응답, controller 가 알리는 새 leader
	function drawFront(t, states, lgThin, focus) {
		front.clear();
		if (t >= END_MAIN) return;
		const ctx = front.ctx;
		drawThinFocus(ctx, t, states, lgThin, focus);
		SIM.msgs.forEach((m, i) => {
			if (t < m.sendAt) return;
			const { pts, len } = PATHS[i];
			if (t >= m.arriveAt) {
				// 응답 없는 요청: 죽은 broker 앞에서 red 고리로 흩어진다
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
			// 죽은 broker 로 가는 요청은 끝에 가까워질수록 흐려진다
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
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(E · TL)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 Fetch · 쓰기는 대표 한 번만 달고, 타이핑 · 로그 줄 · 자막 · 막대에는 달지 않는다
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const sentAt = (test) => SIM.msgs.find(test).sendAt;
	const CUES = [
		// 01: leader 상자가 주황으로 빛나고, ISR 칸이 green 으로 나타난다
		{ t: TL.roles, id: "tick" },
		{ t: TL.isrIn, id: "pop", gain: 0.7 },
		// 02: 쓰기(blue 점)가 날아가 leader 에 칸이 생기고(yellow), follower 의 Fetch 가 날아가 칸이 생기고,
		// high watermark 선이 1 로 가고(green), producer 가 응답을 받는다
		{ t: E.produce[CAST.first].t, id: "move" },
		{ t: E.append[CAST.first].t, id: "pop" },
		{
			t: sentAt((m) => m.kind === "fetch" && m.sendAt > S.write),
			id: "move",
			gain: 0.7,
		},
		{ t: E.pull.t, id: "pop", gain: 0.7 },
		{ t: E.hwFirst.t, id: "ok" },
		{ t: E.ack[CAST.first].t, id: "tick", gain: 0.6 },
		// 03: broker 3 상자가 yellow 가 되고, 쓰기가 날아가 칸이 생기고, AlterPartition 이 날아가고, ISR 칸이 red 로
		// 줄고, high watermark 선이 4 로 가고, broker 3 의 Fetch 가 날아가 칸 셋이 생기고, ISR 칸이 green 으로 늘어난다
		{ t: E.stall.t, id: "tick" },
		{ t: E.produce[CAST.held[0]].t, id: "move" },
		{ t: E.append[CAST.held[0]].t, id: "pop", gain: 0.7 },
		{ t: E.alterShrink.t, id: "move", gain: 0.7 },
		{ t: E.shrink.t, id: "err" },
		{ t: E.hwShrink.t, id: "ok" },
		{
			t: sentAt(
				(m) => m.kind === "fetch" && m.from === SLOW && m.sendAt > E.resume.t,
			),
			id: "move",
			gain: 0.7,
		},
		{ t: E.slowPull.t, id: "pop", gain: 0.7 },
		{ t: E.expandSlow.t, id: "ok" },
		// 04: acks 표가 나타나고, 이름표가 producer B 로 바뀌고, 쓰기가 날아가 leader 에만 칸이 생기고,
		// leader 가 바로 보낸 응답이 닿는다(green)
		{ t: TL.acksIn, id: "pop", gain: 0.6 },
		{ t: CUT.acks1, id: "tick" },
		{ t: E.produce[CAST.lost].t, id: "move" },
		{ t: E.append[CAST.lost].t, id: "pop" },
		{ t: E.ack[CAST.lost].t, id: "ok", gain: 0.7 },
		// 05: leader 상자가 red 점선이 되고, 응답 없는 Fetch 가 red 고리로 흩어지고, controller 의 기록이 바뀌고(주황),
		// broker 2 가 새 leader 가 되고, 잃은 칸이 red 로 반짝인다
		{ t: E.crash.t, id: "err" },
		{ t: E.noReply.t, id: "err", gain: 0.6 },
		{ t: E.elect.t, id: "tick" },
		{ t: E.leader2.t, id: "ok" },
		{ t: LOST_SHOWN, id: "err" },
		// 06: 쓰기가 날아가 새 leader 에 칸이 생기고, high watermark 선이 5 로 가고, 옛 leader 가 돌아와 follower 가 되고,
		// 칸 하나를 잘라 내고(red), 새 칸을 받고, ISR 칸이 green 으로 늘어난다
		{ t: E.produce[CAST.next].t, id: "move" },
		{ t: E.append[CAST.next].t, id: "pop" },
		{ t: E.hwNew.t, id: "ok", gain: 0.7 },
		{ t: E.restart.t, id: "pop", gain: 0.7 },
		{ t: E.rejoin.t, id: "tick", gain: 0.7 },
		{ t: E.truncate.t, id: "err" },
		{ t: E.catchUp.t, id: "pop", gain: 0.7 },
		{ t: E.expandOld.t, id: "ok" },
		// 07: 지킬 것(+)과 주의할 점(−)의 첫 기호가 반짝인다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		CONFIG,
		LOG_ENTRIES,
		ACKS,
		NOTES,
		TEXT,
		ROLE_TEXT,
		mountEl.textContent,
		"producer A B · acks=all 1 0 응답 ✓ m0 m1 m2 m3 m4 m5 epoch 0123456789 broker offset",
		"읽은 메시지 개 topic · broker · producer 설정 (일부) log",
		"leader epoch ISR log end offset high watermark 잃은 메시지 ✗",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
