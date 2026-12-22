// HyperFrames 데모 페이지 동작: 플레이어 · 타임라인 · 소스 편집 · MP4 동기화 · 결정적 렌더 시뮬레이션
//
// 플레이어에는 컴포지션을 src 가 아니라 srcdoc 으로 넘긴다.
// @hyperframes/player 0.10.15 에서 src 로 주면 런타임이 주입되지 않아 루트 timeline 만 움직이고
// 중첩 컴포지션(장면) timeline 은 seek 되지 않았다. srcdoc 이면 player 가 hyperframe.runtime 을 넣어 준다.

const COMPOSITION_URL = "./composition/index.html";

const $ = (sel, root = document) => root.querySelector(sel);
const pad = (n, w = 2) => String(n).padStart(w, "0");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const el = (tag, cls, text) => {
	const node = document.createElement(tag);
	if (cls) node.className = cls;
	if (text != null) node.textContent = text;
	return node;
};
// 초 → 00:03.50
const timecode = (t) => {
	const cs = Math.max(0, Math.floor(t * 100 + 1e-6));
	return `${pad(Math.floor(cs / 6000))}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
};
const secs = (t) => `${Number(t.toFixed(2))}s`;

/* ------------------------------------------------------------------ */
/* 컴포지션 파싱: data-* 속성만 읽어 타임라인 모델을 만든다             */
/* ------------------------------------------------------------------ */

function parseComposition(src) {
	const doc = new DOMParser().parseFromString(src, "text/html");
	const root = doc.querySelector("[data-composition-id]");
	if (!root)
		throw new Error("data-composition-id 가 붙은 루트 요소가 없습니다");

	// 루트 timeline 에 바로 속한 요소만: 중첩 컴포지션 안쪽은 그 컴포지션의 local 시간이다
	const owner = (node) => node.parentElement?.closest("[data-composition-id]");
	const timed = [...root.querySelectorAll("[data-start]")].filter(
		(node) => owner(node) === root,
	);
	const byId = new Map(timed.filter((n) => n.id).map((n) => [n.id, n]));

	const durationOf = (node) => {
		const d = Number(node.dataset.duration);
		if (Number.isFinite(d)) return d;
		return node.tagName === "IMG" ? 3 : NaN; // 이미지 기본 3초, 미디어는 원본 길이(여기선 모름)
	};
	// "2.8" · "intro" · "intro + 0.5" · "intro - 0.5"
	const startOf = (node, seen = new Set()) => {
		const v = (node.dataset.start ?? "0").trim();
		if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
		const m = v.match(/^([A-Za-z_][\w-]*)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/);
		if (!m) return NaN;
		const ref = byId.get(m[1]);
		if (!ref || seen.has(ref)) return NaN;
		seen.add(node);
		const end = startOf(ref, seen) + durationOf(ref);
		return m[2] ? end + (m[2] === "+" ? 1 : -1) * Number(m[3]) : end;
	};

	const items = timed.map((node) => {
		const tag = node.tagName.toLowerCase();
		return {
			id: node.id || `<${tag}>`,
			start: startOf(node),
			duration: durationOf(node),
			track: Number(node.dataset.trackIndex) || 0,
			kind: node.hasAttribute("data-composition-id")
				? "comp"
				: ["video", "audio", "img"].includes(tag)
					? "media"
					: "clip",
			tag,
		};
	});

	const ends = items
		.map((i) => i.start + i.duration)
		.filter((v) => Number.isFinite(v));
	const duration = Number(root.dataset.duration) || Math.max(0, ...ends) || 1;
	for (const i of items) {
		if (!Number.isFinite(i.start)) i.start = 0;
		if (!Number.isFinite(i.duration))
			i.duration = Math.max(0, duration - i.start);
	}
	return {
		rootId: root.dataset.compositionId,
		ids: [root, ...root.querySelectorAll("[data-composition-id]")].map(
			(node) => node.dataset.compositionId,
		),
		duration,
		fps: Number(root.dataset.fps) || 30,
		width: Number(root.dataset.width) || 1920,
		height: Number(root.dataset.height) || 1080,
		items,
	};
}

/* ------------------------------------------------------------------ */
/* 01 · 데모: 플레이어 + 타임라인 + 소스 편집 + 렌더된 MP4              */
/* ------------------------------------------------------------------ */

const player = $("#hf-player");
const video = $("#hf-video");
const editor = $("#hf-source");
const statusEl = $("#hf-status");
const rows = $("#tl-rows");
const readout = $("#tl-readout");
const activeEl = $("#tl-active");
const playBtn = $("#tl-play");
const syncBox = $("#hf-sync");
const staleBadge = $("#mp4-stale");

let original = "";
let model = null;
let bars = [];
let lastFrame = -1;
let accentToggle = false;
let orderToggle = false;
let resume = null; // 다시 불러온 뒤 되돌릴 재생 위치와 상태

const setStatus = (text, isError = false) => {
	statusEl.textContent = text;
	statusEl.classList.toggle("err", isError);
};

const frameOf = (t) =>
	clamp(
		Math.floor(t * model.fps + 1e-6),
		0,
		Math.round(model.duration * model.fps) - 1,
	);

function renderTimeline(m) {
	rows.replaceChildren();
	bars = [];
	const pct = (t) => `${(t / m.duration) * 100}%`;

	rows.append(el("div", "tl-label", "sec"));
	const ruler = el("div", "tl-lane tl-ruler");
	for (let s = 0; s <= Math.floor(m.duration + 1e-9); s++) {
		const tick = el("span", "tick", String(s));
		tick.style.left = pct(s);
		ruler.append(tick);
	}
	rows.append(ruler);

	const addRow = (label, sub, items) => {
		const lab = el("div", "tl-label");
		lab.append(el("b", null, label), el("span", null, sub));
		const lane = el("div", "tl-lane");
		for (const item of items) {
			const bar = el("div", `bar k-${item.kind}`);
			bar.style.left = pct(item.start);
			bar.style.width = pct(item.duration);
			bar.title = `${item.id} · ${secs(item.start)} → ${secs(item.start + item.duration)}`;
			bar.append(
				el("b", null, item.kind === "root" ? item.id : `#${item.id}`),
				el(
					"span",
					null,
					`${secs(item.start)}–${secs(item.start + item.duration)}`,
				),
			);
			lane.append(bar);
			bars.push({ bar, item });
		}
		rows.append(lab, lane);
	};

	addRow("main", "root", [
		{
			id: `${m.rootId} · ${m.width}×${m.height}`,
			start: 0,
			duration: m.duration,
			kind: "root",
		},
	]);
	const tracks = [...new Set(m.items.map((i) => i.track))].sort(
		(a, b) => a - b,
	);
	for (const track of tracks) {
		const items = m.items.filter((i) => i.track === track);
		const kinds = [
			...new Set(items.map((i) => (i.kind === "comp" ? "comp" : i.tag))),
		];
		addRow(`track ${track}`, kinds.join(" · "), items);
	}
	rows.append(el("div", "tl-playhead"));

	rows.setAttribute("aria-valuemax", String(m.duration));
	lastFrame = -1;
	paint(player.currentTime || 0);
}

