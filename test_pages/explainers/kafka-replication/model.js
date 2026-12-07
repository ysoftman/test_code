/*
 * Kafka partition 복제 편의 시뮬레이션. partition 하나(replica 3개)에서 producer 의 쓰기, follower 의 Fetch,
 * high watermark, ISR 축소 · 확장, leader 장애와 선출, 돌아온 옛 leader 의 log 잘라 내기를 규칙대로 처리해
 * 각 시점의 log · log end offset(LEO) · high watermark · ISR · leader epoch 를 끝까지 계산한다.
 *
 * 화면은 이 결과(상태 기록, msgs, events)만 조회해 그린다. DOM 과 난수 · 시계를 쓰지 않으므로 bun 으로 따로
 * 돌려 검증할 수 있다.
 *
 * 무엇을 따랐나 (Apache Kafka 4.4.0 소스와 문서. 줄 번호는 4.4.0 tag 기준이다):
 * - 쓰기: leader 는 record 를 자기 log 끝에 붙이고 지금 leader epoch 를 찍는다. acks=all 인데 ISR 수가
 *   min.insync.replicas 보다 적으면 붙이지 않고 NotEnoughReplicas 로 거절한다
 *   (core/.../cluster/Partition.scala appendRecordsToLeader, 1227~1252행).
 * - acks: 0 은 응답이 없고, 1 은 leader 가 쓰면 바로 응답하고, all 은 high watermark 가 그 record 를 넘어간 뒤에
 *   응답한다 (ReplicaManager.scala delayedProduceRequestRequired 1361행 "requiredAcks == -1",
 *   Partition.scala checkEnoughReplicasReachOffset 947행 "leaderLog.highWatermark >= requiredOffset").
 * - 복제: follower 가 Fetch(fetchOffset, lastFetchedEpoch, currentLeaderEpoch)로 당겨 간다. leader 는
 *   fetchOffset 을 그 follower 의 LEO 로 기록한다 (Partition.scala fetchRecords · updateFollowerFetchState).
 * - high watermark: leader 의 LEO 와 ISR(아직 controller 에 기록되지 않은 추가분까지 넣은 maximal ISR)에 든
 *   follower 의 LEO 가운데 가장 작은 값이다. ISR 밖이어도 따라잡았다고 볼 수 있는(isCaughtUp) follower 는
 *   기다려 준다. ISR 수가 min.insync.replicas 보다 적으면 오르지 않는다
 *   (Partition.scala maybeIncrementLeaderHW 1010~1053행. "if (isUnderMinIsr) return false" 는 3.7.0 부터 있고
 *   3.6.0 에는 없다. KIP-966 "High Watermark can only advance if the ISR size is larger or equal to
 *   min.insync.replicas").
 * - Fetch 응답의 high watermark: 줄 record 가 있으면 바로 응답하고, 이때 싣는 값은 이 Fetch 로 follower 상태를
 *   고치기 "전" 에 읽은 값이다 (Partition.scala readRecords 1378행 initialHighWatermark, fetchRecords 1309~1322행).
 *   줄 record 가 없으면 기다렸다가(DelayedFetch) 새 record 가 붙거나 replica.fetch.wait.max.ms(기본 500ms)가
 *   지나면 다시 읽어 응답한다 (ReplicaManager.scala fetchMessages 1705~1746행, DelayedFetch.scala tryComplete).
 *   follower 는 받은 값과 자기 LEO 중 작은 쪽을 자기 high watermark 로 둔다
 *   (ReplicaFetcherThread.scala 143행 maybeUpdateHighWatermark, UnifiedLog.java updateHighWatermark).
 * - ISR 축소: leader 가 주기적으로 검사해, LEO 가 leader 와 다르고 마지막으로 따라잡은 때(lastCaughtUpTimeMs)가
 *   replica.lag.time.max.ms(기본 30000) 넘게 지난 follower 를 뺀다 (Partition.scala maybeShrinkIsr ·
 *   getOutOfSyncReplicas, server/.../replica/ReplicaState.java isCaughtUp 62~67행). 검사 주기는 그 절반이다
 *   (ReplicaManager.scala 285행 "config.replicaLagTimeMaxMs / 2").
 *   lastCaughtUpTimeMs 는 Fetch 가 올 때마다 Replica.java updateFetchStateOrThrow 의 규칙으로 고친다.
 * - ISR 확장: follower 의 LEO 가 leader 의 high watermark 이상이고 지금 leader epoch 의 시작 offset 이상이면
 *   다시 넣는다 (Partition.scala maybeExpandIsr · isFollowerInSync 907~912행).
 * - ISR 변경은 leader 가 AlterPartition 으로 controller 에 요청하고 controller 가 metadata 에 기록한 뒤에
 *   leader 에 반영된다 (Partition.scala submitAlterPartition, ReplicationControlManager.java alterPartition).
 *   ISR 만 바뀔 때는 leader epoch 가 오르지 않는다 (PartitionChangeBuilder.java
 *   triggerLeaderEpochBumpForIsrShrinkIfNeeded: 3.6 보다 옛 metadata version 에서만 올린다).
 * - leader 장애: heartbeat 가 broker.session.timeout.ms(기본 9000) 동안 끊기면 controller 가 그 broker 를
 *   fence 하고 ISR 에서 뺀다. leader 였다면 replica 목록 순서대로 "ISR 에 있고 살아 있는" 첫 replica 를 새
 *   leader 로 고르고 leader epoch 를 1 올린다 (ReplicationControlManager.java handleBrokerFenced ·
 *   generateLeaderAndIsrUpdates, PartitionChangeBuilder.java electAnyLeader · isValidNewLeader,
 *   metadata/PartitionRegistration.java merge "newLeaderEpoch = leaderEpoch + 1").
 *   unclean.leader.election.enable 의 기본값은 false 라 ISR 밖 replica 는 고르지 않는다
 *   (storage/.../log/LogConfig.java DEFAULT_UNCLEAN_LEADER_ELECTION_ENABLE).
 * - 새 leader 는 자기 LEO 를 새 epoch 의 시작 offset 으로 적고, follower 들의 LEO 를 "모름" 으로 되돌린다
 *   (Partition.scala makeLeader 635~665행, Replica.java resetReplicaState).
 * - 잘라 내기: Fetch 의 lastFetchedEpoch 가 leader 의 log 에서 끝나는 offset 이 fetchOffset 보다 앞이면 leader 는
 *   record 대신 diverging epoch(그 epoch 와 끝 offset)를 돌려준다 (Partition.scala readRecords 1383~1414행,
 *   storage/.../epoch/LeaderEpochFileCache.java endOffsetFor). follower 는 min(그 epoch 가 자기 log 에서 끝나는
 *   offset, leader 가 알려 준 끝 offset, 자기 LEO)까지 자른다 (AbstractFetcherThread.scala
 *   getOffsetTruncationState 640~641행). high watermark 가 아니라 leader epoch 로 자르는 것은 KIP-101 이다.
 *
 * 무엇을 줄였나 (교육용 단순화):
 * - 시간은 화면 시간(초)이다. timeout(lagMax · sessionTimeout · fetchWait)은 실제 값과 비례하지 않는다.
 * - Fetch 는 대본에 적은 몇 번만 보낸다 (실제로는 쉬지 않고 이어진다). 그래서 follower 가 멈추는 순간(stall)에는
 *   "그리지 않은 마지막 Fetch" 가 있었던 것으로 보고 leader 쪽 기록을 그때 한 번 고친다.
 * - consumer 의 Fetch 는 다루지 않는다. leader 의 high watermark 가 오르면 그 앞의 record 를 바로 읽는다고 본다.
 * - producer 의 재시도(request.timeout.ms) · idempotence · batch 는 다루지 않는다. record 하나가 요청 하나다.
 * - broker 등록 · heartbeat · broker epoch 는 다루지 않는다. 죽은 broker 는 sessionTimeout 뒤에 fence 되고,
 *   돌아온 broker 는 곧바로 unfence 되어 metadata(지금 leader · leader epoch)를 받는다.
 * - 돌아온 broker 는 죽기 전의 log 와 high watermark 를 그대로 갖고 있다고 본다 (실제 high watermark 는
 *   checkpoint 파일에서 읽고, flush 되지 않은 record 는 없어질 수 있다).
 * - Eligible Leader Replicas(KIP-966, 4.1 부터 새 cluster 의 기본)는 다루지 않는다. 이 시나리오에서는 ISR 이
 *   min.insync.replicas 아래로 내려가지 않아 ELR 이 비어 있다 (PartitionChangeBuilder.java maybePopulateTargetElr).
 * - leader epoch 가 여러 번 바뀐 뒤 돌아오는 경우(KIP-279)와 unclean leader election 은 이 시나리오에 없다.
 *   생기면 오류를 던진다.
 */

