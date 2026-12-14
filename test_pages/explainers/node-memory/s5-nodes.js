// 05: 노드마다 갈리는 방향. 01 의 노드 셋을 같은 자리에 다시 놓고, 막대를 조각으로 나눈다.
// 위 막대(대시보드) = anon + active 파일 캐시, 아래 막대(노드 알람) = anon + 컨테이너 밖. anon 은 둘이 같으므로
// 차이는 active 와 컨테이너 밖 가운데 어느 쪽이 큰지로 정해진다. 막대의 축척은 줄마다 다르다 (긴 막대가 같은 폭)
import { applyAppear, ease, flash, putBox, tween } from "../kit/kit.js";
import {
	CASE_LEGEND,
	CASE_NOTE,
	fmtG,
	fmtNum,
	fmtPct,
	NODES,
	pctOf,
	S,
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

export function buildNodes(X, root) {
	const { W, C, KIND, LINE2 } = X;
	const { chip2 } = X;
	const R = nodeRows(X);
	const KEYS = ["dash", "alarm"];
	// 막대마다 앞 조각(anon)과 뒤 조각
	const PARTS = { dash: ["anon", "active"], alarm: ["anon", "outside"] };
	const BAR_DUR = 1;

	// ───────── 값 ─────────
	const rows = NODES.map((n, i) => {
		const unit = R.TRACK_W / Math.max(n.dash, n.alarm);
		const high = n.dash >= n.alarm ? "dash" : "alarm";
		const pct = {
			dash: pctOf(n.dash, n.total),
			alarm: pctOf(n.alarm, n.total),
		};
		return {
			n,
			unit,
			high,
			pct,
			barAt: { dash: TL.case[i], alarm: TL.case[i] + 0.25 },
			valueAt: TL.case[i] + 0.25 + BAR_DUR,
			diffAt: TL.case[i] + TL.caseDiff + 0.2,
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
	legend.innerHTML = legendHtml(CASE_LEGEND);

	const blue = (g) => span("nmem-info", fmtNum(g));
	const cyan = (g) => span("nmem-path", fmtNum(g));
	const gray = (g) => span("nmem-dim", fmtNum(g));
	const items = rows.map((r, i) => {
		const { n } = r;
		const chip = nodeChip(root, R, i, n, `MemTotal ${fmtG(n.total)}`);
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
		const html = {
			dash: `${fmtG(n.dash)} = ${blue(n.anon)} + ${cyan(n.active)}`,
			alarm: `${fmtG(n.alarm)} = ${blue(n.anon)} + ${gray(n.outside)}`,
		};
		const values = KEYS.map((k, j) => {
			const el = place(
				root,
				"nmem-note nmem-small nmem-fg",
				R.BAR_X + r.unit * n[k] + 12,
				R.textY(i, j),
				null,
				LINE2,
			);
			el.innerHTML = html[k];
			return el;
		});
		const diff = chip2(
			root,
			"dim",
			R.DIFF_X,
			R.diffY(i),
			R.DIFF_W,
			`${Math.abs(r.pct.dash - r.pct.alarm).toFixed(1)}%p · ${fmtG(Math.abs(n.dash - n.alarm))}`,
			"",
		);
		diff.l1.classList.add("nmem-warn");
		const act = span("nmem-path", `active ${fmtG(n.active)}`);
		const out = `밖 ${fmtG(n.outside)}`;
		diff.l2.innerHTML =
			r.high === "dash" ? `${act} > ${out}` : `${out} > ${act}`;
		return { chip, tags, values, diff };
	});
	const note = place(
		root,
		"nmem-note nmem-small",
		R.BAR_X,
		R.bottom + 12,
		W - R.BAR_X,
		LINE2,
		CASE_NOTE,
	);

	// ───────── 그리기 ─────────

	const currentRow = (t) => {
		let k = -1;
		rows.forEach((r, i) => {
			if (t >= r.diffAt) k = i;
		});
		return k;
	};

	function draw(t) {
		applyAppear(legend, t, TL.caseIn);
		const cur = currentRow(t);
		items.forEach((it, i) => {
			const at = TL.caseIn + i * 0.1;
			applyAppear(it.chip, t, at);
			putBox(it.chip, KIND.node, 0);
			it.tags.forEach((el) => {
				applyAppear(el, t, at + 0.1);
			});
			it.values.forEach((el) => {
				applyAppear(el, t, rows[i].valueAt);
			});
			applyAppear(it.diff.el, t, rows[i].diffAt);
			const on = i === cur ? 1 : 0;
			putBox(it.diff.el, "dim", on, {
				hot: "yellow",
				glow: on * (0.5 + flash(t, rows[i].diffAt)),
			});
		});
		fadeIn(note, t, TL.caseNote);
	}

	function back(ctx, t) {
		rows.forEach((r, i) => {
			KEYS.forEach((k, j) => {
				const at = r.barAt[k];
				if (t < at) return;
				const [a, b] = PARTS[k];
				const full = r.unit * r.n[k];
				const w = full * tween(t, at, BAR_DUR, ease.outCubic);
				const wa = Math.min(w, r.unit * r.n[a]);
				const y = R.barY(i, j);
				paintSeg(ctx, C, a, R.BAR_X, y, wa, R.BAR_H);
				paintSeg(ctx, C, b, R.BAR_X + wa, y, w - wa, R.BAR_H);
			});
		});
	}

	const status = (t) => {
		const k = currentRow(t);
		if (k < 0)
			return [{ label: "anon", value: "두 식이 똑같이 센다", tone: "blue" }];
		const r = rows[k];
		return [
			{
				label: r.n.name,
				value: `${TAG.dash} ${fmtPct(r.pct.dash)} · ${TAG.alarm} ${fmtPct(r.pct.alarm)}`,
			},
			{
				label: "높은 쪽",
				value: TAG[r.high],
				tone: KIND[r.high],
				changedAt: r.diffAt,
			},
		];
	};

	const cues = rows
		.flatMap((r, i) => [
			{ t: r.barAt.dash, id: "tick", gain: i ? 0.6 : 1 }, // 노드 막대가 자란다
			{ t: r.diffAt, id: "pop" }, // 차이 칸
		])
		.filter((c) => c.t >= S.nodes && c.t < S.recap);

	return {
		draw,
		back,
		status,
		cues,
		texts: [CASE_LEGEND, CASE_NOTE, TAG, NODES.map((n) => n.note), "밖 > ="],
	};
}
