// 필름 HTML 을 한 프레임씩 그려 MP4 · GIF 로 내보낸다. 배포하지 않는 작업용 스크립트다.
//
//   # films/ysoftman.html 하나
//   bun test_pages/anidoodle/_build/export.mjs ysoftman --out /tmp/anidoodle-export
//   # films/ 전체
//   bun test_pages/anidoodle/_build/export.mjs --all --out /tmp/anidoodle-export
//
// 인자는 films/<id>.html 의 필름 id 다. id 를 여러 개 주면 필름마다 따로 만든다.
// pixelArt 도 화풍 옵션이 아니라 필름 하나라서 `ysoftman pixelArt` 는 두 필름을 각각 내보낸다.
//
// 옵션
//   --out <dir>        출력 디렉터리 (기본: ./anidoodle-export)
//   --scale <n>        mount 배율, 1 = 원본 크기 (기본 1). pixelArt 는 n/9 로 내려 맞춘다
//   --gif-width <px>   GIF 가로 폭 (기본 480)
//   --gif-fps <n>      GIF fps (기본 15)
//   --no-gif           MP4 만 만든다
//
// 필요한 것: bun, ffmpeg, playwright-core (엔진 node_modules · 일반 해석 · bun 전역 순서로 찾는다), Chrome 또는 playwright Chromium.
// 효과음은 페이지에서 실시간으로 합성하므로 영상에는 들어가지 않는다.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEMO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FILMS = resolve(DEMO, "films");

// ---------------------------------------------------------------- 인자
const args = process.argv.slice(2);
const flag = (k) => {
	const i = args.indexOf(`--${k}`);
	if (i < 0) return undefined;
	const v = args[i + 1];
	args.splice(i, 2);
	return v;
};
const out = resolve(flag("out") ?? "anidoodle-export");
const scale = Number(flag("scale") ?? 1);
const gifW = Number(flag("gif-width") ?? 480);
const gifFps = Number(flag("gif-fps") ?? 15);
const noGif = args.includes("--no-gif");
const all = args.includes("--all");
const all_ids = readdirSync(FILMS)
	.filter((f) => f.endsWith(".html"))
	.map((f) => f.slice(0, -5))
	.sort();
const ids = all ? all_ids : args.filter((a) => !a.startsWith("--"));
const unknown = ids.filter((id) => !all_ids.includes(id));
if (!ids.length || unknown.length || !(scale > 0 && scale <= 1)) {
	if (unknown.length) console.error(`없는 필름: ${unknown.join(", ")}`);
	console.error(
		"usage: bun _build/export.mjs <film id...> | --all [--out dir] [--scale 1] [--gif-width 480] [--gif-fps 15] [--no-gif]",
	);
	console.error(`films: ${all_ids.join(" ")}`);
	process.exit(1);
}
try {
	execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
	console.error("ffmpeg 가 필요하다");
	process.exit(1);
}

// ---------------------------------------------------------------- playwright-core · 브라우저
const loadPlaywright = () => {
	const bases = [
		process.env.ANIDOODLE_ENGINE &&
			resolve(process.env.ANIDOODLE_ENGINE, "package.json"),
		import.meta.url,
		resolve(homedir(), ".bun/install/global/package.json"),
	].filter(Boolean);
	for (const b of bases) {
		try {
			return createRequire(b)("playwright-core");
		} catch {}
	}
	console.error(
		"playwright-core 를 찾지 못했다: bun add -g playwright-core 또는 ANIDOODLE_ENGINE=<엔진 경로>",
	);
	process.exit(1);
};
const { chromium } = loadPlaywright();
const launch = async () => {
	try {
		return await chromium.launch({ channel: "chrome" });
	} catch {
		return await chromium.launch();
	}
};

// ---------------------------------------------------------------- ffmpeg
const ffmpeg = (argv, stdin = "ignore") =>
	spawn("ffmpeg", ["-y", "-loglevel", "error", ...argv], {
		stdio: [stdin, "inherit", "inherit"],
	});
const done = (p) =>
	new Promise((ok, ng) =>
		p.on("close", (c) => (c === 0 ? ok() : ng(new Error(`ffmpeg exit ${c}`)))),
	);

// ---------------------------------------------------------------- 내보내기
mkdirSync(out, { recursive: true });
const browser = await launch();
const page = await browser.newPage();
const tty = process.stdout.isTTY;

for (const id of ids) {
	const errors = [];
	const onError = (e) => errors.push(e.message);
	page.on("pageerror", onError);
	const pixel = id === "pixelArt";
	// 픽셀 아트는 120 칸 격자라 한 칸이 정수 픽셀이 되는 1080 의 n/9 로만 그린다 (app.js 와 같은 규칙)
	const s = pixel ? Math.max(1, Math.floor(scale * 9)) / 9 : scale;
	await page.goto(
		`${pathToFileURL(resolve(FILMS, `${id}.html`)).href}?adapter=export`,
	);
	const meta = await page.evaluate(async (s) => {
		const F = window.FILM;
		await F.ready;
		F.mount(s);
		const { fps, durationFrames } = F.meta;
		const c = document.querySelector("canvas");
		return { fps, N: durationFrames, w: c.width, h: c.height };
	}, s);

	const mp4 = resolve(out, `${id}.mp4`);
	const enc = ffmpeg(
		[
			...[
				"-f",
				"image2pipe",
				"-framerate",
				String(meta.fps),
				"-c:v",
				"png",
				"-i",
				"-",
			],
			...[
				"-c:v",
				"libx264",
				"-pix_fmt",
				"yuv420p",
				"-crf",
				"18",
				"-preset",
				"slow",
			],
			// yuv420p 는 가로 · 세로가 짝수여야 한다
			...["-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2"],
			...["-movflags", "+faststart", mp4],
		],
		"pipe",
	);
	const encoded = done(enc);
	const write = (buf) =>
		new Promise((ok) =>
			enc.stdin.write(buf) ? ok() : enc.stdin.once("drain", ok),
		);

	const t0 = Date.now();
	for (let f = 0; f < meta.N; f++) {
		const b64 = await page.evaluate((f) => {
			window.FILM.seek(f);
			return window.FILM.png();
		}, f);
		await write(Buffer.from(b64, "base64"));
		if (tty && f % 30 === 0) process.stdout.write(`\r${id} ${f}/${meta.N}`);
	}
	enc.stdin.end();
	await encoded;
	page.off("pageerror", onError);
	const sec = ((Date.now() - t0) / 1000).toFixed(1);
	console.log(
		`${tty ? "\r" : ""}${id} ${meta.w}×${meta.h} ${meta.N}f @${meta.fps}fps, ${sec}s → ${mp4}`,
	);

	if (!noGif) {
		// MP4 에서 팔레트를 뽑아 GIF 를 만든다. 픽셀 아트는 보간 없이 줄인다
		const gif = resolve(out, `${id}.gif`);
		const flags = pixel ? "neighbor" : "lanczos";
		await done(
			ffmpeg([
				...["-i", mp4, "-vf"],
				`fps=${gifFps},scale=${gifW}:-2:flags=${flags},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
				gif,
			]),
		);
		console.log(`${id} → ${gif}`);
	}
	if (errors.length) console.log(`${id} page errors:`, errors);
}
await browser.close();
