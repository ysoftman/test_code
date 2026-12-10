/*
 * Backpropagation 편의 시각표 · 자막 · 코드 · 로그 · 계산 줄 (DOM 없음).
 *
 * 화면에 나오는 숫자는 전부 model.js 의 계산 결과(M)에서 만든다. 여기에 숫자를 따로 적지 않는다.
 * 자막 안의 숫자도 M 에서 만든다. stage.js 는 이 파일의 값을 조회해 그리기만 한다.
 *
 * 사실의 출처
 * - backpropagation 은 gradient 를 구하는 방법이고 학습(weight 고치기)은 gradient descent 같은 다른 알고리즘이 한다:
 *   Goodfellow, Bengio, Courville, "Deep Learning" (2016) 6.5 "back-propagation refers only to the method for
 *   computing the gradient, while another algorithm, such as stochastic gradient descent, is used to perform
 *   learning using this gradient."
 * - forward · backward 두 번의 pass, 식 (1)~(8): Rumelhart, Hinton, Williams, Nature 323, 533–536 (1986)
 *   "the partial derivatives of the error with respect to each weight are computed in two passes."
 * - chain rule: Deep Learning 6.5.2 식 (6.44) dz/dx = dz/dy · dy/dx. "Back-propagation is an algorithm that
 *   computes the chain rule, with a specific order of operations that is highly efficient."
 * - 이미 구한 gradient 를 다시 쓴다: Deep Learning 6.5.3 (되풀이되는 subexpression), 6.5.6 "back-propagation as a
 *   table-filling algorithm that takes advantage of storing intermediate results". 계산량은 graph 의 edge 수에
 *   비례한다 (6.5.3 "scales linearly with the number of edges in G").
 * - 미분은 입력을 조금 바꿨을 때 출력이 변하는 비율이다: Deep Learning 4.3 "it specifies how to scale a small
 *   change in the input to obtain the corresponding change in the output: f(x + ε) ≈ f(x) + εf'(x)".
 * - gradient descent: Deep Learning 4.3 "We can thus reduce f(x) by moving x in small steps with the opposite
 *   sign of the derivative", 식 (4.5) x' = x − ε∇f(x), ε 는 learning rate. Rumelhart 식 (8) Δw = −ε ∂E/∂w.
 * - PyTorch autograd (2.15 문서): Tensor.backward "Computes the gradient of current tensor wrt graph leaves.
 *   The graph is differentiated using the chain rule. … This function accumulates gradients in the leaves - you
 *   might need to zero .grad attributes or set them to None before calling it." autograd tutorial "autograd keeps a
 *   record of data (tensors) & all executed operations … in a directed acyclic graph (DAG)".
 *   update 를 torch.no_grad() 안에서 하고 .grad 를 None 으로 되돌리는 쓰임은 PyTorch tutorial
 *   "Learning PyTorch with Examples" 의 autograd 예제와 같다.
 * - cnn 의 kernel 도 같은 방법으로 학습한다: Deep Learning 9.1 "the kernel is usually a multidimensional array of
 *   parameters that are adapted by the learning algorithm", 9.5 "To train the network, we need to compute the
 *   derivatives with respect to the weights in the kernel." LeCun et al., "Backpropagation Applied to
 *   Handwritten Zip Code Recognition", Neural Computation 1, 541–551 (1989).
 * - 실제 학습은 작은 무작위 weight 에서 시작한다: Rumelhart 1986 "To break symmetry we start with small random
 *   weights." mini-batch 의 gradient 평균: Deep Learning 5.9 식 (5.98).
 */
import {
	buildModel,
	f1,
	f3,
	LR,
	N_STEPS,
	NUDGE,
	paren,
	TARGET,
	W0,
	X,
} from "./model.js";

export const M = buildModel();
const H0 = M.hist[0];
const H1 = M.hist[1];
const HN = M.hist[N_STEPS];

// ───────── 단계 ─────────

export const S = {
	forward: 14.5,
	chain: 31.5,
	backward: 51,
	update: 68.5,
	recap: 87,
};
export const DURATION = 98.5;

// poster: 그 단계의 내용이 다 나오고 자막 핵심어의 강조색 전환이 끝난 시각
export const STEPS = [
	{
		id: "network",
		label: "01",
		title: "신경망과 weight",
		start: 0,
		end: S.forward,
		poster: 13.6,
	},
	{
		id: "forward",
		label: "02",
		title: "Forward pass 와 loss",
		start: S.forward,
		end: S.chain,
		poster: 30.6,
	},
	{
		id: "chain",
		label: "03",
		title: "Chain rule",
		start: S.chain,
		end: S.backward,
		poster: 50.2,
	},
	{
		id: "backward",
		label: "04",
		title: "Backward pass",
		start: S.backward,
		end: S.update,
		poster: 67.6,
	},
	{
		id: "update",
		label: "05",
		title: "Gradient descent",
		start: S.update,
		end: S.recap,
		poster: 86.4,
	},
	{
		id: "recap",
		label: "06",
		title: "정리",
		start: S.recap,
		end: DURATION,
		poster: 97.6,
	},
];

// ───────── 시각표 (초) ─────────

