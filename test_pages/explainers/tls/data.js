/*
 * TLS 1.3 편의 시나리오: 단계 · 자막 · 메시지 흐름 · 작은 수 DH 예시 · 코드 창 · 로그 · 상태 줄.
 * DOM 을 쓰지 않으므로 bun 으로 따로 검증할 수 있다.
 *
 * 사실의 출처 (2026-12-07 에 원문을 받아 대조했다. 화면 문구 옆의 절 번호는 아래 문서의 것이다)
 * - RFC 9846 (TLS 1.3, 2026-07). RFC 8446 을 대체한 개정판이고 절 번호가 RFC 8446 과 다르다
 *   (4 절이 하나씩 밀렸다). "master" 라는 말을 "main" 으로 바꿨다: Main Secret, resumption_secret (1.2)
 *     1      secure channel 의 세 성질: authentication · confidentiality · integrity
 *     1.3    "All handshake messages after the ServerHello are now encrypted",
 *            "all public-key based key exchange mechanisms now provide forward secrecy"
 *     2      그림 1: full handshake 의 메시지 순서와 { } · [ ] 표기 (FLOW1 이 그 순서다).
 *            CertificateVerify 는 "A signature over the entire handshake", Finished 는 "A MAC over the entire handshake"
 *     2.2    그림 3: PSK resumption. "it does not send a Certificate or a CertificateVerify message",
 *            "PSKs can be used with asymmetric key exchange to provide forward secrecy"
 *     2.3    그림 4: 0-RTT. "does not provide any forward secrecy guarantees for this data",
 *            "There are no guarantees of non-replay between connections"
 *     4.3.8  key_share, 4.3.8.2 X25519 공개값은 32 byte
 *     4.5    표 2: Handshake Context 와 Base Key, 4.5.2 CertificateVerify, 4.5.3 Finished
 *     4.7.1  NewSessionTicket: client Finished 뒤에 ticket 을 준다. ticket 과 짝인 PSK 는 양쪽이 각자
 *            HKDF-Expand-Label(resumption_secret, "resumption", ticket_nonce, Hash.length) 로 만든다
 *     7.1    key schedule (그림 5: HKDF-Extract · Derive-Secret), 7.3 traffic key.
 *            "The Hash function used by Transcript-Hash and HKDF is the cipher suite hash algorithm"
 *     8      "clients ... MUST only send early data which they deem safe to be replayed".
 *            server instance 하나가 같은 0-RTT 를 두 번 받지 않는 것은 MUST ("any instance of it ... would accept
 *            0-RTT for the same 0-RTT handshake at most once"), 여러 instance 를 통틀어 한 번만 받는 것은 SHOULD
 * - RFC 5246 (TLS 1.2) 7.3 그림 1: full handshake 는 application data 까지 왕복 두 번
 * - RFC 5869 (HKDF) 2.2 Extract · 2.3 Expand
 * - RFC 7748 (X25519) 5 · 6.1: 입력 · 출력이 32 byte 인 함수 X25519(k, u), 7: curve25519 의 security level 은 128-bit 에 조금 못 미친다
 * - RFC 8470 4: HTTP client 는 early data 에 안전한 method 만 싣는다
 * - RFC 10024 (2026-08, Standards Track): X25519MLKEM768 = ML-KEM-768 과 X25519 의 hybrid (codepoint 0x11EC),
 *   공유 비밀은 두 공유 비밀을 이어 붙인 64 byte (4.3)
 * - OpenSSL 3.5 NEWS: "The default TLS keyshares have been changed to offer X25519MLKEM768 and X25519"
 * - 코드 창: OpenSSL 4.1.0 의 s_client 를 2026-12-07 에 example.com 에 실제로 돌린 출력이다 (입력이 닫힐 때 찍히는
 *   끝 줄 DONE 은 뺐다)
 *
 * 단순화한 것 (화면에도 밝힌다)
 * - key 교환 숫자는 유한체 Diffie-Hellman 을 작은 수(p = 23)로 바꾼 예시다. X25519 는 타원곡선 위에서
 *   같은 구조의 계산을 한다
 * - key schedule 은 세 번의 Extract 와 traffic secret 만 그렸다. 단계 사이의 Derive-Secret(., "derived", ""),
 *   binder · exporter secret, traffic secret 에서 key · iv 를 뽑는 단계(7.3)는 생략했다
 * - 메시지 흐름에서 호환용 ChangeCipherSpec, CertificateRequest, HelloRetryRequest, 0-RTT 의
 *   early_data · psk_key_exchange_modes 확장과 EndOfEarlyData 는 생략했다
 * - 서명은 Transcript-Hash 앞에 고정된 머리말(공백 64개 · context string)을 붙여서 하지만 화면에는 적지 않았다
 */

