/*
 * KRaft 편의 시뮬레이션. controller(voter) 와 broker(observer) 가 주고받는 요청을 규칙대로 처리해
 * 누가 leader 가 되고, log offset · epoch · high watermark 가 어떻게 변하는지 끝까지 계산한다.
 *
 * 화면은 이 결과(nodes 의 상태 기록, msgs, events)만 조회해 그린다. DOM 을 쓰지 않으므로 bun 으로 따로
 * 돌려 검증할 수 있다. 난수는 seed 를 준 mulberry32 하나뿐이고 시계는 쓰지 않는다.
 *
 * 무엇을 따랐나 (KIP-595 "A Raft Protocol for the Metadata Quorum" 의 서술):
 * - 선거: timeout 이 끝난 voter 가 candidate 가 되어 epoch 를 1 올리고 자기에게 투표한 뒤 Vote 를 보낸다
 *   (leader 를 모르는 unattached 는 선거 timeout, follower 는 fetch timeout). voter 는 더 큰 epoch 를 알지 않고,
 *   그 epoch 에 다른 후보에게 투표하지 않았고, candidate 의 log 가 자기보다 뒤지지 않으면 표를 준다.
 *   표를 준 voter 는 leader 를 알 때까지 unattached 로 남는다 (Kafka 소스 QuorumState 의 상태 전이 주석.
 *   3.9.0 은 "Unattached transitions to: Unattached: After learning of a new election with a higher epoch or
 *   after voting", 4.0.0 은 "... or after giving a binding vote" 다. 3.9.0 의 transitionToUnattachedVotedState 도
 *   UnattachedState 를 만든다. VotedState 클래스는 3.8 까지 있고 3.9 부터 없다).
 *   과반의 표를 얻으면 leader 가 되어 LeaderChangeMessage record 를 붙이고 BeginQuorumEpoch 를 voter 에게 보낸다.
 *   voter 가 답할 때까지 다시 보내므로, 죽었다 돌아온 voter 도 새 leader 를 알게 된다.
 * - 복제: follower 와 observer 가 Fetch(FetchOffset, LastFetchedEpoch) 로 당겨 간다. leader 는 voter 의
 *   FetchOffset 으로 "어디까지 받았는지" 를 알고, 과반의 voter 가 가진 offset 까지 high watermark 를 올린다
 *   (observer 의 Fetch 는 세지 않는다. 새 leader 는 자기 epoch 의 record 가 과반에 복제된 뒤부터 올린다).
 *   high watermark 는 Fetch 응답에 실려 follower · observer 에게 전해진다.
 * - Fetch 는 보내는 쪽이 아는 epoch(CurrentLeaderEpoch)를 싣는다. 받은 쪽은 그 epoch 가 자기 epoch 보다 낮으면
 *   record 를 주지 않고 FENCED_LEADER_EPOCH 와 함께 지금 leader · epoch 를 알려 준다. 보낸 쪽은 그 epoch 로
 *   올리고 다시 Fetch 한다 (KIP-595 의 Fetch 처리 "First ensure that the leader epoch from the request is the
 *   same as the locally cached value. If not, reject". Kafka 소스 KafkaRaftClient 의 validateLeaderOnlyRequest ·
 *   buildFetchResponse 의 currentLeader · maybeHandleCommonResponse). broker 가 처음 leader 를 알 때와 leader 가
 *   바뀐 뒤에 이 한 번의 왕복이 있다.
 * - 여기서 high watermark 는 "아직 commit 되지 않은 첫 offset" 으로 센다. offset < high watermark 인 record 가
 *   commit 된 것이다.
 *
 * 무엇을 줄였나 (교육용 단순화):
 * - 시간은 화면 시간(초)이다. 실제 timeout(ms)과 비례하지 않고, 요청은 고른 몇 번만 느리게 보낸다
 *   (실제 Fetch 는 쉬지 않고 이어진다). 응답을 보내는 때는 자막에 맞춰 script.gates 로 늦춘다.
 * - Pre-Vote(KIP-996, epoch 를 올리기 전에 먼저 물어보는 단계)는 그리지 않는다. 이 모델의 선거는 3.9 의 동작과
 *   같다: 3.9.0 KafkaRaftClient.handleVoteRequest 는 candidateEpoch 가 자기 epoch 보다 크면 unattached 로 옮긴 뒤
 *   fetch timeout 이 남았는지와 상관없이 log 가 뒤지지 않은 후보에게 표를 준다. side 의 설정
 *   controller.quorum.bootstrap.servers(KIP-853, dynamic quorum)도 3.9 부터라 한 버전으로 맞는다.
 *   Pre-Vote 는 4.0.0 release 공지("KIP-996: Pre-Vote")에 들어 있고 ProspectiveState 는 4.0.0 소스부터 있다
 *   (3.9 에는 없다). 그래서 화면 각주에 "3.9 방식" · "4.0 부터는" 이라고 적는다.
 *   Pre-Vote 가 있으면 처음 선출(모두 unattached 라 Pre-Vote 를 승낙한다)은 순서가 같지만, leader 가 죽은 뒤의
 *   선거는 이 모델보다 늦게 끝난다. leader 에게서 fetch 해 온 follower 는 Pre-Vote 를 거절하므로(KIP-996 의
 *   "Nodes in Follower state": "These nodes will deny Pre-Votes if they have fetched from the leader successfully
 *   at least once". Kafka 소스 FollowerState.canGrantVote), 남은 voter 도 자기 fetch timeout 이 끝나 follower 에서
 *   벗어난 뒤에야 승낙할 수 있다. 화면의 05 각주에 밝힌다.
 * - 표를 준 voter 와 candidate 의 선거 timeout(다시 선거를 여는 backoff)은 다루지 않는다. 이 시나리오의
 *   선거는 모두 첫 번째에 끝난다 (그렇지 않으면 simulate 가 오류를 던진다).
 * - 죽었다 돌아온 옛 leader 가 안에서 어떤 상태로 시작하는지는 따지지 않고 "restarted" 로만 둔다
 *   (Kafka 소스는 leader 였던 node 를 같은 epoch 의 resigned 로 시작시킨다).
 *   더 큰 epoch 의 BeginQuorumEpoch 를 받으면 follower 가 된다는 것만 따른다.
 * - broker 등록(BrokerRegistration) · heartbeat · NoOpRecord · snapshot 은 다루지 않는다.
 * - control record 는 LeaderChangeMessage 만 둔다. dynamic quorum 의 첫 leader 는 같은 묶음에 KRaftVersionRecord 와
 *   VotersRecord 도 쓰고(Kafka 소스 LeaderState.appendStartOfEpochControlRecords), controller 가 쓰는 다른 record 도
 *   있어서 실제 offset 은 이 모델보다 크다. 화면 각주에 밝힌다.
 * - broker 는 leader 를 모르면 실제로는 bootstrap server 가운데 아무에게나 묻는다 (KafkaRaftClient 의
 *   maybeSendFetchToAnyBootstrap). 여기서는 처음에는 지금 leader 에게, leader 가 죽은 뒤에는 죽은 leader 다음
 *   voter 에게 묻는다. 어느 쪽에 묻든 위의 epoch 검사와 leader 알림은 같다.
 * - log 가 갈라지는 경우(DivergingEpoch 로 잘라 내기)는 이 시나리오에 없다. 생기면 오류를 던진다.
 */
