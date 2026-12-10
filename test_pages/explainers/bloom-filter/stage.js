/*
 * Bloom Filter 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 작은 예시(bit 32개 · hash 3개 · key 6개)의 자리와 판정, 큰 filter(bit 4096개)의 false positive 측정값은
 * createStage 때 model.js 로 모두 계산해 두고 (hash 는 MurmurHash3 x86 32bit), seek(t) 는 "t 에 어느 연산의 어디까지
 * 왔는가" 를 조회해 그리기만 한다. 자막 · 상자 · 로그 · 상태 줄의 숫자는 전부 model 의 값이다 (직접 적은 숫자가 없다).
 * seek 가 건드리는 속성은 매번 전부 다시 쓰고, canvas 는 매번 지우고 다시 그린다.
 *
 * 색: 뜻은 편 안에서 늘 같다.
 *   violet 집합에 넣는 key (종류 색) · blue 찾는 key (입력 · 질문) · cyan hash 가 가리키는 자리와 켜진 bit (경로 · 저장소)
 *   yellow 비교 중인 bit 와 "아마 있다" (확실하지 않은 답) · green "확실히 없다" 와 틀리지 않는 것 (확정) · 최적 k
 *   red false positive · false negative · 지워진 bit · bit 를 끄는 remove (틀린 답 · 비용)
 *   accent 지금 봐야 할 것 하나: 01 에서 처음 나오는 bit 배열의 이름, 05 의 식
 * 상자(key 칩 · 연산 칩 · hash 상자 · bit 칸 · 판정 칩 · 메모리 상자)의 테두리와 배경색은 kit 의 박스 규칙(.xk-box · putBox · drawBox)을 쓴다.
 */
import {
	applyAppear,
	clamp,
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
	mixColor,
	node,
	progress,
	pulse,
	put,
	putBox,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
	withGlow,
} from "../kit/kit.js";
import { buildSim, buildToy, fpRate, HASH_NAME } from "./model.js";

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 시각을 잡았다
const DURATION = 100;

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각)
const S = {
	why: 0,
	add: 11,
	find: 27.2,
	fp: 43,
	rate: 54,
	del: 74.8,
	recap: 90.6,
};

// 연출 시각표 (초)
const TL = {
	sideIn: 0.3,
	// 01 문제
	keys: 0.4,
	keyGap: 0.12,
	ask: 1.5,
	mem1: 2.4,
	bitsIn: 5.9,
	bitGap: 0.02,
	hashIn: 7.3,
	mem2: 8.5,
	// 02 넣기
	addFirst: 11.3,
	addRest: 16.9,
	addQuick: 0.8, // 나머지 key 하나를 넣는 시간
	addDup: 1.3, // 이미 1 인 bit 를 만나는 key 는 그 순간이 보이게 조금 더 준다
	addEnd: 21.9,
	stored: 22.6, // "key 자체는 filter 에 없다" 표시
	// 03 찾기
	findHit: 27.5,
	findMiss: 32.7,
	sweep: 37.9,
	sweepEach: 0.62,
	sweepEnd: 42.8,
	// 04 false positive
	fpAsk: 43.3,
	owners: 48.8,
	ownerGap: 0.35,
	fpMark: 50.2,
	fpEnd: 53.8,
	// 05 확률
	nSweep: 55,
	nSweepDur: 4,
	formula: 59.9,
	curveN: 60.4,
	curveDur: 1.4,
	swap: 64.4, // n 그래프가 사라지고 k 그래프가 나온다
	kSweep: 65.2,
	kEach: 0.28,
	curveK: 68.7,
	best: 70,
	// 06 지우기
	remove: 75.2,
	lost: 80,
	lostMark: 82.5,
	count: 85,
	dec: 85.9,
	found: 87.8,
	// 07 정리
	recapIn: 90.9,
};

