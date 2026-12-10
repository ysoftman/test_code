/*
 * BPE 편의 시나리오: 단계 · 연출 시각표 · 자막 · 코드 · 로그 · 상태 줄. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 화면 · 자막 · 로그 · 상태 줄의 숫자(쌍의 빈도, merge 순서, symbol 수, token 수)는 손으로 적지 않고 전부
 * model.js 의 결과(MODEL · ENC · ENC2)에서 읽는다. 예외는 GPT2 상수 하나다: GPT-2 의 vocabulary 는 이 페이지가
 * 싣고 있지 않으므로, 실제 tokenizer 로 직접 센 값을 적어 두고 출처를 밝힌다.
 */
import {
	byCount,
	CORPUS,
	END,
	encode,
	hex,
	learn,
	NUM_MERGES,
	utf8,
} from "./model.js";

// ───────── 모델 ─────────

export const MODEL = learn();
export const BASE = MODEL.base;
export const STATES = MODEL.states;
export const MERGES = MODEL.merges;
// 학습 자료에 없는 단어 둘. 첫째는 아는 조각으로 깔끔하게 나뉘고, 둘째는 맞는 쌍이 적어 글자가 남는다
export const NEW_WORD = "lowest";
export const SECOND_WORD = "newer";
export const ENC = encode(NEW_WORD, MERGES);
export const ENC2 = encode(SECOND_WORD, MERGES);
// 처음 보는 글자 (글자에서 시작한 vocabulary 에 없다)
export const NEW_CHAR = "한";
export const ASCII_WORD = "low";

export const WORDS = CORPUS.map(([word]) => word);
export const LETTERS = BASE.filter((s) => s !== END);
// 쌍 표에 보이는 줄 수 (많은 순으로 위에서부터). 학습이 끝난 뒤에도 쌍이 이만큼은 남는다
export const PAIR_ROWS = 5;
export const TABLES = STATES.map((st) => byCount(st.pairs));

const applied = (enc) => enc.steps.filter((s) => s.applied);
const need = (ok, what) => {
	if (!ok) throw new Error(`BPE 편의 장면이 기대는 전제가 깨졌다: ${what}`);
};
// 이 편의 그림 · 자막은 아래 전제로 썼다. corpus 나 단어를 바꿔 달라지면 바로 알린다
need(MERGES.length === NUM_MERGES, "merge 10번");
need(MERGES[0].ties.length === 3, "첫 merge 는 세 쌍이 동률");
need(
	MERGES[0].a === "e" && MERGES[0].b === "s",
	"첫 merge 는 e + s (newest 와 widest 에 나온다)",
);
need(!WORDS.includes(NEW_WORD), "lowest 는 학습 자료에 없다");
need(!WORDS.includes(SECOND_WORD), "newer 는 학습 자료에 없다");
need(ENC.tokens.length === 2, "lowest 는 두 token");
need(
	applied(ENC).length === 5 && applied(ENC).every((s, i) => s.rank === i + 1),
	"lowest 에는 merge 1~5 가 차례로 적용된다",
);
need(applied(ENC2).length === 2, "newer 에는 merge 둘이 적용된다");
need(
	TABLES.every((t) => t.length >= PAIR_ROWS),
	"쌍 표는 늘 다섯 줄을 채운다",
);
need(
	[...NEW_WORD, ...SECOND_WORD].every((ch) => LETTERS.includes(ch)),
	"두 단어의 글자는 모두 vocabulary 에 있다",
);
need(!LETTERS.includes(NEW_CHAR), "한 은 글자 vocabulary 에 없다");

// corpus 에서 통째로 한 symbol 이 된 단어 (가장 먼저 그렇게 된 것). 자막이 가리킨다
const wholeAt = (k) => STATES[k].words.find((w) => w.syms.length === 1) ?? null;
const FIRST_WHOLE = STATES.findIndex((_, k) => wholeAt(k));
need(FIRST_WHOLE > 0, "통째로 한 symbol 이 되는 단어가 있다");
export const WHOLE = {
	rank: FIRST_WHOLE,
	word: wholeAt(FIRST_WHOLE).word,
	index: STATES[FIRST_WHOLE].words.findIndex((w) => w.syms.length === 1),
};

