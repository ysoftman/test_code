// 01: container 는 process 다. VM 은 저마다 guest kernel 을 띄우고, container 는 host kernel 하나를 같이 쓴다.
// 아래 카드 세 장은 뒤 단계의 차례이자 색 범례다 (namespace violet · cgroup indigo · overlayfs cyan)
import { applyAppear, flash, node, pulse, putBox } from "../kit/kit.js";
import {
	BASE,
	FEATURE_HEAD,
	FEATURES,
	GUEST,
	NO_GUEST,
	S,
	TL,
	UNIT_FILES,
	UNITS,
} from "./data.js";
import { boxCls, fadeIn, paneTitle, place } from "./lib.js";

export function buildIntro(X, root) {
	const { W, H, KIND, MO, INSET, INSET_Y, TITLE_GAP, CHIP2, LINE1, LINE2 } = X;
	const { chip2 } = X;

	// ───────── 배치 ─────────
	// 왼쪽 반: hypervisor 위에 VM 둘. 오른쪽 반: host kernel 위에 container 둘. 두 쪽의 바닥 줄 높이를 맞춘다
	const COL_GAP = 40;
	const UNIT_GAP = 16;
	const STACK_GAP = 12;
	const colW = (W - COL_GAP) / 2;
	const unitW = (colW - UNIT_GAP) / 2;
	const innerW = unitW - 2 * INSET;
	const TOP = TITLE_GAP;
	const stackH = (n) => TITLE_GAP + n * CHIP2 + (n - 1) * STACK_GAP + INSET_Y;
	const vmH = stackH(3);
	const ctrH = stackH(2);
	const stackY = (y, i) => y + TITLE_GAP + i * (CHIP2 + STACK_GAP);
	const barY = TOP + vmH + 16;
	const colX = [0, colW + COL_GAP];
	const unitX = (col, i) => colX[col] + i * (unitW + UNIT_GAP);
	// 카드: 제목 줄 아래에서 main 바닥까지. 카드 안 세 줄이 높이를 고르게 나눠 쓴다
	const headY = barY + CHIP2 + 16;
	const HEAD_H = LINE2;
	const cardY = headY + HEAD_H + TITLE_GAP + 4;
	const cardH = H - cardY;
	const CARD_GAP = 16;
	const cardW = (W - 2 * CARD_GAP) / FEATURES.length;
	const cardLine = (cardH - TITLE_GAP - INSET_Y) / 3;

	// ───────── DOM ─────────

	const hyp = chip2(
		root,
		KIND.host,
		colX[0],
		barY,
		colW,
		BASE.hyp.name,
		BASE.hyp.note,
		"ctr-bar",
	);
	const kernel = chip2(
		root,
		KIND.host,
		colX[1],
		barY,
		colW,
		BASE.kernel.name,
		BASE.kernel.note,
		"ctr-bar",
	);
	const vms = UNITS.vm.map((u, i) => {
		const x = unitX(0, i);
		const el = place(root, boxCls(KIND.host), x, TOP, unitW, vmH);
		paneTitle(el, u.title);
		const cell = (i, kind, name, note) =>
			chip2(root, kind, x + INSET, stackY(TOP, i), innerW, name, note);
		const proc = cell(0, KIND.proc, u.app, "process");
		const files = cell(1, KIND.proc, UNIT_FILES.name, UNIT_FILES.note);
		const guest = cell(2, KIND.host, GUEST.name, GUEST.note);
		return { el, proc, files, guest };
	});
	const ctrY = TOP + vmH - ctrH;
	const ctrs = UNITS.ctr.map((u, i) => {
		const x = unitX(1, i);
		const el = place(root, boxCls(KIND.view), x, ctrY, unitW, ctrH);
		paneTitle(el, u.title);
		const cell = (i, name, note) =>
			chip2(root, KIND.proc, x + INSET, stackY(ctrY, i), innerW, name, note);
		const proc = cell(0, u.app, "process");
		const files = cell(1, UNIT_FILES.name, UNIT_FILES.note);
		return { el, proc, files };
	});
	// VM 의 guest kernel 자리가 container 쪽에서는 비어 있다
	const noGuest = place(
		root,
		"ctr-note ctr-center",
		colX[1],
		TOP + (ctrY - TOP - TITLE_GAP - LINE1) / 2,
		colW,
		LINE1,
		NO_GUEST,
	);
	const head = place(
		root,
		"ctr-note ctr-small",
		0,
		headY,
		W,
		HEAD_H,
		FEATURE_HEAD,
	);
	const cards = FEATURES.map((f, i) => {
		const el = place(
			root,
			boxCls(KIND[f.kind], "ctr-card"),
			i * (cardW + CARD_GAP),
			cardY,
			cardW,
			cardH,
		);
		el.style.setProperty("--ctr-card-line", `${cardLine}px`);
		paneTitle(el, f.name);
		node(el, "div", "ctr-fg", f.what);
		node(el, "div", "ctr-dim", f.eg);
		node(el, "div", "ctr-dim", f.how);
		return { el, kind: KIND[f.kind] };
	});

	// ───────── 그리기 ─────────

	const cardFlashAt = (i) => TL.feat[i] + MO.enter * 0.5;

	function draw(t) {
		applyAppear(hyp.el, t, TL.vmIn);
		vms.forEach((v, i) => {
			const at = TL.vmIn + 0.15 + i * 0.1;
			applyAppear(v.el, t, at);
			applyAppear(v.proc.el, t, at + 0.12);
			applyAppear(v.files.el, t, at + 0.16);
			applyAppear(v.guest.el, t, at + 0.2);
			// "VM 은 저마다 kernel 을 띄우고": guest kernel 둘을 비교 색(yellow)으로 짚는다
			const hot = t >= TL.guestHot && t < TL.kernelHot;
			putBox(v.guest.el, KIND.host, hot ? 1 : 0, {
				hot: "yellow",
				glow: hot ? 0.4 + flash(t, TL.guestHot) : 0,
			});
		});
		applyAppear(kernel.el, t, TL.ctrIn);
		ctrs.forEach((c, i) => {
			const at = TL.ctrIn + 0.15 + i * 0.1;
			applyAppear(c.el, t, at);
			applyAppear(c.proc.el, t, at + 0.12);
			applyAppear(c.files.el, t, at + 0.16);
			// "보통 process": container 안의 process 가 지금 봐야 할 것이다. lg 는 하나에만 준다
			const hot = t >= TL.procHot && t < TL.guestHot;
			putBox(c.proc.el, KIND.proc, hot ? 1 : 0, {
				hot: "accent",
				glow: hot ? 0.7 + 0.3 * pulse(t - TL.procHot) : 0,
				glowSize: i === 0 ? "lg" : "md",
			});
		});
		// "host kernel 하나": container 둘이 얹힌 kernel 이 지금 봐야 할 것이다
		const kHot = t >= TL.kernelHot && t < TL.featHead;
		putBox(kernel.el, KIND.host, kHot ? 1 : 0, {
			hot: "accent",
			glow: kHot ? 0.7 + 0.3 * pulse(t - TL.kernelHot) : 0,
			glowSize: "lg",
		});
		applyAppear(noGuest, t, TL.noGuest);
		applyAppear(head, t, TL.featHead);
		cards.forEach((c, i) => {
			// 카드는 main 바닥에 닿아 있어 올라오는 모션 없이 나타난다
			fadeIn(c.el, t, TL.feat[i]);
			// 카드는 나타나는 순간 제 종류 색으로 한 번 켜졌다 평소 모양으로 돌아온다
			const f = flash(t, cardFlashAt(i));
			putBox(c.el, c.kind, f, { glow: f });
		});
	}

	// "host kernel 하나" 는 그림의 kernel 이 accent 인 동안만 accent 다
	const status = (t) => [
		{ label: "VM", value: "guest kernel 을 저마다" },
		{
			label: "container",
			value: "host kernel 하나",
			tone: t >= TL.kernelHot && t < TL.featHead ? "accent" : undefined,
		},
	];

	// 큐: 카드 세 장 가운데 첫 장과 끝 장 (가운데 장까지 넣으면 1초에 셋이 된다)
	const cues = [
		{ t: TL.procHot, id: "tick", gain: 0.6 }, // container 안의 process 칸이 accent 로 켜진다
		{ t: TL.kernelHot, id: "tick" }, // host kernel 이 accent 로 켜진다
		{ t: TL.feat[0], id: "pop" }, // namespace 카드가 나타나며 반짝인다
		{ t: TL.feat[2], id: "pop", gain: 0.6 }, // overlayfs 카드가 나타나며 반짝인다
	].filter((c) => c.t < S.namespace);

	return {
		draw,
		status,
		cues,
		texts: [UNITS, UNIT_FILES, BASE, GUEST, NO_GUEST, FEATURE_HEAD, FEATURES],
	};
}
