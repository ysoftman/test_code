/*
 * Bloom Filter 편의 계산 모델. DOM 을 쓰지 않는다 (bun 으로도 그대로 돌려 숫자를 대조한다).
 *
 * 화면에 나오는 숫자(bit 자리, 판정, 1 인 bit 수, false positive 측정값, 식의 값)는 전부 여기서 계산한 값이다.
 * 난수 · 시계를 쓰지 않으므로 언제 불러도 같은 결과가 나온다.
 */

// hash 함수: MurmurHash3 x86 32bit (Austin Appleby, public domain). 입력은 UTF-8 byte, 결과는 0 ~ 2^32 - 1 이다.
// k 개의 hash 함수는 seed 만 다르게 준 같은 함수다: i 번째 자리 = murmur3(key, seed = i) % m
export const HASH_NAME = "MurmurHash3 x86 32bit";

const C1 = 0xcc9e2d51;
const C2 = 0x1b873593;
const rotl = (x, r) => (x << r) | (x >>> (32 - r));

// data 의 앞 len byte 를 hash 한다
export function murmur3Bytes(data, len, seed = 0) {
	const blocks = len & ~3;
	let h = seed >>> 0;
	for (let i = 0; i < blocks; i += 4) {
		let k =
			data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24);
		k = Math.imul(rotl(Math.imul(k, C1), 15), C2);
		h = (Math.imul(rotl(h ^ k, 13), 5) + 0xe6546b64) | 0;
	}
	// 4 byte 로 나누고 남은 1 ~ 3 byte
	const tail = len & 3;
	let k = 0;
	if (tail === 3) k ^= data[blocks + 2] << 16;
	if (tail >= 2) k ^= data[blocks + 1] << 8;
	if (tail >= 1) {
		k ^= data[blocks];
		h ^= Math.imul(rotl(Math.imul(k, C1), 15), C2);
	}
	// 마무리 섞기 (fmix32)
	h ^= len;
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}

// 문자열은 UTF-8 로 바꿔 hash 한다. 시뮬레이션에서 수십만 번 부르므로 byte 배열을 한 번만 만들어 다시 쓴다
const encoder = new TextEncoder();
const scratch = new Uint8Array(256);
export function murmur3(text, seed = 0) {
	const { read, written } = encoder.encodeInto(text, scratch);
	if (read < text.length) {
		const data = encoder.encode(text);
		return murmur3Bytes(data, data.length, seed);
	}
	return murmur3Bytes(scratch, written, seed);
}

// key 의 자리 k 개 (bloom.py 의 hash(key, seed) % m 과 같다)
export function positionsOf(key, m, k) {
	const out = [];
	for (let seed = 0; seed < k; seed++) out.push(murmur3(key, seed) % m);
	return out;
}

// ───────────────────────── 식 ─────────────────────────

// false positive 확률의 근사식 (1 − e^(−kn/m))^k 과, 그 값이 가장 낮아지는 k = (m/n) · ln 2
export const fpRate = (m, k, n) => (1 - Math.exp((-k * n) / m)) ** k;
export const bestK = (m, n) => (m / n) * Math.LN2;

// ───────────────────────── 작은 예시 (01~04 · 06) ─────────────────────────

export const M = 32;
export const K = 3;
// 넣는 key (이 순서로 넣는다). 자리 셋이 서로 다른 이름으로 골랐다 (같은 key 의 두 hash 가 같은 자리를
// 고르는 일도 실제로는 있다. m = 32, k = 3 이면 key 열에 하나꼴이다)
export const MEMBERS = ["apple", "grape", "kiwi", "lemon", "olive", "orange"];
// 넣지 않고 찾아만 보는 key. 예시로 쓸 key 는 아래 buildToy 가 조건에 맞는 첫 후보를 계산으로 고른다
export const CANDIDATES = [
	"fig",
	"mango",
	"melon",
	"peach",
	"pear",
	"plum",
	"papaya",
	"coconut",
	"guava",
	"date",
];

const utf8Bytes = (text) => encoder.encode(text).length;

// keys 를 차례로 넣은 filter.
//   counts[p]: 자리 p 를 고른 (key, hash) 쌍의 수 (counting Bloom filter 의 counter)
//   owners[p]: 자리 p 를 고른 key (넣은 순서)
export function buildFilter(keys, m, k) {
	const bits = new Uint8Array(m);
	const counts = new Uint8Array(m);
	const owners = Array.from({ length: m }, () => []);
	for (const key of keys) {
		for (const p of positionsOf(key, m, k)) {
			bits[p] = 1;
			counts[p]++;
			if (!owners[p].includes(key)) owners[p].push(key);
		}
	}
	return { bits, counts, owners };
}

