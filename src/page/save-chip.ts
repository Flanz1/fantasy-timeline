// The save chip in the top bar: a role=status element that says what has become of the reader's changes. Its words are
// the status (screen readers hear each change) and its tooltip. Saved, not saved and unsaved also have an icon; Sample
// and Saving are words only on wide screens and get a compact icon under 600 px (app.css), so the chip never vanishes
// from the accessibility tree or from sight. Never colour alone.

import type { SaveState } from "./page";
import { icon, type IconName } from "../ui/icons";

export interface SaveChipParts {
  /** What the chip says (its status text and tooltip); empty for "none". */
  words: string;
  /** The chip's icon, if it has one. */
  mark: IconName | null;
  /** The icon shows only under 600 px, where the words are visually hidden (app.css `.narrow`). */
  narrowOnly: boolean;
}

/** What the chip shows for a state, online (signed in, saving to the site) or in the demo (this browser). */
export function saveChipParts(state: SaveState, online: boolean, why?: string): SaveChipParts {
  const words = {
    sample: online ? "Sample · Save puts it on the site" : "Sample · your changes stay in this browser",
    saved: online ? "Saved" : "Saved in this browser",
    failed: why ?? (online ? "Not saved" : "Not saved: this browser blocks storage"),
    unsaved: "Unsaved changes",
    saving: "Saving…",
    none: "",
  }[state];
  const marks: Record<SaveState, IconName | null> = { sample: "sample", saved: "tick", failed: "alert", unsaved: "alert", saving: "saving", none: null };
  return { words, mark: marks[state], narrowOnly: state === "sample" || state === "saving" };
}

/** Writes a state into the chip element. */
export function renderSaveChip(chip: HTMLElement, state: SaveState, online: boolean, why?: string): void {
  const { words, mark, narrowOnly } = saveChipParts(state, online, why);
  chip.hidden = state === "none";
  chip.dataset.state = state;
  chip.title = words;
  const svg = mark ? icon(mark) : null;
  if (svg && narrowOnly) svg.classList.add("narrow");
  chip.replaceChildren(...(svg ? [svg] : []), Object.assign(document.createElement("span"), { className: "words", textContent: words }));
}
