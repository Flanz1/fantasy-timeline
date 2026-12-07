// Small modal dialogs: a title and Close in the header, the main action in the footer on the right. Escape closes,
// and the browser returns the focus to whatever opened the dialog.

import { h } from "../view/dom";
import { icon } from "./icons";

let count = 0;

function build(title: string): { dlg: HTMLDialogElement; body: HTMLElement; foot: HTMLElement } {
  const id = `dlg-title-${++count}`;
  const body = h("div", { class: "dlg-body" });
  const foot = h("div", { class: "dlg-foot" });
  const close = h("button", { type: "button", class: "text icon", "aria-label": "Close", title: "Close" }, icon("close"));
  const dlg = h(
    "dialog",
    { class: "small-dlg", "aria-labelledby": id },
    h("form", { method: "dialog" }, h("div", { class: "dlg-head" }, h("h2", { id }, title), close), body, foot),
  );
  close.addEventListener("click", () => dlg.close(""));
  return { dlg, body, foot };
}

function open(dlg: HTMLDialogElement, done: (accepted: boolean) => void): void {
  dlg.addEventListener("close", () => {
    const accepted = dlg.returnValue === "ok";
    dlg.remove();
    done(accepted);
  });
  document.body.append(dlg);
  dlg.showModal();
}

/** Asks for one line of text. Resolves to null when the dialog is closed without an answer. */
export function askText(opts: { title: string; label: string; action: string; value?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const { dlg, body, foot } = build(opts.title);
    const input = h("input", { type: "text", name: "value", value: opts.value ?? "", required: true, autocomplete: "off", autofocus: true });
    body.append(h("label", null, opts.label, input));
    foot.append(
      h("button", { type: "button", class: "text", onclick: () => dlg.close("") }, "Cancel"),
      h("button", { type: "submit", value: "ok" }, opts.action),
    );
    open(dlg, (accepted) => resolve(accepted ? input.value.trim() || null : null));
  });
}

/** Asks before something that cannot be undone. The focus starts on Cancel. */
export function confirmDialog(opts: { title: string; message: string; action: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const { dlg, body, foot } = build(opts.title);
    body.append(h("p", null, opts.message));
    foot.append(
      h("button", { type: "button", class: "text", autofocus: true, onclick: () => dlg.close("") }, "Cancel"),
      h("button", { type: "submit", value: "ok", class: opts.danger ? "danger" : "" }, opts.action),
    );
    open(dlg, resolve);
  });
}
