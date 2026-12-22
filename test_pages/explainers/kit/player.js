// explainers 플레이어. 재생 시계와 컨트롤은 여기가 갖고, 스테이지에는 "t 초의 화면을 그려라"(seek)
// 만 시킨다. 스테이지는 스스로 시간을 진행시키지 않는다.
import { readTheme, SFX_IDS, STAGE, themeReady } from "./kit.js";

// 탭이 가려졌다 돌아오면 rAF 간격이 몇 초씩 벌어진다. 그대로 더하면 화면이 튄다
const MAX_FRAME_DELTA = 0.1;

// 효과음 (계약 15절). 소리는 화면의 일부가 아니라서 stage.seek(t) 와 따로 돌아간다
const SOUND_KEY = "xk-sound";
const SFX_BASE = new URL("./sfx/", import.meta.url);
const CUE_IDS = SFX_IDS.filter((id) => id !== "step");
const CUE_GAIN_MIN = 0.3;
// 마스터 음량. 큐의 gain 을 여기에 곱한다
const MASTER_GAIN = 0.5;
// 몇 초(벽시계) 앞까지 AudioContext 시각에 미리 예약할지. 한 프레임 delta 상한(MAX_FRAME_DELTA)보다
// 길어야 프레임이 늦게 와도 큐가 늦지 않는다. 짧을수록 정지 · seek 때 취소할 예약이 적다
const SCHEDULE_AHEAD = 0.15;
// AudioContext 시계가 이만큼(ms) 멈춰 있으면 출력이 막힌 것으로 본다. 멈춘 시계 위에 예약을 쌓으면
// 시계가 다시 갈 때 한꺼번에 난다
const AUDIO_STALL_MS = 300;
// 반복을 끄면 마지막 바퀴 끝(duration)에 놓인 큐까지 낸다
const END_PAD = 1e-6;
// 큐 t 와 단계 경계는 서로 다른 식으로 계산한 부동소수다. 같은 시각을 뜻하는 두 값이 이만큼(초) 어긋나도
// 같은 시각으로 본다 (정렬 · 범위 검사, 이동한 자리에 놓인 큐)
const TIME_EPS = 1e-6;
// 눌러도 브라우저가 사용자 활성화로 치지 않는 키. 여기서 AudioContext 를 만들면 막히고 경고가 찍힌다
const INERT_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "Escape"]);
// theme.css 가 이 시간(ms) 안에 적용되지 않으면 스테이지 자리에 오류 문구를 띄운다
const THEME_TIMEOUT = 5000;
// poster 기본값: 단계 시작에서 등장 모션(motion.enter)이 끝난 직후. 끝나는 순간과 겹치지 않게 조금 더 간다
const POSTER_PAD = 0.05;
const RATES = [0.5, 1, 2];

const ACTIVATABLE = "button, a[href], summary";
const TEXT_ENTRY =
	"textarea, select, [contenteditable]:not([contenteditable='false']), input:not([type='range'], [type='button'], [type='checkbox'], [type='radio'])";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pad2 = (n) => String(n).padStart(2, "0");

// 00:12.3 형태. 반올림하면 끝나기 전에 전체 길이가 먼저 찍히므로 내림한다
function formatTime(seconds) {
	const tenths = Math.floor(seconds * 10 + 1e-6);
	const minutes = Math.floor(tenths / 600);
	const wholeSeconds = Math.floor(tenths / 10) % 60;
	return `${pad2(minutes)}:${pad2(wholeSeconds)}.${tenths % 10}`;
}

const formatClock = (seconds) => formatTime(seconds).slice(0, 5);

// ?t=<초>: 그 시각에서 멈춘 채로 시작한다. 숫자가 아니면 없는 것으로 본다
function readStartTime() {
	const raw = new URLSearchParams(location.search).get("t");
	if (raw === null || raw.trim() === "") return null;
	const value = Number(raw);
	return Number.isFinite(value) ? value : null;
}

const ICONS = {
	play: '<svg class="xp-icon" viewBox="0 0 16 16" aria-hidden="true"><path class="xp-i-play" d="M4 2.5v11l9-5.5z"/><path class="xp-i-pause" d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>',
	restart:
		'<svg class="xp-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5h2v11h-2zM14 2.5v11L5.5 8z"/></svg>',
	loop: '<svg class="xp-icon xp-icon-line" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 9V7.5A2.5 2.5 0 0 1 5 5h8.5M11 2.5 13.5 5 11 7.5M13.5 7v1.5A2.5 2.5 0 0 1 11 11H2.5M5 13.5 2.5 11 5 8.5"/></svg>',
	fullscreen:
		'<svg class="xp-icon xp-icon-line" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg>',
	sound:
		'<svg class="xp-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 5.5h2.5l4-3.5v12l-4-3.5H1.5z"/><path class="xp-i-stroke xp-i-sound-on" d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.3 3.4a6.5 6.5 0 0 1 0 9.2"/><path class="xp-i-stroke xp-i-sound-off" d="M10.5 6l4 4M14.5 6l-4 4"/></svg>',
};

function el(parent, tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	if (parent) parent.appendChild(node);
	return node;
}

function button(parent, className, label, html) {
	const btn = el(parent, "button", `xp-btn ${className}`);
	btn.type = "button";
	btn.setAttribute("aria-label", label);
	if (html) btn.innerHTML = html;
	return btn;
}

