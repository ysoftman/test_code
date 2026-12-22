// explainers 스테이지 작성 도구.
// 모든 편이 같은 틀, 같은 여백, 같은 움직임을 갖도록 공통 부품을 여기 둔다.
// 부품의 update 는 t 와 인자만으로 결과가 정해진다. 이전 호출에 기대는 상태를 두지 않고,
// 값 캐시는 "지금 DOM 에 실제로 들어 있는 값" 만 기억해서 호출 순서가 결과를 바꾸지 못하게 한다.

// theme.css 의 --xk-stage-width / --xk-stage-height 와 같아야 한다 (명세 5절 고정값)
export const STAGE = { width: 1920, height: 1080, fps: 30 };

// 공통 효과음 id (계약 15절). 파일은 kit/sfx/<id>.webm · .mp3 이다. step 은 플레이어가 단계 경계에서
// 스스로 내고, 편의 cues 에는 나머지 다섯 개만 쓴다
export const SFX_IDS = Object.freeze([
	"step",
	"tick",
	"pop",
	"move",
	"ok",
	"err",
]);

// ───────────────────────── theme ─────────────────────────

const COLOR_KEYS = [
	"bg",
	"fg",
	"dim",
	"faint",
	"line",
	"lineStrong",
	"surface",
	"accent",
	"red",
	"orange",
	"yellow",
	"green",
	"cyan",
	"blue",
	"indigo",
	"violet",
	"pink",
];
const SIZE_KEYS = ["title", "caption", "body", "small"];
const MOTION_KEYS = [
	"enter",
	"exit",
	"move",
	"stagger",
	"type",
	"rise",
	"pulse",
	"flash",
];

const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// theme.css 가 문서에 적용됐는지. WebKit 은 stylesheet(<link> 와 그 @import)를 다 받기 전에 module 을
// 실행하므로, 그 사이에 읽으면 값이 전부 비어 있다
const themeApplied = () =>
	getComputedStyle(document.documentElement)
		.getPropertyValue("--xk-bg")
		.trim() !== "";
// 문서의 stylesheet 가 모두 받아졌는지. theme.css 만이 아니라 player.css · stage.css 도 적용된 뒤에
// 스테이지를 만들어야, 만들면서 재는 크기(로그 높이 등)가 실제 화면과 같다
const documentLoaded = () => document.readyState === "complete";

// 스타일이 준비될 때까지 기다린다: 문서의 stylesheet 를 다 받고 theme.css 가 적용되면 true.
// timeout(ms) 이 지나면 theme 이 적용됐으면 true(받지 못한 다른 자원은 기다리지 않는다), 아니면 false.
// 플레이어(mountPlayer)는 createStage 를 부르기 전에, loadFonts 는 글꼴을 받기 전에 이것을 기다린다.
// 가려진 탭에서도 멈추지 않도록 rAF 대신 짧은 setTimeout 으로 확인한다
export function themeReady({ timeout = 5000 } = {}) {
	if (documentLoaded() && themeApplied()) return Promise.resolve(true);
	const t0 = performance.now();
	return new Promise((resolve) => {
		const check = () => {
			const late = performance.now() - t0 >= timeout;
			if (themeApplied() && (documentLoaded() || late)) resolve(true);
			else if (late) resolve(false);
			else setTimeout(check, 16);
		};
		check();
	});
}

// quiet: theme.css 가 아직 적용되지 않았을 때 경고하지 않는다 (kit 내부에서 다시 읽을 때)
export function readTheme({ quiet = false } = {}) {
	const style = getComputedStyle(document.documentElement);
	const read = (name) => style.getPropertyValue(`--xk-${name}`).trim();
	if (!read("bg") && !quiet) {
		console.warn("kit/theme.css 가 로드되지 않아 디자인 값을 읽지 못했다");
	}
	const color = {};
	for (const key of COLOR_KEYS) color[key] = read(kebab(key));
	const size = {};
	for (const key of SIZE_KEYS)
		size[key] = Number.parseFloat(read(`size-${key}`));
	const motion = {};
	for (const key of MOTION_KEYS) {
		motion[key] = Number.parseFloat(read(`motion-${key}`));
	}
	const num = (name) => Number.parseFloat(read(name));
	return {
		color,
		font: { mono: read("font-mono") },
		size,
		motion,
		// sm / md / lg 는 스테이지 px. k 는 --xk-glow 배율 (0 이면 glow 전부 끔)
		glow: {
			k: num("glow"),
			sm: num("glow-sm"),
			md: num("glow-md"),
			lg: num("glow-lg"),
			alpha: num("glow-alpha"),
			markAlpha: num("mark-alpha"),
			core: num("glow-core"),
		},
		radius: num("radius"),
		radiusSm: num("radius-sm"),
		// 스테이지 px. canvas 에 상자를 그리거나 상자 크기를 JS 로 계산할 때 쓴다
		space: {
			gap: num("gap"),
			border: num("border"),
			panePad: num("pane-pad"),
			boxPadX: num("box-pad-x"),
			boxPadY: num("box-pad-y"),
			// 좁은 칸의 좌우 여백 (theme.css 의 --xk-box-pad-tight-x). 굵은 테두리 상자는 box.grow 를 뺀다
			boxPadTightX: num("box-pad-tight-x"),
		},
		leading: num("leading"),
		leadingCode: num("leading-code"),
		// 요소 상자 (kit/README.md "박스"). border · grow 는 스테이지 px, dim · fillAlpha 는 0..1.
		// grow 는 얇은 선(space.border)보다 굵어진 만큼이다 (theme.css 의 --xk-box-grow)
		box: {
			border: num("box-border"),
			dim: num("box-dim"),
			fillAlpha: num("box-fill-alpha"),
			grow: num("box-border") - num("border"),
		},
	};
}

// 부품 안에서 쓰는 디자인 값. 처음 쓸 때 한 번 읽어 둔다. theme.css 가 아직 적용되지 않아 빈 값이면
// 캐시하지 않고 다음에 다시 읽는다 (빈 값을 붙잡으면 그 페이지에서는 끝까지 glow · 모션이 0 이 된다)
let cachedTheme = null;
const theme = () => {
	if (cachedTheme) return cachedTheme;
	const value = readTheme({ quiet: true });
	if (value.color.bg) cachedTheme = value;
	return value;
};

// ───────────────────────── 시간 도구 ─────────────────────────

export const ease = {
	linear: (x) => x,
	inCubic: (x) => x * x * x,
	outCubic: (x) => 1 - (1 - x) ** 3,
	inOutCubic: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
	outBack: (x) => {
		const c1 = 1.70158;
		const c3 = c1 + 1;
		return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
	},
	outExpo: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
};

export function clamp(v, lo, hi) {
	return Math.min(hi, Math.max(lo, v));
}

export function lerp(a, b, p) {
	return a + (b - a) * p;
}

export function progress(t, start, end) {
	if (end <= start) return t >= start ? 1 : 0;
	return clamp((t - start) / (end - start), 0, 1);
}

export function tween(t, start, duration, easeFn = ease.outCubic) {
	return easeFn(progress(t, start, start + duration));
}

// t 가 속한 단계. steps 는 start 순으로 빈틈없이 이어진다고 본다
export function stepAt(steps, t) {
	let index = 0;
	for (let i = 0; i < steps.length; i++) {
		if (t >= steps[i].start) index = i;
	}
	const step = steps[index];
	return {
		index,
		step,
		local: step ? t - step.start : 0,
		p: step ? progress(t, step.start, step.end) : 0,
	};
}

// 등장 · 퇴장을 모든 편이 같은 곡선과 거리로 하게 한다.
// start 에서 아래(rise px)에서 올라오며 나타나고, end 가 있으면 end 직전에 살짝 위로 가며 사라진다
export function appear(t, start, end = Number.POSITIVE_INFINITY) {
	const { enter, exit, rise } = theme().motion;
	const p = tween(t, start, enter, ease.outCubic);
	const q = Number.isFinite(end) ? tween(t, end - exit, exit, ease.inCubic) : 0;
	const visible = t >= start && t < end;
	return {
		visible,
		opacity: visible ? p * (1 - q) : 0,
		y: visible ? (1 - p) * rise - q * rise * 0.5 : 0,
	};
}

// appear 결과를 요소에 그대로 넣는다. 보이지 않을 때는 visibility 로 숨겨 레이아웃은 유지한다.
// visible 대신 inherit 을 쓴다. 부모가 숨겨져 있으면 자식도 같이 숨어야 하기 때문이다
export function applyAppear(el, t, start, end) {
	const a = appear(t, start, end);
	put(el, "visibility", a.visible ? "inherit" : "hidden");
	put(el, "opacity", fmt(a.opacity));
	put(el, "transform", `translateY(${fmt(a.y)}px)`);
	return a;
}

// `█░` 블록 진행 막대 문자열
export function blockBar(p, cells = 20) {
	const filled = Math.floor(clamp(p, 0, 1) * cells + 1e-9);
	return { filled: "█".repeat(filled), empty: "░".repeat(cells - filled) };
}

// ───────────────────────── 자막 읽기 시간 ─────────────────────────
// 자막 노출 구간(시작부터 다음 자막 시작까지)은 `공백 뺀 글자 수 / 12 + 0.75` 초 이상이어야 한다.
// 편의 타임라인 상수는 그대로 두고, 모자란 자막 구간만 천천히 재생해 맞춘다

// html 자막에서 화면에 보이는 글자 수 (태그 · 공백 제외, 엔티티는 한 글자)
export function captionChars(html) {
	return html
		.replace(/<[^>]*>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi, "x")
		.replace(/\s/g, "").length;
}