const FLY = 0.8; // 점이 edge 하나를 지나는 시간
export const T = {
	// 01: 그림이 차례로 나타난다
	nodes: 0.3,
	edges: 0.7,
	chips: 1.2,
	chipGap: 0.12,
	legend: 1.9,
	defs: 2.3,
	// side 는 코드 첫 줄이 쳐지기 시작할 때 나타난다
	sideIn: 0.8,
	chipsFocus: 4.6,
	// requires_grad=True 두 줄이 다 쳐진 뒤, 그 줄이 켜지고 로그 첫 항목이 나온다
	reqGrad: 6.3,
	goal: 9.8,
	// 02: forward. *go 는 점이 떠나는 시각, 그 뒤 FLY 초에 값이 나온다
	h1go: S.forward + 0.5,
	h2go: S.forward + 2.3,
	sigmoid: S.forward + 4,
	ygo: S.forward + 8.8,
	lgo: S.forward + 12.8,
	chart: S.forward + 14,
	// 03: w5 하나의 gradient
	slots: S.chain + 0.3,
	nudge: [S.chain + 1.2, S.chain + 1.9, S.chain + 2.7],
	// 바꾸는 폭을 줄이면 비율이 gradient 에 가까워진다는 줄
	nudgeNote: S.chain + 3.3,
	chainLine: S.chain + 5.3,
	pathGo: S.chain + 5.9,
	gy: S.chain + 10.8,
	local: S.chain + 12.7,
	g5line: S.chain + 15.3,
	g5: S.chain + 15.9,
	// 04: 나머지 gradient
	g6: S.backward + 0.5,
	ghGo: S.backward + 2,
	w1line: S.backward + 5.3,
	g1go: S.backward + 6.6,
	g2: S.backward + 10.9,
	g3: S.backward + 11.9,
	g4: S.backward + 12.5,
	all: S.backward + 13.6,
	// 05: update 와 되풀이
	rule: S.update + 0.3,
	calc5: S.update + 1.5,
	upd5: S.update + 2.2,
	updRest: S.update + 5.3,
	updGap: 0.15,
	gradClear: S.update + 6.4,
	re: S.update + 6.8,
	back1: S.update + 11.4,
	loop0: S.update + 12.3,
	loopGap: 0.5,
	// 06
	recapIn: S.recap + 0.3,
	recapGap: 0.45,
	recapRows: S.recap + 2.4,
	recapRows2: S.recap + 6.3,
	recapNotes: S.recap + 8.3,
};
export const FLY_DUR = FLY;
// 값이 나오는 시각 (점이 닿는 때)
T.h1 = T.h1go + FLY;
T.h2 = T.h2go + FLY;
T.y = T.ygo + FLY;
T.l = T.lgo + 0.6;
T.pathMid = T.pathGo + FLY;
T.gh = T.ghGo + FLY;
T.g1 = T.g1go + 0.7;
// 05 의 두 번째 forward: 입력 → hidden → 출력 → loss
T.reH = T.re + 0.6;
T.reY = T.reH + 0.6;
T.reL = T.reY + 0.4;
// 되풀이: i 번째(1 … N_STEPS − 1) tick 에 update 를 i + 1 번 한 상태(hist[i + 1])를 통째로 보인다
export const tickAt = (i) => T.loop0 + (i - 1) * T.loopGap;
T.loopEnd = tickAt(N_STEPS - 1);
// 마지막 step 이 나오는 그때 loss 상자 · 그래프의 점 · 계산 줄 · 상태 줄 · 로그가 함께 green 이 된다
T.done = T.loopEnd;

// weight i (0 … 5) 가 처음 update 되는 시각. w5 를 먼저 보이고 나머지를 w6, w1 … w4 순으로 고친다
const UPDATE_ORDER = [5, 0, 1, 2, 3];
export const firstUpdateAt = (i) =>
	i === 4 ? T.upd5 : T.updRest + UPDATE_ORDER.indexOf(i) * T.updGap;
// weight i 의 gradient 가 처음 나오는 시각
export const GRAD_AT = [T.g1, T.g2, T.g3, T.g4, T.g5, T.g6];

// ───────── 화면 상태: 시각 → 보이는 값 ─────────
// 돌려주는 step 은 hist 의 index 다 (update 를 몇 번 한 상태인가). at 은 그 값이 화면에 나온 시각(반짝임용)

// 되풀이 구간에서 통째로 보이는 상태의 index 와 그 상태가 된 시각. 아직 되풀이 전이면 null
function loopState(t) {
	if (t < T.loop0) return null;
	const i = Math.min(
		N_STEPS - 1,
		Math.floor((t - T.loop0) / T.loopGap + 1e-9) + 1,
	);
	return { step: i + 1, at: tickAt(i) };
}

// update 를 마친 횟수 (상태 줄 · 그래프)
export function stepsDone(t) {
	const loop = loopState(t);
	if (loop) return loop.step;
	return t >= T.updRest + (UPDATE_ORDER.length - 1) * T.updGap ? 1 : 0;
}

export function weightAt(i, t) {
	const loop = loopState(t);
	if (loop) return { v: M.hist[loop.step].w[i], ...loop };
	const at = firstUpdateAt(i);
	if (t >= at) return { v: H1.w[i], step: 1, at };
	return { v: H0.w[i], step: 0, at: Number.NaN };
}

