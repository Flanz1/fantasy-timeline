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
  close: "M4 4l8 8M12 4l-8 8",
  tick: "M3 8.5l3.2 3.2L13 4.8",
  alert: "M8 3.5v5.5M8 12v.5",
  // The save chip's compact Sample (an "i" in a ring) and Saving (an open ring, turned by app.css) under 600 px.
  sample: "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0zM8 7.5V11M8 5v.5",
  saving: "M13.5 8A5.5 5.5 0 1 1 8 2.5",
  sun: "M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1",
  moon: "M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z",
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
export function fillIcons(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>("[data-icon]")) {
    const name = el.dataset.icon as IconName;
    if (name in PATHS) setIcon(el, name);
  }
}
