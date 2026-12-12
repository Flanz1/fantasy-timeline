// The colour theme menu (src/page/accent.ts): the accent presets, Custom… and Light / Dark / System in the top bar,
// kept in this browser, painted before the first frame, passed on to a globe in the info box, and never in an embed.

import { expect, test, type Page } from "@playwright/test";
import { accentCacheText, accentVars, DEFAULT_SEED, PRESETS } from "../src/shared/accent";
import { schemeFromSeed } from "../src/shared/hct";
import { open } from "./helpers";

const ACCENT_KEY = "fantasy-timeline:accent";
const MODE_KEY = "fantasy-timeline:theme";
const seedOf = (name: string) => PRESETS.find((p) => p.name === name)!.seed;

/** A role as <html> resolves it now. */
const role = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const primary = (page: Page) => role(page, "--md-sys-color-primary");
const kept = (page: Page) => page.evaluate((k) => localStorage.getItem(k), ACCENT_KEY);
const keptSeed = async (page: Page) => JSON.parse((await kept(page)) ?? "null")?.seed ?? null;
const keptMode = (page: Page) => page.evaluate((k) => localStorage.getItem(k), MODE_KEY);
/** The canvas's accent, as the view took it from the page. */
const canvasAccent = (page: Page) => page.evaluate(() => window.__ft!.view.theme.accent);
/** "#rrggbb" as the canvas holds it ("rgb(r, g, b)"). */
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

const swatch = (page: Page) => page.locator("#theme-swatch");
const menu = (page: Page) => page.locator("#theme-menu");
const item = (page: Page, name: string) => menu(page).getByRole("menuitemradio", { name, exact: true });

test("one round swatch opens the wiki's menu: Accent colour, the presets, Custom…, then Mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const errors = await open(page);
  // No separate sun/moon button: the mode is in the menu.
  await expect(page.locator("#theme")).toHaveCount(0);
  await expect(page.locator(".topbar").getByRole("button", { name: /theme/i })).toHaveCount(1);
  const s = (await swatch(page).boundingBox())!;
  expect(Math.round(s.width)).toBe(40);
  expect(Math.round(s.height)).toBe(40);
  await expect(swatch(page)).toHaveCSS("border-radius", "50%");

  await swatch(page).click();
  await expect(menu(page).locator(".theme-head")).toHaveText([/accent colour/i, /mode/i]);
  const accents = menu(page).getByRole("group", { name: "Accent colour" });
  await expect(accents.getByRole("menuitemradio")).toHaveText([...PRESETS.map((p) => p.name), "Custom…"]);
  await expect(accents.locator(".dot")).toHaveCount(PRESETS.length);
  await expect(menu(page).getByRole("group", { name: "Mode" }).getByRole("menuitemradio")).toHaveText(["Light", "Dark", "System"]);
  // Checked: the tonal fill and the tick (never colour alone); unchecked: neither.
  const fill = rgb(await role(page, "--md-sys-color-secondary-container"));
  await expect(item(page, "Rosé Pine")).toHaveCSS("background-color", fill);
  expect(await item(page, "Rosé Pine").evaluate((el) => getComputedStyle(el, "::after").content)).toBe('""');
  expect(await item(page, "Gold").evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none");
  await expect(item(page, "System")).toHaveCSS("background-color", fill);
  await expect(item(page, "Light")).not.toHaveCSS("background-color", fill);
  expect(errors).toEqual([]);
});

