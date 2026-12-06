/*
 * Transformer(decoder-only) 의 forward pass 한 번을 작은 크기로 실제로 계산한다.
 *
 * 화면에 나오는 숫자는 전부 buildModel() 이 돌려주는 값이다. 가중치는 학습된 값이 아니라
 * 손으로 정한 예시 값이라, 어떤 관계가 보이도록 일부러 모양을 잡았다:
 * head 1 은 대명사(it)의 query 가 생물 명사(animal)의 key 와 잘 맞고,
 * head 2 는 sin/cos 위치 값을 한 칸 돌려 바로 앞 token 을 보게 했다.
 * FFN 가중치만 고정 seed 난수로 뽑는다 (모양에 의미를 두지 않는 부분이라).
 */
import { mulberry32 } from "../kit/kit.js";

export const D_MODEL = 8;
export const N_HEADS = 2;
export const D_K = D_MODEL / N_HEADS;
export const D_FF = 32;
const LN_EPS = 1e-5;

// 예시 vocab. 실제 모델은 subword 단위 수만 개 이상이다
export const VOCAB = [
	".",
	"The",
	"animal",
	"because",
	"busy",
	"cross",
	"didn't",
	"dog",
	"hungry",
	"it",
	"road",
	"street",
	"the",
	"tired",
	"was",
	"wide",
];

export const TOKENS = [
	"The",
	"animal",
	"didn't",
	"cross",
	"the",
	"street",
	"because",
	"it",
	"was",
];
// 주인공 token: it 의 query 를 따라간다
export const QUERY = TOKENS.indexOf("it");
export const TARGET = TOKENS.indexOf("animal");
export const LAST = TOKENS.length - 1;

// Embedding(16, 8) 표. 앞 네 칸은 위치 값(PE)이 크게 바뀌는 자리라 작게 두고,
// 뒤 네 칸에 token 마다 다른 값을 크게 두었다
const EMBED_ROWS = {
	".": [0.1, 0.0, -0.1, 0.1, -0.4, -0.3, -0.2, 0.3],
	The: [0.1, -0.2, 0.0, 0.1, -0.3, -0.2, -0.1, 0.6],
	animal: [-0.1, 0.2, 0.1, -0.2, 1.6, 0.9, -0.2, -0.4],
	because: [0.1, 0.0, 0.1, -0.2, -0.2, -0.1, 0.1, 0.9],
	busy: [0.0, 0.1, -0.2, 0.1, 0.1, 0.6, -0.1, 0.2],
	cross: [0.0, 0.1, 0.1, -0.1, -0.1, -0.2, -0.2, 1.4],
	"didn't": [0.2, 0.0, -0.1, 0.1, -0.2, -0.3, 0.0, 1.2],
	dog: [0.1, -0.1, 0.0, 0.2, 1.5, 0.8, -0.1, -0.3],
	hungry: [-0.1, 0.0, 0.1, 0.0, 0.7, -0.1, 0.0, 0.3],
	it: [0.0, -0.1, 0.1, 0.1, 0.2, 0.3, 1.6, -0.2],
	road: [-0.1, 0.0, 0.1, 0.1, -0.5, 1.4, -0.2, -0.2],
	street: [-0.2, 0.1, -0.1, 0.0, -0.6, 1.5, -0.2, -0.3],
	the: [0.1, -0.1, 0.0, 0.2, -0.3, -0.2, -0.1, 0.6],
	tired: [0.0, 0.1, 0.0, -0.1, 0.8, -0.2, 0.0, 0.4],
	was: [-0.1, 0.1, 0.0, 0.1, 0.0, -0.1, 0.3, 1.1],
	wide: [0.1, 0.0, -0.1, 0.0, -0.3, 0.7, -0.1, 0.2],
};
export const EMBED = VOCAB.map((word) => EMBED_ROWS[word]);

