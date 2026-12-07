// Demo entry point. Loads the sample timeline (or this browser's saved copy),
// draws it, and wires up the top bar, the corner buttons and edit mode. There is
// no server: edits live in localStorage and leave through Export.

import sample from "../examples/inara.timeline.json";
import { parseDate, spanOf } from "./core/calendar";
import { resolveDoc } from "./core/model";
import type { TimelineDoc } from "./core/types";
import { Editor } from "./edit/editor";
import { askText, confirmDialog } from "./ui/dialog";
import { parseThemeMessage, themeParams, themeVars } from "./ui/embed-theme";
import { fillIcons, icon, setIcon } from "./ui/icons";
import { wireMenu } from "./ui/menu";
import { hideSnackbar, showSnackbar } from "./ui/snackbar";
import { renderInfo } from "./view/infobox";
import { TimelineView, type Selection } from "./view/timeline";

const STORE = "fantasy-timeline:demo";
const THEME_STORE = "fantasy-timeline:theme";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const embedded = window.parent !== window || params.get("embed") === "1";

type SaveState = "sample" | "saved" | "failed";

function loadDoc(): { doc: TimelineDoc; state: SaveState } {
  try {
    const saved = localStorage.getItem(STORE);
    if (saved && !embedded) {
      const doc = JSON.parse(saved) as TimelineDoc;
      resolveDoc(doc);
      return { doc, state: "saved" };
    }
  } catch {
    // A saved copy that no longer loads is ignored; the sample is shown instead.
  }
  return { doc: structuredClone(sample) as unknown as TimelineDoc, state: "sample" };
}

const loaded = loadDoc();
let doc = loaded.doc;
let editing = false;

// ---- theme -------------------------------------------------------------------
// The page itself: light or dark follows the system, the sun/moon button overrides it, ?theme= pins it for one visit.
// Embedded: the globe embed's rules (see ui/embed-theme.ts). index.html has already set the first value of either.

const systemDark = matchMedia("(prefers-color-scheme: dark)");
const urlTheme = themeParams(location.search);
const urlPinned = urlTheme.theme === "light" || urlTheme.theme === "dark";
root.classList.toggle("embed", embedded);

function setVars(vars: Record<string, string>): void {
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

if (embedded) {
  delete root.dataset.theme;
  root.dataset.wgeTheme = urlTheme.theme ?? "auto";
  setVars(themeVars(urlTheme.colours));
} else if (urlTheme.theme === "light" || urlTheme.theme === "dark") {
  root.dataset.theme = urlTheme.theme;
}

const shownTheme = (): "light" | "dark" => (root.dataset.theme === "light" || root.dataset.theme === "dark" ? root.dataset.theme : systemDark.matches ? "dark" : "light");

function refreshThemeButton(): void {
  const next = shownTheme() === "dark" ? "light" : "dark";
  const label = `Switch to ${next} theme`;
  const button = $("theme");
  setIcon(button, next === "dark" ? "moon" : "sun");
  button.setAttribute("aria-label", label);
  button.title = label;
}

// ---- the page ----------------------------------------------------------------

fillIcons();
const view = new TimelineView($("stage"));
const panel = $("panel");
const editor = new Editor({
  view,
  panel,
  getDoc: () => doc,
  setDoc(next, transient) {
    doc = next;
    view.setDoc(doc);
    if (!transient) save();
    renderPanel();
  },
  onHistory() {
    hideSnackbar();
    refreshTools();
  },
  toast: showSnackbar,
  askText,
});

function save(): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(doc));
    setSaveState("saved");
  } catch {
    // Storage can be unavailable (private windows); the page still works, and the chip says so.
    setSaveState("failed");
  }
}

function setSaveState(state: SaveState): void {
  const chip = $("save-chip");
  const words = { sample: "Sample · your changes stay in this browser", saved: "Saved in this browser", failed: "Not saved: this browser blocks storage" }[state];
  chip.dataset.state = state;
  chip.title = words;
  chip.replaceChildren(...(state === "sample" ? [] : [icon(state === "saved" ? "tick" : "alert")]), Object.assign(document.createElement("span"), { className: "words", textContent: words }));
}

