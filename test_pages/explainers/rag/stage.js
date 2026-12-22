/*
 * RAG 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 유사도 점수, 순위, 2차원 좌표, prompt 줄과 답 토큰의 시각은
 * createStage 때 모두 계산해 두고, seek(t) 는 조회와 그리기만 한다.
 * seek 가 건드리는 속성은 매번 전부 다시 쓴다 (kit 의 put 은 실제로 DOM 에 쓴
 * 값만 기억하므로 호출 순서가 결과를 바꾸지 못한다).
 */
import {
	alphaColor,
	appear,
	applyAppear,
	boxStyle,
	createCodePane,
	createFrame,
	createLog,
	drawBox,
	drawHalo,
	ease,
	flash,
	glowShadow,
	lerp,
	loadFonts,
	mixColor,
	node,
	progress,
	pulse,
	put,
	putBox,
	readingStretch,
	readTheme,
	setupCanvas,
	stepAt,
	stretchTime,
	tween,
	withGlow,
} from "../kit/kit.js";
import {
	ANSWER_TOKENS,
	CHUNKS,
	DOC_NAME,
	planeOffset,
	QUESTION,
	rankChunks,
	TOP_K,
	vecPreview,
} from "./data.js";

const DURATION = 66;

const STEPS = [
	{
		id: "chunk",
		label: "01",
		title: "문서를 chunk 로 나누기",
		start: 0,
		end: 10,
	},
	{
		id: "embed",
		label: "02",
		title: "embedding 해서 vector DB 에 저장",
		start: 10,
		end: 21,
	},
	{
		id: "search",
		label: "03",
		title: "질문과 가까운 chunk 찾기",
		start: 21,
		end: 35,
	},
	{
		id: "prompt",
		label: "04",
		title: "찾은 chunk 로 prompt 조립",
		start: 35,
		end: 45,
	},
	{
		id: "answer",
		label: "05",
		title: "LLM 이 근거와 함께 답하기",
		start: 45,
		end: 57,
	},
	{
		id: "recap",
		label: "06",
		title: "왜 RAG 인가, 그리고 한계",
		start: 57,
		end: DURATION,
	},
];

// 연출 시각표 (초)
const TL = {
	docIn: 0.2,
	rowsIn: 0.45,
	readLog: 1.2,
	cutStart: 2.9,
	cutGap: 0.24,
	cutDur: 0.36,
	split: 4.8,
	splitLog: 5.6,
	planeIn: 10.2,
	embedLog: 10.8,
	embedStart: 11.3,
	embedGap: 0.7,
	morph: 0.4,
	flyDelay: 0.55,
	upsertLog: 17.6,
	docOut: 18.2,
	qIn: 21.3,
	qLog: 21.9,
	qVec: 22.2,
	qFly: 22.9,
	cmpStart: 23.9,
	cmpGap: 0.24,
	cmpDur: 0.4,
	searchLog: 26.3,
	rankIn: 26.5,
	topk: 29.6,
	sideSwap: 35.0,
	tplStart: 35.7,
	ctxGap: 1.0,
	mainOut: 45.0,
	ansIn: 45.3,
	flowIn: 45.6,
	genStart: 46.9,
	tokGap: 0.2,
	recapOut: 57.0,
	recapIn: 57.3,
	recapLog: 57.8,
};

const CAPTIONS = [
	{
		start: 0.3,
		end: 5.2,
		html: "RAG(Retrieval-Augmented Generation) 는 먼저 긴 문서를 검색하기 좋은 크기의 <em>chunk</em> 로 나눈다.",
	},
	{
		start: 5.2,
		end: 10,
		html: '여기서는 문단 하나가 chunk 하나다. 실제로는 수백 token 길이로, 앞뒤를 <em class="yellow">겹치게</em> 자르기도 한다.',
	},
	{
		start: 10,
		end: 15.6,
		html: 'chunk 를 embedding 모델에 넣으면 뜻을 담은 숫자 <em class="cyan">벡터</em>가 나온다. 뜻이 비슷하면 벡터도 가깝다.',
	},
	{
		start: 15.6,
		end: 21,
		html: '벡터는 vector DB(database) 에 저장한다. 여기까지는 질문이 오기 전에 한 번 해 두는 <em class="cyan">인덱싱</em>이다.',
	},
	{
		start: 21,
		end: 26.3,
		html: '질문이 오면 질문도 같은 embedding 모델로 <em class="blue">벡터</em>로 바꾼다.',
	},
	{
		start: 26.3,
		end: 29.6,
		html: '질문과 각 chunk 의 <em class="yellow">cosine similarity</em> 를 잰다.',
	},
	{
		start: 29.6,
		end: 35,
		html: '점수가 높은 <em class="green">top-k</em> 개(여기선 3개)만 가져온다. 답이 담긴 #4, #3, #5 가 뽑혔다.',
	},
	{
		start: 35,
		end: 40.6,
		html: '찾아온 chunk 를 prompt 템플릿의 <em class="green">context</em> 자리에 넣고, 질문을 붙인다.',
	},
	{
		start: 40.6,
		end: 45,
		html: "모델을 다시 학습시키지 않는다. 필요한 지식을 질문할 때마다 <em>prompt</em> 에 붙여 줄 뿐이다.",
	},
	{
		start: 45,
		end: 51.2,
		html: "LLM(Large Language Model) 은 이 prompt 를 읽고 답을 <em>token</em> 단위로 이어서 만든다.",
	},
	{
		start: 51.2,
		end: 57,
		html: '답은 context 를 따르고, 문장 끝의 <em class="green">근거 번호</em>로 어느 chunk&nbsp;에서 왔는지 확인할 수 있다.',
	},
	{
		start: 57,
		end: 61.6,
		html: 'RAG 는 모델이 학습하지 않은 최신·내부 문서를 답에 쓰게 하고, <em class="green">근거</em>를 보여 준다.',
	},
	{
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 캡션이 남게 한다.
		start: 61.6,
		end: DURATION + 1,
		html: '다만 검색이 틀리면 답도 틀리기 쉽다. 환각을 없애지는 못하고 <em class="red">줄이는 데</em> 도움을 준다.',
	},
];

const RECAP = [
	{
		title: "왜 RAG 인가",
		// 표시 기호는 Fira Code 웹폰트에 실제로 있는 글자만 쓴다. ✓ 는 대체 글꼴로 그려져 √ 처럼 보였다.
		mark: "+",
		tone: "good",
		items: [
			"모델을 다시 학습시키지 않고 최신·내부 문서를 답에 쓴다",
			"답에 근거 번호를 붙여 출처를 확인할 수 있다",
			"근거를 함께 주므로 환각을 줄이는 데 도움이 된다",
		],
	},
	{
		title: "한계",
		mark: "−",
		tone: "bad",
		items: [
			"검색이 엉뚱한 chunk 를 가져오면 답도 틀리기 쉽다",
			"chunk 크기, top-k, embedding 모델에 따라 검색 품질이 달라진다",
			"환각을 완전히 없애지는 못한다",
		],
	},
];

// 순위표에서 top-k 로 뽑힌 줄 옆 표시. 기호 대신 짧은 글자로 쓴다 (수학 기호로 오해되지 않게).
const PICK_MARK = "선택";

// Claude Code 스피너 글자. t 로 고르므로 결정적이다.
const SPINNER = ["·", "✢", "✳", "✶", "✻", "✽"];

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태 색(green · red · yellow)과 accent 는 종류 색으로 쓰지 않는다. 강조될 때만 쓴다: embedding 중인 chunk 카드와
// 생성 중인 LLM 칩은 "지금 봐야 할 것" 이라 accent, 질문 상자와 날아가는 벡터 카드는 제 종류 색 그대로 강조된다.
// cyan 과 blue 는 뜻이 정해진 색이라 그 뜻인 종류에만 쓴다 (cyan 은 저장소 · 데이터 흐름, blue 는 입력 · 질문).
// 순위표 줄 · 막대, 평면의 점, 날아가는 prompt 줄은 테두리 상자가 아니라서 종류 색이 없다
const KIND = {
	doc: "violet", // 문서와 거기서 잘라 낸 chunk 카드
	store: "cyan", // 저장소: vector DB 평면, 그리로 저장되러 날아가는 벡터 카드(canvas)
	query: "blue", // 질문 상자. 질문 · 쿼리는 이 편 안에서 늘 blue 다
	flow: "indigo", // 05 의 생성 흐름 칩 (prompt.txt → LLM → answer)
};

// 평면 라벨 "#4 0.93" 의 폭. 글꼴 로드 전후로 배치가 달라지지 않게 고정값을 쓴다.
const LABEL_W = 96;
const LABEL_GAP = 16;
const DOT_R = 9;
const Q_R = 11;

const num = (x) => String(Math.round(x * 1000) / 1000);

