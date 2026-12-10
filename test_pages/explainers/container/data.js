/*
 * Container 편의 화면 내용과 시각표.
 *
 * 값의 출처 (2026-12-07 에 확인):
 * - namespace 8종류 · CLONE_NEW* flag · 가르는 것: namespaces(7) "Namespace types" 표 (man-pages 6.19).
 *   /proc/pid/ns/ 의 이름(cgroup ipc mnt net pid time user uts)도 같은 page 에 있다.
 * - unshare 옵션(--pid --fork --mount-proc): unshare(1) (util-linux). --mount-proc 는 mount namespace 도 새로 만든다.
 * - NStgid: proc_pid_status(5). 왼쪽이 procfs 를 mount 한 PID namespace 의 값, 오른쪽이 안쪽 namespace 의 값이다.
 * - cgroup v2 파일(cgroup.procs · memory.max · memory.current · memory.events · cpu.max · cpu.stat):
 *   Documentation/admin-guide/cgroup-v2.rst. cpu.max 는 "$MAX $PERIOD" (마이크로초), 기본값 "max 100000".
 * - overlayfs(lowerdir · upperdir · workdir · merged, copy_up, whiteout = 장치 번호 0/0 character device,
 *   lowerdir 는 왼쪽이 위층, lower layer 공유): Documentation/filesystems/overlayfs.rst.
 * - config.json(process.args · root.path · linux.namespaces · linux.resources.memory.limit · cpu.quota · cpu.period):
 *   OCI runtime-spec config.md · config-linux.md (1.3.0+dev). runc run 은 runc-run(8).
 * - runc 가 하는 일과 하지 않는 일: runtime-spec 에는 image layer 가 없다. layer 를 겹쳐 bundle 의 rootfs 에 mount 하는 쪽은
 *   containerd 다 (docs/content-flow.md 의 active snapshot, containerd-shim-runc-v2 의 mount.All(mounts, rootfs) 다음에
 *   runc create). runc 는 새 mount namespace 안에서 그 rootfs 로 pivot_root 한다 (libcontainer/rootfs_linux.go,
 *   runc-create(8) 의 --no-pivot). runc spec 의 기본 namespace 는 cgroup v2 일 때 6개다 (libcontainer/specconv/example.go).
 * - CLONE_NEWTIME 은 CSIGNAL 과 겹쳐 unshare · clone3 로만 쓴다: include/uapi/linux/sched.h 의 주석.
 * - 모든 syscall 이 지나는 tracepoint raw_syscalls:sys_enter: include/trace/events/syscalls.h.
 *
 * 화면의 명령과 출력은 Linux 6.18 (aarch64, cgroup v2) 위의 ubuntu:24.04 컨테이너(util-linux 2.39.3,
 * runc 1.3.4)에서 실제로 실행해 형식과 결과를 확인했다. PID(4320 · 4321 · 4322)와 메모리 사용량은 예시 값이다.
 * 코드 창(CODE)은 위에서부터 그대로 쳐서 끝까지 되는 것을 확인했다 (예시 PID 만 실제 값으로 바꿨다).
 * 05 의 config.json 은 runc spec 이 만든 기본값에서 process.args · terminal · linux.resources 를 고쳐 실행한 것의 발췌다.
 */

// ───────── 예시 값. 화면의 숫자는 전부 여기서 나온다 ─────────

export const PID = {
	unshare: 4320, // unshare(1) 자신. --fork 로 sh 를 child 로 띄운다
	sh: 4321, // host 에서 본 sh. 새 PID namespace 안에서는 1 이다
	hog: 4322, // sh 가 03 에서 띄우는 tail /dev/zero
};
// 새 PID namespace 안에서 본 값. ps 는 sh 가 그 안에서 띄운 둘째 process 다
export const NS_PID = { sh: 1, ps: 2 };
// 01 의 ps 출력에 보이는 host 의 app (예시)
export const HOST_APPS = [
	{ pid: 2931, comm: "nginx" },
	{ pid: 2964, comm: "redis-server" },
];

