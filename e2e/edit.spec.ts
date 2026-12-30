import { expect, test, type Page } from "@playwright/test";
import { currentDoc, drag, emptySpot, eventsOnScreen, frames, open, savedDoc, settle, viewAt, type OnScreen } from "./helpers";

// Edit mode in the demo build: changes live in this browser's localStorage. Each test starts from a fresh browser.
// While editing, the details are the dock under the timeline: the form of what is selected, or the overview.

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

/**
 * Selects the widest event on screen (with `spanned`, the widest that has an end) and returns it. Events right at the
 * top or bottom of the lanes are passed over: dragging one there scrolls the tracks under it.
 */
async function selectWidest(page: Page, spanned = false) {
  const doc = await currentDoc(page);
  const ev = (await eventsOnScreen(page, { clear: true })).find((o) => !spanned || doc.events.find((e) => e.id === o.id)?.end !== undefined);
  expect(ev, "an event on screen to work on").toBeDefined();
  if (!ev) throw new Error("no event on screen");
  await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
  await expect(page.locator("#panel form.inspector")).toBeVisible();
  return ev;
}

/** The x of the end handle of the selected period, in page pixels: the right edge of its bar, wherever its name is written. */
async function endHandle(page: Page, ev: OnScreen): Promise<number> {
  const x = await page.evaluate(({ id, y, xa, xb }) => {
    const view = window.__ft!.view;
    const r = view.canvas.getBoundingClientRect();
    for (let at = Math.round(xb - r.left); at > xa - r.left; at--) {
      const hit = view.hitTest(at, y - r.top);
      if (hit.type === "event" && hit.id === id && hit.edge === "end") return at + r.left;
    }
    return null;
  }, ev);
  expect(x, "the end handle of the selected period").not.toBeNull();
  return x!;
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
  const end = await endHandle(page, ev);
  await drag(page, { x: end, y: ev.y }, { x: end + 60, y: ev.y });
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
  const spot = await emptySpot(page);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count + 1);
  // It goes on the track that was double-clicked, and its form opens in the dock.
  const added = (await currentDoc(page)).events.at(-1)!;
  expect(added.track ?? null).toBe(spot.track);
  await expect(page.locator("#panel input[name=name]")).toHaveValue(added.name);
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
  const end = await endHandle(page, ev);
  await page.mouse.move(end, ev.y);
  await page.mouse.down();
  await page.mouse.move(end + 60, ev.y, { steps: 8 });
  // The browser takes the pointer away (a system gesture, or the pen going out of range).
  await page.evaluate(() => window.__ft!.view.canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true })));
  await page.mouse.up();
  expect(JSON.stringify(await currentDoc(page))).toBe(before);
  await expect(page.locator("#save-chip")).toHaveAttribute("data-state", "sample");
  expect(await savedDoc(page)).toBeNull();
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("a name still being typed is kept when another event is pressed", async ({ page }) => {
  const errors = await startEditing(page);
  const first = await selectWidest(page);
  const other = (await eventsOnScreen(page, { clear: true })).find((o) => o.id !== first.id)!;
  const name = async (id: string) => (await currentDoc(page)).events.find((e) => e.id === id)?.name;
  const otherName = await name(other.id);
  await page.locator("#panel input[name=name]").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Typed and not left");
  await page.mouse.click((other.xa + other.xb) / 2, other.y);
  await expect(page.locator("#panel input[name=name]")).toHaveValue(otherName!);
  expect(await name(first.id)).toBe("Typed and not left");
  expect(await name(other.id)).toBe(otherName);
  expect(errors).toEqual([]);
});