/*
 * GPT-2 의 byte-level BPE. 값은 tiktoken 0.14.0 (github.com/openai/tiktoken 태그 0.14.0) 의 encoding "gpt2" 로
 * 직접 센 것이다. 같은 문장을 openai/gpt-2 의 src/encoder.py (commit 9b63575) 와 공개 encoder.json · vocab.bpe 로
 * 다시 잘라 같은 결과를 확인했다.
 *   bytes · merges · special: mergeable rank 50,256개 가운데 1 byte 가 256개, 여러 byte 가 50,000개(vocab.bpe 의
 *     merge 줄 수와 같다), special token 은 <|endoftext|> 하나. 합이 논문 2.3절의 50,257 이다.
 *   samples[].tokens: token 마다 그 token 의 byte 값들.
 *   hangulTokens: vocabulary 안에서 UTF-8 로 풀었을 때 한글 음절(U+AC00~U+D7A3)을 하나라도 온전히 담은 token 의 수.
 */
export const GPT2 = {
	tool: "tiktoken 0.14.0",
	encoding: "gpt2",
	bytes: 256,
	merges: 50000,
	special: 1,
	specialName: "<|endoftext|>",
	total: 50257,
	hangulTokens: 0,
	samples: [
		{
			lang: "영어",
			text: "I go to school.",
			tokens: [
				[73],
				[32, 103, 111],
				[32, 116, 111],
				[32, 115, 99, 104, 111, 111, 108],
				[46],
			],
		},
		{
			lang: "한국어",
			text: "나는 학교에 간다.",
			tokens: [
				[235],
				[130],
				[152],
				[235],
				[138],
				[148],
				[32],
				[237, 149],
				[153],
				[234],
				[181],
				[144],
				[236],
				[151],
				[144],
				[32],
				[234],
				[176],
				[132],
				[235, 139],
				[164],
				[46],
			],
		},
	],
};
need(
	GPT2.bytes + GPT2.merges + GPT2.special === GPT2.total,
	"GPT-2 vocabulary 의 합",
);
// 문장의 UTF-8 byte 는 TextEncoder 로 센다. token 의 byte 를 이으면 문장의 byte 열과 같아야 한다
for (const s of GPT2.samples) {
	s.utf8 = utf8(s.text);
	need(
		s.tokens.flat().join() === s.utf8.join(),
		`${s.text} 의 token 을 이으면 원문 byte 열이다`,
	);
}
export const [SAMPLE_EN, SAMPLE_KO] = GPT2.samples;

/*
 * 같은 한국어 문장(SAMPLE_KO)을 다른 encoding 으로 자른 결과. tiktoken 0.14.0 의 encoding "cl100k_base" ·
 * "o200k_base" 로 직접 센 것이다 (GPT2 와 같은 도구 · 같은 버전). tokens 는 token 마다 그 token 의 byte 값들.
 * 05 의 22 token 이 GPT-2 의 vocabulary 에서 나온 수이지 한국어의 성질이 아님을 보이는 데 쓴다.
 */
export const OTHER_ENCODINGS = [
	{
		tool: "tiktoken 0.14.0",
		encoding: "cl100k_base",
		tokens: [
			[235, 130, 152],
			[235, 138, 148],
			[32, 237, 149],
			[153],
			[234, 181],
			[144],
			[236, 151, 144],
			[32, 234, 176],
			[132],
			[235, 139, 164],
			[46],
		],
	},
	{
		tool: "tiktoken 0.14.0",
		encoding: "o200k_base",
		tokens: [
			[235, 130, 152, 235, 138, 148],
			[32, 237, 149, 153, 234, 181, 144],
			[236, 151, 144],
			[32, 234, 176, 132],
			[235, 139, 164],
			[46],
		],
	},
];
for (const o of OTHER_ENCODINGS) {
	need(o.tool === GPT2.tool, `${o.encoding} 도 같은 도구 · 버전으로 셌다`);
	need(
		o.tokens.flat().join() === SAMPLE_KO.utf8.join(),
		`${o.encoding} 의 token 을 이으면 원문 byte 열이다`,
	);
}

// 공백을 눈에 보이게 적는 글자
export const SPACE_MARK = "␣";
// token 의 byte 를 화면 글자로: 전부 ASCII 글자면 그 글자(공백은 ␣), 아니면 두 자리 16진수
export function byteLabel(bytes) {
	const ascii = bytes.every((b) => b >= 0x20 && b <= 0x7e);
	if (!ascii) return bytes.map(hex).join(" ");
	return bytes
		.map((b) => (b === 0x20 ? SPACE_MARK : String.fromCharCode(b)))
		.join("");
}
export const comma = (n) => n.toLocaleString("en-US");

// ───────── 단계와 연출 시각표 ─────────