export const DURATION = 99;

export const STEPS = [
	{
		id: "why",
		label: "01",
		title: "공개된 길 위의 세 가지 위험",
		start: 0,
		end: 11,
		poster: 10.4,
	},
	{
		id: "key",
		label: "02",
		title: "key_share 로 같은 비밀을 만든다",
		start: 11,
		end: 25.8,
		poster: 25.2,
	},
	{
		id: "sched",
		label: "03",
		title: "key schedule",
		start: 25.8,
		end: 42.3,
		poster: 41.8,
	},
	{
		id: "auth",
		label: "04",
		title: "server 를 확인한다",
		start: 42.3,
		end: 57.4,
		poster: 57,
	},
	{
		id: "rtt",
		label: "05",
		title: "왕복 한 번",
		start: 57.4,
		end: 67.8,
		poster: 67.4,
	},
	{
		id: "resume",
		label: "06",
		title: "재접속: PSK 와 0-RTT",
		start: 67.8,
		end: 88.5,
		poster: 88.1,
	},
	{
		id: "recap",
		label: "07",
		title: "정리",
		start: 88.5,
		end: DURATION,
		poster: 97.8,
	},
];
export const S = Object.fromEntries(STEPS.map((s) => [s.id, s.start]));

// 단계 안에서 자막이 바뀌는 시각(초). 읽기 시간(공백 뺀 글자 수 / 12 + 0.75초)이 모자란 자막 구간은
// stage.js 가 kit 의 readingStretch · stretchTime 으로 그 구간만 천천히 재생해 채운다
export const CUT = {
	answer: 5.5,
	same: 16.4,
	seen: 20.8,
	hsKey: 31.2,
	appKey: 37,
	verify: 47.1,
	finished: 52.8,
	tls12: 62.8,
	psk: 73.7,
	zero: 78.9,
	replay: 83.3,
	pq: 93.6,
};

// ───────── 작은 수 Diffie-Hellman 예시 ─────────
// 화면의 숫자는 전부 여기서 계산한다 (손으로 적지 않는다). 독립 구현(Python 의 pow)과 대조해 확인했다

// base^exp mod m. 수가 작아 Number 로 충분하다 (m < 2^26 이면 곱이 2^53 을 넘지 않는다)
export function modPow(base, exp, m) {
	let result = 1;
	let b = base % m;
	let e = exp;
	while (e > 0) {
		if (e & 1) result = (result * b) % m;
		b = (b * b) % m;
		e >>= 1;
	}
	return result;
}

const GROUP = { p: 23, g: 5 };
const SECRET = { a: 6, b: 15 };
export const DH = (() => {
	const { p, g } = GROUP;
	const { a, b } = SECRET;
	const A = modPow(g, a, p);
	const B = modPow(g, b, p);
	const sClient = modPow(B, a, p);
	const sServer = modPow(A, b, p);
	if (sClient !== sServer) {
		throw new Error("DH 예시의 두 공유 비밀이 다르다");
	}
	return { p, g, a, b, A, B, s: sClient };
})();

// ───────── 메시지 흐름 ─────────

// 메시지가 길을 건너는 시간(초)
export const FLY = 0.7;

// 보호 방식: RFC 9846 그림 1 · 4 의 표기 그대로다
//   plain 표기 없음 = 평문, hs { } = handshake traffic key, app [ ] = application traffic key,
//   early ( ) = client_early_traffic_secret 에서 나온 key
export const GUARD = {
	plain: { tag: "평문", open: "", close: "" },
	hs: { tag: "암호문", open: "{", close: "}" },
	app: { tag: "암호문", open: "[", close: "]" },
	early: { tag: "암호문", open: "(", close: ")" },
};

