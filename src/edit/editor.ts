// Edit mode: dragging events and eras on the canvas, creating them, and the
// form that replaces the info box. Every change produces a new document; the
// previous ones are the undo history.

import { DateError, parseDate, spanOf, type DaySpan } from "../core/calendar";
import { uniqueId, type REra, type REvent } from "../core/model";
import type { DateValue, Era, TimelineDoc, TimelineEvent } from "../core/types";
import { h } from "../shared/dom";
import { dateLines } from "../view/infobox";
import { History } from "./history";
import { unnamed } from "./names";
import { shiftDate } from "./shift";
import type { Delegate, Gesture, Hit, Selection, TimelineView } from "../view/timeline";

export interface EditorHost {
  view: TimelineView;
  panel: HTMLElement;
  getDoc(): TimelineDoc;
  /** Shows a document. `transient` is a drag in progress: draw it, but do not save it. */
  setDoc(doc: TimelineDoc, transient: boolean): void;
  onHistory(): void;
  /** Says that what Save may send changed (a name was cleared or filled in). */
  onValidity(): void;
  /** Says that something worked, with a way back when `undo` is given. */
  toast(message: string, undo?: () => void): void;
  /** Asks for one line of text in a dialog; null when the person closes it. */
  askText(opts: { title: string; label: string; action: string }): Promise<string | null>;
}

export class Editor implements Delegate {
  private history = new History<TimelineDoc>();
  /** The required Name field in the form is empty right now. The document still has the old name. */
  private nameInvalid = false;
  /** Set while a form field is committing, so the form is not rebuilt under the cursor. */
  private fromForm = false;

  constructor(private host: EditorHost) {}

