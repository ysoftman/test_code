// 키보드 입력 처리 — 공유 InputState 객체에 상태를 기록한다.
// e.code 를 사용하므로 자판 배열/IME(한글 등)가 조작에 영향을 주지 않는다.

import type { InputState } from "../types";

/** 브라우저 기본 동작(스크롤)을 막아야 하는 키들. */
const PREVENT_DEFAULT_CODES = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * window keydown/keyup 리스너로 항상 최신 상태가 유지되는 InputState 를 생성한다.
 * W/ArrowUp = 추진, S/ArrowDown = 후진,
 * A/ArrowLeft = 좌회전, D/ArrowRight = 우회전, Space = 발사.
 */
export function createInput(): InputState {
  const state: InputState = {
    thrust: false,
    reverse: false,
    turnLeft: false,
    turnRight: false,
    fire: false,
    aim: null, // 터치 조이스틱 전용; 키보드는 사용하지 않는다.
  };

  const apply = (code: string, pressed: boolean): void => {
    switch (code) {
      case "KeyW":
      case "ArrowUp":
        state.thrust = pressed;
        break;
      case "KeyS":
      case "ArrowDown":
        state.reverse = pressed;
        break;
      case "KeyA":
      case "ArrowLeft":
        state.turnLeft = pressed;
        break;
      case "KeyD":
      case "ArrowRight":
        state.turnRight = pressed;
        break;
      case "Space":
        state.fire = pressed;
        break;
    }
  };

  window.addEventListener("keydown", (e) => {
    if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
    apply(e.code, true);
  });

  window.addEventListener("keyup", (e) => {
    if (PREVENT_DEFAULT_CODES.has(e.code)) e.preventDefault();
    apply(e.code, false);
  });

  // 포커스를 잃으면 keyup 이 오지 않으므로 눌린 키를 모두 뗀 것으로 처리한다.
  const releaseAll = (): void => {
    state.thrust = false;
    state.reverse = false;
    state.turnLeft = false;
    state.turnRight = false;
    state.fire = false;
  };
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAll();
  });

  return state;
}