// 첫 접속: RFC 9846 그림 1 의 순서 (선택 메시지 CertificateRequest 와 client 인증은 뺐다).
//   at: 보내는 시각, note: 받는 쪽이 하는 일, okAt: 그 확인이 끝나는 시각 (✓ 가 붙는다)
export const FLOW1 = [
	{
		id: "ch",
		from: "client",
		name: "ClientHello",
		ext: "+ key_share",
		guard: "plain",
		at: 12.9,
		note: `공개값 A = ${DH.A} 을 받는다`,
	},
	{
		id: "sh",
		from: "server",
		name: "ServerHello",
		ext: "+ key_share",
		guard: "plain",
		at: 15,
		note: `공개값 B = ${DH.B} 를 받는다`,
	},
	{
		id: "ee",
		from: "server",
		name: "EncryptedExtensions",
		guard: "hs",
		at: 42.8,
		note: "나머지 협상 값을 받는다",
	},
	{
		id: "cert",
		from: "server",
		name: "Certificate",
		guard: "hs",
		at: 44,
		note: "root CA 까지 체인 확인",
		okAt: 45.3,
	},
	{
		id: "cv",
		from: "server",
		name: "CertificateVerify",
		guard: "hs",
		at: 47.6,
		note: "인증서의 공개 key 로 검증",
		okAt: 49.6,
	},
	{
		id: "sfin",
		from: "server",
		name: "Finished",
		guard: "hs",
		at: 53.2,
		note: "HMAC 확인 · server 인증 끝",
		okAt: 54.8,
	},
	{
		id: "cfin",
		from: "client",
		name: "Finished",
		guard: "hs",
		at: 57.9,
		note: "HMAC 확인 · handshake 끝",
		okAt: 58.9,
	},
	{
		id: "app",
		from: "client",
		both: true,
		name: "Application Data",
		guard: "app",
		at: 59.5,
	},
];

// 재접속: 첫 줄은 첫 접속의 끝(NewSessionTicket, 4.7.1)이고, 나머지는 RFC 9846 그림 4 (0-RTT)의 순서다.
// 화면의 줄 순서는 그림 4 그대로이고, 같은 줄로 재접속을 두 번 보인다.
//   첫째 진행(at): PSK resumption (그림 3). early data 줄은 쓰지 않는다
//   둘째 진행(again): 0-RTT (그림 4). ZERO_AT 에 재접속 줄을 모두 예정 상태로 되돌리고, ClientHello 와
//     early data 가 같은 flight 로 떠난 뒤 나머지가 다시 진행된다
// 마지막 줄은 공격자가 그 첫 flight 를 복사해 다시 보내는 replay 다
export const FLOW2 = [
	{
		id: "nst",
		from: "server",
		name: "NewSessionTicket",
		guard: "app",
		at: 69,
		// client 는 ticket 에서 PSK 를 꺼내는 것이 아니라 제 resumption secret 과 ticket_nonce 로 만든다 (4.7.1)
		note: "ticket 과 짝지은 PSK 를 만들어 둔다",
	},
	{
		id: "ch2",
		from: "client",
		name: "ClientHello",
		ext: "+ pre_shared_key",
		guard: "plain",
		at: 74.1,
		again: { at: 79.4 },
		note: "ticket 의 PSK 를 찾는다",
	},
	{
		id: "early",
		from: "client",
		name: "Application Data",
		ext: "GET /",
		guard: "early",
		at: 79.4,
		note: "handshake 전에 요청을 받는다",
	},
	{
		id: "sh2",
		from: "server",
		name: "ServerHello",
		ext: "+ pre_shared_key",
		guard: "plain",
		at: 75.1,
		again: { at: 80.3 },
		note: "PSK 를 쓰기로 한다",
	},
	{
		id: "ee2",
		from: "server",
		name: "EncryptedExtensions",
		guard: "hs",
		at: 75.9,
		again: { at: 80.7 },
		note: "나머지 협상 값을 받는다",
	},
	{
		id: "sfin2",
		from: "server",
		name: "Finished",
		guard: "hs",
		at: 76.7,
		again: { at: 81.1, okAt: 81.9 },
		note: "인증서 · 서명 없이 PSK 로 인증",
		okAt: 77.5,
	},
	{
		id: "cfin2",
		from: "client",
		name: "Finished",
		guard: "hs",
		at: 77.7,
		again: { at: 82.1, okAt: 82.9 },
		note: "HMAC 확인 · handshake 끝",
		okAt: 78.5,
	},
	{
		id: "replay",
		from: "wire",
		name: "복사한 첫 flight",
		guard: "copy",
		at: 84.3,
		// RFC 9846 8: instance 당 1회는 MUST, 전역 1회는 SHOULD 다. server instance 하나는 같은 0-RTT 를 두 번
		// 받지 않지만, 여러 instance 가 그 상태를 나누지 않는 배포에서는 복사본이 다른 instance 에 닿으면 또 받는다
		note: "다른 instance 에 닿으면 또 받는다",
		badAt: 84.3 + FLY,
	},
];
for (const flow of [FLOW1, FLOW2]) {
	for (const m of flow) {
		m.arriveAt = m.at + FLY;
		if (m.again) m.again.arriveAt = m.again.at + FLY;
	}
}
export const M1 = Object.fromEntries(FLOW1.map((m) => [m.id, m]));
export const M2 = Object.fromEntries(FLOW2.map((m) => [m.id, m]));