function paint(t) {
	if (!model) return;
	const f = frameOf(t);
	if (f === lastFrame) return;
	lastFrame = f;
	const ft = f / model.fps;
	rows.style.setProperty("--p", String(ft / model.duration));
	const total = Math.round(model.duration * model.fps);
	readout.innerHTML = `<b>${timecode(ft)}</b> · frame <b>${pad(f, 3)}</b> / ${total} · ${model.fps} fps`;
	rows.setAttribute("aria-valuenow", ft.toFixed(3));
	rows.setAttribute("aria-valuetext", `${timecode(ft)}, frame ${f}`);

	const active = [];
	for (const { bar, item } of bars) {
		const on = ft >= item.start && ft < item.start + item.duration;
		bar.classList.toggle("on", on);
		if (on && item.kind !== "root")
			active.push(`#${item.id} ${(ft - item.start).toFixed(2)}s`);
	}
	activeEl.textContent = active.length
		? `local 시간 → ${active.join(" · ")}`
		: "";
}

const timelineKeys = () => {
	try {
		return Object.keys(player.iframeElement?.contentWindow?.__timelines ?? {});
	} catch {
		return [];
	}
};

function load(src) {
	try {
		model = parseComposition(src);
	} catch (err) {
		setStatus(`적용하지 않음: ${err.message}`, true);
		return;
	}
	// 준비되기 전에 연달아 적용하면 처음 기억한 위치를 그대로 쓴다
	if (!firstReady)
		resume ??= { time: player.currentTime || 0, playing: !player.paused };
	renderTimeline(model);
	setStatus("불러오는 중…");
	player.setAttribute("srcdoc", src);
	const edited = src !== original;
	staleBadge.hidden = !edited;
}

