// Light/dark theme: the page's own button and system following, and the embedded host-page colours (globe embed rules).
// setupTheme() runs where the theme code used to sit in main.ts; its wire functions run where the handlers used to.

import { parseThemeMessage, themeParams, themeVars } from "../shared/embed-theme";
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
      try {
        if (follow) localStorage.removeItem(THEME_STORE);
        else localStorage.setItem(THEME_STORE, next);
      } catch {
        // Without storage the choice lasts for this visit.
      }
      refreshThemeButton();
      view.readTheme();
    };
  }

  /** Embedded host-page colours, and the system scheme. */
  function wireHostTheme(view: TimelineView): void {
    // Embedded, follow the host page's colours the way the globe embed does. The URL's own values win over the page's.
    if (embedded) {
      window.addEventListener("message", (e) => {
        if (e.source !== window.parent) return;
        const m = parseThemeMessage(e.data);
        if (!m) return;
        // Only ?theme=light or dark pins the mode; "auto" follows the page.
        if (m.theme && !urlPinned) root.dataset.wgeTheme = m.theme;
        // Each message is the page's whole theme: a colour it no longer sends goes back to the default.
        const vars = themeVars({ ...m.colours, ...urlTheme.colours });
        for (const name of ["--wge-bg", "--wge-on", "--wge-accent", "--wge-on-accent"]) if (!(name in vars)) root.style.removeProperty(name);
        setVars(vars);
        view.readTheme();
      });
      window.parent.postMessage({ type: "wge-theme-request" }, "*");
    }
    systemDark.addEventListener("change", () => {
      if (!embedded) refreshThemeButton();
      view.readTheme();
    });
  }

  return { refreshThemeButton, wireThemeButton, wireHostTheme };
}
