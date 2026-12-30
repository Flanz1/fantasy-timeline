// Entry point. Shows one timeline: the copy the site was published with (timelines/<id>.json), or the bundled sample
// when there is none, and wires up the top bar, the find and view bars, the details and edit mode.
// This file wires the pages together; the state lives in src/page/: session (who is signed in) and document (the timeline,
// edit mode and save progress), beside the state-free env (page-wide constants), page, draft, theme, corner (the view
// bar) and reader (details, lists, search, jump, About).
// Without a timeline API (VITE_API unset: local dev, the demo) edits live in this browser's localStorage and leave
// through Export. With one (worker/), people sign in with GitHub and Save commits the timeline to the repository.

import { errorText, handleApiError, isSignedOut, SIGNED_OUT_MESSAGE, type ApiErrorSinks } from "./api/errors";
import { keepFresh } from "./page/renew";
import { Api, ApiError, NotListed, type Me } from "./api/client";
import { sessionStore, startSignIn, takeFragment } from "./api/session";
import { parseDate, spanOf } from "./core/calendar";
import { filterFromLists } from "./core/filter";
import { resolveDoc } from "./core/model";
import { SLUG } from "./core/paths";
import { tryStorage } from "./core/storage";
import type { TimelineDoc } from "./core/types";
import { Editor } from "./edit/editor";
import { wireCorner } from "./page/corner";
import { clearDraft, demoKey, draftKey, readDraft, type Draft } from "./page/draft";
import { DocumentState } from "./page/document";
import { $, API_URL, embedded, online, params, root } from "./page/env";
import { pageTimelineId, published, type SaveState } from "./page/page";
import { wireReader } from "./page/reader";
import { Session } from "./page/session";
import { conflictDetails, NO_THEIRS } from "./page/conflict";
import { renderSaveChip } from "./page/save-chip";
import { replaceDoc, type SwapOptions } from "./page/swap";
import { setupTheme } from "./page/theme";
import { askText, confirmDialog, signInDialog } from "./ui/dialog";
import { wireFilter, type FilterHost } from "./ui/filter";
import { fillIcons } from "./ui/icons";
import { wireMenu } from "./ui/menu";
import { peopleDialog } from "./ui/people";
import { hideSnackbar, showSnackbar } from "./ui/snackbar";
import { renderInfo } from "./view/infobox";
import { TimelineView, type Selection } from "./view/timeline";

// First, before anything else reads the address: the session token in #session=… is taken out of it.
const signInResult = online ? takeFragment() : {};

const wanted = pageTimelineId();
const live = await published(wanted);
/**
 * What the page starts from: the published copy, else the bundled sample. The sample is a chunk of its own, fetched only
 * when there is no published copy: inside the main script every reader would download and parse the timeline twice.
 */
const original: TimelineDoc = live ?? ((await import("../content/timelines/inara.timeline.json")).default as unknown as TimelineDoc);
const DEMO_STORE = demoKey(live?.id ?? null);

function loadDoc(): { doc: TimelineDoc; state: SaveState } {
  const start = live ?? structuredClone(original);
  if (online) return { doc: start, state: "none" };
  // A saved copy that no longer loads is ignored; the sample is shown instead.
  const saved = tryStorage(() => {
    const text = localStorage.getItem(DEMO_STORE);
    if (!text || embedded) return null;
    const doc = JSON.parse(text) as TimelineDoc;
    return resolveDoc(doc).usable ? doc : null;
  }, null);
  return saved ? { doc: saved, state: "saved" } : { doc: start, state: "sample" };
}

const loaded = loadDoc();
// The timeline on screen, edit mode and the saved version the changes build on; online also who is signed in.
const docState = new DocumentState(loaded.doc, wanted ?? loaded.doc.id);
const session = new Session();
const mayEdit = () => session.mayEdit(online);

// ---- theme (src/page/theme.ts) ------------------------------------------------

const { wireThemeMenu, wireHostTheme } = setupTheme();

// ---- the page ----------------------------------------------------------------