export function createStage(mountEl) {
	mountEl.classList.add("rag");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const FONT = theme.font.mono;
	const SMALL = theme.size.small;

	const frame = createFrame(mountEl, {
		command: "explain rag",
		title: "RAG",
		side: true,
		// side 폭: 가장 긴 side 줄(prompt.txt 의 "[5] hotfix …" 줄)이 창 안쪽 여백까지 들어가는 폭.
		// 줄 오른쪽 여백(pane-pad 12)이 있어, 한글 대체 글꼴이 조금 넓어도 테두리 밖으로 나가지 않는다.
		sideWidth: 537,
		// side 는 첫 rag.py 줄이 나오기 전(0.5초)에 나타난다. 그 전에는 빈 상자를 그리지 않는다.
		sideAt: 0.5,
	});
	const LM = frame.layout.main;
	const W = LM.w;
	const H = LM.h;

	// ───────── 미리 계산: 검색 결과 ─────────

	const ranks = rankChunks();
	const rankOf = new Map(ranks.map((r) => [r.id, r]));
	const picked = ranks.filter((r) => r.picked);
	const chunkOf = new Map(CHUNKS.map((c) => [c.id, c]));

	// ───────── 미리 계산: 배치 ─────────

	// 왼쪽 열 (문서 → 질문과 순위표), 오른쪽 평면 (vector DB). 상자 여백은 theme 토큰(space · box)을 쓴다.
	// 요소 상자(평면 · 문서 · chunk 카드 · 질문 상자 · 흐름 칩)는 테두리가 굵다 (BOX.border). 굵어진 만큼(BOX.grow)
	// 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(테두리 + 여백)와 상자의 바깥 크기는 얇은 테두리 때와 같다.
	// side · 코드 창 · 로그 · 각주 윗선 같은 kit 부품과 구분선의 선은 SP.border 그대로다
	const SP = theme.space;
	const BOX = theme.box;
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const BODY = theme.size.body;
	const LEAD = theme.leading;
	// 상자 제목(.xk-pane-title, small 글자)은 윗선 가운데에 얹힌다. TOP 은 제목이 윗선 위로 나온 만큼,
	// TITLE_IN 은 윗선에서 제목 아래 끝까지 (kit 상자와 같은 식: 제목 줄 높이의 절반 + 얇은 테두리).
	// 요소 상자에서는 바깥 윗선에서 잰 값으로 쓴다 (굵은 테두리 BOX.border + 안쪽 TOP − BOX.grow 와 같다)
	const TOP = (SMALL * LEAD) / 2;
	const TITLE_IN = TOP + SP.border;
	const GAP = 40;
	const LEFT_MIN = 520; // 순위표와 카드가 들어갈 왼쪽 열의 최소 폭
	// 평면 안쪽(테두리 안)의 여백. 위쪽은 제목 아래 끝에서 box-pad 만큼 더 비운다
	const PLANE_PAD = SP.panePad - BOX.grow;
	const PLANE_HEAD = TITLE_IN + PAD_Y;
	// 평면 아래 각주 두 줄 (얇은 윗선 + 위 box-pad + 아래는 굵은 테두리만큼 줄인 box-pad)
	const NOTE_H = 2 * SMALL * LEAD + SP.boxPadY + PAD_Y + SP.border;
	const PLANE_FOOT = NOTE_H + SP.boxPadY;
	const planeH = H - TOP;
	const innerH = planeH - 2 * BOX.border - PLANE_HEAD - PLANE_FOOT;
	const innerMaxW = W - GAP - LEFT_MIN - 2 * (PLANE_PAD + BOX.border);

	// 질문 점에서의 거리가 (1 - 유사도) 에 비례하는 좌표를 평면 안에 맞춘다.
	// 라벨은 점의 바깥쪽 (질문 점 반대편) 가로 방향에 둔다.
	// 평면은 main 높이를 다 쓰고, 폭은 점과 라벨이 차지하는 만큼으로 줄인다 (나머지는 왼쪽 열).
	const offsets = CHUNKS.map((c) => ({
		id: c.id,
		...planeOffset(c, rankOf.get(c.id).score),
	}));
	const extents = (u) => {
		let x0 = -Q_R;
		let x1 = Q_R;
		let y0 = -Q_R;
		let y1 = Q_R + 44; // 질문 점 아래 "질문" 라벨
		for (const o of offsets) {
			const x = o.dx * u;
			const y = o.dy * u;
			const lw = DOT_R + LABEL_GAP + LABEL_W;
			x0 = Math.min(x0, o.dx < 0 ? x - lw : x - DOT_R);
			x1 = Math.max(x1, o.dx < 0 ? x + DOT_R : x + lw);
			y0 = Math.min(y0, y - SMALL);
			y1 = Math.max(y1, y + SMALL);
		}
		return { x0, x1, y0, y1 };
	};
	let lo = 10;
	let hi = 2000;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		const e = extents(mid);
		if (e.x1 - e.x0 <= innerMaxW && e.y1 - e.y0 <= innerH) lo = mid;
		else hi = mid;
	}
	const unit = lo;
	const ext = extents(unit);
	const innerW = ext.x1 - ext.x0;
	const planeW = innerW + 2 * (PLANE_PAD + BOX.border);
	const plane = { x: W - planeW, y: TOP, w: planeW, h: planeH };
	const LEFT_W = plane.x - GAP;
	const qPos = {
		x: plane.x + BOX.border + PLANE_PAD - ext.x0,
		y:
			plane.y +
			BOX.border +
			PLANE_HEAD +
			(innerH - (ext.y1 - ext.y0)) / 2 -
			ext.y0,
	};
	const dots = offsets.map((o) => ({
		id: o.id,
		x: qPos.x + o.dx * unit,
		y: qPos.y + o.dy * unit,
		left: o.dx < 0,
	}));
	const dotOf = new Map(dots.map((d) => [d.id, d]));

	// 문서 묶음(문서 상자, 자르는 선, chunk 카드)은 "문서 좌표"(글자 small 기준)로 배치하고
	// scale 배 해서 main 에 놓는다. 01 에서는 main 가운데에 크게, 02 에서는 왼쪽 열 폭에 맞춰 줄이며 민다.
	// 미는 시각은 02 단계 시작과 같다 (명세 11절: 단계 경계 = 실제 장면 시작).
	// 줄: 자르기 전에는 붙어 있는 문단, 자른 뒤에는 간격이 벌어진 카드. 02 에서는 왼쪽 열 높이를 채운다.
	// 카드는 문서 상자의 바깥 왼쪽 위를 기준으로 놓는다 (ROW0 · DOC_H 는 바깥선에서 잰 값이라 테두리 굵기와 무관하다).
	// 문서 묶음은 scale 배로 그려지므로 문서 상자와 카드의 테두리도 화면에서는 BOX.border × 배율로 보인다
	const CARD_H = Math.round(SMALL * 1.2 + 2 * PAD_Y + 2 * BOX.border);
	const ROW0 = TITLE_IN + SP.boxPadY;
	const PITCH0 = CARD_H;
	const PITCH1 = CARD_H + SP.boxPadY;
	const N_ROW = CHUNKS.length;
	const DOC_H = ROW0 + N_ROW * PITCH0 + SP.boxPadY;
	// 번호 칸("#8" 과 그 뒤 간격). 자르기 전 문서에는 번호가 없으므로 칸 폭이 0 이었다가 자를 때 벌어진다.
	const ID_W = 40;
	// 카드 폭은 글꼴로 정해지므로 ready 때 잰다 (measure). 그 전에는 어림값을 쓴다.
	let cardW = CHUNKS.map(() => LEFT_MIN - 40);
	let vecW = CHUNKS.map(() => LEFT_MIN / 2);
	let docW = LEFT_MIN - 40;
	let docGeo = null;
	let planeAt = TL.planeIn;
	function layoutDoc() {
		const tail1 = TOP + ROW0 + (N_ROW - 1) * PITCH1 + CARD_H;
		const s1 = Math.min(H / tail1, W / docW);
		const s2 = Math.min(LEFT_W / docW, H / tail1);
		docGeo = {
			s1,
			x1: (W - docW * s1) / 2,
			y1: TOP * s1 + (H - tail1 * s1) / 2,
			s2,
			x2: 0,
			y2: TOP * s2,
			// 02 의 줄 간격: 마지막 카드 아래 끝이 main 아래 끝에 닿는다
			p2: (H / s2 - TOP - ROW0 - CARD_H) / (N_ROW - 1),
		};
	}
	layoutDoc();
	const moveAt = (t) => tween(t, STEPS[1].start, MO.move, ease.inOutCubic);
	// t 의 문서 묶음 위치와 배율
	function docAt(t) {
		const m = moveAt(t);
		const g = docGeo;
		return {
			m,
			s: lerp(g.s1, g.s2, m),
			x: lerp(g.x1, g.x2, m),
			y: lerp(g.y1, g.y2, m),
		};
	}
	const rowY = (i, s, m) =>
		ROW0 + i * lerp(PITCH0, lerp(PITCH1, docGeo.p2, m), s);

	// 01 의 i 번째 자르는 선, 03 의 i 번째 비교선이 그어지기 시작하는 시각 (seek 와 효과음 큐가 함께 쓴다)
	const cutAt = (i) => TL.cutStart + i * TL.cutGap;
	const cmpAt = (i) => TL.cmpStart + i * TL.cmpGap;

	// chunk 별 embedding 시각
	const embedAt = CHUNKS.map((_, i) => TL.embedStart + i * TL.embedGap);
	const flyAt = embedAt.map((e) => e + TL.flyDelay);
	const landAt = flyAt.map((f) => f + MO.move);

	// 질문 상자와 순위표. 순위표는 왼쪽 열의 남은 높이를 줄 수로 나눠 채우고, 막대는 열 폭을 채운다.
	const Q_H = TITLE_IN + BODY * LEAD + PAD_Y + BOX.border;
	const Q_TEXT_Y = TOP + TITLE_IN + (BODY * LEAD) / 2; // 질문 글자 줄 가운데
	const QVEC_Y = TOP + Q_H + 12;
	const RANK_HEAD_Y = QVEC_Y + SMALL * LEAD + 12;
	const RANK_CUT = 20;
	const RANK_ROW = (H - RANK_HEAD_Y - RANK_CUT) / (N_ROW + 1);
	const rankRowY = (r) =>
		RANK_HEAD_Y + r * RANK_ROW + (r > TOP_K ? RANK_CUT : 0);
	const SCORE_X = 100;
	const BAR_X = SCORE_X + 5 * 0.6 * BODY + 24; // "0.933" 다섯 글자 뒤
	const BAR_H = 18;
	const MARK_W = 2 * BODY; // "선택" 두 글자 자리
	const BAR_MAX = LEFT_W - MARK_W - 16 - BAR_X;

	// prompt 템플릿. context 줄은 순위 순서대로 들어간다.
	const tplHead = [
		"아래 context 만 근거로 답하고,",
		"문장 끝에 근거 번호 [n] 을 붙여라.",
		"",
		"<context>",
	];
	const ctxLines = picked.map((r) => `[${r.id}] ${chunkOf.get(r.id).text}`);
	const tplTail = ["</context>", "", `question: ${QUESTION.text}`];
	const promptLines = [...tplHead, ...ctxLines, ...tplTail];
	const CTX_LINE0 = tplHead.length;
	const Q_LINE = promptLines.length - 1;

	// 줄마다 [start, end]. 템플릿 줄은 글자 수만큼 타이핑하고, context 줄과
	// 질문 줄은 날아온 조각이 도착하는 순간 한 번에 나타난다.
	const typeDur = (text) => Math.max(1, [...text].length) * MO.type;
	const lineEvents = [];
	let clock = TL.tplStart;
	const typeLine = (text) => {
		const dur = typeDur(text);
		lineEvents.push({ start: clock, end: clock + dur });
		clock += dur + 0.08;
	};
	for (const line of tplHead) typeLine(line);
	clock += 0.2;
	const FLY = MO.move + 0.25;
	const ctxDepart = [];
	const ctxLand = [];
	for (let k = 0; k < ctxLines.length; k++) {
		ctxDepart.push(clock);
		ctxLand.push(clock + FLY);
		lineEvents.push({ start: clock + FLY, end: clock + FLY });
		clock += TL.ctxGap;
	}
	clock = ctxLand[ctxLand.length - 1] + 0.25;
	typeLine(tplTail[0]);
	typeLine(tplTail[1]);
	clock += 0.2;
	const qDepart = clock;
	const qLand = clock + FLY;
	lineEvents.push({ start: qLand, end: qLand });
	const promptDone = qLand + 0.3;

	// events 는 줄 순서대로 [start, end]. 앞줄이 끝나야 다음 줄이 보인다.
	function revealOf(events, t) {
		let reveal = 0;
		for (let i = 0; i < events.length; i++) {
			const ev = events[i];
			if (t >= ev.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= ev.start) reveal = i + progress(t, ev.start, ev.end);
			break;
		}
		return reveal;
	}
	const revealAt = (t) => revealOf(lineEvents, t);

	// rag.py: 파이프라인이 진행되는 시각에 맞춰 한 줄씩 생기고, 지금 하는 일의 줄을 강조한다.
	const PY = [
		["# 인덱싱: 질문 전에 한 번", TL.rowsIn],
		["chunks = split(doc)", TL.split],
		["vecs = embed(chunks)", TL.embedLog],
		["db.upsert(chunks, vecs)", TL.upsertLog],
		["", TL.upsertLog + 0.8],
		["# 질문마다", TL.qIn],
		["q = embed(question)", TL.qLog],
		[`hits = db.search(q, top_k=${TOP_K})`, TL.cmpStart - 0.2],
		["prompt = build(hits, question)", TL.recapIn + 0.5],
		[
			"answer = llm(prompt)",
			TL.recapIn + 0.5 + typeDur("prompt = build(hits, question)") + 0.1,
		],
	];
	const pyLines = PY.map(([text]) => text);
	const pyEvents = PY.map(([text, at]) => ({
		start: at,
		end: at + typeDur(text),
	}));

	// rag.py 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로.
	const PY_MARKS = [
		[TL.split, 1],
		[TL.embedLog, 2],
		[TL.upsertLog, 3],
		[TL.qIn, null],
		[TL.qLog, 6],
		[TL.cmpStart - 0.2, 7],
		[TL.sideSwap, null],
	];
	function pyHighlight(t) {
		let line = null;
		for (const [at, l] of PY_MARKS) if (t >= at) line = l;
		return line;
	}
	// 강조가 새 줄로 옮겨 온 시각 (kit code.update 의 highlightAt)
	const pyLineAt = PY_MARKS.filter(([, l]) => l != null).map(([at]) => at);

	// 답 토큰 시각
	const tokens = ANSWER_TOKENS.map((tok, i) => ({
		text: typeof tok === "string" ? tok : ` [${tok.cite}]`,
		cite: typeof tok === "string" ? 0 : tok.cite,
		at: TL.genStart + i * TL.tokGap,
	}));
	const genEnd = tokens[tokens.length - 1].at + 0.45;
	const citeList = tokens.filter((tk) => tk.cite).map((tk) => `[${tk.cite}]`);

	// 정지 중에 단계 칩 · 숫자키로 옮겨 갈 때 보여 줄 시각 (steps[].poster). 기본값(단계 시작 + 등장 시간)은
	// 상자가 아직 들어오는 중이거나 화면이 비어 있어서, 그 단계의 핵심 장면이 다 들어온 순간을 시각표에서
	// 계산한다 (명세 12절: 등장과 형광펜이 끝난 시각). 타임라인은 바꾸지 않는다.
	// settled(at): at 에 시작한 등장(motion.enter)과 같은 때 바뀐 자막의 형광펜(kit 이 등장 도중 시작해
	// motion.move 동안 긋는다)이 둘 다 끝난 뒤.
	const settled = (at) => at + MO.enter + MO.move;
	const POSTER = {
		chunk: settled(TL.splitLog), // 8 chunk 카드가 다 갈라지고 Split 로그와 chunks 8 이 뜬 뒤
		embed: TL.embedStart + 1.2, // 첫 점이 평면에 자리 잡고 다음 카드가 벡터로 바뀐 직후 (점으로 날아가기 전)
		search: settled(TL.topk), // top-k 3개가 강조되고 "#4, #3, #5 가 뽑혔다" 자막이 뜬 뒤
		prompt: ctxLand[1] + 0.1, // chunk 두 개가 context 자리에 들어간 직후
		// 답이 다 나오고 근거 번호 각주가 들어온 뒤 (답이 main 높이를 채우는 화면)
		answer: genEnd + 0.2 + MO.enter + 0.1,
		recap: pyEvents.at(-1).end + 0.1, // 정리 항목이 다 나오고 rag.py 마지막 줄 타이핑이 끝난 뒤
	};
	const steps = STEPS.map((step) => ({ ...step, poster: POSTER[step.id] }));

	// prompt 줄마다 빛나는 시각: context 줄은 조각이 착지할 때와 답에 그 근거 번호가 나올 때,
	// question 줄은 질문이 착지할 때.
	const lineFlashAt = [];
	picked.forEach((r, k) => {
		lineFlashAt[CTX_LINE0 + k] = [
			ctxLand[k],
			...tokens.filter((tk) => tk.cite === r.id).map((tk) => tk.at),
		];
	});
	lineFlashAt[Q_LINE] = [qLand];
	// prompt.txt 강조 줄이 옮겨 오는 시각: 조각 착지(context 줄 · question 줄), 답에 근거 번호가 나올 때
	const citeAt = tokens.filter((tk) => tk.cite).map((tk) => tk.at);
	const codeLineAt = [...ctxLand, qLand, ...citeAt];

	// ───────── DOM: main ─────────

	const main = frame.main;
	// glow(halo) 전용 canvas. 빛은 번진 모양이라 고해상도가 필요 없어 1배 해상도로 그린다. DPR 2 에서
	// shadow 계산 면적이 1/4 이 되어 seek 가 가벼워진다. 점 · 선 · 글자를 그리는 canvas 아래에 깐다.
	const haloEl = node(main, "canvas", "xk-canvas rag-halo");
	haloEl.width = W;
	haloEl.height = H;
	Object.assign(haloEl.style, {
		position: "absolute",
		left: "0px",
		top: "0px",
		width: `${W}px`,
		height: `${H}px`,
	});
	const hctx = haloEl.getContext("2d");
	const paint = setupCanvas(main, {
		x: 0,
		y: 0,
		width: W,
		height: H,
		className: "rag-canvas",
	});
	const ctx = paint.ctx;

	const box = (className, x, y, w, h) => {
		const e = node(main, "div", className);
		e.style.left = `${x}px`;
		e.style.top = `${y}px`;
		if (w != null) e.style.width = `${w}px`;
		if (h != null) e.style.height = `${h}px`;
		return e;
	};

	// vector DB 평면. 늘 평소 모양인 상자는 종류 색 class 만 붙인다 (t 에 따라 바뀌는 상자는 seek 에서 쓴다)
	const planeEl = box(
		`xk-box xk-box-${KIND.store} rag-box rag-plane`,
		plane.x,
		plane.y,
		plane.w,
		plane.h,
	);
	const planeTitle = node(planeEl, "div", "xk-pane-title");
	node(planeTitle, "span", "rag-fg", "vector DB");
	node(planeTitle, "span", "rag-dim", " · 가까울수록 뜻이 비슷하다");
	const planeNote = node(planeEl, "div", "rag-plane-note");
	planeNote.style.height = `${NOTE_H}px`;
	planeNote.textContent =
		"실제 embedding 은 수백~수천 차원이다. 여기서는 이해를 위해 2차원으로 그렸다.";

	// 문서. 위치와 배율은 seek 가 translate · scale 로 넣는다 (기준점은 왼쪽 위).
	const docEl = box(
		`xk-box xk-box-${KIND.doc} rag-box rag-doc`,
		0,
		0,
		docW,
		DOC_H,
	);
	const docTitle = node(docEl, "div", "xk-pane-title");
	node(docTitle, "span", "rag-fg", DOC_NAME);
	node(docTitle, "span", "rag-dim", " · 가상의 팀 핸드북");

	const cuts = CHUNKS.slice(1).map(() => box("rag-cut", 0, 0, docW - 20));
	const cards = CHUNKS.map((c) => {
		const card = box(`xk-box xk-box-${KIND.doc} rag-card`, 0, 0, null, CARD_H);
		const id = node(card, "span", "rag-card-id", `#${c.id}`);
		const text = node(card, "span", "rag-card-text", c.text);
		const vec = node(card, "span", "rag-card-vec", vecPreview(c.vec));
		return { card, id, text, vec };
	});

	// 질문, 질문 벡터, 순위표. 질문 상자는 글자 폭에 맞춘다 (폭을 주지 않는다).
	const qBox = box(
		`xk-box xk-box-${KIND.query} rag-box rag-q`,
		0,
		TOP,
		null,
		Q_H,
	);
	const qTitle = node(qBox, "div", "xk-pane-title");
	node(qTitle, "span", "rag-dim", "question");
	node(qBox, "span", "rag-mark", "❯ ");
	node(qBox, "span", "rag-fg", QUESTION.text);
	const qVec = box("rag-qvec", 0, QVEC_Y, LEFT_W);
	node(qVec, "span", "rag-dim", "embedding → ");
	node(qVec, "span", "rag-query", vecPreview(QUESTION.vec));

	const rankBox = (className, y) => {
		const e = box(className, 0, y, LEFT_W, RANK_ROW);
		e.style.lineHeight = `${RANK_ROW}px`;
		return e;
	};
	const rankHead = rankBox("rag-rank rag-rank-head", RANK_HEAD_Y);
	node(rankHead, "span", "rag-rank-id", "chunk");
	node(rankHead, "span", "rag-rank-score", "cosine").style.left =
		`${SCORE_X}px`;
	const rankRows = ranks.map((r) => {
		const row = rankBox("rag-rank", rankRowY(r.rank));
		const id = node(row, "span", "rag-rank-id", `#${r.id}`);
		node(row, "span", "rag-rank-score", r.score.toFixed(3)).style.left =
			`${SCORE_X}px`;
		const bar = node(row, "span", "rag-rank-bar");
		bar.style.left = `${BAR_X}px`;
		bar.style.top = `${(RANK_ROW - BAR_H) / 2}px`;
		bar.style.height = `${BAR_H}px`;
		const mark = node(row, "span", "rag-rank-mark", PICK_MARK);
		mark.style.left = `${LEFT_W - MARK_W}px`;
		return { r, row, id, bar, mark };
	});
	const topkCut = box(
		"rag-topk",
		0,
		rankRowY(TOP_K + 1) - RANK_CUT / 2,
		LEFT_W,
	);
	const topkLabel = node(topkCut, "span", "rag-topk-label", `top-k = ${TOP_K}`);

	// 답 (05)
	// 질문, 흐름, 답, 각주를 main 높이에 고르게 벌려 놓는다 (CSS flex, 사이 간격만 늘어난다)
	const ansEl = box("rag-answer", 0, 0, W, H);
	const ansQ = node(ansEl, "div", "rag-ans-q");
	node(ansQ, "span", "rag-mark", "❯ ");
	node(ansQ, "span", "rag-dim", QUESTION.text);
	const flow = node(ansEl, "div", "rag-flow");
	// 세 칩은 같은 종류(생성 흐름)다. prompt.txt 와 answer 칩은 늘 평소 모양이라 class 만 붙인다
	const CHIP = `xk-box xk-box-${KIND.flow} rag-chip`;
	const flowPrompt = node(flow, "span", CHIP);
	node(flowPrompt, "span", "rag-fg", "prompt.txt");
	node(flowPrompt, "span", "rag-dim", ` context ${TOP_K} + question`);
	// 두 화살표가 세 상자 뒤에 남는 폭을 똑같이 나눠 가져, 흐름 줄이 main 폭 전체에 걸친다.
	// 선은 "─" 글자를 넉넉히 두고 넘치는 만큼 자른다 (글자 선이라 잘린 자리가 보이지 않는다). 화살촉은 한 글자.
	const arrow = () => {
		const a = node(flow, "span", "rag-arrow");
		a.setAttribute("aria-hidden", "true");
		node(a, "span", "rag-arrow-line", "─".repeat(64));
		node(a, "span", "rag-arrow-head", "▶");
		return a;
	};
	const flowArrow1 = arrow();
	const flowLlm = node(flow, "span", `${CHIP} rag-chip-llm`);
	const flowSpin = node(flowLlm, "span", "rag-spin", "✻");
	node(flowLlm, "span", "rag-fg", " LLM");
	const flowArrow2 = arrow();
	const flowOut = node(flow, "span", CHIP);
	node(flowOut, "span", "rag-fg", "answer");
	// 토큰 수 자리를 늘 같은 글자 수로 채운다 (고정폭 글꼴). 상자 폭이 t 에 따라 바뀌면 화살표 길이가 흔들린다.
	const flowCount = node(flowOut, "span", "rag-dim rag-flow-count", "");
	const countText = (n) =>
		` ${String(n).padStart(String(tokens.length).length)}/${tokens.length} tokens`;
	const ansBody = node(ansEl, "div", "rag-ans-body");
	const ansDot = node(ansBody, "span", "rag-ans-dot", "⏺");
	const ansText = node(ansBody, "div", "rag-ans-text");
	// 아직 토큰이 없을 때의 커서. 토큰이 생기면 마지막 토큰의 ::after 가 커서가 된다.
	const caret0 = node(ansText, "span", "rag-caret0");
	const tokClass = tokens.map((tk) =>
		tk.cite ? "rag-tok rag-cite" : "rag-tok",
	);
	const tokEls = tokens.map((tk, i) =>
		node(ansText, "span", tokClass[i], tk.text),
	);
	const ansNote = node(ansEl, "div", "rag-ans-note");
	node(ansNote, "span", "rag-dim", "근거 번호 ");
	node(ansNote, "span", "rag-good", citeList.join(" "));
	node(
		ansNote,
		"span",
		"rag-dim",
		" 는 오른쪽 prompt 의 context 줄을 가리킨다",
	);

	// 정리 (06)
	// 정리 항목은 한 줄씩(줄바꿈 없음)이다. 가장 긴 항목이 main 폭에 닿도록 묶음 전체를 키우고 (scale,
	// 상한은 caption / body 배), 남는 높이를 항목 사이 간격(g)과 묶음 사이 간격(2.5g)으로 나눠 main 높이를
	// 채운다. 가장 긴 항목의 폭은 글꼴로 정해지므로 ready 때 잰다 (measure → layoutRecap).
	const recapEl = box("rag-recap", 0, 0, W, H);
	const RECAP_ITEM_LEAD = 1.5;
	const nRecapItems = RECAP.reduce((n, g) => n + g.items.length, 0);
	const recapFixed =
		RECAP.length * BODY * LEAD + nRecapItems * BODY * RECAP_ITEM_LEAD;
	const recapGapUnits = nRecapItems + 2.5 * (RECAP.length - 1);
	recapEl.style.setProperty("--rag-recap-lead", String(RECAP_ITEM_LEAD));
	const recapItems = [];
	// 표시 기호(+ / −)와 그 색. 항목이 나타나는 순간 그 색으로 짧게 빛난다.
	const recapMarks = [];
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 표시 기호가 빛나는 시각 (seek 와 효과음 큐가 함께 쓴다)
	const recapAt = (i) => TL.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		const head = node(recapEl, "div", "rag-recap-title", group.title);
		recapItems.push(head);
		for (const text of group.items) {
			const item = node(recapEl, "div", `rag-recap-item rag-${group.tone}`);
			const mark = node(item, "span", "rag-recap-mark", group.mark);
			node(item, "span", "rag-recap-text", text);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}

	function layoutRecap() {
		let natural = 0;
		for (const el of recapItems) {
			const text = el.querySelector(".rag-recap-text");
			if (text) natural = Math.max(natural, 2 * BODY + text.offsetWidth);
		}
		const MIN_GAP = 12;
		const k = Math.max(
			1,
			Math.min(
				W / Math.max(1, natural),
				theme.size.caption / BODY,
				H / (recapFixed + recapGapUnits * MIN_GAP),
			),
		);
		const gap = (H / k - recapFixed) / recapGapUnits;
		put(recapEl, "width", `${num(W / k)}px`);
		put(recapEl, "height", `${num(H / k)}px`);
		put(recapEl, "scale", num(k));
		put(recapEl, "--rag-recap-gap", `${num(gap)}px`);
		put(recapEl, "--rag-recap-group-gap", `${num(gap * 2.5)}px`);
	}

	// main 에서 side 로 날아가는 조각 (04). main 밖으로 나가므로 스테이지 전체 층에 둔다.
	const flyLayer = node(mountEl, "div", "rag-fly-layer");
	const flyers = [
		...ctxLines.map((text) => node(flyLayer, "div", "rag-flyer", text)),
		node(
			flyLayer,
			"div",
			"rag-flyer rag-flyer-q",
			`question: ${QUESTION.text}`,
		),
	];

	// ───────── DOM: side ─────────

	// 위: rag.py (01~03, 06) 와 prompt.txt (04~05) 가 자리를 바꾼다. 아래: 도구 출력 로그.
	// 로그는 항목 단위로 밀어내므로, 로그 높이를 항목 LOG_ROWS 개가 꼭 드는 높이로 정해 아래에 빈 띠가
	// 남지 않게 한다. 두 코드 창은 같은 줄 수 · 같은 높이(side 의 나머지)로, kit fit 이 그 높이를
	// 줄이 채우도록 글자 크기와 줄 높이를 고른다. 자리를 바꿀 때도 로그 높이가 그대로다.
	// 글자 크기는 창마다 따로다: rag.py 는 줄이 짧아 높이가 허락하는 만큼 커지고, prompt.txt 는 가장 긴
	// 줄이 폭에 드는 크기에서 멈추고 남는 높이를 줄 높이로 채운다.
	// LOG_ROWS 6: 03 · 04 에서 로그가 꽉 차고(항목 6개), 코드 창이 rag.py 가 폭까지 커질 만큼 높아진다.
	const CODE_ROWS = Math.max(pyLines.length, promptLines.length);
	const LOG_ROWS = 6;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode; // 위 간격 + 제목 · 설명 두 줄
	const LOG_H = SP.border + TITLE_IN + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const codeFit = {
		width: sideBox.w - 2 * SP.border,
		height: sideBox.h - 2 * SP.border - LOG_H,
	};
	const py = createCodePane(frame.side, {
		filename: "rag.py",
		lang: "text",
		lines: pyLines,
		maxLines: CODE_ROWS,
		fit: codeFit,
	});
	const code = createCodePane(frame.side, {
		filename: "prompt.txt",
		lang: "text",
		lines: promptLines,
		maxLines: CODE_ROWS,
		fit: codeFit,
	});
	const log = createLog(frame.side, { title: "pipeline" });
	py.el.classList.add("rag-code");
	code.el.classList.add("rag-code");
	// prompt 줄의 글자 요소. 조각이 착지하거나 답에 그 줄의 근거 번호가 나오는 순간 빛난다.
	const codeTexts = [...code.el.querySelectorAll(".xk-code-line")].map(
		(row) => row.querySelector(".xk-code-text") || row,
	);

	// 두 창의 다 자란 높이, 안쪽 여백, prompt 줄의 글자 시작 위치(스테이지 좌표)를 잰다.
	// 줄 높이와 번호 칸 폭은 글꼴이 아니라 CSS 로 정해지므로 t 와 무관하다.
	// 스타일시트가 늦게 붙는 경우를 위해 ready 때 한 번 더 잰다.
	let PAD_T = 0;
	let PAD_B = 0;
	let PY_H = 0;
	let CODE_H = 0;
	let lineBoxes = [];
	function measure() {
		// chunk 카드 폭 (문서 좌표): 글자 폭 + 번호 칸 + box-pad. 숨은 측정용 카드로 잰 뒤 지운다.
		// 카드는 글자 끝에서 box-pad 만큼만 떨어지게 각자 폭을 갖고, 문서 상자는 가장 긴 카드에 맞춘다.
		// 측정용 카드도 같은 요소 상자(.xk-box)라 테두리 굵기와 안쪽 여백이 실제 카드와 같다
		const probe = node(main, "div", "xk-box rag-card rag-probe");
		node(probe, "span", "rag-card-id", "#0");
		const probeText = node(probe, "span", "rag-card-text", "");
		const widthOf = (text) => {
			probeText.textContent = text;
			return probe.offsetWidth;
		};
		cardW = CHUNKS.map((c) => widthOf(c.text));
		vecW = CHUNKS.map((c) => widthOf(vecPreview(c.vec)));
		probe.remove();
		docW = Math.max(...cardW);
		layoutDoc();
		layoutRecap();
		for (const c of cuts) put(c, "width", `${num(docW - ID_W - 20)}px`);
		// vector DB 평면은 가운데의 큰 문서가 왼쪽으로 비켜난 뒤에 들어온다 (둘이 겹치지 않게).
		// 시각표의 planeIn 보다 이르게 들어오지는 않는다.
		planeAt = TL.planeIn;
		for (let u = STEPS[1].start; u <= STEPS[1].start + MO.move; u += 0.01) {
			const d = docAt(u);
			planeAt = Math.max(TL.planeIn, u);
			if (d.x + docW * d.s <= plane.x - GAP / 2) break;
		}

		const panes = [py.el, code.el];
		// kit 로그는 목록 높이로 "언제 항목을 밀어낼지" 를 미리 계산하므로 로그 상자 높이가 t 에 따라
		// 바뀌면 안 된다. 위 창이 자리를 바꾸는 동안에도 같도록, 두 경우 중 작은 높이로 고정한다.
		log.el.style.flex = "revert-layer";
		log.el.style.height = "revert-layer";
		const logH = () => Number.parseFloat(getComputedStyle(log.el).height) || 0;
		const saved = panes.map((p) => [
			p.style.display,
			p.style.height,
			p.style.paddingTop,
			p.style.paddingBottom,
		]);
		// "" 로 지웠다가 다시 넣으면 style 속성 안의 순서가 바뀌어 seek 경로에 따라
		// innerHTML 이 달라진다. 그래서 지우지 않고 revert-layer 로 stage.css 값을 쓴다.
		const only = (shown) => {
			for (const p of panes) {
				p.style.display = p === shown ? "revert-layer" : "none";
				p.style.height = "revert-layer";
				p.style.paddingTop = "revert-layer";
				p.style.paddingBottom = "revert-layer";
			}
		};
		only(py.el);
		PY_H = py.el.offsetHeight;
		const logWithPy = logH();
		only(code.el);
		CODE_H = code.el.offsetHeight;
		const logWithCode = logH();
		const cs = getComputedStyle(code.el);
		PAD_T = Number.parseFloat(cs.paddingTop) || 0;
		PAD_B = Number.parseFloat(cs.paddingBottom) || 0;
		// 날아가는 조각은 prompt 줄과 같은 글자 크기 · 줄 높이로 쓴다 (kit fit 이 창마다 고른 값).
		// 그래야 착지할 때 글자가 그 줄 글자와 정확히 겹친다.
		const codeCs = getComputedStyle(code.el);
		for (const f of flyers) {
			f.style.fontSize = codeCs.fontSize;
			f.style.lineHeight = codeCs.lineHeight;
		}
		// 줄 위치는 조각이 움직이는 층(flyLayer) 기준으로 잰다. offsetTop 을 더하면 단계마다 정수로
		// 잘려 몇 px 어긋나므로 소수까지 나오는 rect 를 쓰고, 화면 배율(k)로 나눠 스테이지 px 로 바꾼다.
		const base = flyLayer.getBoundingClientRect();
		const k = base.width / flyLayer.offsetWidth || 1;
		lineBoxes = [...code.el.querySelectorAll(".xk-code-line")].map((row) => {
			const r = (
				row.querySelector(".xk-code-text") || row
			).getBoundingClientRect();
			return {
				x: (r.left - base.left) / k,
				y: (r.top - base.top) / k,
				h: row.offsetHeight,
			};
		});
		panes.forEach((p, i) => {
			[
				p.style.display,
				p.style.height,
				p.style.paddingTop,
				p.style.paddingBottom,
			] = saved[i];
		});
		log.el.style.flex = "none";
		log.el.style.height = `${num(Math.min(logWithPy, logWithCode))}px`;
	}
	measure();

	function paneGrow(el, g, full) {
		put(el, "display", g > 0 ? "" : "none");
		put(el, "height", `${num(full * g)}px`);
		put(el, "paddingTop", `${num(PAD_T * g)}px`);
		put(el, "paddingBottom", `${num(PAD_B * g)}px`);
		put(el, "opacity", num(g));
	}

	const LOG_ENTRIES = [
		{
			t: TL.readLog,
			title: `Read(${DOC_NAME})`,
			detail: "8 문단 · 가상의 예시 문서",
		},
		{ t: TL.splitLog, title: "Split(문단 단위)", detail: "8 chunks" },
		{
			t: TL.embedLog,
			title: "Embed(chunks)",
			detail: "8 vectors · 예시 8차원",
		},
		{
			t: TL.upsertLog,
			title: "Upsert(vector DB)",
			detail: "8 points 저장 · 인덱싱 끝",
			tone: "cyan",
		},
		{
			t: TL.qLog,
			title: "Embed(question)",
			detail: vecPreview(QUESTION.vec),
			tone: "blue",
		},
		{
			t: TL.searchLog,
			title: `Search(cosine, top_k=${TOP_K})`,
			detail: picked.map((r) => `#${r.id} ${r.score.toFixed(3)}`).join(" · "),
			tone: "good",
		},
		{
			t: promptDone,
			title: "Build(prompt)",
			detail: `context ${TOP_K} + question · 재학습 없음`,
		},
		{
			t: genEnd,
			title: "Generate(LLM)",
			detail: `${tokens.length} tokens · 근거 ${citeList.join(" ")}`,
			tone: "good",
		},
		{
			t: TL.recapLog,
			title: "Done",
			detail: "인덱싱은 한 번, 검색과 생성은 질문마다",
		},
	];

	// ───────── 그리기 도우미 ─────────

	function roundRect(x, y, w, h, r) {
		const rr = Math.min(r, w / 2, h / 2);
		ctx.beginPath();
		ctx.moveTo(x + rr, y);
		ctx.arcTo(x + w, y, x + w, y + h, rr);
		ctx.arcTo(x + w, y + h, x, y + h, rr);
		ctx.arcTo(x, y + h, x, y, rr);
		ctx.arcTo(x, y, x + w, y, rr);
		ctx.closePath();
	}

	const END_MAIN = TL.mainOut + MO.exit;
	const END_ANS = TL.recapOut + MO.exit;

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);

		const split = tween(t, TL.split, MO.move, ease.inOutCubic);
		const topk = tween(t, TL.topk, MO.enter);
		const fadeMain = 1 - tween(t, TL.mainOut, MO.exit, ease.inCubic);

		// 01~02: 문서, 자르는 선, chunk 카드 (문서 좌표 → translate + scale)
		const doc = docAt(t);
		// 자르기 전에는 번호 칸이 없어 문서가 ID_W 만큼 좁다. 01 에서 가운데에 오도록 그 절반만큼 민다.
		const idW = ID_W * split;
		const docX = doc.x + ((ID_W - idW) * doc.s) / 2;
		const at2 = (x, y) =>
			`translate(${num(docX + x * doc.s)}px, ${num(doc.y + y * doc.s)}px) scale(${num(doc.s)})`;
		// 등장·퇴장은 kit applyAppear (transform), 위치와 배율은 따로 translate · scale 속성으로 겹친다
		applyAppear(docEl, t, TL.docIn, TL.docOut);
		put(docEl, "translate", `${num(docX)}px ${num(doc.y)}px`);
		put(docEl, "scale", num(doc.s));
		put(docEl, "width", `${num(docW - ID_W + idW)}px`);
		// 문서 상자는 chunk 로 갈라지며 테두리만 사라진다 (제목은 남는다). 색은 kit boxStyle 의 평소 테두리 그대로이고
		// 여기서는 불투명도만 곱한다. chunk 카드의 테두리는 같은 만큼 나타난다 (아래)
		put(docEl, "borderColor", alphaColor(boxStyle(KIND.doc).border, 1 - split));
		for (let i = 0; i < cuts.length; i++) {
			const at = cutAt(i);
			const p = tween(t, at, TL.cutDur, ease.inOutCubic);
			const fade = 1 - tween(t, TL.split, MO.exit);
			const on = t >= at && fade > 0;
			put(cuts[i], "visibility", on ? "inherit" : "hidden");
			put(cuts[i], "opacity", num(on ? fade : 0));
			put(
				cuts[i],
				"transform",
				`${at2(10, ROW0 + (i + 1) * PITCH0 - 1)} scaleX(${num(p)})`,
			);
			const cutHot = t < at + TL.cutDur + 0.25;
			put(cuts[i], "borderTopColor", cutHot ? C.accent : C.dim);
			// 자르는 순간 accent 로 짧게 빛난다
			put(
				cuts[i],
				"boxShadow",
				glowShadow("accent", "sm", on && cutHot ? 0.6 + flash(t, at) : 0),
			);
		}
		for (let i = 0; i < CHUNKS.length; i++) {
			const k = cards[i];
			const start = TL.rowsIn + i * MO.stagger;
			const enter = tween(t, start, MO.enter);
			// 날아가기 시작하면 DOM 카드는 사라지고 canvas 가 모양을 이어 그린다.
			const leave = progress(t, flyAt[i], flyAt[i] + 0.12);
			const on = t >= start && t < flyAt[i] + 0.12;
			const y = rowY(i, split, doc.m) + (1 - enter) * MO.rise;
			// 글자가 먼저 사라지고 숫자가 이어서 나타난다 (둘이 겹쳐 보이지 않게).
			// 카드 폭도 글자 폭에서 숫자 폭으로 줄어, 테두리와 내용 사이가 늘 box-pad 다.
			const m = progress(t, embedAt[i], embedAt[i] + TL.morph);
			const textOut = ease.outCubic(Math.min(1, m * 2));
			const vecIn = ease.outCubic(Math.max(0, m * 2 - 1));
			// 상자(테두리 · 배경색)는 비행 시작부터 canvas 가 그리므로 DOM 쪽은 바로 끈다 (상자 이중선 방지).
			const active = t >= embedAt[i] - 0.2 && t < flyAt[i];
			const flying = t >= flyAt[i];
			put(k.card, "visibility", on ? "inherit" : "hidden");
			put(k.card, "opacity", num(on ? enter * (1 - leave) : 0));
			put(k.card, "transform", at2(0, y));
			put(
				k.card,
				"width",
				`${num(lerp(cardW[i] - ID_W + idW, vecW[i], ease.inOutCubic(m)))}px`,
			);
			// 자르기 전에는 문단이라 테두리가 없고, 잘리면서 종류 색을 낮춘 테두리가 나타난다 (kit boxStyle 의 색에
			// 불투명도만 곱한다). embedding 중인 카드 하나만 "지금 봐야 할 것" 이라 accent 테두리와 배경색이 켜진다
			const cardBox = boxStyle(KIND.doc, active ? 1 : 0, { hot: "accent" });
			put(
				k.card,
				"borderColor",
				alphaColor(cardBox.border, flying ? 0 : split),
			);
			put(k.card, "backgroundColor", cardBox.fill);
			// embedding 중인 카드 하나만 accent 로 빛난다 (평소 카드는 빛나지 않는다)
			put(
				k.card,
				"boxShadow",
				glowShadow(
					"accent",
					"md",
					active && on ? 0.5 + flash(t, embedAt[i] - 0.2) : 0,
				),
			);
			put(k.id, "opacity", num(split));
			put(k.id, "width", `${num(idW)}px`);
			put(k.text, "opacity", num(1 - textOut));
			put(k.vec, "opacity", num(vecIn));
		}

		// 02~04: 평면
		applyAppear(planeEl, t, planeAt, END_MAIN);

		// 03~04: 질문, 질문 벡터, 순위표
		applyAppear(qBox, t, TL.qIn, END_MAIN);
		const qHot = t < TL.qFly + MO.move;
		// 질문은 이 편 안에서 늘 blue 다 (질문 상자 · 질문 벡터 · 평면의 질문 점 · prompt 의 question 줄).
		// 질문 점이 평면에 닿을 때까지는 질문 상자가 지금 일하는 것이라 종류 색 그대로의 테두리 · 배경색 · glow 가
		// 켜지고, 그 뒤에는 색을 낮춘 테두리만 남는다
		putBox(qBox, KIND.query, qHot ? 1 : 0, {
			glow: qHot ? 0.5 + flash(t, TL.qIn + 0.2) : 0,
		});
		applyAppear(qVec, t, TL.qVec, END_MAIN);
		applyAppear(rankHead, t, TL.rankIn, END_MAIN);
		for (const row of rankRows) {
			const at = TL.rankIn + 0.15 + (row.r.rank - 1) * MO.stagger * 2;
			const a = appear(t, at, END_MAIN);
			const lose = row.r.picked ? 0 : topk;
			const win = row.r.picked ? topk : 0;
			put(row.row, "visibility", a.visible ? "inherit" : "hidden");
			put(row.row, "opacity", num(a.opacity * (1 - 0.6 * lose)));
			put(row.row, "transform", `translateY(${num(a.y)}px)`);
			const grow = tween(t, at + 0.1, MO.move);
			put(row.bar, "width", `${num(BAR_MAX * row.r.score * grow)}px`);
			// top-k 가 정해지기 전(비교 · 대기)에는 yellow, 정해지면 뽑힌 막대는 green, 나머지는 회색으로 식는다
			put(
				row.bar,
				"backgroundColor",
				win > 0 ? C.green : mixColor(C.yellow, C.dim, lose),
			);
			put(row.id, "color", win > 0 ? C.green : C.fg);
			put(row.mark, "opacity", num(win));
			// 뽑힌 막대와 "선택" 표시만 약하게 빛나고, 뽑히는 순간 한 번 밝아진다
			const pickGlow = glowShadow(
				"green",
				"sm",
				win * (0.6 + flash(t, TL.topk)),
			);
			put(row.bar, "boxShadow", pickGlow);
			put(row.mark, "textShadow", pickGlow);
		}
		const cutP = tween(t, TL.topk, MO.enter, ease.inOutCubic);
		const cutOn = t >= TL.topk && t < END_MAIN;
		put(topkCut, "visibility", cutOn ? "inherit" : "hidden");
		put(topkCut, "opacity", num(cutOn ? fadeMain : 0));
		put(topkCut, "transform", `scaleX(${num(cutP)})`);
		// 선이 거의 다 그어진 뒤에 라벨이 나타난다 (scaleX 로 눌린 글자가 보이지 않게)
		put(topkLabel, "opacity", num(progress(cutP, 0.85, 1)));
		put(
			topkCut,
			"boxShadow",
			glowShadow("green", "sm", cutOn ? 0.5 + flash(t, TL.topk) : 0),
		);

		// 05: 답
		applyAppear(ansEl, t, TL.ansIn, END_ANS);
		applyAppear(flow, t, TL.flowIn);
		let shown = 0;
		let lastCite = 0;
		for (let i = 0; i < tokens.length; i++) {
			const on = t >= tokens[i].at;
			put(tokEls[i], "visibility", on ? "inherit" : "hidden");
			if (on) {
				shown = i + 1;
				if (tokens[i].cite) lastCite = tokens[i].cite;
			}
			// 근거 번호는 나오는 순간 밝게 빛났다가 은은하게 남는다
			if (tokens[i].cite) {
				put(
					tokEls[i],
					"textShadow",
					on
						? `${glowShadow("green", "sm", 0.6)}, ${glowShadow("green", "md", flash(t, tokens[i].at))}`
						: glowShadow("green", "sm", 0),
				);
			}
		}
		const generating = t >= TL.genStart - 0.3 && t < genEnd;
		const done = t >= genEnd;
		put(flowSpin, "text", done ? "⏺" : SPINNER[Math.floor(t * 8) % 6]);
		put(flowSpin, "color", done ? C.green : C.accent);
		// 생성하는 동안 LLM 칩은 05 의 "지금 봐야 할 것" 이라 accent 테두리와 배경색이 켜진다 (불리언으로 고른다).
		// glow 는 두 겹이라 putBox 에 맡기지 않고 아래에서 따로 넣는다
		putBox(flowLlm, KIND.flow, generating ? 1 : 0, { hot: "accent" });
		// 생성하는 동안 LLM 상자가 숨 쉬듯 빛난다. 끝나면 완료 점이 green 으로 한 번 빛난다.
		// 05 의 "지금 봐야 할 것" 이라 lg (이때 평면의 질문 점은 화면에 없다). 넓게 번지는 lg 에 가까운 md 를 겹쳐
		// 축소해 봐도 상자가 켜져 보이게 한다. 세기는 QuickSort pivot 과 같은 0.7..1 로 숨 쉰다.
		const llmK = generating ? 0.7 + 0.3 * pulse(t - (TL.genStart - 0.3)) : 0;
		put(
			flowLlm,
			"boxShadow",
			llmK > 0
				? `${glowShadow("accent", "lg", llmK)}, ${glowShadow("accent", "md", llmK)}`
				: glowShadow("accent", "lg", 0),
		);
		put(
			flowSpin,
			"textShadow",
			done
				? glowShadow("green", "sm", 0.5 + flash(t, genEnd))
				: glowShadow("accent", "sm", generating ? 0.8 : 0),
		);
		put(flowArrow1, "color", t >= TL.genStart - 0.6 ? C.dim : C.faint);
		put(flowArrow2, "color", shown > 0 ? C.dim : C.faint);
		put(flowCount, "text", countText(shown));
		put(ansDot, "visibility", shown > 0 ? "inherit" : "hidden");
		put(ansDot, "color", done ? C.green : C.fg);
		put(
			ansDot,
			"textShadow",
			glowShadow("green", "sm", done ? 0.5 + flash(t, genEnd) : 0),
		);
		// 생성 중에는 커서가 계속 보이고, 끝나면 깜빡인다.
		const blinkOn = Math.floor((t - genEnd) * 2) % 2 === 0;
		const caretOn = t >= TL.genStart - 0.4 && (!done || blinkOn);
		put(caret0, "display", caretOn && shown === 0 ? "" : "none");
		for (let i = 0; i < tokens.length; i++) {
			const last = caretOn && shown === i + 1;
			put(tokEls[i], "class", last ? `${tokClass[i]} is-caret` : tokClass[i]);
		}
		applyAppear(ansNote, t, genEnd + 0.2);

		// 06: 정리
		applyAppear(recapEl, t, TL.recapIn);
		for (let i = 0; i < recapItems.length; i++) {
			applyAppear(recapItems[i], t, recapAt(i));
		}
		for (const m of recapMarks) {
			put(
				m.el,
				"textShadow",
				glowShadow(
					m.tone,
					"sm",
					t >= recapAt(m.index) ? 0.5 + flash(t, recapMarkAt(m.index)) : 0,
				),
			);
		}

		// side: rag.py 와 prompt.txt 가 자리를 바꾸고, 로그는 계속 아래로 쌓인다.
		const toPrompt = tween(t, TL.sideSwap, MO.move, ease.inOutCubic);
		const toPy = tween(t, TL.recapIn, MO.move, ease.inOutCubic);
		const gPy = Math.min(1, 1 - toPrompt + toPy);
		const gCode = Math.max(0, toPrompt - toPy);
		paneGrow(py.el, gPy, PY_H);
		paneGrow(code.el, gCode, CODE_H);
		put(code.el, "borderTopColor", gPy > 0 ? C.lineStrong : "transparent");
		py.update({
			reveal: revealOf(pyEvents, t),
			highlight: pyHighlight(t),
			t,
			highlightAt: pyLineAt,
		});
		let highlight = null;
		if (t >= TL.genStart && lastCite) {
			highlight = CTX_LINE0 + picked.findIndex((r) => r.id === lastCite);
		} else if (t < TL.mainOut) {
			for (let k = 0; k < ctxLand.length; k++) {
				if (t >= ctxLand[k] && t < ctxLand[k] + 0.9) highlight = CTX_LINE0 + k;
			}
			if (t >= qLand && t < qLand + 0.9) highlight = Q_LINE;
		}
		code.update({ reveal: revealAt(t), highlight, t, highlightAt: codeLineAt });
		// 조각이 착지하는 순간, 그리고 답에 그 줄의 근거 번호가 나오는 순간 줄 글자가 빛난다.
		// 빛나지 않을 때는 put 의 "" (revert-layer) 로 kit 의 강조 줄 모양을 그대로 둔다.
		for (let k = 0; k < codeTexts.length; k++) {
			const f = flash(t, lineFlashAt[k] || []);
			put(
				codeTexts[k],
				"textShadow",
				f > 0 ? glowShadow(k === Q_LINE ? "blue" : "green", "md", f) : "",
			);
		}
		log.update(t, LOG_ENTRIES);

		drawFlyers(t);
		drawCanvas(t, fadeMain, topk);
		frame.setStatus(statusAt(t, shown), t);
	}

	function drawFlyers(t) {
		for (let k = 0; k < flyers.length; k++) {
			const isQ = k === flyers.length - 1;
			const depart = isQ ? qDepart : ctxDepart[k];
			const land = isQ ? qLand : ctxLand[k];
			const target = lineBoxes[isQ ? Q_LINE : CTX_LINE0 + k] || {
				x: LM.x + LM.w,
				y: LM.y,
				h: SMALL,
			};
			const e = flyers[k];
			const on = t >= depart && t < land;
			const p = ease.inOutCubic(progress(t, depart, land));
			let sx;
			let sy;
			if (isQ) {
				// 질문 상자의 질문 글자 자리에서 출발한다
				sx = LM.x + SP.boxPadX + 2 * 0.6 * BODY;
				sy = LM.y + Q_TEXT_Y - target.h / 2;
			} else {
				const d = dotOf.get(picked[k].id);
				sx = LM.x + d.x;
				sy = LM.y + d.y - target.h / 2;
			}
			const x = lerp(sx, target.x, p);
			const y = lerp(sy, target.y, p) - Math.sin(Math.PI * p) * 70;
			const s = isQ ? 1 : lerp(0.3, 1, ease.outCubic(progress(p, 0, 0.6)));
			put(e, "visibility", on ? "inherit" : "hidden");
			put(
				e,
				"opacity",
				num(on ? Math.min(1, progress(t, depart, depart + 0.15)) : 0),
			);
			put(
				e,
				"transform",
				`translate(${num(x)}px, ${num(y)}px) scale(${num(s)})`,
			);
			// 날아가는 동안 조각에 glow 가 따라간다 (chunk 는 green, 질문은 blue)
			put(
				e,
				"textShadow",
				glowShadow(isQ ? "blue" : "green", "md", on ? 1 : 0),
			);
		}
	}

	function label(d, r, t, fade, i, pick, lose) {
		const scoreP = tween(t, cmpAt(i) + TL.cmpDur, 0.3);
		const idText = `#${d.id}`;
		const scText = ` ${r.score.toFixed(2)}`;
		const idCol = pick > 0 ? C.green : lose > 0.5 ? C.faint : C.fg;
		const scCol = pick > 0 ? C.green : lose > 0.5 ? C.faint : C.dim;
		const pop = tween(t, landAt[i], 0.35);
		const y = d.y;
		if (d.left) {
			// 오른쪽 끝을 점 왼쪽에 맞춘다: 점수 → id 순으로 오른쪽부터 그린다.
			const xr = d.x - DOT_R - LABEL_GAP;
			ctx.textAlign = "right";
			if (scoreP > 0) {
				ctx.globalAlpha = fade * scoreP;
				ctx.fillStyle = scCol;
				ctx.fillText(scText, xr, y);
			}
			const scW = scoreP > 0 ? ctx.measureText(scText).width : 0;
			ctx.globalAlpha = fade * pop;
			ctx.fillStyle = idCol;
			ctx.fillText(idText, xr - scW, y);
		} else {
			const xl = d.x + DOT_R + LABEL_GAP;
			ctx.textAlign = "left";
			ctx.globalAlpha = fade * pop;
			ctx.fillStyle = idCol;
			ctx.fillText(idText, xl, y);
			if (scoreP > 0) {
				ctx.globalAlpha = fade * scoreP;
				ctx.fillStyle = scCol;
				ctx.fillText(scText, xl + ctx.measureText(idText).width, y);
			}
		}
		ctx.globalAlpha = fade;
	}

	function drawCanvas(t, fade, topk) {
		paint.clear();
		hctx.setTransform(1, 0, 0, 1, 0, 0);
		hctx.globalAlpha = 1;
		hctx.clearRect(0, 0, W, H);
		if (fade <= 0) return;
		ctx.globalAlpha = fade;
		hctx.globalAlpha = fade;
		ctx.font = `400 ${SMALL}px ${FONT}`;
		ctx.textBaseline = "middle";
		ctx.lineCap = "round";

		// 03: 질문 점의 위치와 "질문" 라벨 자리. 비교선과 다른 점의 빛은 라벨 밑으로 지나간다.
		let q = null;
		if (t >= TL.qFly) {
			const p = ease.inOutCubic(progress(t, TL.qFly, TL.qFly + MO.move));
			const arrived = TL.qFly + MO.move;
			// 질문 상자의 ❯ 자리에서 출발한다
			const x = lerp(SP.boxPadX + 0.3 * BODY, qPos.x, p);
			const y = lerp(Q_TEXT_Y, qPos.y, p) - Math.sin(Math.PI * p) * 60;
			const ly = y + Q_R + 22;
			const lw = ctx.measureText("질문").width + 12;
			q = {
				x,
				y,
				ly,
				arrived,
				searching: t >= arrived && t < TL.sideSwap,
				lp: tween(t, arrived, 0.3),
				box: [x - lw / 2, ly - SMALL / 2 - 3, lw, SMALL + 6],
			};
		}

		// 03: 질문 점과 각 점을 잇는 비교선
		const cmpLines = [];
		for (let i = 0; i < dots.length; i++) {
			const d = dots[i];
			const r = rankOf.get(d.id);
			const p = tween(t, cmpAt(i), TL.cmpDur, ease.inOutCubic);
			if (p <= 0) continue;
			const win = r.picked ? topk : 0;
			const lose = r.picked ? 0 : topk;
			cmpLines.push({
				win,
				lose,
				ex: lerp(qPos.x, d.x, p),
				ey: lerp(qPos.y, d.y, p),
			});
		}
		// 뽑힌 선(3개)만 green 으로 빛나고 뽑히는 순간 한 번 밝아진다. 점선(탈락)은 빛나지 않는다.
		// 빛은 굵은 선(6px)을 심으로 두 번 겹쳐 그려 얇은 선에서도 번짐이 보이게 한다 (kit drawHalo).
		// 뽑힌 선은 모두 질문 점에서 나가고 세기가 같으므로 (점 → 질문 점 → 점 …) 한 경로로 묶어 한 번에 그린다.
		const picks = cmpLines.filter((l) => l.win > 0);
		if (picks.length > 0) {
			const points = [];
			for (const l of picks) points.push([qPos.x, qPos.y], [l.ex, l.ey]);
			drawHalo(
				hctx,
				"green",
				"md",
				picks[0].win * (0.7 + flash(t, TL.topk)),
				{ type: "line", points, width: 6 },
				{ layers: 2 },
			);
		}
		// 선은 "질문" 라벨 자리를 비워 두고 그린다 (라벨 글자와 그 아래 빛이 가려지지 않게)
		ctx.save();
		if (q && q.lp > 0) {
			ctx.beginPath();
			ctx.rect(0, 0, W, H);
			ctx.rect(...q.box);
			ctx.clip("evenodd");
		}
		for (const l of cmpLines) {
			ctx.setLineDash(l.win > 0 ? [] : [4, 7]);
			ctx.strokeStyle =
				l.win > 0
					? alphaColor(C.green, 0.35 + 0.45 * l.win)
					: alphaColor(mixColor(C.yellow, C.dim, l.lose), 0.7 - 0.5 * l.lose);
			ctx.lineWidth = l.win > 0 ? 2 : 1.5;
			ctx.beginPath();
			ctx.moveTo(qPos.x, qPos.y);
			ctx.lineTo(l.ex, l.ey);
			ctx.stroke();
		}
		ctx.restore();
		ctx.setLineDash([]);

		// 02: chunk 카드가 줄어들며 점이 되어 평면으로 날아간다
		const doc = docAt(t);
		for (let i = 0; i < CHUNKS.length; i++) {
			if (t < flyAt[i] || t >= landAt[i]) continue;
			const p = ease.inOutCubic(progress(t, flyAt[i], landAt[i]));
			// 카드 크기에서 출발해 빨리 줄어든다 (큰 상자가 제목 줄을 덮지 않게).
			const shrink = ease.outCubic(progress(t, flyAt[i], landAt[i]));
			const d = dots[i];
			// 출발점: 숫자로 바뀐 카드의 가운데 (문서 좌표 → main)
			const sx = doc.x + (vecW[i] / 2) * doc.s;
			const sy = doc.y + (rowY(i, 1, doc.m) + CARD_H / 2) * doc.s;
			const cx = lerp(sx, d.x, p);
			// 호는 낮게: 첫 줄 카드가 문서 상자 제목을 덮지 않을 만큼만 띄운다.
			const cy = lerp(sy, d.y, p) - Math.sin(Math.PI * p) * 16;
			const w = lerp(vecW[i] * doc.s, DOT_R * 2, shrink);
			const h = lerp(CARD_H * doc.s, DOT_R * 2, shrink);
			// DOM 카드와 같은 상자(모서리 · 굵기에 문서 배율을 곱한 값)에서 출발해 점(반지름 DOT_R)이 된다
			const rect = {
				x: cx - w / 2,
				y: cy - h / 2,
				w,
				h,
				r: lerp(theme.radius * doc.s, DOT_R, shrink),
			};
			// 속은 카드 글자가 다 사라진 뒤(반쯤 줄었을 때)부터 채운다. 글자 뒤에 색 막대가 깔리지 않게.
			roundRect(rect.x, rect.y, rect.w, rect.h, rect.r);
			ctx.fillStyle = alphaColor(C.cyan, progress(shrink, 0.5, 1));
			ctx.fill();
			// vector DB 로 저장되는 흐름이라 cyan 이다 (KIND.store). 지금 움직이는 것이라 테두리가 종류 색 그대로이고
			// 배경색이 깔리며 바깥으로 빛난다. 점이 되어 갈수록 상자(테두리 · 배경색 · 빛)는 흐려져 사라진다
			ctx.globalAlpha = fade * (1 - shrink);
			drawBox(ctx, rect, KIND.store, 1, {
				glow: 1,
				glowSize: "sm",
				width: lerp(BOX.border * doc.s, BOX.border, shrink),
			});
			ctx.globalAlpha = fade;
		}

		// 점과 라벨
		for (let i = 0; i < dots.length; i++) {
			if (t < landAt[i]) continue;
			const d = dots[i];
			const r = rankOf.get(d.id);
			const win = r.picked ? topk : 0;
			const lose = r.picked ? 0 : topk;
			const pop = tween(t, landAt[i], 0.35, ease.outBack);
			// vector DB 에 저장된 점은 cyan, 뽑히면 green, 떨어지면 회색 (빛나지 않는다)
			ctx.fillStyle = win > 0 ? C.green : lose > 0.5 ? C.faint : C.cyan;
			// 뽑힌 점만 빛난다. 뽑히는 순간과 prompt 로 떠나는 순간 한 번씩 밝아진다.
			const k = picked.findIndex((p) => p.id === d.id);
			const pickK =
				win * (0.8 + flash(t, k >= 0 ? [TL.topk, ctxDepart[k]] : TL.topk));
			const rr = Math.max(0, DOT_R * pop);
			drawHalo(
				hctx,
				"green",
				"md",
				pickK,
				{ type: "circle", cx: d.x, cy: d.y, r: rr },
				{ layers: 2, grow: 4 },
			);
			ctx.beginPath();
			ctx.arc(d.x, d.y, rr, 0, Math.PI * 2);
			ctx.fill();
			label(d, r, t, fade, i, win, lose);
		}

		// 04: 뽑힌 점이 prompt 로 떠날 때 고리가 퍼진다
		for (let k = 0; k < picked.length; k++) {
			const p = progress(t, ctxDepart[k], ctxDepart[k] + 0.6);
			if (p <= 0 || p >= 1) continue;
			const d = dotOf.get(picked[k].id);
			ctx.strokeStyle = alphaColor(C.green, 1 - p);
			ctx.lineWidth = 2;
			withGlow(ctx, "green", "sm", 1 - p, () => {
				ctx.beginPath();
				ctx.arc(d.x, d.y, DOT_R + 22 * ease.outCubic(p), 0, Math.PI * 2);
				ctx.stroke();
			});
		}

		// 03: 질문 점
		if (q) {
			// 03 에서는 질문 점이 "지금 봐야 할 것" 이라 lg 로 숨 쉬듯 빛난다.
			// 04 부터는 날아가는 조각이 주인공이므로 md 로 낮춘다.
			if (q.lp > 0) {
				// 비교선과 뽑힌 선 · 점의 빛이 라벨 밑으로 지나가도록 빛 canvas 에 바탕색 상자를 깐다.
				// 질문 점의 빛보다 먼저 깔아야 그 빛이 잘리지 않는다.
				hctx.globalAlpha = fade * q.lp;
				hctx.fillStyle = C.bg;
				hctx.fillRect(...q.box);
				hctx.globalAlpha = fade;
			}
			// 화면에서 가장 밝은 halo. 점보다 4px 큰 빛의 심(grow)을 세 번 겹쳐 그린다 (kit drawHalo).
			drawHalo(
				hctx,
				"blue",
				q.searching ? "lg" : "md",
				q.searching ? 0.7 + 0.3 * pulse(t - q.arrived) : 0.7,
				{ type: "circle", cx: q.x, cy: q.y, r: Q_R },
				{ layers: 3, grow: 4 },
			);
			ctx.fillStyle = C.blue;
			ctx.beginPath();
			ctx.arc(q.x, q.y, Q_R, 0, Math.PI * 2);
			ctx.fill();
			if (q.lp > 0) {
				ctx.globalAlpha = fade * q.lp;
				ctx.textAlign = "center";
				ctx.fillText("질문", q.x, q.ly);
				ctx.globalAlpha = fade;
			}
		}
	}

	function statusAt(t, shown) {
		const { step } = stepAt(STEPS, t);
		const landed = landAt.filter((a) => t >= a).length;
		switch (step.id) {
			case "chunk":
				return [
					{ label: "doc", value: DOC_NAME },
					{
						label: "chunks",
						value: String(t >= TL.splitLog ? CHUNKS.length : 0),
					},
					{ label: "단위", value: "문단 1개" },
				];
			case "embed":
				return [
					{ label: "vectors", value: `${landed}/${CHUNKS.length}` },
					{ label: "dim", value: "8 (예시)" },
					{ label: "store", value: "vector DB" },
				];
			case "search":
				return [
					{ label: "metric", value: "cosine" },
					{ label: "top-k", value: String(TOP_K) },
					{
						label: "best",
						value:
							t >= TL.searchLog
								? `#${ranks[0].id} ${ranks[0].score.toFixed(3)}`
								: "-",
						tone: t >= TL.topk ? "good" : undefined,
						// top-k 가 정해지는 순간 반짝인다
						changedAt: TL.topk,
					},
				];
			case "prompt": {
				const ctxN = ctxLand.filter((a) => t >= a).length;
				return [
					{
						label: "context",
						value: `${ctxN}/${TOP_K} chunks`,
						// chunk 가 prompt 에 착지할 때마다 (1초 간격) 반짝인다
						tone: ctxN > 0 ? "good" : undefined,
						changedAt: ctxLand,
					},
					{
						label: "prompt",
						value: `${Math.floor(revealAt(t))}/${promptLines.length} lines`,
					},
					{ label: "재학습", value: "없음" },
				];
			}
			case "answer": {
				const cited = tokens
					.slice(0, shown)
					.filter((tk) => tk.cite)
					.map((tk) => `[${tk.cite}]`);
				return [
					{
						// 생성 중에는 accent, 끝나면(로그 Generate 와 같은 순간) green 으로 한 번 반짝인다.
						// 토큰마다 반짝이지는 않는다.
						label: "tokens",
						value: `${shown}/${tokens.length}`,
						tone: t >= genEnd ? "good" : shown > 0 ? "accent" : undefined,
						changedAt: genEnd,
					},
					{
						label: "근거",
						value: cited.length ? cited.join(" ") : "-",
						tone: cited.length ? "good" : undefined,
						// 근거 번호가 붙는 순간 반짝인다
						changedAt: citeAt,
					},
				];
			}
			default:
				return [
					{ label: "인덱싱", value: "한 번" },
					{ label: "검색 · 생성", value: "질문마다" },
					{ label: "재학습", value: "없음" },
				];
		}
	}

	// 효과음 큐 (명세 15절). 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다.
	// 시각은 그 장면 연출이 쓰는 값을 그대로 가져와 그림과 소리가 어긋나지 않게 한다.
	// 같은 사건이 되풀이되는 곳(자르는 선 7개, chunk 8개의 비행, 비교선 8개, context 착지 3개, 근거 번호 3개)은
	// 첫 번과 끝 번만 달거나 뒤의 것을 작게 해, 어느 1초에도 단계 소리를 포함해 2개를 넘지 않게 한다.
	const firstMark = (tone) => recapMarks.find((m) => m.tone === tone).index;
	const cues = [
		// 01: 문서에 자르는 선이 그어지기 시작하고 끝나며, chunk 카드로 갈라진다
		{ t: cutAt(0), id: "tick", gain: 0.8 },
		{ t: cutAt(cuts.length - 1), id: "tick", gain: 0.5 },
		{ t: TL.split, id: "pop" },
		// 02: 첫 chunk 가 벡터 숫자로 바뀌고, 점이 되어 vector DB 로 날아가 자리 잡는다. 마지막 chunk 도 같다
		{ t: embedAt[0], id: "tick", gain: 0.8 },
		{ t: flyAt[0], id: "move" },
		{ t: landAt[0], id: "pop", gain: 0.8 },
		{ t: flyAt.at(-1), id: "move", gain: 0.5 },
		{ t: landAt.at(-1), id: "pop", gain: 0.5 },
		// 03: 질문 상자가 들어오고, 질문 점이 평면으로 날아가고, 비교선이 그어지고, 순위표가 나오고, top-k 가 뽑힌다
		{ t: TL.qIn, id: "pop", gain: 0.8 },
		{ t: TL.qFly, id: "move" },
		{ t: cmpAt(0), id: "tick", gain: 0.8 },
		{ t: cmpAt(dots.length - 1), id: "tick", gain: 0.5 },
		{ t: TL.rankIn, id: "pop", gain: 0.6 },
		{ t: TL.topk, id: "ok" },
		// 04: 뽑힌 chunk 가 prompt 로 날아가 context 줄로 들어가고, 이어 질문 줄이 날아와 붙는다
		{ t: ctxDepart[0], id: "move" },
		...ctxLand.map((at, k) => ({
			t: at,
			id: "pop",
			gain: k === 0 ? 0.8 : 0.5,
		})),
		{ t: qDepart, id: "move", gain: 0.8 },
		{ t: qLand, id: "pop", gain: 0.8 },
		// 05: 첫 token 이 나오고, 근거 번호가 붙고, 생성이 끝나 완료 점이 green 으로 바뀐다
		{ t: tokens[0].at, id: "pop", gain: 0.8 },
		...citeAt.map((at, k) => ({ t: at, id: "ok", gain: k === 0 ? 0.7 : 0.5 })),
		{ t: genEnd, id: "ok" },
		// 06: 장점(+, green) 첫 줄과 한계(−, red) 첫 줄의 표시 기호가 빛난다
		{ t: recapMarkAt(firstMark("good")), id: "ok", gain: 0.8 },
		{ t: recapMarkAt(firstMark("bad")), id: "err", gain: 0.8 },
	].sort((a, b) => a.t - b.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		promptLines,
		pyLines,
		LOG_ENTRIES,
		mountEl.textContent,
		"질문 #0123456789. ⏺",
		PICK_MARK,
		SPINNER,
	]).then(measure);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