test("the menu works from the keyboard and paints the page, the canvas included", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const errors = await open(page);
  await expect(swatch(page)).toHaveAccessibleName("Colour theme: Rosé Pine");
  await swatch(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  await expect(swatch(page)).toHaveAttribute("aria-expanded", "true");
  // Opens on the checked item.
  await expect(item(page, "Rosé Pine")).toBeFocused();
  await expect(item(page, "Rosé Pine")).toHaveAttribute("aria-checked", "true");
  await expect(item(page, "System")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Gold")).toBeFocused();
  await page.keyboard.press("Enter");

  const gold = accentVars(seedOf("Gold"), false);
  await expect.poll(() => primary(page)).toBe(gold["--md-sys-color-primary"]);
  expect(await role(page, "--md-sys-color-surface")).toBe(gold["--md-sys-color-surface"]);
  expect(await canvasAccent(page)).toBe(rgb(gold["--md-sys-color-primary"]));
  expect(await keptSeed(page)).toBe(seedOf("Gold"));
  // The menu stays open to try another; the choice is checked, the swatch names it.
  await expect(item(page, "Gold")).toHaveAttribute("aria-checked", "true");
  await expect(item(page, "Rosé Pine")).toHaveAttribute("aria-checked", "false");
  await expect(swatch(page)).toHaveAccessibleName("Colour theme: Gold");

  // End reaches the last mode item; Home the first preset; Escape closes and gives the focus back.
  await page.keyboard.press("End");
  await expect(item(page, "System")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(item(page, "Rosé Pine")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(swatch(page)).toBeFocused();
  await expect(swatch(page)).toHaveAttribute("aria-expanded", "false");

  // Back to the default: nothing is kept, and the stylesheet's own colours show again.
  await swatch(page).click();
  await item(page, "Rosé Pine").click();
  await expect.poll(() => primary(page)).toBe("#9d4441");
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--md-sys-color-primary"))).toBe("");
  expect(await kept(page)).toBeNull();
  expect(errors).toEqual([]);
});

test("Light / Dark / System set the mode, and the accent follows it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const errors = await open(page);
  await swatch(page).click();
  await item(page, "Sea").click();
  await item(page, "Dark").click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect(await keptMode(page)).toBe("dark");
  await expect.poll(() => primary(page)).toBe(schemeFromSeed(seedOf("Sea"), true).primary);
  // Each preset's dot is its primary in the mode on screen.
  await expect(item(page, "Gold").locator(".dot")).toHaveCSS("background-color", rgb(schemeFromSeed(seedOf("Gold"), true).primary));

  await item(page, "System").click();
  await expect(html).not.toHaveAttribute("data-theme", /.*/);
  expect(await keptMode(page)).toBeNull();
  await expect.poll(() => primary(page)).toBe(schemeFromSeed(seedOf("Sea"), false).primary);

  // Light, even when the system shows light already, is kept; the menu shows it after a reload.
  await item(page, "Light").click();
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await keptMode(page)).toBe("light");
  await page.reload();
  await swatch(page).click();
  await expect(item(page, "Light")).toHaveAttribute("aria-checked", "true");
  await expect(item(page, "System")).toHaveAttribute("aria-checked", "false");

  // Following the system, the accent switches with it.
  await item(page, "System").click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => primary(page)).toBe(schemeFromSeed(seedOf("Sea"), true).primary);
  expect(errors).toEqual([]);
});

test("Custom… follows the colour picker live and keeps the colour", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const errors = await open(page);
  await swatch(page).click();
  const well = menu(page).locator(".theme-custom input[type=color]");
  await well.evaluate((el: HTMLInputElement) => {
    el.value = "#1e7a4c";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => primary(page)).toBe(schemeFromSeed("#1e7a4c", false).primary);
  await expect(item(page, "Custom…")).toHaveAttribute("aria-checked", "true");
  await expect(swatch(page)).toHaveAccessibleName("Colour theme: Custom");
  await well.evaluate((el: HTMLInputElement) => el.dispatchEvent(new Event("change", { bubbles: true })));
  expect(await keptSeed(page)).toBe("#1e7a4c");
  await expect(well).toHaveAttribute("tabindex", "-1");
  const custom = item(page, "Custom…");
  await expect(menu(page).getByRole("group", { name: "Accent colour" })).toContainText("Custom…");
  // Exercise native input activation without opening the OS picker in CI.
  await well.evaluate((el) => {
    el.addEventListener("click", (event) => {
      event.preventDefault();
      el.dataset.clicks = String(Number(el.dataset.clicks ?? 0) + 1);
    });
  });
  await well.focus();
  await expect(custom).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(well).toHaveAttribute("data-clicks", "2");
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Light")).toBeFocused();
  // When the picker closes, the focus is back on Custom… and the arrow keys carry on from it.
  await item(page, "Gold").focus();
  await well.evaluate((el: HTMLInputElement) => el.dispatchEvent(new Event("change", { bubbles: true })));
  await expect(custom).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(item(page, "Sand")).toBeFocused();
  expect(errors).toEqual([]);
});

test("the kept colour is painted before any script of the page runs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  await swatch(page).click();
  await item(page, "Violet").click();
  await expect.poll(() => keptSeed(page)).toBe(seedOf("Violet"));
  // Reload without the page's scripts: only index.html's inline script runs.
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
  await page.reload();
  expect(await primary(page)).toBe(schemeFromSeed(seedOf("Violet"), true).primary);
  expect(await role(page, "--md-sys-color-inverse-primary")).toBe(schemeFromSeed(seedOf("Violet"), false).primary);
});

