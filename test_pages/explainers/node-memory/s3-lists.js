// 03: active 와 inactive. 커널은 파일 페이지를 두 목록에 둔다. 왼쪽에 disk, 오른쪽에 위 Inactive(file) · 아래
// Active(file) 목록이 있고, 목록은 왼쪽이 머리(최근), 오른쪽이 끝(오래됨)이다.
// 처음 읽은 페이지는 inactive 머리로 들어가고, 거기서 한 번 더 읽히면 active 로 오른다. 메모리가 모자라면 inactive
// 끝부터 회수하고, 고친(dirty) 페이지는 먼저 디스크에 쓴다. active 끝은 inactive 로 내려간다.
// 페이지 칸은 DOM, 디스크에 쓰는 길과 그 위의 페이지는 front canvas 에 그린다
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
import { DISK, FPAGES, LANES, LIST_NOTES, LIST_TEXT, S, TL } from "./data.js";
import { boxCls, fadeIn, num, paneTitle, place, span } from "./lib.js";

export function buildLists(X, root) {
	const { W, H, C, KIND, MO, INSET, TITLE_GAP, CHIP2, LINE1, LINE2 } = X;
	const { chip2 } = X;

	// ───────── 배치 ─────────
	const PATH_Y = 48; // 디스크에 쓰는 길 (목록 위)
	const DISK_W = 220;
	const LANE_X = DISK_W + 40;
	const LANE_W = W - LANE_X;
	const LANE_H = TITLE_GAP + 8 + CHIP2 + 12;
	const LANE_Y = { inactive: 72, active: 72 + LANE_H + 80 };
	const SLOT_GAP = 12;
	const SLOTS = 4;
	const slotW = (LANE_W - 2 * INSET - (SLOTS - 1) * SLOT_GAP) / SLOTS;
	const slotPos = (lane, i) => ({
		x: LANE_X + INSET + i * (slotW + SLOT_GAP),
		y: LANE_Y[lane] + TITLE_GAP + 8,
	});
	const diskPos = { x: 0, y: LANE_Y.inactive + TITLE_GAP + 8 };
	const HEAD_Y = LANE_Y.active + LANE_H + 12;
	const PRESS_Y = HEAD_Y + LINE2 + 26;
	const NOTE_Y = [H - 2 * LINE2 - 4, H - LINE2];

	// ───────── 시각: 목록의 차례 ─────────
	// 사건마다 두 목록의 모양을 미리 계산해 둔다 (머리가 0)
	const EVENTS = [
		{ at: TL.reads[0], op: "read", page: "idx1" },
		{ at: TL.reads[1], op: "read", page: "log1" },
		{ at: TL.reads[2], op: "read", page: "idx2" },
		{ at: TL.reads[3], op: "write", page: "log2" },
		{ at: TL.reads[4], op: "promote", page: "idx1" },
		{ at: TL.reads[5], op: "promote", page: "idx2" },
		{ at: TL.reclaim1, op: "reclaim", page: "log1" },
		{ at: TL.reclaim2, op: "reclaim", page: "log2" },
		{ at: TL.demote, op: "demote", page: "idx1" },
	];
	const snaps = [];
	{
		const L = { inactive: [], active: [] };
		for (const ev of EVENTS) {
			const drop = (lane) => {
				L[lane] = L[lane].filter((k) => k !== ev.page);
			};
			if (ev.op === "read" || ev.op === "write") L.inactive.unshift(ev.page);
			else if (ev.op === "promote") {
				drop("inactive");
				L.active.unshift(ev.page);
			} else if (ev.op === "reclaim") drop("inactive");
			else if (ev.op === "demote") {
				drop("active");
				L.inactive.unshift(ev.page);
			}
			const snap = {};
			for (const lane of ["inactive", "active"]) {
				L[lane].forEach((k, i) => {
					snap[k] = { lane, i };
				});
			}
			snaps.push({
				snap,
				n: { inactive: L.inactive.length, active: L.active.length },
			});
		}
	}
	const EMPTY = { snap: {}, n: { inactive: 0, active: 0 } };
	const eventAt = (t) => {
		let k = -1;
		EVENTS.forEach((ev, i) => {
			if (t >= ev.at) k = i;
		});
		return k;
	};
	const timesOf = (op, page) =>
		EVENTS.filter((e) => e.op === op && e.page === page).map((e) => e.at);
	const WRITE_END = TL.writeback + TL.writeDur;

	// ───────── DOM ─────────
	const disk = chip2(
		root,
		KIND.disk,
		diskPos.x,
		diskPos.y,
		DISK_W,
		DISK.name,
		DISK.note,
	);
	const lanes = Object.fromEntries(
		["inactive", "active"].map((lane) => {
			const el = place(
				root,
				boxCls("dim"),
				LANE_X,
				LANE_Y[lane],
				LANE_W,
				LANE_H,
			);
			paneTitle(el, LANES[lane]);
			return [lane, el];
		}),
	);
	const head = place(
		root,
		"nmem-note nmem-small",
		LANE_X + INSET,
		HEAD_Y,
		null,
		LINE2,
		LIST_TEXT.head,
	);
	const TAIL_W = 260;
	const tail = place(
		root,
		"nmem-note nmem-small nmem-right",
		W - INSET - TAIL_W,
		HEAD_Y,
		TAIL_W,
		LINE2,
		LIST_TEXT.tail,
	);
	// 길의 가로 구간(disk 가운데 ~ inactive 머리 칸 가운데)의 가운데 위
	const WRITE_W = 240;
	const RISE_IN = 16; // 길이 올라가는 자리: 페이지 오른쪽 끝에서 이만큼 안
	const writeMid =
		(DISK_W / 2 + slotPos("inactive", 0).x + slotW - RISE_IN) / 2;
	const writeLabel = place(
		root,
		"nmem-note nmem-small nmem-center nmem-path",
		writeMid - WRITE_W / 2,
		PATH_Y - LINE2 - 8,
		WRITE_W,
		LINE2,
		LIST_TEXT.write,
	);
	const pressure = place(
		root,
		"nmem-note nmem-warn",
		LANE_X,
		PRESS_Y,
		null,
		LINE1,
		LIST_TEXT.pressure,
	);
	const notes = LIST_NOTES.map((text, i) =>
		place(root, "nmem-note nmem-small", 0, NOTE_Y[i], W, LINE2, text),
	);
	const pages = FPAGES.map((f) => {
		const c = chip2(root, KIND.file, 0, 0, slotW, f.name, "");
		c.l2.classList.add("nmem-split");
		node(c.l2, "span", "", f.note);
		const tag = node(c.l2, "span", "");
		return {
			...c,
			f,
			tag,
			reads: [...timesOf("read", f.key), ...timesOf("promote", f.key)],
			promotes: timesOf("promote", f.key),
			demotes: timesOf("demote", f.key),
		};
	});

	// ───────── 그리기 ─────────

	function pageTag(pg, t, leaving) {
		if (leaving) return span("nmem-good", LIST_TEXT.reclaim);
		if (pg.f.dirty) {
			return t >= WRITE_END
				? span("nmem-good", LIST_TEXT.clean)
				: span("nmem-warn", LIST_TEXT.dirty);
		}
		const n = pg.reads.filter((at) => t >= at).length;
		const text = `${LIST_TEXT.read} ${n}`;
		return n > 1 ? span("nmem-good", text) : text;
	}

	function draw(t) {
		applyAppear(disk.el, t, TL.diskBox);
		const diskOn = flash(t, [TL.reads[0], TL.reads[1], TL.reads[2], WRITE_END]);
		putBox(disk.el, KIND.disk, diskOn, { glow: diskOn });

		applyAppear(lanes.inactive, t, TL.laneIn);
		applyAppear(lanes.active, t, TL.laneIn + 0.1);
		// inactive: 메모리가 모자란 동안 비교 색(yellow)으로 켜진다 (끝부터 회수하는 목록)
		const pressOn = t >= TL.pressure && t < TL.reclaim2 + MO.move;
		putBox(lanes.inactive, "dim", pressOn ? 1 : 0, {
			hot: "yellow",
			fill: 0,
			glow: pressOn ? 0.4 + flash(t, TL.pressure) : 0,
		});
		// active: 페이지가 올라오는 순간 green 으로 한 번 켜진다
		const upOn = flash(
			t,
			[TL.reads[4], TL.reads[5]].map((a) => a + MO.move * 0.6),
		);
		putBox(lanes.active, "dim", upOn, { hot: "green", fill: 0, glow: upOn });

		applyAppear(head, t, TL.laneIn + 0.2);
		applyAppear(tail, t, TL.laneIn + 0.2);
		applyAppear(pressure, t, TL.pressure);
		applyAppear(writeLabel, t, TL.writeback, WRITE_END + 1.2);
		notes.forEach((el, i) => {
			fadeIn(el, t, TL.listNote[i]);
		});

		const k = eventAt(t);
		const cur = k >= 0 ? snaps[k] : EMPTY;
		const prev = k >= 1 ? snaps[k - 1] : EMPTY;
		const ev = k >= 0 ? EVENTS[k] : null;
		const p = ev ? tween(t, ev.at, MO.move, ease.inOutCubic) : 1;
		for (const pg of pages) {
			const a = prev.snap[pg.f.key];
			const b = cur.snap[pg.f.key];
			let pos = null;
			let alpha = 1;
			let leaving = false;
			if (a && b) {
				const pa = slotPos(a.lane, a.i);
				const pb = slotPos(b.lane, b.i);
				pos = { x: lerp(pa.x, pb.x, p), y: lerp(pa.y, pb.y, p) };
			} else if (b) {
				const pb = slotPos(b.lane, b.i);
				if (ev.op === "read") {
					// disk 에서 읽어 inactive 머리로 들어온다
					pos = { x: lerp(diskPos.x, pb.x, p), y: lerp(diskPos.y, pb.y, p) };
					alpha = 0.4 + 0.6 * p;
				} else {
					// process 가 새로 쓴 페이지: 제자리에 나타난다
					pos = pb;
					alpha = p;
				}
			} else if (a) {
				// 회수: 제자리에서 사라진다
				pos = slotPos(a.lane, a.i);
				alpha = 1 - p;
				leaving = true;
			}
			const shown = pos != null && alpha > 0 && t >= TL.reads[0];
			put(pg.el, "visibility", shown ? "inherit" : "hidden");
			put(pg.el, "opacity", num(shown ? alpha : 0));
			put(
				pg.el,
				"transform",
				shown ? `translate(${num(pos.x)}px, ${num(pos.y)}px)` : "none",
			);
			put(pg.tag, "html", pageTag(pg, t, leaving));
			// 올라감 green, 내려감 yellow, 회수 green. 아니면 평소 모양.
			// 목록 사이를 지날 때 목록의 제목 · 테두리가 비치지 않게 바탕을 깐다 (base)
			const up = flash(t, pg.promotes, 1.2);
			const down = flash(t, pg.demotes, 1.2);
			const base = C.bg;
			if (leaving) {
				putBox(pg.el, KIND.file, 1, { hot: "green", glow: 1 - p, base });
			} else if (down > 0) {
				putBox(pg.el, KIND.file, down, { hot: "yellow", glow: down, base });
			} else {
				putBox(pg.el, KIND.file, up, { hot: "green", glow: up, base });
			}
		}
	}

	// 디스크에 쓰는 길: log-2 의 오른쪽 끝 가까이에서 위로 올라가 왼쪽으로 가서 disk 로 내려간다.
	// 페이지 가운데에서 올라가면 inactive 목록의 제목을 지나므로 제목보다 오른쪽에서 올라간다
	function front(ctx, t) {
		const end = WRITE_END + 1.2;
		if (t < TL.writeback || t >= end) return;
		const k = eventAt(TL.writeback);
		const at = snaps[k].snap.log2;
		const from = slotPos(at.lane, at.i);
		const pts = [
			[from.x + slotW - RISE_IN, from.y],
			[from.x + slotW - RISE_IN, PATH_Y],
			[DISK_W / 2, PATH_Y],
			[DISK_W / 2, diskPos.y],
		];
		const fade = 1 - tween(t, end - MO.exit, MO.exit, ease.inCubic);
		const a = tween(t, TL.writeback, 0.2) * fade;
		ctx.save();
		ctx.globalAlpha *= a;
		ctx.strokeStyle = alphaColor(C.cyan, 0.7);
		ctx.lineWidth = 2;
		ctx.setLineDash([6, 6]);
		ctx.beginPath();
		pts.forEach(([x, y], i) => {
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		});
		ctx.stroke();
		ctx.restore();
		// 길을 따라 가는 페이지 (쓰는 동안만)
		if (t >= WRITE_END) return;
		const u = ease.inOutCubic((t - TL.writeback) / TL.writeDur);
		const segs = pts.slice(1).map((q, i) => {
			const [x0, y0] = pts[i];
			return {
				x0,
				y0,
				x1: q[0],
				y1: q[1],
				len: Math.hypot(q[0] - x0, q[1] - y0),
			};
		});
		const total = segs.reduce((s, g) => s + g.len, 0);
		let d = u * total;
		let x = pts[0][0];
		let y = pts[0][1];
		for (const g of segs) {
			if (d <= g.len) {
				const r = g.len ? d / g.len : 0;
				x = lerp(g.x0, g.x1, r);
				y = lerp(g.y0, g.y1, r);
				break;
			}
			d -= g.len;
		}
		const S2 = 22;
		ctx.fillStyle = alphaColor(C.cyan, 0.9);
		ctx.fillRect(x - S2 / 2, y - S2 / 2, S2, S2);
	}

	const status = (t) => {
		const k = eventAt(t);
		const n = k >= 0 ? snaps[k].n : EMPTY.n;
		// 그 목록의 페이지 수가 바뀐 사건의 시각
		const changed = (lane) =>
			EVENTS.map((e) => e.at).filter(
				(_, i) =>
					(i === 0 ? EMPTY.n : snaps[i - 1].n)[lane] !== snaps[i].n[lane],
			);
		return [
			{
				label: LANES.inactive,
				value: `${n.inactive} 페이지`,
				tone: "yellow",
				changedAt: changed("inactive"),
			},
			{
				label: LANES.active,
				value: `${n.active} 페이지`,
				tone: "green",
				changedAt: changed("active"),
			},
		];
	};

	const cues = [
		{ t: TL.reads[0], id: "move", gain: 0.6 }, // 첫 페이지를 읽는다
		{ t: TL.reads[4], id: "ok" }, // idx-1 이 active 로 오른다
		{ t: TL.reads[5], id: "ok", gain: 0.6 }, // idx-2 도 오른다
		{ t: TL.pressure, id: "tick" }, // 메모리 부족
		{ t: TL.reclaim1, id: "pop" }, // log-1 회수
		{ t: TL.writeback, id: "move" }, // log-2 를 디스크에 쓴다
		{ t: TL.reclaim2, id: "pop", gain: 0.6 }, // log-2 회수
		{ t: TL.demote, id: "move" }, // idx-1 이 inactive 로 내려간다
	].filter((c) => c.t >= S.lists && c.t < S.formula);

	return {
		draw,
		front,
		status,
		cues,
		texts: [DISK, LANES, FPAGES, LIST_TEXT, LIST_NOTES],
	};
}
