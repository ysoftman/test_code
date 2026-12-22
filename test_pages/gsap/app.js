// GSAP 3.15.1 데모. index.html 이 CDN 의 UMD 파일(dist/*.min.js)을 defer 로 먼저 불러서
// gsap 과 플러그인이 전역(window)에 있다. 이 파일은 module 이라 그 뒤에 실행된다.
gsap.registerPlugin(
	ScrollTrigger,
	Observer,
	SplitText,
	ScrambleTextPlugin,
	TextPlugin,
	DrawSVGPlugin,
	MorphSVGPlugin,
	MotionPathPlugin,
	Flip,
	Draggable,
	InertiaPlugin,
	Physics2DPlugin,
	CustomEase,
	CustomBounce,
	CustomWiggle,
);

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s, root = document) => root.querySelector(s);

// 머리말: SplitText 로 제목 글자를 mask 안에서 올린 뒤 원래 DOM 으로 되돌린다
if (!reduce) {
	const split = SplitText.create(".page > header h1", {
		type: "chars",
		mask: "chars",
	});
	gsap.from(split.chars, {
		yPercent: 110,
		duration: 0.9,
		ease: "expo.out",
		stagger: 0.06,
		onComplete: () => split.revert(),
	});
}

/* ───────────── 01 · 데모 카드 ─────────────
   run 함수의 본문이 그대로 카드 아래 코드로 보인다. gsap.context(fn, stage) 안에서 실행하므로
   선택자는 그 카드의 stage 안에서만 찾는다. run 이 함수를 돌려주면 revert() 때 정리 함수로 호출된다. */
