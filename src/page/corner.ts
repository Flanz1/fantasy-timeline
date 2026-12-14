// The view bar (zoom, fit, log scale, full screen) and the info box expand arrow. In an embed the view bar is the
// pill in the corner of the timeline, with Filter… in it: the only controls an embed shows.

import { tryStorage } from "../core/storage";
import { setIcon } from "../ui/icons";
import type { TimelineView } from "../view/timeline";
import { $, embedded, INFO_STORE, root } from "./env";

export function wireCorner({ view, dock, refreshTools }: { view: TimelineView; dock: HTMLElement; refreshTools: () => void }): void {
  if (embedded) {
    const bar = $("viewbar");
    bar.prepend($("filter"));
    view.root.prepend(bar);
    // The pill lies over the bottom of the timeline: the last track scrolls clear of it.
    const clear = () => {
      view.bottomPad = bar.offsetHeight + 16;
      view.invalidate();
    };
    clear();
    matchMedia("(pointer: coarse)").addEventListener("change", clear);
  }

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
    // Without storage the choice lasts for this visit.
    tryStorage(() => (on ? localStorage.setItem(INFO_STORE, "expanded") : localStorage.removeItem(INFO_STORE)), undefined);
  };
  // Without storage the info box starts at its usual height.
  if (!embedded && tryStorage(() => localStorage.getItem(INFO_STORE), null) === "expanded") setExpanded(true);
}
