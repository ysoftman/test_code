/*
 * Inverted Index · BM25 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 문서 8줄의 token · 색인 · postings · idf · 점수 · 순위는 createStage 때 model.js 로 모두 계산해 두고,
 * seek(t) 는 "t 에 무엇이 어디까지 진행됐는가" 를 조회해 그리기만 한다. 자막 · 상자 · 로그 · 상태 줄의 숫자는
 * 전부 model 의 값이다 (직접 적은 숫자가 없다). seek 가 건드리는 속성은 매번 전부 다시 쓰고, canvas 는 매번
 * 지우고 다시 그린다.
 *
 * 점수 식은 Apache Lucene 10.6.0 BM25Similarity 와 같다 (출처와 검증은 model.js 머리말).
 *
 * 색의 뜻 (편 안에서 늘 같다):
 *   blue   query (입력). query 상자, query 의 term, 05 에서 문서 안의 그 term
 *   cyan   색인과 postings (저장소 · 흐름). 색인 상자, 읽은 postings, 날아가는 점
 *   yellow 비교 중 · 후보. 01 의 비교 커서, 후보 문서 이름, 05 에서 견주는 두 줄
 *   green  일치 · 선택. 01 에서 찾은 token, top-k 문서
 *   red    비용 · 한계. 전부 읽은 token 수, tf × idf 의 잘못된 1등, 음수 idf
 *   accent 지금 봐야 할 것. 지금 색인하는 문서, 식에서 지금 설명하는 부분, 곡선 위의 점
 * 상자의 테두리와 배경색은 kit 의 박스 규칙(.xk-box · putBox · drawBox)을 쓴다.
 */
import {
	alphaColor,
	applyAppear,
	clamp,
	createCodePane,
	createFrame,
	createLog,
	drawBox,
	drawHalo,
	ease,
	escapeHtml,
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
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	B,
	buildModel,
	CODE,
	docName,
	f2,
	f3,
	K1,
	LINE,
	QUERY,
	SCAN_WORD,
	TOP_K,
	tfPartOf,
} from "./model.js";

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 시각을 잡았다
const DURATION = 99;

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각)
const S = { scan: 0, index: 13.2, query: 32, score: 46, rank: 69, recap: 87 };

// 연출 시각표 (초)
const TL = {
	sideIn: 0.5,
	// 01 전부 훑기
	docsIn: 0.2,
	query1: 0.9,
	scanIn: 1.2,
	scanStart: 3.2,
	scanStep: 0.13, // token 하나를 비교하는 시간
	// 02 색인 만들기: 먼저 문서 하나로 analyzer 를 보이고, 문서 전체를 token 으로 나눈 뒤 색인에 적는다
	anaRaw: 13.7,
	anaLower: 14.5,
	anaChips: 15.4,
	chipGap: 0.08,
	anaCount: 16.3,
	anaNote: 16.7,
	lower: 16.9,
	lowerGap: 0.08,
	idxIn: 18.3,
	// 문서마다 token 이 색인으로 떠나는 시각. 앞의 둘은 천천히, 나머지는 빠르게 한다
	docAt: [18.9, 21.2, 23.0, 23.9, 24.8, 25.7, 26.6, 27.5],
	invDemo: 29.3,
	// 03 질의
	query2: 32.3,
	qTerm: [34.8, 35.3],
	lookup: [36.2, 38.4],
	postFly: [36.7, 38.9],
	postGap: [0.25, 0.2],
	postDur: 0.7,
	cands: 41.6,
	// 04 점수
	idfIn: 46.7,
	idfLine: [47.2, 48.8, 49.6, 50.6],
	naive: 51.8,
	naiveIn: 52,
	// 줄: 문서 둘의 계산, 결론, 다른 변형의 숫자
	naiveLine: [52.4, 53.4, 54.8, 55.8],
	sat: 57.4,
	chartIn: 57.6,
	axes: 57.9,
	curve: 58.6,
	curveDur: 1.4,
	mark1: 60.2,
	mark3: 60.8,
	linear: 61.5,
	len: 63.4,
	curveShort: 64,
	curveLong: 64.6,
	markShort: 65.2,
	markLong: 65.8,
	lenNote: 66.6,
	// 05 순위
	rankIn: 69.4,
	colAt: [70.2, 71.2],
	sumAt: 72.2,
	sortAt: 72.8,
	sortDur: 0.8,
	first: 73.8,
	cmp1: 75.8,
	cmp2: 81.2,
	cmp2End: 83.6,
	topk: 84,
};

