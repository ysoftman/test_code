/*
 * Kafka partition 복제 편의 시나리오. 시뮬레이션에 넣는 script(누가 언제 쓰고, Fetch 하고, 멈추고, 죽고 돌아오는지)와
 * 그 결과에서 뽑은 단계 · 자막 · 로그 · 상태 줄 값을 둔다. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 화면 · 자막 · 로그 · 상태 줄의 숫자(offset, log end offset, high watermark, leader epoch, ISR)는 여기서
 * 손으로 적지 않고 전부 SIM(model.js 의 결과)에서 읽는다.
 */
import { REPLICAS, simulate } from "./model.js";

export const DURATION = 96.6;

export const STEPS = [
	{
		id: "why",
		label: "01",
		title: "replica 와 ISR",
		start: 0,
		end: 11.2,
		poster: 10.8,
	},
	{
		id: "write",
		label: "02",
		title: "쓰기와 high watermark",
		start: 11.2,
		end: 29.6,
		poster: 29.2,
	},
	{
		id: "isr",
		label: "03",
		title: "ISR 에서 빠지고 돌아온다",
		start: 29.6,
		end: 48.6,
		poster: 48.4,
	},
	{
		id: "acks",
		label: "04",
		title: "acks 를 고른다",
		start: 48.6,
		end: 58.6,
		poster: 58.3,
	},
	{
		id: "fail",
		label: "05",
		title: "leader 가 죽으면",
		start: 58.6,
		end: 72,
		poster: 71.6,
	},
	{
		id: "back",
		label: "06",
		title: "옛 leader 가 돌아오면",
		start: 72,
		end: 86.4,
		poster: 86.2,
	},
	{
		id: "recap",
		label: "07",
		title: "지킬 것과 주의할 점",
		start: 86.4,
		end: DURATION,
		poster: 93.4,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 단계 안에서 자막이 바뀌는 시각(초). 자막마다 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)을 채우도록 잡았고,
// 아래 대본의 시각을 여기에 맞춘다
export const CUT = {
	leader: 5.9,
	pull: 16.1,
	report: 19.9,
	commit: 25,
	lag: 34.2,
	shrunk: 39.5,
	rejoin: 44.2,
	acks1: 53.5,
	elect: 63,
	lost: 67.7,
	truncate: 76.2,
	caughtUp: 81.9,
	quorum: 90.9,
};
// 잃은 메시지를 화면에 알리는 시각. 모형에서는 leader 가 바뀐 순간(msgLost)에 이미 잃었지만, 화면의 표시(상태 줄 ·
// 로그 · 잃은 칸 · acks 표)는 그 말을 하는 자막(CUT.lost)이 뜬 직후에 함께 낸다. 모형의 사건 시각은 그대로다
export const LOST_SHOWN = CUT.lost + 0.2;

// producer 둘. acks 는 producer 마다 정하는 설정이다. 화면에는 이름표 하나에 번갈아 나온다
export const PRODUCERS = { A: "all", B: "1" };
// 이름표에 나오는 producer: [시작 시각, 이름]
export const PRODUCER_AT = [
	[0, "A"],
	[CUT.acks1, "B"],
	[S.back, "A"],
];
export const producerAt = (t) => {
	let cur = PRODUCER_AT[0];
	for (const p of PRODUCER_AT) if (t >= p[0]) cur = p;
	return { name: cur[1], acks: PRODUCERS[cur[1]], since: cur[0] };
};

const produce = (t, msg, name) => ({ t, msg, name, acks: PRODUCERS[name] });

// 시뮬레이션에 넣는 대본. 시각은 화면 시간(초)이고 자막에 맞춰 골랐다
export const SCRIPT = {
	topic: "orders",
	partition: 0,
	// replica 목록 [1, 2, 3] 의 첫 broker 가 처음 leader 다
	leader: REPLICAS[0],
	// min.insync.replicas (topic 설정)
	minIsr: 2,
	// 아래 셋은 화면 시간이고 실제 값과 비례하지 않는다.
	// 실제 기본값: replica.lag.time.max.ms 30초, broker.session.timeout.ms 9초, replica.fetch.wait.max.ms 0.5초
	lagMax: 8.5,
	sessionTimeout: 4.5,
	fetchWait: 0.5,
	register: 0.3,
	until: S.recap + 0.4,
	flight: { produce: 0.8, ack: 0.8, fetch: 0.6, alter: 0.6, meta: 0.7 },
	think: 0.2,
	stagger: 0.2,
	produces: [
		// 02: acks=all 쓰기 하나
		produce(12, "m0", "A"),
		// 03: broker 3 이 멈춘 동안 셋
		produce(30.7, "m1", "A"),
		produce(31.2, "m2", "A"),
		produce(31.7, "m3", "A"),
		// 04: acks=1 쓰기 하나. follower 가 당겨 가기 전에 leader 가 죽는다
		produce(54.2, "m4", "B"),
		// 06: 새 leader 에 쓴다
		produce(72.5, "m5", "A"),
	],
	fetches: [
		// 02: follower 가 m0 을 당겨 가고, 다음 Fetch 로 어디까지 받았는지 알린다
		[16.4, 2],
		[17, 3],
		[20.2, 2],
		[20.6, 3],
		// 03: broker 3 이 멈춘 동안 broker 2 만 당겨 간다
		[32.9, 2],
		[34.8, 2],
		[41.4, 2],
		// 03: broker 3 이 다시 당겨 가 따라잡는다
		[44.6, 3],
		[46.3, 3],
		// 04: 새 메시지가 없어도 Fetch 는 이어진다
		[49.8, 2],
		[50.6, 3],
		// 05: 죽은 leader 에게 보낸 Fetch 는 응답이 없다
		[59.3, 2],
		[60.3, 3],
		// 06: 새 leader 에게서 당겨 간다
		[73.6, 3],
		[75.3, 3],
		// 06: 돌아온 옛 leader 가 잘라 내고 따라잡는다
		[78.3, 1],
		[82, 1],
		[83.7, 1],
	],
	stalls: [{ t: 29.9, node: 3 }],
	resumes: [{ t: 44.4, node: 3 }],
	// leader 가 뒤처진 follower 를 찾는 검사. 실제로는 replica.lag.time.max.ms 의 절반마다 돈다
	isrChecks: [38.5],
	crashes: [{ t: 58.9, node: 1 }],
	restarts: [{ t: 76.5, node: 1 }],
};

export const SIM = simulate(SCRIPT);

const ev = (type, test = () => true) =>
	SIM.events.filter((e) => e.type === type && test(e));
const need = (e, what) => {
	if (!e)
		throw new Error(`시나리오에 ${what} 이(가) 없다. script 를 고쳐야 한다`);
	return e;
};
const byMsg = (type) => Object.fromEntries(ev(type).map((e) => [e.msg, e]));

// 장면이 기대는 사건들. 자막 · 로그 · 강조 · 효과음이 이 값을 읽는다
const hws = ev("hw");
const isrs = ev("isr");
export const E = {
	// 메시지 이름 → 그 메시지를 보낸 · 붙인 · 응답받은 사건
	produce: byMsg("produce"),
	append: byMsg("append"),
	ack: byMsg("ack"),
	// leader 의 high watermark 가 앞으로 간 순간들: 처음, ISR 이 줄어든 뒤, 새 leader 에서
	hws,
	hwFirst: need(hws[0], "첫 high watermark"),
	hwShrink: need(
		hws.find((h) => h.cause === "isr"),
		"ISR 축소 뒤의 high watermark",
	),
	// follower 가 record 를 처음 받은 순간
	pull: need(ev("fetchData", (e) => e.offsets.length)[0], "follower 의 Fetch"),
	stall: need(ev("stall")[0], "멈춘 follower"),
	resume: need(ev("resume")[0], "다시 당겨 가는 follower"),
	alterShrink: need(
		ev("alterSend", (e) => e.kind === "shrink")[0],
		"ISR 축소 요청",
	),
	shrink: need(
		isrs.find((i) => i.kind === "shrink"),
		"ISR 축소",
	),
	isrs,
	crash: need(ev("crash")[0], "crash"),
	noReply: need(ev("noReply")[0], "응답 없는 Fetch"),
	elect: need(ev("elect")[0], "새 leader 선출"),
	leader2: need(ev("leader")[0], "새 leader"),
	lost: need(ev("msgLost")[0], "잃은 메시지"),
	restart: need(ev("restart")[0], "restart"),
	diverge: need(ev("diverge")[0], "diverging epoch"),
	truncate: need(ev("truncate")[0], "잘라 내기"),
};
E.hwNew = need(
	hws.find((h) => h.node === E.leader2.node),
	"새 leader 의 high watermark",
);
// 멈췄던 follower 가 밀린 record 를 받은 순간과 ISR 로 돌아온 순간
E.slowPull = need(
	ev(
		"fetchData",
		(e) => e.node === E.stall.node && e.t > E.resume.t && e.offsets.length,
	)[0],
	"멈췄던 follower 의 Fetch",
);
E.expandSlow = need(
	isrs.find((i) => i.kind === "expand" && i.replicas.includes(E.stall.node)),
	"멈췄던 follower 의 ISR 복귀",
);
// 돌아온 옛 leader 가 follower 가 되고, 새 record 를 받고, ISR 로 돌아온 순간
E.rejoin = need(
	ev("follower", (e) => e.node === E.crash.node && e.t > E.restart.t)[0],
	"옛 leader 의 follower 전환",
);
E.catchUp = need(
	ev(
		"fetchData",
		(e) => e.node === E.crash.node && e.t > E.truncate.t && e.offsets.length,
	)[0],
	"옛 leader 의 Fetch",
);
E.expandOld = need(
	isrs.find((i) => i.kind === "expand" && i.replicas.includes(E.crash.node)),
	"옛 leader 의 ISR 복귀",
);
// 새 leader 에게서 다른 follower 가 새 record 를 받은 순간
E.pullNew = need(
	ev(
		"fetchData",
		(e) =>
			e.from === E.leader2.node && e.node !== E.crash.node && e.offsets.length,
	)[0],
	"새 leader 에게서 받은 Fetch",
);

// 이 편의 그림 · 자막은 아래 배역을 전제로 썼다. script 를 바꿔 배역이 달라지면 바로 알린다
const sendOf = (msg) => SIM.sends.find((s) => s.msg === msg);
export const CAST = {
	topic: SCRIPT.topic,
	partition: SCRIPT.partition,
	leader1: SCRIPT.leader,
	leader2: E.elect.leader,
	slow: E.stall.node,
	// 처음 쓴 메시지, follower 가 멈춘 동안 쓴 메시지들, 잃는 메시지, 새 leader 에 쓴 메시지
	first: SCRIPT.produces[0].msg,
	held: SIM.sends
		.filter(
			(s) =>
				s.ackAt === E.ack[s.msg]?.t &&
				s.appendAt > E.stall.t &&
				s.appendAt < E.shrink.t,
		)
		.map((s) => s.msg),
	lost: E.lost.msg,
	next: need(
		SIM.sends.find((s) => s.leader === E.elect.leader),
		"새 leader 에 쓴 메시지",
	).msg,
};
if (E.crash.node !== CAST.leader1 || !E.crash.wasLeader) {
	throw new Error("죽는 broker 는 처음 leader 여야 한다");
}
if (CAST.leader2 === CAST.leader1 || CAST.slow === CAST.leader1) {
	throw new Error(
		"새 leader 와 멈추는 follower 는 처음 leader 가 아니어야 한다",
	);
}
if (sendOf(CAST.lost).acks !== "1" || sendOf(CAST.lost).ackAt == null) {
	throw new Error("잃는 메시지는 acks=1 로 응답까지 받은 것이어야 한다");
}
if (
	E.truncate.removed.length !== 1 ||
	E.truncate.removed[0].msg !== CAST.lost ||
	sendOf(CAST.next).offset !== E.lost.offset
) {
	throw new Error(
		"옛 leader 가 잘라 내는 것은 잃은 메시지 하나이고, 새 leader 는 그 offset 에 다음 메시지를 써야 한다",
	);
}
if (SIM.sends.some((s) => s.acks === "all" && s.lostAt != null)) {
	throw new Error("acks=all 로 응답받은 메시지는 잃지 않아야 한다");
}
if (E.lost.t > LOST_SHOWN || LOST_SHOWN >= S.back) {
	throw new Error(
		"잃었다고 알리는 시각은 잃은 뒤이고 05 안이어야 한다 (CUT.lost 를 고친다)",
	);
}
// 메시지마다 잃었다고 화면에 알리는 시각 (상태 줄 · 로그 · 잃은 칸 · acks 표가 같이 쓴다)
export const LOST_AT = Object.fromEntries(
	SIM.sends
		.filter((s) => s.lostAt != null)
		.map((s) => [s.msg, Math.max(s.lostAt, LOST_SHOWN)]),
);
for (const p of SCRIPT.produces) {
	if (producerAt(p.t).name !== p.name) {
		throw new Error(
			`${p.msg}: 보내는 때 이름표의 producer 가 ${p.name} 이 아니다`,
		);
	}
}

// 가장 길 때의 log 길이 (칸 수)
export const MAX_LOG = Math.max(
	...Object.values(SIM.cells).flatMap((l) => l.map((c) => c.k + 1)),
);

// 숫자로 끝나는 말 뒤의 조사를 고른다 (숫자를 SIM 에서 읽으므로 조사도 값에 맞춘다).
// 받침: 0 영 · 1 일 · 3 삼 · 6 육 · 7 칠 · 8 팔 은 있고, 2 이 · 4 사 · 5 오 · 9 구 는 없다. "로" 는 ㄹ 받침 뒤에도 "로" 다
const FINAL = { 0: "ㅇ", 1: "ㄹ", 3: "ㅁ", 6: "ㄱ", 7: "ㄹ", 8: "ㄹ" };
const finalOf = (x) => FINAL[String(x).slice(-1)] ?? "";
const josa = (x, withFinal, without) => (finalOf(x) ? withFinal : without);
const ro = (x) => (finalOf(x) && finalOf(x) !== "ㄹ" ? "으로" : "로");

const n = (x) => `<em>${x}</em>`;
const em = (cls, x) => `<em class="${cls}">${x}</em>`;
const list = (ids) => ids.join(" · ");
const slow = CAST.slow;
const firstLeo = E.append[CAST.first].offset + 1;
const lostOffset = E.lost.offset;
// 새 leader 의 log 에서 옛 epoch 가 차지한 마지막 offset
const keptUpTo = E.truncate.endOffset - 1;
// 약자 풀이를 넣어 세 줄이 된 자막은 문장 경계에서 둘로 나눴다. 뒤 자막이 시작하는 시각 (CUT 은 그대로 둔다)
const SPLIT = {
	// 01: ISR 칸이 강조되는 시각 (stage.js 의 TL.isrIn)
	isr: CUT.leader + 2.7,
};

// 자막. 다음 자막이 시작할 때까지 보인다. 숫자는 SIM 에서 읽는다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `Kafka 는 partition 하나를 여러 broker 에 ${em("cyan", "복제")}한다. broker 하나가 ${em("red", "죽어도")} 메시지를 잃지 않기 위해서다.`,
	},
	{
		start: CUT.leader,
		html: `replica 하나가 ${n("leader")} 로 쓰기를 받는다.`,
	},
	{
		start: SPLIT.isr,
		html: `leader 를 따라잡고 있는 replica 의 집합이 <span class="krep-nowrap">${em("green", "ISR")}(In-Sync Replicas)</span> 이다.`,
	},
	{
		start: S.write + 0.1,
		html: `producer 가 보낸 ${em("blue", CAST.first)} ${josa(CAST.first, "을", "를")} leader 가 log 끝에 붙인다. ${em("yellow", "log end offset")} 이 ${firstLeo} ${josa(firstLeo, "이", "가")} 된다.`,
	},
	{
		start: CUT.pull,
		html: `leader 가 밀어 보내지 않는다. follower 가 ${em("cyan", "Fetch")} 로 당겨 간다.`,
	},
	{
		start: CUT.report,
		html: `다음 Fetch 의 offset 이 받은 곳을 알린다. ISR 전원이 받으면 ${em("green", "high watermark")} 가 ${E.hwFirst.to} ${ro(E.hwFirst.to)} 간다.`,
	},
	{
		start: CUT.commit,
		html: `high watermark 앞은 ${em("green", "commit")} 된 메시지다. consumer 는 여기까지만 읽는다.`,
	},
	{
		start: S.isr + 0.1,
		html: `broker ${slow} 의 Fetch 가 ${em("yellow", "멈췄다")}. ISR 에 있는 동안은 새&nbsp;메시지가 commit 되지 못한다.`,
	},
	{
		start: CUT.lag,
		html: `${em("yellow", "replica.lag.time.max.ms")} (기본 30초) 동안 따라잡지&nbsp;못하면 leader 가 ISR 에서 ${em("red", "뺀다")}.`,
	},
	{
		start: CUT.shrunk,
		html: `남은 ISR 은 모두 받았다. ${em("green", "high watermark")} 가 ${E.hwShrink.to} ${ro(E.hwShrink.to)} 가고 producer 가 응답을 받는다.`,
	},
	{
		start: CUT.rejoin,
		html: `broker ${slow} ${josa(slow, "이", "가")} 다시 당겨 가 high watermark 까지 따라잡으면 ${em("green", "ISR 로 돌아온다")}.`,
	},
	{
		start: S.acks + 0.1,
		html: `producer 는 ${n("acks")} 로 언제 성공으로 볼지 고른다. 기본값&nbsp;all 은 ISR 전원이 받은 뒤 응답한다.`,
	},
	{
		start: CUT.acks1,
		html: `${n("acks=1")} 은 leader 가 자기 log 에 쓰면 바로 응답한다. follower 는 ${em("yellow", "아직")} ${CAST.lost} ${josa(CAST.lost, "을", "를")} 받지 못했다.`,
	},
	{
		start: S.fail + 0.1,
		html: `그때 leader 가 ${em("red", "죽었다")}. 성공 응답까지 받은 ${CAST.lost} ${josa(CAST.lost, "은", "는")} 죽은&nbsp;broker 의 log 에만 있다.`,
	},
	{
		start: CUT.elect,
		html: `controller 가 ISR 안에서 새 ${n("leader")} 를 고르고 leader&nbsp;epoch 를 ${E.elect.leaderEpoch} ${ro(E.elect.leaderEpoch)} 올린다.`,
	},
	{
		start: CUT.lost,
		html: `새 leader 에는 ${CAST.lost} ${josa(CAST.lost, "이", "가")} 없다. acks=1 은 응답받은&nbsp;메시지도 이렇게 ${em("red", "잃을 수 있다")}.`,
	},
	{
		start: S.back + 0.1,
		html: `새 leader 는 ${n(`epoch ${E.leader2.epoch}`)} ${ro(E.leader2.epoch)} 쓰기를 잇는다. offset ${lostOffset} 에는 이제 ${CAST.next} ${josa(CAST.next, "이", "가")} 있다.`,
	},
	{
		start: CUT.truncate,
		html: `옛 leader 가 follower 로 돌아와 ${CAST.lost} ${josa(CAST.lost, "을", "를")} ${em("red", "잘라 낸다")}. 새&nbsp;leader 의 log 에서 epoch ${E.truncate.epoch} ${josa(E.truncate.epoch, "은", "는")} offset ${keptUpTo} 까지다.`,
	},
	{
		start: CUT.caughtUp,
		html: `그리고 ${CAST.next} ${josa(CAST.next, "을", "를")} 받아 따라잡으면 ISR 로 돌아온다. 세&nbsp;replica 의 log 가 다시 ${em("green", "같아졌다")}.`,
	},
	{
		start: S.recap + 0.1,
		html: `ISR 전원이 받은 메시지만 ${em("green", "commit")} 된다. ISR 이 하나라도 살아 있으면 그 메시지는 남는다.`,
	},
	{
		start: CUT.quorum,
		html: `KRaft 의 metadata log 는 과반이 기준이었다. 일반&nbsp;partition 은 과반이 아니라 ${em("green", "ISR")} 이 기준이다.`,
	},
].map((c, i, all) => ({
	...c,
	// 마지막 자막은 end 를 duration 뒤로 두어 끝 화면(t = duration)에도 남게 한다
	end: i + 1 < all.length ? all[i + 1].start : DURATION + 1,
}));
// 단계 경계에서는 앞 자막이 단계 끝에 맞춰 사라지고 새 자막이 0.1초 뒤에 뜬다
for (const c of CAPTIONS) {
	const step = STEPS.find((s) => Math.abs(s.start + 0.1 - c.end) < 1e-6);
	if (step) c.end = step.start;
}