// forward 값. id: h1 · h2 · y · L. 아직 계산 전이면 v 가 null 이다
const VALUE_AT = {
	h1: [T.h1, T.reH, (s) => s.h[0]],
	h2: [T.h2, T.reH, (s) => s.h[1]],
	y: [T.y, T.reY, (s) => s.y],
	L: [T.l, T.reL, (s) => s.loss],
};
export function valueAt(id, t) {
	const [first, second, pick] = VALUE_AT[id];
	const loop = loopState(t);
	if (loop) return { v: pick(M.hist[loop.step]), ...loop };
	if (t >= second) return { v: pick(H1), step: 1, at: second };
	if (t >= first) return { v: pick(H0), step: 0, at: first };
	return { v: null, step: 0, at: Number.NaN };
}

// weight 의 gradient. shown 이 false 면 줄을 그리지 않고, v 가 null 이면 아직 구하지 않은 자리("?")다
export function gradAt(i, t) {
	const loop = loopState(t);
	if (loop) return { shown: true, v: M.hist[loop.step].g[i], ...loop };
	if (t >= T.back1) return { shown: true, v: H1.g[i], step: 1, at: T.back1 };
	// update 뒤에는 .grad 를 None 으로 되돌린다 (코드 창의 마지막 줄)
	if (t >= T.gradClear)
		return { shown: true, v: null, step: 1, at: Number.NaN };
	if (t >= GRAD_AT[i])
		return { shown: true, v: H0.g[i], step: 0, at: GRAD_AT[i] };
	return { shown: t >= T.slots, v: null, step: 0, at: Number.NaN };
}

// node 의 gradient (∂L/∂y, ∂L/∂h1, ∂L/∂h2). 구하기 전과 되돌린 뒤에는 보이지 않는다
const NODE_GRAD = {
	y: [T.gy, (s) => s.gy],
	h1: [T.gh, (s) => s.gh[0]],
	h2: [T.gh, (s) => s.gh[1]],
};
export function nodeGradAt(id, t) {
	const [first, pick] = NODE_GRAD[id];
	const loop = loopState(t);
	if (loop) return { v: pick(M.hist[loop.step]), ...loop };
	if (t >= T.back1) return { v: pick(H1), step: 1, at: T.back1 };
	if (t >= T.gradClear) return { v: null, step: 1, at: Number.NaN };
	if (t >= first) return { v: pick(H0), step: 0, at: first };
	return { v: null, step: 0, at: Number.NaN };
}

// loss 그래프에 찍힌 점: [{ step, loss, at }]
export const CHART_POINTS = M.hist.map((s, k) => ({
	step: k,
	loss: s.loss,
	at: k === 0 ? T.chart : k === 1 ? T.reL : tickAt(k - 1),
}));

// ───────── 자막 ─────────
// 자막 상자는 main 과 같은 폭이다. 두 줄을 넘지 않게 쓰고, 두 줄이 되는 자막은 <br /> 로 끊을 자리를 정한다
// (띄어 쓴 조사가 줄 맨 앞으로 넘어가지 않게). 예시에서 나온 숫자는 "이 예시" 라고 밝힌다.
// 강조색: blue 입력 · 주어진 값 · forward, cyan gradient 와 backward 경로, red loss(줄여야 할 비용),
// green 고친 결과 · 끝까지 줄어든 loss(T.done 부터), 주황(class 없음) 지금 보는 것

