// earshot 데모 페이지. 소리는 모두 _build/build.py 가 earshot 으로 미리 만든 파일이고 (data.json 이 목록),
// 이 스크립트는 그것을 Web Audio 로 재생할 뿐이다. 브라우저 정책상 오디오는 첫 클릭에서 켠다.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
// earshot README: 웹에는 webm(Opus)을 먼저, 못 트는 브라우저에는 mp3
const EXT = new Audio().canPlayType('audio/webm; codecs="opus"')
  ? "webm"
  : "mp3";

// ---------------------------------------------------------------- 오디오
let ctx = null;
let out = null;
const audio = () => {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
};
const buffers = new Map();
const load = (base) => {
  if (!buffers.has(base))
    buffers.set(
      base,
      (async () => {
        const exts = EXT === "webm" ? ["webm", "mp3"] : ["mp3"];
        for (const ext of exts) {
          try {
            const r = await fetch(`./${base}.${ext}`);
            if (!r.ok) throw new Error(`${r.status} ${base}.${ext}`);
            return await audio().decodeAudioData(await r.arrayBuffer());
          } catch (e) {
            if (ext === exts.at(-1)) throw e; // webm 디코드에 실패하면 mp3 로 한 번 더
          }
        }
      })().catch((e) => {
        buffers.delete(base); // 실패를 남겨 두지 않는다: 다시 누르면 다시 받는다
        throw e;
      }),
    );
  return buffers.get(base);
};

const playError = $("#play-error");
const showError = (e) => {
  console.warn("earshot:", e);
  playError.textContent =
    "소리를 불러오지 못했다. 연결을 확인하고 다시 누르면 다시 받는다.";
  playError.hidden = false;
};

