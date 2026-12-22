/*
 * CNN 이 숫자 이미지를 분류하는 과정을 단계별로 보여 주는 스테이지.
 *
 * 화면 = f(t). 합성곱, ReLU, pooling, fully connected, softmax 는 model.js 가
 * createStage 때 끝까지 계산해 두고, seek(t) 는 그 값을 조회해 그리기만 한다.
 * 격자는 canvas 하나(main 영역)에 매번 전부 다시 그리고, 수식과 문장만 DOM 이다.
 */
import {
	appear,
	applyAppear,
	clamp,
	createFrame,
	createLog,
	drawBox,
	drawHalo,
	ease,
	flash,
	inkFor,
	lerp,
	loadFonts,
	mixColor,
	node,
	pulse,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
	withGlow,
} from "../kit/kit.js";
import { buildModel, CONV, IN, KERNELS, POOLED } from "./model.js";

const DURATION = 68;

// poster: 멈춘 채 단계 칩을 눌렀을 때 보여 줄 시각. 그 단계의 핵심 요소가 다 들어오고
// 자막이 핵심을 말하는 때로 고른다 (01 확대 값 · 02 세 위치의 합 · 03 ReLU 뒤 4장 ·
// 04 네 칸 pooling 결과 · 05 답 7 · 06 정리 세 줄). 아래 시각표(T) 와 맞춰 둔다
const STEPS = [
	{
		id: "pixels",
		label: "01",
		title: "이미지는 숫자 격자",
		start: 0,
		end: 9,
		poster: 5.7,
	},
	{
		id: "conv",
		label: "02",
		title: "Convolution: 곱하고 더하기",
		start: 9,
		end: 25,
		poster: 17.3,
	},
	{
		id: "filters",
		label: "03",
		title: "kernel 여러 개와 ReLU",
		start: 25,
		end: 37,
		poster: 34,
	},
	{
		id: "pool",
		label: "04",
		title: "Max pooling",
		start: 37,
		end: 47,
		poster: 41.9,
	},
	{
		id: "fc",
		label: "05",
		title: "Fully connected 와 softmax",
		start: 47,
		end: 60,
		poster: 57.9,
	},
	{
		id: "recap",
		label: "06",
		title: "정리",
		start: 60,
		end: DURATION,
		poster: 64,
	},
];

// ───────────────────────── 상자 (kit/README.md "박스") ─────────────────────────

// 이 편의 오브젝트(입력 · kernel · feature map)는 테두리 없는 값 격자다. 테두리를 그리는 것은 그 위에 얹는
// 선택 틀 · 커서뿐이고, 나타나 있는 동안 늘 강조 상태라 평소 테두리(종류 색)는 화면에 나오지 않는다.
// 그래서 종류는 회색 하나로 두고 강조색(hot)만 뜻으로 고른다. createStage 의 의미색과 같은 뜻이다
const FRAME = {
	kind: "dim",
	now: "accent", // 지금 움직이는 창 · 지금 계산 중인 칸 · 확대해 보는 자리
	pick: "green", // 골라져 남는 것: max pooling 에서 뽑힌 칸과 그 결과
	sub: "fg", // accent 창 안에서 지금 곱하는 한 칸. 같은 accent 는 창의 테두리 · 배경색에 묻혀서 흰색으로 둔다
};

// ───────────────────────── 시각표 (초) ─────────────────────────

// 세로 경계 kernel 을 천천히 보여 줄 세 위치. 획의 왼쪽 가장자리(+), 가운데, 오른쪽 가장자리(-)
const SLOW = [
	{ i: 7, j: 6, at: 10.8, vals: 11.1, prod: 11.6, step: 0.2, sum: 13.6 },
	{ i: 7, j: 7, at: 14.4, vals: 14.7, prod: 14.9, step: 0.05, sum: 15.5 },
	{ i: 7, j: 8, at: 16.0, vals: 16.3, prod: 16.5, step: 0.05, sum: 17.0 },
];
const SLIDE = 0.3; // 창이 한 칸 옮겨 가는 시간
const FILL_DELAY = 0.25; // 합이 나온 뒤 출력 칸이 채워지기까지
const POOL_PICK = 0.25; // pooling 블록을 가리킨 뒤 최댓값 칸이 뽑히기까지 (효과음 큐도 이 시각을 쓴다)

const T = {
	inputIn: 0.2,
	inputLabel: 0.7,
	zoomBox: 3.0,
	zoomOpen: 3.4,
	zoomVals: 3.9,
	zoomEnd: 9.0,
	toConv: 9.2,
	convUi: 9.7,
	scanSlide: 17.7,
	scan: [18.1, 23.5],
	toFilters: 25.0,
	filtersIn: 25.6,
	scan3: [26.6, 29.4],
	relu: 31.6,
	toPool: 37.0,
	poolInset: 38.0,
	poolVals: 38.5,
	blocks: [39.3, 40.0, 40.7, 41.4],
	morph: 42.5,
	insetEnd: 47.2,
	flatten: 47.4,
	fcLines: 50.6,
	nodes: 51.0,
	logits: 52.0,
	softmax: 53.6,
	winner: 55.2,
	recap: 60.0,
	recapIn: 60.4,
	summary: [61.3, 62.1, 62.9],
};

// 캡션 상자는 1040px, 40px 글자로 한 줄에 한글 약 26자. 두 줄을 넘지 않게 쓴다
const CAPTIONS = [
	{
		start: 0,
		end: 4.6,
		html: '컴퓨터에게 이미지는 <em class="blue">숫자 격자</em>다',
	},
	{
		start: 4.6,
		end: 9,
		html: '칸마다 밝기 값 하나: 0 검정 ~ <em class="blue">255</em> 흰색',
	},
	{
		start: 9,
		end: 13.8,
		html: "3×3 <em>kernel</em> 을 겹쳐 놓고 겹친 9칸을 곱해 더한다",
	},
	{
		start: 13.8,
		end: T.scanSlide,
		// 이 kernel 은 오른쪽 열(+1, +2, +1)에서 왼쪽 열(-1, -2, -1)을 뺀다
		html: '오른쪽 열이 왼쪽 열보다 밝으면 +, 어두우면 −<br />이 kernel 은 <em class="blue">세로 경계</em>를 찾는다',
	},
	{
		start: T.scanSlide,
		end: 21.4,
		html: "한 칸씩 옮긴다(stride 1)<br />테두리는 안 채운다(padding 0)",
	},
	{
		start: 21.4,
		end: 25,
		html: '그래서 출력은 14×14 → <em class="green">12×12</em>',
	},
	{
		start: 25,
		end: T.relu,
		html: 'kernel 4개 → 무늬마다 <em class="cyan">feature map</em> 한 장',
	},
	{
		start: T.relu,
		end: 37,
		html: '<em class="red">ReLU</em>(Rectified Linear Unit) 는<br />음수를 0 으로 바꾼다: max(0, x)',
	},
	{
		start: 37,
		end: T.morph,
		html: '2×2 칸마다 최댓값만 남긴다: <em class="yellow">max pooling</em>',
	},
	{
		start: T.morph,
		end: 47,
		html: '크기는 절반 12×12 → <em class="green">6×6</em>, 강한 신호는 남는다',
	},
	{
		start: 47,
		end: T.fcLines,
		html: '4장을 한 줄로 펼친다(<em class="cyan">flatten</em>): 4×6×6 = 144개',
	},
	{
		start: T.fcLines,
		end: T.softmax + 0.6,
		// 144개 값이 숫자마다 모두 이어진다는 것은 그림의 144 → 10 선(1,440개)이 보여 준다
		html: '<em class="cyan">fully connected</em>(fc) 층이 숫자마다<br />점수(logit)를 낸다',
	},
	{
		start: T.softmax + 0.6,
		end: 60,
		// 예시 가중치로 낸 결과이므로 "이 예시에서" 라고 밝힌다 (명세 12절)
		html: '<em class="green">softmax</em> 로 점수 → 확률<br />이 예시에서 가장 높은 답은 7',
	},
	{
		start: 60,
		end: DURATION + 1,
		html: "무늬를 찾고 줄이고 모아서 판단한다.<br />이것이 <em>CNN</em>(Convolutional Neural Network)",
	},
];

const SUMMARY = [
	["Convolution + ReLU", "kernel 이 경계 같은 무늬를 찾는다"],
	["Max pooling", "2×2 마다 가장 큰 값만 남겨 크기를 줄인다"],
	["Fully connected + softmax", "특징을 모아 클래스 확률을 낸다"],
];

const NOTE = "출력 확률은 학습 대신 예시 가중치로 계산";

// ───────────────────────── 배치 (설계 좌표) ─────────────────────────

// 그림은 폭 DESIGN_W 의 설계 좌표로 짜고, main 폭에 맞춰 한 배율로 키워 그린다 (canvas 변환 · DOM transform).
// 높이는 main 높이 / 배율 이다. main 크기가 바뀌어도 배치가 비율대로 따라간다
const DESIGN_W = 1040;