const demos = [
	{
		title: "to · from · fromTo",
		tag: "core",
		html: '<div class="box a"></div><div class="box b"></div><div class="box c"></div>',
		run() {
			const loop = {
				duration: 1.2,
				ease: "power2.inOut",
				repeat: -1,
				yoyo: true,
			};
			gsap.to(".a", { x: 180, rotation: 360, ...loop });
			gsap.from(".b", { x: 180, opacity: 0, ...loop });
			gsap.fromTo(".c", { x: 0, scale: 0.4 }, { x: 180, scale: 1, ...loop });
		},
	},
	{
		title: "stagger · grid (점을 클릭)",
		tag: "core",
		html: `<div class="dots">${'<i class="dot"></i>'.repeat(55)}</div>`,
		run(stage) {
			const dots = gsap.utils.toArray(".dot");
			const ripple = (from, repeat) =>
				gsap.fromTo(
					dots,
					{ scale: 1 },
					{
						scale: 0.2,
						duration: 0.4,
						ease: "power1.inOut",
						overwrite: true,
						stagger: { grid: [5, 11], from, each: 0.05, repeat, yoyo: true },
					},
				);
			ripple("center", -1);
			stage.onclick = (e) => {
				const i = dots.indexOf(e.target);
				if (i >= 0) ripple(i, 1);
			};
			return () => (stage.onclick = null);
		},
	},
	{
		title: "keyframes",
		tag: "core",
		html: '<div class="box"></div>',
		run() {
			gsap.to(".box", {
				keyframes: {
					"0%": { backgroundColor: "#3ddc84" },
					"25%": { x: 90, backgroundColor: "#ffcc2a", borderRadius: "50%" },
					"50%": { y: -40, scale: 1.5 },
					"75%": { x: 180, y: 0, rotation: 180, borderRadius: "6px" },
					"100%": { x: 0, scale: 1, rotation: 0, backgroundColor: "#3ddc84" },
					easeEach: "power1.inOut",
				},
				duration: 3.2,
				repeat: -1,
			});
		},
	},
	{
		title: "quickTo (커서를 올려보세요)",
		tag: "core",
		html: '<i class="follower"></i><i class="follower"></i><i class="follower"></i>',
		run(stage) {
			const movers = gsap.utils.toArray(".follower").map((el, i) => ({
				x: gsap.quickTo(el, "x", { duration: 0.3 + i * 0.25, ease: "power3" }),
				y: gsap.quickTo(el, "y", { duration: 0.3 + i * 0.25, ease: "power3" }),
			}));
			stage.onpointermove = (e) => {
				const r = stage.getBoundingClientRect();
				for (const m of movers) {
					m.x(e.clientX - r.left - r.width / 2);
					m.y(e.clientY - r.top - r.height / 2);
				}
			};
			return () => (stage.onpointermove = null);
		},
	},
	{
		title: "JS 객체 · snap",
		tag: "core",
		html: '<p class="big">0</p>',
		run(stage) {
			const label = stage.querySelector(".big");
			const score = { value: 0 };
			gsap.to(score, {
				value: "random(1000, 99999)",
				snap: "value",
				duration: 1.4,
				ease: "expo.out",
				repeat: -1,
				repeatDelay: 0.8,
				repeatRefresh: true,
				onUpdate: () => (label.textContent = score.value.toLocaleString()),
			});
		},
	},
	{
		title: "CSS 변수",
		tag: "core",
		html: `<div class="swatches">${[0, 50, 100, 150, 200]
			.map((off) => `<i style="--off: ${off}"></i>`)
			.join("")}</div>`,
		run() {
			gsap.to(".swatches", {
				"--hue": 360,
				duration: 6,
				ease: "none",
				repeat: -1,
			});
			gsap.to(".swatches i", {
				"--lift": 1,
				duration: 0.6,
				ease: "sine.inOut",
				stagger: { each: 0.12, repeat: -1, yoyo: true },
			});
		},
	},
	{
		title: "random · repeatRefresh",
		tag: "core",
		html: `<div class="crowd">${'<i class="pip"></i>'.repeat(14)}</div>`,
		run() {
			gsap.to(".pip", {
				x: "random(-130, 130, 10)",
				y: "random(-60, 60, 10)",
				scale: "random(0.4, 1.6)",
				duration: 0.9,
				ease: "power2.inOut",
				stagger: { each: 0.05, repeat: -1, repeatRefresh: true },
			});
		},
	},
	{
		title: "utils · mapRange · interpolate (좌우로 움직여 보세요)",
		tag: "core",
		html: '<div class="gauge"><i class="needle"></i></div><p class="deg">0°</p>',
		run(stage) {
			const needle = stage.querySelector(".needle");
			const label = stage.querySelector(".deg");
			const toDeg = gsap.utils.pipe(
				gsap.utils.mapRange(0, 1, -90, 90),
				gsap.utils.snap(15),
			);
			const toColor = gsap.utils.interpolate(["#3ddc84", "#ffcc2a", "#ff6b6b"]);
			const turn = gsap.quickTo(needle, "rotation", {
				duration: 0.5,
				ease: "back.out(2)",
			});
			stage.onpointermove = (e) => {
				const r = stage.getBoundingClientRect();
				const p = gsap.utils.clamp(0, 1, (e.clientX - r.left) / r.width);
				turn(toDeg(p));
				gsap.set(needle, { backgroundColor: toColor(p) });
				label.textContent = `${toDeg(p)}°`;
			};
			return () => (stage.onpointermove = null);
		},
	},
	{
		title: "SplitText · mask",
		tag: "SplitText",
		html: '<p class="title">글자마다 따로 움직인다</p>',
		run() {
			const split = SplitText.create(".title", {
				type: "words, chars",
				mask: "chars",
			});
			gsap.from(split.chars, {
				yPercent: 110,
				duration: 0.6,
				ease: "back.out(1.6)",
				stagger: 0.04,
				repeat: -1,
				repeatDelay: 1.2,
			});
		},
	},
	{
		title: "ScrambleText",
		tag: "ScrambleTextPlugin",
		html: '<p class="title mono">HELLO GSAP</p>',
		run() {
			gsap.to(".title", {
				scrambleText: {
					text: "ALL FREE 3.15",
					chars: "upperCase",
					revealDelay: 0.4,
					speed: 0.5,
				},
				duration: 1.6,
				repeat: -1,
				yoyo: true,
				repeatDelay: 1,
			});
		},
	},
	{
		title: "TextPlugin (타이핑)",
		tag: "TextPlugin",
		html: '<p class="title typed"></p>',
		run() {
			gsap.to(".typed", {
				text: "한 글자씩 써 내려간다",
				duration: 1.8,
				ease: "none",
				repeat: -1,
				yoyo: true,
				repeatDelay: 1,
			});
		},
	},
	{
		title: "DrawSVG",
		tag: "DrawSVGPlugin",
		html: `<svg class="lines" viewBox="0 0 280 130" width="280" height="130">
      <path d="M10 80 Q 45 20 80 80 T 150 80 T 220 80 T 270 80" />
      <path d="M10 114 H 270" />
      <circle cx="140" cy="38" r="22" />
    </svg>`,
		run() {
			gsap.fromTo(
				"path, circle",
				{ drawSVG: "50% 50%" },
				{
					drawSVG: "0% 100%",
					duration: 1.4,
					ease: "power2.inOut",
					stagger: 0.2,
					repeat: -1,
					yoyo: true,
					repeatDelay: 0.3,
				},
			);
		},
	},
	{
		title: "MorphSVG",
		tag: "MorphSVGPlugin",
		html: `<svg class="morph" viewBox="0 0 120 120" width="128" height="128">
      <path id="ms-star" fill="#ffcc2a" d="M60 8 L74 44 L112 46 L82 70 L93 108 L60 86 L27 108 L38 70 L8 46 L46 44 Z" />
      <path id="ms-circle" class="ghost" d="M60 12 A48 48 0 1 1 59.99 12 Z" />
      <path id="ms-heart" class="ghost" d="M60 104 C20 76 8 54 8 36 C8 20 20 8 36 8 C46 8 55 14 60 22 C65 14 74 8 84 8 C100 8 112 20 112 36 C112 54 100 76 60 104 Z" />
    </svg>`,
		run() {
			gsap
				.timeline({
					repeat: -1,
					defaults: { duration: 0.9, ease: "power2.inOut" },
				})
				.to("#ms-star", { morphSVG: "#ms-circle", fill: "#7c93ff" }, "+=0.5")
				.to("#ms-star", { morphSVG: "#ms-heart", fill: "#ff6b6b" }, "+=0.5")
				.to("#ms-star", { morphSVG: "#ms-star", fill: "#ffcc2a" }, "+=0.5");
		},
	},
	{
		title: "MotionPath · autoRotate",
		tag: "MotionPathPlugin",
		html: `<div class="route">
      <svg viewBox="0 0 300 130" width="300" height="130"><path id="mp-route" d="M30 65 C30 5 120 5 150 65 S270 125 270 65 S180 5 150 65 S30 125 30 65 Z" /></svg>
      <i class="car"></i>
    </div>`,
		run() {
			gsap.to(".car", {
				motionPath: {
					path: "#mp-route",
					align: "#mp-route",
					alignOrigin: [0.5, 0.5],
					autoRotate: true,
				},
				duration: 5,
				ease: "none",
				repeat: -1,
			});
		},
	},
	{
		title: "Flip (레이아웃 전환)",
		tag: "Flip",
		html: `<div class="cells">${[1, 2, 3, 4, 5, 6]
			.map((n) => `<b class="cell">${n}</b>`)
			.join("")}</div>`,
		run(stage) {
			const grid = stage.querySelector(".cells");
			const cells = gsap.utils.toArray(".cell");
			const shuffle = () => {
				const state = Flip.getState(cells);
				grid.append(...gsap.utils.shuffle([...cells]));
				grid.classList.toggle("wide");
				Flip.from(state, {
					duration: 0.7,
					ease: "power2.inOut",
					stagger: 0.04,
				});
			};
			gsap.to({}, { duration: 1.6, repeat: -1, onRepeat: shuffle });
		},
	},
	{
		title: "Draggable · Inertia (던지고 돌려보세요)",
		tag: "Draggable",
		stageClass: "row",
		html: '<div class="ball"></div><div class="knob"><i></i></div>',
		run(stage) {
			Draggable.create(".ball", {
				type: "x,y",
				bounds: stage,
				inertia: true,
				edgeResistance: 0.65,
			});
			Draggable.create(".knob", {
				type: "rotation",
				inertia: true,
				snap: (deg) => Math.round(deg / 45) * 45,
			});
		},
	},
	{
		title: "Observer (클릭한 뒤 휠 · 드래그)",
		tag: "Observer",
		html: `<div class="slides" tabindex="0">${["wheel", "touch", "pointer", "onUp / onDown"]
			.map((t) => `<p class="slide">${t}</p>`)
			.join("")}</div>`,
		run(stage) {
			const slides = gsap.utils.toArray(".slide");
			let index = 0;
			let busy = false;
			gsap.set(slides.slice(1), { yPercent: 100, opacity: 0 });
			const go = (dir) => {
				if (busy) return;
				busy = true;
				const next = gsap.utils.wrap(0, slides.length, index + dir);
				gsap
					.timeline({
						defaults: { duration: 0.5, ease: "power2.inOut" },
						onComplete: () => (busy = false),
					})
					.to(slides[index], { yPercent: -100 * dir, opacity: 0 })
					.fromTo(
						slides[next],
						{ yPercent: 100 * dir, opacity: 0 },
						{ yPercent: 0, opacity: 1 },
						"<",
					);
				index = next;
			};
			const observer = Observer.create({
				target: stage,
				type: "wheel,touch,pointer",
				wheelSpeed: -1,
				onUp: () => go(1),
				onDown: () => go(-1),
				tolerance: 10,
				preventDefault: true,
			});
			// 클릭해서 포커스가 있을 때만 켠다. 평소에는 휠이 페이지를 스크롤한다
			observer.disable();
			const [area] = gsap.utils.toArray(".slides");
			area.onfocus = () => observer.enable();
			area.onblur = () => observer.disable();
		},
	},
	{
		title: "Physics2D",
		tag: "Physics2DPlugin",
		html: `<div class="fountain">${'<i class="spark"></i>'.repeat(36)}</div>`,
		run() {
			gsap.utils.toArray(".spark").forEach((spark, i) => {
				gsap.fromTo(
					spark,
					{ opacity: 1 },
					{
						opacity: 0,
						physics2D: {
							velocity: gsap.utils.random(220, 380),
							angle: gsap.utils.random(245, 295),
							gravity: 640,
						},
						duration: 1.4,
						ease: "none",
						delay: i * 0.045,
						repeat: -1,
						immediateRender: false,
					},
				);
			});
		},
	},
	{
		title: "CustomBounce · CustomWiggle",
		tag: "CustomEase",
		stageClass: "row",
		html: '<div class="drop"></div><div class="bell"></div>',
		run() {
			CustomBounce.create("drop", { strength: 0.6, squash: 2 });
			CustomWiggle.create("shake", { wiggles: 8, type: "easeOut" });
			const loop = { duration: 1.6, repeat: -1, repeatDelay: 0.4 };
			gsap.fromTo(".drop", { y: -60 }, { y: 50, ease: "drop", ...loop });
			gsap.to(".drop", {
				scaleX: 1.5,
				scaleY: 0.6,
				transformOrigin: "50% 100%",
				ease: "drop-squash",
				...loop,
			});
			gsap.to(".bell", {
				rotation: 30,
				transformOrigin: "50% 0%",
				ease: "shake",
				...loop,
			});
		},
	},
	{
		title: "ScrollTrigger · scrub (안쪽을 스크롤)",
		tag: "ScrollTrigger",
		html: `<div class="scroller" tabindex="0">
      <p>↓ 이 안을 스크롤하세요</p><div class="box"></div><p>끝</p>
    </div>`,
		run() {
			gsap.to(".scroller .box", {
				x: 180,
				rotation: 360,
				scrollTrigger: {
					trigger: ".scroller .box",
					scroller: ".scroller",
					start: "top 80%",
					end: "top 20%",
					scrub: true,
					markers: true,
				},
			});
		},
	},
];

