/*
 * Transformer(decoder-only) 가 다음 token 을 예측하는 과정을 단계별로 보여 주는 스테이지.
 *
 * 화면 = f(t). embedding, Q · K · V, attention 점수, softmax, 가중합, block, vocab 확률은
 * model.js 가 createStage 때 끝까지 계산해 두고, seek(t) 는 그 값을 조회해 그리기만 한다.
 * 격자와 막대는 canvas 하나(main 영역)에 매번 전부 다시 그리고, 문장 · 수식 · 설명만 DOM 이다.
 */
import {
	appear,
	applyAppear,
	clamp,
	createCodePane,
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
	put,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
	withGlow,
} from "../kit/kit.js";
import {
	buildModel,
	D_FF,
	D_K,
	D_MODEL,
	LAST,
	QUERY,
	TARGET,
	TOKENS,
	VOCAB,
	W_O,
	W_VOCAB,
} from "./model.js";

// 단계 시작 시각. 자막 읽기 속도(공백 뺀 글자 수 / 12 + 0.75 초)를 지키도록 잡았다
const S = {
	qkv: 12.5,
	score: 24.0,
	mix: 41.6,
	block: 56.1,
	next: 72.4,
	recap: 83.8,
};
const DURATION = 93.3;
const N = TOKENS.length;

const STEPS = [
	{
		id: "embed",
		label: "01",
		title: "token 과 embedding",
		start: 0,
		end: S.qkv,
		poster: 10.6,
	},
	{
		id: "qkv",
		label: "02",
		title: "Query, Key, Value",
		start: S.qkv,
		end: S.score,
		poster: 22.4,
	},
	{
		id: "score",
		label: "03",
		title: "attention 점수와 causal mask",
		start: S.score,
		end: S.mix,
		poster: 39.4,
	},
	{
		id: "mix",
		label: "04",
		title: "가중합과 multi-head",
		start: S.mix,
		end: S.block,
		poster: 55.0,
	},
	{
		id: "block",
		label: "05",
		title: "Transformer block",
		start: S.block,
		end: S.next,
		poster: 71.6,
	},
	{
		id: "next",
		label: "06",
		title: "다음 token 예측",
		start: S.next,
		end: S.recap,
		poster: 82.4,
	},
	{
		id: "recap",
		label: "07",
		title: "장점과 한계",
		start: S.recap,
		end: DURATION,
		poster: 91.2,
	},
];

// ───────────────────────── 시각표 (초) ─────────────────────────

const T = {
	// 01
	box: 0.2,
	type: 0.5,
	tokens: 2.5,
	ids: 3.3,
	embed: 4.2,
	pos: 7.0,
	peAdd: 7.6,
	itFocus: 8.8,
	detail: [9.0, 9.4, 9.8],
	// 02
	transpose: S.qkv,
	qkvHead: 13.5,
	fill: [13.9, 14.8, 15.7],
	qFocus: 17.0,
	kFocus: 18.6,
	match: 19.8,
	vFocus: 20.4,
	// 03
	formula: 24.3,
	table: 24.8,
	dots: 25.4,
	dotGap: 0.22,
	scale: 27.8,
	mask: 31.6,
	softmax: 34.7,
	sum: 35.7,
	heat: 36.5,
	heatFocus: 37.8,
	// 04
	wsum: 41.9,
	wlines: 42.9,
	wout: 44.0,
	selfAttn: 45.4,
	heads: 49.0,
	head2: 49.6,
	concat: 52.3,
	wo: 53.3,
	// 05. rows[0] 은 입력 x, rows[1..4] 는 BOXES 가 켜지는 시각
	blockIn: 56.2,
	rows: [56.4, 56.7, 59.4, 62.8, 65.3],
	stack: 67.9,
	// 06
	nextIn: 72.7,
	hIn: 73.0,
	vocab: 73.7,
	logits: 74.3,
	probs: 76.2,
	pick: 77.6,
	fly: 79.6,
	loop: 80.6,
	// 07
	recapIn: 84.1,
	summary: [85.0, 85.8, 89.0, 89.8],
	cost: 88.8,
};
const FLY_DUR = 0.8;
// 04: W_O 를 곱한 attn(x)_it 가 나타나며 반짝이는 시각. drawHeads 와 효과음 큐가 같이 쓴다
const WO_OUT = T.wo + 0.3;

// ───────────────────────── 효과음 큐 (계약 §15) ─────────────────────────
// 소리는 화면의 일부가 아니다. seek 는 이 목록을 보지 않고, player 가 재생 중에 지나가는 큐만 낸다.
// t 는 그 사건을 그리는 코드가 쓰는 시각표 값 그대로다. flash · lg glow · 초록 확정 · 빨강 버림 ·
// 이동이 시작되는 "지금 봐야 할" 순간에만 단다. 단계 시작(player 의 step 소리) ±0.25초 안에는 두지 않고,
// 같은 사건의 반복(token 칩 9개, q·k 값 9개, Q · K · V 세 열, sublayer 넷)은 대표만 달거나 gain 을 낮춘다
const CUES = [
	// 01
	{ t: T.tokens, id: "pop", gain: 0.8 }, // token 칩 9개 등장
	{ t: T.embed, id: "pop", gain: 0.6 }, // embedding 8칸 열 등장
	{ t: T.peAdd, id: "tick", gain: 0.7 }, // pos 가 cyan 으로 반짝이며 E → E + PE 로 값이 바뀜
	{ t: T.itFocus, id: "tick", gain: 0.6 }, // it 열 · 칩이 query 파랑으로 켜짐
	// 02. k · v 열 등장은 q 열과 같은 사건이라 생략한다
	{ t: T.fill[0], id: "pop", gain: 0.6 }, // q 열 등장
	{ t: T.qFocus, id: "tick", gain: 0.6 }, // q_it 파랑 테두리 flash
	{ t: T.kFocus, id: "tick", gain: 0.6 }, // k_animal 초록 테두리 flash
	{ t: T.match, id: "tick" }, // q_it · k_animal 내적 값 (노랑)
	// 03
	{ t: T.dots, id: "tick", gain: 0.5 }, // q·k 값이 차례로 나옴 (첫 값만)
	{ t: T.scale, id: "tick", gain: 0.7 }, // ÷ √d_k 값이 노랑으로 반짝
	{ t: T.mask, id: "err" }, // 미래 위치가 빨강 −∞ 로 가려짐
	{ t: T.softmax, id: "pop", gain: 0.6 }, // softmax 막대 등장
	{ t: T.heatFocus, id: "ok" }, // heatmap 의 it → animal 칸 초록 lg glow
	// 04
	{ t: T.wlines, id: "move", gain: 0.8 }, // 가중치 선이 o_it 로 모여듦
	{ t: T.wout, id: "pop", gain: 0.8 }, // o_it 주황 flash
	{ t: T.head2, id: "pop", gain: 0.6 }, // head 2 heatmap 등장
	{ t: T.concat, id: "move", gain: 0.7 }, // 두 head 의 o 가 concat 으로 내려감
	{ t: WO_OUT, id: "pop", gain: 0.7 }, // attn(x)_it 주황 flash
	// 05. sublayer 상자와 그 줄이 하나씩 주황으로 켜진다. Add & Norm 은 gain 을 낮춘다
	{ t: T.rows[1], id: "tick", gain: 0.7 }, // Masked Multi-Head Attention
	{ t: T.rows[2], id: "tick", gain: 0.5 }, // Add & Norm
	{ t: T.rows[3], id: "tick", gain: 0.7 }, // Feed Forward
	{ t: T.rows[4], id: "tick", gain: 0.5 }, // Add & Norm
	{ t: T.stack, id: "pop", gain: 0.8 }, // × N 괄호 flash
	// 06
	{ t: T.probs, id: "pop", gain: 0.6 }, // softmax 막대 등장
	{ t: T.pick, id: "ok" }, // tired 초록 lg glow (확정)
	{ t: T.fly, id: "move", gain: 0.9 }, // tired 가 문장 끝으로 날아감
	{ t: T.fly + FLY_DUR, id: "pop", gain: 0.7 }, // 문장 끝에 붙음 (로그 Append)
	// 07. 두 번째 장점 · 한계 줄은 같은 사건이라 생략한다
	{ t: T.summary[0], id: "ok", gain: 0.6 }, // 장점 + (초록)
	{ t: T.summary[2], id: "err", gain: 0.6 }, // 한계 − (빨강)
];

// 캡션 상자는 main 과 같은 폭(side 500 일 때 1284px)이다. 40px 글자로 한글 약 32자가 한 줄이다. 두 줄을 넘지 않게 쓴다.
// 자막 경계는 그 자막이 말하는 대상이 화면에서 강조되는 시각에 맞춘다
const CAPTIONS = [
	{
		start: 0,
		end: T.embed,
		html: '문장을 <em class="blue">token</em> 으로 자르고, 각 token 을 vocab 의 번호(id)로 바꾼다',
	},
	{
		start: T.embed,
		end: T.peAdd,
		html: 'id 로 embedding 표에서 <em class="blue">벡터</em> 한 줄을 꺼낸다. 여기서는 8차원',
	},
	{
		start: T.peAdd,
		end: S.qkv,
		// "attention 자체" 가 줄 끝에서 갈리지 않게 묶는다. 묶으면 문장 경계에서 줄이 바뀐다
		html: '<em class="cyan">positional encoding</em>(PE) 으로 위치 정보를 더한다. <span class="tf-nowrap">attention 자체에는</span> 순서 개념이 없다',
	},
	{
		start: S.qkv,
		end: T.qFocus - 0.2,
		html: "token 벡터마다 W<sub>Q</sub>, W<sub>K</sub>, W<sub>V</sub> 를 곱해 <em>query · key · value</em> 를 만든다",
	},
	{
		start: T.qFocus - 0.2,
		end: T.vFocus,
		html: 'query 는 내가 찾는 것, key 는 내가 가진 것. 둘의 <em class="yellow">내적</em>이 크면 잘 맞는다',
	},
	{
		start: T.vFocus,
		end: S.score,
		html: "<em>value</em> 는 건네줄 내용이다. W 는 학습으로 정해지고 여기 값은 예시 값이다",
	},
	{
		start: S.score,
		end: T.scale,
		// "한 행" 이 줄 끝에서 갈리지 않게 괄호째 묶는다
		html: 'it 의 <em class="blue">query</em> 를 모든 token 의 key 와 내적한다 <span class="tf-nowrap">(QK<sup>T</sup> 의 한 행)</span>',
	},
	{
		start: T.scale,
		end: T.mask,
		html: '<em class="yellow">√d<sub>k</sub></em> 로 나눈다. d<sub>k</sub> 가 크면 내적이 커져 softmax 가 쏠리고 학습이 어렵다',
	},
	{
		start: T.mask,
		end: T.softmax,
		html: '<em class="red">causal mask</em>: 뒤에 올 token 은 −∞ 로 가린다',
	},
	{
		start: T.softmax,
		end: T.heatFocus - 0.2,
		html: "<em>softmax</em> 로 점수를 가중치로 바꾼다. 한 행의 합은 1",
	},
	{
		start: T.heatFocus - 0.2,
		end: S.mix,
		// 조사 "을" 이 줄 맨 앞에 혼자 넘어가지 않게 animal 과 묶는다
		html: '모든 행이 같은 계산이다. 이 예시의 head 1 에서 it 은 <span class="tf-nowrap"><em class="green">animal</em> 을</span> 가장 크게 본다',
	},
	{
		start: S.mix,
		end: T.selfAttn,
		html: "가중치대로 <em>value</em> 를 더한다. 가중치가 큰 token 의 정보가 많이 섞인다",
	},
	{
		start: T.selfAttn,
		end: T.heads,
		html: "다른 token 을 보고 자기 벡터를 고친다: <em>self-attention</em>",
	},
	{
		start: T.heads,
		end: T.concat,
		html: "<em>multi-head</em>: head 마다 W 가 달라 다른 관계를 본다",
	},
	{
		start: T.concat,
		end: S.block,
		html: "head 결과를 이어 붙이고(concat) <em>W<sub>O</sub></em> 를 곱해 다시 8차원으로 만든다",
	},
	{
		start: S.block,
		end: T.rows[2],
		html: 'attention 결과를 입력에 더한다(<em class="cyan">residual</em>)',
	},
	{
		start: T.rows[2],
		end: T.rows[3],
		html: "<em>Add & Norm</em>: 더한 값을 LayerNorm 으로 정규화한다",
	},
	{
		start: T.rows[3],
		end: T.rows[4],
		html: "<em>FFN</em>(Feed-Forward Network) 은 위치마다 따로 거치는 작은 MLP(Multi-Layer Perceptron) 다",
	},
	{
		start: T.rows[4],
		end: T.stack,
		html: "다시 더하고 정규화하면 <em>block</em> 하나가 끝난다",
	},
	{
		start: T.stack,
		end: S.next,
		// 그림이 원 논문 decoder block 으로 읽히지 않게 decoder-only 임을 밝힌다
		html: '이 <em>decoder-only</em> block 을 N 번 쌓는다. norm 은 원 논문처럼 <span class="tf-nowrap">post-norm</span>',
	},
	{
		start: S.next,
		end: T.probs,
		html: "마지막 위치(was)의 벡터로 vocab 전체의 점수(<em>logit</em>)를 낸다",
	},
	{
		start: T.probs,
		end: T.fly,
		html: 'softmax 로 확률을 만든다. 이 예시에서는 <em class="green">tired</em> 가 가장 높다',
	},
	{
		start: T.fly,
		end: S.recap,
		html: '고른 token 을 붙여 다시 넣고 다음 token 을 예측한다: <em class="cyan">자기회귀</em> 생성',
	},
	{
		start: S.recap,
		end: T.cost,
		// "한 번에" 가 줄 끝에서 갈리지 않게 묶는다
		html: 'Transformer 는 attention 으로 앞에 나온 <em class="green">모든 token</em> 을 <span class="tf-nowrap">한 번에</span> 잇는다',
	},
	{
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 캡션이 남게 한다
		start: T.cost,
		end: DURATION + 1,
		html: '대신 길이가 n 이면 점수가 n×n 개라 attention 계산이 <em class="red">n²</em> 에 비례해 늘어난다',
	},
];

