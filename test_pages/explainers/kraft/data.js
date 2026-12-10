/*
 * KRaft 편의 시나리오. 시뮬레이션에 넣는 script(누가 언제 Fetch 를 보내고, 언제 죽고 돌아오는지)와
 * 그 결과에서 뽑은 단계 · 자막 · 로그 · 상태 줄 값을 둔다. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 화면 · 자막 · 로그 · 상태 줄의 숫자(epoch, offset, high watermark, 표 수)는 여기서 손으로 적지 않고
 * 전부 SIM(model.js 의 결과)에서 읽는다.
 */
import { MAJORITY, OBSERVERS, simulate, VOTERS } from "./model.js";

export const DURATION = 94.2;

export const STEPS = [
	{
		id: "why",
		label: "01",
		title: "ZooKeeper 에서 KRaft 로",
		start: 0,
		end: 11.6,
		poster: 10.4,
	},
	{
		id: "elect",
		label: "02",
		title: "leader 를 뽑는다",
		start: 11.6,
		end: 31,
		poster: 30.8,
	},
	{
		id: "replicate",
		label: "03",
		title: "log 를 복제하고 commit 한다",
		start: 31,
		end: 49.2,
		poster: 48.6,
	},
	{
		id: "broker",
		label: "04",
		title: "broker 가 따라간다",
		start: 49.2,
		end: 58,
		poster: 57.6,
	},
	{
		id: "failover",
		label: "05",
		title: "leader 가 죽으면",
		start: 58,
		end: 81.5,
		poster: 81.2,
	},
	{
		id: "recap",
		label: "06",
		title: "얻는 것과 주의할 점",
		start: 81.5,
		end: DURATION,
		poster: 88.5,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 단계 안에서 자막이 바뀌는 시각(초). 자막마다 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)을 채우도록 잡았고,
// 아래 대본의 gate · Fetch 시각을 여기에 맞춘다. 시뮬레이션이 정하는 시각(candidate 가 되는 순간, broker 가
// 적용하는 순간)은 대본을 돌린 뒤 이 값과 같은지 확인한다
export const CUT = {
	quorum: 6,
	candidate: 16.3,
	majority: 20.9,
	begin: 25.4,
	pull: 35.6,
	ack: 39.4,
	commit: 44.3,
	apply: 53.4,
	election: 63.1,
	newLeader: 67.8,
	kept: 71.9,
	rejoin: 76.5,
	raft: 86.2,
	limit: 90.5,
};

// 시뮬레이션에 넣는 대본. 시각은 화면 시간(초)이고 자막에 맞춰 골랐다
export const SCRIPT = {
	// KIP-595 의 번호. 이 seed 에서 controller 2 의 선거 timeout 이 가장 짧다
	seed: 595,
	// 선거 timeout 은 electionBase × [1, 2) 에서 seed 로 고른다. controller 2 의 timeout 이 3.4초가 되는 값이다.
	// 화면 시간이고 실제 값과 비례하지 않는다 (실제 기본값은 server 설정의 election.timeout.ms 1초)
	electionBase: 3.237,
	// follower 가 Fetch 응답 없이 이만큼 지나면 선거를 연다 (화면 시간. 실제 기본값은 fetch.timeout.ms 2초)
	fetchTimeout: 12,
	boot: 12.9,
	until: S.recap + 0.4,
	flight: { vote: 0.7, begin: 0.7, fetch: 0.6, request: 0.8 },
	think: 0.2,
	stagger: 0.2,
	gates: {
		voteSend: [CUT.candidate + 0.4, CUT.election + 0.4],
		voteReply: [CUT.majority + 0.2, CUT.newLeader + 0.2],
		leaderAppend: [22.8, 69.4],
		beginSend: [CUT.begin + 0.2, 69.9],
		beginResend: [77.4],
	},
	fetches: [
		// 02: follower 가 log 를 당겨 가기 시작한다. broker 도 같은 log 를 가져간다.
		// broker 의 첫 Fetch 는 epoch 0 이라 record 대신 지금 leader · epoch 를 듣고, 다음 Fetch 에서 record 를 받는다
		[26.5, 1],
		[26.7, 3],
		[26.9, 4],
		[27.1, 5],
		[28.1, 1],
		[28.3, 3],
		[28.5, 4],
		[28.7, 5],
		// 03: record 를 가져가고, 다음 Fetch 로 어디까지 받았는지 알린다
		[35.8, 1],
		[37, 3],
		[39.9, 1],
		[41.9, 3],
		[46.2, 1],
		// 04: broker 가 같은 record 를 가져간다 (그 사이에도 follower 의 Fetch 는 이어진다)
		[49.7, 3],
		[52, 4],
		[52.4, 5],
		[55.4, 1],
		// 05: 죽은 leader 에게 보낸 Fetch 는 응답이 없다
		[59, 1],
		[59.5, 4],
		[60, 3],
		[60.5, 5],
		// 05: 새 leader 에게서 다시 당겨 간다. broker 는 옛 epoch 로 물었다가 새 leader · epoch 를 듣고 다시 보낸다
		[72.3, 1],
		[72.8, 4],
		[73.1, 5],
		[73.9, 1],
		[74.6, 4],
		[75, 5],
		[78.8, 2],
	],
	requests: [
		{ t: 31.9, name: "CreateTopics", topic: "orders", replicas: [4, 5] },
	],
	crashes: [{ t: 58.3, node: 2 }],
	restarts: [{ t: 76.7, node: 2 }],
};

export const SIM = simulate(SCRIPT);

const ev = (type, test = () => true) =>
	SIM.events.filter((e) => e.type === type && test(e));
const need = (e, what) => {
	if (!e)
		throw new Error(`시나리오에 ${what} 이(가) 없다. script 를 고쳐야 한다`);
	return e;
};

// 장면이 기대는 사건들. 자막 · 로그 · 강조가 이 값을 읽는다
const leaders = ev("leader");
const candidates = ev("candidate");
const hws = ev("hw");
export const E = {
	boot: need(ev("boot")[0], "boot"),
	cand1: need(candidates[0], "첫 candidate"),
	vote1: need(ev("voteSend")[0], "첫 Vote"),
	leader1: need(leaders[0], "첫 leader"),
	begin1: need(ev("beginSend")[0], "첫 BeginQuorumEpoch"),
	request: need(ev("request")[0], "CreateTopics"),
	crash: need(ev("crash")[0], "crash"),
	cand2: need(candidates[1], "둘째 candidate"),
	vote2: need(ev("voteSend")[1], "둘째 Vote"),
	leader2: need(leaders[1], "둘째 leader"),
	begin2: need(ev("beginSend")[1], "둘째 BeginQuorumEpoch"),
	restart: need(ev("restart")[0], "restart"),
};
// leader 가 붙인 record 묶음: 첫 leader 의 LeaderChange, topic 요청, 새 leader 의 LeaderChange
const appends = ev("append");
E.lc1 = need(
	appends.find((a) => a.by === "leader" && a.node === E.leader1.node),
	"첫 LeaderChange",
);
E.create = need(
	appends.find((a) => a.by === "request"),
	"topic record",
);
E.lc2 = need(
	appends.find((a) => a.by === "leader" && a.node === E.leader2.node),
	"둘째 LeaderChange",
);
// high watermark 가 앞으로 간 순간들 (leader 에서)
E.hwLc1 = need(hws[0], "첫 high watermark");
E.hwCreate = need(
	hws.find((h) => h.to > E.create.offsets[E.create.offsets.length - 1]),
	"topic commit",
);
E.hwLc2 = need(
	hws.find((h) => h.node === E.leader2.node),
	"새 leader 의 high watermark",
);
// follower 가 topic record 를 받은 순간, broker 가 적용한 순간
E.pull = need(
	ev("fetchData", (e) => e.offsets.includes(E.create.offsets[0]))[0],
	"follower 의 Fetch",
);
E.applies = ev("apply");
need(E.applies[0], "broker 의 적용");
E.rejoin = need(
	ev("follower", (e) => e.node === E.crash.node && e.t > E.restart.t)[0],
	"옛 leader 의 follower 전환",
);
E.catchUp = need(
	ev("fetchData", (e) => e.node === E.crash.node && e.t > E.restart.t)[0],
	"옛 leader 의 Fetch",
);
E.lost = ev("lost");
// broker 가 낮은 epoch 로 Fetch 했다가 record 대신 지금 leader · epoch 를 들은 순간. leader 가 바뀔 때마다 있다
E.told1 = need(
	ev("redirect", (e) => e.fenced && e.t > E.leader1.t)[0],
	"broker 가 첫 leader 를 듣는 응답",
);
E.told2 = need(
	ev("redirect", (e) => e.fenced && e.t > E.leader2.t)[0],
	"broker 가 새 leader 를 듣는 응답",
);

// 이 편의 그림 · 자막은 아래 배역을 전제로 썼다. seed 나 script 를 바꿔 배역이 달라지면 바로 알린다
export const CAST = {
	leader1: E.leader1.node,
	leader2: E.leader2.node,
	voters: VOTERS,
	brokers: OBSERVERS,
	majority: MAJORITY,
	topic: SCRIPT.requests[0].topic,
};
if (E.crash.node !== CAST.leader1 || !E.crash.wasLeader) {
	throw new Error("죽는 node 는 첫 leader 여야 한다");
}
if (CAST.leader2 === CAST.leader1) {
	throw new Error("새 leader 는 다른 controller 여야 한다");
}

// 가장 길 때의 log 길이 (칸 수)
export const MAX_LOG = Math.max(
	...Object.values(SIM.logs).map((l) => l.length),
);

const n = (x) => `<em>${x}</em>`;
const em = (cls, x) => `<em class="${cls}">${x}</em>`;
const c1 = CAST.leader1;
const c2 = CAST.leader2;
const topicOffsets = E.create.offsets;

// 자막 시각이 기대는 사건이 그 시각에 일어나는지 확인한다. 어긋나면 자막이 화면과 따로 논다
for (const [name, at, e] of [
	["candidate", CUT.candidate, E.cand1],
	["apply", CUT.apply, E.applies[0]],
	["election", CUT.election, E.cand2],
]) {
	if (Math.abs(e.t - at) > 1e-6) {
		throw new Error(
			`CUT.${name} 은 ${at} 인데 그 사건은 ${e.t} 에 일어난다. 대본이나 CUT 을 고쳐야 한다`,
		);
	}
}

// 자막. 다음 자막이 시작할 때까지 보인다. 숫자는 SIM 에서 읽는다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `Kafka 는 topic · partition 같은 cluster&nbsp;${em("cyan", "metadata")}&nbsp;를 예전에는 ZooKeeper 에 두었다.`,
	},
	{
		start: CUT.quorum,
		html: `KRaft(Kafka Raft) 에서는 ${n("controller quorum")}&nbsp;이 그&nbsp;metadata 를 Raft 로 직접 관리한다.`,
	},
	{
		start: S.elect + 0.1,
		html: `처음에는 leader 가 없다. 이 예시에서는 controller&nbsp;${c1}&nbsp;의 ${em("yellow", "timeout")}&nbsp;이 먼저 끝난다.`,
	},
	{
		start: CUT.candidate,
		html: `controller ${c1} 는 ${em("yellow", "candidate")}&nbsp;가 되어 epoch 를 ${E.cand1.epoch} 로 올리고 Vote 를 요청한다.`,
	},
	{
		start: CUT.majority,
		html: `voter ${VOTERS.length}대 중 과반인 ${MAJORITY}표를 얻으면 ${n("leader")}, 곧 active&nbsp;controller 가 된다.`,
	},
	{
		start: CUT.begin,
		html: `leader 는 BeginQuorumEpoch 로 자신을 알린다. 나머지는 follower 가 되어 ${em("cyan", "Fetch")}&nbsp;를 시작한다.`,
	},
	{
		start: S.replicate + 0.1,
		html: `topic 을 만드는 요청이 오면 leader 가 metadata log 끝에 ${em("blue", "record")}&nbsp;를 붙인다.`,
	},
	{
		start: CUT.pull,
		html: `leader 가 밀어 보내지 않는다. follower 가 ${em("cyan", "Fetch")}&nbsp;로 당겨 간다.`,
	},
	{
		start: CUT.ack,
		html: `다음 Fetch 의 offset 이 받은 곳을 알린다. 과반이 받으면 ${em("green", "high watermark")}&nbsp;가 ${E.hwCreate.to} 으로 간다.`,
	},
	{
		start: CUT.commit,
		html: `high watermark 앞의 record 는 ${em("green", "commit")}&nbsp;된 것이다. 과반이 갖고 있어 사라지지 않는다.`,
	},
	{
		start: S.broker + 0.1,
		html: `broker 는 투표하지 않는 ${n("observer")}&nbsp;다. 같은 log 를 Fetch 로 당겨 간다.`,
	},
	{
		start: CUT.apply,
		html: `commit 된 record 까지 적용해 자기 metadata 를 맞춘다. 이제 ${em("green", CAST.topic)}&nbsp;를 안다.`,
	},
	{
		start: S.failover + 0.1,
		html: `active controller 가 ${em("red", "죽었다")}. follower 와 broker 의 Fetch 에 응답이 없다.`,
	},
	{
		start: CUT.election,
		html: `이 예시에서는 controller ${c2} 의 ${em("yellow", "fetch timeout")}&nbsp;이 먼저 끝나 epoch 를 ${E.cand2.epoch} 로 올린다.`,
	},
	{
		start: CUT.newLeader,
		html: `남은 ${MAJORITY}대가 과반이다. controller ${c2} 이 epoch ${E.leader2.epoch} 의 새&nbsp;${n("leader")}&nbsp;가 된다.`,
	},
	{
		start: CUT.kept,
		html: `${em("green", "commit 된 record")}&nbsp;는 그대로다. broker 도 새&nbsp;leader&nbsp;를 찾아 Fetch 를 잇는다.`,
	},
	{
		start: CUT.rejoin,
		html: `옛 leader 가 돌아와도 epoch ${E.crash.epoch} 은 낮다. epoch ${E.rejoin.epoch} 의 ${n("follower")}&nbsp;가 되어 log 를 따라간다.`,
	},
	{
		start: S.recap + 0.1,
		html: `ZooKeeper 가 없어 운영이 단순해진다. 새 leader 는 상태를 다시 읽어 오지 않고 ${em("green", "이어받는다")}.`,
	},
	{
		start: CUT.raft,
		html: `표준 Raft 와 달리 leader 가 밀지 않고 follower 가 당겨 가는 ${em("cyan", "pull")} 방식이다.`,
	},
	{
		start: CUT.limit,
		html: `대신 controller 과반이 죽으면 metadata&nbsp;변경은&nbsp;${em("red", "멈춘다")}.`,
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
// 이름 · 형식 · 기본값은 Apache Kafka 문서의 KRaft 운영 절과 broker 설정 표에서 확인했다.
// 지금 문서가 권하는 방식(dynamic quorum)대로 controller.quorum.bootstrap.servers 를 쓴다.
// 예전 방식(static quorum)은 controller.quorum.voters=1@c1:9093,... 로 voter 를 설정에 적는다
export const CONFIG = [
	"# controller 1 의 설정",
	"process.roles=controller",
	"node.id=1",
	"controller.quorum.bootstrap.servers=\\",
	"  c1:9093,c2:9093,c3:9093",
	"# 아래 둘은 기본값 (ms)",
	"controller.quorum.election.timeout.ms=1000",
	"controller.quorum.fetch.timeout.ms=2000",
	"",
	"# broker 4 의 설정",
	"process.roles=broker",
	"node.id=4",
	"controller.quorum.bootstrap.servers=\\",
	"  c1:9093,c2:9093,c3:9093",
];
export const CONFIG_LINE = {
	controllerRole: 1,
	quorum: [3, 4],
	electionTimeout: 6,
	fetchTimeout: 7,
	brokerRole: 10,
};

// 06 의 정리. 한 줄은 40px 글자로 main 폭(1144px) 안에 들어가야 한다
export const RECAP = [
	{
		title: "얻는 것",
		mark: "+",
		tone: "good",
		items: [
			"ZooKeeper 를 따로 운영하지 않는다",
			"새 leader 가 상태를 다시 읽어 오지 않는다",
		],
	},
	{
		title: "표준 Raft 와 다른 점",
		mark: "·",
		tone: "info",
		items: [
			"leader 가 밀지 않고 follower 가 당겨 간다 (pull)",
			"term · index 대신 epoch · offset 을 쓴다",
		],
	},
	{
		title: "주의할 점",
		mark: "−",
		tone: "bad",
		items: [
			"controller 과반이 죽으면 metadata 변경이 멈춘다",
			"4.0 부터 ZooKeeper 모드가 없다. 미리 옮겨야 한다",
		],
	},
];

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 기다림 yellow · leader 가 됨 accent · 요청 blue · Fetch 로 받은 record cyan · commit green · 실패 red.
// 그 밖(요청을 보냄, record 를 붙임)은 회색 점이다
const list = (ids) => ids.join(" · ");
const fetchDataOf = (test) => ev("fetchData", test);
const pulled = (e, extra) => ({
	t: e.t,
	tone: "cyan",
	title: `Fetch  ${e.node} → ${e.from} · fetchOffset ${e.fetchOffset}`,
	detail: `record ${e.offsets.length}개 받음 · ${extra ?? `offset ${list(e.offsets)}`}`,
});
const hwEntry = (e) => ({
	t: e.t,
	tone: "good",
	title: `high watermark  ${e.from} → ${e.to}`,
	detail: `voter ${e.acks}/${VOTERS.length} 이 offset ${e.to - 1} 까지 받음`,
});
const candEntry = (e, what) => ({
	t: e.t,
	tone: "yellow",
	title: `${what}  controller ${e.node}`,
	detail: `candidate · epoch ${e.fromEpoch} → ${e.epoch}`,
});
const voteEntry = (e) => ({
	t: e.t,
	title: `Vote  ${e.node} → ${list(e.to)}`,
	detail: `candidate ${e.candidateId} · epoch ${e.epoch}`,
});
const leaderEntry = (e) => ({
	t: e.t,
	tone: "accent",
	title: `leader  controller ${e.node}`,
	detail: `epoch ${e.epoch} · 표 ${e.votes}/${VOTERS.length} (과반)`,
});
const lcEntry = (e) => ({
	t: e.t,
	title: `append  offset ${list(e.offsets)}`,
	detail: `LeaderChangeMessage · epoch ${e.epoch}`,
});
const beginEntry = (e) => ({
	t: e.t,
	title: `BeginQuorumEpoch  ${e.node} → ${list(e.to)}`,
	detail: `leader ${e.node} · epoch ${e.epoch}`,
});
// 낮은 epoch 로 온 Fetch 에 leader 가 record 대신 돌려주는 답. 이름은 Kafka 의 오류 이름 그대로다
const toldEntry = (e) => ({
	t: e.t,
	tone: "accent",
	title: `Fetch  ${e.node} → ${e.from} · epoch ${e.requestEpoch}`,
	detail: `FENCED_LEADER_EPOCH · leader ${e.leader} · epoch ${e.epoch}`,
});
const isBroker = (id) => OBSERVERS.includes(id);
const lastApply = E.applies[E.applies.length - 1];
const firstLost = need(
	E.lost.find((l) => l.kind === "fetch"),
	"응답 없는 Fetch",
);
const finalLeader = SIM.stateAt(c2, DURATION);

export const LOG_ENTRIES = [
	candEntry(E.cand1, "election timeout"),
	voteEntry(E.vote1),
	leaderEntry(E.leader1),
	lcEntry(E.lc1),
	beginEntry(E.begin1),
	hwEntry(E.hwLc1),
	toldEntry(E.told1),
	{
		t: E.request.t,
		tone: "blue",
		title: `${E.request.name}  ${E.request.topic} → offset ${list(topicOffsets)}`,
		detail: "TopicRecord · PartitionRecord",
	},
	// 03: follower 가 topic record 를 받는다
	...fetchDataOf(
		(e) =>
			!isBroker(e.node) &&
			e.offsets.includes(topicOffsets[0]) &&
			e.t < S.broker,
	).map((e) => pulled(e)),
	hwEntry(E.hwCreate),
	// 04: broker 가 같은 record 를 받고 적용한다
	...fetchDataOf(
		(e) => isBroker(e.node) && e.offsets.includes(topicOffsets[0]),
	).map((e) => pulled(e, `high watermark ${e.hw}`)),
	{
		t: lastApply.t,
		tone: "good",
		title: `apply  broker ${list(E.applies.map((a) => a.node))}`,
		detail: `topics: ${list(lastApply.topics)}`,
	},
	// 05: leader 가 죽고, 새 leader 가 나오고, 옛 leader 가 돌아온다
	{
		t: E.crash.t,
		tone: "bad",
		title: `down  controller ${E.crash.node}`,
		detail: `leader · epoch ${E.crash.epoch} · 응답 없음`,
	},
	{
		t: firstLost.t,
		tone: "bad",
		title: `Fetch  ${firstLost.from} → ${firstLost.to}`,
		detail: "응답 없음 · fetch timeout 까지 기다린다",
	},
	candEntry(E.cand2, "fetch timeout"),
	voteEntry(E.vote2),
	leaderEntry(E.leader2),
	lcEntry(E.lc2),
	beginEntry(E.begin2),
	...fetchDataOf(
		(e) =>
			e.offsets.includes(E.lc2.offsets[0]) &&
			e.node !== E.crash.node &&
			!isBroker(e.node),
	).map((e) => pulled(e)),
	hwEntry(E.hwLc2),
	toldEntry(E.told2),
	{
		t: E.restart.t,
		title: `restart  controller ${E.restart.node}`,
		detail: `epoch ${E.restart.epoch} · 새 leader 를 아직 모른다`,
	},
	{
		t: E.rejoin.t,
		tone: "accent",
		title: `BeginQuorumEpoch  ${E.rejoin.leader} → ${E.rejoin.node}`,
		detail: `epoch ${E.rejoin.fromEpoch} → ${E.rejoin.epoch} · follower`,
	},
	pulled(E.catchUp, `high watermark ${E.catchUp.hw}`),
	{
		t: S.recap + 0.9,
		tone: "good",
		title: "Done",
		detail: `leader ${c2} · epoch ${finalLeader.epoch} · high watermark ${finalLeader.hw}`,
	},
].sort((a, b) => a.t - b.t);

// ───────── 하단 상태 줄 ─────────
const leaderAppends = appends.filter((a) => a.by);
const changed = {
	leader: [E.leader1.t, E.crash.t, E.leader2.t],
	epoch: candidates.map((c) => c.t),
	leo: leaderAppends.map((a) => a.t),
	hw: hws.map((h) => h.t),
	voter: [E.crash.t, E.restart.t],
};

// t 의 quorum 요약. 살아 있는 voter 의 상태에서 읽는다 (leader 가 없으면 남은 voter 가 아는 값)
export function quorumAt(t) {
	const alive = VOTERS.map((id) => ({ id, ...SIM.stateAt(id, t) })).filter(
		(s) => s.alive,
	);
	const leader = alive.find((s) => s.role === "leader") ?? null;
	return {
		leader: leader ? leader.id : null,
		epoch: Math.max(...alive.map((s) => s.epoch)),
		leo: Math.max(...alive.map((s) => s.leo)),
		hw: Math.max(...alive.map((s) => s.hw)),
		alive: alive.length,
	};
}

export function statusAt(t) {
	if (t < S.elect) {
		return [
			{ label: "leader", value: "-" },
			{ label: "epoch", value: "-" },
			{ label: "log end offset", value: "-" },
			{ label: "high watermark", value: "-" },
			{ label: "voter", value: `${VOTERS.length}대` },
		];
	}
	const q = quorumAt(t);
	const down = q.alive < VOTERS.length;
	return [
		{
			label: "leader",
			value: q.leader ? `controller ${q.leader}` : "없음",
			tone: q.leader ? "accent" : down ? "bad" : undefined,
			changedAt: changed.leader,
		},
		{ label: "epoch", value: String(q.epoch), changedAt: changed.epoch },
		{ label: "log end offset", value: String(q.leo), changedAt: changed.leo },
		{
			label: "high watermark",
			value: String(q.hw),
			tone: "good",
			changedAt: changed.hw,
		},
		{
			label: "voter",
			value: `${q.alive}/${VOTERS.length} 응답`,
			tone: down ? "bad" : undefined,
			changedAt: changed.voter,
		},
	];
}
