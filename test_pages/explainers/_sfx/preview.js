// explainers 효과음 후보 미리듣기. 표와 기록은 cand/data.json(build.py 가 쓰는 단일 원본)에서 그린다.
// 재생은 Web Audio 다. 브라우저 정책상 첫 클릭에서 AudioContext 를 만들고 그때 후보 파일을 받는다.

// 실제 쓰임 한 토막: 단계가 바뀌고, 값이 두 번 바뀌고, 데이터가 날아가 새 요소가 생기고, 통과와 거절
const SEQ = ["step", "tick", "tick", "move", "pop", "ok", "err"];
const GAP = 0.5;
const STORE = "explainers-sfx-picks";

const $ = (sel) => document.querySelector(sel);

/** 작은 DOM 도우미: el("td", { className: "x" }, child...) */
function el(tag, props = {}, ...kids) {
	const node = Object.assign(document.createElement(tag), props);
	for (const kid of kids) {
		if (kid != null) node.append(kid);
	}
	return node;
}

function setStatus(kind, text) {
	const node = $("#status");
	node.className = kind;
	node.textContent = text;
}

const fmt1 = (n) => n.toFixed(1);
const kb = (bytes) => `${fmt1(bytes / 1024)} KB`;

let data;
let provisional;
try {
	[data, provisional] = await Promise.all([
		fetch("./cand/data.json").then((r) => r.json()),
		fetch("./picks.json").then((r) => r.json()),
	]);
} catch {
	setStatus("bad", "cand/data.json 을 읽지 못했다. build.py 를 먼저 돌린다");
}

if (data) {
	main();
}