fillIcons();
const view = new TimelineView($("stage"));
const panel = $("panel");
const dock = $("dock");
const filterHost: FilterHost = { doc: () => docState.doc, get: () => view.filter, set: (f) => view.setFilter(f) };
const filterUi = wireFilter($<HTMLButtonElement>("filter"), $("filter-panel"), filterHost);
const reader = wireReader({ view, editing: () => docState.editing, redraw: renderPanel });
view.onFilterChange = () => {
  filterUi.refresh();
  reader.refresh();
};
const editor = new Editor({
  view,
  panel,
  getDoc: () => docState.doc,
  setDoc(next, transient) {
    docState.replaceDoc(next);
    view.setDoc(docState.doc);
    if (!transient) storeInBrowser();
    // A drag changes the document on every pointer move: refresh the open form's dates, and rebuild it only on drop.
    if (transient && docState.editing && editor.refreshDerived()) return;
    renderPanel();
  },
  onValidity: refreshTools,
  onHistory() {
    hideSnackbar();
    refreshTools();
  },
  toast: showSnackbar,
  askText,
});

/** Swaps the whole document (see src/page/swap.ts): the undo history and the unsaved flag are reset with it. */
const swapDoc = (next: TimelineDoc, opts?: SwapOptions) => replaceDoc({ state: docState, editor, view }, next, opts);

/** Every change lands here. The demo saves it in this browser; online it becomes a draft until Save sends it. */
function storeInBrowser(): void {
  if (online) {
    docState.markUnsaved();
    // Without storage the changes last until the page is closed; Save still works.
    tryStorage(() => localStorage.setItem(draftKey(docState.pageId), JSON.stringify({ base: docState.base, doc: docState.doc } satisfies Draft)), undefined);
    setSaveState("unsaved");
    return;
  }
  // Storage can be unavailable (private windows); the page still works, and the chip says so.
  const stored = tryStorage(() => (localStorage.setItem(DEMO_STORE, JSON.stringify(docState.doc)), true), false);
  setSaveState(stored ? "saved" : "failed");
}

function setSaveState(state: SaveState, why?: string): void {
  renderSaveChip($("save-chip"), state, online, why);
}

/** Whether the selection names something the timeline has. */
function hasSelection(): boolean {
  const sel = view.selection;
  if (!sel) return false;
  return sel.type === "event" ? view.resolved.events.some((e) => e.ev.id === sel.id) : view.resolved.eras.some((e) => e.era.id === sel.id);
}

/**
 * The details. Reading, they are closed until an event or era is selected (never open with ?infobox=0, or when the
 * timeline says so); About has what they used to say with nothing selected. In the Chronicle the selected event's row
 * opens with them instead. Editing, the dock is always there: the form of what is selected, or the overview with its
 * issues and "+ Event".
 */
function renderPanel(): void {
  const off = params.get("infobox") === "0" || docState.doc.view?.infoBox?.show === false;
  dock.hidden = !docState.editing && (off || !hasSelection() || reader.inChronicle());
  reader.sync();
  renderHint();
  if (dock.hidden) {
    // Nothing is left running in a box nobody sees (the globe frame, say).
    panel.replaceChildren();
    return;
  }
  if (docState.editing && editor.render()) return;
  renderInfo(panel, view.resolved, view.selection, { onAdd: docState.editing ? () => editor.addEventInView() : undefined });
}

/** The hint names what is selected and the next step. */
function renderHint(): void {
  const hint = $("hint");
  hint.hidden = !docState.editing;
  if (!docState.editing) return;
  const sel = view.selection;
  const [what, step] = !sel
    ? ["Edit", "Double-click empty space to add an event. Shift-drag for a span."]
    : [sel.type === "event" ? "Event" : "Era", "Drag to move. Drag an end to change dates."];
  if (hint.dataset.shown === what) return;
  hint.dataset.shown = what;
  hint.replaceChildren(Object.assign(document.createElement("b"), { textContent: what }), step);
}

function refreshTools(): void {
  $<HTMLButtonElement>("undo").disabled = !editor.canUndo;
  $<HTMLButtonElement>("redo").disabled = !editor.canRedo;
  $("log").setAttribute("aria-pressed", String(view.scaleKind === "log"));
  // Edit is an Edit-type action (tonal); Done is the one main action while editing (filled).
  $("edit").textContent = docState.editing ? "Done" : "Edit";
  $("edit").className = docState.editing ? "" : "tonal";
  $("edit").hidden = !mayEdit();
  $("edit-tools").hidden = !docState.editing;
  $("theme-swatch").hidden = docState.editing;
  // Online: Sign in… for a reader, the account menu once signed in, and Save while editing.
  $("signin").hidden = !online || !!session.who || docState.editing;
  const account = $("account");
  account.hidden = !session.who || docState.editing;
  account.textContent = session.who;
  account.title = session.me ? `Signed in as ${session.who}` : `Signed in as ${session.who}, waiting to be added`;
  $("people").hidden = !session.me || !(session.me.owner || session.me.permissions.includes("users"));
  const saveButton = $<HTMLButtonElement>("save");
  const nothing = !docState.dirty && docState.base !== null;
  saveButton.hidden = !online;
  const blocked = editor.blocker();
  saveButton.disabled = docState.saving || nothing || !!blocked;
  saveButton.title = docState.saving ? "Saving…" : blocked ? blocked : nothing ? "Nothing to save" : "Save to the site";
  $("reset").textContent = online ? "Discard my changes…" : "Reset to sample…";
  $("title").textContent = docState.doc.title;
  document.title = `${docState.doc.title} · timeline`;
}