// head 마다 W_Q, W_K, W_V (8×4)
export const W_Q = [
	[
		[0, 0, 0.1, 0],
		[0, 0, 0, 0.1],
		[0, 0, 0.1, 0],
		[0, 0, 0, 0],
		[-0.1, -0.1, 0.3, 0],
		[0, 0, 0, -0.1],
		[1.2, 0.1, 0.1, 0.1],
		[0.1, 0.6, 0, 0],
	],
	[
		[2.2, 3.4, 0.1, -0.1],
		[-3.4, 2.2, -0.1, 0],
		[0, 0, 0, 0],
		[0, 0, 0, 0],
		[0, 0.1, 0, 0],
		[0, 0, 1, -0.1],
		[0, 0.1, 0.1, -0.1],
		[-0.1, 0, 1, -0.1],
	],
];
export const W_K = [
	[
		[0, 0, 0, 0],
		[-0.1, 0, 0, 0.1],
		[-0.1, 0, 0, 0],
		[-0.1, 0, -0.1, 0],
		[1, 0.5, 0.1, 0],
		[0.4, 0.8, 0.1, -0.1],
		[0, 0.1, 0.1, 0.1],
		[0.1, -0.1, 0.5, 0],
	],
	[
		[4, 0, 0.1, -0.1],
		[0, 4, -0.1, 0],
		[0, -0.1, 3, 0.1],
		[0, 0, 0, 0],
		[0.1, 0.1, 0, 0],
		[0.1, 0.1, 0, -0.1],
		[0.1, 0, 0, 0],
		[0.1, -0.1, 0, 0],
	],
];
export const W_V = [
	[
		[0, 0.1, 0.1, 0.1],
		[0, 0.1, -0.1, 0],
		[0, 0, 0.1, -0.1],
		[0.1, 0.1, 0, 0.1],
		[1, 0.1, -0.1, 0.1],
		[-0.1, 0.9, 0, 0],
		[0.1, 0.1, 0.8, 0.1],
		[0.1, 0, 0, 0.6],
	],
	[
		[0.1, 0.1, -0.1, -0.1],
		[0, 0, 0.1, 0.1],
		[0.1, 0, -0.1, 0],
		[-0.1, 0.1, 0.1, 0],
		[0, 0.5, 0, 0],
		[0, 0.1, 0.5, 0],
		[-0.1, 0, 0.1, 0.5],
		[0.7, -0.1, 0.1, -0.1],
	],
];
// concat(head 1, head 2) (8) → d_model (8)
export const W_O = [
	[0, -0.1, 0, -0.1, 0.8, -0.1, 0.1, 0],
	[0, -0.1, 0, 0, 0.1, 0.8, 0, 0],
	[0, 0, 0, 0, 0, -0.1, 0.8, 0.1],
	[0, 0, 0.1, 0, 0.1, 0, 0, 0.8],
	[0.3, 0, 0.1, 0, 0, 0, 0, 0.2],
	[0, 0.3, -0.1, -0.1, 0.2, 0, 0, -0.1],
	[0, 0.1, 0.3, 0, 0.1, 0, 0, 0],
	[0.1, -0.1, -0.1, 0.3, 0, -0.1, 0, 0],
];

// 출력층 W_vocab (8×16) 을 단어별 열로 적었다. logit = h · 열
const VOCAB_COLS = {
	".": [0.1, -0.3, 0.0, -0.2, -0.1, 0.1, -0.2, 0.3],
	The: [-0.2, 0.1, 0.1, 0.0, -0.2, -0.3, 0.2, -0.1],
	animal: [0.0, 0.2, -0.1, 0.1, 0.3, 0.1, -0.1, -0.4],
	because: [-0.1, -0.2, 0.1, 0.1, -0.1, -0.2, 0.1, 0.2],
	busy: [-0.1, -0.3, 0.1, -0.1, -0.3, 0.4, -0.1, 0.4],
	cross: [0.1, 0.1, 0.0, -0.2, -0.1, -0.2, 0.0, 0.1],
	"didn't": [0.2, 0.0, -0.1, 0.0, 0.0, -0.3, 0.1, 0.0],
	dog: [-0.1, 0.1, 0.1, 0.1, 0.4, 0.2, -0.2, -0.2],
	hungry: [0.0, -0.5, 0.1, -0.3, 0.1, 0.4, -0.3, 0.6],
	it: [0.0, 0.2, -0.2, 0.1, 0.0, -0.1, 0.3, -0.3],
	road: [-0.2, 0.0, 0.1, 0.0, -0.2, 0.6, 0.0, -0.3],
	street: [-0.2, 0.1, 0.0, 0.1, -0.3, 0.5, 0.1, -0.3],
	the: [-0.1, 0.1, 0.2, 0.0, -0.1, -0.2, 0.1, -0.1],
	tired: [0.2, -0.6, 0.0, -0.2, 0.0, 0.5, -0.4, 0.8],
	was: [0.1, 0.0, -0.1, 0.2, 0.0, -0.2, 0.2, -0.2],
	wide: [-0.3, -0.2, 0.0, 0.0, -0.2, 0.8, 0.0, 0.3],
};
export const W_VOCAB = Array.from({ length: D_MODEL }, (_, d) =>
	VOCAB.map((word) => VOCAB_COLS[word][d]),
);

