// Entry point. Shows one timeline: the copy the site was published with (timelines/<id>.json), or the bundled sample
// when there is none, and wires up the top bar, the corner buttons and edit mode.
// Without a timeline API (VITE_API unset: local dev, the demo) edits live in this browser's localStorage and leave
// through Export. With one (worker/), people sign in with GitHub and Save commits the timeline to the repository.

import sample from "../content/timelines/inara.timeline.json";
import { Api, ApiError, NotListed, type Me } from "./api/client";
import { needsRenewal, sessionRemembers, sessionStore, startSignIn, takeFragment } from "./api/session";
import { SLUG } from "./core/access";
import { parseDate, spanOf } from "./core/calendar";
import { filterFromLists } from "./core/filter";
import { resolveDoc } from "./core/model";
import type { TimelineDoc } from "./core/types";
import { Editor } from "./edit/editor";
import { askText, confirmDialog, signInDialog } from "./ui/dialog";
import { parseThemeMessage, themeParams, themeVars } from "./ui/embed-theme";
import { wireFilter } from "./ui/filter";
import { wireLegend } from "./ui/legend";
import { fillIcons, icon, setIcon } from "./ui/icons";
import { wireMenu } from "./ui/menu";
import { peopleDialog } from "./ui/people";
import { hideSnackbar, showSnackbar } from "./ui/snackbar";
import { renderInfo } from "./view/infobox";
import { TimelineView, type Selection } from "./view/timeline";

const THEME_STORE = "fantasy-timeline:theme";
const INFO_STORE = "fantasy-timeline:infobox";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const embedded = window.parent !== window || params.get("embed") === "1";

/** The timeline API (worker/). Set with VITE_API at build time; empty means there is none and the page is the demo. */
const API_URL = ((import.meta.env.VITE_API as string | undefined) ?? "").trim().replace(/\/+$/, "");
/** With an API, timelines are saved to the repository and editing needs a sign-in. Never inside a frame: the page acts for the person signed in. */
const online = !!API_URL && !embedded;
// First, before anything else reads the address: the session token in #session=… is taken out of it.
const signInResult = online ? takeFragment() : {};

/** sample: untouched. saved / failed: where the last change went. unsaved, saving: online only. none: nothing to say (a reader). */
type SaveState = "sample" | "saved" | "failed" | "unsaved" | "saving" | "none";

/** The timeline this page is for: ?t=<id>, or the <id> of /v/<id>/. Null: whichever comes first. */
function pageTimelineId(): string | null {
  const t = params.get("t");
  if (t && SLUG.test(t)) return t;
  const m = /\/v\/([a-z0-9][a-z0-9-]{0,63})\/(?:index\.html)?$/.exec(location.pathname);
  return m ? m[1] : null;
}

/** The copy the site was built with (scripts/generate-pages.mjs), or null: no such timeline, or a build without any. */
async function published(id: string | null): Promise<TimelineDoc | null> {
  try {
    let which = id;
    if (!which) {
      const list = (await (await fetch(new URL("timelines/index.json", document.baseURI), { cache: "no-cache" })).json()) as { id?: unknown }[];
      const first = Array.isArray(list) ? list[0]?.id : null;
      which = typeof first === "string" && SLUG.test(first) ? first : null;
    }
    if (!which) return null;
    const r = await fetch(new URL(`timelines/${which}.json`, document.baseURI), { cache: "no-cache" });
    if (!r.ok) return null;
    const found = (await r.json()) as TimelineDoc;
    resolveDoc(found);
    return found;
  } catch {
    return null;
  }
}

// Unsaved work, kept in this browser. The demo keeps the whole timeline; online it is a draft on top of the saved
// version `base`, so a save can tell when someone else saved in between.
interface Draft {
  base: string | null;
  doc: TimelineDoc;
}
const demoKey = (id: string | null) => (id ? `fantasy-timeline:demo:${id}` : "fantasy-timeline:demo");
const draftKey = (id: string) => `fantasy-timeline:draft:${id}`;

function readDraft(id: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    resolveDoc(d.doc);
    return { base: typeof d.base === "string" ? d.base : null, doc: d.doc };
  } catch {
    // A draft that no longer loads is ignored.
    return null;
  }
}

function clearDraft(id: string): void {
  try {
    localStorage.removeItem(draftKey(id));
  } catch {
    // Nothing was stored, so there is nothing to remove.
  }
}