function setEditing(on: boolean): void {
  docState.setEditing(on);
  view.delegate = on ? editor : null;
  view.showLooseLane = on;
  root.classList.toggle("editing", on);
  // The form is not a status message; only the read-only info box is announced when it changes.
  panel.setAttribute("aria-live", on ? "off" : "polite");
  if (!on) hideSnackbar();
  editor.clearInvalid();
  view.invalidate();
  refreshTools();
  renderPanel();
}

function showBanner(message: string): void {
  $("banner-text").textContent = message;
  $("banner").hidden = false;
}

// ---- start -------------------------------------------------------------------

view.showEras = params.get("eras") !== "0" && docState.doc.view?.eraStrip?.show !== false;
view.setDoc(docState.doc);
setSaveState(loaded.state);
const scale = params.get("scale");
if (scale === "log" || scale === "linear") view.setScale(scale);

// ?tracks=ilrakhan,behera and ?categories=war open it showing only those.
if (params.has("tracks") || params.has("categories")) view.setFilter(filterFromLists(docState.doc, params.get("tracks"), params.get("categories")));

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
  // An intended outbound hook for any page that frames this one: it hears which event is selected. Posted to "*" on purpose,
  // because the parent is unknown; the message carries only the selected event's id (or null for none or an era), nothing private.
  if (embedded) window.parent.postMessage({ type: "ft-select", event: sel?.type === "event" ? sel.id : null }, "*");
};
const startEvent = params.get("event");
if (startEvent && view.resolved.events.some((e) => e.ev.id === startEvent)) {
  const sel = { type: "event" as const, id: startEvent };
  // A link to an event opens as it always has, on the timeline's whole range, at any width.
  if (!(params.get("from") && params.get("to"))) view.resetView(true);
  view.select(sel, false);
  requestAnimationFrame(() => view.reveal(sel));
}
if (params.get("edit") === "1" && !embedded && !online) setEditing(true);
else {
  refreshTools();
  renderPanel();
}

// ---- the view bar (the corner pill in an embed) ---------------------------------

wireCorner({ view, dock, refreshTools });

// ---- top bar -----------------------------------------------------------------

$("edit").onclick = () => setEditing(!docState.editing);
$("undo").onclick = () => editor.undo();
$("redo").onclick = () => editor.redo();
$("add").onclick = () => editor.addEventInView();
$("banner-close").onclick = () => ($("banner").hidden = true);
wireMenu($<HTMLButtonElement>("more"), $("more-menu"));

wireThemeMenu(view);

