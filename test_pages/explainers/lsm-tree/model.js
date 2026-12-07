/*
 * LSM-tree 편의 작은 저장 엔진. DOM 을 쓰지 않으므로 bun 으로 따로 돌려 검증할 수 있다.
 *
 * side 코드 창의 lsm.py (data.js 의 CODE) 와 같은 동작을 JS 로 옮긴 것이다:
 *   put    WAL 끝에 append 하고 memtable 에 넣는다. memtable 이 memMax 건이 되면 flush 한다
 *   delete 값 대신 tombstone 을 put 한다
 *   flush  memtable 을 key 순서의 SSTable 하나로 L0 맨 앞에 놓고 WAL 을 비운다. L0 가 l0Max 개면 compact 한다
 *   get    memtable → L0 (새 파일부터) → L1 순서로 찾는다. bloom filter 가 "없다" 고 하면 그 파일은 읽지 않는다
 *   compact L0 와 L1 의 모든 SSTable 을 합쳐 key 마다 가장 새 값만 남기고, tombstone 을 버린 뒤 sstMax 건씩
 *          L1 의 SSTable 로 나눠 쓴다 (L1 이 마지막 level 이라 tombstone 을 버려도 된다)
 *
 * 실제 엔진과 다른 점. 화면이 밝히는 것은 셋뿐이다: "memtable 4건 · SSTable 4건으로 줄였다" (각주),
 * "L1 이 마지막 level" (05 의 자막 · 각주 · 코드 주석), "SSTable 마다 bloom filter 를 만든다. RocksDB · LevelDB
 * 기본값은 filter 없음" (03 의 각주 · 코드 주석). 나머지는 화면에 적지 않은 단순화다:
 *   - 크기는 byte 가 아니라 건수로 잰다 (화면: 건수로 줄였다는 각주만 있다)
 *   - flush 와 compaction 은 background 가 아니라 그 자리에서 끝난다 (화면에 없다)
 *   - level 은 L0 · L1 둘뿐이다 (화면: L1 이 마지막 level). compaction 은 L1 의 모든 파일을 입력으로 쓴다
 *     (화면에 없다. 이 편의 시나리오에서는 그때 L1 이 비어 있어, 겹치는 파일만 고르는 실제 leveled compaction 과
 *     결과가 같다)
 *   - 한 memtable 안에서 같은 key 를 두 번 쓰지 않는 시나리오만 다룬다 (화면에 없다. 실제 memtable 은 두 버전을
 *     모두 갖고 있다가 flush 때 옛 버전을 버린다)
 */

// tombstone: 삭제 표시. 값 자리에 둔다 (lsm.py 의 None)
export const TOMBSTONE = null;

