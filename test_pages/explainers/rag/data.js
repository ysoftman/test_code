/*
 * RAG 편의 시나리오 데이터와 계산.
 *
 * 문서는 가상의 팀 핸드북이다. embedding 은 실제 모델 출력이 아니라 설명용으로
 * 손으로 정한 8차원 예시 벡터이고, 화면의 유사도 점수와 순위는 모두 이 벡터로
 * 실제 cosine similarity 를 계산한 값이다.
 */

export const DOC_NAME = "team-handbook.md";

// 질문의 답이 문서 가운데(#3~#5)에 있어야 "검색해서 찾아온다" 가 보인다.
// vec 차원의 뜻 (설명용): 배포, 요일·시각, 규칙·금지, 긴급·장애, 회의·협업, 사람·HR, 코드·리뷰, 기타
export const CHUNKS = [
	{
		id: 1,
		text: "휴가는 2주 전에 캘린더에 올린다.",
		vec: [-0.1, 0.3, 0.2, -0.05, 0.25, 0.85, -0.1, 0.2],
		angle: 290,
	},
	{
		id: 2,
		text: "PR(Pull Request) 은 리뷰어 승인 후 머지한다.",
		vec: [0.25, -0.1, 0.35, 0, 0.2, 0.05, 0.85, 0.1],
		angle: 100,
	},
	{
		id: 3,
		text: "정규 배포는 월~목 10~16시에 한다.",
		vec: [0.8, 0.55, 0.3, -0.05, 0.05, -0.05, 0.1, 0.05],
		angle: 200,
	},
	{
		id: 4,
		text: "금요일·휴일 전날엔 배포하지 않는다.",
		vec: [0.7, 0.6, 0.65, 0.05, 0, 0.05, 0, 0.1],
		angle: 330,
	},
	{
		id: 5,
		text: "hotfix 는 온콜 승인 후 언제든 배포.",
		vec: [0.75, 0.1, 0.2, 0.7, 0.05, 0.05, 0.1, 0.05],
		angle: 25,
	},
	{
		id: 6,
		text: "주간 회의는 화요일 오전 10시다.",
		vec: [-0.05, 0.75, 0.05, -0.1, 0.8, 0.15, 0, 0.05],
		angle: 155,
	},
	{
		id: 7,
		text: "장애는 #incident 에 먼저 알린다.",
		vec: [0.15, 0.05, 0.25, 0.85, 0.3, 0.05, 0.05, 0.15],
		angle: 55,
	},
	{
		id: 8,
		text: "신입은 첫 주에 개발 환경을 만든다.",
		vec: [0.05, 0.25, 0.1, -0.1, 0.2, 0.8, 0.3, 0.15],
		angle: 235,
	},
];

export const QUESTION = {
	text: "금요일 오후에 배포해도 돼?",
	vec: [0.6, 0.62, 0.5, 0.18, 0.2, -0.12, -0.1, 0.3],
};

export const TOP_K = 3;

export function cosine(a, b) {
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		na += a[i] * a[i];
		nb += b[i] * b[i];
	}
	return dot / Math.sqrt(na * nb);
}

// 점수 내림차순 순위. 같은 점수면 id 순 (결정적).
export function rankChunks() {
	return CHUNKS.map((c) => ({ id: c.id, score: cosine(QUESTION.vec, c.vec) }))
		.sort((a, b) => b.score - a.score || a.id - b.id)
		.map((r, i) => ({ ...r, rank: i + 1, picked: i < TOP_K }));
}

/*
 * 2차원 그림 좌표. 질문 점에서의 거리를 (1 - 유사도) 에 비례하게 두어,
 * 그림에서 가까운 순서가 실제 cosine 순위와 항상 같게 만든다. 방향(angle)은
 * 비슷한 주제끼리 모여 보이도록 손으로 정했다. 단위는 평면 높이 비율.
 */
export const PLANE_RADIUS = { base: 0.07, scale: 0.5 };

export function planeOffset(chunk, score) {
	const r = PLANE_RADIUS.base + PLANE_RADIUS.scale * (1 - score);
	const a = (chunk.angle * Math.PI) / 180;
	return { dx: r * Math.cos(a), dy: r * Math.sin(a) };
}

// 설명용 숫자 표시: 앞 세 값만 보이고 나머지는 생략 기호.
export function vecPreview(vec) {
	return `[${vec
		.slice(0, 3)
		.map((v) => v.toFixed(2))
		.join(", ")}, …]`;
}

// LLM 출력 토큰 (설명용 분할). cite 는 근거 chunk id, "\n" 으로 시작하면 줄을 바꾼다.
export const ANSWER_TOKENS = [
	"안",
	" 됩니다",
	".",
	" 금요일",
	"에는",
	" 배포",
	"하지",
	" 않습니다",
	{ cite: 4 },
	".",
	"\n정규",
	" 배포",
	"는",
	" 월~목",
	" 10~16",
	"시에",
	" 합니다",
	{ cite: 3 },
	".",
	"\n급한",
	" 수정",
	"이라면",
	" 온콜",
	" 승인",
	" 후",
	" hotfix",
	" 로",
	" 배포",
	"할",
	" 수",
	" 있습니다",
	{ cite: 5 },
	".",
];