test("an era's row takes any name, and the field shows the one it was given", async ({ page }) => {
  const errors = await startEditing(page);
  const id = await page.evaluate(() => {
    const { view } = window.__ft!;
    const era = view.resolved.eras[0].era;
    view.select({ type: "era", id: era.id });
    return era.id;
  });
  const band = page.locator("#panel input[name=band]");
  const row = async () => (await currentDoc(page)).eras!.find((e) => e.id === id)!.band;
  for (const [typed, kept] of [["(Époque)", "epoque"], ["Эпоха", "epoque"], ["", ""]]) {
    await band.fill(typed);
    await band.press("Tab");
    await expect(band).toHaveValue(kept);
    expect((await row()) ?? "").toBe(kept);
  }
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

test("the form is a dock under the timeline, whatever is selected", async ({ page }) => {
  const errors = await startEditing(page);
  const boxes = () =>
    page.evaluate(() => {
      const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
      return { stageBottom: box("stage").bottom, stageRight: box("stage").right, dockTop: box("dock").top, dockLeft: box("dock").left, dockWidth: box("dock").width, width: window.innerWidth };
    });
  // With nothing selected the dock holds the overview; it never closes while editing.
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#details-close")).toBeHidden();
  let at = await boxes();
  expect(at.dockTop).toBeGreaterThanOrEqual(at.stageBottom - 0.5);
  expect([at.dockLeft, at.dockWidth, at.stageRight]).toEqual([0, at.width, at.width]);
  await selectWidest(page);
  at = await boxes();
  expect(at.dockTop).toBeGreaterThanOrEqual(at.stageBottom - 0.5);
  expect([at.dockLeft, at.dockWidth, at.stageRight]).toEqual([0, at.width, at.width]);
  await page.locator("#stage canvas[role=application]").press("Escape");
  await expect(page.locator("#panel form.inspector")).toHaveCount(0);
  await expect(page.locator("#dock")).toBeVisible();
  // Done: reading again, with nothing selected the details close and the timeline has the room.
  await page.locator("#edit").click();
  await expect(page.locator("#dock")).toBeHidden();
  expect(errors).toEqual([]);
});

test("with the tracks scrolled down, selecting, moving, resizing and adding still land on the event and track under the pointer", async ({ page }) => {
  const errors = await startEditing(page);
  const stage = (await page.locator("#stage").boundingBox())!;
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await viewAt(page)).scrollY).toBe(300);
  const tracks = (await currentDoc(page)).tracks!.map((t) => t.id);

  // Select: the event under the pointer, in a track further down than the first.
  const ev = await selectWidest(page, true);
  const before = (await currentDoc(page)).events.find((e) => e.id === ev.id)!;
  expect(await page.evaluate(() => window.__ft!.view.selection)).toEqual({ type: "event", id: ev.id });
  await expect(page.locator("#panel input[name=name]")).toHaveValue(before.name);
  const under = await page.evaluate((y) => window.__ft!.view.trackAt(y - window.__ft!.view.canvas.getBoundingClientRect().top), ev.y);
  expect(under).toBe(before.track ?? null);
  expect(tracks.indexOf(under!)).toBeGreaterThan(0);

  // Move: along its own track, which it stays on.
  const mid = (ev.xa + ev.xb) / 2;
  await drag(page, { x: mid, y: ev.y }, { x: mid + 80, y: ev.y });
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).not.toEqual(before.start);
  expect((await currentDoc(page)).events.find((e) => e.id === ev.id)!.track).toBe(before.track);
  await page.locator("#undo").click();
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).toEqual(before.start);

  // Resize by its end handle.
  await settle(page);
  expect((await viewAt(page)).scrollY).toBeGreaterThan(0);
  const [again] = (await eventsOnScreen(page)).filter((o) => o.id === ev.id);
  expect(again, "the period is still on screen").toBeDefined();
  const end = await endHandle(page, again);
  await drag(page, { x: end, y: again.y }, { x: end + 60, y: again.y });
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.end).not.toEqual(before.end);
  expect((await currentDoc(page)).events.find((e) => e.id === ev.id)!.start).toEqual(before.start);
  await page.locator("#undo").click();
  await expect.poll(async () => (await currentDoc(page)).events.find((e) => e.id === ev.id)!.end).toEqual(before.end);

  // Add: a double-click on an empty stretch puts the new event on the track under the pointer.
  await page.locator("#stage canvas[role=application]").press("Escape");
  await settle(page);
  expect((await viewAt(page)).scrollY).toBeGreaterThan(0);
  const count = (await currentDoc(page)).events.length;
  const spot = await emptySpot(page);
  expect(tracks.indexOf(spot.track!)).toBeGreaterThan(0);
  await page.mouse.dblclick(spot.x, spot.y);
  await expect.poll(async () => (await currentDoc(page)).events.length).toBe(count + 1);
  const added = (await currentDoc(page)).events.at(-1)!;
  expect(added.track ?? null).toBe(spot.track);
  await expect(page.locator("#panel input[name=name]")).toHaveValue(added.name);
  expect(errors).toEqual([]);
});

test("editing Globe region slugifies input and preserves other globe fields when cleared", async ({ page }) => {
  const errors = await startEditing(page);
  const ev = await selectWidest(page);
  await page.evaluate((id) => {
    const cur = window.__ft!.getDoc();
    const events = cur.events.map((e) => (e.id === id ? { ...e, globe: { region: "vihr", lat: 12, lon: 34 } } : e));
    window.__ft!.editor.commit({ ...cur, events });
  }, ev.id);

  const globe = page.locator("#panel input[name=globe]");
  await expect(globe).toHaveValue("vihr");
  await globe.fill("New Region!");
  await globe.press("Tab");
  await expect(globe).toHaveValue("new-region");
  expect((await currentDoc(page)).events.find((e) => e.id === ev.id)?.globe).toEqual({ region: "new-region", lat: 12, lon: 34 });

  await globe.fill("");
  await globe.press("Tab");
  expect((await currentDoc(page)).events.find((e) => e.id === ev.id)?.globe).toEqual({ lat: 12, lon: 34 });
  expect(errors).toEqual([]);
});