function buildDom(rootEl, title) {
	rootEl.classList.add("xp");
	rootEl.textContent = "";

	const top = el(rootEl, "header", "xp-top");
	const back = el(top, "a", "xp-back");
	back.href = "../";
	el(back, "span", "xp-back-arrow", "←");
	el(back, "span", null, "explainers");
	el(top, "span", "xp-sep", "/");
	// 페이지의 h1 은 스테이지 안 제목(xk-title) 하나다. 여기 제목은 같은 모양의 문단으로 둔다
	el(top, "p", "xp-title", title);
	const keys = el(top, "p", "xp-keys");
	keys.innerHTML =
		"<kbd>space</kbd> 재생 <kbd>←</kbd><kbd>→</kbd> 1초 <kbd>1</kbd>-<kbd>9</kbd> 단계 <kbd>m</kbd> 소리";

	const area = el(rootEl, "div", "xp-area");
	const frame = el(area, "div", "xp-frame");
	const scaler = el(frame, "div", "xp-scaler");
	const mount = el(scaler, "div", "xk-stage");
	const error = el(frame, "p", "xp-error");
	error.setAttribute("role", "alert");
	error.hidden = true;

	const controls = el(rootEl, "section", "xp-controls");
	controls.setAttribute("aria-label", "재생 컨트롤");
	const bar = el(controls, "div", "xp-bar");
	const play = button(bar, "xp-play", "재생", ICONS.play);
	play.dataset.state = "paused";
	const restart = button(bar, "xp-restart", "처음부터", ICONS.restart);
	const time = el(bar, "p", "xp-time");
	const timeNow = el(time, "span", "xp-time-now", "00:00.0");
	el(time, "span", "xp-time-sep", " / ");
	const timeTotal = el(time, "span", "xp-time-total", "00:00.0");
	const scrub = el(bar, "input", "xp-scrub");
	scrub.type = "range";
	scrub.min = "0";
	scrub.step = "1";
	scrub.value = "0";
	scrub.setAttribute("aria-label", "재생 위치");
	const rateGroup = el(bar, "div", "xp-seg");
	rateGroup.setAttribute("role", "group");
	rateGroup.setAttribute("aria-label", "재생 속도");
	const rateBtns = RATES.map((rate) => {
		const btn = el(rateGroup, "button", "xp-seg-btn", `${rate}x`);
		btn.type = "button";
		btn.dataset.rate = String(rate);
		btn.setAttribute("aria-label", `${rate}배속`);
		return btn;
	});
	const loop = button(bar, "xp-toggle xp-loop", "반복", ICONS.loop);
	// 상태(꺼짐 · 켜짐)를 글자로도 보인다. 이름은 "소리" 로 두고 상태는 aria-pressed 로 알린다
	const sound = button(bar, "xp-toggle xp-sound", "소리", ICONS.sound);
	sound.setAttribute("aria-keyshortcuts", "m");
	sound.setAttribute("aria-pressed", "false");
	const soundText = el(sound, "span", "xp-sound-text", "꺼짐");
	soundText.setAttribute("aria-hidden", "true");
	const fullscreen = button(
		bar,
		"xp-fullscreen",
		"전체 화면",
		ICONS.fullscreen,
	);
	const stepsNav = el(controls, "nav", "xp-steps-nav");
	stepsNav.setAttribute("aria-label", "단계");
	const stepList = el(stepsNav, "ol", "xp-steps");

	return {
		keys,
		frame,
		scaler,
		mount,
		error,
		controls,
		play,
		restart,
		timeNow,
		timeTotal,
		scrub,
		rateBtns,
		loop,
		sound,
		soundText,
		fullscreen,
		stepList,
	};
}

// delta time 시계. 상태가 바뀔 때마다 onUpdate(state, reason) 를 부르고, 그리는 일은 호출자가 한다.
// reason 은 효과음 예약이 "시계가 이어서 흘렀는지, 건너뛰었는지" 를 가르는 데 쓴다:
// tick(앞으로 흐름) · wrap(반복으로 0 을 넘어 흐름) · play · pause · seek · rate · loop · hold · refresh
// resumeAt: 멈춘 채 단계 poster 를 보여 줄 때, 그대로 재생하면 돌아갈 시각(단계 start, 처음이면 0).
// 다른 seek 가 끼면 지운다. 플레이어 상태일 뿐이라 stage.seek(t) 의 결정성과는 관계없다
function createClock({ duration, startAt, resumeAt = null, onUpdate }) {
	const state = {
		t: clamp(startAt, 0, duration),
		playing: false,
		rate: 1,
		loop: true,
	};
	let rafId = 0;
	let lastTimestamp = null;
	let held = false;
	let resume = Number.isFinite(resumeAt) ? clamp(resumeAt, 0, duration) : null;

	const emit = (reason = "refresh") => onUpdate(state, reason);

	function tick(timestamp) {
		rafId = requestAnimationFrame(tick);
		const delta =
			lastTimestamp === null
				? 0
				: Math.min((timestamp - lastTimestamp) / 1000, MAX_FRAME_DELTA);
		lastTimestamp = timestamp;
		if (held || delta <= 0) return;

		const next = state.t + delta * state.rate;
		if (next < duration) {
			state.t = next;
			emit("tick");
		} else if (state.loop) {
			state.t = next % duration;
			emit("wrap");
		} else {
			state.t = duration;
			pause();
		}
	}

	function play() {
		if (state.playing) return;
		// poster 에서 멈춰 있다가 재생하면 그 단계 처음부터 보여 준다 (등장 모션과 자막을 건너뛰지 않게)
		if (resume !== null) state.t = resume;
		resume = null;
		if (state.t >= duration) state.t = 0;
		state.playing = true;
		lastTimestamp = null;
		rafId = requestAnimationFrame(tick);
		emit("play");
	}

	function pause() {
		if (!state.playing) return;
		state.playing = false;
		cancelAnimationFrame(rafId);
		emit("pause");
	}

	return {
		state,
		play,
		pause,
		toggle: () => (state.playing ? pause() : play()),
		// resumeAt 을 주지 않은 seek(스크럽, ←/→, Shift+←/→ 등)는 기억한 재생 시작 시각을 지운다
		seek(t, { resumeAt } = {}) {
			state.t = clamp(t, 0, duration);
			resume = Number.isFinite(resumeAt) ? clamp(resumeAt, 0, duration) : null;
			emit("seek");
		},
		setRate(rate) {
			state.rate = rate;
			emit("rate");
		},
		setLoop(loop) {
			state.loop = loop;
			emit("loop");
		},
		// 슬라이더를 끄는 동안 시간을 붙잡아 둔다. 재생 상태는 바꾸지 않는다.
		// 붙잡는 순간만 알린다 (화면은 그대로이고, 효과음이 미리 잡아 둔 예약을 거둔다)
		hold(value) {
			held = value;
			if (value) emit("hold");
		},
		refresh: () => emit("refresh"),
	};
}

