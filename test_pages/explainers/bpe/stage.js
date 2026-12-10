/*
 * BPE(Byte Pair Encoding) tokenizer 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 학습(쌍 빈도 · merge 순서)과 부호화(lowest · newer 가 어떻게 잘리는지)는 model.js 가 createStage 전에
 * 끝까지 계산해 둔다 (data.js 의 MODEL · ENC · ENC2). seek(t) 는 그 결과를 조회해 그리기만 한다.
 * corpus 칩 · 쌍 표 · merge 표 · vocabulary · 상태 줄 · 로그 · 자막의 숫자는 모두 같은 모델에서 나온다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다).
 */
import {
	alphaColor,
	appear,
	applyAppear,
	boxStyle,
	clamp,
	createCodePane,
	createFrame,
	createLog,
	ease,
	flash,
	glowShadow,
	lerp,
	loadFonts,
	node,
	progress,
	pulse,
	put,
	putBox,
	readingStretch,
	readTheme,
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	ASCII_WORD,
	BASE,
	byteLabel,
	CAPTIONS,
	CODE,
	CODE_LINE,
	CODE_ROWS,
	CODE_SCROLL,
	CUT,
	comma,
	DURATION,
	ENC,
	ENC2,
	GPT2,
	LAPS,
	LETTERS,
	LOG_ENTRIES,
	MERGES,
	mergedAt,
	NEW_CHAR,
	NEW_WORD,
	OTHER_ENCODINGS,
	PAIR_ROWS,
	RECAP,
	S,
	SAMPLE_EN,
	SAMPLE_KO,
	SECOND_DONE,
	SECOND_WORD,
	SPACE_MARK,
	STATES,
	STEPS,
	statusAt,
	TABLES,
	TL,
	tableAt,
	WALK,
	WALK2,
	WHOLE,
	WORDS,
} from "./data.js";
import { CORPUS, END, hex, utf8 } from "./model.js";

// side 폭. 코드의 가장 긴 줄(40자)이 22px 글자로 한 줄에 든다
const SIDE_W = 620;

// 종류 → 색 (kit/README.md "박스"). 같은 종류는 편 안에서 늘 같은 색이다.
// green · yellow · red · accent 는 종류 색이 아니라 상태와 "지금 봐야 할 것" 을 말하는 강조색(hot)으로만 쓴다:
// yellow = 세는 중 · 동률 · 남은 글자, green = 고른 쌍 · 새로 합쳐진 symbol · 결과 token, red = <unk> · 늘어난 token 수,
// accent = 지금 보는 줄
const KIND = {
	sym: "dim", // 글자 하나와 </w>. 여러 개가 줄지어 나오고 상태 색으로 자주 바뀐다
	merged: "violet", // merge 로 묶어 만든 symbol · token
	input: "blue", // 자를 단어 · 글자 (입력)
	byte: "cyan", // byte 하나 (데이터)
};
// symbol 의 종류: 글자 하나와 </w> 는 처음 vocabulary, 나머지는 merge 로 만든 것이다
const kindOf = (sym) =>
	sym === END || [...sym].length === 1 ? KIND.sym : KIND.merged;

const UNK = "<unk>";
const appliedOf = (walk) => walk.steps.filter((s) => s.applied);
const APPLIED = appliedOf(WALK);
const APPLIED2 = appliedOf(WALK2);
const FIRST_SKIP = WALK.steps.find((s) => !s.applied);

// 화면에만 쓰는 문구
const TEXT = {
	command: "explain bpe",
	title: "BPE Tokenizer",
	codeFile: "bpe.py",
	logTitle: "log",
	// 01
	seen: "학습에 나온 단어",
	unseen: "처음 보는 단어",
	ask: "어디서 잘라 token 으로 만들까?",
	cut: " 를 자르면",
	more: "…",
	// 02 · 03
	corpusTitle: "corpus · 단어와 빈도 (Sennrich 2016 의 예시)",
	corpusNote: `설명용 작은 corpus 다 · ${END} 는 단어의 끝을 표시`,
	times: "번",
	pairTitle: "쌍 빈도 · 단어 안에서만 센다",
	pairKinds: (n) => `쌍 ${n}종 · 위 ${PAIR_ROWS}줄`,
	tie: "동률",
	picked: "✓",
	pickedFirst: "✓ 먼저 센 쌍",
	tieNote: "동률은 구현마다 다르게 고른다",
	mergeTitle: "merge 표 · 배운 순서가 순위",
	// 04: ✓ · − 칸이 어느 단어에 적용한 결과인지
	mergeTitleFor: (word) => `merge 표 · ${word} 에 적용`,
	vocabTitle: "vocabulary",
	vocabSum: (k) => `글자 ${LETTERS.length} + ${END} 1 + merge ${k} =`,
	count: (n) => `${n}개`,
	// 04
	encTitle: (word) => `encode("${word}")`,
	inputLabel: "입력",
	splitLabel: "글자로",
	mergeLabel: (rank) => `merge ${rank}`,
	tokens: (n) => `${n} token`,
	encNote: `merge ${FIRST_SKIP.rank} ~ ${MERGES.length} 은 맞는 쌍이 없어 넘어간다`,
	enc2Note: `맞는 쌍이 없는 ${ENC2.tokens.slice(1).join(" · ")} 는 그대로 남는다`,
	hit: "✓",
	skip: "−",
	pointer: "❯",
	// 05
	unkTitle: "글자에서 시작 (01 ~ 04 의 방식)",
	unkNote1: `vocabulary 의 글자 ${LETTERS.length}개에 없는 글자다`,
	unkNote2: "모든 글자를 넣으면 base 가 13만 개 이상",
	byteTitle: "byte 에서 시작 (GPT-2)",
	arrow: "→",
	asciiNote: `ASCII 는 한 글자가 ${utf8(ASCII_WORD).length / ASCII_WORD.length} byte`,
	hangulNote: `한글은 한 글자가 ${utf8(NEW_CHAR).length} byte`,
	sumByte: "00 ~ FF 전부",
	sumMerge: "학습으로 배운 쌍",
	special: "특수 token",
	sumTotal: "GPT-2 의 token 종류",
	sampleTitle: `같은 뜻의 두 문장 · ${GPT2.tool} · encoding ${GPT2.encoding}`,
	bytesTo: (n) => ` · ${n} byte → `,
	legendMerged: "merge 로 묶인 token",
	legendByte: "byte 하나 그대로",
	// GPT-2 논문 2.2절, openai/gpt-2 encoder.py 의 정규식: 나눈 조각마다 따로 bpe 를 돌리고, 조각은 앞 공백을 품는다
	sampleNote1: `GPT-2 는 정규식으로 나눈 조각 안에서만 합친다 · ${END} 대신 단어 앞 공백(${SPACE_MARK})이 그 조각에 든다`,
	// 22 token 은 gpt2 vocabulary 의 사정이다: 같은 문장을 같은 도구의 다른 encoding 으로 센 수를 나란히 적는다
	sampleNote2: `${GPT2.encoding} 에는 한글 음절 token 이 없다 · 같은 문장이 ${OTHER_ENCODINGS.map((o) => `${o.encoding} 는 ${o.tokens.length}`).join(", ")} token`,
};

// 01 의 세 카드. rows 는 vocabulary 의 보기(두 줄), result 는 lowest 를 자른 결과다
const WHY = [
	{
		title: "단어 단위",
		desc: "단어 하나가 token 하나",
		vocab: `vocabulary · 단어 ${WORDS.length}개`,
		rows: [WORDS.slice(0, 2), WORDS.slice(2)],
		rowKind: [KIND.sym, KIND.sym],
		more: [false, false],
		result: [UNK],
		resultKind: KIND.sym,
		hot: "red",
		count: "1 token · OOV",
		mark: "✗",
		verdict: `없는 단어는 ${UNK} 가 된다`,
	},
	{
		title: "글자 단위",
		desc: "글자 하나가 token 하나",
		vocab: `vocabulary · 글자 ${LETTERS.length}개`,
		rows: [LETTERS.slice(0, 5), LETTERS.slice(5)],
		rowKind: [KIND.sym, KIND.sym],
		more: [false, false],
		result: [...NEW_WORD],
		resultKind: KIND.sym,
		hot: "yellow",
		count: `${NEW_WORD.length} token`,
		mark: "−",
		verdict: "대신 sequence 가 길어진다",
	},
	{
		title: "subword · BPE",
		desc: "자주 붙는 묶음이 token 하나",
		vocab: `vocabulary · 조각 ${BASE.length + MERGES.length}개`,
		// 글자 몇 개와, lowest 를 이루는 묶음 · 그다음으로 큰 묶음
		rows: [[...NEW_WORD], [...ENC.tokens, ENC2.tokens[0]]],
		rowKind: [KIND.sym, KIND.merged],
		more: [true, true],
		result: ENC.tokens,
		resultKind: KIND.merged,
		hot: "green",
		count: `${ENC.tokens.length} token`,
		mark: "✓",
		verdict: "처음 보는 단어도 조각으로",
	},
];