// 단계가 시작하는 시각 (= 그 장면이 실제로 시작하는 시각)
export const S = {
	why: 0,
	learn: 16.1,
	loop: 33.5,
	encode: 49.2,
	bytes: 67.8,
	recap: 86.7,
};
export const DURATION = 98.9;

// poster: 정지 중에 단계로 옮겨 갈 때 보여 줄 시각. 그 단계의 내용이 다 나오고 마지막 자막의 강조색 전환도 끝난 뒤다
export const STEPS = [
	["why", "문제: 어디서 자를까", 15.5],
	["learn", "학습: 쌍을 세고 합친다", S.loop - 0.6],
	["loop", "되풀이: merge 표가 쌓인다", S.encode - 0.6],
	["encode", "부호화: 새 단어를 자른다", S.bytes - 0.6],
	["bytes", "byte-level BPE (GPT-2)", S.recap - 0.6],
	["recap", "얻는 것과 주의할 점", DURATION - 1.4],
].map(([id, title, poster], i, all) => ({
	id,
	label: String(i + 1).padStart(2, "0"),
	title,
	start: S[id],
	end: i + 1 < all.length ? S[all[i + 1][0]] : DURATION,
	poster,
}));

// 단계 안에서 자막이 바뀌는 시각(초). 자막마다 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)을 채우도록 잡았다
export const CUT = {
	word: 4.4,
	char: 8.9,
	bpe: 12.3,
	count: S.learn + 4.1,
	pick: S.learn + 8.9,
	merge: S.learn + 12.6,
	grow: S.loop + 4.3,
	stop: S.loop + 11.1,
	apply: S.encode + 3.4,
	result: S.encode + 9,
	second: S.encode + 13.8,
	utf8: S.bytes + 4.6,
	vocab: S.bytes + 8.5,
	count2: S.bytes + 13.7,
	limit: S.recap + 4.7,
	next: S.recap + 8.5,
};

// 연출 시각표 (초). 그리기(stage.js)와 로그 · 효과음 큐가 같은 값을 쓴다
export const TL = {
	side: 0.4,
	// 01: 세 방식
	corpusLine: 0.4,
	wordLine: 1,
	cards: [CUT.word + 0.2, CUT.char + 0.2, CUT.bpe + 0.2],
	// 카드가 나온 뒤 결과 칸이 나오기까지
	cardResult: 1.1,
	// 02: corpus 가 나오고, 글자로 쪼개지고, </w> 가 붙는다
	corpus: S.learn + 0.3,
	splitAt: S.learn + 1.5,
	endMark: S.learn + 2.4,
	tables: S.learn + 3,
	pairs: CUT.count + 0.2,
	focus: CUT.count + 1.5,
	tie: CUT.pick + 0.2,
	// 03: 학습이 끝난 뒤 쌍 표가 마지막 상태를 보이고 vocabulary 크기가 반짝인다
	done: S.loop + 13.9,
	// 04
	encodeIn: S.encode + 0.3,
	scroll: S.encode + 0.2,
	scrollDur: 0.8,
	input: S.encode + 0.5,
	split: S.encode + 1.6,
	walk: CUT.apply + 0.3,
	applyDur: 0.7,
	// 맞는 쌍을 찾아 표시한 뒤 새 줄이 나오기까지
	applyLag: 0.3,
	skipDur: 0.3,
	result: CUT.result + 0.2,
	second: CUT.second + 0.2,
	secondSplit: CUT.second + 0.6,
	secondWalk: CUT.second + 1,
	secondSkip: 0.12,
	secondApply: 0.7,
	// 맞는 쌍을 찾아 줄이 나온 뒤 그 줄 안에서 합쳐지기까지
	secondLag: 0.3,
	secondFuse: 0.4,
	// 05
	unkCard: S.bytes + 0.3,
	unk: S.bytes + 1,
	byteCard: S.bytes + 2.7,
	asciiBytes: CUT.utf8 + 0.2,
	hangulBytes: CUT.utf8 + 1.2,
	sum: CUT.vocab + 0.2,
	sumGap: 0.5,
	sample: CUT.count2 + 0.2,
	sampleKo: CUT.count2 + 1.2,
	chipGap: 0.05,
	// 06
	recap: S.recap + 0.3,
};