function renderPanel(): void {
  const hidden = params.get("infobox") === "0" || doc.view?.infoBox?.show === false;
  panel.hidden = hidden && !editing;
  renderHint();
  if (panel.hidden) return;
  if (editing && editor.render()) return;
  renderInfo(panel, view.resolved, view.selection, { onAdd: editing ? () => editor.addEventInView() : undefined });
}

/** The hint names what is selected and the next step. */
function renderHint(): void {
  const hint = $("hint");
  hint.hidden = !editing;
  if (!editing) return;
  const sel = view.selection;
  const [what, step] = !sel
    ? ["Edit", "Double-click empty space to add an event. Shift-drag draws a span."]
    : [sel.type === "event" ? "Event" : "Era", "Drag to move it. Drag an end to change its dates."];
  if (hint.dataset.shown === what) return;
  hint.dataset.shown = what;
  hint.replaceChildren(Object.assign(document.createElement("b"), { textContent: what }), step);
}

function refreshTools(): void {
  $<HTMLButtonElement>("undo").disabled = !editor.canUndo;
  $<HTMLButtonElement>("redo").disabled = !editor.canRedo;
  $("log").setAttribute("aria-pressed", String(view.scaleKind === "log"));
  // Edit is an Edit-type action (tonal); Done is the one main action while editing (filled).
  $("edit").textContent = editing ? "Done" : "Edit";
  $("edit").className = editing ? "" : "tonal";
  $("edit-tools").hidden = !editing;
  $("theme").hidden = editing;
  $("title").textContent = doc.title;
  document.title = `${doc.title} · timeline`;
}

function setEditing(on: boolean): void {
  editing = on;
  view.delegate = on ? editor : null;
  view.showLooseLane = on;
  root.classList.toggle("editing", on);
  // The form is not a status message; only the read-only info box is announced when it changes.
  panel.setAttribute("aria-live", on ? "off" : "polite");
  if (!on) hideSnackbar();
  view.invalidate();
  refreshTools();
  renderPanel();
}

function showBanner(message: string): void {
  $("banner-text").textContent = message;
  $("banner").hidden = false;
}

// ---- start -------------------------------------------------------------------

view.showEras = params.get("eras") !== "0" && doc.view?.eraStrip?.show !== false;
view.setDoc(doc);
setSaveState(loaded.state);
refreshThemeButton();
const scale = params.get("scale");
if (scale === "log" || scale === "linear") view.setScale(scale);

// ?from=900PA&to=927PA and ?event=<id> choose what the timeline opens on.
try {
  const from = params.get("from");
  const to = params.get("to");
  if (from && to) {
    view.showDays(spanOf(parseDate(from, view.resolved.set)).start, spanOf(parseDate(to, view.resolved.set)).end + 1, false);
  }
} catch {
  // An unreadable range falls back to the document's own.
}
view.onSelect = (sel: Selection) => {
  renderPanel();
  if (embedded) window.parent.postMessage({ type: "ft-select", event: sel?.type === "event" ? sel.id : null }, "*");
};
const startEvent = params.get("event");
if (startEvent && view.resolved.events.some((e) => e.ev.id === startEvent)) {
  const sel = { type: "event" as const, id: startEvent };
  view.select(sel, false);
  requestAnimationFrame(() => view.reveal(sel));
}
if (params.get("edit") === "1" && !embedded) setEditing(true);
else {
  refreshTools();
  renderPanel();
}

// ---- corner buttons ----------------------------------------------------------

$("zoom-in").onclick = () => view.zoomBy(0.6);
$("zoom-out").onclick = () => view.zoomBy(1 / 0.6);
$("fit").onclick = () => view.fit();
$("log").onclick = () => {
  view.setScale(view.scaleKind === "log" ? "linear" : "log");
  refreshTools();
};

