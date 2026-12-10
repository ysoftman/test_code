/*
 * TLS 1.3 설명 애니메이션 스테이지 (1920x1080).
 *
 * 화면 = f(t). 메시지 순서 · 보내는 시각 · 작은 수 DH 의 값 · 자막 · 로그 · 상태 줄은 data.js 가 createStage 전에
 * 모두 정해 둔다. seek(t) 는 그 표를 조회해 그리기만 한다. seek 가 건드리는 속성은 매번 전부 다시 쓰고
 * (kit 의 put 은 실제로 DOM 에 쓴 값만 기억한다), canvas 는 매번 지우고 다시 그린다.
 *
 * 화면 구성 (main): 위에 머리 줄(client · 공개된 길 · server), 가운데에 메시지 줄(RFC 9846 그림 1 · 4 의 순서),
 * 아래에 단계마다 내용이 바뀌는 상자 하나. 메시지 줄은 "보내는 쪽 칩 → 길 → 받는 쪽이 하는 일" 이다.
 *
 * 색 (의미색은 뜻대로만 쓴다): blue 길 위에서 그대로 읽히는 것(평문 · 공개값), cyan 암호화된 흐름과 key 가
 * 유도되는 길(HKDF · PSK), green 확인됨 · 같은 값 · 최종 결과, yellow 주의(0-RTT), red 위험(도청 · 변조 ·
 * 사칭 · replay)과 비용(왕복 두 번), accent 지금 봐야 할 것 하나.
 */
import {
	appear,
	applyAppear,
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
	stretchTime,
	tween,
} from "../kit/kit.js";
import {
	ANSWERS,
	AUTH_AT,
	CAPTIONS,
	CODE,
	CODE_T,
	CODE_TITLE,
	CUT,
	DH,
	DURATION,
	FLOW1,
	FLOW2,
	FLY,
	GUARD,
	LOG_ENTRIES,
	M1,
	M2,
	MARKS,
	RECAP,
	S,
	STEPS,
	sendOf,
	statusAt,
	T,
	WHY,
	wireName,
	ZERO_AT,
} from "./data.js";

// side 폭: 가장 긴 코드 줄(39자)에 줄 번호 칸 · 줄 좌우 여백 · 테두리를 더한 값(약 594) + 오른쪽 여유
const SIDE_W = 620;

// 상자의 종류 색 (kit/README.md "박스"). 같은 종류는 이 편에서 늘 같은 색이고, 평소에는 이 색을 낮춘 테두리만 보인다.
// 상태(확인 green · 주의 yellow · 위험 red)와 "지금 봐야 할 것"(accent)은 종류 색이 아니라 강조색(hot)으로만 쓴다.
//   end:    통신의 두 끝 (client · server 머리 상자)
//   plain:  길 위에서 그대로 읽히는 메시지 (의미색 blue: 원본 값). transcript 의 같은 메시지 칸도 같다
//   sealed: 암호화되어 가는 메시지 (의미색 cyan: 데이터 흐름)
//   wire:   공개된 길 · 공격자. 위험을 말할 때만 red 로 강조되므로 회색이다
//   card:   아래 상자와 그 안의 카드. 종류가 따로 없어 회색이다
//   secret: key schedule 의 secret · key 칸. 강조색(accent · green)이 주인공이라 회색이다
const KIND = {
	end: "violet",
	plain: "blue",
	sealed: "cyan",
	wire: "dim",
	card: "dim",
	secret: "dim",
};
// 메시지의 종류 색: 평문은 plain, 어떤 key 로든 암호화된 것은 sealed, 공격자가 만든 복사본은 wire
const kindOf = (m) =>
	m.guard === "plain"
		? KIND.plain
		: m.guard === "copy"
			? KIND.wire
			: KIND.sealed;
// 요소 상자의 class. 회색은 종류 색 class 가 없다
const boxClass = (kind) =>
	kind === "dim" ? "xk-box" : `xk-box xk-box-${kind}`;

// "지금 봐야 할 것" (lg glow 하나). [시작, 끝, 부분, id, 강조색]. 강조색이 null 이면 제 종류 색으로 강조된다
// (그 오브젝트가 지금 일한다). 부분은 머리 상자(head) · 메시지 칩(chip) · key schedule 칸(ks) 가운데 하나다
const FOCUS = [
	// 01: 자막이 "누구나 읽고, 고치고, server 인 척" 이라고 말하는 동안은 길 위의 공격자다 (위험 red)
	[T.heads + 0.4, CUT.answer, "head", "wire", "red"],
	// 02: 공개값을 싣고 가는 두 메시지, 그 다음에는 "길 위에는 공개값만 지나갔다" 의 길.
	// 초점은 칩이 떠나는 순간에 시작한다 (아직 보내지 않은 점선 칩은 빛나지 않는다)
	[M1.ch.at, M1.ch.arriveAt + 0.3, "chip", "ch", null],
	[M1.sh.at, CUT.same, "chip", "sh", null],
	[T.seen, S.sched, "head", "wire", "accent"],
	// 03: 자막이 말하는 secret · key 칸
	[T.hs, CUT.hsKey, "ks", "hs", "accent"],
	[T.hsKey, CUT.appKey, "ks", "hsKey", "accent"],
	[T.appKey, S.auth, "ks", "appKey", "green"],
	// 04 · 05: 자막이 설명하는 메시지
	[M1.cert.at, CUT.verify, "chip", "cert", "accent"],
	[M1.cv.at, CUT.finished, "chip", "cv", "accent"],
	[M1.sfin.at, S.rtt, "chip", "sfin", "accent"],
	[M1.cfin.at, M1.app.at, "chip", "cfin", "accent"],
	[M1.app.at, CUT.tls12, "chip", "app", "green"],
	// 06: ticket, PSK 를 내미는 ClientHello, 인증서 없이 온 Finished, early data(주의), replay(위험)
	[M2.nst.at, CUT.psk, "chip", "nst", "accent"],
	[M2.ch2.at, M2.sfin2.at, "chip", "ch2", "accent"],
	[M2.sfin2.at, CUT.zero, "chip", "sfin2", "accent"],
	[M2.early.at, CUT.replay, "chip", "early", "yellow"],
	[T.copy, S.recap, "chip", "replay", "red"],
];

// key schedule 을 설명하는 동안, 아직 보내지 않은 메시지 칩이 "이 key 로 암호화된다" 고 한 번 반짝이는 시각
const PREVIEW = {
	ee: T.hsKey + 1,
	cert: T.hsKey + 1.06,
	cv: T.hsKey + 1.12,
	sfin: T.hsKey + 1.18,
	cfin: T.hsKey + 1.24,
	app: T.appKey + 0.8,
};

// 머리 상자 오른쪽에 적는 "지금 가진 것": [시각, 글, 색]. 색은 의미색 이름이고 없으면 회색이다.
// server 는 Finished 를 보내면서, client 는 그 Finished 를 확인한 뒤 application key 를 갖는다
// (application traffic secret 은 server Finished 까지의 기록에서 나온다. RFC 9846 7.1)
const HEAD_NOTES = {
	client: [
		[0, "key 없음", null],
		[T.sharedA, `공유 비밀 ${DH.s}`, "green"],
		[T.hsKey, "handshake key", "cyan"],
		[AUTH_AT, "application key", "green"],
		[M2.nst.arriveAt, "PSK 보관", "cyan"],
	],
	server: [
		[0, "key 없음", null],
		[T.sharedB, `공유 비밀 ${DH.s}`, "green"],
		[T.hsKey, "handshake key", "cyan"],
		[M1.sfin.at, "application key", "green"],
		[M2.nst.at, "ticket 발급", "cyan"],
		// 복사본은 처음 받은 instance 가 아닌 다른 instance 에 닿아 받아들여진다 (RFC 9846 8: instance 당 1회는 MUST)
		[M2.replay.arriveAt, "다른 instance 도 받음", "red"],
	],
};

// 아래 상자의 내용: [key, 시작, 끝, 제목]
const PANELS = [
	[
		"why",
		CUT.answer,
		S.key,
		"TLS 가 주는 것 · RFC(Request for Comments) 9846 §1",
	],
	["dh", S.key, S.sched, "key_share 안의 계산 · 작은 수로 바꾼 예시"],
	// 이 단계에서 코드 창이 Ciphersuite 줄을 강조하는 까닭을 제목이 적는다 (HKDF 의 hash 는 cipher suite 의 hash 다).
	// SHA 가 코드 창 밖에서 처음 보이는 자리라 풀이를 붙였다. 상자 폭에 맞추려고 머리의 단계 제목과 같은
	// 앞머리 "key schedule · " 는 뺐다
	[
		"ks",
		S.sched,
		S.auth,
		"HKDF 의 hash 는 suite 의 SHA384(Secure Hash Algorithm 384) · RFC 9846 §7.1 을 단순화",
	],
	[
		"tr",
		S.auth,
		S.rtt,
		"transcript · 서명과 HMAC 이 덮는 범위 · RFC 9846 §4.5",
	],
	[
		"rtt",
		S.rtt,
		S.resume,
		"application data 까지의 왕복 · RFC 9846 §2 · RFC 5246 §7.3",
	],
	["psk", S.resume, CUT.zero, "PSK 가 나오는 길 · RFC 9846 §4.7.1 · §7.1"],
	["zero", CUT.zero, S.recap, "0-RTT 의 대가 · RFC 9846 §2.3"],
];

const TEXT = {
	client: "client",
	server: "server",
	wire: "공개된 길",
	wireOpen: "누구나 본다",
	question:
		"처음 만난 사이라 미리 나눈 key 가 없다. 그래서 handshake 가 필요하다.",
	dhSecret: "비밀값",
	dhPublic: "공개값",
	dhShared: "공유 비밀",
	dhKeep: "보내지 않는다",
	dhGroup: `group: p = ${DH.p} · g = ${DH.g}`,
	dhHidden: "비밀값 · 공유 비밀은 없다",
	dhFoot:
		"작은 수로 바꾼 예시다. 실제 X25519 는 타원곡선 위의 연산이고 값은 32 byte 다 (RFC 7748).",
	ksIn: "입력",
	ksExtract: "HKDF-Extract",
	ksExpand: "HKDF-Expand",
	trNote: "한 글자라도 바뀌면 Hash 가 달라져 서명과 HMAC 이 맞지 않는다.",
	rttData: "application data",
	pskLine1:
		"재접속의 key schedule 은 PSK 로 시작한다. PSK 는 client 와 첫 접속에서 확인한 server 만 안다.",
	pskLine2:
		"양쪽이 key_share 를 주고받으면 key 교환을 다시 해서 forward secrecy 를 지킨다.",
	next: "다음 접속",
	zeroLine: "그래서 다시 실행돼도 안전한 요청만 싣는다.",
	zeroRef: "HTTP 라면 안전한 method 만 (RFC 8470)",
	recapFoot:
		"출처: RFC 9846 (TLS 1.3, RFC 8446 을 대체) · RFC 10024 · RFC 5246 · RFC 7748 · RFC 5869",
};