// 한 번에 하나만 (테이크 · 대안 · 사운드보드 · 필름). 미니 앱의 소리는 겹쳐도 된다 (exclusive: false)
let solo = null;
let lastAsk = 0; // 누를 때마다 하나씩 는다: 받는 동안 다른 소리를 눌렀으면 늦게 온 쪽은 틀지 않는다
const play = async (base, { el, at, exclusive = true, onTick } = {}) => {
  const c = audio();
  const ask = exclusive ? ++lastAsk : 0;
  const stale = () => exclusive && ask !== lastAsk;
  let buf;
  try {
    buf = await load(base);
  } catch (e) {
    if (!stale()) showError(e);
    return;
  }
  if (stale()) return;
  playError.hidden = true;
  if (exclusive) solo?.stop();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(out);
  const offset = at ? at[0] / 1000 : 0,
    dur = at ? at[1] / 1000 : buf.duration;
  src.start(0, offset, dur);
  const t0 = c.currentTime;
  let raf = 0;
  // 멈추는 즉시 표시를 지운다. ended 는 늦게 와서, 같은 버튼을 다시 눌렀을 때 새 표시까지 지울 수 있다
  const finish = () => {
    src.onended = null;
    cancelAnimationFrame(raf);
    onTick?.(0);
    el?.classList.remove("playing");
    if (solo === handle) solo = null;
  };
  const handle = {
    stop() {
      finish();
      src.stop();
    },
  };
  el?.classList.add("playing");
  if (onTick) {
    const step = () => {
      onTick(Math.min(1, (c.currentTime - t0) / dur));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  src.onended = finish;
  if (exclusive) solo = handle;
};

// ---------------------------------------------------------------- 파형
const css = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const drawWave = (canvas, w, progress = 0) => {
  const dpr = devicePixelRatio || 1,
    W = canvas.clientWidth,
    H = canvas.clientHeight;
  if (!W) return;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  const bw = W / w.length,
    mid = H / 2,
    ink = css("--axis"),
    on = css("--link");
  w.forEach((v, i) => {
    const h = Math.max(1, (v / 100) * (H - 2));
    g.fillStyle = (i + 0.5) / w.length <= progress ? on : ink;
    g.fillRect(i * bw + 0.5, mid - h / 2, Math.max(1, bw - 1), h);
  });
};

// ---------------------------------------------------------------- 01 요청
const renderRequests = (reqs) => {
  $("#reqs").innerHTML = reqs
    .map((r, i) => {
      const opts = Object.entries(r.opts)
        .map(([k, v]) => ` --${k} ${v}`)
        .join("");
      const why = r.why.length
        ? ` <span class="muted">[${esc(r.why.join(", "))}]</span>`
        : "";
      const unk = r.unknown.length
        ? `<div class="mono bad">이해하지 못한 단어: ${esc(r.unknown.join(", "))}</div>`
        : "";
      const takes = r.takes
        .map(
          (t, j) =>
            `<button class="take" type="button" data-req="${i}" data-take="${j}" aria-label="테이크 ${j + 1} 재생, ${t.dur}초">` +
            `<canvas aria-hidden="true"></canvas><span>${r.takes.length > 1 ? `${j + 1} · ` : ""}${t.dur}s${t.loop ? " · 루프" : ""}</span></button>`,
        )
        .join("");
      const also = r.also
        .map(
          (a, j) =>
            `<button type="button" data-req="${i}" data-alt="${j}">${esc(a.sound)}${a.cut ? " (앞 3초)" : ""}</button>`,
        )
        .join("");
      return (
        `<article class="req">` +
        `<span class="tag">${esc(r.tag)}</span>` +
        `<div class="want">"${esc(r.want)}"${opts ? `<span class="muted">${esc(opts)}</span>` : ""}</div>` +
        `<p class="ko">${esc(r.ko)}</p>` +
        `<div class="pick">→ <b>${esc(r.sound)}</b>${why}</div>${unk}` +
        `<div class="takes" style="grid-template-columns:repeat(${Math.max(r.takes.length, 1)},minmax(0,1fr))">${takes}</div>` +
        `<div class="also">also ${also}</div>` +
        `<details><summary>earshot 출력</summary><pre class="out">${esc(r.summary)}</pre></details>` +
        `</article>`
      );
    })
    .join("");
  const redraw = () =>
    $$(".take").forEach((b) =>
      drawWave(
        $("canvas", b),
        reqs[b.dataset.req].takes[b.dataset.take].w,
        b._p ?? 0,
      ),
    );
  redraw();
  let rt;
  addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(redraw, 150);
  });
  addEventListener("themechange", redraw);
  $("#reqs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-req]");
    if (!b) return;
    const r = reqs[b.dataset.req];
    if (b.dataset.take !== undefined) {
      const t = r.takes[b.dataset.take],
        cv = $("canvas", b);
      play(t.file, {
        el: b,
        onTick: (p) => {
          b._p = p;
          drawWave(cv, t.w, p);
        },
      });
    } else play(r.also[b.dataset.alt].file, { el: b });
  });
};

