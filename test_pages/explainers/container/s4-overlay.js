// 04: overlayfs. 읽기 전용 layer 둘(base · app) 위에 쓰기 층(up)을 얹고, 겹친 결과가 merged 로 보인다.
// 가로줄 넷이 층이고 세로 칸 셋이 파일이다. 같은 칸에서 위층의 것이 아래층의 것을 가린다.
// 읽기(위층부터 찾기) → 쓰기(copy_up) → 지우기(whiteout) → lowerdir 는 그대로, 순서로 보인다
import {
	applyAppear,
	drawHalo,
	ease,
	flash,
	glowShadow,
	lerp,
	node,
	pulse,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	COPY_TEXT,
	EDITED_TEXT,
	FILES,
	HIT_TEXT,
	LAYERS,
	LOOKUP_TEXT,
	MISS_TEXT,
	OV_NOTES,
	PAGE_EDITED,
	S,
	SHARED_NOTE,
	TL,
	WHITEOUT_DEV,
	WHITEOUT_TEXT,
} from "./data.js";
import { boxCls, fadeIn, num, place, px } from "./lib.js";

export function buildOverlay(X, root) {
	const { W, H, C, KIND, MO, INSET, CHIP2, LINE1, LINE2, chip2 } = X;

	// ───────── 시각 ─────────
	const COPY_END = TL.copy + TL.copyDur;
	const READ_END = TL.writeHot - 0.2; // 읽기 표시(없음 · 있음)가 물러나는 때
	const WRITE_END = TL.delHot - 0.2;
	const DEL_END = TL.shared - 0.2;

	// ───────── 배치 ─────────
	// 층 네 줄. merged 와 up 사이, up 과 app 사이에는 글자 한 줄이 드는 틈을 둔다
	const ROW_H = 112;
	const TEXT_GAP = 36;
	const rowY = {
		merged: 0,
		up: ROW_H + TEXT_GAP,
		app: 2 * ROW_H + 2 * TEXT_GAP,
		base: 3 * ROW_H + 2 * TEXT_GAP + 14,
	};
	const LABEL_W = 350;
	const CELL_GAP = 12;
	const chipW = (W - LABEL_W - INSET - 2 * CELL_GAP) / FILES.length;
	const cellX = (c) => LABEL_W + c * (chipW + CELL_GAP);
	const cellY = (key) => rowY[key] + (ROW_H - CHIP2) / 2;
	const midX = (c) => cellX(c) + chipW / 2;
	const COL = Object.fromEntries(FILES.map((f, c) => [f.key, c]));

	// ───────── DOM ─────────

	const rows = LAYERS.map((l) => {
		const el = place(root, boxCls(KIND[l.kind]), 0, rowY[l.key], W, ROW_H);
		const label = place(
			root,
			"ctr-label",
			INSET,
			rowY[l.key] + (ROW_H - LINE1 - LINE2) / 2,
			LABEL_W - INSET - CELL_GAP,
			LINE1 + LINE2,
		);
		node(label, "div", "", l.name);
		node(label, "div", "ctr-l2", l.note);
		return { ...l, el, label, at: TL.rows[l.key] };
	});
	// 파일 칸: 경로 / 내용과 꼬리표
	const fileChip = (c, key, path, text) => {
		const chip = chip2(root, KIND.proc, cellX(c), cellY(key), chipW, path, "");
		chip.l2.classList.add("ctr-split");
		return {
			...chip,
			text: node(chip.l2, "span", "", text),
			tag: node(chip.l2, "span", ""),
		};
	};
	// 빈 칸: 그 층에 그 파일이 없다는 표시 (얇은 점선). 가운데 글자는 찾는 동안에만 보인다
	const slot = (c, key, extra = "") => {
		const el = place(
			root,
			`ctr-slot ctr-slot-mid${extra}`,
			cellX(c),
			cellY(key),
			chipW,
			CHIP2,
		);
		return { el, text: node(el, "span", "") };
	};
	const homes = FILES.map((f, c) => fileChip(c, f.home, f.path, f.text));
	const merged = FILES.map((f, c) => fileChip(c, "merged", f.path, f.text));
	const slots = {};
	for (const key of ["up", "app", "base"]) {
		// 층의 빈 칸은 가운데로 세로선이 지나므로 글자를 그 오른쪽에 둔다
		slots[key] = FILES.map((f, c) =>
			f.home === key ? null : slot(c, key, " ctr-slot-off"),
		);
	}
	const mergedGone = slot(COL.motd, "merged");
	mergedGone.text.innerHTML = `<span class="ctr-faint">${FILES[COL.motd].path}</span> <span class="ctr-bad">${MISS_TEXT}</span>`;
	// 쓰기 층에 생기는 두 칸: copy_up 된 파일과 whiteout
	const page = FILES[COL.index];
	const copied = fileChip(COL.index, "up", page.path, page.text);
	const white = fileChip(COL.motd, "up", FILES[COL.motd].path, WHITEOUT_DEV);
	white.tag.textContent = WHITEOUT_TEXT;
	white.tag.className = "ctr-bad";
	white.l1.classList.add("ctr-dim");

	const TEXT_DY = (TEXT_GAP - LINE2) / 2;
	const LOOKUP_W = 220;
	const lookup = place(
		root,
		"ctr-note ctr-small ctr-right ctr-hot",
		midX(COL.motd) - 16 - LOOKUP_W,
		rowY.merged + ROW_H + TEXT_DY,
		LOOKUP_W,
		LINE2,
		LOOKUP_TEXT,
	);
	const shared = place(
		root,
		"ctr-note ctr-small ctr-good",
		INSET,
		rowY.up + ROW_H + TEXT_DY,
		null,
		LINE2,
		SHARED_NOTE,
	);
	const notes = OV_NOTES.map((text, i) =>
		place(
			root,
			"ctr-note ctr-small",
			0,
			H - (OV_NOTES.length - i) * LINE2,
			W,
			LINE2,
			text,
		),
	);

	// ───────── 그리기 ─────────

	const rowAt = Object.fromEntries(rows.map((r) => [r.key, r.at]));
	const cellAt = (key, c) => rowAt[key] + 0.12 + c * MO.stagger;

	function draw(t) {
		for (const r of rows) {
			applyAppear(r.el, t, r.at);
			applyAppear(r.label, t, r.at);
			// 줄은 나타나는 순간 제 종류 색으로 한 번 켜진다. lowerdir 두 줄은 끝에 "그대로" 의 green 이 된다
			const born = flash(t, r.at + MO.enter * 0.5);
			const kept = r.key !== "merged" && r.key !== "up" && t >= TL.shared;
			const keptFlash = kept ? flash(t, TL.shared) : 0;
			putBox(r.el, KIND[r.kind], kept ? 1 : born, {
				hot: kept ? "green" : KIND[r.kind],
				fill: kept ? 0.35 + 0.65 * keptFlash : born,
				glow: kept ? 0.4 + keptFlash : born,
			});
		}
		for (const key of ["up", "app", "base"]) {
			slots[key].forEach((s, c) => {
				if (!s) return;
				// 쓰기 층의 빈 칸은 그 자리에 파일(copy_up · whiteout)이 생기면 사라진다
				const end =
					key === "up" && c === COL.index
						? COPY_END
						: key === "up" && c === COL.motd
							? TL.whiteout
							: undefined;
				applyAppear(s.el, t, cellAt(key, c), end);
				// 읽기: etc/motd 를 위층부터 찾는 동안 지나온 층에 "없음" 이 뜬다
				const i = key === "up" ? 1 : key === "app" ? 2 : 0;
				const miss =
					c === COL.motd && i > 0 && t >= TL.probe[i] && t < READ_END;
				put(s.text, "text", miss ? MISS_TEXT : "");
				put(s.text, "opacity", num(miss ? tween(t, TL.probe[i], 0.2) : 0));
			});
		}

		homes.forEach((h, c) => {
			const f = FILES[c];
			applyAppear(h.el, t, cellAt(f.home, c));
			// 찾은 파일(base 의 etc/motd)은 green 으로 켜진다
			const hit = f.key === "motd" && t >= TL.probe[3] && t < READ_END;
			// copy_up 이 떠나는 순간 원본(app 의 index.html)이 한 번 반짝인다. 원본은 그 뒤로도 그대로다
			const src = f.key === "index" ? flash(t, TL.copy) : 0;
			put(h.tag, "text", hit ? HIT_TEXT : "");
			put(h.tag, "class", hit ? "ctr-good" : "");
			putBox(h.el, KIND.proc, hit ? 1 : src, {
				hot: hit ? "green" : "yellow",
				glow: hit ? 0.6 + flash(t, TL.probe[3]) : src,
				glowSize: hit ? "lg" : "md",
			});
		});

		merged.forEach((m, c) => {
			const f = FILES[c];
			const at = TL.rows.merged + 0.12 + c * MO.stagger;
			// 지우면 merged 에서 사라진다
			const end = f.key === "motd" ? TL.whiteout + MO.exit : undefined;
			applyAppear(m.el, t, at, end);
			// 지금 읽거나 쓰거나 지우는 파일이 "지금 봐야 할 것" 이다
			const from =
				f.key === "motd"
					? t >= TL.delHot
						? TL.delHot
						: TL.readHot
					: TL.writeHot;
			const to =
				f.key === "motd"
					? t >= TL.delHot
						? TL.whiteout
						: READ_END
					: WRITE_END;
			const hot = f.key !== "sh" && t >= from && t < to;
			// lg 는 화면에 하나: 찾은 파일이 green 으로 켜진 뒤에는 그쪽에 넘긴다
			const big = !(f.key === "motd" && t >= TL.probe[3] && t < READ_END);
			putBox(m.el, KIND.proc, hot ? 1 : 0, {
				hot: "accent",
				glow: hot ? 0.7 + 0.3 * pulse(t - from) : 0,
				glowSize: big ? "lg" : "md",
			});
			if (f.key === "index") {
				const edited = t >= TL.edit;
				put(m.text, "text", edited ? PAGE_EDITED : f.text);
				put(m.text, "class", edited ? "ctr-warn" : "");
				put(
					m.text,
					"textShadow",
					glowShadow("yellow", "sm", edited ? flash(t, TL.edit) : 0),
				);
			}
		});
		applyAppear(mergedGone.el, t, TL.whiteout + MO.exit);

		// copy_up: app 의 칸에서 떠올라 쓰기 층의 칸에 앉는다. 그다음에 고친다
		applyAppear(copied.el, t, TL.copy);
		const fly = tween(t, TL.copy, TL.copyDur, ease.inOutCubic);
		put(copied.el, "top", px(lerp(cellY("app"), cellY("up"), fly)));
		const edited = t >= TL.edit;
		const moving = t >= TL.copy && t < WRITE_END;
		put(copied.text, "text", edited ? PAGE_EDITED : page.text);
		put(copied.tag, "text", edited ? EDITED_TEXT : COPY_TEXT);
		put(copied.tag, "class", "ctr-warn");
		putBox(copied.el, KIND.proc, moving ? 1 : 0, {
			hot: "yellow",
			base: "bg",
			fill: moving ? 0.5 + 0.5 * flash(t, [TL.copy, TL.edit]) : 0,
			glow: moving ? 0.5 + flash(t, [COPY_END, TL.edit]) : 0,
		});

		// whiteout: 쓰기 층에 남는 표시. 아래 층의 etc/motd 를 가린다
		applyAppear(white.el, t, TL.whiteout);
		const marked = flash(t, TL.whiteout + MO.enter * 0.5, MO.flash * 2);
		const delNow = t >= TL.whiteout && t < DEL_END;
		putBox(white.el, KIND.proc, 1, {
			hot: "red",
			fill: 0.3 + 0.7 * marked,
			glow: (delNow ? 0.7 : 0.3) + marked,
			glowSize: delNow ? "lg" : "md",
		});

		applyAppear(lookup, t, TL.readHot, READ_END);
		put(lookup, "--xk-glow-k", num(0.6 + 0.4 * pulse(t - TL.readHot)));
		applyAppear(shared, t, TL.shared + 0.2);
		put(
			shared,
			"textShadow",
			glowShadow("green", "sm", 0.5 + flash(t, TL.shared + 0.4)),
		);
		notes.forEach((el, i) => {
			fadeIn(el, t, TL.ovNote + i * 0.2);
		});
	}

	// merged 의 칸과 그 내용이 실제로 든 칸을 잇는 세로선. 위층에 같은 파일이 생기면 그쪽으로 옮겨 간다
	function link(ctx, c, from, alpha, { blocked = false, grow = 1 } = {}) {
		if (alpha <= 0 || grow <= 0) return;
		const x = midX(c);
		const y0 = cellY(from); // 아래 끝: 내용이 든 칸의 윗변
		const top = blocked ? cellY("up") + CHIP2 : cellY("merged") + CHIP2;
		const y1 = lerp(y0, top, grow);
		ctx.save();
		ctx.globalAlpha *= alpha;
		ctx.strokeStyle = blocked ? C.faint : C.cyan;
		ctx.fillStyle = C.cyan;
		ctx.lineWidth = 2;
		ctx.setLineDash(blocked ? [6, 6] : []);
		ctx.beginPath();
		ctx.moveTo(x, y0);
		ctx.lineTo(x, y1);
		ctx.stroke();
		if (!blocked && grow >= 1) {
			ctx.beginPath();
			ctx.moveTo(x, top);
			ctx.lineTo(x - 6, top + 10);
			ctx.lineTo(x + 6, top + 10);
			ctx.closePath();
			ctx.fill();
		}
		ctx.restore();
	}

	function back(ctx, t) {
		if (t < TL.links) return;
		const grow = (c) => tween(t, TL.links + c * 0.1, 0.5);
		const A = 0.7;
		link(ctx, COL.sh, "base", A, { grow: grow(COL.sh) });
		// index.html: copy_up 이 앉으면 app 이 아니라 up 의 것이 보인다
		const moved = tween(t, COPY_END, MO.enter);
		link(ctx, COL.index, "app", A * (1 - moved), { grow: grow(COL.index) });
		link(ctx, COL.index, "up", A * moved);
		// etc/motd: whiteout 이 생기면 merged 까지 올라오지 못한다
		const cut = tween(t, TL.whiteout, MO.enter);
		link(ctx, COL.motd, "base", A * (1 - cut), { grow: grow(COL.motd) });
		link(ctx, COL.motd, "base", cut, { blocked: true });
	}

	// 읽기: merged 의 etc/motd 에서 출발해 위층부터 한 층씩 내려가며 찾는 점
	const stops = [
		cellY("merged") + CHIP2,
		cellY("up") + CHIP2 / 2,
		cellY("app") + CHIP2 / 2,
		cellY("base"),
	];
	function front(ctx, t) {
		if (t < TL.probe[0] || t >= READ_END) return;
		let y = stops[stops.length - 1];
		for (let i = 0; i + 1 < stops.length; i++) {
			if (t >= TL.probe[i + 1]) continue;
			const p = tween(
				t,
				TL.probe[i],
				TL.probe[i + 1] - TL.probe[i],
				ease.inOutCubic,
			);
			y = lerp(stops[i], stops[i + 1], p);
			break;
		}
		const x = midX(COL.motd);
		const found = t >= TL.probe[3];
		const fade = 1 - tween(t, READ_END - MO.exit, MO.exit, ease.inCubic);
		ctx.save();
		ctx.globalAlpha *= fade;
		const shape = { type: "circle", cx: x, cy: y, r: 8 };
		drawHalo(ctx, found ? "green" : "accent", "md", 1, shape, { layers: 2 });
		ctx.fillStyle = found ? C.green : C.accent;
		ctx.beginPath();
		ctx.arc(x, y, 8, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	const status = (t) => {
		if (t < TL.rows.merged) return [{ label: "lowerdir", value: "app · base" }];
		const upper = (t >= COPY_END ? 1 : 0) + (t >= TL.whiteout ? 1 : 0);
		return [
			{ label: "lowerdir", value: "app · base" },
			{
				label: "upperdir 에 생긴 것",
				value: String(upper),
				tone: upper ? "warn" : undefined,
				changedAt: [COPY_END, TL.whiteout],
			},
			{
				label: "merged 에 보이는 파일",
				value: String(t >= TL.whiteout ? FILES.length - 1 : FILES.length),
				tone: t >= TL.whiteout ? "bad" : undefined,
				changedAt: TL.whiteout,
			},
		];
	};

	const cues = [
		{ t: TL.rows.merged, id: "pop" }, // merged 줄이 나타나며 반짝인다
		{ t: TL.probe[1], id: "tick", gain: 0.6 }, // 찾는 점이 upperdir 에 닿아 "없음" 이 뜬다
		{ t: TL.probe[3], id: "ok" }, // base 의 etc/motd 가 green 으로 켜진다
		{ t: TL.copy, id: "move" }, // index.html 이 yellow 로 떠올라 upperdir 로 간다
		{ t: TL.edit, id: "tick" }, // 복사본과 merged 의 내용이 바뀌며 반짝인다
		{ t: TL.whiteout, id: "err" }, // whiteout 칸이 red 로 생긴다
		{ t: TL.shared, id: "ok", gain: 0.7 }, // lowerdir 두 줄이 green 으로 켜진다
	].filter((c) => c.t >= S.overlay && c.t < S.runtime);

	return {
		draw,
		back,
		front,
		status,
		cues,
		texts: [
			LAYERS,
			FILES,
			OV_NOTES,
			SHARED_NOTE,
			LOOKUP_TEXT,
			MISS_TEXT,
			HIT_TEXT,
			COPY_TEXT,
			EDITED_TEXT,
			PAGE_EDITED,
			WHITEOUT_DEV,
			WHITEOUT_TEXT,
			"lowerdir app · base upperdir 에 생긴 것 merged 에 보이는 파일",
		],
	};
}
