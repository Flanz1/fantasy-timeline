// The snackbar: for success plus Undo only. Shown for 5 s, and it waits while the pointer or the focus is on it.

import { h } from "../shared/dom";

const SHOWN_MS = 5000;
let current: { el: HTMLElement; timer: number } | null = null;

export function hideSnackbar(): void {
  if (!current) return;
  clearTimeout(current.timer);
  current.el.remove();
  current = null;
}

export function showSnackbar(message: string, undo?: () => void): void {
  hideSnackbar();
  const el = h(
    "div",
    { class: "snackbar", role: "status" },
    h("span", null, message),
    undo
      ? h(
          "button",
          {
            type: "button",
            class: "text",
            onclick: () => {
              hideSnackbar();
              undo();
            },
          },
          "Undo",
        )
      : null,
  );
  const state = { el, timer: 0 };
  const start = () => {
    clearTimeout(state.timer);
    state.timer = window.setTimeout(() => current === state && hideSnackbar(), SHOWN_MS);
  };
  const pause = () => clearTimeout(state.timer);
  el.addEventListener("pointerenter", pause);
  el.addEventListener("pointerleave", start);
  el.addEventListener("focusin", pause);
  el.addEventListener("focusout", start);
  document.body.append(el);
  current = state;
  start();
}