export const REPLICAS = [1, 2, 3];
// bus 위의 자리 이름. broker id 가 아니다
export const CTRL = "controller";
export const PROD = "producer";

// 부동소수 오차가 시각 비교(같은 순간에 일어난 일의 순서)를 흔들지 않게 ms 로 맞춘다
const ms = (t) => Math.round(t * 1000) / 1000;
const NEVER = Number.NEGATIVE_INFINITY;

/*
 * script:
 *   leader: 처음 leader, minIsr: min.insync.replicas
 *   lagMax(초): replica.lag.time.max.ms, sessionTimeout(초): broker.session.timeout.ms,
 *   fetchWait(초): replica.fetch.wait.max.ms  (모두 화면 시간)
 *   flight: { produce, ack, fetch, alter, meta }  요청 · 응답 하나가 날아가는 시간
 *   think: 받은 쪽이 응답을 보내기까지, stagger: 같은 순간의 응답 여럿을 차례로 보낼 때의 간격
 *   produces: [{ t, msg, acks: "0" | "1" | "all", name }]  t 에 producer 가 보낸다
 *   fetches: [[t, node]]  node 가 t 에 Fetch 를 보낸다
 *   stalls · resumes: [{ t, node }]  follower 의 Fetch 가 멈추고 다시 이어진다
 *   isrChecks: [t]  leader 가 ISR 에서 뺄 follower 가 있는지 검사한다
 *   crashes · restarts: [{ t, node }]
 *   register: 돌아온 broker 가 metadata 를 받기 시작할 때까지
 *   until: 이 시각 뒤의 일은 돌리지 않는다
 */
