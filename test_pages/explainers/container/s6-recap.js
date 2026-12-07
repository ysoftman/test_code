// 06: 정리. container 가 몇 개든 kernel 은 하나다. 위에는 container 넷(앞의 둘은 한 Pod), 그 아래에 host kernel,
// 맨 아래에 정리 표가 있다. syscall(cyan 점)은 어느 container 에서 나든 같은 kernel 로 내려가고,
// kernel 에 붙은 eBPF 프로그램 하나가 그것을 다 본다. 점은 front canvas 에 그린다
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
	BPF,
	FLEET,
	INSIDE_PID,
	KERNEL6,
	POD,
	RECAP,
	RECAP_HEAD,
	S,
	TL,
} from "./data.js";
import { boxCls, fadeIn, num, paneTitle, place } from "./lib.js";

export function buildRecap(X, root) {
	const { W, H, C, KIND, MO, INSET, INSET_Y, TITLE_GAP, CHIP1, CHIP2 } = X;
	const { LINE1, LINE2, chip2 } = X;

	// ───────── 배치 ─────────
	// 위: container 넷. Pod 틀이 앞의 둘을 감싸므로 그 둘레만큼 자리를 남긴다
	const POD_PAD = 14;
	const IN_GAP = 12;
	const OUT_GAP = 16;
	const POD_GAP = 24;
	const cw = (W - 2 * POD_PAD - IN_GAP - POD_GAP - OUT_GAP) / FLEET.length;
	const podY = TITLE_GAP;
	const podW = 2 * cw + IN_GAP + 2 * POD_PAD;
	const ctrY = podY + TITLE_GAP + 14;
	const ctrH = TITLE_GAP + CHIP2 + INSET_Y;
	const podH = ctrY + ctrH + POD_PAD - podY;
	const ctrX = [
		POD_PAD,
		POD_PAD + cw + IN_GAP,
		podW + POD_GAP,
		podW + POD_GAP + cw + OUT_GAP,
	];
	// 가운데: host kernel. 윗변이 syscall 이 들어오는 자리이고, 오른쪽 안에 eBPF 프로그램이 붙는다
	const SYS_GAP = 72;
	const kernelY = podY + podH + SYS_GAP;
	const KERNEL_PAD = 14;
	const kernelH = CHIP2 + 2 * KERNEL_PAD;
	// 둘째 줄에 hook 이름(raw_syscalls:sys_enter)과 센 값이 나란히 드는 폭이다
	const bpfW = 500;
	const bpfX = W - KERNEL_PAD - bpfW;
	const bpfY = kernelY + KERNEL_PAD;
	// 아래: 정리 표 네 줄
	const ROW_GAP = 8;
	const tableY = H - RECAP.length * CHIP1 - (RECAP.length - 1) * ROW_GAP;
	const headY = tableY - LINE2 - 8;

	// ───────── 시각 ─────────
	// syscall: container 마다 TL.sysGap 간격으로 하나씩, container 사이에는 TL.sysLag 만큼 어긋나게 낸다.
	// eBPF 프로그램이 붙은 뒤에 kernel 에 닿은 것은 윗변을 따라 프로그램까지 간다
	const EDGE_DUR = 0.35;
	const calls = [];
	FLEET.forEach((_, j) => {
		for (let k = 0; ; k++) {
			const at = TL.sysFrom + j * TL.sysLag + k * TL.sysGap;
			const hit = at + TL.sysDur;
			if (hit > TL.sysTo) break;
			const seen = hit >= TL.bpfIn;
			calls.push({ j, at, hit, seen, end: seen ? hit + EDGE_DUR : hit });
		}
	});
	const seenAt = calls
		.filter((c) => c.seen)
		.map((c) => c.end)
		.sort((a, b) => a - b);
	const seenCount = (t) => seenAt.filter((at) => t >= at).length;
	const F2_END = TL.podIn - 0.2;
	const F3_END = TL.limitIn - 0.2;
	// eBPF 프로그램을 말하는 자막 구간에 닿은 syscall. 반짝임은 이것들에만 붙는다 (그 뒤로는 값만 조용히 오른다)
	const seenInFocus = seenAt.filter((at) => at < F2_END);

	// ───────── DOM ─────────

	const pod = place(root, boxCls("dim"), 0, podY, podW, podH);
	paneTitle(pod, `${POD.name} · ${POD.note}`);
	const fleet = FLEET.map((f, j) => {
		const el = place(root, boxCls(KIND.view), ctrX[j], ctrY, cw, ctrH);
		paneTitle(el, "container");
		const proc = chip2(
			root,
			KIND.proc,
			ctrX[j] + INSET,
			ctrY + TITLE_GAP,
			cw - 2 * INSET,
			f.app,
			INSIDE_PID,
		);
		return { el, proc };
	});
	const sysLabel = place(
		root,
		"ctr-note ctr-small ctr-path",
		ctrX[0] + cw / 2 + 18,
		podY + podH + (SYS_GAP - LINE2) / 2,
		null,
		LINE2,
		"syscall",
	);
	const kernel = place(root, boxCls(KIND.host), 0, kernelY, W, kernelH);
	const kernelLabel = place(
		root,
		"ctr-label",
		INSET + 8,
		kernelY + (kernelH - LINE1 - LINE2) / 2,
		null,
		LINE1 + LINE2,
	);
	const kernelName = node(kernelLabel, "div", "", KERNEL6.name);
	node(kernelLabel, "div", "ctr-l2", KERNEL6.note);
	// 프로그램 상자는 violet, hook 이름은 cyan 글자다 (ebpf 편과 같다)
	const bpf = chip2(root, KIND.prog, bpfX, bpfY, bpfW, BPF.name, "");
	bpf.l2.classList.add("ctr-split");
	node(bpf.l2, "span", "ctr-path", BPF.hook);
	const bpfSeen = node(bpf.l2, "span", "");

	const head = place(
		root,
		"ctr-note ctr-small",
		0,
		headY,
		W,
		LINE2,
		RECAP_HEAD,
	);
	const rows = RECAP.map((r, i) => {
		const kind = KIND[r.kind] ?? "dim";
		const el = place(
			root,
			boxCls(kind, "ctr-chip ctr-recap"),
			0,
			tableY + i * (CHIP1 + ROW_GAP),
			W,
			CHIP1,
		);
		const tone = r.kind === "bad" ? "ctr-bad" : `ctr-kind-${kind}`;
		node(el, "span", tone, r.key);
		node(el, "span", "", r.what);
		node(el, "span", "ctr-dim", r.how);
		return { el, kind, bad: r.kind === "bad" };
	});

	// ───────── 그리기 ─────────

	function draw(t) {
		// Pod: 묶음이라는 것을 말할 때 "지금 봐야 할 것"(accent)으로 나타나고, 그 뒤로는 회색 틀로 남는다
		applyAppear(pod, t, TL.podIn);
		const podNow = t >= TL.podIn && t < F3_END;
		const podBorn = flash(t, TL.podIn + MO.enter * 0.5);
		// 안에 든 container 의 제목이 바탕색을 깔고 있어, 배경색은 깔지 않고 테두리와 빛으로만 켠다
		putBox(pod, "dim", podNow ? 1 : 0, {
			hot: "accent",
			fill: 0,
			glow: podNow ? 0.6 + podBorn : 0,
			glowSize: "lg",
		});
		fleet.forEach((f, j) => {
			applyAppear(f.el, t, TL.fleet[j]);
			applyAppear(f.proc.el, t, TL.fleet[j] + 0.12);
			const born = flash(t, TL.fleet[j] + MO.enter * 0.5);
			putBox(f.el, KIND.view, born, { glow: born });
		});
		applyAppear(sysLabel, t, TL.sysFrom);

		// kernel: 처음에는 "하나뿐인 kernel" 로 accent, 끝에는 "함께 쓰는 만큼 약한 격리" 로 red 다
		applyAppear(kernel, t, TL.kernelIn);
		applyAppear(kernelLabel, t, TL.kernelIn);
		const one = t >= TL.kernelIn && t < TL.bpfIn - 0.2;
		const weak = t >= TL.limitIn;
		const weakFlash = flash(t, TL.limitIn);
		putBox(kernel, KIND.host, one || weak ? 1 : 0, {
			hot: weak ? "red" : "accent",
			fill: weak ? 0.4 + 0.6 * weakFlash : one ? 1 : 0,
			glow: weak
				? 0.6 + weakFlash
				: one
					? 0.7 + 0.3 * pulse(t - TL.kernelIn)
					: 0,
			glowSize: "lg",
		});
		put(kernelName, "class", one ? "ctr-hot" : weak ? "ctr-bad" : "");

		// eBPF 프로그램: 닿는 syscall 을 센다. 이 상자를 말하는 자막 동안만 켜져 있고 닿을 때마다 반짝인다.
		// 그 뒤로는 평소 모양으로 돌아가 값만 오른다 (Pod · 한계 자막 동안 깜빡이지 않는다)
		applyAppear(bpf.el, t, TL.bpfIn);
		const bpfNow = t >= TL.bpfIn && t < F2_END;
		const got = bpfNow ? flash(t, seenInFocus, MO.flash * 0.8) : 0;
		put(bpfSeen, "text", `${BPF.seen} ${seenCount(t)}`);
		put(bpfSeen, "textShadow", glowShadow("cyan", "sm", got));
		putBox(bpf.el, KIND.prog, bpfNow ? 1 : 0, {
			base: "bg",
			glow: bpfNow ? 0.7 + 0.5 * got : 0,
			glowSize: "lg",
		});

		applyAppear(head, t, TL.recap[0] - 0.1);
		rows.forEach((r, i) => {
			const at = r.bad ? TL.limitIn : TL.recap[i];
			// 마지막 줄("한계")은 main 바닥에 닿아 있어 올라오는 모션 없이 나타난다
			if (r.bad) fadeIn(r.el, t, at);
			else applyAppear(r.el, t, at);
			const f = flash(t, at + MO.enter * 0.5, MO.flash * 2);
			// "한계" 줄은 상태(red)라 켜진 채로 남는다
			putBox(r.el, r.kind, r.bad ? 1 : f, {
				hot: r.bad ? "red" : r.kind,
				fill: r.bad ? 0.4 + 0.6 * f : f,
				glow: r.bad ? 0.4 + f : f,
			});
		});
	}

	// syscall 점. kernel 윗변까지 곧게 내려가고, eBPF 프로그램이 있으면 윗변을 따라 그 프로그램까지 간다
	const ctrBottom = ctrY + ctrH;
	const bpfMid = bpfX + bpfW / 2;
	// syscall 이 내려가는 길: container 마다 kernel 윗변까지 가는 흐린 화살표
	function back(ctx, t) {
		const shown = tween(t, TL.sysFrom, MO.enter);
		if (shown <= 0) return;
		ctx.save();
		ctx.globalAlpha *= 0.45 * shown;
		ctx.strokeStyle = C.cyan;
		ctx.fillStyle = C.cyan;
		ctx.lineWidth = 2;
		for (const x0 of ctrX) {
			const x = x0 + cw / 2;
			ctx.beginPath();
			ctx.moveTo(x, ctrBottom + 4);
			ctx.lineTo(x, kernelY - 12);
			ctx.stroke();
			ctx.beginPath();
			ctx.moveTo(x, kernelY - 3);
			ctx.lineTo(x - 6, kernelY - 13);
			ctx.lineTo(x + 6, kernelY - 13);
			ctx.closePath();
			ctx.fill();
		}
		ctx.restore();
	}

	function front(ctx, t) {
		if (t < TL.sysFrom) return;
		for (const c of calls) {
			if (t < c.at || t >= c.end) continue;
			const x0 = ctrX[c.j] + cw / 2;
			let x = x0;
			let y = lerp(ctrBottom, kernelY, tween(t, c.at, TL.sysDur, ease.inCubic));
			if (t >= c.hit) {
				// 윗변을 따라가다 프로그램 칸의 윗변으로 들어간다
				const p = tween(t, c.hit, EDGE_DUR, ease.inOutCubic);
				x = lerp(x0, bpfMid, p);
				y = lerp(kernelY, bpfY, p);
			}
			const shape = { type: "circle", cx: x, cy: y, r: 6 };
			drawHalo(ctx, "cyan", "sm", 1, shape, { layers: 2 });
			ctx.fillStyle = C.cyan;
			ctx.beginPath();
			ctx.arc(x, y, 6, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	const status = (t) => {
		// "kernel 1" 은 그림의 kernel 이 accent 인 동안만 accent 다
		const one = t >= TL.kernelIn && t < TL.bpfIn - 0.2;
		const items = [
			{
				label: "kernel",
				value: num(KERNEL6.count),
				tone: one ? "accent" : undefined,
			},
			{ label: "container", value: num(FLEET.length) },
		];
		if (t >= TL.bpfIn) {
			items.push({
				label: "eBPF 가 본 syscall",
				value: num(seenCount(t)),
				tone: "cyan",
				changedAt: seenInFocus,
			});
		}
		return items;
	};

	const cues = [
		{ t: TL.fleet[0], id: "pop" }, // container 넷이 차례로 나타난다
		{ t: TL.sysFrom, id: "move" }, // 첫 syscall 점이 kernel 로 내려간다
		{ t: TL.bpfIn, id: "pop" }, // eBPF 프로그램 칸이 violet 로 켜진다
		{ t: TL.podIn, id: "pop", gain: 0.7 }, // Pod 틀이 accent 로 나타난다 (새 요소)
		{ t: TL.limitIn, id: "err", gain: 0.7 }, // kernel 과 "한계" 줄이 red 가 된다
	].filter((c) => c.t >= S.recap);

	return {
		draw,
		back,
		front,
		status,
		cues,
		texts: [
			FLEET,
			INSIDE_PID,
			POD,
			KERNEL6,
			BPF,
			RECAP,
			RECAP_HEAD,
			"container syscall kernel eBPF 가 본 syscall 0123456789",
		],
	};
}