test("a kept value that isn't a colour theme changes nothing", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript((k) => {
    localStorage.setItem(k, JSON.stringify({ seed: "#000000", light: { "--md-sys-color-primary": "red; background: url(x)", color: "#ff0000", "--x": "#ff0000" }, dark: {} }));
  }, ACCENT_KEY);
  const errors = await open(page);
  // #000000 is a valid seed, so the page works its scheme out again; the cached values themselves never reach a style.
  expect(await primary(page)).toBe(schemeFromSeed("#000000", false).primary);
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--x"))).toBe("");
  // The broken palettes are written again from the seed, so the next first paint is right.
  expect(await kept(page)).toBe(accentCacheText("#000000"));
  expect(errors).toEqual([]);

  await page.addInitScript((k) => localStorage.setItem(k, "{not json"), ACCENT_KEY);
  await page.reload();
  await expect(page.locator("#stage canvas[role=application]")).toBeVisible();
  expect(await primary(page)).toBe("#9d4441");
  await expect(swatch(page)).toHaveAccessibleName("Colour theme: Rosé Pine");
});

test("?theme= still pins the mode for the visit, over the kept one", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript((k) => localStorage.setItem(k, "light"), MODE_KEY);
  await open(page, "./?theme=dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await swatch(page).click();
  await expect(item(page, "Dark")).toHaveAttribute("aria-checked", "true");
});

test("embedded, there is no menu and no kept colour applies", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [ACCENT_KEY, JSON.stringify({ seed: seedOf("Moss"), light: accentVars(seedOf("Moss"), false), dark: accentVars(seedOf("Moss"), true) })]);
  const errors = await open(page, "./?embed=1");
  await expect(swatch(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--md-sys-color-primary"))).toBe("");
  // The primary is the embed's accent token, as before.
  expect(await primary(page)).toBe(await role(page, "--wge-accent"));
  expect(errors).toEqual([]);
});

test("edit mode hides the swatch, and Done brings it back", async ({ page }) => {
  const errors = await open(page);
  await page.locator("#edit").click();
  await expect(swatch(page)).toBeHidden();
  await page.locator("#edit").click();
  await expect(swatch(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a globe in the info box hears the accent and the mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  // As helpers.open, but the globe host answers with a page that asks for the theme and records what it hears.
  await page.route((url) => url.hostname !== "127.0.0.1", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route(
    (url) => url.hostname === "editor.garmeley.com",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><script>window.got = []; addEventListener("message", (e) => got.push(e.data)); parent.postMessage({ type: "wge-theme-request" }, "*");</script>`,
      }),
  );
  await page.goto("./?event=first-worship-of-pen-zuhur");
  await expect(page.locator(".info-globe iframe")).toBeVisible();
  const globe = page.frameLocator(".info-globe iframe");
  await expect(globe.locator("script")).toHaveCount(1);
  const heard = async () => {
    const frame = page.frames().find((f) => f.url().includes("editor.garmeley.com"));
    return frame ? frame.evaluate(() => (window as unknown as { got: unknown[] }).got.at(-1) ?? null) : null;
  };
  // The default: the mode alone, so the globe keeps the wiki's colours.
  await expect.poll(heard).toEqual({ type: "wge-theme", theme: "light" });

  await swatch(page).click();
  await item(page, "Slate").click();
  const light = schemeFromSeed(seedOf("Slate"), false);
  await expect.poll(heard).toEqual({ type: "wge-theme", theme: "light", panel: light["surface-container-low"], text: light["on-surface"], accent: light.primary });

  await item(page, "Dark").click();
  const dark = schemeFromSeed(seedOf("Slate"), true);
  await expect.poll(heard).toEqual({ type: "wge-theme", theme: "dark", panel: dark["surface-container-low"], text: dark["on-surface"], accent: dark.primary });

  await item(page, "Rosé Pine").click();
  await expect.poll(heard).toEqual({ type: "wge-theme", theme: "dark" });
  expect(DEFAULT_SEED).toBe(seedOf("Rosé Pine"));
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("the menu fits the screen and every item is a 44 px target", async ({ page }) => {
    const errors = await open(page);
    await swatch(page).tap();
    await expect(menu(page)).toBeVisible();
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    for (const name of ["Rosé Pine", "Sand", "Custom…", "Light", "System"]) {
      const b = (await item(page, name).boundingBox())!;
      expect(b.height, name).toBeGreaterThanOrEqual(44);
    }
    expect((await swatch(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await item(page, "Rose").tap();
    await expect.poll(() => keptSeed(page)).toBe(seedOf("Rose"));
    expect(errors).toEqual([]);
  });
});