// ---------------------------------------------------------------- 02 세트
const SET_NOTE = {
  game: "메뉴 · 보상 · 징글 · 동작에 쓰는 22개. 칸마다 세트 안의 이름과 earshot 이 고른 디자인이다.",
  arcade:
    "8비트 콘솔의 채널로 만든 칩 사운드 16개. 칩 사운드는 이렇게 청할 때만 나온다.",
  film: "모션 영상을 실측해 맞춘 17개. 악기 없이 작은 실제 동작을 쓴다: 등장은 문이 닫히는 소리(thump/door), 타이틀 · 로고는 무거운 가방이 떨어지는 소리, 반짝임은 칼을 뽑는 소리.",
};
const sets = (S) => {
  const ui = S.ui,
    byName = Object.fromEntries(ui.sounds.map((s) => [s.name, s]));
  const last = $("#ui-last");
  const uiPlay = (name) => {
    const s = byName[name];
    play(ui.file, { at: s.at, exclusive: false });
    last.innerHTML = `<b>${name}</b> → ${s.sound} (${s.dur}s, ${s.lufs} LUFS)`;
  };
  const app = $("#app");
  $$("[data-ui]", app).forEach((b) =>
    b.addEventListener("click", () => uiPlay(b.dataset.ui)),
  );
  let hoverAt = 0;
  $$(".menu li", app).forEach((li) =>
    li.addEventListener("mouseenter", () => {
      if (!ctx || performance.now() - hoverAt < 120) return; // 첫 클릭 전에는 오디오를 켤 수 없다
      hoverAt = performance.now();
      uiPlay("hover");
    }),
  );
  const sw = $("#sw");
  sw.addEventListener("click", () => {
    const on = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", String(on));
    uiPlay(on ? "toggle_on" : "toggle_off");
  });
  let page = 1;
  const pageOut = $("#page");
  const turn = (d) => {
    const p = Math.max(1, Math.min(5, page + d));
    if (p === page) return uiPlay("error");
    page = p;
    pageOut.textContent = `${page} / 5 쪽`;
    uiPlay(d > 0 ? "next" : "back");
  };
  $("#prev").addEventListener("click", () => turn(-1));
  $("#next").addEventListener("click", () => turn(1));
  const drawer = $("#drawer"),
    db = $("#drawer-btn");
  db.addEventListener("click", () => {
    const open = !drawer.classList.contains("open");
    drawer.classList.toggle("open", open);
    db.setAttribute("aria-expanded", String(open));
    db.textContent = open ? "서랍 닫기" : "서랍 열기";
    uiPlay(open ? "open" : "close");
  });
  const msg = $("#msg"),
    chat = $("#chat");
  let typeAt = 0;
  msg.addEventListener("keydown", (e) => {
    if (e.isComposing || e.key === "Enter") return;
    if (e.key.length !== 1 && e.key !== "Backspace") return;
    if (performance.now() - typeAt < 35) return;
    typeAt = performance.now();
    uiPlay("type");
  });
  const bubble = (text, me) => {
    const p = document.createElement("p");
    p.className = me ? "me" : "";
    p.textContent = text;
    chat.append(p);
    chat.scrollTop = chat.scrollHeight;
  };
  $("#send-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = msg.value.trim();
    if (!text) return uiPlay("warning");
    msg.value = "";
    bubble(text, true);
    uiPlay("send");
    setTimeout(() => {
      bubble(`받았어요: ${text}`, false);
      uiPlay("receive");
    }, 700);
  });
  const todo = $("#todo");
  const fill = () => {
    todo.innerHTML = ["장보기", "답장 쓰기", "사진 정리"]
      .map(
        (t) =>
          `<li><span>${t}</span><button class="ctl" type="button" data-del aria-label="${t} 지우기">지우기</button></li>`,
      )
      .join("");
  };
  fill();
  todo.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.fill !== undefined) {
      fill();
      return uiPlay("tap");
    }
    b.closest("li").remove();
    uiPlay("delete");
    if (!todo.children.length)
      todo.innerHTML = `<li><span class="muted">다 지웠다</span><button class="ctl" type="button" data-fill>다시 채우기</button></li>`;
  });

  // game · arcade · film 사운드보드
  const pads = $("#pads"),
    note = $("#set-note");
  const show = (name) => {
    const s = S[name];
    $$("[data-set]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.set === name)),
    );
    note.textContent = SET_NOTE[name];
    pads.innerHTML = s.sounds
      .map(
        (x, i) =>
          `<button class="pad" type="button" data-i="${i}"><b>${esc(x.name)}</b><span>${esc(x.sound)} · ${x.dur}s</span></button>`,
      )
      .join("");
    pads.dataset.set = name;
  };
  $$("[data-set]").forEach((b) =>
    b.addEventListener("click", () => show(b.dataset.set)),
  );
  pads.addEventListener("click", (e) => {
    const b = e.target.closest(".pad");
    if (!b) return;
    const s = S[pads.dataset.set];
    play(s.file, { at: s.sounds[b.dataset.i].at, el: b });
  });
  show("game");
};

