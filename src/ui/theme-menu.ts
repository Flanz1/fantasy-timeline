/**
 * The colour theme menu of the timeline page, ported from the wiki's (Garmeley .quartz-plugins/wiki-theme/src/client.ts):
 * a round swatch in the accent colour opens a menu of accent presets (each a dot in that preset's primary for the mode
 * on screen), Custom… (the system colour picker) and Light / Dark / System. Only for the page itself: embedded, the
 * page around the frame sets the colours (ui/embed-theme.ts) and nothing here runs.
 */
import { DEFAULT_SEED, schemeFromSeed } from "./hct";
import { ACCENT_STORE, MODE_STORE, PRESETS, PROP, cacheFor, nameOf, readSeed, type Mode, type Vars } from "./theme-prefs";

// ── Storage (it can throw in a private window or with site data off: then the choice lasts for this visit) ──
const get = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k: string, v: string | null): void => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* not kept */
  }
};

const root = document.documentElement;
const systemDark = matchMedia("(prefers-color-scheme: dark)");

/** The mode on screen: [data-theme] on <html> (a saved choice or ?theme=), else the system's. */
export const modeShowing = (): "light" | "dark" =>
  root.dataset.theme === "light" || root.dataset.theme === "dark" ? root.dataset.theme : systemDark.matches ? "dark" : "light";

// The accent chosen on this visit, so it lasts without storage.
let seedNow: string | null = null;
const currentSeed = (): string => seedNow ?? readSeed(get(ACCENT_STORE)) ?? DEFAULT_SEED;
/** [data-theme] is the mode: index.html sets it from the saved choice (or ?theme= for one visit); none is System. */
const currentMode = (): Mode => (root.dataset.theme === "light" || root.dataset.theme === "dark" ? root.dataset.theme : "system");

/** Sets the roles on <html> (inline, so they win over tokens.css); with nothing, removes every override. */
const applyVars = (vars: Vars | null): void => {
  const s = root.style;
  for (let i = s.length - 1; i >= 0; i--) if (PROP.test(s[i])) s.removeProperty(s[i]);
  if (vars) for (const [k, v] of Object.entries(vars)) s.setProperty(k, v);
};

/**
 * Paints the chosen accent for the mode on screen (the default: tokens.css's Rosé Pine). The palettes are always made
 * again from the seed, and saved again when what is stored differs, so a change to hct.ts or the roles reaches readers
 * who chose a colour before it, and a broken saved palette is repaired.
 */
