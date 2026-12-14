// 01: 같은 노드, 다른 숫자. 노드 셋(master, 캐시 많은 worker, 캐시 적은 worker)마다 막대 둘을 그린다.
// 위 막대는 대시보드(working set / allocatable), 아래 막대는 노드 알람(1 − MemAvailable / MemTotal)이다.
// 오른쪽 차이 칸이 어느 쪽이 얼마나 높은지 보인다. 막대는 back canvas 에 그린다
import { applyAppear, ease, flash, putBox, tween } from "../kit/kit.js";
import {
	AXIS,
	fmtG,
	fmtPct,
	HIGHER,
	INTRO_NOTE,
	LEGEND,
	NODES,
	pctOf,
	S,
	SCALE_MAX,
	TAG,
	TL,
} from "./data.js";
import {
	fadeIn,
	legendHtml,
	nodeChip,
	nodeRows,
	paintSeg,
	place,
	span,
} from "./lib.js";

export function buildIntro(X, root) {
	const { W, C, KIND, MO, LINE2 } = X;
	const { chip2 } = X;
	const R = nodeRows(X);
	const KEYS = ["dash", "alarm"];
	const pxOf = (pct) => (pct / SCALE_MAX) * R.TRACK_W;

	// ───────── 값 ─────────
	const rows = NODES.map((n, i) => {
		const pct = {
			dash: pctOf(n.dash, n.total),
			alarm: pctOf(n.alarm, n.total),
		};
		const high = pct.dash >= pct.alarm ? "dash" : "alarm";
		return {
			n,
			pct,
			high,
			diffG: Math.abs(n.dash - n.alarm),
			diffP: Math.abs(pct.dash - pct.alarm),
			// 막대: 대시보드가 먼저, 노드 알람이 조금 뒤에 자란다
			barAt: { dash: TL.row[i] + 0.2, alarm: TL.row[i] + 0.35 },
		};
	});

	// ───────── DOM ─────────
	const legend = place(
		root,
		"nmem-note nmem-small nmem-legend",
		0,
		0,
		W,
		LINE2,
	);
	legend.innerHTML = legendHtml([
		{ kind: "dash", text: LEGEND.dash },
		{ kind: "alarm", text: LEGEND.alarm },
	]);

	const items = rows.map((r, i) => {
		const chip = nodeChip(root, R, i, r.n, `MemTotal ${fmtG(r.n.total)}`);
		const tags = KEYS.map((k, j) =>
			place(
				root,
				`nmem-note nmem-small nmem-kind-${KIND[k]}`,
				R.TAG_X,
				R.textY(i, j),
				R.TAG_W,
				LINE2,
				TAG[k],
			),
		);
		const values = KEYS.map((k, j) =>
			place(
				root,
				"nmem-note nmem-small",
				R.BAR_X + pxOf(r.pct[k]) + 12,
				R.textY(i, j),
				null,
				LINE2,
				`${fmtPct(r.pct[k])} · ${fmtG(r.n[k])}`,
			),
		);
		const diff = chip2(
			root,
			"dim",
			R.DIFF_X,
			R.diffY(i),
			R.DIFF_W,
			`${r.diffP.toFixed(1)}%p · ${fmtG(r.diffG)}`,
			"",
		);
		diff.l1.classList.add("nmem-warn");
		diff.l2.innerHTML = span(`nmem-kind-${KIND[r.high]}`, HIGHER[r.high]);
		return { chip, tags, values, diff };
	});

	// 축: 0 · 25 · 50%. 맨 아래 줄이라 올라오는 모션 없이 나타난다
	const AXIS_Y = R.bottom + 12;
	const TICK_W = 80;
	const ticks = AXIS.map((p) =>
		place(
			root,
			`nmem-note nmem-small${p ? " nmem-center" : ""}`,
			R.BAR_X + pxOf(p) - (p ? TICK_W / 2 : 0),
			AXIS_Y,
			TICK_W,
			LINE2,
			`${p}%`,
		),
	);
	const NOTE_W = 480;
	const note = place(
		root,
		"nmem-note nmem-small nmem-right",
		W - NOTE_W,
		AXIS_Y,
		NOTE_W,
		LINE2,
		INTRO_NOTE,
	);

	// ───────── 그리기 ─────────

	// 지금 말하는 차이 칸: 마지막으로 나온 것 하나만 강조한다
	const latestDiff = (t) => {
		let k = -1;
		TL.diff.forEach((at, i) => {
			if (t >= at) k = i;
		});
		return t < TL.bothCode ? k : -1;
	};

	function draw(t) {
		applyAppear(legend, t, TL.legIn);
		const cur = latestDiff(t);
		items.forEach((it, i) => {
			applyAppear(it.chip, t, TL.row[i]);
			putBox(it.chip, KIND.node, 0);
			it.tags.forEach((el) => {
				applyAppear(el, t, TL.row[i] + 0.1);
			});
			KEYS.forEach((k, j) => {
				applyAppear(it.values[j], t, rows[i].barAt[k] + TL.barDur);
			});
			applyAppear(it.diff.el, t, TL.diff[i]);
			const on = i === cur ? 1 : 0;
			putBox(it.diff.el, "dim", on, {
				hot: "yellow",
				glow: on * (0.5 + flash(t, TL.diff[i])),
			});
		});
		ticks.forEach((el) => {
			fadeIn(el, t, TL.introNote);
		});
		fadeIn(note, t, TL.introNote);
	}

	function back(ctx, t) {
		// 눈금 선: 막대 뒤의 옅은 세로선
		const gridA = tween(t, TL.introNote, MO.enter);
		if (gridA > 0) {
			ctx.save();
			ctx.globalAlpha *= gridA;
			ctx.strokeStyle = C.faint;
			ctx.lineWidth = 1;
			ctx.setLineDash([2, 6]);
			for (const p of AXIS) {
				const x = Math.round(R.BAR_X + pxOf(p)) + 0.5;
				ctx.beginPath();
				ctx.moveTo(x, R.TOP);
				ctx.lineTo(x, R.bottom + 6);
				ctx.stroke();
			}
			ctx.restore();
		}
		rows.forEach((r, i) => {
			KEYS.forEach((k, j) => {
				const p = tween(t, r.barAt[k], TL.barDur, ease.outCubic);
				if (t < r.barAt[k]) return;
				paintSeg(ctx, C, k, R.BAR_X, R.barY(i, j), pxOf(r.pct[k]) * p, R.BAR_H);
			});
		});
	}

	const status = (t) => [
		{ label: TAG.dash, value: "working set / allocatable", tone: "violet" },
		{
			label: TAG.alarm,
			value: "1 − MemAvailable / MemTotal",
			tone: "orange",
		},
		...(t >= TL.bothCode
			? [
					{
						label: "차이",
						value: "세는 메모리가 다르다",
						tone: "accent",
						changedAt: TL.bothCode,
					},
				]
			: []),
	];

	const cues = [
		{ t: TL.row[0], id: "pop", gain: 0.6 }, // 노드 셋이 나타난다
		{ t: TL.diff[0], id: "tick" }, // master: 노드 알람이 높다
		{ t: TL.diff[1], id: "tick" }, // worker A: 대시보드가 높다
		{ t: TL.diff[2], id: "tick", gain: 0.6 }, // worker B
		{ t: TL.bothCode, id: "pop" }, // 코드 창의 두 식이 켜진다
	].filter((c) => c.t < S.kinds);

	return {
		draw,
		back,
		status,
		cues,
		texts: [LEGEND, TAG, HIGHER, INTRO_NOTE, NODES.map((n) => n.note)],
	};
}