// 0-RTT 설명이 시작하는 시각. 이때 재접속 줄(again 이 있는 줄)이 예정 상태로 돌아간다
export const ZERO_AT = CUT.zero;
// 메시지 m 이 시각 t 에 따르는 진행: { at, arriveAt, okAt }. ZERO_AT 부터는 둘째 진행(again)이다
export const sendOf = (m, t) => (m.again && t >= ZERO_AT ? m.again : m);
for (const m of FLOW2) {
	if (m.again && !(m.arriveAt + 0.1 <= ZERO_AT && m.again.at > ZERO_AT)) {
		throw new Error(
			`${m.id} 의 첫째 진행이 ZERO_AT 전에 끝나지 않거나 둘째 진행이 그 전에 시작한다`,
		);
	}
}

// 화면에 적는 메시지 이름: RFC 의 괄호 표기를 붙인다
export const wireName = (m) => {
	const g = GUARD[m.guard];
	return g ? `${g.open}${m.name}${g.close}` : m.name;
};

// ───────── 01: 세 가지 위험 ─────────
// 평문 메시지 하나씩으로 도청 · 변조 · 사칭을 보인다. 숫자와 문구는 지어낸 예시다 (실제 요청이 아니다)
export const WHY = [
	{
		id: "read",
		name: "도청",
		sub: "지나가는 내용을 읽는다",
		send: "POST /login  pw=1234",
		recv: "POST /login  pw=1234",
		at: 0.7,
	},
	{
		id: "edit",
		name: "변조",
		sub: "내용을 바꿔 전한다",
		send: "송금 10만원",
		recv: "송금 900만원",
		changed: true,
		at: 2,
	},
	{
		id: "fake",
		name: "사칭",
		sub: "server 인 척 답한다",
		send: "GET /login",
		recvNote: "요청이 server 에 닿지 않는다",
		stopped: true,
		at: 3.3,
	},
];
// 01 아래 상자: 위험 → TLS 가 주는 성질 (RFC 9846 1 절의 confidentiality · integrity · authentication)
export const ANSWERS = [
	{ threat: "도청", gives: "기밀성", text: "둘만 아는 key 로 암호화한다" },
	{ threat: "변조", gives: "무결성", text: "고친 메시지는 검증에서 걸린다" },
	{ threat: "사칭", gives: "인증", text: "인증서와 서명으로 확인한다" },
];

// ───────── 연출 시각 (자막 · 로그 · 상태 줄 · 효과음이 같이 쓴다) ─────────
export const T = {
	sideIn: 0.4,
	heads: 0.3,
	// 01: 아래 상자의 카드 셋과 마지막 줄
	answers: CUT.answer + 0.3,
	answerGap: 0.45,
	question: CUT.answer + 2,
	// 02: 비밀값 · 공개값 · 공유 비밀이 계산되는 시각
	secretA: 11.5,
	publicA: 12.1,
	secretB: 13.9,
	publicB: 14.4,
	sharedA: 16.9,
	sharedB: 17.6,
	match: 18.4,
	seen: CUT.seen + 0.2,
	// 03: key schedule 의 상자가 차례로 나타나는 시각
	early: 26.3,
	ecdhe: 26.9,
	hs: 27.5,
	hsKey: CUT.hsKey + 0.4,
	main: CUT.appKey + 0.4,
	appKey: CUT.appKey + 1.1,
	// 04: transcript 의 범위 표시
	signSpan: 48.4,
	macSpan: 54,
	// 05: 왕복 수 비교 그림
	// TLS 1.3 의 두 선은 application data 가 떠나는 시각(59.5)에 맞춰 끝난다
	rtt13: 58.7,
	rtt12: CUT.tls12 + 0.3,
	// 06: 공격자가 첫 flight 를 복사하는 시각 (replay 는 FLOW2 의 at)
	copy: CUT.replay + 0.4,
	costs: S.resume + 0.6,
	// 07
	recapIn: S.recap + 0.3,
	pq: CUT.pq + 0.3,
};
// client 가 server 를 확인한 시각 (체인 · 서명 · HMAC 이 모두 끝난 때)
export const AUTH_AT = M1.sfin.okAt;

// ───────── 자막 ─────────
const em = (cls, x) => (cls ? `<em class="${cls}">${x}</em>` : `<em>${x}</em>`);

