// anidoodle 데모 페이지.
// films/*.html 은 anidoodle 엔진(tools/build-page.mjs)이 내보낸 자체 완결형 플레이어다. 각 파일은
// window.FILM 계약(ready · mount(scale) · seek(frame) · hash() · meta)을 노출하므로, 여기서는 iframe 에
// ?adapter=page 를 붙여 파일 자체 플레이어(클릭 · 스페이스)를 끄고 부모 페이지가 프레임을 직접 넘긴다.
// 프레임 그림은 (frame, env) 의 순수 함수라, 재생은 "지금 시각에 해당하는 프레임 번호를 seek" 일 뿐이다.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const REPO =
  "https://github.com/alexgreensh/anidoodle/blob/4ae27d2c281fcfd01bce87ab13dc5ad4df81a795/";
const HERE =
  "https://github.com/ysoftman/test_code/blob/main/test_pages/anidoodle/"; // Pages 는 .ts 를 내려받게 한다
const HOLD_MS = 2200; // 끝 프레임(완성된 그림)을 보여 주고 처음부터 다시 그리기까지

const fmt = (frame, fps) => {
  const s = frame / fps;
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${String(frame % fps).padStart(2, "0")}`;
};

class FilmPlayer {
  constructor(root, { autoplay = true, loop = true } = {}) {
    this.root = root;
    this.iframe = $("iframe", root);
    this.btn = $('[data-act="play"]', root);
    this.range = $('input[type="range"]', root);
    this.out = Object.fromEntries(
      $$("[data-out]", root).map((el) => [el.dataset.out, el]),
    );
    this.F = null;
    this.meta = null;
    this.cur = 0;
    this.playing = false;
    this.speed = 1;
    this.loop = loop;
    this.autoplay = autoplay && !REDUCED;
    this.quality = 1; // 느린 기기에서 프레임 시간이 길면 해상도를 낮춘다 (1 → 0.75 → 0.5)
    this.ema = 0;
    this.visible = false;
    this.token = 0;
    this.pixel = false;

    this.btn?.addEventListener("click", () => this.toggle());
    this.range?.addEventListener("input", () => {
      this.pause();
      this.seek(Number(this.range.value));
    });
    $$("[data-speed]", root).forEach((b) =>
      b.addEventListener("click", () => {
        this.speed = Number(b.dataset.speed);
        $$("[data-speed]", root).forEach((x) =>
          x.setAttribute("aria-pressed", String(x === b)),
        );
        if (this.playing) this.restartClock();
      }),
    );
    $$("[data-step]", root).forEach((b) =>
      b.addEventListener("click", () => {
        if (!this.F) return;
        this.pause();
        this.seek(
          Math.max(
            0,
            Math.min(
              this.meta.durationFrames - 1,
              this.cur + Number(b.dataset.step),
            ),
          ),
        );
      }),
    );
    $('[data-act="end"]', root)?.addEventListener("click", () => {
      if (!this.F) return;
      this.pause();
      this.seek(this.meta.durationFrames - 1);
    });

    // 화면 밖의 플레이어는 멈춘다: 33개 필름 중 보이는 것만 CPU 를 쓴다
    new IntersectionObserver(
      ([e]) => {
        this.visible = e.isIntersecting;
        if (!this.visible && this.playing) {
          this.resume = true;
          this.pause();
        } else if (this.visible && (this.resume || this.wantPlay)) {
          this.resume = this.wantPlay = false;
          this.play();
        }
      },
      { threshold: 0.1 },
    ).observe(root);
    let rt;
    addEventListener("resize", () => {
      clearTimeout(rt);
      rt = setTimeout(() => this.F && this.applyScale(), 200);
    });
  }

  async load(src, { pixel = false } = {}) {
    const tok = ++this.token;
    this.pause();
    this.F = null;
    this.pixel = pixel;
    this.quality = 1;
    this.root.dataset.busy = "true";
    // 브라우저에 따라 빈 iframe(about:blank)의 load 가 늦게 올 수 있어, FILM 이 생긴 load 만 받는다
    const filmLoaded = new Promise((res) => {
      const on = () => {
        const F = this.iframe.contentWindow?.FILM;
        if (!F) return;
        this.iframe.removeEventListener("load", on);
        res(F);
      };
      this.iframe.addEventListener("load", on);
    });
    // 확장자 없이 요청한다: GitHub Pages 와 `serve` 모두 films/x 를 films/x.html 로 서빙하고, serve 는
    // films/x.html?… 을 films/x 로 리다이렉트하면서 쿼리(adapter)를 버리기 때문이다
    // src 를 바꾸면 필름마다 뒤로 가기 기록이 쌓이므로 replace 로 연다
    this.iframe.contentWindow.location.replace(
      new URL(`${src.replace(/\.html$/, "")}?adapter=page`, location.href),
    );
    const F = await filmLoaded;
    if (tok !== this.token) return;
    await F.ready; // 계약 4번: 모든 에셋이 디코드되기 전에는 프레임 0 도 그리지 않는다
    if (tok !== this.token) return;
    this.F = F;
    this.meta = F.meta;
    if (this.range) this.range.max = String(this.meta.durationFrames - 1);
    this.applyScale();
    this.seek(REDUCED ? this.meta.durationFrames - 1 : 0);
    delete this.root.dataset.busy;
    if (this.autoplay && this.visible) this.play();
    else this.wantPlay = this.autoplay;
  }

  // 무대(iframe) 크기 × devicePixelRatio 에 맞는 배율로 다시 mount 한다. 엔진은 어느 배율에서든 같은
  // 그림을 그린다. 픽셀 아트는 120×120 격자라 한 칸이 정수 픽셀이 되는 배율로만 맞춘다.
  applyScale() {
    const { W, H } = this.meta;
    const r = this.iframe.getBoundingClientRect();
    const fit =
      (Math.min(r.width / W, r.height / H) || 0.5) * (devicePixelRatio || 1);
    let s = Math.min(1, fit) * this.quality;
    if (this.pixel) {
      const cell = Math.max(1, Math.min(W / 120, Math.round((s * W) / 120)));
      s = (cell * 120) / W;
    }
    s = Math.max(0.25, Math.min(1, s));
    this.scale = s;
    this.F.mount(s);
    const canvas = this.iframe.contentDocument.getElementById("film");
    if (canvas) canvas.style.imageRendering = this.pixel ? "pixelated" : "";
    if (this.out.res)
      this.out.res.textContent = `${Math.round(W * s)}×${Math.round(H * s)}`;
    this.seek(this.cur);
  }

  seek(f) {
    if (!this.F) return 0;
    f = Math.max(0, Math.min(this.meta.durationFrames - 1, f));
    const { ms } = this.F.seek(f);
    this.cur = f;
    if (this.range) this.range.value = String(f);
    const { fps, durationFrames: N } = this.meta;
    if (this.out.time)
      this.out.time.textContent = `${fmt(f, fps)} / ${fmt(N - 1, fps)}`;
    if (this.out.frame) this.out.frame.textContent = `${f} / ${N - 1}`;
    if (this.out.ms) this.out.ms.textContent = `${ms.toFixed(1)} ms`;
    this.root.dispatchEvent(new CustomEvent("frame", { detail: { frame: f } }));
    return ms;
  }

  // 재생 시계를 (다시) 맞춘다. 효과음은 이 순간의 프레임을 기준으로 소리를 예약한다
  restartClock() {
    this.t0 = performance.now();
    this.f0 = this.cur;
    this.root.dispatchEvent(
      new CustomEvent("clock", { detail: { frame: this.cur } }),
    );
  }

  play() {
    if (!this.F) {
      this.wantPlay = true;
      return;
    }
    clearTimeout(this.holdTimer);
    if (this.cur >= this.meta.durationFrames - 1) this.seek(0);
    this.playing = true;
    this.restartClock();
    this.syncBtn();
    requestAnimationFrame(this.tick);
  }

  pause() {
    this.playing = false;
    clearTimeout(this.holdTimer);
    this.syncBtn();
    this.root.dispatchEvent(new CustomEvent("halt"));
  }

  toggle() {
    this.playing ? this.pause() : this.play();
  }

  syncBtn() {
    if (!this.btn) return;
    this.btn.textContent = this.playing ? "일시정지" : "재생";
    this.btn.setAttribute("aria-pressed", String(this.playing));
  }

  tick = (now) => {
    if (!this.playing || !this.F) return;
    const N = this.meta.durationFrames;
    // rAF 의 타임스탬프는 그 프레임이 시작한 시각이라 play() 에서 잰 t0 보다 이를 수 있다.
    // 그대로 쓰면 음수 프레임을 seek 하게 되고, 그런 프레임을 받지 않는 필름(charcoalErasure)은 예외를 던진다
    const f = Math.max(
      this.f0,
      Math.floor(
        this.f0 + ((now - this.t0) / 1000) * this.meta.fps * this.speed,
      ),
    );
    if (f >= N - 1) {
      this.seek(N - 1);
      if (!this.loop) return this.pause();
      this.holdTimer = setTimeout(() => {
        if (!this.playing) return;
        this.seek(0);
        this.restartClock();
        requestAnimationFrame(this.tick);
      }, HOLD_MS);
      return;
    }
    if (f !== this.cur) {
      const ms = this.seek(f);
      this.ema = this.ema ? this.ema * 0.92 + ms * 0.08 : ms;
      // 한 프레임이 오래 걸리면 (≈ 20fps 미만) 해상도를 한 단계 낮춘다. 그림은 같고 픽셀 수만 준다
      if (this.ema > 50 && this.quality > 0.5) {
        this.quality = Math.max(0.5, this.quality - 0.25);
        this.ema = 0;
        this.applyScale();
      }
    }
    requestAnimationFrame(this.tick);
  };

  // 결정성 확인: 지금 프레임의 픽셀 해시를 구하고, mount 로 캐시를 모두 버린 뒤 같은 프레임을
  // 처음부터 다시 그려 해시를 비교한다. 같으면 "같은 소스 · 같은 프레임 · 같은 해상도 = 같은 픽셀".
  verify() {
    if (!this.F) return null;
    this.pause();
    const f = this.cur;
    this.F.seek(f);
    const a = this.F.hash();
    this.F.mount(this.scale); // 새 env, 빈 캐시: 이전에 그린 레이어를 재사용하지 못한다
    const t0 = performance.now();
    this.F.seek(f);
    const ms = performance.now() - t0;
    const b = this.F.hash();
    return {
      f,
      a,
      b,
      ms,
      same: a === b,
      res: `${Math.round(this.meta.W * this.scale)}×${Math.round(this.meta.H * this.scale)}`,
    };
  }
}

// ---------------------------------------------------------------- 효과음
// 그려지는 필름은 무음이다. sfx/cues.json 은 필름을 한 프레임씩 그려 바뀐 픽셀로 획 구간을 찾고, 화풍마다
// 고른 소리(연필 획 scratch:pencil, 수채 번짐 ink:bloom, 블록 brick:snap …)를 그 프레임에 둔 큐 시트다
// (_build/sfx.mjs). 소리는 anidoodle 효과음 키트(renderSfx)를 묶은 sfx/worker.js 가 이 브라우저에서
// 합성한다. 녹음 파일은 없고, 같은 큐는 언제 합성해도 같은 샘플이다. Worker 는 지금 프레임 이후의 큐부터
// 하나씩 보내 주고, 받은 큐는 AudioContext 시계로 그 프레임에 맞춰 예약한다.
const SFX_SR = 32000; // 큐 하나 합성에 5–100 ms. 48 kHz 보다 1/3 빠르고 16 kHz 까지 담는다

class FilmSfx {
  constructor(player, { btn, status, info }) {
    this.player = player;
    this.btn = btn;
    this.status = status;
    this.info = info;
    this.on = false;
    this.film = null;
    this.cues = [];
    this.cache = new Map(); // 큐 번호 → { buf, at }
    this.live = new Set();
    this.running = false;
    btn.addEventListener("click", () =>
      this.on ? this.disable() : this.enable(),
    );
    player.root.addEventListener("clock", (e) => this.start(e.detail.frame));
    player.root.addEventListener("halt", () => this.stop());
  }

  async setFilm(id, fps) {
    this.stop();
    this.film = id;
    this.fps = fps;
    this.cues = [];
    this.cache = new Map();
    this.ms = 0;
    this.info.textContent = "";
    this.all ??= fetch("./sfx/cues.json").then((r) => r.json());
    const all = await this.all;
    if (this.film !== id) return;
    const s = all[id];
    this.cues = (s?.cues ?? []).map((c, i) => ({ ...c, i }));
    this.gain = s?.gain ?? 0; // 믹스 전체를 -20 LUFS 근처로 맞추는 필름별 게인 (_build/sfx.mjs levelFor)
    if (this.out) this.out.gain.value = 10 ** (this.gain / 20);
    this.info.textContent = s
      ? `${s.ko} · ` +
        Object.entries(s.count)
          .map(([k, n]) => `${k} ${n}`)
          .join(" · ") +
        ` (큐 ${this.cues.length}개)`
      : "없음";
    if (this.on) this.request(this.player.cur);
    if (this.on && this.player.playing) this.start(this.player.cur);
    this.sync();
  }

  async enable() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      // 겹친 큐의 봉우리만 누르는 리미터. 큐마다의 음량은 키트가 이미 맞춰 둔다
      const lim = this.ctx.createDynamicsCompressor();
      lim.threshold.value = -6;
      lim.knee.value = 3;
      lim.ratio.value = 12;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      this.out = this.ctx.createGain();
      this.out.gain.value = 10 ** ((this.gain ?? 0) / 20);
      this.out.connect(lim).connect(this.ctx.destination);
      this.worker = new Worker("./sfx/worker.js");
      this.worker.onmessage = (e) => this.receive(e.data);
      this.worker.onerror = (e) => {
        console.error("sfx worker:", e.message);
        this.failed = e.message;
        this.sync();
      };
    }
    await this.ctx.resume();
    this.on = true;
    if (this.cues.length) this.request(this.player.cur);
    if (this.player.playing) this.start(this.player.cur);
    this.sync();
  }

  disable() {
    this.on = false;
    this.stop();
    this.worker?.postMessage({ film: null, fps: 1, sr: SFX_SR, cues: [] });
    this.sync();
  }

  // 아직 없는 큐를 지금 프레임 2초 전부터 끝까지, 그다음 앞쪽 순서로 합성해 달라고 한다
  request(frame) {
    const todo = this.cues.filter((c) => !this.cache.has(c.i));
    const from = frame - 2 * this.fps;
    this.worker.postMessage({
      film: this.film,
      fps: this.fps,
      sr: SFX_SR,
      cues: [
        ...todo.filter((c) => c.f >= from),
        ...todo.filter((c) => c.f < from),
      ],
    });
  }

  receive(m) {
    if (m.film !== this.film || !this.ctx) return;
    if (!m.done) {
      const buf = this.ctx.createBuffer(2, m.L.length, SFX_SR);
      buf.copyToChannel(m.L, 0);
      buf.copyToChannel(m.R, 1);
      this.cache.set(m.i, { buf, at: m.at });
      this.ms += m.ms;
      if (this.running) this.schedule(m.i);
    }
    this.sync();
  }

  // 필름 시계가 frame 에서 (다시) 출발했다: 그 순간의 AudioContext 시각을 frame 의 시각으로 삼는다
  start(frame) {
    this.stop();
    if (!this.on || !this.ctx || !this.cues.length) return this.sync();
    if (this.player.speed !== 1) return this.sync();
    this.running = true;
    this.a0 =
      this.ctx.currentTime -
      (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    this.t0 = frame / this.fps;
    for (const i of this.cache.keys()) this.schedule(i);
    this.request(frame);
    this.sync();
  }

  schedule(i) {
    const { buf, at } = this.cache.get(i);
    const now = this.ctx.currentTime,
      when = this.a0 + (at - this.t0);
    if (when + buf.duration <= now) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.out);
    if (when >= now) src.start(when);
    else src.start(now, now - when); // 이미 시작했어야 할 큐는 지금 위치부터
    this.live.add(src);
    src.onended = () => this.live.delete(src);
  }

  stop() {
    for (const s of this.live)
      try {
        s.stop();
      } catch {}
    this.live.clear();
    this.running = false;
  }

  sync() {
    this.btn.textContent = this.on ? "효과음 끄기" : "효과음 켜기";
    this.btn.setAttribute("aria-pressed", String(this.on));
    const n = this.cues.length,
      have = this.cues.filter((c) => this.cache.has(c.i)).length;
    this.status.textContent = this.failed
      ? "합성 실패"
      : !this.on
        ? "꺼짐"
        : !n
          ? "불러오는 중"
          : this.player.speed !== 1
            ? "1× 에서만 재생"
            : have < n
              ? `합성 중 ${have}/${n}`
              : `큐 ${n}개 합성 ${this.ms.toFixed(0)} ms`;
  }
}

// ---------------------------------------------------------------- 스튜디오
const YSOFTMAN = {
  id: "ysoftman",
  name: "ysoftman doodle (original)",
  ko: "ysoftman 두들 (이 저장소에서 작성)",
  family: "watercolour",
  familyKo: "연필 · 수채 · 잉크",
  medium:
    "anidoodle 의 Gfx · sumiEKit 로 이 저장소에서 직접 쓴 필름. 청회색 보조선 → 연필 밑그림 → 파스텔 배경 · 글자별 수채 번짐 → 그림자 · 잉크 윤곽 → 부제 손글씨 → 두들 소품 순서로 그린다",
  heroKo:
    "ysoftman 손글씨 두들과 부제 sentimental programmer, 터미널 · 전구 · 머그컵 · 종이비행기",
  hero: "hand-lettered ysoftman doodle, subtitled sentimental programmer, with maker props",
  film: "ysoftman",
  title: "ysoftman doodle · 두들",
  W: 1080,
  H: 1080,
  fps: 30,
  frames: 540,
  local: true,
  source: "src/ysoftman.ts",
};

const MUKMAE = {
  id: "mukmae",
  name: "Ink plum (original)",
  ko: "묵매 (이 저장소에서 작성)",
  family: "ink",
  familyKo: "먹 · 잉크",
  medium:
    "anidoodle 의 수묵 키트(sumiEKit)로 이 저장소에서 직접 쓴 필름. 줄기 → 가지 → 새 가지 → 잔가지 → 꽃잎 → 꽃술 → 이끼점 → 낙관 순서로 그린다",
  heroKo: "꽃 핀 오래된 매화 가지",
  hero: "an old plum branch in bloom",
  film: "mukmae",
  title: "Ink plum · 墨梅 (sumi-e)",
  W: 1080,
  H: 1080,
  fps: 30,
  frames: 540,
  local: true,
  source: "src/mukmae.ts",
};

const studio = async () => {
  const root = $("#studio-player");
  const player = new FilmPlayer(root);
  const sfx = new FilmSfx(player, {
    btn: $("#sfx-btn"),
    status: $("#sfx-status"),
    info: $("#st-sfx"),
  });
  const styles = await (await fetch("./styles.json")).json();
  const all = [YSOFTMAN, MUKMAE, ...styles];
  const byId = new Map(all.map((s) => [s.id, s]));
  const grid = $("#gallery");
  grid.innerHTML = all
    .map(
      (s) =>
        `<button class="sw${s.local ? " own" : ""}" type="button" data-id="${s.id}" aria-pressed="false" title="${s.name}">` +
        `<img src="./thumbs/${s.id}.webp" alt="" width="160" height="160" loading="lazy" decoding="async" />` +
        `<span>${s.ko}</span></button>`,
    )
    .join("");
  $("#style-count").textContent = String(styles.length);

  const info = {
    ko: $("#st-ko"),
    en: $("#st-en"),
    family: $("#st-family"),
    hero: $("#st-hero"),
    medium: $("#st-medium"),
    len: $("#st-len"),
    file: $("#st-file"),
    src: $("#st-src"),
  };
  const select = (id, push = true) => {
    const s = byId.get(id) ?? byId.get("ysoftman");
    $$(".sw", grid).forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.id === s.id)),
    );
    info.ko.textContent = s.ko;
    info.en.textContent = `${s.name} · ${s.title}`;
    info.family.textContent = s.familyKo;
    info.hero.textContent = `${s.heroKo} (${s.hero})`;
    info.medium.textContent = s.medium;
    info.len.textContent = `${s.W}×${s.H} · ${s.frames} 프레임 · ${(s.frames / s.fps).toFixed(0)} 초 @ ${s.fps}fps`;
    info.file.href = `./films/${s.id}.html`;
    info.src.href = (s.local ? HERE : REPO) + s.source;
    info.src.textContent = s.local
      ? `${s.source} (이 저장소)`
      : s.source.replace("skills/anidoodle/engine/", "");
    $("#verify-out").textContent = "";
    sfx.setFilm(s.id, s.fps);
    player.load(`./films/${s.id}.html`, { pixel: s.id === "pixelArt" });
    if (push) {
      const u = new URL(location.href);
      u.searchParams.set("style", s.id);
      history.replaceState(null, "", u);
    }
  };
  grid.addEventListener("click", (e) => {
    const b = e.target.closest(".sw");
    if (!b) return;
    select(b.dataset.id);
    // 갤러리는 무대보다 한참 아래에 있다: 가려진 무대를 화면 안으로 데려온다
    $(".stage", root).scrollIntoView({
      block: "nearest",
      behavior: REDUCED ? "auto" : "smooth",
    });
  });
  $("#verify").addEventListener("click", () => {
    const r = player.verify();
    if (!r) return;
    $("#verify-out").innerHTML =
      `프레임 ${r.f} @ ${r.res}: <code>${r.a}</code> → 캐시를 비우고 다시 그림 (${r.ms.toFixed(0)} ms) → <code>${r.b}</code> ` +
      (r.same ? `<b class="ok">같은 픽셀</b>` : `<b class="bad">다름</b>`);
  });
  select(
    new URLSearchParams(location.search).get("style") ?? "ysoftman",
    false,
  );
};

studio();
