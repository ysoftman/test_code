/*
 * CNN 설명에 쓰는 데이터와 계산 (DOM 없음).
 *
 * 입력 숫자, kernel, 합성곱, ReLU, max pooling, fully connected, softmax 를
 * 실제로 계산한다. 화면에 보이는 모든 숫자는 여기서 나온 값이다.
 * 학습된 모델이 없으므로 fully connected 가중치는 숫자 0~9 템플릿을 같은
 * 층에 통과시켜 얻은 feature 를 그대로 쓴다 (예시 가중치).
 */

export const IN = 14; // 입력 한 변
export const K = 3; // kernel 한 변
export const STRIDE = 1;
export const PAD = 0;
export const CONV = (IN - K + 2 * PAD) / STRIDE + 1; // 12
export const POOL = 2; // 2x2, stride 2
export const POOLED = CONV / POOL; // 6
export const CLASSES = 10;

// kernel 은 뒤집지 않고 그대로 겹쳐 곱한다 (딥러닝 라이브러리의 conv = cross-correlation).
export const KERNELS = [
	{
		id: "vertical",
		name: "세로 경계",
		glyph: "|",
		w: [
			[-1, 0, 1],
			[-2, 0, 2],
			[-1, 0, 1],
		],
	},
	{
		id: "horizontal",
		name: "가로 경계",
		glyph: "—",
		w: [
			[-1, -2, -1],
			[0, 0, 0],
			[1, 2, 1],
		],
	},
	{
		id: "diag-up",
		name: "대각선 /",
		glyph: "/",
		w: [
			[-2, -1, 0],
			[-1, 0, 1],
			[0, 1, 2],
		],
	},
	{
		id: "diag-down",
		name: "대각선 \\",
		glyph: "\\",
		w: [
			[0, -1, -2],
			[1, 0, -1],
			[2, 1, 0],
		],
	},
];

// ───────────────────────── 손글씨 숫자 ─────────────────────────

// 획(polyline)을 14x14 격자에 굵기와 부드러운 가장자리를 주어 칠한다.
function arc(cx, cy, rx, ry, from, to, n = 18) {
	const pts = [];
	for (let i = 0; i <= n; i++) {
		const a = from + ((to - from) * i) / n;
		pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
	}
	return pts;
}

function segDist(px, py, ax, ay, bx, by) {
	const dx = bx - ax;
	const dy = by - ay;
	const len2 = dx * dx + dy * dy;
	let u = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
	u = Math.max(0, Math.min(1, u));
	const ex = ax + dx * u - px;
	const ey = ay + dy * u - py;
	return Math.sqrt(ex * ex + ey * ey);
}

function rasterize(strokes, half = 0.82, soft = 0.9) {
	const img = [];
	for (let r = 0; r < IN; r++) {
		const row = [];
		for (let c = 0; c < IN; c++) {
			const px = c + 0.5;
			const py = r + 0.5;
			let d = Number.POSITIVE_INFINITY;
			for (const pts of strokes) {
				for (let i = 1; i < pts.length; i++) {
					const [ax, ay] = pts[i - 1];
					const [bx, by] = pts[i];
					d = Math.min(d, segDist(px, py, ax, ay, bx, by));
				}
			}
			const v = Math.max(0, Math.min(1, (half - d) / soft + 0.5));
			row.push(Math.round(v * 255));
		}
		img.push(row);
	}
	return img;
}

const PI = Math.PI;

// 입력: 손으로 쓴 듯 약간 기운 7
const INPUT_STROKES = [
	[
		[3.1, 3.4],
		[6.8, 2.9],
		[10.7, 3.0],
	],
	[
		[10.7, 3.0],
		[9.7, 5.6],
		[8.3, 8.5],
		[7.1, 11.7],
	],
];