// 학습 한 바퀴의 시각. recount: 쌍 표가 그 상태로 다시 세어진다 · select: 가장 많은 쌍을 고른다(corpus 의 그 쌍도
// 함께 강조된다) · fuse: corpus 에서 합쳐지기 시작한다 · row: merge 표에 적히고 vocabulary 에 symbol 이 는다
const lap = (recount, toSelect, toFuse, fuseDur, toRow) => ({
	recount,
	select: recount + toSelect,
	fuse: recount + toFuse,
	fuseDur,
	row: recount + toRow,
});
export const LAPS = MERGES.map((_, i) => {
	// 첫 바퀴는 02 의 자막을 따라 천천히 간다
	if (i === 0) {
		return {
			recount: TL.pairs,
			select: CUT.pick + 1.7,
			fuse: CUT.merge + 0.4,
			fuseDur: 0.7,
			row: CUT.merge + 1.3,
		};
	}
	if (i <= 2) return lap(S.loop + 0.3 + (i - 1) * 2, 0.5, 0.9, 0.5, 1.4);
	if (i <= 7) return lap(CUT.grow + 0.2 + (i - 3) * 0.9, 0.25, 0.4, 0.35, 0.75);
	return lap(CUT.stop + 0.2 + (i - 8) * 1.1, 0.3, 0.5, 0.4, 0.9);
});
need(
	LAPS.every((l, i) => i === 0 || l.recount > LAPS[i - 1].row),
	"학습 바퀴는 앞 바퀴가 끝난 뒤에 시작한다",
);
need(LAPS[LAPS.length - 1].row < TL.done, "학습은 03 안에서 끝난다");

// t 까지 끝난 merge 수 (merge 표에 적힌 수)
export const mergedAt = (t) => LAPS.filter((l) => t >= l.row).length;
// t 에 쌍 표가 보이는 상태: k 번째 상태는 k+1 번째 바퀴가 다시 셀 때부터 보인다. 마지막 상태는 학습이 끝난 뒤
export function tableAt(t) {
	if (t >= TL.done) return STATES.length - 1;
	let k = 0;
	for (let i = 0; i < LAPS.length; i++) if (t >= LAPS[i].recount) k = i;
	return k;
}

// 부호화: merge 표를 1번부터 차례로 본다. at 은 포인터가 그 줄에 닿는 시각, show 는 새 줄이 나오는 시각
function walk(enc, from, applyDur, skipDur, lag) {
	let clock = from;
	const out = enc.steps.map((s) => {
		const at = clock;
		clock += s.applied ? applyDur : skipDur;
		return { ...s, t: at, show: s.applied ? at + lag : null };
	});
	return { steps: out, end: clock };
}
export const WALK = walk(ENC, TL.walk, TL.applyDur, TL.skipDur, TL.applyLag);
export const WALK2 = walk(
	ENC2,
	TL.secondWalk,
	TL.secondApply,
	TL.secondSkip,
	TL.secondLag,
);
need(WALK.end <= CUT.result, "lowest 의 부호화는 결과 자막 전에 끝난다");
export const SECOND_DONE = WALK2.end + 0.1;
// 결과가 로그에 적히고(+0.1) 다 나타난 뒤(0.45초)에 poster 가 온다
need(
	SECOND_DONE + 0.7 <= STEPS[3].poster,
	"newer 의 부호화는 04 의 poster 전에 끝난다",
);

// ───────── 자막 ─────────

// 자막 안의 "GPT-2": 붙임표 뒤에서 줄이 갈리지 않게 word joiner(U+2060)를 넣는다
const GPT2_NAME = "GPT-\u20602";
const n = (x) => `<em>${x}</em>`;
const em = (cls, x) => `<em class="${cls}">${x}</em>`;
const esc = (s) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");
const END_HTML = esc(END);
const m0 = MERGES[0];
const m1 = MERGES[1];
const m2 = MERGES[2];
// 첫 쌍이 나오는 단어와 그 빈도 (자막의 "newest 6번, widest 3번")
const m0Words = CORPUS.filter((_, w) => m0.at[w].length > 0);
need(m0Words.length === 2, "첫 쌍은 두 단어에 나온다");
const vocabEnd = STATES[STATES.length - 1].vocab;
// 통째로 한 symbol 이 되는 merge 의 바퀴가 시작하는 시각
const WHOLE_AT = LAPS[WHOLE.rank - 1].recount;
need(
	WHOLE_AT > CUT.grow && WHOLE_AT < CUT.stop,
	"newest 자막은 03 의 둘째 · 넷째 자막 사이에 뜬다",
);
const leftover = ENC2.tokens.length - 1;

