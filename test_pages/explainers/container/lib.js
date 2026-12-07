// Container 편의 장면들이 같이 쓰는 작은 도구. 색 · glow · 상자 모양은 kit 의 것을 쓰고 여기에 다시 만들지 않는다.
import { appear, node, put } from "../kit/kit.js";

export const num = (x) => String(Math.round(x * 1000) / 1000);
export const px = (x) => `${num(x)}px`;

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
	`xk-box${kind && kind !== "dim" ? ` xk-box-${kind}` : ""} ctr-box${extra ? ` ${extra}` : ""}`;

// 윗선에 얹는 제목 (kit 의 .xk-pane-title). 상자의 직계 자식이어야 한다
export const paneTitle = (parent, text, extra = "") =>
	node(parent, "div", `xk-pane-title${extra ? ` ${extra}` : ""}`, text);

// main 의 맨 아래 줄에 놓인 요소(아래 주석, 01 의 카드, 06 의 마지막 줄)의 등장.
// kit 의 applyAppear 는 아래에서 올라오므로 그동안 main 밖으로 나간다. 곡선은 같게 두고 opacity 만 쓴다
export function fadeIn(el, t, start, end) {
	const a = appear(t, start, end);
	put(el, "visibility", a.visible ? "inherit" : "hidden");
	put(el, "opacity", num(a.opacity));
}