// 읽기 시간이 모자란 자막 구간과 모자란 만큼의 초. captions: [{ start, end, html }] (원래 타임라인).
// duration 을 주면 마지막 자막의 노출이 duration 에서 끝난다고 본다 (end 가 duration 보다 뒤인 편이 있다).
// 1ms 이하 차이는 무시한다
export function readingStretch(captions, duration = Number.POSITIVE_INFINITY) {
	const out = [];
	captions.forEach((c, i) => {
		const until = Math.min(
			i + 1 < captions.length ? captions[i + 1].start : c.end,
			duration,
		);
		const add = captionChars(c.html) / 12 + 0.75 - (until - c.start);
		if (add > 0.001) out.push({ from: c.start, to: until, add });
	});
	return out;
}

// stage 의 시간 일부를 늘인다. stretches: [{ from, to, add }] (원래 타임라인의 초). [from, to] 구간을
// (to − from + add) 초 동안 고르게 천천히 재생한다. createStage 가 돌려줄 값을 감싸며, 편 안의 seek · 자막 ·
// 타임라인 상수는 원래 시각 그대로 쓴다. duration · steps(start · end · poster) · cues 는 늘인 시각으로 옮긴다.
// 화면 틀의 진행률(%)은 편 안의 원래 시각 기준이라, 늘인 구간에서는 플레이어 진행 막대와 조금 다를 수 있다
export function stretchTime(stage, stretches = []) {
	const segs = stretches
		.filter((s) => s.add > 0 && s.to > s.from)
		.sort((a, b) => a.from - b.from);
	if (!segs.length) return stage;
	for (let i = 1; i < segs.length; i++) {
		if (segs[i].from < segs[i - 1].to) {
			throw new Error(`stretchTime: 구간이 겹친다 (${segs[i].from})`);
		}
	}
	// 원래 시각 u → 늘인 시각
	const toPlay = (u) => {
		let shift = 0;
		for (const s of segs) {
			if (u <= s.from) break;
			if (u >= s.to) {
				shift += s.add;
				continue;
			}
			return u + shift + (s.add * (u - s.from)) / (s.to - s.from);
		}
		return u + shift;
	};
	// 늘인 시각 t → 원래 시각
	const toStage = (t) => {
		let shift = 0;
		for (const s of segs) {
			const a = s.from + shift;
			const b = s.to + shift + s.add;
			if (t <= a) break;
			if (t >= b) {
				shift += s.add;
				continue;
			}
			return s.from + ((t - a) * (s.to - s.from)) / (b - a);
		}
		return t - shift;
	};
	return {
		...stage,
		duration: toPlay(stage.duration),
		steps: stage.steps.map((s) => ({
			...s,
			start: toPlay(s.start),
			end: toPlay(s.end),
			...(Number.isFinite(s.poster) ? { poster: toPlay(s.poster) } : {}),
		})),
		...(stage.cues
			? { cues: stage.cues.map((c) => ({ ...c, t: toPlay(c.t) })) }
			: {}),
		seek: (t) => stage.seek(toStage(t)),
	};
}

// ───────────────────────── glow ─────────────────────────
// 강조색 · 의미색을 쓰는 요소만 빛나게 한다 (명세 2-1절). 세기 k 는 평소 1 이고, pulse 로 그 아래를 오가며,
// flash 순간에만 1 을 넘는다 (최대 2). theme.css 의 --xk-glow 가 0 이면 모든 glow 가 꺼진다.
// 전부 t 의 함수라 seek 경로와 상관없다

// 숨 쉬듯 0 → 1 → 0 을 오간다. t=0 에서 0 이므로 "지금" 이 된 시각을 빼서 부르면 그때부터 밝아진다
export function pulse(t, period = theme().motion.pulse) {
	if (!(period > 0)) return 0;
	return 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period);
}

// at 시각에 1 로 튀었다가 duration 동안 0 으로 돌아온다 (ease.outCubic). at 이 없거나 지난 뒤면 0.
// at 에 시각 배열을 주면 그중 가장 센 값을 쓴다 (값이 여러 번 바뀌는 요소)
export function flash(t, at, duration = theme().motion.flash) {
	if (Array.isArray(at)) {
		let v = 0;
		for (const a of at) v = Math.max(v, flash(t, a, duration));
		return v;
	}
	if (!Number.isFinite(at) || !(duration > 0)) return 0;
	if (t < at || t >= at + duration) return 0;
	return 1 - ease.outCubic((t - at) / duration);
}

const GLOW_MAX_K = 2;

// ───────────────────────── 색 ─────────────────────────
// 모든 편이 같이 쓰는 색 도구. 편마다 색 유틸을 따로 두지 않는다 (명세 11절).
// 색 인자에는 CSS 색(#rgb · #rrggbb · #rrggbbaa, rgb() · rgba(), hsl(), color-mix(), color(), oklch() 등)과
// theme 색 이름(accent, fg, dim, faint, line, lineStrong, green, ..., tone 이름 good · bad · warn)을 쓸 수 있다.
// red · green 처럼 CSS 색 이름과 겹치는 이름은 theme 색이 이긴다

const TONE_COLOR = { good: "green", bad: "red", warn: "yellow" };
const resolveColor = (color) =>
	theme().color[TONE_COLOR[color] ?? color] || String(color).trim();

const colorCache = new Map();
let colorCtx = null;
const round3 = (x) => Math.round(x * 1000) / 1000;

// 빠른 길: #hex, rgb() · rgba(), color(srgb ...) 는 바로 읽는다
function parseSimple(s) {
	const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
	if (hex) {
		let h = hex[1];
		if (h.length <= 4) h = [...h].map((c) => c + c).join("");
		const v = (i) => Number.parseInt(h.slice(i, i + 2), 16);
		return {
			r: v(0),
			g: v(2),
			b: v(4),
			a: h.length === 8 ? round3(v(6) / 255) : 1,
		};
	}
	const fn = /^(rgba?|color)\(\s*(srgb\s+)?([^)]+)\)$/i.exec(s);
	if (!fn || (fn[1].toLowerCase() === "color") !== Boolean(fn[2])) return null;
	const parts = fn[3].split(/[\s,/]+/).filter(Boolean);
	if (parts.length < 3 || parts.length > 4) return null;
	const num = (p, scale) =>
		p.endsWith("%")
			? (Number.parseFloat(p) / 100) * scale
			: Number.parseFloat(p) * (fn[2] ? scale : 1);
	const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255));
	const a =
		parts[3] == null
			? 1
			: parts[3].endsWith("%")
				? Number.parseFloat(parts[3]) / 100
				: Number.parseFloat(parts[3]);
	if (![r, g, b, a].every(Number.isFinite)) return null;
	return {
		r: round3(r),
		g: round3(g),
		b: round3(b),
		a: round3(clamp(a, 0, 1)),
	};
}

// 그 밖의 형식은 canvas 로 정규화한다. fillStyle 이 rgb 로 읽히면 그 값을, 아니면(oklch, color-mix 등)
// 1×1 픽셀에 칠해 읽는다. 브라우저가 받지 않는 색이면 null
function parseByCanvas(s) {
	if (!colorCtx) {
		const canvas =
			typeof OffscreenCanvas === "function"
				? new OffscreenCanvas(1, 1)
				: Object.assign(document.createElement("canvas"), {
						width: 1,
						height: 1,
					});
		colorCtx = canvas.getContext("2d", { willReadFrequently: true });
	}
	const ctx = colorCtx;
	// 받지 않는 색이면 fillStyle 이 바뀌지 않는다. 서로 다른 두 기준값으로 시작해 둘 다 바뀌는지 본다
	ctx.fillStyle = "#000000";
	ctx.fillStyle = s;
	const first = ctx.fillStyle;
	ctx.fillStyle = "#ffffff";
	ctx.fillStyle = s;
	if (first !== ctx.fillStyle) return null;
	const simple = parseSimple(first);
	if (simple) return simple;
	ctx.globalCompositeOperation = "copy";
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
	ctx.globalCompositeOperation = "source-over";
	return { r, g, b, a: round3(a / 255) };
}