function makeLayout(W, H) {
	// 01 의 입력은 02 와 같은 왼쪽 선에 두어, 다음 단계에서 제자리에서 줄어들게 한다
	const in1c = 36;
	const in1x = 0;
	// 확대 창(5x5)은 입력 오른쪽 140 을 띄우고 남는 폭을 다 써서 오른쪽 끝을 main 오른쪽 끝에 맞춘다
	const inset1c = Math.floor((W - in1x - IN * in1c - 140) / 5);
	const in1y = Math.round((H - IN * in1c) / 2) + 14;
	// 03 의 feature map 칸 (2x2 배치, 오른쪽에 kernel)
	const mapC = 18;
	const mapS = CONV * mapC;
	const kerC = 34;
	const slotW = mapS + 14 + kerC * 3;
	const map3x = W - (2 * slotW + 40);
	// 두 줄(이름표 자리 포함)을 세로 가운데에 둔다
	const mapTop = Math.round((H - (2 * mapS + 62)) / 2) + 15;
	const mapY = [mapTop, mapTop + mapS + 62];
	const cellH = Math.min(3.5, (H - 40) / (CONV * CONV));
	// 02 계산 줄은 main 맨 아래에 붙인다
	const calcCh = 38;
	const calcY = Math.floor(H - 3 * calcCh - 4);
	// 입력 격자는 위 이름표 자리(34)와 계산 줄 이름표 자리(30) 사이 높이를 다 쓴다. 출력 격자는 아래
	// 이름표(stride · padding)가 계산 줄의 곱 격자와 겹치지 않는 폭까지만 키운다
	const c2 = Math.floor((calcY - 30 - 34) / IN);
	const out2c = Math.min(c2, Math.floor((W - 720) / CONV));
	// 04 는 네 장을 조금 줄여 왼쪽에 두고, 확대 창(4x4, 2x2 묶음 사이 8px)을 크게 세로 가운데에 둔다
	// 네 장 사이 가로 간격은 28 로 좁혀, 확대 창 오른쪽 화살표 · max 자리를 남긴다
	const map4C = 17;
	const map4S = CONV * map4C;
	const map4Gap = 28;
	const map4Top = Math.round((H - (2 * map4S + 64)) / 2) + 12;
	const map4Y = [map4Top, map4Top + map4S + 64];
	const inset4 = { cw: 80, ch: 84 };
	inset4.x = 2 * map4S + map4Gap + 40;
	inset4.y = Math.round((H - 4 * inset4.ch - 8) / 2);
	const in3c = 20;
	return {
		in1: { x: in1x, y: in1y, c: in1c },
		zoom1: { r: 2, c: 8, n: 5 },
		inset1: {
			x: in1x + IN * in1c + 140,
			y: in1y + Math.round((IN * in1c - 5 * inset1c) / 2),
			c: inset1c,
		},
		// 위에 수식 줄, 아래에 계산 줄을 두고 남는 높이를 두 격자가 다 쓴다. 출력 이름표가 가운데
		// 수식과 겹치지 않게 출력 격자는 조금 내려 둔다
		in2: { x: 0, y: calcY - 30 - IN * c2, c: c2 },
		out2: { x: W - CONV * out2c, y: calcY - 30 - CONV * out2c, c: out2c },
		calc: {
			y: calcY,
			cw: 68,
			ch: calcCh,
			xI: 0,
			xK: 254,
			xP: 508,
			xSum: 766,
		},
		in3: { x: 0, y: Math.round((H - IN * in3c) / 2) - 20, c: in3c },
		map3: [0, 1, 2, 3].map((k) => ({
			x: map3x + (k % 2) * (slotW + 40),
			y: mapY[k >> 1],
			c: mapC,
		})),
		ker3: { c: kerC, dx: mapS + 14 },
		map4: [0, 1, 2, 3].map((k) => ({
			x: (k % 2) * (map4S + map4Gap),
			y: map4Y[k >> 1],
			c: map4C,
		})),
		zoom4: { r: 6, c: 4, n: 4 },
		inset4,
		// 결과 2x2 는 확대 창 오른쪽 끝에서 화살표 자리를 두고, 확대 창 세로 가운데에 둔다
		result4: {
			x: W - 2 * inset4.cw + 2,
			dy: Math.round((4 * inset4.ch + 8 - 2 * inset4.ch) / 2),
		},
		col: {
			x: 24,
			y: Math.round((H - CONV * CONV * cellH) / 2) + 12,
			w: 24,
			h: cellH,
		},
		fc: {
			nodeX: 470,
			top: 52,
			// 노드 10개가 아래 면책 문구 자리(약 60)를 남기고 높이를 다 쓴다
			gap: Math.floor((H - 52 - 60) / 9),
			labelX: 498,
			zX: 660,
			barX: 688,
			barW: 256,
			pctX: W,
		},
		recap: { y: 28 },
	};
}

// ───────────────────────── 시간 도구 ─────────────────────────

// keys: [{ at, x, y, c }] 시각 순. at 부터 dur 동안 직전 값에서 이 값으로 옮긴다.
function along(t, keys, dur, out) {
	out.x = keys[0].x;
	out.y = keys[0].y;
	out.c = keys[0].c;
	for (let i = 1; i < keys.length; i++) {
		const k = keys[i];
		if (t <= k.at) break;
		const u = tween(t, k.at, dur, ease.inOutCubic);
		out.x = lerp(out.x, k.x, u);
		out.y = lerp(out.y, k.y, u);
		out.c = lerp(out.c, k.c, u);
	}
	return out;
}

// 전체 훑기: 처음엔 눈으로 따라갈 만큼 느리게, 갈수록 빠르게 (속도 0.5 → 1.5)
const scanCurve = (p) => (p * (1 + p)) / 2;
const scanInverse = (y) => (-1 + Math.sqrt(1 + 8 * y)) / 2;

function scanIndex(t, [a, b], total) {
	if (t < a) return -1;
	const p = clamp((t - a) / (b - a), 0, 1);
	return Math.min(total - 1, Math.floor(scanCurve(p) * total));
}

function scanTimes([a, b], total) {
	const out = new Float64Array(total);
	for (let q = 0; q < total; q++) out[q] = a + (b - a) * scanInverse(q / total);
	return out;
}

const fmtInt = (n) => n.toLocaleString("en-US");

// ───────────────────────── 스테이지 ─────────────────────────