// side 폭: 가장 긴 코드 줄(42자)이 최소 글자 크기로 한 줄에 드는 폭 (줄 번호 칸 · 창 안쪽 여백 · 테두리 포함 약 634)
const SIDE_W = 640;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 그 색을 낮춘 테두리만 보인다.
// 상태 색(yellow · green · red)은 종류 색으로 쓰지 않고 강조될 때의 색(hot)으로만 쓴다.
//   key:   집합에 넣는 key (뜻이 정해지지 않은 색)
//   query: 찾는 key (blue = 입력 · 질문)
//   hash:  hash 함수 (cyan = 경로 · 주소)
//   bit:   bit 칸. 32개가 줄지어 나오고 상태 색으로 자주 바뀌므로 회색이다. 1 인 칸은 cyan(저장소) 상태다
//   card:  판정 칩 · 메모리 상자. 종류가 따로 없어 회색이다
const KIND = {
	key: "violet",
	query: "blue",
	hash: "cyan",
	bit: "dim",
	card: "dim",
};
const boxClass = (kind) =>
	kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`;

// bloom.py: 화면의 계산과 같은 일을 하는 코드. 줄 번호(0부터)는 아래 CODE_MARKS 가 쓴다.
// mmh3(MurmurHash3 의 Python 묶음)만 있으면 이 16줄이 그대로 돌고 화면의 숫자가 나온다.
// mmh3.hash 는 부호 있는 32bit 값을 주지만 m 이 2 의 거듭제곱(32 · 4096)이라 % m 의 결과는 부호 없는 값일 때와 같다
const CODE = [
	"from math import exp, log",
	"from mmh3 import hash  # MurmurHash3 32bit",
	"m, k = 32, 3",
	"bits = [0] * m",
	"def add(key):",
	"    for seed in range(k):",
	"        bits[hash(key, seed) % m] = 1",
	"def contains(key):",
	"    for seed in range(k):",
	"        if bits[hash(key, seed) % m] == 0:",
	"            return False  # 확실히 없다",
	"    return True  # 아마 있다",
	"def fp_rate(n):  # 근사식",
	"    return (1 - exp(-k * n / m)) ** k",
	"def best_k(n):",
	"    return m / n * log(2)",
];
// 코드 한 글자를 치는 시간. 줄이 장면보다 먼저 다 나오도록 kit 의 기본 타이핑(motion.type)보다 빠르게 친다
const TYPE = 0.014;

// ── main 배치 (스테이지 px. main 왼쪽 위가 원점)
const PADC = 20; // canvas 를 main 보다 사방으로 이만큼 넓게 둔다 (가장자리 요소의 빛이 잘리지 않게)
// 작은 예시: 위에서부터 key 줄 · 연산 줄 · hash 상자 · bit 칸 · 자리 번호 · 이름표 줄 · 메모리 상자
const SET_H = 46;
const OP_Y = 78;
const OP_H = 50;
const OP_X = 270; // 연산 칩의 왼쪽 끝. 폭은 글자에 맞춘다
const HASH_Y = 180;
const HASH_H = 66;
const HASH_GAP = 28;
const BIT_Y = 332;
const BIT_H = 62;
const CELL_W = 31;
const IDX_Y = 398;
const IDX_H = 26;
const LABEL_Y = 430;
const LABEL_H = 28;
const MEM_Y = 508;
const MEM_H = 100;
// 큰 filter: 왼쪽은 bit 4096개의 그림, 오른쪽은 그래프
const MAP_X = 4;
const MAP_Y = 44;
const MAP_CELL = 6;
const PLOT = { x0: 528, x1: 1128, y0: 60, y1: 468 };
const Y_LABEL_W = 62; // 세로축 눈금 글자("50%")가 차지하는 폭. 그래프 제목은 그 왼쪽 끝에서 시작한다

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
// 비율 → 소수 한 자리 퍼센트 글자 (0.4703 → "47.0")
const pct1 = (x) => (Math.round(x * 1000) / 10).toFixed(1);

export function createStage(mountEl) {
	mountEl.classList.add("bloom");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const FONT = theme.font.mono;
	const BODY = theme.size.body;
	const SMALL = theme.size.small;
	const LEAD = theme.leading;

	// ───────── 미리 계산: 모델 ─────────

	const toy = buildToy();
	const sim = buildSim();
	const { m, k } = toy;
	const N = toy.members.length;
	const FULL = toy.filter;
	const rm = toy.removal;
	const fpQ = toy.falsePositive;
	const quote = (key) => `"${key}"`;
	const call = (fn, key) => `${fn}(${quote(key)})`;
	const dots = (list) => list.join(" · ");
	const BEST_K = Math.round(sim.bestK);
	const atBest = sim.byK[BEST_K - 1];
	const lastN = sim.byN[sim.byN.length - 1];
	// 한 key 에 bit 를 10개 쓸 때의 가장 좋은 hash 수와 그때의 false positive 확률 (정리의 "key 당 10 bit")
	const BITS_PER_KEY = 10;
	const K10 = Math.round(BITS_PER_KEY * Math.LN2);
	const FP10 = fpRate(BITS_PER_KEY, K10, 1);

	// ───────── 화면 틀 ─────────

	const frame = createFrame(mountEl, {
		command: "explain bloom-filter",
		title: "Bloom Filter",
		side: true,
		sideWidth: SIDE_W,
		// side 는 bloom.py 첫 줄이 쳐지기 시작할 때 나타난다. 그 전에는 빈 상자를 그리지 않는다
		sideAt: TL.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const main = frame.main;

	// ───────── 미리 계산: 연산 (넣기 · 찾기 · 지우기) ─────────

	const PITCH = W / m;
	const bitX = (p) => p * PITCH + (PITCH - CELL_W) / 2;
	const bitCx = (p) => p * PITCH + PITCH / 2;
	const HASH_W = (W - (k - 1) * HASH_GAP) / k;
	const hashX = (i) => i * (HASH_W + HASH_GAP);
	const hashCx = (i) => hashX(i) + HASH_W / 2;
	// 연산 칩의 폭: 글자 폭(고정폭 글꼴의 라틴 글자는 0.6em)에 좌우 여백과 테두리를 더한다.
	// 재지 않고 세므로 웹폰트가 오기 전에도 같은 값이다
	const CHIP_PAD = SP.boxPadX - BOX.grow + BOX.border;
	const chipWidth = (text) => [...text].length * BODY * 0.6 + 2 * CHIP_PAD;

	/*
	 * 연산 하나 = key 하나를 hash k 개에 넣어 자리를 구하고, 그 자리의 bit 에 일을 한다.
	 *   effects[i]: i 번째 hash 가 가리킨 bit 에서 일어나는 일
	 *     set 0 → 1 · dup 이미 1 · one 1 을 봄 · zero 0 을 봄 · clear 1 → 0 · dec counter − 1 · pos counter 가 0 보다 큼
	 *     (찾다가 0 을 만나면 거기서 멈추므로 effects 가 k 보다 짧을 수 있다)
	 *   tHash[i]: hash 상자에 자리가 찍히는 시각 · tBit[i]: 선이 bit 에 닿아 일이 일어나는 시각
	 *   tDone: 판정이 나오는 시각 · end: 이 연산의 표시가 사라지는 시각
	 *   group: 연달아 하는 연산 묶음. 묶음 안에서는 연산 칩이 다시 등장하지 않고 글자만 바뀐다
	 */
	const ops = [];
	function op(spec) {
		const pace = spec.pace;
		const tHash = spec.effects.map(
			(_, i) => spec.t0 + pace.lead + i * pace.gap,
		);
		const tBit = tHash.map((h) => h + pace.line);
		const last = tBit.length ? tBit[tBit.length - 1] : spec.t0;
		const text = spec.summary ? `add(key) × ${N}` : call(spec.kind, spec.key);
		const width = chipWidth(text);
		const o = {
			group: { start: spec.t0, end: spec.end },
			...spec,
			text,
			width,
			cx: OP_X + width / 2, // 선이 떠나는 자리 (칩의 아래 가운데)
			n: spec.effects.length,
			tHash,
			tBit,
			line: pace.line,
			tDone: last + (pace.after ?? 0.35),
		};
		ops.push(o);
		return o;
	}
	const PACE = {
		teach: { lead: 1.3, gap: 0.9, line: 0.5 },
		ask: { lead: 0.9, gap: 0.8, line: 0.45 },
		quick: { lead: 0.12, gap: 0.1, line: 0.3 },
		dup: { lead: 0.15, gap: 0.2, line: 0.3 },
		sweep: { lead: 0.08, gap: 0, line: 0.22, after: 0.08 },
		remove: { lead: 0.8, gap: 0.45, line: 0.4 },
		count: { lead: 0.3, gap: 0.27, line: 0.3 },
	};
	const VERDICT = {
		maybe: { text: "아마 있다", tone: "yellow" },
		no: { text: "확실히 없다", tone: "green" },
	};
	const verdictOf = (q) => (q.hit ? VERDICT.maybe : VERDICT.no);
	const checkEffects = (q) => q.checks.map((c) => (c.bit ? "one" : "zero"));

	// 01: 질문만 던진다 (아직 hash 를 구하지 않는다)
	const opAsk = op({
		kind: "contains",
		key: fpQ.key,
		positions: fpQ.positions,
		effects: [],
		t0: TL.ask,
		end: S.add,
		pace: PACE.ask,
		truth: "질문",
		open: true,
	});
	// 02: 첫 key 는 천천히, 나머지는 빠르게 넣는다
	const addOps = [];
	{
		const restGroup = { start: TL.addRest, end: TL.addEnd };
		let clock = TL.addRest;
		toy.adds.forEach((a, j) => {
			const dup = a.already.some(Boolean);
			const len = dup ? TL.addDup : TL.addQuick;
			const first = j === 0;
			addOps.push(
				op({
					kind: "add",
					key: a.key,
					positions: a.positions,
					effects: a.already.map((x) => (x ? "dup" : "set")),
					t0: first ? TL.addFirst : clock,
					end: first ? TL.addRest - 0.4 : clock + len,
					pace: first ? PACE.teach : dup ? PACE.dup : PACE.quick,
					truth: "넣는 key",
					...(first ? {} : { group: restGroup }),
				}),
			);
			if (!first) clock += len;
		});
	}
	// 다 넣은 뒤: key 6개가 hash 마다 한 자리씩 가리킨 것을 한꺼번에 보여 준다 (key 하나의 연산이 아니다)
	const opAll = op({
		kind: "add",
		key: null,
		summary: true,
		positions: [],
		effects: [],
		t0: TL.stored - 0.3,
		end: S.find - 0.3,
		pace: PACE.ask,
		truth: "넣은 key",
	});
	const FAN_AT = opAll.t0 + 0.4; // 요약의 선이 퍼지기 시작하는 시각
	// 03: 넣은 key, 넣지 않은 key 를 하나씩 찾고, 넣은 key 를 모두 다시 찾는다
	const opHit = op({
		kind: "contains",
		key: toy.present.key,
		positions: toy.present.positions,
		effects: checkEffects(toy.present),
		t0: TL.findHit,
		end: TL.findMiss - 0.4,
		pace: { ...PACE.ask, lead: 1, gap: 0.7 },
		truth: "넣은 key",
		verdict: verdictOf(toy.present),
		mark: { text: "✓ 맞다", tone: "dim" },
	});
	const opMiss = op({
		kind: "contains",
		key: toy.absent.key,
		positions: toy.absent.positions,
		effects: checkEffects(toy.absent),
		t0: TL.findMiss,
		end: TL.sweep - 0.4,
		pace: { ...PACE.ask, lead: 0.7 },
		truth: "넣지 않은 key",
		verdict: verdictOf(toy.absent),
		mark: { text: "✓ 맞다", tone: "dim" },
	});
	const sweepGroup = { start: TL.sweep, end: TL.sweepEnd };
	const sweepOps = toy.memberHits.map((q, j) =>
		op({
			kind: "contains",
			key: q.key,
			positions: q.positions,
			effects: checkEffects(q),
			t0: TL.sweep + j * TL.sweepEach,
			end: j === N - 1 ? TL.sweepEnd : TL.sweep + (j + 1) * TL.sweepEach,
			pace: PACE.sweep,
			truth: "넣은 key",
			verdict: verdictOf(q),
			group: sweepGroup,
		}),
	);
	const SWEEP_DONE = sweepOps[N - 1].tDone;
	// 04: 넣지 않았는데 세 자리가 모두 1 인 key
	const opFp = op({
		kind: "contains",
		key: fpQ.key,
		positions: fpQ.positions,
		effects: checkEffects(fpQ),
		t0: TL.fpAsk,
		end: TL.fpEnd,
		pace: PACE.ask,
		truth: "넣지 않은 key",
		verdict: verdictOf(fpQ),
		mark: { text: "✗ false positive", tone: "red", at: TL.fpMark },
	});
	// 06: bit 를 꺼서 지워 보고, counter 로 다시 해 본다
	const opRemove = op({
		kind: "remove",
		key: rm.victim,
		positions: rm.positions,
		effects: rm.positions.map(() => "clear"),
		t0: TL.remove,
		end: TL.lost - 0.4,
		pace: PACE.remove,
		truth: "지우는 key",
	});
	const opLost = op({
		kind: "contains",
		key: rm.other,
		positions: rm.after.positions,
		// 0 을 만난 자리가 방금 끈 bit 면 "확실히 없다" 의 근거가 아니라 잘못 꺼진 bit 다
		effects: rm.after.checks.map((c) =>
			c.bit ? "one" : rm.positions.includes(c.p) ? "gone" : "zero",
		),
		t0: TL.lost,
		end: TL.count - 0.4,
		pace: { ...PACE.ask, lead: 0.7, gap: 0.7, line: 0.4 },
		truth: "넣은 key",
		verdict: verdictOf(rm.after),
		mark: { text: "✗ false negative", tone: "red", at: TL.lostMark },
	});
	const opDec = op({
		kind: "remove",
		key: rm.victim,
		positions: rm.positions,
		effects: rm.positions.map(() => "dec"),
		t0: TL.dec,
		end: TL.found - 0.2,
		pace: PACE.count,
		truth: "지우는 key",
	});
	const opFound = op({
		kind: "contains",
		key: rm.other,
		positions: rm.afterCount.positions,
		effects: rm.afterCount.checks.map(() => "pos"),
		t0: TL.found,
		end: S.recap,
		pace: PACE.count,
		truth: "넣은 key",
		verdict: verdictOf(rm.afterCount),
		mark: { text: "✓ 맞다", tone: "dim" },
	});
	const opAt = (t) => ops.find((o) => t >= o.t0 && t < o.end) ?? null;

	// bit 가 바뀌는 사건 (시각 순)
	const setEvents = addOps
		.flatMap((o) =>
			o.effects.map((e, i) => ({ t: o.tBit[i], p: o.positions[i], e })),
		)
		.filter((ev) => ev.e === "set")
		.sort((a, b) => a.t - b.t);
	const clearEvents = opRemove.positions.map((p, i) => ({
		t: opRemove.tBit[i],
		p,
	}));
	const decEvents = opDec.positions.map((p, i) => ({ t: opDec.tBit[i], p }));
	const ADD_DONE = addOps.map((o) => o.tBit[o.n - 1]);
	const ALL_ADDED = ADD_DONE[N - 1];
	const REMOVED = opRemove.tBit[k - 1];
	const DEC_DONE = opDec.tBit[k - 1];

	// t 의 bit 배열: value[p] (bit 0 · 1, counter 일 때는 수), changed[p] (그 칸이 마지막으로 바뀐 시각)
	function cellsAt(t) {
		const counting = t >= TL.count;
		const value = new Array(m).fill(0);
		const changed = new Array(m).fill(Number.NaN);
		const cleared = new Set();
		if (t < S.del) {
			for (const ev of setEvents) {
				if (t < ev.t) break;
				value[ev.p] = 1;
				changed[ev.p] = ev.t;
			}
		} else if (!counting) {
			for (let p = 0; p < m; p++) value[p] = FULL.bits[p];
			for (const ev of clearEvents) {
				if (t < ev.t) break;
				value[ev.p] = 0;
				changed[ev.p] = ev.t;
				cleared.add(ev.p);
			}
		} else {
			// counter 로 바꾸며 key 6개를 다시 넣은 상태로 돌아간다 (꺼졌던 칸이 다시 켜진다)
			for (let p = 0; p < m; p++) value[p] = FULL.counts[p];
			for (const ev of clearEvents) changed[ev.p] = TL.count;
			for (const ev of decEvents) {
				if (t < ev.t) break;
				value[ev.p]--;
				changed[ev.p] = ev.t;
			}
		}
		let ones = 0;
		for (let p = 0; p < m; p++) if (value[p] > 0) ones++;
		let added = 0;
		for (const at of ADD_DONE) if (t >= at) added++;
		// 지운 뒤: bit 를 다 끈 뒤와 counter 를 다 내린 뒤
		const removed = (t >= REMOVED && t < TL.count) || t >= DEC_DONE;
		return { value, changed, cleared, counting, ones, added, removed };
	}

	// ───────── DOM: 작은 예시 ─────────

	const paint = setupCanvas(main, {
		x: -PADC,
		y: -PADC,
		width: W + 2 * PADC,
		height: H + 2 * PADC,
		className: "bloom-canvas",
	});
	const ctx = paint.ctx;

	const toyEl = node(main, "div", "bloom-toy");

	// key 줄: 집합의 key. filter 가 저장하는 것이 아니라 보는 사람이 견줘 보라고 늘 띄워 둔다
	const setRow = node(toyEl, "div", "bloom-set");
	setRow.style.height = px(SET_H);
	const setLabel = node(setRow, "span", "bloom-set-label");
	const keyChips = toy.members.map((key) =>
		node(setRow, "span", `${boxClass(KIND.key)} bloom-key`, key),
	);
	const setNote = node(setRow, "span", "bloom-set-note", "filter 안에는 없다");

	// 연산 줄: (key 의 실제 처지) [연산] → [filter 의 답] (맞았는지)
	const opRow = node(toyEl, "div", "bloom-op");
	Object.assign(opRow.style, { top: px(OP_Y), height: px(OP_H) });
	const truthEl = node(opRow, "span", "bloom-truth");
	truthEl.style.width = px(OP_X - 16);
	const opChip = node(opRow, "span", `${boxClass(KIND.query)} bloom-op-chip`);
	opChip.style.left = px(OP_X);
	const answer = node(opRow, "span", "bloom-answer");
	node(answer, "span", "bloom-arrow", "→");
	const verdictEl = node(
		answer,
		"span",
		`${boxClass(KIND.card)} bloom-verdict`,
	);
	const markEl = node(answer, "span", "bloom-mark");

	// hash 상자: 제목은 계산식, 안에는 그 값(자리)과 그 자리의 bit 에 한 일
	const hashBoxes = Array.from({ length: k }, (_, i) => {
		const el = node(toyEl, "div", `${boxClass(KIND.hash)} bloom-hash`);
		Object.assign(el.style, {
			left: px(hashX(i)),
			top: px(HASH_Y),
			width: px(HASH_W),
			height: px(HASH_H),
		});
		const title = node(el, "div", "xk-pane-title");
		const value = node(el, "span", "bloom-hash-value");
		const effect = node(el, "span", "bloom-hash-effect");
		return { el, title, value, effect };
	});

	// bit 칸과 자리 번호
	const cells = Array.from({ length: m }, (_, p) => {
		const el = node(toyEl, "div", `${boxClass(KIND.bit)} bloom-bit`);
		Object.assign(el.style, {
			left: px(bitX(p)),
			top: px(BIT_Y),
			width: px(CELL_W),
			height: px(BIT_H),
		});
		const index = node(toyEl, "span", "bloom-index", String(p));
		Object.assign(index.style, {
			left: px(p * PITCH),
			top: px(IDX_Y),
			width: px(PITCH),
			height: px(IDX_H),
		});
		return { el, index };
	});
	const arrayRow = node(toyEl, "div", "bloom-array");
	Object.assign(arrayRow.style, { top: px(LABEL_Y), height: px(LABEL_H) });
	const arrayName = node(arrayRow, "span", "bloom-array-name");
	const arrayHead = node(arrayName, "span", "bloom-array-head");
	const arrayTail = node(arrayName, "span", "bloom-array-tail");
	const arrayCount = node(arrayRow, "span", "bloom-array-count");
	const arrayCountLabel = node(arrayCount, "span", "bloom-dim");
	const arrayCountNum = node(arrayCount, "span", "bloom-cyan bloom-strong");
	node(arrayCount, "span", "bloom-dim", `/${m}`);

	// false positive 의 세 자리를 켠 key: 자리 번호 아래에 "자리 ← key" 로 적는다.
	// 글자 폭은 고정폭 글꼴의 칸 수로 센다 (라틴 0.6em). 옆 이름표나 줄 양 끝의 글자와 겹치면 아랫줄로 내린다
	const LATIN = 0.6;
	const ownerLabels = [];
	{
		const textW = (s) => [...s].length * SMALL * LATIN;
		// 첫 줄의 양 끝에는 bit 배열 이름과 1 인 bit 수가 있다
		const taken = [
			[
				[0, 300],
				[W - 250, W],
			],
			[],
		];
		fpQ.positions.forEach((p, i) => {
			const head = `${p} ← `;
			const w = textW(head + toy.fpOwners[i]);
			const left = clamp(bitCx(p) - w / 2, 0, W - w);
			let row = taken.length - 1;
			for (let r = 0; r < taken.length; r++) {
				if (taken[r].every(([a, b]) => left + w + 14 <= a || left >= b + 14)) {
					row = r;
					break;
				}
			}
			taken[row].push([left, left + w]);
			const el = node(toyEl, "span", "bloom-owner");
			Object.assign(el.style, {
				left: px(left),
				top: px(LABEL_Y + row * LABEL_H),
				height: px(LABEL_H),
			});
			node(el, "span", "bloom-dim", head);
			node(el, "span", "bloom-violet", toy.fpOwners[i]);
			ownerLabels.push({
				el,
				key: toy.fpOwners[i],
				at: TL.owners + i * TL.ownerGap,
			});
		});
	}
	const ownerAt = new Map(ownerLabels.map((o) => [o.key, o.at]));

	// 메모리 상자: key 문자열을 그대로 둘 때와 bit 배열의 크기를 같은 눈금의 막대로 견준다
	const COUNTER_BITS = m * toy.counterBits;
	const memBox = node(toyEl, "div", `${boxClass(KIND.card)} bloom-mem`);
	Object.assign(memBox.style, {
		top: px(MEM_Y),
		width: px(W),
		height: px(MEM_H),
	});
	node(memBox, "div", "xk-pane-title", "메모리");
	const memRows = [
		{ label: `key 문자열 ${N}개를 그대로 저장`, bar: "gray" },
		{ label: "", bar: "cyan" },
	].map((r) => {
		const row = node(memBox, "div", "bloom-mem-row");
		const label = node(row, "span", "bloom-mem-label", r.label);
		const track = node(row, "span", "bloom-mem-track");
		const bar = node(track, "span", `bloom-mem-bar bloom-mem-${r.bar}`);
		const value = node(row, "span", "bloom-mem-value");
		return { row, label, bar, value };
	});
	const bytesText = (bits) => `${bits / 8} byte = ${bits} bit`;
	put(memRows[0].value, "text", bytesText(toy.keyBits));

	// ───────── DOM: 큰 filter 의 식, 정리 ─────────

	const formulaEl = node(main, "div", "bloom-formula");
	Object.assign(formulaEl.style, {
		left: px(PLOT.x0 + 28),
		top: px(PLOT.y0 + 21),
	});
	node(formulaEl, "span", "bloom-dim", "식 ≈ ");
	const formulaText = node(formulaEl, "span", "bloom-accent bloom-strong");
	formulaText.innerHTML = "(1 − e<sup>−kn/m</sup>)<sup>k</sup>";

	// 07: 정리. 한 줄씩이고, 가장 긴 줄이 main 폭에 닿도록 묶음 전체를 키운다 (ready 때 잰다)
	const RECAP = [
		{
			title: "쓰이는 곳",
			mark: "·",
			tone: "use",
			items: [
				"Bigtable · Cassandra · RocksDB: key 가 없는 SSTable 읽기를 줄인다",
				"PostgreSQL bloom index: 조건에 맞지 않는 행을 먼저 거른다",
			],
		},
		{
			title: "장점",
			mark: "+",
			tone: "good",
			items: [
				"'없다'는 답은 틀리지 않는다 (false negative 가 없다)",
				`메모리가 작다: key 당 ${BITS_PER_KEY} bit · hash ${K10}개면 식으로 false positive ${pct1(FP10)}%`,
			],
		},
		{
			title: "한계",
			mark: "−",
			tone: "bad",
			items: [
				"'있다'는 답은 틀릴 수 있어 원본에서 다시 확인해야 한다",
				`지울 수 없다. counting Bloom filter 는 지우지만 메모리가 ${toy.counterBits}배 든다`,
				"그 counter 가 넘치거나 없는 key 를 지우면 false negative 가 날 수 있다",
				"예상보다 많은 key 를 넣으면 false positive 가 빠르게 는다",
			],
		},
	];
	const recapEl = node(main, "div", "bloom-recap");
	const RECAP_LEAD = 1.5;
	recapEl.style.setProperty("--bloom-recap-lead", String(RECAP_LEAD));
	const recapItems = [];
	const recapMarks = [];
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 기호가 빛나는 시각
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		recapItems.push(node(recapEl, "div", "bloom-recap-title", group.title));
		for (const text of group.items) {
			const item = node(
				recapEl,
				"div",
				`bloom-recap-item bloom-recap-${group.tone}`,
			);
			const mark = node(item, "span", "bloom-recap-mark", group.mark);
			node(item, "span", "bloom-recap-text", text);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}
	const nRecapItems = recapMarks.length;
	const recapFixed =
		RECAP.length * BODY * LEAD + nRecapItems * BODY * RECAP_LEAD;
	const recapGaps = nRecapItems + 2.5 * (RECAP.length - 1);
	function layoutRecap() {
		let natural = 0;
		for (const mk of recapMarks) {
			// 기호와 글자의 폭 (줄 상자는 정리 묶음의 폭으로 늘어나 있어 잴 수 없다)
			natural = Math.max(
				natural,
				mk.el.offsetWidth + mk.el.nextSibling.offsetWidth,
			);
		}
		const MIN_GAP = 12;
		const scale = Math.max(
			1,
			Math.min(
				W / Math.max(1, natural),
				theme.size.caption / BODY,
				H / (recapFixed + recapGaps * MIN_GAP),
			),
		);
		const gap = (H / scale - recapFixed) / recapGaps;
		put(recapEl, "width", px(W / scale));
		put(recapEl, "height", px(H / scale));
		put(recapEl, "scale", num(scale));
		put(recapEl, "--bloom-recap-gap", px(gap));
		put(recapEl, "--bloom-recap-group-gap", px(gap * 2.5));
	}
	layoutRecap();

	// ───────── DOM: side ─────────

	// 위: bloom.py. 아래: 계산 결과 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고,
	// 코드 창은 side 의 나머지를 kit fit 으로 채운다
	const TITLE_UP = (SMALL * LEAD) / 2;
	const TITLE_IN = TITLE_UP + SP.border;
	const LOG_ROWS = 4;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: "bloom.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "계산 결과" });

	// 코드 줄이 쳐지는 시각: 장면이 그 코드를 쓰기 전에 묶음째로 나온다
	const codeEvents = [];
	for (const [from, to, at] of [
		[0, 2, TL.sideIn],
		[2, 4, TL.bitsIn - 0.3],
		[4, 7, S.add + 0.1],
		[7, 12, S.find + 0.1],
		[12, 14, TL.formula - 0.2],
		[14, 16, TL.best - 0.3],
	]) {
		let clock = at;
		for (let i = from; i < to; i++) {
			const dur = Math.max(1, [...CODE[i]].length) * TYPE;
			codeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.06;
		}
	}
	function revealAt(t) {
		let reveal = 0;
		for (let i = 0; i < codeEvents.length; i++) {
			const ev = codeEvents[i];
			if (t >= ev.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= ev.start) reveal = i + progress(t, ev.start, ev.end);
			break;
		}
		return reveal;
	}
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const CODE_MARKS = [
		[codeEvents[3].end, 3],
		[S.add, null],
		[addOps[0].tHash[0], [5, 6]],
		[TL.stored - 0.2, null],
		[opHit.tHash[0], 9],
		[opHit.tDone, 11],
		[opMiss.t0, 9],
		[opMiss.tDone, 10],
		[TL.sweep, 11],
		[opFp.t0, 9],
		[opFp.tDone, 11],
		[TL.owners, null],
		[codeEvents[13].end, 13],
		[TL.swap, null],
		[codeEvents[15].end, 15],
		[S.del, null],
		[opLost.tHash[0], 9],
		[opLost.tDone, 10],
		[TL.count, null],
		[opFound.tHash[0], 9],
		[opFound.tDone, 11],
		[S.recap, null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	const bitList = (o) => dots(o.positions.slice(0, o.n).map(String));
	const dupCount = toy.adds.reduce(
		(a, x) => a + x.already.filter(Boolean).length,
		0,
	);
	// key 둘이 함께 쓰는 자리 (counter 가 2)
	const twice = [];
	for (let p = 0; p < m; p++) if (FULL.counts[p] === 2) twice.push(p);
	const LOG = [
		{
			t: TL.mem1 + 0.5,
			title: `key 문자열 ${N}개를 그대로 저장`,
			detail: `${toy.keyBytes} byte = ${toy.keyBits} bit`,
		},
		{
			t: TL.mem2 + 0.5,
			title: `Bloom filter: bit ${m}개 · hash ${k}개`,
			detail: `${m / 8} byte = ${m} bit · 처음에는 전부 0`,
		},
		{
			t: addOps[0].tDone,
			title: call("add", addOps[0].key),
			detail: `bit ${bitList(addOps[0])} 을 1 로`,
		},
		{
			t: ALL_ADDED + 0.2,
			title: `add ${N - 1}번 더: ${toy.members[1]} ~ ${toy.members[N - 1]}`,
			detail: `1 인 bit ${toy.ones}/${m} · 이미 1 이던 자리 ${dupCount}번`,
		},
		{
			t: opHit.tDone + 0.1,
			title: call("contains", opHit.key),
			detail: `bit ${bitList(opHit)} 모두 1 → 아마 있다`,
			tone: "warn",
		},
		{
			t: opMiss.tDone + 0.1,
			title: call("contains", opMiss.key),
			detail: `bit ${opMiss.positions[opMiss.n - 1]} 이 0 → 확실히 없다`,
			tone: "good",
		},
		{
			t: SWEEP_DONE + 0.1,
			title: `넣은 key ${N}개를 다시 찾음`,
			detail: `${N}개 모두 아마 있다 · false negative 0`,
			tone: "good",
		},
		{
			t: opFp.tDone + 0.1,
			title: call("contains", opFp.key),
			detail: `bit ${bitList(opFp)} 모두 1 → 아마 있다`,
			tone: "warn",
		},
		{
			t: TL.fpMark + 0.1,
			title: `false positive: ${opFp.key} 는 넣은 적 없다`,
			detail: `bit 를 켠 key: ${dots(toy.fpOwners)}`,
			tone: "bad",
		},
		{
			t: TL.nSweep + TL.nSweepDur + 0.1,
			title: `bit ${sim.m}개 · hash ${sim.k}개 · key ${lastN.n}개`,
			detail: `측정 ${pct1(lastN.measured)}% · 식 ${pct1(lastN.formula)}%`,
			tone: "bad",
		},
		{
			t: TL.best + 0.5,
			title: `key ${sim.nFixed}개 · 최적 k = ${sim.bestK.toFixed(1)}`,
			detail: `k ${BEST_K}: 측정 ${pct1(atBest.measured)}% · 식 ${pct1(atBest.formula)}%`,
			tone: "good",
		},
		{
			t: opLost.tDone + 0.1,
			title: `${call("remove", rm.victim)} 뒤 ${call("contains", rm.other)}`,
			detail: `bit ${rm.shared} 이 0 → 확실히 없다 (틀림)`,
			tone: "bad",
		},
		{
			// 꺼졌던 bit 가 다시 켜지는 까닭: counter 배열에 key 를 처음부터 다시 넣는다
			t: TL.count,
			title: `counter 배열에 key ${N}개를 다시 넣음`,
			detail: `key 둘이 쓰는 자리 ${dots(twice.map(String))} 는 counter 2`,
		},
		{
			t: opFound.tDone + 0.1,
			title: `counter 로 ${call("remove", rm.victim)}`,
			detail: `counter ${rm.shared}: ${FULL.counts[rm.shared]} → ${rm.counts[rm.shared]} · ${rm.other} → 아마 있다`,
			tone: "good",
		},
	];

	// ───────── 자막 ─────────
	// 숫자와 key 이름은 model 에서 온다. &nbsp; 는 줄이 바뀔 때 조사나 한 묶음이 갈라지지 않게 묶는다
	const CAPTIONS = [
		{
			start: 0.3,
			end: 5.4,
			html: 'key 가 <em class="blue">집합에 있는지</em> 답하려면 보통 key 를 전부 저장한다. key&nbsp;가 늘수록 메모리도 는다.',
		},
		{
			start: 5.4,
			end: S.add,
			html: "Bloom filter 는 key 를 저장하지 않는다. <em>bit 배열</em>&nbsp;하나와 hash 함수 몇 개만 쓴다.",
		},
		{
			start: S.add,
			end: 16.6,
			html: `key 를 넣을 때는 hash 함수 <em class="cyan">k 개</em>로 자리 k 개를 구해 그&nbsp;bit&nbsp;를 1 로 바꾼다. 여기서는 k&nbsp;=&nbsp;${k} 이다.`,
		},
		{
			start: 16.6,
			end: 22.2,
			html: '나머지 key 도 같은 방법으로 넣는다. <em class="yellow">이미 1 인 bit</em> 는 그대로&nbsp;1&nbsp;이다.',
		},
		{
			start: 22.2,
			end: S.find,
			html: `이 예시에서 key ${N}개가 bit ${m}개 중 <em class="cyan">${toy.ones}개</em>를 켰다. key&nbsp;자체는 filter 어디에도 없다.`,
		},
		{
			start: S.find,
			end: 32.4,
			html: '찾을 때는 같은 hash 로 같은 자리를 본다. 세 bit 가 모두 1&nbsp;이면 <em class="yellow">아마 있다</em>고 답한다.',
		},
		{
			start: 32.4,
			end: 37.6,
			html: '하나라도 0 이면 <em class="green">확실히 없다</em>. 넣은 key 라면 그 bit 가 1&nbsp;이었을&nbsp;것이다.',
		},
		{
			start: 37.6,
			end: S.fp,
			html: 'bit 는 0 으로 돌아가지 않으므로 넣은 key 는 늘 통과한다. <em class="green">false negative 가 없다</em>.',
		},
		{
			start: S.fp,
			end: 48.4,
			html: `넣은 적 없는 ${quote(fpQ.key)} 를 찾아본다. 이 예시에서 세&nbsp;자리가 모두 1 이라 <em class="yellow">아마 있다</em>고 나온다.`,
		},
		{
			start: 48.4,
			end: S.rate,
			html: '다른 key 들이 켠 bit 와 우연히 겹친 것이다. 없는 key&nbsp;를 있다고 답하는 <em class="red">false positive</em> 다.',
		},
		{
			start: S.rate,
			end: 59.6,
			html: `key 를 많이 넣을수록 1 인 bit 가 늘어 <em class="red">false positive</em>&nbsp;도 잦아진다. bit&nbsp;${sim.m}개로 재 본다.`,
		},
		{
			start: 59.6,
			// 그래프가 바뀌는 동안(TL.swap ~ TL.kSweep)에는 이 자막이 남고, 다음 자막은 k 그래프의 첫 점과 함께 시작한다
			end: TL.kSweep,
			html: "그 확률은 약 <em>(1 − e<sup>−kn/m</sup>)<sup>k</sup></em> 이다. 이 예시의 측정값이 식을&nbsp;따라간다.",
		},
		{
			start: TL.kSweep,
			end: 69.6,
			html: "k 를 늘리면 0 을 만날 자리가 늘지만 bit 도 빨리 찬다. 그래서 확률이 줄다가 다시 는다.",
		},
		{
			start: 69.6,
			end: S.del,
			html: '<em class="green">k = (m/n) · ln 2</em> 일 때 가장 낮다. 이때&nbsp;bit&nbsp;의&nbsp;절반쯤이 1&nbsp;이다.',
		},
		{
			start: S.del,
			end: 79.8,
			html: `<em class="red">지우기는 안 된다</em>. ${quote(rm.victim)} 의 bit 를 0 으로 끄면 그&nbsp;bit&nbsp;를 같이 쓰던 key 가 피해를 본다.`,
		},
		{
			start: 79.8,
			end: 84.8,
			html: `이 예시에서 넣은 key ${quote(rm.other)} 이 확실히 없다고 나온다. 없어야 할 <em class="red">false negative</em> 가 생긴다.`,
		},
		{
			start: 84.8,
			end: S.recap,
			html: 'counting Bloom filter 는 bit 대신 <em class="cyan">counter</em> 를 둔다. 넣을 때 +1, 지울 때 −1 이라 지울 수 있다.',
		},
		{
			start: S.recap,
			end: 96.1,
			html: "Bigtable, Cassandra, RocksDB 는 Bloom filter 를 SSTable(Sorted String Table) 마다 둘 수 있다.",
		},
		{
			// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
			start: 96.1,
			end: DURATION + 1,
			html: '<em class="green">없다</em>는 답은 늘 맞고 <em class="yellow">있다</em>는 가끔 틀린다. 그 대신 key&nbsp;를 저장하지 않아 메모리가 작다.',
		},
	];

	// 정지 중에 단계로 옮겨 갈 때 보여 줄 시각: 그 단계의 핵심 장면과 숫자가 다 나온 뒤
	const POSTER = {
		why: 10, // key 줄 · 질문 · hash 상자 · 빈 bit 배열 · 메모리 막대 둘이 다 나온 뒤
		add: 25.5, // key 6개를 다 넣고 1 인 bit 수가 찍힌 뒤
		find: 36.8, // 넣지 않은 key 가 0 을 만나 "확실히 없다" 가 나온 화면
		fp: 52, // 세 자리를 켠 key 와 false positive 표시가 다 나온 뒤
		rate: 73, // k 그래프에 최적 k 가 표시된 뒤
		del: 83.8, // bit 를 끈 뒤 넣은 key 가 없다고 나온 화면
		recap: 99, // 정리 줄이 다 나온 뒤
	};
	const steps = [
		["why", "문제: 집합에 있나?", S.why, S.add],
		["add", "넣기: k 자리의 bit 를 1 로", S.add, S.find],
		["find", "찾기: 0 이 하나라도 있으면 없다", S.find, S.fp],
		["fp", "false positive: 우연히 겹친 bit", S.fp, S.rate],
		["rate", "확률과 최적 hash 수", S.rate, S.del],
		["del", "지우기와 counting Bloom filter", S.del, S.recap],
		["recap", "쓰이는 곳, 장점과 한계", S.recap, DURATION],
	].map(([id, title, start, end], i) => ({
		id,
		label: String(i + 1).padStart(2, "0"),
		title,
		start,
		end,
		poster: POSTER[id],
	}));

	// 장면 전환: 앞 장면이 다 사라진 뒤에 다음 장면이 같은 자리에 나타난다
	const fadeOut = (t, at) => 1 - tween(t, at, MO.exit, ease.inCubic);
	const fadeIn = (t, at) => tween(t, at + MO.exit, MO.enter);
	const toyAlpha = (t) =>
		t < S.del ? fadeOut(t, S.rate) : fadeIn(t, S.del) * fadeOut(t, S.recap);
	const simAlpha = (t) => fadeIn(t, S.rate) * fadeOut(t, S.del);

	// ───────── seek ─────────

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		const st = cellsAt(t);
		const cur = opAt(t);
		frame.update(t, { steps, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawSet(t, st, cur);
		drawOp(t, cur);
		drawHash(t, cur, st);
		drawCells(t, st, cur);
		drawMem(t, st);
		drawFormula(t);
		drawRecap(t);
		code.update({
			reveal: revealAt(t),
			highlight: highlightAt(t),
			t,
			highlightAt: codeLineAt,
		});
		log.update(t, LOG);
		paint.clear();
		ctx.translate(PADC, PADC);
		drawLines(t, cur);
		drawSim(t);
		frame.setStatus(statusAt(t, st), t);
	}

	// 연산 묶음이 화면에 보이는 정도 (등장 · 퇴장)
	const groupShown = (t, o) =>
		tween(t, o.group.start, MO.enter) *
		(1 - tween(t, o.group.end - MO.exit, MO.exit, ease.inCubic));

	// key 줄
	function drawSet(t, st, cur) {
		const alpha = toyAlpha(t);
		put(toyEl, "visibility", alpha > 0 ? "inherit" : "hidden");
		put(toyEl, "opacity", num(alpha));
		applyAppear(setLabel, t, TL.keys);
		put(
			setLabel,
			"text",
			t < S.add ? "집합의 key" : `넣은 key ${st.added}/${N}`,
		);
		applyAppear(setNote, t, TL.stored);
		// 06 에서는 지운 key 의 수를 적는다: 넣은 key 수 − 지운 key 수 = 상태 줄의 n
		const erasing = t >= S.del;
		put(
			setNote,
			"text",
			erasing ? `지운 key ${st.removed ? 1 : 0}` : "filter 안에는 없다",
		);
		put(setNote, "color", erasing && st.removed ? C.red : C.dim);
		put(
			setNote,
			"textShadow",
			erasing && st.removed
				? glowShadow("red", "sm", 0.5 + flash(t, [REMOVED, DEC_DONE]))
				: "",
		);
		keyChips.forEach((el, j) => {
			const key = toy.members[j];
			applyAppear(el, t, TL.keys + j * TL.keyGap);
			const gone = st.removed && key === rm.victim;
			// 지금 넣거나 찾는 key, false positive 의 bit 를 켠 key 는 자기 종류 색으로 강조된다
			const working = cur != null && cur.key === key && cur !== opAsk;
			const owner =
				ownerAt.has(key) && t >= ownerAt.get(key) && t < opFp.end - MO.exit;
			const on = working || owner;
			putBox(el, KIND.key, gone || on ? 1 : 0, {
				hot: gone ? "red" : undefined,
				fill: gone ? 0.5 : on ? 1 : 0,
				glow: gone
					? 0
					: owner
						? 0.5 + flash(t, ownerAt.get(key))
						: working
							? 0.5
							: 0,
			});
			put(el, "color", gone ? C.dim : C.fg);
			put(el, "textDecoration", gone ? "line-through" : "none");
		});
	}

	// 연산 줄: 연산 칩, 그 key 의 실제 처지, filter 의 답.
	// 보이지 않을 때도 모든 속성을 다시 쓴다 (앞서 그린 연산의 글자 · 색이 남지 않게)
	function drawOp(t, cur) {
		const shown = cur ? groupShown(t, cur) : 0;
		put(opRow, "visibility", shown > 0 ? "inherit" : "hidden");
		put(opRow, "opacity", num(shown));
		put(
			opRow,
			"transform",
			`translateY(${px(cur ? (1 - tween(t, cur.group.start, MO.enter)) * MO.rise : 0)})`,
		);
		put(truthEl, "text", cur ? cur.truth : "");
		put(opChip, "text", cur ? cur.text : "");
		put(opChip, "width", px(cur ? cur.width : 0));
		put(answer, "left", px(OP_X + (cur ? cur.width : 0) + 14));
		// bit 를 끄는 remove 는 해서는 안 되는 연산이라 red 로 강조한다 (counter 의 remove 는 key 색 그대로다)
		putBox(opChip, cur?.kind === "contains" ? KIND.query : KIND.key, 1, {
			hot: cur === opRemove ? "red" : undefined,
			glow: cur ? 0.4 + 0.3 * pulse(t - cur.group.start) : 0,
		});

		// 답: 01 의 질문은 아직 정해지지 않아 점선이고, 묶음으로 찾을 때는 첫 답이 나온 뒤로 계속 보인다
		const open = cur?.open === true;
		const sweeping = cur?.group === sweepGroup;
		const at = !cur ? 0 : sweeping ? sweepOps[0].tDone : cur.tDone;
		const v = cur?.verdict ?? null;
		const has = open || (v != null && t >= at);
		const pop = !has
			? 0
			: open
				? tween(t, cur.t0 + 0.4, MO.enter)
				: tween(t, at, 0.3);
		put(answer, "visibility", has ? "inherit" : "hidden");
		put(answer, "opacity", num(pop));
		put(verdictEl, "text", open ? "있다? 없다?" : v && has ? v.text : "");
		put(verdictEl, "borderStyle", open ? "dashed" : "solid");
		put(verdictEl, "color", v && has ? C[v.tone] : C.dim);
		// 판정이 나온 순간이 지금 봐야 할 것이다 (lg). 틀린 답임이 밝혀지면 빛을 거둔다
		const judged = v != null && has;
		const wrong = judged && cur.mark?.tone === "red" && t >= cur.mark.at;
		putBox(verdictEl, KIND.card, judged ? 1 : 0, {
			hot: judged ? v.tone : undefined,
			glow: judged && !wrong ? 0.6 + flash(t, at) : 0,
			glowSize: "lg",
		});
		let mark = judged ? (cur.mark ?? null) : null;
		let markAt = cur?.mark?.at ?? at + 0.3;
		if (judged && sweeping) {
			let passed = 0;
			for (const o of sweepOps) if (t >= o.tDone) passed++;
			const all = passed === N;
			mark = {
				text: all ? `✓ ${N}/${N} 모두 통과` : `${passed}/${N} 통과`,
				tone: all ? "green" : "dim",
			};
			markAt = all ? SWEEP_DONE : at;
		}
		const on = mark != null && t >= markAt;
		const lit = on && mark.tone !== "dim";
		put(markEl, "text", on ? mark.text : "");
		put(markEl, "color", lit ? C[mark.tone] : C.dim);
		put(markEl, "opacity", num(on ? tween(t, markAt, 0.3) : 0));
		put(
			markEl,
			"textShadow",
			lit ? glowShadow(mark.tone, "sm", 0.7 + flash(t, markAt)) : "",
		);
	}

	const EFFECT = {
		set: { text: "bit 를 1 로", tone: "cyan" },
		dup: { text: "이미 1", tone: "yellow" },
		one: { text: "bit 는 1", tone: "yellow" },
		zero: { text: "bit 는 0", tone: "green" },
		gone: { text: "bit 는 0", tone: "red" },
		clear: { text: "bit 를 0 으로", tone: "red" },
		dec: { text: "counter − 1", tone: "cyan" },
		pos: { text: "0 보다 크다", tone: "yellow" },
	};

	// hash 상자
	function drawHash(t, cur, st) {
		const idle = cur == null || cur === opAsk;
		const summary = !idle && cur.summary === true;
		hashBoxes.forEach((h, i) => {
			applyAppear(h.el, t, TL.hashIn + i * 0.15);
			put(
				h.title,
				"text",
				`hash(${idle || summary ? "key" : quote(cur.key)}, ${i}) % ${m}`,
			);
			if (idle || summary) {
				// 쉬는 동안: hash 가 하는 일. 요약: key 6개가 이 hash 로 가리킨 자리의 수
				const on = summary && t >= FAN_AT;
				put(h.value, "text", summary ? (on ? `= 자리 ${N}개` : "") : "= ?");
				put(h.value, "color", on ? C.cyan : C.dim);
				put(
					h.value,
					"textShadow",
					on ? glowShadow("cyan", "sm", 0.6 + flash(t, FAN_AT)) : "",
				);
				put(
					h.effect,
					"text",
					summary ? (on ? "그 bit 를 1 로" : "") : `0 ~ ${m - 1} 중 한 자리`,
				);
				put(h.effect, "color", on ? C.cyan : C.dim);
				put(h.effect, "textShadow", "");
				putBox(h.el, KIND.hash, on ? 1 : 0, {
					fill: on ? 0.6 : 0,
					glow: on ? 0.3 + flash(t, FAN_AT) : 0,
				});
				return;
			}
			const computed = i < cur.n && t >= cur.tHash[i];
			const landed = computed && t >= cur.tBit[i];
			// 0 을 만나 멈춘 뒤의 hash 는 구하지 않는다
			const skipped = i >= cur.n && t >= cur.tDone;
			put(h.value, "text", computed ? `= ${cur.positions[i]}` : "");
			put(h.value, "color", C.cyan);
			put(
				h.value,
				"textShadow",
				computed ? glowShadow("cyan", "sm", 0.6 + flash(t, cur.tHash[i])) : "",
			);
			const eff = landed ? EFFECT[cur.effects[i]] : null;
			put(
				h.effect,
				"text",
				eff
					? cur.effects[i] === "pos" || cur.effects[i] === "dec"
						? `${eff.text} (${st.value[cur.positions[i]]})`
						: eff.text
					: skipped
						? "보지 않는다"
						: "",
			);
			put(h.effect, "color", eff ? C[eff.tone] : C.dim);
			put(
				h.effect,
				"textShadow",
				eff ? glowShadow(eff.tone, "sm", 0.5 + flash(t, cur.tBit[i])) : "",
			);
			// 자리를 구한 hash 상자는 자기 종류 색으로 강조된다
			putBox(h.el, KIND.hash, computed ? 1 : 0, {
				fill: computed ? 0.6 : 0,
				glow: computed ? 0.3 + flash(t, cur.tHash[i]) : 0,
			});
		});
	}

	// bit 칸 · 자리 번호 · 배열 이름 · false positive 의 bit 를 켠 key
	function drawCells(t, st, cur) {
		// 지금 연산이 건드린 칸: p → effects 의 번호
		const touched = new Map();
		const aimed = new Set();
		let latest = -1; // 가장 최근에 선이 닿은 칸의 effects 번호
		if (cur && cur !== opAsk) {
			for (let i = 0; i < cur.n; i++) {
				if (t >= cur.tHash[i]) aimed.add(cur.positions[i]);
				if (t >= cur.tBit[i]) {
					touched.set(cur.positions[i], i);
					latest = i;
				}
			}
		}
		// 큰 빛(lg)은 화면에 하나만 둔다: 방금 선이 닿은 칸 하나, 판정이 나온 뒤에는 판정 칩이다
		const verdictOn =
			cur?.verdict != null &&
			t >= (cur.group === sweepGroup ? sweepOps[0].tDone : cur.tDone);
		for (let p = 0; p < m; p++) {
			const c = cells[p];
			const at = TL.bitsIn + p * TL.bitGap;
			applyAppear(c.el, t, at);
			applyAppear(c.index, t, at);
			const v = st.value[p];
			const on = v > 0;
			// 평소: 1 인 칸은 cyan 상태(저장된 bit), 0 인 칸은 회색 테두리만. 바뀐 순간 한 번 빛난다
			let hot = "cyan";
			let emph = on ? 1 : 0;
			let fill = on ? 0.7 : 0;
			let glow = on ? flash(t, st.changed[p]) : 0;
			let size = "md";
			let ink = on ? C.fg : C.dim;
			if (st.cleared.has(p)) {
				// 꺼진 bit 는 counter 로 바꾸기 전까지 red 로 남는다 (지워진 자리)
				hot = "red";
				emph = 1;
				fill = 0.5;
				glow = flash(t, st.changed[p]);
				ink = C.red;
			}
			const i = touched.get(p);
			if (i != null) {
				const e = cur.effects[i];
				const hit = flash(t, cur.tBit[i]);
				if (e === "set" || e === "dec") {
					// 지금 이 연산이 켠(내린) 칸은 연산이 끝날 때까지 은은히 빛난다
					glow = on ? 0.5 + hit : hit;
					size = hit > 0 && i === latest && !verdictOn ? "lg" : "md";
				} else {
					// 비교한 칸 · 이미 1 이던 칸은 yellow, 0 을 본 칸은 green, 끈 칸과 꺼진 칸을 본 것은 red 다
					hot = EFFECT[e].tone;
					emph = 1;
					fill = 1;
					glow = 0.5 + hit;
					size = hit > 0 && i === latest && !verdictOn ? "lg" : "md";
					if (e === "zero" || e === "clear" || e === "gone") ink = C[hot];
				}
			}
			putBox(c.el, KIND.bit, emph, { hot, fill, glow, glowSize: size });
			put(c.el, "text", String(v));
			put(c.el, "color", ink);
			put(c.index, "color", aimed.has(p) ? C.cyan : C.dim);
		}
		applyAppear(arrayRow, t, TL.bitsIn + 0.3);
		put(arrayHead, "text", st.counting ? "counter 배열" : "bit 배열");
		put(
			arrayTail,
			"text",
			st.counting ? ` · key ${N}개를 다시 넣었다` : ` · m = ${m} bit`,
		);
		// 이름은 자막이 이 배열을 말하는 동안 강조한다: 01 에서 처음 나올 때는 accent(지금 봐야 할 것),
		// counter 배열로 바뀐 뒤에는 cyan(저장소). 그 밖에는 회색이다
		const intro = 1 - tween(t, S.add, MO.exit);
		const headTone = st.counting ? "cyan" : intro > 0 ? "accent" : null;
		const headGlow = st.counting
			? 0.6 + flash(t, TL.count)
			: intro * (0.6 + flash(t, TL.bitsIn + 0.3));
		put(
			arrayHead,
			"color",
			st.counting ? C.cyan : mixColor(C.dim, C.accent, intro),
		);
		put(
			arrayHead,
			"textShadow",
			headTone ? glowShadow(headTone, "sm", headGlow) : "",
		);
		put(
			arrayCountLabel,
			"text",
			st.counting ? "0 보다 큰 counter " : "1 인 bit ",
		);
		put(arrayCountNum, "text", String(st.ones));
		put(
			arrayCountNum,
			"textShadow",
			glowShadow(
				"cyan",
				"sm",
				0.6 + flash(t, [ALL_ADDED, TL.stored, REMOVED, DEC_DONE]),
			),
		);
		for (const o of ownerLabels) applyAppear(o.el, t, o.at, opFp.end);
	}

	// 메모리 상자
	function drawMem(t, st) {
		applyAppear(memBox, t, TL.mem1 - 0.2);
		const [a, b] = memRows;
		applyAppear(a.row, t, TL.mem1);
		applyAppear(b.row, t, TL.mem2);
		const bits = st.counting ? COUNTER_BITS : m;
		put(
			b.label,
			"text",
			st.counting
				? `counter ${m}개 × ${toy.counterBits} bit`
				: "Bloom filter 의 bit 배열",
		);
		put(b.value, "text", bytesText(bits));
		put(a.bar, "width", `${num(tween(t, TL.mem1 + 0.1, MO.move) * 100)}%`);
		// 막대 폭은 key 문자열의 bit 수를 전체로 본다. counter 로 바꾸면 그만큼 늘어난다
		const grown =
			lerp(m, COUNTER_BITS, tween(t, TL.count, MO.move, ease.inOutCubic)) *
			tween(t, TL.mem2 + 0.1, MO.move);
		put(b.bar, "width", `${num((grown / toy.keyBits) * 100)}%`);
		put(
			b.value,
			"textShadow",
			glowShadow("cyan", "sm", 0.6 + flash(t, [TL.mem2 + 0.3, TL.count + 0.3])),
		);
	}

	function drawFormula(t) {
		applyAppear(formulaEl, t, TL.formula, TL.swap + MO.exit);
		put(
			formulaText,
			"textShadow",
			glowShadow("accent", "sm", 0.6 + flash(t, TL.formula + 0.2)),
		);
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recapIn);
		for (let i = 0; i < recapItems.length; i++) {
			applyAppear(recapItems[i], t, recapAt(i));
		}
		for (const mk of recapMarks) {
			const tone =
				mk.tone === "good" ? "green" : mk.tone === "bad" ? "red" : null;
			put(
				mk.el,
				"textShadow",
				tone
					? glowShadow(
							tone,
							"sm",
							t >= recapAt(mk.index)
								? 0.5 + flash(t, recapMarkAt(mk.index))
								: 0,
						)
					: "",
			);
		}
	}

	// ───────── 그리기 (canvas): 연산의 선 ─────────

	const SMALL_FONT = `400 ${SMALL}px ${FONT}`;
	const BODY_FONT = `500 ${BODY}px ${FONT}`;
	const BODY_BOLD = `600 ${BODY}px ${FONT}`;
	const LINE_W = 3;

	// (x0, y0) 에서 (x1, y1) 로 내려가는 S 자 곡선을 p(0..1) 만큼만 따라간 점들. 양 끝에서 수직이다
	function curve(x0, y0, x1, y1, p) {
		const my = (y0 + y1) / 2;
		const count = Math.max(1, Math.ceil(24 * p));
		const pts = [];
		for (let s = 0; s <= count; s++) {
			const u = (s / count) * p;
			const a = 1 - u;
			const b0 = a * a * a + 3 * a * a * u;
			const b1 = 3 * a * u * u + u * u * u;
			pts.push([
				b0 * x0 + b1 * x1,
				a * a * a * y0 + 3 * a * u * my + u * u * u * y1,
			]);
		}
		return pts;
	}
	function stroke(pts) {
		ctx.beginPath();
		pts.forEach(([x, y], s) => {
			if (s === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		});
		ctx.stroke();
	}

	// 연산 칩 → hash 상자 → bit 칸. hash 가 가리키는 자리로 가는 길이라 cyan 이다
	function drawLines(t, cur) {
		const alpha = toyAlpha(t);
		if (!cur || cur === opAsk || alpha <= 0) return;
		const shown = alpha * groupShown(t, cur);
		// 묶음 안의 연산은 다음 연산으로 넘어가기 직전에 선을 거둔다
		const own = 1 - tween(t, cur.end - 0.15, 0.15);
		ctx.lineCap = "round";
		ctx.lineJoin = "round";
		ctx.lineWidth = LINE_W;
		ctx.strokeStyle = C.cyan;
		const titleTop = HASH_Y - (SMALL * LEAD) / 2;
		if (cur.summary) {
			// 요약: 연산 칩에서 hash 셋으로, hash 마다 key 6개가 가리킨 자리로 퍼진다
			const fan = tween(t, cur.t0 + 0.1, 0.3);
			const drop = tween(t, FAN_AT, 0.6, ease.inOutCubic);
			for (let i = 0; i < k; i++) {
				if (fan <= 0) break;
				ctx.lineWidth = LINE_W;
				ctx.globalAlpha = shown * 0.7;
				stroke(curve(cur.cx, OP_Y + OP_H, hashCx(i), titleTop, fan));
				if (drop <= 0) continue;
				ctx.lineWidth = 2;
				ctx.globalAlpha = shown * 0.6;
				for (const a of toy.adds) {
					stroke(
						curve(
							hashCx(i),
							HASH_Y + HASH_H,
							bitCx(a.positions[i]),
							BIT_Y - 3,
							drop,
						),
					);
				}
			}
			ctx.globalAlpha = 1;
			return;
		}
		for (let i = 0; i < cur.n; i++) {
			const fan = tween(t, cur.tHash[i] - 0.25, 0.25);
			if (fan <= 0) continue;
			ctx.globalAlpha = shown * own * 0.7;
			stroke(curve(cur.cx, OP_Y + OP_H, hashCx(i), titleTop, fan));
			const drop = tween(t, cur.tHash[i], cur.line, ease.inOutCubic);
			if (drop <= 0) continue;
			const pts = curve(
				hashCx(i),
				HASH_Y + HASH_H,
				bitCx(cur.positions[i]),
				BIT_Y - 3,
				drop,
			);
			// 날아가는 동안과 닿은 직후에는 빛난다
			const fresh = 1 - tween(t, cur.tBit[i] + 0.2, 0.4);
			ctx.globalAlpha = shown * own;
			if (fresh > 0) {
				drawHalo(ctx, "cyan", "md", 0.8 * fresh, {
					type: "line",
					points: pts,
					width: LINE_W,
				});
			}
			ctx.strokeStyle = C.cyan;
			ctx.lineWidth = LINE_W;
			stroke(pts);
		}
		ctx.globalAlpha = 1;
	}

	// ───────── 그리기 (canvas): 큰 filter 의 bit 그림과 그래프 ─────────

	const MAP_COLS = Math.round(Math.sqrt(sim.m));
	const MAP_SIZE = MAP_COLS * MAP_CELL;
	const READ_X = MAP_X + MAP_SIZE; // 그림 아래 숫자 줄의 오른쪽 끝
	const ON_COLOR = mixColor(C.bg, C.cyan, 0.85);
	const OFF_COLOR = mixColor(C.bg, C.dim, 0.22);
	const N_END = TL.nSweep + TL.nSweepDur;
	const K_END = TL.kSweep + sim.kMax * TL.kEach;
	const PW = PLOT.x1 - PLOT.x0;
	const PH = PLOT.y1 - PLOT.y0;
	// 그래프 둘: n 을 늘릴 때, k 를 바꿀 때. x 는 값 → 0..1, yMax 는 세로축 끝 (비율)
	const chartN = {
		yMax: 0.5,
		yTicks: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
		xTicks: [0, 512, 1024, 1536, 2048],
		x: (n) => n / sim.nMax,
		xTitle: `넣은 key 수 n  (m = ${sim.m} · k = ${sim.k})`,
		points: sim.byN.map((r) => ({ x: r.n, ...r })),
		f: (n) => fpRate(sim.m, sim.k, n),
		range: [0, sim.nMax],
	};
	const chartK = {
		yMax: 0.14,
		yTicks: [0, 0.04, 0.08, 0.12],
		xTicks: sim.byK.map((r) => r.k),
		x: (kk) => (kk - 0.5) / sim.kMax,
		xTitle: `hash 수 k  (m = ${sim.m} · n = ${sim.nFixed})`,
		points: sim.byK.map((r) => ({ x: r.k, ...r })),
		f: (kk) => fpRate(sim.m, kk, sim.nFixed),
		range: [1, sim.kMax],
	};
	const plotX = (chart, v) => PLOT.x0 + chart.x(v) * PW;
	const plotY = (chart, y) => PLOT.y1 - (y / chart.yMax) * PH;

	// t 에 큰 filter 가 어디까지 왔는가: 넣은 key 수 n, hash 수 kk, 그래프에 찍힌 점의 수
	function simAt(t) {
		if (t < TL.swap + MO.exit) {
			const n = Math.round(
				sim.nMax * progress(t, TL.nSweep, TL.nSweep + TL.nSweepDur),
			);
			return {
				chart: chartN,
				n,
				kk: sim.k,
				ones: sim.onesByN[n],
				shown: Math.floor(n / sim.nStep),
				shownAt: (i) =>
					TL.nSweep + ((i + 1) * sim.nStep * TL.nSweepDur) / sim.nMax,
				curveAt: TL.curveN,
			};
		}
		// hash 수를 1 부터 하나씩 늘려 보고, 끝나면 최적에 가장 가까운 정수 k 로 돌아온다
		const stepped = clamp(
			Math.floor((t - TL.kSweep) / TL.kEach) + 1,
			1,
			sim.kMax,
		);
		const kk = t >= TL.best ? BEST_K : stepped;
		return {
			chart: chartK,
			n: sim.nFixed,
			kk,
			ones: sim.byK[kk - 1].ones,
			shown: t >= TL.kSweep ? stepped : 0,
			shownAt: (i) => TL.kSweep + i * TL.kEach,
			curveAt: TL.curveK,
		};
	}

	function drawSim(t) {
		const alpha = simAlpha(t);
		if (alpha <= 0) return;
		const s = simAt(t);
		const chart = s.chart;
		// 그래프가 바뀔 때는 그래프만 사라졌다 나타난다
		const swapping =
			t < TL.swap + MO.exit
				? 1 - tween(t, TL.swap, MO.exit, ease.inCubic)
				: tween(t, TL.swap + MO.exit, MO.enter);
		ctx.textBaseline = "middle";

		// ── bit 그림: 1 인 bit 는 cyan, 0 인 bit 는 어두운 칸
		ctx.globalAlpha = alpha;
		ctx.font = SMALL_FONT;
		ctx.textAlign = "left";
		ctx.fillStyle = C.dim;
		ctx.fillText(`bit 배열 · m = ${sim.m} bit`, 0, 16);
		drawBox(
			ctx,
			{
				x: MAP_X - BOX.border - 2,
				y: MAP_Y - BOX.border - 2,
				w: MAP_SIZE + 2 * BOX.border + 3,
				h: MAP_SIZE + 2 * BOX.border + 3,
				r: theme.radiusSm,
			},
			KIND.bit,
		);
		const byN = chart === chartN;
		for (const want of [false, true]) {
			ctx.beginPath();
			for (let p = 0; p < sim.m; p++) {
				const on = byN
					? sim.setAt[p] > 0 && sim.setAt[p] <= s.n
					: sim.setBy[p] > 0 && sim.setBy[p] <= s.kk;
				if (on !== want) continue;
				ctx.rect(
					MAP_X + (p % MAP_COLS) * MAP_CELL,
					MAP_Y + Math.floor(p / MAP_COLS) * MAP_CELL,
					MAP_CELL - 1,
					MAP_CELL - 1,
				);
			}
			ctx.fillStyle = want ? ON_COLOR : OFF_COLOR;
			ctx.fill();
		}

		// ── 그림 아래 숫자 세 줄
		const rows = [
			["넣은 key 수 n", String(s.n), null],
			["hash 수 k", String(s.kk), byN ? null : [TL.swap + MO.exit, TL.best]],
			["1 인 bit", `${pct1(s.ones / sim.m)}%`, byN ? null : [TL.best], "cyan"],
		];
		const rowY = (r) => MAP_Y + MAP_SIZE + 44 + r * 46;
		rows.forEach(([label, value, at, tone], r) => {
			ctx.globalAlpha = alpha;
			ctx.font = BODY_FONT;
			ctx.textAlign = "left";
			ctx.fillStyle = C.dim;
			ctx.fillText(label, 0, rowY(r));
			ctx.font = BODY_BOLD;
			ctx.textAlign = "right";
			const hit = at ? flash(t, at) : 0;
			if (tone) {
				ctx.fillStyle = C[tone];
				withGlow(ctx, tone, "sm", 0.6 + hit, () =>
					ctx.fillText(value, READ_X, rowY(r)),
				);
			} else {
				ctx.fillStyle = C.fg;
				ctx.fillText(value, READ_X, rowY(r));
			}
		});

		// ── 그래프 틀
		ctx.globalAlpha = alpha * swapping;
		ctx.lineWidth = 1;
		ctx.strokeStyle = C.lineStrong;
		ctx.font = SMALL_FONT;
		ctx.fillStyle = C.dim;
		ctx.textAlign = "right";
		for (const y of chart.yTicks) {
			const py = plotY(chart, y);
			ctx.beginPath();
			ctx.moveTo(PLOT.x0, py);
			ctx.lineTo(PLOT.x1, py);
			ctx.stroke();
			ctx.fillText(`${Math.round(y * 100)}%`, PLOT.x0 - 12, py);
		}
		ctx.textAlign = "center";
		for (const x of chart.xTicks) {
			ctx.fillText(String(x), plotX(chart, x), PLOT.y1 + 22);
		}
		ctx.fillText(chart.xTitle, (PLOT.x0 + PLOT.x1) / 2, PLOT.y1 + 56);
		ctx.textAlign = "left";
		ctx.fillText("false positive 비율", PLOT.x0 - Y_LABEL_W, 16);
		// 범례: 점은 측정, 선은 식
		ctx.textAlign = "right";
		ctx.fillText(
			`측정: 넣지 않은 key ${sim.probes.toLocaleString("en-US")}개`,
			PLOT.x1,
			16,
		);
		const legendW = ctx.measureText(
			`측정: 넣지 않은 key ${sim.probes.toLocaleString("en-US")}개`,
		).width;
		ctx.fillStyle = C.red;
		ctx.beginPath();
		ctx.arc(PLOT.x1 - legendW - 16, 16, 6, 0, Math.PI * 2);
		ctx.fill();

		// ── 식의 곡선: 측정 점 위로 왼쪽부터 그려진다
		const drawn = tween(t, s.curveAt, TL.curveDur, ease.inOutCubic);
		if (drawn > 0) {
			const [from, to] = chart.range;
			const pts = [];
			const count = Math.max(2, Math.ceil(80 * drawn));
			for (let j = 0; j <= count; j++) {
				const v = from + (to - from) * drawn * (j / count);
				pts.push([plotX(chart, v), plotY(chart, chart.f(v))]);
			}
			ctx.strokeStyle = C.fg;
			ctx.lineWidth = 2.5;
			ctx.lineJoin = "round";
			stroke(pts);
		}

		// ── 최적 k: (m/n) · ln 2
		const best = byN ? 0 : tween(t, TL.best, MO.enter);
		if (best > 0) {
			const bx = plotX(chart, sim.bestK);
			ctx.globalAlpha = alpha * swapping * best;
			drawHalo(ctx, "green", "md", 0.6 + flash(t, TL.best + 0.2), {
				type: "line",
				points: [
					[bx, PLOT.y1],
					[bx, PLOT.y0 + 44],
				],
				width: 2,
			});
			ctx.strokeStyle = C.green;
			ctx.lineWidth = 2;
			ctx.setLineDash([8, 6]);
			ctx.beginPath();
			ctx.moveTo(bx, PLOT.y1);
			ctx.lineTo(bx, PLOT.y0 + 44);
			ctx.stroke();
			ctx.setLineDash([]);
			ctx.font = BODY_BOLD;
			ctx.textAlign = "center";
			ctx.fillStyle = C.green;
			withGlow(ctx, "green", "sm", 0.6 + flash(t, TL.best + 0.2), () =>
				ctx.fillText(
					`(m/n) · ln 2 = ${sim.bestK.toFixed(1)}`,
					bx + 150,
					PLOT.y0 + 20,
				),
			);
			ctx.globalAlpha = alpha * swapping;
		}

		// ── 측정 점: 차례로 찍히고, 가장 새 점이 빛난다
		for (let i = 0; i < s.shown; i++) {
			const pt = chart.points[i];
			const born = s.shownAt(i);
			const pop = tween(t, born, 0.3, ease.outBack);
			const cx = plotX(chart, pt.x);
			const cy = plotY(chart, pt.measured);
			const hit = flash(t, born);
			if (hit > 0) {
				drawHalo(
					ctx,
					"red",
					"md",
					hit,
					{ type: "circle", cx, cy, r: 6 },
					{ grow: 3 },
				);
			}
			ctx.fillStyle = C.red;
			ctx.beginPath();
			ctx.arc(cx, cy, Math.max(0, 6 * pop), 0, Math.PI * 2);
			ctx.fill();
		}

		// ── 그래프 아래: 지금 조건의 측정값과 식의 값
		const at = byN
			? chart.points[Math.max(0, s.shown - 1)]
			: chart.points[(t >= TL.best ? BEST_K : Math.max(1, s.shown)) - 1];
		if (s.shown > 0) {
			const y = H - 22;
			ctx.font = BODY_FONT;
			ctx.textAlign = "left";
			ctx.fillStyle = C.dim;
			const head = byN ? `n = ${at.n} 일 때` : `k = ${at.k} 일 때`;
			ctx.fillText(head, PLOT.x0, y);
			ctx.textAlign = "right";
			ctx.fillStyle = C.fg;
			ctx.font = BODY_BOLD;
			const formula = `식 ${pct1(at.formula)}%`;
			ctx.fillText(formula, PLOT.x1, y);
			const gap = ctx.measureText(formula).width + 36;
			ctx.fillStyle = C.red;
			withGlow(
				ctx,
				"red",
				"sm",
				0.6 + flash(t, byN ? N_END : [K_END, TL.best]),
				() => ctx.fillText(`측정 ${pct1(at.measured)}%`, PLOT.x1 - gap, y),
			);
		}
		ctx.globalAlpha = 1;
	}

	function statusAt(t, st) {
		const { step } = stepAt(steps, t);
		if (step.id === "rate") {
			const s = simAt(t);
			const byN = s.chart === chartN;
			const pt =
				s.shown > 0
					? s.chart.points[
							byN ? s.shown - 1 : (t >= TL.best ? BEST_K : s.shown) - 1
						]
					: null;
			return [
				{ label: "m", value: String(sim.m) },
				{ label: "k", value: String(s.kk) },
				{ label: "n", value: String(s.n) },
				{ label: "1 인 bit", value: `${pct1(s.ones / sim.m)}%`, tone: "cyan" },
				{
					label: "false positive 측정",
					value: pt ? `${pct1(pt.measured)}%` : "-",
					tone: pt ? "bad" : undefined,
					changedAt: byN ? N_END : [K_END, TL.best],
				},
				{ label: "hash", value: HASH_NAME },
			];
		}
		const empty = step.id === "why" && t < TL.bitsIn;
		return [
			{ label: "m", value: empty ? "-" : String(m) },
			{ label: "k", value: empty ? "-" : String(k) },
			{
				label: "n",
				value:
					step.id === "why" ? "0" : String(st.added - (st.removed ? 1 : 0)),
			},
			{
				label: st.counting ? "0 보다 큰 counter" : "1 인 bit",
				value: empty ? "-" : `${st.ones}/${m}`,
				tone: empty ? undefined : "cyan",
				changedAt: [ALL_ADDED, REMOVED, DEC_DONE],
			},
			{ label: "false positive 측정", value: "-" },
			{ label: "hash", value: HASH_NAME },
		];
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다. 시각은 그 장면 연출이 쓰는 값 그대로다.
	// 되풀이되는 사건(bit 32칸, key 6개, 측정 점)은 처음과 끝에만 달아, 어느 1초에도 단계 소리를 포함해 2개를 넘지 않게 한다
	const firstMark = (tone) => recapMarks.find((mk) => mk.tone === tone).index;
	const dupOp = addOps.find((o) => o.effects.includes("dup"));
	const cues = [
		// 01: key 칩이 나타나고, bit 칸이 줄지어 나타나고, hash 상자가 나타난다
		{ t: TL.keys, id: "pop", gain: 0.6 },
		{ t: TL.bitsIn, id: "pop" },
		{ t: TL.hashIn, id: "pop", gain: 0.6 },
		// 02: 첫 hash 의 선이 떠나고, 세 bit 가 차례로 켜지며 빛나고, 나머지 key 를 넣기 시작하고,
		// 이미 1 인 bit 에 yellow 틀이 켜지고, 다 넣어 1 인 bit 수가 빛난다
		{ t: addOps[0].tHash[0], id: "move" },
		{ t: addOps[0].tBit[0], id: "pop" },
		{ t: addOps[0].tBit[1], id: "pop", gain: 0.6 },
		{ t: addOps[0].tBit[2], id: "pop", gain: 0.6 },
		{ t: addOps[1].tBit[0], id: "pop", gain: 0.5 },
		{ t: dupOp.tBit[dupOp.effects.indexOf("dup")], id: "tick" },
		{ t: ALL_ADDED, id: "ok", gain: 0.7 },
		// 03: 첫 bit 를 비교하는 yellow 틀, "아마 있다" 판정, 넣지 않은 key 의 첫 비교, 0 을 본 green 칸, "확실히 없다" 판정,
		// 넣은 key 를 다시 찾기 시작하고, 모두 통과해 green 글자가 빛난다
		{ t: opHit.tBit[0], id: "tick" },
		{ t: opHit.tDone, id: "ok", gain: 0.7 },
		{ t: opMiss.tBit[0], id: "tick" },
		{ t: opMiss.tBit[opMiss.n - 1], id: "tick", gain: 0.7 },
		{ t: opMiss.tDone, id: "ok" },
		{ t: sweepOps[0].tBit[0], id: "tick", gain: 0.6 },
		{ t: SWEEP_DONE, id: "ok" },
		// 04: 첫 비교, "아마 있다" 판정(곧 틀린 답으로 밝혀지므로 ok 가 아니라 tick), bit 를 켠 key 가 드러나기 시작하고,
		// false positive 표시가 red 로 빛난다
		{ t: opFp.tBit[0], id: "tick" },
		{ t: opFp.tDone, id: "tick", gain: 0.8 },
		{ t: TL.owners, id: "pop", gain: 0.7 },
		{ t: TL.fpMark, id: "err" },
		// 05: 첫 측정 점이 찍히고, 마지막 점에서 측정값이 red 로 빛나고, 식의 곡선이 그려지고,
		// k 그래프의 첫 점이 찍히고, 최적 k 선이 green 으로 빛난다
		{
			t: TL.nSweep + (sim.nStep * TL.nSweepDur) / sim.nMax,
			id: "pop",
			gain: 0.6,
		},
		{ t: N_END, id: "err", gain: 0.6 },
		{ t: TL.curveN, id: "move" },
		{ t: TL.kSweep, id: "pop", gain: 0.6 },
		{ t: TL.curveK, id: "move", gain: 0.6 },
		{ t: TL.best + 0.2, id: "ok" },
		// 06: 첫 bit 가 red 로 꺼지고, 넣은 key 가 0 을 만나고, false negative 표시가 red 로 빛나고,
		// 칸이 counter 로 바뀌고, counter 가 내려가고, 다시 찾아 "아마 있다" 가 나온다
		{ t: opRemove.tBit[0], id: "err", gain: 0.7 },
		{ t: opLost.tBit[opLost.n - 1], id: "tick" },
		{ t: TL.lostMark, id: "err" },
		{ t: TL.count, id: "pop" },
		{ t: opDec.tBit[0], id: "tick" },
		{ t: opFound.tDone, id: "ok" },
		// 07: 장점(+, green) 첫 줄과 한계(−, red) 첫 줄의 기호가 빛난다
		{ t: recapMarkAt(firstMark("good")), id: "ok", gain: 0.8 },
		{ t: recapMarkAt(firstMark("bad")), id: "err", gain: 0.8 },
	].sort((a, b) => a.t - b.t);

	const ready = loadFonts([
		steps,
		CAPTIONS,
		RECAP,
		CODE,
		LOG,
		mountEl.textContent,
		// 그때그때 바뀌는 글자와 canvas 에만 그리는 글자
		ops.map((o) => [o.truth, o.mark?.text, o.verdict?.text, o.text]),
		Object.values(EFFECT).map((e) => e.text),
		"집합의 key 넣은 있다? 없다? 보지 않는다 모두 통과 false negative 0123456789 /",
		"counter 배열 개 bit 배열 m = 보다 큰 1 인 × byte Bloom filter 의 지운 key 를 다시 넣었다",
		"넣은 key 수 n hash 수 k 측정: 넣지 않은 개 식 일 때 비율 % (m/n) · ln 2 = , .",
	]).then(layoutRecap);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
