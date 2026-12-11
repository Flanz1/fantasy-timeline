// Light/dark theme: the page's own button and system following, the colour theme menu (src/page/accent.ts), and the
// embedded host-page colours (globe embed rules).
// setupTheme() runs where the theme code used to sit in main.ts; its wire functions run where the handlers used to.

import { tryStorage } from "../core/storage";
import { accentEmbedColours } from "../shared/accent";
import { parseThemeMessage, themeParams, themeVars } from "../shared/embed-theme";
import { frameOrigin, hostColours, themeMessage } from "../shared/theme-forward";
import { setIcon } from "../ui/icons";
import type { TimelineView } from "../view/timeline";
import { createAccent, type Mode } from "./accent";
import { $, embedded, root, THEME_STORE } from "./env";

export function setupTheme() {
  // The page itself: light or dark follows the system, the sun/moon button or the colour menu overrides it, ?theme= pins
  // it for one visit. The accent colour is this browser's choice (src/page/accent.ts).
  // Embedded: the globe embed's rules (see shared/embed-theme.ts), and no choice of this browser's applies.
  // index.html has already set the first value of either.

  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const urlTheme = themeParams(location.search);
  const urlPinned = urlTheme.theme === "light" || urlTheme.theme === "dark";
  root.classList.toggle("embed", embedded);

  function setVars(vars: Record<string, string>): void {
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  }

  if (embedded) {
    delete root.dataset.theme;
    root.dataset.wgeTheme = urlTheme.theme ?? "auto";
    setVars(themeVars(urlTheme.colours));
  } else if (urlTheme.theme === "light" || urlTheme.theme === "dark") {
    root.dataset.theme = urlTheme.theme;
  }

  const shownTheme = (): "light" | "dark" => (root.dataset.theme === "light" || root.dataset.theme === "dark" ? root.dataset.theme : systemDark.matches ? "dark" : "light");
  const chosenMode = (): Mode => (root.dataset.theme === "light" || root.dataset.theme === "dark" ? root.dataset.theme : "system");

  // Painted now, before the view reads the colours: index.html painted the cached roles, these are worked out again.
  const accent = embedded ? null : createAccent();
  accent?.paint(shownTheme() === "dark");

  function refreshThemeButton(): void {
    const next = shownTheme() === "dark" ? "light" : "dark";
    const label = `Switch to ${next} theme`;
    const button = $("theme");
    setIcon(button, next === "dark" ? "moon" : "sun");
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  /** Sets the mode ("system" follows it) and keeps it in this browser; without storage it lasts for this visit. */
  function setMode(mode: Mode): void {
    if (mode === "system") delete root.dataset.theme;
    else root.dataset.theme = mode;
    tryStorage(() => (mode === "system" ? localStorage.removeItem(THEME_STORE) : localStorage.setItem(THEME_STORE, mode)), undefined);
  }

  /** Everything that follows the colours on screen, after a change of mode or accent. */
  function themeChanged(view: TimelineView): void {
    accent?.paint(shownTheme() === "dark");
    accent?.sync();
    if (!embedded) refreshThemeButton();
    view.refreshTheme();
    tellGlobes();
  }

  /** The sun/moon button and, beside it, the colour theme menu. */
  function wireThemeButton(view: TimelineView): void {
    $("theme").onclick = () => {
      const next = shownTheme() === "dark" ? "light" : "dark";
      // Choosing what the system already shows means "follow the system" again.
      setMode(next === (systemDark.matches ? "dark" : "light") ? "system" : next);
      themeChanged(view);
    };
    accent?.wireMenu($<HTMLButtonElement>("theme-swatch"), $("theme-menu"), {
      dark: () => shownTheme() === "dark",
      mode: chosenMode,
      chooseMode(mode) {
        if (mode === chosenMode()) return;
        setMode(mode);
        themeChanged(view);
      },
      changed: () => {
        view.refreshTheme();
        tellGlobes();
      },
    });
  }

  /**
   * The timeline's theme as the page shows it now, in the shape the globe embed reads. Embedded, what the page around it
   * sent (or the URL pinned); on its own, the mode and, for an accent other than the default, its colours.
   */
  function currentThemeMessage() {
    if (embedded) {
      const v = (name: string) => root.style.getPropertyValue(name).trim() || undefined;
      return themeMessage(root.dataset.wgeTheme, { bg: v("--wge-bg"), on: v("--wge-on"), accent: v("--wge-accent") });
    }
    const shown = shownTheme();
    const c = accent ? accentEmbedColours(accent.seed, shown === "dark") : {};
    return themeMessage(shown, { bg: c.panel, on: c.text, accent: c.accent });
  }

  /** The globe frames in the info box, each with the one origin it may be told things at. */
  function globeFrames(): { win: Window; origin: string }[] {
    const out: { win: Window; origin: string }[] = [];
    for (const f of document.querySelectorAll<HTMLIFrameElement>(".info-globe iframe")) {
      const origin = frameOrigin(f.src);
      if (f.contentWindow && origin) out.push({ win: f.contentWindow, origin });
    }
    return out;
  }

  function tellGlobes(): void {
    const frames = globeFrames();
    if (!frames.length) return;
    const m = currentThemeMessage();
    for (const f of frames) f.win.postMessage(m, f.origin);
  }

  /** Embedded host-page colours, and the system scheme. */
  function wireHostTheme(view: TimelineView): void {
    // The globe in the info box asks for the theme as a page that frames it would be asked.
    window.addEventListener("message", (e) => {
      if (!e.data || typeof e.data !== "object" || (e.data as { type?: unknown }).type !== "wge-theme-request") return;
      const frame = globeFrames().find((f) => f.win === e.source && f.origin === e.origin);
      if (frame) frame.win.postMessage(currentThemeMessage(), frame.origin);
    });
    // Embedded, follow the host page's colours the way the globe embed does. The URL's own values win over the page's.
    if (embedded) {
      window.addEventListener("message", (e) => {
        if (e.source !== window.parent) return;
        const m = parseThemeMessage(e.data);
        if (!m) return;
        // Only ?theme=light or dark pins the mode; "auto" follows the page.
        if (m.theme && !urlPinned) root.dataset.wgeTheme = m.theme;
        // Each message is the page's whole theme: a colour it no longer sends goes back to the default.
        const vars = themeVars(hostColours(m.colours, urlTheme.colours, urlPinned));
        for (const name of ["--wge-bg", "--wge-on", "--wge-accent", "--wge-on-accent"]) if (!(name in vars)) root.style.removeProperty(name);
        setVars(vars);
        view.refreshTheme();
        tellGlobes();
      });
      try {
        window.parent.postMessage({ type: "wge-theme-request" }, "*");
      } catch {
        /* no parent to ask */
      }
    }
    // Following the system, the accent's roles switch with it.
    systemDark.addEventListener("change", () => themeChanged(view));
  }

  return { refreshThemeButton, wireThemeButton, wireHostTheme };
}