// 03 의 key schedule (RFC 9846 7.1 의 그림 5 를 가로로 눕히고 단순화했다).
// RFC 9846 은 RFC 8446 의 Master Secret 을 Main Secret 으로 부른다. 칸의 가운데(cx)는 createStage 에서 정한다:
// 아래 줄의 key 칸 셋이 왼쪽 이름표(HKDF-Extract) 오른쪽의 폭을 같은 간격으로 채우고, secret 칸은 제 key 칸 위에 선다
const KS = [
	{ id: "early", name: "Early Secret", input: "PSK 가 없으면 0" },
	{
		id: "hs",
		name: "Handshake Secret",
		input: `공유 비밀 ${DH.s} · ECDHE`,
	},
	{ id: "main", name: "Main Secret", input: "0" },
];
// key 칸이 시작하는 x (이름표 "HKDF-Extract" 의 오른쪽)
const KS_LEFT = 180;
// off: 이 편의 첫 접속에서는 쓰이지 않는 key 다 (early traffic key 는 0-RTT 의 early data 를 암호화한다. 7.1)
const KS_KEYS = [
	{
		id: "earlyKey",
		of: "early",
		l1: "early traffic key",
		l2: "0-RTT 일 때 · ( )",
		off: true,
	},
	{
		id: "hsKey",
		of: "hs",
		l1: "handshake traffic key",
		l2: "방향별 2개 · { } 암호화",
	},
	{
		id: "appKey",
		of: "main",
		l1: "application traffic key",
		l2: "방향별 2개 · [ ] 암호화",
	},
];
const KS_AT = {
	early: T.early,
	hs: T.hs,
	main: T.main,
	earlyKey: T.early + 0.4,
	hsKey: T.hsKey,
	appKey: T.appKey,
};
const KS_INPUT_AT = { early: T.early, hs: T.ecdhe, main: T.main };

// 04 의 transcript: 서명과 HMAC 이 덮는 handshake 메시지 (RFC 9846 4.5 의 표 2)
const TRANSCRIPT = ["ch", "sh", "ee", "cert", "cv"];
const SIGN_SPAN = 4; // CertificateVerify 의 서명: ClientHello … Certificate
const MAC_SPAN = 5; // Finished 의 HMAC: ClientHello … CertificateVerify

// 05 의 왕복 수 비교. legs 는 길을 건너는 횟수, 글은 V(왕복 한 번)마다 하는 일이다.
// TLS 1.2 는 RFC 5246 7.3 의 그림 1 (ClientHello / ServerHello … ServerHelloDone / ClientKeyExchange … Finished /
// Finished), TLS 1.3 은 RFC 9846 2 의 그림 1 이다
const RTT = [
	{
		id: "tls13",
		name: "TLS 1.3",
		sub: "왕복 1번",
		tone: "green",
		legs: 2,
		texts: ["협상 + key 교환 + 인증"],
		at: T.rtt13,
		// 이름과 두 끝점 선은 아래 상자의 내용이 바뀌자마자 나타난다 (빈 상자로 두지 않는다)
		nameAt: S.rtt + 0.4,
	},
	{
		id: "tls12",
		name: "TLS 1.2",
		sub: "왕복 2번",
		tone: "red",
		legs: 4,
		texts: ["협상 · 인증서", "key 교환 · Finished"],
		at: T.rtt12,
		nameAt: T.rtt12 - 0.2,
	},
];
const LEG_DUR = 0.35;

// 06 의 PSK 가 나오는 길 (RFC 9846 7.1 · 4.7.1): Main Secret → resumption_secret → PSK → 다음 연결의 Early Secret
const PSK_CHAIN = [
	{ id: "ms", name: "Main Secret", label: "첫 접속", at: S.resume + 0.5 },
	{
		id: "rms",
		name: "resumption secret",
		label: "client Finished 까지의 기록",
		at: S.resume + 0.9,
	},
	{ id: "psk", name: "PSK", label: "ticket 마다", at: M2.nst.arriveAt },
	{ id: "es", name: "Early Secret", label: "재접속", at: M2.ch2.at },
];
const PSK_LINE_AT = [M2.ch2.at + 0.4, M2.sh2.at + 0.9];

// 06 의 0-RTT 의 대가 (RFC 9846 2.3 의 두 가지 약점)
const COSTS = [
	{
		mark: "+",
		tone: "green",
		title: "왕복 0번",
		text: "요청이 첫 flight 에 간다",
		at: M2.early.at,
	},
	{
		mark: "−",
		tone: "red",
		title: "forward secrecy 보장 없음",
		text: "early key 는 PSK 에서만 나온다",
		at: M2.early.at + 1.4,
	},
	{
		mark: "−",
		tone: "red",
		title: "replay 가능",
		text: "같은 요청이 또 닿을 수 있다",
		at: T.copy,
	},
];

const num = (x) => String(Math.round(x * 1000) / 1000);
const px = (x) => `${num(x)}px`;
// 고정폭 글꼴에서 글이 차지하는 폭(em). 글꼴을 받기 전에도 같은 값이 나오도록 재지 않고 센다 (kit 의 코드 창과 같은 방식).
// 라틴은 0.6em(Fira Code), 한글 · 전각은 1em(D2Coding · Nanum Gothic Coding)
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const emOf = (s) => {
	let em = 0;
	for (const ch of String(s)) em += WIDE.test(ch) ? 1 : 0.6;
	return em;
};

