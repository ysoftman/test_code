// 비교·정리 문서의 절 navbar(.section-nav) 공용 스크립트. 하는 일은 셋이다.
// 1) 지금 읽는 절을 navbar 에 표시한다.
// 2) 절로 이동한 뒤 데이터를 그리거나 글꼴이 바뀌어 본문이 밀리면 그 절로 다시 맞춘다.
// 3) 새로고침하면 데이터를 그린 뒤 보던 자리로 되돌린다.
// navbar 와 본문이 모두 나온 뒤(</body> 앞)에 불러온다
(() => {
  const nav = document.querySelector(".section-nav");
  const links = new Map(
    [...nav.querySelectorAll("a")].map((a) => [
      a.getAttribute("href").slice(1),
      a,
    ]),
  );
  const sections = [...links.keys()].map((id) => document.getElementById(id));
  const byHash = () =>
    sections.find((s) => s.id === location.hash.slice(1)) ?? null;
  // 데이터를 그리기 전에는 숨겨 두는 절이 있다
  const shown = (s) => s.getClientRects().length > 0;
  const restBelow = () =>
    document.documentElement.scrollHeight - scrollY - innerHeight;
  // 절이 이동했을 때의 자리에 있는가. 뒤쪽 절은 페이지 끝에 걸려 그 자리까지 올라오지 못한다
  const arrived = (s) => {
    const gap =
      s.getBoundingClientRect().top -
      parseFloat(getComputedStyle(s).scrollMarginTop);
    return Math.abs(gap) <= 2 || (gap > 0 && restBelow() <= 2);
  };

  // 링크나 주소의 #절 로 이동한 절. 짧은 절이나 뒤쪽 절은 기준선으로 고를 수 없으므로,
  // 다른 곳으로 스크롤하기 전까지는 이동한 절을 그대로 표시하고 그 자리에 붙잡아 둔다
  let pinned = null;
  // 뒤로 가기와 새로고침은 브라우저가 예전 스크롤 위치로 되돌린다.
  // 되돌린 자리가 주소의 절이면 그때 pinned 로 삼는다
  let restoring = false;
  // 새로고침하기 전의 스크롤 위치. 데이터를 그리면 본문이 길어지고 밀리므로, 사용자가 움직이기 전까지는
  // 본문 높이가 바뀔 때마다 이 자리로 다시 맞춘다
  let keepY = null;
  let current = null;
  // 마지막으로 자리를 맞췄을 때의 본문 높이
  const main = document.querySelector("main");
  let height = 0;

  // 기준선(화면 위에서 30%)을 지난 마지막 절이 지금 읽는 절이다. 페이지 끝이 가까워지면 기준선을 화면 아래쪽으로
  // 내린다. 뒤쪽 절은 끝까지 스크롤해도 화면 위쪽에 닿지 못해, 기준선이 그대로면 영영 표시되지 않는다
  const spy = () => {
    const line = Math.max(innerHeight * 0.3, innerHeight - restBelow());
    let cur = pinned && shown(pinned) ? pinned : null;
    if (!cur) {
      for (const s of sections) {
        if (shown(s) && s.getBoundingClientRect().top <= line) cur = s;
      }
    }
    if (cur === current) return;
    current = cur;
    for (const a of links.values()) a.removeAttribute("aria-current");
    if (!cur) return;
    const a = links.get(cur.id);
    a.setAttribute("aria-current", "true");
    nav.scrollLeft = a.offsetLeft - nav.offsetLeft - 16;
  };

  const keep = (y) => {
    keepY = y;
    history.scrollRestoration = y === null ? "auto" : "manual";
  };
  const restore = () => {
    if (keepY === null) return;
    scrollTo({ top: keepY, behavior: "instant" });
    // 여기까지는 브라우저의 자동 복원을 꺼 둔다. 켜 두면 데이터를 그리기 전의 짧은 본문에 맞춘 자리로 덮어쓴다
    if (document.readyState === "complete" && Math.abs(scrollY - keepY) <= 2) {
      history.scrollRestoration = "auto";
    }
  };

  // 스크롤이 멈춘 자리로 pinned 를 다시 정한다. 휠이나 터치 없이 움직인 스크롤
  // (iOS 상태 표시줄 탭, 화면 낭독기)도 여기서 풀린다. 본문 높이가 그사이 또 바뀌었으면
  // 움직인 것이 아니라 밀린 것이므로 풀지 않고, 아래 ResizeObserver 가 다시 맞추게 둔다
  const settle = () => {
    // load 전에는 #절 로 가는 스크롤이 남아 있을 수 있고, 본문이 아직 짧으면 keepY 에 닿지 못하고 끝에 걸린다.
    // 둘 다 아닌데 다른 자리에 멈췄으면 사용자가 움직인 것이다
    if (
      keepY !== null &&
      document.readyState === "complete" &&
      main.offsetHeight === height &&
      Math.abs(scrollY - keepY) > 2 &&
      !(scrollY < keepY && restBelow() <= 2)
    ) {
      keep(null);
    }
    if (restoring) {
      const s = byHash();
      pinned = s && shown(s) && arrived(s) ? s : null;
      if (pinned && keepY === null) restoring = false;
    } else if (
      pinned &&
      shown(pinned) &&
      !arrived(pinned) &&
      main.offsetHeight === height
    ) {
      pinned = null;
    }
    spy();
  };

  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href").slice(1);
    pinned = sections.find((s) => s.id === id) ?? null;
    restoring = false;
    keep(null);
    spy();
  });
  for (const type of ["wheel", "keydown", "pointerdown"]) {
    addEventListener(
      type,
      () => {
        pinned = null;
        restoring = false;
        keep(null);
      },
      { passive: true },
    );
  }
  addEventListener("hashchange", () => {
    if (location.hash.slice(1) === pinned?.id) return;
    pinned = null;
    restoring = true;
    keep(null);
    settle();
  });

  addEventListener("scroll", spy, { passive: true });
  if ("onscrollend" in window) {
    addEventListener("scrollend", settle);
  } else {
    let timer = 0;
    addEventListener(
      "scroll",
      () => {
        clearTimeout(timer);
        timer = setTimeout(settle, 150);
      },
      { passive: true },
    );
  }
  addEventListener("resize", spy);
  new ResizeObserver(() => {
    height = main.offsetHeight;
    if (keepY !== null) restore();
    else if (pinned) pinned.scrollIntoView({ behavior: "instant" });
    settle();
  }).observe(main);

  const KEY = `scroll:${location.pathname}`;
  addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(KEY, keepY ?? scrollY);
    } catch {}
    keep(null);
  });
  const type = performance.getEntriesByType("navigation")[0]?.type;
  if (type === "navigate") {
    pinned = byHash();
  } else {
    restoring = true;
    if (type === "reload") {
      try {
        const y = sessionStorage.getItem(KEY);
        if (y !== null) keep(Number(y));
        addEventListener("load", () => requestAnimationFrame(restore));
      } catch {}
    }
  }
  spy();
})();