// 함수 본문만 꺼내 들여쓰기를 걷어낸다
const source = (fn) => {
	const lines = fn.toString().split("\n").slice(1, -1);
	const indent = Math.min(
		...lines.filter((l) => l.trim()).map((l) => l.search(/\S/)),
	);
	return lines.map((l) => l.slice(indent)).join("\n");
};

const gallery = $("#gallery");
for (const demo of demos) {
	const card = document.createElement("article");
	card.className = "demo";
	card.innerHTML =
		'<div class="demo-head"><h3></h3><span class="tag"></span><button class="btn" type="button"></button></div><div class="stage"></div><pre><code></code></pre>';
	$("h3", card).textContent = demo.title;
	$(".tag", card).textContent = demo.tag;
	$("code", card).textContent = source(demo.run);
	const stage = $(".stage", card);
	if (demo.stageClass) stage.classList.add(demo.stageClass);
	const button = $("button", card);
	let ctx;
	const play = () => {
		ctx?.revert();
		stage.innerHTML = demo.html;
		ctx = gsap.context(() => demo.run(stage), stage);
		button.textContent = "다시 재생";
	};
	button.onclick = play;
	gallery.append(card);
	if (reduce) {
		stage.innerHTML = demo.html;
		button.textContent = "재생";
	} else {
		play();
	}
}