export function createStage(mountEl) {
	mountEl.classList.add("cnn");
	const theme = readTheme();
	const { motion } = theme;
	const SMALL = theme.size.small;
	const BODY = theme.size.body;
	const CAPTION = theme.size.caption;
	const MONO = theme.font.mono;
	// 요소 상자 토큰. 선택 틀의 굵기로 쓴다. canvas 는 설계 좌표로 그리므로 화면에서는 글자처럼 배율(S)만큼 커진다
	const BOX = theme.box;
	// 단계의 주인공인 틀(02 의 kernel 창, 04 에서 뽑힌 칸)은 한 단계(--xk-box-grow) 더 굵다. 상자 규칙을 적용하기
	// 전에도 다른 틀보다 굵던 것이라, 토큰 굵기로 내려 전보다 얇아지지 않게 한다
	const BOLD = BOX.border + BOX.grow;

	const C = {};
	for (const key of Object.keys(theme.color)) C[key] = theme.color[key];
	// 값 0 인 칸도 격자로 보이도록 바탕보다 아주 조금 밝게 둔다
	const cellBase = mixColor(C.bg, C.line, 0.75);
	// 의미색 (명세 14절). 같은 뜻은 처음부터 끝까지 같은 색이다
	// - accent: 지금 움직이는 창 · 지금 계산 중인 칸
	// - blue: 입력 · 원본 픽셀 값 (이름표), 그리고 음수 값. 양수는 밝기(회색~흰색), 음수는 blue 인 발산형이다.
	//   음수는 "왼쪽이 더 밝은 경계" 같은 값일 뿐 실패가 아니므로 red 로 칠하지 않는다 (− 부호가 함께 뜻을 말한다).
	//   픽셀 칸 자체는 "0 검정 ~ 255 흰색" 이므로 회색으로 둔다
	// - red: 버리는 순간만. ReLU 가 음수 칸을 0 으로 만드는 순간의 번쩍임과 그 상태 줄
	// - green: 골라져 남는 것 · 최종 답 (max pooling 에서 살아남은 칸, 답 7)
	const NEG = C.blue;
	const DROP = "red";
	const PICK = FRAME.pick;
	const GRAY = [];
	const NEGS = [];
	const DROPS = [];
	for (let i = 0; i < 256; i++) {
		GRAY.push(mixColor(cellBase, C.fg, i / 255));
		NEGS.push(mixColor(cellBase, NEG, (i / 255) * 0.9));
		DROPS.push(mixColor(cellBase, C.red, (i / 255) * 0.9));
	}
	const fillOf = (level) => (level >= 0 ? GRAY[level] : NEGS[-level]);
	// 값의 부호로 고르는 글자색: 음수는 blue, 0 은 흐리게
	const signInk = (x) => (x < 0 ? NEG : x === 0 ? C.faint : C.fg);
	// 칸 안의 숫자는 칸 색과 대비가 큰 쪽 글자색으로 쓴다
	const GRAY_INK = GRAY.map((fill) => inkFor(fill, C.fg, C.bg));
	const NEG_INK = NEGS.map((fill) => inkFor(fill, C.fg, C.bg));
	const inkOn = (level) => (level >= 0 ? GRAY_INK[level] : NEG_INK[-level]);

	// ── 계산 ──
	const model = buildModel();
	const { input, maps, v, W: weights, z, p, top, maxAbs } = model;
	const toLevel = (x) => clamp(Math.round((x / maxAbs) * 255), -255, 255);
	const inLevel = new Int16Array(IN * IN);
	for (let r = 0; r < IN; r++) {
		for (let c = 0; c < IN; c++) inLevel[r * IN + c] = input[r][c];
	}
	const rawLevel = maps.map((m) => {
		const out = new Int16Array(CONV * CONV);
		for (let r = 0; r < CONV; r++) {
			for (let c = 0; c < CONV; c++) out[r * CONV + c] = toLevel(m.raw[r][c]);
		}
		return out;
	});
	const actLevel = maps.map((m) => {
		const out = new Int16Array(CONV * CONV);
		for (let r = 0; r < CONV; r++) {
			for (let c = 0; c < CONV; c++) out[r * CONV + c] = toLevel(m.act[r][c]);
		}
		return out;
	});
	const poolLevel = maps.map((m) => {
		const out = new Int16Array(POOLED * POOLED);
		for (let r = 0; r < POOLED; r++) {
			for (let c = 0; c < POOLED; c++) {
				out[r * POOLED + c] = toLevel(m.pooled[r][c]);
			}
		}
		return out;
	});
	// 각 칸이 2x2 블록의 최댓값인지 (pooling 때 살아남는 칸)
	const isMax = maps.map((m) => {
		const out = new Uint8Array(CONV * CONV);
		for (let r = 0; r < CONV; r++) {
			for (let c = 0; c < CONV; c++) {
				const at = m.arg[r >> 1][c >> 1];
				out[r * CONV + c] = at === (r & 1) * 2 + (c & 1) ? 1 : 0;
			}
		}
		return out;
	});
	const negCount = maps.reduce(
		(a, m) => a + m.raw.flat().filter((x) => x < 0).length,
		0,
	);
	// ReLU 는 행 단위로 위에서 아래로 지운다. 행마다 지금까지 0 이 된 음수 칸 수
	const negByRow = new Int32Array(CONV + 1);
	for (let r = 0; r < CONV; r++) {
		let n = 0;
		for (const m of maps) n += m.raw[r].filter((x) => x < 0).length;
		negByRow[r + 1] = negByRow[r] + n;
	}
	const reluRowAt = (r) => T.relu + 0.4 + r * 0.08;

	const POS = CONV * CONV;
	const scan2Time = scanTimes(T.scan, POS);
	const scan3Time = scanTimes(T.scan3, POS);
	// 출력 칸이 채워지는 시각: 천천히 보여 준 세 칸은 그때, 나머지는 훑을 때
	const fill0 = Float64Array.from(scan2Time);
	for (const s of SLOW) {
		const q = s.i * CONV + s.j;
		fill0[q] = Math.min(fill0[q], s.sum + FILL_DELAY);
	}

	// 천천히 보여 준 세 칸에 합이 들어가는 시각 (출력 칸 flash)
	const slowFill = SLOW.map((s) => s.sum + FILL_DELAY);

	const patchAt = (i, j, k) => {
		const vals = [];
		const prods = [];
		let sum = 0;
		for (let m = 0; m < 3; m++) {
			for (let n = 0; n < 3; n++) {
				const x = input[i + m][j + n];
				const w = KERNELS[k].w[m][n];
				vals.push(x);
				prods.push(x * w);
				sum += x * w;
			}
		}
		return { vals, prods, sum };
	};
	const patches = [];
	for (let q = 0; q < POS; q++) {
		patches.push(patchAt(Math.floor(q / CONV), q % CONV, 0));
	}

	// fully connected 기여도 (w * v). 선의 진하기로 쓴다
	const contrib = weights.map((row) => row.map((w, j) => w * v[j]));
	let maxContrib = 0;
	for (const row of contrib)
		for (const c of row) maxContrib = Math.max(maxContrib, c);

	// ── DOM ──
	// 로그 첫 항목(Input) 시각. side 전체가 이때 첫 항목과 함께 나타나, t=0 에 빈 side 상자가 보이지 않는다
	const LOG_START = 1.0;
	const frame = createFrame(mountEl, {
		command: "explain convolutional neural network",
		title: "CNN",
		side: true,
		sideAt: LOG_START,
	});
	const MW = frame.layout.main.w;
	const MH = frame.layout.main.h;
	// 설계 좌표(폭 DESIGN_W) → main px 배율. 그림 전체를 이 배율로 키워 main 폭을 채운다
	const S = MW / DESIGN_W;
	const DH = MH / S;
	const L = makeLayout(DESIGN_W, DH);
	const { ctx, clear, pixelRatio } = setupCanvas(frame.main, {
		width: MW,
		height: MH,
		className: "cnn-canvas",
	});
	// canvas 는 장치 픽셀 배율에 설계 배율을 곱한 변환으로 그린다
	const PR = pixelRatio * S;
	// 로그 글자는 기본 side 폭(640)에서 가장 긴 줄(40ch)이 꺾이지 않고 오른쪽 빈 띠가 32px 아래인 크기
	const log = createLog(frame.side, {
		title: "forward pass",
		size: 25,
	});

	// 수식 · 정리 문장 같은 DOM 도 설계 좌표 상자에 두고 같은 배율로 키운다
	const scene = node(frame.main, "div", "cnn-scene");
	Object.assign(scene.style, {
		width: `${DESIGN_W}px`,
		height: `${DH}px`,
		transform: `scale(${S})`,
	});
	const formula = node(scene, "div", "cnn-formula cnn-conv-formula");
	formula.innerHTML =
		'<span class="cnn-f-lhs">S(i, j)</span> = <span class="cnn-sig">∑<sub>m</sub></span><span class="cnn-sig">∑<sub>n</sub></span> I(i+m, j+n) · K(m, n)';
	const softmaxEl = node(scene, "div", "cnn-formula cnn-softmax");
	softmaxEl.innerHTML =
		'p<sub>k</sub> = e<sup>z<sub>k</sub></sup> / <span class="cnn-sig">∑<sub>j</sub></span> e<sup>z<sub>j</sub></sup>';
	softmaxEl.style.left = `${L.fc.barX}px`;
	const noteEl = node(scene, "div", "cnn-note", NOTE);
	const summaryEl = node(scene, "div", "cnn-summary");
	const summaryRows = SUMMARY.map(([term, text]) => {
		const row = node(summaryEl, "div", "cnn-sum-row");
		// kit 로그 점과 같이 텍스트 모양으로 고정한다 (FE0E)
		node(row, "span", "cnn-sum-dot", "⏺︎");
		const body = node(row, "span", "cnn-sum-body");
		node(body, "strong", "cnn-sum-term", term);
		body.appendChild(document.createTextNode(` ${text}`));
		return row;
	});

	// ── 로그 (side pane) ──
	const s0 = patches[SLOW[0].i * CONV + SLOW[0].j];
	const s1 = patches[SLOW[1].i * CONV + SLOW[1].j];
	const s2 = patches[SLOW[2].i * CONV + SLOW[2].j];
	const sumText = (pt) => {
		const terms = pt.prods.filter((x) => x !== 0);
		let s = "";
		terms.forEach((x, idx) => {
			if (idx === 0) s += String(x);
			else s += x < 0 ? ` - ${-x}` : ` + ${x}`;
		});
		return `${s} = ${pt.sum}`;
	};
	const pct = (x) => `${(x * 100).toFixed(1)}%`;
	const LOG = [
		{ t: LOG_START, title: "Input", detail: "1×14×14 · 픽셀 값 0~255" },
		{
			t: T.convUi,
			title: "Conv(k=3, stride=1, padding=0)",
			detail: "(14 - 3 + 2·0) / 1 + 1 = 12  →  12×12",
		},
		{ t: SLOW[0].sum, title: "S(7, 6)", detail: sumText(s0) },
		{ t: SLOW[1].sum, title: "S(7, 7)", detail: sumText(s1) },
		{ t: SLOW[2].sum, title: "S(7, 8)", detail: sumText(s2) },
		{
			t: T.filtersIn,
			title: "Conv2d(1 → 4, k=3)",
			detail: `4×12×12 · 곱셈 4×144×9 = ${fmtInt(4 * POS * 9)}`,
		},
		{ t: T.relu, title: "ReLU", detail: `음수 ${negCount}칸 → 0` },
		{ t: T.poolInset, title: "MaxPool2d(2)", detail: "4×12×12 → 4×6×6" },
		{ t: T.flatten, title: "Flatten", detail: "4×6×6 → 144" },
		{
			t: T.fcLines,
			title: "Linear(144 → 10)",
			detail: `logit 10개 · 가중치 ${fmtInt(144 * 10)}`,
		},
		{
			t: T.winner,
			title: "Softmax",
			detail: `"${top}" ${pct(p[top])} · 다음 "${second(p, top)}" ${pct(p[second(p, top)])}`,
			tone: PICK,
		},
	];

	// ── canvas 그리기 도구 ──
	let lastFont = "";
	function font(size, weight = 400) {
		const f = `${weight} ${size}px ${MONO}`;
		if (f !== lastFont) {
			ctx.font = f;
			lastFont = f;
		}
	}
	function text(str, x, y, color, size = SMALL, align = "left", weight = 400) {
		font(size, weight);
		ctx.textAlign = align;
		ctx.fillStyle = color;
		ctx.fillText(str, x, y);
	}
	// 선택 틀 · 커서 (kit/README.md "박스"). (x, y, w, h) 는 틀이 감싸는 칸 · 칸 묶음의 자리다.
	// 굵기(--xk-box-border)와 색은 kit 의 drawBox 가 정하고, 선은 감싼 자리 바깥에 놓여 안의 값을 덮지 않는다.
	// 값이 보이는 격자 위에 얹으므로 배경색은 깔지 않는다 (fill 0). 깔아도 되는 곳은 tint 를 따로 부른다
	function outline(x, y, w, h, hot, width = BOX.border) {
		drawBox(ctx, ring(x, y, w, h, width), FRAME.kind, 1, {
			hot,
			fill: 0,
			width,
		});
	}
	// 강조 상자의 배경색만 깐다 (세기는 --xk-box-fill-alpha). 숫자를 적지 않은 픽셀 격자 위의 "지금" 창 가운데
	// 상자 규칙을 적용하기 전에도 배경색이 있던 것(02 의 kernel 창, 04 의 pooling 블록)에만 쓰고 새로 깔지 않는다.
	// glow 그림자가 배경색에는 걸리지 않게 outline 과 나눠 두고, glow 밖에서 먼저 부른다
	function tint(x, y, w, h, hot) {
		drawBox(ctx, { x, y, w, h }, FRAME.kind, 1, { hot, width: 0 });
	}
	function line(x1, y1, x2, y2, color, width = 1) {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x2, y2);
		ctx.stroke();
	}
	const gapOf = (c) => (c >= 20 ? 2 : 1);
	// glow 는 강조색 · 의미색 요소에만 건다. 세기는 kit 이 theme 의 --xk-glow 로 정한다
	const glow = (color, size, k, draw) => withGlow(ctx, color, size, k, draw);
	// "지금" 요소가 숨 쉬듯 밝아졌다 줄어드는 세기. since 부터 밝아지기 시작한다
	const breathe = (t, since) => 0.4 + 0.6 * pulse(t - since);
	// 테두리 선에만 그림자를 걸면 빛이 너무 적어 보이지 않으므로, 도형 바깥으로 번지는 kit 의
	// drawHalo 를 함께 건다. 요소의 나타남 · 사라짐은 drawHalo 가 지금 globalAlpha 로 따른다
	const halo = (color, size, k, shape, layers = 1) =>
		drawHalo(ctx, color, size, k, shape, { layers });
	// (x, y, w, h) 를 감싸는 틀의 바깥 둘레. drawBox 의 rect 이자 drawHalo 의 도형이다
	const ring = (x, y, w, h, width = BOX.border) => ({
		type: "rect",
		x: x - width,
		y: y - width,
		w: w + 2 * width,
		h: h + 2 * width,
	});

	// 값 격자 하나. level(idx) 는 -255..255, alphaOf(idx) 는 칸별 투명도 (없으면 1)
	function heat(x, y, c, rows, cols, levels, alpha, alphaOf) {
		if (alpha <= 0.003) return;
		const g = gapOf(c);
		for (let r = 0; r < rows; r++) {
			for (let col = 0; col < cols; col++) {
				const idx = r * cols + col;
				const a = alphaOf ? alpha * alphaOf(idx, r, col) : alpha;
				if (a <= 0.003) continue;
				ctx.globalAlpha = a;
				ctx.fillStyle = fillOf(levels[idx]);
				ctx.fillRect(x + col * c, y + r * c, c - g, c - g);
			}
		}
		ctx.globalAlpha = 1;
	}

	// 숫자를 적은 큰 칸 격자 (확대 창, 계산 줄)
	function numberGrid(x, y, cw, ch, rows, cols, cell, alpha, size = SMALL) {
		if (alpha <= 0.003) return;
		const g = 2;
		font(size, 500);
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		for (let r = 0; r < rows; r++) {
			for (let col = 0; col < cols; col++) {
				const info = cell(r * cols + col, r, col);
				if (!info) continue;
				const cx = x + col * cw;
				const cy = y + r * ch;
				ctx.globalAlpha = alpha * (info.bgAlpha ?? 1);
				ctx.fillStyle = info.fill;
				ctx.fillRect(cx, cy, cw - g, ch - g);
				if (info.label != null && (info.textAlpha ?? 1) > 0.003) {
					ctx.globalAlpha = alpha * (info.textAlpha ?? 1);
					ctx.fillStyle = info.ink;
					ctx.fillText(info.label, cx + (cw - g) / 2, cy + (ch - g) / 2 + 1);
				}
				if (info.mark > 0.003) {
					ctx.globalAlpha = alpha * Math.min(1, info.mark);
					const k = info.glow ?? 1;
					halo("accent", "sm", k, ring(cx, cy, cw - g, ch - g));
					glow("accent", "sm", k, () =>
						outline(cx, cy, cw - g, ch - g, FRAME.now),
					);
				}
			}
		}
		ctx.globalAlpha = 1;
		ctx.textBaseline = "alphabetic";
	}

	// 두 칸 사이 원소별 곱 기호 ⊙ (글꼴에 없을 수 있어 직접 그린다)
	function odot(x, y, alpha) {
		ctx.globalAlpha = alpha;
		ctx.strokeStyle = C.dim;
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.arc(x, y, 11, 0, Math.PI * 2);
		ctx.stroke();
		ctx.fillStyle = C.dim;
		ctx.beginPath();
		ctx.arc(x, y, 2.6, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalAlpha = 1;
	}

	const fade = (t, start, end) => appear(t, start, end).opacity;

	// ── 위치 키 ──
	const inputKeys = [
		{ at: 0, ...L.in1 },
		{ at: T.toConv, ...L.in2 },
		{ at: T.toFilters, ...L.in3 },
	];
	const mapKeys = [0, 1, 2, 3].map((k) => [
		k === 0 ? { at: 0, ...L.out2 } : { at: 0, ...L.map3[k] },
		{ at: T.toFilters, ...L.map3[k] },
		{ at: T.toPool, ...L.map4[k] },
	]);
	const pos = { x: 0, y: 0, c: 0 };
	const mpos = { x: 0, y: 0, c: 0 };

	// ───────────── 01 입력 · 02~03 의 입력 격자 ─────────────
	function drawInput(t) {
		along(t, inputKeys, motion.move, pos);
		const gone = 1 - tween(t, T.toPool, motion.exit, ease.inCubic);
		if (gone <= 0.003) return;
		const { x, y, c } = pos;
		heat(x, y, c, IN, IN, inLevel, gone, (_idx, r, col) =>
			tween(t, T.inputIn + (r + col) * 0.03, motion.enter),
		);
		ctx.globalAlpha = gone * fade(t, T.inputLabel);
		text("input · 14×14", x, y - 14, C.blue);
		ctx.globalAlpha = 1;
	}

	function drawZoom1(t) {
		const a = fade(t, T.zoomBox, T.zoomEnd);
		if (a <= 0.003) return;
		const { in1, inset1, zoom1 } = L;
		const rx = in1.x + zoom1.c * in1.c;
		const ry = in1.y + zoom1.r * in1.c;
		const rs = zoom1.n * in1.c;
		ctx.globalAlpha = a;
		const zk = breathe(t, T.zoomBox);
		halo("accent", "md", zk, ring(rx, ry, rs - 2, rs - 2), 2);
		glow("accent", "md", zk, () => outline(rx, ry, rs - 2, rs - 2, FRAME.now));
		const o = tween(t, T.zoomOpen, motion.move, ease.outCubic);
		if (o <= 0.003) {
			ctx.globalAlpha = 1;
			return;
		}
		const ix = lerp(rx, inset1.x, o);
		const insetY = lerp(ry, inset1.y, o);
		const ic = lerp(in1.c, inset1.c, o);
		const is = ic * zoom1.n;
		ctx.globalAlpha = a * o * 0.8;
		line(rx + rs - 2, ry, ix, insetY, C.lineStrong);
		line(rx + rs - 2, ry + rs - 2, ix, insetY + is - 2, C.lineStrong);
		numberGrid(
			ix,
			insetY,
			ic,
			ic,
			zoom1.n,
			zoom1.n,
			(idx, r, col) => {
				const val = input[zoom1.r + r][zoom1.c + col];
				return {
					fill: GRAY[val],
					label: String(val),
					ink: inkOn(val),
					textAlpha: tween(t, T.zoomVals + idx * 0.035, motion.enter),
				};
			},
			a * o,
			BODY,
		);
		ctx.globalAlpha = a * fade(t, T.zoomVals);
		text("픽셀 값 (0~255)", inset1.x, inset1.y - 16, C.blue);
		ctx.globalAlpha = 1;
	}

	// ───────────── 02 합성곱 ─────────────

	// 지금 창이 놓인 위치 (실수, 미끄러지는 중이면 사이 값) 와 계산 줄에 보일 위치
	const win = { i: 0, j: 0, q: -1, slow: -1 };
	function windowAt(t) {
		win.slow = -1;
		if (t < T.scanSlide) {
			let s = 0;
			for (let k = 0; k < SLOW.length; k++) if (t >= SLOW[k].at) s = k;
			const cur = SLOW[s];
			const prev = SLOW[Math.max(0, s - 1)];
			const u = s === 0 ? 1 : tween(t, cur.at, SLIDE, ease.inOutCubic);
			win.i = lerp(prev.i, cur.i, u);
			win.j = lerp(prev.j, cur.j, u);
			win.q = cur.i * CONV + cur.j;
			win.slow = s;
		} else if (t < T.scan[0]) {
			const u = tween(t, T.scanSlide, T.scan[0] - T.scanSlide, ease.inOutCubic);
			const last = SLOW[SLOW.length - 1];
			win.i = lerp(last.i, 0, u);
			win.j = lerp(last.j, 0, u);
			win.q = -1;
		} else {
			const q = Math.max(0, scanIndex(t, T.scan, POS));
			win.i = Math.floor(q / CONV);
			win.j = q % CONV;
			win.q = q;
		}
		return win;
	}

	function drawConv(t) {
		// 창은 계산 줄과 함께 사라진다 (마지막 위치의 곱과 합이 남아 있는 동안 창도 남는다)
		const show = fade(t, SLOW[0].at, T.toFilters + motion.exit);
		const ui = fade(t, T.convUi, T.toFilters + motion.exit);
		if (ui <= 0.003 && show <= 0.003) return;
		const w = windowAt(t);
		along(t, inputKeys, motion.move, pos);
		along(t, mapKeys[0], motion.move, mpos);

		// 계산 줄의 상태
		let vals = null;
		let prods = null;
		let sum = null;
		let valsA = 0;
		let sumA = 0;
		let prodA = null;
		let focus = -1;
		const slow = w.slow >= 0 ? SLOW[w.slow] : null;
		if (w.q >= 0) {
			const pt = patches[w.q];
			vals = pt.vals;
			prods = pt.prods;
			sum = pt.sum;
			if (slow) {
				valsA = tween(t, slow.vals, motion.enter);
				sumA = tween(t, slow.sum, motion.enter);
				prodA = (n) => tween(t, slow.prod + n * slow.step, motion.enter);
				if (slow.step >= 0.1 && t >= slow.prod && t < slow.sum) {
					focus = clamp(Math.floor((t - slow.prod) / slow.step), 0, 8);
				}
			} else {
				valsA = 1;
				sumA = 1;
				prodA = () => 1;
			}
		}

		// 입력 위 3x3 창과 출력 칸을 잇는 선
		if (show > 0.003) {
			const c = pos.c;
			const wx = pos.x + w.j * c;
			const wy = pos.y + w.i * c;
			const oc = mpos.c;
			const ox = mpos.x + w.j * oc;
			const oy = mpos.y + w.i * oc;
			// 창과 출력 칸이 "지금" 계산 중인 것: 숨 쉬듯 빛나고, 합이 출력 칸에 들어가는 순간 번쩍인다.
			// 창은 입력 위에 겹쳐 놓은 kernel 이라 강조 상자의 배경색까지 깐다 (픽셀 밝기는 비쳐 보인다)
			const now = breathe(t, SLOW[0].at);
			ctx.globalAlpha = show;
			tint(wx, wy, 3 * c - 2, 3 * c - 2, FRAME.now);
			halo("accent", "md", now, ring(wx, wy, 3 * c - 2, 3 * c - 2, BOLD), 2);
			glow("accent", "md", now, () =>
				outline(wx, wy, 3 * c - 2, 3 * c - 2, FRAME.now, BOLD),
			);
			if (focus >= 0) {
				const fm = Math.floor(focus / 3);
				const fn = focus % 3;
				outline(wx + fn * c, wy + fm * c, c - 2, c - 2, FRAME.sub);
			}
			ctx.globalAlpha = show * 0.55;
			line(wx + 3 * c - 2, wy, ox, oy, C.accent);
			line(wx + 3 * c - 2, wy + 3 * c - 2, ox, oy + oc - 2, C.accent);
			ctx.globalAlpha = show;
			const ok = now + flash(t, slowFill);
			halo("accent", "md", ok, ring(ox, oy, oc - 2, oc - 2), 2);
			glow("accent", "md", ok, () =>
				outline(ox, oy, oc - 2, oc - 2, FRAME.now),
			);
			ctx.globalAlpha = 1;
		}

		if (ui <= 0.003) return;
		const { calc } = L;
		const gridA = (k) =>
			fade(
				t,
				T.convUi + 0.2 + k * motion.stagger * 2,
				T.toFilters + motion.exit,
			);
		const labelY = calc.y - 14;
		const aI = gridA(0);
		const aK = gridA(1);
		const aP = gridA(2);
		ctx.globalAlpha = aI;
		text("I(i+m, j+n)", calc.xI, labelY, C.blue);
		ctx.globalAlpha = aK;
		text("K(m, n)", calc.xK, labelY, C.dim);
		ctx.globalAlpha = aP;
		text("칸끼리 곱", calc.xP, labelY, C.dim);
		ctx.globalAlpha = 1;

		const cellOf = (val, level, a, mark) => ({
			fill: fillOf(level),
			label: val == null ? null : String(val),
			ink: val == null ? C.fg : inkOn(level),
			textAlpha: a,
			bgAlpha: 1,
			mark,
		});
		numberGrid(
			calc.xI,
			calc.y,
			calc.cw,
			calc.ch,
			3,
			3,
			(n) => {
				if (!vals) return cellOf(null, 0, 0, 0);
				const level = Math.round(vals[n] * valsA);
				return cellOf(vals[n], level, valsA, n === focus ? 1 : 0);
			},
			aI,
		);
		odot(calc.xK - 22, calc.y + (3 * calc.ch) / 2, aK);
		const kw = KERNELS[0].w;
		numberGrid(
			calc.xK,
			calc.y,
			calc.cw,
			calc.ch,
			3,
			3,
			(n) => {
				const wv = kw[Math.floor(n / 3)][n % 3];
				return {
					fill: cellBase,
					label: String(wv),
					ink: signInk(wv),
					mark: n === focus ? 1 : 0,
				};
			},
			aK,
		);
		ctx.globalAlpha = aP;
		text(
			"=",
			calc.xP - 22,
			calc.y + (3 * calc.ch) / 2 + 9,
			C.dim,
			BODY,
			"center",
		);
		ctx.globalAlpha = 1;
		numberGrid(
			calc.xP,
			calc.y,
			calc.cw,
			calc.ch,
			3,
			3,
			(n) => {
				if (!prods) return cellOf(null, 0, 0, 0);
				const a = prodA(n);
				// 곱이 드러나는 순간 그 칸이 번쩍인다 (천천히 보여 주는 세 위치만)
				const lit = slow ? flash(t, slow.prod + n * slow.step) : 0;
				return {
					fill: cellBase,
					label: String(prods[n]),
					ink: signInk(prods[n]),
					textAlpha: a,
					mark: Math.max(n === focus ? 1 : 0, lit),
					glow: 1 + lit,
				};
			},
			aP,
		);

		// 합: 보이는 9개 곱을 더한 값과 늘 같다 (곱이 다 보이기 전에는 나오지 않는다)
		if (sum != null && sumA > 0.003) {
			const sy = calc.y + (3 * calc.ch) / 2;
			ctx.globalAlpha = ui * sumA;
			text("Σ =", calc.xSum, sy + 13, C.dim, CAPTION);
			text(
				String(sum),
				calc.xSum + 96,
				sy + 13,
				sum < 0 ? NEG : C.fg,
				CAPTION,
				"left",
				600,
			);
			text(
				`→ S(${win.q >= 0 ? Math.floor(win.q / CONV) : 0}, ${win.q % CONV})`,
				calc.xSum,
				sy + 52,
				C.dim,
			);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── feature map (02~04) ─────────────

	function mapFillTime(k, q) {
		return k === 0 ? fill0[q] : scan3Time[q];
	}

	// 04 에서 첫 장으로 pooling 을 설명하는 동안 나머지 세 장은 흐리게 둔다
	const poolFocus = (t) =>
		tween(t, T.poolInset, 0.4) * (1 - tween(t, T.morph - 0.4, 0.4));

	// 03 에서 k 번째 feature map 이 나타나기 시작하는 시각 (효과음 큐도 이 시각을 쓴다)
	const mapInAt = (k) => T.filtersIn + k * motion.stagger * 2;

	function mapAlpha(t, k) {
		if (k === 0) return fade(t, T.convUi);
		return fade(t, mapInAt(k)) * (1 - 0.7 * poolFocus(t));
	}

	// pooling 뒤 6x6 은 원래 자리 가운데로 모인다. 그 이동 진행도 (이름 라벨도 따라간다)
	const shrinkAt = (t) => tween(t, T.morph, 1.4, ease.inOutCubic);

	// 12x12 상태 (pooling 전). morph 는 2x2 블록이 한 칸으로 모이는 진행도
	function drawMap12(t, k) {
		const a = mapAlpha(t, k);
		if (a <= 0.003) return;
		along(t, mapKeys[k], motion.move, mpos);
		const { x, y, c } = mpos;
		const g = gapOf(c);
		const level = rawLevel[k];
		const max = isMax[k];
		for (let r = 0; r < CONV; r++) {
			const relu = tween(t, reluRowAt(r), 0.35, ease.inOutCubic);
			// 음수(blue)가 0 이 되는 순간 그 칸이 red 로 잠깐 번쩍인다. 끝자락은 그리지 않아 동시에 빛나는 칸을 줄인다
			const lit = flash(t, reluRowAt(r));
			for (let col = 0; col < CONV; col++) {
				const q = r * CONV + col;
				const filled = t >= mapFillTime(k, q);
				let lv = level[q];
				if (lv < 0) lv = Math.round(lv * (1 - relu));
				// 블록 단위로 조금씩 늦게 모인다 (왼쪽 위 → 오른쪽 아래)
				const m = tween(
					t,
					T.morph + ((r >> 1) + (col >> 1)) * 0.03,
					1.1,
					ease.inOutCubic,
				);
				const px = x + (col >> 1) * c + (CONV / 4) * c;
				const py = y + (r >> 1) * c + (CONV / 4) * c;
				const cx = lerp(x + col * c, px, m);
				const cy = lerp(y + r * c, py, m);
				let cellA = a * (filled ? 1 : 0.35);
				if (!max[q]) cellA *= 1 - clamp(m * 1.6, 0, 1);
				if (cellA <= 0.003) continue;
				ctx.globalAlpha = cellA;
				ctx.fillStyle = filled ? fillOf(lv) : cellBase;
				if (filled && level[q] < 0 && lit > 0.05) {
					// blue 칸이 버려지는 순간 red 로 물들었다가 0(검정)으로 사라진다
					ctx.fillStyle = mixColor(fillOf(lv), DROPS[-level[q]], lit);
					glow(DROP, "sm", 1.2 * lit, () => ctx.fillRect(cx, cy, c - g, c - g));
				} else {
					ctx.fillRect(cx, cy, c - g, c - g);
				}
			}
		}
		ctx.globalAlpha = 1;
	}

	function drawMapExtras(t) {
		// 02 출력 칸 이름과 stride / padding
		const a2 = fade(t, T.convUi, T.toFilters + motion.exit);
		if (a2 > 0.003) {
			along(t, mapKeys[0], motion.move, mpos);
			ctx.globalAlpha = a2;
			text("feature map · 12×12", mpos.x, mpos.y - 14, C.dim);
			text("stride 1 · padding 0", mpos.x, mpos.y + CONV * mpos.c + 30, C.dim);
			ctx.globalAlpha = 1;
		}
		// 03~04 kernel 이름과 kernel 값
		const shift = shrinkAt(t) * (CONV / 4) * L.map4[0].c;
		for (let k = 0; k < 4; k++) {
			along(t, mapKeys[k], motion.move, mpos);
			const la =
				fade(
					t,
					T.filtersIn + 0.3 + k * motion.stagger,
					T.flatten + motion.exit,
				) * (k === 0 ? 1 : 1 - 0.7 * poolFocus(t));
			if (la > 0.003) {
				ctx.globalAlpha = la;
				text(KERNELS[k].name, mpos.x + shift, mpos.y + shift - 14, C.dim);
				ctx.globalAlpha = 1;
			}
			const ka = fade(
				t,
				T.filtersIn + 0.2 + k * motion.stagger,
				T.toPool + motion.exit,
			);
			if (ka > 0.003) {
				const kx = mpos.x + L.ker3.dx;
				const kc = L.ker3.c;
				numberGrid(
					kx,
					mpos.y,
					kc,
					kc,
					3,
					3,
					(n) => {
						const wv = KERNELS[k].w[Math.floor(n / 3)][n % 3];
						return {
							fill: cellBase,
							label: String(wv),
							ink: signInk(wv),
						};
					},
					ka,
				);
			}
		}
		// 03 의 동시 훑기: 입력 위 창과 세 장의 지금 칸
		const s3 = fade(t, T.scan3[0] - 0.2, T.scan3[1] + 0.4);
		if (s3 > 0.003) {
			const q = Math.max(0, scanIndex(t, T.scan3, POS));
			const i = Math.floor(q / CONV);
			const j = q % CONV;
			along(t, inputKeys, motion.move, pos);
			ctx.globalAlpha = s3;
			const now = breathe(t, T.scan3[0]);
			// 입력 위 창과 세 장의 지금 칸 (x, y, 한 변)
			const rects = [[pos.x + j * pos.c, pos.y + i * pos.c, 3 * pos.c - 1]];
			for (let k = 1; k < 4; k++) {
				along(t, mapKeys[k], motion.move, mpos);
				rects.push([mpos.x + j * mpos.c, mpos.y + i * mpos.c, mpos.c - 1]);
			}
			rects.forEach(([x, y, s]) => {
				halo("accent", "md", now, ring(x, y, s, s), 2);
				glow("accent", "sm", now, () => outline(x, y, s, s, FRAME.now));
			});
			ctx.globalAlpha = 1;
		}
		// 03 ReLU 표시
		const ra = fade(t, T.relu, T.toPool + motion.exit);
		if (ra > 0.003) {
			along(t, inputKeys, motion.move, pos);
			const by = pos.y + IN * pos.c + 48;
			let rows = 0;
			for (let r = 0; r < CONV; r++) if (t >= reluRowAt(r)) rows = r + 1;
			ctx.globalAlpha = ra;
			text("ReLU · max(0, x)", pos.x, by, C.fg, SMALL, "left", 500);
			text(`음수 → 0: ${negByRow[rows]}칸`, pos.x, by + 34, C.dim);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── 04 pooling 확대 창 ─────────────

	// 확대 창의 현재 사각형 (첫 장의 4x4 영역에서 커지며 나온다)
	function poolInsetRect(t, out) {
		const { zoom4, inset4 } = L;
		const m0 = L.map4[0];
		const o = tween(t, T.poolInset + 0.1, motion.move, ease.outCubic);
		out.o = o;
		out.rx = m0.x + zoom4.c * m0.c;
		out.ry = m0.y + zoom4.r * m0.c;
		out.rs = zoom4.n * m0.c;
		out.cw = lerp(m0.c, inset4.cw, o);
		out.ch = lerp(m0.c, inset4.ch, o);
		out.x = lerp(out.rx, inset4.x, o);
		out.y = lerp(out.ry, inset4.y, o);
		return out;
	}
	const ir = {};

	// 연결선은 feature map 보다 먼저(아래에) 그려 다른 장을 가로질러도 묻히게 한다
	function drawPoolLinks(t) {
		const a = fade(t, T.poolInset, T.insetEnd) * (1 - tween(t, T.morph, 0.4));
		if (a <= 0.003) return;
		poolInsetRect(t, ir);
		ctx.globalAlpha = a * ir.o * 0.8;
		line(ir.rx + ir.rs - 1, ir.ry, ir.x, ir.y, C.lineStrong);
		line(
			ir.rx + ir.rs - 1,
			ir.ry + ir.rs - 1,
			ir.x,
			ir.y + 4 * ir.ch + 6,
			C.lineStrong,
		);
		ctx.globalAlpha = 1;
	}

	function drawPoolInset(t) {
		const a = fade(t, T.poolInset, T.insetEnd);
		if (a <= 0.003) return;
		const { zoom4, inset4, result4 } = L;
		const m0 = L.map4[0];
		const act = maps[0].act;
		poolInsetRect(t, ir);
		const { rx, ry, rs, o, cw, ch } = ir;
		const ix = ir.x;
		const insetY = ir.y;
		// 지금 처리 중인 블록
		let active = -1;
		for (let b = 0; b < 4; b++) {
			if (t >= T.blocks[b] && t < T.blocks[b] + 0.7) active = b;
		}
		const morphGone = 1 - tween(t, T.morph, 0.4);
		ctx.globalAlpha = a * morphGone;
		halo("accent", "sm", 0.7, ring(rx, ry, rs - 1, rs - 1));
		glow("accent", "md", 0.7, () => outline(rx, ry, rs - 1, rs - 1, FRAME.now));
		if (active >= 0) {
			// 지금 처리 중인 2x2 블록: 강조 상자 (accent 테두리 + 배경색). 확대 창의 블록 틀과 같은 것을 가리킨다
			const bx = rx + (active % 2) * 2 * m0.c;
			const by = ry + (active >> 1) * 2 * m0.c;
			tint(bx, by, 2 * m0.c - 1, 2 * m0.c - 1, FRAME.now);
			outline(bx, by, 2 * m0.c - 1, 2 * m0.c - 1, FRAME.now);
		}
		ctx.globalAlpha = 1;
		// 블록 사이를 조금 더 띄워 2x2 묶음이 보이게 한다
		const gapX = (col) => (col >= 2 ? 8 * o : 0);
		const gapY = (r) => (r >= 2 ? 8 * o : 0);
		font(BODY, 500);
		for (let r = 0; r < 4; r++) {
			for (let col = 0; col < 4; col++) {
				const val = act[zoom4.r + r][zoom4.c + col];
				const lv = toLevel(val);
				const b = (r >> 1) * 2 + (col >> 1);
				const isBest = isMax[0][(zoom4.r + r) * CONV + zoom4.c + col] === 1;
				const won = isBest && t >= T.blocks[b] + POOL_PICK;
				const cx = ix + col * cw + gapX(col);
				const cy = insetY + r * ch + gapY(r);
				ctx.globalAlpha = a * o;
				ctx.fillStyle = fillOf(lv);
				ctx.fillRect(cx, cy, cw - 2, ch - 2);
				const ta = tween(t, T.poolVals + (r * 4 + col) * 0.03, motion.enter);
				ctx.globalAlpha = a * o * ta;
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				// 살아남은 칸은 테두리로만 가리킨다. 글자색은 바탕 밝기에 맞춰 읽히게 둔다
				font(BODY, won ? 700 : 500);
				ctx.fillStyle = inkOn(lv);
				ctx.fillText(String(val), cx + (cw - 2) / 2, cy + (ch - 2) / 2 + 1);
				if (won) {
					// 2x2 에서 최댓값으로 뽑히는 순간 번쩍이고, 뒤에는 은은하게 남는다. 골라져 남는 값이라 green
					// (굵은 글자와 위 "max" 가 색 없이도 뜻을 말한다)
					const lit = flash(t, T.blocks[b] + POOL_PICK);
					ctx.globalAlpha = a * o;
					halo(
						PICK,
						"md",
						0.6 + 1.4 * lit,
						ring(cx, cy, cw - 2, ch - 2, BOLD),
						2,
					);
					glow(PICK, "sm", 1 + lit, () =>
						outline(cx, cy, cw - 2, ch - 2, FRAME.pick, BOLD),
					);
				}
			}
		}
		ctx.textBaseline = "alphabetic";
		if (active >= 0 && o > 0.5) {
			const bx = ix + (active % 2) * 2 * cw + gapX((active % 2) * 2);
			const by = insetY + (active >> 1) * 2 * ch + gapY((active >> 1) * 2);
			ctx.globalAlpha = a;
			// 지금 비교하는 2x2 묶음. 작은 map 의 accent 블록과 같은 것이라 같은 색이다. 안쪽 자리는 얇은 선일 때와
			// 같고(묶음에서 4px. 뽑힌 칸의 green 틀과 1px 떨어진다) 선은 그 바깥으로 굵어진다
			outline(bx - 4, by - 4, 2 * cw + 6, 2 * ch + 6, FRAME.now);
		}
		// 결과 2x2
		const resA = a * fade(t, T.blocks[0] - 0.2);
		const resX = result4.x;
		const resY = inset4.y + result4.dy;
		ctx.globalAlpha = resA;
		// 화살표와 "max" 는 확대 창 오른쪽 끝(묶음 사이 8px 포함)과 결과 사이 가운데에 둔다
		const arrowX = (inset4.x + 4 * inset4.cw + 8 + resX) / 2;
		text("→", arrowX, resY + inset4.ch + 9, C.dim, BODY, "center");
		text("max", arrowX, resY - 12, C.faint, SMALL, "center");
		for (let b = 0; b < 4; b++) {
			const pr = (zoom4.r >> 1) + (b >> 1);
			const pc = (zoom4.c >> 1) + (b % 2);
			const val = maps[0].pooled[pr][pc];
			const lv = toLevel(val);
			const ra = tween(t, T.blocks[b] + 0.35, motion.enter);
			const cx = resX + (b % 2) * inset4.cw;
			const cy = resY + (b >> 1) * inset4.ch;
			ctx.globalAlpha = resA;
			ctx.fillStyle = cellBase;
			ctx.fillRect(cx, cy, inset4.cw - 2, inset4.ch - 2);
			if (ra > 0.003) {
				ctx.globalAlpha = resA * ra;
				ctx.fillStyle = fillOf(lv);
				ctx.fillRect(cx, cy, inset4.cw - 2, inset4.ch - 2);
				font(BODY, 500);
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				ctx.fillStyle = inkOn(lv);
				ctx.fillText(
					String(val),
					cx + (inset4.cw - 2) / 2,
					cy + (inset4.ch - 2) / 2 + 1,
				);
				ctx.textBaseline = "alphabetic";
				// 값이 결과 칸에 들어오는 순간만 테두리가 번쩍인다. 뽑힌 칸과 같은 값이라 같은 green
				const lit = flash(t, T.blocks[b] + 0.35);
				if (lit > 0.003) {
					ctx.globalAlpha = resA * lit;
					halo(PICK, "md", 1, ring(cx, cy, inset4.cw - 2, inset4.ch - 2));
					glow(PICK, "sm", 1 + lit, () =>
						outline(cx, cy, inset4.cw - 2, inset4.ch - 2, FRAME.pick),
					);
				}
			}
		}
		ctx.globalAlpha = a * fade(t, T.poolVals);
		text("2×2 max pooling · stride 2", inset4.x, inset4.y - 22, C.dim);
		ctx.globalAlpha = 1;
	}

	// ───────────── 04~05 pooled map, flatten, fully connected ─────────────

	const colY = (q) => L.col.y + q * L.col.h;
	const nodeY = (k) => L.fc.top + k * L.fc.gap;
	const flatAt = (q) => T.flatten + q * 0.008;

	function drawPooled(t) {
		const gone = 1 - tween(t, T.recap, motion.exit, ease.inCubic);
		if (gone <= 0.003) return;
		const { col } = L;
		const c = L.map4[0].c;
		const g = gapOf(c);
		for (let k = 0; k < 4; k++) {
			const m = L.map4[k];
			const ox = m.x + (CONV / 4) * c;
			const oy = m.y + (CONV / 4) * c;
			for (let r = 0; r < POOLED; r++) {
				for (let cc = 0; cc < POOLED; cc++) {
					const qi = r * POOLED + cc;
					const q = k * POOLED * POOLED + qi;
					const f = tween(t, flatAt(q), 0.6, ease.inOutCubic);
					const x = lerp(ox + cc * c, col.x, f);
					const y = lerp(oy + r * c, colY(q), f);
					const w = lerp(c - g, col.w, f);
					const h = lerp(c - g, Math.max(1, col.h - 1), f);
					ctx.globalAlpha = gone;
					ctx.fillStyle = fillOf(poolLevel[k][qi]);
					ctx.fillRect(x, y, w, h);
				}
			}
		}
		// 확대 창에서 만든 2x2 결과가 줄어든 첫 장의 어디인지 가리킨다
		const mark = fade(t, T.morph + 1.2, T.flatten);
		if (mark > 0.003) {
			const m0 = L.map4[0];
			const pr = L.zoom4.r >> 1;
			const pc = L.zoom4.c >> 1;
			ctx.globalAlpha = gone * mark;
			const mx = m0.x + (CONV / 4) * c + pc * c;
			const my = m0.y + (CONV / 4) * c + pr * c;
			// 확대 창의 결과(green)와 같은 것을 가리키므로 같은 색
			halo(PICK, "sm", 1, ring(mx, my, 2 * c - g, 2 * c - g));
			glow(PICK, "sm", 1, () =>
				outline(mx, my, 2 * c - g, 2 * c - g, FRAME.pick),
			);
		}
		ctx.globalAlpha = gone * fade(t, T.flatten + 1.2);
		text("v · 144", col.x, col.y - 16, C.dim);
		ctx.globalAlpha = 1;
	}

	// ── fully connected 선 다발 (offscreen) ──
	// 선 1,440 개는 모양이 t 와 무관하다. seek 마다 다시 그으면 래스터 비용이 커서(dpr2 에서 05 단계
	// p95 약 29ms) createStage 때 offscreen canvas 에 한 번만 그리고, seek 때는 drawImage 에
	// 투명도만 t 의 함수로 걸어 합성한다. offscreen 결과는 t 와 무관한 상수라 결정성이 그대로다
	const BUCKETS = 8;
	const FC_GROUPS = 6; // 입력(q) 을 위에서부터 묶어 차례로 나타나게 한다 (선마다 0.005초씩 늦는 연출)
	const FC_Q = 144 / FC_GROUPS;
	const FC_STAGGER = 0.005;
	const FC_GROW = 0.5;
	const fcX1 = L.col.x + L.col.w + 2;
	const fcX2 = L.fc.nodeX - 12;
	// 본 canvas 와 같은 배율로, 장치 픽셀 정수 위치에 둔다 (drawImage 가 다시 샘플링하지 않게)
	const fcBox = (() => {
		const pad = 16; // 강조선 glow 가 번질 여백
		const x0 = fcX1 - pad;
		const y0 = Math.min(colY(0), nodeY(0)) - pad;
		const x1 = fcX2 + pad;
		const y1 = Math.max(colY(143) + L.col.h, nodeY(9)) + pad;
		const dx = Math.floor(x0 * PR);
		const dy = Math.floor(y0 * PR);
		const dw = Math.ceil(x1 * PR) - dx;
		const dh = Math.ceil(y1 * PR) - dy;
		return { dx, dy, dw, dh };
	})();
	function fcLayer(draw) {
		const cv = document.createElement("canvas");
		cv.width = fcBox.dw;
		cv.height = fcBox.dh;
		const c2 = cv.getContext("2d");
		c2.setTransform(PR, 0, 0, PR, -fcBox.dx, -fcBox.dy);
		draw(c2);
		return cv;
	}
	const fcPath = (c2, q, k) => {
		c2.moveTo(fcX1, colY(q) + L.col.h / 2);
		c2.lineTo(fcX2, nodeY(k));
	};
	// 진하기(dim) 구간별로 모아 구간마다 한 path 로 긋는다
	function strokeBuckets(c2, qFrom, qTo, dimOf) {
		const lists = Array.from({ length: BUCKETS }, () => []);
		for (let k = 0; k < 10; k++) {
			for (let q = qFrom; q < qTo; q++) {
				const s = contrib[k][q] / maxContrib;
				if (s <= 0.02) continue;
				const d = dimOf(k, s);
				if (d <= 0.01) continue;
				lists[Math.min(BUCKETS - 1, Math.floor(d * BUCKETS))].push(q, k);
			}
		}
		c2.strokeStyle = C.fg;
		c2.lineWidth = 1;
		for (let b = 0; b < BUCKETS; b++) {
			const list = lists[b];
			if (list.length === 0) continue;
			c2.globalAlpha = 0.05 + 0.5 * ((b + 0.5) / BUCKETS);
			c2.beginPath();
			for (let i = 0; i < list.length; i += 2) fcPath(c2, list[i], list[i + 1]);
			c2.stroke();
		}
		c2.globalAlpha = 1;
	}
	// 답이 나오기 전: 입력 묶음마다 한 장, 그리고 그 묶음들을 겹친 한 장 (다 나타난 뒤 하나만 그린다)
	const fcGroups = Array.from({ length: FC_GROUPS }, (_, g) =>
		fcLayer((c2) => strokeBuckets(c2, g * FC_Q, (g + 1) * FC_Q, (_k, s) => s)),
	);
	const fcAll = fcLayer((c2) => {
		c2.setTransform(1, 0, 0, 1, 0, 0);
		for (const cv of fcGroups) c2.drawImage(cv, 0, 0);
	});
	// 답이 나온 뒤: 나머지 선은 절반으로 낮추고, 답으로 가는 선만 답과 같은 green 으로 긋는다
	const fcAfter = fcLayer((c2) => {
		strokeBuckets(c2, 0, 144, (k, s) => (k === top ? 0 : 0.5 * s));
		// 정답 쪽 선은 기여가 큰 것일수록 진하게. 약한 선까지 다 칠하면 색이 과해진다
		c2.strokeStyle = C.green;
		c2.lineWidth = 1;
		const strong = [];
		for (let q = 0; q < 144; q++) {
			const s = contrib[top][q] / maxContrib;
			if (s < 0.12) continue;
			c2.globalAlpha = 0.08 + 0.6 * s;
			c2.beginPath();
			fcPath(c2, q, top);
			c2.stroke();
			if (s >= 0.3) strong.push(q);
		}
		// glow 는 기여가 큰 강조선만 한 path 로 모아 옅게 한 번 더 긋는 데에만 건다. 회색 선에는 걸지 않는다
		c2.beginPath();
		for (const q of strong) fcPath(c2, q, top);
		c2.globalAlpha = 0.2;
		withGlow(c2, PICK, "sm", 0.6, () => c2.stroke());
		c2.globalAlpha = 1;
	});
	const fcGrowEnd = T.fcLines + 143 * FC_STAGGER + FC_GROW;
	// 입력 묶음 g 의 선이 나타나기 시작하는 시각 (묶음 가운데 선 기준. 효과음 큐도 0 번 묶음 시각을 쓴다)
	const fcGroupAt = (g) => T.fcLines + (g * FC_Q + (FC_Q - 1) / 2) * FC_STAGGER;
	function drawFcLayer(cv, alpha) {
		if (alpha <= 0.003) return;
		ctx.globalAlpha = alpha;
		const { dx, dy, dw, dh } = fcBox;
		ctx.drawImage(cv, dx / PR, dy / PR, dw / PR, dh / PR);
	}

	function drawFc(t) {
		const gone = 1 - tween(t, T.recap, motion.exit, ease.inCubic);
		const la = tween(t, T.fcLines, 0.2);
		if (gone <= 0.003 || la <= 0.003) return;
		const { fc } = L;
		const win7 = tween(t, T.winner, motion.enter);
		// 답이 나오기 전 선 다발. 묶음마다 제 차례에 FC_GROW 동안 나타난다 (묶음 가운데 선의 시각 기준)
		const before = gone * (1 - win7);
		if (before > 0.003) {
			if (t >= fcGrowEnd) drawFcLayer(fcAll, before);
			else {
				for (let g = 0; g < FC_GROUPS; g++) {
					const grow = tween(t, fcGroupAt(g), FC_GROW);
					drawFcLayer(fcGroups[g], before * grow);
				}
			}
		}
		// 답이 나온 뒤 선 다발과 강조선 (답이 정해지는 동안 앞 장면과 겹쳐 바뀐다)
		drawFcLayer(fcAfter, gone * win7);
		ctx.globalAlpha = 1;
		// 답 "7" 은 최종 답이라 green (처음부터 끝까지 같은 색). 정해지는 순간 번쩍이고 이후 숨 쉬듯 빛난다
		const answer = breathe(t, T.winner) + flash(t, T.winner);

		// 출력 노드, 숫자 이름, logit, 확률 막대
		ctx.globalAlpha = gone * fade(t, T.logits);
		text("z", fc.zX, nodeY(0) - 32, C.faint, SMALL, "right");
		ctx.globalAlpha = 1;
		for (let k = 0; k < 10; k++) {
			const y = nodeY(k);
			const na = gone * tween(t, T.nodes + k * 0.04, motion.enter);
			if (na <= 0.003) continue;
			const hot = k === top ? win7 : 0;
			const lit = hot > 0.5 ? answer : 0;
			ctx.globalAlpha = na;
			// 작은 원(반지름 9)이라 lg 만으로는 빛이 넓게 퍼져 옅다. 화면에서 가장 밝은 halo 가 되도록
			// 가까이 진한 md 와 넓게 퍼지는 lg 를 각각 두 번 겹친다
			const node10 = { type: "circle", cx: fc.nodeX, cy: y, r: 10 };
			halo(PICK, "md", lit, node10, 2);
			halo(PICK, "lg", lit, node10, 2);
			glow(PICK, "lg", lit, () => {
				ctx.beginPath();
				ctx.arc(fc.nodeX, y, 9, 0, Math.PI * 2);
				ctx.fillStyle = hot > 0.5 ? C.green : C.bg;
				ctx.fill();
				ctx.lineWidth = 2;
				ctx.strokeStyle = hot > 0.5 ? C.green : C.dim;
				ctx.stroke();
			});
			glow(PICK, "sm", lit, () =>
				text(
					String(k),
					fc.labelX,
					y + 10,
					hot > 0.5 ? C.green : C.fg,
					BODY,
					"left",
					600,
				),
			);
			const za = gone * tween(t, T.logits + k * 0.05, motion.enter);
			ctx.globalAlpha = za;
			text(z[k].toFixed(2), fc.zX, y + 8, C.dim, SMALL, "right");
			// 막대 바탕과 채움
			const grow = tween(t, T.softmax + 0.2 + k * 0.04, 0.9, ease.outCubic);
			const barAlpha = gone * fade(t, T.softmax + k * 0.03);
			if (barAlpha > 0.003) {
				ctx.globalAlpha = barAlpha;
				ctx.fillStyle = C.line;
				ctx.fillRect(fc.barX, y - 9, fc.barW, 18);
				ctx.fillStyle = hot > 0.5 ? C.green : C.dim;
				glow(PICK, "md", lit, () =>
					ctx.fillRect(fc.barX, y - 9, fc.barW * p[k] * grow, 18),
				);
				glow(PICK, "sm", lit, () =>
					text(
						pct(p[k] * grow),
						fc.pctX,
						y + 8,
						hot > 0.5 ? C.green : C.dim,
						SMALL,
						"right",
					),
				);
			}
		}
		ctx.globalAlpha = 1;
	}

	// ───────────── 06 정리 ─────────────
	// 지금까지 지나온 층을 작은 칸(입력 9px, conv · pool 5px)으로 줄여 한 줄에 놓는다. 크기 변화가 보인다
	const RECAP = [
		{ w: 126, name: "input", shape: "1×14×14" },
		{ w: 136, name: "conv+ReLU", shape: "4×12×12" },
		{ w: 120, name: "pool", shape: "4×6×6" },
		{ w: 110, name: "flatten", shape: "144" },
		{ w: 150, name: "fc+softmax", shape: "10" },
	];
	const RECAP_H = 126;
	const RECAP_GAP = 56;
	// 층 행은 이 크기로 짜고, main 폭을 다 쓰도록 통째로 키운다 (글자도 같은 배율)
	const RECAP_W =
		RECAP.reduce((sum, it) => sum + it.w, 0) + RECAP_GAP * (RECAP.length - 1);
	const RECAP_K = DESIGN_W / RECAP_W;
	function drawRecap(t) {
		const base = T.recapIn;
		if (t < base) return;
		ctx.save();
		ctx.translate(0, L.recap.y);
		ctx.scale(RECAP_K, RECAP_K);
		drawRecapRow(t, base);
		ctx.restore();
		// restore 가 글꼴을 되돌리므로 font() 의 기억도 비운다
		lastFont = "";
	}
	function drawRecapRow(t, base) {
		const y0 = 0;
		const c = 5;
		let x = 0;
		for (let i = 0; i < RECAP.length; i++) {
			const it = RECAP[i];
			const a = tween(t, base + i * 0.12, motion.enter);
			const ty = y0 + (1 - a) * motion.rise;
			if (a > 0.003) {
				if (i === 0) heat(x, ty, 9, IN, IN, inLevel, a);
				if (i === 1) {
					for (let k = 0; k < 4; k++) {
						heat(
							x + (k % 2) * 66,
							ty + (k >> 1) * 66,
							c,
							CONV,
							CONV,
							actLevel[k],
							a,
						);
					}
				}
				if (i === 2) {
					for (let k = 0; k < 4; k++) {
						const off = (RECAP_H - 66) / 2;
						heat(
							x + (k % 2) * 36,
							ty + off + (k >> 1) * 36,
							c,
							POOLED,
							POOLED,
							poolLevel[k],
							a,
						);
					}
				}
				if (i === 3) {
					const h = RECAP_H / 144;
					for (let q = 0; q < 144; q++) {
						ctx.globalAlpha = a;
						ctx.fillStyle = fillOf(poolLevel[Math.floor(q / 36)][q % 36]);
						ctx.fillRect(x, ty + q * h, 16, h);
					}
				}
				if (i === 4) {
					const rowH = RECAP_H / 10;
					for (let k = 0; k < 10; k++) {
						ctx.globalAlpha = a;
						ctx.fillStyle = C.line;
						ctx.fillRect(x + 26, ty + k * rowH + 2, 110, rowH - 5);
						ctx.fillStyle = k === top ? C.green : C.dim;
						glow(PICK, "sm", k === top ? 0.8 : 0, () =>
							ctx.fillRect(x + 26, ty + k * rowH + 2, 110 * p[k], rowH - 5),
						);
					}
					ctx.globalAlpha = a;
					glow(PICK, "sm", 0.8, () =>
						text(
							String(top),
							x,
							ty + top * rowH + 14,
							C.green,
							SMALL,
							"left",
							600,
						),
					);
				}
				ctx.globalAlpha = a;
				text(it.name, x, ty + RECAP_H + 36, i === 0 ? C.blue : C.fg);
				text(it.shape, x, ty + RECAP_H + 66, C.dim);
				if (i > 0) {
					text(
						"→",
						x - RECAP_GAP / 2,
						ty + RECAP_H / 2 + 9,
						C.faint,
						BODY,
						"center",
					);
				}
				ctx.globalAlpha = 1;
			}
			x += it.w + RECAP_GAP;
		}
	}

	// ───────────── DOM 겹침 요소 ─────────────
	function updateDom(t) {
		applyAppear(formula, t, T.convUi + 0.1, T.toFilters + motion.exit);
		applyAppear(softmaxEl, t, T.softmax, T.recap + motion.exit);
		applyAppear(noteEl, t, T.softmax);
		summaryRows.forEach((row, i) => {
			applyAppear(row, t, T.summary[i]);
		});
	}

	function status(t) {
		const { index } = stepAt(STEPS, t);
		if (index === 0) {
			return [
				{ label: "layer", value: "input" },
				{ label: "shape", value: "1×14×14" },
				{ label: "pixels", value: "196" },
			];
		}
		if (index === 1) {
			let done = 0;
			for (let q = 0; q < POS; q++) if (t >= fill0[q]) done++;
			const w = windowAt(t);
			const q = Math.max(w.q, 0);
			return [
				{ label: "layer", value: "conv" },
				{ label: "kernel", value: "3×3 세로 경계" },
				{
					label: "pos",
					value: `(${Math.floor(q / CONV)}, ${q % CONV})`,
					tone: t >= SLOW[0].at && t < T.scan[1] + 0.5 ? "accent" : undefined,
					// 천천히 보여 주는 세 위치로 옮겨 가는 순간만 반짝인다 (빠른 훑기는 값이 계속 바뀌어 제외)
					changedAt: SLOW.map((s) => s.at),
				},
				{ label: "곱셈", value: fmtInt(done * 9) },
			];
		}
		if (index === 2) {
			let rows = 0;
			for (let r = 0; r < CONV; r++) if (t >= reluRowAt(r)) rows = r + 1;
			return [
				{ label: "kernel", value: "4개" },
				{ label: "out", value: "4×12×12" },
				{
					label: "ReLU",
					value: t >= T.relu ? `음수 ${negByRow[rows]}칸 → 0` : "-",
					tone: t >= T.relu ? DROP : undefined,
					changedAt: T.relu,
				},
			];
		}
		if (index === 3) {
			return [
				{ label: "pool", value: "2×2 · stride 2" },
				// morph 전에는 아직 pooling 입력, 뒤에는 결과
				t >= T.morph + 1
					? { label: "out", value: "4×6×6" }
					: { label: "in", value: "4×12×12" },
			];
		}
		if (index === 4) {
			return [
				{ label: "flatten", value: "144" },
				{ label: "fc", value: "144 → 10" },
				{
					label: "top",
					value: t >= T.winner ? `${top} · ${pct(p[top])}` : "-",
					tone: t >= T.winner ? PICK : undefined,
					changedAt: T.winner,
				},
			];
		}
		return [
			{ label: "weights", value: `conv ${4 * 9} · fc ${fmtInt(1440)}` },
			{ label: "answer", value: `${top} · ${pct(p[top])}`, tone: PICK },
		];
	}

	// ── 효과음 큐 (명세 15절) ──
	// 화면과 무관하고 player 가 재생 중에만 낸다. t 는 위 연출이 쓰는 시각 상수 · 식에서 그대로 계산해
	// 소리가 번쩍임 · 등장 · 이동의 시작과 어긋나지 않게 한다. 단계 시작에는 player 가 step 을 내므로
	// 그 앞뒤 0.25초는 비운다. 같은 사건이 되풀이되면 첫 번만 크게 두고 나머지는 gain 을 낮춘다
	const CUES = [
		// 01 입력 격자 등장, 확대할 5×5 자리 표시(accent), 확대 창이 열림
		{ t: T.inputIn, id: "pop", gain: 0.7 },
		{ t: T.zoomBox, id: "tick" },
		{ t: T.zoomOpen, id: "pop" },
		// 02 창이 처음 놓임, 첫 곱이 번쩍임, 세 위치의 합이 출력 칸에 들어감(flash), 전체 훑기 시작
		{ t: SLOW[0].at, id: "tick" },
		{ t: SLOW[0].prod, id: "tick", gain: 0.5 },
		...slowFill.map((t, k) => ({ t, id: "pop", gain: k === 0 ? 1 : 0.6 })),
		{ t: T.scan[0], id: "tick", gain: 0.5 },
		// 03 새 feature map 세 장 등장(첫 장 기준), 동시 훑기 시작, ReLU 가 음수 칸을 red 로 번쩍이며 0 으로 지움
		{ t: mapInAt(1), id: "pop" },
		{ t: T.scan3[0], id: "tick", gain: 0.6 },
		{ t: reluRowAt(0), id: "err" },
		// 04 확대 창 등장, 2×2 블록마다 최댓값이 green 으로 뽑힘, 6×6 으로 모임
		{ t: T.poolInset, id: "pop" },
		...T.blocks.map((at, b) => ({
			t: at + POOL_PICK,
			id: "ok",
			gain: [1, 0.6, 0.45, 0.45][b],
		})),
		{ t: T.morph, id: "move" },
		// 05 flatten 으로 한 줄로 날아감, 144 → 10 선 다발(첫 묶음), 확률 막대, 답 7 확정(green, lg)
		{ t: T.flatten, id: "move" },
		{ t: fcGroupAt(0), id: "move", gain: 0.6 },
		{ t: T.softmax, id: "pop", gain: 0.7 },
		{ t: T.winner, id: "ok" },
		// 06 정리 줄 등장
		{ t: T.recapIn, id: "pop", gain: 0.6 },
	].sort((a, b) => a.t - b.t);

	let lastT = 0;
	function seek(tRaw) {
		const t = clamp(Number(tRaw) || 0, 0, DURATION);
		lastT = t;
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		frame.setStatus(status(t), t);
		log.update(t, LOG);
		updateDom(t);

		clear();
		ctx.setTransform(PR, 0, 0, PR, 0, 0);
		lastFont = "";
		ctx.textBaseline = "alphabetic";
		drawInput(t);
		drawZoom1(t);
		drawPoolLinks(t);
		if (t < T.morph + 1.4) {
			for (let k = 0; k < 4; k++) drawMap12(t, k);
		} else {
			drawPooled(t);
		}
		drawMapExtras(t);
		drawConv(t);
		drawPoolInset(t);
		drawFc(t);
		drawRecap(t);
	}

	const fontTexts = [
		STEPS.map((s) => s.title),
		CAPTIONS.map((c) => c.html.replace(/<[^>]+>/g, "")),
		SUMMARY,
		NOTE,
		LOG.map((e) => [e.title, e.detail]),
		KERNELS.map((k) => k.name),
		"input · 14×14 픽셀 값 (0~255) feature map · 12×12 stride 1 · padding 0",
		"I(i+m, j+n) K(m, n) 칸끼리 곱 = Σ → S() kernel ReLU · max(0, x) 음수 → 0: 칸",
		"2×2 max pooling · stride 2 → max v · 144 z % conv+ReLU pool flatten fc+softmax",
		"layer shape pixels pos 곱셈 out top weights answer 개 ∑ e p k j m n",
		"explain convolutional neural network CNN forward pass",
		"0123456789-.,×",
	];
	const ready = loadFonts(fontTexts).then(() => {
		// canvas 에 찍은 글자는 글꼴이 온 뒤 다시 그려야 한다
		seek(lastT);
	});

	seek(0);

	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{
			duration: DURATION,
			steps: STEPS.map(({ id, label, title, start, end, poster }) => ({
				id,
				label,
				title,
				start,
				end,
				poster,
			})),
			cues: CUES,
			seek,
			ready,
		},
		readingStretch(CAPTIONS, DURATION),
	);
}

function second(p, top) {
	let best = top === 0 ? 1 : 0;
	for (let k = 0; k < p.length; k++) {
		if (k !== top && p[k] > p[best]) best = k;
	}
	return best;
}