const MIB = 1024 * 1024;
export const MEM = {
	text: "100M", // memory.max 에 적는 값
	limitMib: 100,
	bytes: 100 * MIB, // 읽으면 바이트로 나온다: 104857600
	baseMib: 2, // sh 만 있을 때의 사용량 (예시)
};
export const CPU = {
	quota: 50000, // 마이크로초
	period: 100000,
	periods: 5, // 03 의 타임라인에 그리는 주기 수
};
export const CPU_MAX_TEXT = `${CPU.quota} ${CPU.period}`;
export const CPU_MS = { quota: CPU.quota / 1000, period: CPU.period / 1000 };

export const CGROUP_DIR = "/sys/fs/cgroup/demo";
// overlay 를 연습할 자리. cgroupfs 안에서는 mkdir 이 cgroup 을 만들므로 작업 directory 를 따로 둔다.
// upperdir 는 overlayfs 위에 둘 수 없다. host 의 /tmp(ext4 · xfs · tmpfs)는 되고, container 안의 /tmp 는 tmpfs 로 mount 해야 된다
export const OVL_DIR = "/tmp/ovl";

// ───────── 코드 창: host 의 root shell 에서 치는 명령 ─────────
// 줄은 36칸(unshare 줄) 안에서 끊었다. mount 의 -o 는 여러 번 줄 수 있어 층마다 한 줄로 나눴다
// (util-linux 2.39.3 에서 한 번에 준 것과 같은 mount 가 되는 것을 확인했다).
// 위에서부터 그대로 치면 되는 순서다. 2 에서 cgroup directory 로 들어갔으므로 3 은 제 directory 를 만들어 옮겨 간다

export const CODE = [
	"# 1. namespace: 보이는 것",
	"unshare --pid --fork --mount-proc sh",
	"",
	"# 2. cgroup v2: 쓰는 양 (다른 터미널)",
	`mkdir ${CGROUP_DIR}`,
	`cd ${CGROUP_DIR}`,
	`echo ${PID.sh} > cgroup.procs`,
	`echo ${MEM.text} > memory.max`,
	`echo "${CPU_MAX_TEXT}" > cpu.max`,
	"",
	"# 3. overlayfs: 파일",
	`mkdir ${OVL_DIR} && cd ${OVL_DIR}`,
	"mkdir app base up work merged",
	"mount -t overlay overlay \\",
	"  -o lowerdir=app:base \\",
	"  -o upperdir=up,workdir=work \\",
	"  merged",
];
// 코드 창 줄 번호 (0부터). 줄 내용으로 찾으므로 CODE 에 줄을 더하거나 빼도 어긋나지 않는다
const lineOf = (head) => CODE.findIndex((l) => l.trimStart().startsWith(head));
export const LINE = {
	nsHead: lineOf("# 1."),
	unshare: lineOf("unshare "),
	cgHead: lineOf("# 2."),
	mkdir: lineOf(`mkdir ${CGROUP_DIR}`),
	cd: lineOf(`cd ${CGROUP_DIR}`),
	procs: lineOf(`echo ${PID.sh} `),
	memory: lineOf(`echo ${MEM.text} `),
	cpu: lineOf(`echo "${CPU_MAX_TEXT}"`),
	ovHead: lineOf("# 3."),
	ovDir: lineOf(`mkdir ${OVL_DIR}`),
	ovMk: lineOf("mkdir app "),
	mount: lineOf("mount -t overlay"),
	lower: lineOf("-o lowerdir="),
	upper: lineOf("-o upperdir="),
	merged: lineOf("merged"),
};
export const MKDIR_LINES = [LINE.ovDir, LINE.ovMk];
export const MOUNT_LINES = [LINE.mount, LINE.lower, LINE.upper, LINE.merged];

// ───────── 01 ─────────

