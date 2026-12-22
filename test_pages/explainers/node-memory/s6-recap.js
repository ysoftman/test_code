// 06: 무엇을 볼까. 위에 두 식의 카드(노드 알람 · 대시보드)를 나란히 두고, 아래에 이름이 같아도 범위나
// 식이 다른 세 가지(노드 working set, RSS, CPU)를 적는다. 자막이 말하는 카드가 제 색으로 켜진다
import { applyAppear, flash, node, putBox } from "../kit/kit.js";
import { RECAP_CARDS, RECAP_NOTES, S, TAG, TL } from "./data.js";
import { boxCls, fadeIn, paneTitle, place } from "./lib.js";

export function buildRecap(X, root) {
	const { W, H, KIND, INSET_Y, TITLE_GAP, LINE1, LINE2 } = X;

	// ───────── 배치 ─────────
	const NOTE_H = LINE1 + 2 * LINE2 + 2 * INSET_Y;
	const NOTE_GAP = 12;
	const notesY =
		H - RECAP_NOTES.length * NOTE_H - (RECAP_NOTES.length - 1) * NOTE_GAP;
	const CARD_GAP = 24;
	const cardY = TITLE_GAP;
	const cardH = notesY - 24 - cardY;
	const cardW = (W - CARD_GAP) / 2;

	// ───────── DOM ─────────
	const cards = RECAP_CARDS.map((c, i) => {
		const kind = KIND[c.kind];
		const el = place(
			root,
			boxCls(kind, "nmem-recap"),
			i * (cardW + CARD_GAP),
			cardY,
			cardW,
			cardH,
		);
		paneTitle(el, c.title);
		for (const [label, value] of c.items) {
			const item = node(el, "div", "nmem-item");
			node(item, "div", "nmem-l2", label);
			node(item, "div", "nmem-fg", value);
		}
		return { el, kind };
	});
	const notes = RECAP_NOTES.map((n, i) => {
		const el = place(
			root,
			boxCls("dim", "nmem-chip"),
			0,
			notesY + i * (NOTE_H + NOTE_GAP),
			W,
			NOTE_H,
		);
		node(el, "div", "nmem-l1", n.name);
		for (const line of n.lines) node(el, "div", "nmem-l2", line);
		return el;
	});

	// ───────── 그리기 ─────────
	const [hotAlarm, hotNode, hotDash, hotNotes] = TL.recapHot;

	function draw(t) {
		cards.forEach((c, i) => {
			applyAppear(c.el, t, TL.recapIn + i * 0.15);
			const from = i === 0 ? hotAlarm : hotDash;
			const to = i === 0 ? hotNode : hotNotes;
			const on = t >= from && t < to ? 1 : 0;
			putBox(c.el, c.kind, on, {
				fill: 0.35 * on,
				glow: on * (0.5 + flash(t, from)),
			});
		});
		notes.forEach((el, i) => {
			// 맨 아래 줄은 main 바닥에 닿아 있어 올라오는 모션 없이 나타난다
			if (i === notes.length - 1) fadeIn(el, t, TL.recapIn + 0.4 + i * 0.1);
			else applyAppear(el, t, TL.recapIn + 0.4 + i * 0.1);
			// 첫 줄(노드 working set)은 제 자막 동안, 나머지는 마지막 자막부터 켜진다
			const from = i === 0 ? hotNode : hotNotes;
			const on = t >= from && (i > 0 || t < hotDash) ? 1 : 0;
			putBox(el, "dim", on, {
				hot: "yellow",
				fill: 0.35 * on,
				glow: on * (0.5 + flash(t, from)),
			});
		});
	}

	const status = (t) => [
		{
			label: "커널 기준 여유",
			value: "MemAvailable",
			tone: KIND.alarm,
			changedAt: hotAlarm,
		},
		// 마지막 자막에서는 RSS 항목이 들어갈 자리를 내준다
		...(t < hotNotes
			? [
					{
						label: "eviction",
						value: "노드 working set",
						tone: t >= hotNode ? "yellow" : undefined,
						changedAt: hotNode,
					},
				]
			: []),
		{
			label: "pod · limit 근접",
			value: "컨테이너 working set",
			tone: t >= hotDash ? KIND.dash : undefined,
			changedAt: hotDash,
		},
		...(t >= hotNotes
			? [
					{
						label: "RSS",
						value: "지표마다 범위가 다르다",
						tone: "yellow",
						changedAt: hotNotes,
					},
				]
			: []),
	];

	const cues = [
		{ t: TL.recapIn, id: "pop", gain: 0.6 }, // 정리 카드
		{ t: hotNode, id: "tick" }, // 노드 working set
		{ t: hotDash, id: "tick" }, // 대시보드 카드
		{ t: hotNotes, id: "tick", gain: 0.6 }, // RSS · CPU
	].filter((c) => c.t >= S.recap);

	return {
		draw,
		status,
		cues,
		texts: [RECAP_CARDS, RECAP_NOTES, TAG],
	};
}