// FFN(8 → 32 → 8) 가중치. 0.1 단위로 반올림한 고정 seed 난수
const round1 = (x) => Math.round(x * 10) / 10;
function seeded(rows, cols, seed, amp) {
	const rnd = mulberry32(seed);
	return Array.from({ length: rows }, () =>
		Array.from({ length: cols }, () => round1((rnd() * 2 - 1) * amp)),
	);
}
export const W_FF1 = seeded(D_MODEL, D_FF, 11, 0.5);
export const W_FF2 = seeded(D_FF, D_MODEL, 29, 0.3);

// ───────────── 행렬 도구 ─────────────

const matmul = (A, B) =>
	A.map((row) =>
		B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0)),
	);
const addRows = (A, B) => A.map((row, i) => row.map((v, j) => v + B[i][j]));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

function softmax(row) {
	const finite = row.filter(Number.isFinite);
	const m = Math.max(...finite);
	const e = row.map((v) => (Number.isFinite(v) ? Math.exp(v - m) : 0));
	const sum = e.reduce((a, b) => a + b, 0);
	return e.map((v) => v / sum);
}

// LayerNorm(γ = 1, β = 0). 한 token 벡터 안에서 평균 0, 분산 1 로 맞춘다
function layerNorm(row) {
	const mean = row.reduce((a, b) => a + b, 0) / row.length;
	const variance = row.reduce((a, b) => a + (b - mean) ** 2, 0) / row.length;
	return row.map((v) => (v - mean) / Math.sqrt(variance + LN_EPS));
}

// 원 논문의 sin/cos 위치 값: PE(pos, 2i) = sin(pos / 10000^(2i/d)), PE(pos, 2i+1) = cos(...)
export function positionalEncoding(n, d = D_MODEL) {
	return Array.from({ length: n }, (_, pos) =>
		Array.from({ length: d }, (_, i) => {
			const angle = pos / 10000 ** ((2 * Math.floor(i / 2)) / d);
			return i % 2 === 0 ? Math.sin(angle) : Math.cos(angle);
		}),
	);
}

function attentionHead(X, h) {
	const Q = matmul(X, W_Q[h]);
	const K = matmul(X, W_K[h]);
	const V = matmul(X, W_V[h]);
	const scale = Math.sqrt(D_K);
	const raw = Q.map((q) => K.map((k) => dot(q, k)));
	const scaled = raw.map((row) => row.map((v) => v / scale));
	// causal mask: i 번째 token 은 자기와 앞의 token 만 본다
	const masked = scaled.map((row, i) =>
		row.map((v, j) => (j > i ? Number.NEGATIVE_INFINITY : v)),
	);
	const A = masked.map(softmax);
	const O = matmul(A, V);
	return { Q, K, V, raw, scaled, masked, A, O };
}

export function buildModel() {
	const ids = TOKENS.map((word) => VOCAB.indexOf(word));
	const E = ids.map((id) => EMBED[id].slice());
	const PE = positionalEncoding(TOKENS.length);
	const X = addRows(E, PE);

	const heads = [0, 1].map((h) => attentionHead(X, h));
	const concat = X.map((_, i) => [...heads[0].O[i], ...heads[1].O[i]]);
	const attn = matmul(concat, W_O);
	// post-norm (원 논문): x = LayerNorm(x + Sublayer(x))
	const res1 = addRows(X, attn);
	const norm1 = res1.map(layerNorm);
	const hidden = matmul(norm1, W_FF1).map((row) =>
		row.map((v) => Math.max(0, v)),
	);
	const ffn = matmul(hidden, W_FF2);
	const res2 = addRows(norm1, ffn);
	const out = res2.map(layerNorm);

	// 다음 token: 마지막 위치의 벡터만 vocab 크기로 펼친다
	const h = out[LAST];
	const logits = VOCAB.map((_, w) =>
		h.reduce((s, v, d) => s + v * W_VOCAB[d][w], 0),
	);
	const probs = softmax(logits);
	const ranking = VOCAB.map((_, w) => w).sort((a, b) => probs[b] - probs[a]);

	return {
		ids,
		E,
		PE,
		X,
		heads,
		concat,
		attn,
		res1,
		norm1,
		ffn,
		res2,
		out,
		logits,
		probs,
		ranking,
	};
}