// side 의 설정 (일부). 줄 번호는 강조에 쓴다.
// 명령 옵션은 Kafka 4.4.0 의 tools/.../TopicCommand.java, 설정 이름 · 기본값은 ReplicationConfigs.java ·
// LogConfig.java · ProducerConfig.java 에서 확인했다 (replica.lag.time.max.ms 30000,
// unclean.leader.election.enable false, acks all).
// min.insync.replicas 는 ISR 의 크기를 지켜 주는 값이 아니라, acks=all 쓰기가 성공하려면 ISR 에 있어야 하는
// replica 수다 (clients/.../TopicConfig.java 의 MIN_IN_SYNC_REPLICAS_DOC). 첫 줄의 주석은 그 뜻으로 적는다.
// 첫 줄이 가장 긴 줄이다: 코드 창 오른쪽 띠가 32px 를 넘지 않도록 이 길이로 맞췄다 (stage.js 의 sideWidth)
export const CONFIG = [
	`# replica ${REPLICAS.length}개, acks=all 은 ISR ${SCRIPT.minIsr}개부터 받는다`,
	`kafka-topics.sh --create --topic ${SCRIPT.topic} \\`,
	"  --bootstrap-server broker1:9092 \\",
	`  --partitions 1 --replication-factor ${REPLICAS.length} \\`,
	`  --config min.insync.replicas=${SCRIPT.minIsr}`,
	"",
	"# broker 설정 (아래 둘은 기본값)",
	"replica.lag.time.max.ms=30000",
	"unclean.leader.election.enable=false",
	"",
	"# producer A 설정 (acks 의 기본값은 all)",
	`acks=${PRODUCERS.A}`,
	"# producer B 설정",
	`acks=${PRODUCERS.B}`,
];
export const CONFIG_LINE = {
	replicas: 3,
	minIsr: 4,
	lagTime: 7,
	unclean: 8,
	acksAll: 11,
	acks1: 13,
};

