/*
 * LSM-tree 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 쓰기 · flush · 읽기 · compaction 이 어떻게 되는지는 model.js 가 createStage 전에 끝까지 계산해
 * 둔다 (data.js 의 SIM). seek(t) 는 그 기록과 시각표를 조회해 그리기만 한다. 칸의 값, SSTable 의 key 범위,
 * bloom filter 의 답, 읽은 파일 수, compaction 이 버린 건수는 모두 같은 SIM 에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 *
 * 02~05 의 그림은 열 하나가 key 하나다 (a..i). 위에서 아래로 WAL · memtable · immutable memtable · L0 · L1 이
 * 놓이고, 같은 key 의 값은 어느 줄에 있든 같은 열에 있다. L0 는 아래부터 쌓여서 위가 새 파일이다.
 * 읽기는 그 열을 따라 위에서 아래로(새 것에서 옛 것으로) 내려간다.
 */
import {
	applyAppear,
	createCodePane,
	createFrame,
	createLog,
	drawBox,
	drawHalo,
	ease,
	flash,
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
	setupCanvas,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	CAPTIONS,
	CODE,
	CODE_MARKS,
	CODE_ROWS,
	CODE_SCROLL,
	CODE_TYPE,
	COL_MOVE,
	CONFIG,
	CUT,
	colOf,
	DURATION,
	getChip,
	getResult,
	INTRO,
	KEYS,
	LOG_ENTRIES,
	NOTE_FIXED,
	NOTES,
	noteAt,
	RECAP,
	S,
	SEAL_MOVE,
	STEPS,
	statusAt,
	TF,
	TG,
	TW,
	TX,
	valueText,
	writeChip,
} from "./data.js";
import { TOMBSTONE } from "./model.js";

// side 폭. 코드 창의 가장 긴 줄(44자)이 최소 글자 크기로 한 줄에 드는 폭이다 (kit/README.md "화면 틀과 여백")
const SIDE_W = 664;

// 연출 시각표 (초). 시뮬레이션에 없는, 화면에만 있는 시각이다
const TL = {
	// side 는 코드 첫 줄이 쳐지기 시작할 때 함께 나타난다
	code: 0.4,
	reqIn: 0.3,
	storeIn: S.write + 0.1,
	// bloom filter 표지는 자막이 bloom filter 를 말하기 시작할 때 나타나고, 읽기를 다루는 03 · 04 동안만 보인다.
	// 05 가 시작하면 사라진다: compaction 은 bloom filter 를 쓰지 않고, L1 의 두 파일은 한 줄을 나눠 써서
	// 표지를 둘 자리가 없다. L0 에만 표지가 남으면 "L1 에는 bloom filter 가 없다" 로 읽힌다
	bloomIn: CUT.bloom,
	recapIn: S.recap + 0.3,
};
// 01: 다음 쓸 자리로 옮겨 가는 시간
const HOP = 0.55;
// 읽기 커서가 한 줄에서 다음 줄로 내려가는 시간
const CURSOR_MOVE = 0.5;
// 지운 WAL 칸이 사라지는 시간
const WAL_FADE = 0.25;
// compaction 의 병합 틀이 옆 열로 옮겨 가는 시간
const FRAME_MOVE = 0.2;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태(대기 · 옛 값 yellow, 찾음 · 확정 green, 버림 · tombstone red)와 "지금 봐야 할 것"(accent)은 강조색(hot)으로만 쓴다.
// 값 칸은 여러 개가 줄지어 나오고 상태 색이 주인공이라 회색이다
const KIND = {
	mem: "violet", // 메모리에 있는 것: memtable · immutable memtable
	disk: "cyan", // 디스크에 있는 것 (의미색 cyan 저장소): WAL · SSTable · bloom filter 표지
	input: "blue", // 밖에서 들어오는 요청 (의미색 blue): put · get · delete 이름표
	entry: "dim", // 값 칸 · WAL 칸 · 01 의 page
};
// 물러난 칸: bloom filter 가 없다고 답해 읽지 않는 SSTable 의 칸 (회색 종류는 한 단계 내려 faint)
const OUT = "faint";

const TEXT = {
	reqLabel: "쓰기 요청 (도착 순서)",
	place: "쓰는 자리:",
	introNote:
		"그림은 page 하나에 key 하나로 단순화했다. LSM-tree 는 O'Neil 외 (1996) 가 제안했다.",
	wal: ["WAL", "디스크"],
	mem: ["memtable", "메모리"],
	imm: ["immutable", "flush 대기"],
	walNote: "도착한 순서대로 끝에 붙인다",
	l0: "L0",
	l1: "L1",
	bloom: "bloom",
	bloomNo: "없다",
	bloomMaybe: "있을지도",
	toWal: "→ WAL",
	toMem: "→ memtable",
	memMiss: "→ memtable 없음",
	tomb: "→ tombstone → 없음",
};
const bloomAsk = (key) => `${key} 있나?`;
const sstName = (id) => `sst ${id}`;
const rangeText = (sst) => `${sst.lo}..${sst.hi}`;

// 01 의 두 카드. 같은 쓰기 넷을 한쪽은 key 가 놓인 page 에, 한쪽은 끝에 쓴다
const CARDS = [
	{
		key: "inPlace",
		title: "제자리 갱신 · B-tree",
		unit: "page",
		tail: "흩어진다 (random write)",
		hot: "red",
		at: INTRO.cardA,
		times: INTRO.inPlaceAt,
		places: INTRO.inPlace,
		until: INTRO.cardB,
	},
	{
		key: "append",
		title: "이어 쓰기 · LSM-tree",
		unit: "offset",
		tail: "이어진다 (sequential write)",
		hot: "cyan",
		at: INTRO.cardB,
		times: INTRO.appendAt,
		places: INTRO.append,
		until: S.write,
	},
];

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;
const within = (t, spans) => spans.some(([a, b]) => t >= a && t < b);

