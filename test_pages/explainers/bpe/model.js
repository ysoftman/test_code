/*
 * BPE(Byte Pair Encoding) 의 학습과 부호화. DOM 을 쓰지 않으므로 bun 으로 따로 돌려 검증할 수 있다.
 *
 * 방식은 Sennrich, Haddow, Birch 2016 "Neural Machine Translation of Rare Words with Subword Units"
 * (ACL 2016, P16-1162) 3.2절과 Algorithm 1 그대로다.
 *   - 단어를 글자로 쪼개고 끝에 단어 끝 표시(</w>)를 붙인다. </w> 는 따로 떨어진 symbol 하나다
 *     (subword-nmt 0.2 부터는 마지막 글자에 붙이지만, 이 편은 논문의 Algorithm 1 을 따른다).
 *   - 쌍은 단어 안에서만 센다 ("we do not consider pairs that cross word boundaries"). 단어마다 빈도를 곱한다.
 *   - 가장 많은 쌍을 하나로 합친다. 이것을 정한 횟수만큼 되풀이한다.
 *   - 부호화: 단어를 글자로 쪼갠 뒤 배운 merge 를 배운 순서대로 적용한다 ("apply the learned operations").
 *
 * 동률 규칙: 빈도가 같은 쌍이 여럿이면 먼저 센 쌍을 고른다. 논문의 `max(pairs, key=pairs.get)` 를 Python 3.7 이상에서
 * 돌릴 때의 동작이다 (max 는 처음 만난 최댓값을 돌려주고, dict 는 넣은 순서를 지킨다). 논문은 동률 규칙을 정하지 않았고
 * 구현마다 다르다: subword-nmt 는 사전순으로 큰 쌍(learn_bpe.py 의 `max(stats, key=lambda x: (stats[x], x))`),
 * huggingface tokenizers 는 id 가 작은 쌍(태그 v0.23.3 의 tokenizers/src/models/bpe/trainer.rs:30-38,
 * `impl Ord for Merge`)을 고른다.
 */

// 단어 끝 표시. 논문 Algorithm 1 의 표기 그대로다
export const END = "</w>";

// 학습 자료: 단어와 빈도. 논문 Algorithm 1 의 vocab 그대로다 (순서도 같다. 동률일 때 이 순서가 결과를 정한다)
export const CORPUS = [
	["low", 5],
	["lower", 2],
	["newest", 6],
	["widest", 3],
];

// merge 횟수. 논문 Algorithm 1 의 num_merges
export const NUM_MERGES = 10;

// 단어를 글자로 쪼개고 끝에 </w> 를 붙인다
export const split = (word) => [...word, END];

// 이웃한 쌍의 빈도. 돌려주는 배열은 처음 센 순서다 (Python dict 의 넣은 순서와 같다)
export function countPairs(words) {
	const map = new Map();
	for (const { syms, freq } of words) {
		for (let i = 0; i + 1 < syms.length; i++) {
			const key = `${syms[i]}\u0000${syms[i + 1]}`;
			const hit = map.get(key);
			if (hit) hit.count += freq;
			else map.set(key, { a: syms[i], b: syms[i + 1], count: freq });
		}
	}
	return [...map.values()];
}

// 가장 많은 쌍. 동률이면 먼저 센 쌍이다. ties 는 같은 빈도인 쌍 전부(센 순서)
export function bestPair(pairs) {
	let best = null;
	for (const p of pairs) if (!best || p.count > best.count) best = p;
	if (!best) return null;
	return { ...best, ties: pairs.filter((p) => p.count === best.count) };
}

// syms 안의 쌍 (a, b) 를 왼쪽부터 하나로 합친다. at 은 합쳐진 symbol 의 새 자리(index)들이다
export function mergeSyms(syms, a, b) {
	const out = [];
	const at = [];
	for (let i = 0; i < syms.length; ) {
		if (i + 1 < syms.length && syms[i] === a && syms[i + 1] === b) {
			at.push(out.length);
			out.push(a + b);
			i += 2;
		} else {
			out.push(syms[i]);
			i += 1;
		}
	}
	return { syms: out, at };
}

const symbolCount = (words) =>
	words.reduce((sum, w) => sum + w.syms.length * w.freq, 0);

// 많은 순으로 늘어놓는다. 빈도가 같으면 먼저 센 쌍이 앞이다 (stable sort)
export const byCount = (pairs) =>
	pairs
		.map((p, order) => ({ ...p, order }))
		.sort((x, y) => y.count - x.count || x.order - y.order);

/*
 * 학습을 끝까지 돌린다.
 *   base:   처음 vocabulary. 글자(처음 나온 순서) 뒤에 </w>
 *   states: states[k] 는 merge 를 k 번 한 뒤의 상태 { words, pairs, symbols, vocab }
 *           words 는 [{ word, syms, freq }], pairs 는 그 상태에서 센 쌍(센 순서), symbols 는 빈도를 곱한 symbol 수
 *   merges: merges[k] 는 k+1 번째 merge { rank, a, b, merged, count, ties, at }
 *           at[w] 는 단어 w 에서 합쳐진 symbol 의 새 자리들
 */
export function learn(corpus = CORPUS, n = NUM_MERGES) {
	const letters = [];
	for (const [word] of corpus) {
		for (const ch of word) if (!letters.includes(ch)) letters.push(ch);
	}
	const base = [...letters, END];
	let words = corpus.map(([word, freq]) => ({
		word,
		syms: split(word),
		freq,
	}));
	const states = [];
	const merges = [];
	for (let k = 0; ; k++) {
		const pairs = countPairs(words);
		states.push({
			words,
			pairs,
			symbols: symbolCount(words),
			vocab: base.length + k,
		});
		if (k === n) break;
		const best = bestPair(pairs);
		if (!best) break;
		const at = [];
		words = words.map((w) => {
			const m = mergeSyms(w.syms, best.a, best.b);
			at.push(m.at);
			return { ...w, syms: m.syms };
		});
		merges.push({
			rank: k + 1,
			a: best.a,
			b: best.b,
			merged: best.a + best.b,
			count: best.count,
			ties: best.ties.map((p) => ({ a: p.a, b: p.b })),
			at,
		});
	}
	return { base, states, merges };
}

/*
 * 새 단어를 token 으로 바꾼다: 글자로 쪼갠 뒤 merge 를 1번부터 차례로 적용한다.
 *   start: 처음 symbol 열
 *   steps: merge 마다 { rank, a, b, applied, syms, at }. applied 가 false 면 맞는 쌍이 없어 넘어간 것이다
 *   tokens: 마지막 symbol 열
 * 순서대로 적용하는 것은 "지금 있는 쌍 가운데 순위가 가장 앞선 것부터 합친다"(openai/gpt-2 encoder.py 의 bpe,
 * tiktoken 의 _byte_pair_merge)와 결과가 같다. k 번째 merge 가 만든 symbol 은 그 뒤 순위의 merge 에만 쓰이기 때문이다
 */
export function encode(word, merges) {
	const start = split(word);
	let syms = start;
	const steps = merges.map((m) => {
		const r = mergeSyms(syms, m.a, m.b);
		const applied = r.at.length > 0;
		if (applied) syms = r.syms;
		return { rank: m.rank, a: m.a, b: m.b, applied, syms, at: r.at };
	});
	return { word, start, steps, tokens: syms };
}

// 글자의 UTF-8 byte 열
const encoder = new TextEncoder();
export const utf8 = (text) => [...encoder.encode(text)];
export const hex = (byte) => byte.toString(16).toUpperCase().padStart(2, "0");
