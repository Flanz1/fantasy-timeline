import { expect, test, type Page } from "@playwright/test";
import { currentDoc, drag, eventsOnScreen, frames, open, savedDoc, settle } from "./helpers";

// Edit mode in the demo build: changes live in this browser's localStorage. Each test starts from a fresh browser.

async function startEditing(page: Page): Promise<string[]> {
  const errors = await open(page);
  await page.locator("#edit").click();
  await expect(page.locator("#edit")).toHaveText("Done");
  await expect(page.locator("html")).toHaveClass(/editing/);
  await expect(page.locator("#edit-tools")).toBeVisible();
  await expect(page.locator("#undo")).toBeDisabled();
  await expect(page.locator("#redo")).toBeDisabled();
  // Edit mode resizes the stage and shows the loose lane; let the view repack before reading positions.
  await frames(page);
  await settle(page);
  return errors;
}

/** Selects the widest event on screen (with `spanned`, the widest that has an end) and returns it. */
async function selectWidest(page: Page, spanned = false) {
  const doc = await currentDoc(page);
  const ev = (await eventsOnScreen(page)).find((o) => !spanned || doc.events.find((e) => e.id === o.id)?.end !== undefined);
  expect(ev, "an event on screen to work on").toBeDefined();
  if (!ev) throw new Error("no event on screen");
  await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
  await expect(page.locator("#panel form.inspector")).toBeVisible();
  return ev;
}

test("?edit=1 opens straight into edit mode", async ({ page }) => {
  const errors = await open(page, "./?edit=1");
  await expect(page.locator("#edit")).toHaveText("Done");
  await expect(page.locator("#edit-tools")).toBeVisible();
  expect(errors).toEqual([]);
});

test("renaming in the form saves, and undo and redo follow it", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page);
  const original = (await currentDoc(page)).events.find((e) => e.id === ev.id)!.name;

  const name = page.locator("#panel input[name=name]");
  await name.fill("Renamed by the browser check");
  await name.press("Tab");
  await expect.poll(async () => (await savedDoc(page))?.events.find((e) => e.id === ev.id)?.name).toBe("Renamed by the browser check");
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "saved");
  await expect(page.locator("#undo")).toBeEnabled();

  await page.locator("#undo").click();
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)?.name).toBe(original);
  await expect(page.locator("#redo")).toBeEnabled();

  await page.locator("#redo").click();
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)?.name).toBe("Renamed by the browser check");

  // Ctrl+Z works from anywhere on the page but the canvas.
  await page.locator("#title").click();
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)?.name).toBe(original);
  expect(errors).toEqual([]);
});

test("a bad date shows an error and changes nothing", async ({ page }) => {
  const errors = await startEditing(page);
  await selectWidest(page);
  const before = JSON.stringify(await currentDoc(page));
  const start = page.locator("#panel input[name=start]");
  await start.fill("not a date");
  await start.press("Tab");
  // Each date field has its own (empty) alert; only the start's gets a message.
  await expect(page.locator("#panel small.error[role=alert]", { hasText: /\S/ })).toHaveCount(1);
  await expect(start).toHaveAttribute("aria-invalid", "true");
  expect(JSON.stringify(await currentDoc(page))).toBe(before);
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("dragging an event moves it, and undo puts it back", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page);
  const before = (await currentDoc(page)).events.find((e) => e.id === ev.id)!;
  const mid = (ev.xa + ev.xb) / 2;
  await drag(page, { x: mid, y: ev.y }, { x: mid + 80, y: ev.y });
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).not.toEqual(before.start);
  await expect(page.locator("#undo")).toBeEnabled();
  await page.locator("#undo").click();
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).toEqual(before.start);
  expect(errors).toEqual([]);
});