// 04 · 05 의 acks 표. ProducerConfig.java 의 acks 설명(ACKS_DOC)을 줄인 것이다
export const ACKS = [
	{
		key: "0",
		name: "acks=0",
		when: "응답을 기다리지 않는다",
		risk: "broker 가 받았는지 모른다",
	},
	{
		key: "1",
		name: "acks=1",
		when: "leader 가 log 에 쓰면 응답",
		risk: "leader 가 죽으면 잃을 수 있다",
	},
	{
		key: "all",
		name: "acks=all",
		when: "ISR 전원이 받으면 응답 (기본값)",
		risk: "ISR 하나만 살아 있어도 남는다",
	},
];

// 그림 아래에 덧붙이는 말: [시작 시각, 두 줄 또는 세 줄]. 04 · 05 에는 이 자리에 acks 표가 온다.
// 03 의 셋째 줄: ISR 이 min.insync.replicas 아래면 leader 는 high watermark 도 올리지 않는다 (3.7.0 부터.
// core/.../cluster/Partition.scala 의 maybeIncrementLeaderHW 가 isUnderMinIsr 이면 바로 false 를 돌려준다)
export const NOTES = [
	[
		0,
		[
			"화면의 시간은 실제와 다르다. timeout 은 줄였고 Fetch 는 일부만 그렸다.",
			"controller (KRaft(Kafka Raft) 편의 active controller) 가 leader · ISR 을 기록한다.",
		],
	],
	[
		S.write,
		[
			"consumer 는 commit 된 메시지를 곧바로 읽는다고 보았다. Fetch 는 일부만 그렸다.",
			"follower 는 high watermark 를 다음 Fetch 응답에서 듣는다 (leader 보다 늦다).",
		],
	],
	[
		S.isr,
		[
			"ISR 검사는 replica.lag.time.max.ms 의 절반(15초)마다 돈다. 화면의 시간은 줄였다.",
			`ISR 이 min.insync.replicas(${SCRIPT.minIsr}) 아래로 줄면 leader 는 acks=all 쓰기를 거절한다.`,
			"그동안 high watermark 도 멈춰 consumer 는 새 메시지를 읽지 못한다 (3.7 부터).",
		],
	],
	[
		S.back,
		[
			"잘라 낼 곳은 leader epoch 로 정한다 (KIP-101, Kafka Improvement Proposal).",
			"예전에는 high watermark 로 잘랐다.",
			"4.1 부터 새 cluster 가 쓰는 Eligible Leader Replicas (KIP-966) 는 그리지 않았다.",
		],
	],
];

