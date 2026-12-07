/*
 * Inverted Index · BM25 편의 데이터와 계산. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 문서는 가상의 로그 8줄이다. 화면 · 자막 · 로그 · 상태 줄의 숫자(token 수, postings, idf, 점수, 순위)는
 * 손으로 적지 않고 전부 여기서 계산한 값이다.
 *
 * 점수 식은 Apache Lucene 10.6.0 의 BM25Similarity 와 같다
 * (lucene/core/src/java/org/apache/lucene/search/similarities/BM25Similarity.java):
 *   idf   = log(1 + (docCount - docFreq + 0.5) / (docFreq + 0.5))        101~104행
 *   tf 항 = freq / (freq + k1 * (1 - b + b * dl / avgdl))                292행
 *   점수  = boost * idf * tf 항, boost 는 1                              273행
 *   기본값 k1 = 1.2, b = 0.75                                            97~99행
 *   avgdl = sumTotalTermFreq / docCount                                  106~109행
 * Lucene 은 문서 길이를 1바이트로 줄여 저장하지만 39 이하는 그대로다 (SmallFloat.intToByte4, BM25Similarity 283행).
 * 이 문서들은 가장 긴 것이 token 10개라 길이가 정확하다. 같은 문서를 Lucene 10.6.0 으로 색인해 검색하면
 * 순위가 같고, 점수는 소수 여섯째 자리까지 같다 (Lucene 은 float, 여기는 double 이라 차이는 최대 5.6e-8).
 *
 * 단순화: token 은 소문자로 바꾸고 공백으로만 나눈다. 구두점 · 어간(stemming) · stop word 는 다루지 않는다.
 * 이 문서들은 글자 · 숫자 · 공백뿐이라 Lucene StandardAnalyzer(StandardTokenizer + LowerCaseFilter)의 결과와 같다.
 */

// 가상의 로그 8줄. 문장 첫 글자와 API 가 대문자라 소문자화가 보인다.
// D2 는 error 가 세 번(tf 포화), D6 은 긴 문서(길이 정규화), D7 은 뜻은 timeout 이지만 그 단어가 없는 문서다
export const DOCS = [
	"Timeout error on API gateway",
	"Error log shows error after error",
	"Disk full error on node1",
	"Retry after timeout",
	"Node2 restarted after error",
	"API retry hit a timeout on node2 after node1 restarted",
	"Request timed out on node2",
	"Unknown gateway error",
];

// 01 에서 색인 없이 찾는 단어, 03 부터의 query
export const SCAN_WORD = "timeout";
export const QUERY = "timeout error";

// Lucene BM25Similarity 의 기본값
export const K1 = 1.2;
export const B = 0.75;
export const TOP_K = 3;

export const docName = (i) => `D${i + 1}`;

// 단순화한 analyzer: 소문자로 바꾸고 공백으로 나눈다
export const tokenize = (text) => text.toLowerCase().split(" ");

// Lucene 의 idf. 로그 안에 1 을 더해 늘 양수다
export const idfOf = (n, N) => Math.log(1 + (N - n + 0.5) / (n + 0.5));
// 1 을 더하지 않는 원래 식 (Robertson & Zaragoza 2009, 식 3.3). n 이 N 의 절반을 넘으면 음수다
export const idfClassic = (n, N) => Math.log((N - n + 0.5) / (n + 0.5));
// TF-IDF 에서 흔히 쓰는 다른 idf: ln(N / n). "tf × idf 는 변형마다 순서가 다르다" 는 각주의 숫자에만 쓴다
export const idfPlain = (n, N) => Math.log(N / n);
// 길이 정규화: 1 − b + b × dl / avgdl
export const normOf = (dl, avgdl) => 1 - B + (B * dl) / avgdl;
// tf 항: tf / (tf + k1 × norm). tf 가 커져도 1 을 넘지 않는다
export const tfPartOf = (tf, norm) => tf / (tf + K1 * norm);