/* ───────────── 02 · 타임라인 ───────────── */
const TL_ROWS = [
	{
		target: ".sc-title",
		vars: { y: 28, opacity: 0, duration: 0.6 },
		color: "var(--c1)",
	},
	{
		target: ".sc-sub",
		vars: { y: 20, opacity: 0, duration: 0.5 },
		color: "var(--c2)",
	},
	{
		target: ".sc-chip",
		vars: { scale: 0, duration: 0.4, stagger: 0.1, ease: "back.out(2)" },
		color: "var(--c3)",
	},
	{
		target: ".sc-bar",
		vars: { scaleX: 0, transformOrigin: "0% 50%", duration: 0.8 },
		color: "var(--c4)",
	},
	{
		target: ".sc-cta",
		vars: { x: -30, opacity: 0, duration: 0.5 },
		color: "var(--c5)",
	},
];
const TL_DEFAULT = ["", "<0.2", "-=0.2", "<", "+=0.3"];
const POS_OPTIONS = ["", ">", "<", "<0.2", "-=0.2", "+=0.3", "0", "1"];
const isNum = (p) => /^\d/.test(p);
const posLabel = (p) => (p === "" ? "(생략)" : isNum(p) ? p : `"${p}"`);
const lit = (v) => (typeof v === "string" ? `"${v}"` : String(v));
const objLit = (o) =>
	`{ ${Object.entries(o)
		.map(([k, v]) => `${k}: ${lit(v)}`)
		.join(", ")} }`;

const tlScene = $("#tl-scene");
const tlPanel = $("#tl-panel");
const tlRange = $("#tl-range");
const tlClock = $("#tl-clock");
const tlRuler = $("#tl-ruler");
const tlCode = $("#tl-code");
const positions = [...TL_DEFAULT];
let tl;
let tlCtx;
let tlScale = 1;

const rowEls = TL_ROWS.map((row, i) => {
	const el = document.createElement("div");
	el.className = "tl-row";
	el.style.setProperty("--row", row.color);
	el.innerHTML =
		'<div class="tl-label"><b></b><span></span></div><select></select><div class="tl-lane"><i class="tl-bar"></i></div>';
	$("b", el).textContent = `.from("${row.target}")`;
	const select = $("select", el);
	select.setAttribute("aria-label", `${row.target} 의 position`);
	for (const p of POS_OPTIONS) select.add(new Option(posLabel(p), p));
	select.value = positions[i];
	select.onchange = () => {
		positions[i] = select.value;
		buildTimeline(true);
	};
	$("#tl-rows").append(el);
	return el;
});

function syncTimeline() {
	const p = tl.progress();
	tlPanel.style.setProperty("--p", p);
	tlRange.value = p;
	tlClock.textContent = `${tl.time().toFixed(2)} / ${tl.duration().toFixed(2)}s`;
}

function drawTimeline() {
	const total = tl.duration();
	// children 은 시작 시각 순으로 정렬돼 있어서 data 에 넣어 둔 줄 번호로 짝을 찾는다
	for (const child of tl.getChildren(false, true, false)) {
		const el = rowEls[child.data];
		const start = child.startTime();
		const end = start + child.totalDuration();
		$(".tl-bar", el).style.left = `${(start / total) * 100}%`;
		$(".tl-bar", el).style.width = `${((end - start) / total) * 100}%`;
		$(".tl-label span", el).textContent =
			`${start.toFixed(2)} → ${end.toFixed(2)}s`;
	}
	tlRuler.replaceChildren();
	const step = total > 3 ? 1 : 0.5;
	for (let t = 0; t <= total + 1e-6; t += step) {
		const tick = document.createElement("span");
		tick.style.left = `${(t / total) * 100}%`;
		tick.textContent = `${t}s`;
		tlRuler.append(tick);
	}
}