// 07 의 정리. 한 줄은 40px 글자로 main 폭(1144px) 안에 들어가야 한다
export const RECAP = [
	{
		title: "잃지 않으려면",
		mark: "+",
		tone: "good",
		items: [
			`acks=all 에 min.insync.replicas=${SCRIPT.minIsr} 를 둔다`,
			// unclean.leader.election.enable=false 의 뜻. "ISR 밖에서 뽑지 않는다" 고 적지 않는다:
			// ELR (4.1 부터 새 cluster 의 기본) 은 ISR 이 비면 commit 을 다 가진 ISR 밖 replica 를 뽑는다
			"commit 을 다 가진 것만 leader 로 뽑는다 (기본값)",
		],
	},
	{
		title: "KRaft metadata log 와 다른 점",
		mark: "·",
		tone: "info",
		items: [
			"과반이 아니라 ISR 전원이 받아야 commit 된다",
			"leader 를 투표 없이 controller 가 고른다",
		],
	},
	{
		title: "주의할 점",
		mark: "−",
		tone: "bad",
		items: [
			"acks=1 은 응답받은 메시지도 잃을 수 있다",
			`ISR 이 ${SCRIPT.minIsr}개 아래면 acks=all 쓰기를 거절한다`,
		],
	},
];

// ───────── producer 이름표 · consumer ─────────

