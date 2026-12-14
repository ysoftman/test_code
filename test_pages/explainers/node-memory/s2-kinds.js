// 02: anon 과 페이지 캐시. 위에 process 와 disk, 가운데에 RAM 페이지 칸, 아래에 두 종류의 카드가 있다.
// process 가 heap · stack 으로 쓰는 페이지(anon, blue)와 disk 에서 읽은 파일 페이지(페이지 캐시, cyan)가 RAM 을 채운다.
// free 가 바닥나면 커널이 캐시를 회수해 그 자리를 anon 에 준다. 캐시마저 없으면 OOM kill 로 anon 이 풀린다.
// 칸은 back canvas, 날아가는 페이지는 front canvas 에 그린다
import {
	alphaColor,
	applyAppear,
	ease,
	flash,
	lerp,
	node,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	ANON1,
	CARDS,
	DISK,
	FILE_N,
	KINDS_LEGEND,
	KINDS_STATE,
	OOM_NOTE,
	PAGES,
	PROC,
	RAM_COLS,
	RAM_ROWS,
	RAM_TITLE,
	S,
	TL,
} from "./data.js";
import {
	boxCls,
	fadeIn,
	legendHtml,
	paintSeg,
	paneTitle,
	place,
	span,
} from "./lib.js";

export function buildKinds(X, root) {
	const { W, H, C, KIND, BOX, INSET, INSET_Y, TITLE_GAP, CHIP2, LINE2 } = X;
	const { chip2 } = X;

	// ───────── 배치 ─────────
	const TOP_W = 380;
	const RAM_Y = CHIP2 + 64; // process · disk 아래. 그 사이를 페이지가 날아간다
	const CELL_GAP = 8;
	const CELL_H = 56;
	const cellW = (W - 2 * INSET - (RAM_COLS - 1) * CELL_GAP) / RAM_COLS;
	const gridX = INSET;
	const gridY = RAM_Y + TITLE_GAP + 8;
	const gridH = RAM_ROWS * CELL_H + (RAM_ROWS - 1) * CELL_GAP;
	const RAM_H = TITLE_GAP + 8 + gridH + 14;
	const LEG_Y = RAM_Y + RAM_H + 12;
	const cardY = LEG_Y + LINE2 + 28;
	const cardH = H - cardY;
	const CARD_GAP = 24;
	const cardW = (W - CARD_GAP) / 2;
	const cardLine = (cardH - (BOX.border + TITLE_GAP - BOX.grow) - INSET_Y) / 3;
	const cell = (p) => {
		const col = p % RAM_COLS;
		const row = Math.floor(p / RAM_COLS);
		return {
			x: gridX + col * (cellW + CELL_GAP),
			y: gridY + row * (CELL_H + CELL_GAP),
		};
	};
	const SRC = {
		proc: { x: TOP_W / 2, y: CHIP2 },
		disk: { x: W - TOP_W / 2, y: CHIP2 },
	};

	// ───────── 시각: 페이지마다 차지한 것의 기록 ─────────
	// occ[p]: [{ at, kind, why }] 시각 순. kind: anon · file · free. why: 회수(reclaim) · OOM(kill) 으로 비었는지
	const occ = Array.from({ length: PAGES }, () => []);
	const flights = [];
	const arrive = (p, kind, start, src) => {
		const end = start + TL.fly;
		flights.push({ p, kind, src, start, end });
		occ[p].push({ at: end, kind });
	};
	for (let k = 0; k < ANON1; k++)
		arrive(k, "anon", TL.anon0 + k * TL.anonGap, "proc");
	for (let k = 0; k < FILE_N; k++)
		arrive(ANON1 + k, "file", TL.file0 + k * TL.fileGap, "disk");
	const FREE1 = PAGES - ANON1 - FILE_N;
	for (let k = 0; k < FREE1; k++)
		arrive(ANON1 + FILE_N + k, "anon", TL.press0 + k * TL.pressGap, "proc");
	// 회수: 먼저 읽은 캐시부터 비우고, 빈 자리를 anon 이 바로 받는다
	const RECLAIM_FADE = 0.35;
	for (let k = 0; k < FILE_N; k++) {
		const p = ANON1 + k;
		const at = TL.rec0 + k * TL.recGap;
		occ[p].push({ at, kind: "free", why: "reclaim" });
		arrive(p, "anon", at + 0.15, "proc");
	}
	// OOM kill: process 가 죽어 그 anon 이 한꺼번에 풀린다 (열마다 조금씩 어긋나게)
	const KILL_FADE = 0.5;
	for (let p = 0; p < PAGES; p++) {
		occ[p].push({
			at: TL.oomFree + (p % RAM_COLS) * 0.02,
			kind: "free",
			why: "kill",
		});
	}
	for (const list of occ) list.sort((a, b) => a.at - b.at);
	const stateAt = (p, t) => {
		let cur = null;
		let prev = null;
		for (const e of occ[p]) {
			if (e.at > t) break;
			prev = cur;
			cur = e;
		}
		return { cur, prev };
	};
	const countAt = (t) => {
		const n = { anon: 0, file: 0, free: 0 };
		for (let p = 0; p < PAGES; p++) n[stateAt(p, t).cur?.kind ?? "free"]++;
		return n;
	};

	// ───────── DOM ─────────
	const proc = chip2(root, KIND.proc, 0, 0, TOP_W, PROC.name, PROC.note);
	const disk = chip2(
		root,
		KIND.disk,
		W - TOP_W,
		0,
		TOP_W,
		DISK.name,
		DISK.note,
	);
	const ram = place(root, boxCls("dim"), 0, RAM_Y, W, RAM_H);
	paneTitle(ram, RAM_TITLE);
	const legend = place(
		root,
		"nmem-note nmem-small nmem-legend",
		0,
		LEG_Y,
		W,
		LINE2,
	);
	legend.innerHTML = legendHtml(KINDS_LEGEND);
	const STATE_W = 560;
	const state = place(
		root,
		"nmem-note nmem-small nmem-right",
		W - STATE_W,
		LEG_Y,
		STATE_W,
		LINE2,
	);
	const cards = CARDS.map((c, i) => {
		const kind = KIND[c.key];
		const el = place(
			root,
			boxCls(kind, "nmem-card"),
			i * (cardW + CARD_GAP),
			cardY,
			cardW,
			cardH,
		);
		el.style.setProperty("--nmem-card-line", `${cardLine}px`);
		paneTitle(el, c.title);
		const lines = c.lines.map((l) => node(el, "div", "nmem-fg", l));
		return { el, kind, lines };
	});
	const cardAt = [TL.anonCard, TL.fileCard];

	// ───────── 그리기 ─────────

	const stateHtml = (t) => {
		if (t >= TL.oom) return span("nmem-bad", KINDS_STATE.oom);
		if (t >= TL.stuck) return span("nmem-warn", KINDS_STATE.stuck);
		if (t >= TL.rec0) return span("nmem-good", KINDS_STATE.reclaim);
		if (t >= TL.press0) return span("nmem-warn", KINDS_STATE.low);
		return "";
	};

	function draw(t) {
		applyAppear(proc.el, t, TL.procIn);
		applyAppear(disk.el, t, TL.diskIn);
		applyAppear(ram, t, TL.ramIn);
		applyAppear(legend, t, TL.ramIn + 0.2);
		applyAppear(state, t, TL.press0);
		put(state, "html", stateHtml(t));

		// process: OOM kill 이 되면 red 로 켜지고 설명 줄이 바뀐다
		const killed = t >= TL.oom;
		putBox(proc.el, KIND.proc, killed ? 1 : 0, {
			hot: "red",
			glow: killed ? 0.6 + flash(t, TL.oom) : 0,
		});
		put(proc.l2, "html", killed ? span("nmem-bad", OOM_NOTE) : PROC.note);
		// disk: 파일을 읽어 줄 때 한 번 켜진다
		const diskOn = flash(t, TL.file0);
		putBox(disk.el, KIND.disk, diskOn, { glow: diskOn });
		// RAM: free 도 캐시도 없어 막혔을 때 비교 색(yellow)으로 짚는다
		const stuck = t >= TL.stuck && t < TL.oom;
		putBox(ram, "dim", stuck ? 1 : 0, {
			hot: "yellow",
			fill: 0,
			glow: stuck ? 0.5 + flash(t, TL.stuck) : 0,
		});

		cards.forEach((c, i) => {
			fadeIn(c.el, t, cardAt[i]);
			const f = flash(t, cardAt[i] + 0.2);
			putBox(c.el, c.kind, f, { glow: f });
		});
		// 카드의 셋째 줄: 회수가 시작되면 캐시 쪽이 green, 막히면 anon 쪽이 red 로 켜진다
		put(cards[1].lines[2], "class", t >= TL.rec0 ? "nmem-good" : "nmem-fg");
		put(cards[0].lines[2], "class", t >= TL.stuck ? "nmem-bad" : "nmem-fg");
	}

	const colorOf = (kind) => (kind === "anon" ? C.blue : C.cyan);

	function back(ctx, t) {
		if (t < TL.ramIn) return;
		const a = tween(t, TL.ramIn, 0.45);
		ctx.save();
		ctx.globalAlpha *= a;
		for (let p = 0; p < PAGES; p++) {
			const { x, y } = cell(p);
			paintSeg(ctx, C, "free", x, y, cellW, CELL_H);
			const { cur, prev } = stateAt(p, t);
			if (!cur) continue;
			if (cur.kind !== "free") {
				paintSeg(
					ctx,
					C,
					cur.kind === "anon" ? "anon" : "active",
					x,
					y,
					cellW,
					CELL_H,
				);
				// OOM kill 순간부터 풀리기 전까지: 죽은 process 의 anon 이 red 테두리로 켜진다
				if (cur.kind === "anon" && t >= TL.oom) {
					ctx.strokeStyle = alphaColor(C.red, 0.5 + 0.5 * flash(t, TL.oom));
					ctx.lineWidth = 2;
					ctx.strokeRect(x + 1, y + 1, cellW - 2, CELL_H - 2);
				}
				continue;
			}
			// 막 비운 칸: 앞의 것이 사라지며 이유의 색(회수 green · kill red)으로 테두리가 남는다
			if (!prev || prev.kind === "free") continue;
			const dur = cur.why === "kill" ? KILL_FADE : RECLAIM_FADE;
			const k = 1 - tween(t, cur.at, dur, ease.inCubic);
			if (k <= 0) continue;
			paintSeg(
				ctx,
				C,
				prev.kind === "anon" ? "anon" : "active",
				x,
				y,
				cellW,
				CELL_H,
				k,
			);
			ctx.strokeStyle = alphaColor(cur.why === "kill" ? C.red : C.green, k);
			ctx.lineWidth = 2;
			ctx.strokeRect(x + 1, y + 1, cellW - 2, CELL_H - 2);
		}
		ctx.restore();
	}

	// 날아가는 페이지: 작은 네모가 process · disk 에서 제 칸으로 간다
	const FLY = 26;
	function front(ctx, t) {
		for (const f of flights) {
			if (t < f.start || t >= f.end) continue;
			const p = ease.inOutCubic((t - f.start) / (f.end - f.start));
			const to = cell(f.p);
			const s = SRC[f.src];
			const x = lerp(s.x, to.x + cellW / 2, p) - FLY / 2;
			const y = lerp(s.y, to.y + CELL_H / 2, p) - FLY / 2;
			ctx.fillStyle = alphaColor(colorOf(f.kind), 0.9);
			ctx.fillRect(x, y, FLY, FLY);
		}
	}

	const status = (t) => {
		const n = countAt(t);
		return [
			{ label: "anon", value: `${n.anon} 페이지`, tone: "blue" },
			{ label: "페이지 캐시", value: `${n.file} 페이지`, tone: "cyan" },
			{
				label: "free",
				value: `${n.free} 페이지`,
				tone: n.free === 0 ? "warn" : undefined,
			},
		];
	};

	const cues = [
		{ t: TL.anon0, id: "pop", gain: 0.6 }, // 첫 anon 페이지가 나간다
		{ t: TL.file0, id: "move" }, // disk 에서 파일 페이지를 읽는다
		{ t: TL.press0, id: "tick" }, // free 가 바닥나 간다
		{ t: TL.rec0, id: "ok" }, // 캐시를 회수한다
		{ t: TL.oom, id: "err" }, // OOM kill
	].filter((c) => c.t >= S.kinds && c.t < S.lists);

	return {
		draw,
		back,
		front,
		status,
		cues,
		texts: [PROC, DISK, RAM_TITLE, KINDS_LEGEND, KINDS_STATE, CARDS, OOM_NOTE],
	};
}