function writeTimelineCode() {
	const calls = TL_ROWS.map((row, i) => {
		const p = positions[i];
		const pos = p === "" ? "" : `, ${isNum(p) ? p : `"${p}"`}`;
		return `.from("${row.target}", ${objLit(row.vars)}${pos})`;
	});
	tlCode.textContent =
		'const tl = gsap.timeline({ defaults: { ease: "power2.out" } });\n\n' +
		`tl${calls[0]}\n${calls
			.slice(1)
			.map((c) => `  ${c}`)
			.join("\n")};`;
}

function buildTimeline(autoplay) {
	tlCtx?.revert();
	tlCtx = gsap.context(() => {
		tl = gsap.timeline({
			defaults: { ease: "power2.out" },
			paused: true,
			onUpdate: syncTimeline,
		});
		TL_ROWS.forEach((row, i) => {
			const p = positions[i];
			const vars = { ...row.vars, data: i };
			if (p === "") tl.from(row.target, vars);
			else tl.from(row.target, vars, isNum(p) ? Number(p) : p);
		});
	}, tlScene);
	tl.timeScale(tlScale);
	drawTimeline();
	writeTimelineCode();
	if (autoplay) tl.play(0);
	syncTimeline();
}

const markScale = () => {
	for (const b of tlPanel.querySelectorAll("[data-scale]"))
		b.setAttribute("aria-pressed", String(+b.dataset.scale === tlScale));
};

tlPanel.addEventListener("click", (e) => {
	const b = e.target.closest("button");
	if (!b) return;
	if (b.dataset.scale) {
		tlScale = +b.dataset.scale;
		tl.timeScale(tlScale);
		markScale();
		return;
	}
	const action = b.dataset.tl;
	if (action === "play") tl.progress() === 1 ? tl.play(0) : tl.play();
	else if (action === "pause") tl.pause();
	else if (action === "reverse")
		tl.progress() === 0 ? tl.reverse(0) : tl.reverse();
	else if (action === "restart") tl.restart();
	else if (action === "reset") {
		positions.splice(0, positions.length, ...TL_DEFAULT);
		rowEls.forEach((el, i) => {
			$("select", el).value = positions[i];
		});
		buildTimeline(true);
	}
});

tlRange.addEventListener("input", () => tl.pause().progress(+tlRange.value));

// 막대 줄이나 눈금을 누르고 끌면 그 시점으로 seek
const seekFrom = (lane, e) => {
	const r = lane.getBoundingClientRect();
	tl.pause().progress(gsap.utils.clamp(0, 1, (e.clientX - r.left) / r.width));
};
tlPanel.addEventListener("pointerdown", (e) => {
	const lane = e.target.closest(".tl-lane, .tl-ruler");
	if (!lane) return;
	lane.setPointerCapture(e.pointerId);
	seekFrom(lane, e);
	lane.onpointermove = (ev) => seekFrom(lane, ev);
	lane.onpointerup = lane.onpointercancel = () => (lane.onpointermove = null);
});

markScale();
buildTimeline(false);
if (reduce) tl.progress(1);
else
	ScrollTrigger.create({
		trigger: tlScene,
		start: "top 75%",
		once: true,
		onEnter: () => tl.play(0),
	});

/* ───────────── 03 · ease ───────────── */
const HOP = "M0,0 C0.18,0 0.26,1.25 0.5,1.12 0.68,1.02 0.8,0.98 1,1";
CustomEase.create("hop", HOP);
const EASES = [
	{ id: "none", typed: false },
	{ id: "power1" },
	{ id: "power2" },
	{ id: "power3" },
	{ id: "power4" },
	{ id: "sine" },
	{ id: "expo" },
	{ id: "circ" },
	{ id: "back" },
	{ id: "elastic" },
	{ id: "bounce" },
	{ id: "steps(8)", typed: false },
	{
		id: "rough",
		typed: false,
		value:
			"rough({ strength: 1.5, points: 24, template: none.out, taper: none, randomize: false, clamp: false })",
		setup: "// EasePack 이 필요하다",
	},
	{
		id: "slow",
		typed: false,
		value: "slow(0.6, 0.6, false)",
		setup: "// EasePack 이 필요하다",
	},
	{
		id: "CustomEase",
		typed: false,
		value: "hop",
		setup: `CustomEase.create("hop", "${HOP}");`,
	},
];
const TYPES = ["in", "out", "inOut"];
const easeState = { id: "power3", type: "out" };
const easeSvg = $("#ease-svg");
const easeTrack = $("#ease-track");
const easeBox = $(".ease-box", easeTrack);
const easeReadout = $("#ease-readout");
const easeCode = $("#ease-code");
const G = { x0: 44, x1: 404, y0: 20, y1: 280 };
let easeTween;

const svgEl = (tag, attrs) => {
	const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	return el;
};

const easeString = () => {
	const e = EASES.find((x) => x.id === easeState.id);
	return e.typed === false ? (e.value ?? e.id) : `${e.id}.${easeState.type}`;
};

