// Light/dark theme: the page's own button and system following, and the embedded host-page colours (globe embed rules).
// setupTheme() runs where the theme code used to sit in main.ts; its wire functions run where the handlers used to.

import { tryStorage } from "../core/storage";
import { parseThemeMessage, themeParams, themeVars } from "../shared/embed-theme";
import { frameOrigin, hostColours, themeMessage } from "../shared/theme-forward";
import { setIcon } from "../ui/icons";
import type { TimelineView } from "../view/timeline";
import { $, embedded, root, THEME_STORE } from "./env";

export function setupTheme() {
  // The page itself: light or dark follows the system, the sun/moon button overrides it, ?theme= pins it for one visit.
  // Embedded: the globe embed's rules (see shared/embed-theme.ts). index.html has already set the first value of either.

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

  function refreshThemeButton(): void {
    const next = shownTheme() === "dark" ? "light" : "dark";
    const label = `Switch to ${next} theme`;
    const button = $("theme");
    setIcon(button, next === "dark" ? "moon" : "sun");
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  /** The sun/moon button. */
  function wireThemeButton(view: TimelineView): void {
    $("theme").onclick = () => {
      const next = shownTheme() === "dark" ? "light" : "dark";
      // Choosing what the system already shows means "follow the system" again.
      const follow = next === (systemDark.matches ? "dark" : "light");
      if (follow) delete root.dataset.theme;
      else root.dataset.theme = next;
      // Without storage the choice lasts for this visit.
      tryStorage(() => (follow ? localStorage.removeItem(THEME_STORE) : localStorage.setItem(THEME_STORE, next)), undefined);
      refreshThemeButton();
      view.refreshTheme();
      tellGlobes();
    };
  }

  /** The timeline's theme as the page shows it now, in the shape the globe embed reads. */
  function currentThemeMessage() {
    const pinned = embedded ? root.dataset.wgeTheme : shownTheme();
    const v = (name: string) => root.style.getPropertyValue(name).trim() || undefined;
    return themeMessage(pinned, { bg: v("--wge-bg"), on: v("--wge-on"), accent: v("--wge-accent") });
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
    const m = currentThemeMessage();
    for (const f of globeFrames()) f.win.postMessage(m, f.origin);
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
    systemDark.addEventListener("change", () => {
      if (!embedded) refreshThemeButton();
      view.refreshTheme();
      tellGlobes();
    });
  }

  return { refreshThemeButton, wireThemeButton, wireHostTheme };
}