// CRC-32 (IEEE 802.3, 반사 다항식 0xEDB88320). Python 의 zlib.crc32 와 같은 값이다. key 는 ASCII 만 쓴다
export function crc32(text) {
	let crc = 0xffffffff;
	for (const ch of text) {
		crc ^= ch.charCodeAt(0);
		for (let k = 0; k < 8; k++) {
			crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

// bloom filter 의 크기(bit)와 key 하나가 켜는 bit 를 고르는 자리 (lsm.py 의 bits)
export const BLOOM_BITS = 32;
const BLOOM_SHIFTS = [0, 8, 16];

// key 하나가 켜는 bit 번호들 (중복 없이 오름차순)
export function bloomBits(key) {
	const h = crc32(key);
	const out = new Set(BLOOM_SHIFTS.map((s) => (h >>> s) & (BLOOM_BITS - 1)));
	return [...out].sort((a, b) => a - b);
}

function makeSst(id, level, rows) {
	const bloom = new Set();
	for (const r of rows) for (const b of bloomBits(r.key)) bloom.add(b);
	return {
		id,
		level,
		rows,
		lo: rows[0].key,
		hi: rows[rows.length - 1].key,
		bloom: [...bloom].sort((a, b) => a - b),
	};
}

const mayContain = (sst, key) =>
	bloomBits(key).every((b) => sst.bloom.includes(b));

/*
 * ops 를 차례로 돌려 사건 기록을 돌려준다.
 *   ops: [{ op: "put", key, value } | { op: "delete", key } | { op: "get", key }]
 * events (ops 순서대로):
 *   write   { op, kind: "put" | "delete", key, value, seq, gen, walSlot, memSize }
 *   seal    { gen, keys }                      memtable 이 차서 immutable 이 된다
 *   flush   { gen, sst, l0 }                   sst: { id, level, rows, lo, hi, bloom }
 *   compact { inputs, columns, outputs, stats } columns: key 마다 { key, versions(새 것부터), kept, why }
 *   get     { op, key, probes, found, value, filesRead, bloomSkips }
 */
export function simulate({ memMax, l0Max, sstMax }, ops) {
	const events = [];
	let seq = 0;
	let gen = 1;
	let nextSst = 1;
	let wal = [];
	let mem = new Map();
	// L0 는 새 파일이 앞, L1 은 key 순서다
	let l0 = [];
	let l1 = [];

	function compact() {
		const inputs = [...l0, ...l1];
		// 새 파일부터 모은다: key 마다 versions[0] 이 가장 새 값이다
		const byKey = new Map();
		for (const sst of inputs) {
			for (const r of sst.rows) {
				if (!byKey.has(r.key)) byKey.set(r.key, []);
				byKey.get(r.key).push({ ...r, sst: sst.id });
			}
		}
		const columns = [...byKey.keys()].sort().map((key) => {
			const versions = byKey.get(key);
			const top = versions[0];
			// L1 이 마지막 level 이라 그 아래에 같은 key 가 없다. tombstone 도 버린다
			const kept = top.value !== TOMBSTONE;
			return { key, versions, kept, why: kept ? "newest" : "tombstone" };
		});
		const live = columns.filter((c) => c.kept).map((c) => c.versions[0]);
		const outputs = [];
		for (let i = 0; i < live.length; i += sstMax) {
			const rows = live
				.slice(i, i + sstMax)
				.map(({ key, value, seq: s }) => ({ key, value, seq: s }));
			outputs.push(makeSst(nextSst++, 1, rows));
		}
		const total = inputs.reduce((n, s) => n + s.rows.length, 0);
		const tomb = columns.filter((c) => !c.kept).length;
		events.push({
			type: "compact",
			inputs: inputs.map((s) => s.id),
			columns,
			outputs,
			stats: {
				in: total,
				out: live.length,
				tomb,
				// 덮였거나 tombstone 에 가려진 옛 값
				old: total - live.length - tomb,
			},
		});
		l0 = [];
		l1 = outputs;
	}

	function flush() {
		const rows = [...mem.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
		events.push({ type: "seal", gen, keys: rows.map((r) => r.key) });
		const sst = makeSst(nextSst++, 0, rows);
		l0 = [sst, ...l0];
		events.push({ type: "flush", gen, sst, l0: l0.length });
		mem = new Map();
		wal = [];
		gen++;
		if (l0.length === l0Max) compact();
	}

	function write(index, kind, key, value) {
		if (mem.has(key)) {
			throw new Error(
				`key ${key} 를 한 memtable 에 두 번 쓴다. 이 model 은 다루지 않는다`,
			);
		}
		seq++;
		const row = { key, value, seq };
		wal.push(row);
		mem.set(key, row);
		events.push({
			type: "write",
			op: index,
			kind,
			key,
			value,
			seq,
			gen,
			walSlot: wal.length - 1,
			memSize: mem.size,
		});
		if (mem.size === memMax) flush();
	}

	function get(index, key) {
		const probes = [];
		let hit = null;
		if (mem.has(key)) {
			hit = mem.get(key);
			probes.push({ at: "mem", gen, hit: true, value: hit.value });
		} else {
			probes.push({ at: "mem", gen, hit: false });
			for (const sst of [...l0, ...l1]) {
				if (!mayContain(sst, key)) {
					probes.push({ at: "sst", sst: sst.id, bloom: false, read: false });
					continue;
				}
				const row = sst.rows.find((r) => r.key === key);
				probes.push({
					at: "sst",
					sst: sst.id,
					bloom: true,
					read: true,
					hit: Boolean(row),
					value: row ? row.value : undefined,
				});
				if (row) {
					hit = row;
					break;
				}
			}
		}
		events.push({
			type: "get",
			op: index,
			key,
			probes,
			// tombstone 을 찾으면 "없는 key" 로 답한다
			found: hit != null && hit.value !== TOMBSTONE,
			tombstone: hit != null && hit.value === TOMBSTONE,
			value: hit ? hit.value : undefined,
			filesRead: probes.filter((p) => p.read).length,
			bloomSkips: probes.filter((p) => p.at === "sst" && !p.bloom).length,
		});
	}

	ops.forEach((o, index) => {
		if (o.op === "put") write(index, "put", o.key, o.value);
		else if (o.op === "delete") write(index, "delete", o.key, TOMBSTONE);
		else if (o.op === "get") get(index, o.key);
		else throw new Error(`모르는 op: ${o.op}`);
	});

	return {
		events,
		final: {
			seq,
			mem: [...mem.values()],
			wal,
			l0,
			l1,
		},
	};
}