const arrow = (a, b) => `${a} → ${b}`;
// weight 자막을 두 문장으로 나누는 시각. 뒤 문장(cnn 편의 kernel)에 맞춰 따로 강조되는 그림이 없어
// 원래 구간(T.chipsFocus … T.goal, 5.2초)을 앞 문장의 글자 비율(20 : 48)로 나눴다
const CNN_AT = T.chipsFocus + 1.5;
export const CAPTIONS = [
	{
		start: 0,
		end: T.chipsFocus,
		html: '신경망은 <em class="blue">입력</em>에 weight 를 곱하고 더한 뒤<br />sigmoid 를 거쳐 출력 y 를 낸다',
	},
	{
		start: T.chipsFocus,
		end: CNN_AT,
		html: `<em>weight</em> ${W0.length}개가 학습으로 정해지는 값이다`,
	},
	{
		start: CNN_AT,
		end: T.goal,
		html: "cnn(Convolutional Neural Network) 편의<br />kernel 값도 weight 다",
	},
	{
		start: T.goal,
		end: S.forward,
		html: '학습은 y 가 <em class="blue">정답 t</em> 에 가까워지도록 weight 를 고친다',
	},
	{
		start: S.forward,
		end: T.sigmoid,
		html: '<em class="blue">forward pass</em>: 입력에서 출력 쪽으로 차례로 계산한다',
	},
	{
		start: T.sigmoid,
		end: T.ygo - 0.3,
		html: "hidden node 는 곱해 더한 값을 <em>sigmoid</em> 에 넣는다<br />결과는 0 과 1 사이다",
	},
	{
		start: T.ygo - 0.3,
		end: T.lgo - 0.3,
		html: `출력 y 는 h1, h2 에 weight 를 곱해 더한다<br />이 예시에서 <em>${f3(H0.y)}</em>`,
	},
	{
		start: T.lgo - 0.3,
		end: S.chain,
		html: '<em class="red">loss</em> 는 y 가 정답 t 에서 얼마나 먼지 잰 값이다<br />작을수록 좋다',
	},
	{
		start: S.chain,
		end: T.chainLine - 0.3,
		html: 'w5 를 조금 늘려 loss 가 변하는 비율을 본다<br />아주 작게 바꿀 때의 비율이 <em class="cyan">gradient</em> 다',
	},
	{
		start: T.chainLine - 0.3,
		end: T.gy - 0.3,
		html: "w5 는 y 를 바꾸고 y 는 L 을 바꾼다<br /><em>chain rule</em> 은 두 비율을 곱한다",
	},
	{
		start: T.gy - 0.3,
		end: T.g5line - 0.3,
		html: '∂L/∂y 는 <em class="cyan">loss 쪽에서 내려온 gradient</em>,<br />∂y/∂w5 는 지역 미분이다',
	},
	{
		start: T.g5line - 0.3,
		end: S.backward,
		html: `둘을 곱하면 w5 의 gradient 다. 이 예시에서 <em class="cyan">${f3(H0.g[4])}</em>`,
	},
	{
		start: S.backward,
		end: T.w1line - 0.3,
		html: '같은 계산을 출력에서 입력 쪽으로 이어 간다:<br /><em class="cyan">backward pass</em>',
	},
	{
		start: T.w1line - 0.3,
		end: T.g2 - 0.4,
		html: 'h1 의 gradient 에 sigmoid 의 미분과 x1 을 곱하면<br /><em class="cyan">w1 의 gradient</em> 다',
	},
	{
		start: T.g2 - 0.4,
		end: S.update,
		html: '이미 구한 gradient 를 다시 쓰므로 한 번 훑으면<br /><em class="cyan">모든 weight 의 gradient</em> 가 나온다',
	},
	{
		start: S.update,
		end: T.updRest - 0.3,
		html: "gradient 의 반대 방향으로 조금 옮긴다:<br /><em>w ← w − lr × gradient</em> (lr: learning rate)",
	},
	{
		start: T.updRest - 0.3,
		end: T.reL - 0.3,
		html: `weight ${W0.length}개를 모두 고치고 다시 <em class="blue">forward</em> 한다`,
	},
	{
		start: T.reL - 0.3,
		end: T.back1 - 0.3,
		html: `이 예시의 loss 는 <em class="red">${arrow(f3(H0.loss), f3(H1.loss))}</em> 으로 줄어든다`,
	},
	{
		start: T.back1 - 0.3,
		end: T.loopEnd - 0.3,
		html: "<em>forward → backward → update</em> 를 되풀이한다",
	},
	{
		// 마지막 loss 는 그래프가 마지막 step 에 닿을 때 말한다 (자막이 그림보다 앞서지 않게)
		start: T.loopEnd - 0.3,
		end: S.recap,
		html: `이 예시에서 ${N_STEPS}번 뒤 loss 는 <em class="green">${f3(HN.loss)}</em>`,
	},
	{
		start: S.recap,
		end: S.recap + 6,
		html: '<em class="cyan">backpropagation</em> 은 gradient 를 구하고,<br /><em class="green">gradient descent</em> 는 그 값으로 weight 를 고친다',
	},
	{
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 자막이 남게 한다
		start: S.recap + 6,
		end: DURATION + 1,
		html: "PyTorch 는 <em>loss.backward()</em> 한 줄로 이 계산을 한다<br />cnn 의 kernel 도 이렇게 학습한다",
	},
];

// ───────── 코드 창 ─────────
// 실제로 실행해 화면의 숫자와 같은 값이 나오는지 확인한 PyTorch 코드다 (PyTorch 2.15.0, float32 기본값).
// update 를 torch.no_grad() 안에서 하고 .grad 를 None 으로 되돌리는 쓰임은 PyTorch tutorial 의 autograd 예제와 같다
const py = (v) => String(v).replace("−", "-");
export const CODE = [
	"import torch",
	`x = torch.tensor([${X.map((v) => py(f1(v))).join(", ")}])`,
	`t = torch.tensor(${py(f1(TARGET))})`,
	`W1 = torch.tensor([[${py(f1(W0[0]))}, ${py(f1(W0[1]))}],`,
	`                   [${py(f1(W0[2]))}, ${py(f1(W0[3]))}]],`,
	"                  requires_grad=True)",
	`W2 = torch.tensor([${py(f1(W0[4]))}, ${py(f1(W0[5]))}],`,
	"                  requires_grad=True)",
	`lr = ${LR}`,
	`for step in range(${N_STEPS}):`,
	"    h = torch.sigmoid(W1 @ x)",
	"    y = W2 @ h",
	"    loss = 0.5 * (y - t) ** 2",
	"    loss.backward()",
	"    with torch.no_grad():",
	"        W1 -= lr * W1.grad",
	"        W2 -= lr * W2.grad",
	"    W1.grad = W2.grad = None",
];
export const LINE = {
	reqW1: 5,
	reqW2: 7,
	loop: 9,
	h: 10,
	y: 11,
	loss: 12,
	backward: 13,
	noGrad: 14,
	updW1: 15,
	updW2: 16,
	clear: 17,
};
// 코드 줄이 쳐지는 묶음: [첫 줄, 끝 줄(포함 안 함), 시작 시각]. 장면이 그 코드를 쓰기 전에 묶음째로 나온다
export const CODE_GROUPS = [
	[0, LINE.loop, T.sideIn],
	[LINE.loop, LINE.backward, S.forward + 0.1],
	// loss.backward() 는 chain rule 을 시작할 때 나온다 (그 앞의 w5 를 늘려 보는 실험은 backward 가 하는 일이 아니다)
	[LINE.backward, LINE.noGrad, T.chainLine - 0.5],
	[LINE.noGrad, CODE.length, S.update + 0.1],
];
// 강조 줄: [시작 시각, 줄 목록]. null 은 강조 없음
export const CODE_MARKS = [
	[T.reqGrad, [LINE.reqW1, LINE.reqW2]],
	[T.goal, null],
	[T.h1go, [LINE.h]],
	[T.ygo, [LINE.y]],
	[T.lgo, [LINE.loss]],
	[S.chain, null],
	[T.chainLine, [LINE.backward]],
	[T.calc5, [LINE.updW1, LINE.updW2]],
	[T.gradClear, [LINE.clear]],
	[T.re, [LINE.h, LINE.y, LINE.loss]],
	[T.back1, [LINE.backward]],
	[T.loop0, [LINE.loop]],
	[T.done, null],
	[S.recap + 6, [LINE.backward]],
];