// ---------------------------------------------------------------- 03 anidoodle 필름 + earshot 트랙
// 필름 HTML 은 anidoodle 엔진이 내보낸 것을 그대로 쓴다 (window.FILM: ready · mount · seek · meta).
// 트랙은 Web Audio 버퍼로 재생하고, 그림은 AudioContext 시각에서 나온 프레임으로 넘긴다: 소리가 시계다.
const ROLE_KO = { stroke: "획 큐", seal: "낙관 큐", click: "첫 획 직전" };
const fmtT = (s) =>
  `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;

class TrackFilm {
  constructor(el, id, info, sheet) {
    this.el = el;
    this.id = id;
    this.info = info;
    this.cues = sheet?.cues ?? [];
    this.iframe = $("iframe", el);
    this.btn = $(".play", el);
    this.range = $("input[type=range]", el);
    this.time = $(".time", el);
    this.lane = $("canvas.lane", el);
    this.F = null;
    this.src = null;
    this.cur = info.frames - 1;
    this.range.max = String(info.frames - 1);
    this.btn.addEventListener("click", () =>
      this.src ? this.stop() : this.play(),
    );
    this.range.addEventListener("input", async () => {
      const f = Number(this.range.value),
        was = !!this.src;
      this.stop();
      await this.ensure();
      this.show(f);
      if (was) this.play();
    });
    new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) this.ensure();
        else this.stop();
      },
      { rootMargin: "200px" },
    ).observe(el);
    addEventListener("resize", () => {
      this.drawLane();
      if (this.F) this.mount();
    });
    addEventListener("themechange", () => this.drawLane());
    this.show(this.cur);
    this.sync();
  }

  ensure() {
    this.ready ??= new Promise((res) => {
      const on = () => {
        const F = this.iframe.contentWindow?.FILM;
        if (!F) return;
        this.iframe.removeEventListener("load", on);
        F.ready.then(() => {
          this.F = F;
          this.mount(); // 재생 전에는 완성된 그림(마지막 프레임)을 보여 준다
          res();
        });
      };
      this.iframe.addEventListener("load", on);
      // 확장자 없이 요청한다 (anidoodle 데모와 같은 이유: serve 가 .html 리다이렉트에서 쿼리를 버린다)
      this.iframe.src = `../anidoodle/films/${this.id}?adapter=page`;
    });
    return this.ready;
  }

  mount() {
    const { W, H } = this.F.meta,
      r = this.iframe.getBoundingClientRect();
    const s = Math.min(r.width / W, r.height / H) * (devicePixelRatio || 1);
    this.F.mount(Math.max(0.25, Math.min(1, s)));
    this.F.seek(this.cur);
  }

  show(f) {
    f = Math.max(0, Math.min(this.info.frames - 1, f));
    if (this.F && f !== this.cur) this.F.seek(f);
    this.cur = f;
    this.range.value = String(f);
    this.time.textContent = `${fmtT(f / this.info.fps)} / ${fmtT((this.info.frames - 1) / this.info.fps)}`;
    this.drawLane();
  }

  async play() {
    const c = audio(); // 클릭 안에서 오디오를 켠다
    const ask = ++lastAsk;
    let buf;
    try {
      await this.ensure();
      buf = await load(this.info.file);
    } catch (e) {
      if (ask === lastAsk) showError(e);
      return;
    }
    if (ask !== lastAsk) return;
    playError.hidden = true;
    solo?.stop(); // 다른 필름이나 테이크가 나오고 있으면 멈춘다
    solo = this;
    const { fps, frames } = this.info;
    const from = this.cur >= frames - 1 ? 0 : this.cur;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(out);
    src.start(0, from / fps);
    const t0 = c.currentTime - from / fps;
    this.src = src;
    src.onended = () => {
      if (this.src !== src) return;
      this.stop();
    };
    this.sync();
    // 오디오 출력 장치가 없는 환경에서는 AudioContext 시계가 멈춰 있다. 0.4초가 지나도 그대로면 화면 시계로 넘긴다
    const c0 = c.currentTime,
      p0 = performance.now();
    const now = () =>
      c.currentTime === c0 && performance.now() - p0 > 400
        ? (performance.now() - p0) / 1000 + from / fps
        : c.currentTime - t0;
    const step = () => {
      if (this.src !== src) return;
      const f = Math.floor(now() * fps);
      this.show(f);
      if (f < frames - 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  stop() {
    const s = this.src;
    this.src = null;
    if (solo === this) solo = null;
    if (s)
      try {
        s.stop();
      } catch {}
    this.sync();
  }

  sync() {
    this.btn.textContent = this.src ? "일시정지" : "재생 (소리)";
    this.btn.setAttribute("aria-pressed", String(!!this.src));
  }

  // 큐가 놓인 자리: 획은 그 길이만큼, 낙관 · 펜 누르기는 세로 막대. 세로선은 지금 프레임
  drawLane() {
    const c = this.lane,
      dpr = devicePixelRatio || 1,
      W = c.clientWidth,
      H = c.clientHeight;
    if (!W) return;
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    const { fps, frames } = this.info,
      x = (f) => (f / frames) * W;
    const used = new Set(this.info.asks.map((a) => a.role).filter(Boolean));
    g.fillStyle = css("--link");
    for (const q of this.cues)
      if (q.k === "scratch" && used.has("stroke")) {
        g.globalAlpha = 0.25 + 0.75 * Math.min(1, 10 ** ((q.g ?? 0) / 20));
        g.fillRect(
          x(q.f),
          H * 0.3,
          Math.max(2, x(q.f + q.l * fps) - x(q.f) - 1),
          H * 0.4,
        );
      }
    g.globalAlpha = 1;
    g.fillStyle = css("--con");
    for (const q of this.cues)
      if (q.k === "press" && used.has("seal"))
        g.fillRect(x(q.f) - 1, 4, 3, H - 8);
    const first = this.cues.find((q) => q.k === "scratch");
    if (first && used.has("click"))
      g.fillRect(x(first.f - 0.45 * fps) - 1, 4, 3, H - 8);
    g.fillStyle = css("--ink");
    g.fillRect(x(this.cur), 0, 2, H);
  }
}

const films = async (F) => {
  let sheets = {};
  try {
    sheets = await (await fetch("../anidoodle/sfx/cues.json")).json();
  } catch {}
  const root = $("#films");
  root.innerHTML = Object.entries(F)
    .map(([id, f]) => {
      const asks = f.asks
        .map(
          (a) =>
            `<li class="${a.role ? "" : "miss"}"><div><code class="w">"${esc(a.want)}"</code> → <span class="res ${a.role ? "ok" : "bad"}">${esc(a.sound)}</span></div>` +
            `<div class="note">${esc(a.ko)}${a.role ? ` · <b>쓴 곳: ${ROLE_KO[a.role]} ${f.placed[a.role]}개</b>` : " · 쓰지 않음"}</div>` +
            `<details><summary>earshot 출력</summary><pre class="out">${esc(a.summary)}</pre></details></li>`,
        )
        .join("");
      return (
        `<div class="film" data-film="${id}">` +
        `<h3>${esc(f.title)} <span class="muted mono">${id}</span></h3>` +
        `<div class="stage"><iframe title="${esc(f.title)} 필름" loading="lazy"></iframe></div>` +
        `<div class="row"><button class="ctl play" type="button" aria-pressed="false">재생 (소리)</button>` +
        `<input type="range" min="0" value="0" step="1" aria-label="${esc(f.title)} 프레임" /><span class="mono time"></span></div>` +
        `<canvas class="lane" aria-hidden="true"></canvas>` +
        `<p class="note">큐 시트 ${f.cues}개 중 earshot 소리를 놓은 곳: ${Object.entries(
          f.placed,
        )
          .filter(([, n]) => n)
          .map(([r, n]) => `${ROLE_KO[r]} ${n}`)
          .join(" · ")}. 트랙 ${f.lufs} LUFS. ` +
        `<a href="../anidoodle/?style=${id}">같은 큐 시트를 anidoodle 키트 소리로 듣기</a></p>` +
        `<ol class="asks">${asks}</ol></div>`
      );
    })
    .join("");
  for (const [id, f] of Object.entries(F))
    new TrackFilm($(`[data-film="${id}"]`, root), id, f, sheets[id]);
};

// ---------------------------------------------------------------- 시작
const data = await (await fetch("./data.json")).json();
const files =
  data.requests.reduce((n, r) => n + r.takes.length + r.also.length, 0) +
  Object.keys(data.sets).length +
  Object.keys(data.films).length;
$("#file-count").textContent = String(files);
renderRequests(data.requests);
sets(data.sets);
films(data.films);