  // ---- history --------------------------------------------------------------

  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }

  /** Why Save must not send the document now, or null. */
  blocker(): string | null {
    if (this.nameInvalid || unnamed(this.host.getDoc()).length) return "Every event and era needs a name.";
    return null;
  }

  commit(doc: TimelineDoc, base = this.host.getDoc()): void {
    this.history.push(base);
    this.host.setDoc(doc, false);
    this.host.onHistory();
  }

  undo(): void {
    const prev = this.history.undo(this.host.getDoc());
    if (!prev) return;
    this.host.setDoc(prev, false);
    this.host.onHistory();
  }

  redo(): void {
    const next = this.history.redo(this.host.getDoc());
    if (!next) return;
    this.host.setDoc(next, false);
    this.host.onHistory();
  }

  /** The form is gone or rebuilt, so an empty Name in it no longer blocks Save. */
  clearInvalid(): void {
    if (!this.nameInvalid) return;
    this.nameInvalid = false;
    this.host.onValidity();
  }

  reset(): void {
    this.clearInvalid();
    this.history.clear();
    this.host.onHistory();
  }

  // ---- document changes -----------------------------------------------------

  private withEvent(doc: TimelineDoc, id: string, next: TimelineEvent | null): TimelineDoc {
    return { ...doc, events: doc.events.flatMap((e) => (e.id === id ? (next ? [next] : []) : [e])) };
  }

  private withEra(doc: TimelineDoc, id: string, next: Era | null): TimelineDoc {
    return { ...doc, eras: (doc.eras ?? []).flatMap((e) => (e.id === id ? (next ? [next] : []) : [e])) };
  }

  private ids(doc: TimelineDoc): string[] {
    return [...doc.events.map((e) => e.id), ...(doc.eras ?? []).map((e) => e.id)];
  }

  addEvent(start: string, end: string | undefined, track: string | null): void {
    const doc = this.host.getDoc();
    const ev: TimelineEvent = { id: uniqueId("new-event", this.ids(doc)), name: "New event", start };
    if (end && end !== start) ev.end = end;
    if (track) ev.track = track;
    this.commit({ ...doc, events: [...doc.events, ev] });
    this.host.view.select({ type: "event", id: ev.id });
    this.focusName();
  }

  addEra(start: string, end: string, band: string | undefined): void {
    const doc = this.host.getDoc();
    const era: Era = { id: uniqueId("new-era", this.ids(doc)), name: "New era", start, end };
    if (band) era.band = band;
    this.commit({ ...doc, eras: [...(doc.eras ?? []), era] });
    this.host.view.select({ type: "era", id: era.id });
    this.focusName();
  }

  /** Adds an event in the middle of what is on screen. */
  addEventInView(): void {
    const v = this.host.view;
    const x = v.canvas.clientWidth / 2;
    // On the first track that shows, so a filter does not swallow the new event.
    const tracks = this.host.getDoc().tracks ?? [];
    const first = tracks.find((t) => !v.filter.tracks.has(t.id)) ?? (v.filter.tracks.has("") ? tracks[0] : undefined);
    this.addEvent(v.dateAt(x), undefined, first?.id ?? null);
  }

  deleteSelected(): void {
    const sel = this.host.view.selection;
    if (!sel) return;
    const doc = this.host.getDoc();
    this.host.view.select(null);
    this.commit(sel.type === "event" ? this.withEvent(doc, sel.id, null) : this.withEra(doc, sel.id, null), doc);
    this.host.toast(sel.type === "event" ? "Event deleted" : "Era deleted", () => this.undo());
  }

  private focusName(): void {
    const input = this.host.panel.querySelector<HTMLInputElement>('input[name="name"]');
    input?.focus();
    input?.select();
  }

  // ---- canvas gestures ------------------------------------------------------

  down(hit: Hit, x: number, y: number, e: PointerEvent): Gesture | null {
    const { view } = this.host;
    // Shift-drag always draws something new, even on top of what is there.
    if (e.shiftKey && hit.type !== "axis") {
      const inStrip = hit.type === "strip" || hit.type === "era";
      const track = inStrip ? null : view.trackAt(y);
      return {
        move: () => {},
        up: (x2, _y2, moved) => {
          if (!moved) return;
          const a = view.dateAt(Math.min(x, x2));
          const b = view.dateAt(Math.max(x, x2));
          if (inStrip) this.addEra(a, b, hit.band);
          else this.addEvent(a, b, track);
        },
        cancel: () => {},
      };
    }
    if (hit.type === "event" || hit.type === "era") {
      const sel = { type: hit.type, id: hit.id! } as NonNullable<Selection>;
      view.select(sel);
      return hit.edge ? this.resizeGesture(sel, hit.edge) : this.moveGesture(sel, x);
    }
    return null;
  }

  private find(sel: NonNullable<Selection>): REvent | REra | undefined {
    const r = this.host.view.resolved;
    return sel.type === "event" ? r.events.find((e) => e.ev.id === sel.id) : r.eras.find((e) => e.era.id === sel.id);
  }

  private moveGesture(sel: NonNullable<Selection>, x0: number): Gesture | null {
    const { view } = this.host;
    const item = this.find(sel);
    if (!item) return null;
    const base = this.host.getDoc();
    const day0 = view.xToDay(x0);
    const defaultCal = view.resolved.set.defaultCal;
    const startSpan = spanOf(item.startP);
    const endSpan = item.endP ? spanOf(item.endP) : null;
    let applied = false;
    const apply = (x: number, y: number, transient: boolean): TimelineDoc => {
      const delta = view.xToDay(x) - day0;
      const unit = view.snapUnit(x);
      const data = "ev" in item ? item.ev : item.era;
      const start = shiftDate(data.start, item.startP, startSpan, delta, unit, defaultCal);
      const end = item.endP && endSpan && data.end !== undefined ? shiftDate(data.end, item.endP, endSpan, delta, unit, defaultCal) : data.end;
      let doc: TimelineDoc;
      if ("ev" in item) {
        const next: TimelineEvent = { ...item.ev, start };
        if (end !== undefined) next.end = end;
        const track = view.trackAt(y);
        if (track) next.track = track;
        else delete next.track;
        doc = this.withEvent(base, item.ev.id, next);
      } else {
        const next: Era = { ...item.era, start };
        if (end !== undefined) next.end = end;
        doc = this.withEra(base, item.era.id, next);
      }
      applied = true;
      this.host.setDoc(doc, transient);
      return doc;
    };
    return {
      move: (x, y) => apply(x, y, true),
      up: (x, y, moved) => {
        if (!moved) return;
        const doc = apply(x, y, true);
        this.commit(doc, base);
      },
      cancel: () => {
        if (applied) this.host.setDoc(base, true);
      },
    };
  }

  private resizeGesture(sel: NonNullable<Selection>, edge: "start" | "end"): Gesture | null {
    const { view } = this.host;
    const item = this.find(sel);
    if (!item) return null;
    const base = this.host.getDoc();
    const apply = (x: number): TimelineDoc | null => {
      const str = view.dateAt(x);
      let span: DaySpan;
      try {
        span = spanOf(parseDate(str, view.resolved.set));
      } catch {
        return null;
      }
      if (edge === "start" ? span.start > item.end : span.end < item.start) return null;
      let doc: TimelineDoc;
      if ("ev" in item) {
        const next: TimelineEvent = { ...item.ev, [edge]: str };
        if (edge === "end") delete next.ongoing;
        doc = this.withEvent(base, item.ev.id, next);
      } else {
        doc = this.withEra(base, item.era.id, { ...item.era, [edge]: str });
      }
      this.host.setDoc(doc, true);
      return doc;
    };
    let last: TimelineDoc | null = null;
    return {
      move: (x) => {
        last = apply(x) ?? last;
      },
      up: (x, _y, moved) => {
        if (!moved) return;
        last = apply(x) ?? last;
        if (last) this.commit(last, base);
        // No valid date on the way: nothing changed, so the page is not marked unsaved and no undo step is made.
        else this.host.setDoc(base, true);
      },
      cancel: () => {
        if (last) this.host.setDoc(base, true);
        last = null;
      },
    };
  }

  dblclick(hit: Hit, x: number): boolean {
    const { view } = this.host;
    if (hit.type === "lane") {
      this.addEvent(view.dateAt(x), undefined, hit.track ?? null);
      return true;
    }
    if (hit.type === "strip") {
      const w = view.canvas.clientWidth;
      this.addEra(view.dateAt(x - w * 0.06), view.dateAt(x + w * 0.06), hit.band);
      return true;
    }
    return false;
  }

  key(e: KeyboardEvent): boolean {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      if (e.shiftKey) this.redo();
      else this.undo();
      return true;
    }
    if (mod && e.key.toLowerCase() === "y") {
      this.redo();
      return true;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && this.host.view.selection) {
      this.deleteSelected();
      return true;
    }
    return false;
  }

  // ---- the form -------------------------------------------------------------

  /** Called whenever the document or selection changes. False when there is nothing to edit. */
  render(): boolean {
    if (this.fromForm) {
      this.refreshHints();
      return true;
    }
    this.clearInvalid();
    const sel = this.host.view.selection;
    const item = sel ? this.find(sel) : undefined;
    const raw = sel ? (sel.type === "event" ? this.host.getDoc().events.find((e) => e.id === sel.id) : this.host.getDoc().eras?.find((e) => e.id === sel.id)) : undefined;
    if (!sel || !raw) return false;
    this.host.panel.replaceChildren(sel.type === "event" ? this.eventForm(raw as TimelineEvent, item as REvent | undefined) : this.eraForm(raw as Era));
    this.refreshHints();
    return true;
  }

  /**
   * While a drag is in progress: brings the dates, the track and the reading of the open form up to date without
   * rebuilding it. False when no form is open, so the caller does the full render.
   */
  refreshDerived(): boolean {
    const sel = this.host.view.selection;
    const form = this.host.panel.querySelector("form.inspector");
    if (!sel || !form) return false;
    const raw: TimelineEvent | Era | undefined = (sel.type === "event" ? this.host.getDoc().events : (this.host.getDoc().eras ?? [])).find((e) => e.id === sel.id);
    if (!raw) return false;
    const set = (name: string, value: string) => {
      const el = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
      if (el) el.value = value;
    };
    const dateText = (v: DateValue | undefined) => (typeof v === "string" ? v : v ? JSON.stringify(v) : "");
    set("start", dateText(raw.start));
    set("end", dateText(raw.end));
    set("track", (raw as TimelineEvent).track ?? "");
    const going = form.querySelector<HTMLInputElement>('input[name="ongoing"]');
    if (going) going.checked = !!(raw as TimelineEvent).ongoing;
    this.refreshHints();
    return true;
  }

  private refreshHints(): void {
    const sel = this.host.view.selection;
    const out = this.host.panel.querySelector<HTMLElement>("[data-reading]");
    if (!sel || !out) return;
    const item = this.find(sel);
    if (!item) {
      out.textContent = "";
      return;
    }
    const { main, others } = dateLines(this.host.view.resolved, item);
    out.textContent = [main, ...others.map((o) => `${o.cal.def.name}: ${o.text}`)].join("  ·  ");
  }

  /** Applies form values to the selected item. Empty values remove the property. */
  private patch(changes: Record<string, unknown>, rename = false): void {
    const sel = this.host.view.selection;
    if (!sel) return;
    const doc = this.host.getDoc();
    const list: (TimelineEvent | Era)[] = sel.type === "event" ? doc.events : (doc.eras ?? []);
    const cur = list.find((e) => e.id === sel.id);
    if (!cur) return;
    const next: Record<string, unknown> = { ...cur };
    for (const [k, v] of Object.entries(changes)) {
      if (v === "" || v === undefined || v === false || v === null) delete next[k];
      else next[k] = v;
    }
    // A placeholder id follows the first real name.
    let id = cur.id;
    if (rename && /^new-(event|era)(-\d+)?$/.test(cur.id) && typeof next.name === "string" && next.name.trim()) {
      id = uniqueId(next.name, this.ids(doc).filter((i) => i !== cur.id));
      next.id = id;
    }
    const out = sel.type === "event" ? this.withEvent(doc, cur.id, next as unknown as TimelineEvent) : this.withEra(doc, cur.id, next as unknown as Era);
    this.fromForm = true;
    try {
      if (id !== cur.id) this.host.view.select({ type: sel.type, id }, false);
      this.commit(out, doc);
    } finally {
      this.fromForm = false;
    }
  }

  private field(label: string, control: HTMLElement, hint?: HTMLElement): HTMLElement {
    return h("label", { class: "field" }, h("span", null, label), control, hint);
  }

  /** The required Name input. An empty name is explained under the field and not applied. */
  private nameField(label: string, value: string): HTMLElement {
    const err = h("small", { class: "error", role: "alert" });
    const check = (): boolean => {
      const ok = !!input.value.trim();
      err.textContent = ok ? "" : "A name is required.";
      if (ok) input.removeAttribute("aria-invalid");
      else input.setAttribute("aria-invalid", "true");
      if (this.nameInvalid === ok) {
        this.nameInvalid = !ok;
        this.host.onValidity();
      }
      return ok;
    };
    const input = h("input", {
      type: "text",
      name: "name",
      value,
      oninput: check,
      onchange: () => {
        if (check()) this.patch({ name: input.value.trim() }, true);
      },
    });
    return this.field(label, input, err);
  }

  /** A text input for a date. Bad dates are explained under the field and not applied. */
  private dateField(label: string, key: "start" | "end", value: DateValue | undefined, placeholder: string): HTMLElement {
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
        if (!text && key === "end") return this.patch({ end: undefined });
        try {
          const set = this.host.view.resolved.set;
          const span = spanOf(parseDate(text, set));
          const sel = this.host.view.selection!;
          const item = this.find(sel);
          if (item && key === "end" && span.end < item.start) throw new DateError("The end is before the start.");
          if (item && key === "start" && item.endP && span.start > spanOf(item.endP).end) throw new DateError("The start is after the end.");
          this.patch(key === "end" ? { end: text, ongoing: undefined } : { start: text });
          // The form is not rebuilt after its own change, so untick what the end date has just switched off.
          const going = this.host.panel.querySelector<HTMLInputElement>('input[name="ongoing"]');
          if (key === "end" && going) going.checked = false;
        } catch (e) {
          err.textContent = e instanceof Error ? e.message : String(e);
          input.setAttribute("aria-invalid", "true");
        }
      },
    });
    return this.field(label, input, err);
  }

  private select(name: string, value: string, options: [string, string][], onchange: (v: string) => unknown): HTMLSelectElement {
    const el = h("select", { name, onchange: () => onchange(el.value) }, ...options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
    return el;
  }

  private eventForm(ev: TimelineEvent, item: REvent | undefined): HTMLElement {
    const doc = this.host.getDoc();
    const text = (name: keyof TimelineEvent, placeholder = "") =>
      h("input", {
        type: "text",
        name,
        value: (ev[name] as string | undefined) ?? "",
        placeholder,
        onchange: (e: Event) => this.patch({ [name]: (e.target as HTMLInputElement).value.trim() }, name === "name"),
      });
    const track = this.select(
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
        this.nameField("Name", ev.name ?? ""),
        h(
          "div",
          { class: "field-row" },
          this.dateField("Start", "start", ev.start, "903PA"),
          this.dateField("End", "end", ev.end, ev.ongoing ? "ongoing" : "none: a single moment"),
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
        h("p", { class: "reading muted", "data-reading": "" }, item ? "" : "This date cannot be placed yet."),
        this.field(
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
          this.field("Track", track),
          this.field(
            "Category",
            this.select("category", ev.category ?? "", [["", "None"], ...(doc.categories ?? []).map((c): [string, string] => [c.id, c.name])], (v) => this.patch({ category: v })),
          ),
          this.field(
            "Importance",
            this.select(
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
        this.field("Wiki note", text("wiki", "Folder/Note name")),
        this.field(
          "Globe region",
          h("input", {
            type: "text",
            name: "globe",
            value: ev.globe?.region ?? "",
            placeholder: "region id, e.g. vihr",
            onchange: (e: Event) => {
              const region = (e.target as HTMLInputElement).value.trim();
              this.patch({ globe: region ? { ...ev.globe, region } : undefined });
            },
          }),
        ),
        h("div", { class: "inspector-actions" }, h("button", { type: "button", class: "ghost danger", onclick: () => this.deleteSelected() }, "Delete event")),
      ),
    );
  }

  private eraForm(era: Era): HTMLElement {
    const bands = [...new Set((this.host.getDoc().eras ?? []).map((e) => e.band).filter((b): b is string => !!b))];
    return h(
      "form",
      { class: "inspector", onsubmit: (e: Event) => e.preventDefault() },
      h(
        "div",
        { class: "inspector-main" },
        this.nameField("Era name", era.name ?? ""),
        h("div", { class: "field-row" }, this.dateField("Start", "start", era.start, "900PA"), this.dateField("End", "end", era.end, "none: runs to the present")),
        h("p", { class: "reading muted", "data-reading": "" }),
        this.field(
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
          this.field(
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
                onchange: (e: Event) => this.patch({ band: (e.target as HTMLInputElement).value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") }),
              }),
              h("datalist", { id: "era-bands" }, ...bands.map((b) => h("option", { value: b }))),
            ),
          ),
          this.field(
            "Colour",
            h("input", { type: "color", name: "color", value: era.color ?? "#c9a94e", onchange: (e: Event) => this.patch({ color: (e.target as HTMLInputElement).value }) }),
          ),
        ),
        this.field(
          "Wiki note",
          h("input", { type: "text", name: "wiki", value: era.wiki ?? "", placeholder: "Folder/Note name", onchange: (e: Event) => this.patch({ wiki: (e.target as HTMLInputElement).value.trim() }) }),
        ),
        h("div", { class: "inspector-actions" }, h("button", { type: "button", class: "ghost danger", onclick: () => this.deleteSelected() }, "Delete era")),
      ),
    );
  }
}