// 다음 자막이 시작할 때까지 보인다. &nbsp; 는 브라우저에서 줄바꿈을 재어, 조사나 한 묶음인 말이
// 줄 경계에서 갈라지는 자리에만 넣었다
export const CAPTIONS = [
	{
		start: 0.3,
		html: `공개된 길 위의 평문은 누구나 ${em("red", "읽고, 고치고")}, ${em("red", "server&nbsp;인&nbsp;척")}할 수 있다.`,
	},
	{
		start: CUT.answer,
		html: `TLS(Transport Layer Security) 1.3 handshake 는 처음 만난 두 쪽이 ${em("", "왕복 한 번")}에 같은 key 를 갖게 한다.`,
	},
	// 풀이를 넣어 세 줄이 되어 둘로 나눴다. 뒤 문장의 "인증" 카드는 T.answers + 2 · T.answerGap(6.7)에 이미 나와 있고,
	// 나누는 시각은 두 문장의 글자 비율로 정했다
	{
		start: CUT.answer + 4.3,
		html: "그 왕복 안에서 server 도 확인한다.",
	},
	{
		start: S.key + 0.1,
		html: `client 와 server 는 각자 비밀값을 만들고 ${em("blue", "공개값")}만 key_share 에 실어 주고받는다.`,
	},
	{
		start: CUT.same,
		html: `상대의 공개값에 자기 비밀값을 쓴다. 작은 수로 바꾼 이&nbsp;예시에서는 둘 다 ${em("green", DH.s)} 에 닿는다.`,
	},
	{
		start: CUT.seen,
		html: `길 위에는 ${em("blue", "공개값만")} 지나갔다. 실제 X25519 의 32&nbsp;byte&nbsp;값에서는 여기서 비밀을 계산해 내기 어렵다.`,
	},
	{
		start: S.sched + 0.1,
		html: "공유 비밀을 그대로 key 로 쓰지 않는다.",
	},
	// 뒤 문장은 Handshake Secret 칸이 나타나 초점이 되는 때 뜬다
	{
		start: T.hs,
		html: `${em("cyan", "HKDF")}(HMAC-based Key Derivation Function) 의 ${em("cyan", "Extract")} 로 handshake secret 을 만든다.`,
	},
	{
		start: CUT.hsKey,
		html: `여기서 방향마다 다른 ${em("cyan", "handshake traffic key")} 를 뽑는다. ServerHello 다음부터는 암호화된다.`,
	},
	{
		start: CUT.appKey,
		html: `한 번 더 Extract 한 main secret 에서 ${em("green", "application traffic key")} 가 나온다.`,
	},
	{
		start: S.auth + 0.1,
		html: `server 의 나머지 메시지는 ${em("cyan", "암호화")}되어 온다. Certificate&nbsp;는 인증서 체인이다.`,
	},
	{
		start: CUT.verify,
		html: `CertificateVerify 는 여기까지의 handshake 전체에 ${em("", "서명")}한 값이다. 인증서의 공개 key 로 검증한다.`,
	},
	{
		start: CUT.finished,
		// 풀이와 "이다." 가 한 줄에 들어가지 않아 "based" 와 "Message" 사이 한 곳에서만 꺾이게 한다
		html: `Finished 는 그 서명까지 포함한 기록의 ${em("green", "HMAC")}(Hash-&#8288;based Message&nbsp;Authentication&nbsp;Code) 이다.`,
	},
	// 뒤 문장은 server Finished 의 HMAC 확인(✓)이 끝나는 때 뜬다
	{
		start: M1.sfin.okAt,
		html: "두&nbsp;쪽의 key 와 기록이 같음을 확인한다.",
	},
	{
		start: S.rtt + 0.1,
		html: `client 도 Finished 를 보내고 바로 application&nbsp;data&nbsp;를 싣는다. 왕복은 ${em("", "한 번")}이었다.`,
	},
	{
		start: CUT.tls12,
		html: `TLS 1.2 는 data 까지 왕복이 ${em("red", "두 번")}이었다. key 교환을 첫&nbsp;flight 로 당겨 한 번을 줄였다.`,
	},
	{
		start: S.resume + 0.1,
		html: "handshake 뒤에 server 는 NewSessionTicket 을 준다.",
	},
	// 뒤 문장은 ticket 이 client 에 닿아 아래 상자에 PSK 칸이 나타나는 때 뜬다
	{
		start: M2.nst.arriveAt,
		html: `client 는 그와 짝지은 ${em("cyan", "PSK")}(Pre-Shared Key) 를 만들어&nbsp;둔다.`,
	},
	{
		start: CUT.psk,
		html: `다시 접속할 때 ${em("cyan", "PSK")} 를 내밀고 server 가 받아들이면 인증서와 서명을 생략한다.`,
	},
	{
		start: CUT.zero,
		html: `${em("yellow", "0-RTT")}(0 Round-Trip Time) 는 첫 flight 에 요청까지 싣는다. PSK&nbsp;에서&nbsp;뽑은&nbsp;key 로 암호화한다.`,
	},
	{
		start: CUT.replay,
		html: `그 flight 를 복사해 다시 보내면 server 가 또 받을&nbsp;수&nbsp;있다. ${em("red", "replay")} 되어도 안전한 요청만 싣는다.`,
	},
	{
		start: S.recap + 0.1,
		html: `TLS 1.3 은 왕복 한 번에 key 를 나누고, handshake 를 암호화하고, server 를 ${em("green", "확인")}한다.`,
	},
	{
		start: CUT.pq,
		// 풀이가 한 줄보다 길어 "based" 와 "Key" 사이 한 곳에서만 꺾이게 한다.
		// &#8288;(word joiner) 는 하이픈 뒤에서, &nbsp; 는 빈칸에서 줄이 갈리지 않게 한다
		html: "X25519 에 ML-&#8288;KEM(Module-&#8288;Lattice-&#8288;based Key-&#8288;Encapsulation&nbsp;Mechanism)&nbsp;을 더한다.",
	},
	// 뒤 문장은 코드 창이 -groups 를 뺀 결과 줄(X25519MLKEM768)을 강조한 뒤(T.pq + 0.5)에 뜬다.
	// 끝 화면까지 읽기 시간이 남는 범위에서 늦춰, 앞 문장의 구간을 덜 늘인다
	{
		start: T.pq + 0.9,
		html: `양자 컴퓨터에 대비한 그 ${em("", "hybrid")}&nbsp;가 표준이 되었고, 이&nbsp;OpenSSL 의 기본값이다.`,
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
// 자막 시각은 순서대로여야 한다. 읽기 시간은 여기서 막지 않고 stage.js 의 stretchTime 이 채운다
CAPTIONS.forEach((c, i) => {
	if (i > 0 && c.start <= CAPTIONS[i - 1].start) {
		throw new Error(`자막 ${i + 1} 의 시작이 앞 자막보다 이르다`);
	}
});

// ───────── side 의 코드 창 ─────────
// OpenSSL 4.1.0 (2026-10-23) 의 s_client 를 2026-12-07 에 실제로 돌린 출력이다 (-brief 는 요약만 찍는다).
// 화면의 key 교환 설명과 맞추려고 group 을 X25519 로 골랐다. -groups 를 빼면 이 OpenSSL 의 기본 목록으로
// 협상해 끝 줄이 "Negotiated TLS1.3 group: X25519MLKEM768" 로 바뀐다 (같은 날 확인. OpenSSL 은 3.5 부터
// 기본 keyshare 로 X25519MLKEM768 과 X25519 를 보낸다)
export const CODE = [
	"$ openssl s_client -brief -tls1_3 \\",
	"    -groups X25519 \\",
	"    -connect example.com:443",
	"CONNECTION ESTABLISHED",
	"Protocol version: TLSv1.3",
	"Ciphersuite: TLS_AES_256_GCM_SHA384",
	"Peer certificate: CN=example.com",
	"Hash used: SHA256",
	"Signature type: ecdsa_secp256r1_sha256",
	"Verification: OK",
	"Peer Temp Key: X25519, 253 bits",
	"# -groups 를 빼고 다시 실행하면 끝 줄이",
	"Negotiated TLS1.3 group: X25519MLKEM768",
];
export const CODE_LINE = {
	command: [0, 1, 2],
	group: 1,
	established: 3,
	version: 4,
	suite: 5,
	peer: 6,
	sigHash: 7,
	sigType: 8,
	verified: 9,
	tempKey: 10,
	pqNote: 11,
	pqGroup: 12,
};
export const CODE_TITLE = "openssl s_client · 실제 출력";
// 명령을 다 친 뒤 출력이 한꺼번에 찍히는 시각, 끝의 두 줄(-groups 를 뺀 결과)이 찍히는 시각
export const CODE_T = { output: 3.7, pq: T.pq };

// 코드 창 강조 줄 [시각, 줄 목록]. null 은 강조 없음
export const MARKS = [
	[CUT.answer + 0.3, [CODE_LINE.version]],
	// 자막이 X25519 의 32 byte 값을 말하는 동안에도 group 줄에 머문다. "Peer Temp Key: X25519, 253 bits" 줄은
	// 강조하지 않는다 (253 bits 는 OpenSSL 이 적는 key 크기라 자막의 32 byte 와 숫자가 달라 보인다)
	[S.key + 0.3, [CODE_LINE.group]],
	// HKDF 가 쓰는 hash 는 cipher suite 의 hash 다 (RFC 9846 7.1). 이 연결에서는 SHA384. 아래 상자의 제목이
	// 같은 순간에 그 사실을 적는다 (stage.js 의 PANELS)
	[S.sched + 0.3, [CODE_LINE.suite]],
	[S.auth + 0.3, null],
	[M1.cert.at, [CODE_LINE.peer]],
	[M1.cert.okAt, [CODE_LINE.peer, CODE_LINE.verified]],
	// CertificateVerify 의 서명 알고리즘
	[M1.cv.at, [CODE_LINE.sigHash, CODE_LINE.sigType]],
	[M1.sfin.at, null],
	[M1.cfin.okAt, [CODE_LINE.established, CODE_LINE.version]],
	[S.resume, null],
	[T.pq + 0.5, [CODE_LINE.pqGroup]],
];

// ───────── 07 의 정리 ─────────
// 한 줄은 40px 글자로 main 폭 안에 들어가야 한다
export const RECAP = [
	{
		title: "얻는 것",
		mark: "+",
		tone: "good",
		items: [
			"왕복 한 번에 handshake 가 끝난다",
			"ServerHello 다음부터 handshake 도 암호화된다",
			"일회용 key 교환이라 forward secrecy 가 있다",
		],
	},
	{
		title: "주의할 점",
		mark: "−",
		tone: "bad",
		items: [
			"0-RTT data 는 forward secrecy 보장이 없다",
			"0-RTT data 는 replay 될 수 있다",
		],
	},
	{
		title: "지금",
		mark: "·",
		tone: "info",
		items: ["X25519MLKEM768: X25519 + ML-KEM-768 hybrid"],
	},
];

// ───────── side 의 로그 ─────────
// 점 색은 의미색: 평문 blue · 암호화된 흐름과 key 유도 cyan · 확인 green · 주의 yellow · 위험 red
const arrow = (m) => (m.both ? "⇄" : m.from === "client" ? "→" : "←");
const sent = (m, detail, tone) => ({
	t: m.at,
	tone: tone ?? (m.guard === "plain" ? "blue" : "cyan"),
	title: `${arrow(m)} ${wireName(m)}`,
	detail,
});

export const LOG_ENTRIES = [
	{
		t: WHY[0].at + 0.2,
		tone: "bad",
		title: "평문 HTTP(Hypertext Transfer Protocol)",
		detail: "도청 · 변조 · 사칭에 열려 있다",
	},
	sent(M1.ch, `평문 · key_share A = ${DH.A}`),
	sent(M1.sh, `평문 · key_share B = ${DH.B}`),
	{
		t: T.match,
		tone: "good",
		title: `공유 비밀 ${DH.s}`,
		detail: `client ${DH.s} = server ${DH.s} · 길 위에는 없다`,
	},
	{
		t: T.hs,
		tone: "cyan",
		title: "HKDF-Extract",
		detail:
			"ECDHE(Elliptic Curve Diffie-Hellman Ephemeral) 공유 비밀 → Handshake Secret",
	},
	{
		t: T.hsKey,
		tone: "cyan",
		title: "Derive-Secret",
		detail: "handshake traffic key · 방향별 2개",
	},
	{
		t: T.appKey,
		tone: "cyan",
		title: "Derive-Secret",
		detail: "application traffic key · 방향별 2개",
	},
	sent(M1.ee, "handshake key 로 암호화"),
	sent(M1.cert, "example.com ← 중간 CA(Certificate\u00a0Authority) ← root CA"),
	sent(M1.cv, "서명: ClientHello … Certificate"),
	sent(M1.sfin, "HMAC: ClientHello … CertificateVerify"),
	{
		t: AUTH_AT,
		tone: "good",
		title: "server 인증",
		detail: "체인 ✓ · 서명 ✓ · HMAC ✓",
	},
	sent(M1.cfin, "client 의 HMAC"),
	sent(M1.app, "application key 로 암호화 · 왕복 1번", "good"),
	{
		t: T.rtt12 + 1.6,
		tone: "bad",
		title: "TLS 1.2",
		detail: "data 까지 왕복 2번 (RFC 5246)",
	},
	sent(M2.nst, "resumption secret + nonce → PSK"),
	sent(M2.ch2, "평문 · pre_shared_key 로 PSK 제시"),
	sent(M2.sh2, "평문 · pre_shared_key 로 고른 PSK"),
	sent(M2.sfin2, "인증서 · 서명 없음 · PSK 로 인증", "good"),
	// 0-RTT 의 둘째 진행: ClientHello 와 early data 가 같은 flight 다 (되풀이되는 나머지 메시지는 적지 않는다)
	{
		t: M2.early.at,
		tone: "yellow",
		title: `→ ${wireName(M2.ch2)} + ${wireName(M2.early)}`,
		detail: "0-RTT · 같은 flight · early key",
	},
	{
		t: M2.replay.at,
		tone: "bad",
		title: "replay",
		detail: "복사한 첫 flight 가 다시 닿는다",
	},
	{
		t: S.recap + 0.9,
		tone: "good",
		title: "Done",
		detail: "TLS 1.3 · 1-RTT · server 인증 ✓",
	},
].sort((a, b) => a.t - b.t);

// ───────── 하단 상태 줄 ─────────
// data 까지 왕복: application data 가 떠나기까지 길을 오간 횟수 (첫 접속 1, PSK 재접속 1, 0-RTT 는 0).
// 지금 보낸 것: 길 위를 마지막으로 지난 메시지의 보호 방식. 0-RTT 의 둘째 진행(ZERO_AT 부터)은 새 접속이므로
// 그 뒤에 보낸 것만 센다. 같은 시각에 떠난 것은 뒤 줄이 이긴다 (ClientHello 와 함께 떠난 early data)
const lastSent = (t) => {
	let last = null;
	let lastAt = t >= ZERO_AT ? ZERO_AT : Number.NEGATIVE_INFINITY;
	for (const m of [...FLOW1, ...FLOW2]) {
		const at = sendOf(m, t).at;
		if (t >= at && at >= lastAt) {
			last = m;
			lastAt = at;
		}
	}
	return last;
};
const GUARD_STATUS = {
	plain: { value: "평문", tone: "blue" },
	hs: { value: "handshake key", tone: "cyan" },
	app: { value: "application key", tone: "good" },
	early: { value: "early key", tone: "warn" },
	copy: { value: "복사본 (replay)", tone: "bad" },
};
const sendTimes = [...FLOW1, ...FLOW2]
	.flatMap((m) => (m.again ? [m.at, m.again.at] : [m.at]))
	.sort((a, b) => a - b);
// 끝 화면(정리)의 상태 줄: 인증서로 인증한 첫 접속의 결과
const DONE_STATUS = [
	{ label: "연결", value: "TLS 1.3" },
	{ label: "data 까지 왕복", value: "1", tone: "good" },
	{ label: "지금 보낸 것", ...GUARD_STATUS.app },
	{ label: "server 인증", value: "인증서 · 서명 ✓", tone: "good" },
];

export function statusAt(t) {
	if (t >= S.recap) return DONE_STATUS;
	// 재접속은 PSK 를 실은 ClientHello 가 떠날 때 시작한다 (그 앞의 NewSessionTicket 은 첫 접속의 끝이다)
	const second = t >= M2.ch2.at;
	// 0-RTT 는 재접속을 처음부터 다시 보인다. 그 구간의 값은 둘째 진행의 것이다
	const zero = t >= ZERO_AT;
	const m = lastSent(t);
	const guard =
		t < S.key ? GUARD_STATUS.plain : m ? GUARD_STATUS[m.guard] : null;
	let trips = { value: "-" };
	if (zero) {
		if (t >= M2.early.at) trips = { value: "0", tone: "warn" };
	} else if (second) {
		if (t >= M2.cfin2.at) trips = { value: "1", tone: "good" };
	} else if (t >= M1.app.at) trips = { value: "1", tone: "good" };
	const auth = second
		? t >= sendOf(M2.sfin2, t).okAt
			? { value: "PSK ✓", tone: "good" }
			: { value: "-" }
		: t >= AUTH_AT
			? { value: "인증서 · 서명 ✓", tone: "good" }
			: { value: "-" };
	return [
		{
			label: "연결",
			value:
				t < S.key ? "TLS 없음" : second ? "TLS 1.3 재접속" : "TLS 1.3 첫 접속",
		},
		{
			label: "data 까지 왕복",
			...trips,
			changedAt: [M1.app.at, M2.cfin2.at, M2.early.at],
		},
		{
			label: "지금 보낸 것",
			value: guard ? guard.value : "-",
			tone: guard ? guard.tone : undefined,
			changedAt: sendTimes,
		},
		{
			label: "server 인증",
			...auth,
			changedAt: [AUTH_AT, M2.sfin2.okAt, M2.sfin2.again.okAt],
		},
	];
}
