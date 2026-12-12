// The colour theme menu in the top bar: the accent colour (nine presets and Custom…, a live colour picker) and Light /
// Dark / System. The same engine and menu as the globe editor (world-globe-embed src/admin/theme.ts colourMenu) and the
// wiki: one seed colour makes the whole scheme (src/shared/accent.ts). The choice is this browser's own: kept in
// localStorage (ACCENT_STORE), painted before the first frame by index.html's inline script, never sent anywhere but
// to the globes in the info box (src/page/theme.ts). Not built when embedded: the page around the frame sets the colours.

import { tryStorage } from "../core/storage";
import { ACCENT_PROPERTIES, accentCacheStale, accentCacheText, accentName, accentVars, DEFAULT_SEED, isSeed, PRESETS, readAccentSeed } from "../shared/accent";
import { schemeFromSeed } from "../shared/hct";
import { ACCENT_STORE, root } from "./env";

export type Mode = "light" | "dark" | "system";

/** What the menu needs from the light/dark side (src/page/theme.ts). */
export interface ModeHooks {
  /** Whether the page shows dark now. */
  dark: () => boolean;
  /** The mode chosen: "system" when the page follows it. */
  mode: () => Mode;
  chooseMode: (m: Mode) => void;
  /** After the accent changed and was painted: the canvas and the globes follow. */
  changed: () => void;
}

const MENU_WIDTH = 248;
/** How long the picker may rest before its colour is written to storage (it paints at once, once a frame). */
const STORE_DELAY_MS = 250;

export interface Accent {
  readonly seed: string;
  /** Sets the roles for the mode on screen (call after the mode changed); the default clears them. */
  paint(dark: boolean): void;
  /** Builds the menu into the top bar's swatch and popover. */
  wireMenu(swatch: HTMLButtonElement, menu: HTMLElement, hooks: ModeHooks): void;
  /** Refreshes the menu's checked items, the swatch's name and the preset dots. */
  sync(): void;
}

