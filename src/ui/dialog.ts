// Small modal dialogs: a title and Close in the header, the main action in the footer on the right. Escape closes,
// and the browser returns the focus to whatever opened the dialog.

import { h } from "../shared/dom";
import { icon } from "./icons";

let count = 0;

export function buildDialog(title: string, wide = false): { dlg: HTMLDialogElement; body: HTMLElement; foot: HTMLElement } {
  const id = `dlg-title-${++count}`;
  const body = h("div", { class: "dlg-body" });
  const foot = h("div", { class: "dlg-foot" });
  const close = h("button", { type: "button", class: "text icon", "aria-label": "Close", title: "Close" }, icon("close"));
  const dlg = h(
    "dialog",
    { class: wide ? "small-dlg wide" : "small-dlg", "aria-labelledby": id },
    h("form", { method: "dialog" }, h("div", { class: "dlg-head" }, h("h2", { id }, title), close), body, foot),
  );
  close.addEventListener("click", () => dlg.close(""));
  return { dlg, body, foot };
}

export function openDialog(dlg: HTMLDialogElement, done: (accepted: boolean) => void): void {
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
    const { dlg, body, foot } = buildDialog(opts.title);
    const input = h("input", { type: "text", name: "value", value: opts.value ?? "", required: true, autocomplete: "off", autofocus: true });
    body.append(h("label", null, opts.label, input));
    foot.append(
      h("button", { type: "button", class: "text", onclick: () => dlg.close("") }, "Cancel"),
      h("button", { type: "submit", value: "ok" }, opts.action),
    );
    openDialog(dlg, (accepted) => resolve(accepted ? input.value.trim() || null : null));
  });
}

/** Asks before something that cannot be undone. The focus starts on Cancel. `details`: short lines under the message, under `detailsTitle`. */
export function confirmDialog(opts: { title: string; message: string; action: string; danger?: boolean; detailsTitle?: string; details?: string[] }): Promise<boolean> {
  return new Promise((resolve) => {
    const { dlg, body, foot } = buildDialog(opts.title);
    body.append(h("p", null, opts.message));
    if (opts.details?.length) {
      const id = `dlg-details-${++count}`;
      body.append(h("p", { id }, h("b", null, opts.detailsTitle ?? "Details")), h("ul", { "aria-labelledby": id }, ...opts.details.map((d) => h("li", null, d))));
    }
    foot.append(
      h("button", { type: "button", class: "text", autofocus: true, onclick: () => dlg.close("") }, "Cancel"),
      h("button", { type: "submit", value: "ok", class: opts.danger ? "danger" : "" }, opts.action),
    );
    openDialog(dlg, resolve);
  });
}

/** Explains the GitHub sign-in before leaving for it. Resolves to null when the dialog is closed without signing in. */
export function signInDialog(): Promise<{ remember: boolean } | null> {
  return new Promise((resolve) => {
    const { dlg, body, foot } = buildDialog("Sign in");
    const remember = h("input", { type: "checkbox", name: "remember" });
    body.append(
      h("p", null, "Sign in with your GitHub account to edit this timeline. The site only learns your username: it gets no access to your repositories."),
      h("label", { class: "check" }, remember, "Keep me signed in on this device"),
    );
    foot.append(
      h("button", { type: "button", class: "text", onclick: () => dlg.close("") }, "Cancel"),
      h("button", { type: "submit", value: "ok", autofocus: true }, "Sign in with GitHub"),
    );
    openDialog(dlg, (accepted) => resolve(accepted ? { remember: remember.checked } : null));
  });
}