// 자막. 다음 자막이 시작할 때까지 보인다. 숫자와 symbol 은 모델에서 읽는다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `Transformer 는 문장을 ${em("blue", "token")}&nbsp;으로 잘라 읽는다. 어디서&nbsp;자를지가 문제다.`,
	},
	{
		start: CUT.word,
		html: `단어 단위로 자르면 vocabulary 에 없는 단어는 ${em("red", "&lt;unk&gt;")}&nbsp;가&nbsp;된다. OOV(Out-Of-Vocabulary) 문제다.`,
	},
	{
		start: CUT.char,
		html: `글자 단위로 자르면 OOV 가 거의 없지만 sequence&nbsp;가&nbsp;${em("yellow", "길어진다")}.`,
	},
	{
		start: CUT.bpe,
		html: `BPE(Byte Pair Encoding) 는 그 사이다. 자주 붙어 나오는 글자 묶음을 ${em("green", "token 하나")}로&nbsp;만든다.`,
	},
	{
		start: S.learn + 0.1,
		html: `학습은 단어와 빈도에서 시작한다. 단어를 글자로 쪼개고 끝에 ${n(END_HTML)}&nbsp;를 붙인다.`,
	},
	{
		start: CUT.count,
		html: `이웃한 두 symbol 의 ${em("yellow", "쌍")}마다 빈도를 센다. ${m0.a}&nbsp;${m0.b}&nbsp;는 ${m0Words.map(([w, f]) => `${w}&nbsp;${f}번`).join(", ")}을 더해 ${m0.count}번이다.`,
	},
	{
		start: CUT.pick,
		html: `가장 많은 쌍을 고른다. ${m0.count}번이 ${em("yellow", `${m0.ties.length}쌍`)}이라 이 예시에서는 먼저&nbsp;센&nbsp;쌍&nbsp;${em("green", `${m0.a}&nbsp;${m0.b}`)}&nbsp;를 고른다.`,
	},
	{
		start: CUT.merge,
		html: `고른 쌍을 corpus 전체에서 하나로 합친다. ${em("green", m0.merged)}&nbsp;가 새&nbsp;symbol&nbsp;이 되어 merge 표 1번에 적힌다.`,
	},
	{
		start: S.loop + 0.1,
		html: `다시 세고, 다시 합친다. ${m1.a}&nbsp;와 ${m1.b}&nbsp;가 ${em("green", esc(m1.merged))}, ${m2.a}&nbsp;와&nbsp;${esc(m2.b)}&nbsp;가 ${em("green", esc(m2.merged))}&nbsp;가 된다.`,
	},
	{
		start: CUT.grow,
		html: `합칠수록 ${n("vocabulary")}&nbsp;는 늘고 corpus 는 짧아진다.`,
	},
	{
		// 그 단어가 한 symbol 로 합쳐지는 바퀴가 시작할 때 띄운다
		start: WHOLE_AT,
		html: `자주 나오는 ${WHOLE.word}&nbsp;는 통째로 ${em("green", "한 symbol")}&nbsp;이 된다.`,
	},
	{
		start: CUT.stop,
		html: `merge 횟수는 미리 정하는 값이다. 이 예시는 ${NUM_MERGES}번에서 멈춰 vocabulary 가 ${n(`${vocabEnd}개`)}다.`,
	},
	{
		start: S.encode + 0.1,
		html: `이제 학습에 없던 단어 ${em("blue", NEW_WORD)}&nbsp;를 자른다. 먼저&nbsp;글자로&nbsp;쪼갠다.`,
	},
	{
		start: CUT.apply,
		html: `merge 표를 ${n("1번부터 차례로")} 적용한다. 맞는 쌍이 있으면 합치고 없으면 넘어간다.`,
	},
	{
		start: CUT.result,
		html: `${NEW_WORD} 는 ${ENC.tokens.map((x) => em("green", esc(x))).join(" 와 ")}, ${ENC.tokens.length} token 이 된다. 처음&nbsp;보는&nbsp;단어도 아는 조각으로 표현된다.`,
	},
	{
		start: CUT.second,
		html: `맞는 쌍이 없으면 글자가 그대로 남는다. ${em("blue", SECOND_WORD)}&nbsp;는 ${ENC2.tokens[0]}&nbsp;뒤로 ${em("yellow", `${leftover} symbol`)}&nbsp;이 남아 ${ENC2.tokens.length} token 이다.`,
	},
	{
		start: S.bytes + 0.1,
		html: `글자에서 시작하면 처음 보는 글자는 여전히 ${em("red", "OOV")}&nbsp;다.`,
	},
	{
		// 약자 풀이로 세 줄이 되어 둘로 나눴다. 뒤 문장은 byte 카드가 나올 때 띄운다
		start: TL.byteCard,
		html: `${GPT2_NAME}(Generative Pre-trained Transformer 2)&nbsp;는 ${em("cyan", "byte")}&nbsp;${GPT2.bytes}개에서 시작한다.`,
	},
	{
		start: CUT.utf8,
		// 8-bit 의 붙임표 뒤에 word joiner(U+2060)를 넣어 Format 8-bit 를 한 줄에 둔다
		html: `어떤 글자든 UTF-8(Unicode Transformation Format&nbsp;8-\u2060bit) ${em("cyan", "byte 열")}이라 OOV 가 없다.`,
	},
	{
		// 약자 풀이로 세 줄이 되어 둘로 나눴다. 뒤 문장은 byte 카드의 두 메모(ASCII · 한글)를 짚으므로 한글 행의
		// 메모가 나온 뒤(stage.js 의 byte 행: 칩 0.1초 간격 + 0.1초 = TL.hangulBytes + 0.4)에 띄운다. 0.6 은 앞뒤
		// 자막의 읽기 시간 비율로 나눈 자리라, readingStretch 가 두 구간을 같은 배율(약 3.2배)로 늘인다
		start: TL.hangulBytes + 0.6,
		html: `ASCII(American Standard Code for Information Interchange) 는 글자당 ${utf8(ASCII_WORD).length / ASCII_WORD.length}&nbsp;byte, 한글은 ${utf8(NEW_CHAR).length}&nbsp;byte&nbsp;다.`,
	},
	{
		start: CUT.vocab,
		html: `merge ${comma(GPT2.merges)}개와 특수 token ${GPT2.special}개를 더해 ${GPT2_NAME}&nbsp;의&nbsp;vocabulary&nbsp;는 ${n(`${comma(GPT2.total)}개`)}다.`,
	},
	{
		start: CUT.count2,
		html: `${GPT2_NAME} tokenizer 로 세면 같은 뜻의 영어 문장은 ${SAMPLE_EN.tokens.length}&nbsp;token, 한국어 문장은 ${em("red", `${SAMPLE_KO.tokens.length} token`)}&nbsp;이다.`,
	},
	{
		start: S.recap + 0.1,
		html: `BPE 는 가장 많은 쌍을 거듭 합쳐 vocabulary 를 만든다. 처음 보는 단어도 ${em("green", "조각으로")} 표현한다.`,
	},
	{
		start: CUT.limit,
		html: `대신 token 수는 글자 수와 다르고, tokenizer&nbsp;마다&nbsp;결과가 ${em("red", "다르다")}.`,
	},
	{
		start: CUT.next,
		html: `이렇게 얻은 token 의 번호가 ${em("blue", "Transformer")}&nbsp;의&nbsp;입력이&nbsp;된다.`,
	},
].map((c, i, all) => ({
	...c,
	// 마지막 자막은 end 를 duration 뒤로 두어 끝 화면(t = duration)에도 남게 한다
	end: i + 1 < all.length ? all[i + 1].start : DURATION + 1,
}));
// 단계 경계에서는 앞 자막이 단계 끝에 맞춰 사라지고 새 자막이 0.1초 뒤에 뜬다
for (const c of CAPTIONS) {
	const step = STEPS.find((s) => Math.abs(s.start + 0.1 - c.end) < 1e-6);
	if (step) c.end = step.start;
}

