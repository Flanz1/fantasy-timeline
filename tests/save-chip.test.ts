// The save chip (src/page/save-chip.ts, styled in src/css/app.css): every state has words for its role=status, and
// under 600 px Sample and Saving keep a compact icon instead of disappearing (the design review of 11 December 2026
// found both hidden there, status text included). e2e/phone.spec.ts checks the same at 375 px in a browser.

import { describe, expect, it } from "vitest";
import appCss from "../src/css/app.css?raw";
import baseCss from "../src/css/base.css?raw";
import { saveChipParts } from "../src/page/save-chip";
import type { SaveState } from "../src/page/page";

const STATES: SaveState[] = ["sample", "saved", "failed", "unsaved", "saving"];

/** The rules inside the first `@media (…)` block whose query is exactly `query`. */
function mediaBlock(css: string, query: string): string {
  const at = css.indexOf(`@media ${query} {`);
  expect(at, `@media ${query}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error(`unclosed @media ${query}`);
}

describe("the save chip", () => {
  it("has words and an icon for every state, online and in the demo", () => {
    for (const online of [false, true]) {
      for (const state of STATES) {
        const p = saveChipParts(state, online);
        expect(p.words, state).not.toBe("");
        expect(p.mark, state).not.toBeNull();
      }
    }
    expect(saveChipParts("saving", true)).toEqual({ words: "Saving…", mark: "saving", narrowOnly: true });
    expect(saveChipParts("sample", false)).toEqual({ words: "Sample · your changes stay in this browser", mark: "sample", narrowOnly: true });
    // Saved, not saved and unsaved show their icon at every width.
    expect(saveChipParts("saved", true).narrowOnly).toBe(false);
    expect(saveChipParts("failed", true, "Not saved: the server said no").words).toBe("Not saved: the server said no");
    expect(saveChipParts("none", true)).toEqual({ words: "", mark: null, narrowOnly: false });
  });

  it("stays on screen and in the accessibility tree at 600 px and below, with a compact icon", () => {
    const phone = mediaBlock(appCss, "(max-width: 600px)");
    // Nothing hides the chip itself (display: none would take its status text out of the accessibility tree too).
    expect(phone).not.toMatch(/\.save-chip[^{]*\{[^}]*display:\s*none/);
    expect(phone).toMatch(/\.save-chip \.narrow \{ display: block; \}/);
    // The words are clipped, not removed.
    expect(phone).toMatch(/\.save-chip \.words[^{]*\{[^}]*clip: rect\(0 0 0 0\)/);
    // Wide screens keep words only for Sample and Saving.
    expect(appCss.slice(0, appCss.indexOf("@media (max-width: 600px)"))).toMatch(/\.save-chip \.narrow \{ display: none; \}/);
  });

  it("stops Saving's icon from turning when the reader asks for less motion", () => {
    expect(appCss).toMatch(/\.save-chip\[data-state="saving"\] \.narrow \{ animation: save-spin/);
    expect(mediaBlock(appCss, "(prefers-reduced-motion: reduce)")).toMatch(/\.save-chip \.narrow \{ animation: none; \}/);
    // And page-wide: no transitions or animations at all.
    const calm = mediaBlock(baseCss, "(prefers-reduced-motion: reduce)");
    expect(calm).toMatch(/transition: none !important/);
    expect(calm).toMatch(/animation: none !important/);
  });
});