export function createStage(mountEl) {
	mountEl.classList.add("lsm");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;

	const frame = createFrame(mountEl, {
		command: "explain lsm-tree",
		title: "LSM-tree",
		side: true,
		sideWidth: SIDE_W,
		sideAt: TL.code,
	});
	const LM = frame.layout.main;
	const W = LM.w;
	const H = LM.h;
	const END_INTRO = S.write + MO.exit;
	const END_STORE = S.recap + MO.exit;
	const END_BLOOM = S.compact + MO.exit;

	// ───────── 배치: 02~05 (main 안 px) ─────────
	// 왼쪽은 줄 이름, 오른쪽은 key 열 아홉 개다. 줄 하나 = 저장소 하나 (WAL · memtable · immutable · L0 넷 · L1)
	const COLS = KEYS.length;
	const COL_W = 98;
	const COLS_W = COLS * COL_W;
	const COLS_X = W - COLS_W;
	const ROW_H = 50;
	const CELL_H = 40;
	// 줄(컨테이너)의 바깥선에서 안의 칸까지: 위아래 · 좌우
	const CELL_GAP = (ROW_H - CELL_H) / 2;
	const CELL_IN = 6;
	const CELL_W = COL_W - 2 * CELL_IN;
	const OP_H = 40;
	const WAL_Y = 48;
	const AXIS_Y = 104;
	const AXIS_H = 26;
	const MEM_Y = 132;
	const IMM_Y = 188;
	const L0_Y0 = 250;
	const L0_PITCH = ROW_H + 6;
	const L0_ROWS = CONFIG.l0Max;
	const L1_Y = L0_Y0 + L0_ROWS * L0_PITCH + 6;
	const NOTE_LINE = 30;
	const NOTE_Y = L1_Y + ROW_H + 12;
	if (NOTE_Y + 2 * NOTE_LINE > H) {
		throw new Error("02~05 의 줄들이 main 높이를 넘는다");
	}
	const colX = (c) => COLS_X + c * COL_W;
	// 열 c0..c1 을 덮는 줄 상자의 자리. 옆 상자와 붙지 않게 좌우를 조금 들인다
	// (L1 의 두 SSTable 사이가 벌어져야 key 범위가 겹치지 않는 것이 보인다)
	const BOX_IN = 2;
	const span = (c0, c1) => ({
		x: colX(c0) + BOX_IN,
		w: (c1 - c0 + 1) * COL_W - 2 * BOX_IN,
	});
	const FULL = span(0, COLS - 1);
	const cellX = (c) => colX(c) + CELL_IN;
	const colCX = (c) => colX(c) + COL_W / 2;
	// WAL 칸은 key 열과 맞추지 않는다 (도착 순서라 key 순서가 아니다). 폭은 "#16 a=2" 가 드는 크기다
	const WAL_CELL_W = 116;
	const WAL_PITCH = WAL_CELL_W + 6;
	const WAL_W = 2 * CELL_IN + (CONFIG.memMax - 1) * WAL_PITCH + WAL_CELL_W;
	const walX = (slot) => COLS_X + CELL_IN + slot * WAL_PITCH;
	// 요청 이름표에서 칸이 날아 나오는 자리
	const FLY_X = 24;
	const FLY_Y = 0;
	// 줄 이름 열: level 이름(L0 · L1) + 묶음 괄호, SSTable 이름, bloom filter 표지
	const RAIL_W = 28;
	const NAME_X = 38;
	const BLOOM_X = 112;
	const BLOOM_W = COLS_X - 8 - BLOOM_X;
	const BLOOM_H = 36;
	const LABEL_LINE = 24;
	// 맨 위 canvas 를 main 보다 사방으로 이만큼 넓게 둔다 (가장자리 열의 빛이 잘리지 않게)
	const PADC = 24;

	// ───────── 배치: 01 ─────────
	// 요청 줄, 카드 둘(page 아홉 칸 + 쓸 자리가 옮겨 가는 호 + 쓴 자리 한 줄), 덧붙이는 말
	const REQ_H = 44;
	const CARD_IN = 16;
	const PAGE_W = 112;
	const PAGE_H = 64;
	const PAGE_PITCH = (W - 2 * CARD_IN - PAGE_W) / (COLS - 1);
	const ILABEL_DY = 20;
	const ILABEL_H = 28;
	const PAGE_DY = ILABEL_DY + ILABEL_H;
	const ARC_H = 56;
	const TRACE_DY = PAGE_DY + PAGE_H + ARC_H;
	const TRACE_H = 36;
	const CARD_H = TRACE_DY + TRACE_H + 8 + BOX.border;
	const CARD_Y = [REQ_H + 36, REQ_H + 36 + CARD_H + 40];
	const INTRO_NOTE_Y = CARD_Y[1] + CARD_H + 14;
	const pageX = (i) => CARD_IN + i * PAGE_PITCH;
	const pageCX = (i) => pageX(i) + PAGE_W / 2;

	// ───────── 미리 계산: 세대(memtable 하나의 일생) ─────────
	// 세대 g 의 상자는 memtable 줄에서 태어나, 차면 immutable 줄로 내려가고, flush 되어 L0 의 한 줄에 놓인다.
	// 같은 DOM 요소가 끝까지 간다. 마지막 세대는 flush 되지 않고 memtable 줄에 남는다
	const gens = [];
	for (let g = 1; g <= TF.length + 1; g++) {
		const f = TF.find((x) => x.gen === g) ?? null;
		const prev = TF.find((x) => x.gen === g - 1);
		// L0 는 아래부터 쌓는다: 첫 SSTable 이 맨 아래 줄, 가장 새 SSTable 이 맨 위 줄이다
		const slot = f ? L0_ROWS - f.l0 : -1;
		const sstProbes = f
			? TG.flatMap((get) =>
					get.probes
						.filter((p) => p.at === "sst" && p.sst === f.sst.id)
						.map((p) => ({ g: get, p })),
				)
			: [];
		const memProbes = TG.flatMap((get) =>
			get.probes.filter((p) => p.at === "mem" && p.gen === g),
		);
		gens.push({
			gen: g,
			f,
			born: prev ? prev.seal : TL.storeIn + 0.2,
			slot,
			sstY: L0_Y0 + slot * L0_PITCH,
			// SSTable 이 되면 제 key 범위(가장 작은 key ~ 가장 큰 key)의 열만 덮는다
			sst: f ? span(colOf(f.sst.lo), colOf(f.sst.hi)) : FULL,
			inTx: f != null && TX.inputs.includes(f.sst.id),
			sstProbes,
			// 상자가 짧게 반짝이는 시각: 값이 들어온 때, SSTable 이 된 때, 읽기 커서가 닿은 때
			touch: [
				...TW.filter((w) => w.gen === g).map((w) => w.mem),
				...(f ? [f.land] : []),
				...memProbes.map((p) => p.arrive),
				...sstProbes.map(({ p }) => p.arrive),
			],
			// bloom filter 가 없다고 답해 그 읽기 동안 물러나 있는 구간
			skips: sstProbes
				.filter(({ p }) => !p.bloom)
				.map(({ g: get, p }) => [p.answer, get.end]),
			// 파일을 읽은 구간
			reads: sstProbes
				.filter(({ p }) => p.read)
				.map(({ g: get, p }) => [p.read, get.end]),
		});
	}
	const genOfSst = (id) => gens.find((G) => G.f && G.f.sst.id === id);

	// 세대 상자의 자리와 지금 무엇인지 (mem: memtable, imm: immutable, fly: flush 중, sst: SSTable)
	function genState(G, t) {
		const f = G.f;
		if (!f || t < f.seal) {
			return { ...FULL, y: MEM_Y, phase: "mem" };
		}
		if (t < f.flush) {
			const p = tween(t, f.seal, SEAL_MOVE, ease.inOutCubic);
			return { ...FULL, y: lerp(MEM_Y, IMM_Y, p), phase: "imm" };
		}
		const p = ease.inOutCubic(progress(t, f.flush, f.land));
		return {
			x: lerp(FULL.x, G.sst.x, p),
			w: lerp(FULL.w, G.sst.w, p),
			y: lerp(IMM_Y, G.sstY, p),
			phase: t < f.land ? "fly" : "sst",
		};
	}

	// ───────── 미리 계산: 값 칸 ─────────
	// 쓰기 하나 = 값 칸 하나. 제 세대의 상자를 따라 내려가고, compaction 때 가장 새 값이면 L1 으로, 아니면 버려진다
	const readDown = TG.find((g) => g.filesRead > 0);
	const deleted = TW.find((w) => w.kind === "delete");
	const hitWrite = (g) => {
		const p = g.probes.find((x) => x.hit);
		if (!p) return null;
		return TW.find(
			(w) =>
				w.key === g.key &&
				(p.at === "mem" ? w.gen === p.gen : genOfSst(p.sst).gen === w.gen),
		);
	};
	const cells = TW.map((w, i) => {
		const newer = TW.find((x) => x.key === w.key && x.seq > w.seq);
		const staleAt = newer ? newer.mem : Number.POSITIVE_INFINITY;
		const col = TX.columns.find((c) => c.key === w.key);
		const inTx = Boolean(col?.versions.some((v) => v.seq === w.seq));
		const hits = TG.filter((g) => hitWrite(g) === w).map((g) => [
			g.done,
			g.end,
			g.tombstone,
		]);
		// 옛 값으로 강조하는 구간 (yellow): 02 의 "옛 값이 그대로 남는다", 03 의 "더 아래의 옛 값은 읽지 않는다",
		// 04 의 "옛 값은 디스크에 남아 있다"
		const staleShow = [];
		if (staleAt < S.read)
			staleShow.push([Math.max(staleAt, CUT.stale), S.read]);
		if (readDown && w.key === readDown.key && w.seq < hitWrite(readDown).seq) {
			staleShow.push([CUT.newest, S.delete]);
		}
		if (deleted && w.key === deleted.key && w.seq < deleted.seq) {
			staleShow.push([CUT.hidden, S.compact]);
		}
		return {
			i,
			w,
			G: gens[w.gen - 1],
			staleAt,
			inTx,
			tx: inTx
				? {
						at: col.at,
						land: col.land,
						kept: col.kept && col.versions[0].seq === w.seq,
					}
				: null,
			hits,
			staleShow,
			// 삭제 표시를 설명하는 구간 (04 내내)
			tombShow: w.kind === "delete" ? [[w.mem, S.compact]] : [],
		};
	});
	const cellOf = (w) => cells.find((c) => c.w === w);

	// ───────── 미리 계산: 요청 이름표 ─────────
	// 맨 윗줄에 지금 처리하는 요청 하나와 그 요청이 지나간 길을 적는다
	const stepEndOf = (t) => STEPS.find((s) => t >= s.start && t < s.end).end;
	const OPS = [
		...TW.map((w) => ({
			at: w.chip,
			key: w.key,
			text: writeChip(w),
			hold: w.mem + (w.fast ? 0.3 : 2.5),
			segs: [
				{ at: w.wal, text: TEXT.toWal },
				{ at: w.mem, text: TEXT.toMem },
			],
		})),
		...TG.map((g) => ({
			at: g.chip,
			key: g.key,
			text: getChip(g),
			hold: g.end,
			segs: [
				...g.probes.map((p) => {
					if (p.at === "mem") {
						return p.hit
							? { at: p.answer, text: TEXT.toMem }
							: { at: p.answer, text: TEXT.memMiss, tone: "dim" };
					}
					return p.bloom
						? { at: p.read, text: `→ ${sstName(p.sst)} 읽음` }
						: { at: p.answer, text: `→ ${sstName(p.sst)} 건너뜀`, tone: "dim" };
				}),
				g.found
					? { at: g.done, text: `→ 값 ${getResult(g)}`, tone: "green" }
					: { at: g.done, text: TEXT.tomb, tone: "red" },
			],
		})),
	].sort((a, b) => a.at - b.at);
	OPS.forEach((op, k) => {
		const next = OPS[k + 1];
		op.end = Math.min(op.hold, stepEndOf(op.at), next ? next.at : DURATION);
		// 다음 요청이 바로 이어지면 사라지는 모션 없이 글자만 바뀐다
		op.fade = !next || op.end < next.at - 1e-6;
	});
	const MAX_SEGS = Math.max(...OPS.map((op) => op.segs.length));
	function opAt(t) {
		let cur = null;
		for (const op of OPS) {
			if (t < op.at) break;
			cur = op;
		}
		return cur && t < cur.end ? cur : null;
	}

	// ───────── 미리 계산: "지금 봐야 할 것" (lg glow 하나) ─────────
	// [시작, 끝, 대상]. 구간이 겹치지 않으므로 어느 시각에도 lg 는 하나뿐이다
	const skipProbe = readDown.probes.find((p) => p.at === "sst" && !p.bloom);
	const readProbe = readDown.probes.find((p) => p.read);
	const genId = (sst) => `gen:${genOfSst(sst).gen}`;
	const bloomId = (sst) => `bloom:${genOfSst(sst).gen}`;
	const cellId = (w) => `cell:${cellOf(w).i}`;
	const olderOf = (w) =>
		TW.filter((x) => x.key === w.key && x.seq < w.seq).pop();
	const FOCUS = [
		// 01: 방금 쓴 자리
		...CARDS.flatMap((card) =>
			card.times.map((at, j) => [
				at,
				card.times[j + 1] ?? card.until,
				`${card.key}:${j}`,
			]),
		),
		// 02: WAL → memtable → (같은 상자가) immutable → SSTable, 지운 WAL, 쌓이는 SSTable, 옛 값
		[S.write + 0.4, CUT.memtable, "wal"],
		[CUT.memtable, CUT.pile, "gen:1"],
		[CUT.pile, TW[CONFIG.memMax].chip, "wal"],
		[TF[1].land, TF[2].land, "gen:2"],
		[TW[12].mem, TW[13].mem, cellId(olderOf(TW[12]))],
		[TW[13].mem, S.read, cellId(olderOf(TW[13]))],
		// 03: memtable → 찾은 값, 새 SSTable → bloom filter 의 답 → 읽는 SSTable → 찾은 값
		[S.read + 0.1, TG[0].done, `gen:${TG[0].probes[0].gen}`],
		[TG[0].done, TG[0].end, cellId(hitWrite(TG[0]))],
		[skipProbe.arrive, skipProbe.check, genId(skipProbe.sst)],
		[skipProbe.check, readProbe.arrive, bloomId(skipProbe.sst)],
		[readProbe.check, readProbe.read, bloomId(readProbe.sst)],
		[readProbe.read, readProbe.hit, genId(readProbe.sst)],
		[readProbe.hit, readDown.end, cellId(hitWrite(readDown))],
		// 04: tombstone
		[deleted.mem, S.compact, cellId(deleted)],
		// 05: 병합 틀
		[TX.start - 0.3, TX.end + 0.25, "merge"],
	];
	FOCUS.forEach(([a, b], i) => {
		const next = FOCUS[i + 1];
		if (!(a < b) || (next && b > next[0] + 1e-9)) {
			throw new Error(`초점 구간 ${i} 이 뒤집혔거나 다음 구간과 겹친다`);
		}
	});
	// 대상 id 가 지금 초점이면 glow 세기(0.7~1), 아니면 0
	function focusK(id, t) {
		for (const [a, b, who] of FOCUS) {
			if (t >= a && t < b) return who === id ? 0.7 + 0.3 * pulse(t - a) : 0;
		}
		return 0;
	}

	// ───────── 미리 계산: 코드 창 ─────────
	const typeEvents = [];
	for (const [from, to, start] of CODE_TYPE) {
		let clock = start;
		for (let i = from; i < to; i++) {
			const dur = Math.max(0.08, ([...CODE[i]].length * MO.type) / 3);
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
	function scrollAt(t) {
		let line = CODE_SCROLL[0][1];
		for (let i = 1; i < CODE_SCROLL.length; i++) {
			const [at, to] = CODE_SCROLL[i];
			if (t < at) break;
			line = lerp(
				CODE_SCROLL[i - 1][1],
				to,
				tween(t, at, MO.move, ease.inOutCubic),
			);
		}
		return line;
	}
	const markAt = (t) => {
		let lines = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) lines = l;
		return lines;
	};
	const MARK_TIMES = CODE_MARKS.filter(([, l]) => l != null).map(([a]) => a);
	// 강조하는 줄은 그때 이미 다 쳐져 있어야 한다
	for (const [at, lines] of CODE_MARKS) {
		for (const l of lines ?? []) {
			if (typeEvents[l].end > at) {
				throw new Error(
					`코드 ${l + 1}번 줄이 강조되는 ${at}초에 아직 쳐지지 않았다`,
				);
			}
		}
	}

	// ───────── DOM 도우미 ─────────

	const main = frame.main;
	const box = (parent, className, x, y, w, h, text) => {
		const e = node(parent, "div", className, text);
		e.style.left = px(x);
		e.style.top = px(y);
		if (w != null) e.style.width = px(w);
		if (h != null) e.style.height = px(h);
		return e;
	};
	// 값 글자. tombstone 은 ✗ 를 red 로 적는다 (색만이 아니라 기호가 함께 말한다)
	const fillRow = (el, row) => {
		el.append(`${row.key}=`);
		if (row.value === TOMBSTONE) {
			node(el, "span", "lsm-x", valueText(row.value));
		} else el.append(valueText(row.value));
	};
	const moveTo = (el, x, y) => {
		put(el, "transform", `translate(${px(x)}, ${px(y)})`);
	};
	const show = (el, alpha) => {
		put(el, "visibility", alpha > 0 ? "inherit" : "hidden");
		put(el, "opacity", num(alpha));
	};

	// ───────── DOM: 01 ─────────

	const intro = node(main, "div", "lsm-intro");
	const arcs = setupCanvas(intro, {
		width: W,
		height: H,
		className: "lsm-canvas",
	});
	const reqRow = box(intro, "lsm-req", 0, 0, W, REQ_H);
	node(reqRow, "span", "lsm-req-label", TEXT.reqLabel);
	const reqChips = INTRO.writes.map((_, j) =>
		node(
			reqRow,
			"span",
			`xk-box xk-box-${KIND.input} lsm-chip`,
			writeChip(TW[j]),
		),
	);
	const cards = CARDS.map((def, ci) => {
		const y = CARD_Y[ci];
		// 바깥 카드는 종류가 없어 kit 의 기본 회색 테두리다. 늘 평소 모양이라 class 만 붙인다
		const el = box(intro, "xk-box lsm-card", 0, y, W, CARD_H);
		node(el, "div", "xk-pane-title", def.title);
		const labels = KEYS.map((_, i) =>
			box(
				intro,
				"lsm-ilabel",
				pageX(i),
				y + ILABEL_DY,
				PAGE_W,
				ILABEL_H,
				i === 0 ? `${def.unit} 0` : String(i),
			),
		);
		// 제자리 갱신: page 아홉 개가 처음부터 있고(page i 가 key i 를 갖는다), 쓰면 그 page 의 값이 바뀐다.
		// 이어 쓰기: 빈자리 아홉 개가 있고, 쓰면 다음 빈자리에 칸이 생긴다
		const fixed = def.key === "inPlace";
		const slots = fixed
			? []
			: KEYS.map((_, i) =>
					box(intro, "lsm-slot", pageX(i), y + PAGE_DY, PAGE_W, PAGE_H),
				);
		const pages = (fixed ? KEYS : def.places).map((_, i) =>
			box(
				intro,
				`xk-box lsm-page${fixed ? "" : " is-set"}`,
				pageX(fixed ? i : def.places[i]),
				y + PAGE_DY,
				PAGE_W,
				PAGE_H,
				fixed ? KEYS[i] : INTRO.writes[i].text,
			),
		);
		const trace = box(
			intro,
			"lsm-itrace",
			CARD_IN,
			y + TRACE_DY,
			null,
			TRACE_H,
		);
		node(trace, "span", "lsm-dim", `${TEXT.place} ${def.unit} `);
		const steps = def.places.map((p, j) =>
			node(trace, "span", null, `${j > 0 ? " → " : ""}${p}`),
		);
		const tail = node(trace, "span", `lsm-itail is-${def.hot}`, def.tail);
		return { ...def, y, el, labels, slots, pages, fixed, trace, steps, tail };
	});
	const introNote = box(
		intro,
		"lsm-note",
		0,
		INTRO_NOTE_Y,
		W,
		NOTE_LINE,
		TEXT.introNote,
	);

	// ───────── DOM: 02~05 ─────────

	const store = node(main, "div", "lsm-store");
	// 줄 이름 (두 줄: 이름, 어디에 있는지)
	const rowLabel = (y, [name, sub]) => {
		const el = box(store, "lsm-label", 0, y + 1);
		node(el, "div", null, name);
		node(el, "div", "lsm-dim", sub);
		return el;
	};
	const walLabel = rowLabel(WAL_Y, TEXT.wal);
	const memLabel = rowLabel(MEM_Y, TEXT.mem);
	const immLabel = rowLabel(IMM_Y, TEXT.imm);
	const L0_H = (L0_ROWS - 1) * L0_PITCH + ROW_H;
	const rails = [
		box(store, "lsm-rail", 0, L0_Y0, RAIL_W, L0_H, TEXT.l0),
		box(store, "lsm-bracket", RAIL_W, L0_Y0 + 3, 6, L0_H - 6),
		box(store, "lsm-rail", 0, L1_Y, RAIL_W, ROW_H, TEXT.l1),
	];

	// WAL: 디스크의 파일이라 cyan. 칸 넷이 들어가는 폭이고, 빈자리는 얇은 점선으로 보인다
	const walBox = box(
		store,
		`xk-box xk-box-${KIND.disk} lsm-box`,
		COLS_X + BOX_IN,
		WAL_Y,
		WAL_W - 2 * BOX_IN,
		ROW_H,
	);
	const walSlots = Array.from({ length: CONFIG.memMax }, (_, i) =>
		box(store, "lsm-slot", walX(i), WAL_Y + CELL_GAP, WAL_CELL_W, CELL_H),
	);
	const walNote = box(
		store,
		"lsm-side-note",
		COLS_X + WAL_W + 16,
		WAL_Y,
		null,
		ROW_H,
		TEXT.walNote,
	);

	// key 축과 memtable 의 빈자리 (key 마다 자리가 정해져 있다 = 늘 key 순서다)
	const axis = KEYS.map((key, c) =>
		box(store, "lsm-axis", colX(c), AXIS_Y, COL_W, AXIS_H, key),
	);
	const memSlots = KEYS.map((_, c) =>
		box(store, "lsm-slot", cellX(c), MEM_Y + CELL_GAP, CELL_W, CELL_H),
	);
	// 비어 있는 줄의 자리 표시: immutable, L0 의 네 줄, L1
	const rowSlot = (y) =>
		box(store, "lsm-slot lsm-rowslot", FULL.x, y, FULL.w, ROW_H);
	const immSlot = rowSlot(IMM_Y);
	const l0Slots = Array.from({ length: L0_ROWS }, (_, s) =>
		rowSlot(L0_Y0 + s * L0_PITCH),
	);
	const l1Slot = rowSlot(L1_Y);

	// 세대 상자와 그 SSTable 의 이름 · bloom filter 표지
	for (const G of gens) {
		G.el = box(store, `xk-box xk-box-${KIND.mem} lsm-box`, 0, 0, null, ROW_H);
		if (!G.f) continue;
		G.name = box(store, "lsm-label", NAME_X, G.sstY + 1);
		node(G.name, "div", null, sstName(G.f.sst.id));
		G.range = node(G.name, "div", "lsm-dim", rangeText(G.f.sst));
		// 표지가 보이는 동안(03 · 04)에 이미 있는 SSTable 만 표지를 갖는다
		G.bloom =
			G.f.land < END_BLOOM
				? box(
						store,
						`xk-box xk-box-${KIND.disk} lsm-bloom`,
						BLOOM_X,
						G.sstY + (ROW_H - BLOOM_H) / 2,
						BLOOM_W,
						BLOOM_H,
						TEXT.bloom,
					)
				: null;
	}

	// compaction 이 L1 에 쓰는 SSTable. 살아남은 값이 닿는 대로 오른쪽으로 자란다 (이어서 쓴다)
	const outs = TX.outputs.map((o, j) => {
		const rows = o.rows.map((r) => TX.columns.find((c) => c.key === r.key));
		const lo = colOf(o.lo);
		const el = box(
			store,
			`xk-box xk-box-${KIND.disk} lsm-box`,
			span(lo, lo).x,
			L1_Y,
			null,
			ROW_H,
		);
		const label = box(store, "lsm-label", NAME_X, L1_Y + 1 + j * LABEL_LINE);
		node(label, "span", null, sstName(o.id));
		const range = node(label, "span", "lsm-dim", ` ${rangeText(o)}`);
		return {
			el,
			label,
			range,
			rows,
			widths: rows.map((c) => span(lo, c.col).w),
			from: rows[0].at,
			done: rows[rows.length - 1].land,
		};
	});

	// compaction 이 끝나 비워진 L0 의 가운데 두 줄에 결과를 적는다 (숫자는 SIM 의 것이다)
	const sumRow = (index) =>
		box(
			store,
			"lsm-sum",
			FULL.x,
			L0_Y0 + (Math.floor(L0_ROWS / 2) - 1 + index) * L0_PITCH,
			FULL.w,
			ROW_H,
		);
	const sums = [sumRow(0), sumRow(1)];
	sums[0].textContent = `L0 ${TX.inputs.length}개 · ${TX.stats.in}건 → L1 ${TX.outputs.length}개 · ${TX.stats.out}건`;
	node(sums[1], "span", "lsm-sum-drop", `버림 ${TX.stats.in - TX.stats.out}건`);
	node(
		sums[1],
		"span",
		"lsm-dim",
		` = 옛 값 ${TX.stats.old} + tombstone ${TX.stats.tomb}`,
	);

	// WAL 칸과 값 칸 (쓰기마다 하나씩)
	const walCells = TW.map((w) => {
		const el = box(store, "xk-box lsm-wcell", 0, 0, WAL_CELL_W, CELL_H);
		node(el, "span", "lsm-dim", `#${w.seq} `);
		fillRow(el, w);
		return { w, el, f: TF.find((x) => x.gen === w.gen) ?? null };
	});
	for (const c of cells) {
		c.el = box(store, "xk-box lsm-cell", 0, 0, CELL_W, CELL_H);
		fillRow(c.el, c.w);
	}

	// 맨 윗줄: 지금 처리하는 요청과 지나간 길
	const opRow = box(store, "lsm-op", 0, 0, W, OP_H);
	const opChip = node(opRow, "span", `xk-box xk-box-${KIND.input} lsm-chip`);
	const opSegs = Array.from({ length: MAX_SEGS }, () =>
		node(opRow, "span", "lsm-seg"),
	);

	// 덧붙이는 말 두 줄. 첫 줄은 그대로이고 둘째 줄은 단계마다 바뀐다
	const noteFixed = box(store, "lsm-note", 0, NOTE_Y, W, NOTE_LINE, NOTE_FIXED);
	const noteStep = box(store, "lsm-note", 0, NOTE_Y + NOTE_LINE, W, NOTE_LINE);

	// 읽기 커서와 병합 틀은 칸 위에 그린다
	const front = setupCanvas(store, {
		x: -PADC,
		y: -PADC,
		width: W + 2 * PADC,
		height: H + 2 * PADC,
		className: "lsm-canvas",
	});

	// ───────── DOM: 06 ─────────

	// 묶음 하나가 자막 하나와 함께 나타난다. 줄 i 가 나타나는 시각과 그 줄의 기호가 반짝이는 시각은
	// 그리기와 효과음 큐가 같이 쓴다
	const GROUP_AT = [TL.recapIn, CUT.styles + 0.1, CUT.users + 0.1];
	// 세 묶음의 높이(약 594px)를 main 높이의 가운데에 둔다
	const recapEl = box(main, "lsm-recap", 0, 7, W);
	const recapRows = [];
	RECAP.forEach((group, gi) => {
		let k = 0;
		const rowAt = () => GROUP_AT[gi] + 0.15 + k++ * MO.stagger * 3;
		recapRows.push({
			el: node(recapEl, "div", "lsm-recap-title", group.title),
			at: rowAt(),
			group: gi,
		});
		for (const item of group.items) {
			const el = node(recapEl, "div", `lsm-recap-item lsm-${item.tone}`);
			const mark = node(el, "span", "lsm-recap-mark", item.mark);
			node(el, "span", null, item.text);
			recapRows.push({ el, mark, tone: item.tone, at: rowAt(), group: gi });
		}
	});
	const recapMarkAt = (row) => row.at + 0.1;

	// ───────── DOM: side ─────────

	// 위: 코드 창, 아래: 로그. 로그 목록 높이는 항목 네 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
	// side 의 바깥 테두리는 stage.css 에서 투명하게 두고 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가 제 테두리를
	// 그린다. 그래야 로그가 아직 없는 처음 몇 초 동안 side 아래에 빈 테두리 상자가 남지 않는다
	const LOG_ROWS = 4;
	const LOG_LIST = Math.ceil(
		LOG_ROWS * (2 * theme.size.small * theme.leadingCode + SP.gap),
	);
	const SIDE = frame.layout.side;
	const titleGap = Math.max(
		SP.panePad,
		(theme.size.small * theme.leading) / 2 + SP.border,
	);
	const logChrome = titleGap + SP.panePad + SP.border;
	const deck = node(frame.side, "div", "lsm-deck");
	const code = createCodePane(deck, {
		filename: "lsm.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE_ROWS,
		fit: { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome },
	});
	const log = createLog(deck, { title: "log" });

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawIntro(t);
		drawStore(t);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	// ───────── 01 ─────────

	function drawIntro(t) {
		put(intro, "visibility", t < END_INTRO ? "inherit" : "hidden");
		applyAppear(reqRow, t, TL.reqIn, END_INTRO);
		// 요청 이름표: 지금 쓰는 요청 하나만 강조된다 (입력이라 blue)
		reqChips.forEach((el, j) => {
			const live = cards.some(
				(c) => t >= c.times[j] && t < (c.times[j + 1] ?? c.until),
			);
			const f = flash(
				t,
				cards.map((c) => c.times[j]),
			);
			putBox(el, KIND.input, live ? 1 : 0, { glow: live ? 0.4 + f : 0 });
		});
		for (const card of cards) {
			applyAppear(card.el, t, card.at, END_INTRO);
			card.labels.forEach((el, i) => {
				applyAppear(el, t, card.at + 0.15 + i * MO.stagger, END_INTRO);
			});
			card.slots.forEach((el, i) => {
				applyAppear(el, t, card.at + 0.15 + i * MO.stagger, END_INTRO);
			});
			card.pages.forEach((el, i) => {
				// 쓰기 j 가 이 칸에 쓴다. 쓴 칸은 그 방식의 색(흩어지는 쓰기 red · 이어지는 쓰기 cyan)으로 남고,
				// 방금 쓴 칸 하나만 lg 로 빛난다
				const j = card.fixed ? card.places.indexOf(i) : i;
				const done = j >= 0 && t >= card.times[j];
				const k = j >= 0 ? focusK(`${card.key}:${j}`, t) : 0;
				if (card.fixed) {
					applyAppear(el, t, card.at + 0.15 + i * MO.stagger, END_INTRO);
					put(el, "text", done ? INTRO.writes[j].text : KEYS[i]);
					put(el, "class", `xk-box lsm-page${done ? " is-set" : ""}`);
				} else {
					applyAppear(el, t, card.times[j], END_INTRO);
				}
				putBox(el, KIND.entry, done ? 1 : 0, {
					hot: card.hot,
					// 아직 쓰지 않은 page 는 평소 상자라 배경이 없다. 쓴 칸은 방금 쓴 것만 진하게 깐다
					fill: !done ? 0 : k > 0 ? 1 : 0.5,
					glow: k,
					glowSize: "lg",
				});
			});
			applyAppear(card.trace, t, card.at + 0.4, END_INTRO);
			card.steps.forEach((el, j) => {
				show(el, t >= card.times[j] ? tween(t, card.times[j], 0.2) : 0);
			});
			const tailAt = card.times[card.times.length - 1] + 0.5;
			show(card.tail, t >= tailAt ? tween(t, tailAt, MO.enter) : 0);
			put(
				card.tail,
				"textShadow",
				glowShadow(card.hot, "sm", t >= tailAt ? 0.6 + flash(t, tailAt) : 0),
			);
		}
		applyAppear(introNote, t, INTRO.cardA + 0.6, END_INTRO);
		drawArcs(t);
	}

	// 쓸 자리가 옮겨 가는 호. 제자리 갱신은 멀리 건너뛰고(red), 이어 쓰기는 바로 옆 칸으로 간다(cyan)
	function drawArcs(t) {
		arcs.clear();
		if (t >= END_INTRO) return;
		const ctx = arcs.ctx;
		const out = 1 - tween(t, S.write, MO.exit, ease.inCubic);
		ctx.lineWidth = 2;
		ctx.lineCap = "round";
		for (const card of cards) {
			const y = card.y + PAGE_DY + PAGE_H + 6;
			for (let j = 1; j < card.times.length; j++) {
				const end = card.times[j];
				if (t < end - HOP) continue;
				const p = ease.inOutCubic(progress(t, end - HOP, end));
				const x0 = pageCX(card.places[j - 1]);
				const x1 = pageCX(card.places[j]);
				const jump = Math.abs(card.places[j] - card.places[j - 1]);
				const depth = Math.min(ARC_H - 12, 10 + 7 * jump);
				// 2차 곡선 위의 점 (조절점은 가운데 아래)
				const at = (u) => [
					(1 - u) * (1 - u) * x0 +
						2 * u * (1 - u) * ((x0 + x1) / 2) +
						u * u * x1,
					y + 4 * u * (1 - u) * depth,
				];
				const next = card.times[j + 1];
				const latest = next == null || t < next - HOP;
				ctx.globalAlpha = out * (latest ? 1 : 0.5);
				ctx.strokeStyle = C[card.hot];
				ctx.fillStyle = C[card.hot];
				ctx.beginPath();
				const N = 28;
				for (let s = 0; s <= N; s++) {
					const [x, yy] = at((p * s) / N);
					if (s === 0) ctx.moveTo(x, yy);
					else ctx.lineTo(x, yy);
				}
				ctx.stroke();
				// 머리: 가는 중에는 점, 닿으면 그 칸을 가리키는 화살촉
				const [hx, hy] = at(p);
				if (p < 1) {
					drawHalo(
						ctx,
						card.hot,
						"md",
						1,
						{ type: "circle", cx: hx, cy: hy, r: 4 },
						{ grow: 3 },
					);
					ctx.beginPath();
					ctx.arc(hx, hy, 4, 0, Math.PI * 2);
					ctx.fill();
				} else {
					const [bx, by] = at(0.94);
					const a = Math.atan2(hy - by, hx - bx);
					ctx.beginPath();
					ctx.moveTo(hx, hy);
					ctx.lineTo(
						hx - 11 * Math.cos(a - 0.45),
						hy - 11 * Math.sin(a - 0.45),
					);
					ctx.lineTo(
						hx - 11 * Math.cos(a + 0.45),
						hy - 11 * Math.sin(a + 0.45),
					);
					ctx.closePath();
					ctx.fill();
				}
			}
		}
		ctx.globalAlpha = 1;
	}

	// ───────── 02~05 ─────────

	function drawStore(t) {
		const on = t >= S.write && t < END_STORE;
		put(store, "visibility", on ? "inherit" : "hidden");
		put(
			store,
			"opacity",
			num(on ? 1 - tween(t, S.recap, MO.exit, ease.inCubic) : 0),
		);
		const op = opAt(t);
		const states = gens.map((G) => genState(G, t));

		// 늘 있는 것: 줄 이름, 빈자리, 축. 위에서 아래로 차례로 나타난다
		const IN = TL.storeIn;
		const rowIn = (i) => IN + 0.1 + i * MO.stagger * 2;
		applyAppear(walLabel, t, rowIn(0));
		applyAppear(walNote, t, rowIn(0) + 0.3);
		for (const el of walSlots) applyAppear(el, t, rowIn(0));
		applyAppear(memLabel, t, rowIn(1));
		for (const el of memSlots) applyAppear(el, t, rowIn(1));
		applyAppear(immLabel, t, rowIn(2));
		for (const el of rails) applyAppear(el, t, rowIn(3));
		applyAppear(noteFixed, t, rowIn(5));
		applyAppear(noteStep, t, rowIn(5));
		put(noteStep, "text", noteAt(t));
		axis.forEach((el, c) => {
			applyAppear(el, t, rowIn(1));
			// 지금 처리하는 요청의 key (입력이라 blue)
			const live = op != null && colOf(op.key) === c;
			put(el, "class", `lsm-axis${live ? " is-on" : ""}`);
			put(
				el,
				"textShadow",
				glowShadow("blue", "sm", live ? 0.8 + flash(t, op.at) : 0),
			);
		});

		// 빈 줄의 자리 표시: 상자가 그 줄에 있는 동안은 숨긴다
		const rowSlotIn = (el, i, occupied) => {
			show(
				el,
				t >= rowIn(i) ? tween(t, rowIn(i), MO.enter) * (1 - occupied) : 0,
			);
		};
		rowSlotIn(
			immSlot,
			2,
			Math.max(
				...TF.map(
					(f) =>
						tween(t, f.seal, SEAL_MOVE) *
						(1 - tween(t, f.flush, MO.exit, ease.inCubic)),
				),
			),
		);
		l0Slots.forEach((el, s) => {
			const G = gens.find((x) => x.slot === s);
			rowSlotIn(
				el,
				3,
				G
					? tween(t, G.f.land - MO.exit, MO.exit) *
							(G.inTx ? 1 - tween(t, TX.drop, TX.gone - TX.drop) : 1)
					: 0,
			);
		});
		rowSlotIn(l1Slot, 4, tween(t, TX.start, MO.exit));
		sums.forEach((el, i) => {
			applyAppear(el, t, TX.gone + 0.2 + i * 0.25);
		});

		drawWal(t);
		gens.forEach((G, i) => {
			drawGen(G, states[i], t);
		});
		for (const o of outs) drawOut(o, t);
		for (const c of cells) drawCell(c, states[c.w.gen - 1], t);
		drawOp(op, t);
		drawFront(t);
	}

	function drawWal(t) {
		// WAL 상자: 초점일 때(처음 쓸 때, 지울 때)는 lg, 그 밖에는 칸이 붙거나 지워지는 순간에만 제 색으로 반짝인다
		const k = focusK("wal", t);
		const e = flash(t, WAL_TOUCH);
		applyAppear(walBox, t, TL.storeIn + 0.1);
		putBox(walBox, KIND.disk, k > 0 ? 1 : e, {
			glow: k > 0 ? k : 0.6 * e,
			glowSize: k > 0 ? "lg" : "md",
		});
		for (const c of walCells) {
			const w = c.w;
			const goneAt = c.f ? c.f.walGone : Number.POSITIVE_INFINITY;
			const live = t >= w.walFrom && t < goneAt + WAL_FADE;
			const p = ease.inOutCubic(progress(t, w.walFrom, w.wal));
			moveTo(
				c.el,
				lerp(FLY_X, walX(w.walSlot), p),
				lerp(FLY_Y, WAL_Y + CELL_GAP, p),
			);
			show(
				c.el,
				live
					? tween(t, w.walFrom, 0.12) *
							(1 - tween(t, goneAt, WAL_FADE, ease.inCubic))
					: 0,
			);
			// 붙는 순간 cyan 으로 반짝이고, 지워질 때는 red 로 사라진다
			const erased = t >= goneAt;
			const f = flash(t, w.wal);
			putBox(c.el, KIND.entry, erased ? 1 : f, {
				hot: erased ? "red" : KIND.disk,
				base: t < w.wal ? "bg" : undefined,
				glow: erased ? 0.3 : 0.8 * f,
			});
		}
	}
	const WAL_TOUCH = [...TW.map((w) => w.wal), ...TF.map((f) => f.walGone)];

	// L0 의 파일이 "key 범위가 겹친다" 로 강조되는 동안 (놓인 파일만)
	const overlapOn = (G, t) =>
		G.inTx && G.f && t >= Math.max(TX.overlap, G.f.land) && t < TX.start;

	function drawGen(G, st, t) {
		const f = G.f;
		const live = t >= G.born && !(G.inTx && t >= TX.gone);
		let alpha = live ? tween(t, G.born, MO.enter) : 0;
		if (G.inTx) {
			alpha *= 1 - tween(t, TX.drop, TX.gone - TX.drop, ease.inCubic);
		}
		show(G.el, alpha);
		moveTo(G.el, st.x, st.y);
		put(G.el, "width", px(st.w));

		// 상자의 모양. 강조색은 지금 무엇인지(불리언)가 정하고, pulse · flash 는 glow 와 배경색의 세기에만 쓴다
		const k = focusK(`gen:${G.gen}`, t);
		const touch = flash(t, G.touch);
		let look;
		if (st.phase === "mem") {
			// memtable: 자막이 말하는 동안은 주황, 그 밖에는 값이 들어오거나 읽기가 닿는 순간에만 제 색(violet)
			if (k > 0) look = { kind: KIND.mem, emph: 1, hot: "accent", glow: k };
			else if (within(t, MEM_HOLD) && G.gen === MEM_HOLD_GEN) {
				look = { kind: KIND.mem, emph: 1, hot: "accent", fill: 0.5, glow: 0.3 };
			} else look = { kind: KIND.mem, emph: touch, glow: 0.6 * touch };
		} else if (st.phase !== "sst") {
			// immutable: flush 를 기다린다 (yellow). 내려가는 동안에도 아직 파일이 아니다.
			// 자막이 말하는 첫 flush 만 배경 · glow 를 켜고, 그 뒤의 flush 는 상태 색 테두리만 둔다
			// (05 에서 yellow 배경은 key 범위가 겹치는 L0 의 파일들 몫이다)
			look = {
				kind: KIND.mem,
				emph: 1,
				hot: "yellow",
				fill: k > 0 ? 1 : 0,
				glow: k,
			};
		} else if (within(t, G.skips)) {
			// bloom filter 가 없다고 답했다. 이 읽기가 끝날 때까지 물러나 있다 (cyan → 회색)
			look = { kind: "dim", emph: 0, glow: 0 };
		} else if (overlapOn(G, t)) {
			// compaction 직전: key 범위가 서로 겹치는 L0 의 파일들 (yellow). 자막의 "겹칠 수 있다" 와 함께 켜지고,
			// 넷째 파일은 놓이는 순간 합류한다
			look = {
				kind: KIND.disk,
				emph: 1,
				hot: "yellow",
				glow: 0.5 + 0.6 * flash(t, Math.max(TX.overlap, f.land)),
			};
		} else if (k > 0) {
			look = { kind: KIND.disk, emph: 1, glow: k };
		} else if (within(t, G.reads)) {
			look = { kind: KIND.disk, emph: 1, fill: 0.5, glow: 0.3 };
		} else look = { kind: KIND.disk, emph: touch, glow: 0.7 * touch };
		putBox(G.el, look.kind, look.emph, {
			hot: look.hot,
			fill: look.fill,
			glow: look.glow,
			glowSize: k > 0 ? "lg" : "md",
		});
		if (!f) return;

		// SSTable 의 이름과 key 범위: 파일이 놓일 때 나타나고 compaction 이 끝나면 사라진다
		const end = G.inTx ? TX.gone : undefined;
		applyAppear(G.name, t, f.land, end);
		// 겹침을 말하는 동안에는 key 범위 글자도 yellow 다 (자막의 "key 범위" 가 가리키는 글자)
		const hot = overlapOn(G, t);
		put(G.range, "class", hot ? "lsm-range-hot" : "lsm-dim");
		put(G.range, "textShadow", hot ? glowShadow("yellow", "sm", 0.6) : "");
		// bloom filter 표지: 읽기가 물으면 yellow 로 켜지고 답을 적는다. 05 가 시작하면 사라진다 (TL.bloomIn 의 설명)
		if (!G.bloom) return;
		applyAppear(G.bloom, t, Math.max(TL.bloomIn, f.land), END_BLOOM);
		const asked = G.sstProbes.find(({ g, p }) => t >= p.check && t < g.end);
		const bk = focusK(`bloom:${G.gen}`, t);
		let text = TEXT.bloom;
		let glow = 0;
		if (asked) {
			const answered = t >= asked.p.answer;
			text = !answered
				? bloomAsk(asked.g.key)
				: asked.p.bloom
					? TEXT.bloomMaybe
					: TEXT.bloomNo;
			glow = bk > 0 ? bk : 0.3 + flash(t, asked.p.answer);
		}
		put(G.bloom, "text", text);
		put(
			G.bloom,
			"class",
			`xk-box xk-box-${KIND.disk} lsm-bloom${asked ? " is-on" : ""}`,
		);
		putBox(G.bloom, KIND.disk, asked ? 1 : 0, {
			hot: "yellow",
			// 평소에는 배경이 없다. 묻는 동안은 진하게, 답을 적은 뒤에는 조금 옅게 깐다
			fill: !asked ? 0 : t < asked.p.answer ? 1 : 0.6,
			glow,
			glowSize: bk > 0 ? "lg" : "md",
		});
	}
	// 03 의 첫 읽기: 값을 memtable 에서 찾은 뒤에도 그 memtable 은 주황 테두리로 남는다 ("memtable 부터 본다")
	const MEM_HOLD = [[TG[0].done, TG[0].end]];
	const MEM_HOLD_GEN = TG[0].probes[0].gen;

	function drawOut(o, t) {
		let w = o.widths[0];
		for (let k = 1; k < o.rows.length; k++) {
			w +=
				(o.widths[k] - o.widths[k - 1]) *
				tween(t, o.rows[k].at, COL_MOVE, ease.inOutCubic);
		}
		show(o.el, t >= o.from ? tween(t, o.from, 0.2) : 0);
		put(o.el, "width", px(w));
		// 쓰는 동안은 제 색(cyan)으로 강조되고, 다 쓰면 한 번 반짝인다. 05 의 끝에서는 "겹치지 않는다" 를 green 으로 보인다
		const settled = t >= CUT.level;
		const writing = t < o.done;
		const f = flash(t, o.done);
		putBox(o.el, KIND.disk, settled || writing ? 1 : f, {
			hot: settled ? "green" : undefined,
			fill: settled ? 0.6 : writing ? 0.5 : f,
			glow: settled ? 0.45 + flash(t, CUT.level) : writing ? 0.3 : f,
		});
		applyAppear(o.label, t, o.from);
		show(o.range, t >= o.done ? tween(t, o.done, MO.enter) : 0);
	}

	function drawCell(c, st, t) {
		const w = c.w;
		const kept = c.inTx && c.tx.kept;
		const dropped = c.inTx && !c.tx.kept;
		const live = t >= w.memFrom && !(dropped && t >= TX.gone);
		let x = cellX(w.col);
		let y = st.y + CELL_GAP;
		if (t < w.mem) {
			// 요청에서 나와 memtable 의 제 key 자리로 날아간다
			const p = ease.inOutCubic(progress(t, w.memFrom, w.mem));
			x = lerp(FLY_X, x, p);
			y = lerp(FLY_Y, MEM_Y + CELL_GAP, p);
		} else if (kept) {
			// 가장 새 값: L1 으로 내려간다
			const p = ease.inOutCubic(progress(t, c.tx.at, c.tx.land));
			y = lerp(y, L1_Y + CELL_GAP, p);
		}
		let alpha = live ? tween(t, w.memFrom, 0.12) : 0;
		if (dropped) {
			alpha *= 1 - tween(t, TX.drop, TX.gone - TX.drop, ease.inCubic);
		}
		show(c.el, alpha);
		moveTo(c.el, x, y);

		// 칸의 모양. 위에 있는 조건이 이긴다
		const k = focusK(`cell:${c.i}`, t);
		const hit = c.hits.find(([a, b]) => t >= a && t < b);
		let look;
		if (c.inTx && t >= c.tx.at) {
			if (kept) {
				// 살아남는 값: 내려가는 동안 green, 닿으면 평소 모양으로 돌아온다
				const e = t < c.tx.land ? 1 : flash(t, c.tx.land);
				look = { emph: e, hot: "green", glow: 0.8 * e };
			} else {
				// 버리는 값: 옛 값과 tombstone (red)
				look = { emph: 1, hot: "red", glow: 0.35 };
			}
		} else if (hit) {
			// 읽기가 찾은 값 (green). tombstone 을 찾았으면 red
			look = { emph: 1, hot: hit[2] ? "red" : "green", glow: k > 0 ? k : 0.5 };
		} else if (within(t, c.tombShow)) {
			look = { emph: 1, hot: "red", glow: k > 0 ? k : 0.4 };
		} else if (within(t, c.staleShow)) {
			// 옛 값 (yellow)
			look = { emph: 1, hot: "yellow", fill: 0.6, glow: k > 0 ? k : 0.3 };
		} else if (within(t, c.G.skips)) {
			look = { kind: OUT, emph: 0, glow: 0, out: true };
		} else {
			// memtable 에 놓이는 순간만 반짝인다
			const f = flash(t, w.mem);
			look = { emph: f, hot: "accent", glow: 0.8 * f };
		}
		put(
			c.el,
			"class",
			`xk-box lsm-cell${t >= c.staleAt ? " is-stale" : ""}${look.out ? " is-out" : ""}`,
		);
		putBox(c.el, look.kind ?? KIND.entry, look.emph, {
			hot: look.hot,
			fill: look.fill,
			// 날아가는 동안에는 아래의 WAL 칸이 비치지 않게 바탕을 깐다
			base: t < w.mem ? "bg" : undefined,
			glow: look.glow,
			glowSize: k > 0 ? "lg" : "md",
		});
	}

	function drawOp(op, t) {
		let alpha = 0;
		if (op) {
			alpha = tween(t, op.at, 0.15);
			if (op.fade) alpha *= 1 - tween(t, op.end - 0.2, 0.2, ease.inCubic);
		}
		show(opRow, alpha);
		put(opChip, "text", op ? op.text : "");
		putBox(opChip, KIND.input, op ? 1 : 0, {
			glow: op ? 0.4 + flash(t, op.at) : 0,
		});
		opSegs.forEach((el, i) => {
			const seg = op?.segs[i];
			const shown = seg != null && t >= seg.at;
			put(el, "text", seg ? seg.text : "");
			put(el, "class", `lsm-seg${seg?.tone ? ` is-${seg.tone}` : ""}`);
			show(el, shown ? tween(t, seg.at, 0.2) : 0);
			// 결과(찾은 값 green · 없음 red)만 빛난다. 지나간 길은 회색조다
			const hue =
				seg && (seg.tone === "green" || seg.tone === "red") ? seg.tone : null;
			put(
				el,
				"textShadow",
				hue ? glowShadow(hue, "sm", shown ? 0.7 + flash(t, seg.at) : 0) : "",
			);
		});
	}

	// 맨 위 canvas: 읽기 커서와 compaction 의 병합 틀
	function drawFront(t) {
		front.clear();
		if (t < S.write || t >= END_STORE) return;
		const ctx = front.ctx;
		ctx.translate(PADC, PADC);

		// 읽기 커서: key 의 열을 따라 위(새 것)에서 아래(옛 것)로 내려간다. 확인하는 줄의 윗선에서 멈춘다
		const g = TG.find((x) => t >= x.chip && t < x.end);
		if (g) {
			const x = colCX(g.col);
			const y0 = AXIS_Y + AXIS_H;
			const stops = g.probes.map((p) =>
				p.at === "mem" ? MEM_Y : genOfSst(p.sst).sstY,
			);
			let y = y0;
			g.probes.forEach((p, k) => {
				const start =
					k === 0
						? Math.max(g.chip + 0.15, p.arrive - CURSOR_MOVE)
						: p.arrive - CURSOR_MOVE;
				if (t < start) return;
				y = lerp(
					k === 0 ? y0 : stops[k - 1],
					stops[k],
					ease.inOutCubic(progress(t, start, p.arrive)),
				);
			});
			// 값을 찾으면 그 칸의 윗선까지 닿고 머리 점은 사라진다 (칸이 대신 빛난다)
			const found = g.probes[g.probes.length - 1].hit && t >= g.done;
			if (found) y += CELL_GAP * tween(t, g.done, 0.15);
			ctx.globalAlpha =
				tween(t, g.chip + 0.15, 0.2) *
				(1 - tween(t, g.end - MO.exit, MO.exit, ease.inCubic));
			const line = {
				type: "line",
				points: [
					[x, y0],
					[x, y],
				],
				width: 2,
			};
			drawHalo(ctx, "cyan", "sm", 0.8, line);
			ctx.strokeStyle = C.cyan;
			ctx.lineWidth = 2;
			ctx.lineCap = "round";
			ctx.beginPath();
			ctx.moveTo(x, y0);
			ctx.lineTo(x, y);
			ctx.stroke();
			if (!found) {
				drawHalo(
					ctx,
					"cyan",
					"md",
					1,
					{ type: "circle", cx: x, cy: y, r: 5 },
					{ grow: 3 },
				);
				ctx.fillStyle = C.cyan;
				ctx.beginPath();
				ctx.arc(x, y, 5, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
		}

		// 병합 틀: 지금 합치는 key 의 열 하나를 L0 의 맨 위 줄부터 L1 까지 감싼다. 값을 가리지 않게 배경색은 없다.
		// 이 단계의 주인공인 선택 틀이라 한 단계 굵게 그린다 (kit/README.md "박스" 의 하한 규칙)
		const k = focusK("merge", t);
		if (k > 0) {
			const cols = TX.columns;
			let x = colX(cols[0].col);
			for (let i = 1; i < cols.length; i++) {
				x = lerp(
					x,
					colX(cols[i].col),
					tween(t, cols[i].at - FRAME_MOVE, FRAME_MOVE, ease.inOutCubic),
				);
			}
			ctx.globalAlpha =
				tween(t, TX.start - 0.3, 0.3) *
				(1 - tween(t, TX.end, 0.25, ease.inCubic));
			const top = L0_Y0 - 5;
			drawBox(
				ctx,
				{
					x: x + 1,
					y: top,
					w: COL_W - 2,
					h: L1_Y + ROW_H + 5 - top,
					r: theme.radius,
				},
				KIND.disk,
				1,
				{
					fill: 0,
					glow: k,
					glowSize: "lg",
					width: BOX.border + BOX.grow,
				},
			);
			ctx.globalAlpha = 1;
		}
	}

	// ───────── 06 ─────────

	const RECAP_HUE = {
		good: "green",
		bad: "red",
		warn: "yellow",
		now: "accent",
	};
	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		for (const row of recapRows) {
			applyAppear(row.el, t, row.at);
			if (!row.mark) continue;
			// 기호 색은 그 줄을 말하는 자막의 em 과 같다. 회색 기호(info)는 빛나지 않는다
			const hue = RECAP_HUE[row.tone];
			put(
				row.mark,
				"textShadow",
				hue
					? glowShadow(
							hue,
							"sm",
							t >= row.at ? 0.5 + flash(t, recapMarkAt(row)) : 0,
						)
					: "",
			);
		}
	}

	// ───────── side ─────────

	function drawSide(t) {
		code.update({
			reveal: revealAt(t),
			highlight: markAt(t),
			scroll: scrollAt(t),
			t,
			highlightAt: MARK_TIMES,
		});
		// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
		const r = px(theme.radius);
		put(code.el, "borderRadius", t >= LOG_ENTRIES[0].t ? `${r} ${r} 0 0` : r);
		log.update(t, LOG_ENTRIES);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(TW · TF · TG · TX · TL)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 쓰기 · flush · 병합 열은 대표만 달고, 타이핑 · 로그 줄 · 자막에는 달지 않는다
	const firstMark = (tone) => recapRows.find((r) => r.tone === tone);
	const lastMark = (tone) =>
		recapRows.filter((r) => r.tone === tone && r.group === 0).pop();
	const tombCol = TX.columns.find((c) => c.why === "tombstone");
	const CUES = [
		// 01: 흩어진 page 에 쓴다(red lg), 이어 쓰기 카드가 나오고, 끝에 붙인다(cyan lg)
		{ t: INTRO.inPlaceAt[0], id: "tick" },
		{ t: INTRO.inPlaceAt[2], id: "tick", gain: 0.6 },
		{ t: INTRO.cardB, id: "pop" },
		{ t: INTRO.appendAt[0], id: "move" },
		{ t: INTRO.appendAt[3], id: "move", gain: 0.6 },
		// 02: 첫 쓰기가 WAL 로(cyan lg), memtable 로(주황 lg) 날아가고, memtable 이 차서 immutable 이 되고(yellow lg),
		// 파일로 내려가(move) SSTable 이 되고(cyan lg), WAL 을 지우고(red 로 사라진다), SSTable 이 더 쌓이고,
		// 옛 값이 yellow 로 켜진다
		{ t: TW[0].walFrom, id: "move" },
		{ t: TW[0].memFrom, id: "move", gain: 0.7 },
		{ t: TF[0].seal, id: "tick" },
		{ t: TF[0].flush, id: "move" },
		{ t: TF[0].land, id: "pop" },
		{ t: TF[0].walGone, id: "tick", gain: 0.6 },
		{ t: TF[1].land, id: "pop", gain: 0.6 },
		{ t: TF[2].land, id: "pop", gain: 0.6 },
		{ t: TW[12].mem, id: "tick" },
		{ t: TW[13].mem, id: "tick", gain: 0.6 },
		// 03: memtable 에서 찾고(green lg), 다음 읽기는 bloom filter 가 없다고 답하고(yellow lg),
		// 다음 SSTable 을 읽어(cyan lg) 값을 찾는다(green lg)
		{ t: TG[0].done, id: "ok" },
		{ t: skipProbe.check, id: "tick" },
		{ t: skipProbe.answer, id: "tick", gain: 0.6 },
		{ t: readProbe.read, id: "move", gain: 0.7 },
		{ t: readProbe.hit, id: "ok" },
		// 04: tombstone 이 memtable 에 놓이고(red lg), 읽기가 그것을 만나 없음으로 답한다(red)
		{ t: deleted.mem, id: "err" },
		{ t: TG[2].done, id: "err", gain: 0.7 },
		// 05: L0 의 세 파일이 yellow 로 켜지고(key 범위가 겹친다), 넷째 SSTable 이 놓여 같은 yellow 로 합류하고,
		// 병합 틀이 움직이기 시작하고(cyan lg), tombstone 열이 red 가 되고, 버린 값이 사라지고, L1 의 두 파일이 green 이 된다
		{ t: TX.overlap, id: "tick" },
		{ t: TF[3].land, id: "pop" },
		{ t: TX.start, id: "move" },
		{ t: tombCol.at, id: "err", gain: 0.5 },
		{ t: TX.drop, id: "err" },
		{ t: CUT.level, id: "ok" },
		// 06: 얻는 것(+)의 기호와 치르는 값(−)의 마지막 기호가 반짝이고, 뒤의 두 묶음이 나타난다
		{ t: recapMarkAt(firstMark("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(lastMark("bad")), id: "err", gain: 0.6 },
		{ t: GROUP_AT[1], id: "pop", gain: 0.5 },
		{ t: GROUP_AT[2], id: "pop", gain: 0.5 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		CODE,
		LOG_ENTRIES,
		NOTES,
		NOTE_FIXED,
		TEXT,
		CARDS,
		OPS,
		KEYS.map(bloomAsk),
		mountEl.textContent,
		"쓰기 건 memtable L0 L1 SSTable 개 읽은 - / 0123456789 lsm.py log",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