function main() {
	const ids = data.ids.map((x) => x.id);
	const sets = new Map(data.sets.map((s) => [s.key, s]));
	const valid = (p) =>
		p && ids.every((id) => sets.has(p[id])) ? { ...p } : null;
	let picks = valid(readStore()) ?? valid(provisional);

	$("#ver").textContent = `${data.earshot} (커밋 ${data.commit.slice(0, 7)})`;
	$("#provisional").textContent = lineOf(provisional);

	// 표 머리: 세트 이름 · 설명 · 이어 듣기
	const head = el(
		"tr",
		{},
		el("th", {}, el("span", { className: "dim" }, "id")),
	);
	for (const set of data.sets) {
		const seq = el("button", { type: "button" }, "이어 듣기");
		seq.addEventListener("click", () =>
			playSeq(SEQ.map((id) => `${set.key}/${id}`)),
		);
		head.append(
			el(
				"th",
				{ scope: "col" },
				el("span", { className: "set-key" }, set.key),
				" ",
				el("span", { className: "set-name" }, set.name),
				el("p", { className: "set-says" }, set.says),
				seq,
			),
		);
	}
	$("#grid thead").append(head);

	// 표 몸통: 행 = id, 칸 = 세트
	const cells = new Map();
	for (const { id, ko } of data.ids) {
		const row = el(
			"tr",
			{},
			el(
				"th",
				{ scope: "row" },
				el("span", { className: "id" }, id),
				el("span", { className: "id-ko" }, ko),
			),
		);
		for (const set of data.sets) {
			const s = set.sounds[id];
			const key = `${set.key}/${id}`;
			const play = el("button", {
				type: "button",
				className: "play",
				textContent: "▶",
			});
			play.setAttribute("aria-label", `${set.key} ${id} 듣기: ${s.design}`);
			play.addEventListener("click", () => playOne(key));
			const radio = el("input", {
				type: "radio",
				name: `pick-${id}`,
				value: set.key,
				checked: picks[id] === set.key,
			});
			radio.addEventListener("change", () => choose(id, set.key));
			const td = el(
				"td",
				{},
				el(
					"div",
					{ className: "cell" },
					play,
					el(
						"div",
						{},
						el("span", { className: "design" }, s.design),
						el(
							"span",
							{
								className: "meta",
								title:
									`표준 400 ms 창 ${fmt1(s.lufsM)} LUFS · true peak ${fmt1(s.tp)} dBTP` +
									` (mp3 ${fmt1(s.mp3.tp)}) · 들리기 시작 ${s.onset.toFixed(2)} s` +
									` · 가장 큰 순간 ${s.peakAt.toFixed(2)} s` +
									` · mp3 ${kb(s.bytes.mp3)}`,
							},
							`${s.dur.toFixed(2)} s · ${fmt1(s.lufs)} LUFS · ${kb(s.bytes.webm)}`,
						),
						el("label", { className: "pick" }, radio, "고르기"),
					),
				),
			);
			cells.set(key, td);
			row.append(td);
		}
		$("#grid tbody").append(row);
	}

	function choose(id, key) {
		picks[id] = key;
		try {
			localStorage.setItem(STORE, JSON.stringify(picks));
		} catch {
			// 저장소를 못 쓰는 환경이면 이 페이지에서만 기억한다
		}
		paintPicks();
	}

	function paintPicks() {
		for (const [key, td] of cells) {
			const [setKey, id] = key.split("/");
			const on = picks[id] === setKey;
			td.classList.toggle("chosen", on);
			td.querySelector("input").checked = on;
		}
		$("#line").textContent = lineOf(picks);
		$("#copied").textContent = "";
	}
	paintPicks();

	$("#reset").addEventListener("click", () => {
		picks = { ...provisional };
		try {
			localStorage.removeItem(STORE);
		} catch {
			// 위와 같다
		}
		paintPicks();
	});
	$("#play-picks").addEventListener("click", () =>
		playSeq(SEQ.map((id) => `${picks[id]}/${id}`)),
	);
	$("#copy").addEventListener("click", () => {
		const text = lineOf(picks);
		const done = (msg) => {
			$("#copied").textContent = msg;
		};
		const fallback = () => {
			const range = document.createRange();
			range.selectNodeContents($("#line"));
			const sel = getSelection();
			sel.removeAllRanges();
			sel.addRange(range);
			done("복사하지 못했다. 줄을 선택해 두었으니 직접 복사한다");
		};
		if (navigator.clipboard?.writeText) {
			navigator.clipboard.writeText(text).then(() => done("복사함"), fallback);
		} else {
			fallback();
		}
	});

	renderNotes();

	// ---- 소리 ----
	let ctx = null;
	let out = null;
	let ready = null;
	const buffers = new Map();

	function ensureAudio() {
		ready ??= load();
		return ready;
	}

	async function load() {
		const AC = window.AudioContext ?? window.webkitAudioContext;
		if (!AC) {
			setStatus("bad", "소리: 이 브라우저는 Web Audio 를 쓸 수 없다");
			return false;
		}
		ctx = new AC();
		out = ctx.createGain();
		out.gain.value = 0.9;
		out.connect(ctx.destination);
		// earshot 데모와 같은 방식: Opus 를 못 튼다고 하면 처음부터 mp3, 디코드에 실패하면 그 파일만 mp3
		const opus = new Audio().canPlayType('audio/webm; codecs="opus"') !== "";
		setStatus("", "소리: 불러오는 중…");
		const jobs = [];
		for (const set of data.sets) {
			for (const id of ids) {
				jobs.push(loadOne(`${set.key}/${id}`, set.sounds[id].file, opus));
			}
		}
		const used = await Promise.all(jobs);
		const count = (ext) => used.filter((u) => u === ext).length;
		const ok = count("webm") + count("mp3");
		document.body.dataset.decoded = String(ok);
		document.body.dataset.webm = String(count("webm"));
		document.body.dataset.mp3 = String(count("mp3"));
		if (ok === 0) {
			setStatus("bad", "소리: 파일을 하나도 디코드하지 못했다");
			return false;
		}
		setStatus(
			ok === used.length ? "on" : "bad",
			`소리: 켜짐 · ${ok}/${used.length}개 디코드 (webm ${count("webm")}, mp3 ${count("mp3")})`,
		);
		return true;
	}

	async function loadOne(key, base, opus) {
		for (const ext of opus ? ["webm", "mp3"] : ["mp3"]) {
			try {
				const res = await fetch(`./${base}.${ext}`);
				if (!res.ok) continue;
				buffers.set(key, await ctx.decodeAudioData(await res.arrayBuffer()));
				return ext;
			} catch {
				// 다음 형식으로 넘어간다
			}
		}
		return null;
	}

	async function start() {
		if (!(await ensureAudio())) return false;
		if (ctx.state === "suspended") await ctx.resume();
		return true;
	}

	function schedule(key, at) {
		const buf = buffers.get(key);
		if (!buf) return;
		const src = ctx.createBufferSource();
		src.buffer = buf;
		src.connect(out);
		src.start(at);
		// 화면 표시는 소리 시각에 맞춰 켠다 (소리가 시계)
		const td = cells.get(key);
		const wait = Math.max(0, (at - ctx.currentTime) * 1000);
		setTimeout(() => td.classList.add("playing"), wait);
		setTimeout(
			() => td.classList.remove("playing"),
			wait + Math.max(200, buf.duration * 1000),
		);
	}

	async function playOne(key) {
		if (await start()) schedule(key, ctx.currentTime + 0.02);
	}

	async function playSeq(keys) {
		if (!(await start())) return;
		const t0 = ctx.currentTime + 0.05;
		keys.forEach((key, i) => {
			schedule(key, t0 + i * GAP);
		});
	}
}

