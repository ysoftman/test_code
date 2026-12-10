/*
 * Container 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 장면 여섯 개(s1 ~ s6)가 각자 createStage 때 요소를 다 만들어 두고, seek(t) 는 시각표(data.js 의 TL)를
 * 조회해 그리기만 한다. 장면은 제 단계 동안만 보이지만, 속성은 보이든 말든 seek 마다 전부 다시 쓴다
 * (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다). canvas 두 장은 seek 마다 지우고 보이는 장면만 다시 그린다.
 */
import {
	clamp,
	createCodePane,
	createFrame,
	createLog,
	ease,
	loadFonts,
	node,
	progress,
	put,
	readingStretch,
	readTheme,
	setupCanvas,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	BUSY_CMD,
	CAPTIONS,
	CODE,
	CPU,
	CTR_NAME,
	DURATION,
	FEATURES,
	HOG_CMD,
	LINE,
	MEM,
	MKDIR_LINES,
	MOTD_TEXT,
	MOUNT_LINES,
	NS_PID,
	OUT,
	PID,
	STEPS,
	TL,
} from "./data.js";
import { boxCls, num, place, px } from "./lib.js";
import { buildIntro } from "./s1-intro.js";
import { buildNamespace } from "./s2-namespace.js";
import { buildCgroup } from "./s3-cgroup.js";
import { buildOverlay } from "./s4-overlay.js";
import { buildRuntime } from "./s5-runtime.js";
import { buildRecap } from "./s6-recap.js";

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// kubernetes 편(control plane violet · node indigo · 경로 cyan · Pod 회색)과
// ebpf 편(kernel 회색 · eBPF 프로그램 violet · hook cyan)에 맞췄다.
// 상태 색(green · red · yellow)과 accent 는 종류 색으로 쓰지 않고 강조될 때의 색으로만 쓴다.
// process 와 파일 칸은 상태(running green · throttle yellow · kill red · whiteout red)가 주인공이라 회색이다.
// pink · orange 는 red 상태(OOM kill · whiteout) 옆에서 헷갈리고, blue 는 indigo 와 가까워 종류 색으로 쓰지 않는다
const KIND = {
	view: "violet", // container 안에서 보이는 범위: namespace 창, container 틀, merged
	limit: "indigo", // cgroup. 쓰는 양의 한도
	path: "cyan", // 저장소와 경로 (cyan 의 뜻): image layer, upperdir, rootfs. eBPF hook 이름도 cyan 글자다
	prog: "violet", // kernel 에 올린 eBPF 프로그램 (ebpf 편과 같은 색). 06 에만 나오고 container 틀과는 자리로 갈린다
	proc: "dim", // process, 파일 칸
	host: "dim", // host 쪽: kernel, hypervisor, VM, host 의 process 목록, config.json
};

// side 폭. 코드 창의 가장 긴 줄(36칸)이 22px 글자로 한 줄에 들고 오른쪽 빈 띠가 32px 아래인 폭이다
const SIDE_W = 560;
// canvas 는 main 보다 사방으로 이만큼 크다. main 가장자리의 glow 가 잘리지 않는다
const PADC = 40;
// 코드 창이 17줄이라 로그는 항목 4개 높이다 (5개면 코드 줄 높이가 kit fit 의 하한 1.4 아래로 내려간다)
const LOG_ROWS = 4;

