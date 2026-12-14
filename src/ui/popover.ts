// Where a floating panel goes: under what opened it when there is room, else above it, and never past the edge of
// the page (or of `within`, the part of the page it should stay over). At phone width a panel with the class "sheet"
// is a sheet along the bottom instead, which the stylesheet places.

/** At and below this width the page is laid out for a phone (the same number as the stylesheet's). */
export const PHONE_WIDTH = 700;

export const isPhone = (): boolean => window.innerWidth <= PHONE_WIDTH;

const GAP = 6;
const EDGE = 8;

export function placeBy(panel: HTMLElement, opener: HTMLElement | null, opts: { within?: DOMRect; maxHeight?: number } = {}): void {
  if (panel.classList.contains("sheet") && isPhone()) {
    panel.style.left = panel.style.top = panel.style.maxHeight = "";
    return;
  }
  const lo = Math.max(EDGE, (opts.within?.left ?? 0) + EDGE);
  const hi = Math.min(window.innerWidth - EDGE, (opts.within?.right ?? window.innerWidth) - EDGE);
  const w = panel.offsetWidth;
  const fit = (left: number) => Math.round(Math.max(Math.min(left, hi - w), Math.min(lo, window.innerWidth - EDGE - w), EDGE));
  if (!opener?.isConnected) {
    // What opened it is gone (the timeline moved on): it stays where it is, inside the page.
    panel.style.left = `${fit(panel.getBoundingClientRect().left)}px`;
    return;
  }
  const r = opener.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const cap = opts.maxHeight ?? Infinity;
  // Its full height, to choose a side by: the height it had may have been cut to fit the last place.
  panel.style.maxHeight = Number.isFinite(cap) ? `${cap}px` : "";
  const h = panel.offsetHeight;
  const under = h <= below || below >= above;
  const room = Math.max(120, under ? below : above);
  panel.style.maxHeight = `${Math.round(Math.min(room, cap))}px`;
  panel.style.left = `${fit(r.left)}px`;
  panel.style.top = `${Math.round(under ? r.bottom + GAP : Math.max(EDGE, r.top - GAP - Math.min(h, room, cap)))}px`;
}
