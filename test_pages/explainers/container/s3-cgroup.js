// 03: cgroup. /sys/fs/cgroup/demo 라는 directory 의 파일에 값을 적어 process 가 쓰는 양을 제한한다.
// 왼쪽은 그 directory 의 파일 여섯 개(값이 그 자리에서 바뀐다)와 안에 든 process,
// 오른쪽은 memory · cpu controller 가 하는 일이다. 막대 두 개는 back canvas 에 그리고 글자는 DOM 이다
import {
	alphaColor,
	applyAppear,
	clamp,
	drawHalo,
	flash,
	glowShadow,
	lerp,
	mixColor,
	node,
	progress,
	put,
	putBox,
	tween,
} from "../kit/kit.js";
import {
	CG_FILES,
	CG_NOTE,
	CG_PROC_HEAD,
	CG_TEXT,
	CGROUP_DIR,
	CPU,
	CPU_MAX_TEXT,
	CPU_MS,
	HOG_CMD,
	MEM,
	PID,
	S,
	TL,
} from "./data.js";
import { boxCls, fadeIn, num, paneTitle, place } from "./lib.js";

const span = (cls, text) => `<span class="${cls}">${text}</span>`;

export function buildCgroup(X, root) {
	const { W, H, C, KIND, MO, BOX, INSET, INSET_Y, TITLE_GAP, CHIP2 } = X;
	const { LINE1, LINE2, chip2 } = X;

	// ───────── 시각과 값 ─────────
	const MIB = MEM.bytes / MEM.limitMib;
	const FULL = TL.kill - 0.4; // 사용량이 한도에 닿는 때. kill 까지는 한도에 붙어 있다 (더 줄일 수 없는 동안)
	const DROP_END = TL.drop + TL.dropDur;
	const RUN = CPU.quota / CPU.period; // 한 주기 가운데 실행할 수 있는 몫
	const periodAt = (k) => TL.play + k * TL.periodDur;
	const PERIODS = Array.from({ length: CPU.periods }, (_, k) => k);
	const runAt = PERIODS.map((k) => periodAt(k));
	const throttleAt = PERIODS.map((k) => periodAt(k + RUN));
	const PLAY_END = periodAt(CPU.periods);
	const killAt = [TL.kill]; // OOM kill 은 한 번이다
	const countAt = (list, t) => list.filter((at) => t >= at).length;

	// cgroup 이 쓰는 메모리 (MiB). sh 만 있을 때 base, tail 이 뜨면 한도까지 자라고, kill 뒤에 돌아온다
	const memMib = (t) => {
		if (t < TL.procs) return 0;
		if (t < TL.grow) return MEM.baseMib;
		if (t < TL.drop) {
			return lerp(MEM.baseMib, MEM.limitMib, progress(t, TL.grow, FULL));
		}
		return lerp(MEM.limitMib, MEM.baseMib, tween(t, TL.drop, TL.dropDur));
	};
	// busy loop 를 도는 sh 의 CPU: 주기마다 앞의 RUN 만큼 실행하고 나머지는 기다린다
	const cpuAt = (t) => {
		if (t < TL.play) return { on: false, run: false, used: 0, elapsed: 0 };
		const p = Math.min((t - TL.play) / TL.periodDur, CPU.periods);
		const k = Math.min(Math.floor(p), CPU.periods - 1);
		const f = p - k;
		return {
			on: true,
			run: f < RUN,
			used: (k * RUN + Math.min(f, RUN)) * CPU_MS.period,
			elapsed: p * CPU_MS.period,
		};
	};

	// ───────── 배치 ─────────
	const NOTE_Y = H - LINE2;
	const BOTTOM = NOTE_Y - 10;
	const LEFT_W = 560;
	const RX = LEFT_W + 24;
	const RW = W - RX;
	// 왼쪽: directory 상자, 그 아래에 안에 든 process 두 칸
	const CHIP_GAP = 12;
	const chipW = (LEFT_W - CHIP_GAP) / 2;
	const chipY = BOTTOM - CHIP2;
	const headY = chipY - LINE2 - 2;
	const dirY = TITLE_GAP;
	const dirH = headY - 8 - dirY;
	const rowH = (dirH - TITLE_GAP - INSET_Y) / CG_FILES.length;
	const ROW_H = LINE1 + LINE2;
	const rowTop = (i) => dirY + TITLE_GAP + i * rowH;
	// 오른쪽: memory 상자와 cpu 상자. 막대 자리(TX, TW)는 둘이 같다
	const memY = TITLE_GAP;
	const memH = 252;
	const cpuY = memY + memH + 12 + TITLE_GAP;
	const cpuH = BOTTOM - cpuY;
	const TX = RX + 20;
	const TW = RW - 40;
	const LABEL_DY = TITLE_GAP + 8; // 상자 위에서 첫 글자 줄까지
	// memory 막대: 0 ~ 125M. 한도(100M)가 막대의 80% 자리에 온다
	const MEM_SCALE = 125;
	const PPM = TW / MEM_SCALE;
	const limitX = TX + MEM.limitMib * PPM;
	const mLabelY = memY + LABEL_DY;
	const mBarY = mLabelY + LINE2 + 8;
	const M_BAR_H = 100;
	const mAxisY = mBarY + M_BAR_H + 4;
	const mStateY = mAxisY + LINE2 + 8;
	// cpu 막대: 주기 CPU.periods 개
	const PW = TW / CPU.periods;
	const cLabelY = cpuY + LABEL_DY;
	const cBarY = cLabelY + LINE2 + 14;
	const cSumY = cpuY + cpuH - INSET_Y - LINE2 - 6;
	const cAxisY = cSumY - LINE2 - 4;
	const C_BAR_H = cAxisY - 4 - cBarY;

	// ───────── DOM: 왼쪽 ─────────

	const dir = place(root, boxCls(KIND.limit), 0, dirY, LEFT_W, dirH);
	paneTitle(dir, CGROUP_DIR);
	const files = CG_FILES.map((f, i) => {
		const el = place(
			root,
			"ctr-file",
			INSET,
			rowTop(i) + (rowH - ROW_H) / 2,
			LEFT_W - 2 * INSET,
			ROW_H,
		);
		node(el, "span", "", f.name);
		const value = node(el, "span", "ctr-file-value");
		node(el, "div", "ctr-file-desc", f.desc);
		return { el, value, name: f.name };
	});
	// 파일마다 t 의 값(html), 값이 바뀌어 반짝이는 시각, 반짝이는 색.
	// 색: blue 내가 적은 값, red kill, yellow 기다림. 처음부터 있던 값은 회색이다
	const pid = (id) => span("ctr-info", id);
	const VALUES = {
		"cgroup.procs": {
			tone: "blue",
			at: [TL.procs],
			html: (t) => {
				if (t < TL.procs) return CG_TEXT.empty;
				// tail 은 적어 넣은 것이 아니라 sh 의 child 라 같은 cgroup 에 태어났다
				const child = t >= TL.hogIn && t < TL.kill;
				return `${pid(PID.sh)}${child ? span("ctr-fg", ` · ${PID.hog}`) : ""}`;
			},
		},
		"memory.max": {
			tone: "blue",
			at: [TL.memMax],
			html: (t) => (t < TL.memMax ? "max" : pid(MEM.bytes)),
		},
		"memory.current": {
			at: [],
			html: (t) => {
				const bytes = Math.round(memMib(t)) * MIB;
				return bytes > 0 ? span("ctr-fg", bytes) : String(bytes);
			},
		},
		"memory.events": {
			tone: "red",
			at: [TL.kill],
			html: (t) => {
				const n = countAt(killAt, t);
				return n ? span("ctr-bad", `oom_kill ${n}`) : `oom_kill ${n}`;
			},
		},
		"cpu.max": {
			tone: "blue",
			at: [TL.cpuMax],
			html: (t) => (t < TL.cpuMax ? `max ${CPU.period}` : pid(CPU_MAX_TEXT)),
		},
		"cpu.stat": {
			tone: "yellow",
			at: throttleAt,
			html: (t) => {
				const n = countAt(throttleAt, t);
				return n ? span("ctr-warn", `nr_throttled ${n}`) : `nr_throttled ${n}`;
			},
		},
	};

	const procHead = place(
		root,
		"ctr-note ctr-small",
		0,
		headY,
		LEFT_W,
		LINE2,
		CG_PROC_HEAD,
	);
	// process 칸: 이름 / PID 와 상태
	const procChip = (i, name, id) => {
		const c = chip2(
			root,
			KIND.proc,
			i * (chipW + CHIP_GAP),
			chipY,
			chipW,
			name,
			"",
		);
		c.l2.classList.add("ctr-split");
		node(c.l2, "span", "", `PID ${id}`);
		return { ...c, tag: node(c.l2, "span", "") };
	};
	const sh = procChip(0, "sh", PID.sh);
	const hog = procChip(1, HOG_CMD, PID.hog);

	// ───────── DOM: 오른쪽 ─────────

	const memBox = place(root, boxCls(KIND.limit), RX, memY, RW, memH);
	paneTitle(memBox, "memory");
	const memCur = place(root, "ctr-note ctr-small", TX, mLabelY, null, LINE2);
	const LIMIT_W = 240;
	const memLimit = place(
		root,
		"ctr-note ctr-small ctr-center ctr-info",
		limitX - LIMIT_W / 2,
		mLabelY,
		LIMIT_W,
		LINE2,
		`memory.max ${MEM.text}`,
	);
	const TICK_W = 120;
	const memTicks = [0, MEM.limitMib / 2, MEM.limitMib].map((m) =>
		place(
			root,
			`ctr-note ctr-small ${m ? "ctr-center" : ""}`,
			TX + m * PPM - (m ? TICK_W / 2 : 0),
			mAxisY,
			TICK_W,
			LINE2,
			m ? `${m}M` : "0",
		),
	);
	const memState = place(root, "ctr-note ctr-small", TX, mStateY, TW, LINE2);
	memState.innerHTML = `${span("ctr-bad", CG_TEXT.oom)} · tail (PID ${PID.hog}) 만 죽었다`;

	const cpuBox = place(root, boxCls(KIND.limit), RX, cpuY, RW, cpuH);
	paneTitle(cpuBox, "cpu");
	const periodLabel = place(
		root,
		"ctr-note ctr-small",
		TX,
		cLabelY,
		null,
		LINE2,
		`${CG_TEXT.period} ${CPU_MS.period}ms`,
	);
	const legend = place(
		root,
		"ctr-note ctr-small ctr-legend",
		TX,
		cLabelY,
		TW,
		LINE2,
	);
	for (const [cls, text] of [
		["ctr-swatch-run", `${CG_TEXT.run} ${CPU_MS.quota}ms`],
		["ctr-swatch-wait", `${CG_TEXT.wait} ${CPU_MS.period - CPU_MS.quota}ms`],
	]) {
		const item = node(legend, "span", "ctr-legend-item");
		node(item, "span", `ctr-swatch ${cls}`);
		node(item, "span", "", text);
	}
	const cpuTicks = Array.from({ length: CPU.periods + 1 }, (_, k) => {
		const last = k === CPU.periods;
		return place(
			root,
			`ctr-note ctr-small ${k === 0 ? "" : last ? "ctr-right" : "ctr-center"}`,
			TX + k * PW - (k === 0 ? 0 : last ? TICK_W : TICK_W / 2),
			cAxisY,
			TICK_W,
			LINE2,
			k ? `${k * CPU_MS.period}ms` : "0",
		);
	});
	const cpuSum = place(root, "ctr-note ctr-small", TX, cSumY, TW, LINE2);

	const note = place(root, "ctr-note ctr-small", 0, NOTE_Y, W, LINE2, CG_NOTE);

	// ───────── 그리기 ─────────

	const shFlashAt = [TL.procs + MO.enter * 0.5];
	const stateAt = [...runAt, ...throttleAt];

	function draw(t) {
		applyAppear(dir, t, TL.dirIn);
		// directory 는 나타나는 순간 제 종류 색으로 한 번 켜진다
		const born = flash(t, TL.dirIn + MO.enter * 0.5);
		putBox(dir, KIND.limit, born, { glow: born });
		files.forEach((f, i) => {
			applyAppear(f.el, t, TL.dirIn + 0.15 + i * MO.stagger);
			const v = VALUES[f.name];
			put(f.value, "html", v.html(t));
			put(
				f.value,
				"textShadow",
				glowShadow(v.tone ?? "accent", "sm", v.tone ? flash(t, v.at) : 0),
			);
		});

		applyAppear(procHead, t, TL.procs);
		// sh: cgroup 에 들어온 순간 한 번 반짝이고, busy loop 를 도는 동안은 실행(green) · 기다림(yellow)이다
		applyAppear(sh.el, t, TL.procs);
		const cpu = cpuAt(t);
		const inFlash = flash(t, shFlashAt);
		put(sh.tag, "text", cpu.on ? (cpu.run ? CG_TEXT.run : CG_TEXT.wait) : "");
		put(sh.tag, "class", cpu.on ? (cpu.run ? "ctr-good" : "ctr-warn") : "");
		putBox(sh.el, KIND.proc, cpu.on ? 1 : inFlash, {
			hot: cpu.on ? (cpu.run ? "green" : "yellow") : "accent",
			fill: cpu.on ? 0.6 : inFlash,
			glow: cpu.on ? 0.5 + 0.5 * flash(t, stateAt) : inFlash,
		});
		// tail: 메모리를 끝없이 쓰다가 한도에서 죽는다. 죽은 뒤에는 red 테두리와 판정만 남는다
		applyAppear(hog.el, t, TL.hogIn);
		const dead = t >= TL.kill;
		const hogBorn = flash(t, TL.hogIn + MO.enter * 0.5);
		const killed = flash(t, TL.kill, MO.flash * 2);
		const used = Math.max(0, Math.round(memMib(t)) - MEM.baseMib);
		put(hog.tag, "text", dead ? CG_TEXT.killed : `${used}M`);
		put(hog.tag, "class", dead ? "ctr-bad" : "ctr-fg");
		put(hog.l1, "class", dead ? "ctr-l1 ctr-dim" : "ctr-l1");
		putBox(hog.el, KIND.proc, dead ? 1 : hogBorn, {
			hot: dead ? "red" : "accent",
			fill: dead ? killed : hogBorn,
			glow: dead ? 0.3 + killed : hogBorn,
		});

		applyAppear(memBox, t, TL.memChart);
		const memBorn = flash(t, TL.memChart + MO.enter * 0.5);
		putBox(memBox, KIND.limit, memBorn, { glow: memBorn });
		applyAppear(memCur, t, TL.memChart);
		const mib = Math.round(memMib(t));
		const atLimit = t >= FULL && t < DROP_END;
		put(
			memCur,
			"html",
			`memory.current ${span(atLimit ? "ctr-bad" : "ctr-fg", `${mib}M`)}`,
		);
		applyAppear(memLimit, t, TL.memMax);
		put(
			memLimit,
			"textShadow",
			glowShadow("blue", "sm", 0.5 + flash(t, TL.memMax + 0.1)),
		);
		for (const el of memTicks) applyAppear(el, t, TL.memChart + 0.1);
		applyAppear(memState, t, TL.kill + 0.2);

		applyAppear(cpuBox, t, TL.cpuChart);
		const cpuBorn = flash(t, TL.cpuChart + MO.enter * 0.5);
		putBox(cpuBox, KIND.limit, cpuBorn, { glow: cpuBorn });
		applyAppear(periodLabel, t, TL.periodLabel);
		applyAppear(legend, t, TL.quotaLabel);
		for (const el of cpuTicks) applyAppear(el, t, TL.cpuChart + 0.1);
		applyAppear(cpuSum, t, TL.play);
		const ms = (v) => `${Math.round(v / 10) * 10}ms`;
		put(
			cpuSum,
			"html",
			`${CG_TEXT.used} ${span("ctr-good", ms(cpu.used))} / ${CG_TEXT.elapsed} ${span("ctr-fg", ms(cpu.elapsed))}`,
		);

		fadeIn(note, t, TL.cgNote);
	}

	// 빗금. 무늬는 칸의 왼쪽 끝에 맞춰 두어 칸이 자라도 흐르지 않는다
	function hatch(ctx, x, y, w, h, color, gap, width) {
		if (w <= 0) return;
		ctx.save();
		ctx.beginPath();
		ctx.rect(x, y, w, h);
		ctx.clip();
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.beginPath();
		for (let d = -h; d < w + gap; d += gap) {
			ctx.moveTo(x + d, y + h);
			ctx.lineTo(x + d + h, y);
		}
		ctx.stroke();
		ctx.restore();
	}
	const vline = (ctx, x, y0, y1) => {
		ctx.beginPath();
		ctx.moveTo(x, y0);
		ctx.lineTo(x, y1);
		ctx.stroke();
	};

	function back(ctx, t) {
		const alpha = ctx.globalAlpha;
		// 값이 바뀐 파일 줄 뒤에 그 색 띠가 잠깐 깔린다
		files.forEach((f, i) => {
			const v = VALUES[f.name];
			const k = v.tone ? flash(t, v.at, MO.flash * 1.6) : 0;
			if (k <= 0) return;
			ctx.fillStyle = alphaColor(v.tone, 0.2 * k);
			ctx.fillRect(BOX.border, rowTop(i), LEFT_W - 2 * BOX.border, rowH);
		});

		// memory: 쓰는 양(막대)과 한도(세로선). 한도 너머는 쓸 수 없는 자리라 흐린 빗금이다
		if (t >= TL.memChart) {
			ctx.globalAlpha = alpha * tween(t, TL.memChart, MO.enter);
			const limited = tween(t, TL.memMax, MO.enter);
			if (limited > 0) {
				hatch(
					ctx,
					limitX,
					mBarY,
					TX + TW - limitX,
					M_BAR_H,
					alphaColor(C.faint, limited),
					10,
					1,
				);
			}
			ctx.strokeStyle = C.faint;
			ctx.lineWidth = 1;
			ctx.strokeRect(TX + 0.5, mBarY + 0.5, TW - 1, M_BAR_H - 1);
			// 한도에 붙어 있는 동안 red 로 물들고, 풀려나면 원래 색으로 돌아온다
			const hit =
				t < FULL
					? 0
					: t < TL.kill
						? progress(t, FULL, TL.kill)
						: 1 - tween(t, TL.drop, TL.dropDur);
			const color = mixColor(C.indigo, C.red, hit);
			const w = memMib(t) * PPM;
			if (w > 0) {
				ctx.fillStyle = alphaColor(color, 0.45);
				ctx.fillRect(TX, mBarY, w, M_BAR_H);
				ctx.fillStyle = color;
				ctx.fillRect(TX + Math.max(0, w - 3), mBarY, Math.min(3, w), M_BAR_H);
			}
			if (limited > 0) {
				const killed = flash(t, TL.kill, MO.flash * 2);
				const points = [
					[limitX, mBarY - 6],
					[limitX, mBarY + M_BAR_H + 6],
				];
				ctx.globalAlpha = alpha * limited;
				// kill 순간에는 한도 선이 red 로 크게 빛난다 (이때 화면의 lg 는 이것 하나다)
				drawHalo(
					ctx,
					killed > 0 ? "red" : "blue",
					killed > 0 ? "lg" : "md",
					killed > 0 ? 0.6 + killed : 0.5 + flash(t, TL.memMax + 0.1),
					{ type: "line", points, width: 3 },
				);
				ctx.strokeStyle = mixColor(C.blue, C.red, killed);
				ctx.lineWidth = 3;
				ctx.lineCap = "round";
				vline(ctx, limitX, points[0][1], points[1][1]);
			}
		}

		// cpu: 주기마다 앞의 몫만큼 실행(green)하고 나머지는 기다린다(yellow 빗금)
		if (t >= TL.cpuChart) {
			const shown = alpha * tween(t, TL.cpuChart, MO.enter);
			ctx.globalAlpha = shown;
			for (const k of PERIODS) {
				const x = TX + k * PW;
				const runW = PW * RUN;
				// cpu.max 를 적으면 주기마다 쓸 수 있는 몫이 흐리게 먼저 보인다
				const plan = tween(t, TL.cpuMax + k * MO.stagger, MO.enter);
				if (plan > 0) {
					ctx.fillStyle = alphaColor(C.green, 0.12 * plan);
					ctx.fillRect(x, cBarY, runW, C_BAR_H);
					const dim = alphaColor(C.yellow, 0.25 * plan);
					hatch(ctx, x + runW, cBarY, PW - runW, C_BAR_H, dim, 10, 1);
				}
				const f = clamp((t - periodAt(k)) / TL.periodDur, 0, 1);
				if (f <= 0) continue;
				ctx.fillStyle = alphaColor(C.green, 0.6);
				ctx.fillRect(x, cBarY, Math.min(f, RUN) * PW, C_BAR_H);
				const waitW = Math.max(0, f - RUN) * PW;
				if (waitW > 0) {
					ctx.fillStyle = alphaColor(C.yellow, 0.14);
					ctx.fillRect(x + runW, cBarY, waitW, C_BAR_H);
					hatch(ctx, x + runW, cBarY, waitW, C_BAR_H, C.yellow, 10, 2);
				}
			}
			ctx.strokeStyle = C.faint;
			ctx.lineWidth = 1;
			ctx.strokeRect(TX + 0.5, cBarY + 0.5, TW - 1, C_BAR_H - 1);
			for (const k of PERIODS.slice(1)) {
				vline(ctx, Math.round(TX + k * PW) + 0.5, cBarY, cBarY + C_BAR_H);
			}
			// 첫 주기를 가리키는 꺾쇠
			const mark = tween(t, TL.periodLabel, MO.enter);
			if (mark > 0) {
				ctx.globalAlpha = shown * mark;
				ctx.strokeStyle = C.dim;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.moveTo(TX + 1, cBarY - 3);
				ctx.lineTo(TX + 1, cBarY - 9);
				ctx.lineTo(TX + PW - 1, cBarY - 9);
				ctx.lineTo(TX + PW - 1, cBarY - 3);
				ctx.stroke();
			}
			// 지금 시각
			if (t >= TL.play && t < PLAY_END) {
				ctx.globalAlpha = shown;
				const x = TX + TW * progress(t, TL.play, PLAY_END);
				const points = [
					[x, cBarY - 8],
					[x, cBarY + C_BAR_H + 8],
				];
				drawHalo(ctx, "accent", "md", 1, { type: "line", points, width: 3 });
				ctx.strokeStyle = C.accent;
				ctx.lineWidth = 3;
				ctx.lineCap = "round";
				vline(ctx, x, points[0][1], points[1][1]);
			}
		}
		ctx.globalAlpha = alpha;
	}

	const status = (t) => {
		// sh 는 적어 넣은 뒤로 죽 들어 있고, tail 은 뜬 때부터 죽을 때까지만 든다
		const inside = [t >= TL.procs, t >= TL.hogIn && t < TL.kill];
		const items = [
			{
				label: "cgroup 안의 process",
				value: num(inside.filter(Boolean).length),
				changedAt: [TL.procs, TL.hogIn, TL.kill],
			},
		];
		if (t >= TL.memMax) {
			const full = t >= FULL && t < DROP_END;
			items.push({
				label: "memory",
				value: `${Math.round(memMib(t))}M / ${MEM.text}`,
				tone: full ? "bad" : undefined,
			});
		}
		if (t >= TL.kill) {
			items.push({
				label: "oom_kill",
				value: num(countAt(killAt, t)),
				tone: "bad",
				changedAt: TL.kill,
			});
		}
		if (t >= TL.cpuMax) {
			items.push({
				label: "nr_throttled",
				value: num(countAt(throttleAt, t)),
				tone: t >= throttleAt[0] ? "warn" : undefined,
				changedAt: throttleAt,
			});
		}
		return items;
	};

	// 큐: throttle 은 다섯 번 가운데 앞의 두 번만 낸다 (반복되는 일이라 뒤는 화면이 말한다)
	const cues = [
		{ t: TL.dirIn, id: "pop" }, // cgroup directory 가 나타나며 반짝인다
		{ t: TL.procs, id: "tick" }, // cgroup.procs 줄에 4321 이 blue 로 적힌다
		{ t: TL.memMax, id: "tick" }, // memory.max 줄과 한도 선이 blue 로 켜진다
		{ t: TL.hogIn, id: "pop" }, // tail 칸이 생긴다
		{ t: TL.kill, id: "err" }, // 한도 선과 tail 칸이 red 로 번쩍인다
		{ t: TL.cpuMax, id: "tick" }, // cpu.max 줄이 blue 로 켜진다
		{ t: throttleAt[0], id: "tick", gain: 0.8 }, // 첫 주기의 몫이 끝나 sh 가 yellow 가 된다
		{ t: throttleAt[1], id: "tick", gain: 0.5 }, // 둘째 주기도 같다
	].filter((c) => c.t >= S.cgroup && c.t < S.overlay);

	return {
		draw,
		back,
		status,
		cues,
		texts: [
			CG_FILES,
			CG_NOTE,
			CG_PROC_HEAD,
			CG_TEXT,
			CGROUP_DIR,
			HOG_CMD,
			"memory cpu memory.current memory.max max oom_kill nr_throttled tail 만 죽었다 PID ms M / · cgroup 안의 process",
		],
	};
}