export function createStage(mountEl) {
	mountEl.classList.add("tls");
	const theme = readTheme();
	const C = theme.color;
	const MO = theme.motion;
	const SP = theme.space;
	const BOX = theme.box;
	const SMALL = theme.size.small;
	const BODY = theme.size.body;

	const frame = createFrame(mountEl, {
		command: "explain tls-1.3",
		title: "TLS 1.3",
		side: true,
		sideWidth: SIDE_W,
		// side 는 명령 첫 줄이 쳐지기 시작할 때 함께 나타난다
		sideAt: T.sideIn,
	});
	const W = frame.layout.main.w;
	const H = frame.layout.main.h;
	const END_MAIN = S.recap + MO.exit;

	// ───────── 배치 (main 안 px) ─────────
	// 요소 상자는 테두리가 굵은 만큼(BOX.grow) 안쪽 여백을 줄여서, 바깥선에서 내용까지의 거리(INSET)는
	// 얇은 테두리 때와 같다 (kit/README.md "박스")
	const PAD_X = SP.boxPadX - BOX.grow; // --xk-box-pad-thick-x
	const PAD_Y = SP.boxPadY - BOX.grow; // --xk-box-pad-thick-y
	const INSET = BOX.border + PAD_X;
	const INSET_Y = BOX.border + PAD_Y;
	const L1 = 34; // 28px(body) 글자 한 줄
	const L2 = 30; // 22px(small) 글자 한 줄
	const CHIP_LINE = 24;
	// 세 칸: client · 길 · server. 길은 가운데에 있고, 칩과 메모는 길에서 GAP 만큼 떨어져 선다
	const WIRE_W = 304;
	const XL = (W - WIRE_W) / 2;
	const XR = XL + WIRE_W;
	const GAP = SP.gap;
	const SIDE_COL = XL - GAP;
	const HEAD_H = L1 + 2 * INSET_Y;
	// 메시지 줄: 칩 높이와 줄 간격. 여덟 줄이 머리 줄과 아래 상자 사이를 채운다
	const CHIP_H = CHIP_LINE + 2 * INSET_Y;
	const ROW_Y0 = HEAD_H + 10;
	const PITCH = 42;
	const ROWS = Math.max(FLOW1.length, FLOW2.length);
	// 01 의 줄: 큰 칩(28px) 한 줄 + 설명 한 줄
	const BIG_H = L1 + 2 * INSET_Y;
	const WHY_Y0 = ROW_Y0 + 4;
	const WHY_PITCH = 115;
	// 아래 상자. 제목이 윗선에 얹히므로 위쪽은 제목의 아래 절반만큼 비운다. 마지막 메시지 줄과 제목 사이는
	// PANEL_GAP 만큼 띄운다
	const TITLE_GAP = Math.round((SMALL * theme.leading) / 2 + SP.border);
	const PANEL_GAP = 5;
	const PANEL_Y = ROW_Y0 + (ROWS - 1) * PITCH + CHIP_H + PANEL_GAP + TITLE_GAP;
	const PANEL_H = H - PANEL_Y;
	// 아래 상자 안쪽(내용 영역)의 왼쪽 위 (main 좌표)와 크기
	const OX = INSET;
	const OY = PANEL_Y + BOX.border + TITLE_GAP - BOX.grow;
	const PW = W - 2 * INSET;
	const PH = H - INSET_Y - OY;
	mountEl.style.setProperty("--tls-l1", px(L1));
	mountEl.style.setProperty("--tls-l2", px(L2));
	mountEl.style.setProperty("--tls-chip-line", px(CHIP_LINE));
	mountEl.style.setProperty("--tls-title-gap", px(TITLE_GAP));

	// ───────── 미리 계산: 코드 창 타이핑 ─────────
	// 명령 세 줄은 한 글자씩 치고, 출력은 줄 단위로 한꺼번에 찍힌다. 끝의 두 줄은 07 에서 찍힌다
	const typeEvents = [];
	{
		let clock = T.sideIn;
		CODE.forEach((line, i) => {
			if (i < 3) {
				const dur = [...line].length * MO.type;
				typeEvents.push({ start: clock, end: clock + dur });
				clock += dur + 0.05;
			} else if (i < CODE.length - 2) {
				const at = CODE_T.output + (i - 3) * 0.05;
				typeEvents.push({ start: at, end: at });
			} else {
				const at = CODE_T.pq + (i - (CODE.length - 2)) * 0.5;
				typeEvents.push({ start: at, end: at });
			}
		});
		if (typeEvents[2].end > CODE_T.output) {
			throw new Error(
				"명령을 다 치기 전에 출력이 찍힌다. CODE_T.output 을 늦춰야 한다",
			);
		}
	}
	function revealAt(t) {
		let reveal = 0;
		for (let i = 0; i < typeEvents.length; i++) {
			const e = typeEvents[i];
			if (t >= e.end) {
				reveal = i + 1;
				continue;
			}
			if (t >= e.start) reveal = i + progress(t, e.start, e.end);
			break;
		}
		return reveal;
	}
	const markAt = (t) => {
		let lines = null;
		for (const [at, l] of MARKS) if (t >= at) lines = l;
		return lines;
	};
	const MARK_TIMES = MARKS.filter(([, l]) => l != null).map(([a]) => a);

	// ───────── DOM 도우미 ─────────
	const main = frame.main;
	const abs = (parent, className, x, y, w, h) => {
		const e = node(parent, "div", className);
		e.style.left = px(x);
		e.style.top = px(y);
		if (w != null) e.style.width = px(w);
		if (h != null) e.style.height = px(h);
		return e;
	};
	// 길 쪽으로 붙는 세 칸 (왼쪽 칸 · 길 · 오른쪽 칸)
	const cells = (row) => {
		const l = node(row, "div", "tls-cell is-l");
		l.style.left = "0";
		l.style.width = px(SIDE_COL);
		const w = node(row, "div", "tls-cell is-w");
		w.style.left = px(XL);
		w.style.width = px(WIRE_W);
		const r = node(row, "div", "tls-cell is-r");
		r.style.left = px(XR + GAP);
		r.style.width = px(SIDE_COL);
		return { l, w, r };
	};

	const back = setupCanvas(main, {
		width: W,
		height: H,
		className: "tls-canvas",
	});

	// ───────── DOM: 머리 줄 ─────────
	const headOf = (name, x, w, kind) => {
		const el = abs(main, `${boxClass(kind)} tls-head`, x, 0, w, HEAD_H);
		node(el, "span", "tls-head-name", name);
		const note = node(el, "span", "tls-head-note");
		return { el, note, kind };
	};
	const heads = {
		client: headOf(TEXT.client, 0, SIDE_COL, KIND.end),
		wire: headOf(TEXT.wire, XL + GAP, WIRE_W - 2 * GAP, KIND.wire),
		server: headOf(TEXT.server, XR + GAP, SIDE_COL, KIND.end),
	};
	const HEAD_ORDER = ["client", "wire", "server"];

	// ───────── DOM: 01 의 세 줄 ─────────
	const why = node(main, "div", "tls-scene");
	const whyRows = WHY.map((w, i) => {
		const y = WHY_Y0 + i * WHY_PITCH;
		const row = abs(why, "tls-row", 0, y, W, BIG_H);
		const c = cells(row);
		const chip = (parent, text) => {
			const el = node(
				parent,
				"div",
				`${boxClass(KIND.plain)} tls-chip is-big is-sent`,
			);
			node(el, "span", "tls-chip-name", text);
			return el;
		};
		const send = chip(c.l, w.send);
		const name = node(c.w, "span", "tls-threat-name", w.name);
		const sub = abs(row, "tls-threat-sub", XL, BIG_H + 2, WIRE_W);
		sub.textContent = w.sub;
		const recv = w.recv ? chip(c.r, w.recv) : null;
		const recvNote = w.recvNote
			? node(c.r, "span", "tls-note", w.recvNote)
			: null;
		// 메시지가 떠나는 시각, 공격자(길의 가운데)를 지나는 시각, 닿는 시각
		const go = w.at + 0.25;
		return {
			w,
			row,
			send,
			name,
			sub,
			recv,
			recvNote,
			cy: y + BIG_H / 2,
			go,
			mid: go + FLY / 2,
			done: go + FLY,
		};
	});

	// ───────── DOM: 메시지 줄 ─────────
	// 줄마다 [보내는 쪽 칩] [길 위의 표시] [받는 쪽이 하는 일] 을 둔다. 화살표와 날아가는 점은 canvas 가 그린다
	const WIRE_CHIP_W = (m) => emOf(m.name) * SMALL + 2 * INSET;
	// 재접속 흐름의 첫 줄(NewSessionTicket)은 첫 접속의 끝이다. 그 줄만 조금 올려 아래 줄과의 틈을 넓히고
	// 그 틈에 "다음 접속" 구분선을 둔다
	const ROW_DY = { nst: -4 };
	function buildFlow(flow, from, to) {
		const el = node(main, "div", "tls-scene");
		const rows = flow.map((m, i) => {
			const y = ROW_Y0 + i * PITCH + (ROW_DY[m.id] ?? 0);
			const row = abs(el, "tls-row", 0, y, W, CHIP_H);
			const c = cells(row);
			const kind = kindOf(m);
			const chipIn = (parent) => {
				const chip = node(parent, "div", `${boxClass(kind)} tls-chip`);
				node(chip, "span", "tls-chip-name", wireName(m));
				if (m.ext) node(chip, "span", "tls-chip-ext", ` ${m.ext}`);
				return chip;
			};
			const fromWire = m.from === "wire";
			const toRight = m.from !== "server";
			const sendCell = fromWire ? c.w : toRight ? c.l : c.r;
			const recvCell = toRight ? c.r : c.l;
			if (fromWire) c.w.classList.add("is-from");
			const chip = chipIn(sendCell);
			// 공격자의 복사본은 길 칸의 왼쪽에 서고, 화살표는 그 오른쪽 끝에서 server 로 간다
			let x0 = toRight ? XL : XR;
			const x1 = toRight ? XR : XL;
			if (fromWire) {
				const w = WIRE_CHIP_W(m);
				chip.style.width = px(w);
				x0 = XL + w + GAP;
			}
			// 양쪽이 주고받는 줄(application data)은 받는 쪽에도 같은 칩을 둔다
			const chip2 = m.both ? chipIn(recvCell) : null;
			let note = null;
			let ok = null;
			if (m.note) {
				note = node(recvCell, "span", "tls-note", m.note);
				if (m.okAt != null) ok = node(recvCell, "span", "tls-ok", "✓");
				if (m.badAt != null) ok = node(recvCell, "span", "tls-ok is-bad", "✗");
			}
			const tag = fromWire
				? null
				: node(
						c.w,
						"span",
						`tls-tag${m.guard === "plain" ? " is-plain" : ""}`,
						GUARD[m.guard].tag,
					);
			return {
				m,
				kind,
				row,
				chip,
				chip2,
				note,
				ok,
				tag,
				cy: y + CHIP_H / 2,
				x0,
				x1,
				inAt: from + i * MO.stagger,
			};
		});
		return { el, rows, from, to };
	}
	// 01 의 줄이 사라진 뒤 첫 접속의 줄이 나타나고, 06 에서 재접속의 줄로 바뀐다
	const flow1 = buildFlow(FLOW1, S.key + MO.exit, S.resume + MO.exit);
	const flow2 = buildFlow(FLOW2, S.resume + MO.exit, END_MAIN);
	const row2 = Object.fromEntries(flow2.rows.map((r) => [r.m.id, r]));
	// 구분선: 첫 줄과 둘째 줄 사이 틈의 가운데를 지난다. 이름은 두 줄이 모두 비어 있는 오른쪽 끝에 적는다
	const NEXT_Y =
		(ROW_Y0 + ROW_DY.nst + CHIP_H + ROW_Y0 + PITCH) / 2 - SP.border / 2;
	const nextEl = abs(flow2.el, "tls-next", 0, NEXT_Y - L2 / 2, W, L2);
	node(nextEl, "span", "tls-next-line");
	node(nextEl, "span", "tls-next-name", TEXT.next);
	// 0-RTT 의 첫 flight: ClientHello 와 early data 를 왼쪽에서 괄호로 묶는다 (canvas). 칩의 왼쪽 끝은 글자 수로 센다
	const chipLeft = (m) =>
		SIDE_COL -
		(emOf(`${wireName(m)}${m.ext ? ` ${m.ext}` : ""}`) * SMALL + 2 * INSET);
	const FLIGHT = {
		rows: [row2.ch2, row2.early],
		x: 12,
		at: ZERO_AT + MO.exit,
	};
	if (chipLeft(M2.ch2) < FLIGHT.x + GAP) {
		throw new Error("첫 flight 괄호가 ClientHello 칩과 겹친다");
	}

	// ───────── DOM: 아래 상자 ─────────
	const panel = abs(
		main,
		`${boxClass(KIND.card)} tls-panel`,
		0,
		PANEL_Y,
		W,
		PANEL_H,
	);
	const layers = {};
	PANELS.forEach(([key, from, to, title], i) => {
		const titleEl = node(panel, "div", "xk-pane-title", title);
		const el = node(panel, "div", "tls-layer");
		// 앞 내용이 사라진 뒤에 나타난다. 첫 내용은 상자와 함께 나타난다
		layers[key] = {
			el,
			titleEl,
			inAt: i === 0 ? from : from + MO.exit,
			outAt: to + MO.exit,
		};
	});
	const layerAppear = (key, t) =>
		appear(t, layers[key].inAt, layers[key].outAt);
	// 아래 상자 안쪽 좌표에 놓는 요소
	const inLayer = (key, className, x, y, w, h) =>
		abs(layers[key].el, className, x, y, w, h);
	const secretBox = (key, className, cx, y, text, size, h) => {
		const w = emOf(text) * size + 2 * INSET;
		const el = inLayer(key, className, cx - w / 2, y, w, h);
		return { el, x: cx - w / 2, w, cx, y, h };
	};

	// why: 위험 → TLS 가 주는 성질, 그리고 남는 문제
	layers.why.el.classList.add("is-cards");
	const CARD_H = L1 + L2 + 2 * INSET_Y;
	const CARDS_GAP = Math.max(0, Math.floor((PH - CARD_H - L1) / 3));
	mountEl.style.setProperty("--tls-cards-gap", px(CARDS_GAP));
	const answerRow = node(layers.why.el, "div", "tls-cards");
	const answerEls = ANSWERS.map((a) => {
		const el = node(answerRow, "div", `${boxClass(KIND.card)} tls-card`);
		const title = node(el, "div", "tls-card-title");
		node(title, "span", "tls-red", a.threat);
		node(title, "span", "tls-dim", " → ");
		const gives = node(title, "span", "tls-green", a.gives);
		node(el, "div", "tls-card-text", a.text);
		return { el, gives };
	});
	const questionEl = node(layers.why.el, "div", "tls-line", TEXT.question);

	// dh: 세 칸이 위의 메시지 줄과 같은 자리에 선다 (client · 길 · server)
	// 세 줄과 아래의 각주 한 줄이 상자 높이를 고르게 채운다
	const DH_LINE = Math.floor((PH - L2) / 3);
	mountEl.style.setProperty("--tls-dh-line", px(DH_LINE));
	const dhCol = (x, w, cls) => {
		const el = inLayer("dh", `tls-dh-col${cls ? ` ${cls}` : ""}`, x, 0, w);
		return el;
	};
	const dhLine = (col, label, valueHtml, tail) => {
		const line = node(col, "div", "tls-dh-line");
		if (label) node(line, "span", "tls-dh-label", label);
		const value = node(line, "span", "tls-dh-value");
		value.innerHTML = valueHtml;
		if (tail) node(line, "span", "tls-dh-label", tail);
		return { line, value };
	};
	const pow = (base, exp) => `${base}<sup>${exp}</sup>`;
	const dhL = dhCol(0, SIDE_COL - OX, "");
	const dhW = dhCol(XL - OX, WIRE_W, "is-w");
	const dhR = dhCol(XR + GAP - OX, SIDE_COL - OX, "");
	const dh = {
		a: dhLine(dhL, TEXT.dhSecret, `a = ${DH.a}`, TEXT.dhKeep),
		A: dhLine(
			dhL,
			TEXT.dhPublic,
			`A = ${pow(DH.g, DH.a)} mod ${DH.p} = ${DH.A}`,
		),
		sA: dhLine(dhL, TEXT.dhShared, `${pow(DH.B, DH.a)} mod ${DH.p} = ${DH.s}`),
		b: dhLine(dhR, TEXT.dhSecret, `b = ${DH.b}`, TEXT.dhKeep),
		B: dhLine(
			dhR,
			TEXT.dhPublic,
			`B = ${pow(DH.g, DH.b)} mod ${DH.p} = ${DH.B}`,
		),
		sB: dhLine(dhR, TEXT.dhShared, `${pow(DH.A, DH.b)} mod ${DH.p} = ${DH.s}`),
		group: dhLine(dhW, null, TEXT.dhGroup),
		seen: node(dhW, "div", "tls-dh-line"),
		hidden: dhLine(dhW, null, TEXT.dhHidden),
	};
	dh.group.value.classList.add("is-small");
	dh.hidden.value.classList.add("is-small");
	// 길 위에서 보인 공개값 둘. 가운데 줄에 놓이도록 group 줄과 hidden 줄 사이로 옮긴다
	dhW.insertBefore(dh.seen, dh.hidden.line);
	const seenA = node(dh.seen, "span", "tls-dh-value", `A = ${DH.A}`);
	const seenDot = node(dh.seen, "span", "tls-dh-label", "·");
	const seenB = node(dh.seen, "span", "tls-dh-value", `B = ${DH.B}`);
	const dhFoot = node(layers.dh.el, "div", "tls-dh-foot", TEXT.dhFoot);

	// ks: 입력 줄 · secret 칸 · 거기서 뽑는 key 칸. 세로 간격은 아래 상자 높이를 꼭 채우게 나눈다
	const KS_LABEL = 24;
	const KS_BOX_H = L1 + 2 * INSET_Y;
	const KEY_LINE = 28;
	const KS_KEY_H = 2 * KEY_LINE + 2 * INSET_Y;
	const KS_ARROW = Math.floor((PH - KS_LABEL - KS_BOX_H - KS_KEY_H) / 2);
	const KS_Y = {
		input: 0,
		box: KS_LABEL + KS_ARROW,
		key: KS_LABEL + KS_ARROW + KS_BOX_H + KS_ARROW,
	};
	mountEl.style.setProperty("--tls-key-line", px(KEY_LINE));
	mountEl.style.setProperty("--tls-label-line", px(KS_LABEL));
	const ksRowLabel = (y, h, text) => {
		const el = inLayer("ks", "tls-label", 0, y + (h - KS_LABEL) / 2);
		el.textContent = text;
		return el;
	};
	const ksLabels = [
		ksRowLabel(KS_Y.input, KS_LABEL, TEXT.ksIn),
		ksRowLabel(KS_Y.box, KS_BOX_H, TEXT.ksExtract),
		ksRowLabel(KS_Y.key, KS_KEY_H, TEXT.ksExpand),
	];
	// key 칸 셋이 KS_LEFT 부터 상자 오른쪽 끝까지를 같은 간격으로 채운다. secret 칸은 제 key 칸과 가운데를 맞춘다
	const KS_CX = {};
	{
		const widths = KS_KEYS.map(
			(k) => Math.max(emOf(k.l1), emOf(k.l2)) * SMALL + 2 * INSET,
		);
		const gap =
			(PW - KS_LEFT - widths.reduce((a, b) => a + b, 0)) / (KS_KEYS.length - 1);
		let x = KS_LEFT;
		KS_KEYS.forEach((k, i) => {
			KS_CX[k.of] = Math.round(x + widths[i] / 2);
			x += widths[i] + gap;
		});
	}
	const ks = {};
	for (const s of KS) {
		const cx = KS_CX[s.id];
		const b = secretBox(
			"ks",
			`${boxClass(KIND.secret)} tls-secret`,
			cx,
			KS_Y.box,
			s.name,
			BODY,
			KS_BOX_H,
		);
		b.el.textContent = s.name;
		const inW = emOf(s.input) * SMALL;
		const input = inLayer(
			"ks",
			"tls-label is-center",
			cx - inW / 2 - 4,
			KS_Y.input,
			inW + 8,
		);
		input.textContent = s.input;
		ks[s.id] = { ...b, input, def: s };
	}
	for (const k of KS_KEYS) {
		const longer = emOf(k.l1) > emOf(k.l2) ? k.l1 : k.l2;
		const b = secretBox(
			"ks",
			`${boxClass(KIND.secret)} tls-secret is-key${k.off ? " is-off" : ""}`,
			ks[k.of].cx,
			KS_Y.key,
			longer,
			SMALL,
			KS_KEY_H,
		);
		node(b.el, "div", null, k.l1);
		node(b.el, "div", "tls-secret-sub", k.l2);
		ks[k.id] = { ...b, def: k };
	}
	KS_KEYS.forEach((k, i) => {
		const b = ks[k.id];
		const prev = i > 0 ? ks[KS_KEYS[i - 1].id] : null;
		if (
			b.x + b.w > PW + 0.5 ||
			b.x < KS_LEFT - 0.5 ||
			(prev && prev.x + prev.w + GAP > b.x)
		) {
			throw new Error(`key schedule 의 ${k.id} 칸이 겹치거나 상자를 넘는다`);
		}
	});
	// secret 칸과 입력 글도 이웃과 겹치지 않아야 한다
	KS.forEach((s, i) => {
		if (i === 0) return;
		const a = ks[KS[i - 1].id];
		const b = ks[s.id];
		const inA = emOf(a.def.input) * SMALL;
		const inB = emOf(s.input) * SMALL;
		if (a.x + a.w + 3 * GAP > b.x || a.cx + inA / 2 + GAP > b.cx - inB / 2) {
			throw new Error(`key schedule 의 ${s.id} 칸이 앞 칸과 겹친다`);
		}
	});

	// tr: transcript 칸 다섯 개와 서명 · HMAC 이 덮는 범위
	const trCells = [];
	{
		// 칸 다섯 개가 상자 폭을 꽉 채우도록 남는 폭을 고르게 나눠 준다 (오른쪽에 빈 띠를 남기지 않는다)
		const natural = TRANSCRIPT.map(
			(id) => emOf(M1[id].name) * SMALL + 2 * INSET,
		);
		const spare = Math.max(
			0,
			(PW -
				natural.reduce((a, b) => a + b, 0) -
				(TRANSCRIPT.length - 1) * GAP) /
				TRANSCRIPT.length,
		);
		let x = 0;
		for (const [i, id] of TRANSCRIPT.entries()) {
			const m = M1[id];
			const w = natural[i] + spare;
			const el = inLayer(
				"tr",
				`${boxClass(kindOf(m))} tls-cell-box`,
				x,
				0,
				w,
				CHIP_H,
			);
			el.textContent = m.name;
			trCells.push({ el, m, x, w });
			x += w + GAP;
		}
	}
	const spanEnd = (n) => trCells[n - 1].x + trCells[n - 1].w;
	// 칸 바로 아래에 범위 선 둘(canvas)을 긋고, 그 아래에 선마다 식 한 줄을 둔다. 식 앞의 짧은 선(canvas)이
	// 어느 범위 선의 식인지 알려 준다 (색만으로 구분하지 않도록 선의 길이도 다르다)
	const TR_Y = {
		sign: CHIP_H + 8,
		mac: CHIP_H + 18,
		signText: CHIP_H + 26,
		macText: CHIP_H + 26 + L2,
	};
	const TR_KEY = 20; // 식 앞의 짧은 선 길이
	const TR_INDENT = TR_KEY + GAP;
	const fxLine = (y, html) => {
		const el = inLayer("tr", "tls-fx", TR_INDENT, y);
		el.innerHTML = html;
		return el;
	};
	const trFirst = M1[TRANSCRIPT[0]].name;
	const fxSign = fxLine(
		TR_Y.signText,
		`<span class="tls-fx-name">CertificateVerify</span> = Sign(server 개인 key, Hash(${trFirst} … ${M1[TRANSCRIPT[SIGN_SPAN - 1]].name}))`,
	);
	const fxMac = fxLine(
		TR_Y.macText,
		`<span class="tls-fx-name">Finished</span> = HMAC(finished_key, Hash(${trFirst} … ${M1[TRANSCRIPT[MAC_SPAN - 1]].name}))`,
	);
	const trNote = inLayer("tr", "tls-fx", 0, PH - L2);
	trNote.textContent = TEXT.trNote;

	// rtt: 두 줄이 같은 시간 축을 쓴다. 왼쪽부터 이름, 끝점 이름, 지그재그(길을 건너는 선), application data 띠
	const RTT_ROW = Math.floor(PH / 2);
	const RTT_LX = 250; // 지그재그가 시작하는 x
	const RTT_DX = 150; // 길을 한 번 건너는 폭
	const RTT_LANE = { c: 32, s: 72 }; // 줄 안에서 client · server 선의 y
	const rtt = RTT.map((r, i) => {
		const y0 = i * RTT_ROW + (PH - 2 * RTT_ROW);
		const name = inLayer("rtt", "tls-rtt-name", 0, y0 + 10);
		name.textContent = r.name;
		const sub = inLayer("rtt", `tls-rtt-sub tls-${r.tone}`, 0, y0 + 10 + L1);
		sub.textContent = r.sub;
		const lanes = ["client", "server"].map((who, k) => {
			const el = inLayer(
				"rtt",
				"tls-label",
				160,
				y0 + (k === 0 ? RTT_LANE.c : RTT_LANE.s) - KS_LABEL / 2,
			);
			el.textContent = who;
			return el;
		});
		const texts = r.texts.map((text, j) => {
			const el = inLayer(
				"rtt",
				"tls-rtt-text",
				RTT_LX + 2 * j * RTT_DX,
				y0 + 2,
				2 * RTT_DX,
			);
			el.textContent = text;
			return el;
		});
		const dataX = RTT_LX + r.legs * RTT_DX + 8;
		const dataRect = {
			x: dataX,
			y: y0 + RTT_LANE.c - 6,
			w: PW - dataX,
			h: RTT_LANE.s - RTT_LANE.c + 12,
		};
		const data = inLayer(
			"rtt",
			"tls-rtt-data",
			dataRect.x,
			dataRect.y,
			dataRect.w,
			dataRect.h,
		);
		data.style.lineHeight = px(dataRect.h);
		data.textContent = TEXT.rttData;
		// 선이 다 그려져 application data 가 시작하는 시각
		const dataAt = r.at + r.legs * LEG_DUR + 0.1;
		return { r, y0, name, sub, lanes, texts, data, dataRect, dataAt };
	});

	// psk: 네 칸을 가로로 잇는다. 칸 사이 간격은 남는 폭을 고르게 나눈다
	const PSK_Y = {
		label: 0,
		box: KS_LABEL + 6,
		line: KS_LABEL + 6 + KS_BOX_H + 14,
	};
	const pskBoxes = [];
	{
		const widths = PSK_CHAIN.map((p) => emOf(p.name) * BODY + 2 * INSET);
		const total = widths.reduce((a, b) => a + b, 0);
		const gap = Math.floor((PW - total) / (PSK_CHAIN.length - 1));
		let x = 0;
		PSK_CHAIN.forEach((p, i) => {
			const w = widths[i];
			const el = inLayer(
				"psk",
				`${boxClass(KIND.secret)} tls-secret`,
				x,
				PSK_Y.box,
				w,
				KS_BOX_H,
			);
			el.textContent = p.name;
			const lw = emOf(p.label) * SMALL + 8;
			// 이름표는 칸의 가운데 위에 두되, 상자 밖으로 나가지 않게 한다
			const lx = Math.min(PW - lw, Math.max(0, x + w / 2 - lw / 2));
			const label = inLayer("psk", "tls-label is-center", lx, PSK_Y.label, lw);
			label.textContent = p.label;
			pskBoxes.push({ el, label, def: p, x, w });
			x += w + gap;
		});
	}
	const pskLines = [TEXT.pskLine1, TEXT.pskLine2].map((text, i) => {
		if (emOf(text) * SMALL > PW) {
			throw new Error(`PSK 설명 ${i + 1}째 줄이 아래 상자 폭을 넘는다`);
		}
		const el = inLayer("psk", "tls-fx", 0, PSK_Y.line + i * L2);
		el.textContent = text;
		return el;
	});

	// zero: 0-RTT 로 얻는 것 하나와 잃는 것 둘
	layers.zero.el.classList.add("is-cards");
	const costRow = node(layers.zero.el, "div", "tls-cards");
	const costEls = COSTS.map((c) => {
		const el = node(costRow, "div", `${boxClass(KIND.card)} tls-card`);
		const title = node(el, "div", "tls-card-title");
		const mark = node(title, "span", `tls-${c.tone}`, `${c.mark} `);
		node(title, "span", null, c.title);
		node(el, "div", "tls-card-text", c.text);
		return { el, mark, def: c };
	});
	const zeroLine = node(layers.zero.el, "div", "tls-line");
	node(zeroLine, "span", null, `${TEXT.zeroLine} `);
	node(zeroLine, "span", "tls-line-small", TEXT.zeroRef);

	const front = setupCanvas(main, {
		width: W,
		height: H,
		className: "tls-canvas",
	});

	// ───────── DOM: 07 정리 ─────────
	// 묶음 사이 간격은 정리 전체가 main 높이를 채우게 나눈다 (줄 높이는 stage.css 의 1.4 와 같다)
	const RECAP_LEADING = 1.4;
	const RECAP_TITLE_GAP = 4;
	const recapFixed =
		RECAP.length * (BODY * RECAP_LEADING + RECAP_TITLE_GAP) +
		RECAP.reduce((n, g) => n + g.items.length, 0) *
			theme.size.caption *
			RECAP_LEADING +
		SMALL * RECAP_LEADING;
	// 맨 아래 줄이 등장할 때 아래에서 올라오므로 그만큼(12px)은 남긴다
	const RECAP_GAP = Math.floor((H - recapFixed - 12) / RECAP.length);
	mountEl.style.setProperty("--tls-recap-gap", px(RECAP_GAP));
	const recapAt = (i) => T.recapIn + 0.15 + i * MO.stagger * 3;
	const recapMarkAt = (i) => recapAt(i) + 0.1;
	const recapEl = abs(main, "tls-recap", 0, 0, W);
	const recapRows = [];
	for (const group of RECAP) {
		recapRows.push({
			el: node(recapEl, "div", "tls-recap-title", group.title),
		});
		for (const text of group.items) {
			const item = node(recapEl, "div", `tls-recap-item tls-${group.tone}`);
			const mark = node(item, "span", "tls-recap-mark", group.mark);
			node(item, "span", null, text);
			recapRows.push({ el: item, mark, tone: group.tone });
		}
	}
	const recapFoot = node(recapEl, "div", "tls-recap-foot", TEXT.recapFoot);

	// ───────── DOM: side ─────────
	// 위: 실제 출력(코드 창), 아래: 로그. 로그 목록 높이는 항목 다섯 개에 맞추고, 코드 창이 나머지를 fit 으로 채운다.
	// side 의 바깥 테두리는 stage.css 에서 투명하게 두고 코드 창(네 변)과 로그(왼 · 오른 · 아래 변)가 제 테두리를
	// 그린다. 그래야 로그의 첫 항목이 나오기 전에 side 아래에 빈 테두리 상자가 남지 않는다
	const LOG_ROWS = 5;
	const LOG_LIST = Math.ceil(
		LOG_ROWS * (2 * SMALL * theme.leadingCode + SP.gap),
	);
	const SIDE = frame.layout.side;
	const titleGap = Math.max(
		SP.panePad,
		(SMALL * theme.leading) / 2 + SP.border,
	);
	const logChrome = titleGap + SP.panePad + SP.border;
	const deck = node(frame.side, "div", "tls-deck");
	const code = createCodePane(deck, {
		filename: CODE_TITLE,
		lang: "text",
		lines: CODE,
		maxLines: CODE.length,
		fit: { width: SIDE.w, height: SIDE.h - LOG_LIST - logChrome },
	});
	const log = createLog(deck, { title: "log" });

	// ───────── 그리기 도우미 ─────────

	function focusAt(t) {
		for (const [a, b, part, id, hot] of FOCUS) {
			if (t >= a && t < b) return { part, id, hot, a };
		}
		return null;
	}
	// 초점인 부분의 세기 (lg glow). 초점이 아니면 0 이다
	const lgOf = (focus, part, id, t) =>
		focus && focus.part === part && focus.id === id
			? 0.7 + 0.3 * pulse(t - focus.a)
			: 0;

	// 화살표 선: 평문은 blue, 암호문은 cyan, 복사본은 red 를 평소 테두리와 같은 비율로 낮춘 색이다
	const lineColor = (m) =>
		mixColor(C.bg, C[m.guard === "copy" ? "red" : kindOf(m)], BOX.dim);
	const dotColor = (m) =>
		m.guard === "copy" ? "red" : m.guard === "early" ? "yellow" : kindOf(m);
	const HEAD = 7; // 화살촉 길이
	// 길 가운데에 적힌 글자(평문 · 암호문)의 반폭. 되풀이해 흐르는 점은 이 안에서는 그리지 않는다
	const TAG_HALF = (emOf(GUARD.hs.tag) * SMALL) / 2 + GAP + 6;
	function arrowHead(ctx, x, y, dir, color) {
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(x - dir * HEAD, y - HEAD * 0.6);
		ctx.lineTo(x - dir * HEAD, y + HEAD * 0.6);
		ctx.closePath();
		ctx.fill();
	}
	function hLine(ctx, x0, x1, y, color, { dash = false, width = 2 } = {}) {
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.setLineDash(dash ? [4, 6] : []);
		ctx.beginPath();
		ctx.moveTo(x0, y);
		ctx.lineTo(x1, y);
		ctx.stroke();
		ctx.setLineDash([]);
	}
	function dot(ctx, x, y, hue, r = 6) {
		drawHalo(
			ctx,
			hue,
			"md",
			1,
			{ type: "circle", cx: x, cy: y, r },
			{ layers: 1, grow: 3 },
		);
		ctx.fillStyle = C[hue];
		ctx.beginPath();
		ctx.arc(x, y, r, 0, Math.PI * 2);
		ctx.fill();
	}
	// 세로 · 가로 화살표 (아래 상자 안의 그림용)
	function arrow(ctx, x0, y0, x1, y1, color) {
		const len = Math.hypot(x1 - x0, y1 - y0);
		if (len <= 0) return;
		const ux = (x1 - x0) / len;
		const uy = (y1 - y0) / len;
		const h = Math.min(HEAD, len);
		ctx.strokeStyle = color;
		ctx.lineWidth = 2;
		ctx.setLineDash([]);
		ctx.beginPath();
		ctx.moveTo(x0, y0);
		ctx.lineTo(x1 - ux * h * 0.6, y1 - uy * h * 0.6);
		ctx.stroke();
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x1 - ux * h - uy * h * 0.6, y1 - uy * h + ux * h * 0.6);
		ctx.lineTo(x1 - ux * h + uy * h * 0.6, y1 - uy * h - ux * h * 0.6);
		ctx.closePath();
		ctx.fill();
	}

	// ───────── seek ─────────

	function seek(tIn) {
		const t = Math.min(DURATION, Math.max(0, Number(tIn) || 0));
		frame.update(t, { steps: STEPS, duration: DURATION });
		frame.setCaption(t, CAPTIONS);
		const focus = focusAt(t);
		back.clear();
		front.clear();
		drawHeads(t, focus);
		drawWhy(t);
		drawFlow(t, flow1, focus);
		drawFlow(t, flow2, focus);
		drawFlow2Marks(t);
		drawCopy(t);
		drawPanel(t, focus);
		drawRecap(t);
		drawSide(t);
		frame.setStatus(statusAt(t), t);
	}

	// 길 위를 평문으로 지난 메시지 수 (지금 보이는 흐름에서). 공격자가 그대로 읽은 것이다
	function plainSeen(t) {
		const flow = t >= flow2.from ? FLOW2 : FLOW1;
		let n = 0;
		for (const m of flow) {
			if (m.guard === "plain" && t >= sendOf(m, t).at + FLY / 2) n++;
		}
		return n;
	}
	// 0-RTT 의 둘째 진행에서 다시 지나가는 시각도 넣는다
	const PLAIN_TIMES = [...FLOW1, ...FLOW2]
		.filter((m) => m.guard === "plain")
		.flatMap((m) => (m.again ? [m.at, m.again.at] : [m.at]))
		.map((at) => at + FLY / 2);

	function drawHeads(t, focus) {
		HEAD_ORDER.forEach((key, i) => {
			const h = heads[key];
			applyAppear(h.el, t, T.heads + i * MO.stagger * 2, END_MAIN);
			const lg = lgOf(focus, "head", key, t);
			// 메시지가 닿은 순간 끝점 상자가 제 종류 색으로 짧게 강조된다
			const hit = key === "wire" ? 0 : flash(t, ARRIVALS[key]);
			if (lg > 0) {
				putBox(h.el, h.kind, 1, {
					hot: focus.hot,
					glow: lg,
					glowSize: "lg",
				});
			} else {
				putBox(h.el, h.kind, hit, { glow: 0.6 * hit });
			}
			let text = "";
			let tone = null;
			let changed = Number.NaN;
			if (key === "wire") {
				if (t < S.key) text = TEXT.wireOpen;
				else {
					text = `평문 ${plainSeen(t)}개`;
					tone = "blue";
					changed = PLAIN_TIMES;
				}
			} else {
				for (const [at, s, hue] of HEAD_NOTES[key]) {
					if (t < at) break;
					text = s;
					tone = hue;
					changed = at;
				}
			}
			put(h.note, "text", text);
			put(h.note, "color", tone ? C[tone] : "");
			put(
				h.note,
				"textShadow",
				tone ? glowShadow(tone, "sm", 0.6 + flash(t, changed)) : "",
			);
		});
	}

	// 01: 평문 메시지 셋. 공격자를 지나는 순간 위험의 이름이 red 가 된다
	function drawWhy(t) {
		const end = S.key + MO.exit;
		const on = t < end;
		put(why, "visibility", on ? "inherit" : "hidden");
		const ctx = back.ctx;
		for (const r of whyRows) {
			const a = applyAppear(r.row, t, r.w.at, end);
			const passed = t >= r.mid;
			// 위험의 이름: 지나는 순간부터 red (불리언). 그 순간 한 번 더 빛난다
			put(r.name, "color", passed ? C.red : "");
			put(
				r.name,
				"textShadow",
				passed ? glowShadow("red", "sm", 0.7 + flash(t, r.mid)) : "",
			);
			applyAppear(r.sub, t, r.mid);
			// 보내는 칩은 평문(blue). 떠나는 순간 짧게 강조된다
			const f = flash(t, r.go);
			putBox(r.send, KIND.plain, f, { base: "bg", glow: 0.6 * f });
			if (r.recv) {
				applyAppear(r.recv, t, r.done);
				// 고쳐진 채 닿은 메시지는 red 상태다. 처음에는 배경색까지, 그 뒤에는 테두리만 남는다
				if (r.w.changed) {
					putBox(r.recv, KIND.plain, t >= r.done ? 1 : 0, {
						hot: "red",
						base: "bg",
						fill: Math.max(0.5, flash(t, r.done)),
						glow: t >= r.done ? 0.35 + flash(t, r.done) : 0,
					});
				} else {
					const g = flash(t, r.done);
					putBox(r.recv, KIND.plain, g, { base: "bg", glow: 0.6 * g });
				}
			}
			if (r.recvNote) applyAppear(r.recvNote, t, r.mid + 0.2);

			if (!a.visible) continue;
			const y = r.cy + a.y;
			const xm = (XL + XR) / 2;
			const blue = mixColor(C.bg, C.blue, BOX.dim);
			const red = mixColor(C.bg, C.red, BOX.dim);
			const p = ease.inOutCubic(progress(t, r.go, r.done));
			const x = lerp(XL, XR, p);
			ctx.globalAlpha = a.opacity;
			if (r.w.stopped) {
				// 사칭: 요청은 공격자에서 멈추고 답이 거기서 돌아온다. server 쪽 길은 끝내 쓰이지 않는다
				hLine(ctx, xm, XR, y, C.faint, { dash: true, width: 1.5 });
				if (t >= r.go) hLine(ctx, XL, Math.min(x, xm), y, blue);
				const back2 = ease.inOutCubic(progress(t, r.mid, r.done));
				if (t >= r.mid) {
					hLine(ctx, xm, lerp(xm, XL, back2), y + 8, red);
					if (back2 >= 1) arrowHead(ctx, XL, y + 8, -1, red);
				}
			} else {
				hLine(ctx, XL, XR, y, C.faint, { dash: true, width: 1.5 });
				if (t >= r.go) {
					hLine(ctx, XL, Math.min(x, xm), y, blue);
					// 변조: 공격자를 지난 뒤의 길은 red 다 (고쳐진 내용이 간다)
					if (x > xm) hLine(ctx, xm, x, y, r.w.changed ? red : blue);
					if (p >= 1) arrowHead(ctx, XR, y, 1, r.w.changed ? red : blue);
				}
			}
			ctx.globalAlpha = 1;
			// 날아가는 점
			if (t >= r.go && t < r.done) {
				const fctx = front.ctx;
				fctx.globalAlpha = a.opacity;
				if (r.w.stopped) {
					if (t < r.mid) dot(fctx, x, y, "blue");
					else {
						const q = ease.inOutCubic(progress(t, r.mid, r.done));
						dot(fctx, lerp(xm, XL, q), y + 8, "red");
					}
				} else {
					dot(fctx, x, y, r.w.changed && x > xm ? "red" : "blue");
				}
				fctx.globalAlpha = 1;
			}
		}
	}

	// 0-RTT 설명이 시작하면(ZERO_AT) 재접속 줄이 예정 상태로 돌아간다. 끝나 있던 첫째 진행의 흔적(메모 · ✓ ·
	// 길 위의 표시 · 실선)은 RESET_END 까지 흐려지며 물러난다
	const RESET_END = ZERO_AT + MO.exit;

	// 메시지 줄. 아직 보내지 않은 줄은 회색 점선(예정), 보낸 줄은 종류 색 실선이다
	function drawFlow(t, F, focus) {
		const on = t >= F.from && t < F.to;
		const fade = on ? 1 - tween(t, F.to - MO.exit, MO.exit, ease.inCubic) : 0;
		put(F.el, "visibility", on ? "inherit" : "hidden");
		put(F.el, "opacity", num(fade));
		const ctx = back.ctx;
		const fctx = front.ctx;
		for (const r of F.rows) {
			const m = r.m;
			const a = applyAppear(r.row, t, r.inAt);
			// 지금 따르는 진행 (재접속 줄은 ZERO_AT 부터 0-RTT 의 둘째 진행이다)
			const s = sendOf(m, t);
			const resetting = m.again != null && t >= ZERO_AT && t < RESET_END;
			const gone = resetting ? tween(t, ZERO_AT, MO.exit, ease.inCubic) : 0;
			const sent = t >= s.at;
			const lg = lgOf(focus, "chip", m.id, t);
			const f = flash(t, m.again ? [m.at, m.again.at] : m.at);
			const cls = `${boxClass(r.kind)} tls-chip${sent ? " is-sent" : ""}`;
			put(r.chip, "class", cls);
			if (r.chip2) put(r.chip2, "class", cls);
			if (lg > 0) {
				// "지금 봐야 할 것": 강조색 테두리 + 배경색 + lg glow. 강조색이 없으면 제 종류 색으로 강조된다
				putBox(r.chip, r.kind, 1, {
					hot: focus.hot ?? undefined,
					base: "bg",
					glow: lg,
					glowSize: "lg",
				});
				// 양쪽 칩 가운데 lg 는 하나만 쓴다. 다른 쪽은 같은 색의 md 다
				if (r.chip2) {
					putBox(r.chip2, r.kind, 1, {
						hot: focus.hot ?? undefined,
						base: "bg",
						glow: 0.5,
					});
				}
			} else if (sent) {
				// 복사본이 닿은 뒤에도 위험은 이어진다 (red 상태). 그 밖의 칩은 보낸 순간에만 제 색으로 강조된다
				const bad = m.guard === "copy";
				const opts = bad
					? { hot: "red", base: "bg", fill: 0.5, glow: 0.35 + f }
					: { base: "bg", glow: 0.6 * f };
				putBox(r.chip, r.kind, bad ? 1 : f, opts);
				if (r.chip2) putBox(r.chip2, r.kind, bad ? 1 : f, opts);
			} else {
				// 예정: 회색. key schedule 을 설명할 때 "이 key 로 암호화된다" 고 한 번 제 종류 색으로 반짝인다
				const pre = F === flow1 ? flash(t, PREVIEW[m.id]) : 0;
				const opts = { hot: r.kind, base: "bg", glow: 0.5 * pre };
				putBox(r.chip, "dim", pre, opts);
				if (r.chip2) putBox(r.chip2, "dim", pre, opts);
			}
			if (r.note) {
				if (resetting) applyAppear(r.note, t, m.arriveAt, RESET_END);
				else applyAppear(r.note, t, s.arriveAt);
			}
			if (r.ok) {
				const hue = m.badAt != null ? "red" : "green";
				if (resetting) {
					applyAppear(r.ok, t, m.okAt, RESET_END);
					put(r.ok, "textShadow", glowShadow(hue, "sm", 0.6));
				} else {
					const at = m.badAt ?? s.okAt;
					applyAppear(r.ok, t, at);
					put(
						r.ok,
						"textShadow",
						glowShadow(hue, "sm", t >= at ? 0.6 + flash(t, at) : 0),
					);
				}
			}
			if (r.tag) {
				const at = (resetting ? m.at : s.at) + FLY / 2;
				put(r.tag, "visibility", t >= at ? "inherit" : "hidden");
				put(r.tag, "opacity", num(tween(t, at, MO.exit) * (1 - gone)));
			}

			if (!on || !a.visible) continue;
			const y = r.cy + a.y;
			const dir = r.x1 > r.x0 ? 1 : -1;
			const color = lineColor(m);
			ctx.globalAlpha = fade * a.opacity;
			const p = ease.inOutCubic(progress(t, s.at, s.arriveAt));
			const x = lerp(r.x0, r.x1, p);
			if (p < 1) {
				hLine(ctx, sent ? x : r.x0, r.x1, y, C.faint, {
					dash: true,
					width: 1.5,
				});
				if (!sent) arrowHead(ctx, r.x1, y, dir, C.faint);
			}
			if (sent) {
				hLine(ctx, r.x0, x, y, color);
				if (p >= 1) {
					arrowHead(ctx, r.x1, y, dir, color);
					if (m.both) arrowHead(ctx, r.x0, y, -dir, color);
				}
			}
			// 첫째 진행의 실선은 예정(점선) 위에서 흐려지며 물러난다
			if (resetting) {
				ctx.globalAlpha = fade * a.opacity * (1 - gone);
				hLine(ctx, r.x0, r.x1, y, color);
				arrowHead(ctx, r.x1, y, dir, color);
			}
			ctx.globalAlpha = 1;
			fctx.globalAlpha = fade * a.opacity;
			if (sent && p < 1) dot(fctx, x, y, dotColor(m));
			// application data 는 양쪽으로 계속 흐른다 (장식)
			if (m.both && t >= m.arriveAt) {
				const u = (t - m.arriveAt) / 1.6;
				const q1 = u - Math.floor(u);
				const q2 = u + 0.5 - Math.floor(u + 0.5);
				for (const x of [lerp(r.x0, r.x1, q1), lerp(r.x1, r.x0, q2)]) {
					if (Math.abs(x - (XL + XR) / 2) > TAG_HALF)
						dot(fctx, x, y, "green", 4);
				}
			}
			fctx.globalAlpha = 1;
		}
	}

	// 06: "다음 접속" 구분선은 재접속 줄과 함께 나타난다. 첫 flight 괄호는 0-RTT 설명이 시작해 줄이 예정 상태로
	// 돌아간 뒤에 그어진다 (세로선이 두 줄의 가운데를 잇고, 가로선이 각 칩의 왼쪽 끝까지 간다)
	function drawFlow2Marks(t) {
		applyAppear(nextEl, t, row2.ch2.inAt);
		const on = t >= flow2.from && t < flow2.to && t >= FLIGHT.at;
		if (!on) return;
		const ctx = back.ctx;
		const [a, b] = FLIGHT.rows;
		const fade = 1 - tween(t, flow2.to - MO.exit, MO.exit, ease.inCubic);
		const p = tween(t, FLIGHT.at, MO.enter);
		ctx.globalAlpha = fade * p;
		ctx.strokeStyle = C.dim;
		ctx.lineWidth = 2;
		ctx.setLineDash([]);
		ctx.lineCap = "butt";
		ctx.lineJoin = "miter";
		ctx.beginPath();
		ctx.moveTo(chipLeft(a.m) - 4, a.cy);
		ctx.lineTo(FLIGHT.x, a.cy);
		ctx.lineTo(FLIGHT.x, b.cy);
		ctx.lineTo(chipLeft(b.m) - 4, b.cy);
		ctx.stroke();
		ctx.globalAlpha = 1;
	}

	// 06: 공격자가 첫 flight 의 두 메시지(ClientHello · early data)를 길 위에서 집어 복사본으로 모은다.
	// 두 점이 각 줄의 길 가운데에서 복사본 칩으로 모이고, 그 뒤에 복사본이 server 로 떠난다 (FLOW2 의 replay)
	const COPY = (() => {
		const to = row2.replay;
		return {
			from: FLIGHT.rows,
			to,
			x: XL + WIRE_CHIP_W(to.m) / 2,
			end: T.copy + MO.move,
		};
	})();
	if (COPY.end > M2.replay.at) {
		throw new Error("복사본이 만들어지기 전에 떠난다. T.copy 를 당겨야 한다");
	}
	function drawCopy(t) {
		if (t < T.copy || t >= COPY.end) return;
		const p = ease.inOutCubic(progress(t, T.copy, COPY.end));
		for (const r of COPY.from) {
			dot(
				front.ctx,
				lerp((XL + XR) / 2, COPY.x, p),
				lerp(r.cy, COPY.to.cy, p),
				"red",
				5,
			);
		}
	}

	function drawPanel(t, focus) {
		const first = PANELS[0][1];
		const on = t >= first && t < END_MAIN;
		put(panel, "visibility", on ? "inherit" : "hidden");
		put(
			panel,
			"opacity",
			num(
				on
					? tween(t, first, MO.enter) *
							(1 - tween(t, S.recap, MO.exit, ease.inCubic))
					: 0,
			),
		);
		for (const [key] of PANELS) {
			const L = layers[key];
			const a = applyAppear(L.el, t, L.inAt, L.outAt);
			// 제목은 윗선 위에 얹혀 있어 움직이지 않고 흐려지기만 한다
			put(L.titleEl, "visibility", a.visible ? "inherit" : "hidden");
			put(L.titleEl, "opacity", num(a.opacity));
		}
		drawAnswers(t);
		drawDh(t);
		drawKs(t, focus);
		drawTranscript(t, focus);
		drawRtt(t);
		drawPsk(t);
		drawCosts(t);
	}

	function drawAnswers(t) {
		answerEls.forEach((c, i) => {
			const at = T.answers + i * T.answerGap;
			applyAppear(c.el, t, at);
			// 나타나는 순간 "주는 것" 이 green 으로 한 번 빛난다. 상자는 그 순간에만 green 으로 강조된다
			const f = flash(t, at + MO.enter * 0.5);
			putBox(c.el, KIND.card, f, { hot: "green", glow: 0.6 * f });
			put(c.gives, "textShadow", glowShadow("green", "sm", 0.6 + f));
		});
		applyAppear(questionEl, t, T.question);
	}

	function drawDh(t) {
		// 값이 계산된 순간 그 줄이 한 번 반짝인다 (fg → 강조색 → fg)
		const born = (item, at, hue) => {
			applyAppear(item.line, t, at);
			const f = flash(t, at + MO.enter * 0.5);
			put(item.value, "color", f > 0 ? mixColor(C.fg, C[hue], f) : "");
			put(item.value, "textShadow", glowShadow(hue, "sm", f));
		};
		born(dh.a, T.secretA, "accent");
		born(dh.b, T.secretB, "accent");
		// 공개값은 길 위에서 그대로 읽히는 값이다 (blue)
		for (const [item, at] of [
			[dh.A, T.publicA],
			[dh.B, T.publicB],
		]) {
			applyAppear(item.line, t, at);
			put(item.value, "color", C.blue);
			put(
				item.value,
				"textShadow",
				glowShadow("blue", "sm", 0.6 + flash(t, at + MO.enter * 0.5)),
			);
		}
		// 공유 비밀: 두 쪽이 같은 값임이 보이면 green 이다
		const match = t >= T.match;
		for (const [item, at] of [
			[dh.sA, T.sharedA],
			[dh.sB, T.sharedB],
		]) {
			applyAppear(item.line, t, at);
			const f = flash(t, at + MO.enter * 0.5);
			put(
				item.value,
				"color",
				match ? C.green : f > 0 ? mixColor(C.fg, C.accent, f) : "",
			);
			put(
				item.value,
				"textShadow",
				match
					? glowShadow("green", "sm", 0.7 + flash(t, T.match))
					: glowShadow("accent", "sm", f),
			);
		}
		// 길 위에서 보인 것: 약속된 group 과 지나간 공개값 둘뿐이다
		applyAppear(dh.group.line, t, layers.dh.inAt + 0.2);
		const seenA_at = M1.ch.at + FLY / 2;
		const seenB_at = M1.sh.at + FLY / 2;
		put(dh.seen, "visibility", t >= seenA_at ? "inherit" : "hidden");
		for (const [el, at] of [
			[seenA, seenA_at],
			[seenDot, seenB_at],
			[seenB, seenB_at],
		]) {
			put(el, "visibility", t >= at ? "inherit" : "hidden");
			put(el, "opacity", num(tween(t, at, MO.enter)));
		}
		for (const [el, at] of [
			[seenA, seenA_at],
			[seenB, seenB_at],
		]) {
			put(el, "color", C.blue);
			put(
				el,
				"textShadow",
				glowShadow("blue", "sm", 0.6 + flash(t, [at, T.seen])),
			);
		}
		applyAppear(dh.hidden.line, t, T.seen + 0.3);
		applyAppear(dhFoot, t, T.sharedA);
	}

	function drawKs(t, focus) {
		const L = layerAppear("ks", t);
		ksLabels.forEach((el, i) => {
			applyAppear(el, t, layers.ks.inAt + 0.1 + i * MO.stagger);
		});
		for (const s of KS) {
			const b = ks[s.id];
			applyAppear(b.el, t, KS_AT[s.id]);
			applyAppear(b.input, t, KS_INPUT_AT[s.id]);
			// Handshake Secret 으로 들어가는 공유 비밀은 02 의 결과다 (green)
			if (s.id === "hs") {
				put(b.input, "color", C.green);
				put(
					b.input,
					"textShadow",
					glowShadow("green", "sm", 0.6 + flash(t, T.ecdhe + MO.enter * 0.5)),
				);
			}
		}
		for (const id of Object.keys(ks)) {
			const b = ks[id];
			if (KS.every((s) => s.id !== id)) applyAppear(b.el, t, KS_AT[id]);
			const lg = lgOf(focus, "ks", id, t);
			const f = flash(t, KS_AT[id] + MO.enter * 0.5);
			if (lg > 0) {
				putBox(b.el, KIND.secret, 1, {
					hot: focus.hot,
					glow: lg,
					glowSize: "lg",
				});
			} else {
				// 초점이 아닌 칸은 나타난 순간에만 짧게 강조된다. 이 접속에서 쓰이지 않는 칸(early traffic key)은
				// 물러난 상자다: 회색 종류를 한 단계 내린 faint 실선이고 강조되지 않는다 (kit/README.md "박스")
				const e = b.def.off ? 0 : f;
				putBox(b.el, b.def.off ? "faint" : KIND.secret, e, {
					hot: "accent",
					glow: 0.5 * e,
				});
			}
		}
		if (!L.visible) return;
		const ctx = back.ctx;
		ctx.save();
		ctx.translate(OX, OY + L.y);
		const line = C.dim;
		const alpha = (at) => L.opacity * tween(t, at, MO.enter);
		// 입력 → secret
		for (const s of KS) {
			const b = ks[s.id];
			ctx.globalAlpha = alpha(KS_AT[s.id]);
			arrow(ctx, b.cx, KS_Y.input + KS_LABEL + 1, b.cx, KS_Y.box - 2, line);
		}
		// secret → 다음 secret (HKDF-Extract 의 salt 로 들어간다)
		for (let i = 1; i < KS.length; i++) {
			const a = ks[KS[i - 1].id];
			const b = ks[KS[i].id];
			ctx.globalAlpha = alpha(KS_AT[KS[i].id]);
			const y = KS_Y.box + KS_BOX_H / 2;
			arrow(ctx, a.x + a.w + 3, y, b.x - 3, y, line);
		}
		// secret → key
		for (const k of KS_KEYS) {
			const b = ks[k.id];
			ctx.globalAlpha = alpha(KS_AT[k.id]) * (k.off ? 0.6 : 1);
			arrow(ctx, b.cx, KS_Y.box + KS_BOX_H + 2, b.cx, KS_Y.key - 2, line);
		}
		ctx.restore();
	}

	function drawTranscript(t, focus) {
		const L = layerAppear("tr", t);
		trCells.forEach((c, i) => {
			// ClientHello · ServerHello 는 이미 주고받았다. 나머지는 닿는 순간 기록에 붙는다
			const at = Math.max(layers.tr.inAt + i * MO.stagger, c.m.arriveAt);
			applyAppear(c.el, t, at);
			const f = flash(t, at + MO.enter * 0.5);
			putBox(c.el, kindOf(c.m), f, { glow: 0.5 * f });
		});
		applyAppear(fxSign, t, T.signSpan + 0.2);
		applyAppear(fxMac, t, T.macSpan + 0.2);
		applyAppear(trNote, t, T.macSpan + 0.9);
		if (!L.visible) return;
		// 범위 선: 왼쪽 끝에서 오른쪽으로 그어지고 양 끝에 눈금이 선다. 서명의 선은 자막이 서명을 말하는 동안
		// accent 이고 그 뒤에는 회색으로 물러난다. HMAC 의 선은 확인(green)이다
		const ctx = back.ctx;
		ctx.save();
		ctx.translate(OX, OY + L.y);
		const TICK = 4;
		const span = (n, y, textY, at, hue, hot) => {
			if (t < at) return;
			const p = tween(t, at, MO.move, ease.inOutCubic);
			const x1 = lerp(1, spanEnd(n) - 1, p);
			const color = hot ? C[hue] : C.dim;
			const ky = textY + L2 / 2;
			ctx.globalAlpha = L.opacity;
			if (hot) {
				const k = 0.6 + flash(t, at + MO.move);
				for (const points of [
					[
						[1, y],
						[x1, y],
					],
					[
						[0, ky],
						[TR_KEY, ky],
					],
				]) {
					drawHalo(ctx, hue, "md", k, { type: "line", points, width: 2 });
				}
			}
			ctx.strokeStyle = color;
			ctx.lineWidth = 2;
			ctx.setLineDash([]);
			ctx.lineCap = "butt";
			ctx.beginPath();
			ctx.moveTo(1, y - TICK);
			ctx.lineTo(1, y + TICK);
			ctx.moveTo(1, y);
			ctx.lineTo(x1, y);
			if (p >= 1) {
				ctx.moveTo(x1, y - TICK);
				ctx.lineTo(x1, y + TICK);
			}
			// 식 앞의 짧은 선 (식은 범위 선보다 0.2초 늦게 나타난다)
			ctx.moveTo(0, ky);
			ctx.lineTo(TR_KEY * tween(t, at + 0.2, MO.enter), ky);
			ctx.stroke();
		};
		const signHot = focus?.part === "chip" && focus.id === "cv";
		span(SIGN_SPAN, TR_Y.sign, TR_Y.signText, T.signSpan, "accent", signHot);
		span(MAC_SPAN, TR_Y.mac, TR_Y.macText, T.macSpan, "green", true);
		ctx.restore();
	}

	function drawRtt(t) {
		const L = layerAppear("rtt", t);
		for (const row of rtt) {
			const { r } = row;
			applyAppear(row.name, t, r.nameAt);
			for (const el of row.lanes) applyAppear(el, t, r.nameAt);
			row.texts.forEach((el, j) => {
				applyAppear(el, t, r.at + 2 * j * LEG_DUR);
			});
			applyAppear(row.sub, t, row.dataAt);
			put(
				row.sub,
				"textShadow",
				glowShadow(
					r.tone,
					"sm",
					t >= row.dataAt ? 0.7 + flash(t, row.dataAt + MO.enter * 0.5) : 0,
				),
			);
			applyAppear(row.data, t, row.dataAt);
		}
		if (!L.visible) return;
		const ctx = back.ctx;
		ctx.save();
		ctx.translate(OX, OY + L.y);
		for (const row of rtt) {
			const { r, y0 } = row;
			const a = L.opacity * tween(t, r.nameAt, MO.enter);
			if (a <= 0) continue;
			const yc = y0 + RTT_LANE.c;
			const ys = y0 + RTT_LANE.s;
			const xEnd = RTT_LX + r.legs * RTT_DX;
			ctx.globalAlpha = a;
			// 두 끝점의 시간 선
			hLine(ctx, RTT_LX - 8, xEnd + 4, yc, C.lineStrong, { width: 1.5 });
			hLine(ctx, RTT_LX - 8, xEnd + 4, ys, C.lineStrong, { width: 1.5 });
			for (let k = 0; k < r.legs; k++) {
				const at = r.at + k * LEG_DUR;
				if (t < at) break;
				const p = ease.inOutCubic(progress(t, at, at + LEG_DUR));
				const down = k % 2 === 0;
				const xa = RTT_LX + k * RTT_DX;
				const [ya, yb] = down ? [yc, ys] : [ys, yc];
				// TLS 1.2 의 둘째 왕복이 TLS 1.3 에서 줄어든 비용이다 (red)
				const extra = r.id === "tls12" && k >= 2;
				const color = extra ? C.red : C.dim;
				const x1 = xa + RTT_DX * p;
				const y1 = lerp(ya, yb, p);
				if (extra) {
					drawHalo(ctx, "red", "md", 0.7, {
						type: "line",
						points: [
							[xa, ya],
							[x1, y1],
						],
						width: 2,
					});
				}
				arrow(ctx, xa, ya, x1, y1, color);
			}
			// application data 가 흐르는 구간
			const da = L.opacity * tween(t, row.dataAt, MO.enter);
			if (da > 0) {
				ctx.globalAlpha = da;
				drawBox(ctx, { ...row.dataRect, r: theme.radiusSm }, KIND.card, 1, {
					hot: "green",
					fill: 0.6,
					glow: 0.35 + flash(t, row.dataAt + MO.enter * 0.5),
				});
			}
		}
		ctx.restore();
	}

	function drawPsk(t) {
		const L = layerAppear("psk", t);
		for (const b of pskBoxes) {
			const at = b.def.at;
			applyAppear(b.el, t, at);
			applyAppear(b.label, t, at);
			// PSK 칸은 ticket 이 닿은 뒤로 저장된 값이다 (cyan). 나머지는 나타난 순간에만 짧게 강조된다
			const f = flash(t, at + MO.enter * 0.5);
			if (b.def.id === "psk") {
				putBox(b.el, KIND.secret, t >= at ? 1 : 0, {
					hot: "cyan",
					fill: Math.max(0.5, f),
					glow: t >= at ? 0.4 + f : 0,
				});
			} else {
				putBox(b.el, KIND.secret, f, { hot: "cyan", glow: 0.5 * f });
			}
		}
		pskLines.forEach((el, i) => {
			applyAppear(el, t, PSK_LINE_AT[i]);
		});
		if (!L.visible) return;
		const ctx = back.ctx;
		ctx.save();
		ctx.translate(OX, OY + L.y);
		const y = PSK_Y.box + KS_BOX_H / 2;
		for (let i = 1; i < pskBoxes.length; i++) {
			const a = pskBoxes[i - 1];
			const b = pskBoxes[i];
			ctx.globalAlpha = L.opacity * tween(t, b.def.at, MO.enter);
			arrow(ctx, a.x + a.w + 3, y, b.x - 3, y, C.dim);
		}
		ctx.restore();
	}

	function drawCosts(t) {
		costEls.forEach((c, i) => {
			const { at, tone } = c.def;
			applyAppear(c.el, t, at);
			const f = flash(t, at + MO.enter * 0.5);
			// 얻는 것(왕복 0번)은 early data 를 말하는 동안, replay 는 그 위험을 말하는 동안 강조된 상태로 남는다
			const held =
				(i === 0 && t >= at && t < CUT.replay) ||
				(i === COSTS.length - 1 && t >= at);
			putBox(c.el, KIND.card, held ? 1 : f, {
				hot: tone,
				fill: held ? Math.max(0.5, f) : f,
				glow: held ? 0.35 + f : 0.6 * f,
			});
			put(c.mark, "textShadow", glowShadow(tone, "sm", 0.6 + f));
		});
		applyAppear(zeroLine, t, T.copy + 1.6);
	}

	function drawRecap(t) {
		applyAppear(recapEl, t, T.recapIn);
		recapRows.forEach((row, i) => {
			const at = recapAt(i);
			applyAppear(row.el, t, at);
			if (!row.mark) return;
			// "지금"(info)은 사실 설명이라 회색 기호로 두고 빛나지 않는다
			const hue = { good: "green", bad: "red" }[row.tone];
			put(
				row.mark,
				"textShadow",
				hue
					? glowShadow(hue, "sm", t >= at ? 0.5 + flash(t, recapMarkAt(i)) : 0)
					: "",
			);
		});
		applyAppear(recapFoot, t, recapAt(recapRows.length));
	}

	function drawSide(t) {
		code.update({
			reveal: revealAt(t),
			highlight: markAt(t),
			t,
			highlightAt: MARK_TIMES,
		});
		// 로그가 붙으면 코드 창 아래 모서리는 각지게 해서 로그의 옆선과 이어지게 한다
		const r = px(theme.radius);
		put(code.el, "borderRadius", t >= LOG_ENTRIES[0].t ? `${r} ${r} 0 0` : r);
		log.update(t, LOG_ENTRIES);
	}

	// 메시지가 닿아 받는 쪽 머리 상자가 반짝이는 시각
	const ARRIVALS = { client: [], server: [] };
	for (const m of [...FLOW1, ...FLOW2]) {
		const at = ARRIVALS[m.from === "server" ? "client" : "server"];
		at.push(m.arriveAt);
		if (m.again) at.push(m.again.arriveAt);
	}

	// ───────── 효과음 큐 ─────────
	// 소리는 화면의 일부가 아니라 seek 는 이 배열을 읽지 않는다. 시각은 그 사건을 그리는 값(data.js 의 표)을
	// 그대로 쓴다. 단계가 바뀌는 소리(step)는 플레이어가 내므로 넣지 않는다.
	// 되풀이되는 메시지 전송은 단계마다 대표만 달고, 타이핑 · 로그 줄 · 자막에는 달지 않는다
	const firstRecap = (tone) => recapRows.findIndex((r) => r.tone === tone);
	const CUES = [
		// 01: 평문이 떠나고(blue 점), 공격자가 내용을 고치고(변조 red), 답을 가로챈다(사칭 red). 답 카드가 나타난다
		{ t: whyRows[0].go, id: "move" },
		{ t: whyRows[1].mid, id: "err" },
		{ t: whyRows[2].mid, id: "err", gain: 0.6 },
		{ t: T.answers, id: "pop" },
		// 02: 공개값 A 가 계산되고(blue), ClientHello · ServerHello 가 날아가고, 두 공유 비밀이 같아지고(green),
		// 길의 머리 상자가 초점이 된다(accent)
		{ t: T.publicA, id: "tick" },
		{ t: M1.ch.at, id: "move" },
		{ t: M1.sh.at, id: "move", gain: 0.7 },
		{ t: T.match, id: "ok" },
		{ t: T.seen, id: "tick" },
		// 03: Handshake Secret 칸이 나타나 초점이 되고, handshake key · application key 칸이 차례로 초점이 된다
		{ t: T.hs, id: "pop" },
		{ t: T.hsKey, id: "pop" },
		{ t: T.appKey, id: "ok", gain: 0.7 },
		// 04: 암호화된 메시지가 차례로 날아오고(cyan 점), 체인 · 서명 · HMAC 의 ✓ 가 켜진다(green)
		{ t: M1.ee.at, id: "move", gain: 0.6 },
		{ t: M1.cert.at, id: "move" },
		{ t: M1.cert.okAt, id: "ok", gain: 0.6 },
		{ t: M1.cv.at, id: "move", gain: 0.7 },
		{ t: M1.cv.okAt, id: "ok", gain: 0.6 },
		{ t: M1.sfin.at, id: "move", gain: 0.7 },
		{ t: AUTH_AT, id: "ok" },
		// 05: client 의 Finished 가 날아가고, application data 칩이 green 초점이 되고, TLS 1.2 의 둘째 왕복이 red 로 그어진다
		{ t: M1.cfin.at, id: "move", gain: 0.7 },
		{ t: M1.app.at, id: "ok" },
		{ t: T.rtt12 + 2 * LEG_DUR, id: "err", gain: 0.6 },
		// 06: ticket 이 날아오고, PSK 를 실은 ClientHello 가 날아가고, 인증서 없이 온 Finished 가 확인되고(green),
		// 0-RTT 의 첫 flight(ClientHello + early data)가 떠나고(yellow 초점), 복사본이 만들어져(red 초점) server 에
		// 닿는다(✗). 0-RTT 에서 되풀이되는 나머지 메시지(ServerHello … Finished)에는 달지 않는다
		{ t: M2.nst.at, id: "move" },
		{ t: M2.ch2.at, id: "move", gain: 0.7 },
		{ t: M2.sfin2.okAt, id: "ok", gain: 0.7 },
		{ t: M2.early.at, id: "move" },
		{ t: T.copy, id: "tick" },
		{ t: M2.replay.badAt, id: "err" },
		// 07: 얻는 것(+)과 주의할 점(−)의 첫 기호가 반짝인다
		{ t: recapMarkAt(firstRecap("good")), id: "ok", gain: 0.6 },
		{ t: recapMarkAt(firstRecap("bad")), id: "err", gain: 0.6 },
	].sort((x, y) => x.t - y.t);

	const ready = loadFonts([
		STEPS,
		CAPTIONS,
		RECAP,
		CODE,
		CODE_TITLE,
		LOG_ENTRIES,
		WHY,
		ANSWERS,
		FLOW1,
		FLOW2,
		GUARD,
		PANELS,
		TEXT,
		KS,
		KS_KEYS,
		RTT,
		PSK_CHAIN,
		COSTS,
		HEAD_NOTES,
		mountEl.textContent,
		"평문 0123456789개 ✓ ✗ → ← ↔ ↑ … · + − { } [ ] ( ) = ^ mod Sign HMAC Hash",
		"연결 TLS 없음 1.3 첫 접속 재접속 왕복 - 지금 보낸 것 server 인증 인증서 · 서명 PSK",
		"handshake key application key early key 복사본 (replay)",
	]);

	seek(0);
	// 읽기 시간이 모자란 자막 구간만 천천히 재생한다
	return stretchTime(
		{ duration: DURATION, steps: STEPS, seek, ready, cues: CUES },
		readingStretch(CAPTIONS, DURATION),
	);
}