// t 에 이름표에 나온 producer 가 기다리는 응답 수와 마지막으로 응답받은 메시지 (이름표에 나온 뒤에 보낸 것만)
export function producerStateAt(t) {
	const p = producerAt(t);
	const mine = SIM.sends.filter(
		(s) => s.name === p.name && s.sentAt >= p.since && s.sentAt <= t,
	);
	const waiting = mine.filter(
		(s) => s.acks !== "0" && !(s.ackAt != null && s.ackAt <= t),
	);
	const acked = mine.filter((s) => s.ackAt != null && s.ackAt <= t);
	return {
		...p,
		waiting: waiting.length,
		acked: acked.length ? acked[acked.length - 1].msg : null,
	};
}
// consumer 가 읽을 수 있는 메시지 (leader 의 high watermark 가 넘어간 것)
export const consumerAt = (t) => SIM.readable.filter((r) => r.t <= t);

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 기다림 yellow · leader 가 됨 accent · 밖에서 온 쓰기 blue · Fetch 로 받은 record cyan ·
// commit · 응답 · ISR 복귀 green · 죽음 · 제외 · 잃음 · 잘라 냄 red. 그 밖(record 를 붙임, 재시작)은 회색 점이다
const pname = (msg) => `producer ${sendOf(msg).name}`;
const produced = (msgs) => {
	const e = E.produce[msgs[0]];
	return {
		t: e.t,
		tone: "blue",
		title: `produce  ${list(msgs)} → broker ${e.to}`,
		detail: `${pname(msgs[0])} · acks=${e.acks}`,
	};
};
const appended = (msgs) => {
	const last = E.append[msgs[msgs.length - 1]];
	const st = SIM.stateAt(last.node, last.t);
	const offsets = msgs.map((m) => E.append[m].offset);
	return {
		t: last.t,
		title: `append  offset ${list(offsets)}`,
		detail:
			msgs.length > 1
				? `${list(msgs)} · high watermark ${st.hw} 그대로`
				: `${msgs[0]} · leader epoch ${last.epoch} · log end offset ${st.leo}`,
	};
};
const acked = (msgs, detail) => {
	const last = E.ack[msgs[msgs.length - 1]];
	return {
		t: last.t,
		tone: "good",
		title: `ack  ${list(msgs)} → ${pname(msgs[0])}`,
		detail,
	};
};
const pulled = (e) => ({
	t: e.t,
	tone: "cyan",
	title: `Fetch  ${e.node} → ${e.from} · fetchOffset ${e.fetchOffset}`,
	detail: `record ${e.offsets.length}개 받음 · ${list(e.msgs)}`,
});
const hwEntry = (e) => ({
	t: e.t,
	tone: "good",
	title: `high watermark  ${e.from} → ${e.to}`,
	detail: `ISR ${list(e.isr)} 모두 offset ${e.to - 1} 까지 받음`,
});
const isrEntry = (e, detail) => ({
	t: e.t,
	tone: e.kind === "shrink" ? "bad" : "good",
	title: `ISR  ${list(e.from)} → ${list(e.to)}`,
	detail,
});
const committed = (offset) =>
	`acks=all · offset ${offset} ${josa(offset, "이", "가")} commit 된 뒤`;