import { mulberry32 } from "../kit/kit.js";

export const VOTERS = [1, 2, 3];
export const OBSERVERS = [4, 5];
export const NODE_IDS = [...VOTERS, ...OBSERVERS];
export const MAJORITY = Math.floor(VOTERS.length / 2) + 1;

// 부동소수 오차가 시각 비교(같은 순간에 일어난 일의 순서)를 흔들지 않게 ms 로 맞춘다
const ms = (t) => Math.round(t * 1000) / 1000;

const lastEpochOf = (log) => (log.length ? log[log.length - 1].epoch : 0);

/*
 * script:
 *   seed, electionBase(초), fetchTimeout(초), boot(초)
 *   flight: { vote, begin, fetch, request }  요청 · 응답 하나가 날아가는 시간
 *   think: Fetch 를 받은 leader 가 응답을 보내기까지
 *   gates: { voteSend, voteReply, beginSend, leaderAppend, beginResend }  각 동작을 "이 시각 이후 첫 gate" 로 미룬다
 *   stagger: 같은 gate 에서 여러 voter 가 차례로 보낼 때의 간격
 *   fetches: [[t, node]]  node 가 t 에 Fetch 를 보낸다
 *   requests: [{ t, name, topic, replicas }]  t 에 떠난 요청이 flight.request 뒤 leader 에 닿는다
 *   crashes: [{ t, node }], restarts: [{ t, node }]
 *   until: 이 시각 뒤의 일은 돌리지 않는다 (화면에 나오지 않는 구간)
 */