// 05 의 합: byte 256 + merge 50,000 + 특수 token 1 = vocabulary 50,257
const SUMS = [
	{ text: `byte ${GPT2.bytes}`, label: TEXT.sumByte, kind: KIND.byte },
	{
		text: `merge ${comma(GPT2.merges)}`,
		label: TEXT.sumMerge,
		kind: KIND.merged,
	},
	{
		text: `${TEXT.special} ${GPT2.special}`,
		label: GPT2.specialName,
		kind: KIND.sym,
	},
	{
		text: `vocabulary ${comma(GPT2.total)}`,
		label: TEXT.sumTotal,
		kind: KIND.sym,
	},
];
const SUM_OPS = ["+", "+", "="];
const SUM_TOTAL_AT = TL.sum + (SUMS.length - 1) * TL.sumGap;
// 05 의 token 칩이 차례로 나오는 시각
const CHIP_LEAD = 0.15;
const enChipAt = (j) => TL.sample + CHIP_LEAD + j * TL.chipGap;
const koChipAt = (j) => TL.sampleKo + CHIP_LEAD + j * TL.chipGap;
const KO_DONE = koChipAt(SAMPLE_KO.tokens.length);

// 코드 창 강조 줄 [시각, 줄 목록]. null 은 강조 없음
const MARKS = [
	[TL.corpus, [CODE_LINE.words]],
	[TL.pairs, CODE_LINE.count],
	[TL.tie, [CODE_LINE.best]],
	[LAPS[0].fuse, CODE_LINE.merge],
	[LAPS[0].row, [CODE_LINE.append]],
	[S.loop + 0.2, [CODE_LINE.loop]],
	[TL.done, [CODE_LINE.done]],
	// 04 로 넘어가며 코드 창이 encode 로 넘어간다
	[S.encode, null],
	[TL.split, [CODE_LINE.split]],
	[TL.walk, CODE_LINE.apply],
	[TL.result, [CODE_LINE.result]],
	[TL.secondSplit, [CODE_LINE.split]],
	[TL.secondWalk, CODE_LINE.apply],
	[SECOND_DONE, [CODE_LINE.result]],
	[S.bytes, null],
];
const markAt = (t) => {
	let lines = null;
	for (const [at, l] of MARKS) if (t >= at) lines = l;
	return lines;
};
const MARK_TIMES = MARKS.filter(([, l]) => l != null).map(([a]) => a);

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;

// 고정폭 글꼴에서 글자가 차지하는 폭(em). 라틴은 0.6em(Fira Code), 한글 · 전각은 1em 이다 (kit.js 의 lineEm 과 같다)
const WIDE_CHAR = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const LATIN_EM = 0.6;
function emOf(text) {
	let em = 0;
	for (const ch of String(text)) em += WIDE_CHAR.test(ch) ? 1 : LATIN_EM;
	return em;
}

// k 번째 merge 가 단어 w 에서 합치는 쌍의 왼쪽 자리(합치기 전 symbol 열의 index)들
const PAIR_LEFT = MERGES.map((m) =>
	m.at.map((ats) => ats.map((j, n) => j + n)),
);
// 문장의 글자마다 그 글자의 byte 를 담은 token 의 범위 [from, to). token 이 글자 경계를 넘으면 쓸 수 없다
function charGroups(sample) {
	const groups = [];
	let ti = 0;
	for (const ch of sample.text) {
		const need = utf8(ch).length;
		const from = ti;
		let got = 0;
		while (got < need && ti < sample.tokens.length) {
			got += sample.tokens[ti].length;
			ti += 1;
		}
		if (got !== need) {
			throw new Error(`token 이 글자 경계를 넘는다: ${sample.text}`);
		}
		groups.push({ ch: ch === " " ? SPACE_MARK : ch, from, to: ti });
	}
	return groups;
}
const KO_GROUPS = charGroups(SAMPLE_KO);

