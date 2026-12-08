import type { TimelineDoc } from "../src/core/types";
import type { Editor } from "../src/edit/editor";
import type { TimelineView } from "../src/view/timeline";

// The handle src/main.ts puts on the page (`window.__ft`). The browser check uses it to find things on the canvas
// and to read the document the page holds.
declare global {
  interface Window {
    __ft?: { view: TimelineView; editor: Editor; getDoc: () => TimelineDoc };
  }
}

export {};
