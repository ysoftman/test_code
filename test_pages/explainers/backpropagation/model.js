/*
 * Backpropagation 설명에 쓰는 신경망과 계산 (DOM 없음).
 *
 * 신경망: 입력 2 → hidden 2 (sigmoid) → 출력 1 (활성 함수 없이 더하기만). bias 는 없다.
 *   h1 = σ(w1·x1 + w2·x2)   h2 = σ(w3·x1 + w4·x2)   y = w5·h1 + w6·h2   L = ½(y − t)²
 * forward · backward · update 를 createStage 전에 끝까지 계산해 둔다. 화면의 모든 숫자는 여기서 나온다.
 *
 * 식의 출처: Rumelhart, Hinton, Williams, "Learning representations by back-propagating errors",
 * Nature 323, 533–536 (1986).
 *   - sigmoid unit: 식 (2) y_j = 1 / (1 + e^(−x_j))
 *   - loss: 식 (3) E = ½ Σ (y − d)²   → ∂E/∂y = y − d (식 4)
 *   - sigmoid 를 거슬러 가기: 식 (5) ∂E/∂x_j = ∂E/∂y_j · y_j(1 − y_j)
 *   - weight 의 gradient: 식 (6) ∂E/∂w_ji = ∂E/∂x_j · y_i
 *   - 아래 층 출력의 gradient: 식 (7) ∂E/∂y_i = Σ_j ∂E/∂x_j · w_ji
 *   - update: 식 (8) Δw = −ε ∂E/∂w
 * 출력 unit 은 sigmoid 대신 선형으로 두었다. 같은 논문이 "It is not necessary to use exactly the functions
 * given in equations (1) and (2). Any input-output function which has a bounded derivative will do." 라고 한다.
 *
 * 숫자 고르는 법: 화면에 적는 반올림 값(소수 셋째 자리)으로 식을 다시 계산해도 적힌 결과와 같게 나오는
 * weight 조합을 탐색해 골랐다 (첫 forward · backward · update 의 모든 식). 독립 구현(Python, 수치 미분)과
 * PyTorch 실행 결과와도 대조했다.
 */

export const X = [0.8, 0.5]; // 입력 x1, x2
export const TARGET = 1.0; // 정답 t
export const LR = 0.3; // learning rate
export const N_STEPS = 10; // update 횟수
// 처음 weight. w1 · w2 는 x1 · x2 → h1, w3 · w4 는 x1 · x2 → h2, w5 · w6 은 h1 · h2 → y
export const W0 = [0.7, 0.6, 0.5, -0.9, 0.9, -0.7];
// 03 에서 gradient 의 뜻을 숫자로 보일 때 w5 에 더하는 값
export const NUDGE = 0.01;

export const sigmoid = (z) => 1 / (1 + Math.exp(-z));

// weight w 로 forward 와 backward 를 한 번 한다
export function pass(w) {
	const z = [w[0] * X[0] + w[1] * X[1], w[2] * X[0] + w[3] * X[1]];
	const h = z.map(sigmoid);
	const y = w[4] * h[0] + w[5] * h[1];
	const loss = 0.5 * (y - TARGET) ** 2;
	// backward: 출력에서 입력 쪽으로
	const gy = y - TARGET; // ∂L/∂y
	const gh = [gy * w[4], gy * w[5]]; // ∂L/∂h = ∂L/∂y · w
	const dh = h.map((v) => v * (1 - v)); // sigmoid 의 미분 h(1 − h)
	const g = [
		gh[0] * dh[0] * X[0],
		gh[0] * dh[0] * X[1],
		gh[1] * dh[1] * X[0],
		gh[1] * dh[1] * X[1],
		gy * h[0],
		gy * h[1],
	];
	return { w: w.slice(), z, h, y, loss, gy, gh, dh, g };
}

export const lossOf = (w) => pass(w).loss;

// hist[k]: update 를 k 번 한 뒤의 weight 와 그 weight 로 한 forward · backward (k = 0 … N_STEPS)
export function buildModel() {
	const hist = [];
	let w = W0.slice();
	for (let k = 0; k <= N_STEPS; k++) {
		const s = pass(w);
		hist.push(s);
		w = w.map((v, i) => v - LR * s.g[i]);
	}
	// w5 만 NUDGE 만큼 늘렸을 때의 loss (gradient 의 뜻을 보이는 데 쓴다)
	const nudged = W0.slice();
	nudged[4] += NUDGE;
	return { hist, nudgeLoss: lossOf(nudged) };
}

// ───────── 표시 규칙 ─────────
// 계산한 값은 모두 소수 셋째 자리까지 적는다 (반올림). 주어진 값(x, t, lr, 처음 weight)은 적힌 그대로 적는다.
// 음수 부호는 U+2212 (−) 로 적는다
const MINUS = "−";
export function f3(v) {
	const s = Math.abs(v).toFixed(3);
	return v < 0 && Number(s) !== 0 ? `${MINUS}${s}` : s;
}
// 주어진 값: 소수 첫째 자리 (0.7, −0.9, 1.0)
export function f1(v) {
	const s = Math.abs(v).toFixed(1);
	return v < 0 ? `${MINUS}${s}` : s;
}
// 곱셈 · 뺄셈 식 안에서 음수는 괄호로 감싼다
export const paren = (s) => (s.startsWith(MINUS) ? `(${s})` : s);
// weight 표시: 처음 값(step 0)은 주어진 값, update 뒤에는 계산한 값
export const fw = (v, step) => (step === 0 ? f1(v) : f3(v));