const wanted = pageTimelineId();
const live = await published(wanted);
const DEMO_STORE = demoKey(live?.id ?? null);

function loadDoc(): { doc: TimelineDoc; state: SaveState } {
  const start = live ?? (structuredClone(sample) as unknown as TimelineDoc);
  if (online) return { doc: start, state: "none" };
  try {
    const saved = localStorage.getItem(DEMO_STORE);
    if (saved && !embedded) {
      const doc = JSON.parse(saved) as TimelineDoc;
      resolveDoc(doc);
      return { doc, state: "saved" };
    }
  } catch {
    // A saved copy that no longer loads is ignored; the sample is shown instead.
  }
  return { doc: start, state: "sample" };
}

const loaded = loadDoc();
let doc = loaded.doc;
let editing = false;

// Online: who is signed in, and the saved version the page is working on.
let api: Api | null = null;
let me: Me | null = null;
/** The username of whoever is signed in, also while they wait to be added to the list. */
let who = "";
/** The timeline this page shows; the draft is kept under it. */
let pageId = wanted ?? doc.id;
/** The version in the repository the changes build on (null: not saved there yet), and the timeline it belongs to. */
let base: string | null = null;
let baseId = pageId;
let dirty = false;
let saving = false;
let missingShown = false;
const mayEdit = () => !online || (!!me && (me.owner || me.permissions.includes("edit")));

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
const dock = $("dock");
const filterUi = wireFilter($<HTMLButtonElement>("filter"), $("filter-panel"), { doc: () => doc, get: () => view.filter, set: (f) => view.setFilter(f) });
const legendUi = wireLegend($("legend"), { doc: () => doc, get: () => view.filter, set: (f) => view.setFilter(f) });
view.onFilterChange = () => {
  filterUi.refresh();
  legendUi.refresh();
};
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

/** Every change lands here. The demo saves it in this browser; online it becomes a draft until Save sends it. */
function save(): void {
  if (online) {
    dirty = true;
    try {
      localStorage.setItem(draftKey(pageId), JSON.stringify({ base, doc } satisfies Draft));
    } catch {
      // Without storage the changes last until the page is closed; Save still works.
    }
    setSaveState("unsaved");
    return;
  }
  try {
    localStorage.setItem(DEMO_STORE, JSON.stringify(doc));
    setSaveState("saved");
  } catch {
    // Storage can be unavailable (private windows); the page still works, and the chip says so.
    setSaveState("failed");
  }
}

function setSaveState(state: SaveState, why?: string): void {
  const chip = $("save-chip");
  const words = {
    sample: online ? "Sample · Save puts it on the site" : "Sample · your changes stay in this browser",
    saved: online ? "Saved" : "Saved in this browser",
    failed: why ?? (online ? "Not saved" : "Not saved: this browser blocks storage"),
    unsaved: "Unsaved changes",
    saving: "Saving…",
    none: "",
  }[state];
  chip.hidden = state === "none";
  chip.dataset.state = state;
  chip.title = words;
  const mark = state === "saved" ? [icon("tick")] : state === "failed" || state === "unsaved" ? [icon("alert")] : [];
  chip.replaceChildren(...mark, Object.assign(document.createElement("span"), { className: "words", textContent: words }));
}