export function createStage(mountEl) {
	mountEl.classList.add("bpe");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const SMALL = theme.size.small;
	const BODY = theme.size.body;
	const CAP = theme.size.caption;

	const frame = createFrame(mountEl, {
		command: TEXT.command,
		title: TEXT.title,
		side: true,
		sideWidth: SIDE_W,
		sideAt: TL.side,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const main = frame.main;

	// ───────── 배치 도우미 (main 안 px) ─────────
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 글자까지의 거리(INSET)는
	// 얇은 테두리 때와 같다 (kit/README.md "박스")
	const PAD_X = SP.boxPadX - BOX.grow; // --xk-box-pad-thick-x
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const INSET = BOX.border + PAD_X;
	const INSET_TIGHT = BOX.border + SP.boxPadTightX - BOX.grow;
	const INSET_Y = BOX.border + PAD_Y;
	// 한 줄 높이: 22px 글자 · 28px 글자
	const L_SMALL = 30;
	const L_BODY = 40;
	// 칩 크기 셋. line 은 칩 안 글자 줄 높이, gap 은 이웃 칩 사이다 (stage.css 의 .bpe-chip-* 와 같은 값)
	const CHIP = {
		cap: { font: CAP, line: 56, gap: 6 },
		body: { font: BODY, line: 36, gap: 6 },
		small: { font: SMALL, line: 30, gap: 6 },
	};
	for (const [name, c] of Object.entries(CHIP)) {
		c.h = c.line + 2 * INSET_Y;
		main.style.setProperty(`--bpe-chip-line-${name}`, px(c.line));
	}
	const insetOf = (tight) => (tight ? INSET_TIGHT : INSET);
	const chipW = (text, size, tight = false) =>
		emOf(text) * CHIP[size].font + 2 * insetOf(tight);
	// symbol 열을 왼쪽(x0)부터 놓는다 → [{ s, x, w }]
	function layoutSyms(syms, size, x0 = 0, tight = false) {
		let x = x0;
		return syms.map((s) => {
			const w = chipW(s, size, tight);
			const o = { s, x, w };
			x += w + CHIP[size].gap;
			return o;
		});
	}
	const rowWidth = (laid) =>
		laid.length ? laid[laid.length - 1].x + laid[laid.length - 1].w : 0;

	const box = (parent, className, x, y, w, h, text) => {
		const el = node(parent, "div", className, text);
		if (x != null) el.style.left = px(x);
		if (y != null) el.style.top = px(y);
		if (w != null) el.style.width = px(w);
		if (h != null) el.style.height = px(h);
		return el;
	};
	// 한 줄 글자 (기본은 22px 회색). cls: is-body(28px) · is-fg
	const txt = (parent, cls, x, y, text) =>
		box(parent, `bpe-t${cls ? ` ${cls}` : ""}`, x, y, null, null, text);
	// 오른쪽 끝에 붙인 한 줄 글자
	const txtRight = (parent, cls, y, text) => {
		const el = txt(parent, cls, null, y, text);
		el.style.right = "0px";
		return el;
	};
	const setTone = (el, base, tone) =>
		put(
			el,
			"class",
			`bpe-t${base ? ` ${base}` : ""}${tone ? ` is-${tone}` : ""}`,
		);

	// 칩: 요소 상자 하나에 글자 칸 둘. 합쳐지는 쌍은 두 글자가 한 상자 안에서 붙는다 (b 칸의 왼쪽 틈이 0 이 된다)
	function makeChip(parent, size, tight = false) {
		const base = `xk-box bpe-chip bpe-chip-${size}${tight ? " is-tight" : ""}`;
		const el = node(parent, "div", base);
		return {
			el,
			a: node(el, "span", "bpe-chip-a"),
			b: node(el, "span", "bpe-chip-b"),
			base,
		};
	}
	// 칩을 그린다. o 가 없으면 숨긴다. 속성은 늘 전부 쓴다
	//   x · y · w: 자리와 폭, a · b: 글자, gap: 두 글자 사이 틈, kind · emph · hot · fill · glow · glowSize: putBox 와 같다
	//   opacity · dy: 등장, alpha: 테두리 · 배경만 흐리게 (글자는 그대로), tone: 글자색 (red · yellow · green · dim)
	function setChip(chip, o) {
		const on = Boolean(o) && o.show !== false;
		const v = on ? o : {};
		put(chip.el, "visibility", on ? "inherit" : "hidden");
		put(chip.el, "opacity", num(on ? (v.opacity ?? 1) : 0));
		put(chip.el, "left", px(v.x ?? 0));
		put(chip.el, "top", px(v.y ?? 0));
		put(chip.el, "width", px(v.w ?? 0));
		put(chip.el, "transform", `translateY(${num(v.dy ?? 0)}px)`);
		put(chip.el, "class", `${chip.base}${v.tone ? ` is-${v.tone}` : ""}`);
		put(chip.a, "text", v.a ?? "");
		put(chip.b, "text", v.b ?? "");
		put(chip.b, "marginLeft", px(v.gap ?? 0));
		const kind = v.kind ?? KIND.sym;
		const emph = v.emph ?? 0;
		const glow = v.glow ?? 0;
		const opts = { hot: v.hot, fill: v.fill, glow, glowSize: v.glowSize };
		const alpha = v.alpha ?? 1;
		if (alpha >= 1) {
			putBox(chip.el, kind, emph, opts);
			return;
		}
		// 테두리 · 배경만 흐리게 한다. 요소 opacity 는 글자까지 흐리므로 쓰지 않는다
		const s = boxStyle(kind, emph, opts);
		put(chip.el, "borderColor", alphaColor(s.border, alpha));
		put(chip.el, "backgroundColor", alphaColor(s.fill, alpha));
		put(
			chip.el,
			"boxShadow",
			glowShadow(v.hot ?? kind, v.glowSize ?? "md", glow * alpha),
		);
	}
	// 초점에서 벗어난 상자의 강조 정도: until 까지 1, 그 뒤 평소(0)로 내려간다
	const restAfter = (t, until) => 1 - tween(t, until, MO.move, ease.inOutCubic);
	// 등장(아래에서 올라오며 나타남)을 칩 속성으로
	const popOf = (t, at) => {
		const a = appear(t, at);
		return { show: a.visible, opacity: a.opacity, dy: a.y };
	};
	// 칩 풀에 줄 하나를 그린다. 남는 칩은 숨긴다
	const drawRow = (pool, specs, y = 0) => {
		pool.forEach((chip, i) => {
			setChip(chip, specs[i] ? { y, ...specs[i] } : null);
		});
	};

	// 카드: 윗선에 제목을 얹은 요소 상자. 내용은 안쪽 칸(inner) 좌표로 놓는다
	const CARD_TOP = 18;
	const CARD_BOT = 8;
	function makeCard(parent, title, x, y, w, h) {
		const el = box(parent, "xk-box bpe-card", x, y, w, h);
		const titleEl = node(el, "div", "xk-pane-title", title);
		const iw = w - 2 * INSET;
		const ih = h - 2 * BOX.border - CARD_TOP - CARD_BOT;
		const inner = box(el, "bpe-in", PAD_X, CARD_TOP, iw, ih);
		return { el, titleEl, inner, w: iw, h: ih };
	}

	// 장면: [from, to) 동안 보이고 to 에서 사라진다. 그리는 시각은 장면 구간으로 자른다. 숨은 장면도 구간 끝 시각의
	// 모양으로 그려 두므로 DOM 은 t 만으로 정해진다. 자른 시각이 앞 호출과 같으면 DOM 이 이미 그 모양이라 건너뛴다
	function makeScene(from, to, draw) {
		const el = node(main, "div", "bpe-layer");
		let last = null;
		const end = to + MO.exit;
		return {
			el,
			draw(t) {
				const on = t >= from && t < end;
				put(el, "visibility", on ? "inherit" : "hidden");
				put(
					el,
					"opacity",
					num(on ? 1 - tween(t, to, MO.exit, ease.inCubic) : 0),
				);
				const tt = clamp(t, from, end);
				if (tt === last) return;
				last = tt;
				draw(tt);
			},
		};
	}

	// 단어 칩 하나가 글자 칩으로 갈라진다. 글자 칩은 단어 칩 안의 제 글자 자리에서 출발해 제자리로 가고,
	// 단어 칩의 테두리는 그동안 흐려진다. 끝 표시(</w>)는 endAt 에 뒤에 붙는다
	function splitSpecs(word, size, x0, t, splitAt, endAt, wordSpec) {
		const letters = [...word];
		const laid = layoutSyms([...letters, END], size, x0);
		const p = tween(t, splitAt, MO.move, ease.inOutCubic);
		const step = LATIN_EM * CHIP[size].font;
		const chips = letters.map((ch, i) => ({
			show: t >= splitAt,
			x: lerp(x0 + i * step, laid[i].x, p),
			w: laid[i].w,
			a: ch,
			kind: KIND.sym,
			alpha: p,
		}));
		const end = laid[letters.length];
		const f = flash(t, endAt + MO.enter * 0.5, 0.7);
		chips.push({
			...popOf(t, endAt),
			x: end.x,
			w: end.w,
			a: END,
			kind: KIND.sym,
			hot: "accent",
			emph: f,
			glow: f,
		});
		return {
			chips,
			word: {
				show: p < 1,
				x: x0,
				w: chipW(word, size),
				// 글자는 낱칩이 이어받는다. 빈 글자(U+200B)를 남겨 사라지는 동안 상자 높이가 꺼지지 않게 한다
				a: t < splitAt ? word : "\u200b",
				alpha: 1 - p,
				...wordSpec,
			},
		};
	}
	// 쌍 (a, b) 가 하나로 합쳐지는 중인 symbol 열 (p: 0 → 1). syms 는 합친 뒤의 열, ats 는 합쳐진 자리다
	function fuseSpecs(syms, ats, pair, p, size, x0) {
		const g = CHIP[size].gap;
		let x = x0;
		return syms.map((s, j) => {
			const fused = ats.includes(j);
			const w = fused
				? lerp(chipW(pair.a, size) + g + chipW(pair.b, size), chipW(s, size), p)
				: chipW(s, size);
			const spec = fused
				? {
						x,
						w,
						a: pair.a,
						b: pair.b,
						gap: (2 * INSET + g) * (1 - p),
						kind: KIND.merged,
						hot: "green",
						emph: 1,
						glow: 0.6,
					}
				: { x, w, a: s, kind: kindOf(s) };
			x += w + g;
			return spec;
		});
	}
	const staticSpecs = (syms, size, x0) =>
		layoutSyms(syms, size, x0).map((o) => ({
			x: o.x,
			w: o.w,
			a: o.s,
			kind: kindOf(o.s),
		}));

	// ───────── 미리 계산: 코드 창 타이핑 ─────────

	const typeEvents = [];
	{
		let clock = TL.side;
		for (const line of CODE) {
			const dur = Math.max(0.08, ([...line].length * MO.type) / 3);
			typeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.03;
		}
	}
	function revealAt(t) {
		let reveal = 0;
		for (let i = 0; i < typeEvents.length; i++) {
			const e = typeEvents[i];
			if (t >= e.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= e.start) reveal = i + progress(t, e.start, e.end);
			break;
		}
		return reveal;
	}

	// ───────── 01: 세 가지 자르는 법 ─────────

	const LABEL_W = 200;
	const TOP2_Y = CHIP.body.h + 12;
	const CARDS_Y = TOP2_Y + CHIP.cap.h + 22;
	// 카드 폭을 안의 가장 긴 줄에 맞추고, 남는 폭은 카드 사이에 둔다 (카드 오른쪽에 빈 띠가 생기지 않게)
	const CARD_GAP = 42;
	const WHY_W = (W - 2 * CARD_GAP) / WHY.length;
	// 카드 안 줄의 자리 (안쪽 칸 기준)
	const WHY_Y = { desc: 0, vocab: 44, rows: 78, rowPitch: 56, rule: 202 };
	const WHY_RES = { ask: 218, chips: 254, count: 334, verdict: 394 };
	const resAt = (i) => TL.cards[i] + TL.cardResult;

	const whyScene = makeScene(0, S.learn, drawWhy);
	const top1 = box(whyScene.el, "bpe-row", 0, 0, W, CHIP.body.h);
	txt(top1, "", 0, (CHIP.body.h - L_SMALL) / 2, TEXT.seen);
	for (const o of layoutSyms(WORDS, "body", LABEL_W)) {
		setChip(makeChip(top1, "body"), { x: o.x, w: o.w, a: o.s });
	}
	const top2 = box(whyScene.el, "bpe-row", 0, TOP2_Y, W, CHIP.cap.h);
	txt(top2, "", 0, (CHIP.cap.h - L_SMALL) / 2, TEXT.unseen);
	const newChip = makeChip(top2, "cap");
	const NEW_W = chipW(NEW_WORD, "cap");
	txt(
		top2,
		"is-body",
		LABEL_W + NEW_W + 20,
		(CHIP.cap.h - L_BODY) / 2,
		TEXT.ask,
	);

	const whyCards = WHY.map((def, i) => {
		const card = makeCard(
			whyScene.el,
			def.title,
			i * (WHY_W + CARD_GAP),
			CARDS_Y,
			WHY_W,
			H - CARDS_Y,
		);
		txt(card.inner, "is-fg", 0, WHY_Y.desc, def.desc);
		txt(card.inner, "", 0, WHY_Y.vocab, def.vocab);
		def.rows.forEach((syms, r) => {
			const y = WHY_Y.rows + r * WHY_Y.rowPitch;
			const laid = layoutSyms(syms, "body");
			for (const o of laid) {
				setChip(makeChip(card.inner, "body"), {
					x: o.x,
					y,
					w: o.w,
					a: o.s,
					kind: def.rowKind[r],
				});
			}
			if (def.more[r]) {
				txt(
					card.inner,
					"is-body",
					rowWidth(laid) + CHIP.body.gap,
					y + (CHIP.body.h - L_BODY) / 2,
					TEXT.more,
				);
			}
		});
		box(card.inner, "bpe-rule", 0, WHY_Y.rule, card.w, null);
		const ask = txt(card.inner, "", 0, WHY_RES.ask);
		node(ask, "span", "bpe-blue", NEW_WORD);
		node(ask, "span", null, TEXT.cut);
		const laid = layoutSyms(def.result, "cap");
		const chips = laid.map(() => makeChip(card.inner, "cap"));
		const count = txt(
			card.inner,
			`is-body is-${def.hot}`,
			0,
			WHY_RES.count,
			def.count,
		);
		const verdict = txt(card.inner, "", 0, WHY_RES.verdict);
		node(verdict, "span", `bpe-mark bpe-${def.hot}`, def.mark);
		node(verdict, "span", null, def.verdict);
		return { def, card, ask, laid, chips, count, verdict };
	});

	function drawWhy(t) {
		applyAppear(top1, t, TL.corpusLine);
		applyAppear(top2, t, TL.wordLine);
		// 처음 보는 단어: 첫 자막 동안 "지금 봐야 할 것" 이다. 그 뒤에는 종류 색 테두리만 남는다
		const asking = restAfter(t, CUT.word);
		setChip(newChip, {
			x: LABEL_W,
			w: NEW_W,
			a: NEW_WORD,
			kind: KIND.input,
			emph: asking,
			glow:
				t >= TL.wordLine ? (0.7 + 0.3 * pulse(t - TL.wordLine)) * asking : 0,
			glowSize: "lg",
		});
		whyCards.forEach((c, i) => {
			const at = TL.cards[i];
			const res = resAt(i);
			// 다음 카드가 나오기 전까지 이 카드의 결과가 "지금" 이다. 마지막 카드는 단계 끝까지다
			const until = i + 1 < whyCards.length ? TL.cards[i + 1] : S.learn + 1;
			const now = t >= res && t < until;
			applyAppear(c.card.el, t, at);
			applyAppear(c.ask, t, res);
			c.chips.forEach((chip, j) => {
				setChip(chip, {
					...popOf(t, res + 0.1 + j * MO.stagger),
					x: c.laid[j].x,
					y: WHY_RES.chips,
					w: c.laid[j].w,
					a: c.laid[j].s,
					kind: c.def.resultKind,
					hot: c.def.hot,
					emph: 1,
					fill: now ? 1 : 0.5,
					glow: now ? 0.6 + 0.4 * pulse(t - res) : 0,
					glowSize: c.def.result.length === 1 ? "lg" : "md",
					tone: c.def.hot === "red" ? "red" : null,
				});
			});
			const tail = res + 0.1 + c.chips.length * MO.stagger + 0.1;
			applyAppear(c.count, t, tail);
			applyAppear(c.verdict, t, tail + 0.15);
		});
	}

	// ───────── 02 · 03: 학습 (왼쪽 열: corpus 와 쌍 빈도) ─────────

	const COL_GAP = 24;
	const ROW_GAP = 16;
	const LW = 600;
	const RX = LW + COL_GAP;
	const RW = W - RX;
	const CORPUS_H = 284;
	const PAIR_H = H - CORPUS_H - ROW_GAP;
	const FREQ_W = 62;
	const CORPUS_PITCH = 56;
	const maxSyms = Math.max(...STATES[0].words.map((w) => w.syms.length));

	const learnScene = makeScene(S.learn, S.encode, drawLearn);
	const corpusCard = makeCard(
		learnScene.el,
		TEXT.corpusTitle,
		0,
		0,
		LW,
		CORPUS_H,
	);
	const corpusRows = CORPUS.map(([word, freq], w) => {
		const el = box(
			corpusCard.inner,
			"bpe-row",
			0,
			w * CORPUS_PITCH,
			corpusCard.w,
			CHIP.body.h,
		);
		const freqEl = txt(
			el,
			"",
			0,
			(CHIP.body.h - L_SMALL) / 2,
			`${freq}${TEXT.times}`,
		);
		const wordChip = makeChip(el, "body");
		const chips = Array.from({ length: maxSyms }, () => makeChip(el, "body"));
		return { word, el, freqEl, wordChip, chips };
	});
	const corpusNote = txt(
		corpusCard.inner,
		"",
		0,
		corpusCard.h - L_SMALL,
		TEXT.corpusNote,
	);

	const pairCard = makeCard(
		learnScene.el,
		TEXT.pairTitle,
		0,
		CORPUS_H + ROW_GAP,
		LW,
		PAIR_H,
	);
	const PAIR_NOTE_Y = pairCard.h - L_SMALL;
	const PAIR_PITCH = (PAIR_NOTE_Y - 6 - CHIP.small.h) / (PAIR_ROWS - 1);
	// 표에 나오는 쌍 가운데 가장 넓은 것과 가장 많은 것으로 막대 칸을 잡는다
	const shownPairs = TABLES.flatMap((table) => table.slice(0, PAIR_ROWS));
	const pairW = (p) =>
		chipW(p.a, "small") + CHIP.small.gap + chipW(p.b, "small");
	const PAIR_BAR_X = Math.ceil(Math.max(...shownPairs.map(pairW))) + 14;
	const PAIR_MAX = Math.max(...shownPairs.map((p) => p.count));
	const PAIR_TAG_W = Math.ceil(emOf(TEXT.pickedFirst) * SMALL);
	const PAIR_COUNT_W = Math.ceil(emOf(`${PAIR_MAX}${TEXT.times}`) * SMALL);
	const PAIR_UNIT = Math.floor(
		(pairCard.w - PAIR_BAR_X - PAIR_COUNT_W - PAIR_TAG_W - 28) / PAIR_MAX,
	);
	const BAR_H = 14;
	const pairRows = Array.from({ length: PAIR_ROWS }, (_, i) => {
		const el = box(
			pairCard.inner,
			"bpe-row",
			0,
			i * PAIR_PITCH,
			pairCard.w,
			CHIP.small.h,
		);
		const a = makeChip(el, "small");
		const b = makeChip(el, "small");
		const bar = box(
			el,
			"bpe-bar",
			PAIR_BAR_X,
			(CHIP.small.h - BAR_H) / 2,
			null,
			BAR_H,
		);
		const count = txt(el, "is-fg", null, (CHIP.small.h - L_SMALL) / 2);
		const tag = txtRight(el, "", (CHIP.small.h - L_SMALL) / 2);
		return { el, a, b, bar, count, tag };
	});
	const pairKinds = txt(pairCard.inner, "", 0, PAIR_NOTE_Y);
	const pairNote = txtRight(pairCard.inner, "", PAIR_NOTE_Y, TEXT.tieNote);

	// t 까지 corpus 에서 다 합쳐진 merge 수
	function fusedAt(t) {
		let n = 0;
		for (const l of LAPS) if (t >= l.fuse + l.fuseDur) n += 1;
		return n;
	}

	function drawCorpusRow(row, w, t) {
		applyAppear(row.el, t, TL.corpus + 0.15 + w * 0.12);
		const n = fusedAt(t);
		const next = MERGES[n];
		let specs;
		let wordSpec = null;
		// 다음에 합칠 쌍이 이 단어에 있는가
		const hasPair = Boolean(next) && next.at[w].length > 0;
		const counting = n === 0 && t >= TL.focus && t < CUT.pick;
		if (t < TL.pairs) {
			// 단어가 글자로 갈라지고 끝에 </w> 가 붙는다
			const s = splitSpecs(
				row.word,
				"body",
				FREQ_W,
				t,
				TL.splitAt,
				TL.endMark,
				{
					kind: KIND.sym,
				},
			);
			specs = s.chips;
			wordSpec = s.word;
		} else if (next && t >= LAPS[n].fuse) {
			// 고른 쌍이 하나로 합쳐지는 중
			const lap = LAPS[n];
			const p = tween(t, lap.fuse, lap.fuseDur, ease.inOutCubic);
			specs = fuseSpecs(
				STATES[n + 1].words[w].syms,
				next.at[w],
				next,
				p,
				"body",
				FREQ_W,
			);
		} else {
			specs = staticSpecs(STATES[n].words[w].syms, "body", FREQ_W);
			// 방금 합쳐진 symbol 은 green 에서 제 색으로 돌아온다
			if (n > 0) {
				const lap = LAPS[n - 1];
				const f = flash(t, lap.fuse + lap.fuseDur, 0.6);
				for (const j of MERGES[n - 1].at[w]) {
					Object.assign(specs[j], { hot: "green", emph: f, glow: 0.6 * f });
				}
			}
			// 통째로 한 symbol 이 된 단어 (자막이 가리키는 동안)
			if (w === WHOLE.index && n >= WHOLE.rank && t < CUT.stop) {
				Object.assign(specs[0], { hot: "green", emph: 1, glow: 0.6 });
			}
			// 세는 중인 쌍(yellow)과 고른 쌍(green)
			const picked = Boolean(next) && t >= LAPS[n].select;
			if (hasPair && (picked || counting)) {
				for (const i of PAIR_LEFT[n][w]) {
					for (const j of [i, i + 1]) {
						Object.assign(specs[j], {
							hot: picked ? "green" : "yellow",
							emph: 1,
							glow: 0.6,
						});
					}
				}
			}
		}
		drawRow(row.chips, specs);
		setChip(row.wordChip, wordSpec);
		setTone(row.freqEl, "", counting && hasPair ? "yellow" : null);
	}

	function drawPairs(t) {
		applyAppear(pairCard.el, t, TL.pairs);
		const k = tableAt(t);
		const rows = TABLES[k].slice(0, PAIR_ROWS);
		const best = MERGES[k];
		const lap = LAPS[k];
		// 이 표가 보이기 시작한 시각
		const since = lap ? lap.recount : TL.done;
		const tieOn =
			Boolean(best) &&
			best.ties.length > 1 &&
			t >= (k === 0 ? TL.tie : lap.recount);
		const picked = Boolean(best) && t >= lap.select;
		const counting = k === 0 && t >= TL.focus && t < CUT.pick;
		pairRows.forEach((row, i) => {
			const r = rows[i];
			const isBest = Boolean(best) && r.a === best.a && r.b === best.b;
			const isTie = tieOn && r.count === best.count;
			const state =
				picked && isBest
					? "green"
					: isTie || (counting && isBest)
						? "yellow"
						: null;
			// 첫 표는 줄이 차례로 나타나고, 다시 센 표는 한꺼번에 바뀌며 짧게 밝아진다
			if (k === 0) applyAppear(row.el, t, TL.pairs + 0.15 + i * 0.1);
			else {
				put(row.el, "visibility", "inherit");
				put(row.el, "opacity", num(0.3 + 0.7 * tween(t, since, 0.25)));
				put(row.el, "transform", "translateY(0px)");
			}
			const wa = chipW(r.a, "small");
			const chip = (sym, x, w) => ({
				x,
				w,
				a: sym,
				kind: kindOf(sym),
				hot: state ?? undefined,
				emph: state ? 1 : 0,
				fill: state === "green" ? 1 : 0.5,
				glow: state === "green" ? 0.6 : 0,
			});
			setChip(row.a, chip(r.a, 0, wa));
			setChip(row.b, chip(r.b, wa + CHIP.small.gap, chipW(r.b, "small")));
			const barW = r.count * PAIR_UNIT;
			put(row.bar, "width", px(barW));
			put(
				row.bar,
				"backgroundColor",
				state ? C[state] : alphaColor(C.dim, BOX.dim),
			);
			put(
				row.bar,
				"boxShadow",
				glowShadow(state ?? "dim", "sm", state ? 0.6 : 0),
			);
			put(row.count, "left", px(PAIR_BAR_X + barW + 10));
			put(row.count, "text", `${r.count}${TEXT.times}`);
			setTone(row.count, "is-fg", state);
			let tag = "";
			if (picked && isBest) tag = k === 0 ? TEXT.pickedFirst : TEXT.picked;
			else if (isTie) tag = TEXT.tie;
			else if (counting && isBest) {
				tag = CORPUS.filter((_, w) => best.at[w].length > 0)
					.map(([, f]) => f)
					.join(" + ");
			}
			put(row.tag, "text", tag);
			setTone(row.tag, "", state);
		});
		put(pairKinds, "text", TEXT.pairKinds(STATES[k].pairs.length));
		applyAppear(pairKinds, t, TL.pairs + 0.15 + PAIR_ROWS * 0.1);
		applyAppear(pairNote, t, TL.tie);
	}

	function drawLearn(t) {
		applyAppear(corpusCard.el, t, TL.corpus);
		corpusRows.forEach((row, w) => {
			drawCorpusRow(row, w, t);
		});
		applyAppear(corpusNote, t, TL.endMark);
		drawPairs(t);
	}

	// ───────── 02 ~ 04: merge 표와 vocabulary (오른쪽 열) ─────────

	const MERGE_PITCH = 34;
	const MERGE_H =
		MERGES.length * MERGE_PITCH + 2 * BOX.border + CARD_TOP + CARD_BOT;
	const VOCAB_H = H - MERGE_H - ROW_GAP;
	const M_RANK_X = 20;
	const M_BODY_X = M_RANK_X + 2 * LATIN_EM * SMALL + 14;
	const M_MARK_W = 2 * LATIN_EM * SMALL;
	const VOCAB_PITCH = 50;
	// 첫 줄(글자 10개와 </w>)이 카드 폭을 채우게 칩 사이를 조금 넓힌다
	const VOCAB_GAP = 8;

	const tableScene = makeScene(S.learn, S.bytes, drawTables);
	const mergeCard = makeCard(
		tableScene.el,
		TEXT.mergeTitle,
		RX,
		0,
		RW,
		MERGE_H,
	);
	const mergeRows = MERGES.map((m, i) => {
		const el = box(
			mergeCard.inner,
			"bpe-mrow",
			0,
			i * MERGE_PITCH,
			mergeCard.w,
			MERGE_PITCH,
		);
		const rank = box(el, "bpe-mrank", M_RANK_X, 0, null, null, String(m.rank));
		const body = box(el, "bpe-mbody", M_BODY_X, 0);
		node(body, "span", null, m.a);
		node(body, "span", "bpe-mop", " + ");
		node(body, "span", null, m.b);
		node(body, "span", "bpe-mop", ` ${TEXT.arrow} `);
		const merged = node(body, "span", "bpe-mnew", m.merged);
		const count = box(el, "bpe-mcount", null, 0, null, null);
		count.textContent = `${m.count}${TEXT.times}`;
		count.style.right = px(M_MARK_W + 10);
		const mark = box(el, "bpe-mmark", null, 0, M_MARK_W);
		mark.style.right = "0px";
		return { el, rank, body, merged, count, mark };
	});
	const pointer = box(
		mergeCard.inner,
		"bpe-ptr xk-glow",
		0,
		0,
		null,
		MERGE_PITCH,
		TEXT.pointer,
	);

	const vocabCard = makeCard(
		tableScene.el,
		TEXT.vocabTitle,
		RX,
		MERGE_H + ROW_GAP,
		RW,
		VOCAB_H,
	);
	const vocabSyms = [...BASE, ...MERGES.map((m) => m.merged)];
	const vocabChips = [];
	{
		let x = 0;
		let row = 0;
		vocabSyms.forEach((s, i) => {
			const w = chipW(s, "small");
			// 처음 vocabulary 는 첫 줄, merge 로 만든 symbol 은 다음 줄부터다
			if (i > 0 && (i === BASE.length || x + w > vocabCard.w + 0.01)) {
				x = 0;
				row += 1;
			}
			vocabChips.push({
				s,
				x,
				y: row * VOCAB_PITCH,
				w,
				chip: makeChip(vocabCard.inner, "small"),
			});
			x += w + VOCAB_GAP;
		});
	}
	const vocabSum = txt(vocabCard.inner, "", 0, vocabCard.h - L_SMALL);
	const vocabSumText = node(vocabSum, "span");
	const vocabSumCount = node(vocabSum, "span", "bpe-fg");

	// merge 표를 훑는 포인터: 지금 보는 줄과 세로 자리
	function pointerAt(t) {
		const second = t >= TL.second;
		const wk = second ? WALK2 : WALK;
		const word = second ? SECOND_WORD : NEW_WORD;
		const steps = wk.steps;
		if (t < steps[0].t || t >= wk.end)
			return { wk, word, on: false, index: -1, y: 0 };
		let i = 0;
		for (let k = 0; k < steps.length; k++) if (t >= steps[k].t) i = k;
		const p = tween(t, steps[i].t, 0.12);
		return {
			wk,
			word,
			on: true,
			index: i,
			y: (i === 0 ? 0 : i - 1 + p) * MERGE_PITCH,
		};
	}

	function drawTables(t) {
		applyAppear(mergeCard.el, t, TL.tables);
		applyAppear(vocabCard.el, t, TL.tables);
		const ptr = pointerAt(t);
		// 04 에서는 ✓ · − 칸이 어느 단어의 결과인지 제목이 말한다 (포인터가 보는 단어와 같다)
		put(
			mergeCard.titleEl,
			"text",
			t < CUT.apply ? TEXT.mergeTitle : TEXT.mergeTitleFor(ptr.word),
		);
		mergeRows.forEach((row, i) => {
			const at = LAPS[i].row;
			const on = t >= at;
			const step = ptr.wk.steps[i];
			const seen = t >= step.t + 0.1;
			const cur = ptr.on && ptr.index === i;
			put(
				row.el,
				"class",
				`bpe-mrow${on ? " is-on" : ""}${cur ? " is-cur" : ""}${
					seen && step.applied ? " is-hit" : ""
				}`,
			);
			applyAppear(row.body, t, at);
			applyAppear(row.count, t, at);
			// 새로 적힌 줄의 symbol 은 green 으로 반짝인 뒤 제 색(violet)이 된다
			const fresh = on && t < at + 0.9;
			put(row.merged, "class", `bpe-mnew${fresh ? " is-fresh" : ""}`);
			put(
				row.merged,
				"textShadow",
				glowShadow(
					"green",
					"sm",
					fresh ? 0.6 + flash(t, at + MO.enter * 0.5) : 0,
				),
			);
			put(row.mark, "text", seen ? (step.applied ? TEXT.hit : TEXT.skip) : "");
		});
		put(pointer, "visibility", ptr.on ? "inherit" : "hidden");
		put(pointer, "top", px(ptr.y));
		put(
			pointer,
			"--xk-glow-k",
			num(ptr.on ? 0.7 + 0.3 * pulse(t - ptr.wk.steps[0].t) : 0),
		);

		// vocabulary: 처음 symbol 은 함께, merge 로 만든 symbol 은 merge 표에 적힐 때 나타난다
		// 04 에서는 결과에 쓰인 token 이 vocabulary 안의 어느 것인지 짚는다
		const used = new Map();
		if (t >= TL.result && t < TL.second) {
			for (const s of ENC.tokens) used.set(s, "green");
		} else if (t >= SECOND_DONE) {
			ENC2.tokens.forEach((s, i) => {
				used.set(s, i === 0 ? "green" : "yellow");
			});
		}
		vocabChips.forEach((v, i) => {
			const k = i - BASE.length;
			const at = k < 0 ? TL.tables + 0.15 + i * 0.03 : LAPS[k].row;
			const f = k < 0 ? 0 : flash(t, at + MO.enter * 0.5, 0.7);
			const hot = used.get(v.s);
			setChip(v.chip, {
				...popOf(t, at),
				x: v.x,
				y: v.y,
				w: v.w,
				a: v.s,
				kind: kindOf(v.s),
				hot: hot ?? "green",
				emph: hot ? 1 : f,
				fill: hot ? 0.6 : f,
				glow: hot ? 0.4 : 0.6 * f,
			});
		});
		const k = mergedAt(t);
		put(vocabSumText, "text", `${TEXT.vocabSum(k)} `);
		put(vocabSumCount, "text", TEXT.count(BASE.length + k));
		// 학습이 끝나면 vocabulary 크기가 "지금 봐야 할 것" 이다 (03 의 끝까지)
		const done = t >= TL.done && t < S.encode;
		put(vocabSumCount, "class", done ? "bpe-accent" : "bpe-fg");
		put(
			vocabSumCount,
			"textShadow",
			glowShadow("accent", "sm", done ? 1 + flash(t, TL.done) : 0),
		);
		applyAppear(vocabSum, t, TL.tables + 0.5);
	}

	// ───────── 04: 부호화 (왼쪽 열) ─────────

	const ENC_PITCH = 58;
	const ENC_LABEL_W = 108;
	const ENC_ROWS = APPLIED.length + 1;
	const ENC_H =
		ENC_ROWS * ENC_PITCH + L_SMALL + 2 * BOX.border + CARD_TOP + CARD_BOT;
	const ENC2_H = H - ENC_H - ROW_GAP;
	const SPLIT_END = MO.move * 0.7; // 글자로 갈라진 뒤 </w> 가 붙기까지

	const encScene = makeScene(S.encode, S.bytes, drawEncode);
	const encCard = makeCard(
		encScene.el,
		TEXT.encTitle(NEW_WORD),
		0,
		0,
		LW,
		ENC_H,
	);
	const encRow = (card, r, label) => {
		const el = box(
			card.inner,
			"bpe-row",
			0,
			r * ENC_PITCH,
			card.w,
			CHIP.body.h,
		);
		const labelEl = txt(el, "", 0, (CHIP.body.h - L_SMALL) / 2, label);
		const chips = Array.from({ length: maxSyms }, () => makeChip(el, "body"));
		return { el, labelEl, chips };
	};
	const encRows = [
		encRow(encCard, 0, ""),
		...APPLIED.map((s, i) => encRow(encCard, i + 1, TEXT.mergeLabel(s.rank))),
	];
	const encWord = makeChip(encRows[0].el, "body");
	const encCount = txtRight(
		encRows[ENC_ROWS - 1].el,
		"is-body is-green",
		(CHIP.body.h - L_BODY) / 2,
		TEXT.tokens(ENC.tokens.length),
	);
	const encNote = txt(encCard.inner, "", 0, ENC_ROWS * ENC_PITCH, TEXT.encNote);

	const enc2Card = makeCard(
		encScene.el,
		TEXT.encTitle(SECOND_WORD),
		0,
		ENC_H + ROW_GAP,
		LW,
		ENC2_H,
	);
	const enc2Rows = [encRow(enc2Card, 0, ""), encRow(enc2Card, 1, "")];
	const enc2Word = makeChip(enc2Rows[0].el, "body");
	const enc2Count = txtRight(
		enc2Rows[1].el,
		"is-body is-yellow",
		(CHIP.body.h - L_BODY) / 2,
		TEXT.tokens(ENC2.tokens.length),
	);
	const enc2Note = txt(
		enc2Card.inner,
		"",
		0,
		enc2Card.h - L_SMALL,
		TEXT.enc2Note,
	);

	// 입력 단어가 글자로 갈라지는 첫 줄
	function drawSplitRow(row, wordChip, word, t, inAt, splitAt) {
		applyAppear(row.el, t, inAt);
		put(row.labelEl, "text", t < splitAt ? TEXT.inputLabel : TEXT.splitLabel);
		const s = splitSpecs(
			word,
			"body",
			ENC_LABEL_W,
			t,
			splitAt,
			splitAt + SPLIT_END,
			{ kind: KIND.input, emph: 1, fill: 0.5 },
		);
		drawRow(row.chips, s.chips);
		setChip(wordChip, s.word);
	}

	function drawEncode(t) {
		// lowest: merge 가 맞을 때마다 줄이 하나씩 는다
		applyAppear(encCard.el, t, TL.encodeIn);
		drawSplitRow(encRows[0], encWord, NEW_WORD, t, TL.input, TL.split);
		const done = t >= TL.result;
		APPLIED.forEach((st, i) => {
			const row = encRows[i + 1];
			const last = i === APPLIED.length - 1;
			applyAppear(row.el, t, st.show);
			const f = flash(t, st.show + MO.enter * 0.5, 0.7);
			const specs = staticSpecs(st.syms, "body", ENC_LABEL_W);
			specs.forEach((spec, j) => {
				if (last && done) {
					// 마지막 줄이 결과 token 이다
					Object.assign(spec, {
						hot: "green",
						emph: 1,
						glow: 0.5 + 0.3 * pulse(t - TL.result),
					});
				} else if (st.at.includes(j)) {
					Object.assign(spec, { hot: "green", emph: f, glow: 0.6 * f });
				}
			});
			drawRow(row.chips, specs);
		});
		applyAppear(encCount, t, TL.result);
		applyAppear(encNote, t, FIRST_SKIP.t);

		// newer: 한 줄 안에서 맞는 쌍만 합쳐지고 나머지는 글자로 남는다
		applyAppear(enc2Card.el, t, TL.second);
		drawSplitRow(
			enc2Rows[0],
			enc2Word,
			SECOND_WORD,
			t,
			TL.second + 0.1,
			TL.secondSplit,
		);
		// 둘째 줄은 처음 맞는 merge 에서 나오고, 줄 이름은 마지막으로 적용한 merge 를 따라간다
		const row = enc2Rows[1];
		applyAppear(row.el, t, APPLIED2[0].t);
		let cur = APPLIED2[0];
		let specs = staticSpecs(ENC2.start, "body", ENC_LABEL_W);
		for (const st of APPLIED2) {
			if (t < st.show) break;
			cur = st;
			const p = tween(t, st.show, TL.secondFuse, ease.inOutCubic);
			specs =
				p < 1
					? fuseSpecs(
							st.syms,
							st.at,
							{ a: st.a, b: st.b },
							p,
							"body",
							ENC_LABEL_W,
						)
					: staticSpecs(st.syms, "body", ENC_LABEL_W);
		}
		if (t >= SECOND_DONE) {
			specs.forEach((spec, j) => {
				Object.assign(spec, {
					hot: j === 0 ? "green" : "yellow",
					emph: 1,
					fill: j === 0 ? 0.6 : 1,
					glow: j === 0 ? 0 : 0.5 + 0.3 * pulse(t - SECOND_DONE),
				});
			});
		}
		put(row.labelEl, "text", TEXT.mergeLabel(cur.rank));
		drawRow(row.chips, specs);
		applyAppear(enc2Count, t, SECOND_DONE);
		applyAppear(enc2Note, t, SECOND_DONE + 0.15);
	}

	// ───────── 05: byte-level BPE ─────────

	const BYTES_A_H = 146;
	const UNK_W = 488;
	const BYTE_X = UNK_W + COL_GAP;
	const SUM_Y = BYTES_A_H + 14;
	const SUM_H = CHIP.body.h + 4 + L_SMALL;
	const SAMPLE_Y = SUM_Y + SUM_H + 20;
	// 카드 안 줄의 자리 (안쪽 칸 기준)
	const SAMPLE_ROW = {
		enHead: 0,
		enChips: 36,
		koHead: 102,
		koChars: 138,
		koRule: 168,
		koChips: 174,
		notes: 248,
		notePitch: 32,
	};

	const bytesScene = makeScene(S.bytes, S.recap, drawBytes);
	const unkCard = makeCard(
		bytesScene.el,
		TEXT.unkTitle,
		0,
		0,
		UNK_W,
		BYTES_A_H,
	);
	const CHAR_W = chipW(NEW_CHAR, "body");
	const ARROW_W = 44;
	const unkIn = makeChip(unkCard.inner, "body");
	const unkArrow = box(
		unkCard.inner,
		"bpe-t is-body bpe-arrow",
		CHAR_W,
		(CHIP.body.h - L_BODY) / 2,
		ARROW_W,
		null,
		TEXT.arrow,
	);
	const unkOut = makeChip(unkCard.inner, "body");
	const unkNotes = [TEXT.unkNote1, TEXT.unkNote2].map((s, i) =>
		txt(unkCard.inner, "", 0, CHIP.body.h + 6 + i * L_SMALL, s),
	);

	const byteCard = makeCard(
		bytesScene.el,
		TEXT.byteTitle,
		BYTE_X,
		0,
		W - BYTE_X,
		BYTES_A_H,
	);
	const BYTE_IN_W = Math.max(chipW(ASCII_WORD, "body"), CHAR_W);
	const byteRows = [
		{ text: ASCII_WORD, at: TL.asciiBytes, note: TEXT.asciiNote },
		{ text: NEW_CHAR, at: TL.hangulBytes, note: TEXT.hangulNote },
	].map((def, r) => {
		const y = r * (CHIP.body.h + 16);
		const input = makeChip(byteCard.inner, "body");
		const arrow = box(
			byteCard.inner,
			"bpe-t is-body bpe-arrow",
			BYTE_IN_W,
			y + (CHIP.body.h - L_BODY) / 2,
			ARROW_W,
			null,
			TEXT.arrow,
		);
		const laid = layoutSyms(
			utf8(def.text).map(hex),
			"body",
			BYTE_IN_W + ARROW_W,
		);
		const chips = laid.map(() => makeChip(byteCard.inner, "body"));
		const note = txt(
			byteCard.inner,
			"",
			rowWidth(laid) + 16,
			y + (CHIP.body.h - L_SMALL) / 2,
			def.note,
		);
		return { def, y, input, arrow, laid, chips, note };
	});

	// 합: 칩 넷과 그 사이의 연산 기호. 남는 폭은 기호 칸이 나눠 갖는다
	const sumWidths = SUMS.map((s) => chipW(s.text, "body"));
	const SUM_OP_W = (W - sumWidths.reduce((a, b) => a + b, 0)) / SUM_OPS.length;
	const sums = [];
	{
		let x = 0;
		SUMS.forEach((def, i) => {
			if (i > 0) {
				sums[i - 1].op = box(
					bytesScene.el,
					"bpe-t is-body bpe-arrow",
					x,
					SUM_Y + (CHIP.body.h - L_BODY) / 2,
					SUM_OP_W,
					null,
					SUM_OPS[i - 1],
				);
				x += SUM_OP_W;
			}
			sums.push({
				def,
				x,
				w: sumWidths[i],
				chip: makeChip(bytesScene.el, "body"),
				label: txt(
					bytesScene.el,
					"",
					x + INSET,
					SUM_Y + CHIP.body.h + 4,
					def.label,
				),
			});
			x += sumWidths[i];
		});
	}

	const sampleCard = makeCard(
		bytesScene.el,
		TEXT.sampleTitle,
		0,
		SAMPLE_Y,
		W,
		H - SAMPLE_Y,
	);
	const sampleHead = (sample, y) => {
		const el = txt(sampleCard.inner, "", 0, y);
		node(el, "span", null, `${sample.lang}  `);
		node(el, "span", "bpe-blue", `"${sample.text}"`);
		node(el, "span", null, TEXT.bytesTo(sample.utf8.length));
		const count = node(el, "span", "bpe-fg", TEXT.tokens(sample.tokens.length));
		return { el, count };
	};
	const sampleChips = (sample, y) =>
		layoutSyms(sample.tokens.map(byteLabel), "small", 0, true).map((o, j) => ({
			...o,
			y,
			kind: sample.tokens[j].length === 1 ? KIND.byte : KIND.merged,
			chip: makeChip(sampleCard.inner, "small", true),
		}));
	const enHead = sampleHead(SAMPLE_EN, SAMPLE_ROW.enHead);
	const enChips = sampleChips(SAMPLE_EN, SAMPLE_ROW.enChips);
	const koHead = sampleHead(SAMPLE_KO, SAMPLE_ROW.koHead);
	const koChips = sampleChips(SAMPLE_KO, SAMPLE_ROW.koChips);
	// 글자마다 제 byte 묶음 위에 선다. 아래 선이 그 글자의 byte 를 묶는다
	const koChars = KO_GROUPS.map((g) => {
		const x0 = koChips[g.from].x;
		const x1 = koChips[g.to - 1].x + koChips[g.to - 1].w;
		const label = box(
			sampleCard.inner,
			"bpe-t bpe-char",
			x0,
			SAMPLE_ROW.koChars,
			x1 - x0,
			null,
			g.ch,
		);
		const rule = box(
			sampleCard.inner,
			"bpe-brace",
			x0,
			SAMPLE_ROW.koRule,
			x1 - x0,
			null,
		);
		return { label, rule, at: koChipAt(g.from) };
	});
	// 범례: 테두리 색이 말하는 것을 글자로도 적는다
	const legend = box(sampleCard.inner, "bpe-legend", null, SAMPLE_ROW.enChips);
	for (const [kind, text] of [
		[KIND.merged, TEXT.legendMerged],
		[KIND.byte, TEXT.legendByte],
	]) {
		const item = node(legend, "span", "bpe-legend-item");
		node(item, "span", `xk-box xk-box-${kind} bpe-key`);
		node(item, "span", null, text);
	}
	const sampleNotes = [TEXT.sampleNote1, TEXT.sampleNote2].map((s, i) =>
		txt(
			sampleCard.inner,
			"",
			0,
			SAMPLE_ROW.notes + i * SAMPLE_ROW.notePitch,
			s,
		),
	);

	function drawBytes(t) {
		// 글자에서 시작하면: 처음 보는 글자는 <unk>
		applyAppear(unkCard.el, t, TL.unkCard);
		applyAppear(unkArrow, t, TL.unk - 0.2);
		const unkNow = t >= TL.unk && t < TL.byteCard;
		// 입력 칩은 그 카드가 초점인 동안만 강조한다. 초점이 옮겨 가면 종류 색 테두리만 남는다
		const unkFocus = restAfter(t, TL.byteCard);
		setChip(unkIn, {
			x: 0,
			w: CHAR_W,
			a: NEW_CHAR,
			kind: KIND.input,
			emph: unkFocus,
			fill: 0.5 * unkFocus,
		});
		setChip(unkOut, {
			...popOf(t, TL.unk),
			x: CHAR_W + ARROW_W,
			w: chipW(UNK, "body"),
			a: UNK,
			kind: KIND.sym,
			hot: "red",
			emph: 1,
			fill: unkNow ? 1 : 0.5,
			glow: unkNow ? 0.7 + 0.3 * pulse(t - TL.unk) : 0,
			glowSize: "lg",
			tone: "red",
		});
		unkNotes.forEach((el, i) => {
			applyAppear(el, t, TL.unk + 0.3 + i * 0.2);
		});

		// byte 에서 시작하면: 어떤 글자든 byte 열이다
		applyAppear(byteCard.el, t, TL.byteCard);
		const byteFocus = restAfter(t, CUT.vocab);
		for (const row of byteRows) {
			const at = row.def.at;
			setChip(row.input, {
				x: 0,
				y: row.y,
				w: chipW(row.def.text, "body"),
				a: row.def.text,
				kind: KIND.input,
				emph: byteFocus,
				fill: 0.5 * byteFocus,
			});
			applyAppear(row.arrow, t, at - 0.1);
			row.chips.forEach((chip, j) => {
				const born = at + j * 0.1;
				const f = flash(t, born + MO.enter * 0.5, 0.7);
				setChip(chip, {
					...popOf(t, born),
					x: row.laid[j].x,
					y: row.y,
					w: row.laid[j].w,
					a: row.laid[j].s,
					kind: KIND.byte,
					emph: f,
					glow: 0.6 * f,
				});
			});
			applyAppear(row.note, t, at + row.chips.length * 0.1 + 0.1);
		}

		// 256 + 50,000 + 1 = 50,257
		// 합(50,257)은 다음 자막(두 문장)으로 넘어가기 전까지 "지금 봐야 할 것" 이고, 그 뒤에는 테두리만 남는다
		const totalFocus = restAfter(t, CUT.count2);
		sums.forEach((s, i) => {
			const at = TL.sum + i * TL.sumGap;
			const total = i === sums.length - 1;
			// 나타날 때 제 종류 색으로 한 번 반짝인다. 회색 종류(특수 token)는 빛나지 않는다
			const f =
				s.def.kind === KIND.sym ? 0 : flash(t, at + MO.enter * 0.5, 0.7);
			setChip(s.chip, {
				...popOf(t, at),
				x: s.x,
				y: SUM_Y,
				w: s.w,
				a: s.def.text,
				kind: s.def.kind,
				hot: total ? "accent" : undefined,
				emph: total ? totalFocus : f,
				glow: total
					? t >= at
						? (0.7 + 0.3 * pulse(t - at)) * totalFocus
						: 0
					: 0.5 * f,
				glowSize: total ? "lg" : "md",
			});
			applyAppear(s.label, t, at + 0.15);
			if (s.op) applyAppear(s.op, t, at + TL.sumGap - 0.15);
		});

		// 같은 뜻의 두 문장을 GPT-2 tokenizer 로 자른 결과
		applyAppear(sampleCard.el, t, TL.sample);
		applyAppear(enHead.el, t, TL.sample + 0.1);
		enChips.forEach((c, j) => {
			setChip(c.chip, {
				...popOf(t, enChipAt(j)),
				x: c.x,
				y: c.y,
				w: c.w,
				a: c.s,
				kind: c.kind,
			});
		});
		applyAppear(legend, t, enChipAt(enChips.length) + 0.2);
		applyAppear(koHead.el, t, TL.sampleKo);
		koChips.forEach((c, j) => {
			setChip(c.chip, {
				...popOf(t, koChipAt(j)),
				x: c.x,
				y: c.y,
				w: c.w,
				a: c.s,
				kind: c.kind,
			});
		});
		for (const c of koChars) {
			applyAppear(c.label, t, c.at);
			applyAppear(c.rule, t, c.at);
		}
		// token 을 다 세면 한국어 쪽 수가 red 로 바뀌며 한 번 반짝인다
		const counted = t >= KO_DONE;
		put(koHead.count, "class", counted ? "bpe-red" : "bpe-fg");
		put(
			koHead.count,
			"textShadow",
			glowShadow("red", "sm", counted ? 1 + flash(t, KO_DONE) : 0),
		);
		applyAppear(sampleNotes[0], t, TL.sample + 0.7);
		applyAppear(sampleNotes[1], t, KO_DONE + 0.2);
	}

	// ───────── 06: 정리 ─────────
	// 줄 i 가 나타나는 시각과 그 줄의 기호가 반짝이는 시각 (그리기와 효과음 큐가 같이 쓴다)
	const recapAt = (i) => TL.recap + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = box(main, "bpe-recap", 0, 0, W);
	const recapRows = [];
	for (const group of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "bpe-recap-title", group.title),
		});
		for (const text of group.items) {
			const item = node(recapEl, "div", `bpe-recap-item bpe-${group.tone}`);
			const mark = node(item, "span", "bpe-recap-mark", group.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: group.tone });
		}
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, TL.recap);
		recapRows.forEach((row, i) => {
			const at = recapAt(i);
			applyAppear(row.el, t, at);
			if (!row.mark) return;
			// 정해지는 방식(info)은 사실 설명이라 회색 기호로 두고 빛나지 않는다
			const hue = { good: "green", bad: "red" }[row.tone];
			put(
				row.mark,
				"textShadow",
				hue
					? glowShadow(hue, "sm", t >= at ? 0.5 + flash(t, recapMarkAt(i)) : 0)
					: "",
			);
		});
	}

	// ───────── side: 코드와 로그 ─────────
	// 위: bpe.py(코드 창), 아래: 로그. 로그 목록 높이는 항목 다섯 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
	// side 의 바깥 테두리는 stage.css 에서 투명하게 두고 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가 제 테두리를
	// 그린다. 그래야 로그가 아직 없는 동안 side 아래에 빈 테두리 상자가 남지 않는다
	const LOG_ROWS = 5;
	const LOG_LIST = Math.ceil(
		LOG_ROWS * (2 * SMALL * theme.leadingCode + SP.gap),
	);
	const SIDE = frame.layout.side;
	const titleGap = Math.max(
		SP.panePad,
		(SMALL * theme.leading) / 2 + SP.border,
	);
	const logChrome = titleGap + SP.panePad + SP.border;
	const deck = node(frame.side, "div", "bpe-deck");
	const code = createCodePane(deck, {
		filename: TEXT.codeFile,
		lang: "python",
		lines: CODE,
		maxLines: CODE_ROWS,
		fit: { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome },
	});
	const log = createLog(deck, { title: TEXT.logTitle });

	function drawSide(t) {
		code.update({
			reveal: revealAt(t),
			highlight: markAt(t),
			// 04 에서 encode 가 보이게 아래로 넘긴다
			scroll: CODE_SCROLL * tween(t, TL.scroll, TL.scrollDur, ease.inOutCubic),
			t,
			highlightAt: MARK_TIMES,
		});
		// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
		const r = px(theme.radius);
		put(code.el, "borderRadius", t >= LOG_ENTRIES[0].t ? `${r} ${r} 0 0` : r);
		log.update(t, LOG_ENTRIES);
	}

	const scenes = [whyScene, learnScene, tableScene, encScene, bytesScene];

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		for (const scene of scenes) scene.draw(t);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(TL · LAPS · WALK)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 merge 는 소리를 낮추고, 타이핑 · 로그 줄 · 자막 · 표를 훑는 포인터에는 달지 않는다
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const quiet = (i) => (i <= 2 ? 0.6 : 0.35);
	const CUES = [
		// 01: 처음 보는 단어(blue)가 나오고, 세 카드의 결과가 차례로 나온다: <unk>(red) · 글자 6개(yellow) · 조각 2개(green)
		{ t: TL.wordLine, id: "pop" },
		{ t: resAt(0) + 0.1, id: "err" },
		{ t: resAt(1) + 0.1, id: "pop", gain: 0.7 },
		{ t: resAt(2) + 0.1, id: "ok" },
		// 02: 단어가 글자로 갈라지고, </w> 가 붙고(accent), e s 를 세고(yellow), 동률 세 쌍이 표시되고(yellow),
		// e s 를 고르고(green), corpus 에서 합쳐지고, merge 표 1번에 적힌다
		{ t: TL.splitAt, id: "move" },
		{ t: TL.endMark, id: "pop", gain: 0.7 },
		{ t: TL.focus, id: "tick" },
		{ t: TL.tie, id: "tick", gain: 0.6 },
		{ t: LAPS[0].select, id: "ok" },
		{ t: LAPS[0].fuse, id: "move" },
		{ t: LAPS[0].row, id: "pop" },
		// 03: merge 가 되풀이된다. 2 · 3번은 합쳐질 때와 적힐 때, 그 뒤는 적힐 때만 낮게 낸다.
		// newest 가 통째로 한 symbol 이 될 때(green)와 학습이 끝날 때(vocabulary 크기가 반짝인다)는 따로 낸다
		...LAPS.slice(1, 3).flatMap((l) => [
			{ t: l.fuse, id: "move", gain: 0.6 },
			{ t: l.row, id: "pop", gain: 0.6 },
		]),
		...LAPS.slice(3).map((l, n) => {
			const i = n + 3;
			return i + 1 === WHOLE.rank
				? { t: l.row, id: "ok", gain: 0.7 }
				: { t: l.row, id: "pop", gain: quiet(i) };
		}),
		{ t: TL.done, id: "ok" },
		// 04: lowest 가 나오고(blue), 글자로 갈라지고, merge 가 맞을 때마다 줄이 늘고(green), 맞는 쌍이 없어 처음 넘어가고,
		// 결과 2 token 이 green 이 된다. newer 는 갈라지고, 두 번 합쳐지고, 남은 글자가 yellow 가 된다
		{ t: TL.input, id: "pop" },
		{ t: TL.split, id: "move" },
		...APPLIED.map((s, i) => ({
			t: s.show,
			id: "pop",
			gain: i === 0 ? 0.7 : i === APPLIED.length - 1 ? 0.6 : 0.4,
		})),
		{ t: FIRST_SKIP.t, id: "tick", gain: 0.4 },
		{ t: TL.result, id: "ok" },
		{ t: TL.second + 0.1, id: "pop", gain: 0.7 },
		{ t: TL.secondSplit, id: "move", gain: 0.6 },
		...APPLIED2.map((s) => ({ t: s.show, id: "move", gain: 0.5 })),
		{ t: SECOND_DONE, id: "tick", gain: 0.8 },
		// 05: 한 이 <unk> 가 되고(red), byte 카드가 나오고, 글자가 byte 로 바뀌고(cyan), 합이 차례로 나와 50,257 이 되고(accent),
		// 두 문장의 token 이 나오고, 한국어 쪽 수가 red 로 바뀐다
		{ t: TL.unk, id: "err" },
		{ t: TL.byteCard, id: "pop", gain: 0.7 },
		{ t: TL.asciiBytes, id: "move", gain: 0.7 },
		{ t: TL.hangulBytes, id: "move" },
		{ t: TL.sum, id: "pop", gain: 0.5 },
		{ t: SUM_TOTAL_AT, id: "ok" },
		{ t: enChipAt(0), id: "pop", gain: 0.7 },
		{ t: koChipAt(0), id: "pop", gain: 0.7 },
		{ t: KO_DONE, id: "err" },
		// 06: 얻는 것(+)과 주의할 점(−)의 첫 기호가 반짝인다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		CODE,
		LOG_ENTRIES,
		TEXT,
		Object.values(TEXT).map((v) => (typeof v === "function" ? v(0) : "")),
		WHY,
		SUMS,
		SUM_OPS,
		GPT2,
		mountEl.textContent,
		"0123456789ABCDEF +−✓✗❯→…·␣ 번 개 종 줄 동률 입력 글자로 merge token symbol byte",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