// CSS 색 → { r, g, b (0..255), a (0..1) }. 읽을 수 없는 색(var(), currentColor, 틀린 값)은 null.
// 결과는 캐시한다 (읽지 못한 것은 캐시하지 않는다: theme 이 늦게 적용되는 브라우저 대비)
export function parseColor(color) {
	if (color == null) return null;
	const s = resolveColor(color);
	const hit = colorCache.get(s);
	if (hit) return hit;
	if (/var\(|currentcolor|inherit|initial|unset/i.test(s)) return null;
	const c = parseSimple(s) ?? parseByCanvas(s);
	if (!c) return null;
	const frozen = Object.freeze(c);
	colorCache.set(s, frozen);
	return frozen;
}

const rgbaString = ({ r, g, b, a }) => {
	const [R, G, B] = [r, g, b].map((v) => Math.round(clamp(v, 0, 255)));
	return a >= 1
		? `rgb(${R}, ${G}, ${B})`
		: `rgba(${R}, ${G}, ${B}, ${fmt(clamp(a, 0, 1))})`;
};

// 색의 불투명도에 alpha 를 곱한 색 문자열 (rgb() · rgba()). 읽을 수 없는 색(var(), currentColor)은 DOM 에서만
// 쓸 수 있는 color-mix 문자열로 돌려준다
export function alphaColor(color, alpha) {
	const a = clamp(Number(alpha) || 0, 0, 1);
	const c = parseColor(color);
	if (c) return rgbaString({ ...c, a: c.a * a });
	return `color-mix(in srgb, ${resolveColor(color)} ${fmt(a * 100)}%, transparent)`;
}

// a → b 를 u(0..1) 만큼 섞은 색. sRGB 에서 보간하고, 불투명도가 다르면 CSS color-mix 처럼 불투명도를 곱한
// 값으로 섞는다 (투명 쪽으로 섞을 때 색이 어두워지지 않게). rgb() · rgba() 문자열을 돌려준다.
// 읽을 수 없는 색이 끼면 DOM 에서만 쓸 수 있는 color-mix 문자열을 돌려준다
export function mixColor(a, b, u) {
	const p = clamp(Number(u) || 0, 0, 1);
	const ca = parseColor(a);
	const cb = parseColor(b);
	if (!ca || !cb) {
		return `color-mix(in srgb, ${resolveColor(a)}, ${resolveColor(b)} ${fmt(p * 100)}%)`;
	}
	const alpha = ca.a + (cb.a - ca.a) * p;
	if (alpha <= 0) return "rgba(0, 0, 0, 0)";
	const ch = (k) => (ca[k] * ca.a * (1 - p) + cb[k] * cb.a * p) / alpha;
	return rgbaString({ r: ch("r"), g: ch("g"), b: ch("b"), a: alpha });
}

// WCAG 상대 휘도 (0..1). 불투명한 색만 받는다
function luminance(color) {
	const { r, g, b } = parseColor(color);
	const [R, G, B] = [r, g, b].map((v) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

// 두 글자색 가운데 바탕색과 WCAG 대비가 큰 쪽. 값에 따라 밝기가 바뀌는 칸의 글자색을 고를 때 쓴다.
// 칸마다 부르지 말고 createStage 때 밝기 단계별로 한 번 계산해 둔다
export function inkFor(fill, a, b) {
	const L = luminance(fill);
	const contrast = (ink) => {
		const l = luminance(ink);
		return (Math.max(l, L) + 0.05) / (Math.min(l, L) + 0.05);
	};
	return contrast(a) >= contrast(b) ? a : b;
}

// ───────────────────────── glow 세기 ─────────────────────────

function glowParams(size, k) {
	const g = theme().glow;
	const base = typeof size === "number" ? size : (g[size] ?? g.sm);
	const scale = Number.isFinite(g.k) ? Math.max(0, g.k) : 0;
	const e = scale * clamp(Number(k) || 0, 0, GLOW_MAX_K);
	const alpha = Number.isFinite(g.alpha) ? Math.min(1, g.alpha * e) : 0;
	const core = Number.isFinite(g.core) ? g.core : 0;
	return { blur: Number.isFinite(base) ? base * e : 0, alpha, core };
}

// CSS text-shadow · box-shadow 에 그대로 넣는 문자열. 두 겹이다: 크기만큼 번지는 겹과, 그 --xk-glow-core
// 비율만큼만 번지는 좁고 진한 겹 (글자처럼 얇은 것도 빛이 보이게). 쉼표로 다른 그림자와 이어도 된다.
// filter: drop-shadow() 는 한 겹만 받으므로 그때는 glowFilter 를 쓴다.
// size: "sm" | "md" | "lg" 또는 스테이지 px. k: 세기 (평소 1, pulse 와 곱하고 flash 를 더한다. 0..2)
// glow 가 꺼졌을 때도 쉼표 목록 안에서 유효하도록 "none" 대신 투명한 그림자를 돌려준다
export function glowShadow(color, size = "sm", k = 1) {
	const { blur, alpha, core } = glowParams(size, k);
	if (blur <= 0 || alpha <= 0) return "0 0 0 transparent";
	const c = alphaColor(color, alpha);
	return `0 0 ${fmt(blur * core)}px ${c}, 0 0 ${fmt(blur)}px ${c}`;
}

// CSS filter 값. 글자 · 상자 모양이 아니라 그려진 모양 그대로(svg, 투명한 부분이 있는 요소) 빛나게 할 때 쓴다.
// filter 는 그 요소의 다른 filter 를 덮어쓰므로, 이미 filter 가 있으면 공백으로 이어 붙인다
export function glowFilter(color, size = "sm", k = 1) {
	const { blur, alpha } = glowParams(size, k);
	if (blur <= 0 || alpha <= 0) return "none";
	return `drop-shadow(0 0 ${fmt(blur)}px ${alphaColor(color, alpha)})`;
}

// canvas 에 glow 를 건다. draw() 안에서 그린 것만 빛나고, 끝나면 그림자 설정을 원래대로 돌린다.
// shadowBlur 는 canvas 변환(pixelRatio)의 영향을 받지 않으므로 변환 배율을 곱해 DOM 의 glow 와 같은 크기로 맞춘다.
// shadowBlur 는 비싸다. 강조 요소(수십 개 이하)에만 쓰고 많은 선 · 점에는 쓰지 않는다.
// 작은 점 · 얇은 선 · 안에 값이 든 상자처럼 shadowBlur 한 겹으로 부족하거나 안쪽을 가리면 안 될 때는 drawHalo 를 쓴다
export function withGlow(ctx, color, size = "sm", k = 1, draw) {
	if (typeof k === "function") return withGlow(ctx, color, size, 1, k);
	const { blur, alpha } = glowParams(size, k);
	const c = parseColor(color);
	if (blur <= 0 || alpha <= 0 || !c) return draw();
	const prev = [
		ctx.shadowColor,
		ctx.shadowBlur,
		ctx.shadowOffsetX,
		ctx.shadowOffsetY,
	];
	const m = ctx.getTransform();
	ctx.shadowColor = rgbaString({ ...c, a: c.a * alpha });
	ctx.shadowBlur = blur * (Math.hypot(m.a, m.b) || 1);
	ctx.shadowOffsetX = 0;
	ctx.shadowOffsetY = 0;
	try {
		return draw();
	} finally {
		[ctx.shadowColor, ctx.shadowBlur, ctx.shadowOffsetX, ctx.shadowOffsetY] =
			prev;
	}
}

// ───────────────────────── canvas 바깥 빛 ─────────────────────────

// 도형을 이만큼 옆(화면 밖)에 그리고 그림자만 제자리로 돌려 빛만 남긴다. clip 영역은 그보다 넓게 잡는다
const HALO_SHIFT = 4000;
const HALO_FAR = 16000;

// grow: 도형을 사방으로 이만큼 넓힌(음수면 좁힌) 모양을 그린다. rect 는 모서리 반경도 같이 늘어 둘레와의 거리가 어디서나 grow 다
function tracePath(ctx, shape, dx = 0, grow = 0) {
	if (shape.type === "rect") {
		const w = Math.max(0, shape.w + 2 * grow);
		const h = Math.max(0, shape.h + 2 * grow);
		const x = shape.x - grow;
		const y = shape.y - grow;
		const r = clamp((Number(shape.r) || 0) + grow, 0, Math.min(w, h) / 2);
		const X = x + dx;
		if (r <= 0) {
			ctx.rect(X, y, w, h);
			return;
		}
		ctx.moveTo(X + r, y);
		ctx.arcTo(X + w, y, X + w, y + h, r);
		ctx.arcTo(X + w, y + h, X, y + h, r);
		ctx.arcTo(X, y + h, X, y, r);
		ctx.arcTo(X, y, X + w, y, r);
		ctx.closePath();
	} else if (shape.type === "circle") {
		const r = Math.max(0, shape.r + grow);
		ctx.moveTo(shape.cx + dx + r, shape.cy);
		ctx.arc(shape.cx + dx, shape.cy, r, 0, Math.PI * 2);
		ctx.closePath();
	} else if (shape.type === "line") {
		shape.points.forEach((p, i) => {
			const [px, py] = Array.isArray(p) ? p : [p.x, p.y];
			if (i === 0) ctx.moveTo(px + dx, py);
			else ctx.lineTo(px + dx, py);
		});
	}
}

// canvas 도형의 바깥으로만 번지는 빛 (DOM 의 box-shadow 처럼). 빛만 그리고 도형 자체는 그리지 않는다.
// rect · circle 은 안쪽을 비우므로, 빛을 먼저 그리고 도형과 값을 나중에 그려도, 거꾸로 해도 안쪽이 물들지 않는다.
// line 은 선 둘레 전체가 빛난다 (선 자체는 그 위에 그린다).
//   shape: { type: "rect", x, y, w, h, r? } | { type: "circle", cx, cy, r } | { type: "line", points: [[x, y], ...], width, cap? }
//   layers: 같은 빛을 몇 번 겹칠지 (작거나 얇은 "지금" 요소를 더 진하게). 한 번은 glowShadow 와 같은 두 겹이다.
//   grow: 빛을 내는 도형만 사방으로 이만큼(px, 도형과 같은 좌표) 넓힌다. 안쪽을 비우는 clip 은 원래 도형 그대로라
//     도형 가장자리부터 grow 까지는 빛이 거의 꽉 찬 띠가 되고, 그 바깥으로 번진다. 겹(layers)을 늘리지 않고 작은 점 ·
//     얇은 상자의 빛을 진하게 할 때 쓴다 (shadowBlur 횟수가 그대로라 비용이 늘지 않는다). line 은 선 폭이 2 × grow 만큼 는다.
// 크기 · 불투명도는 withGlow 와 같은 토큰을 따르고, --xk-glow 가 0 이면 아무것도 그리지 않는다.
// 기법: 도형을 화면 밖(HALO_SHIFT)에 그리고 shadowOffset 으로 그림자만 제자리에 돌린다. 안쪽은 evenodd clip 으로
// 비운다. 도형이 clip 밖에 있으면 그림자를 그리지 않는 WebKit 에서도 같은 결과가 나온다
export function drawHalo(
	ctx,
	color,
	size = "md",
	k = 1,
	shape,
	{ layers = 1, grow = 0 } = {},
) {
	if (!shape) return;
	const { blur, alpha, core } = glowParams(size, k);
	const c = parseColor(color);
	const times = Math.max(0, Math.round(Number(layers) || 0));
	const g = Number(grow) || 0;
	if (blur <= 0 || alpha <= 0 || !c || times === 0) return;
	const m = ctx.getTransform();
	const scale = Math.hypot(m.a, m.b) || 1;
	const isLine = shape.type === "line";
	ctx.save();
	if (!isLine) {
		ctx.beginPath();
		ctx.rect(-HALO_FAR, -HALO_FAR, 2 * HALO_FAR, 2 * HALO_FAR);
		tracePath(ctx, shape);
		ctx.clip("evenodd");
	}
	// 빛의 세기는 호출자의 globalAlpha 를 따른다 (canvas 전체가 흐려질 때 빛도 같이 흐려진다)
	ctx.shadowColor = rgbaString({ ...c, a: c.a * alpha });
	ctx.shadowOffsetX = HALO_SHIFT * m.a;
	ctx.shadowOffsetY = HALO_SHIFT * m.b;
	ctx.fillStyle = "#000";
	ctx.strokeStyle = "#000";
	if (isLine) {
		ctx.setLineDash([]);
		ctx.lineWidth = Math.max(0, (Number(shape.width) || 1) + 2 * g);
		ctx.lineCap = shape.cap ?? "round";
		ctx.lineJoin = "round";
	}
	ctx.beginPath();
	tracePath(ctx, shape, -HALO_SHIFT, g);
	for (let n = 0; n < times; n++) {
		for (const b of [blur * core, blur]) {
			if (b <= 0) continue;
			ctx.shadowBlur = b * scale;
			if (isLine) ctx.stroke();
			else ctx.fill();
		}
	}
	ctx.restore();
}

// ───────────────────────── 박스 ─────────────────────────
// 편이 그리는 요소 · 오브젝트 상자의 모양 (kit/README.md "박스"). DOM 과 canvas 가 같은 값을 쓰게 한다.
// 편마다 테두리 · 배경색 계산을 따로 만들지 않는다.
//   평소(emph 0): 테두리 = 종류 색을 --xk-box-dim 만큼 남기고 바탕과 섞은 색. 배경 없음. glow 없음
//   강조(emph 1): 테두리 = 강조색 그대로. 배경 = 강조색 × --xk-box-fill-alpha. glow 는 부르는 쪽이 정한다

// 상자의 테두리 색 · 배경색 · 굵기.
//   kind: 종류 색. theme 색 이름(violet, cyan, …)이나 CSS 색. 없으면 회색(dim)이다
//   emph: 강조 정도 0..1. 0 은 평소, 1 은 강조. flash 값을 그대로 넣으면 강조색에서 평소 색으로 부드럽게 돌아온다.
//     pulse 는 넣지 않는다 (pulse 는 glow 세기에만 쓴다)
//   hot: 강조될 때의 색. 기본은 종류 색. "지금 봐야 할 것" 은 accent, 상태는 green · red · yellow 를 준다
//   base: 배경 아래에 까는 바탕색 (보통 "bg"). 주면 그 위에 배경색을 섞은 불투명한 색을 돌려준다
//     (뒤를 지나는 선을 가려야 하는 상자). 없으면 투명한 배경색이다
//   fill: 배경색의 세기 0..1. 기본은 emph 와 같다. 상태 색 테두리만 두고 배경은 깔지 않으려면 0
// 돌려주는 값: { width (스테이지 px), border, fill, filled }. border · fill 은 rgb() · rgba() 문자열이라 DOM 과
// canvas 에 다 쓴다. filled 는 칠할 배경이 있는지다 (base 를 줬거나 배경색 세기가 0 보다 크다)
export function boxStyle(kind, emph = 0, { hot, base, fill } = {}) {
	const { box, color } = theme();
	const k = kind ?? "dim";
	const h = hot ?? k;
	const e = clamp(Number(emph) || 0, 0, 1);
	const dim = Number.isFinite(box.dim) ? box.dim : 1;
	const alpha = Number.isFinite(box.fillAlpha) ? box.fillAlpha : 0;
	const level = (fill == null ? e : clamp(Number(fill) || 0, 0, 1)) * alpha;
	const rest = mixColor(color.bg || "#000", k, dim);
	return {
		width: Number.isFinite(box.border) ? box.border : 1,
		border: e > 0 ? mixColor(rest, h, e) : rest,
		fill: base == null ? alphaColor(h, level) : mixColor(base, h, level),
		filled: base != null || level > 0,
	};
}

// boxStyle 을 DOM 요소에 넣는다 (border-color · background-color). 굵기 · 선 모양 · 모서리는 CSS(.xk-box)가 정한다.
// opts 는 boxStyle 과 같고, 여기에 glow 를 더 받는다:
//   glow: glow 세기 k (glowShadow 의 k. pulse · flash 를 곱하거나 더한 값). 주면 box-shadow 도 쓴다. 강조색(hot)으로
//     빛나므로 평소(강조 아님)에는 0 을 준다. glowSize: "sm" | "md"(기본) | "lg"
// 다른 put 처럼 seek 마다 부르고, glow 를 주기로 한 요소에는 매번 준다 (강조가 아닐 때는 0)
export function putBox(el, kind, emph = 0, opts = {}) {
	const style = boxStyle(kind, emph, opts);
	put(el, "borderColor", style.border);
	put(el, "backgroundColor", style.fill);
	if (opts.glow != null) {
		put(
			el,
			"boxShadow",
			glowShadow(opts.hot ?? kind ?? "dim", opts.glowSize ?? "md", opts.glow),
		);
	}
	return style;
}

// canvas 에 요소 상자를 그린다: (빛) → 배경 → 테두리. DOM 의 .xk-box + putBox 와 같은 모양이다.
//   rect: 상자의 바깥 크기 { x, y, w, h, r? } (DOM 의 border-box 와 같다). 테두리는 그 안쪽으로 굵어진다
//     (선 중심을 굵기의 절반만큼 안으로 들인다). r 은 바깥 모서리 반경이다
//   opts: boxStyle · putBox 와 같다 (hot, base, fill, glow, glowSize). glow 는 drawHalo 로 바깥에만 번진다
//   halo: 빛을 진하게 할 때만 준다. drawHalo 의 { layers, grow } 그대로다 (큰 상자는 layers 대신 grow)
//   dash: 점선 (자리 표시 · 아직 정해지지 않은 것). true 면 CSS 의 dashed 와 비슷한 무늬(선 2 × 굵기, 틈 1 × 굵기),
//     배열이면 setLineDash 에 그대로 넘긴다
//   width: 굵기를 바꿀 때만 준다 (기본 --xk-box-border). 0 이면 테두리 없이 배경색만 그린다
// 호출자의 globalAlpha 를 따르고, 선 · 채움 설정은 그리기 전 상태로 돌려놓는다
export function drawBox(ctx, rect, kind, emph = 0, opts = {}) {
	if (!rect) return null;
	const style = boxStyle(kind, emph, opts);
	const width = Number.isFinite(opts.width) ? opts.width : style.width;
	const shape = {
		type: "rect",
		x: rect.x,
		y: rect.y,
		w: rect.w,
		h: rect.h,
		r: rect.r,
	};
	const glow = Number(opts.glow) || 0;
	if (glow > 0) {
		const hot = opts.hot ?? kind ?? "dim";
		drawHalo(ctx, hot, opts.glowSize ?? "md", glow, shape, opts.halo);
	}
	ctx.save();
	if (style.filled) {
		ctx.fillStyle = style.fill;
		ctx.beginPath();
		tracePath(ctx, shape);
		ctx.fill();
	}
	if (width > 0) {
		ctx.strokeStyle = style.border;
		ctx.lineWidth = width;
		ctx.setLineDash(
			opts.dash === true ? [2 * width, width] : (opts.dash ?? []),
		);
		ctx.beginPath();
		tracePath(ctx, shape, 0, -width / 2);
		ctx.stroke();
	}
	ctx.restore();
	return style;
}

export function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let x = a;
		x = Math.imul(x ^ (x >>> 15), x | 1);
		x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}

// ───────────────────────── DOM 도구 ─────────────────────────

export function node(parent, tag, className, text) {
	const el = document.createElement(tag);
	if (className) el.className = className;
	if (text != null) el.textContent = text;
	if (parent) parent.appendChild(el);
	return el;
}

const fmt = (x) => String(Math.round(x * 1000) / 1000);

// 매 seek 마다 불리므로 값이 바뀐 것만 DOM 에 쓴다. 캐시는 요소별로 "마지막에 실제로 쓴 값" 이라
// 다른 코드가 같은 속성을 따로 고치지 않는 한 DOM 과 어긋나지 않는다.
// style 값 "" 나 null 은 속성을 지우지 않고 revert-layer 로 쓴다. 지웠다가 다시 넣으면 인라인 style 안의
// 속성 순서가 바뀌어, 화면은 같아도 seek 경로에 따라 DOM(innerHTML)이 달라지기 때문이다.
// revert-layer 는 지운 것과 같은 값(stage.css 의 값)으로 돌아간다
const written = new WeakMap();
export function put(el, prop, value) {
	let cache = written.get(el);
	if (!cache) {
		cache = {};
		written.set(el, cache);
	}
	const isStyle = prop !== "text" && prop !== "html" && prop !== "class";
	const v =
		value == null || value === ""
			? isStyle
				? "revert-layer"
				: ""
			: String(value);
	if (cache[prop] === v) return;
	cache[prop] = v;
	if (prop === "text") el.textContent = v;
	else if (prop === "html") el.innerHTML = v;
	else if (prop === "class") el.className = v;
	else if (prop.startsWith("--")) el.style.setProperty(prop, v);
	else el.style[prop] = v;
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const escapeHtml = (s) =>
	String(s).replace(/[&<>"]/g, (c) => ESCAPES[c]);

const TONES = new Set([
	"accent",
	"good",
	"bad",
	"warn",
	"dim",
	"faint",
	"red",
	"orange",
	"yellow",
	"green",
	"cyan",
	"blue",
	"indigo",
	"violet",
	"pink",
]);
const toneClass = (tone) => (TONES.has(tone) ? ` xk-tone-${tone}` : "");
// 색을 쓰는 tone 만 빛난다. dim · faint 같은 회색조와 tone 이 없는 것은 빛나지 않는다
const GRAY_TONES = new Set(["dim", "faint"]);
const glows = (tone) => TONES.has(tone) && !GRAY_TONES.has(tone);
const glowClass = (tone) => (glows(tone) ? " xk-glow" : "");

// ───────────────────────── 글꼴 ─────────────────────────

const FONT_CSS =
	"https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Nanum+Gothic+Coding:wght@400;700&display=swap";
const FONT_FACES = [
	["Fira Code", [400, 500, 600, 700]],
	["Nanum Gothic Coding", [400, 700]],
];
// kit 부품이 스스로 그리는 글자. 각 편이 넘기지 않아도 같이 받는다
const KIT_GLYPHS = "❯⏺⎿█░│·/%:.-0123456789 ";

function collectText(value, out) {
	if (value == null) return;
	if (typeof value === "string") out.push(value);
	else if (typeof value === "number") out.push(String(value));
	else if (Array.isArray(value)) for (const v of value) collectText(v, out);
	else if (typeof value === "object") {
		for (const v of Object.values(value)) collectText(v, out);
	}
}

function settled(link) {
	return new Promise((resolve) => {
		link.addEventListener("load", resolve, { once: true });
		link.addEventListener("error", resolve, { once: true });
	});
}

function hasFamily(name) {
	for (const face of document.fonts) {
		if (face.family.replace(/["']/g, "") === name) return true;
	}
	return false;
}

// 한글 글꼴은 unicode-range 로 쪼개진 동적 subset 이라, 화면에 나올 글자를 전부 넘겨 미리 받아
// 두지 않으면 나중 단계에서 처음 나오는 글자가 잠깐 대체 글꼴로 찍힌다
export async function loadFonts(texts = []) {
	const parts = [KIT_GLYPHS];
	collectText(texts, parts);
	const text = [...new Set(parts.join(""))].join("");
	try {
		// link.sheet 는 시트 자신만 받으면 생긴다. theme.css 가 @import 하는 글꼴 CSS 와 kit.css 는 그 뒤에
		// 받아지므로(WebKit), 테마가 적용될 때까지 기다린 다음 아직 받지 못한 link 를 기다린다
		await themeReady();
		const pending = [];
		for (const link of document.querySelectorAll('link[rel~="stylesheet"]')) {
			if (!link.sheet) pending.push(settled(link));
		}
		await Promise.all(pending);
		// theme.css 의 @import 가 빠졌거나 아직 반영되지 않았을 때를 대비한다
		if (!hasFamily("Fira Code")) {
			const link = document.createElement("link");
			link.rel = "stylesheet";
			link.href = FONT_CSS;
			const done = settled(link);
			document.head.appendChild(link);
			await done;
		}
		const jobs = [];
		for (const [family, weights] of FONT_FACES) {
			for (const weight of weights) {
				jobs.push(document.fonts.load(`${weight} 28px "${family}"`, text));
			}
		}
		await Promise.all(jobs.map((job) => job.catch(() => [])));
	} catch (error) {
		// 글꼴을 받지 못해도 대체 글꼴로 재생은 된다
		console.warn("kit 웹폰트를 불러오지 못했다:", error);
	}
}

// ───────────────────────── canvas ─────────────────────────

export function setupCanvas(
	parentEl,
	{ x = 0, y = 0, width = STAGE.width, height = STAGE.height, className } = {},
) {
	const canvas = node(
		parentEl,
		"canvas",
		`xk-canvas${className ? ` ${className}` : ""}`,
	);
	const pixelRatio = clamp(window.devicePixelRatio || 1, 1, 2);
	canvas.width = Math.round(width * pixelRatio);
	canvas.height = Math.round(height * pixelRatio);
	Object.assign(canvas.style, {
		position: "absolute",
		left: `${x}px`,
		top: `${y}px`,
		width: `${width}px`,
		height: `${height}px`,
	});
	const ctx = canvas.getContext("2d");
	// 매 seek 마다 부른다. 이전 프레임의 변환 · 투명도 · 선 굵기 같은 상태가 남지 않게 전부 되돌린다
	function clear() {
		if (typeof ctx.reset === "function") ctx.reset();
		else {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.globalAlpha = 1;
			ctx.globalCompositeOperation = "source-over";
			ctx.clearRect(0, 0, canvas.width, canvas.height);
		}
		ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	}
	clear();
	return { canvas, ctx, pixelRatio, width, height, clear };
}

// ───────────────────────── 화면 틀 ─────────────────────────

// 모든 편이 같은 자리를 쓴다. 바꾸면 모든 편의 배치가 같이 움직이므로 각 builder 에게 알린다.
// 스테이지 테두리와 내용 사이(PAD_X · PAD_Y)는 좁게 두고, 남는 자리는 main · side 가 쓴다 (명세 13절)
const PAD_X = 48;
const PAD_Y = 40;
const SIDE_W = 640; // 기본 side 폭. 코드 창의 가장 긴 줄(41자)이 22px 글자로 한 줄에 든다
// 편마다 createFrame({ sideWidth }) 로 정할 수 있는 side 폭의 범위 (스테이지 px).
// 최대는 자막 폭이 예전 기준(1040)보다 좁아지지 않는 폭, 최소는 로그 한 항목(⏺ + 30자 안팎)이 드는 폭
export const SIDE_WIDTH = Object.freeze({ min: 480, max: 744, base: SIDE_W });
const COL_GAP = 40;
const ROW_GAP = 24; // header · main · caption · status 사이 세로 간격
const HEADER_H = 168;
// header 안의 세 줄(프롬프트, 제목, 단계 줄) 높이. 줄 사이 간격 2개(--xk-gap)와 합쳐 HEADER_H 안에 든다
const ROW_PROMPT = 36;
const ROW_TITLE = 76;
const ROW_STEP = 36;
const CAPTION_H = 112; // 자막 두 줄 (40px × 1.4)
const STATUS_H = 40;
const STATUS_Y = STAGE.height - PAD_Y - STATUS_H; // 1000
const CAPTION_Y = STATUS_Y - ROW_GAP - CAPTION_H; // 864
const MAIN_Y = PAD_Y + HEADER_H + ROW_GAP; // 232

// side 폭을 범위 안으로 자른 정수. 범위를 벗어나면 개발 중에 알 수 있게 한 번 경고한다
const warnedSideWidth = new Set();
function sideWidthOf(sideWidth) {
	if (sideWidth == null) return SIDE_W;
	const value = Number(sideWidth);
	const width = Number.isFinite(value)
		? clamp(Math.round(value), SIDE_WIDTH.min, SIDE_WIDTH.max)
		: SIDE_W;
	if (width !== value && !warnedSideWidth.has(sideWidth)) {
		warnedSideWidth.add(sideWidth);
		console.warn(
			`sideWidth ${sideWidth} 는 ${SIDE_WIDTH.min}~${SIDE_WIDTH.max} 정수여야 한다. ${width} 로 쓴다`,
		);
	}
	return width;
}

// side: side 를 둘지. sideWidth: side 폭(없으면 기본 640). main · header · caption 은 남은 폭을 쓴다
export function frameLayout(side, sideWidth) {
	const fullW = STAGE.width - PAD_X * 2;
	const sideW = side ? sideWidthOf(sideWidth) : 0;
	const leftW = side ? fullW - sideW - COL_GAP : fullW;
	return {
		header: { x: PAD_X, y: PAD_Y, w: leftW, h: HEADER_H },
		main: { x: PAD_X, y: MAIN_Y, w: leftW, h: CAPTION_Y - ROW_GAP - MAIN_Y },
		side: side
			? {
					x: PAD_X + leftW + COL_GAP,
					y: PAD_Y,
					w: sideW,
					h: CAPTION_Y + CAPTION_H - PAD_Y,
				}
			: null,
		caption: { x: PAD_X, y: CAPTION_Y, w: leftW, h: CAPTION_H },
		status: { x: PAD_X, y: STATUS_Y, w: fullW, h: STATUS_H },
	};
}

function place(el, box) {
	Object.assign(el.style, {
		left: `${box.x}px`,
		top: `${box.y}px`,
		width: `${box.w}px`,
		height: `${box.h}px`,
	});
}

const pad2 = (n) => String(n).padStart(2, "0");

// kit 부품의 glow 세기 (k). 평소 1 이 기준이다
const PROMPT_GLOW = 0.55; // 프롬프트 ❯ 가 숨 쉴 때 가장 약한 순간
const BAR_GLOW = 0.5; // 진행 막대 채운 부분. 늘 보이는 요소라 은은하게
// 함께 나타나는 요소는 반쯤 떠오른 뒤(등장 시간의 이 비율) 반짝여야 반짝임이 보인다
const FLASH_LAG = 0.5;

// 경고에 넣을 값. 문자열은 따옴표로 감싸고, NaN 같은 숫자는 그대로 보인다 (JSON 으로 쓰면 NaN 이 null 이 된다)
function shownValue(v) {
	return typeof v === "string" ? JSON.stringify(v) : String(v);
}

// side 요소 → sideAt. side 안의 로그가 side 의 등장 흐림을 알아야 곱해진 흐림을 되돌릴 수 있다
const SIDE_AT = new WeakMap();
const warnedSideAt = new Set();
function sideAtOf(sideAt) {
	if (sideAt == null || sideAt === 0) return 0;
	const value = Number(sideAt);
	if (typeof sideAt === "number" && Number.isFinite(value) && value >= 0) {
		return value;
	}
	if (!warnedSideAt.has(sideAt)) {
		warnedSideAt.add(sideAt);
		console.warn(
			`sideAt ${shownValue(sideAt)} 는 0 이상의 초여야 한다. 0 으로 쓴다`,
		);
	}
	return 0;
}
// side 안 요소(el)가 속한 side 의 등장 상태. sideAt 이 없으면 늘 보이는 것(opacity 1)으로 본다
function sideAppearOf(el, t) {
	const sideEl = el.closest(".xk-side");
	const at = sideEl ? SIDE_AT.get(sideEl) : undefined;
	if (!at) return { at: 0, opacity: 1 };
	return { at, opacity: appear(t, at).opacity };
}

// sideAt: side 전체(바깥 테두리 + 안의 모든 상자)가 나타나는 시각(초). frame.update(t) 가 applyAppear 로
//   등장시킨다 (그 전에는 그리지 않는다). 0 · 생략이면 처음부터 보이고 side 의 style 을 건드리지 않는다
export function createFrame(
	mountEl,
	{ command = "", title = "", side = false, sideWidth, sideAt = 0 } = {},
) {
	const layout = frameLayout(Boolean(side), sideWidth);
	const sideStart = side ? sideAtOf(sideAt) : 0;
	const root = node(mountEl, "div", `xk-frame${side ? " xk-frame-side" : ""}`);
	root.style.setProperty("--xk-row-prompt", `${ROW_PROMPT}px`);
	root.style.setProperty("--xk-row-title", `${ROW_TITLE}px`);
	root.style.setProperty("--xk-row-step", `${ROW_STEP}px`);

	const header = node(root, "header", "xk-header");
	place(header, layout.header);
	const prompt = node(header, "div", "xk-prompt");
	const promptSign = node(prompt, "span", "xk-prompt-sign xk-glow", "❯");
	node(prompt, "span", "xk-prompt-cmd", command);
	node(header, "h1", "xk-title", title);
	const stepLine = node(header, "div", "xk-stepline");
	const stepNo = node(stepLine, "span", "xk-step-no xk-glow");
	const stepOf = node(stepLine, "span", "xk-step-of");
	const stepTitle = node(stepLine, "span", "xk-step-title");

	const main = node(root, "div", "xk-main");
	place(main, layout.main);

	let sideEl = null;
	if (layout.side) {
		sideEl = node(root, "div", "xk-side");
		place(sideEl, layout.side);
		if (sideStart > 0) SIDE_AT.set(sideEl, sideStart);
	}

	const caption = node(root, "div", "xk-caption");
	place(caption, layout.caption);
	const captionText = node(caption, "p", "xk-caption-text");

	const status = node(root, "div", "xk-status");
	place(status, layout.status);
	const statusItems = node(status, "div", "xk-status-items");
	const statusProgress = node(status, "div", "xk-status-progress");
	const barFilled = node(statusProgress, "span", "xk-bar-filled xk-glow");
	const barEmpty = node(statusProgress, "span", "xk-bar-empty");
	const barPct = node(statusProgress, "span", "xk-bar-pct");

	function update(t, { steps = [], duration = 0 } = {}) {
		const { enter } = theme().motion;
		const { step } = stepAt(steps, t);
		put(stepNo, "text", step ? step.label : "");
		put(stepOf, "text", step ? `/${pad2(steps.length)}` : "");
		put(stepTitle, "text", step ? step.title : "");
		// 단계가 바뀌면 단계 줄만 새로 등장한다. 첫 단계도 0초에서 같은 모양으로 들어온다
		applyAppear(stepLine, t, step ? step.start : 0);
		// side 는 첫 내용과 함께 나타난다 (sideAt). 그 전에는 빈 테두리 상자를 그리지 않는다
		if (sideEl && sideStart > 0) applyAppear(sideEl, t, sideStart);
		// 프롬프트 ❯ 는 약하게 숨 쉬고, 단계 번호는 새 단계가 반쯤 떠올랐을 때 한 번 반짝인다
		put(
			promptSign,
			"--xk-glow-k",
			fmt(PROMPT_GLOW + (1 - PROMPT_GLOW) * pulse(t)),
		);
		put(
			stepNo,
			"--xk-glow-k",
			fmt(1 + flash(t, step ? step.start + enter * FLASH_LAG : Number.NaN)),
		);

		const p = duration > 0 ? clamp(t / duration, 0, 1) : 0;
		const bar = blockBar(p, 20);
		put(barFilled, "--xk-glow-k", fmt(BAR_GLOW));
		put(barFilled, "text", bar.filled);
		put(barEmpty, "text", bar.empty);
		put(
			barPct,
			"text",
			`${String(Math.floor(p * 100 + 1e-9)).padStart(3, " ")}%`,
		);
	}

	function setCaption(t, captions = []) {
		let current = -1;
		for (let i = 0; i < captions.length; i++) {
			if (t >= captions[i].start && t < captions[i].end) current = i;
		}
		const c = captions[current];
		put(captionText, "html", c ? c.html : "");
		if (c) applyAppear(captionText, t, c.start, c.end);
		else applyAppear(captionText, t, 0, 0);
		// <em> 핵심어는 자막이 반쯤 떠오른 뒤 글자색이 본문색에서 강조색(class 로 고른 색)으로 바뀌고 glow 도 같이 켜진다.
		// kit.css 가 --xk-mark-p (0..1) 로 강조색 · glow 세기를 정한다
		const { enter, move } = theme().motion;
		const mark = c
			? tween(t, c.start + enter * FLASH_LAG, move, ease.inOutCubic)
			: 0;
		put(captionText, "--xk-mark-p", fmt(mark));
	}

	// items: [{ label, value, tone, changedAt }]. t 와 changedAt(값이 바뀐 시각, 배열 가능)을 주면 색 있는 값이
	// 그 순간 반짝인다. t 를 생략하면 반짝임 없이 그린다 (예전 호출 그대로)
	function setStatus(items = [], t) {
		const html = items
			.map(({ label, value, tone, changedAt }) => {
				let style = "";
				if (glows(tone) && Number.isFinite(t)) {
					const f = flash(t, changedAt);
					if (f > 0) style = ` style="--xk-glow-k: ${fmt(1 + f)}"`;
				}
				return `<span class="xk-st-item">${
					label != null && label !== ""
						? `<span class="xk-st-label">${escapeHtml(label)}</span>`
						: ""
				}${
					value != null && value !== ""
						? `<span class="xk-st-value${toneClass(tone)}${glowClass(tone)}"${style}>${escapeHtml(value)}</span>`
						: ""
				}</span>`;
			})
			.join("");
		put(statusItems, "html", html);
	}

	return {
		el: root,
		layout,
		main,
		side: sideEl,
		update,
		setCaption,
		setStatus,
	};
}

// ───────────────────────── 코드 창 ─────────────────────────

const KEYWORDS = {
	python: new Set(
		"def return if elif else for while in and or not is None True False import from as class with lambda yield pass break continue try except finally raise global nonlocal assert del async await".split(
			" ",
		),
	),
	js: new Set(
		"const let var function return if else for while do of in new class extends import export from default async await yield try catch finally throw typeof instanceof null undefined true false this switch case break continue".split(
			" ",
		),
	),
	// C (eBPF 프로그램 포함). 기본 타입과 커널 · BPF 정수 타입도 키워드 색(kw)으로 칠한다. 새 색은 만들지 않는다
	c: new Set(
		[
			"struct union enum typedef const static inline volatile extern return if else for while do switch case break continue default goto sizeof",
			"void char short int long unsigned signed float double",
			"u8 u16 u32 u64 s8 s16 s32 s64 __u8 __u16 __u32 __u64 NULL",
		]
			.join(" ")
			.split(" "),
	),
};
const COMMENT = { python: "#", js: "//", c: "//" };

// 아주 단순한 줄 단위 토큰 분리. 색은 절제해서 다섯 종류만 쓴다
export function tokenize(line, lang = "text") {
	const keywords = KEYWORDS[lang];
	if (!keywords) return [[line, ""]];
	const comment = COMMENT[lang];
	const tokens = [];
	let i = 0;
	let plain = "";
	const flush = () => {
		if (plain) tokens.push([plain, ""]);
		plain = "";
	};
	while (i < line.length) {
		const rest = line.slice(i);
		if (rest.startsWith(comment)) {
			flush();
			tokens.push([rest, "com"]);
			break;
		}
		const ch = line[i];
		if (ch === '"' || ch === "'" || (lang === "js" && ch === "`")) {
			let j = i + 1;
			while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
			flush();
			tokens.push([line.slice(i, j + 1), "str"]);
			i = j + 1;
			continue;
		}
		const num = /^\d+(\.\d+)?/.exec(rest);
		if (num && !/[\w$]/.test(line[i - 1] ?? "")) {
			flush();
			tokens.push([num[0], "num"]);
			i += num[0].length;
			continue;
		}
		const word = /^[A-Za-z_$][\w$]*/.exec(rest);
		if (word) {
			const w = word[0];
			const after = line.slice(i + w.length);
			let cls = "";
			if (keywords.has(w)) cls = "kw";
			else if (/^\s*\(/.test(after)) cls = "fn";
			if (cls) {
				flush();
				tokens.push([w, cls]);
			} else plain += w;
			i += w.length;
			continue;
		}
		plain += ch;
		i++;
	}
	flush();
	return tokens;
}

function tokensHtml(tokens, limit = Number.POSITIVE_INFINITY) {
	let out = "";
	let left = limit;
	for (const [text, cls] of tokens) {
		if (left <= 0) break;
		const chars = [...text];
		const part = chars.length > left ? chars.slice(0, left).join("") : text;
		left -= chars.length;
		out += cls
			? `<span class="xk-tk-${cls}">${escapeHtml(part)}</span>`
			: escapeHtml(part);
	}
	return out;
}

// 코드 창 fit 의 한계. 글자 크기는 --xk-size-small ~ --xk-size-body, 줄 높이는 이 범위의 배수
const CODE_FIT_LEADING = [1.4, 2];
// 줄 번호 칸(2ch)의 폭(em). 라틴 글자는 Fira Code 의 0.6em 이다
const CODE_NO_EM = 1.2;
const WIDE_CHAR = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;

// 고정폭 글꼴에서 한 줄이 차지하는 폭(em). 글꼴을 받기 전에도 같은 값이 나오도록 재지 않고 센다.
// 라틴은 0.6em(Fira Code), 한글 · 전각은 1em(D2Coding · Nanum Gothic Coding)
function lineEm(line) {
	let em = 0;
	for (const ch of line) em += WIDE_CHAR.test(ch) ? 1 : 0.6;
	return em;
}

// createCodePane 의 maxLines · fit 처리. createStage 때 한 번만 정하고 t 에 따라 바뀌지 않는다.
// 글자 폭은 세어서, 상자 크기는 CSS 레이아웃(글꼴과 무관)에서 읽으므로 웹폰트 도착 전후로 값이 같다
function sizeCodePane(el, parentEl, lines, { maxLines, fit }) {
	const hasMax = Number(maxLines) > 0;
	if (!fit && !hasMax) return null;
	const t = theme();
	const rows = Math.max(
		1,
		Math.round(hasMax ? Number(maxLines) : lines.length),
	);
	el.classList.add("xk-fit", "xk-code-sized");
	el.style.setProperty("--xk-code-rows", String(rows));
	if (!fit) {
		return { rows, font: t.size.small, leading: t.leadingCode, slack: 0 };
	}
	// side 안의 fit 창은 아래 여백이 늘 제목 간격이다 (kit.css). 아래에 제목 달린 상자가 나중에 붙어도
	// 여백이 바뀌지 않아야, 지금 읽은 여백으로 계산한 본문 높이와 창의 바깥 높이가 끝까지 맞는다
	el.classList.add("xk-code-fit");
	// 창의 바깥 크기. 기본은 부모 상자(frame.side 등)의 안쪽 전체다.
	// 아직 문서에 붙지 않아 clientWidth 가 0 이면 place() 가 적은 크기(편이 정한 sideWidth 포함)를 쓴다
	const px = (v) => Number.parseFloat(v) || 0;
	const box = typeof fit === "object" ? fit : {};
	const side = frameLayout(true).side;
	const border = t.space.border || 0;
	const inner = (client, styled, base) =>
		client || (px(styled) || base) - 2 * border;
	const width =
		Number(box.width) > 0
			? Number(box.width)
			: inner(parentEl.clientWidth, parentEl.style.width, side.w);
	const height =
		Number(box.height) > 0
			? Number(box.height)
			: inner(parentEl.clientHeight, parentEl.style.height, side.h);
	el.style.height = `${fmt(height)}px`;
	const cs = getComputedStyle(el);
	const bodyH =
		height -
		px(cs.paddingTop) -
		px(cs.paddingBottom) -
		px(cs.borderTopWidth) -
		px(cs.borderBottomWidth);
	const row = el.querySelector(".xk-code-line");
	const rs = row ? getComputedStyle(row) : null;
	const textW =
		width -
		px(cs.borderLeftWidth) -
		px(cs.borderRightWidth) -
		px(cs.paddingLeft) -
		px(cs.paddingRight) -
		(rs ? px(rs.paddingLeft) + px(rs.paddingRight) + px(rs.columnGap) : 0);
	const em = Math.max(1, ...lines.map(lineEm)) + CODE_NO_EM;
	// 가장 긴 줄이 한 줄에 들고(2% 여유), maxLines 줄이 기본 줄 높이로 본문을 채우는 글자 크기
	const byWidth = (textW / em) * 0.98;
	const byHeight = bodyH / (rows * t.leadingCode);
	// 소수 셋째 자리에서 내림한다. 반올림하면 줄 수 × 글자 × 줄 높이가 본문보다 커져 창이 넘친다
	const floor3 = (x) => Math.floor(x * 1000 + 1e-9) / 1000;
	const font = floor3(
		clamp(Math.min(byWidth, byHeight), t.size.small, t.size.body),
	);
	// 글자 크기가 한계에 걸려 남는 높이는 줄 높이로 채운다 (줄 높이에도 한계가 있다)
	const leading = floor3(clamp(bodyH / (rows * font), ...CODE_FIT_LEADING));
	el.style.setProperty("--xk-code-size", `${font}px`);
	el.style.setProperty("--xk-code-leading", String(leading));
	// slack: 본문에서 남는 높이(px). 음수면 maxLines 줄이 다 들어가지 않는다
	return {
		rows,
		font,
		leading,
		slack: Number(fmt(bodyH - rows * font * leading)),
	};
}

// maxLines: 이 창이 한 번에 보여 줄 최대 줄 수(정적 값). 창 높이를 그 줄 수에 맞춰 고정한다 (내용이 적어도,
//   타이핑 중이어도 같은 높이). side 안에서는 높이를 내용에 맞추고(flex: none) 나머지 높이는 로그 등이 쓴다.
//   lines 가 이보다 많으면 update({ scroll }) 로 넘긴다.
// fit: true 면 부모 상자 안쪽 전체를, { width, height } 면 그 크기(스테이지 px, 창의 바깥 크기)를 채운다.
//   maxLines(없으면 lines.length) 줄이 높이를 채우도록 글자 크기(--xk-size-small ~ --xk-size-body)와
//   줄 높이(1.4 ~ 2 배)를 고른다. 가장 긴 줄이 폭에 들어가는 크기를 넘지 않는다.
// 돌려주는 size: { rows, font, leading, slack } (maxLines · fit 이 없으면 null)
export function createCodePane(
	parentEl,
	{ filename = "", lang = "text", lines = [], maxLines, fit = false } = {},
) {
	const el = node(parentEl, "section", "xk-pane xk-code");
	if (filename) node(el, "div", "xk-pane-title", filename);
	const body = node(el, "div", "xk-code-body");
	const list = node(body, "div", "xk-code-lines");
	const rows = lines.map((line, index) => {
		const row = node(list, "div", "xk-code-line");
		node(row, "span", "xk-code-no", String(index + 1));
		const text = node(row, "span", "xk-code-text");
		const tokens = tokenize(line, lang);
		return {
			row,
			text,
			tokens,
			length: [...line].length,
			full: tokensHtml(tokens),
		};
	});

	// scroll: 맨 위에 보일 줄 번호(0부터, 소수 가능). 창보다 긴 코드를 넘길 때 쓴다.
	// t 와 highlightAt(강조가 지금 줄로 옮겨 온 시각, 배열 가능)을 주면 그 순간 강조 줄이 짧게 반짝인다.
	// 생략하면 반짝임 없이 그린다 (예전 호출 그대로)
	function update({
		reveal = lines.length,
		highlight = null,
		scroll = 0,
		t = Number.NaN,
		highlightAt = null,
	} = {}) {
		put(list, "--xk-code-scroll", fmt(Math.max(0, Number(scroll) || 0)));
		put(
			list,
			"--xk-flash",
			fmt(Number.isFinite(t) ? flash(t, highlightAt) : 0),
		);
		const r = clamp(Number(reveal) || 0, 0, lines.length);
		const whole = Math.floor(r + 1e-9);
		const frac = r - whole;
		const marks = new Set(
			highlight == null
				? []
				: Array.isArray(highlight)
					? highlight
					: [highlight],
		);
		rows.forEach((item, index) => {
			let html = item.full;
			let visible = index < whole;
			if (index === whole && frac > 1e-6) {
				// 타이핑 중인 줄. 글자 수는 reveal 의 소수부로만 정해진다
				const count = Math.floor(frac * item.length + 1e-9);
				html = `${tokensHtml(item.tokens, count)}<span class="xk-caret">█</span>`;
				visible = true;
			}
			put(item.text, "html", html);
			put(item.row, "visibility", visible ? "inherit" : "hidden");
			put(
				item.row,
				"class",
				`xk-code-line${marks.has(index) && visible ? " is-hl" : ""}`,
			);
		});
	}

	const size = sizeCodePane(el, parentEl, lines, { maxLines, fit });
	update({ reveal: 0 });
	return { el, update, size };
}

// ───────────────────────── 도구 출력 로그 ─────────────────────────

// 터미널 출력처럼 위에서부터 쌓는다. 넘치면 맨 위 항목부터 항목 단위로 밀어낸다 (title 과 detail 이
// 같이 사라진다). 언제 밀려나는지는 항목 높이와 목록 높이로 미리 계산하므로 화면은 t 와 entries 만으로
// 정해진다. 높이는 숨은 측정용 요소로 재고, entries 내용이나 로드된 글꼴이 바뀔 때만 다시 잰다.
// 로그가 든 상자의 높이는 t 에 따라 바뀌지 않아야 한다 (높이를 지정하지 않은 상자면 넘침 없이 계속 쌓인다)
// size: 로그 글자 크기. "small"(기본, --xk-size-small) · "body"(--xk-size-body) · 숫자(px).
// 숫자는 코드 창 fit 처럼 [--xk-size-small, --xk-size-body] 안의 연속값이고, 벗어나면 끝값으로 맞춘다.
// 줄 높이는 --xk-leading-code 배수라 한 줄 = 글자 크기 × leadingCode 다 (편이 stage.css 에서 line-height 를
// px 로 바꿔도 된다). 윗선의 제목은 크기가 그대로다
const warnedLogSize = new Set();
function warnLogSize(size, message) {
	if (warnedLogSize.has(size)) return;
	warnedLogSize.add(size);
	console.warn(`createLog size ${shownValue(size)} ${message}`);
}
// → { cls, font, inline }: 붙일 클래스, 실제 글자 크기(px), 인라인 font-size 로 넣을지(숫자일 때)
function logSizeOf(size) {
	const { small, body } = theme().size;
	if (size == null || size === "small") return { cls: "", font: small };
	if (size === "body") return { cls: " xk-log-body", font: body };
	if (typeof size === "number" && Number.isFinite(size)) {
		const font = Number(fmt(clamp(size, small, body)));
		if (font !== size) {
			warnLogSize(size, `는 ${small}~${body} 범위여야 한다. ${font} 로 쓴다`);
		}
		return { cls: "", font, inline: true };
	}
	warnLogSize(
		size,
		`는 "small" · "body" · 숫자 중 하나여야 한다. small 로 쓴다`,
	);
	return { cls: "", font: small };
}

// appearAt: 로그 상자(네 변 · 제목)가 나타나는 시각. "first"(기본)면 첫 항목의 t, 숫자면 그 시각에
//   motion.enter 동안 함께 나타나고, 그 전에는 아무것도 그리지 않는다. 0 이면 늘 보인다 (상자 style 을 건드리지 않는다).
//   등장은 opacity 만 쓴다 (side 안 구획선이 따로 움직이지 않게 rise 는 없다).
//   흐림이 곱해지지 않게 한다: side(sideAt) 가 나타나는 중이면 상자는 side 와 합쳐 제 곡선이 되도록 나누고,
//   상자가 나타나는 중이면 항목도 상자와 합쳐 제 곡선이 되도록 나눈다
const warnedLogAppear = new Set();
function logAppearOf(appearAt) {
	if (appearAt === "first" || appearAt == null) return "first";
	if (typeof appearAt === "number" && Number.isFinite(appearAt)) {
		return appearAt <= 0 ? null : appearAt;
	}
	if (!warnedLogAppear.has(appearAt)) {
		warnedLogAppear.add(appearAt);
		console.warn(
			`createLog appearAt ${shownValue(appearAt)} 는 "first" 또는 0 이상의 초여야 한다. "first" 로 쓴다`,
		);
	}
	return "first";
}

// 돌려주는 값: { el, update, font }. font 는 실제 글자 크기(px, 숫자는 범위로 맞춘 값)
export function createLog(
	parentEl,
	{ title = "", size = "small", appearAt = "first" } = {},
) {
	const appearMode = logAppearOf(appearAt);
	const { cls, font, inline } = logSizeOf(size);
	const el = node(parentEl, "section", `xk-pane xk-log${cls}`);
	// 숫자 크기는 인라인 font-size 로 넣는다. 편 CSS 가 로그 글자 크기를 덮어 쓸 수 없다
	if (inline) el.style.fontSize = `${font}px`;
	if (title) node(el, "div", "xk-pane-title", title);
	const list = node(el, "div", "xk-log-list");
	const track = node(list, "div", "xk-log-track");
	const pool = [];
	let plan = { key: null, removeAt: [] };

	const hasDetail = (entry) => entry.detail != null && entry.detail !== "";

	function buildEntry(parent) {
		const wrap = node(parent, "div", "xk-log-entry");
		const inner = node(wrap, "div", "xk-log-inner");
		const head = node(inner, "div", "xk-log-head");
		// U+FE0E: 이모지 글꼴로 컬러 그림이 찍히지 않게 텍스트 표시를 요청한다 (글자 폭은 그대로)
		const dot = node(head, "span", "xk-log-dot", "⏺︎");
		const titleEl = node(head, "span", "xk-log-title");
		const detail = node(inner, "div", "xk-log-detail");
		node(detail, "span", "xk-log-elbow", "⎿");
		const detailText = node(detail, "span", "xk-log-text");
		return { wrap, inner, dot, titleEl, detail, detailText };
	}

	function entryEl(index) {
		while (pool.length <= index) pool.push(buildEntry(track));
		return pool[index];
	}

	// 글꼴 조각이 새로 로드되면 글자 폭이 바뀌어 줄바꿈과 높이가 달라질 수 있다
	function fontKey() {
		let loaded = 0;
		for (const face of document.fonts) if (face.status === "loaded") loaded++;
		return `${document.fonts.status}:${loaded}`;
	}

	// 항목마다 "밀려나기 시작하는 시각" 을 계산한다. k 번째 항목은 k..m 의 높이 합이 목록 높이를 처음
	// 넘게 만드는 m 번째 항목이 등장할 때 밀려난다
	function planFor(entries) {
		const key = `${fontKey()}\n${entries
			.map(
				(e) =>
					`${e.t}\u0001${e.title ?? ""}\u0001${hasDetail(e) ? e.detail : ""}`,
			)
			.join("\u0002")}`;
		if (plan.key === key) return plan;
		// 측정용 요소는 목록 위에 겹쳐 두고, 재고 나면 떼어 낸다. 실제 항목의 DOM 과 style 은 건드리지 않는다
		const probe = node(list, "div", "xk-log-probe");
		const items = entries.map((entry) => {
			const item = buildEntry(probe);
			item.dot.className = `xk-log-dot${toneClass(entry.tone)}`;
			item.titleEl.textContent = entry.title ?? "";
			item.detail.style.display = hasDetail(entry) ? "grid" : "none";
			item.detailText.textContent = hasDetail(entry)
				? String(entry.detail)
				: "";
			return item;
		});
		// 목록 높이는 내용과 상관없어야 하므로 실제 항목을 잠시 떼어 낸 상태에서 잰다.
		// getComputedStyle 의 height 는 플레이어의 축소(transform)와 상관없는 스테이지 px 이고 소수까지 정확하다
		track.remove();
		const height = (node) =>
			Number.parseFloat(getComputedStyle(node).height) || 0;
		const box = height(list);
		const heights = items.map((item) => height(item.wrap));
		probe.remove();
		list.append(track);
		const capacity = box > 0 ? box : Number.POSITIVE_INFINITY;
		const removeAt = entries.map((_, k) => {
			let sum = heights[k];
			for (let m = k + 1; m < entries.length; m++) {
				sum += heights[m];
				if (sum > capacity + 0.01) return entries[m].t;
			}
			return Number.POSITIVE_INFINITY;
		});
		plan = { key, removeAt };
		return plan;
	}

	// 상자 등장. 돌려주는 값은 상자가 실제로 보이는 정도(side 흐림까지 곱한 값)로, 항목 흐림을 나눌 때 쓴다
	function applyBox(t, entries, enter) {
		const side = sideAppearOf(el, t);
		const at =
			appearMode === "first"
				? entries.length
					? entries[0].t
					: Number.POSITIVE_INFINITY
				: appearMode;
		if (at === null) return side.opacity;
		// side 보다 먼저(또는 같이) 나올 상자는 side 와 함께 나타나고, 늦게 나올 상자는 제 곡선으로 나타난다
		const visible = t >= at;
		const shown = !visible
			? 0
			: at <= side.at
				? side.opacity
				: tween(t, at, enter, ease.outCubic);
		put(el, "visibility", visible ? "inherit" : "hidden");
		put(
			el,
			"opacity",
			fmt(side.opacity > 0 ? Math.min(1, shown / side.opacity) : 0),
		);
		return shown;
	}

	function update(t, entries = []) {
		const { enter, exit } = theme().motion;
		const boxShown = applyBox(t, entries, enter);
		const { removeAt } = planFor(entries);
		const count = Math.max(entries.length, pool.length);
		for (let i = 0; i < count; i++) {
			const entry = entries[i];
			if (!entry && i >= pool.length) continue;
			const item = entryEl(i);
			const leaveAt = entry ? removeAt[i] : Number.POSITIVE_INFINITY;
			const shown = Boolean(entry) && t >= entry.t && t < leaveAt + enter;
			put(item.wrap, "display", shown ? "grid" : "none");
			if (!entry) continue;
			put(
				item.dot,
				"class",
				`xk-log-dot${toneClass(entry.tone)}${glowClass(entry.tone)}`,
			);
			// 새 항목의 ⏺ 는 반쯤 떠올랐을 때 한 번 반짝인다. 색 있는 점은 제 색으로 더 밝게, tone 이 없는
			// 회색 점은 그 순간만 강조색으로 물들었다가 회색으로 돌아온다 (kit.css 가 --xk-flash 로 그린다)
			put(item.dot, "--xk-flash", fmt(flash(t, entry.t + enter * FLASH_LAG)));
			put(item.titleEl, "text", entry.title ?? "");
			put(item.detail, "display", hasDetail(entry) ? "grid" : "none");
			put(
				item.detailText,
				"text",
				hasDetail(entry) ? String(entry.detail) : "",
			);
			// 새 항목은 높이가 0 에서 자라며 아래에 붙는다
			const p = shown ? tween(t, entry.t, enter, ease.outCubic) : 0;
			let rows = p;
			let opacity = p;
			let anchor = "flex-start";
			if (shown && t >= leaveAt) {
				// 밀려나는 항목은 새 항목이 자라는 것과 같은 곡선으로 높이가 줄어 합이 넘치지 않는다.
				// 아래쪽을 기준으로 줄어 위로 밀려 올라가는 것처럼 보이고, 글자는 그보다 빨리 흐려진다
				rows = p * (1 - tween(t, leaveAt, enter, ease.outCubic));
				opacity = p * (1 - tween(t, leaveAt, exit, ease.outCubic));
				anchor = "flex-end";
			}
			put(item.wrap, "gridTemplateRows", `${fmt(rows)}fr`);
			// 상자(와 side)가 나타나는 중이면 그 흐림을 나눠, 항목이 보이는 정도가 제 곡선 그대로가 되게 한다
			const own =
				boxShown >= 1
					? opacity
					: boxShown > 0
						? Math.min(1, opacity / boxShown)
						: 0;
			put(item.wrap, "opacity", fmt(own));
			put(item.inner, "justifyContent", anchor);
		}
	}

	return { el, update, font };
}
