// The info box: what is known about the selected event or era.

import type { CalendarRt, Precision } from "../core/calendar";
import { formatDuration, formatRange, formatYearSpan } from "../core/format";
import type { REra, REvent, Resolved } from "../core/model";
import { h } from "../shared/dom";
import { countOf as count, errorSummary, warningSummary, type IssueSummary } from "../shared/issues";
import { globeUrl, wikiExcerpt, wikiUrl } from "./links";
import type { Selection } from "./timeline";

const RANK: Record<Precision, number> = { year: 0, month: 1, day: 2 };

function precisionOf(item: REvent | REra): Precision {
  const a = item.startP.precision;
  const b = item.endP?.precision ?? a;
  return RANK[a] >= RANK[b] ? a : b;
}

/** "8 years" for 644PA–652PA: between years, people count the difference, not both ends. */
function durationOf(item: REvent | REra): string {
  const cal = item.startP.cal;
  if (precisionOf(item) !== "year") return formatDuration(cal, item.start, item.end);
  return formatYearSpan(cal, item.start, item.end);
}

/** The item's dates in its own calendar, then in each calendar `view.infoBox.calendars` names (none unless listed). */
export function dateLines(r: Resolved, item: REvent | REra): { main: string; others: { cal: CalendarRt; text: string }[] } {
  const p = precisionOf(item);
  const circa = item.approx ? "c. " : "";
  const open = "ev" in item ? item.ev.ongoing : item.open;
  const fmt = (cal: CalendarRt) => {
    if (open) return `${circa}${formatRange(cal, item.start, item.start, p)} – present`;
    return circa + formatRange(cal, item.start, item.end, p);
  };
  const main = item.startP.label ?? fmt(item.startP.cal);
  const ids = r.doc.view?.infoBox?.calendars ?? [];
  const others = ids
    .map((id) => r.set.cals.get(id))
    .filter((c): c is CalendarRt => !!c && c !== item.startP.cal)
    .map((cal) => ({ cal, text: fmt(cal) }));
  return { main, others };
}

function swatch(color: string | undefined): HTMLElement | null {
  if (!color) return null;
  const el = h("span", { class: "swatch" });
  // A data colour, set as one property so nothing else can ride along with it.
  el.style.backgroundColor = color;
  return el;
}

function issueList(s: IssueSummary | null, cls: string): HTMLElement | null {
  if (!s) return null;
  return h("div", { class: cls, role: cls.startsWith("error") ? "alert" : "status" }, s.heading, h("ul", { class: "issues" }, ...s.lines.map((line) => h("li", null, line))), s.more);
}

/** What the box shows with nothing selected (while editing: a reader gets this from About): the timeline itself, what could not be placed, and how to start. */
function overview(r: Resolved, onAdd?: () => void): HTMLElement {
  const none = r.events.length === 0 && r.eras.length === 0;
  return h(
    "div",
    { class: "info-empty" },
    h("h2", null, r.doc.title),
    r.doc.description ? h("p", null, r.doc.description) : null,
    none
      ? h(
          "div",
          { class: "empty" },
          h("p", null, onAdd ? "This timeline is empty. Add its first event to start." : "This timeline has no events yet."),
          onAdd ? h("button", { type: "button", class: "ghost", onclick: onAdd }, "+ Event") : null,
        )
      : h("p", { class: "muted" }, `${count(r.events.length, "event")}, ${count(r.eras.length, "era")}. ${onAdd ? "Select one to change it." : "Select one to read about it."}`),
    issueList(errorSummary(r.issues.filter((i) => i.severity === "error")), "error small"),
    issueList(warningSummary(r.issues.filter((i) => i.severity === "warning")), "warnings small"),
  );
}

/**
 * `bare` leaves out the first line and the name: for the Chronicle, whose row already says the name, the track and
 * the category above the details it opens.
 */
export function renderInfo(el: HTMLElement, r: Resolved, sel: Selection, opts: { onAdd?: () => void; bare?: boolean } = {}): void {
  el.replaceChildren();
  const cfg = r.doc.view?.infoBox ?? {};
  const item = sel?.type === "event" ? r.events.find((e) => e.ev.id === sel.id) : sel?.type === "era" ? r.eras.find((e) => e.era.id === sel.id) : undefined;
  if (!item) {
    el.append(overview(r, opts.onAdd));
    return;
  }

  const isEvent = "ev" in item;
  const data = isEvent ? item.ev : item.era;
  const { main, others } = dateLines(r, item);
  const doc = r.doc;
  const category = isEvent ? doc.categories?.find((c) => c.id === item.ev.category) : undefined;
  const track = isEvent ? doc.tracks?.find((t) => t.id === item.ev.track) : undefined;
  const parent = isEvent && item.ev.parent ? doc.events.find((e) => e.id === item.ev.parent) : undefined;
  const long = !("point" in item && item.point) && item.startP.cal.yearOf(item.end) > item.startP.cal.yearOf(item.start) || (!("point" in item && item.point) && precisionOf(item) !== "year" && item.end > item.start);

  const text = h(
    "div",
    { class: "info-text" },
    opts.bare
      ? null
      : h(
          "div",
          { class: "info-kicker" },
          isEvent ? null : h("span", { class: "badge" }, swatch(item.era.color), "Era"),
          category ? h("span", { class: "badge" }, swatch(category.color), category.name) : null,
          track ? h("span", { class: "muted" }, track.name) : null,
          parent ? h("span", { class: "muted" }, `Part of ${parent.name}`) : null,
        ),
    opts.bare ? null : h("h2", null, data.name),
    opts.bare && parent ? h("p", { class: "muted small" }, `Part of ${parent.name}`) : null,
    h("p", { class: "info-date" }, main, long ? h("span", { class: "muted" }, ` · ${durationOf(item)}`) : null),
    others.length
      ? h(
          "dl",
          { class: "info-cals" },
          ...others.flatMap((o) => [h("dt", null, o.cal.def.name), h("dd", null, o.text)]),
        )
      : null,
    data.summary ? h("p", { class: "info-summary" }, data.summary) : null,
    isEvent && item.ev.fields?.length
      ? h("dl", { class: "info-fields" }, ...item.ev.fields.flatMap((f) => [h("dt", null, f.label), h("dd", null, f.value)]))
      : null,
  );

  const wiki = doc.integrations?.wiki;
  const wikiHref = wiki && data.wiki ? wikiUrl(wiki, data.wiki) : null;
  if (wiki && data.wiki && wikiHref) {
    const quote = h("p", { class: "muted" }, cfg.wiki !== false ? "Loading the wiki note…" : "");
    const block = h(
      "div",
      { class: "info-wiki" },
      quote,
      h("a", { href: wikiHref, target: "_blank", rel: "noopener" }, `Read “${data.wiki.split("#")[0].split("/").pop()}” on the wiki →`),
    );
    text.append(block);
    if (cfg.wiki !== false) {
      wikiExcerpt(wiki, data.wiki).then(
        (t) => {
          quote.textContent = t ?? "";
        },
        () => {
          // Nothing to act on here: the link below still opens the note.
          quote.textContent = "The wiki note could not be loaded.";
        },
      );
    }
  }
  el.append(text);

  const globe = isEvent && cfg.globe !== false ? globeUrl(r, item) : null;
  if (globe) {
    el.append(
      h(
        "div",
        { class: "info-globe" },
        // Sandboxed: the frame can run and open links in a new tab, but it cannot navigate this page.
        h("iframe", { src: globe, title: `Globe: ${data.name}`, loading: "lazy", allow: "fullscreen", sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" }),
      ),
    );
  }
}
