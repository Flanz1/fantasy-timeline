import type { TimelineDoc } from "../src/core/types";
import type { Editor } from "../src/edit/editor";
import type { SaveState } from "../src/page/page";
import type { TimelineView } from "../src/view/timeline";

// The handle src/main.ts puts on the page (`window.__ft`). The browser check uses it to find things on the canvas,
// to read the document the page holds, and to show a save state the demo never reaches (Saving…) on the chip.
declare global {
  interface Window {
    __ft?: { view: TimelineView; editor: Editor; getDoc: () => TimelineDoc; showSaveState?: (state: SaveState) => void };
  }
}

export {};