// bloom.py 의 contains 와 같다: 앞에서부터 보다가 처음 0 을 만나면 멈춘다.
// checks: 실제로 본 자리와 그 값 [{ seed, p, bit }], hit: 모두 1 인가 (아마 있다)
export function query(bits, key, m, k) {
	const positions = positionsOf(key, m, k);
	const checks = [];
	for (let seed = 0; seed < k; seed++) {
		const bit = bits[positions[seed]] ? 1 : 0;
		checks.push({ seed, p: positions[seed], bit });
		if (bit === 0) return { key, positions, checks, hit: false };
	}
	return { key, positions, checks, hit: true };
}

const onesOf = (bits) => bits.reduce((a, b) => a + (b ? 1 : 0), 0);

export function buildToy() {
	const m = M;
	const k = K;
	// 넣기: key 마다 자리와, 그 자리가 넣기 전에 이미 1 이었는지
	const bits = new Uint8Array(m);
	const adds = MEMBERS.map((key) => {
		const positions = positionsOf(key, m, k);
		const already = positions.map((p) => bits[p] === 1);
		for (const p of positions) bits[p] = 1;
		return { key, positions, already, ones: onesOf(bits) };
	});
	const filter = buildFilter(MEMBERS, m, k);
	const results = CANDIDATES.map((key) => query(filter.bits, key, m, k));
	const distinct = (list) => new Set(list).size === list.length;

	// 찾기 예시 1: 처음 넣은 key 를 다시 찾는다 (넣을 때와 같은 자리를 본다)
	const present = query(filter.bits, MEMBERS[0], m, k);
	// 찾기 예시 2: 넣지 않은 key 가운데, 앞의 자리는 모두 1 이고 마지막 자리에서 0 을 만나는 첫 후보
	// (1 인 bit 가 몇 개 겹쳐도 0 이 하나면 없다는 것이 한 번에 보인다)
	const absent = results.find(
		(r) => !r.hit && r.checks.length === k && distinct(r.positions),
	);
	// false positive 예시: 넣지 않았는데 자리가 모두 1 이고, 그 자리를 처음 켠 key 가 서로 다른 첫 후보
	const firstOwners = (r) => r.positions.map((p) => filter.owners[p][0]);
	const falsePositive = results.find(
		(r) => r.hit && distinct(r.positions) && distinct(firstOwners(r)),
	);

	// 삭제 예시: victim 의 자리를 0 으로 끄면, 자리 하나를 같이 쓰던 other 가 없다고 나온다.
	// 넣은 순서대로 보며 처음 맞는 쌍을 고른다
	let removal = null;
	for (const victim of MEMBERS) {
		const vp = positionsOf(victim, m, k);
		for (const other of MEMBERS) {
			if (removal || other === victim) continue;
			const op = positionsOf(other, m, k);
			const shared = op.filter((p) => vp.includes(p));
			if (shared.length !== 1) continue;
			const cleared = filter.bits.slice();
			for (const p of vp) cleared[p] = 0;
			const after = query(cleared, other, m, k);
			// counting Bloom filter: counter 를 1 씩 내려도 other 의 자리는 모두 0 보다 크다
			const counts = filter.counts.slice();
			for (const p of vp) counts[p]--;
			const afterCount = query(counts, other, m, k);
			if (!after.hit && afterCount.hit) {
				removal = {
					victim,
					other,
					positions: vp,
					shared: shared[0],
					cleared,
					after,
					counts,
					afterCount,
				};
			}
		}
	}

	const keyBytes = MEMBERS.reduce((a, key) => a + utf8Bytes(key), 0);
	return {
		m,
		k,
		members: MEMBERS,
		adds,
		filter,
		ones: onesOf(filter.bits),
		// 넣은 key 를 모두 다시 찾은 결과 (전부 hit 이다: false negative 가 없다)
		memberHits: MEMBERS.map((key) => query(filter.bits, key, m, k)),
		present,
		absent,
		falsePositive,
		fpOwners: falsePositive ? firstOwners(falsePositive) : [],
		outside: results,
		removal,
		// key 문자열을 그대로 저장할 때의 크기 (UTF-8)
		keyBytes,
		keyBits: keyBytes * 8,
		// counting Bloom filter 의 counter 하나 크기 (Fan et al. 2000: 4 bit 면 넉넉하다)
		counterBits: 4,
	};
}

