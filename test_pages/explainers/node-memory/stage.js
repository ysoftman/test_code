/*
 * Node Memory 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 장면 여섯 개(s1 ~ s6)가 각자 createStage 때 요소를 다 만들어 두고, seek(t) 는 시각표(data.js 의 TL)를
 * 조회해 그리기만 한다. 장면은 제 단계 동안만 보이지만, 속성은 보이든 말든 seek 마다 전부 다시 쓴다
 * (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다). canvas 두 장은 seek 마다 지우고 보이는 장면만 다시 그린다.
 */
import {
	clamp,
	createCodePane,
	createFrame,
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
import { CAPTIONS, CODE, DURATION, LINE, S, STEPS, TL } from "./data.js";
import { num, px } from "./lib.js";
import { buildIntro } from "./s1-intro.js";
import { buildKinds } from "./s2-kinds.js";
import { buildLists } from "./s3-lists.js";
import { buildFormula } from "./s4-formula.js";
import { buildNodes } from "./s5-nodes.js";
import { buildRecap } from "./s6-recap.js";

// 상자 · 조각의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이다.
// - 두 식은 뜻이 없는 색에서 골랐다: 대시보드 violet, 노드 알람 orange. 두 식이 한 줄에 나란히 나오므로
//   이웃하면 안 되는 짝(violet · pink, indigo · blue)을 피했다. orange 종류 옆에는 accent 강조를 쓰지 않는다.
// - anon 은 blue(원본 값): 원본이 RAM 에만 있는 값이다. 파일 캐시는 cyan(저장소): 디스크에 있는 원본의 사본이다.
// - disk 도 cyan(저장소)이다. 컨테이너 밖(커널 · 데몬), process, 노드 칸, 목록 틀은 회색이다.
// - 상태 색(green 회수 · 올라감, yellow 비교 · 내려감, red OOM)은 강조될 때의 색으로만 쓴다
const KIND = {
	dash: "violet",
	alarm: "orange",
	anon: "blue",
	file: "cyan",
	disk: "cyan",
	outside: "dim",
	node: "dim",
	proc: "dim",
};

// side 폭. 코드 창의 가장 긴 줄(36칸)이 22px 글자로 한 줄에 들고 오른쪽 빈 띠가 32px 아래인 폭이다
const SIDE_W = 560;
// canvas 는 main 보다 사방으로 이만큼 크다. main 가장자리의 glow 가 잘리지 않는다
const PADC = 40;

export function createStage(mountEl) {
	mountEl.classList.add("nmem");
	const theme = readTheme();
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const SMALL = theme.size.small;
	const C = theme.color;

	const frame = createFrame(mountEl, {
		command: "explain node-memory",
		title: "Node Memory",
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
	mountEl.style.setProperty("--nmem-line1", px(LINE1));
	mountEl.style.setProperty("--nmem-line2", px(LINE2));
	mountEl.style.setProperty("--nmem-title-gap", px(TITLE_GAP));

	// 종류 → 칠할 색 (canvas 용)
	const colorOf = (kind) => C[KIND[kind] ?? kind] ?? C.dim;

	// 두 줄 상자: 이름(28px) + 설명(22px)
	const chip2 = (parent, kind, x, y, w, name, note, extra = "") => {
		const el = node(
			parent,
			"div",
			`xk-box${kind && kind !== "dim" ? ` xk-box-${kind}` : ""} nmem-box nmem-chip${extra ? ` ${extra}` : ""}`,
		);
		el.style.left = px(x);
		el.style.top = px(y);
		el.style.width = px(w);
		el.style.height = px(CHIP2);
		const l1 = node(el, "div", "nmem-l1", name);
		const l2 = node(el, "div", "nmem-l2", note);
		return { el, l1, l2 };
	};

	const X = {
		theme,
		C,
		MO,
		SP,
		BOX,
		W,
		H,
		KIND,
		colorOf,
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
		className: "nmem-canvas",
	};
	const back = setupCanvas(main, canvasBox);
	const BUILDERS = [
		buildIntro,
		buildKinds,
		buildLists,
		buildFormula,
		buildNodes,
		buildRecap,
	];
	const scenes = BUILDERS.map((build, i) => {
		const root = node(main, "div", "nmem-scene");
		return { root, from: STEPS[i].start, to: STEPS[i].end, ...build(X, root) };
	});
	const front = setupCanvas(main, canvasBox);

	// ───────── DOM: side ─────────
	// 코드 창 하나가 side 를 채운다. 위는 두 식, 아래는 그 식이 읽는 /proc/meminfo 의 값이다.
	// kit 에 PromQL 색칠은 없다. 주석(#) · 문자열 · 숫자만 칠하면 되므로 python 규칙을 빌려 쓴다
	const code = createCodePane(frame.side, {
		filename: "두 식 · PromQL",
		lang: "python",
		lines: CODE,
		maxLines: CODE.length,
		fit: true,
	});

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
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const CODE_MARKS = [
		[TL.bothCode, [...LINE.dash, ...LINE.alarm]],
		[S.kinds, null],
		[TL.anon0, LINE.anonPages], // anon: meminfo 의 AnonPages
		[TL.file0, LINE.fileLru], // 페이지 캐시: Active(file) · Inactive(file)
		[TL.press0, LINE.availCache], // "캐시를 회수한다": MemAvailable 은 캐시를 쓸 수 있는 메모리로 센다
		[TL.stuck, null],
		[TL.laneIn, LINE.fileLru], // 03 의 두 목록이 곧 이 두 줄이다
		[S.formula, null],
		[TL.dashOn, [...LINE.dash, ...LINE.wsDef]],
		[TL.alarmOn, [...LINE.alarm, ...LINE.availDef]],
		[TL.diffOn, [LINE.wsMinus, LINE.availCache]],
		[S.nodes, null],
		[TL.recapHot[0], LINE.alarm],
		[TL.recapHot[1], LINE.wsDef], // 노드 working set 도 사용량에서 inactive file 만 뺀다
		[TL.recapHot[2], LINE.dash],
		[TL.recapHot[3], null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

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
		mountEl.textContent,
		scenes.map((s) => s.texts ?? []),
		"두 식 · PromQL ✓✗−+≈→←",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
