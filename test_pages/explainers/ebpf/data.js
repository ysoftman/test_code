// eBPF 편의 화면 내용. 코드, bytecode, JIT 결과, 이벤트 기록을 여기 모은다.
//
// bytecode 는 아래 두 C 파일을 Homebrew clang 23 으로 실제 컴파일해
// `llvm-objdump -d --no-print-imm-hex` 로 뽑은 그대로다 (`clang -O2 -g -target bpf -c`).
// 화면 폭 때문에 몇 줄은 접어서 요약했고, 접은 줄은 fold 로 표시한다.
// x86-64 쪽은 커널 x86 JIT 이 이 명령에 내는 바이트를 llvm-mc 로 역어셈블한 Intel 표기다.

import { mulberry32 } from "../kit/kit.js";

// 오른쪽 코드 창은 42글자 폭이라 줄을 짧게 나눴다. 들여쓰기는 공백 2칸 (pre 안의 tab 은 8칸이 된다)
const HEAD = [
	"struct {",
	"  __uint(type, BPF_MAP_TYPE_HASH);",
	"  __uint(max_entries, 1024);",
	"  __type(key, u32);    // pid",
	"  __type(value, u64);  // count",
	'} counts SEC(".maps");',
	"",
	'SEC("tp/syscalls/sys_enter_openat")',
	"int count_open(void *ctx)",
	"{",
	"  u64 id = bpf_get_current_pid_tgid();",
	"  u32 pid = id >> 32;",
];

// 처음 쓴 코드. lookup 결과가 NULL 일 수 있는데 검사 없이 쓴다 (03 에서 verifier 가 거절한다)
export const CODE_DRAFT = [
	...HEAD,
	"  u64 *v;",
	"",
	"  v = bpf_map_lookup_elem(&counts, &pid);",
	"  __sync_fetch_and_add(v, 1);",
	"  return 0;",
	"}",
];

// 고친 코드. NULL 이면 새로 넣고, 있으면 1 을 더한다
export const CODE_FINAL = [
	...HEAD,
	"  u64 one = 1, *v;",
	"",
	"  v = bpf_map_lookup_elem(&counts, &pid);",
	"  if (v)",
	"    __sync_fetch_and_add(v, 1);",
	"  else",
	"    bpf_map_update_elem(&counts, &pid,",
	"                        &one, BPF_ANY);",
	"  return 0;",
	"}",
];

// 고친 코드에서 바뀐 줄 (0부터 센 줄 번호)
export const FIX_LINES = [12, 15, 16, 17, 18, 19];

// 코드 창 줄 번호 (1부터). 화면 문구와 강조가 같은 줄을 가리키게 한 곳에 둔다
export const SRC = {
	pidTgid: 11,
	shift: 12,
	locals: 13,
	lookup: 15,
	draftAdd: 16,
	draftRet: 17,
	ifV: 16,
	add: 17,
	update: [19, 20],
	ret: 21,
};

// llvm-objdump 한 줄: i 명령 번호, asm 명령, note 설명(화면에서는 "; " 를 붙인다), src 코드 줄
export const LIST_DRAFT = [
	{ i: "0", asm: "call 14", note: "get_current_pid_tgid", src: SRC.pidTgid },
	{ i: "1", asm: "r0 >>= 32", note: "상위 32bit (tgid)", src: SRC.shift },
	{ i: "2", asm: "*(u32 *)(r10 - 4) = w0", note: "스택에 pid", src: SRC.shift },
	{ i: "3", asm: "r2 = r10", src: SRC.lookup },
	{ i: "4", asm: "r2 += -4", note: "r2 = &pid", src: SRC.lookup },
	{ i: "5", asm: "r1 = 0 ll", note: "counts map 자리", src: SRC.lookup },
	{ i: "7", asm: "call 1", note: "map_lookup_elem", src: SRC.lookup },
	{ i: "8", asm: "r1 = 1", src: SRC.draftAdd },
	{
		i: "9",
		asm: "r1 = atomic_fetch_add((u64 *)(r0 + 0), r1)",
		src: SRC.draftAdd,
	},
	{ i: "10", asm: "w0 = 0", note: "return 0", src: SRC.draftRet },
	{ i: "11", asm: "exit", src: SRC.draftRet },
];