// side 폭: 가장 긴 코드 줄(44자)에 줄 번호 칸 · 줄 좌우 여백 · 테두리를 더한 값(약 650) + 오른쪽 여유
const SIDE_W = 664;
// 코드 창이 한 번에 보이는 줄 수. search.py 는 29줄이라 단계에 맞춰 위로 넘긴다
const CODE_ROWS = 15;
// 코드 한 글자를 치는 시간. 줄이 장면보다 먼저 다 나오도록 kit 의 기본 타이핑(motion.type)보다 빠르게 친다
const TYPE = 0.012;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 그 색을 낮춘 테두리만 보인다.
// 상태 색(green · red · yellow)과 accent 는 종류 색으로 쓰지 않고 강조될 때의 색(hot)으로만 쓴다.
//   docs:  문서 상자. 뜻이 정해지지 않은 색
//   index: inverted index (저장소)
//   query: query (입력)
//   card:  설명 상자 (scan · analyzer · 식 · 점수 표). 종류가 따로 없어 회색이다
//   cell:  줄지어 나오는 작은 칸 (01 의 token 칸, analyzer 의 token). 상태 색으로 자주 바뀌므로 회색이다
const KIND = {
	docs: "violet",
	index: "cyan",
	query: "blue",
	card: "dim",
	cell: "dim",
};
// 물러난 회색 칸: 아직 읽지 않은 token 칸 (kit 박스 규칙의 "한 단계 내린 색")
const OUT = "faint";
const boxClass = (kind) =>
	kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`;

// ── main 배치 (스테이지 px. main 왼쪽 위가 원점)
const PADC = 20; // canvas 를 main 보다 사방으로 이만큼 넓게 둔다 (가장자리 요소의 빛이 잘리지 않게)
const DOCS_Y = 18; // 문서 상자의 윗선. 윗선에 얹는 제목과 query 상자가 위로 나온다
const ROW_H = 28; // 문서 한 줄
const PANEL_GAP = 26; // 문서 상자와 아래 상자 사이
const QUERY_H = 36;
// 01: token 칸
const CELL_W = 20;
const CELL_H = 46;
const CELL_GAP = 4;
// 02: 문서 줄 안의 dl 막대 칸
const DL_CELL_W = 20;
const DL_CELL_H = 16;
const DL_CELL_GAP = 4;
const GROUP_GAP = 16; // 문서 사이에 더 두는 간격
// 02: 색인. 두 열에 나눠 쓴다
const IDX_ROWS = 10;
const IDX_GAP = 24;
const TERM_CH = 10; // term 칸의 글자 수
const POST_CH = 5; // posting 하나(D1:1 + 공백)의 글자 수
// 04: 식 · idf · tf × idf · 곡선
const FORM_Y = 16;
const FORM_H = 100;
const CARD_GAP = 28;
const CARD_LINE = 31; // 작은 글자 한 줄
const TF_MAX = 6; // 곡선의 가로축 끝
const V_MAX = 1.1; // 세로축 끝 (한계 1 위로 조금 둔다)
// 05: 점수 표. 칸의 왼쪽 자리 (글자 수)
const RANK_ROW = 28;
const RANK_COL = {
	no: 0,
	doc: 3,
	dl: 7,
	part: [14, 35],
	plus: 32,
	eq: 53,
	sum: 55,
	bar: 61,
};
const PART_CH = 16; // "1 → 0.459 → 0.43"

const px = (v) => `${Math.round(v * 100) / 100}px`;
const num = (v) => String(Math.round(v * 1000) / 1000);
// 음수 부호는 − (U+2212) 로 쓴다
const signed = (s) => s.replace("-", "−");

export function createStage(mountEl) {
	mountEl.classList.add("inv");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	// 요소 상자: 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)가 얇은 테두리 때와 같다
	const BOX = theme.box;
	const INSET = BOX.border + SP.boxPadX - BOX.grow;
	const FONT = theme.font.mono;
	const BODY = theme.size.body;
	const SMALL = theme.size.small;
	const LEAD = theme.leading;
	// 줄 배경 물들임의 세기 (코드 창의 강조 줄과 같은 토큰)
	const MARK = theme.glow.markAlpha;
	// 고정폭 글꼴의 라틴 글자 한 칸 (Fira Code 는 0.6em). 문서 · 색인 · 점수 표의 칸 자리를 이 값으로 계산한다
	const CW = SMALL * 0.6;

	// ───────── 미리 계산: 모델 ─────────

	const model = buildModel();
	const { docs, terms, cands, ranking } = model;
	const N = model.N;
	const QT = model.query.terms;
	const qIndex = new Map(QT.map((q, qi) => [q.term, qi]));
	// 01 에서 찾는 단어는 query 의 첫 term 이다 (query 상자와 tf 칸의 자리를 같이 쓴다)
	const SCAN_Q = qIndex.get(SCAN_WORD);
	const scanSteps = model.scan.steps;
	const SCAN_N = scanSteps.length;
	const maxScore = ranking[0].score;
	// 설명에 쓰는 문서들. 이름을 직접 적지 않고 model 에서 고른다
	//   MULTI: 한 term 이 여러 번 나온 문서 (tf 포화). SHORT · LONG: 그 term 이 아닌 term 하나만 한 번 나온 문서 중
	//   가장 짧은 것과 가장 긴 것 (길이 정규화). MISSED: query 의 term 이 하나도 없는 문서
	const MULTI = cands.find((c) => c.parts.some((p) => p && p.tf > 1));
	const MULTI_Q = MULTI.parts.findIndex((p) => p && p.tf > 1);
	const LEN_Q = QT.findIndex((_, qi) => qi !== MULTI_Q);
	const lenDocs = cands
		.filter(
			(c) => c.parts[LEN_Q]?.tf === 1 && c.parts.filter(Boolean).length === 1,
		)
		.sort((a, b) => a.dl - b.dl);
	const SHORT = lenDocs[0];
	const LONG = lenDocs[lenDocs.length - 1];
	const MISSED = model.missed[0];
	const NAIVE = model.naiveRanking.slice(0, 2);
	// 색인을 만들 때 "한 문서에 같은 term 이 여러 번" 을 보여 줄 문서와 term
	const DEMO = docs[MULTI.doc];
	const DEMO_TERM = QT[MULTI_Q].term;
	const DEMO_TF = MULTI.parts[MULTI_Q].tf;
	// 자막에 쓰는 횟수 말 (tf 3 → "세 번")
	const TIMES = { 2: "두", 3: "세", 4: "네", 5: "다섯" }[DEMO_TF];
	// tf 항 곡선: 문서 길이 dl 일 때 tf → tf / (tf + k1 × norm)
	const curveOf = (c) => (tf) => tfPartOf(tf, c.norm);
	const satF = curveOf(MULTI);

	// ───────── 화면 틀 ─────────

	const frame = createFrame(mountEl, {
		command: "explain inverted-index",
		title: "Inverted Index · BM25",
		side: true,
		sideWidth: SIDE_W,
		// side 는 search.py 첫 줄이 쳐지기 시작할 때 나타난다. 그 전에는 빈 상자를 그리지 않는다
		sideAt: TL.sideIn,
	});
	const main = frame.main;
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	// 장면이 바뀔 때 앞 장면의 요소가 다 사라지는 시각
	const END_SCAN = S.index + MO.exit;
	const END_QUERY = S.score + MO.exit;
	const END_SCORE = S.rank + MO.exit;
	const END_RANK = S.recap + MO.exit;

	// ───────── 미리 계산: 배치 ─────────

	// 윗선에 얹는 제목이 위로 나오는 높이와, 제목 아래로 첫 줄까지 비우는 높이
	const TITLE_UP = (SMALL * LEAD) / 2;
	const TITLE_IN = Math.ceil(TITLE_UP) + 1;
	const DOCS = {
		x: 0,
		y: DOCS_Y,
		w: W,
		h: 2 * BOX.border + TITLE_IN + N * ROW_H + SP.boxPadY,
	};
	const ROW0 = DOCS.y + BOX.border + TITLE_IN;
	const rowY = (i) => ROW0 + i * ROW_H;
	const ID_X = INSET + 1;
	const TEXT_X = ID_X + 4 * CW;
	// query 상자: 문서 상자의 윗선 오른쪽에 걸친다. 그 아래로 term 마다 tf 칸이 선다.
	// 숫자 칸이라 term 의 마지막 글자 아래에 오른쪽으로 맞춘다 (문서 상자의 오른쪽에 빈 띠가 남지 않는다)
	const QUERY_CH = 2 + QUERY.length;
	const QUERY_W = 2 * INSET + QUERY_CH * CW;
	const QUERY_W1 = 2 * INSET + (2 + SCAN_WORD.length) * CW;
	const QUERY_X = W - INSET - 1 - QUERY_W;
	const TF_X = [];
	{
		let at = 2;
		for (const q of QT) {
			TF_X.push(QUERY_X + INSET + (at + q.term.length - 0.5) * CW);
			at += q.term.length + 1;
		}
	}
	// 01 의 query 는 단어 하나라 상자가 좁다. 문서 상자의 오른쪽 끝에 붙이고 그 단어 아래에 센 횟수를 적는다
	const QUERY_X1 = W - INSET - 1 - QUERY_W1;
	const SCAN_TF_X = QUERY_X1 + INSET + (2 + SCAN_WORD.length - 0.5) * CW;
	// dl 칸: 가장 긴 문서의 끝과 query 상자 사이
	const DOC_CHARS = Math.max(...docs.map((d) => d.text.length));
	const DL_C = Math.round((TEXT_X + DOC_CHARS * CW + QUERY_X) / 2);
	// 02: dl 막대. dl 칸 오른쪽에 token 하나를 한 칸으로 그리고, avgdl 자리에 세로 점선을 긋는다
	const DL_MAX = Math.max(...docs.map((d) => d.dl));
	const DL_PITCH = DL_CELL_W + DL_CELL_GAP;
	const DL_BAR_X = W - INSET - 1 - (DL_MAX * DL_PITCH - DL_CELL_GAP);
	const AVG_X = DL_BAR_X + model.avgdl * DL_PITCH - DL_CELL_GAP / 2;
	const AVG_TEXT = `avgdl ${num(model.avgdl)}`;
	// 아래 상자 (scan · analyzer · 색인 · 점수 표가 같은 자리를 쓴다)
	const PANEL = {
		x: 0,
		y: DOCS.y + DOCS.h + PANEL_GAP,
		w: W,
		h: H - (DOCS.y + DOCS.h + PANEL_GAP),
	};
	const PANEL_TOP = PANEL.y + BOX.border + TITLE_IN;
	// 문서 i 의 k 번째 token 이 차지하는 자리
	const tokX = (i, k) => TEXT_X + docs[i].tokens[k].start * CW;
	const tokW = (i, k) => docs[i].tokens[k].term.length * CW;
	const tokCenter = (i, k) => [
		tokX(i, k) + tokW(i, k) / 2,
		rowY(i) + ROW_H / 2,
	];

	// 01: token 칸. 문서마다 묶어서 한 줄에 놓는다
	const docStart = [];
	{
		let acc = 0;
		for (const d of docs) {
			docStart.push(acc);
			acc += d.dl;
		}
	}
	const METER_W =
		SCAN_N * CELL_W +
		(SCAN_N - N) * CELL_GAP +
		(N - 1) * (CELL_GAP + GROUP_GAP);
	const METER_X = (W - METER_W) / 2;
	const METER_Y = PANEL.y + 133;
	const cellX = (g) =>
		METER_X + g * (CELL_W + CELL_GAP) + scanSteps[g].doc * GROUP_GAP;
	const STAT_Y = PANEL.y + 26;
	const STAT_X = (j) => INSET + 3 + (j * (W - 2 * INSET)) / 3;
	const SCAN_NOTE_Y = PANEL.y + 247;

	// 02: analyzer 상자 안의 줄
	const ANA_X = INSET + 3;
	const ANA_Y = [PANEL.y + 36, PANEL.y + 86, PANEL.y + 140];
	const ANA_NOTE_Y = PANEL.y + 227;
	const COUNT_LINE = 36;
	const COUNTS = {
		x: W - INSET - 1 - 262,
		y: PANEL.y + 34,
		w: 262,
		h: 2 * BOX.border + TITLE_IN + DEMO.counts.length * COUNT_LINE + SP.boxPadY,
	};

	// 02 · 03: 색인의 줄. term 을 사전순으로 두 열에 놓는다
	const IDX_COL_W = (W - 2 * (INSET + 1) - IDX_GAP) / 2;
	const IDX_ROW = (H - BOX.border - 8 - PANEL_TOP) / IDX_ROWS;
	const idxPos = (row) => ({
		x: INSET + 1 + Math.floor(row / IDX_ROWS) * (IDX_COL_W + IDX_GAP),
		y: PANEL_TOP + (row % IDX_ROWS) * IDX_ROW,
	});
	// term 의 k 번째 posting 의 가운데
	const slotCenter = (row, k) => {
		const p = idxPos(row);
		return [p.x + (TERM_CH + POST_CH * k + 2) * CW, p.y + IDX_ROW / 2];
	};

	// 04: 상자 넷
	const FORM = { x: 0, y: FORM_Y, w: W, h: FORM_H };
	const CARD_H = 2 * BOX.border + TITLE_IN + 4 * CARD_LINE + SP.boxPadY;
	const CARD_W = (W - 24) / 2;
	const IDF = { x: 0, y: FORM.y + FORM.h + CARD_GAP, w: CARD_W, h: CARD_H };
	const NAIVE_BOX = { x: CARD_W + 24, y: IDF.y, w: CARD_W, h: CARD_H };
	const CHART = {
		x: 0,
		y: IDF.y + CARD_H + CARD_GAP,
		w: W,
		h: H - (IDF.y + CARD_H + CARD_GAP),
	};
	// 곡선을 그리는 자리. 오른쪽에는 곡선 이름표와 읽은 값이 온다
	const PLOT = {
		x0: 78,
		x1: 520,
		y0: CHART.y + CHART.h - 52,
		y1: CHART.y + 32,
	};
	const plotX = (tf) => PLOT.x0 + (tf / TF_MAX) * (PLOT.x1 - PLOT.x0);
	const plotY = (v) => PLOT.y0 - (v / V_MAX) * (PLOT.y0 - PLOT.y1);
	const READ_X = 694;

	// 05: 점수 표
	const RANK_X = INSET + 3;
	const RANK_HEAD_Y = PANEL.y + BOX.border + 15;
	const RANK_Y0 = RANK_HEAD_Y + RANK_ROW;
	const RANK_NOTE_Y = RANK_Y0 + cands.length * RANK_ROW + 8;
	const BAR_X = RANK_COL.bar * CW;
	const BAR_W = W - 2 * RANK_X - BAR_X;

	// ───────── 미리 계산: 시각 ─────────

	// 01: g 번째 token 을 비교하기 시작하는 시각
	const scanAt = (g) => TL.scanStart + g * TL.scanStep;
	const SCAN_END = scanAt(SCAN_N);
	const SCAN_DONE = SCAN_END + 0.15;
	// 문서마다 처음 일치한 시각
	const hitOf = new Map();
	scanSteps.forEach((s, g) => {
		if (!s.match || hitOf.has(s.doc)) return;
		const hit = model.scan.hits.find((h) => h.doc === s.doc);
		hitOf.set(s.doc, { tf: hit.tf, at: scanAt(g) });
	});
	const hitTimes = [...hitOf.values()].map((h) => h.at);
	// 문서 i 를 다 읽은 시각. 못 찾은 문서는 이때 0 을 적는다
	const docReadAt = docs.map((d, i) => scanAt(docStart[i] + d.dl));
	function scanState(t) {
		const g =
			t < TL.scanStart
				? -1
				: Math.min(SCAN_N, Math.floor((t - TL.scanStart) / TL.scanStep + 1e-9));
		const cur = g >= 0 && g < SCAN_N ? g : -1;
		return {
			cur,
			// 읽은 token 수 (지금 비교하는 것 포함)
			read: clamp(g + 1, 0, SCAN_N),
			docsRead: cur >= 0 ? scanSteps[cur].doc + 1 : g >= SCAN_N ? N : 0,
			found: countUntil(hitTimes, t),
			done: t >= SCAN_DONE,
		};
	}
	function countUntil(times, t) {
		let n = 0;
		while (n < times.length && times[n] <= t) n++;
		return n;
	}

	// 02: 문서를 소문자로 바꾸고 나누는 시각
	const lowerAt = docs.map((_, i) => TL.lower + i * TL.lowerGap);
	const splitAt = lowerAt.map((at) => at + 0.2);
	const dlAt = lowerAt.map((at) => at + 0.35);
	// 모든 문서의 dl 이 나온 뒤 평균 선을 긋는다
	const AVG_AT = dlAt[N - 1] + 0.3;
	// token 이 색인의 제 posting 자리로 날아간다. 같은 term 의 token 은 같이 떠나 한 posting 이 된다
	const flights = [];
	const landOf = new Map(); // "term#doc" → posting 이 적히는 시각
	docs.forEach((d, i) => {
		const slow = i < 2;
		const gap = slow ? 0.06 : 0.03;
		const dur = slow ? 0.75 : 0.55;
		const order = new Map(d.counts.map((c, n) => [c.term, n]));
		d.tokens.forEach((tok, k) => {
			const entry = model.termOf.get(tok.term);
			const slot = entry.postings.findIndex((p) => p.doc === d.id);
			const dep = TL.docAt[i] + 0.15 + order.get(tok.term) * gap;
			flights.push({
				from: tokCenter(i, k),
				to: slotCenter(entry.row, slot),
				dep,
				land: dep + dur,
			});
			landOf.set(`${tok.term}#${d.id}`, dep + dur);
		});
	});
	const docEnd = docs.map((d) =>
		Math.max(...d.counts.map((c) => landOf.get(`${c.term}#${d.id}`))),
	);
	const IDX_DONE = Math.max(...docEnd);
	// term 마다 posting 이 적히는 시각 (문서 순서)
	const landsOf = (e) =>
		e.postings.map((p) => landOf.get(`${e.term}#${p.doc}`));
	const termTimes = terms.map((e) => landsOf(e)[0]).sort((a, b) => a - b);
	const postTimes = terms.flatMap(landsOf).sort((a, b) => a - b);
	// 한 문서에 여러 번 나온 term 의 posting (tf 가 1 보다 크다) 이 적힌 뒤 다음 문서로 넘어가기 전까지
	const DEMO_LAND = landOf.get(`${DEMO_TERM}#${DEMO.id}`);
	const DEMO_OFF = TL.docAt[DEMO.id + 1];

	// 03: query 의 term 마다 postings 를 읽어 문서의 tf 칸으로 보낸다
	const lookups = QT.map((q, qi) => {
		const row = model.termOf.get(q.term).row;
		return q.postings.map((p, k) => {
			const dep = TL.postFly[qi] + k * TL.postGap[qi];
			return {
				doc: p.doc,
				tf: p.tf,
				from: slotCenter(row, k),
				to: [TF_X[qi], rowY(p.doc) + ROW_H / 2],
				dep,
				land: dep + TL.postDur,
			};
		});
	});
	const POST_END = lookups.map((list) => list[list.length - 1].land);
	const readTimes = lookups
		.flat()
		.map((f) => f.dep)
		.sort((a, b) => a - b);
	const tfLand = lookups.map(
		(list) => new Map(list.map((f) => [f.doc, { tf: f.tf, at: f.land }])),
	);

	// 05: 견주는 두 줄. cells 는 그 줄에서 yellow 로 켜는 칸이다 (all: 칸 전체, tp: tf 항, dl: 문서 길이)
	const COMPARE = [
		{
			from: TL.cmp1,
			to: TL.cmp2,
			rows: new Map([
				[SHORT.doc, { [LEN_Q]: "all" }],
				[MULTI.doc, { [MULTI_Q]: "all" }],
			]),
		},
		{
			from: TL.cmp2,
			to: TL.cmp2End,
			rows: new Map([
				[LONG.doc, { [LEN_Q]: "tp", dl: true }],
				[SHORT.doc, { [LEN_Q]: "tp", dl: true }],
			]),
		},
	];
	const compareAt = (t) => COMPARE.find((c) => t >= c.from && t < c.to) ?? null;

	// start 에 켜져 end 에 꺼지는 강조의 세기 0..1 (양 끝에서 fade 초 동안 바뀐다)
	function nowK(t, start, end, fade = 0.2) {
		if (t < start || t >= end) return 0;
		return Math.min(
			tween(t, start, fade),
			1 - tween(t, end - fade, fade, ease.inCubic),
		);
	}
	const glowText = (el, color, k) =>
		put(el, "textShadow", glowShadow(color, "sm", k));

	// ───────── DOM: main ─────────

	const place = (el, r) => {
		Object.assign(el.style, {
			left: px(r.x),
			top: px(r.y),
			width: px(r.w),
			height: px(r.h),
		});
		return el;
	};
	const at = (el, x, y) => {
		el.style.left = px(x);
		el.style.top = px(y);
		return el;
	};

	// ── 문서 상자: 01 ~ 03 과 05 에 보인다
	const docsLayer = node(main, "div", "inv-layer");
	const docsBox = place(
		node(docsLayer, "div", `${boxClass(KIND.docs)} inv-box`),
		DOCS,
	);
	const docsTitle = node(docsBox, "div", "xk-pane-title");
	node(docsTitle, "span", null, `docs · 가상의 로그 ${N}줄`);
	// dl 은 02 에서 문서를 token 으로 나눈 뒤부터 쓴다
	const docsTitleDl = node(docsTitle, "span", null, " · dl = 문서의 token 수");
	const dlHead = node(docsBox, "div", "xk-pane-title inv-dl-head", "dl");
	dlHead.style.left = px(DL_C - DOCS.x - BOX.border - CW - SP.gap);
	const avgHead = node(docsBox, "div", "xk-pane-title", AVG_TEXT);
	avgHead.style.left = px(
		AVG_X - DOCS.x - BOX.border - (AVG_TEXT.length / 2) * CW - SP.gap,
	);
	const docEls = docs.map((d, i) => {
		const row = node(docsLayer, "div", "inv-doc");
		const left = DOCS.x + BOX.border;
		Object.assign(row.style, {
			left: px(left),
			top: px(rowY(i)),
			width: px(DOCS.w - 2 * BOX.border),
			height: px(ROW_H),
			lineHeight: px(ROW_H),
		});
		const cell = (x, cls, text) => {
			const el = node(row, "span", `inv-cell${cls ? ` ${cls}` : ""}`, text);
			el.style.left = px(x - left);
			return el;
		};
		const id = cell(ID_X, null, d.name);
		const text = cell(TEXT_X);
		const toks = d.tokens.map((tok, k) => {
			if (k > 0) text.append(" ");
			return node(text, "span", null, tok.raw);
		});
		// 숫자의 오른쪽 끝을 윗선의 "dl" 글자 끝에 맞춘다
		const dl = cell(DL_C - 2 * CW, "inv-right", String(d.dl));
		dl.style.width = px(3 * CW);
		const tf = QT.map((_, qi) => {
			const el = cell(TF_X[qi] - 2 * CW, "inv-center inv-b");
			el.style.width = px(4 * CW);
			return el;
		});
		// 01: scan 이 이 문서에서 센 횟수. 찾은 문서만 굵게 적는다
		const scan = cell(
			SCAN_TF_X - 2 * CW,
			`inv-center${hitOf.has(d.id) ? " inv-b" : ""}`,
		);
		scan.style.width = px(4 * CW);
		return { row, id, toks, dl, tf, scan };
	});

	// ── query 상자
	const queryBox = node(main, "div", `${boxClass(KIND.query)} inv-query`);
	Object.assign(queryBox.style, {
		left: px(QUERY_X),
		top: px(DOCS.y + BOX.border / 2 - QUERY_H / 2),
		height: px(QUERY_H),
	});
	node(queryBox, "span", "inv-q-sign", "❯");
	const qTermEls = QT.map((q, qi) =>
		node(queryBox, "span", "inv-q-term", `${qi > 0 ? " " : ""}${q.term}`),
	);

	// ── 01: scan 상자. token 칸은 canvas 에 그린다
	const scanLayer = node(main, "div", "inv-layer");
	const scanBox = place(
		node(scanLayer, "div", `${boxClass(KIND.card)} inv-box`),
		PANEL,
	);
	node(scanBox, "div", "xk-pane-title", "scan · 색인 없이 찾기");
	const statEls = ["읽은 문서", "읽은 token", "찾은 문서"].map((label, j) => {
		const el = at(node(scanLayer, "div", "inv-stat"), STAT_X(j), STAT_Y);
		node(el, "div", "inv-stat-label", label);
		const value = node(el, "div", "inv-stat-value");
		return {
			num: node(value, "span", "inv-stat-num"),
			of: node(value, "span", "inv-stat-of"),
		};
	});
	const scanNote = at(node(scanLayer, "div", "inv-note"), ANA_X, SCAN_NOTE_Y);
	node(scanNote, "span", "inv-red", "✗ ");
	scanNote.append("query 마다 모든 문서를 처음부터 끝까지 읽는다");

	// ── 02: analyzer 상자. 문서 하나(DEMO)를 원문 → 소문자 → token → term 별 횟수로 보인다
	const anaLayer = node(main, "div", "inv-layer");
	const anaBox = place(
		node(anaLayer, "div", `${boxClass(KIND.card)} inv-box`),
		PANEL,
	);
	node(
		anaBox,
		"div",
		"xk-pane-title",
		`analyzer · 문서를 token 으로 (${DEMO.name} 의 예)`,
	);
	const anaRows = ["원문", "소문자", "token"].map((label, j) => {
		const el = at(node(anaLayer, "div", "inv-ana-row"), ANA_X, ANA_Y[j]);
		node(el, "span", "inv-ana-label", label);
		return { el, body: node(el, "span", j < 2 ? "inv-ana-text" : null) };
	});
	// 소문자로 바뀌는 글자만 span 으로 감싼다
	const caseHtml = (text, lower) =>
		[...text]
			.map((ch) => {
				const low = ch.toLowerCase();
				return low === ch
					? escapeHtml(ch)
					: `<span class="inv-ch">${escapeHtml(lower ? low : ch)}</span>`;
			})
			.join("");
	anaRows[0].body.innerHTML = caseHtml(DEMO.text, false);
	anaRows[1].body.innerHTML = caseHtml(DEMO.text, true);
	const anaChanged = [...anaRows[1].body.querySelectorAll(".inv-ch")];
	const chipEls = DEMO.tokens.map((tok) =>
		node(anaRows[2].body, "span", `${boxClass(KIND.cell)} inv-chip`, tok.term),
	);
	const anaDl = node(anaRows[2].body, "span", "inv-ana-dl");
	node(anaDl, "span", "inv-dim", "dl = ");
	anaDl.append(String(DEMO.dl));
	const countBox = place(
		node(anaLayer, "div", `${boxClass(KIND.card)} inv-box inv-counts`),
		COUNTS,
	);
	node(countBox, "div", "xk-pane-title", "term 별 횟수 tf");
	const countEls = DEMO.counts.map((c) => {
		const el = node(countBox, "div", "inv-count");
		el.style.height = px(COUNT_LINE);
		node(el, "span", null, c.term);
		node(el, "span", "inv-b", String(c.tf));
		return el;
	});
	const anaNotes = [
		"단순화: 소문자로 바꾸고 공백으로만 나눈다. 구두점 · 어간 · stop word 는 다루지 않는다.",
		`이 ${N}줄은 Lucene 10.6.0 의 StandardAnalyzer 로 나눠도 같은 token 이 나온다.`,
	].map((text, j) =>
		at(
			node(anaLayer, "div", "inv-note-small", text),
			ANA_X,
			ANA_NOTE_Y + j * CARD_LINE,
		),
	);

	// ── 02 · 03: 색인 상자
	const idxLayer = node(main, "div", "inv-layer");
	const idxBox = place(
		node(idxLayer, "div", `${boxClass(KIND.index)} inv-box`),
		PANEL,
	);
	node(
		idxBox,
		"div",
		"xk-pane-title",
		"inverted index · term → postings (문서:tf) · n = 문서 수",
	);
	// 줄의 바탕(강조할 때 물든다)은 글자보다 좌우로 이만큼 넓다
	const ROW_PAD = 6;
	const termEls = terms.map((e) => {
		const p = idxPos(e.row);
		const row = node(idxLayer, "div", "inv-term");
		Object.assign(row.style, {
			left: px(p.x - ROW_PAD),
			top: px(p.y),
			width: px(IDX_COL_W + 2 * ROW_PAD),
			height: px(IDX_ROW),
			lineHeight: px(IDX_ROW),
		});
		const name = node(row, "span", "inv-cell", e.term);
		name.style.left = px(ROW_PAD);
		const posts = e.postings.map((post, k) => {
			const el = node(
				row,
				"span",
				"inv-cell",
				`${docName(post.doc)}:${post.tf}`,
			);
			el.style.left = px(ROW_PAD + (TERM_CH + POST_CH * k) * CW);
			return el;
		});
		const count = node(row, "span", "inv-cell inv-term-n");
		count.style.right = px(ROW_PAD);
		return { e, row, name, posts, count, lands: landsOf(e) };
	});

	// ── 04: 식
	const formBox = place(
		node(main, "div", `${boxClass(KIND.card)} inv-box inv-card`),
		FORM,
	);
	node(
		formBox,
		"div",
		"xk-pane-title",
		`BM25 · Lucene 10.6.0 BM25Similarity · 기본값 k1 = ${K1}, b = ${B}`,
	);
	const formLine = node(formBox, "div", "inv-formula");
	formLine.append("score(doc) = Σ ");
	const fIdf = node(formLine, "span", null, "idf(t)");
	formLine.append(" × ");
	const fTf = node(formLine, "span");
	fTf.append("tf / (tf + k1 × ");
	const fNorm = node(fTf, "span", null, "(1 − b + b × dl / avgdl)");
	fTf.append(")");
	node(
		formBox,
		"div",
		"inv-card-note",
		"t 는 query 의 term 이다. Elasticsearch 9.5 는 여기에 (k1 + 1) 을 더 곱한다. 순위는 같다.",
	);

	// ── 04: idf
	const idfBox = place(
		node(main, "div", `${boxClass(KIND.card)} inv-box inv-card`),
		IDF,
	);
	node(
		idfBox,
		"div",
		"xk-pane-title",
		`idf · N = ${N}, n = term 이 나온 문서 수`,
	);
	const cardLine = (box) => {
		const el = node(box, "div", "inv-line");
		el.style.height = px(CARD_LINE);
		el.style.lineHeight = px(CARD_LINE);
		return el;
	};
	const TERM_PAD = Math.max(...QT.map((q) => q.term.length)) + 2;
	const idfLines = [cardLine(idfBox)];
	idfLines[0].textContent = "idf = ln(1 + (N − n + 0.5) / (n + 0.5))";
	const idfValues = QT.map((q) => {
		const el = cardLine(idfBox);
		idfLines.push(el);
		el.append(q.term.padEnd(TERM_PAD));
		node(el, "span", "inv-dim", `n=${q.n}  `);
		el.append(`ln(1 + ${q.num}/${q.den}) = `);
		return node(el, "span", "inv-b", f3(q.idf));
	});
	// ln 안에 1 을 더하지 않는 원래 식 (Robertson & Zaragoza 2009 식 3.3) 은 n 이 N 의 절반을 넘으면 음수다
	const NEG = QT.find((q) => q.idfClassic < 0);
	{
		const el = cardLine(idfBox);
		idfLines.push(el);
		el.classList.add("inv-dim");
		el.append(`1 을 더하지 않으면 ${NEG.term} 는 `);
		node(el, "span", "inv-red", signed(f2(NEG.idfClassic)));
		el.append(" (음수)");
	}

	// ── 04: tf × idf 를 그대로 더하면. 왼쪽 상자의 idf 를 그대로 쓰고 위 식에서 포화와 길이 정규화만 뺀 경우다.
	// TF-IDF 는 변형이 많아 순서가 변형마다 다르므로, 다른 idf(ln(N/n))로 계산한 같은 두 문서의 값도 적는다
	const naiveBox = place(
		node(main, "div", `${boxClass(KIND.card)} inv-box inv-card`),
		NAIVE_BOX,
	);
	node(
		naiveBox,
		"div",
		"xk-pane-title",
		"위 idf 그대로, 포화 · 길이 정규화만 빼면",
	);
	const naiveLines = [];
	for (const c of NAIVE) {
		const el = cardLine(naiveBox);
		el.classList.add("inv-split");
		naiveLines.push(el);
		const parts = c.parts
			.map((p, qi) => (p ? { ...p, q: QT[qi] } : null))
			.filter(Boolean);
		const what =
			parts.length === 1
				? `${parts[0].q.term} ${parts[0].tf}번`
				: `${parts.length === 2 ? "둘" : "모두"} 다 ${parts[0].tf}번`;
		const left = node(el, "span");
		left.append(`${c.name}  `);
		node(left, "span", "inv-dim", what);
		const right = node(el, "span");
		right.append(
			`${parts
				.map((p) => (p.tf === 1 ? f3(p.q.idf) : `${p.tf} × ${f3(p.q.idf)}`))
				.join(" + ")} = `,
		);
		node(right, "span", "inv-b", f2(c.naive));
	}
	{
		const el = cardLine(naiveBox);
		naiveLines.push(el);
		node(el, "span", "inv-red", "✗ ");
		el.append(`${QT[MULTI_Q].term} 만 많은 ${NAIVE[0].name} 가 1등 `);
		node(el, "span", "inv-dim", "(변형마다 다르다)");
	}
	{
		const [a, b] = NAIVE.slice().sort((x, y) => y.naivePlain - x.naivePlain);
		const el = cardLine(naiveBox);
		el.classList.add("inv-dim");
		naiveLines.push(el);
		el.textContent = `idf 가 ln(N/n) 이면 ${a.name} ${f2(a.naivePlain)} > ${b.name} ${f2(b.naivePlain)}`;
	}

	// ── 04: tf 항의 곡선. 곡선은 canvas 에 그리고 읽은 값은 오른쪽에 적는다
	const chartBox = place(
		node(main, "div", `${boxClass(KIND.card)} inv-box inv-card`),
		CHART,
	);
	node(
		chartBox,
		"div",
		"xk-pane-title",
		"tf 항 = tf / (tf + k1 × norm) · norm = 1 − b + b × dl / avgdl",
	);
	const readEl = node(chartBox, "div", "inv-read");
	readEl.style.left = px(READ_X - CHART.x - BOX.border);
	const readLine = (cls) => {
		const el = cardLine(readEl);
		if (cls) el.classList.add(cls);
		return el;
	};
	const readLines = [];
	{
		// 포화: 한 문서에서 tf 가 1 일 때와 DEMO_TF 일 때
		let el = readLine("inv-dim");
		el.textContent = `${MULTI.name} 의 ${DEMO_TERM} · dl ${MULTI.dl}`;
		readLines.push({ el, at: TL.curve });
		el = readLine();
		el.append("tf 1 → ");
		node(el, "span", "inv-b", f3(satF(1)));
		readLines.push({ el, at: TL.mark1 });
		el = readLine();
		el.append(`tf ${DEMO_TF} → `);
		node(el, "span", "inv-b", f3(satF(DEMO_TF)));
		const times = node(
			el,
			"span",
			"inv-accent",
			`  ${DEMO_TF}배가 아니라 ${(satF(DEMO_TF) / satF(1)).toFixed(1)}배`,
		);
		readLines.push({ el, at: TL.mark3, extra: times, extraAt: TL.linear });
		el = readLine("inv-dim");
		el.textContent = "tf 가 커져도 1 을 넘지 않는다";
		readLines.push({ el, at: TL.linear + 0.6 });
		// 길이: tf 는 같고 문서 길이만 다른 두 문서
		el = readLine("inv-dim");
		el.textContent = `tf 가 같아도 (${QT[LEN_Q].term} 1번)`;
		readLines.push({ el, at: TL.len + 0.2 });
		const dlPad = Math.max(String(SHORT.dl).length, String(LONG.dl).length);
		for (const [c, when] of [
			[SHORT, TL.markShort],
			[LONG, TL.markLong],
		]) {
			el = readLine();
			el.append(`${c.name} · dl ${String(c.dl).padEnd(dlPad)} → `);
			node(el, "span", "inv-b", f3(c.parts[LEN_Q].tfPart));
			readLines.push({ el, at: when });
		}
		el = readLine("inv-dim");
		el.textContent = `avgdl ${num(model.avgdl)} 보다 길면 낮아진다`;
		readLines.push({ el, at: TL.lenNote });
	}

	// ── 05: 점수 표
	const rankLayer = node(main, "div", "inv-layer");
	const rankBox = place(
		node(rankLayer, "div", `${boxClass(KIND.card)} inv-box`),
		PANEL,
	);
	node(rankBox, "div", "xk-pane-title", `BM25 점수 · search("${QUERY}")`);
	const rankRow = (y, cls) => {
		const row = node(rankLayer, "div", `inv-rank-row${cls ? ` ${cls}` : ""}`);
		Object.assign(row.style, {
			left: px(RANK_X - ROW_PAD),
			top: px(y),
			width: px(W - 2 * (RANK_X - ROW_PAD)),
			height: px(RANK_ROW),
			lineHeight: px(RANK_ROW),
		});
		return row;
	};
	const rankCell = (row, ch, cls, text) => {
		const el = node(row, "span", `inv-cell${cls ? ` ${cls}` : ""}`, text);
		el.style.left = px(ROW_PAD + ch * CW);
		return el;
	};
	const rankHead = rankRow(RANK_HEAD_Y, "inv-dim");
	rankCell(rankHead, RANK_COL.doc, null, "doc");
	rankCell(rankHead, RANK_COL.dl, null, "dl");
	const headParts = QT.map((q, qi) =>
		rankCell(rankHead, RANK_COL.part[qi], null, `${q.term} idf ${f3(q.idf)}`),
	);
	const headSum = rankCell(rankHead, RANK_COL.sum, null, "score");
	const headTop = rankCell(rankHead, RANK_COL.bar, "inv-green", `top ${TOP_K}`);
	const rankEls = cands.map((c) => {
		const row = rankRow(RANK_Y0);
		// 순위 숫자. top-k 는 기호 없이 green · 구분선 · 머리의 "top k" 로 표시한다
		const no = rankCell(row, RANK_COL.no, null, String(c.rank).padStart(2));
		rankCell(row, RANK_COL.doc, null, c.name);
		const dl = rankCell(row, RANK_COL.dl, "inv-right", String(c.dl));
		dl.style.width = px(2 * CW);
		const parts = c.parts.map((p, qi) => {
			const el = rankCell(row, RANK_COL.part[qi]);
			if (!p) {
				// 이 term 이 없는 문서
				el.classList.add("inv-center", "inv-faint");
				el.style.width = px(PART_CH * CW);
				el.textContent = "–";
				return { el };
			}
			const tf = node(el, "span", null, String(p.tf));
			node(el, "span", "inv-dim", " → ");
			const tp = node(el, "span", null, f3(p.tfPart));
			node(el, "span", "inv-dim", " → ");
			const score = node(el, "span", "inv-b", f2(p.score));
			return { el, tf, tp, score };
		});
		const both = c.parts.every(Boolean);
		const plus = rankCell(row, RANK_COL.plus, "inv-dim", both ? "+" : "");
		const eq = rankCell(row, RANK_COL.eq, "inv-dim", "=");
		const sum = rankCell(row, RANK_COL.sum, "inv-b", f2(c.score));
		const bar = node(row, "div", "inv-bar");
		bar.style.left = px(ROW_PAD + BAR_X);
		return { c, row, no, dl, parts, plus, eq, sum, bar };
	});
	// top-k 아래의 구분선
	const rankCut = node(rankLayer, "div", "inv-cut");
	Object.assign(rankCut.style, {
		left: px(RANK_X),
		top: px(RANK_Y0 + TOP_K * RANK_ROW),
		width: px(W - 2 * RANK_X),
	});
	const rankNotes = [
		"칸: tf → tf 항 = tf / (tf + k1 × norm) → tf 항 × idf",
		`같은 ${N}줄을 Lucene 10.6.0 (BM25Similarity) 으로 색인해 검색한 순위 · 점수와 같다`,
	].map((text, j) =>
		at(
			node(rankLayer, "div", "inv-note-small", text),
			RANK_X,
			RANK_NOTE_Y + j * RANK_ROW,
		),
	);

	// ── canvas: 01 의 비교 커서와 token 칸, token 밑줄, 날아가는 점, 04 의 곡선
	const paint = setupCanvas(main, {
		x: -PADC,
		y: -PADC,
		width: W + PADC * 2,
		height: H + PADC * 2,
		className: "inv-canvas",
	});
	const ctx = paint.ctx;

	// ── 06: 정리. 한 줄씩이고, 가장 긴 줄이 main 폭에 닿도록 묶음 전체를 키운다 (ready 때 잰다)
	const RECAP = [
		{
			title: "inverted index + BM25",
			mark: "+",
			tone: "good",
			items: [
				`query 의 term 이 가리키는 postings 만 읽는다 (이 예시: ${model.postingsCount}개 중 ${model.query.postingsRead}개)`,
				"드문 term 일수록, 많이 나올수록(포화), 짧은 문서일수록 점수가 높다",
				`Lucene · Elasticsearch 의 기본 similarity 다 (k1 = ${K1}, b = ${B})`,
			],
		},
		{
			title: "한계",
			mark: "−",
			tone: "bad",
			items: [
				`단어가 다르면 못 찾는다: ${SCAN_WORD} 과 timed out (${MISSED.name})`,
				"token 이 글자까지 같아야 한다. 소문자로 안 바꾸면 Timeout 도 못 찾는다",
			],
		},
		{
			title: "vector 검색과 함께 (hybrid)",
			mark: "·",
			tone: "use",
			items: [
				"vector 검색은 embedding 이 가까운 문서를 찾는다. 단어가 안 겹쳐도 된다",
				"hybrid 검색은 두 순위를 합친다. 예: RRF(Reciprocal Rank Fusion)",
			],
		},
	];
	const recapEl = node(main, "div", "inv-recap");
	const RECAP_LEAD = 1.5;
	recapEl.style.setProperty("--inv-recap-lead", String(RECAP_LEAD));
	const recapItems = [];
	const recapMarks = [];
	// i 번째 정리 줄(제목 포함)이 나타나는 시각과 그 줄의 기호가 빛나는 시각
	const recapAt = (i) => END_RANK + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	for (const group of RECAP) {
		recapItems.push(node(recapEl, "div", "inv-recap-title", group.title));
		for (const text of group.items) {
			const item = node(
				recapEl,
				"div",
				`inv-recap-item inv-recap-${group.tone}`,
			);
			const mark = node(item, "span", "inv-recap-mark", group.mark);
			node(item, "span", "inv-recap-text", text);
			recapMarks.push({ el: mark, tone: group.tone, index: recapItems.length });
			recapItems.push(item);
		}
	}
	const nRecapItems = recapMarks.length;
	const recapFixed =
		RECAP.length * BODY * LEAD + nRecapItems * BODY * RECAP_LEAD;
	const recapGaps = nRecapItems + 2.5 * (RECAP.length - 1);
	function layoutRecap() {
		let natural = 0;
		for (const m of recapMarks) {
			natural = Math.max(natural, m.el.parentNode.offsetWidth);
		}
		const MIN_GAP = 12;
		const k = Math.max(
			1,
			Math.min(
				W / Math.max(1, natural),
				theme.size.caption / BODY,
				H / (recapFixed + recapGaps * MIN_GAP),
			),
		);
		const gap = (H / k - recapFixed) / recapGaps;
		put(recapEl, "width", px(W / k));
		put(recapEl, "height", px(H / k));
		put(recapEl, "scale", num(k));
		put(recapEl, "--inv-recap-gap", px(gap));
		put(recapEl, "--inv-recap-group-gap", px(gap * 2.5));
	}
	layoutRecap();

	// ───────── DOM: side ─────────

	// 위: search.py. 아래: 실행 결과 로그. 로그는 항목 단위로 밀어내므로 항목 LOG_ROWS 개가 꼭 드는 높이로 정하고,
	// 코드 창은 side 의 나머지를 kit fit 으로 채운다 (CODE_ROWS 줄)
	const LOG_ROWS = 5;
	const LOG_ENTRY_H = SP.gap + 2 * SMALL * theme.leadingCode;
	const LOG_H =
		SP.border + TITLE_UP + SP.border + SP.panePad + LOG_ROWS * LOG_ENTRY_H;
	const sideBox = frame.layout.side;
	const code = createCodePane(frame.side, {
		filename: `search.py · DOCS = 문서 ${N}줄`,
		lang: "python",
		lines: CODE,
		maxLines: CODE_ROWS,
		fit: {
			width: sideBox.w - 2 * SP.border,
			height: sideBox.h - 2 * SP.border - LOG_H,
		},
	});
	const log = createLog(frame.side, { title: "실행 결과" });

	// 코드 줄이 쳐지는 시각: 장면이 그 코드를 쓰기 전에 묶음째로 나온다 (scan · 색인 만들기 · search · bm25)
	const CODE_GROUPS = [
		[0, LINE.docs, TL.sideIn],
		[LINE.docs, LINE.indexAppend + 1, S.index + 0.2],
		[LINE.indexAppend + 1, LINE.params, S.query + 0.2],
		[LINE.params, CODE.length, S.score + 0.2],
	];
	const codeEvents = [];
	for (const [from, to, start] of CODE_GROUPS) {
		let clock = start;
		for (let i = from; i < to; i++) {
			const dur = Math.max(1, [...CODE[i]].length) * TYPE;
			codeEvents.push({ start: clock, end: clock + dur });
			clock += dur + 0.05;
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
	// 창이 보여 주는 첫 줄. search 를 칠 때와 bm25 를 칠 때, 그 묶음의 끝 줄이 창의 맨 아래에 오도록 넘긴다
	const SCROLL = [0, LINE.params - CODE_ROWS, CODE.length - CODE_ROWS];
	function scrollAt(t) {
		const a = tween(t, S.query, MO.move, ease.inOutCubic);
		const b = tween(t, S.score, MO.move, ease.inOutCubic);
		return lerp(SCROLL[0], SCROLL[1], a) + (SCROLL[2] - SCROLL[1]) * b;
	}
	// 강조 줄 시각표 [시각, 줄]. null 은 강조 없음. 시각 순서대로
	const CODE_MARKS = [
		[codeEvents[LINE.docs - 1].end, LINE.scanCount],
		[S.index, null],
		[codeEvents[LINE.indexAppend].end, LINE.docs],
		[TL.docAt[0], [LINE.indexAppend - 1, LINE.indexAppend]],
		[S.query, null],
		[codeEvents[LINE.params - 1].end, LINE.querySplit],
		[TL.lookup[0], LINE.lookup],
		[TL.lookup[1], LINE.lookup],
		[S.score, null],
		[codeEvents[CODE.length - 1].end, LINE.idf],
		[TL.naive, null],
		[TL.sat, LINE.score],
		[TL.len, LINE.norm],
		[S.rank, null],
		[TL.colAt[0], LINE.add],
		[TL.sortAt, LINE.sort],
		[S.recap, null],
	];
	const codeLineAt = CODE_MARKS.filter(([, l]) => l != null).map(([at]) => at);
	function highlightAt(t) {
		let line = null;
		for (const [at, l] of CODE_MARKS) if (t >= at) line = l;
		return line;
	}

	const names = (list) => list.map((x) => docName(x.doc)).join(" · ");
	const postText = (q) =>
		q.postings.map((p) => `${docName(p.doc)}:${p.tf}`).join(" · ");
	const picked = ranking.filter((c) => c.picked);
	const LOG = [
		{
			t: SCAN_DONE + 0.1,
			title: `scan("${SCAN_WORD}")`,
			detail: `token ${SCAN_N}개 읽음 → ${names(model.scan.hits)}`,
			// 전부 읽은 비용은 상태 줄 · 자막과 같은 red 다
			tone: "bad",
		},
		{
			t: dlAt[N - 1] + 0.3,
			title: "analyzer: 소문자 + 공백 분리",
			detail: `문서 ${N}개 → token ${model.totalTokens}개 · avgdl ${model.avgdl}`,
		},
		{
			t: IDX_DONE + 0.2,
			title: "index",
			detail: `term ${terms.length}개 · postings ${model.postingsCount}개`,
			tone: "cyan",
		},
		...QT.map((q, qi) => ({
			t: POST_END[qi] + 0.1,
			title: `index["${q.term}"]`,
			detail: postText(q),
			tone: "cyan",
		})),
		{
			t: TL.cands + 0.2,
			title: `후보 ${cands.length}개 · postings ${model.query.postingsRead}/${model.postingsCount} 읽음`,
			detail: `${names(model.missed.map((d) => ({ doc: d.id })))} 에는 어느 term 도 없다`,
			tone: "warn",
		},
		{
			t: TL.idfLine[2] + 0.3,
			title: "idf",
			detail: QT.map((q) => `${q.term} ${f3(q.idf)}`).join(" · "),
		},
		{
			t: TL.naiveLine[2] + 0.2,
			title: "tf × idf (위 idf · 포화 · 길이 정규화 없음)",
			detail: `이 예시: ${NAIVE[0].name} ${f2(NAIVE[0].naive)} > ${NAIVE[1].name} ${f2(NAIVE[1].naive)}`,
			tone: "bad",
		},
		{
			t: TL.mark3 + 0.3,
			title: `tf 항 · ${MULTI.name} 의 ${DEMO_TERM}`,
			detail: `tf 1 → ${f3(satF(1))} · tf ${DEMO_TF} → ${f3(satF(DEMO_TF))}`,
		},
		{
			t: TL.markLong + 0.3,
			title: `tf 항 · ${QT[LEN_Q].term} 1번`,
			detail: [SHORT, LONG]
				.map((c) => `${c.name} dl ${c.dl} → ${f3(c.parts[LEN_Q].tfPart)}`)
				.join(" · "),
		},
		{
			t: TL.first + 0.2,
			title: `search("${QUERY}")`,
			detail: `${ranking
				.slice(0, 4)
				.map((c) => `${c.name} ${f2(c.score)}`)
				.join(" · ")} …`,
		},
		{
			t: TL.topk + 0.2,
			title: `top ${TOP_K}`,
			detail: names(picked),
			tone: "good",
		},
	];

	// ───────── 자막 ─────────
	// 숫자와 문서 이름은 model 에서 온다. &nbsp; 는 줄이 바뀔 때 조사나 한 묶음이 갈라지지 않게 묶는다
	const CAPTIONS = [
		{
			start: 0.3,
			end: 8.7,
			html: '가장 단순한 검색은 query 의 단어를 모든 문서의 모든&nbsp;token&nbsp;과 <em class="yellow">비교</em>한다.',
		},
		{
			start: 8.7,
			end: S.index,
			html: `이 예시에서는 token ${SCAN_N}개를 전부 읽어 문서 ${model.scan.hits.length}개를 찾았다. 문서가 늘면 읽을 양도 <em class="red">같이 는다</em>.`,
		},
		{
			start: S.index,
			end: TL.idxIn,
			html: "그래서 미리 색인을 만든다. 문서를 소문자로 바꾸고 공백으로 나눠 <em>token</em> 으로 쪼갠다.",
		},
		{
			start: TL.idxIn,
			end: TL.docAt[2],
			html: "term 마다 그 term 이 나온 문서와 횟수 tf(term&nbsp;frequency)&nbsp;를 적는다.",
		},
		// 셋째 문서부터 postings 가 빠르게 쌓일 때 그 이름을 말한다
		{
			start: TL.docAt[2],
			end: 25,
			html: '이 목록이 <em class="cyan">postings</em> 다.',
		},
		{
			start: 25,
			end: S.query,
			html: '문서 → 단어였던 관계를 단어 → 문서로 뒤집었다. 그래서&nbsp;<em class="cyan">inverted index</em> 다.',
		},
		{
			start: S.query,
			end: 36.4,
			html: `query 도 같은 방법으로 쪼갠다. 여기서 term 은 ${QT.map((q) => `<em class="blue">${q.term}</em>`).join(" 과 ")} 다.`,
		},
		{
			start: 36.4,
			end: 41.4,
			html: 'term 마다 그 <em class="cyan">postings</em> 만 읽는다. 문서 본문은 다시&nbsp;읽지 않는다.',
		},
		{
			start: 41.4,
			end: S.score,
			html: `한 term 이라도 나온 문서 ${cands.length}개가 <em class="yellow">후보</em>다. 읽은&nbsp;postings&nbsp;는 ${model.query.postingsRead}개뿐이다.`,
		},
		{
			start: S.score,
			end: TL.idfLine[2] + 0.2,
			html: "이제 점수다. 드문 term 일수록 <em>IDF</em>(Inverse&nbsp;Document&nbsp;Frequency)&nbsp;가 크다.",
		},
		// 두 term 의 idf 가 다 나오고 둘째 값이 반짝일 때 비교를 말한다
		{
			start: TL.idfLine[2] + 0.2,
			end: TL.naive,
			html: `이&nbsp;예시에서 ${QT[LEN_Q].term} 은 ${QT[MULTI_Q].term} 의 두 배쯤이다.`,
		},
		{
			start: TL.naive,
			end: TL.sat,
			html: `이&nbsp;예시에서 tf 를 그대로 곱하면 ${QT[MULTI_Q].term} 만 많은 ${NAIVE[0].name}&nbsp;가 두&nbsp;term 이 다 나온 ${NAIVE[1].name} 을 <em class="red">앞선다</em>.`,
		},
		{
			start: TL.sat,
			end: 62,
			html: "BM25(Best Matching 25) 는 tf 를 <em>포화</em>시킨다. 여러&nbsp;번 나와도 한계에 다가갈 뿐이다.",
		},
		{
			start: 62,
			end: TL.len,
			html: "k1 이 클수록 천천히 포화한다.",
		},
		{
			start: TL.len,
			end: S.rank,
			html: "긴 문서는 같은 tf 라도 낮게 친다. b 가 클수록 <em>문서 길이</em>를 더 반영한다.",
		},
		{
			start: S.rank,
			end: TL.sortAt,
			html: "후보마다 term 별 점수를 더한다.",
		},
		// 결과는 줄이 점수 순으로 움직이기 시작할 때부터 말한다
		{
			start: TL.sortAt,
			end: 75.6,
			html: `이&nbsp;예시에서는 두&nbsp;term&nbsp;이 다 나온 <em class="green">${ranking[0].name}</em> 이 1등이다.`,
		},
		{
			start: 75.6,
			end: 81,
			html: `${QT[LEN_Q].term} 한 번인 ${SHORT.name} 가 ${QT[MULTI_Q].term} ${TIMES} 번인 ${MULTI.name} 를 앞선다. <em>IDF</em> 와 포화 때문이다.`,
		},
		{
			start: 81,
			end: S.recap,
			html: `${LONG.name} 도 ${QT[LEN_Q].term} 이 한 번이지만 문서가 길어 ${SHORT.name}&nbsp;보다&nbsp;<em class="yellow">낮다</em>. 위에서 ${TOP_K}개가 결과다.`,
		},
		{
			start: S.recap,
			end: 92.6,
			html: 'inverted index 는 postings 만 읽고, BM25 는 query&nbsp;의 <em class="green">단어가 든 문서</em>에 점수를 매긴다.',
		},
		{
			start: 92.6,
			end: DURATION + 1,
			html: `단어가 다른 ${MISSED.name} 은 못 찾는다. 뜻으로 찾는 <em class="cyan">vector 검색</em>과 순위를 합치면 hybrid 검색이다.`,
		},
	];

	// 단계 poster: 등장과 핵심어 색 전환이 끝나고 그 단계의 대표 화면이 된 시각
	const POSTER = {
		scan: 11.5, // 전부 읽고 찾은 문서 3개가 표시된 뒤
		index: 30.8, // 색인이 다 채워지고 한 term 의 postings 가 켜진 화면
		query: 44.5, // 두 term 의 postings 를 읽어 후보가 정해진 뒤
		score: 67.8, // 식 · idf · tf × idf · 곡선이 다 나온 뒤
		rank: 85.6, // 점수 순으로 놓이고 top-k 가 정해진 뒤
		recap: 96, // 정리 줄이 다 나온 뒤
	};
	const steps = [
		["scan", "문제: 문서를 전부 훑는 검색", S.scan, S.index],
		["index", "색인 만들기: term → postings", S.index, S.query],
		["query", "질의: postings 를 찾아 합친다", S.query, S.score],
		["score", "점수: tf × idf 에서 BM25 로", S.score, S.rank],
		["rank", "실제 숫자로 순위 매기기", S.rank, S.recap],
		["recap", "정리: 키워드 검색과 vector 검색", S.recap, DURATION],
	].map(([id, title, start, end], k) => ({
		id,
		label: String(k + 1).padStart(2, "0"),
		title,
		start,
		end,
		poster: POSTER[id],
	}));

	// ───────── seek ─────────

	const SMALL_FONT = `400 ${SMALL}px ${FONT}`;
	const SMALL_BOLD = `600 ${SMALL}px ${FONT}`;
	// 장면마다 등장 상태(보이는가 · 불투명도 · 세로 이동). canvas 에 그리는 것이 DOM 과 같이 움직이게 한다
	const vis = { docs: null, scan: null, chart: null };

	function seek(tIn) {
		const t = clamp(Number(tIn) || 0, 0, DURATION);
		const sc = scanState(t);
		frame.update(t, { steps, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		drawDocs(t);
		drawQuery(t);
		drawScan(t, sc);
		drawAnalyzer(t);
		drawIndex(t);
		drawScore(t);
		drawRank(t);
		drawRecap(t);
		code.update({
			reveal: revealAt(t),
			highlight: highlightAt(t),
			scroll: scrollAt(t),
			t,
			highlightAt: codeLineAt,
		});
		log.update(t, LOG);
		paint.clear();
		ctx.translate(PADC, PADC);
		paintDocs(t, sc);
		paintScan(t, sc);
		paintFlights(t);
		paintChart(t);
		frame.setStatus(statusAt(t, sc), t);
	}

	// 문서 상자: 줄마다 이름 · token · dl · tf 칸
	function drawDocs(t) {
		const back = t >= END_SCORE;
		vis.docs = back
			? applyAppear(docsLayer, t, END_SCORE, END_RANK)
			: applyAppear(docsLayer, t, TL.docsIn, END_QUERY);
		const hasDl = t >= TL.lower;
		put(docsTitleDl, "display", hasDl ? "inline" : "none");
		put(docsTitleDl, "opacity", num(tween(t, TL.lower, MO.enter)));
		put(dlHead, "visibility", hasDl ? "inherit" : "hidden");
		put(dlHead, "opacity", num(tween(t, TL.lower, MO.enter)));
		// dl 막대와 avgdl 선은 02 에서만 보인다 (03 부터는 그 자리에 query 의 tf 칸이 온다)
		const avgK = tween(t, AVG_AT, MO.enter) * (1 - tween(t, S.query, MO.exit));
		put(avgHead, "visibility", avgK > 0 ? "inherit" : "hidden");
		put(avgHead, "opacity", num(avgK));
		const inScan = t < END_SCAN;
		const invDemo = t >= TL.invDemo && t < S.query;
		const candOn = t >= TL.cands;
		const topk = t >= TL.topk;
		const cmp = compareAt(t);
		docs.forEach((d, i) => {
			const el = docEls[i];
			const cand = model.candOf.get(d.id);
			// 후보가 아닌 문서는 물러난다
			const out = candOn && !cand;
			// 02: 이 문서의 token 이 색인으로 날아가는 동안. 05: 점수 표에서 견주는 문서
			const indexing = nowK(t, TL.docAt[i], docEnd[i] + 0.1);
			const compared = cmp?.rows.has(d.id) ? nowK(t, cmp.from, cmp.to) : 0;
			put(
				el.row,
				"backgroundColor",
				compared > 0
					? alphaColor(C.yellow, MARK * compared)
					: alphaColor(C.accent, MARK * indexing),
			);
			let idColor = C.dim;
			let idGlow = 0;
			if (out) idColor = C.faint;
			else if (topk && cand?.picked) {
				idColor = C.green;
				idGlow = flash(t, TL.topk);
			} else if (candOn && !topk) {
				idColor = C.yellow;
				idGlow = flash(t, TL.cands);
			} else if (indexing > 0) idColor = C.accent;
			put(el.id, "color", idColor);
			glowText(el.id, idColor, idGlow);

			const lowered = t >= lowerAt[i];
			d.tokens.forEach((tok, k) => {
				const tokEl = el.toks[k];
				put(tokEl, "text", lowered ? tok.term : tok.raw);
				const g = docStart[i] + k;
				let color = C.fg;
				let glow = 0;
				if (inScan) {
					// 01: 찾은 token
					if (scanSteps[g].match && t >= scanAt(g)) {
						color = C.green;
						glow = flash(t, scanAt(g));
					}
				} else if (out) color = C.dim;
				else if (
					i === DEMO.id &&
					tok.term === DEMO_TERM &&
					t >= TL.docAt[i] &&
					t < DEMO_OFF
				) {
					// 02: 한 문서에 여러 번 나온 term. posting 하나에 tf 로 적힌다
					color = C.accent;
				} else if (invDemo && tok.term === DEMO_TERM) color = C.cyan;
				else if (back && qIndex.has(tok.term)) color = C.blue;
				else if (tok.changed) {
					// 소문자로 바뀌는 순간
					color = mixColor(C.fg, C.accent, flash(t, lowerAt[i], 0.6));
				}
				put(tokEl, "color", color);
				glowText(tokEl, color, glow);
			});

			put(el.dl, "visibility", t >= dlAt[i] ? "inherit" : "hidden");
			put(el.dl, "opacity", num(tween(t, dlAt[i], MO.enter)));
			const dlHot = cmp?.rows.get(d.id)?.dl ? nowK(t, cmp.from, cmp.to) : 0;
			put(el.dl, "color", out ? C.faint : dlHot > 0 ? C.yellow : C.dim);

			// 01: scan 은 문서마다 횟수를 센다. 찾은 문서는 일치한 순간에, 못 찾은 문서는 다 읽은 뒤에 0 을 적는다
			{
				const hit = hitOf.get(d.id);
				let text = "";
				let color = C.dim;
				let opacity = 0;
				let glow = 0;
				if (inScan && hit && t >= hit.at) {
					text = String(hit.tf);
					color = C.green;
					opacity = 1;
					glow = flash(t, hit.at);
				} else if (inScan && !hit && t >= docReadAt[i]) {
					text = "0";
					opacity = tween(t, docReadAt[i], 0.2);
				}
				put(el.scan, "text", text);
				put(el.scan, "color", color);
				put(
					el.scan,
					"opacity",
					num(opacity * (1 - tween(t, S.index, MO.exit))),
				);
				glowText(el.scan, C.green, glow);
			}

			// 03 · 05: query 의 term 마다 postings 에서 읽은 tf
			QT.forEach((_, qi) => {
				const cell = el.tf[qi];
				const post = tfLand[qi].get(d.id);
				let text = "";
				let color = C.fg;
				let opacity = 0;
				let glow = 0;
				if (!inScan && post && t >= post.at) {
					text = String(post.tf);
					glow = flash(t, post.at, 0.6);
					color = mixColor(C.fg, C.cyan, glow);
					opacity = tween(t, post.at, 0.2);
				}
				put(cell, "text", text);
				put(cell, "color", color);
				put(cell, "opacity", num(opacity));
				glowText(cell, C.cyan, glow);
			});
		});
	}

	// query 상자: 01 은 단어 하나, 03 과 05 는 query 전체
	function drawQuery(t) {
		const full = t >= S.query;
		let from = TL.query1;
		let to = END_SCAN;
		if (t >= END_SCORE) [from, to] = [END_SCORE, END_RANK];
		else if (full) [from, to] = [TL.query2, END_QUERY];
		applyAppear(queryBox, t, from, to);
		put(queryBox, "left", px(full ? QUERY_X : QUERY_X1));
		put(queryBox, "width", px(full ? QUERY_W : QUERY_W1));
		// query 가 들어온 순간부터 찾기 시작하기 전까지가 "지금 봐야 할 것" 이다
		const on = full
			? nowK(t, TL.query2, TL.lookup[0], 0.3)
			: nowK(t, TL.query1, TL.scanStart, 0.3);
		putBox(queryBox, KIND.query, on > 0 ? 1 : 0, {
			base: "bg",
			fill: on,
			glow: on * (0.6 + 0.4 * pulse(t - from)),
			glowSize: "lg",
		});
		qTermEls.forEach((el, qi) => {
			put(el, "display", full || qi === SCAN_Q ? "inline" : "none");
			// query 를 term 으로 쪼개는 순간과, 그 term 의 postings 를 읽는 동안 빛난다
			const reading =
				full && t >= TL.lookup[qi] && t < POST_END[qi]
					? 0.6 + 0.4 * pulse(t - TL.lookup[qi])
					: 0;
			glowText(el, C.blue, full ? reading + flash(t, TL.qTerm[qi]) : 0);
		});
	}

	// 01: 읽은 양
	function drawScan(t, sc) {
		vis.scan = applyAppear(scanLayer, t, TL.scanIn, END_SCAN);
		const started = t >= TL.scanStart;
		const values = [
			[sc.docsRead, N, C.fg, 0],
			// 다 읽고 나면 "전부 읽었다" 는 비용으로 red 가 된다
			[
				sc.read,
				SCAN_N,
				sc.done ? C.red : started ? C.yellow : C.fg,
				flash(t, SCAN_DONE),
			],
			[sc.found, null, sc.found > 0 ? C.green : C.fg, flash(t, hitTimes)],
		];
		statEls.forEach((el, j) => {
			const [value, of, color, glow] = values[j];
			put(el.num, "text", String(value));
			put(el.num, "color", color);
			glowText(el.num, color, color === C.fg ? 0 : 0.6 + glow);
			put(el.of, "text", of == null ? "" : `/${of}`);
		});
		applyAppear(scanNote, t, SCAN_DONE);
	}

	// 02: analyzer. 원문 → 소문자 → token → term 별 횟수
	function drawAnalyzer(t) {
		applyAppear(anaLayer, t, END_SCAN, TL.idxIn);
		applyAppear(anaRows[0].el, t, TL.anaRaw);
		applyAppear(anaRows[1].el, t, TL.anaLower);
		applyAppear(anaRows[2].el, t, TL.anaChips);
		for (const el of anaChanged) {
			glowText(el, C.accent, 0.6 + flash(t, TL.anaLower + 0.2));
		}
		const counted = t >= TL.anaCount;
		chipEls.forEach((el, k) => {
			applyAppear(el, t, TL.anaChips + k * TL.chipGap);
			// 같은 term 이 여러 번 나온 token
			const on = counted && DEMO.tokens[k].term === DEMO_TERM;
			putBox(el, KIND.cell, on ? 1 : 0, {
				hot: "accent",
				glow: on ? 0.5 + flash(t, TL.anaCount) : 0,
			});
		});
		applyAppear(anaDl, t, TL.anaChips + chipEls.length * TL.chipGap + 0.1);
		applyAppear(countBox, t, TL.anaCount);
		countEls.forEach((el, n) => {
			applyAppear(el, t, TL.anaCount + 0.1 + n * 0.1);
			const on = DEMO.counts[n].term === DEMO_TERM;
			put(el, "color", on ? C.accent : C.fg);
			glowText(el, C.accent, on ? 0.6 + flash(t, TL.anaCount + 0.3) : 0);
		});
		anaNotes.forEach((el, j) => {
			applyAppear(el, t, TL.anaNote + j * 0.25);
		});
	}

	// 02 · 03: 색인의 줄과 postings
	function drawIndex(t) {
		applyAppear(idxLayer, t, TL.idxIn, END_QUERY);
		const invDemo = nowK(t, TL.invDemo, S.query);
		for (const te of termEls) {
			const { e } = te;
			applyAppear(te.row, t, te.lands[0]);
			const landed = countUntil(te.lands, t);
			put(te.count, "text", landed > 0 ? `n=${landed}` : "");
			const qi = qIndex.get(e.term);
			const looked = qi != null && t >= TL.lookup[qi];
			// 줄 바탕: 뒤집힌 관계를 보이는 예(02 끝)와, query 의 term 으로 찾은 줄(03)
			let mark = e.term === DEMO_TERM ? invDemo : 0;
			if (looked) {
				mark = Math.max(
					mark,
					tween(t, TL.lookup[qi], 0.2) *
						lerp(1, 0.45, tween(t, POST_END[qi], 0.4)),
				);
			}
			put(te.row, "backgroundColor", alphaColor(C.cyan, MARK * mark));
			put(te.name, "color", mark > 0 ? C.cyan : C.fg);
			glowText(
				te.name,
				C.cyan,
				mark > 0
					? 0.5 * mark +
							(looked ? flash(t, TL.lookup[qi]) : flash(t, TL.invDemo))
					: 0,
			);
			te.posts.forEach((el, k) => {
				const land = te.lands[k];
				put(el, "visibility", t >= land ? "inherit" : "hidden");
				let color = mixColor(C.fg, C.cyan, flash(t, land, 0.6));
				let glowColor = C.cyan;
				let glow = flash(t, land, 0.6);
				if (
					e.term === DEMO_TERM &&
					e.postings[k].doc === DEMO.id &&
					t >= land &&
					t < DEMO_OFF
				) {
					// tf 가 1 보다 큰 posting 이 적힌 순간
					color = C.accent;
					glowColor = C.accent;
					glow = 0.6 + flash(t, land);
				} else if (looked && t >= lookups[qi][k].dep) {
					// 읽은 posting
					color = C.cyan;
					glow = flash(t, lookups[qi][k].dep, 0.6);
				} else if (e.term === DEMO_TERM && invDemo > 0) color = C.cyan;
				put(el, "color", color);
				glowText(el, glowColor, glow);
			});
		}
	}

	// 04: 식 · idf · tf × idf · 곡선의 읽은 값
	function drawScore(t) {
		applyAppear(formBox, t, END_QUERY, END_SCORE);
		// 식에서 지금 설명하는 부분
		const inIdf = t >= TL.idfLine[0] && t < TL.naive;
		const inSat = t >= TL.sat && t < TL.len;
		const inLen = t >= TL.len && t < S.rank;
		for (const [el, on, since] of [
			[fIdf, inIdf, TL.idfLine[0]],
			[fTf, inSat, TL.sat],
			[fNorm, inSat || inLen, inLen ? TL.len : TL.sat],
		]) {
			put(el, "color", on ? C.accent : C.fg);
			glowText(el, C.accent, on ? 0.6 + flash(t, since) : 0);
		}

		applyAppear(idfBox, t, TL.idfIn, END_SCORE);
		idfLines.forEach((el, j) => {
			applyAppear(el, t, TL.idfLine[j]);
		});
		idfValues.forEach((el, qi) => {
			put(
				el,
				"color",
				mixColor(C.fg, C.accent, flash(t, TL.idfLine[qi + 1] + 0.2, 0.8)),
			);
		});

		applyAppear(naiveBox, t, TL.naiveIn, END_SCORE);
		naiveLines.forEach((el, j) => {
			applyAppear(el, t, TL.naiveLine[j]);
		});

		vis.chart = applyAppear(chartBox, t, TL.chartIn, END_SCORE);
		// 길이 설명으로 넘어가면 포화의 결론("N배가 아니라 …")도 곡선과 함께 물러난다 (paintChart 의 satOff 와 같은 값)
		const satOff = tween(t, TL.len, 0.4);
		for (const line of readLines) {
			applyAppear(line.el, t, line.at);
			if (line.extra) {
				put(line.extra, "opacity", num(tween(t, line.extraAt, MO.enter)));
				put(line.extra, "color", mixColor(C.accent, C.dim, satOff));
				glowText(
					line.extra,
					C.accent,
					(0.6 + flash(t, line.extraAt + 0.2)) * (1 - satOff),
				);
			}
		}
	}

	// 05: 후보마다 term 별 점수를 더하고 점수 순으로 놓는다
	function drawRank(t) {
		applyAppear(rankLayer, t, TL.rankIn, END_RANK);
		const sorted = tween(t, TL.sortAt, TL.sortDur, ease.inOutCubic);
		const topk = t >= TL.topk;
		const cmp = compareAt(t);
		// 첫 비교(IDF 와 포화 때문)를 하는 동안 머리의 idf 값이 자막의 강조와 같은 색으로 켜진다
		const idfHot = nowK(t, TL.cmp1, TL.cmp2);
		headParts.forEach((el, qi) => {
			put(el, "opacity", num(tween(t, TL.colAt[qi], MO.enter)));
			put(el, "color", mixColor(C.dim, C.accent, idfHot));
			glowText(el, C.accent, 0.6 * idfHot);
		});
		put(headSum, "opacity", num(tween(t, TL.sumAt, MO.enter)));
		put(headTop, "opacity", num(tween(t, TL.topk, MO.enter)));
		glowText(headTop, C.green, 0.6 + flash(t, TL.topk + 0.2));
		rankEls.forEach((r, j) => {
			const { c } = r;
			const order = c.rank - 1;
			put(r.row, "top", px(RANK_Y0 + lerp(j, order, sorted) * RANK_ROW));
			// 1등은 순위가 정해진 순간부터, 나머지 top-k 는 결과로 고른 순간부터 green 이다
			const win = topk ? c.picked : order === 0 && t >= TL.first;
			const since = order === 0 ? TL.first : TL.topk;
			const cells = cmp?.rows.get(c.doc);
			const compared = cells ? nowK(t, cmp.from, cmp.to) : 0;
			put(
				r.row,
				"backgroundColor",
				compared > 0
					? alphaColor(C.yellow, MARK * compared)
					: alphaColor(
							C.green,
							win
								? MARK * tween(t, since, 0.3) * (0.7 + 0.3 * flash(t, since))
								: 0,
						),
			);
			// top-k 밖의 줄은 물러난다
			put(
				r.row,
				"opacity",
				num(topk && !c.picked ? lerp(1, 0.7, tween(t, TL.topk, 0.4)) : 1),
			);
			put(r.no, "opacity", num(tween(t, TL.first, 0.3)));
			put(r.no, "color", win ? C.green : C.dim);
			glowText(r.no, C.green, win ? 0.6 + flash(t, since) : 0);
			put(r.dl, "color", cells?.dl && compared > 0 ? C.yellow : C.dim);
			r.parts.forEach((p, qi) => {
				put(p.el, "opacity", num(tween(t, TL.colAt[qi] + j * 0.05, 0.3)));
				if (!p.tf) return;
				const hot = compared > 0 ? cells[qi] : null;
				put(p.tf, "color", hot === "all" ? C.yellow : C.fg);
				put(p.tp, "color", hot ? C.yellow : C.fg);
				put(p.score, "color", hot === "all" ? C.yellow : C.fg);
				glowText(p.tp, C.yellow, hot ? 0.6 + flash(t, cmp.from + 0.2) : 0);
			});
			const summed = tween(t, TL.sumAt + j * 0.05, 0.3);
			put(r.plus, "opacity", num(summed));
			put(r.eq, "opacity", num(summed));
			put(r.sum, "opacity", num(summed));
			put(r.sum, "color", win ? C.green : C.fg);
			glowText(r.sum, C.green, win ? 0.6 + flash(t, since) : 0);
			put(
				r.bar,
				"width",
				px(
					(c.score / maxScore) * BAR_W * tween(t, TL.sumAt + j * 0.05, MO.move),
				),
			);
			put(r.bar, "backgroundColor", win ? C.green : C.dim);
		});
		put(rankCut, "opacity", num(tween(t, TL.topk, MO.enter)));
		applyAppear(rankNotes[0], t, TL.colAt[0]);
		applyAppear(rankNotes[1], t, TL.sumAt + 0.4);
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, END_RANK);
		recapItems.forEach((el, i) => {
			applyAppear(el, t, recapAt(i));
		});
		for (const m of recapMarks) {
			// 장점(+)과 한계(−)의 기호만 제 색으로 빛난다. 그 줄이 나타난 직후 한 번 반짝인다
			const color = { good: C.green, bad: C.red }[m.tone];
			put(
				m.el,
				"textShadow",
				color
					? glowShadow(color, "sm", 1 + flash(t, recapMarkAt(m.index)))
					: null,
			);
		}
	}

	// ───────── 그리기 (canvas) ─────────

	// 01 의 비교 커서와 02 의 token 밑줄. 문서 상자와 같이 나타나고 사라진다
	function paintDocs(t, sc) {
		const a = vis.docs;
		if (!a.visible) return;
		ctx.save();
		ctx.translate(0, a.y);
		// 공백으로 나눈 자리: token 마다 밑줄을 긋는다 (02 에서만)
		if (t >= TL.lower && t < S.query + MO.exit) {
			const off = 1 - tween(t, S.query, MO.exit);
			ctx.strokeStyle = C.dim;
			ctx.lineWidth = SP.border;
			docs.forEach((d, i) => {
				const k = tween(t, splitAt[i], 0.3) * off;
				if (k <= 0) return;
				ctx.globalAlpha = a.opacity * k;
				const y = rowY(i) + ROW_H - 2.5;
				ctx.beginPath();
				d.tokens.forEach((_, n) => {
					ctx.moveTo(tokX(i, n) + 1, y);
					ctx.lineTo(tokX(i, n) + tokW(i, n) - 1, y);
				});
				ctx.stroke();
			});
		}
		// 02: dl 막대. token 하나가 한 칸이다. 평균(avgdl) 자리에 점선을 긋는다
		if (t >= dlAt[0] && t < S.query + MO.exit) {
			const off = 1 - tween(t, S.query, MO.exit);
			docs.forEach((d, i) => {
				const k = tween(t, dlAt[i], MO.enter) * off;
				if (k <= 0) return;
				ctx.globalAlpha = a.opacity * k;
				for (let n = 0; n < d.dl; n++) {
					drawBox(
						ctx,
						{
							x: DL_BAR_X + n * DL_PITCH,
							y: rowY(i) + (ROW_H - DL_CELL_H) / 2,
							w: DL_CELL_W,
							h: DL_CELL_H,
							r: theme.radiusSm,
						},
						KIND.cell,
					);
				}
			});
			const avgK = tween(t, AVG_AT, MO.enter) * off;
			if (avgK > 0) {
				ctx.globalAlpha = a.opacity * avgK;
				ctx.strokeStyle = C.fg;
				ctx.lineWidth = SP.border;
				ctx.setLineDash([5, 5]);
				ctx.beginPath();
				ctx.moveTo(AVG_X, rowY(0) + 2);
				ctx.lineTo(AVG_X, rowY(N - 1) + ROW_H - 2);
				ctx.stroke();
				ctx.setLineDash([]);
			}
			ctx.globalAlpha = 1;
		}
		// 지금 비교하는 token. 값(글자)을 가리지 않게 배경색은 깔지 않는다
		if (sc.cur >= 0) {
			const s = scanSteps[sc.cur];
			ctx.globalAlpha = a.opacity;
			drawBox(
				ctx,
				{
					x: tokX(s.doc, s.tok) - 5,
					y: rowY(s.doc) + 1,
					w: tokW(s.doc, s.tok) + 10,
					h: ROW_H - 2,
					r: theme.radiusSm,
				},
				KIND.cell,
				1,
				{
					hot: s.match ? "green" : "yellow",
					fill: 0,
					glow: 0.7 + 0.5 * flash(t, scanAt(sc.cur), TL.scanStep),
				},
			);
		}
		ctx.restore();
	}

	// 01: 모든 문서의 token 칸. 읽기 전(물러난 회색) → 비교 중(yellow) → 읽음(회색) · 일치(green)
	function paintScan(t, sc) {
		const a = vis.scan;
		if (!a.visible) return;
		ctx.save();
		ctx.translate(0, a.y);
		ctx.globalAlpha = a.opacity;
		scanSteps.forEach((s, g) => {
			const rect = {
				x: cellX(g),
				y: METER_Y,
				w: CELL_W,
				h: CELL_H,
				r: theme.radiusSm,
			};
			if (g === sc.cur) {
				drawBox(ctx, rect, KIND.cell, 1, {
					hot: s.match ? "green" : "yellow",
					glow: 0.8,
					glowSize: "sm",
				});
			} else if (g >= sc.read) drawBox(ctx, rect, OUT);
			else if (s.match) {
				drawBox(ctx, rect, KIND.cell, 1, {
					hot: "green",
					fill: lerp(1, 0.6, tween(t, scanAt(g) + TL.scanStep, 0.4)),
				});
			} else drawBox(ctx, rect, KIND.cell);
		});
		// 문서 이름. 찾은 문서는 green 굵은 글자로 적는다 (기호는 붙이지 않는다)
		ctx.textBaseline = "top";
		ctx.textAlign = "left";
		docs.forEach((d, i) => {
			const hit = hitOf.get(d.id);
			const found = hit && t >= hit.at;
			ctx.font = found ? SMALL_BOLD : SMALL_FONT;
			ctx.fillStyle = found ? C.green : docStart[i] < sc.read ? C.dim : C.faint;
			ctx.fillText(d.name, cellX(docStart[i]), METER_Y + CELL_H + 8);
		});
		ctx.restore();
	}

	// 날아가는 점: 02 는 token → posting, 03 은 posting → 문서의 tf 칸
	function paintFlights(t) {
		const dot = (f) => {
			if (t < f.dep || t >= f.land) return;
			const p = ease.inOutCubic(progress(t, f.dep, f.land));
			const x = lerp(f.from[0], f.to[0], p);
			const y = lerp(f.from[1], f.to[1], p);
			ctx.globalAlpha = Math.min(
				1,
				progress(t, f.dep, f.dep + 0.1),
				1 - progress(t, f.land - 0.08, f.land),
			);
			drawHalo(
				ctx,
				"cyan",
				"sm",
				1,
				{ type: "circle", cx: x, cy: y, r: 4.5 },
				{ grow: 2 },
			);
			ctx.beginPath();
			ctx.arc(x, y, 4.5, 0, Math.PI * 2);
			ctx.fillStyle = C.cyan;
			ctx.fill();
		};
		if (t >= TL.docAt[0] && t < IDX_DONE) flights.forEach(dot);
		if (t >= TL.postFly[0] && t < POST_END[POST_END.length - 1]) {
			for (const list of lookups) list.forEach(dot);
		}
		ctx.globalAlpha = 1;
	}

	// 04: tf 항의 곡선. 가로축은 tf, 세로축은 tf / (tf + k1 × norm)
	function paintChart(t) {
		const a = vis.chart;
		if (!a.visible) return;
		ctx.save();
		ctx.translate(0, a.y);
		const alpha = (k) => {
			ctx.globalAlpha = a.opacity * clamp(k, 0, 1);
		};
		// 길이 설명으로 넘어가면 포화를 보이던 곡선과 표지는 물러난다
		const satOff = tween(t, TL.len, 0.4);
		ctx.lineJoin = "round";
		ctx.lineCap = "round";

		// 축과 눈금
		const ax = tween(t, TL.axes, MO.enter);
		if (ax > 0) {
			alpha(ax);
			ctx.strokeStyle = C.dim;
			ctx.lineWidth = SP.border;
			ctx.beginPath();
			ctx.moveTo(PLOT.x0, plotY(V_MAX));
			ctx.lineTo(PLOT.x0, PLOT.y0);
			ctx.lineTo(PLOT.x1, PLOT.y0);
			for (let tf = 1; tf <= TF_MAX; tf++) {
				ctx.moveTo(plotX(tf), PLOT.y0);
				ctx.lineTo(plotX(tf), PLOT.y0 + 5);
			}
			for (const v of [0.5, 1]) {
				ctx.moveTo(PLOT.x0 - 5, plotY(v));
				ctx.lineTo(PLOT.x0, plotY(v));
			}
			ctx.stroke();
			ctx.font = SMALL_FONT;
			ctx.fillStyle = C.dim;
			ctx.textBaseline = "top";
			ctx.textAlign = "center";
			for (let tf = 0; tf <= TF_MAX; tf++) {
				ctx.fillText(String(tf), plotX(tf), PLOT.y0 + 9);
			}
			ctx.textBaseline = "middle";
			ctx.textAlign = "left";
			ctx.fillText("tf", PLOT.x1 + 12, PLOT.y0);
			ctx.textAlign = "right";
			for (const v of [0, 0.5, 1]) {
				ctx.fillText(String(v), PLOT.x0 - 10, plotY(v));
			}
			// 한계: tf 가 아무리 커도 넘지 못하는 값
			ctx.setLineDash([6, 6]);
			ctx.beginPath();
			ctx.moveTo(PLOT.x0, plotY(1));
			ctx.lineTo(PLOT.x1, plotY(1));
			ctx.stroke();
			ctx.setLineDash([]);
			ctx.textBaseline = "bottom";
			ctx.fillText("한계 1", PLOT.x1, plotY(1) - 3);
		}

		// 곡선 하나: tf 0 에서 TF_MAX × p 까지
		const curve = (f, p, color, width) => {
			if (p <= 0) return;
			ctx.strokeStyle = color;
			ctx.lineWidth = width;
			ctx.beginPath();
			const end = TF_MAX * p;
			const n = Math.max(2, Math.ceil(64 * p));
			for (let s = 0; s <= n; s++) {
				const tf = (end * s) / n;
				if (s === 0) ctx.moveTo(plotX(tf), plotY(f(tf)));
				else ctx.lineTo(plotX(tf), plotY(f(tf)));
			}
			ctx.stroke();
		};
		// 곡선 끝의 이름표. 곡선끼리 가까워 dy 만큼 위아래로 비켜 적는다
		const tag = (c, f, k, dy, color) => {
			if (k <= 0) return;
			alpha(k);
			ctx.font = SMALL_FONT;
			ctx.fillStyle = color;
			ctx.textAlign = "left";
			ctx.textBaseline = "middle";
			ctx.fillText(
				`${c.name} · dl ${c.dl}`,
				PLOT.x1 + 10,
				plotY(f(TF_MAX)) + dy,
			);
		};
		// 곡선 위의 점과 그 값. hot 은 빛의 세기(지금 보는 점만 빛난다), label 은 값 글자의 불투명도다
		const point = (f, tf, k, color, where, hot = 1, label = 1) => {
			if (k <= 0) return;
			const x = plotX(tf);
			const y = plotY(f(tf));
			alpha(k);
			if (hot > 0) {
				drawHalo(
					ctx,
					"accent",
					"md",
					0.8 * hot,
					{ type: "circle", cx: x, cy: y, r: 6 },
					{ grow: 2 },
				);
			}
			ctx.beginPath();
			ctx.arc(x, y, 6, 0, Math.PI * 2);
			ctx.fillStyle = color;
			ctx.fill();
			if (label <= 0) return;
			alpha(k * label);
			ctx.font = SMALL_BOLD;
			ctx.fillStyle = C.fg;
			if (where === "above") {
				ctx.textAlign = "right";
				ctx.textBaseline = "bottom";
				ctx.fillText(f3(f(tf)), x - 6, y - 8);
			} else {
				ctx.textAlign = "left";
				ctx.textBaseline = "top";
				ctx.fillText(f3(f(tf)), x + 12, y + 5);
			}
		};

		// tf 에 비례한다면: tf 1 의 값을 지나는 직선. 한계선에서 끊는다
		const lin = tween(t, TL.linear, 0.6);
		if (lin > 0) {
			alpha(lin * lerp(1, 0.5, satOff));
			const top = 1 / satF(1);
			ctx.strokeStyle = C.dim;
			ctx.lineWidth = SP.border;
			ctx.setLineDash([3, 5]);
			ctx.beginPath();
			ctx.moveTo(plotX(0), plotY(0));
			ctx.lineTo(plotX(top * lin), plotY(lin));
			ctx.stroke();
			ctx.setLineDash([]);
			ctx.font = SMALL_FONT;
			ctx.fillStyle = C.dim;
			ctx.textAlign = "left";
			ctx.textBaseline = "top";
			alpha(tween(t, TL.linear + 0.4, 0.3) * lerp(1, 0, satOff));
			ctx.fillText("비례한다면", plotX(top) + 10, plotY(1) + 5);
		}

		// 포화: 한 문서의 곡선과 tf 1 · DEMO_TF 의 점
		const satP = tween(t, TL.curve, TL.curveDur, ease.inOutCubic);
		const satColor = mixColor(C.accent, C.dim, satOff);
		alpha(1);
		curve(satF, satP, satColor, lerp(3, 2, satOff));
		tag(MULTI, satF, tween(t, TL.curve + TL.curveDur, 0.3), 0, C.dim);
		for (const [tf, start] of [
			[1, TL.mark1],
			[DEMO_TF, TL.mark3],
		]) {
			point(
				satF,
				tf,
				tween(t, start, 0.3),
				satColor,
				"below",
				1 - satOff,
				1 - satOff,
			);
		}

		// 길이: 짧은 문서와 긴 문서의 곡선, tf 1 의 점
		for (const [c, start, mark, dy, where] of [
			[SHORT, TL.curveShort, TL.markShort, -12, "above"],
			[LONG, TL.curveLong, TL.markLong, 12, "below"],
		]) {
			const f = curveOf(c);
			alpha(1);
			curve(f, tween(t, start, 1, ease.inOutCubic), C.fg, 2);
			tag(c, f, tween(t, start + 1, 0.3), dy, C.fg);
			point(f, 1, tween(t, mark, 0.3), C.accent, where);
			// (값 글자는 짧은 문서는 점의 왼쪽 위, 긴 문서는 오른쪽 아래에 적어 곡선과 겹치지 않게 한다)
		}
		ctx.restore();
	}

	// ───────── 상태 줄 ─────────

	function statusAt(t, sc) {
		const nTerms = countUntil(termTimes, t);
		const nPosts = countUntil(postTimes, t);
		const read = countUntil(readTimes, t);
		return [
			{
				label: "index",
				value: nTerms > 0 ? `term ${nTerms} · postings ${nPosts}` : "-",
				tone: nTerms > 0 ? "cyan" : undefined,
				// 색인이 다 채워진 순간 반짝인다
				changedAt: IDX_DONE,
			},
			{
				label: "scan token",
				value: t >= TL.scanStart ? `${sc.read}/${SCAN_N}` : "-",
				tone: sc.done ? "bad" : t >= TL.scanStart ? "warn" : undefined,
				changedAt: SCAN_DONE,
			},
			{
				label: "search postings",
				value: read > 0 ? `${read}/${model.postingsCount}` : "-",
				tone: read > 0 ? "cyan" : undefined,
				changedAt: POST_END,
			},
			{
				label: "후보",
				value: t >= TL.cands ? String(cands.length) : "-",
				tone: t >= TL.cands ? "warn" : undefined,
				changedAt: TL.cands,
			},
			{
				label: `top ${TOP_K}`,
				value: t >= TL.topk ? names(picked) : "-",
				tone: t >= TL.topk ? "good" : undefined,
				changedAt: TL.topk,
			},
		];
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 보지 않는다. 시각은 그 장면 연출이 쓰는 값 그대로다.
	// 되풀이되는 사건(token 41개 비교, 문서 8개 색인, posting 8개 읽기)은 대표 순간에만 달아, 어느 1초에도
	// 단계 소리를 포함해 2개를 넘지 않게 한다
	const firstMark = (tone) => recapMarks.find((m) => m.tone === tone).index;
	const cues = [
		// 01: query 상자가 blue 로 빛나며 나타나고, 일치한 token 이 green 으로 켜지고(문서 셋), 다 읽은 token 수가 red 로 빛난다
		{ t: TL.query1, id: "pop" },
		...hitTimes.map((at) => ({ t: at, id: "ok", gain: 0.6 })),
		{ t: SCAN_DONE, id: "err", gain: 0.8 },
		// 02: analyzer 상자가 나타나고, 바뀐 글자가 accent 로 빛나고, token 칸이 나타나고, 같은 term 세 칸이 accent 로 켜지고,
		// 색인 상자가 나타나고, 첫 문서의 token 이 색인으로 날아가고, tf 3 인 posting 이 accent 로 적히고, 색인이 다 채워져
		// 상태 줄이 빛나고, 한 term 의 줄이 cyan 으로 켜진다
		{ t: END_SCAN, id: "pop", gain: 0.6 },
		{ t: TL.anaLower + 0.2, id: "tick" },
		{ t: TL.anaChips, id: "pop", gain: 0.6 },
		{ t: TL.anaCount, id: "tick" },
		{ t: TL.idxIn, id: "pop" },
		{ t: TL.docAt[0] + 0.15, id: "move" },
		{ t: DEMO_LAND, id: "tick" },
		{ t: IDX_DONE, id: "ok", gain: 0.7 },
		{ t: TL.invDemo, id: "tick", gain: 0.7 },
		// 03: query 상자가 나타나고, term 둘이 차례로 빛나고, 색인의 줄이 cyan 으로 켜진 뒤 postings 가 문서로 날아가고(term 마다),
		// 후보 문서의 이름이 yellow 로 켜진다
		{ t: TL.query2, id: "pop" },
		{ t: TL.qTerm[0], id: "tick", gain: 0.7 },
		{ t: TL.qTerm[1], id: "tick", gain: 0.7 },
		{ t: TL.lookup[0], id: "tick" },
		{ t: TL.postFly[0], id: "move" },
		{ t: TL.lookup[1], id: "tick", gain: 0.7 },
		{ t: TL.postFly[1], id: "move", gain: 0.7 },
		{ t: TL.cands, id: "ok", gain: 0.7 },
		// 04: 식 상자가 나타나고, idf 값 둘이 빛나고, tf × idf 상자가 나타난 뒤 잘못된 1등에 red ✗ 가 켜지고,
		// 곡선 상자가 나타나고, 곡선 위의 점 둘(tf 1 · tf 3)과 길이가 다른 두 문서의 점이 accent 로 켜진다
		{ t: END_QUERY, id: "pop", gain: 0.6 },
		{ t: TL.idfLine[1] + 0.2, id: "tick" },
		{ t: TL.idfLine[2] + 0.2, id: "tick", gain: 0.7 },
		{ t: TL.naiveIn, id: "pop", gain: 0.6 },
		{ t: TL.naiveLine[2], id: "err" },
		{ t: TL.chartIn, id: "pop", gain: 0.6 },
		{ t: TL.mark1, id: "tick" },
		{ t: TL.mark3, id: "tick" },
		{ t: TL.markShort, id: "tick", gain: 0.8 },
		{ t: TL.markLong, id: "tick", gain: 0.8 },
		// 05: 점수 표가 나타나고, term 별 점수 칸과 합계가 차례로 나오고, 줄이 점수 순으로 움직이고, 1등이 green 으로 켜지고,
		// 견주는 두 줄이 yellow 로 켜지고(두 번), top-k 가 green 으로 켜진다
		{ t: TL.rankIn, id: "pop", gain: 0.6 },
		{ t: TL.colAt[0], id: "tick", gain: 0.6 },
		{ t: TL.colAt[1], id: "tick", gain: 0.6 },
		{ t: TL.sumAt, id: "tick" },
		{ t: TL.sortAt, id: "move" },
		{ t: TL.first, id: "ok" },
		{ t: TL.cmp1, id: "tick" },
		{ t: TL.cmp2, id: "tick" },
		{ t: TL.topk, id: "ok" },
		// 06: 장점(+, green) 첫 줄과 한계(−, red) 첫 줄의 기호가 빛난다
		{ t: recapMarkAt(firstMark("good")), id: "ok", gain: 0.8 },
		{ t: recapMarkAt(firstMark("bad")), id: "err", gain: 0.8 },
	].sort((a, b) => a.t - b.t);

	const ready = loadFonts([
		steps,
		CAPTIONS,
		RECAP,
		CODE,
		LOG,
		mountEl.textContent,
		// 소문자로 바뀐 뒤의 글자와, canvas 에만 그리는 글자
		docs.map((d) => [d.lower, `${d.name} · dl ${d.dl}`]),
		"0123456789 0.5 tf 한계 1 비례한다면 n= → · - / −",
		names(ranking),
	]).then(layoutRecap);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps, seek, ready, cues },
		readingStretch(CAPTIONS, DURATION),
	);
}