$("export").onclick = () => {
  const blob = new Blob([JSON.stringify(docState.doc, null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${docState.doc.id}.timeline.json`;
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
    if (!next || typeof next !== "object" || !Array.isArray(next.calendars) || !Array.isArray(next.events)) {
      throw new Error("It has no calendars or events.");
    }
    if (typeof next.id !== "string" || !SLUG.test(next.id)) {
      throw new Error("It needs an id made of lowercase letters, digits and hyphens.");
    }
    if (typeof next.title !== "string" || !next.title.trim()) {
      throw new Error("It has no title.");
    }
    const resolved = resolveDoc(next);
    if (!resolved.usable) throw new Error(resolved.issues[0]?.message ?? "It has no usable calendar.");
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
      message: "All changes since your last save, and undo history, will be lost. Export first to keep a copy.",
      action: "Discard",
      danger: true,
    });
    if (!yes) return;
    if (docState.saving) return showSnackbar("Still saving. Try Discard again in a moment.");
    // No save while the newest version is on its way: it would change the version the page is about to show.
    docState.beginSave();
    refreshTools();
    try {
      await openLatest({ discard: true });
    } finally {
      docState.endSave();
      refreshTools();
    }
    return;
  }
  const yes = await confirmDialog({
    title: "Reset to the sample?",
    message: "All your changes in this browser, and undo history, will be lost. Export first to keep a copy.",
    action: "Reset",
    danger: true,
  });
  if (!yes) return;
  // If storage fails, nothing was stored, so there is nothing to remove.
  tryStorage(() => localStorage.removeItem(DEMO_STORE), undefined);
  swapDoc(structuredClone(original), { fresh: true });
  setSaveState("sample");
  renderPanel();
};

// ---- online: sign-in, the saved version, Save ---------------------------------

/** Where main.ts shows API errors (the banner), and what an ended session does. */
const apiSinks: ApiErrorSinks = { signedOut: () => signedOut(), show: showBanner };

/**
 * The newest saved version of this timeline, with this browser's unsaved changes on top when there are any. `discard`
 * drops those changes, but only once the saved version is here: the page never shows an older copy as if it were the
 * newest, because the next save would then put that copy back over it.
 */
async function openLatest({ discard = false } = {}): Promise<void> {
  if (!session.api) return;
  const changed = docState.pageId;
  // The page's own timeline: a discarded import doesn't count.
  const own = discard ? loaded.doc.id : docState.doc.id;
  let id = changed;
  let remote: Awaited<ReturnType<Api["timeline"]>>;
  try {
    remote = await session.api.timeline(id);
    // The address names a timeline that doesn't exist anywhere: the page shows another one (the sample), so work on that.
    if (!remote && id !== own) {
      id = own;
      remote = await session.api.timeline(id);
    }
    if (remote) {
      const resolved = resolveDoc(remote.doc);
      if (!resolved.usable) throw new Error(resolved.issues[0]?.message ?? "It has no usable calendar.");
    }
  } catch (e) {
    handleApiError(e, apiSinks, (x) => `Couldn't open the saved timeline${discard ? ", so nothing was discarded" : ""}: ${errorText(x)}`);
    return;
  }
  // Only now: a failure above leaves the page, and where its changes are kept, as they were.
  docState.switchPage(id);
  if (discard) clearDraft(changed);
  const draft = readDraft(docState.pageId);
  // A draft keeps the version it was started on, so saving it over a newer one asks first.
  docState.openedVersion(draft ? draft.base : (remote?.sha ?? null), !!draft);
  // Their changes at a conflict are told from the version the draft started on, which is only at hand when it is the newest.
  docState.noteStarted(remote && (!draft || draft.base === remote.sha) ? remote.doc : null);
  const next = draft?.doc ?? remote?.doc ?? (discard ? structuredClone(loaded.doc) : null);
  if (next) swapDoc(next, { unsaved: !!draft, fresh: discard });
  else editor.reset();
  if (remote && docState.missingShown) $("banner").hidden = true;
  setSaveState(docState.dirty ? "unsaved" : remote ? "saved" : "sample");
  refreshTools();
  renderPanel();
}

/** Sends the timeline to the repository. `over`: save over whatever is there now (after asking). */
async function saveToSite(over = false): Promise<void> {
  if (!session.api || docState.saving) return;
  const blocked = editor.blocker();
  if (blocked) {
    showSnackbar(blocked);
    return;
  }
  docState.beginSave();
  setSaveState("saving");
  refreshTools();
  const sent = docState.doc;
  try {
    let from = sent.id === docState.baseId ? docState.base : null;
    if (over) from = (await session.api.timeline(sent.id))?.sha ?? null;
    const done = await session.api.saveTimeline(sent, from);
    docState.savedVersion(done.sha, sent.id);
    docState.noteStarted(sent);
    clearDraft(docState.pageId);
    if (sent.id !== docState.pageId) {
      // An imported timeline with another id was saved as its own timeline: this page is now that one.
      clearDraft(sent.id);
      docState.switchPage(sent.id);
      history.replaceState(null, "", `${location.pathname}?t=${encodeURIComponent(docState.pageId)}`);
    }
    // Changed while the save was on its way: that is the next draft.
    if (docState.settleSave(sent)) storeInBrowser();
    else setSaveState("saved");
    $("banner").hidden = true;
    showSnackbar(done.unchanged ? "Already saved" : "Saved. The site shows it in a minute or two.");
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      // Either the timeline moved on, or (after an import) another timeline already has this id.
      const other = sent.id !== docState.baseId;
      // Show what Replace would overwrite: their version, read by the sha the API named.
      const api = session.api;
      let details: string[];
      try {
        details = await conflictDetails({
          body: e.body,
          load: async () => (await api.timeline(sent.id))?.doc ?? null,
          started: other ? null : docState.started,
          yours: sent,
        });
      } catch {
        details = [NO_THEIRS];
      } finally {
        setSaveState("unsaved");
        docState.endSave();
        refreshTools();
      }
      const yes = await confirmDialog({
        title: other ? `A timeline called “${sent.id}” already exists` : "Someone else saved this timeline",
        message: other
          ? "Saving replaces it with yours. To keep it, cancel, give your file a new id and import it again."
          : "It changed since you opened it. Saving replaces their version with yours. To keep theirs, cancel and use More… → Discard my changes….",
        action: other ? "Replace it" : "Replace theirs",
        detailsTitle: "What you would overwrite",
        details,
        danger: true,
      });
      if (yes) await saveToSite(true);
      return;
    }
    if (!isSignedOut(e)) setSaveState("failed", "Not saved");
    handleApiError(e, apiSinks, (x) => {
      const errors = x instanceof ApiError && Array.isArray(x.body.errors) ? (x.body.errors as unknown[]).filter((y): y is string => typeof y === "string") : [];
      return `Not saved: ${errors.length ? errors.slice(0, 3).join(" ") : errorText(x)}${errors.length > 3 ? ` (and ${errors.length - 3} more)` : ""}`;
    });
  } finally {
    docState.endSave();
    refreshTools();
  }
}

/** The session ended under the page (it expired, or the signing key changed). Unsaved changes stay in this browser. */
function signedOut(): void {
  sessionStore.clear();
  session.clear();
  if (docState.editing) setEditing(false);
  else refreshTools();
  setSaveState("none");
  showBanner(SIGNED_OUT_MESSAGE);
}

function signOut(): void {
  session.cancelRenew();
  sessionStore.clear();
  location.reload();
}

/** Checks a session with the API and, for someone who may edit, opens the newest saved version. */
async function startSession(token: string, fresh: boolean): Promise<void> {
  const client = new Api(API_URL, token);
  let me: Me;
  try {
    me = await client.me();
  } catch (e) {
    if (e instanceof NotListed) {
      // Signed in, but nobody has added them yet: whoever manages people sees them in the People dialog.
      session.waitForAccess(e.login);
      refreshTools();
      if (!fresh) return;
      const out = await confirmDialog({
        title: "Waiting for access",
        message: `Signed in as ${e.login}, but you don't have access yet. Ask the site's owner; they can see your request.`,
        action: "Sign out",
      });
      if (out) signOut();
      return;
    }
    handleApiError(e, apiSinks, (x) => `Couldn't check your sign-in: ${errorText(x)}`);
    return;
  }
  session.signIn(client, me);
  keepFresh(session, client, token, sessionStore);
  if (mayEdit()) {
    await openLatest();
    if (params.get("edit") === "1" && session.api) setEditing(true);
  }
  refreshTools();
}

$("save").onclick = () => void saveToSite();
$("signin").onclick = async () => {
  const answer = await signInDialog();
  if (answer) startSignIn(API_URL, answer.remember);
};
$("signout").onclick = signOut;
$("people").onclick = () => {
  if (session.api && session.me) peopleDialog(session.api, session.me, signedOut);
};
wireMenu($<HTMLButtonElement>("account"), $("account-menu"));

if (wanted && !live) {
  docState.noteMissingShown();
  showBanner(`No published timeline “${wanted}”. Showing the sample.`);
}
if (online) {
  if (signInResult.session) sessionStore.set(signInResult.session);
  if (signInResult.error) showBanner(signInResult.error);
  const token = signInResult.error ? null : sessionStore.get();
  if (token) void startSession(token, !!signInResult.session);
}

// Undo, redo and Delete work wherever the focus is, except while typing in a field or with a dialog or menu open.
window.addEventListener("keydown", (e) => {
  if (!docState.editing || e.target === view.canvas) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
  if (document.querySelector("dialog[open], [popover]:popover-open")) return;
  if (editor.key(e)) e.preventDefault();
});

wireHostTheme(view);

// The browser checks read the document and drive edits through this handle. It exposes no session token.
// Only the demo can simulate a slow save, which its local storage never needs.
Object.assign(window, {
  __ft: {
    view, editor, getDoc: () => docState.doc,
    ...(!API_URL ? { showSaveState: (state: SaveState) => setSaveState(state) } : {}),
  },
});