// 스테이지 내부 크기(1920x1080)는 그대로 두고 scale 값만 바꾼다. 프레임 크기는 player.css 가
// 화면에 맞춰 정하고, 여기서는 그 크기에 맞는 배율만 계산한다
function fitStage(frameEl, scalerEl, rootEl) {
	const apply = (boxWidth, boxHeight) => {
		if (boxWidth <= 0 || boxHeight <= 0) return;
		const scale = Math.min(boxWidth / STAGE.width, boxHeight / STAGE.height);
		const x = (boxWidth - STAGE.width * scale) / 2;
		const y = (boxHeight - STAGE.height * scale) / 2;
		scalerEl.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
		rootEl.style.setProperty("--xp-frame-w", `${Math.round(boxWidth)}px`);
	};
	const box = frameEl.getBoundingClientRect();
	apply(box.width, box.height);
	new ResizeObserver(([entry]) => {
		apply(entry.contentRect.width, entry.contentRect.height);
	}).observe(frameEl);
}

// 단계 경계마다 트랙에 틈을 낸다. thumb 중심이 지나는 좌표와 같은 식을 쓴다 (player.css 의 .xp-scrub)
function tickGradient(steps, duration) {
	const stops = steps.slice(1).flatMap((step) => {
		const ratio = (step.start / duration).toFixed(5);
		const x = `(var(--xp-thumb) / 2 + (100% - var(--xp-thumb)) * ${ratio})`;
		return [
			`transparent calc(${x} - 1px)`,
			`var(--xk-bg) calc(${x} - 1px)`,
			`var(--xk-bg) calc(${x} + 1px)`,
			`transparent calc(${x} + 1px)`,
		];
	});
	if (stops.length === 0) return "none";
	return `linear-gradient(to right, ${stops.join(", ")})`;
}

// 좁은 화면에서 단계 칩 목록이 가로로 넘치면 현재 칩이 보이게 목록만 민다.
// scrollIntoView 는 페이지 전체를 스크롤시켜 보고 있던 자리를 옮기므로 쓰지 않는다
function revealChip(list, btn) {
	if (!btn || list.scrollWidth <= list.clientWidth) return;
	const box = list.getBoundingClientRect();
	const chip = btn.getBoundingClientRect();
	if (chip.left < box.left) list.scrollLeft += chip.left - box.left;
	else if (chip.right > box.right) list.scrollLeft += chip.right - box.right;
}

// 정지 상태에서 단계로 건너뛰면 보여 줄 시각. 단계 시작 시각에는 제목 · 자막이 막 등장하는 중이라
// (opacity 0) 멈춘 화면이 비어 보인다. stage 가 steps[].poster 를 주면 그 시각을 쓴다
function posterOf(step, enter) {
	const fallback = Math.min(step.start + enter + POSTER_PAD, step.end);
	const poster = Number.isFinite(step.poster) ? step.poster : fallback;
	return clamp(poster, step.start, step.end);
}

// 단계로 건너뛴다. 재생 중이면 단계 시작으로 가서 등장 모션을 보여 주고, 멈춰 있으면 poster 로 가되
// 그대로 재생하면 resumeAt(기본 step.start, 처음부터 · Home 은 0)부터 재생하게 기억해 둔다.
// seek 는 여전히 t 만의 함수이고, 여기서는 플레이어가 어느 t 로 갈지만 고른다
function makeJump(clock, enter) {
	return (step, resumeAt = step?.start) => {
		if (!step) return;
		if (clock.state.playing) clock.seek(step.start);
		else clock.seek(posterOf(step, enter), { resumeAt });
	};
}

// 세로로 든 폰은 전체 화면이어도 폭이 그대로라 스테이지가 거의 커지지 않는다. 화면을 가로로 돌려 키운다.
// 방향을 잠글 수 없는 브라우저(데스크톱, iOS)에서는 아무 일도 하지 않고, 잠금은 전체 화면을 끝내면 풀린다
async function lockLandscape() {
	if (!matchMedia("(max-width: 720px) and (orientation: portrait)").matches)
		return;
	try {
		await screen.orientation.lock("landscape");
	} catch {
		// 돌리지 못해도 전체 화면은 그대로 쓴다
	}
}