// 처음 준비되면: 화면에 보일 때 한 번 자동 재생 (모션 줄이기 설정이면 장면이 보이는 1.5초에 멈춰 둔다)
let firstReady = true;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
function startWhenVisible() {
	if (reduceMotion) {
		player.seek(1.5);
		return;
	}
	const io = new IntersectionObserver(
		([entry]) => {
			if (!entry.isIntersecting) return;
			io.disconnect();
			if (player.paused) player.play();
		},
		{ threshold: 0.5 },
	);
	io.observe(player);
}

player.addEventListener("ready", (e) => {
	if (firstReady) {
		firstReady = false;
		startWhenVisible();
	}
	if (resume) {
		const { time, playing } = resume;
		resume = null;
		seekTo(time);
		if (playing) player.play();
	}
	syncPlayLabel();
	lastFrame = -1;
	paint(player.currentTime || 0);
	const keys = timelineKeys();
	const d = e.detail ?? {};
	const missing = model.ids.filter((id) => !keys.includes(id));
	if (missing.length) {
		setStatus(
			`등록되지 않은 timeline: ${missing.join(", ")} · 스크립트 오류나 composition id 를 확인하세요`,
			true,
		);
		return;
	}
	setStatus(
		`준비됨 · ${d.duration ?? model.duration}s · ${d.compositionWidth ?? model.width}×${d.compositionHeight ?? model.height}` +
			` · 등록된 timeline ${keys.length}개 (${keys.join(", ")})`,
	);
});
player.addEventListener("error", (e) => {
	setStatus(`플레이어 오류: ${e.detail?.message ?? "알 수 없음"}`, true);
});