const CODE = [
	"x = embed(ids) + pe[:n]",
	"# head 마다 (d_k = 4)",
	"q, k, v = x @ Wq, x @ Wk, x @ Wv",
	"s = q @ k.T / sqrt(d_k)",
	"s = s + mask      # 미래는 -inf",
	"a = softmax(s)    # 행마다 합 1",
	"o = a @ v",
	"h = concat(o1, o2) @ Wo",
	"x = norm(x + h)",
	"x = norm(x + ffn(x))",
	"p = softmax(x[-1] @ W_vocab)",
];
// [줄, 타이핑 시작]. 이야기가 그 줄에 닿을 때 한 줄씩 쓴다
const CODE_TYPE = [
	[0, T.embed + 0.2],
	[1, T.qkvHead + 0.2],
	[2, T.qkvHead + 0.2 + CODE[1].length * 0.035],
	[3, T.dots],
	[4, T.mask],
	[5, T.softmax],
	[6, T.wsum + 0.3],
	[7, T.concat],
	[8, T.rows[1]],
	[9, T.rows[3]],
	[10, T.vocab],
];
// 첫 로그 항목(Tokenize) 시각
const LOG_FIRST = T.tokens + 0.1;
// side 상자(바깥 테두리 · 코드 창 · 로그)는 그 안의 첫 내용(첫 로그 항목 또는 첫 코드 줄 중 빠른 쪽)과 함께
// 나타난다. 로그 항목이 장면과 같은 때 보여야 하므로, 코드 줄이 아직 없는 짧은 구간은 "곧 나올 내용" 으로 둔다
const SIDE_AT = Math.min(LOG_FIRST, CODE_TYPE[0][1]);
// [줄, 강조 시작, 강조 끝]
const CODE_HL = [
	[0, T.embed + 0.2, S.qkv],
	[2, T.qkvHead + 0.2, S.score],
	[3, T.dots, T.mask],
	[4, T.mask, T.softmax],
	[5, T.softmax, S.mix],
	[6, T.wsum + 0.3, T.concat],
	[7, T.concat, S.block],
	[8, T.rows[1], T.rows[3]],
	[9, T.rows[3], S.next],
	[10, T.vocab, S.recap],
];

// [기호, 용어, 설명, 보충 (흐린 둘째 줄)]. 설명은 두 줄로 보이고, 칸 폭에 따라 "한 / 번으로" 처럼
// 어색하게 갈리지 않도록 줄바꿈 자리(\n)를 정해 둔다
const SUMMARY = [
	[
		"+",
		"병렬 계산",
		"학습과 prompt 처리 때\n모든 위치를 한 번에 계산한다",
		"RNN(Recurrent Neural Network) 은 차례로 계산한다. 단, 답을 생성할 때는 Transformer 도 한 token 씩",
	],
	[
		"+",
		"먼 거리 관계",
		"멀리 떨어진 token 도\nattention 한 번으로 바로 잇는다",
		"",
	],
	["−", "O(n²) 비용", "점수가 n×n 개라\n길이가 2배면 점수 계산은 4배", ""],
	["−", "context 한도", "한 번에 넣을 수 있는\ntoken 수에 한계가 있다", ""],
];

const NOTE1 = "실제 tokenizer 는 subword 단위로 자른다. 숫자는 모두 예시 값";
// GPT-1 은 decoder-only 이면서 post-norm 인 실제 예다. 마지막 줄은 그림을 원 논문 decoder 로 오해하지 않게 한다
const NOTE5 = [
	"원 논문 · GPT-1(Generative Pre-trained Transformer 1) (post-norm): x = Norm(x + Sublayer(x))",
	"GPT-2 이후 많은 LLM(Large Language Model) (pre-norm): x = x + Sublayer(Norm(x))",
	"층 수: 원 논문 base encoder 6 · decoder 6 · GPT-2 small 12 · 이 예시 1",
	"(원 논문 decoder 는 encoder 를 보는 attention 이 하나 더 있다)",
];
const NOTE6 = [
	"실제 vocab 은 수만 개 이상이다 (GPT-2: 50,257개)",
	"고르는 법: 가장 큰 것(greedy) 또는 확률대로 뽑기(sampling)",
];
// 한계 칸 폭에 한 줄로 들지 않아, 목록 중간이 아니라 이름 뒤에서 줄을 바꾼다
const NOTE7 = ["예시 크기:", "d_model 8 · head 2 · d_k 4 · block 1개"];

// ───────────────────────── 도구 ─────────────────────────

const f2 = (x) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(2);
const f1 = (x) => (Math.abs(x) < 0.05 ? 0 : x).toFixed(1);
const pct = (x) => `${(x * 100).toFixed(1)}%`;
// Fira Code 는 고정폭이라 글자 수로 폭을 미리 안다 (글꼴이 오기 전에도 같은 배치)
const MONO_W = 0.6;
const textW = (s, size) => [...s].length * size * MONO_W;
const maxAbs = (rows) => {
	let m = 0;
	for (const row of rows) for (const v of row) m = Math.max(m, Math.abs(v));
	return m;
};

// ───────────────────────── 스테이지 ─────────────────────────