function createControls({ clock, stage, dom, rootEl, jump }) {
	const { duration, steps } = stage;
	const { fps } = STAGE;
	const totalFrames = Math.round(duration * fps);
	const { scrub, play, loop, fullscreen, rateBtns, timeNow } = dom;

	dom.timeTotal.textContent = formatTime(duration);

	const stepBtns = steps.map((step, index) => {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "xp-step";
		btn.setAttribute(
			"aria-label",
			`${step.label} ${step.title}, ${formatClock(step.start)}`,
		);
		if (index < 9) btn.setAttribute("aria-keyshortcuts", String(index + 1));
		el(btn, "span", "xp-step-label", step.label);
		el(btn, "span", "xp-step-title", step.title);
		btn.addEventListener("click", () => jump(step));
		const item = document.createElement("li");
		item.append(btn);
		dom.stepList.append(item);
		return btn;
	});

	// 슬라이더는 프레임 번호를 값으로 쓴다. 초 단위에 step 1/30 을 주면 부동소수 오차로
	// max(전체 길이)가 step 의 배수에서 어긋나 끝까지 끌리지 않는다
	scrub.max = String(totalFrames);
	scrub.style.setProperty("--ticks", tickGradient(steps, duration));
	scrub.addEventListener("input", () => clock.seek(scrub.valueAsNumber / fps));
	// 끄는 동안에는 시계가 thumb 을 다시 끌고 가지 않게 붙잡는다. 포인터를 슬라이더 밖에서
	// 놓으면 pointerup 이 슬라이더로 오지 않으므로 window 에서 받는다
	const release = () => clock.hold(false);
	scrub.addEventListener("pointerdown", () => clock.hold(true));
	for (const type of ["pointerup", "pointercancel"]) {
		window.addEventListener(type, release, true);
	}
	for (const type of ["change", "blur"]) scrub.addEventListener(type, release);

	play.addEventListener("click", () => clock.toggle());
	// 처음부터: 재생 중이면 0초로, 멈춰 있으면 첫 단계 poster 를 보여 주고 재생하면 0초부터 (단계 칩과 같은 규칙)
	dom.restart.addEventListener("click", () =>
		jump(steps[0] ?? { start: 0, end: 0 }, 0),
	);
	for (const btn of rateBtns) {
		btn.addEventListener("click", () =>
			clock.setRate(Number(btn.dataset.rate)),
		);
	}
	loop.addEventListener("click", () => clock.setLoop(!clock.state.loop));
	dom.frame.addEventListener("click", () => clock.toggle());

	if (document.fullscreenEnabled) {
		fullscreen.addEventListener("click", () => {
			// 브라우저가 전체 화면을 거부해도 재생에는 영향이 없다
			if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
			else rootEl.requestFullscreen().then(lockLandscape, () => {});
		});
		document.addEventListener("fullscreenchange", () => {
			const on = document.fullscreenElement === rootEl;
			fullscreen.setAttribute("aria-pressed", String(on));
			fullscreen.setAttribute(
				"aria-label",
				on ? "전체 화면 끝내기" : "전체 화면",
			);
		});
		fullscreen.setAttribute("aria-pressed", "false");
	} else {
		fullscreen.hidden = true;
	}

	// 매 프레임 불리므로 값이 바뀐 것만 DOM 에 쓴다
	const shown = {};
	const changed = (key, value) => {
		if (shown[key] === value) return false;
		shown[key] = value;
		return true;
	};

	function sync({ t, playing, rate, loop: looping }) {
		if (changed("playing", playing)) {
			play.dataset.state = playing ? "playing" : "paused";
			play.setAttribute("aria-label", playing ? "일시정지" : "재생");
		}
		if (changed("rate", rate)) {
			for (const btn of rateBtns) {
				btn.setAttribute(
					"aria-pressed",
					String(Number(btn.dataset.rate) === rate),
				);
			}
		}
		if (changed("loop", looping))
			loop.setAttribute("aria-pressed", String(looping));

		const frame = Math.min(totalFrames, Math.floor(t * fps + 1e-6));
		if (changed("frame", frame)) {
			scrub.value = String(frame);
			// 채움 경계는 thumb 과 같은 값(프레임)에서 계산해야 thumb 중심과 정확히 맞는다
			scrub.style.setProperty(
				"--p",
				String(totalFrames > 0 ? frame / totalFrames : 0),
			);
		}
		const timeText = formatTime(t);
		if (changed("time", timeText)) timeNow.textContent = timeText;

		const stepIndex = steps.findLastIndex((step) => t >= step.start);
		if (changed("step", stepIndex)) {
			stepBtns.forEach((btn, index) => {
				if (index === stepIndex) btn.setAttribute("aria-current", "step");
				else btn.removeAttribute("aria-current");
				btn.classList.toggle("is-done", index < stepIndex);
				btn.style.setProperty("--sp", index < stepIndex ? "1" : "0");
			});
			revealChip(dom.stepList, stepBtns[stepIndex]);
		}
		const step = steps[stepIndex];
		if (step) {
			const p = clamp((t - step.start) / (step.end - step.start), 0, 1);
			stepBtns[stepIndex].style.setProperty("--sp", p.toFixed(4));
		}

		// 재생 중에 0.1초마다 값이 바뀌면 스크린 리더가 계속 읽는다. 재생 중에는 초 단위로만 알린다
		const format = playing ? formatClock : formatTime;
		const stepText = step ? `, ${step.label} ${step.title}` : "";
		const valueText = `${format(t)} / ${format(duration)}${stepText}`;
		if (changed("valueText", valueText))
			scrub.setAttribute("aria-valuetext", valueText);
	}

	return { sync };
}

// m 키. 한글 입력 상태에서는 같은 자리 키가 "ㅡ" 로 오므로 영문자가 아니면 물리 키 자리(KeyM)로 본다
const isSoundKey = ({ key, code }) =>
	key === "m" || key === "M" || (code === "KeyM" && !/^[a-z]$/i.test(key));