export const UNITS = {
	vm: [
		{ title: "VM 1", app: "nginx" },
		{ title: "VM 2", app: "redis" },
	],
	ctr: [
		{ title: "container 1", app: "nginx" },
		{ title: "container 2", app: "redis" },
	],
};
export const BASE = {
	hyp: { name: "hypervisor", note: "VM 마다 가상 하드웨어를 만든다" },
	kernel: { name: "host kernel (Linux)", note: "container 들이 같이 쓴다" },
};
export const GUEST = { name: "guest kernel", note: "VM 마다 하나" };
// VM 도 container 도 제 파일(실행 파일 · library)은 따로 들고 있다. 다른 것은 kernel 이다
export const UNIT_FILES = { name: "bin · lib", note: "app 이 쓰는 파일" };
export const NO_GUEST = "guest kernel 이 없다";
// 셋을 공정하게 묶는 말이다. overlayfs 는 process 마다 정하는 장치가 아니라 directory 를 합치는 filesystem 이다
export const FEATURE_HEAD =
	"process 를 container 로 만드는 kernel 기능 세 가지";
// kind 는 stage.js 의 KIND 열쇠다. 02 · 03 · 04 의 상자가 같은 색을 쓴다
export const FEATURES = [
	{
		kind: "view",
		name: "namespace",
		what: "보이는 것을 가른다",
		eg: "PID · mount · network",
		how: "unshare · clone()",
		line: LINE.nsHead,
	},
	{
		kind: "limit",
		name: "cgroup",
		what: "쓰는 양을 제한한다",
		eg: "memory · CPU",
		how: "/sys/fs/cgroup 의 파일",
		line: LINE.cgHead,
	},
	{
		kind: "path",
		name: "overlayfs",
		what: "파일을 겹쳐 보인다",
		eg: "image layer + 쓰기 층",
		how: "mount -t overlay",
		line: LINE.ovHead,
	},
];

// ───────── 02 ─────────

// host 에서 본 process. 마지막 줄이 unshare 가 띄운 sh 다
export const HOST_PROCS = [
	{ pid: 1, comm: "systemd" },
	{ pid: 812, comm: "sshd" },
	{ pid: PID.unshare, comm: "unshare" },
	{ pid: PID.sh, comm: "sh" },
];
export const HIDDEN_TEXT = "안 보임";
export const SAME_TEXT = "같은 process";

// namespaces(7) 의 표. name 은 /proc/pid/ns/ 의 이름, made 는 02 의 unshare 명령이 새로 만든 것
// (--pid 와, --mount-proc 가 함께 만드는 mount namespace)
export const NAMESPACES = [
	{ name: "pid", flag: "CLONE_NEWPID", what: "process ID", made: true },
	{ name: "mnt", flag: "CLONE_NEWNS", what: "mount point", made: true },
	{ name: "net", flag: "CLONE_NEWNET", what: "network 장치 · port" },
	{ name: "uts", flag: "CLONE_NEWUTS", what: "hostname" },
	{ name: "ipc", flag: "CLONE_NEWIPC", what: "System V IPC" },
	{ name: "user", flag: "CLONE_NEWUSER", what: "user · group ID" },
	{ name: "cgroup", flag: "CLONE_NEWCGROUP", what: "cgroup root" },
	{
		name: "time",
		flag: "CLONE_NEWTIME",
		what: "boot · monotonic 시계",
		// 이 flag 는 clone() 의 exit signal 자리(CSIGNAL)와 겹친다. 자세한 말은 NS_NOTE 에 있다
		note: "clone() 은 안 됨",
	},
];
export const NS_HEAD = "namespace 8종류 · clone() 과 unshare() 의 flag";
export const NS_MADE = "새로 만듦";
export const NS_NOTE =
	"PID 는 예시 값이다 · 명령은 host 에서 root 로 실행한다 · time 은 unshare 와 clone3 만 받는다";

// ───────── 03 ─────────