export function createStage(mountEl) {
	mountEl.classList.add("tf");
	const theme = readTheme();
	const { motion } = theme;
	const SMALL = theme.size.small;
	const BODY = theme.size.body;
	const MONO = theme.font.mono;
	const R_SM = theme.radiusSm;
	const C = { ...theme.color };
	// 뜻 → 색 (계약 §14 의미색 표). 같은 뜻은 편 전체에서 같은 색을 쓰고, 늘 글자 · 위치와 함께 보인다.
	// query(it) 는 파랑, 가장 큰 가중치를 받은 key(animal) 와 고른 다음 token(tired) 은 초록,
	// 위치(PE) · residual · 자기회귀 고리 같은 경로는 cyan, q·k 비교와 √d_k 주의는 노랑, mask 는 빨강,
	// 주황은 지금 계산 중인 것(o_it, attn(x)_it, 현재 sublayer, × N) 에만 쓴다
	const HUE = {
		query: "blue",
		pick: "green",
		path: "cyan",
		compare: "yellow",
		mask: "red",
		now: "accent",
	};
	// 종류 → 테두리 색 (kit README "박스"). 같은 종류는 편 전체에서 같은 색이다. 평소에는 종류 색을 어둡게 한
	// 테두리만 있고, 강조되면 강조색(HUE) 테두리에 옅은 배경색이 깔린다. 상태 · 강조를 말하는 색(초록 · 빨강 ·
	// 노랑 · 주황)은 종류 색으로 쓰지 않는다. 파랑은 kit 의미색 표에서 "입력 · 쿼리" 라 입력 문장 상자에 쓴다
	const KIND = {
		input: "blue", // 모델에 넣는 입력 문장: prompt 상자
		// token 칩 (01 · 02 의 9개, 07 의 token · 다음 token). 여러 개가 줄지어 나오고 그중 둘이 역할 색
		// (query 파랑 · 고른 key 초록)으로 켜지므로, 평소에는 회색으로 두어 역할 색만 눈에 띄게 한다
		token: "dim",
		layer: "violet", // 값을 바꾸는 층: attention · FFN sublayer, 07 의 embedding · block · W_vocab
		norm: "indigo", // Add & Norm: residual 을 더하고 정규화하는 자리
	};

	// 값 0 인 칸도 칸으로 보이도록 바탕보다 아주 조금 밝게 둔다. 양수는 밝기, 음수는 파랑 (CNN 편과 같은 규칙)
	const cellBase = mixColor(C.bg, C.line, 0.75);
	const RAMP = 64;
	const POS = [];
	const NEG = [];
	// heatmap 의 query 행은 query 색 한 가지의 밝기 단계로 칠한다
	const QRY = [];
	for (let i = 0; i <= RAMP; i++) {
		POS.push(mixColor(cellBase, C.fg, (i / RAMP) * 0.9));
		NEG.push(mixColor(cellBase, C.blue, (i / RAMP) * 0.85));
		QRY.push(mixColor(cellBase, C[HUE.query], i / RAMP));
	}
	const level = (v, scale) => clamp(Math.abs(v) / scale, 0, 1);
	const fillOf = (v, scale) => {
		const i = Math.round(level(v, scale) * RAMP);
		return v >= 0 ? POS[i] : NEG[i];
	};
	// 칸 안의 숫자는 칸 색과 대비가 큰 쪽 글자색으로 쓴다 (CNN 편과 같은 규칙)
	const POS_INK = POS.map((fill) => inkFor(fill, C.fg, C.bg));
	const NEG_INK = NEG.map((fill) => inkFor(fill, C.fg, C.bg));
	const inkOf = (v, scale) => {
		const i = Math.round(level(v, scale) * RAMP);
		return v >= 0 ? POS_INK[i] : NEG_INK[i];
	};
	// 가중치(0..1) 칸. 작은 값도 보이게 지수를 낮춘다
	const weightFill = (w, query) => {
		const i = Math.round(clamp(w, 0, 1) ** 0.6 * RAMP);
		return query ? QRY[i] : POS[i];
	};

	// ── 계산 ──
	const model = buildModel();
	const H1 = model.heads[0];
	const H2 = model.heads[1];
	const SX = maxAbs(model.X);
	const SQ = maxAbs([...H1.Q, ...H1.K]);
	const SV = maxAbs(H1.V);
	const SO = maxAbs([...H1.O, ...H2.O]);
	const SC = maxAbs(model.concat);
	const SA = maxAbs(model.attn);
	const SB = maxAbs([
		model.X[LAST],
		model.res1[LAST],
		model.norm1[LAST],
		model.res2[LAST],
		model.out[LAST],
	]);
	const SWO = maxAbs(W_O);
	const SWV = maxAbs(W_VOCAB);
	const itRow = H1.A[QUERY];
	const itMax = Math.max(...itRow);
	const top = model.ranking[0];
	const second = model.ranking[1];
	const TOP_K = 6;
	const shown = model.ranking.slice(0, TOP_K);
	const restP = model.ranking
		.slice(TOP_K)
		.reduce((s, w) => s + model.probs[w], 0);
	// it 의 가중합에서 큰 두 항 (설명 문구)
	const terms = itRow
		.map((w, j) => [w, j])
		.filter(([w]) => w > 0)
		.sort((a, b) => b[0] - a[0]);
	// 줄 이름은 더한 결과임을 드러낸다. "+ attn" 이라 쓰면 attn 벡터 자체로 읽힌다
	const BLOCK_ROWS = [
		["x_was", model.X[LAST]],
		["x + attn", model.res1[LAST]],
		["Norm", model.norm1[LAST]],
		["x + FFN", model.res2[LAST]],
		["Norm", model.out[LAST]],
	];
	const vocabWord = VOCAB[top];

	// ── DOM ──
	// side 폭은 코드 창의 가장 긴 줄("q, k, v = …", 32자)이 오른쪽 테두리에서 약 20px 안에 끝나는 폭이다.
	// 로그의 가장 긴 줄도 이 폭에서 줄바꿈 없이 든다. 남는 폭은 main 이 쓴다
	const frame = createFrame(mountEl, {
		command: "explain transformer",
		title: "Transformer",
		side: true,
		sideWidth: 500,
		// 첫 화면(t=0)에 빈 side 테두리 상자를 보이지 않는다. 로그 상자는 kit 이 첫 항목 시각에 나타나게 한다
		sideAt: SIDE_AT,
	});
	const MW = frame.layout.main.w;
	const MH = frame.layout.main.h;
	// glow 가 main 가장자리에서 잘리지 않게 canvas 를 사방으로 조금 크게 둔다
	const M = 24;
	const { ctx, clear } = setupCanvas(frame.main, {
		x: -M,
		y: -M,
		width: MW + 2 * M,
		height: MH + 2 * M,
		className: "tf-canvas",
	});

	// 코드 창 높이는 마지막에 보일 11줄에 고정하고, 남은 높이는 로그가 쓴다
	const code = createCodePane(frame.side, {
		filename: "decoder.py",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
	});
	const log = createLog(frame.side, { title: "forward pass" });

	// 요소 상자(prompt · token 칩 · sublayer · 흐름 칩)의 바깥선에서 글자까지의 거리. 테두리가 안쪽으로 굵어진
	// 만큼 안쪽 여백을 줄이므로 합은 1px 테두리 때와 같다 (상자의 바깥 크기와 글자 자리가 그대로다)
	const BOX = theme.box;
	const EDGE_X = BOX.border + theme.space.boxPadX - BOX.grow;
	const EDGE_Y = BOX.border + theme.space.boxPadY - BOX.grow;
	// 입력 문장 상자 (01, 06)
	const SENTENCE = TOKENS.join(" ");
	// 06 에서 tired 까지 붙은 문장이 상자 안쪽 폭을 꽉 채우는 글자 크기 (0.5px 단위로 내림).
	// 01 에서 오른쪽에 남는 자리는 tired 가 나중에 붙을 자리다
	const PROMPT =
		Math.floor(
			((MW - 2 * EDGE_X) / ([...`${SENTENCE} ${vocabWord}`].length * MONO_W)) *
				2,
		) / 2;
	mountEl.style.setProperty("--tf-prompt-size", `${PROMPT}px`);
	const box = node(frame.main, "div", `xk-box xk-box-${KIND.input} tf-input`);
	box.style.width = `${MW}px`;
	node(box, "div", "xk-pane-title", "prompt");
	const boxText = node(box, "div", "tf-input-text");
	const typed = node(boxText, "span", "tf-typed");
	const caret = node(boxText, "span", "tf-caret", "█");
	const appended = node(
		boxText,
		"span",
		"tf-appended xk-glow",
		` ${vocabWord}`,
	);

	const note1 = node(frame.main, "p", "tf-note tf-note1", NOTE1);

	const formula = node(frame.main, "div", "tf-formula");
	formula.innerHTML =
		'Attention(Q, K, V) = softmax(<span class="tf-f-frac">QK<sup>T</sup> / √d<sub>k</sub></span>) V';
	const cite = node(
		frame.main,
		"div",
		"tf-cite",
		"Vaswani et al., 2017 · Attention Is All You Need",
	);

	// 설명 문구 한 줄 높이 (.tf-note 의 22px × 1.5)
	const NOTE_LH = SMALL * 1.5;
	// 여러 줄 문구는 마지막 줄이 main 아래 끝에 닿게 쌓는다
	const bottomLines = (lines, cls, step) =>
		lines.map((text, i) => {
			const el = node(frame.main, "p", `tf-note ${cls}`, text);
			el.style.top = `${MH - NOTE_LH - (lines.length - 1 - i) * step}px`;
			return el;
		});
	const notes5 = bottomLines(NOTE5, "tf-note5", 30);
	const notes6 = bottomLines(NOTE6, "tf-note6", 32);

	// 07 정리: 장점 · 한계 두 칸. 줄 사이를 벌리지 않고 글자를 키워 main 을 채운다
	const summaryEl = node(frame.main, "div", "tf-summary");
	const sumCols = [
		node(summaryEl, "div", "tf-sum-col"),
		node(summaryEl, "div", "tf-sum-col"),
	];
	const sumHeads = ["장점", "한계"].map((label, i) =>
		node(sumCols[i], "div", "tf-sum-head", label),
	);
	const summaryRows = SUMMARY.map(([sign, term, text, sub]) => {
		const row = node(sumCols[sign === "+" ? 0 : 1], "div", "tf-sum-row");
		node(
			row,
			"span",
			`tf-sum-sign ${sign === "+" ? "xk-tone-good" : "xk-tone-bad"}`,
			sign,
		);
		const body = node(row, "span", "tf-sum-body");
		node(body, "strong", "tf-sum-term", term);
		node(body, "span", "tf-sum-text", text);
		if (sub) node(body, "span", "tf-sum-sub", sub);
		return row;
	});
	const note7 = node(sumCols[1], "p", "tf-sum-note");
	for (const line of NOTE7) node(note7, "span", "tf-sum-note-line", line);

	// ── 로그 (side pane) ──
	const LOG = [
		{
			t: LOG_FIRST,
			title: "Tokenize",
			detail: "9 tokens · 예시 vocab 16개",
		},
		{
			t: T.embed + 0.2,
			title: `Embedding(${VOCAB.length}, ${D_MODEL})`,
			detail: "9×8 · token 마다 벡터 한 줄",
		},
		{
			t: T.peAdd,
			title: "+ Positional encoding",
			detail: "sin/cos (원 논문) · pos 0~8",
		},
		{
			t: T.fill[0],
			title: `Linear(${D_MODEL} → ${D_K}) × 3`,
			detail: "Q · K · V 각 9×4 · head 2개",
		},
		{ t: T.dots, title: "Q @ K.T / √d_k", detail: "9×9 점수 · √4 = 2 로 나눔" },
		{
			t: T.mask,
			title: "Causal mask",
			detail: `미래 위치 ${(N * (N - 1)) / 2}칸 → -inf`,
		},
		{
			t: T.softmax,
			title: "Softmax(dim=-1)",
			detail: `it → animal ${f2(itRow[TARGET])}`,
			tone: HUE.pick,
		},
		{ t: T.wsum + 0.3, title: "A @ V", detail: "it: 가중합 4차원" },
		{
			t: T.concat,
			title: "Concat → W_O",
			detail: `head 2개 × ${D_K} = ${D_MODEL} → ${D_MODEL}`,
		},
		{ t: T.rows[2], title: "Add & Norm", detail: "LayerNorm(x + attn)" },
		{
			t: T.rows[3],
			title: `FFN(${D_MODEL} → ${D_FF} → ${D_MODEL})`,
			detail: "ReLU(Rectified Linear Unit) · 위치마다 같은 MLP",
		},
		{ t: T.rows[4], title: "Add & Norm", detail: "block 1개 끝" },
		{
			t: T.vocab,
			title: `Linear(${D_MODEL} → ${VOCAB.length})`,
			detail: `logit ${VOCAB.length}개 (vocab)`,
		},
		{
			t: T.pick,
			title: "Softmax",
			// 좁은 side 에서 한 줄에 들도록 순서만으로 1 · 2위를 보인다
			detail: `"${vocabWord}" ${pct(model.probs[top])} · "${VOCAB[second]}" ${pct(model.probs[second])}`,
			tone: HUE.pick,
		},
		{
			t: T.fly + FLY_DUR,
			title: "Append",
			detail: `${vocabWord} 를 붙여 다시 입력`,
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
	function line(x1, y1, x2, y2, color, width = 1) {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x2, y2);
		ctx.stroke();
	}
	// 요소 상자 (token 칩 · sublayer · 흐름 칩). 모양은 kit 의 drawBox 가 정한다: 평소에는 종류 색 테두리만,
	// on 이면 강조색(hue) 테두리 + 옅은 배경색 + glow(k). x · y · w · h 는 바깥 크기다
	function objBox(x, y, w, h, kind, on, hue, k, opts) {
		drawBox(ctx, { x, y, w, h, r: R_SM }, kind, on ? 1 : 0, {
			hot: hue,
			glow: on && k > 0.003 ? k : 0,
			...opts,
		});
	}
	// 값 칸 묶음을 감싸는 선택 틀. 칸에 적힌 값 · 색을 가리지 않게 배경색은 깔지 않는다 (fill 0).
	// halo 는 빛을 진하게 할 때의 drawHalo 옵션 { layers, grow } 다
	function mark(x, y, w, h, hue, k = 0, halo) {
		drawBox(ctx, { x, y, w, h, r: R_SM }, hue, 1, {
			fill: 0,
			glow: k > 0.003 ? k : 0,
			halo,
		});
	}
	function arrowHead(x, y, angle, color, size = 8) {
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(
			x - size * Math.cos(angle - 0.45),
			y - size * Math.sin(angle - 0.45),
		);
		ctx.lineTo(
			x - size * Math.cos(angle + 0.45),
			y - size * Math.sin(angle + 0.45),
		);
		ctx.closePath();
		ctx.fill();
	}
	function arrow(x1, y1, x2, y2, color, width = 1) {
		const a = Math.atan2(y2 - y1, x2 - x1);
		line(x1, y1, x2 - Math.cos(a) * 4, y2 - Math.sin(a) * 4, color, width);
		arrowHead(x2, y2, a, color);
	}
	// glow 는 강조색 · 의미색 요소에만 건다. 바깥으로만 번지는 빛은 kit 의 drawHalo 가 그린다.
	// 큰 상자는 layers 대신 grow 로 빛을 진하게 한다 (shadowBlur 횟수가 늘지 않아 프레임 비용이 그대로다)
	const glowRect = (x, y, w, h, color, size, k, layers = 1, grow = 0) => {
		if (k > 0.003)
			drawHalo(
				ctx,
				color,
				size,
				k,
				{ type: "rect", x, y, w, h, r: R_SM },
				{ layers, grow },
			);
	};
	const glow = (color, size, k, draw) => withGlow(ctx, color, size, k, draw);
	// "지금" 요소가 숨 쉬듯 밝아졌다 줄어드는 세기. since 부터 밝아지기 시작한다
	const breathe = (t, since) => 0.45 + 0.55 * pulse(t - since);
	const fade = (t, start, end) => appear(t, start, end).opacity;

	// 값 칸 하나. digits 를 주면 칸 안에 숫자를 쓴다
	function cell(x, y, w, h, v, scale, alpha, digits) {
		if (alpha <= 0.003) return;
		ctx.globalAlpha = alpha;
		ctx.fillStyle = fillOf(v, scale);
		ctx.fillRect(x, y, w, h);
		if (digits != null) {
			font(SMALL, 500);
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillStyle = inkOf(v, scale);
			ctx.fillText(digits === 1 ? f1(v) : f2(v), x + w / 2, y + h / 2 + 1);
			ctx.textBaseline = "alphabetic";
		}
		ctx.globalAlpha = 1;
	}
	// 가로로 늘어선 벡터 칸
	function strip(x, y, values, cw, ch, gap, scale, alpha, digits, alphaOf) {
		for (let d = 0; d < values.length; d++) {
			const a = alphaOf ? alpha * alphaOf(d) : alpha;
			cell(x + d * (cw + gap), y, cw, ch, values[d], scale, a, digits);
		}
	}
	// 작은 행렬 그림 (W). 숫자 없이 색으로만
	function miniMatrix(x, y, M2, cw, ch, scale, alpha) {
		if (alpha <= 0.003) return;
		ctx.globalAlpha = alpha;
		for (let r = 0; r < M2.length; r++) {
			for (let c = 0; c < M2[r].length; c++) {
				ctx.fillStyle = fillOf(M2[r][c], scale);
				ctx.fillRect(x + c * cw, y + r * ch, cw - 1, ch - 1);
			}
		}
		ctx.globalAlpha = 1;
	}
	// on: 지금 강조 중인가 (색을 정한다). k: glow 세기 (pulse · flash). pulse 가 골일 때도 색은 그대로다.
	// hue: 강조할 때의 뜻 색 이름 (HUE 값)
	function chip(x, y, w, h, label, alpha, on = false, k = 0, hue = HUE.now) {
		if (alpha <= 0.003) return;
		ctx.globalAlpha = alpha;
		// 바탕(bg)을 채워 뒤에 겹치는 칸을 가린다
		objBox(x, y, w, h, KIND.token, on, hue, k, {
			base: "bg",
			halo: { layers: 2 },
		});
		ctx.textBaseline = "middle";
		text(label, x + w / 2, y + h / 2 + 1, on ? C[hue] : C.fg, SMALL, "center");
		ctx.textBaseline = "alphabetic";
		ctx.globalAlpha = 1;
	}

	// ───────────── 01 · 02 token 과 x (전치 이동으로 이어진다) ─────────────

	const COLW = MW / N;
	const colX = (p) => (p + 0.5) * COLW;
	// 칩 폭은 글자 폭 + 좌우 box-pad 와 테두리
	const chipW = TOKENS.map((w) => textW(w, SMALL) + 2 * EDGE_X);
	// 01: token 칩 → id → 8칸 세로 열 → pos. 아래에 it 한 줄의 E + PE = x 가 온다
	const S1 = {
		chipY: 84,
		chipH: 40,
		idY: 152,
		cellY: 168,
		cw: 72,
		ch: 26,
		gap: 3,
		posY: 424,
	};
	// 02: 9 token 행. x(8칸) 와 q · k · v(각 4칸) 가 main 폭을 채우고, 마지막 v 의 강조 테두리가 main 오른쪽 끝에 닿는다
	const QKV_W = 62;
	const qkvSpan = 4 * (QKV_W + 2) - 2;
	const QKV_X0 = 420;
	const QKV_X2 = MW - qkvSpan - 4;
	const S2 = {
		rowY: (p) => 92 + p * 44,
		rowH: 38,
		xX: 124,
		xw: 30,
		qx: [QKV_X0, (QKV_X0 + QKV_X2) / 2, QKV_X2],
		qw: QKV_W,
	};
	// 전치(열 → 행) 진행도. token 마다 조금씩 늦게 출발한다
	const tp = (t, p) =>
		tween(t, T.transpose + p * 0.04, motion.move + 0.2, ease.inOutCubic);
	const peAt = (p) => T.peAdd + p * 0.08;

	function drawTokens(t) {
		const show = fade(t, T.tokens, S.score);
		if (show <= 0.003) return;
		// it: 01 에서 지금 볼 token, 02 에서 q_it 의 주인 (query 색). animal: 02 에서 k · v 의 주인이고
		// 03 에서 가장 큰 가중치를 받는 key 라 k_animal 을 짚는 때(kFocus)부터 초록으로 켠다
		const itOn =
			(t >= T.itFocus && t < T.transpose) || (t >= T.qFocus && t < S.score);
		const itK = breathe(t, t < T.transpose ? T.itFocus : T.qFocus);
		const animalOn = t >= T.kFocus && t < S.score;
		const animalK = breathe(t, T.kFocus);
		for (let p = 0; p < N; p++) {
			const a = show * tween(t, T.tokens + p * motion.stagger, motion.enter);
			const u = tp(t, p);
			const w = chipW[p];
			const x = lerp(colX(p) - w / 2, 110 - w, u);
			const y =
				lerp(S1.chipY, S2.rowY(p), u) +
				(1 - tween(t, T.tokens + p * motion.stagger, motion.enter)) *
					motion.rise;
			const h = lerp(S1.chipH, S2.rowH, u);
			if (p === QUERY) chip(x, y, w, h, TOKENS[p], a, itOn, itK, HUE.query);
			else if (p === TARGET)
				chip(x, y, w, h, TOKENS[p], a, animalOn, animalK, HUE.pick);
			else chip(x, y, w, h, TOKENS[p], a);
		}
	}

	function drawIds(t) {
		const a = fade(t, T.ids, T.transpose + motion.exit);
		if (a <= 0.003) return;
		for (let p = 0; p < N; p++) {
			ctx.globalAlpha = a * tween(t, T.ids + p * motion.stagger, motion.enter);
			text(`id ${model.ids[p]}`, colX(p), S1.idY, C.dim, SMALL, "center");
		}
		const pa = fade(t, T.pos, T.transpose + motion.exit);
		for (let p = 0; p < N; p++) {
			const on = t >= peAt(p) && t < peAt(p) + motion.flash;
			ctx.globalAlpha = pa * tween(t, T.pos + p * motion.stagger, motion.enter);
			if (on)
				glow(HUE.path, "sm", flash(t, peAt(p)), () =>
					text(`pos ${p}`, colX(p), S1.posY, C[HUE.path], SMALL, "center"),
				);
			else text(`pos ${p}`, colX(p), S1.posY, C.dim, SMALL, "center");
		}
		ctx.globalAlpha = 1;
	}

	// x 칸: 01 에서는 token 아래 세로 열, 02 에서는 오른쪽으로 누운 행 (X 는 9×8 행렬)
	function drawX(t) {
		const show = fade(t, T.embed, S.score);
		if (show <= 0.003) return;
		for (let p = 0; p < N; p++) {
			const u = tp(t, p);
			const peU = tween(t, peAt(p), 0.35, ease.inOutCubic);
			const x1 = colX(p) - S1.cw / 2;
			for (let d = 0; d < D_MODEL; d++) {
				const a = show * tween(t, T.embed + p * 0.05 + d * 0.03, motion.enter);
				if (a <= 0.003) continue;
				const x = lerp(x1, S2.xX + d * (S2.xw + 2), u);
				const y = lerp(S1.cellY + d * (S1.ch + S1.gap), S2.rowY(p), u);
				const w = lerp(S1.cw, S2.xw, u);
				const h = lerp(S1.ch, S2.rowH, u);
				const v = lerp(model.E[p][d], model.X[p][d], peU);
				cell(x, y, w, h, v, SX, a);
			}
		}
		// 01: it 열 테두리 (지금 볼 token, query 색)
		const fa = fade(t, T.itFocus, T.transpose);
		if (fa > 0.003) {
			const k = breathe(t, T.itFocus);
			const x = colX(QUERY) - S1.cw / 2 - 4;
			const y = S1.cellY - 4;
			const h = D_MODEL * (S1.ch + S1.gap) + 5;
			ctx.globalAlpha = fa;
			mark(x, y, S1.cw + 8, h, HUE.query, k, { layers: 2 });
			ctx.globalAlpha = 1;
		}
		// 02: 머리 글자
		const ha = fade(t, T.qkvHead, S.score);
		if (ha > 0.003) {
			ctx.globalAlpha = ha;
			text("x", S2.xX, 52, C.fg);
			text("E + PE", S2.xX, 78, C.dim);
			ctx.globalAlpha = 1;
		}
	}

	// 01 아래: it 한 token 의 E + PE = x 를 숫자로
	// 숫자 8칸이 main 오른쪽 끝까지 닿고, 세 줄이 main 아래 끝 가까이까지 내려온다
	const DET_CW = 84;
	const DET_X = MW - (D_MODEL * (DET_CW + 2) - 2);
	const DET = {
		labelX: DET_X - 12,
		x: DET_X,
		cw: DET_CW,
		gap: 2,
		y: 448,
		rowH: 40,
		step: 46,
	};
	// 왼쪽 면책 문구는 detail 첫 줄과 같은 높이에서 시작하고, 가장 긴 줄 이름("+ PE(7)") 앞에서 끝난다
	note1.style.top = `${DET.y - 4}px`;
	note1.style.width = `${DET.labelX - textW(`+ PE(${QUERY})`, SMALL) - 32}px`;
	function drawDetail(t) {
		const a = fade(t, T.detail[0], T.transpose + motion.exit);
		if (a <= 0.003) return;
		const rows = [
			[`E[${TOKENS[QUERY]}]`, model.E[QUERY], 1],
			[`+ PE(${QUERY})`, model.PE[QUERY], 2],
			["= x", model.X[QUERY], 2],
		];
		rows.forEach(([label, values, digits], r) => {
			const ra = a * tween(t, T.detail[r], motion.enter);
			if (ra <= 0.003) return;
			const y = DET.y + r * DET.step;
			ctx.globalAlpha = ra;
			text(
				label,
				DET.labelX,
				y + DET.rowH / 2 + 8,
				r === 2 ? C.fg : C.dim,
				SMALL,
				"right",
			);
			strip(DET.x, y, values, DET.cw, DET.rowH, DET.gap, SX, ra, digits);
		});
	}

	// ───────────── 02 Q, K, V ─────────────

	const QKV = [
		{ name: "q = x·W_Q", hint: "무엇을 찾나", M2: H1.Q, scale: SQ },
		{ name: "k = x·W_K", hint: "무엇을 갖고 있나", M2: H1.K, scale: SQ },
		{ name: "v = x·W_V", hint: "무엇을 건네나", M2: H1.V, scale: SV },
	];
	function drawQKV(t) {
		const show = fade(t, T.qkvHead, S.score);
		if (show <= 0.003) return;
		ctx.globalAlpha = show;
		text(`head 1 · d_k = ${D_K} · W 는 각 ${D_MODEL}×${D_K}`, 0, 22, C.dim);
		ctx.globalAlpha = 1;
		QKV.forEach((col, c) => {
			const x0 = S2.qx[c];
			const ha = show * tween(t, T.fill[c] - 0.3, motion.enter);
			ctx.globalAlpha = ha;
			text(col.name, x0, 52, C.fg);
			text(col.hint, x0, 78, C.dim);
			ctx.globalAlpha = 1;
			for (let p = 0; p < N; p++) {
				const a = show * tween(t, T.fill[c] + p * 0.07, motion.enter);
				strip(x0, S2.rowY(p), col.M2[p], S2.qw, S2.rowH, 2, col.scale, a);
			}
		});
		// q_it, k_animal, v_animal 테두리. 색은 켜진 동안 그대로, 숨 쉬는 glow 는 가장 최근 것만
		const marks = [
			[0, QUERY, T.qFocus, HUE.query],
			[1, TARGET, T.kFocus, HUE.pick],
			[2, TARGET, T.vFocus, HUE.pick],
		];
		const latest = marks.reduce((m, [, , at]) => (t >= at ? at : m), -1);
		for (const [c, p, at, hue] of marks) {
			const a = fade(t, at, S.score);
			if (a <= 0.003) continue;
			const k = (at === latest ? breathe(t, at) : 0) + flash(t, at);
			const x = S2.qx[c] - 4;
			const y = S2.rowY(p) - 4;
			const w = 4 * (S2.qw + 2) + 6;
			ctx.globalAlpha = a;
			mark(x, y, w, S2.rowH + 8, hue, k, { layers: 2 });
			ctx.globalAlpha = 1;
		}
		// 아래 숫자 설명: 왼쪽에 q_it · k_animal 벡터 두 줄, 오른쪽 끝에 두 벡터의 내적.
		// 행렬 아래 폭 전체를 쓰도록 본문 크기로 쓴다
		const vec = (v) => `[ ${v.map((x) => f2(x).padStart(5)).join(" ")} ]`;
		const lineY = (i) => S2.rowY(N - 1) + S2.rowH + 46 + i * 44;
		const vecLines = [
			[
				T.qFocus + 0.2,
				`q_${TOKENS[QUERY]}`.padEnd(9),
				vec(H1.Q[QUERY]),
				HUE.query,
			],
			[
				T.kFocus + 0.2,
				`k_${TOKENS[TARGET]}`.padEnd(9),
				vec(H1.K[TARGET]),
				HUE.pick,
			],
		];
		vecLines.forEach(([at, label, value, hue], i) => {
			const a = fade(t, at, S.score);
			if (a <= 0.003) return;
			ctx.globalAlpha = a;
			text(label, S2.xX, lineY(i), C[hue], BODY);
			text(value, S2.xX + textW(label, BODY) + 16, lineY(i), C.dim, BODY);
			ctx.globalAlpha = 1;
		});
		const da = fade(t, T.match, S.score);
		if (da > 0.003) {
			ctx.globalAlpha = da;
			text(
				`q_${TOKENS[QUERY]} · k_${TOKENS[TARGET]}`,
				MW,
				lineY(0),
				C.fg,
				BODY,
				"right",
			);
			text(
				`= ${f2(H1.raw[QUERY][TARGET])}`,
				MW,
				lineY(1),
				C[HUE.compare],
				BODY,
				"right",
				600,
			);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── 03 점수 표와 heatmap ─────────────

	// 점수 표. 행 높이 · 막대 폭을 키워 main 왼쪽 절반을 채운다. by: 글자 기준선, bar: 막대 위 끝
	const TB = {
		rowY: (j) => 112 + j * 42,
		rowH: 36,
		by: 26,
		qk: 230,
		sc: 350,
		bar: 380,
		barY: 10,
		barH: 16,
		barW: 287,
		w: 729,
	};
	const dotAt = (j) => T.dots + j * T.dotGap;
	const barAt = (j) => T.softmax + 0.1 + j * 0.05;

	function drawTable(t) {
		const show = fade(t, T.table, S.mix);
		if (show <= 0.003) return;
		const masked = t >= T.mask;
		ctx.globalAlpha = show;
		text("query:", 0, 70, C.dim);
		glow(HUE.query, "sm", 0.8, () =>
			text(
				TOKENS[QUERY],
				textW("query: ", SMALL),
				70,
				C[HUE.query],
				SMALL,
				"left",
				600,
			),
		);
		text("key", 0, 98, C.dim);
		text("q·k", TB.qk, 98, C.dim, SMALL, "right");
		ctx.globalAlpha = show * fade(t, T.scale, S.mix);
		text("÷ √d_k", TB.sc, 98, C.dim, SMALL, "right");
		ctx.globalAlpha = show * fade(t, T.softmax, S.mix);
		text("softmax", TB.bar, 98, C.dim);
		ctx.globalAlpha = 1;

		for (let j = 0; j < N; j++) {
			const y = TB.rowY(j);
			const by = y + TB.by;
			const isMasked = j > QUERY && masked;
			const isTop = j === TARGET && t >= T.softmax;
			const ra = show * tween(t, T.table + j * motion.stagger, motion.enter);
			if (ra <= 0.003) continue;
			ctx.globalAlpha = ra * (isMasked ? 0.45 : 1);
			text(TOKENS[j], 0, by, isTop ? C[HUE.pick] : C.fg);
			// q·k
			const da = tween(t, dotAt(j), motion.enter);
			if (da > 0.003) {
				ctx.globalAlpha = ra * da * (isMasked ? 0.45 : 1);
				text(f2(H1.raw[QUERY][j]), TB.qk, by, C.dim, SMALL, "right");
			}
			// ÷ √d_k, mask 뒤에는 미래 위치가 −∞
			const sa = tween(t, T.scale + j * 0.05, motion.enter);
			if (sa > 0.003) {
				const at = T.scale + j * 0.05;
				const on = t >= at && t < at + motion.flash;
				if (j > QUERY && t >= T.mask) {
					const ml = flash(t, T.mask);
					ctx.globalAlpha = ra;
					glow(HUE.mask, "sm", 0.6 + ml, () =>
						text("−∞", TB.sc, by, C[HUE.mask], SMALL, "right", 600),
					);
				} else {
					ctx.globalAlpha = ra * sa;
					text(
						f2(H1.scaled[QUERY][j]),
						TB.sc,
						by,
						on ? C[HUE.compare] : C.fg,
						SMALL,
						"right",
					);
				}
			}
			// softmax 막대와 값
			const barP = tween(t, barAt(j), 0.9, ease.outCubic);
			if (t >= T.softmax && barP > 0.003) {
				const w = itRow[j];
				ctx.globalAlpha = ra;
				const barTop = y + TB.barY;
				ctx.fillStyle = C.line;
				ctx.fillRect(TB.bar, barTop, TB.barW, TB.barH);
				const bw = TB.barW * w * barP;
				if (j === TARGET) {
					const k =
						(t >= T.heatFocus ? breathe(t, T.heatFocus) : 0.6) +
						flash(t, T.sum);
					if (bw > 1) glowRect(TB.bar, barTop, bw, TB.barH, HUE.pick, "md", k);
					ctx.fillStyle = C[HUE.pick];
				} else {
					ctx.fillStyle = C.dim;
				}
				ctx.fillRect(TB.bar, barTop, bw, TB.barH);
				ctx.globalAlpha = ra * fade(t, barAt(j) + 0.3, S.mix);
				const color = j === TARGET ? C[HUE.pick] : C.dim;
				const draw = () =>
					text(
						f2(w),
						TB.w,
						by,
						color,
						SMALL,
						"right",
						j === TARGET ? 600 : 400,
					);
				if (j === TARGET) glow(HUE.pick, "sm", 1, draw);
				else draw();
			}
			ctx.globalAlpha = 1;
		}
		// 합 = 1
		const sumA = show * fade(t, T.sum, S.mix);
		if (sumA > 0.003) {
			const y = TB.rowY(N) + 6;
			ctx.globalAlpha = sumA;
			line(TB.bar, y, TB.w, y, C.lineStrong);
			const sum = itRow.reduce((a, b) => a + b, 0);
			text("합", TB.bar, y + 30, C.dim);
			text(f2(sum), TB.w, y + 30, C.fg, SMALL, "right", 600);
			ctx.globalAlpha = 1;
		}
	}

	// heatmap 하나. sx · sy: 칸 간격 (04 는 세로를 조금 길게 써서 main 높이를 채운다).
	// focus: 강조할 query 행, focusK: 그 행이 query 색으로 물드는 정도
	function heatmap(t, A, x0, y0, sx, sy, alpha, rowAt, opt = {}) {
		for (let i = 0; i < N; i++) {
			const ra = alpha * (rowAt ? tween(t, rowAt(i), motion.enter) : 1);
			if (ra <= 0.003) continue;
			for (let j = 0; j < N; j++) {
				const x = x0 + j * sx;
				const y = y0 + i * sy;
				ctx.globalAlpha = ra;
				if (j > i) {
					// mask 된 칸은 비워 둔다
					ctx.strokeStyle = C.line;
					ctx.lineWidth = 1;
					ctx.strokeRect(x + 0.5, y + 0.5, sx - 2, sy - 2);
					continue;
				}
				const q = i === opt.focus ? (opt.focusK ?? 0) : 0;
				ctx.fillStyle = weightFill(A[i][j], q > 0.5);
				ctx.fillRect(x, y, sx - 1, sy - 1);
			}
		}
		ctx.globalAlpha = 1;
	}
	function rowLabels(x, y0, step, alpha, size = SMALL, focus = -1) {
		if (alpha <= 0.003) return;
		ctx.globalAlpha = alpha;
		ctx.textBaseline = "middle";
		for (let i = 0; i < N; i++) {
			text(
				TOKENS[i],
				x,
				y0 + i * step + (step - 1) / 2 + 1,
				i === focus ? C[HUE.query] : C.dim,
				size,
				"right",
			);
		}
		ctx.textBaseline = "alphabetic";
		ctx.globalAlpha = 1;
	}

	// heatmap 은 main 오른쪽에 붙인다. 비스듬한 마지막 열 이름("was")이 main 오른쪽 끝 안에 들도록 4px 띄운다
	const HM_STEP = 46;
	const HM = { x0: MW - N * HM_STEP - 6, y0: 120, step: HM_STEP };
	function drawHeat3(t) {
		const show = fade(t, T.heat, S.mix);
		if (show <= 0.003) return;
		const { x0, y0, step } = HM;
		const focusA = tween(t, T.heatFocus, motion.enter);
		rowLabels(x0 - 10, y0, step, show, SMALL, focusA > 0.5 ? QUERY : -1);
		// 열 이름은 비스듬히 세운다
		ctx.globalAlpha = show;
		font(SMALL);
		ctx.fillStyle = C.dim;
		ctx.textAlign = "left";
		for (let j = 0; j < N; j++) {
			ctx.save();
			ctx.translate(x0 + j * step + step / 2 - 2, y0 - 10);
			ctx.rotate(-Math.PI / 4);
			ctx.fillStyle = j === TARGET && focusA > 0.5 ? C[HUE.pick] : C.dim;
			ctx.fillText(TOKENS[j], 0, 0);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
		heatmap(t, H1.A, x0, y0, step, step, show, (i) => T.heat + i * 0.1, {
			focus: QUERY,
			focusK: focusA,
		});
		if (focusA > 0.003) {
			const k = breathe(t, T.heatFocus);
			const ry = y0 + QUERY * step;
			ctx.globalAlpha = show * focusA;
			mark(x0 - 3, ry - 3, N * step + 5, step + 5, HUE.query);
			// 화면에서 지금 봐야 할 것 하나: it → animal 칸. 가장 큰 가중치를 받은 key 라 초록이다
			const cx = x0 + TARGET * step;
			glowRect(
				cx,
				ry,
				step - 1,
				step - 1,
				HUE.pick,
				"lg",
				k + flash(t, T.heatFocus),
				2,
			);
			ctx.fillStyle = C[HUE.pick];
			ctx.fillRect(cx, ry, step - 1, step - 1);
			ctx.globalAlpha = 1;
		}
		ctx.globalAlpha = show * fade(t, T.heat + 0.6, S.mix);
		text("head 1 · 행 query · 열 key", x0, y0 + N * step + 30, C.dim);
		text("빈칸 = mask (미래 위치)", x0, y0 + N * step + 62, C.dim);
		ctx.globalAlpha = 1;
	}

	// ───────────── 04 가중합과 multi-head ─────────────

	// 가중합: 8개 key 행이 main 높이를 채우도록 행과 칸을 키우고 이름 · 가중치는 본문 크기로 쓴다.
	// 출력 o_it 띠는 오른쪽 끝에 붙이고 행들의 세로 가운데에 둔다
	const WS_ROW = 50;
	const WS_STEP = 68;
	const WS_OW = 108;
	const WS = {
		rowY: (j) => 52 + j * WS_STEP,
		rowH: WS_ROW,
		wx: 200,
		vx: 240,
		vw: 100,
		ox: MW - (4 * (WS_OW + 2) - 2) - 4,
		oy: 52 + (QUERY * WS_STEP + WS_ROW) / 2 - WS_ROW / 2,
		ow: WS_OW,
	};
	function drawWeighted(t) {
		const show = fade(t, T.wsum, T.heads);
		if (show <= 0.003) return;
		ctx.globalAlpha = show;
		text(`head 1 · ${TOKENS[QUERY]} 의 새 벡터 = Σ a_j · v_j`, 0, 24, C.dim);
		ctx.globalAlpha = 1;
		const keys = QUERY + 1;
		const lineA = tween(t, T.wlines, motion.move);
		for (let j = 0; j < keys; j++) {
			const y = WS.rowY(j);
			const by = y + WS.rowH / 2 + 10;
			const w = itRow[j];
			const strength = 0.25 + 0.75 * (w / itMax);
			const ra = show * tween(t, T.wsum + j * 0.08, motion.enter);
			if (ra <= 0.003) continue;
			const hot = j === TARGET;
			ctx.globalAlpha = ra;
			text(TOKENS[j], 0, by, hot ? C[HUE.pick] : C.fg, BODY);
			text(
				f2(w),
				WS.wx,
				by,
				hot ? C[HUE.pick] : C.dim,
				BODY,
				"right",
				hot ? 600 : 400,
			);
			text("×", WS.wx + 20, by - 2, C.faint, SMALL, "center");
			ctx.globalAlpha = 1;
			strip(
				WS.vx,
				y,
				H1.V[j],
				WS.vw,
				WS.rowH,
				2,
				SV,
				ra * strength,
				hot ? 2 : null,
			);
			if (hot) {
				const k = breathe(t, T.wsum);
				ctx.globalAlpha = ra;
				mark(WS.vx - 4, y - 4, 4 * (WS.vw + 2) + 6, WS.rowH + 8, HUE.pick, k, {
					grow: 2,
				});
				ctx.globalAlpha = 1;
			}
			// 가중치만큼 굵은 선이 출력으로 모인다. main 이 넓어져 선이 길어지면 선 빛의 래스터 비용이 커서
			// (dpr2 seek p95 4ms 초과) 가장 큰 가중치 선은 빛 없이 초록과 굵기로만 구별한다
			if (lineA > 0.003) {
				const x1 = WS.vx + 4 * (WS.vw + 2) + 6;
				const y1 = y + WS.rowH / 2;
				const x2 = lerp(x1, WS.ox - 8, lineA);
				const y2 = lerp(y1, WS.oy + WS.rowH / 2, lineA);
				ctx.globalAlpha = ra * (0.15 + 0.85 * (w / itMax));
				line(x1, y1, x2, y2, hot ? C[HUE.pick] : C.dim, 1 + 5 * w);
				ctx.globalAlpha = 1;
			}
		}
		// 출력 o_it
		const oa = show * tween(t, T.wout, motion.enter);
		if (oa > 0.003) {
			const k = flash(t, T.wout);
			ctx.globalAlpha = oa;
			text(`o_${TOKENS[QUERY]}`, WS.ox, WS.oy - 16, C.fg, BODY);
			const ow = 4 * (WS.ow + 2) - 2;
			const oh = WS.rowH + 8;
			mark(WS.ox - 4, WS.oy - 4, ow + 8, oh, HUE.now, 0.5 + k, { grow: 2 });
			ctx.globalAlpha = 1;
			strip(WS.ox, WS.oy, H1.O[QUERY], WS.ow, WS.rowH, 2, SO, oa, 2);
			const [a0, j0] = terms[0];
			const [a1, j1] = terms[1];
			ctx.globalAlpha = oa * fade(t, T.wout + 0.4);
			text(
				`= ${f2(a0)}·v_${TOKENS[j0]} + ${f2(a1)}·v_${TOKENS[j1]} + …`,
				WS.ox,
				WS.oy + WS.rowH + 42,
				C.dim,
			);
			text(
				`${TOKENS[LAST]} 는 mask 로 가중치 0`,
				WS.ox,
				WS.oy + WS.rowH + 76,
				C.dim,
			);
			ctx.globalAlpha = 1;
		}
	}

	// 두 heatmap 을 main 높이에 맞춰 키운다. 폭은 오른쪽 concat 열에 자리를 남겨야 해서 칸을 세로로 조금 길게 쓴다
	const MHx = { label: 92, h1: 100, y0: 60, sx: 48, sy: 52 };
	MHx.h2 = MHx.h1 + N * MHx.sx + 28;
	// 오른쪽 concat 열: o 띠 두 개 → concat → W_O → attn(x)_it 를 위에서 아래로 쌓아 높이를 채운다
	const CC_W = 28;
	const ccW4 = 4 * (CC_W + 2) - 2;
	const ccW8 = D_MODEL * (CC_W + 2) - 2;
	// head 1 · head 2 띠 사이 간격. 두 띠 묶음이 main 오른쪽 끝에 닿는다
	const CC_SPLIT = 18;
	const CC = {
		x: MW - (2 * ccW4 + CC_SPLIT) - 2,
		w: CC_W,
		h: 34,
		oy: 80,
		cy: 228,
		my: 340,
		ay: 452,
	};
	const ccX2 = CC.x + ccW4 + CC_SPLIT;
	function drawHeads(t) {
		const show = fade(t, T.heads, S.block);
		if (show <= 0.003) return;
		const { sx, sy, y0 } = MHx;
		rowLabels(MHx.label, y0, sy, show, SMALL, QUERY);
		const grids = [
			[MHx.h1, H1.A, "head 1", "주로 animal 을 본다", T.heads + 0.1],
			[MHx.h2, H2.A, "head 2", "직전 token 을 본다", T.head2],
		];
		for (const [x0, A, name, hint, at] of grids) {
			const a = show * tween(t, at, motion.enter);
			if (a <= 0.003) continue;
			ctx.globalAlpha = a;
			text(name, x0, y0 - 16, C.fg, SMALL, "left", 600);
			text(hint, x0, y0 + N * sy + 46, C.dim);
			ctx.globalAlpha = 1;
			heatmap(t, A, x0, y0, sx, sy, a, (i) => at + i * 0.06, {
				focus: QUERY,
				focusK: 1,
			});
			ctx.globalAlpha = a;
			mark(x0 - 3, y0 + QUERY * sy - 3, N * sx + 5, sy + 5, HUE.query);
			ctx.globalAlpha = 1;
		}
		// 오른쪽: o_it 두 개 → concat → W_O → attn(x)_it
		const oA = show * tween(t, T.head2 + 0.4, motion.enter);
		if (oA > 0.003) {
			ctx.globalAlpha = oA;
			text(`o_${TOKENS[QUERY]} · head 마다 ${D_K}칸`, CC.x, CC.oy - 46, C.dim);
			text("head 1", CC.x, CC.oy - 14, C.fg);
			text("head 2", ccX2, CC.oy - 14, C.fg);
			ctx.globalAlpha = 1;
			strip(CC.x, CC.oy, H1.O[QUERY], CC.w, CC.h, 2, SO, oA);
			strip(ccX2, CC.oy, H2.O[QUERY], CC.w, CC.h, 2, SO, oA);
		}
		const mid = CC.x + ccW8 / 2;
		const cA = show * tween(t, T.concat, motion.enter);
		if (cA > 0.003) {
			ctx.globalAlpha = cA;
			arrow(mid, CC.oy + CC.h + 8, mid, CC.cy - 34, C.dim);
			text(`concat · ${D_MODEL}칸`, CC.x, CC.cy - 12, C.dim);
			ctx.globalAlpha = 1;
			strip(CC.x, CC.cy, model.concat[QUERY], CC.w, CC.h, 2, SC, cA);
		}
		const wA = show * tween(t, T.wo, motion.enter);
		if (wA > 0.003) {
			ctx.globalAlpha = wA;
			arrow(mid, CC.cy + CC.h + 8, mid, CC.ay - 34, C.dim);
			// 열이 좁아 이름은 화살표 왼쪽, 작은 행렬은 오른쪽에 둔다
			text("× W_O", mid - 14, CC.my - 4, C.dim, SMALL, "right");
			text(
				`${D_MODEL}×${D_MODEL}`,
				mid - 14,
				CC.my + 24,
				C.faint,
				SMALL,
				"right",
			);
			ctx.globalAlpha = 1;
			miniMatrix(mid + 16, CC.my - 28, W_O, 10, 7, SWO, wA * 0.9);
			const k = flash(t, WO_OUT);
			const aa = wA * tween(t, WO_OUT, motion.enter);
			ctx.globalAlpha = aa;
			text(`attn(x)_${TOKENS[QUERY]}`, CC.x, CC.ay - 12, C.fg);
			const fh = CC.h + 8;
			mark(CC.x - 4, CC.ay - 4, ccW8 + 8, fh, HUE.now, 0.5 + k, { layers: 2 });
			ctx.globalAlpha = 1;
			strip(CC.x, CC.ay, model.attn[QUERY], CC.w, CC.h, 2, SA, aa);
			ctx.globalAlpha = aa * fade(t, T.wo + 0.8, S.block);
			text("모든 위치가", CC.x, CC.ay + 90, C.dim);
			text("같은 계산을 한다", CC.x, CC.ay + 122, C.dim);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── 05 Transformer block ─────────────

	// 상자 폭은 각 글자 폭 + 좌우 box-pad 로 내용에 맞추고, 모든 상자의 가운데를 세로 축 cx 하나에 맞춘다.
	// 왼쪽 residual 선(rail)은 가장 넓은 상자보다 바깥을 지난다
	const BOX_LH = 26; // 상자 안 글자 줄 간격
	const boxH = (lines) => lines * BOX_LH + 2 * EDGE_Y;
	const BOX_LABELS = [
		["Masked Multi-Head", "Attention"],
		["Add & Norm"],
		["Feed Forward", `${D_MODEL} → ${D_FF} → ${D_MODEL}`],
		["Add & Norm"],
	];
	const boxW = (label) =>
		Math.max(...label.map((s) => textW(s, SMALL))) + 2 * EDGE_X;
	const BK_RAIL = 12;
	const BK_LEFT = 44; // 가장 넓은 상자의 왼쪽 끝
	const BK = {
		rail: BK_RAIL,
		cx: BK_LEFT + Math.max(...BOX_LABELS.map(boxW)) / 2,
		right: BK_LEFT + Math.max(...BOX_LABELS.map(boxW)),
	};
	const BOX_Y = [64, 168, 248, 352];
	const BOX_AT = [T.rows[1], T.rows[2], T.rows[3], T.rows[4]];
	const BOX_KIND = [KIND.layer, KIND.norm, KIND.layer, KIND.norm];
	const BOXES = BOX_LABELS.map((label, i) => {
		const w = boxW(label);
		return {
			x: BK.cx - w / 2,
			y: BOX_Y[i],
			w,
			h: boxH(label.length),
			label,
			at: BOX_AT[i],
			kind: BOX_KIND[i],
		};
	});
	const boxBottom = (i) => BOXES[i].y + BOXES[i].h;
	const boxMid = (i) => BOXES[i].y + BOXES[i].h / 2;
	// 오른쪽 벡터 줄의 세로 중심. 왼쪽 그림의 같은 단계 상자와 높이를 맞춘다 (첫 줄은 입력 x)
	const ROW_CY = [30, boxMid(0), boxMid(1), boxMid(2), boxMid(3)];
	// 벡터 8칸은 가장 긴 줄 이름("x + attn")이 × N 글자 바로 오른쪽에 오는 자리에서 시작해 main 오른쪽 끝까지 닿는다
	// (강조 테두리 4px 포함). 그림과 벡터 줄 사이가 벌어지지 않게 칸 폭을 남은 폭으로 정한다
	const BR_X0 =
		BK.right +
		14 +
		18 +
		textW("× N", BODY) +
		24 +
		textW("x + attn", SMALL) +
		10;
	const BR_CW = Math.floor((MW - 4 - BR_X0 + 2) / D_MODEL) - 2;
	const BR_X = MW - (D_MODEL * (BR_CW + 2) - 2) - 4;
	const BR = { label: BR_X - 10, x: BR_X, cw: BR_CW, h: 38 };
	function activeBox(t) {
		let k = -1;
		for (let i = 0; i < BOXES.length; i++) if (t >= BOXES[i].at) k = i;
		return t < T.stack ? k : -1;
	}
	function drawBlock(t) {
		const show = fade(t, T.blockIn, S.next);
		if (show <= 0.003) return;
		const act = activeBox(t);
		// 오른쪽에서 지금 볼 줄. 쌓기(× N) 뒤에는 어느 줄도 강조하지 않는다
		const litRow = t < T.stack ? act + 1 : -1;
		ctx.globalAlpha = show;
		text("x  (9×8, embedding + PE)", BK.cx, 24, C.dim, SMALL, "center");
		ctx.globalAlpha = 1;
		// 본류 화살표: 입력 글자 → 상자 4개 → 다음 block
		const lastBottom = boxBottom(BOXES.length - 1);
		const flow = [
			[32, BOXES[0].y],
			...BOXES.slice(1).map((b, i) => [boxBottom(i), b.y]),
			[lastBottom, lastBottom + 38],
		];
		flow.forEach(([y1, y2], i) => {
			ctx.globalAlpha = show * tween(t, T.blockIn + i * 0.12, motion.enter);
			arrow(BK.cx, y1, BK.cx, y2, C.dim);
		});
		// residual: sublayer 를 건너 Add & Norm 으로 들어간다. sublayer 와 그 Add & Norm 이 켜진 동안 밝힌다.
		// 갈라지는 높이는 sublayer 바로 위 화살표의 가운데, 들어가는 곳은 Add & Norm 상자의 왼쪽 가운데다
		const rails = [
			[(32 + BOXES[0].y) / 2, 1],
			[(boxBottom(1) + BOXES[2].y) / 2, 3],
		];
		for (const [ya, target] of rails) {
			const lit = act === target || act === target - 1;
			const color = lit ? C[HUE.path] : C.faint;
			const tb = BOXES[target];
			const yb = boxMid(target);
			ctx.globalAlpha = show * tween(t, T.blockIn + 0.3, motion.enter);
			// 선은 색과 굵기로만 강조한다. 상자와 벡터 줄의 glow 가 이미 켜져 있어 05 프레임 비용을 아낀다
			ctx.strokeStyle = color;
			ctx.lineWidth = lit ? 2 : 1;
			ctx.beginPath();
			ctx.moveTo(BK.cx, ya);
			ctx.lineTo(BK.rail, ya);
			ctx.lineTo(BK.rail, yb);
			ctx.lineTo(tb.x - 4, yb);
			ctx.stroke();
			arrowHead(tb.x, yb, 0, color);
		}
		BOXES.forEach((b, i) => {
			const a = show * tween(t, T.blockIn + i * 0.12, motion.enter);
			if (a <= 0.003) return;
			const hot = i === act;
			ctx.globalAlpha = a;
			// 지금 계산 중인 sublayer 만 주황 테두리 · 배경색 · glow 다. 바탕(bg)을 채워 뒤의 화살표를 가린다
			const k = hot ? breathe(t, b.at) + flash(t, b.at) : 0;
			objBox(b.x, b.y, b.w, b.h, b.kind, hot, HUE.now, k, {
				base: "bg",
				halo: { grow: 2 },
			});
			ctx.textBaseline = "middle";
			b.label.forEach((s, li) => {
				const dy = (li - (b.label.length - 1) / 2) * BOX_LH;
				text(
					s,
					BK.cx,
					b.y + b.h / 2 + 1 + dy,
					hot ? C.accent : li === 0 ? C.fg : C.dim,
					SMALL,
					"center",
				);
			});
			ctx.textBaseline = "alphabetic";
			ctx.globalAlpha = 1;
		});
		ctx.globalAlpha = show * tween(t, T.blockIn + 0.6, motion.enter);
		text("다음 block 으로", BK.cx, lastBottom + 64, C.dim, SMALL, "center");
		// × N 괄호: 첫 상자 위 끝부터 마지막 상자 아래 끝까지
		const sa = show * tween(t, T.stack, motion.enter);
		if (sa > 0.003) {
			const k = 0.6 + flash(t, T.stack);
			ctx.globalAlpha = sa;
			const bx = BK.right + 14;
			const top = BOXES[0].y;
			glow("accent", "sm", k, () => {
				ctx.strokeStyle = C.accent;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.moveTo(bx, top);
				ctx.lineTo(bx + 8, top);
				ctx.lineTo(bx + 8, lastBottom);
				ctx.lineTo(bx, lastBottom);
				ctx.stroke();
				text(
					"× N",
					bx + 18,
					(top + lastBottom) / 2 + 10,
					C.accent,
					BODY,
					"left",
					600,
				);
			});
		}
		ctx.globalAlpha = 1;
		// 오른쪽: 마지막 token was 의 벡터가 sublayer 를 지날 때마다 바뀐다
		BLOCK_ROWS.forEach(([label, values], r) => {
			const at = T.rows[r];
			const a = show * tween(t, at, motion.enter);
			if (a <= 0.003) return;
			const y = ROW_CY[r] - BR.h / 2;
			const on = r === litRow;
			ctx.globalAlpha = a;
			text(
				label,
				BR.label,
				y + BR.h / 2 + 8,
				on ? C.accent : C.dim,
				SMALL,
				"right",
			);
			ctx.globalAlpha = 1;
			strip(BR.x, y, values, BR.cw, BR.h, 2, SB, a, 1);
			if (on) {
				ctx.globalAlpha = a;
				const w = D_MODEL * (BR.cw + 2) + 6;
				const k = breathe(t, at) + flash(t, at);
				mark(BR.x - 4, y - 4, w, BR.h + 8, HUE.now, k);
				ctx.globalAlpha = 1;
			}
		});
		const noteY = (r) => ROW_CY[r] + BR.h / 2 + 27;
		const na = show * fade(t, T.rows[2] + 0.4, S.next);
		ctx.globalAlpha = na;
		text("LayerNorm: 평균 0 · 분산 1 로 맞춤", BR.x, noteY(2), C.dim);
		ctx.globalAlpha = show * fade(t, T.rows[4] + 0.4, S.next);
		text(`→ h_${TOKENS[LAST]} (마지막 위치)`, BR.x, noteY(4), C.dim);
		ctx.globalAlpha = 1;
	}

	// ───────────── 06 다음 token ─────────────

	// h_was 8칸 → W_vocab → 상위 6개 token 표. 표는 본문 크기 글자로 쓰고, 확률 % 가 main 오른쪽 끝에 닿는다
	const NX_PCT_W = textW("42.7%", BODY);
	const NX_BX = 760;
	const NX = {
		hx: 0,
		hw: 104,
		y0: 150,
		step: 44,
		ch: 40,
		mx: 200,
		mcw: 13,
		tx: 470,
		lx: 730,
		bx: NX_BX,
		bw: MW - NX_PCT_W - 14 - NX_BX,
		px: MW,
		rowH: 40,
		rowY: (k) => 150 + k * 58,
	};
	// h_was 열의 세로 가운데 (화살표 높이)
	const NX_MID = NX.y0 + (D_MODEL * NX.step - (NX.step - NX.ch)) / 2;
	// 문장 끝 글자 위치 (상자 테두리 + 안쪽 box-pad, prompt 글자 고정폭)
	const appendX = EDGE_X + textW(`${SENTENCE} `, PROMPT);
	const vocabLabel = (w) => (VOCAB[w] === "." ? '"."' : VOCAB[w]);
	function drawNext(t) {
		const show = fade(t, T.nextIn, S.recap);
		if (show <= 0.003) return;
		// h_was 세로 칸
		const ha = show * tween(t, T.hIn, motion.enter);
		if (ha > 0.003) {
			ctx.globalAlpha = ha;
			text(`h_${TOKENS[LAST]}`, NX.hx, NX.y0 - 16, C.fg);
			ctx.globalAlpha = 1;
			for (let d = 0; d < D_MODEL; d++) {
				cell(
					NX.hx,
					NX.y0 + d * NX.step,
					NX.hw,
					NX.ch,
					model.out[LAST][d],
					SB,
					ha,
					1,
				);
			}
		}
		const va = show * tween(t, T.vocab, motion.enter);
		if (va > 0.003) {
			ctx.globalAlpha = va;
			arrow(NX.hw + 16, NX_MID, NX.mx - 16, NX_MID, C.dim);
			text("W_vocab", NX.mx, NX.y0 - 16, C.fg);
			text(`${D_MODEL}×${VOCAB.length}`, NX.mx + 106, NX.y0 - 16, C.dim);
			ctx.globalAlpha = 1;
			miniMatrix(NX.mx, NX.y0, W_VOCAB, NX.mcw, NX.step, SWV, va * 0.9);
			ctx.globalAlpha = va;
			const mEnd = NX.mx + VOCAB.length * NX.mcw;
			arrow(mEnd + 16, NX_MID, NX.tx - 20, NX_MID, C.dim);
			ctx.globalAlpha = 1;
		}
		// 머리 글자
		const la = show * tween(t, T.logits, motion.enter);
		ctx.globalAlpha = la;
		text("token", NX.tx, NX.y0 - 16, C.dim);
		text("logit", NX.lx, NX.y0 - 16, C.dim, SMALL, "right");
		ctx.globalAlpha = la * fade(t, T.probs);
		text("softmax", NX.bx, NX.y0 - 16, C.dim);
		ctx.globalAlpha = 1;
		const pick = tween(t, T.pick, motion.enter);
		const k = (t >= T.pick ? breathe(t, T.pick) : 0) + flash(t, T.pick);
		shown.forEach((w, r) => {
			const y = NX.rowY(r);
			const by = y + NX.rowH / 2 + 10;
			const barY = y + 11;
			const barH = 18;
			const ra = show * tween(t, T.logits + r * 0.06, motion.enter);
			if (ra <= 0.003) return;
			const hot = r === 0 && pick > 0.5;
			ctx.globalAlpha = ra;
			const word = () =>
				text(
					vocabLabel(w),
					NX.tx,
					by,
					hot ? C[HUE.pick] : C.fg,
					BODY,
					"left",
					hot ? 600 : 400,
				);
			if (hot) glow(HUE.pick, "sm", k, word);
			else word();
			text(f2(model.logits[w]), NX.lx, by, C.dim, BODY, "right");
			const g = tween(t, T.probs + 0.1 + r * 0.05, 0.9, ease.outCubic);
			if (t >= T.probs) {
				ctx.fillStyle = C.line;
				ctx.fillRect(NX.bx, barY, NX.bw, barH);
				const bw = NX.bw * model.probs[w] * g;
				if (hot && bw > 1) {
					// 화면에서 지금 봐야 할 것 하나: 고른 다음 token (초록)
					glowRect(NX.bx, barY, bw, barH, HUE.pick, "lg", k, 2);
				}
				ctx.fillStyle = hot ? C[HUE.pick] : C.dim;
				ctx.fillRect(NX.bx, barY, bw, barH);
				ctx.globalAlpha = ra * fade(t, T.probs + 0.4 + r * 0.05);
				const pctText = () =>
					text(
						pct(model.probs[w]),
						NX.px,
						by,
						hot ? C[HUE.pick] : C.dim,
						BODY,
						"right",
						hot ? 600 : 400,
					);
				if (hot) glow(HUE.pick, "sm", 1, pctText);
				else pctText();
			}
			ctx.globalAlpha = 1;
		});
		const rest = show * fade(t, T.probs + 0.8);
		if (rest > 0.003) {
			ctx.globalAlpha = rest;
			text(
				`나머지 ${VOCAB.length - TOP_K}개 합 ${pct(restP)}`,
				NX.tx,
				NX.rowY(TOP_K) + 22,
				C.dim,
			);
			ctx.globalAlpha = 1;
		}
		// 고른 token 이 문장 끝으로 날아간다. 표 글자 크기에서 prompt 글자 크기로 커진다
		const fu = tween(t, T.fly, FLY_DUR, ease.inOutCubic);
		if (t >= T.fly && fu < 1) {
			const x1 = NX.tx;
			const y1 = NX.rowY(0) + NX.rowH / 2 + 10;
			const x2 = appendX;
			// prompt 상자(높이 60) 안 글자 기준선
			const y2 = 30 + PROMPT * 0.36;
			const x = lerp(x1, x2, fu);
			const y = lerp(y1, y2, fu) - Math.sin(fu * Math.PI) * 40;
			ctx.globalAlpha = show;
			glow(HUE.pick, "md", 1, () =>
				text(
					VOCAB[top],
					x,
					y,
					C[HUE.pick],
					lerp(BODY, PROMPT, fu),
					"left",
					600,
				),
			);
			ctx.globalAlpha = 1;
		}
		// 자기회귀: 붙인 token 아래에 다시 입력한다는 표시
		const lp = show * tween(t, T.loop, motion.enter);
		if (lp > 0.003) {
			const x = appendX + textW(vocabWord, PROMPT) / 2;
			ctx.globalAlpha = lp;
			glow(HUE.path, "sm", 0.8, () =>
				text("↑", x, 96, C[HUE.path], SMALL, "center", 600),
			);
			text(
				"붙여서 다시 입력 → 다음 token 예측",
				x - 18,
				96,
				C.dim,
				SMALL,
				"right",
			);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── 07 정리 ─────────────

	const PIPE = [
		"token",
		"embedding + PE",
		"attention → FFN",
		"W_vocab · softmax",
		"다음 token",
	];
	const PIPE_KIND = [
		KIND.token,
		KIND.layer,
		KIND.layer,
		KIND.layer,
		KIND.token,
	];
	// 흐름 칩은 작은 글자보다 한 단계 크게 쓰고, 폭은 글자 폭 + 좌우 box-pad 로 내용에 맞춘다
	const PIPE_SIZE = 26;
	const pipeW = PIPE.map((s) => {
		let cols = 0;
		for (const ch of s) cols += /[가-힣]/.test(ch) ? 2 : 1;
		return cols * PIPE_SIZE * MONO_W + 2 * EDGE_X;
	});
	const PIPE_GAP = (MW - pipeW.reduce((a, b) => a + b, 0)) / (PIPE.length - 1);
	const PIPE_H = Math.round(PIPE_SIZE * 1.25) + 2 * EDGE_Y;
	// 자기회귀 고리의 아래 끝. 요약 두 칸은 그 아래 한 줄 높이 안쪽(20px)에서 시작한다. 장점 칸의 보충 줄이
	// 세 줄(RNN 풀이 포함)이라 이보다 아래에서 시작하면 장점 칸이 main 아래 끝을 넘는다
	const LOOP_Y = PIPE_H + 48;
	summaryEl.style.top = `${LOOP_Y + 20}px`;
	function drawRecap(t) {
		const show = fade(t, T.recapIn, DURATION + 1);
		if (show <= 0.003) return;
		let x = 0;
		const y = 0;
		const h = PIPE_H;
		PIPE.forEach((label, i) => {
			const a = show * tween(t, T.recapIn + i * 0.12, motion.enter);
			const w = pipeW[i];
			const hot = i === 2;
			if (a > 0.003) {
				ctx.globalAlpha = a;
				objBox(x, y, w, h, PIPE_KIND[i], hot, HUE.now, 0.6);
				ctx.textBaseline = "middle";
				text(
					label,
					x + w / 2,
					y + h / 2 + 1,
					hot ? C.accent : C.fg,
					PIPE_SIZE,
					"center",
				);
				ctx.textBaseline = "alphabetic";
				if (hot)
					text("× N", x + w / 2, y + h + 26, C.accent, SMALL, "center", 600);
				if (i > 0) arrow(x - PIPE_GAP + 6, y + h / 2, x - 6, y + h / 2, C.dim);
				ctx.globalAlpha = 1;
			}
			x += w + PIPE_GAP;
		});
		// 자기회귀 고리
		const la = show * tween(t, T.recapIn + 0.7, motion.enter);
		if (la > 0.003) {
			const x1 = MW - pipeW[PIPE.length - 1] / 2;
			const x2 = pipeW[0] / 2;
			ctx.globalAlpha = la;
			ctx.setLineDash([4, 6]);
			ctx.strokeStyle = C.dim;
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(x1, y + h + 4);
			ctx.lineTo(x1, LOOP_Y);
			ctx.lineTo(x2, LOOP_Y);
			ctx.lineTo(x2, y + h + 10);
			ctx.stroke();
			ctx.setLineDash([]);
			arrowHead(x2, y + h + 4, -Math.PI / 2, C.dim);
			text("붙여서 다시 입력", x2 + 20, LOOP_Y - 8, C.dim);
			ctx.globalAlpha = 1;
		}
	}

	// ───────────── DOM ─────────────

	const typeEnd = T.type + SENTENCE.length * motion.type;
	function updateDom(t) {
		// 입력 상자: 01 에서 타이핑, 06 에서 다시 나와 다음 token 이 붙는다
		const inFirst = t < T.transpose + motion.exit;
		if (inFirst) applyAppear(box, t, T.box, T.transpose + motion.exit);
		else applyAppear(box, t, T.nextIn, S.recap);
		const count = inFirst
			? Math.floor(clamp((t - T.type) / motion.type, 0, SENTENCE.length) + 1e-9)
			: SENTENCE.length;
		put(typed, "text", SENTENCE.slice(0, count));
		const typing = inFirst && t >= T.type && t < typeEnd + 0.6;
		// 숨긴 caret 이 자리를 차지하면 붙인 token 앞 공백이 두 칸이 된다
		put(caret, "display", typing ? "inline" : "none");
		const landed = T.fly + FLY_DUR - 0.1;
		const ap = inFirst ? 0 : tween(t, landed, 0.2);
		put(appended, "opacity", ap.toFixed(3));
		put(appended, "visibility", ap > 0 ? "inherit" : "hidden");
		put(
			appended,
			"--xk-glow-k",
			(ap * (0.5 + 0.3 * pulse(t - landed)) + flash(t, landed + 0.1)).toFixed(
				3,
			),
		);

		applyAppear(note1, t, T.itFocus, T.transpose + motion.exit);
		applyAppear(formula, t, T.formula, S.mix);
		applyAppear(cite, t, T.formula + 0.3, S.mix);
		notes5.forEach((el, i) => {
			applyAppear(el, t, T.stack + 0.2 + i * 0.25, S.next);
		});
		notes6.forEach((el, i) => {
			applyAppear(el, t, T.probs + 1 + i * 0.25, S.recap);
		});
		// 칸 제목은 그 칸의 첫 줄과 함께 나온다
		applyAppear(sumHeads[0], t, T.summary[0]);
		applyAppear(sumHeads[1], t, T.summary[2]);
		summaryRows.forEach((row, i) => {
			applyAppear(row, t, T.summary[i]);
		});
		applyAppear(note7, t, T.summary[3] + 0.6);
	}

	// ── 코드 창 ──
	function codeState(t) {
		let reveal = 0;
		for (const [ln, at] of CODE_TYPE) {
			const dur = [...CODE[ln]].length * motion.type;
			if (t >= at + dur) reveal = ln + 1;
			else if (t >= at) reveal = ln + (t - at) / dur;
		}
		let highlight = null;
		let highlightAt = null;
		for (const [ln, a, b] of CODE_HL) {
			if (t >= a && t < b) {
				highlight = ln;
				highlightAt = a;
			}
		}
		return { reveal, highlight, highlightAt };
	}

	function status(t) {
		const { index } = stepAt(STEPS, t);
		if (index === 0) {
			return [
				{ label: "tokens", value: String(N) },
				{ label: "d_model", value: String(D_MODEL) },
				{
					label: "pos",
					value: t >= T.peAdd ? "sin/cos 더함" : "-",
					tone: t >= T.peAdd ? HUE.path : undefined,
					changedAt: T.peAdd,
				},
			];
		}
		if (index === 1) {
			return [
				{ label: "head", value: "1/2" },
				{ label: "d_k", value: String(D_K) },
				{ label: "Q·K·V", value: `${N}×${D_K}` },
			];
		}
		if (index === 2) {
			return [
				{ label: "scores", value: `${N}×${N}` },
				{
					label: "mask",
					value: t >= T.mask ? `${(N * (N - 1)) / 2}칸` : "-",
				},
				{
					label: "it → animal",
					value: t >= T.softmax ? f2(itRow[TARGET]) : "-",
					tone: t >= T.softmax ? HUE.pick : undefined,
					changedAt: T.softmax,
				},
			];
		}
		if (index === 3) {
			return [
				{ label: "heads", value: "2" },
				{ label: "concat", value: String(D_MODEL) },
				{ label: "W_O", value: `${D_MODEL}×${D_MODEL}` },
			];
		}
		if (index === 4) {
			return [
				{ label: "block", value: "decoder-only × 1" },
				{ label: "FFN", value: `${D_MODEL}→${D_FF}→${D_MODEL}` },
				{ label: "norm", value: "post-norm" },
			];
		}
		if (index === 5) {
			return [
				{ label: "vocab", value: String(VOCAB.length) },
				{
					label: "next",
					value: t >= T.pick ? `${vocabWord} · ${pct(model.probs[top])}` : "-",
					tone: t >= T.pick ? HUE.pick : undefined,
					changedAt: T.pick,
				},
			];
		}
		return [
			{ label: "model", value: "decoder-only" },
			{ label: "attention", value: "O(n²)" },
		];
	}

	let lastT = 0;
	function seek(tRaw) {
		const t = clamp(Number(tRaw) || 0, 0, DURATION);
		lastT = t;
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		frame.setStatus(status(t), t);
		code.update({ ...codeState(t), t });
		log.update(t, LOG);
		updateDom(t);

		clear();
		ctx.translate(M, M);
		lastFont = "";
		ctx.textBaseline = "alphabetic";
		drawIds(t);
		drawX(t);
		drawTokens(t);
		drawDetail(t);
		drawQKV(t);
		drawTable(t);
		drawHeat3(t);
		drawWeighted(t);
		drawHeads(t);
		drawBlock(t);
		drawNext(t);
		drawRecap(t);
	}

	const fontTexts = [
		STEPS.map((s) => s.title),
		CAPTIONS.map((c) => c.html.replace(/<[^>]+>/g, "")),
		CODE,
		SUMMARY,
		NOTE1,
		NOTE5,
		NOTE6,
		NOTE7,
		LOG.map((e) => [e.title, e.detail]),
		TOKENS,
		VOCAB,
		QKV.map((c) => [c.name, c.hint]),
		PIPE,
		BLOCK_ROWS.map((r) => r[0]),
		BOXES.map((b) => b.label),
		"explain transformer Transformer prompt decoder.py forward pass Vaswani et al., 2017 · Attention Is All You Need",
		"Attention(Q, K, V) = softmax(QKT / √dk) V query: key q·k ÷ √d_k softmax 합 head 1 · 행 query · 열 key 빈칸 = mask (미래 위치)",
		"id pos E[it] + PE(7) = x E + PE head 1 · d_k = 4 · W 는 각 8×4 q_it k_animal [ ] −∞",
		"it 의 새 벡터 = Σ a_j · v_j × o_it = + … was 는 mask 로 가중치 0 head 2 주로 animal 을 본다 직전 token 을 본다",
		"o_it · head 마다 4칸 concat · 8칸 × W_O 8×8 attn(x)_it 모든 위치가 같은 계산을 한다",
		"x (9×8, embedding + PE) 다음 block 으로 × N LayerNorm: 평균 0 · 분산 1 로 맞춤 → h_was (마지막 위치)",
		"장점 한계 모든 위치가 같은 계산을 한다",
		'h_was W_vocab 8×16 token logit softmax 나머지 10개 합 % "." ↑ 붙여서 다시 입력 → 다음 token 예측',
		"tokens d_model pos sin/cos 더함 head 1/2 d_k Q·K·V scores mask 칸 it → animal heads concat W_O block FFN norm post-norm vocab next model decoder-only attention O(n²)",
		"0123456789-.,×→·%²",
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
			// player 가 고쳐도 다음 createStage 의 목록이 바뀌지 않게 복사해 넘긴다
			cues: CUES.map((cue) => ({ ...cue })),
			seek,
			ready,
		},
		readingStretch(CAPTIONS, DURATION),
	);
}
