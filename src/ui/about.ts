// About: what the timeline is, how much is in it, and what could not be placed on it. A reader opens it from the find
// bar; the details beside the timeline are for the selected event alone.

import { h } from "../shared/dom";
import { countOf, errorSummary, warningSummary, type IssueLine, type IssueSummary } from "../shared/issues";
import { buildDialog, openDialog } from "./dialog";

export interface AboutData {
  title: string;
  description?: string;
  events: number;
  eras: number;
  errors: readonly IssueLine[];
  warnings: readonly IssueLine[];
}

/** The name of the About button: it says so when something could not be placed. */
export function aboutLabel(errors: number): string {
  return errors ? `About this timeline (${countOf(errors, "thing")} could not be placed)` : "About this timeline";
}

function issueList(s: IssueSummary | null, cls: string): HTMLElement | string {
  if (!s) return "";
  return h("div", { class: cls }, s.heading, h("ul", { class: "issues" }, ...s.lines.map((line) => h("li", null, line))), s.more);
}

export function aboutDialog(d: AboutData): void {
  const { dlg, body, foot } = buildDialog(d.title);
  dlg.classList.add("about");
  body.append(
    d.description ? h("p", null, d.description) : "",
    h("p", { class: "muted" }, `${countOf(d.events, "event")}, ${countOf(d.eras, "era")}.`),
    issueList(errorSummary(d.errors), "error small"),
    issueList(warningSummary(d.warnings), "warnings small"),
  );
  foot.append(h("button", { type: "submit", value: "", class: "text", autofocus: true }, "Close"));
  openDialog(dlg, () => {});
}