// 코드 타이핑: CODE_EVENTS[i] 는 줄 i 가 쳐지는 구간이다
const TYPE = 0.02; // 글자 하나를 치는 시간 (초)
const TYPE_GAP = 0.06; // 줄 사이
export const CODE_EVENTS = [];
for (const [from, to, at] of CODE_GROUPS) {
	let clock = at;
	for (let i = from; i < to; i++) {
		const dur = Math.max(1, [...CODE[i]].length) * TYPE;
		CODE_EVENTS.push({ start: clock, end: clock + dur });
		clock += dur + TYPE_GAP;
	}
}
// 시각 → createCodePane 의 reveal (다 쳐진 줄 수 + 치는 중인 줄의 진행도)
export function revealAt(t) {
	let reveal = 0;
	for (let i = 0; i < CODE_EVENTS.length; i++) {
		const ev = CODE_EVENTS[i];
		if (t >= ev.end) {
			reveal = i + 1;
			continue;
		}
		if (t >= ev.start) reveal = i + (t - ev.start) / (ev.end - ev.start);
		break;
	}
	return reveal;
}
// 강조는 그 줄이 다 쳐진 뒤에 켠다
export const MARKS = CODE_MARKS.map(([at, lines]) => [
	lines ? Math.max(at, ...lines.map((i) => CODE_EVENTS[i].end)) : at,
	lines,
]);
export const MARK_TIMES = MARKS.filter(([, lines]) => lines).map(([at]) => at);
export function markAt(t) {
	let lines = null;
	for (const [at, l] of MARKS) if (t >= at) lines = l;
	return lines;
}

// ───────── 로그 ─────────

const list = (values) => `[${values.map(f3).join(", ")}]`;
// update 를 n 번 마친 뒤 (로그 제목 · 05 의 계산 줄)
const after = (n) => `update ${n}번 뒤`;
export const LOG_ENTRIES = [
	{
		// PyTorch autograd tutorial: "We create two tensors a and b with requires_grad=True. This signals to
		// autograd that every operation on them should be tracked."
		t: T.reqGrad,
		title: "requires_grad=True",
		detail: "W1, W2 가 쓰인 계산을 기록한다",
	},
	{
		t: T.h2,
		title: "h = sigmoid(W1 @ x)",
		detail: `h = ${list(H0.h)}`,
	},
	{ t: T.y, title: "y = W2 @ h", detail: `y = ${f3(H0.y)}` },
	{
		t: T.l,
		title: "loss = 0.5 * (y - t) ** 2",
		detail: `loss = ${f3(H0.loss)}`,
		tone: "red",
	},
	{
		t: T.g5,
		title: "∂L/∂w5 = ∂L/∂y × h1",
		detail: `${f3(H0.gy)} × ${f3(H0.h[0])} = ${f3(H0.g[4])}`,
		tone: "cyan",
	},
	{
		t: T.all,
		title: "loss.backward()",
		detail: `W2.grad = ${list(H0.g.slice(4))}`,
		tone: "cyan",
	},
	{
		t: T.all + 0.8,
		title: "W1.grad",
		detail: `[${list(H0.g.slice(0, 2))}, ${list(H0.g.slice(2, 4))}]`,
		tone: "cyan",
	},
	{
		t: T.updRest,
		title: "W2 -= lr * W2.grad",
		detail: `W2 = ${list(H1.w.slice(4))}`,
		tone: "green",
	},
	// 여기부터는 update 를 마친 횟수로 적는다. 코드의 step 변수는 0 … 9 이고, update 를 10번 마친 뒤의 값은
	// loop 가 끝난 뒤 forward 를 한 번 더 해야 나온다. loss 는 끝까지 줄어든 마지막 항목만 green 이다
	{
		t: T.reL,
		title: after(1),
		detail: `loss ${arrow(f3(H0.loss), f3(H1.loss))}`,
		tone: "red",
	},
	{
		t: tickAt(4),
		title: after(5),
		detail: `loss ${f3(M.hist[5].loss)} · y ${f3(M.hist[5].y)}`,
		tone: "red",
	},
	{
		t: T.loopEnd,
		title: after(N_STEPS),
		detail: `loss ${f3(HN.loss)} · y ${f3(HN.y)}`,
		tone: "green",
	},
];