// cgroup directory 안의 파일 (cgroup-v2.rst 의 "Interface Files"). desc 는 그 문서의 설명을 줄인 것이다
export const CG_FILES = [
	{ name: "cgroup.procs", desc: "이 cgroup 에 든 process 의 PID" },
	{ name: "memory.max", desc: "메모리 한도 (바이트)" },
	{ name: "memory.current", desc: "지금 쓰는 메모리 (바이트)" },
	{ name: "memory.events", desc: "한도에 닿은 횟수 · kill 된 process 수" },
	{ name: "cpu.max", desc: "쓸 수 있는 시간과 주기 (마이크로초)" },
	{ name: "cpu.stat", desc: "지난 주기 수 · 멈춘 횟수" },
];
export const HOG_CMD = "tail /dev/zero";
export const BUSY_CMD = "while :; do :; done";
export const CG_PROC_HEAD = "이 cgroup 안의 process";
export const CG_TEXT = {
	empty: "(비어 있음)",
	run: "실행",
	wait: "기다림",
	killed: "Killed",
	oom: "OOM kill",
	period: "주기",
	used: "CPU 를 쓴 시간",
	elapsed: "지난 시간",
};
export const CG_NOTE =
	"PID · 사용량은 예시 값이다 · controller 가 꺼져 있으면 cgroup.subtree_control 에 먼저 켠다";

// ───────── 04 ─────────

// 위에서 아래 순서. lowerdir=app:base 는 왼쪽(app)이 위층이다
export const LAYERS = [
	{ key: "merged", kind: "view", name: "merged/", note: "container 가 보는 /" },
	{
		key: "up",
		kind: "path",
		name: "upperdir  up/",
		note: "container 의 쓰기 층",
	},
	{
		key: "app",
		kind: "path",
		name: "lowerdir  app/",
		note: "image layer · 읽기 전용",
	},
	{
		key: "base",
		kind: "path",
		name: "lowerdir  base/",
		note: "image layer · 읽기 전용",
	},
];
export const SHARED_NOTE = "lowerdir 는 그대로다 · 여럿이 함께 쓴다";
export const MOTD_TEXT = "hello from base";
const PAGE_TEXT = "<p>web</p>";
export const PAGE_EDITED = "<p>web</p> hi"; // echo hi >> 로 한 줄 덧붙인 뒤 (줄바꿈은 빈칸으로 적었다)
// 파일 세 개. home 은 처음에 그 파일이 들어 있는 층, text 는 내용이다
export const FILES = [
	{ key: "sh", path: "bin/sh", home: "base", text: "실행 파일" },
	{ key: "index", path: "www/index.html", home: "app", text: PAGE_TEXT },
	{ key: "motd", path: "etc/motd", home: "base", text: MOTD_TEXT },
];
export const LOOKUP_TEXT = "↓ 위층부터 찾는다";
export const WHITEOUT_DEV = "c 0,0"; // ls -l 의 "c--------- … 0, 0": 장치 번호 0/0 character device
export const MISS_TEXT = "없음";
export const HIT_TEXT = "있음";
export const COPY_TEXT = "copy_up";
export const EDITED_TEXT = "수정됨";
export const WHITEOUT_TEXT = "whiteout";
export const OV_NOTES = [
	"whiteout 은 장치 번호 0,0 인 character device 다 · 파일 이름은 예시다",
	"workdir 은 upperdir 와 같은 filesystem 의 directory 여야 한다",
];

// ───────── 05 ─────────