export function simulate(script) {
	const F = script.flight;
	const events = [];
	const msgs = [];
	const queue = [];
	let seq = 0;

	const at = (t, fn) => queue.push({ t: ms(t), seq: seq++, fn });
	const emit = (t, type, data = {}) => {
		const e = { t: ms(t), type, ...data };
		events.push(e);
		return e;
	};
	const effectiveMinIsr = Math.min(script.minIsr, REPLICAS.length);

	const brokers = {};
	// broker 마다 log 칸에 놓였던 record 의 기록 (그리기용). 잘려 나간 record 는 removedAt 이 정해진다
	const cells = {};
	const hist = {};
	for (const id of REPLICAS) {
		brokers[id] = {
			id,
			alive: true,
			role: "follower",
			epoch: 0,
			leaderId: script.leader,
			log: [],
			hw: 0,
			// leader epoch → 그 epoch 의 첫 offset (leader epoch cache)
			epochs: [],
			stalled: false,
			// 아래는 leader 일 때만 쓴다: controller 에 기록된 ISR, 보낸 AlterPartition, follower 마다 아는 상태,
			// 지금 epoch 의 시작 offset, 응답을 미룬 produce(acks=all) · Fetch
			isr: [],
			pending: null,
			remote: {},
			epochStart: 0,
			delayed: [],
			parked: [],
		};
		cells[id] = [];
		hist[id] = [];
	}
	const ctrl = {
		leader: script.leader,
		leaderEpoch: 0,
		isr: REPLICAS.slice(),
		partitionEpoch: 0,
		fenced: [],
		// 죽은 broker 의 session 이 끝나기를 기다리는 구간
		session: null,
	};
	const ctrlHist = [];
	const sends = [];
	// consumer 가 읽을 수 있게 된 record (leader 의 high watermark 가 넘어간 순서)
	const readable = [];

	const leaderNow = () =>
		REPLICAS.map((id) => brokers[id]).find(
			(b) => b.alive && b.role === "leader",
		);
	const latestEpoch = (b) =>
		b.epochs.length ? b.epochs[b.epochs.length - 1].epoch : null;
	// LeaderEpochFileCache.endOffsetFor: 요청한 epoch 이하의 가장 큰 epoch 와, 그 epoch 가 끝나는 offset
	// (그보다 큰 첫 epoch 의 시작 offset. 가장 최근 epoch 면 LEO)
	function endOffsetFor(b, epoch) {
		if (latestEpoch(b) === epoch) return { epoch, endOffset: b.log.length };
		const higher = b.epochs.find((e) => e.epoch > epoch);
		const floor = b.epochs.filter((e) => e.epoch <= epoch).pop();
		if (!higher || !floor) {
			throw new Error(
				`broker ${b.id} 가 epoch ${epoch} 의 끝을 모른다. 이 시나리오는 그런 경우를 다루지 않는다`,
			);
		}
		return { epoch: floor.epoch, endOffset: higher.start };
	}
	// ReplicaState.isCaughtUp
	const isCaughtUp = (r, leaderLeo, t) =>
		leaderLeo === r.leo || t - r.lastCaughtUp <= script.lagMax + 1e-9;
	// Partition.isReplicaIsrEligible (fence 여부만 본다)
	const eligible = (id) => !ctrl.fenced.includes(id);

	// ── 기록
	const view = (b) => {
		const leader = leaderNow();
		const r = leader && leader.id !== b.id ? leader.remote[b.id] : null;
		// 멈춘 follower 가 ISR 에서 빠지기까지 남은 구간 (leader 가 마지막으로 따라잡았다고 본 때부터 lagMax)
		const lag =
			b.alive && b.stalled && r && leader.isr.includes(b.id)
				? { from: r.lastCaughtUp, to: ms(r.lastCaughtUp + script.lagMax) }
				: null;
		return {
			alive: b.alive,
			role: b.role,
			epoch: b.epoch,
			leaderId: b.leaderId,
			leo: b.log.length,
			hw: b.hw,
			stalled: b.stalled,
			inIsr: ctrl.isr.includes(b.id),
			lag,
		};
	};
	const ctrlView = () => ({
		leader: ctrl.leader,
		leaderEpoch: ctrl.leaderEpoch,
		isr: ctrl.isr.slice(),
		partitionEpoch: ctrl.partitionEpoch,
		fenced: ctrl.fenced.slice(),
		session: ctrl.session ? { ...ctrl.session } : null,
	});
	const push = (list, t, v) => {
		const key = JSON.stringify(v);
		const last = list[list.length - 1];
		if (last && last.key === key) return;
		list.push({ t: ms(t), key, ...v });
	};
	const record = (t) => {
		for (const id of REPLICAS) push(hist[id], t, view(brokers[id]));
		push(ctrlHist, t, ctrlView());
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
			if (typeof to === "number" && !brokers[to].alive) {
				msg.lost = true;
				emit(now, "noReply", { kind, from, to });
				return;
			}
			deliver(now, msg);
		});
		return msg;
	}

	// ── leader 의 일

	// Replica.resetReplicaState (isNewLeader): 새 leader 는 follower 의 LEO 를 모른다(-1). 마지막으로 따라잡은 때는
	// ISR 에 있으면 지금, 없으면 아주 옛날이다 (소스는 0L. ISR 밖 follower 가 high watermark 를 붙잡지 않게 한다)
	const freshRemote = (t, inIsr) => ({
		leo: -1,
		lastCaughtUp: inIsr ? t : NEVER,
		lastFetchLeaderLeo: -1,
		lastFetchTime: NEVER,
	});

	// Partition.maybeIncrementLeaderHW
	function maybeIncrementHw(t, L, cause) {
		if (L.isr.length < effectiveMinIsr) return false;
		const leaderLeo = L.log.length;
		const maximal = L.pending?.type === "expand" ? L.pending.isr : L.isr;
		let next = leaderLeo;
		for (const id of REPLICAS) {
			if (id === L.id) continue;
			const r = L.remote[id];
			const waits =
				maximal.includes(id) || (isCaughtUp(r, leaderLeo, t) && eligible(id));
			if (r.leo < next && waits) next = r.leo;
		}
		if (next <= L.hw) return false;
		const from = L.hw;
		L.hw = next;
		for (let k = from; k < next; k++) {
			readable.push({ t: ms(t), offset: k, msg: L.log[k].msg });
		}
		emit(t, "hw", {
			node: L.id,
			from,
			to: next,
			cause,
			isr: L.isr.slice(),
		});
		// 미뤄 둔 acks=all 응답: high watermark 가 그 record 를 넘어가면 보낸다
		const done = L.delayed.filter((d) => d.required <= L.hw);
		L.delayed = L.delayed.filter((d) => d.required > L.hw);
		done.forEach((d, i) => {
			sendAck(t + script.think + i * script.stagger, L, d);
		});
		return true;
	}

	function sendAck(t, L, d) {
		const epoch = L.epoch;
		at(t, (now) => {
			if (!L.alive || L.role !== "leader" || L.epoch !== epoch) return;
			send(
				now,
				L.id,
				PROD,
				"ack",
				{ msg: d.msg, acks: d.acks, offset: d.offset, hw: L.hw },
				F.ack,
			);
		});
	}

	// Replica.updateFetchStateOrThrow + Partition.updateFollowerFetchState
	function updateFollowerFetchState(t, L, id, fetchOffset) {
		const r = L.remote[id];
		const leaderLeo = L.log.length;
		const prev = r.leo;
		if (fetchOffset >= leaderLeo) {
			r.lastCaughtUp = Math.max(r.lastCaughtUp, t);
		} else if (fetchOffset >= r.lastFetchLeaderLeo) {
			r.lastCaughtUp = Math.max(r.lastCaughtUp, r.lastFetchTime);
		}
		r.leo = fetchOffset;
		r.lastFetchLeaderLeo = Math.max(leaderLeo, r.lastFetchLeaderLeo);
		r.lastFetchTime = t;
		maybeExpandIsr(t, L, id);
		if (prev !== fetchOffset) maybeIncrementHw(t, L, `fetch:${id}`);
	}

	function alter(t, L, type, isr, replicas) {
		L.pending = { type, isr };
		emit(t, "alterSend", {
			node: L.id,
			kind: type,
			from: L.isr.slice(),
			to: isr.slice(),
			replicas,
		});
		send(
			t,
			L.id,
			CTRL,
			"alter",
			{ type, isr: isr.slice(), leaderEpoch: L.epoch, replicas },
			F.alter,
		);
	}

	// Partition.maybeExpandIsr
	function maybeExpandIsr(t, L, id) {
		if (L.pending || L.isr.includes(id) || !eligible(id)) return;
		const r = L.remote[id];
		if (!(r.leo >= L.hw && r.leo >= L.epochStart)) return;
		alter(t, L, "expand", [...L.isr, id], [id]);
	}

	// Partition.maybeShrinkIsr
	function maybeShrinkIsr(t, L) {
		if (L.pending) return;
		const out = L.isr.filter(
			(id) => id !== L.id && !isCaughtUp(L.remote[id], L.log.length, t),
		);
		emit(t, "isrCheck", { node: L.id, out });
		if (!out.length) return;
		alter(
			t,
			L,
			"shrink",
			L.isr.filter((id) => !out.includes(id)),
			out,
		);
	}

	// DelayedFetch: 기다리던 Fetch 를 끝낸다. 응답은 지금 다시 읽은 값이다
	function completeParked(t, L, only) {
		const done = [];
		L.parked = L.parked.filter((p) => {
			const ready = only ? p === only : L.log.length > p.fetchOffset;
			if (ready) done.push(p);
			return !ready;
		});
		for (const p of done) {
			send(
				t,
				L.id,
				p.from,
				"fetchReply",
				{
					fetchOffset: p.fetchOffset,
					records: L.log.slice(p.fetchOffset).map((x) => ({ ...x })),
					hw: L.hw,
					waited: true,
				},
				F.fetch,
			);
		}
	}

	function makeLeader(t, b, d) {
		const fromEpoch = b.epoch;
		b.role = "leader";
		b.leaderId = b.id;
		b.epoch = d.leaderEpoch;
		b.isr = d.isr.slice();
		b.pending = null;
		b.delayed = [];
		b.parked = [];
		b.epochStart = b.log.length;
		b.epochs.push({ epoch: d.leaderEpoch, start: b.log.length });
		for (const id of REPLICAS) {
			if (id !== b.id) b.remote[id] = freshRemote(t, d.isr.includes(id));
		}
		emit(t, "leader", {
			node: b.id,
			epoch: b.epoch,
			fromEpoch,
			epochStart: b.epochStart,
			isr: b.isr.slice(),
		});
		// producer 가 성공 응답을 받았는데 새 leader 의 log 에 없는 record 는 잃은 것이다.
		// 옛 leader 가 돌아와도 그 record 는 잘려 나간다
		for (const s of sends) {
			if (s.ackAt == null || s.lostAt != null) continue;
			if (b.log.some((x) => x.msg === s.msg)) continue;
			s.lostAt = ms(t);
			emit(t, "msgLost", {
				msg: s.msg,
				offset: s.offset,
				acks: s.acks,
				leader: b.id,
			});
		}
		maybeIncrementHw(t, b, "leader");
	}

	function makeFollower(t, b, d) {
		const fromEpoch = b.epoch;
		const wasRole = b.role;
		b.role = "follower";
		b.leaderId = d.leader;
		b.epoch = d.leaderEpoch;
		b.isr = [];
		b.pending = null;
		b.delayed = [];
		b.parked = [];
		emit(t, "follower", {
			node: b.id,
			leader: d.leader,
			epoch: b.epoch,
			fromEpoch,
			wasRole,
		});
	}

	// ── controller 의 일

	// ReplicationControlManager.handleBrokerFenced → generateLeaderAndIsrUpdates → PartitionChangeBuilder
	function fence(t, id) {
		ctrl.fenced.push(id);
		ctrl.session = null;
		const fromIsr = ctrl.isr.slice();
		const isr = ctrl.isr.filter((x) => x !== id);
		emit(t, "fence", { node: id });
		if (ctrl.leader !== id) {
			throw new Error("leader 가 아닌 broker 의 fence 는 이 시나리오에 없다");
		}
		// electAnyLeader: replica 목록 순서대로, ISR 에 있고 살아 있는(fence 되지 않은) 첫 replica
		const next = REPLICAS.find((r) => isr.includes(r) && eligible(r));
		if (next == null) {
			throw new Error(
				"ISR 에 살아 있는 replica 가 없다. 이 시나리오는 그런 경우를 다루지 않는다",
			);
		}
		const from = ctrl.leader;
		ctrl.isr = isr;
		ctrl.leader = next;
		ctrl.leaderEpoch += 1;
		ctrl.partitionEpoch += 1;
		emit(t, "elect", {
			from,
			leader: next,
			leaderEpoch: ctrl.leaderEpoch,
			fromIsr,
			isr: isr.slice(),
			removed: id,
		});
		// 살아 있는 replica 는 metadata log 에서 새 leader · leader epoch 를 읽는다. 새 leader 가 먼저다
		const to = [next, ...REPLICAS.filter((r) => r !== next && eligible(r))];
		to.forEach((r, i) => {
			at(t + i * script.stagger, (now) => sendMeta(now, r));
		});
	}

	function sendMeta(t, id) {
		send(
			t,
			CTRL,
			id,
			"meta",
			{
				leader: ctrl.leader,
				leaderEpoch: ctrl.leaderEpoch,
				isr: ctrl.isr.slice(),
			},
			F.meta,
		);
	}

	// ── 요청이 닿았을 때

	function deliver(t, msg) {
		const d = msg.data;
		if (msg.kind === "produce") {
			const L = brokers[msg.to];
			if (L.role !== "leader") {
				throw new Error(`${d.msg}: broker ${L.id} 는 leader 가 아니다`);
			}
			if (d.acks === "all" && L.isr.length < effectiveMinIsr) {
				throw new Error(
					`${d.msg}: NotEnoughReplicas. 이 시나리오는 그런 경우를 다루지 않는다`,
				);
			}
			const offset = L.log.length;
			const rec = { offset, epoch: L.epoch, msg: d.msg, at: ms(t) };
			L.log.push(rec);
			cells[L.id].push({ ...rec, k: offset, removedAt: null });
			const s = sends.find((x) => x.msg === d.msg);
			s.offset = offset;
			s.appendAt = ms(t);
			s.leader = L.id;
			emit(t, "append", {
				node: L.id,
				offset,
				msg: d.msg,
				epoch: L.epoch,
				acks: d.acks,
			});
			maybeIncrementHw(t, L, "append");
			completeParked(t, L);
			const item = {
				msg: d.msg,
				acks: d.acks,
				offset,
				required: offset + 1,
			};
			if (d.acks === "1") sendAck(t + script.think, L, item);
			else if (d.acks === "all") {
				if (L.hw >= item.required) sendAck(t + script.think, L, item);
				else L.delayed.push(item);
			}
			return;
		}
		if (msg.kind === "ack") {
			const s = sends.find((x) => x.msg === d.msg);
			s.ackAt = ms(t);
			emit(t, "ack", {
				msg: d.msg,
				acks: d.acks,
				offset: d.offset,
				from: msg.from,
				hw: d.hw,
			});
			return;
		}
		if (msg.kind === "fetch") {
			const L = brokers[msg.to];
			if (L.role !== "leader" || d.epoch !== L.epoch) {
				throw new Error(
					`broker ${msg.from} 의 Fetch(epoch ${d.epoch})가 leader 가 아니거나 epoch 가 다른 broker ${L.id}(epoch ${L.epoch})에 닿았다. 이 시나리오는 그런 경우를 다루지 않는다`,
				);
			}
			if (d.lastFetchedEpoch != null) {
				const end = endOffsetFor(L, d.lastFetchedEpoch);
				if (end.epoch < d.lastFetchedEpoch || end.endOffset < d.fetchOffset) {
					// record 를 주지 않고, follower 의 상태도 고치지 않는다
					emit(t, "diverge", {
						node: msg.from,
						leader: L.id,
						fetchOffset: d.fetchOffset,
						lastFetchedEpoch: d.lastFetchedEpoch,
						epoch: end.epoch,
						endOffset: end.endOffset,
					});
					at(t + script.think, (now) => {
						if (!L.alive) return;
						send(
							now,
							L.id,
							msg.from,
							"fetchReply",
							{ fetchOffset: d.fetchOffset, diverging: end, hw: L.hw },
							F.fetch,
						);
					});
					return;
				}
			}
			// 응답에 싣는 high watermark 는 follower 상태를 고치기 전에 읽은 값이다
			const hw0 = L.hw;
			const records = L.log.slice(d.fetchOffset).map((x) => ({ ...x }));
			updateFollowerFetchState(t, L, msg.from, d.fetchOffset);
			if (records.length) {
				at(t + script.think, (now) => {
					if (!L.alive) return;
					send(
						now,
						L.id,
						msg.from,
						"fetchReply",
						{ fetchOffset: d.fetchOffset, records, hw: hw0 },
						F.fetch,
					);
				});
				return;
			}
			// 줄 record 가 없으면 기다린다. 새 record 가 붙거나 fetchWait 이 지나면 응답한다
			const p = { from: msg.from, fetchOffset: d.fetchOffset };
			L.parked.push(p);
			at(t + script.fetchWait, (now) => {
				if (L.alive && L.parked.includes(p)) completeParked(now, L, p);
			});
			return;
		}
		if (msg.kind === "fetchReply") {
			const b = brokers[msg.to];
			if (b.role !== "follower") return;
			if (d.diverging) {
				// AbstractFetcherThread.getOffsetTruncationState
				const mine = endOffsetFor(b, d.diverging.epoch);
				if (mine.epoch !== d.diverging.epoch) {
					throw new Error(
						"leader 가 알려 준 epoch 를 follower 가 모른다 (KIP-279 의 경우). 이 시나리오에는 없다",
					);
				}
				const from = b.log.length;
				const to = Math.min(mine.endOffset, d.diverging.endOffset, from);
				const removed = b.log.slice(to);
				b.log.length = to;
				b.epochs = b.epochs.filter((e) => e.start < to || e.start === 0);
				b.hw = Math.min(b.hw, to);
				for (const c of cells[b.id]) {
					if (c.removedAt == null && c.k >= to) c.removedAt = ms(t);
				}
				msg.got = { truncated: removed.length };
				emit(t, "truncate", {
					node: b.id,
					leader: msg.from,
					from,
					to,
					epoch: d.diverging.epoch,
					endOffset: d.diverging.endOffset,
					removed: removed.map((x) => ({
						offset: x.offset,
						msg: x.msg,
						epoch: x.epoch,
					})),
				});
				return;
			}
			const offsets = [];
			for (const x of d.records) {
				if (x.offset !== b.log.length) continue;
				const last = latestEpoch(b);
				if (last == null || x.epoch > last) {
					b.epochs.push({ epoch: x.epoch, start: x.offset });
				}
				const rec = { ...x, at: ms(t) };
				b.log.push(rec);
				cells[b.id].push({ ...rec, k: x.offset, removedAt: null });
				offsets.push(x.offset);
			}
			const hwFrom = b.hw;
			b.hw = Math.min(d.hw, b.log.length);
			// 그리기용: 이 응답이 record 를 실어 왔는지, high watermark 를 새로 알렸는지
			msg.got = { records: offsets.length, hwUp: b.hw > hwFrom };
			emit(t, "fetchData", {
				node: b.id,
				from: msg.from,
				fetchOffset: d.fetchOffset,
				offsets,
				msgs: offsets.map((k) => b.log[k].msg),
				hwFrom,
				hw: b.hw,
				leo: b.log.length,
			});
			return;
		}
		if (msg.kind === "alter") {
			// ReplicationControlManager.alterPartition: leader · leader epoch 가 맞고 넣으려는 replica 가 살아 있어야 한다
			if (
				ctrl.leader !== msg.from ||
				ctrl.leaderEpoch !== d.leaderEpoch ||
				d.isr.some((id) => !eligible(id))
			) {
				throw new Error(
					"controller 가 AlterPartition 을 거절하는 경우는 이 시나리오에 없다",
				);
			}
			const from = ctrl.isr.slice();
			ctrl.isr = d.isr.slice();
			ctrl.partitionEpoch += 1;
			emit(t, "isr", {
				kind: d.type,
				leader: msg.from,
				from,
				to: ctrl.isr.slice(),
				replicas: d.replicas,
				leaderEpoch: ctrl.leaderEpoch,
			});
			send(
				t,
				CTRL,
				msg.from,
				"alterReply",
				{ type: d.type, isr: ctrl.isr.slice() },
				F.alter,
			);
			return;
		}
		if (msg.kind === "alterReply") {
			const L = brokers[msg.to];
			if (L.role !== "leader") return;
			L.isr = d.isr.slice();
			L.pending = null;
			emit(t, "isrApplied", { node: L.id, kind: d.type, isr: L.isr.slice() });
			maybeIncrementHw(t, L, "isr");
			return;
		}
		if (msg.kind === "meta") {
			const b = brokers[msg.to];
			if (d.leaderEpoch < b.epoch) return;
			if (d.leader === b.id) makeLeader(t, b, d);
			else makeFollower(t, b, d);
			return;
		}
		throw new Error(`모르는 요청: ${msg.kind}`);
	}

	// ── script 를 큐에 넣는다

	// 처음 상태: controller 가 topic 을 만들며 정한 leader · ISR. t = 0 에 leader epoch 0 의 leader 가 된 것으로 본다
	// (새 leader 는 follower 의 LEO 를 모르는 채로 시작한다)
	{
		const L = brokers[script.leader];
		L.role = "leader";
		L.isr = REPLICAS.slice();
		L.epochs.push({ epoch: 0, start: 0 });
		for (const id of REPLICAS) {
			if (id !== L.id) L.remote[id] = freshRemote(0, true);
		}
	}
	for (const p of script.produces) {
		sends.push({
			msg: p.msg,
			acks: p.acks,
			name: p.name,
			sentAt: ms(p.t),
			offset: null,
			appendAt: null,
			leader: null,
			ackAt: null,
			lostAt: null,
		});
		at(p.t, (now) => {
			// producer 는 metadata 로 지금 leader 를 안다
			const L = brokers[ctrl.leader];
			if (!L.alive || L.role !== "leader") {
				throw new Error(`${p.msg}: 받을 leader 가 없다`);
			}
			emit(now, "produce", {
				msg: p.msg,
				acks: p.acks,
				name: p.name,
				to: L.id,
			});
			send(now, PROD, L.id, "produce", { msg: p.msg, acks: p.acks }, F.produce);
		});
	}
	for (const [t, id] of script.fetches) {
		at(t, (now) => {
			const b = brokers[id];
			if (!b.alive || b.role !== "follower" || b.stalled) {
				throw new Error(`${t}초: broker ${id} 는 Fetch 를 보낼 수 없다`);
			}
			const data = {
				epoch: b.epoch,
				fetchOffset: b.log.length,
				lastFetchedEpoch: latestEpoch(b),
			};
			emit(now, "fetchSend", { node: id, to: b.leaderId, ...data });
			send(now, id, b.leaderId, "fetch", data, F.fetch);
		});
	}
	for (const s of script.stalls ?? []) {
		at(s.t, (now) => {
			const b = brokers[s.node];
			const L = leaderNow();
			// 멈추기 직전의 마지막 Fetch (그리지 않는다). 이때까지는 leader 를 따라잡고 있었다
			updateFollowerFetchState(now, L, b.id, b.log.length);
			if (L.remote[b.id].lastCaughtUp !== now) {
				throw new Error(
					`broker ${b.id} 는 멈출 때 leader 를 따라잡은 상태여야 한다`,
				);
			}
			b.stalled = true;
			emit(now, "stall", {
				node: b.id,
				leo: b.log.length,
				until: ms(now + script.lagMax),
			});
		});
	}
	for (const s of script.resumes ?? []) {
		at(s.t, (now) => {
			brokers[s.node].stalled = false;
			emit(now, "resume", { node: s.node });
		});
	}
	for (const t of script.isrChecks ?? []) {
		at(t, (now) => {
			const L = leaderNow();
			if (L) maybeShrinkIsr(now, L);
		});
	}
	for (const c of script.crashes ?? []) {
		at(c.t, (now) => {
			const b = brokers[c.node];
			const wasLeader = b.role === "leader";
			b.alive = false;
			b.role = "down";
			b.delayed = [];
			b.parked = [];
			b.pending = null;
			ctrl.session = {
				node: b.id,
				from: ms(now),
				to: ms(now + script.sessionTimeout),
			};
			emit(now, "crash", {
				node: b.id,
				epoch: b.epoch,
				wasLeader,
				leo: b.log.length,
				hw: b.hw,
				until: ms(now + script.sessionTimeout),
			});
			at(now + script.sessionTimeout, (later) => fence(later, b.id));
		});
	}
	for (const r of script.restarts ?? []) {
		at(r.t, (now) => {
			const b = brokers[r.node];
			b.alive = true;
			// log · leader epoch 는 디스크에 남아 있다. 지금 누가 leader 인지는 metadata 를 받아야 안다
			b.role = "restarted";
			b.leaderId = null;
			b.isr = [];
			emit(now, "restart", {
				node: b.id,
				epoch: b.epoch,
				leo: b.log.length,
				hw: b.hw,
			});
			at(now + script.register, (later) => {
				ctrl.fenced = ctrl.fenced.filter((x) => x !== b.id);
				emit(later, "unfence", { node: b.id });
				sendMeta(later, b.id);
			});
		});
	}

	// ── 끝까지 돌린다
	record(0);
	const until = script.until ?? Number.POSITIVE_INFINITY;
	while (queue.length) {
		queue.sort((a, b) => a.t - b.t || a.seq - b.seq);
		const job = queue.shift();
		if (job.t > until) break;
		job.fn(job.t);
		record(job.t);
	}
	events.sort((a, b) => a.t - b.t);

	const logs = Object.fromEntries(
		REPLICAS.map((id) => [id, brokers[id].log.map((x) => ({ ...x }))]),
	);
	const pick = (list, t) => {
		let cur = list[0];
		for (const s of list) {
			if (s.t > t) break;
			cur = s;
		}
		return cur;
	};
	return {
		events,
		msgs,
		hist,
		ctrlHist,
		cells,
		sends,
		readable,
		logs,
		// t 에서 broker 의 상태, controller 가 기록한 partition 상태
		stateAt: (id, t) => pick(hist[id], t),
		ctrlAt: (t) => pick(ctrlHist, t),
	};
}