function bindKeyboard({ clock, steps, jump, sound }) {
	const { fps } = STAGE;
	// 마우스로 눌러서 포커스만 남아 있는 요소. 포커스를 받는 순간 :focus-visible 이
	// 아니었다면 키보드로 옮겨 온 것이 아니다
	let pointerFocused = null;
	document.addEventListener("focusin", (event) => {
		pointerFocused = event.target.matches(":focus-visible")
			? null
			: event.target;
	});

	// Space 를 재생 토글로 처리했으면, 뒤따르는 keyup 이 포커스된 버튼을 누르지 않게 막는다
	let swallowSpaceUp = false;
	document.addEventListener("keyup", (event) => {
		if (event.key !== " " || !swallowSpaceUp) return;
		swallowSpaceUp = false;
		event.preventDefault();
	});

	document.addEventListener("keydown", (event) => {
		if (event.defaultPrevented) return;
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest(TEXT_ENTRY)) return;

		const { key } = event;
		if (key === " ") {
			// 키보드로 포커스를 옮겨 온 버튼 · 링크에서는 Space 가 그 요소를 누르는 키다.
			// 마우스로 누른 뒤 포커스만 남은 버튼에서는 재생 토글이어야 한다. 그러지 않으면
			// 단계 버튼을 누르고 보다가 Space 로 멈추려 할 때 그 단계 처음으로 되돌아간다
			const control = target?.closest(ACTIVATABLE);
			if (control && control !== pointerFocused) return;
			event.preventDefault();
			swallowSpaceUp = true;
			if (!event.repeat) clock.toggle();
		} else if (key === "ArrowLeft" || key === "ArrowRight") {
			// 슬라이더에 포커스가 있으면 브라우저도 값을 옮긴다. 두 번 움직이지 않게 여기서만 처리한다
			event.preventDefault();
			const direction = key === "ArrowLeft" ? -1 : 1;
			if (event.shiftKey) {
				const frame = Math.round(clock.state.t * fps) + direction;
				clock.pause();
				clock.seek(frame / fps);
			} else {
				clock.seek(clock.state.t + direction);
			}
		} else if (key === "Home") {
			event.preventDefault();
			jump(steps[0] ?? { start: 0, end: 0 }, 0);
		} else if (!event.shiftKey && /^[1-9]$/.test(key)) {
			jump(steps[Number(key) - 1]);
		} else if (isSoundKey(event)) {
			if (!event.repeat) sound.toggle();
		}
	});
}

// ───────────────────────── 효과음 ─────────────────────────

function readSoundPref() {
	try {
		return localStorage.getItem(SOUND_KEY) === "on";
	} catch {
		// 저장소를 막은 브라우저에서는 기본값(꺼짐)으로 시작한다
		return false;
	}
}

function writeSoundPref(on) {
	try {
		localStorage.setItem(SOUND_KEY, on ? "on" : "off");
	} catch {
		// 기억하지 못해도 이 페이지 안에서는 토글이 그대로 동작한다
	}
}

function cueProblem(cue, last, duration) {
	if (!cue || typeof cue !== "object") return "객체가 아니다";
	if (!CUE_IDS.includes(cue.id)) {
		return `id ${JSON.stringify(cue.id)} 가 ${CUE_IDS.join(" · ")} 중 하나가 아니다`;
	}
	// t 는 타임라인 상수로 계산한 부동소수(80.39999… 등)라 경계와 순서는 TIME_EPS 만큼 너그럽게 본다
	if (
		!Number.isFinite(cue.t) ||
		cue.t < -TIME_EPS ||
		cue.t > duration + TIME_EPS
	) {
		return `t ${cue.t} 가 0 ~ ${duration} 밖이다`;
	}
	if (cue.t < last - TIME_EPS) {
		return `t ${cue.t} 가 앞 큐(${last})보다 이르다`;
	}
	// gain 이 1 이면 키를 빼도 된다 (null 도 기본값으로 본다)
	if (
		cue.gain != null &&
		!(typeof cue.gain === "number" && cue.gain >= CUE_GAIN_MIN && cue.gain <= 1)
	) {
		return `gain ${cue.gain} 가 ${CUE_GAIN_MIN} ~ 1 밖이다`;
	}
	return null;
}

// 편의 cues 를 검사해 player 의 step 큐(단계 경계, t=0 제외)와 합쳐 t 순으로 둔다. 잘못된 큐는 그 큐만
// 빼고 무엇이 왜 빠졌는지 경고 한 줄로 알린다. 소리가 꺼져 있어도 검사해서 편을 만드는 사람이 바로 본다
function buildCues({ cues, steps, duration }) {
	const list = [];
	const problems = [];
	if (Array.isArray(cues)) {
		let last = Number.NEGATIVE_INFINITY;
		cues.forEach((cue, index) => {
			const problem = cueProblem(cue, last, duration);
			if (problem) {
				problems.push(`#${index} ${problem}`);
				return;
			}
			last = Math.max(last, cue.t);
			// 편의 큐 객체는 읽기만 한다. 플레이어가 쓰는 값은 새 객체에 옮기고, "이미 냈다" 는 상태는
			// 큐에 적지 않고 createSound 의 처리 경계(from)로만 둔다
			list.push({
				t: clamp(cue.t, 0, duration),
				id: cue.id,
				gain: cue.gain ?? 1,
			});
		});
	} else if (cues != null) {
		problems.push("cues 가 배열이 아니다");
	}
	if (problems.length > 0) {
		console.warn(`stage.cues 의 잘못된 큐를 건너뛴다: ${problems.join("; ")}`);
	}
	for (const step of steps) {
		if (step.start > 0 && step.start < duration) {
			list.push({ t: step.start, id: "step", gain: 1 });
		}
	}
	// 같은 시각이면 편의 큐가 앞에 온다 (sort 는 안정 정렬)
	return list.sort((a, b) => a.t - b.t);
}