// ───────── 계산 줄 (main 아래) ─────────
// 묶음: { start, end, lines: [{ at, html, at2?, html2?, cls?, pre?, pastAt? }] }. 줄은 at 에 나타나고, at2 가 있으면
// 뒷부분(html2, 보통 "= 결과")이 그때 붙는다. pre 는 pastAt 에 줄 앞에 붙는 접두다 (그때 줄도 흐려진다).
// 묶음은 end 에 함께 사라진다. 숫자는 M 에서 만든다

const k = (s) => `<span class="bp-k">${s}</span>`; // 보조 (dim)
const cy = (s) => `<span class="bp-cy xk-glow">${s}</span>`; // gradient
const re = (s) => `<span class="bp-re xk-glow">${s}</span>`; // loss
const gr = (s) => `<span class="bp-gr xk-glow">${s}</span>`; // 고친 결과
const tag = (s) => `<span class="bp-tag">${s}</span>`; // 줄 끝의 작은 설명
const ghost = (s) => `<span class="bp-ghost">${s}</span>`; // 보이지 않는 자리 채움
const sig = '<span class="bp-sig">σ</span>';
const x0 = f1(X[0]);
const x1 = f1(X[1]);
const tt = f1(TARGET);
const w = W0.map((v) => f1(v));
const nudged = f3(M.nudgeLoss);
// 화면에 적힌 두 loss 의 차와 그 비율 (적힌 값끼리 계산해서 보인다. loss 는 양수라 Number 로 읽을 수 있다)
const nudgeDiff = Number(nudged) - Number(f3(H0.loss));
const nudgeRatio = Number(nudgeDiff.toFixed(3)) / NUDGE;

export const STRIPS = [
	{
		// 01: 이 신경망의 식
		start: T.defs,
		end: S.forward,
		lines: [
			{
				at: T.defs,
				html: `h1 = ${sig}(w1·x1 + w2·x2)`,
				right: `${sig}(z) = 1 / (1 + e<sup>−z</sup>)${tag("sigmoid")}`,
			},
			{
				at: T.defs + 0.25,
				html: `h2 = ${sig}(w3·x1 + w4·x2)`,
				right: `L = 0.5 × (y − t)²${tag("loss")}`,
			},
			{ at: T.defs + 0.5, html: "y  = w5·h1 + w6·h2" },
			{
				at: T.defs + 0.9,
				cls: "bp-small",
				html: "출력 y 는 activation function 없이 더하기만 한다",
			},
		],
	},
	{
		// 02: 숫자를 넣어 계산한다
		start: T.h1go,
		end: S.chain,
		lines: [
			{
				at: T.h1go,
				html: `h1 = ${sig}(${w[0]}×${x0} + ${paren(w[1])}×${x1}) = ${sig}(${f3(H0.z[0])})`,
				at2: T.h1,
				html2: ` = ${f3(H0.h[0])}`,
			},
			{
				at: T.h2go,
				html: `h2 = ${sig}(${w[2]}×${x0} + ${paren(w[3])}×${x1}) = ${sig}(${f3(H0.z[1])})`,
				at2: T.h2,
				html2: ` = ${f3(H0.h[1])}`,
			},
			{
				at: T.ygo,
				html: `y  = ${w[4]}×${f3(H0.h[0])} + ${paren(w[5])}×${f3(H0.h[1])}`,
				at2: T.y,
				html2: ` = ${f3(H0.y)}`,
			},
			{
				at: T.lgo,
				html: `L  = 0.5 × (${f3(H0.y)} − ${tt})²`,
				at2: T.l,
				html2: ` = ${re(f3(H0.loss))}`,
			},
		],
	},
	{
		// 03 앞: gradient 의 뜻. w5 만 조금 늘려 loss 를 다시 계산해 본다
		start: T.nudge[0],
		end: T.chainLine - 0.3,
		lines: [
			{
				at: T.nudge[0],
				html: `w5 = ${f1(W0[4])}  ${k("일 때")} L = ${f3(H0.loss)}`,
			},
			{
				at: T.nudge[1],
				html: `w5 = ${(W0[4] + NUDGE).toFixed(2)} ${k("일 때")} L = ${nudged}`,
			},
			{
				at: T.nudge[2],
				html: `${k("L 의 변화 ÷ w5 의 변화 =")} ${f3(nudgeDiff)} ÷ ${NUDGE} ≈ ${f1(nudgeRatio)}`,
			},
			{
				// 0.01 만큼 바꾼 비율은 −0.4956 이고, 폭을 줄일수록 gradient(−0.4981)에 가까워진다
				at: T.nudgeNote,
				cls: "bp-small",
				html: `더 작게 바꿀수록 ${f3(H0.g[4])} 에 가까워진다`,
			},
		],
	},
	{
		// 03 뒤: chain rule 로 같은 값을 구한다
		start: T.chainLine,
		end: S.backward,
		lines: [
			{ at: T.chainLine, html: `∂L/∂w5 = ${cy("∂L/∂y")} × ∂y/∂w5` },
			{
				at: T.gy,
				html: `${cy("∂L/∂y")}  = y − t = ${cy(f3(H0.gy))}${tag("loss 쪽에서 내려온 gradient")}`,
			},
			{
				at: T.local,
				html: `∂y/∂w5 = h1 = ${f3(H0.h[0])}${tag("지역 미분 (y = w5·h1 + w6·h2)")}`,
			},
			{
				at: T.g5line,
				html: `∂L/∂w5 = ${cy(f3(H0.gy))} × ${f3(H0.h[0])}`,
				at2: T.g5,
				html2: ` = ${cy(f3(H0.g[4]))}`,
			},
		],
	},
	{
		// 04: 같은 곱셈을 입력 쪽으로 이어 간다
		start: T.g6 - 0.2,
		end: S.update,
		lines: [
			{
				at: T.g6 - 0.2,
				html: `∂L/∂w6 = ${cy("∂L/∂y")} × h2 = ${cy(f3(H0.gy))} × ${f3(H0.h[1])}`,
				at2: T.g6,
				html2: ` = ${cy(f3(H0.g[5]))}`,
			},
			{
				at: T.ghGo,
				html: `${cy("∂L/∂h1")} = ${cy("∂L/∂y")} × w5 = ${cy(f3(H0.gy))} × ${w[4]}`,
				at2: T.gh,
				html2: ` = ${cy(f3(H0.gh[0]))}`,
			},
			{
				at: T.w1line,
				html: `∂L/∂w1 = ${cy("∂L/∂h1")} × h1(1 − h1) × x1`,
			},
			{
				at: T.g1go,
				html: `${ghost("∂L/∂w1")} = ${cy(f3(H0.gh[0]))} × (${f3(H0.h[0])} × ${f3(1 - Number(f3(H0.h[0])))}) × ${x0}`,
				at2: T.g1,
				html2: ` = ${cy(f3(H0.g[0]))}`,
			},
		],
	},
	{
		// 05: update. 마지막 줄은 되풀이하는 동안 step 마다 바뀐다 (stage.js 가 loopLine 으로 채운다)
		start: T.rule,
		end: S.recap + 1,
		lines: [
			{
				at: T.rule,
				html: `w ← w − lr × ${cy("∂L/∂w")}${tag(`lr = ${LR} (learning rate)`)}`,
			},
			{
				at: T.calc5,
				// 되풀이가 시작되면(pastAt) 접두가 붙고 줄이 흐려진다: chip 의 w5 는 계속 바뀌고 이 줄은 첫 update 의 계산이다
				pre: `${k("첫 update:")} `,
				pastAt: T.loop0,
				html: `w5 = ${w[4]} − ${LR} × ${paren(f3(H0.g[4]))}`,
				at2: T.upd5,
				html2: ` = ${gr(f3(H1.w[4]))}`,
			},
			{ at: T.reL, html: "", loop: true },
		],
	},
];