// 가중치를 만들 때만 쓰는 숫자 템플릿 (입력과 모양이 조금씩 다르다)
const TEMPLATES = [
	[arc(7, 7, 3.1, 4.5, 0, 2 * PI, 28)],
	[
		[
			[5.6, 4.0],
			[7.4, 2.4],
			[7.2, 11.6],
		],
	],
	[[...arc(7, 4.9, 2.7, 2.4, PI * 1.05, PI * 2.15), [4.2, 11.4], [10.2, 11.4]]],
	[
		arc(6.8, 4.9, 2.6, 2.1, -PI * 0.85, PI * 0.5),
		arc(6.8, 9.0, 3.0, 2.4, -PI * 0.5, PI * 0.85),
	],
	[
		[
			[8.6, 11.6],
			[8.6, 2.6],
			[3.6, 8.6],
			[10.6, 8.6],
		],
	],
	[
		[
			[9.8, 2.8],
			[5.0, 2.8],
			[4.6, 6.6],
		],
		arc(6.9, 8.7, 2.9, 2.6, -PI * 0.78, PI * 0.8),
	],
	[
		[
			[9.0, 2.6],
			[6.3, 4.4],
			[4.7, 7.6],
			[4.6, 9.2],
		],
		arc(7, 9.0, 2.4, 2.4, 0, 2 * PI, 20),
	],
	[
		[
			[3.6, 3.0],
			[10.4, 3.0],
		],
		[
			[10.4, 3.0],
			[6.4, 11.6],
		],
	],
	[arc(7, 4.8, 2.1, 1.9, 0, 2 * PI, 20), arc(7, 9.2, 2.6, 2.3, 0, 2 * PI, 22)],
	[
		arc(7, 5.2, 2.4, 2.3, 0, 2 * PI, 20),
		[
			[9.4, 5.4],
			[9.0, 8.6],
			[8.4, 11.6],
		],
	],
];

// ───────────────────────── 층 ─────────────────────────

export function conv2d(img, w) {
	const out = [];
	for (let i = 0; i < CONV; i++) {
		const row = [];
		for (let j = 0; j < CONV; j++) {
			let s = 0;
			for (let m = 0; m < K; m++) {
				for (let n = 0; n < K; n++) s += img[i + m][j + n] * w[m][n];
			}
			row.push(s);
		}
		out.push(row);
	}
	return out;
}

export function relu(map) {
	return map.map((row) => row.map((v) => Math.max(0, v)));
}

// 2x2 칸마다 최댓값과 그 위치(블록 안 0..3)를 함께 돌려준다.
export function maxpool(map) {
	const out = [];
	const arg = [];
	for (let i = 0; i < POOLED; i++) {
		const row = [];
		const argRow = [];
		for (let j = 0; j < POOLED; j++) {
			let best = Number.NEGATIVE_INFINITY;
			let at = 0;
			for (let k = 0; k < 4; k++) {
				const v = map[i * 2 + (k >> 1)][j * 2 + (k & 1)];
				if (v > best) {
					best = v;
					at = k;
				}
			}
			row.push(best);
			argRow.push(at);
		}
		out.push(row);
		arg.push(argRow);
	}
	return { out, arg };
}

function features(img) {
	const v = [];
	for (const k of KERNELS) {
		const pooled = maxpool(relu(conv2d(img, k.w))).out;
		for (const row of pooled) v.push(...row);
	}
	return v;
}

export function softmax(z) {
	const max = Math.max(...z);
	const e = z.map((x) => Math.exp(x - max));
	const sum = e.reduce((a, b) => a + b, 0);
	return e.map((x) => x / sum);
}

// 템플릿 feature 를 정규화해 가중치 행으로 쓴다. SCALE 은 logit 범위를 정한다.
const SCALE = 10;
// 입력 feature 크기를 고정 상수로 나눠 두면 z = W v 가 그대로 선형층이 된다.
const V_NORM = 4200;

export function buildModel() {
	const input = rasterize(INPUT_STROKES);
	const maps = KERNELS.map((k) => {
		const raw = conv2d(input, k.w);
		const act = relu(raw);
		const pool = maxpool(act);
		return { raw, act, pooled: pool.out, arg: pool.arg };
	});
	const v = [];
	for (const m of maps) for (const row of m.pooled) v.push(...row);

	const W = TEMPLATES.map((strokes) => {
		const f = features(rasterize(strokes));
		const norm = Math.sqrt(f.reduce((a, b) => a + b * b, 0)) || 1;
		return f.map((x) => (SCALE * x) / (norm * V_NORM));
	});
	const z = W.map((row) => row.reduce((a, w, j) => a + w * v[j], 0));
	const p = softmax(z);
	let top = 0;
	for (let k = 1; k < CLASSES; k++) if (p[k] > p[top]) top = k;

	// 화면 밝기 기준: 네 kernel 모두 양수 가중치 합이 4 라 |S| 최대는 4*255
	const maxAbs = 4 * 255;
	return { input, maps, v, W, z, p, top, maxAbs };
}