// 플레이어 시간을 매 프레임 읽어 타임라인에 반영한다 (화면에 보일 때만)
let demoVisible = true;
new IntersectionObserver(([entry]) => {
	demoVisible = entry.isIntersecting;
}).observe($("#demo"));
const loop = () => {
	if (demoVisible && model) paint(player.currentTime || 0);
	requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

// 타임라인 드래그 · 키보드로 seek
const seekTo = (t) => {
	if (!model) return;
	const last = (Math.round(model.duration * model.fps) - 1) / model.fps;
	player.seek(clamp(t, 0, last));
};
const timeAtPointer = (clientX) => {
	const lane = rows.querySelector(".tl-lane");
	const r = lane.getBoundingClientRect();
	return clamp((clientX - r.left) / r.width, 0, 1) * model.duration;
};
rows.addEventListener("pointerdown", (e) => {
	if (!model) return;
	rows.setPointerCapture(e.pointerId);
	seekTo(timeAtPointer(e.clientX));
	const move = (ev) => seekTo(timeAtPointer(ev.clientX));
	const up = () => {
		rows.removeEventListener("pointermove", move);
		rows.removeEventListener("pointerup", up);
		rows.removeEventListener("pointercancel", up);
	};
	rows.addEventListener("pointermove", move);
	rows.addEventListener("pointerup", up);
	rows.addEventListener("pointercancel", up);
});
const stepFrames = (n) => {
	if (!model) return;
	const f = frameOf(player.currentTime || 0) + n;
	seekTo(f / model.fps);
};
rows.addEventListener("keydown", (e) => {
	if (!model) return;
	const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
	if (step) {
		e.preventDefault();
		stepFrames(e.shiftKey ? step * model.fps : step);
	} else if (e.key === "Home" || e.key === "End") {
		e.preventDefault();
		seekTo(e.key === "Home" ? 0 : model.duration);
	} else if (e.key === " ") {
		e.preventDefault();
		togglePlay();
	}
});
$("#tl-prev").addEventListener("click", () => stepFrames(-1));
$("#tl-next").addEventListener("click", () => stepFrames(1));
const togglePlay = () => (player.paused ? player.play() : player.pause());
playBtn.addEventListener("click", togglePlay);
const syncPlayLabel = () => {
	const playing = !player.paused;
	playBtn.textContent = playing ? "❚❚ 정지" : "▶ 재생";
	playBtn.setAttribute("aria-pressed", String(playing));
};
player.addEventListener("play", syncPlayLabel);
player.addEventListener("pause", syncPlayLabel);
player.addEventListener("ended", syncPlayLabel);

// 렌더된 MP4 를 HTML 재생과 맞춘다
const followPlayer = () => {
	if (!syncBox.checked || !video.duration) return;
	const t = player.currentTime || 0;
	if (player.paused) {
		if (!video.paused) video.pause();
		// 프레임 경계로 seek 하면 앞 프레임이 나올 수 있어 프레임 한가운데로 맞춘다
		const mid = (frameOf(t) + 0.5) / model.fps;
		if (Math.abs(video.currentTime - mid) > 1e-3) video.currentTime = mid;
	} else {
		if (Math.abs(video.currentTime - t) > 0.25) video.currentTime = t;
		if (video.paused) video.play().catch(() => {});
	}
};
for (const ev of ["play", "pause", "timeupdate", "ended"]) {
	player.addEventListener(ev, followPlayer);
}

// 탭: 렌더된 MP4 / 소스 편집
const tabs = [...document.querySelectorAll('#hf-tabs [role="tab"]')];
for (const tab of tabs) {
	tab.addEventListener("click", () => selectTab(tab));
	tab.addEventListener("keydown", (e) => {
		const i = tabs.indexOf(tab);
		const j = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key];
		if (j == null) return;
		e.preventDefault();
		const next = tabs[(j + tabs.length) % tabs.length];
		selectTab(next);
		next.focus();
	});
}
let editorRevealed = false;
function selectTab(tab) {
	for (const t of tabs) {
		const on = t === tab;
		t.setAttribute("aria-selected", String(on));
		t.tabIndex = on ? 0 : -1;
		document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
	}
	// 소스를 처음 열면 머리 주석 대신 장면 host 들이 보이게 한다
	if (tab.id === "tab-src" && !editorRevealed) {
		editorRevealed = true;
		reveal('id="write"');
	}
}

// 편집기에서 needle 이 있는 줄을 위쪽에 보이게 스크롤
function reveal(needle) {
	const i = editor.value.indexOf(needle);
	if (i < 0) return;
	const line = editor.value.slice(0, i).split("\n").length - 1;
	const lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
	editor.scrollTop = Math.max(0, (line - 2) * lh);
}

// 소스 편집과 프리셋
const setHostAttr = (src, id, attr, value) =>
	src.replace(
		new RegExp(`(<[^>]*\\bid="${id}"[^>]*?\\b${attr}=")([^"]*)(")`),
		`$1${value}$3`,
	);