// 화면에 쓰는 숫자 표기. 인수(idf, tf 항)는 소수 셋째 자리, 결과(점수)는 둘째 자리까지 쓴다.
// 그래야 화면의 인수를 곱하거나 더해 둘째 자리로 반올림한 값이 화면의 결과와 같다
export const f3 = (x) => x.toFixed(3);
export const f2 = (x) => x.toFixed(2);

export function buildModel() {
	// ── 문서와 token
	const docs = DOCS.map((text, id) => {
		const raws = text.split(" ");
		const terms = tokenize(text);
		let at = 0;
		const tokens = terms.map((term, k) => {
			const tok = {
				raw: raws[k],
				term,
				changed: raws[k] !== term,
				// 문서 글자 안에서 이 token 이 시작하는 칸과 가운데 칸 (고정폭 글꼴의 글자 수)
				start: at,
				mid: at + term.length / 2,
			};
			at += term.length + 1;
			return tok;
		});
		return {
			id,
			name: docName(id),
			text,
			lower: terms.join(" "),
			tokens,
			dl: tokens.length,
		};
	});
	const N = docs.length;
	const totalTokens = docs.reduce((sum, d) => sum + d.dl, 0);
	const avgdl = totalTokens / N;

	// ── inverted index: term → postings [{ doc, tf }]. 문서 순서대로 넣으므로 postings 는 docID 오름차순이다
	const byTerm = new Map();
	for (const d of docs) {
		const counts = new Map();
		for (const tok of d.tokens)
			counts.set(tok.term, (counts.get(tok.term) ?? 0) + 1);
		// 문서 안에서 term 이 처음 나온 순서 (Python Counter 의 순서와 같다)
		d.counts = [...counts].map(([term, tf]) => ({ term, tf }));
		for (const { term, tf } of d.counts) {
			if (!byTerm.has(term)) byTerm.set(term, []);
			byTerm.get(term).push({ doc: d.id, tf });
		}
	}
	// 화면의 색인은 term 을 사전순으로 놓는다
	const terms = [...byTerm.keys()].sort().map((term, row) => ({
		term,
		row,
		n: byTerm.get(term).length,
		postings: byTerm.get(term),
	}));
	const termOf = new Map(terms.map((t) => [t.term, t]));
	const postingsCount = terms.reduce((sum, t) => sum + t.n, 0);

	// ── 01: 색인 없이 찾기. 모든 문서의 모든 token 을 차례로 비교한다
	const scanSteps = [];
	const scanHits = [];
	for (const d of docs) {
		let tf = 0;
		d.tokens.forEach((tok, k) => {
			const match = tok.term === SCAN_WORD;
			if (match) tf++;
			scanSteps.push({ doc: d.id, tok: k, match });
		});
		if (tf > 0) scanHits.push({ doc: d.id, tf });
	}

	// ── 03: query 를 같은 방법으로 쪼개고 term 마다 postings 를 읽는다
	const queryTerms = tokenize(QUERY).map((term) => {
		const entry = termOf.get(term);
		const n = entry ? entry.n : 0;
		return {
			term,
			n,
			postings: entry ? entry.postings : [],
			idf: idfOf(n, N),
			idfClassic: idfClassic(n, N),
			idfPlain: idfPlain(n, N),
			// 화면에 푸는 식의 분자 · 분모
			num: N - n + 0.5,
			den: n + 0.5,
		};
	});
	const postingsRead = queryTerms.reduce(
		(sum, q) => sum + q.postings.length,
		0,
	);

	// ── 04 · 05: 후보마다 term 별 점수를 더한다. 한 term 이라도 나온 문서가 후보다 (OR)
	const candOf = new Map();
	queryTerms.forEach((q, qi) => {
		for (const p of q.postings) {
			const d = docs[p.doc];
			if (!candOf.has(d.id)) {
				candOf.set(d.id, {
					doc: d.id,
					name: d.name,
					dl: d.dl,
					norm: normOf(d.dl, avgdl),
					parts: queryTerms.map(() => null),
					score: 0,
					naive: 0,
					naivePlain: 0,
				});
			}
			const c = candOf.get(d.id);
			const tfPart = tfPartOf(p.tf, c.norm);
			c.parts[qi] = { tf: p.tf, tfPart, score: q.idf * tfPart };
			c.score += q.idf * tfPart;
			// 위 idf(Lucene BM25 의 idf)를 그대로 쓰고 포화와 길이 정규화만 뺀 tf × idf.
			// TF-IDF 는 변형이 많고 순서도 변형마다 다르다. 이 문서들에서는 이 변형이면 D2 가 D1 을 앞서지만,
			// idf 를 ln(N / n) 으로 쓰면(naivePlain) D1 이 D2 를 앞선다. 화면은 둘 다 적는다
			c.naive += p.tf * q.idf;
			c.naivePlain += p.tf * q.idfPlain;
		}
	});
	// 후보는 docID 순, 순위는 점수 내림차순 (같으면 docID 순. Lucene 과 같다)
	const cands = [...candOf.values()].sort((a, b) => a.doc - b.doc);
	const ranking = cands
		.slice()
		.sort((a, b) => b.score - a.score || a.doc - b.doc)
		.map((c, i) => Object.assign(c, { rank: i + 1, picked: i < TOP_K }));
	const naiveRanking = cands
		.slice()
		.sort((a, b) => b.naive - a.naive || a.doc - b.doc);
	const missed = docs.filter((d) => !candOf.has(d.id));

	return {
		docs,
		N,
		totalTokens,
		avgdl,
		terms,
		termOf,
		postingsCount,
		scan: { word: SCAN_WORD, steps: scanSteps, hits: scanHits },
		query: { text: QUERY, terms: queryTerms, postingsRead },
		cands,
		candOf,
		ranking,
		naiveRanking,
		missed,
	};
}