export const LIST_FINAL = [
	{ i: "0", asm: "call 14", note: "get_current_pid_tgid", src: SRC.pidTgid },
	{ i: "1", asm: "r0 >>= 32", note: "상위 32bit (tgid)", src: SRC.shift },
	{ i: "2", asm: "*(u32 *)(r10 - 4) = w0", note: "스택에 pid", src: SRC.shift },
	{
		i: "3–8",
		asm: "… one = 1, r2 = &pid, r1 = &counts",
		fold: true,
		src: [SRC.locals, SRC.lookup],
	},
	{ i: "9", asm: "call 1", note: "map_lookup_elem", src: SRC.lookup },
	{
		i: "10",
		asm: "if r0 == 0 goto +2",
		note: "NULL 이면 13 으로",
		src: SRC.ifV,
	},
	{
		i: "11",
		asm: "r6 = atomic_fetch_add((u64 *)(r0 + 0), r6)",
		src: SRC.add,
	},
	{ i: "12", asm: "goto +8", note: "21 로", src: SRC.add },
	{
		i: "13–19",
		asm: "… r1 = &counts, r2 = &pid, r3 = &one, r4 = 0",
		fold: true,
		src: SRC.update,
	},
	{ i: "20", asm: "call 2", note: "map_update_elem", src: SRC.update },
	{ i: "21", asm: "w0 = 0", note: "return 0", src: SRC.ret },
	{ i: "22", asm: "exit", src: SRC.ret },
];

// verifier 가 실제로 내는 거절 메시지 (kernel/bpf/verifier.c 의 check_mem_access)
export const VERIFIER_ERROR = "R0 invalid mem access 'map_value_or_null'";

// verifier 가 확인하는 것. 03 오른쪽 목록
export const CHECKS = [
	{ id: "helper", text: "허용된 helper" },
	{ id: "stack", text: "stack 범위" },
	{ id: "null", text: "NULL 검사" },
	{ id: "mem", text: "메모리 범위" },
	{ id: "exit", text: "exit 도달" },
];

// BPF 명령 ↔ x86-64 JIT 결과. src 는 코드 창 줄
export const JIT_PAIRS = [
	{ bpf: "r0 >>= 32", x86: "shr rax, 32", src: SRC.shift },
	{
		bpf: "*(u32 *)(r10 - 4) = w0",
		x86: "mov dword ptr [rbp - 4], eax",
		src: SRC.shift,
	},
	{ bpf: "r6 = 1", x86: "mov ebx, 1", src: SRC.locals },
	{ bpf: "r2 = r10", x86: "mov rsi, rbp", src: SRC.lookup },
	{ bpf: "r2 += -4", x86: "add rsi, -4", src: SRC.lookup },
	{
		bpf: "r6 = atomic_fetch_add((u64 *)(r0 + 0), r6)",
		x86: "lock xadd qword ptr [rax], rbx",
		src: SRC.add,
	},
	{ bpf: "w0 = 0", x86: "xor eax, eax", src: SRC.ret },
];

// x86-64 JIT 의 고정 레지스터 대응 (arch/x86/net/bpf_jit_comp.c). r1~r5 가 x86-64 함수 인자
// 레지스터와 같은 순서라 helper 를 그대로 call 한다
export const REG_MAP = [
	["r0", "rax"],
	["r1", "rdi"],
	["r2", "rsi"],
	["r6", "rbx"],
	["r10", "rbp"],
];

// 02 오른쪽 레지스터 11개. 역할이 같은 것은 한 묶음이다. sub 는 역할 아래 한 줄로 붙는다
export const REGISTERS = [
	{ id: "r0", names: ["r0"], text: "반환값" },
	{ id: "args", names: ["r1", "r2", "r3", "r4", "r5"], text: "함수 인자" },
	{ id: "saved", names: ["r6", "r7", "r8", "r9"], text: "호출 뒤에도 보존" },
	{
		id: "fp",
		names: ["r10"],
		text: "stack frame pointer",
		sub: "(읽기 전용)",
	},
];

// 프로세스 이름과 PID 는 예시 값이다
export const PROCS = [
	{ name: "bash", pid: 2817 },
	{ name: "nginx", pid: 1066 },
	{ name: "python3", pid: 3104 },
];

// openat() 이벤트. 처음 넷은 천천히(처음 보는 PID 는 map 에 넣고, 있으면 더한다), 나머지는 빠르게 몰아친다.
// 시각은 createStage 때 한 번 정하고, 난수는 고정 seed 라 매번 같다
export function buildEvents(start) {
	const slow = [
		[0, 0],
		[1, 1],
		[0, 2],
		[2, 2.8],
	];
	// 몰아치는 구간의 PID 별 횟수 (nginx 가 가장 많이 연다). 합계는 18
	const burst = [
		...Array(11).fill(1),
		...Array(4).fill(0),
		...Array(3).fill(2),
	];
	const rand = mulberry32(0xeb9f);
	for (let i = burst.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[burst[i], burst[j]] = [burst[j], burst[i]];
	}
	const events = slow.map(([proc, dt]) => ({ proc, at: start + dt }));
	let at = start + 3.6;
	for (const proc of burst) {
		events.push({ proc, at });
		at += 0.12 + rand() * 0.08;
	}
	const seen = new Set();
	const counts = PROCS.map(() => 0);
	return events.map((e, index) => {
		const isNew = !seen.has(e.proc);
		seen.add(e.proc);
		counts[e.proc] += 1;
		return {
			...e,
			index,
			isNew,
			slow: index < slow.length,
			count: counts[e.proc],
		};
	});
}