const apply = () => load(editor.value);
$("#hf-apply").addEventListener("click", apply);
editor.addEventListener("keydown", (e) => {
	if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
		e.preventDefault();
		apply();
	}
});
$("#hf-reset").addEventListener("click", () => {
	editor.value = original;
	accentToggle = false;
	orderToggle = false;
	apply();
});
$("#preset-order").addEventListener("click", () => {
	// host 의 data-start 만 바꾼다. 장면 timeline 은 local 시간이라 애니메이션이 장면을 따라간다
	orderToggle = !orderToggle;
	const starts = orderToggle
		? { render: "0", write: "2.6", seek: "5.4" }
		: { write: "0", seek: "2.8", render: "5.4" };
	let src = editor.value;
	for (const [id, v] of Object.entries(starts))
		src = setHostAttr(src, id, "data-start", v);
	editor.value = src;
	reveal('id="write"');
	apply();
});
$("#preset-accent").addEventListener("click", () => {
	accentToggle = !accentToggle;
	editor.value = editor.value.replace(
		/const ACCENT = "#[0-9a-fA-F]{6}"/,
		`const ACCENT = "${accentToggle ? "#4f8cff" : "#ff6b3d"}"`,
	);
	reveal("const ACCENT");
	apply();
});

async function boot() {
	try {
		const res = await fetch(COMPOSITION_URL);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		original = await res.text();
	} catch (err) {
		setStatus(`컴포지션을 불러오지 못했습니다: ${err.message}`, true);
		return;
	}
	editor.value = original;
	load(original);
}
boot();

/* ------------------------------------------------------------------ */
/* 03 · 렌더 시뮬레이션: wall clock 으로 읽기 vs frame / fps 로 계산     */
/* (이 페이지가 canvas 로 직접 그리는 흉내이며 HyperFrames 코드가 아니다) */
/* ------------------------------------------------------------------ */

// 장면은 320×180 좌표로 그리고 화면 · 캡처 버퍼는 2배 해상도(SCALE)로 둔다
const SIM = {
	N: 48,
	FPS: 24,
	W: 320,
	H: 180,
	SCALE: 2,
	PERIOD: 2,
	COLS: 12,
	TW: 80,
	TH: 45,
};