// OCI runtime-spec 의 config.json 에서 이 편과 관련된 부분만 추렸다. … 은 줄였다는 표시다.
// namespaces 의 순서는 runc spec 이 만든 그대로다 (pid, network, ipc, uts, mount, cgroup)
export const CONFIG = [
	"{",
	'  "process": { "args": ["sleep", "300"] },',
	'  "root": { "path": "rootfs" },',
	'  "linux": {',
	'    "namespaces": [',
	'      { "type": "pid" },',
	'      { "type": "network" }, …',
	'      { "type": "mount" }, …',
	"    ],",
	'    "resources": {',
	`      "memory": { "limit": ${MEM.bytes} },`,
	`      "cpu": { "quota": ${CPU.quota},`,
	`               "period": ${CPU.period} }`,
	"    }",
	"  }",
	"}",
];
// config.json 줄 묶음 (0부터, 양 끝 포함)
export const CFG = {
	process: [1, 1],
	root: [2, 2],
	namespaces: [4, 8],
	resources: [9, 13],
};
export const RUNC = {
	name: "runc",
	role: "OCI runtime",
	note: "config.json 대로 kernel 에 시킨다",
};
export const CTR_NAME = "demo";
export const CTR_PROC = "sleep 300"; // config.json 의 process.args
// runc-run(8): "a shortcut for create followed by start"
export const RUN_NOTE = "run = create + start";
// runc spec 이 만드는 기본 config.json 의 namespace (runc 1.3.4 에서 확인). user · time 은 들어 있지 않다
const RUNC_NS = ["pid", "network", "ipc", "uts", "mount", "cgroup"];
export const PARTS = [
	{
		key: "namespaces",
		kind: "view",
		name: "namespaces",
		note: RUNC_NS.join(", "),
	},
	{
		key: "resources",
		kind: "limit",
		name: "resources → cgroup",
		note: "memory.max · cpu.max 에 적는다",
	},
	{
		key: "root",
		kind: "path",
		name: "root → rootfs",
		// runc 는 layer 를 모른다. 겹쳐 mount 하는 쪽은 containerd 다 (머리말의 출처)
		note: "containerd 가 미리 겹쳐 mount 한 directory",
	},
];
// 아래 주석 두 줄. at 은 TL 의 열쇠다
export const RT_NOTES = [
	{
		at: "rtNote",
		text: "runc spec 의 기본값은 namespace 6개다 (cgroup v2 에서) · user 와 time 은 runtime 것을 물려받는다",
	},
	{
		at: "rootNote",
		text: "runc 는 새 mount namespace 안에서 rootfs 로 pivot_root 한다 · 그곳이 container 의 / 가 된다",
	},
];
export const CFG_TITLE = "bundle/config.json (발췌)";
export const PROC_STATE = {
	created: "created · 아직 시작 전",
	running: "running",
};

// ───────── 06 ─────────

export const FLEET = [
	{ app: "nginx", pod: true },
	{ app: "log-agent", pod: true },
	{ app: "redis", pod: false },
	{ app: "api", pod: false },
];
export const INSIDE_PID = "안에서는 PID 1";
export const POD = { name: "Pod", note: "network namespace 를 함께 쓴다" };
export const KERNEL6 = {
	name: "host kernel (Linux)",
	note: "syscall 은 모두 여기로 온다",
	count: 1,
};
// hook 은 모든 syscall 이 들어올 때 지나는 tracepoint 다 (ebpf 편의 syscalls/sys_enter_openat 은 openat 하나만 본다)
export const BPF = {
	name: "eBPF 프로그램",
	hook: "raw_syscalls:sys_enter",
	seen: "본 syscall",
};
export const RECAP_HEAD = "container = process + kernel 기능 셋";
export const RECAP = [
	{
		kind: "view",
		key: "namespace",
		what: "보이는 것을 가른다",
		how: "unshare · clone() 의 CLONE_NEW* flag",
	},
	{
		kind: "limit",
		key: "cgroup",
		what: "쓰는 양을 제한한다",
		how: "memory.max · cpu.max 같은 파일",
	},
	{
		kind: "path",
		key: "overlayfs",
		what: "파일을 겹쳐 보인다",
		how: "lowerdir + upperdir → merged",
	},
	{
		kind: "bad",
		key: "한계",
		what: "kernel 을 함께 쓴다",
		how: "격리는 VM 보다 약하다",
	},
];