// 05 의 마지막 계산 줄: update 를 step 번 한 뒤의 y 와 L.
// L 의 색은 loss 상자 · 상태 줄 · 그래프의 점과 같다: 줄이는 동안 red, 끝까지 줄어든 뒤(step = N_STEPS)에 green
export function loopLine(step) {
	const s = M.hist[step];
	const paint = step === N_STEPS ? gr : re;
	return `${k(`${after(step)}:`)} y = ${f3(s.y)}  L = ${paint(f3(s.loss))}${tag(`정답 t = ${tt}`)}`;
}

// ───────── 상태 줄 ─────────

export function statusAt(t) {
	if (t < S.forward) {
		return [
			{ label: "network", value: "2 → 2 → 1" },
			{ label: "weight", value: `${W0.length}개` },
			{ label: "t", value: tt, tone: "blue" },
		];
	}
	const y = valueAt("y", t);
	const loss = valueAt("L", t);
	if (t < S.chain) {
		return [
			{ label: "pass", value: "forward", tone: "blue" },
			{ label: "y", value: y.v == null ? "?" : f3(y.v), changedAt: y.at },
			{ label: "t", value: tt },
			{
				label: "loss",
				value: loss.v == null ? "?" : f3(loss.v),
				tone: loss.v == null ? undefined : "red",
				changedAt: loss.at,
			},
		];
	}
	if (t < S.update) {
		const times = GRAD_AT.filter((at) => t >= at).sort((a, b) => a - b);
		// w5 를 늘려 loss 를 다시 재는 동안은 forward 도 backward 도 아니다. chain rule 을 시작할 때 backward 가 된다
		const pass =
			t < T.chainLine
				? { label: "pass", value: "—" }
				: {
						label: "pass",
						value: "backward",
						tone: "cyan",
						changedAt: T.chainLine,
					};
		return [
			pass,
			{
				label: "gradient",
				value: `${times.length}/${W0.length}`,
				tone: "cyan",
				changedAt: times,
			},
			{ label: "loss", value: f3(loss.v) },
		];
	}
	const step = stepsDone(t);
	const done = t >= T.loopEnd;
	return [
		{
			// update 를 마친 횟수
			label: "update",
			value: `${step}/${N_STEPS}`,
			tone: "accent",
			changedAt: CHART_POINTS.slice(1).map((p) => p.at),
		},
		{ label: "lr", value: String(LR) },
		{ label: "y", value: f3(y.v), changedAt: y.at },
		{
			label: "loss",
			value: f3(loss.v),
			tone: done ? "green" : "red",
			changedAt: loss.at,
		},
	];
}

// ───────── 그림의 글자 ─────────

