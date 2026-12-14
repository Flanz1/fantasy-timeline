// The few line icons the page uses: 16 px grid, drawn with the text colour.

const PATHS = {
  undo: "M5.5 3l-3 3 3 3M2.5 6h7a3.5 3.5 0 0 1 0 7H6",
  redo: "M10.5 3l3 3-3 3M13.5 6h-7a3.5 3.5 0 0 0 0 7H10",
  plus: "M8 3v10M3 8h10",
  minus: "M3 8h10",
  filter: "M2.5 3.5h11L9.5 8.5v4.5l-3 1v-5.5z",
  fit: "M2 8h12M5 5L2 8l3 3M11 5l3 3-3 3",
  fullscreen: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10",
  "fullscreen-exit": "M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5",
  "chevron-up": "M4 10l4-4 4 4",
  "chevron-down": "M4 6l4 4 4-4",
  "chevron-left": "M10 4L6 8l4 4",
  "chevron-right": "M6 4l4 4-4 4",
  /** Timeline: an axis with ticks and two bars under it. Chronicle: a list. */
  timeline: "M1.5 4h13M4 4v3M9 4v3M12.5 4v3M2.5 10h6M5 13h8",
  list: "M2.5 3.5h.01M2.5 8h.01M2.5 12.5h.01M6 3.5h8M6 8h8M6 12.5h8",
  "arrow-right": "M3 8h10M9 4l4 4-4 4",
  search: "M11.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM10.5 10.5L14 14",
  info: "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0zM8 7.5V11M8 5v.5",
  close: "M4 4l8 8M12 4l-8 8",
  tick: "M3 8.5l3.2 3.2L13 4.8",
  alert: "M8 3.5v5.5M8 12v.5",
  // The save chip's compact Sample (an "i" in a ring) and Saving (an open ring, turned by app.css) under 600 px.
  sample: "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0zM8 7.5V11M8 5v.5",
  saving: "M13.5 8A5.5 5.5 0 1 1 8 2.5",
} as const;

export type IconName = keyof typeof PATHS;

const NS = "http://www.w3.org/2000/svg";

/** A decorative icon; the button around it carries the name. */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}

/** Puts `name` into an icon-only button, replacing the icon it had. */
export function setIcon(button: HTMLElement, name: IconName): void {
  button.replaceChildren(icon(name));
}

/** Fills every `<button data-icon="…">` in the page. */
export function fillIcons(): void {
  for (const el of document.querySelectorAll<HTMLElement>("[data-icon]")) {
    const name = el.dataset.icon as IconName;
    if (name in PATHS) setIcon(el, name);
  }
}
