/*
 * LSM-tree 편의 시나리오. 쓰기 · 읽기 순서(SCRIPT)와 그것을 model.js 로 돌린 결과(SIM), 그 결과에서 뽑은
 * 단계 · 자막 · 코드 창 · 로그 · 상태 줄 값을 둔다. DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 화면의 숫자(SSTable 내용, key 범위, 읽은 파일 수, compaction 건수)는 여기서 손으로 적지 않고 전부 SIM 에서 읽는다.
 * 시각표(초)만 손으로 적는다. 시각표가 SIM 과 어긋나면(사건 수가 다르면) 바로 오류를 낸다.
 */
import { simulate, TOMBSTONE } from "./model.js";

// 예시의 크기. 실제 엔진은 건수가 아니라 byte 로 잰다 (각주 NOTE 에 기본값을 적는다)
export const CONFIG = { memMax: 4, l0Max: 4, sstMax: 4 };

// key 공간. 화면의 열 하나가 key 하나다
export const KEYS = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
export const colOf = (key) => KEYS.indexOf(key);

// 시나리오. 값은 그 key 를 몇 번째로 썼는지다 (클수록 최신). 아래에서 확인한다
const SCRIPT = [
	{ op: "put", key: "f", value: 1 },
	{ op: "put", key: "b", value: 1 },
	{ op: "put", key: "h", value: 1 },
	{ op: "put", key: "d", value: 1 },
	{ op: "put", key: "g", value: 1 },
	{ op: "put", key: "a", value: 1 },
	{ op: "put", key: "d", value: 2 },
	{ op: "put", key: "i", value: 1 },
	{ op: "put", key: "c", value: 1 },
	{ op: "put", key: "f", value: 2 },
	{ op: "put", key: "i", value: 2 },
	{ op: "put", key: "e", value: 1 },
	{ op: "put", key: "b", value: 2 },
	{ op: "put", key: "g", value: 2 },
	{ op: "get", key: "g" },
	{ op: "get", key: "d" },
	{ op: "delete", key: "h" },
	{ op: "get", key: "h" },
	{ op: "put", key: "a", value: 2 },
];
{
	const count = {};
	for (const o of SCRIPT) {
		if (o.op !== "put") continue;
		count[o.key] = (count[o.key] ?? 0) + 1;
		if (o.value !== count[o.key]) {
			throw new Error(
				`put(${o.key}) 의 값은 쓴 횟수 ${count[o.key]} 여야 한다`,
			);
		}
	}
}

export const SIM = simulate(CONFIG, SCRIPT);

const ev = (type) => SIM.events.filter((e) => e.type === type);
export const WRITES = ev("write");
export const SEALS = ev("seal");
export const FLUSHES = ev("flush");
export const GETS = ev("get");
const compactions = ev("compact");
if (compactions.length !== 1) {
	throw new Error("이 편은 compaction 이 한 번 일어나는 시나리오를 그린다");
}
export const COMPACT = compactions[0];

// ───────── 단계 ─────────

export const DURATION = 99.9;