export const TEXT = {
	heads: { x: "입력", h: "hidden", y: "출력", l: "loss", t: "정답" },
	// 오른쪽 위의 설명 (예시의 조건)
	legend: [
		"처음 weight 는 예시 값이다",
		"bias 는 생략했다",
		"값은 소수 셋째 자리까지 적는다",
	],
	grad: "grad",
	unknown: "?",
	chart: "loss",
	// 가로축: update 를 마친 횟수
	chartStep: "update",
};

// 06 정리. loop: 되풀이하는 네 일, rows: 용어와 한 줄 설명, notes: 예시의 조건과 실제 학습의 차이
export const RECAP = {
	loop: [
		{ name: "forward", text: "출력 y 를 계산한다", tone: "blue" },
		{ name: "loss", text: "정답 t 와 비교한다", tone: "red" },
		{ name: "backward", text: "gradient 를 구한다", tone: "cyan" },
		{ name: "update", text: "weight 를 고친다", tone: "green" },
	],
	again: "되풀이",
	rows: [
		{
			term: "backpropagation",
			tone: "cyan",
			text: "chain rule 로 모든 weight 의 gradient 를 backward 한 번에 구한다",
		},
		{
			term: "gradient descent",
			tone: "green",
			text: "w ← w − lr × gradient. loss 가 줄어드는 쪽으로 조금씩 옮긴다",
		},
		{
			term: "autograd",
			tone: "accent",
			text: "PyTorch 는 계산을 기록해 두었다가 loss.backward() 에서 거꾸로 따라간다",
		},
		{
			term: "cnn kernel",
			tone: "blue",
			text: "kernel 값도 weight 다. 실제로는 이 방법으로 학습해서 얻는다",
		},
	],
	notes: [
		"이 예시: sample 하나 · bias 없음 · 처음 weight 는 손으로 정한 값",
		"실제 학습: 작은 무작위 weight 에서 시작하고, sample 여러 개(mini-batch)의 gradient 를 평균해 쓴다",
		"Rumelhart · Hinton · Williams, 1986 · Learning representations by back-propagating errors",
	],
};

// ───────── 효과음 큐 ─────────
// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 시각표(T)를 그대로 쓴다.
// 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다. 코드 타이핑 · 자막 · 로그 줄에는 달지 않는다.
// 되풀이(05 의 step 2 … 10)는 처음 두 번만 낮은 소리로 달고 끝에 한 번 단다
export const CUES = [
	// 01: 신경망 상자들이 나타난다 · weight 칩 6개가 주황으로 켜진다 · y 와 정답 t 가 켜진다
	{ t: T.nodes, id: "pop" },
	{ t: T.chipsFocus, id: "tick" },
	{ t: T.goal, id: "tick", gain: 0.7 },
	// 02: 점이 입력에서 떠난다 → h1 값 · 점 → h2 값 · 점 → y 값 · 점 → L 값(red) · 그래프의 첫 점
	{ t: T.h1go, id: "move" },
	{ t: T.h1, id: "tick" },
	{ t: T.h2go, id: "move", gain: 0.7 },
	{ t: T.h2, id: "tick", gain: 0.7 },
	{ t: T.ygo, id: "move" },
	{ t: T.y, id: "tick" },
	{ t: T.lgo, id: "move", gain: 0.7 },
	{ t: T.l, id: "tick" },
	{ t: T.chart, id: "pop", gain: 0.6 },
	// 03: 변화의 비율 줄 · w5 → y → L 경로의 점(blue) · ∂L/∂y 값 · 지역 미분 줄 · w5 의 gradient(cyan)
	{ t: T.nudge[2], id: "tick" },
	{ t: T.pathGo, id: "move" },
	{ t: T.gy, id: "tick" },
	{ t: T.local, id: "tick", gain: 0.6 },
	{ t: T.g5, id: "tick" },
	// 04: w6 의 gradient · 점이 y 에서 hidden 으로 · h1 · h2 의 gradient · 점이 h1 에서 w1 로 · w1 의 gradient ·
	// w2 · w3 · w4 의 gradient · 여섯 gradient 가 함께 반짝인다
	{ t: T.g6, id: "tick" },
	{ t: T.ghGo, id: "move" },
	{ t: T.gh, id: "tick" },
	{ t: T.g1go, id: "move" },
	{ t: T.g1, id: "tick" },
	{ t: T.g2, id: "tick", gain: 0.6 },
	{ t: T.g3, id: "tick", gain: 0.6 },
	{ t: T.g4, id: "tick", gain: 0.6 },
	{ t: T.all, id: "tick" },
	// 05: w5 가 고쳐진다(green) · 나머지 weight 가 고쳐진다(green) · 다시 forward 하는 점 · 줄어든 loss(아직 red) ·
	// 새 gradient · 되풀이 두 번 · 마지막 loss(green). ok 는 green 이 되는 순간에만 단다
	{ t: T.upd5, id: "ok" },
	{ t: T.updRest, id: "ok", gain: 0.7 },
	{ t: T.re, id: "move" },
	{ t: T.reL, id: "tick" },
	{ t: T.back1, id: "tick", gain: 0.6 },
	{ t: tickAt(1), id: "tick", gain: 0.5 },
	{ t: tickAt(2), id: "tick", gain: 0.4 },
	{ t: T.done, id: "ok" },
	// 06: 되풀이 상자 넷이 나타난다 · 용어 줄이 나타난다
	{ t: T.recapIn, id: "pop", gain: 0.6 },
	{ t: T.recapRows, id: "tick", gain: 0.5 },
];