test("dragging the end of the selected event resizes it", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page, true);
  const before = (await currentDoc(page)).events.find((e) => e.id === ev.id)!;
  // The end handle sits on the right edge of the bar; with the label drawn to the right of a short bar, ask the view.
  const end = await page.evaluate(({ id, y, xa, xb }) => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    for (let x = Math.round(xb - r.left); x > xa - r.left; x--) {
      const hit = view.hitTest(x, y - r.top);
      if (hit.type === "event" && hit.id === id && hit.edge === "end") return x + r.left;
    }
    return null;
  }, ev);
  expect(end).not.toBeNull();
  await drag(page, { x: end!, y: ev.y }, { x: end! + 60, y: ev.y });
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.end).not.toEqual(before.end);
  expect((await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).toEqual(before.start);
  expect(errors).toEqual([]);
});

test("+ Event adds an event and focuses its name; Delete removes it with an Undo", async ({ page }) => {
  const errors = await startEditing(page);
  const count = (await currentDoc(page)).events.length;
  await page.locator("#add").click();
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count + 1);
  const name = page.locator("#panel input[name=name]");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("New event");
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "saved");

  await page.locator("#panel button.danger", { hasText: "Delete event" }).click();
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count);
  const snackbar = page.locator(".snackbar[role=status]");
  await expect(snackbar).toBeVisible();
  await snackbar.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count + 1);
  expect(errors).toEqual([]);
});

test("double-clicking an empty lane adds an event there", async ({ page }) => {
  const errors = await startEditing(page);
  const count = (await currentDoc(page)).events.length;
  const spot = await page.evaluate(() => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    for (let y = r.height - 40; y > 0; y -= 4)
      for (let x = r.width / 2; x < r.width - 20; x += 8) {
        const hit = view.hitTest(x, y);
        // The corner buttons and the lane headings float over the canvas, so check nothing else is on top of the spot.
        if (hit.type === "lane" && document.elementFromPoint(x + r.left, y + r.top) === view.canvas) return { x: x + r.left, y: y + r.top };
      }
    return null;
  });
  expect(spot).not.toBeNull();
  await page.mouse.dblclick(spot!.x, spot!.y);
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count + 1);
  expect(errors).toEqual([]);
});

test("edits survive a reload, and Reset goes back to the sample", async ({ page }) => {
  const errors = await startEditing(page);
  const count = (await currentDoc(page)).events.length;
  await page.locator("#add").click();
  await expect.poll(async () => (await savedDoc(page))?.events.length).toBe(count + 1);

  await page.reload();
  await settle(page);
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "saved");
  expect((await currentDoc(page)).events.length).toBe(count + 1);

  await page.locator("#edit").click();
  await page.locator("#more").click();
  await page.locator("#reset").click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "sample");
  expect((await currentDoc(page)).events.length).toBe(count);
  expect(await savedDoc(page)).toBeNull();
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("a cancelled resize drag changes nothing: the page stays unsaved-free and has no undo step", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page, true);
  const before = JSON.stringify(await currentDoc(page));
  const end = await page.evaluate(({ id, y, xa, xb }) => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    for (let x = Math.round(xb - r.left); x > xa - r.left; x--) {
      const hit = view.hitTest(x, y - r.top);
      if (hit.type === "event" && hit.id === id && hit.edge === "end") return x + r.left;
    }
    return null;
  }, ev);
  expect(end).not.toBeNull();
  await page.mouse.move(end!, ev.y);
  await page.mouse.down();
  await page.mouse.move(end! + 60, ev.y, { steps: 8 });
  // The browser takes the pointer away (a system gesture, or the pen going out of range).
  await page.evaluate(() => window.__ft!.view.canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true })));
  await page.mouse.up();
  expect(JSON.stringify(await currentDoc(page))).toBe(before);
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "sample");
  expect(await savedDoc(page)).toBeNull();
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("clearing the Name shows an error under the field and changes nothing", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page);
  const before = JSON.stringify(await currentDoc(page));
  const name = page.locator("#panel input[name=name]");
  await name.fill("");
  await expect(page.locator("#panel small.error[role=alert]", { hasText: /name is required/i })).toHaveCount(1);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.press("Tab");
  expect(JSON.stringify(await currentDoc(page))).toBe(before);
  await expect(page.locator("#undo")).toBeDisabled();
  // Typing a name clears the error and applies it.
  await name.fill("Named again");
  await name.press("Tab");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)?.name).toBe("Named again");
  expect(errors).toEqual([]);
});
