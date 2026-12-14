// Node Memory 편의 장면들이 같이 쓰는 작은 도구. 색 · glow · 상자 모양은 kit 의 것을 쓰고 여기에 다시 만들지 않는다.
import { alphaColor, appear, node, put } from "../kit/kit.js";

export const num = (x) => String(Math.round(x * 1000) / 1000);
export const px = (x) => `${num(x)}px`;
export const span = (cls, text) => `<span class="${cls}">${text}</span>`;

// 절대 좌표 상자. w · h 를 주지 않으면 내용 크기다
export function place(parent, className, x, y, w, h, text) {
	const el = node(parent, "div", className, text);
	el.style.left = px(x);
	el.style.top = px(y);
	if (w != null) el.style.width = px(w);
	if (h != null) el.style.height = px(h);
	return el;
}

// 요소 상자의 class. 회색(dim)은 kit 의 기본값이라 색 class 가 없다
export const boxCls = (kind, extra = "") =>
	`xk-box${kind && kind !== "dim" ? ` xk-box-${kind}` : ""} nmem-box${extra ? ` ${extra}` : ""}`;

// 윗선에 얹는 제목 (kit 의 .xk-pane-title). 상자의 직계 자식이어야 한다
export const paneTitle = (parent, text, extra = "") =>
	node(parent, "div", `xk-pane-title${extra ? ` ${extra}` : ""}`, text);

// main 의 맨 아래 줄에 놓인 요소의 등장. kit 의 applyAppear 는 아래에서 올라오므로 그동안 main 밖으로 나간다.
// 곡선은 같게 두고 opacity 만 쓴다
export function fadeIn(el, t, start, end) {
	const a = appear(t, start, end);
	put(el, "visibility", a.visible ? "inherit" : "hidden");
	put(el, "opacity", num(a.opacity));
}

// 범례 한 줄. items: [{ kind, text }]. 표본(.nmem-swatch-<kind>)은 canvas 조각과 같은 색 · 무늬다
export function legendHtml(items) {
	return items
		.map(
			(it) =>
				`<span class="nmem-legend-item"><span class="nmem-swatch nmem-swatch-${it.kind}"></span>${it.text}</span>`,
		)
		.join("");
}

// ───────── canvas: 메모리 조각 ─────────
// 메모리 조각 · 막대는 상자가 아니라 양을 보이는 자료 그림이라 테두리 없이 칠한다 (kit/README.md "박스" 의 대상 밖).
// 오른쪽 끝에 같은 색의 얇은 띠를 둬 조각의 끝을 보인다 (container 편의 memory 막대와 같다)

// 조각 종류 → 칠. anon blue, 파일 캐시 cyan(active 는 꽉 칠, inactive 는 빗금), 컨테이너 밖 회색, free 는 빈 자리,
// 두 식의 막대(01)는 식의 색이다. stage.css 의 .nmem-swatch-<kind> 와 같게 둔다
export function paintSeg(ctx, C, kind, x, y, w, h, alpha = 1) {
	if (w <= 0 || alpha <= 0) return;
	ctx.save();
	ctx.globalAlpha *= alpha;
	if (kind === "free") {
		slot(ctx, x, y, w, h, C.faint);
	} else if (kind === "inactive") {
		ctx.fillStyle = alphaColor(C.cyan, 0.12);
		ctx.fillRect(x, y, w, h);
		hatch(ctx, x, y, w, h, alphaColor(C.cyan, 0.55), 12, 2);
	} else {
		const color =
			{
				anon: C.blue,
				active: C.cyan,
				file: C.cyan,
				outside: C.dim,
				dash: C.violet,
				alarm: C.orange,
			}[kind] ?? C.dim;
		fillSeg(ctx, x, y, w, h, color);
	}
	ctx.restore();
}

export function fillSeg(
	ctx,
	x,
	y,
	w,
	h,
	color,
	{ alpha = 0.45, cap = 3 } = {},
) {
	if (w <= 0) return;
	ctx.fillStyle = alphaColor(color, alpha);
	ctx.fillRect(x, y, w, h);
	if (cap > 0) {
		ctx.fillStyle = color;
		ctx.fillRect(x + Math.max(0, w - cap), y, Math.min(cap, w), h);
	}
}

// 빗금. 무늬는 칸의 왼쪽 끝에 맞춰 두어 칸이 자라도 흐르지 않는다
export function hatch(ctx, x, y, w, h, color, gap, width) {
	if (w <= 0) return;
	ctx.save();
	ctx.beginPath();
	ctx.rect(x, y, w, h);
	ctx.clip();
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.beginPath();
	for (let d = -h; d < w + gap; d += gap) {
		ctx.moveTo(x + d, y + h);
		ctx.lineTo(x + d + h, y);
	}
	ctx.stroke();
	ctx.restore();
}

// 빈 자리 표시. 요소가 아니라 장식이라 얇은 faint 점선이다 (kit/README.md "박스 · 모양")
export function slot(ctx, x, y, w, h, color) {
	ctx.save();
	ctx.strokeStyle = color;
	ctx.lineWidth = 1;
	ctx.setLineDash([4, 4]);
	ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
	ctx.restore();
}

// ───────── 01 · 05 가 같이 쓰는 노드 줄 배치 ─────────
// 줄마다 왼쪽에 노드 칸, 가운데에 막대 둘(위 대시보드 · 아래 노드 알람)과 그 이름표 · 값, 오른쪽에 차이 칸이 있다.
// 두 장면이 같은 자리를 써서 01 의 노드가 05 에서 그대로 다시 나온다
export function nodeRows(X) {
	const { W, LINE1, LINE2, INSET_Y, CHIP2 } = X;
	const TOP = 54; // 위 범례 줄 아래
	const ROW_H = 120;
	const GAP = 44;
	const BAR_H = 44;
	const BAR_GAP = 8;
	const NODE_W = 220;
	const TAG_X = NODE_W + 20;
	const TAG_W = 120;
	const BAR_X = TAG_X + TAG_W + 12;
	const TRACK_W = 300;
	const DIFF_W = 300;
	const DIFF_X = W - DIFF_W;
	const NODE_H = LINE1 + 2 * LINE2 + 2 * INSET_Y;
	const rowY = (i) => TOP + i * (ROW_H + GAP);
	const barY = (i, k) =>
		rowY(i) + (ROW_H - 2 * BAR_H - BAR_GAP) / 2 + k * (BAR_H + BAR_GAP);
	return {
		TOP,
		ROW_H,
		BAR_H,
		NODE_W,
		NODE_H,
		TAG_X,
		TAG_W,
		BAR_X,
		TRACK_W,
		DIFF_X,
		DIFF_W,
		rowY,
		barY,
		nodeY: (i) => rowY(i) + (ROW_H - NODE_H) / 2,
		diffY: (i) => rowY(i) + (ROW_H - CHIP2) / 2,
		textY: (i, k) => barY(i, k) + (BAR_H - LINE2) / 2,
		bottom: rowY(2) + ROW_H,
	};
}

// 노드 칸: 이름(28px) / 설명 / MemTotal (22px)
export function nodeChip(root, R, i, n, totalText) {
	const el = place(
		root,
		boxCls("dim", "nmem-chip"),
		0,
		R.nodeY(i),
		R.NODE_W,
		R.NODE_H,
	);
	node(el, "div", "nmem-l1", n.name);
	node(el, "div", "nmem-l2", n.note);
	node(el, "div", "nmem-l2", totalText);
	return el;
}
