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
    this.iframe.src = `${src.replace(/\.html$/, "")}?adapter=page`;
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

  restartClock() {
    this.t0 = performance.now();
    this.f0 = this.cur;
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
    const f = Math.floor(
      this.f0 + ((now - this.t0) / 1000) * this.meta.fps * this.speed,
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

// ---------------------------------------------------------------- 01 스튜디오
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
};

const studio = async () => {
  const root = $("#studio-player");
  const player = new FilmPlayer(root);
  const styles = await (await fetch("./styles.json")).json();
  const all = [...styles, MUKMAE];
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
    const s = byId.get(id) ?? byId.get("colouredPencil");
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
    info.src.href = s.local ? "#mukmae" : REPO + s.source;
    info.src.textContent = s.local
      ? "src/mukmae.ts (아래 04 섹션)"
      : s.source.replace("skills/anidoodle/engine/", "");
    if (s.local) info.src.removeAttribute("target");
    else info.src.target = "_blank";
    $("#verify-out").textContent = "";
    player.load(`./films/${s.id}.html`, { pixel: s.id === "pixelArt" });
    if (push) {
      const u = new URL(location.href);
      u.searchParams.set("style", s.id);
      history.replaceState(null, "", u);
    }
  };
  grid.addEventListener("click", (e) => {
    const b = e.target.closest(".sw");
    if (b) select(b.dataset.id);
  });
  $$("[data-pick]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      select(a.dataset.pick);
      $("#studio").scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" });
    }),
  );
  $("#verify").addEventListener("click", () => {
    const r = player.verify();
    if (!r) return;
    $("#verify-out").innerHTML =
      `프레임 ${r.f} @ ${r.res}: <code>${r.a}</code> → 캐시를 비우고 다시 그림 (${r.ms.toFixed(0)} ms) → <code>${r.b}</code> ` +
      (r.same ? `<b class="ok">같은 픽셀</b>` : `<b class="bad">다름</b>`);
  });
  select(
    new URLSearchParams(location.search).get("style") ?? "colouredPencil",
    false,
  );
};

// ---------------------------------------------------------------- 02 · 03 · 04 단독 플레이어
const solo = (id, src, opts) => {
  const root = document.getElementById(id);
  if (!root) return;
  const p = new FilmPlayer(root);
  p.load(src, opts);
};

const source = async () => {
  const pre = $("#mukmae-src");
  try {
    const text = await (await fetch("./src/mukmae.ts")).text();
    pre.textContent = text;
    $("#mukmae-lines").textContent = String(text.split("\n").length - 1);
  } catch {
    pre.textContent = "소스를 불러오지 못했다. src/mukmae.ts 를 직접 연다.";
  }
};

// ---------------------------------------------------------------- 05 인터랙티브 폼
// <ani-doodle piece="form-mascot"> 는 data-anidoodle 이 붙은 요소의 포커스 · 입력 길이 · 커서 위치만
// 입력 로그에 넣는다 (입력 내용은 보지 않는다). 상태(idle · peek · error · busy · success)는 페이지가 알린다.
const form = () => {
  const f = $("#bit-form");
  if (!f) return;
  const bit = () => $("#bit");
  const msg = $("#bit-msg"),
    pw = $("#bit-pw"),
    rv = $("#bit-reveal"),
    btn = $("#bit-submit");
  let state = "idle";
  const set = (s) => {
    state = s;
    bit()?.setState?.(s);
  };
  rv.addEventListener("mousedown", (e) => e.preventDefault()); // 포커스를 비밀번호 칸에 둔 채로 토글
  rv.addEventListener("click", () => {
    const on = rv.getAttribute("aria-pressed") !== "true";
    rv.setAttribute("aria-pressed", String(on));
    rv.textContent = on ? "숨기기" : "보기";
    pw.type = on ? "text" : "password";
    if (state === "idle" || state === "peek") set(on ? "peek" : "idle");
  });
  f.addEventListener("input", (e) => {
    e.target.removeAttribute("aria-invalid");
    if (state === "error") {
      msg.textContent = "";
      set(rv.getAttribute("aria-pressed") === "true" ? "peek" : "idle");
    }
  });
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state === "busy") return;
    if (state === "success") {
      f.reset();
      btn.textContent = "가입하기";
      btn.classList.remove("done");
      msg.textContent = "";
      msg.className = "bit-msg";
      return set("idle");
    }
    const bad = [];
    if (!$("#bit-name").value.trim())
      bad.push(["bit-name", "이름을 알려 주세요."]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($("#bit-email").value))
      bad.push(["bit-email", "이메일 형식이 맞지 않아요."]);
    if (pw.value.length < 8)
      bad.push(["bit-pw", "비밀번호는 8자 이상이어야 해요."]);
    if (bad.length) {
      bad.forEach(([id]) =>
        document.getElementById(id).setAttribute("aria-invalid", "true"),
      );
      msg.className = "bit-msg";
      msg.textContent = bad[0][1];
      return set("error");
    }
    msg.textContent = "";
    btn.disabled = true;
    btn.textContent = "처리 중…";
    set("busy");
    setTimeout(() => {
      set("success");
      btn.disabled = false;
      btn.classList.add("done");
      btn.textContent = "가입 완료 (다시 하기)";
      msg.className = "bit-msg ok";
      msg.textContent =
        "가입했어요. 실제로는 아무 데도 보내지 않는 데모 폼입니다.";
    }, 1100);
  });
};

studio();
solo("chalk-player", "./films/moonPhases.html");
solo("pixel-player", "./films/pixelArt.html", { pixel: true });
solo("mukmae-player", "./films/mukmae.html");
source();
form();