export function simulate(script) {
	const rand = mulberry32(script.seed);
	const nodes = {};
	const hist = {};
	const events = [];
	const msgs = [];
	const queue = [];
	let seq = 0;

	const at = (t, fn) => queue.push({ t: ms(t), seq: seq++, fn });
	const emit = (t, type, data = {}) => events.push({ t: ms(t), type, ...data });
	// kind 의 gate 중 t 이후 첫 시각. 남은 gate 가 없으면 바로 보낸다
	const gate = (kind, t) =>
		(script.gates[kind] ?? []).find((g) => g >= t - 1e-9) ?? t;

	for (const id of NODE_IDS) {
		const voter = VOTERS.includes(id);
		nodes[id] = {
			id,
			kind: voter ? "controller" : "broker",
			alive: true,
			role: voter ? "unattached" : "observer",
			epoch: 0,
			votedFor: null,
			leaderId: null,
			log: [],
			hw: 0,
			// candidate · leader 가 받은 표 (자기 표 포함)
			votes: [],
			// 선거 timeout(election) 이나 fetch timeout(fetch) 의 구간. 끝나면 candidate 가 된다
			timer: null,
			// broker 가 적용한 topic 이름 (commit 된 TopicRecord 만)
			topics: [],
			// leader 일 때: voter 마다 알려진 log 끝 offset, BeginQuorumEpoch 에 답하지 않은 voter
			ends: {},
			unacked: [],
			// broker 가 leader 를 모를 때 다음에 물어볼 voter
			probe: null,
			// 마지막 Fetch 가 응답 없이 끝났는지 (timeout 막대의 색)
			waiting: voter,
		};
		hist[id] = [];
	}
	let timerGen = 0;

	const view = (n) => ({
		alive: n.alive,
		role: n.role,
		epoch: n.epoch,
		votedFor: n.votedFor,
		leaderId: n.leaderId,
		leo: n.log.length,
		hw: n.hw,
		votes: n.votes.slice(),
		timer: n.timer ? { ...n.timer } : null,
		topics: n.topics.slice(),
		waiting: n.waiting,
	});
	const record = (t) => {
		for (const id of NODE_IDS) {
			const v = view(nodes[id]);
			const key = JSON.stringify(v);
			const last = hist[id][hist[id].length - 1];
			if (last && last.key === key) continue;
			hist[id].push({ t: ms(t), key, ...v });
		}
	};

	function setTimer(t, n, kind, length) {
		const gen = ++timerGen;
		n.timer = { from: ms(t), to: ms(t + length), kind, gen };
		at(t + length, (now) => {
			if (!n.alive || !n.timer || n.timer.gen !== gen) return;
			onTimeout(now, n);
		});
	}
	const clearTimer = (n) => {
		n.timer = null;
	};

	function send(t, from, to, kind, data, flight) {
		const msg = {
			id: msgs.length,
			kind,
			from,
			to,
			sendAt: ms(t),
			arriveAt: ms(t + flight),
			lost: false,
			data,
		};
		msgs.push(msg);
		at(msg.arriveAt, (now) => {
			if (!nodes[to].alive) {
				msg.lost = true;
				emit(now, "lost", { kind, from, to });
				onLost(msg);
				return;
			}
			deliver(now, msg);
		});
		return msg;
	}

	function append(t, n, recs, by) {
		const offsets = [];
		for (const r of recs) {
			offsets.push(n.log.length);
			n.log.push({ offset: n.log.length, epoch: n.epoch, at: ms(t), ...r });
		}
		n.ends[n.id] = n.log.length;
		emit(t, "append", { node: n.id, offsets, by, epoch: n.epoch });
	}

	// commit 된 TopicRecord 를 broker 의 metadata 에 적용한다
	function applyCommitted(t, n) {
		if (n.kind !== "broker") return;
		const topics = n.log
			.filter((r) => r.offset < n.hw && r.type === "topic")
			.map((r) => r.topic);
		if (topics.length === n.topics.length) return;
		n.topics = topics;
		emit(t, "apply", { node: n.id, topics: topics.slice(), hw: n.hw });
	}

	function onTimeout(t, n) {
		const timerKind = n.timer.kind;
		clearTimer(n);
		const fromEpoch = n.epoch;
		n.role = "candidate";
		n.epoch += 1;
		n.votedFor = n.id;
		n.leaderId = null;
		n.votes = [n.id];
		n.waiting = true;
		emit(t, "candidate", {
			node: n.id,
			epoch: n.epoch,
			fromEpoch,
			timerKind,
		});
		const epoch = n.epoch;
		const sendAt = gate("voteSend", t);
		at(sendAt, (now) => {
			if (!n.alive || n.role !== "candidate" || n.epoch !== epoch) return;
			const to = VOTERS.filter((v) => v !== n.id);
			const data = {
				epoch,
				candidateId: n.id,
				lastOffset: n.log.length,
				lastEpoch: lastEpochOf(n.log),
			};
			emit(now, "voteSend", { node: n.id, to, ...data });
			for (const v of to) send(now, n.id, v, "vote", data, script.flight.vote);
		});
	}

	function becomeLeader(t, n) {
		n.role = "leader";
		n.leaderId = n.id;
		n.waiting = false;
		n.ends = { [n.id]: n.log.length };
		n.unacked = VOTERS.filter((v) => v !== n.id);
		emit(t, "leader", { node: n.id, epoch: n.epoch, votes: n.votes.length });
		const epoch = n.epoch;
		const live = () => n.alive && n.role === "leader" && n.epoch === epoch;
		at(gate("leaderAppend", t), (now) => {
			if (!live()) return;
			append(now, n, [{ type: "leaderChange", leader: n.id }], "leader");
		});
		at(gate("beginSend", t), (now) => {
			if (!live()) return;
			const to = n.unacked.slice();
			emit(now, "beginSend", { node: n.id, to, epoch });
			for (const v of to) {
				send(now, n.id, v, "begin", { epoch }, script.flight.begin);
			}
		});
	}

	// 과반의 voter 가 가진 offset 까지 high watermark 를 올린다. 지금 epoch 의 record 가 commit 될 때부터다
	function advanceHw(t, leader, by, fetchOffset) {
		const ends = VOTERS.map((v) => leader.ends[v] ?? 0).sort((a, b) => b - a);
		const target = ends[MAJORITY - 1];
		if (target <= leader.hw) return;
		if (leader.log[target - 1].epoch !== leader.epoch) return;
		const from = leader.hw;
		leader.hw = target;
		emit(t, "hw", {
			node: leader.id,
			from,
			to: target,
			by,
			fetchOffset,
			acks: VOTERS.filter((v) => (leader.ends[v] ?? 0) >= target).length,
		});
	}

	function deliver(t, msg) {
		const n = nodes[msg.to];
		const d = msg.data;
		if (msg.kind === "vote") {
			if (d.epoch > n.epoch) {
				n.epoch = d.epoch;
				n.votedFor = null;
				n.leaderId = null;
				n.votes = [];
				n.role = "unattached";
			}
			const upToDate =
				d.lastEpoch > lastEpochOf(n.log) ||
				(d.lastEpoch === lastEpochOf(n.log) && d.lastOffset >= n.log.length);
			const granted =
				d.epoch === n.epoch &&
				n.leaderId == null &&
				(n.votedFor == null || n.votedFor === d.candidateId) &&
				upToDate;
			if (granted) {
				n.votedFor = d.candidateId;
				// 표를 준 뒤의 선거 timeout 은 다루지 않는다 (파일 머리말)
				clearTimer(n);
			}
			emit(t, granted ? "voteGrant" : "voteReject", {
				node: n.id,
				candidate: d.candidateId,
				epoch: n.epoch,
			});
			const order = VOTERS.filter((v) => v !== msg.from).indexOf(n.id);
			const replyAt = gate("voteReply", t) + order * script.stagger;
			at(replyAt, (now) => {
				if (!n.alive) return;
				send(
					now,
					n.id,
					msg.from,
					"voteReply",
					{ epoch: n.epoch, granted },
					script.flight.vote,
				);
			});
			return;
		}
		if (msg.kind === "voteReply") {
			if (d.epoch !== n.epoch || !d.granted) return;
			if (n.role !== "candidate" && n.role !== "leader") return;
			if (!n.votes.includes(msg.from)) n.votes.push(msg.from);
			emit(t, "voteCount", {
				node: n.id,
				from: msg.from,
				votes: n.votes.length,
				epoch: n.epoch,
			});
			if (n.role === "candidate" && n.votes.length >= MAJORITY) {
				becomeLeader(t, n);
			}
			return;
		}
		if (msg.kind === "begin") {
			if (d.epoch < n.epoch) return;
			const fromEpoch = n.epoch;
			const wasRole = n.role;
			if (d.epoch > n.epoch) n.votedFor = null;
			n.epoch = d.epoch;
			n.role = "follower";
			n.leaderId = msg.from;
			n.votes = [];
			n.waiting = false;
			setTimer(t, n, "fetch", script.fetchTimeout);
			emit(t, "follower", {
				node: n.id,
				leader: msg.from,
				epoch: n.epoch,
				fromEpoch,
				wasRole,
			});
			const leader = nodes[msg.from];
			leader.unacked = leader.unacked.filter((v) => v !== n.id);
			return;
		}
		if (msg.kind === "fetch") {
			let reply;
			if (d.epoch > n.epoch) {
				throw new Error(
					`node ${msg.from} 의 Fetch epoch ${d.epoch} 가 받는 쪽(${n.id})의 epoch ${n.epoch} 보다 높다. 이 시나리오는 그런 경우를 다루지 않는다`,
				);
			}
			if (d.epoch < n.epoch) {
				// FENCED_LEADER_EPOCH: 낮은 epoch 로 온 Fetch 에는 record 를 주지 않고 지금 leader · epoch 만 알린다
				reply = { fenced: true, leaderId: n.leaderId, epoch: n.epoch };
			} else if (n.role !== "leader") {
				reply = { notLeader: true, leaderId: n.leaderId, epoch: n.epoch };
			} else {
				const prev = d.fetchOffset > 0 ? n.log[d.fetchOffset - 1] : null;
				if (
					d.fetchOffset > n.log.length ||
					(prev && prev.epoch !== d.lastFetchedEpoch)
				) {
					throw new Error(
						`log 가 갈라졌다 (node ${msg.from} fetchOffset ${d.fetchOffset}). 이 시나리오는 그런 경우를 다루지 않는다`,
					);
				}
				if (VOTERS.includes(msg.from)) {
					n.ends[msg.from] = d.fetchOffset;
					advanceHw(t, n, msg.from, d.fetchOffset);
				}
				reply = {
					epoch: n.epoch,
					leaderId: n.id,
					fetchOffset: d.fetchOffset,
					records: n.log.slice(d.fetchOffset).map((r) => ({ ...r })),
					hw: n.hw,
				};
			}
			// 검증용: 이 응답이 답하는 Fetch 가 실어 온 epoch
			reply.requestEpoch = d.epoch;
			at(t + script.think, (now) => {
				if (!n.alive) return;
				send(now, n.id, msg.from, "fetchReply", reply, script.flight.fetch);
			});
			return;
		}
		if (msg.kind === "fetchReply") {
			if (d.notLeader || d.fenced) {
				// record 는 오지 않았다. 응답에 실린 지금 leader · epoch 를 받아들이고 다음 Fetch 를 그쪽으로 보낸다
				if (n.kind !== "broker") {
					throw new Error(
						`controller ${n.id} 가 Fetch 응답으로 leader 를 알게 되는 경우는 이 시나리오에 없다`,
					);
				}
				const fromEpoch = n.epoch;
				if (d.epoch >= n.epoch) {
					n.epoch = d.epoch;
					if (d.leaderId != null) {
						n.leaderId = d.leaderId;
						n.probe = null;
					}
				}
				// 그리기용: 이 응답이 leader · epoch 를 새로 알렸는지
				msg.got = { told: n.epoch > fromEpoch || d.leaderId != null };
				emit(t, "redirect", {
					node: n.id,
					from: msg.from,
					leader: d.leaderId,
					fenced: Boolean(d.fenced),
					requestEpoch: d.requestEpoch,
					fromEpoch,
					epoch: n.epoch,
				});
				return;
			}
			if (d.epoch < n.epoch) return;
			const fromEpoch = n.epoch;
			n.epoch = d.epoch;
			n.leaderId = d.leaderId;
			n.probe = null;
			n.waiting = false;
			const offsets = [];
			for (const r of d.records) {
				if (r.offset !== n.log.length) continue;
				n.log.push({ ...r, at: ms(t) });
				offsets.push(r.offset);
			}
			const hwFrom = n.hw;
			n.hw = Math.max(n.hw, Math.min(d.hw, n.log.length));
			if (n.role === "follower") setTimer(t, n, "fetch", script.fetchTimeout);
			// 그리기용: 이 응답이 record 를 실어 왔는지, high watermark 를 새로 알렸는지
			msg.got = { records: offsets.length, hwUp: n.hw > hwFrom };
			emit(t, "fetchData", {
				node: n.id,
				from: msg.from,
				fetchOffset: d.fetchOffset,
				offsets,
				hwFrom,
				hw: n.hw,
				epoch: n.epoch,
				fromEpoch,
			});
			applyCommitted(t, n);
			return;
		}
		throw new Error(`모르는 요청: ${msg.kind}`);
	}

	// 받는 쪽이 죽어 있어 응답이 오지 않는 요청
	function onLost(msg) {
		const from = nodes[msg.from];
		if (msg.kind !== "fetch" || !from.alive) return;
		from.waiting = true;
		if (from.kind === "broker") {
			// broker 는 다른 voter 에게 물어 새 leader 를 찾는다. 죽은 leader 다음 voter 부터 묻는다
			from.leaderId = null;
			from.probe = VOTERS[(VOTERS.indexOf(msg.to) + 1) % VOTERS.length];
		}
	}

	const leaderNow = () =>
		NODE_IDS.map((id) => nodes[id]).find((x) => x.alive && x.role === "leader");

	// ── script 를 큐에 넣는다
	at(script.boot, (t) => {
		emit(t, "boot");
		for (const id of VOTERS) {
			// 선거가 서로 막히지 않게 voter 마다 timeout 이 무작위로 다르다 (KIP-595). 범위 [1, 2) 배는 Kafka 소스
			// QuorumState.randomElectionTimeoutMs 의 electionTimeoutMs + random.nextInt(electionTimeoutMs) 와 같다
			setTimer(t, nodes[id], "election", script.electionBase * (1 + rand()));
		}
	});
	for (const [t, id] of script.fetches) {
		at(t, (now) => {
			const n = nodes[id];
			if (!n.alive || n.role === "leader" || n.role === "candidate") return;
			// leader 를 모르는 broker 는 처음에는 지금 leader 에게, leader 가 죽은 뒤에는 probe 에게 묻는다 (파일 머리말)
			const to =
				n.leaderId ??
				n.probe ??
				(n.kind === "broker" ? (leaderNow()?.id ?? null) : null);
			if (to == null) return;
			const data = {
				epoch: n.epoch,
				fetchOffset: n.log.length,
				lastFetchedEpoch: lastEpochOf(n.log),
			};
			emit(now, "fetchSend", { node: id, to, ...data });
			send(now, id, to, "fetch", data, script.flight.fetch);
		});
	}
	for (const req of script.requests) {
		at(req.t + script.flight.request, (now) => {
			const leader = leaderNow();
			if (!leader) throw new Error(`${req.name}: 받을 leader 가 없다`);
			emit(now, "request", { name: req.name, topic: req.topic, to: leader.id });
			append(
				now,
				leader,
				[
					{ type: "topic", topic: req.topic },
					{
						type: "partition",
						topic: req.topic,
						partition: 0,
						replicas: req.replicas.slice(),
						leader: req.replicas[0],
					},
				],
				"request",
			);
		});
	}
	for (const c of script.crashes) {
		at(c.t, (now) => {
			const n = nodes[c.node];
			n.alive = false;
			n.wasLeader = n.role === "leader";
			n.role = "down";
			n.votes = [];
			clearTimer(n);
			emit(now, "crash", {
				node: n.id,
				epoch: n.epoch,
				wasLeader: n.wasLeader,
			});
		});
	}
	for (const r of script.restarts) {
		at(r.t, (now) => {
			const n = nodes[r.node];
			n.alive = true;
			// epoch · 투표 · log 는 디스크에 남아 있다. 지금 누가 leader 인지는 다시 알아내야 한다
			n.role = "restarted";
			n.leaderId = null;
			n.waiting = true;
			emit(now, "restart", { node: n.id, epoch: n.epoch });
			// 지금 leader 는 아직 답하지 않은 voter 에게 BeginQuorumEpoch 를 다시 보낸다
			const leader = leaderNow();
			if (!leader?.unacked.includes(n.id)) return;
			const epoch = leader.epoch;
			at(gate("beginResend", now), (later) => {
				if (!leader.alive || leader.role !== "leader") return;
				emit(later, "beginSend", {
					node: leader.id,
					to: [n.id],
					epoch,
					again: true,
				});
				send(later, leader.id, n.id, "begin", { epoch }, script.flight.begin);
			});
		});
	}

	// ── 끝까지 돌린다
	record(0);
	// script.until 뒤의 일은 화면에 나오지 않으므로 돌리지 않는다
	const until = script.until ?? Number.POSITIVE_INFINITY;
	while (queue.length) {
		queue.sort((a, b) => a.t - b.t || a.seq - b.seq);
		const job = queue.shift();
		if (job.t > until) break;
		job.fn(job.t);
		record(job.t);
	}
	events.sort((a, b) => a.t - b.t);

	// 이 시나리오는 선거가 한 번에 끝난다고 본다 (candidate 가 끝내 leader 가 되지 못하면 틀린 script 다)
	for (const e of events.filter((x) => x.type === "candidate")) {
		const won = events.some(
			(x) => x.type === "leader" && x.node === e.node && x.epoch === e.epoch,
		);
		if (!won) {
			throw new Error(
				`controller ${e.node} 의 epoch ${e.epoch} 선거가 끝나지 않았다. script 를 고쳐야 한다`,
			);
		}
	}

	const logs = Object.fromEntries(
		NODE_IDS.map((id) => [id, nodes[id].log.map((r) => ({ ...r }))]),
	);
	// t 에서 node 의 상태. 기록은 t 오름차순이다
	function stateAt(id, t) {
		const h = hist[id];
		let cur = h[0];
		for (const s of h) {
			if (s.t > t) break;
			cur = s;
		}
		return cur;
	}
	return { events, msgs, hist, logs, stateAt };
}