function renderPanel(): void {
  const hidden = params.get("infobox") === "0" || doc.view?.infoBox?.show === false;
  dock.hidden = hidden && !editing;
  renderHint();
  if (dock.hidden) return;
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
  $("edit").hidden = !mayEdit();
  $("edit-tools").hidden = !editing;
  $("theme").hidden = editing;
  // Online: Sign in… for a reader, the account menu once signed in, and Save while editing.
  $("signin").hidden = !online || !!who || editing;
  const account = $("account");
  account.hidden = !who || editing;
  account.textContent = who;
  account.title = me ? `Signed in as ${who}` : `Signed in as ${who}, waiting to be added`;
  $("people").hidden = !me || !(me.owner || me.permissions.includes("users"));
  const saveButton = $<HTMLButtonElement>("save");
  const nothing = !dirty && base !== null;
  saveButton.hidden = !online;
  saveButton.disabled = saving || nothing;
  saveButton.title = saving ? "Saving…" : nothing ? "Nothing to save" : "Save to the site";
  $("reset").textContent = online ? "Discard my changes…" : "Reset to sample…";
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

// ?tracks=ilrakhan,behera and ?categories=war open it showing only those.
if (params.has("tracks") || params.has("categories")) view.setFilter(filterFromLists(doc, params.get("tracks"), params.get("categories")));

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
if (params.get("edit") === "1" && !embedded && !online) setEditing(true);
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

// ---- info box ----------------------------------------------------------------
// One height, whatever it shows; the arrow makes it taller and back. The choice is kept in this browser (not embedded).

function setExpanded(on: boolean): void {
  const button = $("expand");
  const label = on ? "Collapse the info box" : "Expand the info box";
  dock.classList.toggle("expanded", on);
  setIcon(button, on ? "chevron-down" : "chevron-up");
  button.setAttribute("aria-expanded", String(on));
  button.setAttribute("aria-label", label);
  button.title = label;
}

$("expand").onclick = () => {
  const on = !dock.classList.contains("expanded");
  setExpanded(on);
  if (embedded) return;
  try {
    if (on) localStorage.setItem(INFO_STORE, "expanded");
    else localStorage.removeItem(INFO_STORE);
  } catch {
    // Without storage the choice lasts for this visit.
  }
};
try {
  if (!embedded && localStorage.getItem(INFO_STORE) === "expanded") setExpanded(true);
} catch {
  // Without storage the info box starts at its usual height.
}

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
  if (online) {
    const yes = await confirmDialog({
      title: "Discard your changes?",
      message: "Everything you changed since the last save is discarded, and so is the undo history. Export first to keep a copy.",
      action: "Discard",
      danger: true,
    });
    if (!yes) return;
    clearDraft(pageId);
    doc = structuredClone(loaded.doc);
    view.select(null);
    view.setDoc(doc, { keepView: false });
    await openLatest();
    return;
  }
  const yes = await confirmDialog({
    title: "Reset to the sample?",
    message: "Everything you changed in this browser is discarded, and so is the undo history. Export first to keep a copy.",
    action: "Reset",
    danger: true,
  });
  if (!yes) return;
  try {
    localStorage.removeItem(DEMO_STORE);
  } catch {
    // Nothing was stored, so there is nothing to remove.
  }
  doc = structuredClone(live ?? (sample as unknown as TimelineDoc));
  view.select(null);
  view.setDoc(doc, { keepView: false });
  editor.reset();
  setSaveState("sample");
  renderPanel();
};

// ---- online: sign-in, the saved version, Save ---------------------------------

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The newest saved version of this timeline, with this browser's unsaved changes on top when there are any. */
async function openLatest(): Promise<void> {
  if (!api) return;
  let remote: Awaited<ReturnType<Api["timeline"]>> = null;
  try {
    remote = await api.timeline(pageId);
    // The address names a timeline that doesn't exist anywhere: the page shows another one (the sample), so work on that.
    if (!remote && pageId !== doc.id) {
      pageId = doc.id;
      remote = await api.timeline(pageId);
    }
    if (remote) resolveDoc(remote.doc);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return signedOut();
    showBanner(`Couldn't open the saved timeline: ${said(e)}`);
    return;
  }
  const draft = readDraft(pageId);
  // A draft keeps the version it was started on, so saving it over a newer one asks first.
  base = draft ? draft.base : (remote?.sha ?? null);
  baseId = pageId;
  dirty = !!draft;
  const next = draft?.doc ?? remote?.doc;
  if (next) {
    doc = next;
    view.setDoc(doc);
  }
  if (remote && missingShown) $("banner").hidden = true;
  editor.reset();
  setSaveState(dirty ? "unsaved" : remote ? "saved" : "sample");
  refreshTools();
  renderPanel();
}