function drawScene(ctx, t, n) {
	const { W, H } = SIM;
	ctx.setTransform(SIM.SCALE, 0, 0, SIM.SCALE, 0, 0);
	ctx.fillStyle = "#0b0d12";
	ctx.fillRect(0, 0, W, H);
	ctx.strokeStyle = "#1c2029";
	ctx.lineWidth = 1;
	ctx.beginPath();
	for (let x = 0.5; x < W; x += 32) {
		ctx.moveTo(x, 0);
		ctx.lineTo(x, H);
	}
	for (let y = 0.5; y < H; y += 32) {
		ctx.moveTo(0, y);
		ctx.lineTo(W, y);
	}
	ctx.stroke();

	// 8자 경로를 2초에 한 바퀴
	const at = (p) => [
		160 + 118 * Math.sin(2 * Math.PI * p),
		78 + 34 * Math.sin(4 * Math.PI * p),
	];
	ctx.strokeStyle = "#2c313d";
	ctx.setLineDash([3, 4]);
	ctx.beginPath();
	for (let k = 0; k <= 96; k++) {
		const [x, y] = at(k / 96);
		k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
	}
	ctx.stroke();
	ctx.setLineDash([]);

	const p = (((t / SIM.PERIOD) % 1) + 1) % 1;
	const [bx, by] = at(p);
	ctx.fillStyle = "#ff6b3d";
	ctx.beginPath();
	ctx.arc(bx, by, 11, 0, Math.PI * 2);
	ctx.fill();

	ctx.strokeStyle = "#2c313d";
	ctx.lineWidth = 3;
	ctx.beginPath();
	ctx.arc(W - 28, 28, 13, 0, Math.PI * 2);
	ctx.stroke();
	ctx.strokeStyle = "#f4f1ea";
	ctx.beginPath();
	ctx.arc(W - 28, 28, 13, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
	ctx.stroke();

	ctx.font = "12px ui-monospace, Menlo, Consolas, monospace";
	ctx.fillStyle = "#8b909c";
	ctx.fillText(`frame ${pad(n)}`, 12, H - 30);
	ctx.fillStyle = "#f4f1ea";
	ctx.fillText(`t = ${t.toFixed(3)} s`, 12, H - 13);
}

// FNV-1a 32bit: 캡처한 모든 프레임 픽셀을 하나의 지문으로
function fnv(bytes, h) {
	for (let i = 0; i < bytes.length; i++) {
		h ^= bytes[i];
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

const makeVariant = (key) => {
	const work = document.createElement("canvas");
	work.width = SIM.W * SIM.SCALE;
	work.height = SIM.H * SIM.SCALE;
	const screen = $(`#sim-${key}-screen`);
	const strip = $(`#sim-${key}-strip`);
	return {
		key,
		work: work.getContext("2d", { willReadFrequently: true }),
		workCanvas: work,
		screen: screen.getContext("2d"),
		strip: strip.getContext("2d"),
		hashEl: $(`#sim-${key}-hash`),
		frames: [],
		times: [],
		hash: 0x811c9dc5,
	};
};

const simBtn = $("#sim-run");
const simPlayBtn = $("#sim-play");
const simStep = $("#sim-step");
const simRuns = $("#sim-runs");
const chart = $("#sim-chart");
let wall = null;
let seek = null;
let simBusy = false;
let playTimer = 0;
const runs = [];

function clearVariant(v) {
	v.frames = [];
	v.times = [];
	v.hash = 0x811c9dc5;
	v.strip.fillStyle = "#0b0d12";
	v.strip.fillRect(0, 0, SIM.COLS * SIM.TW, (SIM.N / SIM.COLS) * SIM.TH);
	v.hashEl.textContent = "hash —";
}

function drawChart(nDone) {
	const W = 640;
	const H = 240;
	const L = 44;
	const R = 12;
	const T = 14;
	const B = 34;
	const maxT = Math.max(SIM.N / SIM.FPS, ...(wall?.times ?? [0])) * 1.05;
	const x = (n) => L + (n / (SIM.N - 1)) * (W - L - R);
	const y = (t) => H - B - (t / maxT) * (H - T - B);
	const line = (ts) =>
		ts
			.map((t, n) => `${n ? "L" : "M"}${x(n).toFixed(1)},${y(t).toFixed(1)}`)
			.join("");
	let grid = "";
	for (let s = 0; s <= maxT; s += maxT > 6 ? 2 : 1) {
		grid += `<line x1="${L}" x2="${W - R}" y1="${y(s)}" y2="${y(s)}" class="g"/>`;
		grid += `<text x="${L - 8}" y="${y(s) + 4}" text-anchor="end">${s}s</text>`;
	}
	for (const n of [0, 12, 24, 36, 47]) {
		grid += `<text x="${x(n)}" y="${H - B + 18}" text-anchor="middle">${n}</text>`;
	}
	const ideal = Array.from({ length: SIM.N }, (_, n) => n / SIM.FPS);
	chart.innerHTML =
		`${grid}<text x="${W - R}" y="${H - 4}" text-anchor="end">frame</text>` +
		`<path d="${line(ideal)}" class="ideal"/>` +
		(nDone > 0
			? `<path d="${line(wall.times.slice(0, nDone))}" class="wall"/>` +
				`<path d="${line(seek.times.slice(0, nDone))}" class="seek"/>`
			: "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function simRender() {
	if (simBusy) return;
	simBusy = true;
	simBtn.disabled = true;
	simPlayBtn.disabled = true;
	stopPlayback();
	clearVariant(wall);
	clearVariant(seek);
	drawChart(0);

	const t0 = performance.now();
	for (let n = 0; n < SIM.N; n++) {
		const tWall = (performance.now() - t0) / 1000; // 지금 시계가 몇 초인가
		const tSeek = n / SIM.FPS; // 이 프레임은 몇 초인가
		for (const [v, t] of [
			[wall, tWall],
			[seek, tSeek],
		]) {
			drawScene(v.work, t, n);
			const img = v.work.getImageData(
				0,
				0,
				SIM.W * SIM.SCALE,
				SIM.H * SIM.SCALE,
			);
			v.frames.push(img);
			v.times.push(t);
			v.hash = fnv(img.data, v.hash);
			v.screen.putImageData(img, 0, 0);
			const col = n % SIM.COLS;
			const row = Math.floor(n / SIM.COLS);
			v.strip.drawImage(
				v.workCanvas,
				col * SIM.TW,
				row * SIM.TH,
				SIM.TW,
				SIM.TH,
			);
		}
		drawChart(n + 1);
		// 실제 렌더러처럼 프레임마다 캡처 시간이 들쭉날쭉하다 (가끔 무거운 프레임)
		const cost = 20 + Math.random() * 100 + (Math.random() < 0.15 ? 220 : 0);
		simStep.innerHTML =
			`frame <b>${pad(n)}</b> → seek: t = ${n} / ${SIM.FPS} = <b>${tSeek.toFixed(3)} s</b> · ` +
			`wall clock: <b class="bad">${tWall.toFixed(3)} s</b> → capture <b>${Math.round(cost)} ms</b>`;
		await sleep(cost);
	}

	const total = (performance.now() - t0) / 1000;
	for (const v of [wall, seek])
		v.hashEl.textContent = `hash ${v.hash.toString(16).padStart(8, "0")}`;
	runs.push({ wall: wall.hash, seek: seek.hash, total });
	renderRuns();
	simStep.innerHTML =
		`48 프레임 캡처에 <b>${total.toFixed(1)} s</b> 걸림 → 2초짜리 영상으로 인코딩. ` +
		`wall clock 쪽은 그 ${total.toFixed(1)} 초 동안 흐른 시계를 찍어서 애니메이션이 건너뛰고 빨라집니다.`;
	simBusy = false;
	simBtn.disabled = false;
	simBtn.textContent = "↻ 다시 렌더";
	simPlayBtn.disabled = false;
	startPlayback();
}

function renderRuns() {
	const hex = (h) => h.toString(16).padStart(8, "0");
	simRuns.replaceChildren();
	runs.slice(-6).forEach((r, i, arr) => {
		const idx = runs.length - arr.length + i + 1;
		const tr = document.createElement("tr");
		const same = (k) => runs[0][k] === r[k];
		tr.innerHTML =
			`<th scope="row" class="num">#${idx}</th>` +
			`<td class="num">${r.total.toFixed(1)} s</td>` +
			`<td><code>${hex(r.wall)}</code>${idx > 1 ? (same("wall") ? ' <span class="chip">#1 과 같음</span>' : ' <span class="chip bad">#1 과 다름</span>') : ""}</td>` +
			`<td><code>${hex(r.seek)}</code>${idx > 1 ? (same("seek") ? ' <span class="chip ok">#1 과 같음</span>' : ' <span class="chip bad">#1 과 다름</span>') : ""}</td>`;
		simRuns.append(tr);
	});
}

// 렌더 결과를 24fps 영상처럼 반복 재생
function startPlayback() {
	stopPlayback();
	if (!seek.frames.length) return;
	let i = 0;
	let last = performance.now();
	const frameMs = 1000 / SIM.FPS;
	const step = (now) => {
		if (now - last >= frameMs) {
			last = now - ((now - last) % frameMs);
			wall.screen.putImageData(wall.frames[i], 0, 0);
			seek.screen.putImageData(seek.frames[i], 0, 0);
			i = (i + 1) % seek.frames.length;
		}
		playTimer = requestAnimationFrame(step);
	};
	playTimer = requestAnimationFrame(step);
	simPlayBtn.textContent = "❚❚ 결과 정지";
	simPlayBtn.setAttribute("aria-pressed", "true");
}
function stopPlayback() {
	cancelAnimationFrame(playTimer);
	playTimer = 0;
	simPlayBtn.textContent = "▶ 결과 재생";
	simPlayBtn.setAttribute("aria-pressed", "false");
}

wall = makeVariant("wall");
seek = makeVariant("seek");
for (const v of [wall, seek]) {
	clearVariant(v);
	drawScene(v.screen, 0, 0);
}
drawChart(0);
simBtn.addEventListener("click", simRender);
simPlayBtn.addEventListener("click", () =>
	playTimer ? stopPlayback() : startPlayback(),
);
