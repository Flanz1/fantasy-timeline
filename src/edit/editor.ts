// Edit mode: dragging events and eras on the canvas, creating them, and the
// form that replaces the info box. Every change produces a new document; the
// previous ones are the undo history.

import { parseDate, spanOf, type DaySpan } from "../core/calendar";
import { uniqueId, type REra, type REvent } from "../core/model";
import type { DateValue, Era, TimelineDoc, TimelineEvent } from "../core/types";
import { dateLines } from "../view/infobox";
import { eraForm, eventForm } from "./form";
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
  /** The required Name field in the form is empty right now. The document still has the old name. @internal */
  nameInvalid = false;
  /** Set while a form field is committing, so the form is not rebuilt under the cursor. */
  private fromForm = false;

  constructor(/** @internal */ public host: EditorHost) {}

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
    this.dropLostSelection();
    this.host.onHistory();
  }

  redo(): void {
    const next = this.history.redo(this.host.getDoc());
    if (!next) return;
    this.host.setDoc(next, false);
    this.dropLostSelection();
    this.host.onHistory();
  }

  /** Undo and redo can take the selected item away (or give it another id): then nothing is selected. */
  private dropLostSelection(): void {
    const sel = this.host.view.selection;
    if (sel && !this.rawOf(sel)) this.host.view.select(null);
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

  private addEvent(start: string, end: string | undefined, track: string | null): void {
    const doc = this.host.getDoc();
    const ev: TimelineEvent = { id: uniqueId("new-event", this.ids(doc)), name: "New event", start };
    if (end && end !== start) ev.end = end;
    if (track) ev.track = track;
    this.commit({ ...doc, events: [...doc.events, ev] });
    this.host.view.select({ type: "event", id: ev.id });
    this.focusName();
  }

  private addEra(start: string, end: string, band: string | undefined): void {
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

  /** @internal */
  deleteSelected(): void {
    const sel = this.host.view.selection;
    if (!sel || !this.rawOf(sel)) return;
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
    const before = view.selection;
    // What is being typed in the form goes to the item it was typed for, before this press selects another one or
    // starts a drag from the document as it is.
    this.host.panel.querySelector<HTMLElement>(":focus")?.blur();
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
      // A new item takes its id from its first name, so the pressed item may just have got another one.
      const same = before?.type === hit.type && before.id === hit.id;
      const sel = (same && view.selection) || ({ type: hit.type, id: hit.id! } as NonNullable<Selection>);
      view.select(sel);
      return hit.edge ? this.resizeGesture(sel, hit.edge) : this.moveGesture(sel, x);
    }
    return null;
  }

  /** @internal */
  find(sel: NonNullable<Selection>): REvent | REra | undefined {
    const r = this.host.view.resolved;
    return sel.type === "event" ? r.events.find((e) => e.ev.id === sel.id) : r.eras.find((e) => e.era.id === sel.id);
  }

  /** The selected item as the document holds it (`find` gives it as resolved). */
  private rawOf(sel: NonNullable<Selection>, doc = this.host.getDoc()): TimelineEvent | Era | undefined {
    return (sel.type === "event" ? doc.events : (doc.eras ?? [])).find((e) => e.id === sel.id);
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
      const end = item.endP && endSpan && data.end !== undefined ? shiftDate(data.end, item.endP, endSpan, delta, unit, defaultCal, "end") : data.end;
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
    const raw = sel ? this.rawOf(sel) : undefined;
    if (!sel || !raw) return false;
    this.host.panel.replaceChildren(sel.type === "event" ? eventForm.call(this, raw as TimelineEvent, item as REvent | undefined) : eraForm.call(this, raw as Era));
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
    const raw = this.rawOf(sel);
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

  /** Applies form values to the selected item. Empty values remove the property. @internal */
  patch(changes: Record<string, unknown>, rename = false): void {
    const sel = this.host.view.selection;
    if (!sel) return;
    const doc = this.host.getDoc();
    const cur = this.rawOf(sel, doc);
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
}