const firstPulls = ev(
	"fetchData",
	(e) => e.offsets.includes(E.append[CAST.first].offset) && e.t < S.isr,
);
const heldPull = need(
	ev(
		"fetchData",
		(e) => e.node !== slow && e.offsets.length && e.t > E.stall.t,
	)[0],
	"멈춘 동안 다른 follower 의 Fetch",
);
const finalCtrl = SIM.ctrlAt(DURATION);
// 화면에 알린 잃은 메시지 수 (LOST_AT 부터 센다)
const lostCount = (t) => Object.values(LOST_AT).filter((at) => at <= t).length;

export const LOG_ENTRIES = [
	// 02: 쓰기 하나가 commit 되기까지
	produced([CAST.first]),
	appended([CAST.first]),
	...firstPulls.map(pulled),
	hwEntry(E.hwFirst),
	acked([CAST.first], committed(E.ack[CAST.first].offset)),
	// 03: follower 하나가 멈추고, ISR 에서 빠지고, 돌아온다
	{
		t: E.stall.t,
		tone: "yellow",
		title: `Fetch 멈춤  broker ${slow}`,
		detail: `log end offset ${E.stall.leo} · 아직 ISR 에 있다`,
	},
	produced(CAST.held),
	appended(CAST.held),
	pulled(heldPull),
	{
		t: E.alterShrink.t,
		tone: "yellow",
		title: `AlterPartition  ${E.alterShrink.node} → controller`,
		detail: `ISR ${list(E.alterShrink.from)} → ${list(E.alterShrink.to)} 요청`,
	},
	isrEntry(
		E.shrink,
		`broker ${list(E.shrink.replicas)} 제외 · leader epoch ${E.shrink.leaderEpoch} 그대로`,
	),
	hwEntry(E.hwShrink),
	acked(CAST.held, `acks=all · offset ${E.hwShrink.to - 1} 까지 commit 된 뒤`),
	pulled(E.slowPull),
	isrEntry(
		E.expandSlow,
		`broker ${slow} ${josa(slow, "이", "가")} high watermark ${E.slowPull.hw} 까지 따라잡음`,
	),
	// 04: acks=1 쓰기
	produced([CAST.lost]),
	appended([CAST.lost]),
	acked([CAST.lost], "acks=1 · follower 는 아직 받지 못함"),
	// 05: leader 가 죽고 controller 가 새 leader 를 고른다
	{
		t: E.crash.t,
		tone: "bad",
		title: `down  broker ${E.crash.node}`,
		detail: `leader · leader epoch ${E.crash.epoch} · 응답 없음`,
	},
	{
		t: E.noReply.t,
		tone: "bad",
		title: `Fetch  ${E.noReply.from} → ${E.noReply.to}`,
		detail: "응답 없음",
	},
	{
		t: E.elect.t,
		tone: "accent",
		title: `leader  broker ${E.elect.from} → broker ${E.elect.leader}`,
		detail: `leader epoch ${E.elect.leaderEpoch - 1} → ${E.elect.leaderEpoch} · ISR ${list(E.elect.isr)}`,
	},
	{
		t: LOST_AT[E.lost.msg],
		tone: "bad",
		title: `lost  ${E.lost.msg} · offset ${E.lost.offset}`,
		detail: "응답은 받았지만 새 leader 의 log 에 없다",
	},
	// 06: 새 leader 에 쓰고, 옛 leader 가 돌아와 잘라 내고 따라잡는다
	produced([CAST.next]),
	appended([CAST.next]),
	pulled(E.pullNew),
	hwEntry(E.hwNew),
	{
		t: E.restart.t,
		title: `restart  broker ${E.restart.node}`,
		detail: `디스크의 log 그대로 · log end offset ${E.restart.leo}`,
	},
	acked([CAST.next], committed(E.ack[CAST.next].offset)),
	{
		t: E.rejoin.t,
		tone: "accent",
		title: `follower  broker ${E.rejoin.node}`,
		detail: `leader ${E.rejoin.leader} · leader epoch ${E.rejoin.fromEpoch} → ${E.rejoin.epoch}`,
	},
	{
		t: E.diverge.t,
		tone: "bad",
		title: `Fetch  ${E.diverge.node} → ${E.diverge.leader} · fetchOffset ${E.diverge.fetchOffset}`,
		detail: `diverging epoch ${E.diverge.epoch} · end offset ${E.diverge.endOffset}`,
	},
	{
		t: E.truncate.t,
		tone: "bad",
		title: `truncate  broker ${E.truncate.node} → offset ${E.truncate.to}`,
		detail: `${E.truncate.removed.map((r) => `${r.msg} (epoch ${r.epoch})`).join(" · ")} 잘라 냄`,
	},
	pulled(E.catchUp),
	isrEntry(
		E.expandOld,
		`broker ${E.crash.node} ${josa(E.crash.node, "이", "가")} high watermark ${E.catchUp.hw} 까지 따라잡음`,
	),
	{
		t: S.recap + 0.9,
		tone: "good",
		title: "Done",
		detail: `leader ${finalCtrl.leader} · leader epoch ${finalCtrl.leaderEpoch} · 잃은 메시지 ${lostCount(DURATION)}개`,
	},
].sort((a, b) => a.t - b.t);