function buildEase(play) {
	const e = EASES.find((x) => x.id === easeState.id);
	const str = easeString();
	const fn = gsap.parseEase(str);
	// 값 범위: back · elastic 처럼 0~1 을 넘는 곡선도 들어가게
	const samples = Array.from({ length: 301 }, (_, i) => fn(i / 300));
	const lo = Math.min(0, ...samples);
	const hi = Math.max(1, ...samples);
	const X = (t) => G.x0 + t * (G.x1 - G.x0);
	const Y = (v) => G.y1 - ((v - lo) / (hi - lo)) * (G.y1 - G.y0);

	const title = $("title", easeSvg);
	title.textContent = `${str} 곡선`;
	easeSvg.replaceChildren(title);
	easeSvg.append(
		svgEl("rect", {
			class: "frame",
			x: G.x0,
			y: G.y0,
			width: G.x1 - G.x0,
			height: G.y1 - G.y0,
		}),
	);
	for (const v of [0, 1]) {
		easeSvg.append(
			svgEl("line", { class: "ref", x1: G.x0, x2: G.x1, y1: Y(v), y2: Y(v) }),
		);
		const label = svgEl("text", {
			x: G.x0 - 10,
			y: Y(v) + 4,
			"text-anchor": "end",
		});
		label.textContent = v;
		easeSvg.append(label);
	}
	const xLabel = svgEl("text", { x: G.x1, y: G.y1 + 26, "text-anchor": "end" });
	xLabel.textContent = "시간 →";
	const yLabel = svgEl("text", { x: G.x0, y: G.y0 - 6 });
	yLabel.textContent = "값";
	easeSvg.append(
		xLabel,
		yLabel,
		svgEl("path", {
			class: "ease-curve",
			d: samples
				.map(
					(v, i) =>
						`${i ? "L" : "M"}${X(i / 300).toFixed(1)} ${Y(v).toFixed(1)}`,
				)
				.join(""),
		}),
	);
	const guideX = svgEl("line", { class: "ease-guide" });
	const guideY = svgEl("line", { class: "ease-guide" });
	const dot = svgEl("circle", { class: "ease-dot", r: 6 });
	easeSvg.append(guideX, guideY, dot);

	// 상자: 곡선이 넘치는 만큼 이동 거리를 줄여서 트랙 안에 머물게
	const avail = easeTrack.clientWidth - 24 - easeBox.offsetWidth;
	const dist = avail / (hi - lo);
	const base = 12 - lo * dist;
	easeTween?.kill();
	easeTween = gsap.fromTo(
		easeBox,
		{ x: base },
		{
			x: base + dist,
			duration: 1.6,
			ease: fn,
			repeat: reduce ? 0 : -1,
			repeatDelay: 0.7,
			paused: reduce && !play,
			onUpdate() {
				const t = this.progress();
				const v = this.ratio;
				const cx = X(t);
				const cy = Y(v);
				dot.setAttribute("cx", cx);
				dot.setAttribute("cy", cy);
				guideX.setAttribute("x1", cx);
				guideX.setAttribute("x2", cx);
				guideX.setAttribute("y1", G.y1);
				guideX.setAttribute("y2", cy);
				guideY.setAttribute("x1", G.x0);
				guideY.setAttribute("x2", cx);
				guideY.setAttribute("y1", cy);
				guideY.setAttribute("y2", cy);
				easeReadout.textContent = `시간 ${t.toFixed(2)} → 값 ${v.toFixed(2)}`;
			},
		},
	);

	easeCode.textContent = `${e.setup ? `${e.setup}\n\n` : ""}gsap.to(".box", {\n  x: 300,\n  duration: 1.6,\n  ease: "${str}",\n});`;
	for (const b of $("#ease-picks").children)
		b.setAttribute("aria-pressed", String(b.dataset.id === easeState.id));
	for (const b of $("#ease-types").children) {
		b.setAttribute("aria-pressed", String(b.dataset.type === easeState.type));
		b.disabled = e.typed === false;
	}
}

for (const e of EASES) {
	const b = document.createElement("button");
	b.className = "btn";
	b.type = "button";
	b.dataset.id = e.id;
	b.textContent = e.id;
	b.onclick = () => {
		easeState.id = e.id;
		buildEase(true);
	};
	$("#ease-picks").append(b);
}
for (const type of TYPES) {
	const b = document.createElement("button");
	b.className = "btn";
	b.type = "button";
	b.dataset.type = type;
	b.textContent = `.${type}`;
	b.onclick = () => {
		easeState.type = type;
		buildEase(true);
	};
	$("#ease-types").append(b);
}
buildEase(false);

/* ───────────── 03 · easeReverse ─────────────
   위치는 0~1 진행률 객체를 tween 하고 onUpdate 에서 트랙 폭에 맞춰 놓는다 (창 크기가 바뀌어도 맞도록) */
