// The form that replaces the info box in edit mode. These functions run as methods of `Editor` (see editor.ts, which
// calls them), the way view/draw.ts runs as methods of `TimelineView`.

import { DateError, parseDate, spanOf } from "../core/calendar";
import { slug, uniqueId, type REvent } from "../core/model";
import type { DateValue, Era, TimelineEvent } from "../core/types";
import { h } from "../shared/dom";
import type { Editor } from "./editor";

function field(label: string, control: HTMLElement, hint?: HTMLElement): HTMLElement {
  return h("label", { class: "field" }, h("span", null, label), control, hint);
}

/** The required Name input. An empty name is explained under the field and not applied. */
function nameField(ed: Editor, label: string, value: string): HTMLElement {
  const err = h("small", { class: "error", role: "alert" });
  const check = (): boolean => {
    const ok = !!input.value.trim();
    err.textContent = ok ? "" : "A name is required.";
    if (ok) input.removeAttribute("aria-invalid");
    else input.setAttribute("aria-invalid", "true");
    if (ed.nameInvalid === ok) {
      ed.nameInvalid = !ok;
      ed.host.onValidity();
    }
    return ok;
  };
  const input = h("input", {
    type: "text",
    name: "name",
    value,
    oninput: check,
    onchange: () => {
      if (check()) ed.patch({ name: input.value.trim() }, true);
    },
  });
  return field(label, input, err);
}

/** A text input for a date. Bad dates are explained under the field and not applied. */
function dateField(ed: Editor, label: string, key: "start" | "end", value: DateValue | undefined, placeholder: string): HTMLElement {
  const err = h("small", { class: "error", role: "alert" });
  const input = h("input", {
    type: "text",
    name: key,
    value: typeof value === "string" ? value : value ? JSON.stringify(value) : "",
    placeholder,
    spellcheck: false,
    autocomplete: "off",
    onchange: () => {
      const text = input.value.trim();
      err.textContent = "";
      input.removeAttribute("aria-invalid");
      if (!text && key === "end") return ed.patch({ end: undefined });
      try {
        const set = ed.host.view.resolved.set;
        const span = spanOf(parseDate(text, set));
        const sel = ed.host.view.selection!;
        const item = ed.find(sel);
        if (item && key === "end" && span.end < item.start) throw new DateError("The end is before the start.");
        if (item && key === "start" && item.endP && span.start > spanOf(item.endP).end) throw new DateError("The start is after the end.");
        ed.patch(key === "end" ? { end: text, ongoing: undefined } : { start: text });
        // The form is not rebuilt after its own change, so untick what the end date has just switched off.
        const going = ed.host.panel.querySelector<HTMLInputElement>('input[name="ongoing"]');
        if (key === "end" && going) going.checked = false;
      } catch (e) {
        err.textContent = e instanceof Error ? e.message : String(e);
        input.setAttribute("aria-invalid", "true");
      }
    },
  });
  return field(label, input, err);
}

