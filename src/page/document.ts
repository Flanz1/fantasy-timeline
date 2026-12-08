// The timeline this page shows and where it stands: the document, whether it is being edited, the timeline id and saved
// version it builds on, and whether there are changes to save. Pure state: the page (main.ts) does the drawing, the
// storage and the API calls, and calls these transitions beside them, in the order the effects happen.

import type { TimelineDoc } from "../core/types";

export class DocumentState {
  #doc: TimelineDoc;
  #editing = false;
  #pageId: string;
  #base: string | null = null;
  #baseId: string;
  #dirty = false;
  #saving = false;
  #started: TimelineDoc | null = null;
  #missingShown = false;

  /** `pageId`: the timeline this page shows; the draft is kept under it. */
  constructor(doc: TimelineDoc, pageId: string) {
    this.#doc = doc;
    this.#pageId = pageId;
    this.#baseId = pageId;
  }

  /** The document on screen. Edits replace it rather than change it, so `doc !== earlier` means it changed. */
  get doc(): TimelineDoc {
    return this.#doc;
  }
  /** Edit mode is on. */
  get editing(): boolean {
    return this.#editing;
  }
  /** The timeline this page shows. */
  get pageId(): string {
    return this.#pageId;
  }
  /** The version in the repository the changes build on (null: not saved there yet). */
  get base(): string | null {
    return this.#base;
  }
  /** The timeline `base` belongs to. */
  get baseId(): string {
    return this.#baseId;
  }
  /** There are changes that were not saved to the repository yet. */
  get dirty(): boolean {
    return this.#dirty;
  }
  /** A save is on its way. */
  get saving(): boolean {
    return this.#saving;
  }
  /** The "no such published timeline" banner was shown. */
  get missingShown(): boolean {
    return this.#missingShown;
  }

  setEditing(on: boolean): void {
    this.#editing = on;
  }

  /** The page shows another document (an edit, undo, discard, reset, or the version just opened). Swapping the whole document goes through src/page/swap.ts, which also clears the undo history. */
  replaceDoc(next: TimelineDoc): void {
    this.#doc = next;
  }

  /** The document shown has no changes to save: it is a saved version. */
  markSaved(): void {
    this.#dirty = false;
  }

  /** The saved version the changes build on, as a document, when this page has it (null: it only knows the version's sha). */
  get started(): TimelineDoc | null {
    return this.#started;
  }
  /** `doc` is the saved version `base` names. */
  noteStarted(doc: TimelineDoc | null): void {
    this.#started = doc;
  }

  /** A change was made online: it becomes a draft until Save sends it. */
  markUnsaved(): void {
    this.#dirty = true;
  }

  /** The address names a timeline that doesn't exist anywhere: the page works on the document it shows instead. */
  followDocId(): void {
    this.#pageId = this.#doc.id;
  }

  /** The newest saved version was opened: `base` is what the changes build on (a draft keeps its own), for this page's timeline. */
  openedVersion(base: string | null, hasDraft: boolean): void {
    this.#base = base;
    this.#baseId = this.#pageId;
    this.#dirty = hasDraft;
  }

  beginSave(): void {
    this.#saving = true;
  }

  endSave(): void {
    this.#saving = false;
  }

  /** The repository took timeline `id` and gave it version `sha`. */
  savedVersion(sha: string, id: string): void {
    this.#base = sha;
    this.#baseId = id;
  }

  /** An imported timeline with another id was saved as its own timeline: this page is now that one. */
  switchPage(id: string): void {
    this.#pageId = id;
  }

  /** The save is done: unsaved changes remain only if the document changed while `sent` was on its way. Returns that. */
  settleSave(sent: TimelineDoc): boolean {
    this.#dirty = this.#doc !== sent;
    return this.#dirty;
  }

  /** The "no such published timeline" banner is up. */
  noteMissingShown(): void {
    this.#missingShown = true;
  }
}
