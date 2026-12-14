// 04: 두 식이 세는 것. 노드 메모리를 조각 다섯(컨테이너 밖 · anon · active · inactive · free)으로 나눈 막대 위에
// 대시보드(working set) 괄호, 아래에 노드 알람(MemTotal − MemAvailable) 괄호를 친다. 아래 표는 조각마다 두 식이
// 세는지를 보인다. 두 식이 갈리는 줄은 active 캐시와 컨테이너 밖 둘이다. 막대와 괄호는 back canvas 에 그린다
import {
	applyAppear,
	drawHalo,
	ease,
	flash,
	node,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	BRACKETS,
	FORMULA_NOTE,
	MARK,
	S,
	SEGS,
	TABLE,
	TAG,
	TL,
} from "./data.js";
import { boxCls, fadeIn, num, paintSeg, place, span } from "./lib.js";

export function buildFormula(X, root) {
	const { W, H, C, KIND, MO, LINE1, LINE2 } = X;

	// ───────── 배치 ─────────
	const DASH_LABEL_Y = 0;
	const DASH_BR_Y = 46;
	const BAR_Y = 60;
	const BAR_H = 76;
	const ALARM_BR_Y = BAR_Y + BAR_H + 14;
	const ALARM_LABEL_Y = ALARM_BR_Y + 10;
	const HEAD_Y = ALARM_LABEL_Y + LINE1 + 42;
	const ROW_Y0 = HEAD_Y + LINE2 + 10;
	const ROW_H = 56;
	const ROW_GAP = 10;
	const NAME_W = 600;
	const DASH_W = 300;
	const NOTE_Y = H - LINE2;
	const seg = {};
	{
		let x = 0;
		for (const s of SEGS) {
			seg[s.key] = { x, w: s.w * W };
			x += s.w * W;
		}
	}
	const span2 = (from, to) => ({
		x0: seg[from].x,
		x1: seg[to].x + seg[to].w,
	});
	const BR = {
		dash: span2(BRACKETS.dash.from, BRACKETS.dash.to),
		alarm: span2(BRACKETS.alarm.from, BRACKETS.alarm.to),
	};

	// ───────── DOM ─────────
	const segLabels = SEGS.map((s) => {
		const el = place(
			root,
			"nmem-seg",
			seg[s.key].x + 10,
			BAR_Y + (BAR_H - 2 * LINE2) / 2,
			seg[s.key].w - 20,
			2 * LINE2,
		);
		// 빗금(inactive) 위의 글자는 바탕을 깔아 읽히게 한다
		const plate = s.key === "inactive" ? " nmem-plate" : "";
		node(el, "div", `nmem-fg${plate}`, s.name);
		node(el, "div", `nmem-dim${plate}`, s.note);
		return el;
	});
	// 괄호 이름표. 대시보드는 괄호 가운데에 둔다. 노드 알람의 괄호는 막대 왼쪽 끝에서 시작해 가운데에 두면
	// main 밖으로 나가므로 괄호 왼쪽 끝에 맞춘다
	const LABEL_W = 680;
	const dashLabel = place(
		root,
		`nmem-note nmem-center nmem-kind-${KIND.dash}`,
		(BR.dash.x0 + BR.dash.x1) / 2 - LABEL_W / 2,
		DASH_LABEL_Y,
		LABEL_W,
		LINE1,
		BRACKETS.dash.label,
	);
	const alarmLabel = place(
		root,
		`nmem-note nmem-kind-${KIND.alarm}`,
		BR.alarm.x0,
		ALARM_LABEL_Y,
		LABEL_W,
		LINE1,
		BRACKETS.alarm.label,
	);

	const head = place(root, "nmem-trow nmem-small", 0, HEAD_Y, W, LINE2);
	node(head, "span", "", "");
	node(head, "span", `nmem-center nmem-kind-${KIND.dash}`, TAG.dash);
	node(head, "span", `nmem-center nmem-kind-${KIND.alarm}`, TAG.alarm);
	head.style.gridTemplateColumns = `${NAME_W}px ${DASH_W}px 1fr`;

	const rows = TABLE.map((r, i) => {
		const el = place(
			root,
			boxCls("dim", "nmem-trow nmem-tbox"),
			0,
			ROW_Y0 + i * (ROW_H + ROW_GAP),
			W,
			ROW_H,
		);
		el.style.gridTemplateColumns = `${NAME_W}px ${DASH_W}px 1fr`;
		const name = node(el, "span", "nmem-fg");
		name.innerHTML = `<span class="nmem-swatch nmem-swatch-${r.key}"></span>${r.name}`;
		const mark = (yes) =>
			yes ? span("nmem-good", MARK.yes) : span("nmem-dim", MARK.no);
		const dash = node(el, "span", "nmem-center");
		dash.innerHTML = mark(r.dash);
		const alarm = node(el, "span", "nmem-center");
		alarm.innerHTML = mark(r.alarm);
		return { el, r, dash, alarm };
	});
	const note = place(
		root,
		"nmem-note nmem-small",
		0,
		NOTE_Y,
		W,
		LINE2,
		FORMULA_NOTE,
	);

	// ───────── 그리기 ─────────

	const showCell = (el, t, at) => {
		const a = tween(t, at, MO.enter);
		put(el, "visibility", t >= at ? "inherit" : "hidden");
		put(el, "opacity", num(t >= at ? a : 0));
	};

	function draw(t) {
		segLabels.forEach((el, i) => {
			applyAppear(el, t, TL.segIn + i * 0.12 + 0.2);
		});
		applyAppear(dashLabel, t, TL.dashOn);
		applyAppear(alarmLabel, t, TL.alarmOn);
		applyAppear(head, t, TL.tableIn);
		const diffOn = t >= TL.diffOn;
		rows.forEach((row, i) => {
			applyAppear(row.el, t, TL.tableIn + 0.1 + i * 0.1);
			showCell(row.dash, t, TL.dashOn + 0.3 + i * 0.15);
			showCell(row.alarm, t, TL.alarmOn + 0.3 + i * 0.15);
			// 두 식이 갈리는 줄: 차이가 나는 곳이다 (비교 색 yellow)
			const on = diffOn && row.r.diff ? 1 : 0;
			putBox(row.el, "dim", on, {
				hot: "yellow",
				glow: on * (0.5 + flash(t, TL.diffOn)),
			});
		});
		fadeIn(note, t, TL.formulaNote);
	}

	// 조각 테두리 강조: 지금 말하는 조각을 그 색으로 두른다
	function ring(ctx, from, to, color, k) {
		const x = seg[from].x;
		const w = seg[to].x + seg[to].w - x;
		const shape = {
			type: "rect",
			x: x + 1,
			y: BAR_Y + 1,
			w: w - 2,
			h: BAR_H - 2,
		};
		drawHalo(ctx, color, "md", k, shape);
		ctx.save();
		ctx.strokeStyle = color;
		ctx.lineWidth = 2;
		ctx.strokeRect(shape.x, shape.y, shape.w, shape.h);
		ctx.restore();
	}

	// 괄호: 가운데에서 양쪽으로 자라고, 끝에서 막대 쪽으로 꺾인다
	function bracket(ctx, k, y, toward, t, at) {
		if (t < at) return;
		const p = tween(t, at, MO.move, ease.outCubic);
		const { x0, x1 } = BR[k];
		const mid = (x0 + x1) / 2;
		const a = mid - (mid - x0) * p;
		const b = mid + (x1 - mid) * p;
		const color = C[KIND[k]];
		const pts = [
			[a, toward],
			[a, y],
			[b, y],
			[b, toward],
		];
		const g = flash(t, at + MO.move, 0.8);
		if (g > 0)
			drawHalo(ctx, color, "md", g, { type: "line", points: pts, width: 3 });
		ctx.save();
		ctx.strokeStyle = color;
		ctx.lineWidth = 3;
		ctx.beginPath();
		pts.forEach(([px, py], i) => {
			if (i === 0) ctx.moveTo(px, py);
			else ctx.lineTo(px, py);
		});
		ctx.stroke();
		ctx.restore();
	}

	function back(ctx, t) {
		SEGS.forEach((s, i) => {
			const at = TL.segIn + i * 0.12;
			if (t < at) return;
			const a = tween(t, at, MO.enter);
			paintSeg(ctx, C, s.key, seg[s.key].x, BAR_Y, seg[s.key].w, BAR_H, a);
		});
		bracket(ctx, "dash", DASH_BR_Y, BAR_Y - 4, t, TL.dashOn);
		bracket(ctx, "alarm", ALARM_BR_Y, BAR_Y + BAR_H + 4, t, TL.alarmOn);
		// 대시보드: inactive 만 뺀다 (yellow). 노드 알람: 파일 캐시는 거의 다 쓸 수 있다 (cyan). 차이: active · 컨테이너 밖 (yellow)
		if (t >= TL.dashOn && t < TL.alarmOn) {
			ring(ctx, "inactive", "inactive", C.yellow, 0.5 + flash(t, TL.dashOn));
		} else if (t >= TL.alarmOn && t < TL.diffOn) {
			ring(ctx, "active", "inactive", C.cyan, 0.5 + flash(t, TL.alarmOn));
		} else if (t >= TL.diffOn) {
			const g = 0.5 + flash(t, TL.diffOn);
			ring(ctx, "active", "active", C.yellow, g);
			ring(ctx, "outside", "outside", C.yellow, g);
		}
	}

	// 상태 줄: 처음엔 컨테이너 밖이 무엇인지, 괄호가 쳐지면 두 식이 세는 조각과 차이
	const status = (t) => {
		if (t < TL.dashOn)
			return [
				{ label: "컨테이너 밖", value: "커널 slab · 페이지 테이블 · 데몬" },
			];
		const out = [
			{
				label: TAG.dash,
				value: "anon + active",
				tone: "violet",
				changedAt: TL.dashOn,
			},
		];
		if (t >= TL.alarmOn)
			out.push({
				label: TAG.alarm,
				value: "밖 + anon",
				tone: "orange",
				changedAt: TL.alarmOn,
			});
		if (t >= TL.diffOn)
			out.push({
				label: "차이",
				value: "active − 밖",
				tone: "yellow",
				changedAt: TL.diffOn,
			});
		return out;
	};

	const cues = [
		{ t: TL.segIn, id: "pop", gain: 0.6 }, // 노드 메모리 막대
		{ t: TL.dashOn, id: "tick" }, // 대시보드 괄호
		{ t: TL.alarmOn, id: "tick" }, // 노드 알람 괄호
		{ t: TL.diffOn, id: "pop" }, // 차이가 나는 두 곳
	].filter((c) => c.t >= S.formula && c.t < S.nodes);

	return {
		draw,
		back,
		status,
		cues,
		texts: [SEGS, BRACKETS, TABLE, MARK, FORMULA_NOTE, TAG],
	};
}