// full · whereFull 은 약자 풀이다. 칸 폭이 고정이라 본문 아래 한 줄에 작게 붙인다 (stage.css 의 .eb-hook-gloss)
export const HOOKS = [
	{
		hook: "kprobe · uprobe",
		where: "커널 · 사용자 함수의 진입과 반환",
		use: "관측",
	},
	{
		hook: "tracepoint",
		where: "커널에 미리 심어 둔 이벤트 지점",
		use: "관측",
		current: true,
	},
	{
		hook: "XDP",
		full: "eXpress Data Path",
		where: "NIC 드라이버가 패킷을 받은 직후",
		whereFull: "NIC(Network Interface Card)",
		use: "네트워크",
	},
	{
		hook: "tc",
		full: "traffic control",
		where: "네트워크 스택의 송수신 경로",
		use: "네트워크",
	},
	{
		hook: "LSM",
		full: "Linux Security Modules",
		where: "커널의 보안 검사 지점",
		use: "보안",
	},
];

export const TOOLS = [
	["관측", "bpftrace · BCC(BPF Compiler Collection)"],
	["네트워크", "Cilium"],
	["보안", "Falco · Tetragon"],
];

// 같은 집계(프로세스 이름별 openat 횟수)를 bpftrace 한 줄로
export const BPFTRACE =
	"bpftrace -e 'tracepoint:syscalls:sys_enter_openat { @[comm] = count(); }'";

export const RECAP = [
	{
		title: "장점",
		mark: "+",
		tone: "good",
		// 항목은 [본문, 보충] 이다. 보충은 본문 아래 dim 한 줄로, 앞 단계에서 본 근거를 다시 짚는다.
		// 보충이 배열이면 조각을 띄어 쓰고 조각 안에서는 줄을 바꾸지 않는다 (stage.css 의 .eb-nowrap)
		items: [
			[
				"커널 소스 수정, 모듈, 재부팅 없이 기능을 더한다",
				"정해진 hook 에 붙어 이벤트마다 돈다 (01)",
			],
			[
				"verifier 를 통과한 프로그램만 커널에서 돈다",
				"모든 경로가 안전하게 exit 에 닿아야 통과한다 (03)",
			],
			[
				"JIT 으로 기계어가 되어 네이티브 코드에 가까운 속도로 돈다",
				"BPF 명령을 CPU 명령으로 하나씩 번역한다 (04)",
			],
			[
				"map 으로 커널과 사용자 공간이 데이터를 나눈다",
				"커널이 쌓은 값을 사용자 공간 도구가 bpf() 로 읽는다 (05)",
			],
		],
	},
	{
		title: "한계",
		mark: "−",
		tone: "bad",
		// CO-RE 는 구조체 배치(필드 오프셋) 차이를 푸는 것이라 hook · helper 차이와는 따로 적는다.
		// 두 칸의 항목 수를 맞추려고 verifier 제약을 "코드를 고쳐야 함" 과 "스택 · 복잡도 상한" 으로 나눈다
		items: [
			[
				"verifier 를 통과하도록 코드를 고쳐야 할 때가 있다",
				"03 에서 NULL 검사를 넣고서야 통과했다",
			],
			[
				"verifier 제약: 작은 스택(최대 512 B), 검사 복잡도 상한",
				// BPF_COMPLEXITY_LIMIT_INSNS (커널 5.2 에서 100만으로 올렸다)
				"따라가는 명령은 100만 개까지 (5.2 이후)",
			],
			[
				"커널 버전마다 hook · helper · 구조체 배치가 다르다",
				// 풀이 한가운데에서 꺾이지 않게 조각으로 나눈다. "CO-RE(…)" 가 한 줄을 거의 다 써서 "… 로 완화" 로 끝내면
				// 조사만 다음 줄로 밀리므로, 앞 항목의 "verifier 제약: …" 처럼 쓴다
				[
					"구조체 차이 완화:",
					"BTF(BPF Type Format) ·",
					"CO-RE(Compile Once – Run Everywhere)",
				],
			],
			[
				"로드하려면 root 나 CAP_BPF · CAP_PERFMON 권한이 필요하다",
				"03 에서 sudo 로 띄운 이유다",
			],
		],
	},
];