// ───────────────────────── 시뮬레이션 (05) ─────────────────────────

// 큰 filter 에 key 를 넣어 가며, 넣지 않은 key(probe)를 찾아 false positive 비율을 잰다.
//   넣는 key: "key:1" … "key:N_MAX",  probe: "probe:1" … "probe:PROBES" (이름이 달라 넣은 key 와 겹치지 않는다)
export const SIM = {
	m: 4096,
	// n 을 늘려 보는 실험: hash 수는 작은 예시와 같은 3
	k: 3,
	nStep: 128,
	nMax: 2048,
	// k 를 바꿔 보는 실험: n 은 m / 8
	nFixed: 512,
	kMax: 12,
	probes: 20000,
};
export const simKey = (i) => `key:${i}`;
export const simProbe = (j) => `probe:${j}`;

export function buildSim() {
	const { m, k, nStep, nMax, nFixed, kMax, probes } = SIM;
	// 자리는 seed 마다 한 번만 구해 둔다: pos[seed][i]
	const keyPos = [];
	const probePos = [];
	for (let seed = 0; seed < kMax; seed++) {
		const kp = new Uint16Array(nMax);
		for (let i = 0; i < nMax; i++) kp[i] = murmur3(simKey(i + 1), seed) % m;
		keyPos.push(kp);
		const pp = new Uint16Array(probes);
		for (let j = 0; j < probes; j++) pp[j] = murmur3(simProbe(j + 1), seed) % m;
		probePos.push(pp);
	}
	const countFp = (bits, hashes) => {
		let fp = 0;
		for (let j = 0; j < probes; j++) {
			let hit = 1;
			for (let seed = 0; seed < hashes; seed++) {
				if (bits[probePos[seed][j]] === 0) {
					hit = 0;
					break;
				}
			}
			fp += hit;
		}
		return fp;
	};

	// 1) n 을 늘린다 (hash k 개). setAt[p] = 자리 p 가 처음 1 이 된 때의 n (1 부터, 끝까지 0 이면 0)
	//    onesByN[n] = key n 개를 넣은 뒤 1 인 bit 수
	const bits = new Uint8Array(m);
	const setAt = new Uint16Array(m);
	const onesByN = new Uint16Array(nMax + 1);
	const byN = [];
	let onesNow = 0;
	for (let n = 1; n <= nMax; n++) {
		for (let seed = 0; seed < k; seed++) {
			const p = keyPos[seed][n - 1];
			if (bits[p] === 0) {
				bits[p] = 1;
				setAt[p] = n;
				onesNow++;
			}
		}
		onesByN[n] = onesNow;
		if (n % nStep === 0) {
			const fp = countFp(bits, k);
			byN.push({
				n,
				ones: onesNow,
				fp,
				measured: fp / probes,
				formula: fpRate(m, k, n),
			});
		}
	}

	// 2) k 를 바꾼다 (key nFixed 개). setBy[p] = 자리 p 를 1 로 만드는 가장 작은 seed + 1 (어느 seed 도 고르지 않으면 0)
	//    → hash 가 kk 개인 filter 에서 자리 p 가 1 인 조건은 0 < setBy[p] <= kk 다
	const setBy = new Uint8Array(m);
	for (let seed = kMax - 1; seed >= 0; seed--) {
		for (let i = 0; i < nFixed; i++) setBy[keyPos[seed][i]] = seed + 1;
	}
	const byK = [];
	for (let kk = 1; kk <= kMax; kk++) {
		const b = new Uint8Array(m);
		let count = 0;
		for (let p = 0; p < m; p++) {
			if (setBy[p] > 0 && setBy[p] <= kk) {
				b[p] = 1;
				count++;
			}
		}
		const fp = countFp(b, kk);
		byK.push({
			k: kk,
			ones: count,
			fp,
			measured: fp / probes,
			formula: fpRate(m, kk, nFixed),
		});
	}
	const best = bestK(m, nFixed);
	// 측정값이 가장 낮은 k
	const bestMeasured = byK.reduce((a, b) => (b.fp < a.fp ? b : a));
	return { ...SIM, setAt, setBy, onesByN, byN, byK, bestK: best, bestMeasured };
}
