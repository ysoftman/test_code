// 05: runtime. runc 는 config.json 에 적힌 대로 namespace 와 cgroup 을 만들고 process 를 시작한다.
// layer 를 겹치는 일(04)은 runc 몫이 아니다. containerd 가 미리 겹쳐 mount 해 둔 directory 를 root 로 받아
// 그리로 pivot_root 할 뿐이다 (data.js 머리말의 출처).
// 왼쪽은 config.json 발췌, 오른쪽은 runc 와 그것이 만드는 container 다. config 의 줄 묶음이 하나씩 읽혀
// container 안의 칸(namespaces · resources → cgroup · root → rootfs)이 되고, 다 갖춘 뒤 process 가 시작한다
import {
	alphaColor,
	applyAppear,
	drawHalo,
	ease,
	flash,
	lerp,
	node,
	pulse,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	CFG,
	CFG_TITLE,
	CONFIG,
	CTR_NAME,
	CTR_PROC,
	INSIDE_PID,
	PARTS,
	PROC_STATE,
	RT_NOTES,
	RUN_NOTE,
	RUNC,
	S,
	TL,
} from "./data.js";
import { boxCls, fadeIn, num, paneTitle, place } from "./lib.js";

export function buildRuntime(X, root) {
	const { W, H, C, KIND, MO, BOX, INSET, INSET_Y, TITLE_GAP, CHIP2 } = X;
	const { LINE2, chip2 } = X;

	// ───────── 시각 ─────────
	const PROC_FLY = TL.procIn - 0.5;
	// config 의 줄 묶음을 읽는 차례. 묶음마다 점 하나가 config → runc → container 의 제 칸으로 날아간다
	const GROUPS = [
		...PARTS.map((p, i) => ({
			key: p.key,
			kind: KIND[p.kind],
			at: TL.part[i],
		})),
		{ key: "process", kind: "dim", at: PROC_FLY },
	].map((g, i, list) => ({
		...g,
		lines: CFG[g.key],
		land: g.at + (g.key === "process" ? TL.procIn - PROC_FLY : TL.partFly),
		until: list[i + 1]?.at ?? TL.running,
	}));

	// ───────── 배치 ─────────
	const NOTE_Y = H - RT_NOTES.length * LINE2; // 아래 주석 두 줄
	const BOTTOM = NOTE_Y - 10;
	const cardY = TITLE_GAP;
	const cardW = 600;
	const cardH = BOTTOM - cardY;
	const lineH = (cardH - TITLE_GAP - INSET_Y) / CONFIG.length;
	const lineTop = (i) => cardY + TITLE_GAP + i * lineH;
	const RX = cardW + 44;
	const RW = W - RX;
	const runcY = cardY;
	const frameY = runcY + CHIP2 + 46;
	const frameH = BOTTOM - frameY;
	const SLOTS = PARTS.length + 1; // 칸 셋과 process
	const FRAME_TOP = TITLE_GAP + 8;
	const slotGap =
		(frameH - FRAME_TOP - SLOTS * CHIP2 - INSET_Y - 8) / (SLOTS - 1);
	const slotY = (i) => frameY + FRAME_TOP + i * (CHIP2 + slotGap);
	const slotX = RX + INSET;
	const slotW = RW - 2 * INSET;
	const downX = RX + RW - 40; // runc → container 화살표. container 제목(왼쪽)과 겹치지 않는 자리다
	const NOTE_W = 300;
	const runcMidY = runcY + CHIP2 / 2;

	// ───────── DOM ─────────

	const card = place(root, boxCls(KIND.host), 0, cardY, cardW, cardH);
	paneTitle(card, CFG_TITLE);
	const lines = CONFIG.map((text, i) => {
		const el = place(
			root,
			"ctr-cfg",
			INSET,
			lineTop(i),
			cardW - 2 * INSET,
			lineH,
			text,
		);
		el.style.lineHeight = `${num(lineH)}px`;
		return el;
	});
	const lineGroup = CONFIG.map((_, i) =>
		GROUPS.find((g) => i >= g.lines[0] && i <= g.lines[1]),
	);

	const runc = chip2(
		root,
		KIND.host,
		RX,
		runcY,
		RW,
		`${RUNC.name} · ${RUNC.role}`,
		RUNC.note,
		"ctr-bar",
	);
	const runNote = place(
		root,
		"ctr-note ctr-small ctr-right",
		downX - 16 - NOTE_W,
		runcY + CHIP2 + (46 - LINE2) / 2,
		NOTE_W,
		LINE2,
		RUN_NOTE,
	);
	const frame = place(root, boxCls(KIND.view), RX, frameY, RW, frameH);
	paneTitle(frame, `container ${CTR_NAME}`);
	// 아직 채워지지 않은 자리 (얇은 점선). 제 칸이 오면 사라진다
	const holes = GROUPS.map((g, i) => {
		const el = place(root, "ctr-slot", slotX, slotY(i), slotW, CHIP2);
		return { el, until: g.land };
	});
	const parts = PARTS.map((p, i) => ({
		...chip2(root, KIND[p.kind], slotX, slotY(i), slotW, p.name, p.note),
		kind: KIND[p.kind],
		land: GROUPS[i].land,
	}));
	const proc = chip2(
		root,
		KIND.proc,
		slotX,
		slotY(PARTS.length),
		slotW,
		CTR_PROC,
		"",
	);
	proc.l2.classList.add("ctr-split");
	node(proc.l2, "span", "", INSIDE_PID);
	const procState = node(proc.l2, "span", "");

	const notes = RT_NOTES.map((n, i) => ({
		el: place(
			root,
			"ctr-note ctr-small",
			0,
			NOTE_Y + i * LINE2,
			W,
			LINE2,
			n.text,
		),
		at: TL[n.at],
	}));
	const ROOT = PARTS.findIndex((p) => p.key === "root");

	// ───────── 그리기 ─────────

	function draw(t) {
		applyAppear(card, t, TL.cardIn);
		lines.forEach((el, i) => {
			applyAppear(el, t, TL.cardIn + 0.1 + i * 0.02);
			// 읽은 줄은 또렷해진다. 아직 읽지 않은 줄과 묶음에 들지 않은 줄은 흐리다
			const g = lineGroup[i];
			put(el, "class", `ctr-cfg ${g && t >= g.at ? "ctr-fg" : "ctr-dim"}`);
		});

		// "runc 는 … 만든다" 자막 동안은 runc 가 "지금 봐야 할 것" 이다. 자막이 root 로 넘어가면 회색으로 돌아간다
		applyAppear(runc.el, t, TL.runcIn);
		const lead = t >= TL.runcIn && t < TL.runcEnd;
		putBox(runc.el, KIND.host, lead ? 1 : 0, {
			hot: "accent",
			glow: lead ? 0.7 + 0.3 * pulse(t - TL.runcIn) : 0,
			glowSize: "lg",
		});
		put(runc.l1, "class", lead ? "ctr-l1 ctr-hot" : "ctr-l1");
		applyAppear(runNote, t, TL.arrowIn + 0.3);

		applyAppear(frame, t, TL.arrowIn + 0.3);
		const born = flash(t, TL.arrowIn + 0.3 + MO.enter * 0.5);
		const started = flash(t, TL.running);
		putBox(frame, KIND.view, Math.max(born, started), {
			glow: Math.max(born, started),
		});
		for (const h of holes) applyAppear(h.el, t, TL.arrowIn + 0.45, h.until);
		parts.forEach((p, i) => {
			applyAppear(p.el, t, p.land);
			// 칸은 도착한 순간 제 종류 색으로 켜졌다 평소 모양으로 돌아온다.
			// root 칸은 "root 는 …" 자막이 설명하는 동안 켜져 있다 (그동안 화면의 lg 는 이것 하나다)
			const f = flash(t, p.land, MO.flash * 2);
			const now = i === ROOT && t >= p.land && t < TL.rootEnd;
			putBox(p.el, p.kind, now ? 1 : f, {
				glow: now ? 0.6 + f : f,
				glowSize: now ? "lg" : "md",
			});
		});
		// process: 환경이 다 갖춰진 뒤 created, start 로 running 이 된다
		applyAppear(proc.el, t, TL.procIn);
		const running = t >= TL.running;
		put(procState, "text", running ? PROC_STATE.running : PROC_STATE.created);
		put(procState, "class", running ? "ctr-good" : "ctr-dim");
		putBox(proc.el, KIND.proc, running ? 1 : 0, {
			hot: "green",
			fill: running ? 0.5 + 0.5 * started : 0,
			glow: running ? 0.6 + started : 0,
			glowSize: "lg",
		});
		for (const n of notes) fadeIn(n.el, t, n.at);
	}

	const arrow = (ctx, x0, y0, x1, y1) => {
		const a = Math.atan2(y1 - y0, x1 - x0);
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1, y1);
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x1 - 10 * Math.cos(a - 0.5), y1 - 10 * Math.sin(a - 0.5));
		ctx.lineTo(x1 - 10 * Math.cos(a + 0.5), y1 - 10 * Math.sin(a + 0.5));
		ctx.closePath();
		ctx.fill();
	};

	function back(ctx, t) {
		const alpha = ctx.globalAlpha;
		// 읽는 묶음 뒤에는 그 종류 색 띠가 깔리고, 읽은 묶음의 왼쪽에는 색 막대가 남는다
		for (const g of GROUPS) {
			if (t < g.at) continue;
			const y = lineTop(g.lines[0]);
			const h = (g.lines[1] - g.lines[0] + 1) * lineH;
			const now = t < g.until ? 1 : 1 - tween(t, g.until, MO.exit);
			const color = g.kind === "dim" ? C.fg : C[g.kind];
			ctx.globalAlpha = alpha * tween(t, g.at, 0.2);
			ctx.fillStyle = alphaColor(color, 0.08 + 0.16 * now);
			ctx.fillRect(BOX.border, y, cardW - 2 * BOX.border, h);
			ctx.fillStyle = color;
			ctx.fillRect(BOX.border, y, 4, h);
		}
		// config.json → runc → container
		const shown = tween(t, TL.arrowIn, MO.enter);
		if (shown > 0) {
			ctx.globalAlpha = alpha * shown;
			ctx.strokeStyle = C.dim;
			ctx.fillStyle = C.dim;
			ctx.lineWidth = 2;
			arrow(ctx, cardW + 6, runcMidY, RX - 6, runcMidY);
			const down = tween(t, TL.arrowIn + 0.3, MO.enter);
			if (down > 0) {
				ctx.globalAlpha = alpha * down;
				arrow(ctx, downX, runcY + CHIP2 + 6, downX, frameY - 4);
			}
		}
		ctx.globalAlpha = alpha;
	}

	// 날아가는 점: config 의 묶음(오른쪽 끝) → runc → container 안의 제 칸
	function front(ctx, t) {
		GROUPS.forEach((g, i) => {
			if (t < g.at || t >= g.land) return;
			const p = (t - g.at) / (g.land - g.at);
			const y0 = (lineTop(g.lines[0]) + lineTop(g.lines[1] + 1)) / 2;
			const via = [RX + 40, runcMidY];
			const to = [slotX + 40, slotY(i) + CHIP2 / 2];
			const from = [cardW - 20, y0];
			const [a, b, q] =
				p < 0.5
					? [from, via, ease.inOutCubic(p * 2)]
					: [via, to, ease.inOutCubic(p * 2 - 1)];
			const x = lerp(a[0], b[0], q);
			const y = lerp(a[1], b[1], q);
			const color = g.kind === "dim" ? C.fg : C[g.kind];
			const shape = { type: "circle", cx: x, cy: y, r: 8 };
			drawHalo(ctx, color, "md", 1, shape, { layers: 2 });
			ctx.fillStyle = color;
			ctx.beginPath();
			ctx.arc(x, y, 8, 0, Math.PI * 2);
			ctx.fill();
		});
	}

	const status = (t) => {
		const made = parts.filter((p) => t >= p.land).length;
		const items = [
			{ label: "runtime", value: RUNC.name },
			{
				label: "갖춘 것",
				value: `${made} / ${PARTS.length}`,
				changedAt: parts.map((p) => p.land),
			},
		];
		if (t >= TL.procIn) {
			const running = t >= TL.running;
			items.push({
				label: "status",
				value: running ? "running" : "created",
				tone: running ? "good" : undefined,
				changedAt: TL.running,
			});
		}
		return items;
	};

	const cues = [
		{ t: TL.runcIn, id: "pop" }, // runc 가 accent 로 나타난다
		{ t: GROUPS[0].at, id: "move" }, // namespaces 묶음에서 점이 떠난다
		{ t: GROUPS[0].land, id: "pop" }, // namespaces 칸이 violet 로 켜진다
		{ t: GROUPS[1].land, id: "pop", gain: 0.7 }, // cgroup 칸이 indigo 로 켜진다
		{ t: GROUPS[2].land, id: "pop", gain: 0.7 }, // rootfs 칸이 cyan 으로 켜진다 (자막의 "root")
		{ t: TL.running, id: "ok" }, // process 칸이 green (running) 이 된다
	].filter((c) => c.t >= S.runtime && c.t < S.recap);

	return {
		draw,
		back,
		front,
		status,
		cues,
		texts: [
			CONFIG,
			CFG_TITLE,
			RUNC,
			RUN_NOTE,
			PARTS,
			PROC_STATE,
			RT_NOTES,
			CTR_NAME,
			CTR_PROC,
			INSIDE_PID,
			"container runtime 갖춘 것 status created running / ·",
		],
	};
}