const fullscreen = $("fullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.onclick = () => {
  // Refused (an iframe without the permission, say): the page simply stays as it is.
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void root.requestFullscreen().catch(() => {});
};
document.addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement;
  const label = on ? "Leave full screen" : "Full screen";
  setIcon(fullscreen, on ? "fullscreen-exit" : "fullscreen");
  fullscreen.setAttribute("aria-label", label);
  fullscreen.title = label;
});

// ---- top bar -----------------------------------------------------------------

$("edit").onclick = () => setEditing(!editing);
$("undo").onclick = () => editor.undo();
$("redo").onclick = () => editor.redo();
$("add").onclick = () => editor.addEventInView();
$("banner-close").onclick = () => ($("banner").hidden = true);
wireMenu($<HTMLButtonElement>("more"), $("more-menu"));

$("theme").onclick = () => {
  const next = shownTheme() === "dark" ? "light" : "dark";
  // Choosing what the system already shows means "follow the system" again.
  const follow = next === (systemDark.matches ? "dark" : "light");
  if (follow) delete root.dataset.theme;
  else root.dataset.theme = next;
  try {
    if (follow) localStorage.removeItem(THEME_STORE);
    else localStorage.setItem(THEME_STORE, next);
  } catch {
    // Without storage the choice lasts for this visit.
  }
  refreshThemeButton();
  view.readTheme();
};

$("export").onclick = () => {
  const blob = new Blob([JSON.stringify(doc, null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${doc.id}.timeline.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$("import").onclick = () => $<HTMLInputElement>("file").click();
$<HTMLInputElement>("file").onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const next = JSON.parse(await file.text()) as TimelineDoc;
    if (!next || !Array.isArray(next.calendars) || !Array.isArray(next.events)) throw new Error("It has no calendars or events.");
    resolveDoc(next);
    $("banner").hidden = true;
    view.select(null);
    editor.commit(next);
    view.resetView();
    showSnackbar(`Imported “${next.title ?? file.name}”`, () => {
      editor.undo();
      view.resetView();
    });
  } catch (err) {
    showBanner(`“${file.name}” is not a timeline: ${err instanceof Error ? err.message : String(err)}`);
  }
};

$("reset").onclick = async () => {
  const yes = await confirmDialog({
    title: "Reset to the sample?",
    message: "Everything you changed in this browser is discarded, and so is the undo history. Export first to keep a copy.",
    action: "Reset",
    danger: true,
  });
  if (!yes) return;
  try {
    localStorage.removeItem(STORE);
  } catch {
    // Nothing was stored, so there is nothing to remove.
  }
  doc = structuredClone(sample) as unknown as TimelineDoc;
  view.select(null);
  view.setDoc(doc, { keepView: false });
  editor.reset();
  setSaveState("sample");
  renderPanel();
};

// Undo, redo and Delete work wherever the focus is, except while typing in a field or with a dialog or menu open.
window.addEventListener("keydown", (e) => {
  if (!editing || e.target === view.canvas) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
  if (document.querySelector("dialog[open], [popover]:popover-open")) return;
  if (editor.key(e)) e.preventDefault();
});

// Embedded, follow the host page's colours the way the globe embed does. The URL's own values win over the page's.
if (embedded) {
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const m = parseThemeMessage(e.data);
    if (!m) return;
    // Only ?theme=light or dark pins the mode; "auto" follows the page.
    if (m.theme && !urlPinned) root.dataset.wgeTheme = m.theme;
    // Each message is the page's whole theme: a colour it no longer sends goes back to the default.
    const vars = themeVars({ ...m.colours, ...urlTheme.colours });
    for (const name of ["--wge-bg", "--wge-on", "--wge-accent", "--wge-on-accent"]) if (!(name in vars)) root.style.removeProperty(name);
    setVars(vars);
    view.readTheme();
  });
  window.parent.postMessage({ type: "wge-theme-request" }, "*");
}
systemDark.addEventListener("change", () => {
  if (!embedded) refreshThemeButton();
  view.readTheme();
});

// For poking at the demo from the browser console.
Object.assign(window, { __ft: { view, editor, getDoc: () => doc } });