const rev = $("#rev");
const [knobA, knobB] = rev.querySelectorAll(".rev-knob");
const revToggle = $("#rev-toggle");
const sa = { p: 0 };
const sb = { p: 0 };
const maxX = (k) => k.parentNode.clientWidth - k.offsetWidth - 8;
const placeKnobs = () => {
	gsap.set(knobA, { x: sa.p * maxX(knobA) });
	gsap.set(knobB, { x: sb.p * maxX(knobB) });
};
const revA = gsap.to(sa, {
	p: 1,
	duration: 1,
	ease: "power3.out",
	paused: true,
	onUpdate: placeKnobs,
});
const revB = gsap.to(sb, {
	p: 1,
	duration: 1,
	ease: "power3.out",
	easeReverse: true,
	paused: true,
	onUpdate: placeKnobs,
});
let revOpen = false;
const setOpen = (open) => {
	revOpen = open;
	for (const t of [revA, revB]) open ? t.play() : t.reverse();
	revToggle.textContent = open ? "닫기" : "열기";
};
revToggle.onclick = () => setOpen(!revOpen);
let flipCall;
$("#rev-flip").onclick = () => {
	flipCall?.kill();
	revA.pause(0);
	revB.pause(0);
	setOpen(true);
	flipCall = gsap.delayedCall(0.3, () => setOpen(false));
};

// 최근 4초 동안의 위치를 그린다. 화면에 보일 때만 ticker 에 건다
const canvas = $("#rev-canvas");
const g2d = canvas.getContext("2d");
const trace = [];
let colors = {};
const readColors = () => {
	const cs = getComputedStyle(rev);
	colors = {
		a: cs.getPropertyValue("--c3").trim(),
		b: cs.getPropertyValue("--c1").trim(),
		grid: cs.getPropertyValue("--axis").trim(),
	};
};
const drawTrace = () => {
	const now = gsap.ticker.time;
	trace.push({ t: now, a: sa.p, b: sb.p });
	while (trace.length && now - trace[0].t > 4) trace.shift();
	const dpr = devicePixelRatio || 1;
	const w = canvas.clientWidth;
	const h = canvas.clientHeight;
	if (canvas.width !== Math.round(w * dpr)) {
		canvas.width = Math.round(w * dpr);
		canvas.height = Math.round(h * dpr);
	}
	g2d.setTransform(dpr, 0, 0, dpr, 0, 0);
	g2d.clearRect(0, 0, w, h);
	const pad = 14;
	const X = (t) => w - ((now - t) / 4) * w;
	const Y = (p) => h - pad - p * (h - pad * 2);
	g2d.strokeStyle = colors.grid;
	g2d.lineWidth = 1;
	g2d.setLineDash([4, 5]);
	for (const p of [0, 1]) {
		g2d.beginPath();
		g2d.moveTo(0, Y(p));
		g2d.lineTo(w, Y(p));
		g2d.stroke();
	}
	g2d.setLineDash([]);
	g2d.lineWidth = 2.5;
	for (const key of ["a", "b"]) {
		g2d.strokeStyle = colors[key];
		g2d.beginPath();
		trace.forEach((s, i) => {
			if (i) g2d.lineTo(X(s.t), Y(s[key]));
			else g2d.moveTo(X(s.t), Y(s[key]));
		});
		g2d.stroke();
	}
};
readColors();
addEventListener("themechange", readColors);
new IntersectionObserver(([entry]) => {
	if (entry.isIntersecting) gsap.ticker.add(drawTrace);
	else gsap.ticker.remove(drawTrace);
}).observe(canvas);

/* ───────────── 04 · ScrollTrigger (페이지 스크롤) ───────────── */
const pinWrap = $("#pin-wrap");
const pinTrack = $("#pin-track");
const panels = gsap.utils.toArray(".pin-panel", pinTrack);
const navbar = $(".navbar");
const pinBar = $("#pin-bar");
const pinNum = $("#pin-num");
const pinIdx = $("#pin-idx");
// 가로로 밀어야 하는 거리 = 줄 전체 폭 - 상자 안쪽 폭(좌우 padding 20px 씩)
const distance = () =>
	Math.max(0, pinTrack.scrollWidth - (pinWrap.clientWidth - 40));

const slide = gsap.to(pinTrack, {
	x: () => -distance(),
	ease: "none",
	scrollTrigger: {
		trigger: pinWrap,
		pin: true,
		scrub: 1,
		start: () => `top ${navbar.offsetHeight + 16}`,
		end: () => `+=${distance()}`,
		snap: {
			snapTo: 1 / (panels.length - 1),
			duration: { min: 0.2, max: 0.6 },
			ease: "power1.inOut",
		},
		invalidateOnRefresh: true,
		onUpdate: (self) => {
			gsap.set(pinBar, { scaleX: self.progress });
			pinNum.textContent = self.progress.toFixed(2);
			pinIdx.textContent = Math.round(self.progress * (panels.length - 1)) + 1;
		},
	},
});

// 처음부터 보이는 카드는 가로 이동 전이라 containerAnimation 으로는 pin 이 시작될 때에야 트리거된다.
// 그런 카드는 상자가 화면에 들어올 때, 오른쪽에 숨어 있던 카드는 가로로 들어올 때 아이콘을 꺼낸다
const visibleWidth = pinWrap.clientWidth - 40;
for (const panel of panels) {
	const hidden = panel.offsetLeft - panels[0].offsetLeft > visibleWidth * 0.85;
	gsap.from($(".pin-icon", panel), {
		scale: 0,
		rotation: -120,
		duration: 0.6,
		ease: "back.out(1.7)",
		scrollTrigger: hidden
			? {
					trigger: panel,
					containerAnimation: slide,
					start: "left 85%",
					toggleActions: "play none none reverse",
				}
			: {
					trigger: pinWrap,
					start: "top 85%",
					toggleActions: "play none none reverse",
				},
	});
}