// ───────── 로그에 찍히는 출력 ─────────
// 실제 실행 결과의 형식 그대로다 (머리말). 한 줄에 넣으려고 여러 줄 출력은 " · " 로 잇고 … 로 줄였다
export const OUT = {
	hostPs: `… ${HOST_APPS.map((a) => `${a.pid} ${a.comm}`).join(" · ")} …`,
	nsPs: `${NS_PID.sh} sh · ${NS_PID.ps} ps`,
	oomEvents: "oom 1 · oom_kill 1 (일부)",
	copyUp: "up/www/index.html 생김 (copy_up)",
	whiteoutLs: "c--------- 2 root root 0, 0 … motd",
	runcState: 'runc state → "status": "running"',
	done: "namespace · cgroup · overlayfs",
};

// ───────── 시각표 ─────────

// 자막마다 "공백 뺀 글자 수 / 12 + 0.75 초" 이상 보이게 잡았다 (kit/README.md "자막")
export const DURATION = 100;

export const STEPS = [
	{
		id: "intro",
		label: "01",
		title: "container 는 process 다",
		start: 0,
		end: 12.7,
		poster: 12.2,
	},
	{
		id: "namespace",
		label: "02",
		title: "namespace: 보이는 것",
		start: 12.7,
		end: 30,
		poster: 29.5,
	},
	{
		id: "cgroup",
		label: "03",
		title: "cgroup: 쓰는 양",
		start: 30,
		end: 52.1,
		poster: 51.7,
	},
	{
		id: "overlay",
		label: "04",
		title: "overlayfs: 파일",
		start: 52.1,
		end: 72.8,
		poster: 72.3,
	},
	{
		id: "runtime",
		label: "05",
		title: "runtime 이 셋을 묶는다",
		start: 72.8,
		end: 83.7,
		poster: 83.3,
	},
	{
		id: "recap",
		label: "06",
		title: "kernel 은 하나다",
		start: 83.7,
		end: DURATION,
		poster: 99.6,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 연출 시각표 (초)
export const TL = {
	// 01
	codeIn: 0.5,
	vmIn: 0.2,
	ctrIn: 0.6,
	procHot: 0.9,
	guestHot: 4.5,
	kernelHot: 6, // 자막의 둘째 절("container 는 host kernel 하나를 …")을 읽을 때다
	noGuest: 6.2,
	featHead: 9.1,
	feat: [9.3, 9.7, 10.1],
	featEnd: 11.6, // 코드 창의 강조 줄이 꺼진다. poster(12.2)에는 강조 줄이 남지 않는다
	// 02
	hostIn: 13,
	run: 14.2, // unshare 실행: unshare · sh 가 host 목록에 생긴다
	shIn: 14.5,
	nsIn: 14.9,
	nsProc: 15.3,
	link: 17.2, // 4321 ↔ 1 을 잇는다
	linkDur: 0.6,
	hidden: [21.2, 21.5, 21.8],
	nsGrid: 13.3, // namespace 8칸은 처음부터 깔려 있다
	made: 14.9, // 새 namespace 창이 뜰 때 pid · mnt 칸이 켜진다
	nsNote: 15.8,
	nsHead: 25.2, // "8종류다": flag 가 차례로 켜진다
	chips: 25.4,
	chipGap: 0.12,
	// 03
	dirIn: 30.3,
	procsLine: 32.2,
	procs: 32.5,
	memLine: 34.8,
	memChart: 30.5, // memory · cpu 상자는 directory 와 함께 깔린다 (아직 한도가 없다)
	memMax: 35.2,
	// tail 은 앞 자막("그만큼이 한도가 된다") 끝에 떠서, "죽인다" 자막(38.2)이 뜨자마자 한도에 닿고(38.6) 죽는다
	hogIn: 37,
	grow: 37.2,
	kill: 39,
	drop: 39.3,
	dropDur: 0.4,
	cpuLine: 43.1,
	cpuChart: 30.65,
	cpuMax: 43.5,
	periodLabel: 44,
	quotaLabel: 44.5,
	play: 47.4,
	periodDur: 0.7,
	cgNote: 33.6,
	// 04
	rows: { base: 52.4, app: 52.7, up: 53.1, merged: 53.6 },
	links: 54,
	readHot: 57,
	probe: [57.3, 57.6, 58.1, 58.6], // 출발 · upper · app · base 도착
	writeHot: 61,
	copy: 61.4,
	copyDur: 0.7,
	edit: 62.7,
	delHot: 65.2,
	whiteout: 65.6,
	shared: 68.7,
	ovNote: 54.6,
	// 05
	cardIn: 73.1,
	runcIn: 73.6,
	arrowIn: 73.9,
	// namespaces · resources 는 "runc 는 … 만든다" 자막 동안, root 는 "root 는 …" 자막(77)이 뜬 뒤에 읽는다
	part: [74.8, 76, 77.3],
	partFly: 0.6,
	runcEnd: 77, // runc 가 "지금 봐야 할 것" 인 구간의 끝 (다음 자막의 시작)
	rootEnd: 81.6, // root 칸이 초점인 구간의 끝
	procIn: 81.8,
	running: 82.2,
	rtNote: 75.6,
	rootNote: 78.1,
	// 06
	kernelIn: 84,
	fleet: [84.2, 84.3, 84.4, 84.5],
	recap: [85, 85.3, 85.6],
	sysFrom: 85.4,
	sysGap: 1.2,
	sysLag: 0.3,
	sysDur: 0.5,
	sysTo: DURATION + 1, // 끝 화면까지 흐른다
	bpfIn: 88.5,
	podIn: 92.8,
	limitIn: 97,
};

// 자막. 다음 자막이 시작할 때까지 보인다.
// &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이 줄 경계에서 갈라지는 자리에만 넣었다.
// 핵심어 색 (kit/README.md "자막"): class 없음(주황) = 지금 봐야 할 것 하나, blue = 내가 적어 넣는 명령 · 값,
// cyan = 경로 · 저장소 · 흐름, yellow = 기다림 · 옮기는 중, green = 그대로 · 시작됨, red = 죽음 · 가림 · 한계
export const CAPTIONS = [
	[
		0.3,
		4.3,
		"container 는 작은 VM(Virtual Machine) 이 아니다. host&nbsp;에서 도는 <em>보통 process</em> 다.",
	],
	[
		4.3,
		8.9,
		"VM 은 저마다 kernel 을 띄우고, container 는 <em>host kernel 하나</em>를 같이 쓴다.",
	],
	[
		// "파일만" 이 아니라 "파일을" 이다. capability · seccomp 같은 다른 장치가 없다는 뜻이 되지 않게 한다
		8.9,
		12.8,
		"kernel 은 그 process 에 보이는 것, 쓰는 양, 파일을 <em>따로</em> 정해 준다.",
	],
	[
		// flag 는 코드 창에 있다. --fork 없이 --pid 만으로는 sh 자신이 새 namespace 에 들어가지 않아 자막에서는 뺐다
		12.8,
		17,
		'<em class="blue">unshare</em> 는 새 PID(Process ID) namespace 를 만들어 그&nbsp;안에서 sh 를 띄운다.',
	],
	[
		17,
		20.9,
		`host 에서 PID ${PID.sh} 인 sh 가 namespace 안에서는 <em>PID ${NS_PID.sh}</em>&nbsp;이다.`,
	],
	[
		20.9,
		25,
		'안에서는 같은 namespace 의 process 만 보인다. host&nbsp;의&nbsp;것은 <em class="red">안 보인다</em>.',
	],
	[25, 26, "namespace 는 8종류다."],
	[
		// 26 은 ipc 칸의 flag 까지 blue 로 켜진 뒤다 (TL.chips + 4 × TL.chipGap = 25.88).
		// &#8288;(word joiner) 와 &nbsp; 는 괄호 풀이가 하이픈이나 빈칸에서 두 줄로 갈리지 않게 한다
		26,
		30.1,
		'<em class="blue">CLONE_NEW*</em> flag 로 mount, network, IPC(Inter-&#8288;Process&nbsp;Communication) 도 따로 가른다.',
	],
	[
		30.1,
		34.7,
		'cgroup(control group) 은 <em class="cyan">/sys/fs/cgroup</em> 아래의&nbsp;directory 다. PID 를 적어 넣는다.',
	],
	[
		34.7,
		38.2,
		`<em class="blue">memory.max</em> 에 ${MEM.text} 를 적으면 그만큼이 메모리 한도가 된다.`,
	],
	[
		38.2,
		43,
		'한도에 닿고 더 줄일 수 없으면 OOM(Out Of Memory) killer&nbsp;가 안의 process&nbsp;를 <em class="red">죽인다</em>.',
	],
	[
		43,
		47.2,
		`<em class="blue">cpu.max</em> 의 "${CPU_MAX_TEXT}" 은 ${CPU_MS.period}ms 마다 CPU(Central&nbsp;Processing&nbsp;Unit) 를 ${CPU_MS.quota}ms 만 쓰라는 뜻이다.`,
	],
	[
		47.2,
		52.2,
		'몫을 다 쓰면 다음 주기까지 <em class="yellow">멈춰 기다린다</em>. 죽지 않고 느려질&nbsp;뿐이다.',
	],
	[
		52.2,
		56.8,
		'image 는 읽기 전용 <em class="cyan">layer</em> 를 쌓은 것이다. overlayfs 가 쓰기 층을 얹어 하나로 보인다.',
	],
	[
		56.8,
		60.8,
		"파일은 <em>위층부터</em> 찾는다. upperdir 에 없으면 lowerdir&nbsp;의&nbsp;것이 보인다.",
	],
	[
		60.8,
		65,
		'lowerdir 의 파일을 고치면 먼저 upperdir 로 <em class="yellow">복사</em>한다. copy_up 이다.',
	],
	[
		65,
		68.5,
		'지우면 upperdir 에 <em class="red">whiteout</em> 을 남겨 아래 파일을 가린다.',
	],
	[
		68.5,
		72.9,
		'lowerdir 는 <em class="green">그대로</em>다. 그래서 container 여럿이 같은 layer&nbsp;를 함께 쓴다.',
	],
	[
		// runc 가 하는 일은 namespace · cgroup 을 만들고 process 를 시작하는 것이다. layer 를 겹치는 일은 하지 않는다
		72.9,
		TL.runcEnd,
		"OCI(Open Container Initiative) runtime 인 <em>runc</em> 는 config.json 대로 namespace 와 cgroup 을 만든다.",
	],
	[
		TL.runcEnd,
		TL.rootEnd,
		'<em class="cyan">root</em> 는 layer 를 미리 겹쳐 둔 directory 다. 겹치는 쪽은 containerd 다.',
	],
	[
		// running(82.2) 직전에 뜬다. "시작" 이 green 이 될 때 process 칸도 green 이 된다
		TL.rootEnd,
		83.8,
		'갖춘 뒤 process 를 <em class="green">시작</em>한다.',
	],
	[
		83.8,
		88.3,
		"container 가 몇 개든 <em>kernel 은 하나</em>다. syscall 은 모두 그 kernel 로 간다.",
	],
	[
		88.3,
		92.6,
		// cyan 은 흐름이다. 그림에서 cyan 인 것은 syscall 점과 hook 이름이고, eBPF 프로그램 상자는 violet 이다
		'그래서 host 의 eBPF(extended Berkeley Packet Filter) 프로그램 하나가 모든 container 의 <em class="cyan">syscall</em> 을 본다.',
	],
	[
		// Pod 는 상태가 아니라 지금 봐야 할 것이라 주황이다 (Pod 틀도 같은 색으로 켜진다)
		92.6,
		96.8,
		"<em>Pod</em> 는 namespace 와 cgroup 을 함께 쓰는 container&nbsp;묶음이다.",
	],
	[
		// end 를 duration 뒤로 두어 끝 화면(t = duration)에도 마지막 자막이 남게 한다
		96.8,
		DURATION + 1,
		'대신 kernel 을 함께 쓰는 만큼 격리는 VM 보다 <em class="red">약하다</em>.',
	],
].map(([start, end, html]) => ({ start, end, html }));