// ───────── 하단 상태 줄 ─────────

// t 의 partition 요약. leader · leader epoch · ISR 은 controller 의 기록이고, log end offset · high watermark 는
// 그 leader 의 값이다 (leader 가 죽어 있는 동안은 죽기 전 값). lost 는 화면에 알린 수다 (LOST_AT)
export function partitionAt(t) {
	const c = SIM.ctrlAt(t);
	const leader = SIM.stateAt(c.leader, t);
	return {
		leader: c.leader,
		leaderAlive: leader.alive,
		leaderEpoch: c.leaderEpoch,
		isr: c.isr,
		leo: leader.leo,
		hw: leader.hw,
		lost: lostCount(t),
	};
}
const statusValues = (t) => {
	const p = partitionAt(t);
	return {
		// leader 와 leader epoch 는 함께 바뀌므로 한 항목에 적는다. 죽은 leader 는 ✗ 를 붙인다
		leader: `broker ${p.leader}${p.leaderAlive ? "" : " ✗"} · epoch ${p.leaderEpoch}`,
		isr: list(p.isr),
		leo: String(p.leo),
		hw: String(p.hw),
		lost: `${p.lost}개`,
	};
};
// 값이 바뀐 시각들 (그 순간 값이 반짝인다)
const changed = Object.fromEntries(
	Object.keys(statusValues(0)).map((k) => [k, []]),
);
{
	// 잃은 메시지 수는 사건 시각이 아니라 화면에 알리는 시각(LOST_AT)에 바뀐다
	const times = [
		...new Set([...SIM.events.map((e) => e.t), ...Object.values(LOST_AT)]),
	].sort((a, b) => a - b);
	let prev = statusValues(0);
	for (const t of times) {
		const cur = statusValues(t);
		for (const k of Object.keys(cur))
			if (cur[k] !== prev[k]) changed[k].push(t);
		prev = cur;
	}
}

export function statusAt(t) {
	const p = partitionAt(t);
	const v = statusValues(t);
	return [
		{
			label: "leader",
			value: v.leader,
			tone: p.leaderAlive ? "accent" : "bad",
			changedAt: changed.leader,
		},
		{ label: "ISR", value: v.isr, tone: "good", changedAt: changed.isr },
		{ label: "log end offset", value: v.leo, changedAt: changed.leo },
		{
			label: "high watermark",
			value: v.hw,
			tone: "good",
			changedAt: changed.hw,
		},
		{
			label: "잃은 메시지",
			value: v.lost,
			tone: p.lost ? "bad" : undefined,
			changedAt: changed.lost,
		},
	];
}