export function createStage(mountEl) {
	mountEl.classList.add("ctr");
	const theme = readTheme();
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const SMALL = theme.size.small;

	const frame = createFrame(mountEl, {
		command: "explain container",
		title: "Container",
		side: true,
		sideWidth: SIDE_W,
		// side 는 코드 창 첫 줄이 쳐지기 시작할 때 함께 나타난다. 그 전에는 빈 테두리를 그리지 않는다
		sideAt: TL.codeIn,
	});
	const main = frame.main;
	const { w: W, h: H } = frame.layout.main;

	// ───────── 배치 값 (main 안 px). 장면들이 같이 쓴다 ─────────
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)는
	// 얇은 테두리 때와 같다 (stage.css 의 --xk-box-pad-thick)
	const PAD_X = SP.boxPadX - BOX.grow;
	const PAD_Y = SP.boxPadY - BOX.grow;
	const INSET = BOX.border + PAD_X;
	const INSET_Y = BOX.border + PAD_Y;
	// 윗선에 얹은 제목(.xk-pane-title)의 아래 절반 + 테두리. 제목이 있는 상자는 위쪽을 이만큼 비운다
	const TITLE_GAP = Math.round((SMALL * theme.leading) / 2 + SP.border);
	const LINE1 = 34; // 28px(body) 글자 한 줄
	const LINE2 = 30; // 22px(small) 글자 한 줄
	const CHIP1 = LINE1 + 2 * INSET_Y; // 한 줄 상자
	const CHIP2 = LINE1 + LINE2 + 2 * INSET_Y; // 두 줄 상자 (이름 + 작은 설명)
	mountEl.style.setProperty("--ctr-line1", px(LINE1));
	mountEl.style.setProperty("--ctr-line2", px(LINE2));
	mountEl.style.setProperty("--ctr-title-gap", px(TITLE_GAP));

	// 두 줄 상자: 이름(28px) + 설명(22px)
	const chip2 = (parent, kind, x, y, w, name, note, extra = "") => {
		const el = place(
			parent,
			boxCls(kind, `ctr-chip${extra ? ` ${extra}` : ""}`),
			x,
			y,
			w,
			CHIP2,
		);
		const l1 = node(el, "div", "ctr-l1", name);
		const l2 = node(el, "div", "ctr-l2", note);
		return { el, l1, l2 };
	};

	const X = {
		theme,
		C: theme.color,
		MO,
		SP,
		BOX,
		W,
		H,
		KIND,
		PAD_X,
		PAD_Y,
		INSET,
		INSET_Y,
		TITLE_GAP,
		LINE1,
		LINE2,
		CHIP1,
		CHIP2,
		chip2,
	};

	// ───────── DOM: main ─────────

	const canvasBox = {
		x: -PADC,
		y: -PADC,
		width: W + 2 * PADC,
		height: H + 2 * PADC,
		className: "ctr-canvas",
	};
	const back = setupCanvas(main, canvasBox);
	const BUILDERS = [
		buildIntro,
		buildNamespace,
		buildCgroup,
		buildOverlay,
		buildRuntime,
		buildRecap,
	];
	const scenes = BUILDERS.map((build, i) => {
		const root = node(main, "div", "ctr-scene");
		return { root, from: STEPS[i].start, to: STEPS[i].end, ...build(X, root) };
	});
	const front = setupCanvas(main, canvasBox);

	// ───────── DOM: side ─────────
	// 위: host shell 의 명령. 아래: 그 명령의 출력 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가
	// 꼭 드는 높이로 정하고, 코드 창은 side 의 나머지를 kit fit 으로 채운다

	const TITLE_IN = (SMALL * theme.leading) / 2 + SP.border;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	// kit 에 shell 용 색칠은 없다. 주석(#) · 문자열 · 숫자만 칠하면 되므로 python 규칙을 빌려 쓴다.
	// 이 명령들에는 python 키워드나 "이름(" 꼴이 없어 다른 색은 붙지 않는다
	const code = createCodePane(frame.side, {
		filename: "host shell (root)",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "출력" });

	// 코드는 01 에서 한 번에 친다. 뒤 단계는 그 줄을 강조하며 따라간다
	const codeEvents = [];
	{
		let clock = TL.codeIn;
		for (const line of CODE) {
			const dur = Math.max(0.05, [...line].length * (MO.type / 3));
			codeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.03;
		}
	}
	function revealAt(t) {
		let reveal = 0;
		for (let i = 0; i < codeEvents.length; i++) {
			const ev = codeEvents[i];
			if (t >= ev.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= ev.start) reveal = i + progress(t, ev.start, ev.end);
			break;
		}
		return reveal;
	}
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로.
	// 05 에서 runc 가 root 를 읽을 때는 mount 줄을 켜지 않는다. layer 를 겹쳐 mount 하는 일은 runc 몫이 아니다
	const CODE_MARKS = [
		...FEATURES.map((f, i) => [TL.feat[i], f.line]),
		[TL.featEnd, null],
		[TL.hostIn, LINE.unshare],
		[TL.nsHead, null],
		[TL.dirIn, [LINE.mkdir, LINE.cd]],
		[TL.procsLine, LINE.procs],
		[TL.memLine, LINE.memory],
		[TL.cpuLine, LINE.cpu],
		[STEPS[2].poster + 0.1, null],
		[TL.rows.base, MKDIR_LINES], // lowerdir · upperdir 가 될 directory 가 생긴다
		[TL.rows.merged, MOUNT_LINES], // mount 하면 merged 에 겹친 모습이 보인다
		[TL.readHot, null],
		[TL.part[0], LINE.unshare],
		[TL.part[1], [LINE.memory, LINE.cpu]],
		[TL.part[2], null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	// 로그. 제목은 친 명령, 내용은 그 출력이다 (실제 실행 결과의 형식을 따랐다. data.js 머리말).
	// 점 색: blue 내가 친 명령 · 적은 값, green 결과가 뜻대로 나옴, red kill · whiteout, yellow 기다림
	const inside = (cmd) => `sh 안에서: ${cmd}`;
	const LOG = [
		{
			t: TL.procHot + 1.2,
			title: "ps -e -o pid,comm",
			detail: OUT.hostPs,
		},
		{
			t: TL.nsProc + 0.5,
			title: inside("echo $$"),
			detail: `${NS_PID.sh}`,
			tone: "blue",
		},
		{
			t: TL.link + 1.4,
			title: `grep NStgid /proc/${PID.sh}/status`,
			detail: `NStgid: ${PID.sh} ${NS_PID.sh}`,
			tone: "good",
		},
		{
			t: TL.hidden[2] + 0.6,
			title: inside("ps -e -o pid,comm"),
			detail: OUT.nsPs,
		},
		{
			t: TL.memMax + 1.1,
			title: "cat memory.max",
			detail: `${MEM.bytes}`,
			tone: "blue",
		},
		{ t: TL.kill + 0.1, title: inside(HOG_CMD), detail: "Killed", tone: "bad" },
		{
			t: TL.kill + 1.1,
			title: "cat memory.events",
			detail: OUT.oomEvents,
			tone: "bad",
		},
		// busy loop 는 끝나지 않고 출력도 없다. 도는 동안 다른 터미널에서 cpu.stat 을 읽는다
		{ t: TL.play, title: inside(BUSY_CMD) },
		{
			t: TL.play + CPU.periods * TL.periodDur + 0.1,
			title: "cat cpu.stat",
			detail: `nr_periods ${CPU.periods} · nr_throttled ${CPU.periods}`,
			tone: "warn",
		},
		{
			t: TL.probe[3] + 0.2,
			title: "cat merged/etc/motd",
			detail: MOTD_TEXT,
			tone: "good",
		},
		{
			t: TL.edit + 0.2,
			title: "echo hi >> merged/www/index.html",
			detail: OUT.copyUp,
			tone: "warn",
		},
		{
			t: TL.whiteout + 0.6,
			title: "rm merged/etc/motd; ls -l up/etc",
			detail: OUT.whiteoutLs,
			tone: "bad",
		},
		{
			t: TL.running + 0.1,
			title: `runc run -d -b bundle ${CTR_NAME}`,
			detail: OUT.runcState,
			tone: "good",
		},
		{
			t: TL.recap[2] + 0.6,
			title: "Done",
			detail: OUT.done,
			tone: "good",
		},
	];

	// ───────── seek ─────────

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		back.clear();
		front.clear();
		back.ctx.translate(PADC, PADC);
		front.ctx.translate(PADC, PADC);
		let status = [];
		for (const s of scenes) {
			// 장면은 제 단계가 끝나면 통째로 사라지고, 다음 장면의 요소는 그 뒤(MO.exit)부터 나타난다
			const last = s.to >= DURATION;
			const on = t >= s.from && (last || t < s.to + MO.exit);
			const fade = last ? 1 : 1 - tween(t, s.to, MO.exit, ease.inCubic);
			put(s.root, "visibility", on ? "inherit" : "hidden");
			put(s.root, "opacity", num(on ? fade : 0));
			s.draw(t);
			if (!on) continue;
			back.ctx.globalAlpha = fade;
			front.ctx.globalAlpha = fade;
			s.back?.(back.ctx, t);
			s.front?.(front.ctx, t);
			if (t < s.to || last) status = s.status(t);
		}
		back.ctx.globalAlpha = 1;
		front.ctx.globalAlpha = 1;
		code.update({
			reveal: revealAt(t),
			highlight: highlightAt(t),
			t,
			highlightAt: codeLineAt,
		});
		log.update(t, LOG);
		frame.setStatus(status, t);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 장면마다 제 사건의 타임라인 값으로 큐를 낸다.
	// 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다
	const cues = scenes.flatMap((s) => s.cues ?? []).sort((a, b) => a.t - b.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		CODE,
		LOG,
		mountEl.textContent,
		scenes.map((s) => s.texts ?? []),
		"host shell (root) 출력 █❯…",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