// ───────── side 의 코드 ─────────
// bpe.py: 화면의 계산과 같은 일을 하는 코드. 이 29줄만으로 돌고, 아래처럼 부르면 화면의 merge 표와 token 이 나온다.
//   words = {tuple(w) + ("</w>",): f for w, f in [("low", 5), ("lower", 2), ("newest", 6), ("widest", 3)]}
//   merges = learn(words, 10); encode("lowest", merges)
// learn 의 `max(pairs, key=pairs.get)` 는 논문 Algorithm 1 의 그 줄이다. 동률이면 먼저 센 쌍이 나온다 (Python 3.7 이상)
export const CODE = [
	"from collections import Counter",
	'# words = {("l","o","w","</w>"): 5, ...}',
	"def learn(words, n):",
	"    merges = []",
	"    for _ in range(n):",
	"        pairs = Counter()",
	"        for w, freq in words.items():",
	"            for pair in zip(w, w[1:]):",
	"                pairs[pair] += freq",
	"        best = max(pairs, key=pairs.get)",
	"        words = {merge(w, best): f",
	"            for w, f in words.items()}",
	"        merges.append(best)",
	"    return merges",
	"",
	"def merge(w, pair):",
	"    out = []",
	"    for s in w:",
	"        if out and (out[-1], s) == pair:",
	"            out[-1] += s",
	"        else:",
	"            out.append(s)",
	"    return tuple(out)",
	"",
	"def encode(text, merges):",
	'    w = tuple(text) + ("</w>",)',
	"    for pair in merges:",
	"        w = merge(w, pair)",
	"    return w",
];
export const CODE_LINE = {
	words: 1,
	loop: 4,
	count: [5, 6, 7, 8],
	best: 9,
	merge: [10, 11],
	append: 12,
	done: 13,
	split: 25,
	apply: [26, 27],
	result: 28,
};
// 코드 창이 한 번에 보이는 줄 수와, 04 에서 encode 가 보이게 넘기는 줄 수
export const CODE_ROWS = 15;
export const CODE_SCROLL = CODE.length - CODE_ROWS;

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 입력 blue · 세는 중 yellow · 고름 · 결과 green · OOV · 비용 red · byte cyan. 그 밖은 회색 점이다

