// 02: namespace. 같은 sh 가 host 에서는 PID 4321, 새 PID namespace 안에서는 PID 1 이다.
// 두 목록의 칸 높이를 맞춰, 같은 줄에 놓인 것이 같은 process 임을 가로선 하나로 보인다
import {
	applyAppear,
	drawHalo,
	flash,
	glowShadow,
	node,
	pulse,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	HIDDEN_TEXT,
	HOST_PROCS,
	NAMESPACES,
	NS_HEAD,
	NS_MADE,
	NS_NOTE,
	NS_PID,
	PID,
	S,
	SAME_TEXT,
	TL,
} from "./data.js";
import { boxCls, fadeIn, num, paneTitle, place } from "./lib.js";

export function buildNamespace(X, root) {
	const { W, H, C, KIND, MO, INSET, INSET_Y, TITLE_GAP, CHIP1, LINE2 } = X;

	// ───────── 배치 ─────────
	const MID = 200; // 두 목록 사이. "같은 process" 선과 글자가 놓인다
	const panelW = (W - MID) / 2;
	const ROW_GAP = 8;
	const TOP = TITLE_GAP;
	const rows = HOST_PROCS.length;
	const panelH = TITLE_GAP + rows * CHIP1 + (rows - 1) * ROW_GAP + INSET_Y;
	const rowY = (i) => TOP + TITLE_GAP + i * (CHIP1 + ROW_GAP);
	const nsX = panelW + MID;
	const chipW = panelW - 2 * INSET;
	const SH = HOST_PROCS.findIndex((p) => p.pid === PID.sh);
	const linkY = rowY(SH) + CHIP1 / 2;
	// 아래: namespace 8칸 (4 × 2) 과 주석 한 줄
	const headY = TOP + panelH + 14;
	const gridY = headY + LINE2 + 8;
	const noteY = H - LINE2;
	const GRID_GAP = 12;
	const COLS = 4;
	const nsChipW = (W - (COLS - 1) * GRID_GAP) / COLS;
	const nsChipH = (noteY - 10 - gridY - GRID_GAP) / 2;
	const nsLine = (nsChipH - 2 * INSET_Y) / 3;

	// ───────── DOM ─────────

	const pidHtml = (pid, comm) =>
		`<span class="ctr-dim">PID </span>${String(pid).padStart(4, " ")}  ${comm}`;
	const hostPanel = place(root, boxCls(KIND.host), 0, TOP, panelW, panelH);
	paneTitle(hostPanel, "host 에서 본 process");
	const hostChips = HOST_PROCS.map((p, i) => {
		const el = place(
			root,
			boxCls(KIND.proc, "ctr-chip ctr-pre"),
			INSET,
			rowY(i),
			chipW,
			CHIP1,
		);
		el.innerHTML = pidHtml(p.pid, p.comm);
		return el;
	});
	const nsPanel = place(root, boxCls(KIND.view), nsX, TOP, panelW, panelH);
	paneTitle(nsPanel, "새 PID namespace 안에서 본 process");
	// host 의 다른 process 자리. 안에서는 보이지 않으므로 빈 자리 표시(얇은 점선)만 둔다
	const hidden = HOST_PROCS.map((p, i) => {
		if (i === SH) return null;
		const el = place(
			root,
			"ctr-slot ctr-slot-text",
			nsX + INSET,
			rowY(i),
			chipW,
			CHIP1,
		);
		const name = node(el, "span", "ctr-faint", p.comm);
		const text = node(el, "span", "ctr-bad", HIDDEN_TEXT);
		return { el, name, text };
	}).filter(Boolean);
	const nsChip = place(
		root,
		boxCls(KIND.proc, "ctr-chip ctr-pre"),
		nsX + INSET,
		rowY(SH),
		chipW,
		CHIP1,
	);
	nsChip.innerHTML = pidHtml(NS_PID.sh, "sh");
	const SAME_CLS = "ctr-note ctr-center ctr-small";
	const same = place(
		root,
		SAME_CLS,
		panelW,
		linkY - LINE2 - 8,
		MID,
		LINE2,
		SAME_TEXT,
	);

	const head = place(root, "ctr-note ctr-small", 0, headY, W, LINE2, NS_HEAD);
	const chips = NAMESPACES.map((n, i) => {
		const el = place(
			root,
			boxCls(KIND.view, "ctr-ns"),
			(i % COLS) * (nsChipW + GRID_GAP),
			gridY + Math.floor(i / COLS) * (nsChipH + GRID_GAP),
			nsChipW,
			nsChipH,
		);
		el.style.setProperty("--ctr-ns-line", `${nsLine}px`);
		const l1 = node(el, "div", "ctr-ns-name");
		node(l1, "span", "ctr-fg", n.name);
		const made = n.made ? node(l1, "span", "ctr-ns-made", NS_MADE) : null;
		// 예외가 있는 칸의 각주 (time). 읽어야 하는 글자라 dim 이다
		if (n.note) node(l1, "span", "ctr-ns-tag", n.note);
		const flag = node(el, "div", "ctr-dim", n.flag);
		node(el, "div", "ctr-fg", n.what);
		return { el, made, flag, isMade: Boolean(n.made) };
	});
	const note = place(root, "ctr-note ctr-small", 0, noteY, W, LINE2, NS_NOTE);

	// ───────── 그리기 ─────────

	const chipAt = (i) => TL.chips + i * TL.chipGap;
	const madeFlashAt = TL.made;
	const B2 = TL.link - 0.2; // "host 에서 PID 4321 인 sh 가 …" 자막이 시작한 때
	const B3 = TL.hidden[0] - 0.3;

	function draw(t) {
		applyAppear(hostPanel, t, TL.hostIn);
		hostChips.forEach((el, i) => {
			const p = HOST_PROCS[i];
			const at =
				p.pid === PID.unshare
					? TL.run
					: p.pid === PID.sh
						? TL.shIn
						: TL.hostIn + 0.15 + i * MO.stagger * 2;
			applyAppear(el, t, at);
			if (i !== SH) {
				// unshare 는 명령을 친 순간 생기며 한 번 반짝인다. 나머지는 늘 평소 모양이다
				const f = p.pid === PID.unshare ? flash(t, TL.run + MO.enter * 0.5) : 0;
				putBox(el, KIND.proc, f, { hot: "accent", glow: f });
			}
		});
		applyAppear(nsPanel, t, TL.nsIn);
		applyAppear(nsChip, t, TL.nsProc);
		// 같은 process 두 칸: 이어지는 동안(B2)은 지금 봐야 할 것(accent), 그 뒤로는 평소 모양
		const pair = t >= B2 && t < B3;
		const born = flash(t, TL.shIn + MO.enter * 0.5);
		putBox(hostChips[SH], KIND.proc, pair ? 1 : born, {
			hot: "accent",
			glow: pair ? 0.5 : born,
		});
		const bornNs = flash(t, TL.nsProc + MO.enter * 0.5);
		putBox(nsChip, KIND.proc, pair ? 1 : bornNs, {
			hot: "accent",
			glow: pair ? 0.5 : bornNs,
		});
		// "같은 process" 글자도 두 칸과 함께 켜졌다가, 초점이 다음으로 넘어가면 회색으로 내려간다
		applyAppear(same, t, TL.link + 0.3);
		put(same, "class", pair ? `${SAME_CLS} ctr-hot` : SAME_CLS);
		put(same, "--xk-glow-k", num(0.8 + 0.2 * pulse(t - B2)));
		hidden.forEach((h, i) => {
			applyAppear(h.el, t, TL.nsIn + 0.15);
			// "host 의 것은 안 보인다": 이름은 흐리게 남기고 판정 글자가 red 로 나타난다
			const at = TL.hidden[i];
			const on = t >= at;
			put(h.text, "opacity", num(on ? tween(t, at, MO.enter) : 0));
			put(
				h.text,
				"textShadow",
				glowShadow("red", "sm", on ? 0.5 + flash(t, at + 0.1) : 0),
			);
		});

		// namespace 8칸은 처음부터 깔려 있다. 명령이 새로 만든 것(pid · mnt)은 그 순간 green 이 되고,
		// "8종류다" 에서는 clone() · unshare() 에 넣는 flag 가 차례로 blue 로 켜진다
		applyAppear(head, t, TL.nsGrid);
		chips.forEach((c, i) => {
			applyAppear(c.el, t, TL.nsGrid + 0.1 + i * MO.stagger);
			const made = c.isMade && t >= madeFlashAt;
			const f = c.isMade ? flash(t, madeFlashAt) : 0;
			putBox(c.el, KIND.view, made ? 1 : 0, {
				hot: "green",
				fill: f,
				glow: made ? 0.25 + f : 0,
			});
			const lit = t >= chipAt(i);
			put(c.flag, "class", lit ? "ctr-info" : "ctr-dim");
			put(
				c.flag,
				"textShadow",
				glowShadow("blue", "sm", lit ? flash(t, chipAt(i), MO.flash * 2) : 0),
			);
			if (c.made) {
				put(c.made, "opacity", num(made ? tween(t, madeFlashAt, MO.enter) : 0));
				put(
					c.made,
					"textShadow",
					glowShadow("green", "sm", made ? 0.5 + f : 0),
				);
			}
		});
		fadeIn(note, t, TL.nsNote);
	}

	// 가로선: host 의 PID 4321 칸 ↔ namespace 안의 PID 1 칸
	function back(ctx, t) {
		if (t < TL.link) return;
		const p = tween(t, TL.link, TL.linkDur);
		const x0 = INSET + chipW;
		const x1 = x0 + (nsX + INSET - x0) * p;
		const pair = t >= B2 && t < B3;
		const points = [
			[x0, linkY],
			[x1, linkY],
		];
		// 잇는 동안은 화면에서 하나뿐인 lg 다. 초점이 넘어간 뒤에는 빛 없이 회색 선으로 남는다
		if (pair) {
			drawHalo(ctx, "accent", "lg", 0.7 + 0.3 * pulse(t - B2), {
				type: "line",
				points,
				width: 3,
			});
		}
		ctx.strokeStyle = pair ? C.accent : C.dim;
		ctx.lineWidth = 3;
		ctx.lineCap = "round";
		ctx.beginPath();
		ctx.moveTo(x0, linkY);
		ctx.lineTo(x1, linkY);
		ctx.stroke();
	}

	const status = (t) => {
		const ran = t >= TL.shIn;
		const inNs = t >= TL.nsProc;
		const pair = t >= B2 && t < B3;
		const items = [
			{
				label: "host PID",
				value: ran ? String(PID.sh) : "-",
				changedAt: TL.shIn,
			},
			{
				label: "namespace 안 PID",
				value: inNs ? String(NS_PID.sh) : "-",
				tone: pair ? "accent" : undefined,
				changedAt: TL.nsProc,
			},
		];
		if (t >= TL.made) {
			items.push({
				label: "새로 만든 namespace",
				value: NAMESPACES.filter((n) => n.made)
					.map((n) => n.name)
					.join(" · "),
				tone: "good",
				changedAt: TL.made,
			});
		}
		return items;
	};

	const cues = [
		{ t: TL.shIn, id: "pop" }, // host 목록에 sh (PID 4321) 가 생긴다
		{ t: TL.nsProc, id: "pop", gain: 0.8 }, // namespace 안에 sh (PID 1) 가 생긴다
		{ t: TL.link, id: "tick" }, // 두 칸을 잇는 accent 선이 그어진다
		{ t: TL.hidden[0], id: "err", gain: 0.7 }, // 첫 "안 보임" 이 red 로 뜬다
		{ t: TL.chips, id: "tick", gain: 0.7 }, // flag 글자가 차례로 blue 로 바뀌기 시작한다 (값이 바뀜)
	].filter((c) => c.t >= S.namespace && c.t < S.cgroup);

	return {
		draw,
		back,
		status,
		cues,
		texts: [
			HOST_PROCS,
			NAMESPACES,
			HIDDEN_TEXT,
			SAME_TEXT,
			NS_HEAD,
			NS_MADE,
			NS_NOTE,
			"host 에서 본 process 새 PID namespace 안에서 본 process PID host PID namespace 안 PID 새로 만든 namespace -",
		],
	};
}