/* ───────────── 06 · 구성 표 ───────────── */
// [파일, 분야, 하는 일, min 바이트, min+gz 바이트, 예전 유료, 이 페이지에서 사용]
const FILES = [
	[
		"gsap",
		"코어",
		"tween · timeline · CSSPlugin · 대부분의 ease · utils",
		73357,
		28460,
		false,
		true,
	],
	[
		"ScrollTrigger",
		"스크롤",
		"스크롤 위치로 재생 · scrub · pin · snap",
		44683,
		18012,
		false,
		true,
	],
	[
		"ScrollSmoother",
		"스크롤",
		"ScrollTrigger 기반 부드러운 스크롤 · 패럴랙스",
		13373,
		5531,
		true,
		false,
	],
	[
		"ScrollToPlugin",
		"스크롤",
		"창 · 요소의 스크롤 위치 애니메이션",
		4059,
		1962,
		false,
		false,
	],
	[
		"Observer",
		"입력",
		"wheel · touch · pointer 입력을 방향 이벤트로 통일",
		10055,
		4328,
		false,
		true,
	],
	["Draggable", "UI", "끌기 · 회전 · 경계 · 스냅", 35762, 13504, false, true],
	[
		"InertiaPlugin",
		"UI",
		"놓은 순간의 속도를 이어 받아 감속",
		7335,
		3260,
		true,
		true,
	],
	[
		"Flip",
		"UI",
		"DOM 변경 전후 상태를 기록해 위치 · 크기 전환",
		25596,
		9719,
		false,
		true,
	],
	[
		"SplitText",
		"텍스트",
		"글자 · 단어 · 줄 분할 (mask · autoSplit · aria)",
		7955,
		3657,
		true,
		true,
	],
	[
		"ScrambleTextPlugin",
		"텍스트",
		"무작위 문자로 뒤섞으며 바꾸기",
		11687,
		3953,
		true,
		true,
	],
	[
		"TextPlugin",
		"텍스트",
		"글자를 하나씩 바꾸기 (타이핑)",
		10570,
		3561,
		false,
		true,
	],
	[
		"MorphSVGPlugin",
		"SVG",
		"path 모양을 다른 모양으로 변형",
		21195,
		9553,
		true,
		true,
	],
	[
		"DrawSVGPlugin",
		"SVG",
		"선이 그려지는 효과 (stroke 구간)",
		4351,
		2211,
		true,
		true,
	],
	[
		"MotionPathPlugin",
		"SVG",
		"경로를 따라 이동 · 회전",
		22002,
		9706,
		false,
		true,
	],
	[
		"MotionPathHelper",
		"개발",
		"브라우저에서 모션 경로를 직접 편집",
		44352,
		15283,
		true,
		false,
	],
	[
		"CustomEase",
		"ease",
		"SVG path 로 그린 곡선을 ease 로",
		7143,
		3673,
		false,
		true,
	],
	[
		"CustomBounce",
		"ease",
		"튀는 횟수 · 찌그러짐(squash) ease",
		2068,
		1136,
		true,
		true,
	],
	["CustomWiggle", "ease", "흔들림 ease", 2274, 1202, true, true],
	["EasePack", "ease", "rough · slow · expoScale", 2437, 1328, false, true],
	[
		"Physics2DPlugin",
		"물리",
		"속도 · 각도 · 중력으로 x/y 이동",
		2243,
		1219,
		true,
		true,
	],
	[
		"PhysicsPropsPlugin",
		"물리",
		"아무 속성에 속도 · 가속도 · 마찰",
		1989,
		1106,
		true,
		false,
	],
	[
		"GSDevTools",
		"개발",
		"timeline 을 훑어보는 디버거 UI",
		62163,
		22790,
		true,
		false,
	],
	["PixiPlugin", "연동", "PixiJS 객체 속성", 6601, 2898, false, false],
	[
		"EaselPlugin",
		"연동",
		"EaselJS(CreateJS) 객체 속성",
		4826,
		2160,
		false,
		false,
	],
	[
		"CSSRulePlugin",
		"연동",
		"스타일시트 규칙(::before 등)",
		1731,
		966,
		false,
		false,
	],
];
const kb = (n) => `${(n / 1000).toFixed(1)}KB`;
$("#files-body").innerHTML = FILES.map(
	([name, area, what, min, gz, club, used]) =>
		`<tr><th scope="row"><code>${name}</code></th><td>${area}</td><td>${what}</td><td class="num">${kb(min)}</td><td class="num">${kb(gz)}</td><td>${club ? "예" : ""}</td><td>${used ? '<span class="yes">✓</span>' : ""}</td></tr>`,
).join("");

// 웹 폰트가 늦게 적용되면 높이가 바뀌므로 ScrollTrigger 위치를 다시 잰다
document.fonts?.ready.then(() => ScrollTrigger.refresh());
let resizeCall;
addEventListener("resize", () => {
	placeKnobs();
	resizeCall?.kill();
	resizeCall = gsap.delayedCall(0.2, () => buildEase(false));
});