const show = (syms) => syms.join(" ");
const dots = (syms) => syms.join(" · ");
const last = STATES[STATES.length - 1];
const rankList = (enc) =>
	applied(enc)
		.map((s) => s.rank)
		.join(" · ");
const charBytes = utf8(NEW_CHAR);

export const LOG_ENTRIES = [
	{
		t: TL.cards[0] + TL.cardResult + 0.1,
		tone: "bad",
		title: `단어 단위  "${NEW_WORD}"`,
		detail: `<unk> · vocabulary ${WORDS.length}개에 없다`,
	},
	{
		t: TL.cards[1] + TL.cardResult + 0.4,
		tone: "yellow",
		title: `글자 단위  "${NEW_WORD}"`,
		detail: `${show([...NEW_WORD])} · ${NEW_WORD.length} token`,
	},
	{
		t: TL.cards[2] + TL.cardResult + 0.3,
		tone: "good",
		title: `BPE  "${NEW_WORD}"`,
		detail: `${dots(ENC.tokens)} · ${ENC.tokens.length} token`,
	},
	{
		t: TL.endMark + 0.2,
		tone: "blue",
		title: `corpus  단어 ${WORDS.length}종`,
		detail: `symbol ${STATES[0].symbols}개 · vocabulary ${STATES[0].vocab}개`,
	},
	{
		t: TL.focus + 0.2,
		tone: "yellow",
		title: `count  쌍 ${STATES[0].pairs.length}종`,
		detail: `${m0.a} ${m0.b} = ${m0Words.map(([, f]) => f).join(" + ")} = ${m0.count}`,
	},
	{
		t: LAPS[0].select + 0.1,
		tone: "good",
		title: `best  ${m0.a} ${m0.b} · ${m0.count}번`,
		detail: `동률 ${m0.ties.length}쌍 가운데 먼저 센 쌍`,
	},
	...MERGES.map((m, i) => ({
		t: LAPS[i].row + 0.05,
		title: `merge ${m.rank}  ${m.a} + ${m.b} → ${m.merged}`,
		detail: `${m.count}번 · symbol ${STATES[i].symbols} → ${STATES[i + 1].symbols}`,
	})),
	{
		t: TL.done + 0.2,
		tone: "good",
		title: `learn 끝  merge ${MERGES.length}번`,
		detail: `vocabulary ${last.vocab}개 · symbol ${last.symbols}개`,
	},
	{
		t: TL.split + 0.2,
		tone: "blue",
		title: `encode("${NEW_WORD}")`,
		detail: `${show(ENC.start)} · ${ENC.start.length} symbol`,
	},
	{
		t: TL.result + 0.1,
		tone: "good",
		title: `→ ${dots(ENC.tokens)} · ${ENC.tokens.length} token`,
		detail: `merge ${rankList(ENC)} 적용`,
	},
	{
		t: SECOND_DONE + 0.1,
		tone: "yellow",
		title: `encode("${SECOND_WORD}") → ${ENC2.tokens.length} token`,
		detail: `${dots(ENC2.tokens)} · merge ${rankList(ENC2)} 적용`,
	},
	{
		t: TL.unk + 0.1,
		tone: "bad",
		title: `글자 vocabulary  "${NEW_CHAR}"`,
		detail: "<unk> · 처음 보는 글자",
	},
	{
		t: TL.hangulBytes + 0.3,
		tone: "cyan",
		title: `"${NEW_CHAR}".encode("utf-8")`,
		detail: `${charBytes.map(hex).join(" ")} · ${charBytes.length} byte`,
	},
	{
		t: TL.sum + 3 * TL.sumGap + 0.1,
		tone: "accent",
		title: `GPT-2 vocabulary ${comma(GPT2.total)}`,
		detail: `byte ${GPT2.bytes} + merge ${comma(GPT2.merges)} + 특수 ${GPT2.special}`,
	},
	{
		t: TL.sample + 0.4,
		tone: "blue",
		title: `${GPT2.encoding}  "${SAMPLE_EN.text}"`,
		detail: `${SAMPLE_EN.utf8.length} byte → ${SAMPLE_EN.tokens.length} token`,
	},
	{
		t: TL.sampleKo + 1.3,
		tone: "bad",
		title: `${GPT2.encoding}  "${SAMPLE_KO.text}"`,
		detail: `${SAMPLE_KO.utf8.length} byte → ${SAMPLE_KO.tokens.length} token`,
	},
	{
		// "tokenizer 마다 결과가 다르다" 자막의 근거: 같은 문장을 세 encoding 으로 센 수
		t: CUT.limit + 0.3,
		tone: "bad",
		title: "같은 한국어 문장의 token 수",
		detail: [
			[GPT2.encoding, SAMPLE_KO.tokens.length],
			...OTHER_ENCODINGS.map((o) => [o.encoding, o.tokens.length]),
		]
			.map(([name, count]) => `${name} ${count}`)
			.join(" · "),
	},
].sort((a, b) => a.t - b.t);