// 6개 소리를 받아 decode 한다. webm(Opus)을 먼저 쓰고, 브라우저가 Opus 를 못 튼다고 하거나 받기 · decode 에
// 실패하면 mp3 를 쓴다 (earshot 데모와 같은 방식). 첫 파일(step)이 어느 형식으로도 안 되면 나머지는
// 받지 않는다. 폴더가 통째로 없을 때 실패한 요청을 늘리지 않으려는 것이다. 실패하면 그 id 로 reject 한다
async function loadSfx(ctx) {
	const opus =
		document.createElement("audio").canPlayType('audio/webm; codecs="opus"') !==
		"";
	let exts = opus ? ["webm", "mp3"] : ["mp3"];
	const load = async (id) => {
		for (const ext of exts) {
			try {
				const response = await fetch(new URL(`${id}.${ext}`, SFX_BASE));
				if (!response.ok) continue;
				const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
				return { id, buffer, ext };
			} catch {
				// 다음 형식으로 넘어간다. 실패는 토글의 title 로만 알린다
			}
		}
		throw id;
	};
	const [first, ...rest] = SFX_IDS;
	const head = await load(first);
	// 첫 파일이 된 형식을 나머지에서도 먼저 쓴다
	exts = [head.ext, ...exts.filter((ext) => ext !== head.ext)];
	const loaded = [head, ...(await Promise.all(rest.map(load)))];
	return new Map(loaded.map(({ id, buffer }) => [id, buffer]));
}

const SOUND_TITLES = {
	off: "소리 켜기 (m)",
	on: "소리 끄기 (m)",
	loading: "효과음을 불러오는 중 (m 으로 끄기)",
	// 브라우저는 사용자가 페이지를 조작하기 전에는 소리를 막는다
	waiting:
		"소리 켜짐. 페이지를 한 번 누르거나 키를 누르면 그때부터 난다 (m 으로 끄기)",
};