function lineOf(p) {
	return data.ids.map(({ id }) => `${id}=${p?.[id] ?? "?"}`).join(" ");
}

function readStore() {
	try {
		return JSON.parse(localStorage.getItem(STORE) ?? "null");
	} catch {
		return null;
	}
}

function renderNotes() {
	const t = data.target;
	$("#rules").textContent =
		`음량은 BS.1770 K-weighting 을 그대로 쓰고 창만 ${data.window * 1000} ms 로 줄인 최대값(LUFS)으로 맞췄다. ` +
		`표준 400 ms 창은 0.1초 안팎의 짧은 클릭을 창 안의 무음으로 묽혀 작게 재기 때문이다 (표준 400 ms 값, true peak, 들리기 시작 · 가장 큰 순간은 칸의 숫자 줄에 마우스를 올리면 보인다). ` +
		`pop · move · ok · err 는 ${t.pop} LUFS, 배경인 step · tick 은 ${t.step} LUFS (4 dB 작게). ` +
		`webm · mp3 를 디코드해 잰 true peak 는 모두 ${data.tpMax} dBTP 이하다. ` +
		`길이 상한은 tick ${data.cap.tick} s, move ${data.cap.move} s, 나머지 ${data.cap.step} s. mono 48 kHz, 앞뒤 무음을 자르고 끝을 짧게 페이드했다. ` +
		`webm(Opus 64k)을 먼저 쓰고 못 틀면 mp3(64k)를 쓴다.`;

	const answers = $("#answers");
	for (const set of data.sets) {
		const lines = [];
		if (set.theme) lines.push(`theme=${set.theme}`);
		for (const { id } of data.ids) {
			const s = set.sounds[id];
			const args = Object.entries(s.args)
				.filter(([k, v]) => !(k === "seed" && v === 0))
				.map(([k, v]) => `${k}=${v}`)
				.join(" ");
			lines.push(
				`${id.padEnd(5)} "${s.want}"${args ? ` ${args}` : ""} → ${s.design}`,
				...s.summary.split("\n").map((l) => `      ${l}`),
				`      ${s.ko}`,
				"",
			);
		}
		answers.append(
			el(
				"details",
				{},
				el("summary", {}, `${set.key} ${set.name}`),
				el("pre", {}, lines.join("\n").trimEnd()),
			),
		);
	}

	const asks = $("#asks");
	for (const a of data.asks) {
		asks.append(
			el(
				"li",
				{},
				el("code", {}, `"${a.want}"`),
				el("span", { className: "dim" }, ` (${a.id}) → ${a.design}: ${a.ko}`),
				el(
					"details",
					{},
					el("summary", {}, "earshot 답"),
					el("pre", {}, a.summary),
				),
			),
		);
	}
}