/** Sends the timeline to the repository. `over`: save over whatever is there now (after asking). */
async function publish(over = false): Promise<void> {
  if (!api || saving) return;
  saving = true;
  setSaveState("saving");
  refreshTools();
  const sent = doc;
  try {
    let from = sent.id === baseId ? base : null;
    if (over) from = (await api.timeline(sent.id))?.sha ?? null;
    const done = await api.saveTimeline(sent, from);
    base = done.sha;
    baseId = sent.id;
    clearDraft(pageId);
    if (sent.id !== pageId) {
      // An imported timeline with another id was saved as its own timeline: this page is now that one.
      pageId = sent.id;
      history.replaceState(null, "", `${location.pathname}?t=${encodeURIComponent(pageId)}`);
    }
    dirty = doc !== sent;
    // Changed while the save was on its way: that is the next draft.
    if (dirty) save();
    else setSaveState("saved");
    $("banner").hidden = true;
    showSnackbar(done.unchanged ? "Already saved" : "Saved. The site shows it in a minute or two.");
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return signedOut();
    if (e instanceof ApiError && e.status === 409) {
      setSaveState("unsaved");
      saving = false;
      refreshTools();
      // Either the timeline moved on, or (after an import) another timeline already has this id.
      const other = sent.id !== baseId;
      const yes = await confirmDialog({
        title: other ? `A timeline called “${sent.id}” already exists` : "Someone else saved this timeline",
        message: other
          ? "Saving replaces it with the one you have open. To keep it, cancel and give yours another id before importing it."
          : "It changed in the repository since you opened it. Saving now replaces their version with yours. To keep theirs instead, cancel and use More… → Discard my changes….",
        action: other ? "Replace it" : "Replace theirs",
        danger: true,
      });
      if (yes) await publish(true);
      return;
    }
    const errors = e instanceof ApiError && Array.isArray(e.body.errors) ? (e.body.errors as unknown[]).filter((x): x is string => typeof x === "string") : [];
    setSaveState("failed", "Not saved");
    showBanner(`Not saved: ${errors.length ? errors.slice(0, 3).join(" ") : said(e)}${errors.length > 3 ? ` (and ${errors.length - 3} more)` : ""}`);
  } finally {
    saving = false;
    refreshTools();
  }
}

/** A remembered session is renewed when the page opens and then every few hours while it stays open. */
let renewTimer = 0;
function keepFresh(client: Api, token: string): void {
  clearTimeout(renewTimer);
  if (!sessionRemembers(token)) return;
  let current = token;
  const renew = async () => {
    if (needsRenewal(current)) {
      try {
        current = await client.refresh();
        sessionStore.set(current);
      } catch {
        // Offline or the API is down: try again later; the old token still works until it expires.
      }
    }
    renewTimer = window.setTimeout(renew, 6 * 3600_000);
  };
  void renew();
}

/** The session ended under the page (it expired, or the signing key changed). Unsaved changes stay in this browser. */
function signedOut(): void {
  clearTimeout(renewTimer);
  sessionStore.clear();
  api = null;
  me = null;
  who = "";
  if (editing) setEditing(false);
  else refreshTools();
  setSaveState("none");
  showBanner("You're signed out (the session expired). Sign in again; your unsaved changes are kept in this browser.");
}

function signOut(): void {
  clearTimeout(renewTimer);
  sessionStore.clear();
  location.reload();
}

/** Checks a session with the API and, for someone who may edit, opens the newest saved version. */
async function enter(token: string, fresh: boolean): Promise<void> {
  const client = new Api(API_URL, token);
  try {
    me = await client.me();
  } catch (e) {
    if (e instanceof NotListed) {
      // Signed in, but nobody has added them yet: whoever manages people sees them in the People dialog.
      who = e.login;
      refreshTools();
      if (!fresh) return;
      const out = await confirmDialog({
        title: "Waiting for access",
        message: `You're signed in as ${e.login}, but nobody has added you yet. Ask the site's owner: they can see that you asked.`,
        action: "Sign out",
      });
      if (out) signOut();
      return;
    }
    // An expired session just means signed out; anything else is worth saying.
    if (e instanceof ApiError && e.status === 401) sessionStore.clear();
    else showBanner(`Couldn't check your sign-in: ${said(e)}`);
    return;
  }
  api = client;
  who = me.login;
  keepFresh(client, token);
  if (mayEdit()) {
    await openLatest();
    if (params.get("edit") === "1" && api) setEditing(true);
  }
  refreshTools();
}

$("save").onclick = () => void publish();
$("signin").onclick = async () => {
  const answer = await signInDialog();
  if (answer) startSignIn(API_URL, answer.remember);
};
$("signout").onclick = signOut;
$("people").onclick = () => {
  if (api && me) peopleDialog(api, me);
};
wireMenu($<HTMLButtonElement>("account"), $("account-menu"));

if (wanted && !live) {
  missingShown = true;
  showBanner(`There's no published timeline called “${wanted}”. This is the sample.`);
}
if (online) {
  if (signInResult.session) sessionStore.set(signInResult.session);
  if (signInResult.error) showBanner(signInResult.error);
  const token = signInResult.error ? null : sessionStore.get();
  if (token) void enter(token, !!signInResult.session);
}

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