// 재생 중 시계가 앞으로 지나가는 구간의 큐만 낸다. 시계는 rAF 로 흐르므로 매 tick 에 앞으로
// SCHEDULE_AHEAD 초 안에 올 큐를 AudioContext 시각에 미리 예약한다 (시계 하나가 그리는 일과 소리를 함께
// 이끈다). 정지 · seek · 속도 · 반복 바꿈 · 슬라이더 붙잡기 때는 화면이 아직 닿지 않은 예약을 거둔다.
// 반복은 바퀴마다 duration 을 더한 "펼친 시각" u 로 다뤄서, 끝 → 0 경계를 넘는 예약도 같은 비교로 한다
function createSound({ button, text, cues, duration, startAt }) {
	const AudioCtor = window.AudioContext ?? window.webkitAudioContext;
	let failure = AudioCtor
		? ""
		: "이 브라우저는 Web Audio 를 지원하지 않아 소리를 낼 수 없다";
	let enabled = !failure && readSoundPref();
	let ctx = null;
	let master = null;
	let buffers = null;
	let loading = false;
	let active = false;

	let clock = { playing: false, rate: 1, loop: true };
	let lap = 0;
	let lastU = startAt;
	// 큐 처리 경계. u 가 from 보다 앞인 큐(inclusive 가 아니면 같은 것까지)는 이미 냈거나 건너뛴 것이다
	let from = startAt;
	let inclusive = true;
	// 예약했지만 아직 끝나지 않은 소리: { u, when, src, gain }
	const pending = new Set();
	let audioSeen = -1;
	let audioSeenAt = 0;

	function phase() {
		if (failure) return "unavailable";
		if (!enabled) return "off";
		if (active) return "on";
		return loading ? "loading" : "waiting";
	}

	function render() {
		const current = phase();
		button.dataset.sound = current;
		button.setAttribute("aria-pressed", String(enabled));
		text.textContent = enabled ? "켜짐" : "꺼짐";
		button.title = failure || SOUND_TITLES[current];
		if (failure) button.setAttribute("aria-disabled", "true");
		else button.removeAttribute("aria-disabled");
	}

	function unschedule(entry) {
		pending.delete(entry);
		entry.src.onended = null;
		entry.src.stop();
		entry.src.disconnect();
		entry.gain?.disconnect();
	}

	// 화면 시계가 아직 닿지 않은(u 뒤) 예약을 거두고, 그 큐들을 다시 낼 수 있게 경계를 되돌린다.
	// 오디오 시계로 이미 시작된 소리는 끊지 않고 낸 것으로 친다. 그래야 한 큐가 두 번 나지 않는다
	function cancelAfter(u) {
		if (!ctx) return;
		const now = ctx.currentTime;
		for (const entry of [...pending]) {
			if (entry.u <= u || entry.when <= now) continue;
			unschedule(entry);
			if (entry.u < from || (entry.u === from && !inclusive)) {
				from = entry.u;
				inclusive = true;
			}
		}
	}

	// 건너뛴 자리에서 다시 시작한다. 지나간 큐는 몰아서 내지 않고, 그 자리에 놓인 큐는 낸다.
	// 단계 start 로 건너뛰었을 때 그 시각에 단 큐가 80.39999… 처럼 조금 앞에 있어도 빠지지 않게
	// TIME_EPS 만큼 앞에서부터 본다
	function restartAt(u) {
		cancelAfter(lastU);
		from = u - TIME_EPS;
		inclusive = true;
		audioSeen = -1;
	}

	function fire(cue, cueU, u, now) {
		const src = ctx.createBufferSource();
		src.buffer = buffers.get(cue.id);
		let gain = null;
		if (cue.gain !== 1) {
			gain = ctx.createGain();
			gain.gain.value = cue.gain;
			gain.connect(master);
			src.connect(gain);
		} else {
			src.connect(master);
		}
		// 재생 속도는 간격에만 반영한다. playbackRate 는 건드리지 않아 음 높이는 그대로다.
		// 한 프레임 안쪽으로 이미 지난 큐는 바로 낸다
		const when = now + Math.max(0, (cueU - u) / clock.rate);
		const entry = { u: cueU, when, src, gain };
		src.onended = () => {
			pending.delete(entry);
			src.disconnect();
			gain?.disconnect();
		};
		pending.add(entry);
		src.start(when);
	}

	function schedule(u) {
		const now = ctx.currentTime;
		const wall = performance.now();
		if (now !== audioSeen) {
			audioSeen = now;
			audioSeenAt = wall;
		} else if (wall - audioSeenAt > AUDIO_STALL_MS) {
			// 오디오 시계가 멈춰 있다. 예약을 거두고, 시계가 다시 가면 그때 자리부터 낸다
			cancelAfter(Number.NEGATIVE_INFINITY);
			from = u;
			inclusive = false;
			return;
		}
		let to = u + SCHEDULE_AHEAD * clock.rate;
		if (!clock.loop) to = Math.min(to, (lap + 1) * duration + END_PAD);
		const firstLap = Math.max(0, Math.floor(from / duration) - 1);
		const lastLap = clock.loop ? Math.floor(to / duration) : lap;
		for (let k = firstLap; k <= lastLap; k++) {
			for (const cue of cues) {
				const cueU = k * duration + cue.t;
				if (cueU >= to) break;
				if (cueU < from || (cueU === from && !inclusive)) continue;
				fire(cue, cueU, u, now);
			}
		}
		if (to >= from) {
			from = to;
			inclusive = true;
		}
	}

	function refreshActive() {
		const next =
			enabled && buffers !== null && ctx !== null && ctx.state === "running";
		if (next !== active) {
			active = next;
			if (active) {
				// 켜지는 순간의 자리부터 낸다. 꺼져 있던 동안 지나간 큐는 내지 않는다
				from = lastU - TIME_EPS;
				inclusive = true;
				audioSeen = -1;
			} else {
				cancelAfter(Number.NEGATIVE_INFINITY);
			}
		}
		render();
	}

	function fail(message) {
		failure = message;
		enabled = false;
		loading = false;
		// 다음 방문에 같은 실패를 되풀이하지 않게 꺼짐으로 기억한다
		writeSoundPref(false);
		if (ctx) {
			cancelAfter(Number.NEGATIVE_INFINITY);
			ctx.removeEventListener("statechange", refreshActive);
			ctx.close().catch(() => {});
			ctx = null;
		}
		refreshActive();
	}

	// 사용자 조작 안에서만 부른다. 브라우저는 조작 없이 만든 AudioContext 를 멈춰 두고 콘솔에 경고한다
	function wake() {
		if (!enabled || failure) return;
		if (!ctx) {
			try {
				ctx = new AudioCtor();
			} catch {
				fail("오디오 출력을 열지 못해 소리를 낼 수 없다");
				return;
			}
			master = ctx.createGain();
			master.gain.value = MASTER_GAIN;
			master.connect(ctx.destination);
			ctx.addEventListener("statechange", refreshActive);
		}
		// 멈춘 시계를 다시 켜 달라는 요청이다. 거절돼도 다음 조작에서 또 부른다
		if (ctx.state !== "running") ctx.resume().catch(() => {});
		if (!buffers && !loading) {
			loading = true;
			const owner = ctx;
			loadSfx(owner).then(
				(loaded) => {
					if (ctx !== owner) return;
					buffers = loaded;
					loading = false;
					refreshActive();
				},
				(id) => {
					if (ctx !== owner) return;
					fail(
						`효과음 파일을 받지 못해 소리를 낼 수 없다 (kit/sfx/${id}.webm · ${id}.mp3)`,
					);
				},
			);
		}
		refreshActive();
	}

	function toggle() {
		if (failure) return;
		enabled = !enabled;
		writeSoundPref(enabled);
		if (enabled) {
			wake();
		} else {
			refreshActive();
			// 끄면 바로 조용해진다. 다시 켜면 resume 한다
			ctx?.suspend().catch(() => {});
		}
	}

	// localStorage 가 켜짐이면 첫 조작(재생 버튼, 화면 클릭, 키)에서 AudioContext 를 만든다. 그 전에는
	// 조용히 있는다. 사용자 활성화가 없는 입력(수정 키만 누름 등)에서는 만들지 않는다.
	// navigator.userActivation 이 없는 브라우저에서는 수정 키 · Esc 만 걸러 낸다
	const onGesture = (event) => {
		if (!enabled || failure) return;
		if (ctx?.state === "running" && (buffers || loading)) return;
		if (navigator.userActivation) {
			if (!navigator.userActivation.isActive) return;
		} else if (event.type === "keydown" && INERT_KEYS.has(event.key)) {
			return;
		}
		wake();
	};
	window.addEventListener("click", onGesture);
	window.addEventListener("keydown", onGesture);
	button.addEventListener("click", toggle);
	render();

	return {
		toggle,
		update(state, reason) {
			clock = state;
			if (reason === "wrap") lap += 1;
			const u = lap * duration + state.t;
			if (active) {
				if (reason === "tick" || reason === "wrap") schedule(u);
				else if (reason === "seek" || (reason === "play" && u !== lastU)) {
					restartAt(u);
				} else if (reason !== "refresh" && reason !== "play") {
					cancelAfter(u);
				}
			}
			lastU = u;
		},
	};
}