export const STEPS = [
	{
		id: "why",
		label: "01",
		title: "제자리 갱신과 이어 쓰기",
		start: 0,
		end: 10,
		poster: 9.6,
	},
	{
		id: "write",
		label: "02",
		title: "쓰기: WAL · memtable · flush",
		start: 10,
		end: 42.2,
		poster: 41.9,
	},
	{
		id: "read",
		label: "03",
		title: "읽기: 새 것부터 찾는다",
		start: 42.2,
		end: 58.4,
		poster: 58,
	},
	{
		id: "delete",
		label: "04",
		title: "삭제: tombstone",
		start: 58.4,
		end: 67.6,
		poster: 67.2,
	},
	{
		id: "compact",
		label: "05",
		title: "leveled compaction: 합치고 버린다",
		start: 67.6,
		end: 87.6,
		// 병합이 끝나고 버릴 값이 아직 보이는 순간 (그 뒤에는 L0 가 비워진다)
		poster: 79,
	},
	{
		id: "recap",
		label: "06",
		title: "맞바꾸는 것",
		start: 87.6,
		end: DURATION,
		poster: 98.6,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 단계 안에서 자막이 바뀌는 시각(초). 자막마다 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)을 채우게 잡았다
export const CUT = {
	append: 5,
	memtable: 14.7,
	seal: 19.9,
	flush: 25,
	pile: 30.3,
	stale: 37.4,
	down: 45.9,
	bloom: 49.9,
	newest: 54.4,
	hidden: 62.9,
	merge: 72.6,
	drop: 78,
	level: 82.7,
	styles: 91.6,
	users: 95.5,
};

// ───────── 시각표: 쓰기 ─────────
// chip: 요청 이름표가 뜬다. wal: WAL 끝에 붙는다. mem: memtable 에 놓인다.
// 첫 쓰기만 자막 둘(WAL · memtable)에 걸쳐 천천히 간다. 03 이전의 5~12번은 빨리 지나간다
const WRITE_AT = [
	{ chip: 11, wal: 11.7, mem: 15.4 },
	{ chip: 16, wal: 16.5, mem: 17 },
	{ chip: 17.3, wal: 17.8, mem: 18.3 },
	{ chip: 18.6, wal: 19.1, mem: 19.6 },
	...[31, 31.45, 31.9, 32.35, 34.2, 34.65, 35.1, 35.55].map((chip) => ({
		chip,
		wal: chip + 0.2,
		mem: chip + 0.4,
		fast: true,
	})),
	{ chip: 37.7, wal: 38.2, mem: 38.7 },
	{ chip: 39.8, wal: 40.3, mem: 40.8 },
	{ chip: 58.9, wal: 59.5, mem: 60.1 },
	{ chip: 68.6, wal: 69, mem: 69.4 },
];
// seal: memtable 이 immutable 자리로 내려가기 시작한다. flush: L0 로 내려가기 시작한다. land: SSTable 이 된다.
// wal: 그 memtable 의 WAL 을 지운다
const FLUSH_AT = [
	{ seal: 20.2, flush: 25.4, land: 26.4, wal: 30.5 },
	{ seal: 32.8, flush: 33.3, land: 33.95, wal: 33.95 },
	{ seal: 36, flush: 36.5, land: 37.15, wal: 37.15 },
	{ seal: 69.6, flush: 70.1, land: 70.8, wal: 70.8 },
];
// 읽기. chip: 요청 이름표. probes: 확인하는 자리마다 { arrive: 커서가 닿는다, check: bloom filter 를 본다,
// answer: 답이 나온다, read: 파일을 읽기 시작한다, hit: 값을 찾는다 }
const GET_AT = [
	{ chip: 42.7, probes: [{ arrive: 43.3, answer: 43.5 }], end: 45.8 },
	{
		chip: 46.1,
		probes: [
			{ arrive: 46.7, answer: 46.9 },
			{ arrive: 48, check: 50.2, answer: 50.9 },
			{ arrive: 52, check: 52.2, answer: 52.9, read: 53.3, hit: 54.5 },
		],
		end: S.delete,
	},
	{ chip: 63.1, probes: [{ arrive: 63.7, answer: 63.9 }], end: S.compact },
];
// compaction. overlap: L0 에 이미 있는 파일들의 겹침을 보인다. 05 첫 자막의 핵심어("겹칠 수 있다")가 강조색으로
// 바뀌는 때에 맞춘다 (자막 시작 + 0.5초). 넷째 파일은 그 뒤에 놓이면서 합류한다.
// start: 병합을 시작한다. col: key 하나를 처리하는 시간. drop: 버린 값과 L0 의 옛 파일이 사라지기 시작한다
const COMPACT_AT = {
	overlap: S.compact + 0.6,
	start: 73,
	col: 0.52,
	drop: 79.3,
};

const need = (cond, what) => {
	if (!cond)
		throw new Error(
			`시각표가 시나리오와 맞지 않는다: ${what}. data.js 를 고쳐야 한다`,
		);
};
need(WRITE_AT.length === WRITES.length, "쓰기 수");
need(FLUSH_AT.length === FLUSHES.length, "flush 수");
need(GET_AT.length === GETS.length, "읽기 수");
GETS.forEach((g, i) => {
	need(
		GET_AT[i].probes.length === g.probes.length,
		`읽기 ${i} 의 확인 자리 수`,
	);
	g.probes.forEach((p, k) => {
		const at = GET_AT[i].probes[k];
		need((at.check != null) === (p.at === "sst"), `읽기 ${i} 의 bloom 확인`);
		need((at.read != null) === Boolean(p.read), `읽기 ${i} 의 파일 읽기`);
	});
});

// 날아가는 시간: 요청 → WAL, WAL → memtable
const FLY = 0.38;
const FLY_FAST = 0.18;
// 쓰기 i (seq = i + 1) 의 시각과 SIM 의 사건을 묶는다
export const TW = WRITES.map((w, i) => {
	const at = WRITE_AT[i];
	const fly = at.fast ? FLY_FAST : FLY;
	return {
		...w,
		chip: at.chip,
		fast: Boolean(at.fast),
		walFrom: at.wal - fly,
		wal: at.wal,
		memFrom: at.mem - fly,
		mem: at.mem,
		col: colOf(w.key),
	};
});
export const SEAL_MOVE = 0.45;
export const TF = FLUSHES.map((f, i) => ({
	...f,
	...FLUSH_AT[i],
	sealEnd: FLUSH_AT[i].seal + SEAL_MOVE,
	walGone: FLUSH_AT[i].wal,
	keys: SEALS[i].keys,
}));
export const TG = GETS.map((g, i) => ({
	...g,
	chip: GET_AT[i].chip,
	end: GET_AT[i].end,
	col: colOf(g.key),
	probes: g.probes.map((p, k) => ({ ...p, ...GET_AT[i].probes[k] })),
	// 답이 정해지는 시각: 마지막 확인 자리에서 값을 찾았거나(hit) 답이 나온 때
	done:
		GET_AT[i].probes[g.probes.length - 1].hit ??
		GET_AT[i].probes[g.probes.length - 1].answer,
}));
// key 열 하나를 처리하는 시각. 살아남는 값은 colAt 에 L1 으로 내려가기 시작해 colLand 에 닿는다
const colAt = (k) => COMPACT_AT.start + k * COMPACT_AT.col;
export const COL_MOVE = 0.4;
export const TX = {
	...COMPACT,
	...COMPACT_AT,
	columns: COMPACT.columns.map((c, k) => ({
		...c,
		col: colOf(c.key),
		at: colAt(k),
		land: colAt(k) + COL_MOVE,
	})),
	end: colAt(COMPACT.columns.length - 1) + COL_MOVE,
	// 버린 값 · 옛 파일이 다 사라진 시각
	gone: COMPACT_AT.drop + 0.5,
};

// 자막 시각이 기대는 사건이 그 자막 안에서 일어나는지 확인한다. 어긋나면 자막이 화면과 따로 논다
for (const [what, at, from, to] of [
	["첫 WAL append", TW[0].wal, S.write, CUT.memtable],
	["첫 memtable 삽입", TW[0].mem, CUT.memtable, CUT.seal],
	["memtable 이 찬다", TW[3].mem, CUT.memtable, CUT.seal],
	["immutable", TF[0].seal, CUT.seal, CUT.flush],
	["첫 flush", TF[0].land, CUT.flush, CUT.pile],
	["WAL 삭제", TF[0].walGone, CUT.pile, CUT.stale],
	["셋째 flush", TF[2].land, CUT.pile, CUT.stale],
	["옛 값 위에 새 값", TW[12].mem, CUT.stale, S.read],
	["memtable 에서 찾음", TG[0].done, S.read, CUT.down],
	["bloom filter 확인", TG[1].probes[1].check, CUT.bloom, CUT.newest],
	["값을 찾음", TG[1].done, CUT.newest, S.delete],
	["tombstone", TW[14].mem, S.delete, CUT.hidden],
	["tombstone 을 읽음", TG[2].done, CUT.hidden, S.compact],
	["겹침 강조", TX.overlap, S.compact, TW[15].chip],
	["넷째 flush", TF[3].land, TX.overlap, CUT.merge],
	["병합 시작", TX.start, CUT.merge, CUT.drop],
	["병합 끝", TX.end, CUT.merge, CUT.drop],
	["버림", TX.drop, CUT.drop, CUT.level],
	// 05 의 poster 는 병합이 끝난 뒤, 버리기 전이다
	["05 의 poster", STEPS[4].poster, TX.end, TX.drop],
]) {
	need(at >= from && at < to, `${what} (${at}) 은 ${from}~${to} 안이어야 한다`);
}

// ───────── 글자 ─────────

export const valueText = (v) => (v === TOMBSTONE ? "✗" : String(v));
export const rowText = (r) => `${r.key}=${valueText(r.value)}`;
const rowsText = (rows) => rows.map(rowText).join(" ");
const sstName = (id) => `sst ${id}`;
const opText = (o) =>
	o.kind === "delete" ? `delete(${o.key})` : `put(${o.key}, ${o.value})`;
export const writeChip = (w) => opText(w);
export const getChip = (g) => `get(${g.key})`;
export const getResult = (g) => (g.found ? String(g.value) : "없음");

// 01 의 그림: 처음 네 쓰기를 두 방식으로 디스크에 쓴다.
//   제자리 갱신: key 가 놓인 page 에 쓴다 (page 하나에 key 하나로 단순화했다. page 번호 = key 의 순서)
//   이어 쓰기: 도착한 순서대로 끝에 붙인다
const introWrites = TW.slice(0, CONFIG.memMax);
export const INTRO = {
	writes: introWrites.map((w) => ({ key: w.key, text: rowText(w) })),
	inPlace: introWrites.map((w) => w.col),
	append: introWrites.map((_, i) => i),
	// 쓰는 시각: 제자리 갱신 네 번, 이어 쓰기 네 번
	inPlaceAt: [1.4, 2.2, 3, 3.8],
	appendAt: [6, 6.6, 7.2, 7.8],
	cardA: 0.6,
	cardB: CUT.append + 0.1,
};

const n = (x) => `<em>${x}</em>`;
const em = (cls, x) => `<em class="${cls}">${x}</em>`;
const readDown = TG[1];
const readHit = readDown.probes[readDown.probes.length - 1];
// 읽기 예시에서 값을 찾은 파일보다 아래에 남은 옛 값 (읽지 않는다)
const staleBelow = FLUSHES.map((f) => f.sst)
	.filter((s) => s.id < readHit.sst)
	.flatMap((s) => s.rows.filter((r) => r.key === readDown.key))[0];
need(staleBelow, "읽기 예시의 key 는 더 옛 파일에도 있어야 한다");
need(
	readDown.bloomSkips === 1,
	"읽기 예시는 bloom filter 로 파일 하나를 건너뛴다",
);
need(readDown.filesRead === 1, "읽기 예시는 파일 하나만 읽는다");
const deleted = TW.find((w) => w.kind === "delete");
const deletedOld = FLUSHES.flatMap((f) => f.sst.rows).find(
	(r) => r.key === deleted.key,
);
need(deletedOld, "지우는 key 의 옛 값이 SSTable 에 있어야 한다");
need(TG[2].tombstone, "마지막 읽기는 tombstone 을 만난다");
need(TG[0].probes[0].hit, "첫 읽기는 memtable 에서 찾는다");

// 자막. 다음 자막이 시작할 때까지 보인다. 숫자와 key 는 SIM 에서 읽는다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `B-tree 는 key 가 놓인 page 를 찾아가 제자리에서&nbsp;고친다. 쓰기가 디스크 ${em("red", "곳곳으로 흩어진다")}.`,
	},
	{
		start: CUT.append,
		html: "LSM-tree(Log-Structured Merge-tree) 는 제자리에서 고치지 않는다.",
	},
	// 약자 풀이로 세 줄이 되어 문장 경계에서 나눴다. 뒤 자막은 첫 이어 쓰기가 강조될 때 뜬다
	{
		start: INTRO.appendAt[0],
		html: `새 값을 ${em("cyan", "끝에 이어서")} 쓴다. 순차 쓰기가 된다.`,
	},
	{
		start: S.write + 0.1,
		html: `쓰기가 오면 먼저 디스크의 ${em("cyan", "WAL")}(Write-Ahead Log)&nbsp;끝에 append 한다. 장애가 나면 이 기록으로 되살린다.`,
	},
	{
		start: CUT.memtable,
		html: `그다음 메모리의 ${n("memtable")}&nbsp;에 넣는다. memtable 은 늘&nbsp;key&nbsp;순서로 정렬되어 있다.`,
	},
	{
		start: CUT.seal,
		html: `이 예시에서는 ${CONFIG.memMax}건이면 memtable 이 찬다. 찬 것은 ${em("yellow", "immutable")}&nbsp;이 되고 새 memtable 이 열린다.`,
	},
	{
		start: CUT.flush,
		html: "immutable memtable 을 정렬된 그대로 파일에 쓴다. flush 다.",
	},
	// 약자 풀이로 세 줄이 되어 나눴다. 뒤 자막은 첫 SSTable 이 L0 에 놓여 이름표가 뜰 때 뜬다
	{
		start: TF[0].land,
		html: `이 ${em("cyan", "SSTable")}(Sorted String Table)&nbsp;이 L0(Level&nbsp;0)&nbsp;에 놓인다.`,
	},
	{
		start: CUT.pile,
		html: `flush 가 끝난 WAL 은 지운다. 쓰기가 이어지면 L0 에 ${em("cyan", "SSTable")}&nbsp;이 쌓인다.`,
	},
	{
		start: CUT.stale,
		html: `SSTable 은 고치지 않는다. 같은 key 를 다시 쓰면 ${em("yellow", "옛 값")}이 아래 파일에 그대로 남는다.`,
	},
	{
		start: S.read + 0.1,
		html: `읽기는 ${n("memtable")}&nbsp;부터 본다. ${TG[0].key} 는 여기서 바로 찾는다.`,
	},
	{
		start: CUT.down,
		html: `memtable 에 없으면 ${em("cyan", "새 SSTable")}&nbsp;부터 옛&nbsp;SSTable&nbsp;순서로 내려간다.`,
	},
	{
		start: CUT.bloom,
		html: `${em("yellow", "bloom filter")}&nbsp;가 없다고 답하면 그 SSTable 에는 정말&nbsp;없다. 읽지 않고 건너뛴다.`,
	},
	{
		start: CUT.newest,
		html: `처음 찾은 값이 ${em("green", "최신")}이다. 더 아래에 있는 옛 값 ${rowText(staleBelow)} 은 읽지 않는다.`,
	},
	{
		start: S.delete + 0.1,
		html: `삭제도 쓰기다. 값을 지우는 대신 ${em("red", "tombstone")}&nbsp;이라는 삭제&nbsp;표시를 쓴다.`,
	},
	{
		start: CUT.hidden,
		html: `읽다가 tombstone 을 만나면 ${em("red", "없는 key")}&nbsp;로 답한다. 옛&nbsp;값&nbsp;${rowText(deletedOld)}&nbsp;은 디스크에 남아 있다.`,
	},
	{
		start: S.compact + 0.1,
		html: `L0 의 SSTable 은 key 범위가 서로 ${em("yellow", "겹칠&nbsp;수&nbsp;있다")}. ${CONFIG.l0Max}개가&nbsp;되면 compaction 이 시작된다.`,
	},
	{
		start: CUT.merge,
		html: `겹치는 SSTable 을 key 순서로 ${em("cyan", "병합")}한다. key 마다 가장&nbsp;새&nbsp;값만 L1 으로 간다.`,
	},
	{
		start: CUT.drop,
		html: `${em("red", "옛 값")}은 여기서 버린다. L1 이 마지막 level 이라 ${em("red", "tombstone")}&nbsp;도 버릴&nbsp;수&nbsp;있다.`,
	},
	{
		start: CUT.level,
		html: `L1 부터는 SSTable 끼리 key 범위가 ${em("green", "겹치지 않는다")}. level 마다 파일 하나만 보면 된다.`,
	},
	{
		start: S.recap + 0.1,
		html: `쓰기는 순차 쓰기가 되었다. 대신 compaction 이 같은&nbsp;데이터를 ${em("red", "다시 쓴다")}.`,
	},
	{
		start: CUT.styles,
		html: `leveled 는 읽기와 공간에, ${em("yellow", "size-tiered")}&nbsp;는&nbsp;쓰기에&nbsp;유리하다.`,
	},
	{
		start: CUT.users,
		html: `Bigtable · LevelDB · RocksDB · Cassandra 가 ${n("이 구조")}를 쓴다.`,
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
// 실제로 돌아가는 Python 이다 (검증: 이 줄들을 그대로 파일로 써서 SCRIPT 를 돌리고 SIM 과 대조한다).
// model.js 가 같은 동작을 JS 로 옮긴 것이다. 실제 엔진과 다른 점은 model.js 머리말에 있다
export const CODE = [
	"import zlib",
	`MEM_MAX, L0_MAX, SST_MAX = ${CONFIG.memMax}, ${CONFIG.l0Max}, ${CONFIG.sstMax}`,
	"wal, mem, L0, L1 = [], {}, [], []",
	"",
	"def put(key, value):",
	"    wal.append((key, value))  # 디스크",
	"    mem[key] = value          # 메모리",
	"    if len(mem) == MEM_MAX:",
	"        flush()",
	"",
	"def delete(key):",
	"    put(key, None)            # tombstone",
	"",
	"def flush():",
	"    rows = sorted(mem.items())",
	"    L0.insert(0, sstable(rows))",
	"    mem.clear(); wal.clear()",
	"    if len(L0) == L0_MAX:",
	"        compact()",
	"",
	"def get(key):",
	"    if key in mem:",
	"        return mem[key]",
	"    for sst in L0 + L1:       # 새 파일부터",
	'        if not bits(key) <= sst["bloom"]:',
	"            continue          # 없다",
	'        if key in sst["rows"]:',
	'            return sst["rows"][key]',
	"",
	"def sstable(rows):            # bloom 은 옵션",
	"    sst = dict(rows=dict(rows), bloom=set())",
	'    for key in sst["rows"]:',
	'        sst["bloom"] |= bits(key)',
	"    return sst",
	"",
	"def bits(key):                # bloom filter",
	"    h = zlib.crc32(key.encode())",
	"    return {h >> s & 31 for s in (0, 8, 16)}",
	"",
	"def compact():",
	"    new = {}",
	"    for sst in reversed(L0 + L1):",
	'        new.update(sst["rows"])  # 덮어쓴다',
	"    # L1 이 마지막 level: tombstone 도 버린다",
	"    live = [kv for kv in sorted(new.items())",
	"            if kv[1] is not None]",
	"    L0.clear(); L1.clear()",
	"    while live:",
	"        L1.append(sstable(live[:SST_MAX]))",
	"        live = live[SST_MAX:]",
];
const line = (text) => {
	const i = CODE.findIndex((l) => l.trim().startsWith(text));
	if (i < 0) throw new Error(`코드에 "${text}" 줄이 없다`);
	return i;
};
export const CODE_LINE = {
	put: line("def put"),
	walAppend: line("wal.append"),
	memSet: line("mem[key] = value"),
	full: [line("if len(mem) == MEM_MAX"), line("flush()")],
	tombstone: line("put(key, None)"),
	flushDef: line("def flush"),
	sorted: line("rows = sorted"),
	l0Insert: line("L0.insert"),
	clear: line("mem.clear()"),
	trigger: [line("if len(L0) == L0_MAX"), line("compact()")],
	getDef: line("def get"),
	inMem: line("if key in mem"),
	memHit: line("return mem[key]"),
	loop: line("for sst in L0 + L1"),
	bloom: line("if not bits(key)"),
	skip: line("continue"),
	inRows: line('if key in sst["rows"]'),
	sstHit: line('return sst["rows"][key]'),
	compactDef: line("def compact"),
	merge: [line("for sst in reversed"), line("new.update")],
	live: [
		line("# L1 이 마지막 level"),
		line("live = [kv"),
		line("if kv[1] is not None"),
	],
	l0Clear: line("L0.clear()"),
	write: [line("while live"), line("L1.append"), line("live = live[")],
	sstableDef: line("def sstable"),
};
// 코드 창이 한 번에 보이는 줄 수
export const CODE_ROWS = 16;
// 코드 줄이 쳐지는 묶음 [첫 줄, 끝 줄(포함하지 않음), 시작 시각]. 장면이 그 줄을 쓰기 전에 다 나온다.
// 뒤의 두 묶음은 창 아래(보이지 않는 곳)에서 쳐지고, 창이 그 줄로 넘어갈 때는 이미 다 나와 있다
export const CODE_TYPE = [
	[0, CODE_LINE.tombstone - 2, 0.4],
	[CODE_LINE.tombstone - 2, CODE_LINE.getDef - 1, S.write + 0.3],
	[CODE_LINE.getDef - 1, CODE_LINE.compactDef - 1, CUT.pile],
	[CODE_LINE.compactDef - 1, CODE.length, S.delete + 0.3],
];
// 맨 위에 보일 줄 [시각, 줄]. 그 시각부터 motion.move 동안 넘어간다.
// 단계가 바뀌며 넘어가는 것은 단계 시작에 맞춘다 (앞 단계의 poster 가 넘어가는 도중의 화면이 되지 않게)
export const CODE_SCROLL = [
	[0, 0],
	[CUT.seal - 0.8, CODE_LINE.put - 1],
	[S.read, CODE_LINE.getDef],
	[S.delete, CODE_LINE.put - 1],
	// 04 의 읽기(tombstone 을 만난다)는 get() 을, 05 의 마지막 쓰기와 flush 는 다시 put() · flush() 를 보인다
	[CUT.hidden - 0.4, CODE_LINE.getDef],
	[S.compact, CODE_LINE.put - 1],
	[CUT.merge - 0.5, CODE.length - CODE_ROWS],
];
// 강조 줄 [시각, 줄 목록]. null 은 강조 없음
const getMarks = (g) =>
	g.probes.flatMap((p) =>
		p.at === "mem"
			? [
					[p.arrive, [CODE_LINE.inMem]],
					...(p.hit ? [[p.answer, [CODE_LINE.memHit]]] : []),
				]
			: [
					[p.arrive, [CODE_LINE.loop]],
					[p.check, [CODE_LINE.bloom]],
					...(p.bloom ? [] : [[p.answer, [CODE_LINE.skip]]]),
					...(p.read ? [[p.read, [CODE_LINE.inRows]]] : []),
					...(p.hit ? [[p.hit, [CODE_LINE.sstHit]]] : []),
				],
	);
// 빨리 지나가는 flush 는 파일이 놓이는 순간 WAL 도 함께 지운다 (두 줄을 같이 강조한다)
const flushMarks = (f, last) => [
	[f.seal, [CODE_LINE.sorted]],
	...(f.walGone > f.land
		? [
				[f.land, [CODE_LINE.l0Insert]],
				[f.walGone, [CODE_LINE.clear]],
			]
		: [[f.land, [CODE_LINE.l0Insert, CODE_LINE.clear]]]),
	...(last ? [[f.walGone + 0.3, CODE_LINE.trigger]] : []),
];
export const CODE_MARKS = [
	[INTRO.appendAt[0], [CODE_LINE.walAppend]],
	[S.write, null],
	[TW[0].wal, [CODE_LINE.walAppend]],
	[TW[0].mem, [CODE_LINE.memSet]],
	[TW[3].mem, CODE_LINE.full],
	...flushMarks(TF[0]),
	[TW[4].chip, [CODE_LINE.walAppend, CODE_LINE.memSet]],
	...flushMarks(TF[1]),
	[TW[8].chip, [CODE_LINE.walAppend, CODE_LINE.memSet]],
	...flushMarks(TF[2]),
	[TW[12].chip, [CODE_LINE.walAppend, CODE_LINE.memSet]],
	[S.read, null],
	...TG.slice(0, 2).flatMap(getMarks),
	[S.delete, null],
	[deleted.chip, [CODE_LINE.tombstone]],
	[deleted.wal, [CODE_LINE.walAppend]],
	[deleted.mem, [CODE_LINE.memSet]],
	...getMarks(TG[2]),
	[S.compact, null],
	[TW[15].wal, [CODE_LINE.walAppend]],
	[TW[15].mem, CODE_LINE.full],
	...flushMarks(TF[3], true),
	[TX.start, CODE_LINE.merge],
	[TX.end, CODE_LINE.live],
	[TX.drop, [CODE_LINE.l0Clear]],
	[TX.gone, CODE_LINE.write],
	[S.recap, null],
].sort((a, b) => a[0] - b[0]);

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 요청 blue · 저장소에 쓴 것 cyan · 기다림 yellow · 찾음 green · 버림 red
const flushEntry = (f) => ({
	t: f.land,
	tone: "cyan",
	title: `flush → L0 ${sstName(f.sst.id)}`,
	detail: `${rowsText(f.sst.rows)} · 범위 ${f.sst.lo}..${f.sst.hi}`,
});
const getEntry = (g) => {
	const skips = g.probes.filter((p) => p.at === "sst" && !p.bloom);
	const read = g.probes.filter((p) => p.read);
	const where = g.probes[0].hit
		? g.tombstone
			? "memtable 의 tombstone"
			: "memtable 에서 찾음"
		: [
				...skips.map((p) => `${sstName(p.sst)} 건너뜀`),
				...read.map((p) => `${sstName(p.sst)} 읽음`),
			].join(" · ");
	return {
		t: g.done,
		tone: g.found ? "good" : "bad",
		title: `${getChip(g)} → ${getResult(g)}`,
		detail: `${where} · 읽은 SSTable ${g.filesRead}`,
	};
};
const path = (xs) => xs.join(" → ");
export const LOG_ENTRIES = [
	{
		t: INTRO.inPlaceAt[INTRO.inPlaceAt.length - 1] + 0.5,
		tone: "bad",
		title: `제자리 갱신  page ${path(INTRO.inPlace)}`,
		detail: "쓸 자리가 흩어진다 (random write)",
	},
	{
		t: INTRO.appendAt[INTRO.appendAt.length - 1] + 0.5,
		tone: "cyan",
		title: `이어 쓰기  offset ${path(INTRO.append)}`,
		detail: "끝에 붙인다 (sequential write)",
	},
	{
		t: TW[0].wal,
		tone: "blue",
		title: `${writeChip(TW[0])}  seq ${TW[0].seq}`,
		detail: "WAL 에 append → memtable 에 넣는다",
	},
	{
		t: TW[3].mem + 0.1,
		tone: "yellow",
		title: `memtable ${TW[3].memSize}/${CONFIG.memMax}`,
		detail: `들어온 순서 ${TW.slice(0, 4)
			.map((w) => w.key)
			.join(" ")} · 정렬 ${TF[0].keys.join(" ")}`,
	},
	{
		t: TF[0].sealEnd,
		tone: "yellow",
		title: "memtable → immutable",
		detail: "새 memtable 과 새 WAL 이 쓰기를 받는다",
	},
	...TF.map(flushEntry),
	{
		t: TW[12].mem + 0.2,
		tone: "yellow",
		title: `${writeChip(TW[12])}  seq ${TW[12].seq}`,
		detail: `옛 값 ${TW[12].key}=${TW[12].value - 1} 은 ${sstName(1)} 에 남는다`,
	},
	...TG.slice(0, 2).map(getEntry),
	{
		t: deleted.mem,
		tone: "bad",
		title: `${writeChip(deleted)}  seq ${deleted.seq}`,
		detail: `memtable 에 ${rowText(deleted)} (tombstone)`,
	},
	getEntry(TG[2]),
	{
		t: TX.start,
		title: `compaction  L0 ${TX.inputs.length}개 → L1`,
		detail: `${TX.inputs.map(sstName).join(" · ")} 을 병합한다`,
	},
	{
		t: TX.drop,
		tone: "bad",
		title: `버림 ${TX.stats.in - TX.stats.out}건`,
		detail: `옛 값 ${TX.stats.old} · tombstone ${TX.stats.tomb}`,
	},
	...TX.outputs.map((o, i) => ({
		t: TX.gone + 0.3 + i * 0.5,
		tone: "good",
		title: `L1 ${sstName(o.id)}  범위 ${o.lo}..${o.hi}`,
		detail: rowsText(o.rows),
	})),
	{
		t: S.recap + 0.9,
		tone: "good",
		title: "Done",
		detail: `입력 ${TX.stats.in}건 → L1 ${TX.stats.out}건 · L0 0개`,
	},
].sort((a, b) => a.t - b.t);

// ───────── 하단 상태 줄 ─────────
const changed = {
	seq: TW.map((w) => w.wal),
	mem: [...TW.map((w) => w.mem), ...TF.map((f) => f.sealEnd)],
	l0: [...TF.map((f) => f.land), TX.gone],
	l1: [TX.columns[0].land, TX.gone],
	read: TG.flatMap((g) => g.probes.filter((p) => p.read).map((p) => p.read)),
};
export function countsAt(t) {
	const written = TW.filter((w) => t >= w.wal);
	const sealed = TF.filter((f) => t >= f.seal).length;
	const landed = TF.filter((f) => t >= f.land).length;
	const compacted = t >= TX.gone;
	const outputs = TX.columns.filter((c) => c.kept && t >= c.land).length;
	return {
		seq: written.length,
		// 지금 쓰기를 받는 memtable 에 든 건수
		mem: TW.filter((w) => t >= w.mem && w.gen === sealed + 1).length,
		l0: compacted ? 0 : landed,
		l1: Math.ceil(outputs / CONFIG.sstMax),
		read: TG.reduce(
			(sum, g) => sum + g.probes.filter((p) => p.read && t >= p.read).length,
			0,
		),
	};
}
export function statusAt(t) {
	if (t < S.write) {
		return [
			{ label: "쓰기", value: "-" },
			{ label: "memtable", value: "-" },
			{ label: "L0", value: "-" },
			{ label: "L1", value: "-" },
			{ label: "읽은 SSTable", value: "-" },
		];
	}
	const c = countsAt(t);
	return [
		{
			label: "쓰기",
			value: `${c.seq}건`,
			tone: "blue",
			changedAt: changed.seq,
		},
		{
			label: "memtable",
			value: `${c.mem}/${CONFIG.memMax}`,
			tone: c.mem === CONFIG.memMax ? "yellow" : undefined,
			changedAt: changed.mem,
		},
		{
			label: "L0",
			value: `SSTable ${c.l0}개`,
			tone: c.l0 === CONFIG.l0Max ? "yellow" : "cyan",
			changedAt: changed.l0,
		},
		{
			label: "L1",
			value: `SSTable ${c.l1}개`,
			tone: "cyan",
			changedAt: changed.l1,
		},
		{
			label: "읽은 SSTable",
			value: t < S.read ? "-" : `${c.read}개`,
			tone: t < S.read ? undefined : "cyan",
			changedAt: changed.read,
		},
	];
}

// ───────── 각주 ─────────
// 그림 아래 두 줄. 첫 줄은 범례와 함께 늘 보이고, 둘째 줄은 단계마다 바뀐다 [시작 시각, 글].
// 기본값은 RocksDB 11.14.0 · LevelDB 소스에서 확인했다 (출처는 보고서에 있다)
export const NOTE_FIXED = `값은 그 key 를 몇 번째로 썼는지다. 예시는 memtable ${CONFIG.memMax}건 · SSTable ${CONFIG.sstMax}건으로 줄였다.`;
export const NOTES = [
	[
		S.write,
		"RocksDB 기본값은 memtable 64MB (write_buffer_size) 이고 구조는 skiplist 다.",
	],
	// bloom filter 를 말하기 시작할 때(표지가 나타날 때)부터 보인다. 그 전의 읽기는 memtable 에서 끝나므로
	// 앞 각주가 이어 보여도 맞다
	[
		CUT.bloom,
		"이 예시는 SSTable 마다 bloom filter 를 만든다. RocksDB · LevelDB 기본값은 filter 없음.",
	],
	[
		S.delete,
		"LevelDB 문서는 tombstone 을 deletion marker 라 부른다. 삭제도 WAL 에 먼저 쓴다.",
	],
	[
		S.compact,
		`L0 ${CONFIG.l0Max}개는 RocksDB 기본값이다 (level0_file_num_compaction_trigger). LevelDB 도 ${CONFIG.l0Max}개다.`,
	],
	[
		CUT.drop,
		"tombstone 은 더 아래 level 에 그 key 가 없을 때만 버린다. 이 그림은 L1 이 마지막이다.",
	],
	[CUT.level, "RocksDB 기본값은 7 level 이고 level 마다 크기 한도가 10배다."],
];
export const noteAt = (t) => {
	let text = NOTES[0][1];
	for (const [at, s] of NOTES) if (t >= at) text = s;
	return text;
};

// ───────── 06 의 정리 ─────────
// 한 줄은 40px 글자로 main 폭 안에 들어가야 한다. mark 는 얻는 것 + · 치르는 값 − · 그 밖의 사실 •
// tone 은 기호의 색이다: good green · bad red · info 회색 · warn yellow(비교 대상) · now accent(자막이 지금 말하는 줄)
export const RECAP = [
	{
		title: "얻는 것과 치르는 값",
		items: [
			{ mark: "+", tone: "good", text: "쓰기가 전부 순차 쓰기가 된다" },
			{
				mark: "−",
				tone: "bad",
				text: "쓰기 증폭: compaction 이 같은 데이터를 다시 쓴다",
			},
			{
				mark: "−",
				tone: "bad",
				text: "읽기 증폭: 한 번 읽을 때 여러 SSTable 을 본다",
			},
			{
				mark: "−",
				tone: "bad",
				text: "공간 증폭: 옛 값과 tombstone 이 한동안 남는다",
			},
		],
	},
	{
		key: "styles",
		title: "compaction 방식 · size-tiered 는 크기가 비슷한 SSTable 끼리 합친다",
		items: [
			{
				mark: "•",
				tone: "info",
				text: "leveled (이 편의 방식): 읽기 · 공간 증폭이 작다",
			},
			// 자막이 이 줄을 yellow(비교 대상)로 말한다. 기호도 같은 색이다
			{
				mark: "•",
				tone: "warn",
				text: "size-tiered: 쓰기 증폭이 작다",
			},
		],
	},
	{
		key: "users",
		title: "쓰는 곳",
		items: [
			// 자막이 이 줄을 accent(지금 봐야 할 것)로 말한다. 기호도 같은 색이다
			{
				mark: "•",
				tone: "now",
				text: "Bigtable · LevelDB · RocksDB · Cassandra",
			},
		],
	},
];