export function createAccent(): Accent {
  // Only the seed is read back; the roles are worked out again, so a stale or edited cache can't set anything else.
  const kept = tryStorage(() => localStorage.getItem(ACCENT_STORE), null);
  let seed = readAccentSeed(kept) ?? DEFAULT_SEED;
  let hooks: ModeHooks | null = null;
  let syncMenu = () => {};
  let storeTimer: ReturnType<typeof setTimeout> | undefined;

  function paint(dark: boolean): void {
    const st = root.style;
    if (seed === DEFAULT_SEED) for (const name of ACCENT_PROPERTIES) st.removeProperty(name);
    else for (const [k, v] of Object.entries(accentVars(seed, dark))) st.setProperty(k, v);
  }

  function store(): void {
    clearTimeout(storeTimer);
    const text = accentCacheText(seed);
    // Without storage the choice lasts for this visit.
    tryStorage(() => (text ? localStorage.setItem(ACCENT_STORE, text) : localStorage.removeItem(ACCENT_STORE)), undefined);
  }

  /** A person picked a colour: paint it now, keep it (at once, or once the picker rests). */
  function choose(next: string, later = false): void {
    if (!isSeed(next) || next === seed) return;
    seed = next;
    paint(hooks?.dark() ?? false);
    syncMenu();
    hooks?.changed();
    if (later) storeTimer = (clearTimeout(storeTimer), setTimeout(store, STORE_DELAY_MS));
    else store();
  }

  function wireMenu(swatch: HTMLButtonElement, menu: HTMLElement, h: ModeHooks): void {
    hooks = h;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, ...kids: (Node | string)[]) => {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      e.append(...kids);
      return e;
    };
    const head = (text: string) => el("div", { class: "theme-head", role: "presentation" }, text);

    // Each dot is that preset's primary in the mode on screen, so what you pick is what you get. Worked out once per mode.
    const dotColour = new Map<string, string>();
    const primaryOf = (s: string, dark: boolean) => {
      const key = `${s}:${dark}`;
      if (!dotColour.has(key)) dotColour.set(key, schemeFromSeed(s, dark).primary);
      return dotColour.get(key)!;
    };

    const presets = PRESETS.map((p) => {
      const b = el("button", { type: "button", role: "menuitemradio", class: "theme-item", "data-seed": p.seed }, el("span", { class: "dot", "aria-hidden": "true" }), p.name);
      b.addEventListener("click", () => choose(p.seed));
      return b;
    });

    // As on the editor and the wiki: the row is the menu item, the colour well on its right shows the current accent.
    // Clicking the row or the well opens the system colour picker, Enter or Space on the row does too, and the theme
    // follows the picker live while it is dragged (once a frame).
    const well = el("input", { type: "color", tabindex: "-1", "aria-hidden": "true", value: seed });
    let frame = 0;
    well.addEventListener("input", () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => choose(well.value.toLowerCase(), true));
    });
    // The picker closed (or a value was typed): paint it if the last frame hasn't, keep it now, and put the focus back
    // on the row, so the arrow keys carry on from Custom….
    well.addEventListener("change", () => {
      cancelAnimationFrame(frame);
      choose(well.value.toLowerCase(), true);
      store();
      if (menu.matches(":popover-open")) custom.focus();
    });
    const custom = el("label", { class: "theme-item theme-custom", role: "menuitemradio", tabindex: "0" }, "Custom…", well);
    // A pointer click on the label can focus its native input. Keep arrow navigation on the row.
    well.addEventListener("focus", () => custom.focus());
    custom.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      well.click();
    });

    const modeItem = (mode: Mode, text: string) => {
      const b = el("button", { type: "button", role: "menuitemradio", class: "theme-mode", "data-mode": mode }, text);
      b.addEventListener("click", () => h.chooseMode(mode));
      return b;
    };
    const seg = el("div", { class: "theme-seg", role: "group", "aria-label": "Mode" }, modeItem("light", "Light"), modeItem("dark", "Dark"), modeItem("system", "System"));

    const colours = el("div", { role: "group", "aria-label": "Accent colour" }, ...presets, custom);
    menu.replaceChildren(head("Accent colour"), colours, head("Mode"), seg);

    syncMenu = () => {
      const dark = h.dark();
      const mode = h.mode();
      const name = accentName(seed);
      swatch.setAttribute("aria-label", `Colour theme: ${name}`);
      swatch.title = `Colour theme (${name})`;
      for (const b of presets) {
        b.setAttribute("aria-checked", String(b.dataset.seed === seed));
        b.querySelector<HTMLElement>(".dot")!.style.background = primaryOf(b.dataset.seed!, dark);
      }
      custom.setAttribute("aria-checked", String(name === "Custom"));
      if (well.value !== seed) well.value = seed;
      for (const b of seg.querySelectorAll<HTMLElement>("[data-mode]")) b.setAttribute("aria-checked", String(b.dataset.mode === mode));
    };

    const items = () => [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const close = () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
    };
    menu.addEventListener("beforetoggle", (ev) => {
      if ((ev as ToggleEvent).newState !== "open") return;
      const r = swatch.getBoundingClientRect();
      const w = Math.min(MENU_WIDTH, window.innerWidth - 16);
      menu.style.width = `${w}px`;
      menu.style.top = `${Math.round(r.bottom + 4)}px`;
      // Right edge under the swatch, kept on screen (on a phone the tools scroll and the swatch can sit anywhere).
      menu.style.left = `${Math.max(8, Math.round(Math.min(r.right - w, window.innerWidth - w - 8)))}px`;
    });
    menu.addEventListener("toggle", (ev) => {
      const open = (ev as ToggleEvent).newState === "open";
      swatch.setAttribute("aria-expanded", String(open));
      if (open) {
        syncMenu();
        (menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? items()[0])?.focus();
        window.addEventListener("resize", close);
      } else {
        window.removeEventListener("resize", close);
        if (menu.contains(document.activeElement) || document.activeElement === document.body) swatch.focus();
      }
    });
    menu.addEventListener("keydown", (ev) => {
      const live = items();
      // The item holding the focus, or holding the focused colour well (Custom…, after a click on the well).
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
    syncMenu();
  }

  // A kept palette that isn't exactly the seed's (incomplete, edited, from an older hct.ts) is written again now, so the
  // next first paint is right too.
  if (accentCacheStale(kept)) store();

  return {
    get seed() {
      return seed;
    },
    paint,
    wireMenu,
    sync: () => syncMenu(),
  };
}