function showError(dom, error) {
	// SyntaxError 같은 종류 이름이 있어야 "stage.js 문법 오류" 인지 바로 안다
	let message = String(error);
	if (error instanceof Error) {
		message =
			error.name && error.name !== "Error"
				? `${error.name}: ${error.message}`
				: error.message;
	}
	console.error(error);
	dom.error.textContent = "";
	el(dom.error, "strong", "xp-error-title", "스테이지를 불러오지 못했다.");
	el(dom.error, "span", "xp-error-message", message);
	dom.error.hidden = false;
	dom.mount.hidden = true;
	// 그릴 스테이지가 없으면 컨트롤과 단축키도 쓸 수 없다
	dom.controls.hidden = true;
	dom.keys.hidden = true;
}

// createStage 는 함수 그대로 받는 것이 기본이다. stage.js 를 정적 import 하면 그 모듈의 로드 실패
// (404, 문법 오류)는 player.js 까지 실행되지 않게 만들어 여기서 잡을 수 없다. 그것까지 오류 문구로
// 보여 주려면 import("./stage.js") 처럼 모듈(또는 함수)로 resolve 되는 Promise 를 넘기면 된다
async function resolveCreateStage(input) {
	let value = await input;
	if (
		value &&
		typeof value === "object" &&
		typeof value.createStage === "function"
	) {
		value = value.createStage;
	}
	if (typeof value !== "function") {
		throw new Error("createStage 함수를 찾지 못했다");
	}
	return value;
}

function validateStage(stage) {
	if (!stage || typeof stage.seek !== "function") {
		throw new Error("createStage 가 seek(t) 를 가진 객체를 돌려주지 않았다");
	}
	if (!(stage.duration > 0)) {
		throw new Error(`stage.duration 이 올바르지 않다: ${stage.duration}`);
	}
	if (!Array.isArray(stage.steps)) {
		throw new Error("stage.steps 가 배열이 아니다");
	}
}

export async function mountPlayer(rootEl, createStage, { title = "" } = {}) {
	const dom = buildDom(rootEl, title);
	if (title && !document.title) document.title = title;
	const startTime = readStartTime();

	let stage;
	let startAt = 0;
	let resumeAt = null;
	let enter = 0;
	try {
		// WebKit 은 theme.css 가 @import 하는 시트를 받기 전에 module 을 실행한다. 그때 스테이지를 만들면
		// 디자인 값이 전부 비어 있으므로, 테마가 적용될 때까지 기다린 다음 createStage 를 부른다
		const [factory, themed] = await Promise.all([
			resolveCreateStage(createStage),
			themeReady({ timeout: THEME_TIMEOUT }),
		]);
		if (!themed) {
			throw new Error(
				`kit/theme.css 가 ${THEME_TIMEOUT / 1000}초 안에 적용되지 않았다`,
			);
		}
		enter = readTheme().motion.enter || 0;
		// 스테이지를 만든 다음에 축소한다. 만드는 동안 스테이지가 레이아웃을 재더라도
		// 원래 크기(1920x1080) 기준이어야 한다
		stage = factory(dom.mount);
		validateStage(stage);
		// ?t= 는 적힌 시각 그대로. 움직임 줄이기 설정으로 멈춘 채 시작하면 첫 단계 poster 를 보여 주고,
		// 그대로 재생하면 0초부터 재생한다
		const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (startTime !== null) startAt = startTime;
		else if (reduced && stage.steps[0]) {
			startAt = posterOf(stage.steps[0], enter);
			resumeAt = 0;
		}
		startAt = clamp(startAt, 0, stage.duration);
		stage.seek(startAt);
	} catch (error) {
		fitStage(dom.frame, dom.scaler, rootEl);
		showError(dom, error);
		return { error };
	}
	fitStage(dom.frame, dom.scaler, rootEl);

	// 큐 검사는 소리가 꺼져 있어도 한다. 소리를 켜기 전에는 파일도 AudioContext 도 만들지 않는다
	const sound = createSound({
		button: dom.sound,
		text: dom.soundText,
		cues: buildCues(stage),
		duration: stage.duration,
		startAt,
	});
	let controls;
	let failed = false;
	const clock = createClock({
		duration: stage.duration,
		startAt,
		resumeAt,
		onUpdate(state, reason) {
			if (failed) return;
			// hold 는 화면이 그대로라 다시 그리지 않는다
			if (reason !== "hold") {
				try {
					stage.seek(state.t);
				} catch (error) {
					// 재생 중에 seek 가 던지면 매 프레임 같은 오류가 쌓인다. 처음 한 번만 알리고 멈춘다
					failed = true;
					clock.pause();
					sound.update(state, "pause");
					showError(dom, error);
					return;
				}
				controls.sync(state);
			}
			sound.update(state, reason);
		},
	});
	const jump = makeJump(clock, enter);
	controls = createControls({ clock, stage, dom, rootEl, jump });
	bindKeyboard({ clock, steps: stage.steps, jump, sound });

	// 웹폰트를 기다리는 동안 빈 화면 대신 대체 글꼴로 첫 프레임을 보여 주고, 글꼴이 오면 다시 그린다
	clock.refresh();
	const autoplay =
		startTime === null &&
		!matchMedia("(prefers-reduced-motion: reduce)").matches;
	await Promise.resolve(stage.ready).catch((error) => {
		// 글꼴을 받지 못해도 대체 글꼴로 재생은 된다
		console.warn("스테이지 웹폰트를 불러오지 못했다:", error);
	});
	rootEl.classList.add("is-ready");
	clock.refresh();
	if (autoplay) clock.play();
	return { clock, stage, sound };
}