function select(name: string, value: string, options: [string, string][], onchange: (v: string) => unknown): HTMLSelectElement {
  const el = h("select", { name, onchange: () => onchange(el.value) }, ...options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
  return el;
}

export function eventForm(this: Editor, ev: TimelineEvent, item: REvent | undefined): HTMLElement {
  const doc = this.host.getDoc();
  let globeRegion = ev.globe?.region ?? "";
  const text = (name: keyof TimelineEvent, placeholder = "") =>
    h("input", {
      type: "text",
      name,
      value: (ev[name] as string | undefined) ?? "",
      placeholder,
      onchange: (e: Event) => this.patch({ [name]: (e.target as HTMLInputElement).value.trim() }, name === "name"),
    });
  const track = select(
    "track",
    ev.track ?? "",
    [["", "No track"], ...(doc.tracks ?? []).map((t): [string, string] => [t.id, t.name]), ["+", "New track…"]],
    async (v) => {
      if (v !== "+") return this.patch({ track: v });
      // The id as it is now: a new event takes its id from its name after this form was built.
      const id0 = this.host.view.selection?.id;
      const name = await this.host.askText({ title: "New track", label: "Name", action: "Add track" });
      // Closed without a name, or the selection moved on while the dialog was open: put the list back as it was.
      if (!name || this.host.view.selection?.id !== id0) return void this.render();
      const cur = this.host.getDoc();
      const id = uniqueId(name, (cur.tracks ?? []).map((t) => t.id));
      this.commit({
        ...cur,
        tracks: [...(cur.tracks ?? []), { id, name }],
        events: cur.events.map((e) => (e.id === id0 ? { ...e, track: id } : e)),
      });
    },
  );
  return h(
    "form",
    { class: "inspector", onsubmit: (e: Event) => e.preventDefault() },
    h(
      "div",
      { class: "inspector-main" },
      nameField(this, "Name", ev.name ?? ""),
      h(
        "div",
        { class: "field-row" },
        dateField(this, "Start", "start", ev.start, "903PA"),
        dateField(this, "End", "end", ev.end, ev.ongoing ? "ongoing" : "none: a single moment"),
        h(
          "label",
          { class: "check" },
          h("input", {
            type: "checkbox",
            name: "ongoing",
            checked: !!ev.ongoing,
            onchange: (e: Event) => {
              const on = (e.target as HTMLInputElement).checked;
              this.patch(on ? { ongoing: true, end: undefined } : { ongoing: undefined });
              this.render();
            },
          }),
          "Still going",
        ),
      ),
      h("p", { class: "reading muted", "data-reading": "" }, item ? "" : "Can't place this date yet."),
      field(
        "Summary",
        h("textarea", {
          name: "summary",
          rows: 2,
          value: ev.summary ?? "",
          onchange: (e: Event) => this.patch({ summary: (e.target as HTMLTextAreaElement).value.trim() }),
        }),
      ),
    ),
    h(
      "div",
      { class: "inspector-side" },
      h(
        "div",
        { class: "field-row" },
        field("Track", track),
        field(
          "Category",
          select("category", ev.category ?? "", [["", "None"], ...(doc.categories ?? []).map((c): [string, string] => [c.id, c.name])], (v) => this.patch({ category: v })),
        ),
        field(
          "Importance",
          select(
            "importance",
            String(ev.importance ?? 3),
            [
              ["5", "5 · always shown"],
              ["4", "4"],
              ["3", "3 · normal"],
              ["2", "2"],
              ["1", "1 · only when zoomed in"],
            ],
            (v) => this.patch({ importance: v === "3" ? undefined : Number(v) }),
          ),
        ),
      ),
      field("Wiki note", text("wiki", "Folder/Note name")),
      field(
        "Globe region",
        h("input", {
          type: "text",
          name: "globe",
          value: globeRegion,
          placeholder: "region id, e.g. vihr",
          onchange: (e: Event) => {
            const input = e.target as HTMLInputElement;
            const region = slug(input.value, 64);
            if (region || !input.value.trim()) {
              globeRegion = region;
              const sel = this.host.view.selection;
              const cur = sel?.type === "event" ? this.host.getDoc().events.find((x) => x.id === sel.id)?.globe : ev.globe;
              let globe: TimelineEvent["globe"];
              if (region) {
                globe = { ...cur, region };
              } else if (cur) {
                const rest = { ...cur };
                delete rest.region;
                if (Object.keys(rest).length) globe = rest;
              }
              this.patch({ globe });
            }
            input.value = globeRegion;
          },
        }),
      ),
      h("div", { class: "inspector-actions" }, h("button", { type: "button", class: "ghost danger", onclick: () => this.deleteSelected() }, "Delete event")),
    ),
  );
}

export function eraForm(this: Editor, era: Era): HTMLElement {
  let row = era.band ?? "";
  const bands = [...new Set((this.host.getDoc().eras ?? []).map((e) => e.band).filter((b): b is string => !!b))];
  return h(
    "form",
    { class: "inspector", onsubmit: (e: Event) => e.preventDefault() },
    h(
      "div",
      { class: "inspector-main" },
      nameField(this, "Era name", era.name ?? ""),
      h("div", { class: "field-row" }, dateField(this, "Start", "start", era.start, "900PA"), dateField(this, "End", "end", era.end, "none: runs to the present")),
      h("p", { class: "reading muted", "data-reading": "" }),
      field(
        "Summary",
        h("textarea", { name: "summary", rows: 2, value: era.summary ?? "", onchange: (e: Event) => this.patch({ summary: (e.target as HTMLTextAreaElement).value.trim() }) }),
      ),
    ),
    h(
      "div",
      { class: "inspector-side" },
      h(
        "div",
        { class: "field-row" },
        field(
          "Row",
          h(
            "span",
            null,
            h("input", {
              type: "text",
              name: "band",
              value: era.band ?? "",
              list: "era-bands",
              placeholder: "e.g. ages",
              onchange: (e: Event) => {
                const input = e.target as HTMLInputElement;
                const band = slug(input.value, 64);
                // A name with no letter or digit a row can use leaves the era where it is. The field shows what was kept.
                if (band || !input.value.trim()) this.patch({ band: (row = band) });
                input.value = row;
              },
            }),
            h("datalist", { id: "era-bands" }, ...bands.map((b) => h("option", { value: b }))),
          ),
        ),
        field(
          "Colour",
          h("input", { type: "color", name: "color", value: era.color ?? "#c9a94e", onchange: (e: Event) => this.patch({ color: (e.target as HTMLInputElement).value }) }),
        ),
      ),
      field(
        "Wiki note",
        h("input", { type: "text", name: "wiki", value: era.wiki ?? "", placeholder: "Folder/Note name", onchange: (e: Event) => this.patch({ wiki: (e.target as HTMLInputElement).value.trim() }) }),
      ),
      h("div", { class: "inspector-actions" }, h("button", { type: "button", class: "ghost danger", onclick: () => this.deleteSelected() }, "Delete era")),
    ),
  );
}