export const paintAccent = (): void => {
  const seed = currentSeed();
  const cache = cacheFor(seed);
  const raw = get(ACCENT_STORE);
  const fresh = cache && JSON.stringify(cache);
  if (raw !== null && raw !== fresh) set(ACCENT_STORE, fresh);
  applyVars(cache ? cache[modeShowing()] : null);
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

/**
 * Builds the menu into `menu` (a popover the swatch opens with popovertarget). `changed` runs after every change of
 * colour or mode, so the canvas can read the theme again. Returns `refresh`, for when the system's mode changes.
 */
export function wireThemeMenu(swatch: HTMLButtonElement, menu: HTMLElement, changed: () => void): { refresh: () => void } {
  /** Checked items, the swatch's name and each preset's dot (that preset's primary in the mode on screen). */
  const sync = (): void => {
    const seed = currentSeed();
    const mode = currentMode();
    const dark = modeShowing() === "dark";
    swatch.setAttribute("aria-label", `Colour theme: ${nameOf(seed)}`);
    swatch.title = `Colour theme (${nameOf(seed)})`;
    for (const item of menu.querySelectorAll<HTMLElement>("[data-seed]")) {
      item.setAttribute("aria-checked", String(item.dataset.seed === seed));
      const dot = item.querySelector<HTMLElement>(".dot");
      if (dot) dot.style.background = schemeFromSeed(item.dataset.seed!, dark).primary;
    }
    custom.setAttribute("aria-checked", String(!PRESETS.some((p) => p.seed === seed)));
    well.value = seed;
    for (const b of menu.querySelectorAll<HTMLElement>("[data-mode]")) b.setAttribute("aria-checked", String(b.dataset.mode === mode));
  };

  const refresh = (): void => {
    paintAccent();
    sync();
    changed();
  };

  const chooseSeed = (seed: string): void => {
    if (seed === currentSeed()) return;
    seedNow = seed;
    const cache = cacheFor(seed);
    set(ACCENT_STORE, cache && JSON.stringify(cache));
    refresh();
  };

  const chooseMode = (mode: Mode): void => {
    set(MODE_STORE, mode === "system" ? null : mode);
    if (mode === "system") delete root.dataset.theme;
    else root.dataset.theme = mode;
    refresh();
  };

  const head = (text: string) => el("div", { class: "theme-head", role: "presentation" }, text);
  const presets = PRESETS.map((p) => {
    const b = el("button", { type: "button", role: "menuitemradio", class: "theme-item", "data-seed": p.seed }, el("span", { class: "dot", "aria-hidden": "true" }), p.name);
    b.addEventListener("click", () => chooseSeed(p.seed));
    return b;
  });

  // As on the wiki and the editor: the row is the menu item and shows the colour well (the current accent) on its
  // right. Clicking the row or the well opens the system colour picker, Enter or Space on the row does too, and the
  // theme follows the picker live while it is dragged (once a frame).
  const well = el("input", { type: "color", tabindex: "-1", "aria-hidden": "true", value: currentSeed() });
  let frame = 0;
  well.addEventListener("input", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => chooseSeed(well.value.toLowerCase()));
  });
  // A click on the well focuses it; when the picker closes, focus goes back to the row, so the arrow keys carry on from it.
  well.addEventListener("change", () => custom.focus());
  const custom = el("label", { class: "theme-item theme-custom", role: "menuitemradio", tabindex: "0" }, "Custom…", well);
  custom.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    well.click();
  });

  const modeBtn = (mode: Mode, text: string) => {
    const b = el("button", { type: "button", role: "menuitemradio", class: "theme-mode", "data-mode": mode }, text);
    b.addEventListener("click", () => chooseMode(mode));
    return b;
  };
  const seg = el("div", { class: "theme-seg", role: "group", "aria-label": "Mode" }, modeBtn("light", "Light"), modeBtn("dark", "Dark"), modeBtn("system", "System"));

  // The presets and Custom… are one named group, like the modes, so a screen reader announces "Accent colour".
  const accents = el("div", { role: "group", "aria-label": "Accent colour" }, ...presets, custom);
  menu.append(head("Accent colour"), accents, head("Mode"), seg);

  const focusable = () => [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  const close = () => {
    if (menu.matches(":popover-open")) menu.hidePopover();
  };
  menu.addEventListener("beforetoggle", (ev) => {
    if ((ev as ToggleEvent).newState !== "open") return;
    const r = swatch.getBoundingClientRect();
    const w = Math.min(248, window.innerWidth - 16);
    menu.style.width = `${w}px`;
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    // Under the swatch, kept on screen (it sits near the top bar's right end).
    menu.style.left = `${Math.max(8, Math.round(Math.min(r.left, window.innerWidth - w - 8)))}px`;
  });
  menu.addEventListener("toggle", (ev) => {
    const open = (ev as ToggleEvent).newState === "open";
    swatch.setAttribute("aria-expanded", String(open));
    if (open) {
      sync();
      (menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? focusable()[0])?.focus();
      window.addEventListener("resize", close);
    } else {
      window.removeEventListener("resize", close);
      if (menu.contains(document.activeElement) || document.activeElement === document.body) swatch.focus();
    }
  });
  menu.addEventListener("keydown", (ev) => {
    const live = focusable();
    // The item holding focus, or holding the focused colour well (Custom…).
    const at = live.indexOf(document.activeElement?.closest<HTMLElement>('[role="menuitemradio"]') as HTMLElement);
    const go = (n: number) => {
      ev.preventDefault();
      live[(n + live.length) % live.length]?.focus();
    };
    if (ev.key === "ArrowDown" || ev.key === "ArrowRight") go(at + 1);
    else if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") go(at < 0 ? -1 : at - 1);
    else if (ev.key === "Home") go(0);
    else if (ev.key === "End") go(live.length - 1);
    else if (ev.key === "Tab") menu.hidePopover();
  });

  sync();
  return { refresh };
}