// ───────── 하단 상태 줄 ─────────

const rowTimes = LAPS.map((l) => l.row);
// 부호화하는 단어의 symbol 수가 바뀌는 시각
const encTimes = [
	TL.split,
	...WALK.steps.filter((s) => s.applied).map((s) => s.show),
];

export function statusAt(t) {
	const k = mergedAt(t);
	const st = STATES[k];
	const learning = t >= TL.corpus;
	const items = [
		{
			label: "merge",
			value: learning ? `${k}/${NUM_MERGES}` : "-",
			tone: learning ? "accent" : undefined,
			changedAt: rowTimes,
		},
		{
			label: "vocabulary",
			value: learning ? String(st.vocab) : "-",
			changedAt: rowTimes,
		},
		{
			label: "corpus symbol",
			value: learning ? String(st.symbols) : "-",
			changedAt: rowTimes,
		},
	];
	// 04 부터: lowest 의 지금 symbol 수. 끝나면 token 수다
	let count = null;
	if (t >= TL.split) {
		count = ENC.start.length;
		for (const s of WALK.steps) {
			if (s.applied && t >= s.show) count = s.syms.length;
		}
	}
	const done = t >= TL.result;
	items.push({
		label: NEW_WORD,
		value: count == null ? "-" : `${count} ${done ? "token" : "symbol"}`,
		tone: done ? "good" : count == null ? undefined : "blue",
		changedAt: [...encTimes, TL.result],
	});
	if (t >= TL.sum + 3 * TL.sumGap) {
		items.push({
			label: "GPT-2 vocabulary",
			value: comma(GPT2.total),
			tone: "accent",
			changedAt: TL.sum + 3 * TL.sumGap,
		});
	}
	return items;
}

// ───────── 06 의 정리 ─────────
// 한 줄은 40px 글자로 main 폭 안에 들어가야 한다
export const RECAP = [
	{
		title: "얻는 것",
		mark: "+",
		tone: "good",
		items: [
			"처음 보는 단어도 아는 조각으로 표현한다",
			"byte 에서 시작하면 OOV 가 없다 (GPT-2)",
		],
	},
	{
		title: "정해지는 방식",
		mark: "·",
		tone: "info",
		items: [
			"가장 많은 쌍을 거듭 합쳐 merge 표를 만든다",
			"merge 횟수가 vocabulary 크기를 정한다",
		],
	},
	{
		title: "주의할 점",
		mark: "−",
		tone: "bad",
		items: [
			"token 수는 글자 수 · 단어 수와 다르다",
			"tokenizer 가 다르면 같은 문장도 다르게 잘린다",
		],
	},
];