// 코드 창(search.py)에 싣는 코드. 화면의 계산과 같은 일을 한다: DOCS 에 위 문서 8줄을 넣고 그대로 돌리면
// scan("timeout") 과 search("timeout error") 가 화면의 숫자를 낸다.
// 줄 번호(0부터)는 stage.js 의 CODE_MARKS 가 쓴다
export const CODE = [
	"from collections import Counter, defaultdict",
	"from math import log",
	"def scan(word):  # 색인 없이 찾기",
	"    hits = {}",
	"    for i, d in enumerate(DOCS):",
	"        tf = d.lower().split().count(word)",
	"        if tf:",
	"            hits[i] = tf",
	"    return hits",
	"docs = [d.lower().split() for d in DOCS]",
	"index = defaultdict(list)  # term → postings",
	"for i, d in enumerate(docs):",
	"    for t, tf in Counter(d).items():",
	"        index[t].append((i, tf))",
	"def search(query):",
	"    score = Counter()",
	"    for t in query.lower().split():",
	"        for i, tf in index.get(t, []):",
	"            score[i] += bm25(t, i, tf)",
	"    return score.most_common()",
	"K1, B = 1.2, 0.75",
	"N = len(docs)",
	"dl = [len(d) for d in docs]",
	"avgdl = sum(dl) / N",
	"def bm25(t, i, tf):",
	"    n = len(index[t])",
	"    idf = log(1 + (N - n + 0.5) / (n + 0.5))",
	"    norm = 1 - B + B * dl[i] / avgdl",
	"    return idf * tf / (tf + K1 * norm)",
];
// 코드 줄 번호 (0부터). 줄을 고치면 이 표도 같이 고친다
export const LINE = {
	scanCount: 5,
	docs: 9,
	indexAppend: 13,
	querySplit: 16,
	lookup: 17,
	add: 18,
	sort: 19,
	params: 20,
	idf: 26,
	norm: 27,
	score: 28,
};
