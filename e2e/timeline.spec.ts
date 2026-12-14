import { expect, test, type Page } from "@playwright/test";
import { eventsOnScreen, frames, open, settle, unaccounted, viewAt } from "./helpers";

// Reading the timeline itself: tracks that scroll under one date axis, events with their names beside them, the
// "+N events" buttons and "+N periods…" chips for what has no room, the details that open on a selection, and the
// find bar and view bar above it all. The demo build, a 1440 x 900 window, a mouse and a keyboard.

const ACADEMY = "The Academy of Visdack is founded in Weisch";

const stageBox = async (page: Page) => (await page.locator("#stage").boundingBox())!;
const selection = (page: Page) => page.evaluate(() => window.__ft!.view.selection);
const placement = (page: Page, id: string) => page.evaluate((i) => window.__ft!.view.placementOf(i)?.type ?? null, id);
const idOf = (page: Page, name: string) => page.evaluate((n) => window.__ft!.getDoc().events.find((e) => e.name === n)!.id, name);
const lane = (page: Page, name: string) => page.locator(`.ft-lane[aria-label="${name}"]`);
const list = (page: Page) => page.locator("#list-panel");
const rowIds = (page: Page) => list(page).locator(".lrow").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.id!));

/** The "+N events" button an event is behind, as the view holds it and as the page shows it. */
async function groupOf(page: Page, id: string) {
  const g = await page.evaluate((i) => {
    const view = window.__ft!.view;
    const at = view.placementOf(i);
    if (at?.type !== "group") return null;
    const held = view.lanes.find((l) => l.track === at.track)!.groups.find((q) => q.hidden.some((r) => r.ev.id === i))!;
    return { key: held.key, track: at.track, start: held.start, end: held.end, hidden: held.hidden.map((r) => r.ev.id), labelled: held.labelled.map((r) => r.ev.id) };
  }, id);
  expect(g, `${id} is behind a "+N events" button`).not.toBeNull();
  return { ...g!, button: page.locator(`.ft-group[data-key^="${g!.key}|"]`) };
}

test("opens on events with their names, with the details closed and nothing lying over the tracks", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#dock")).toBeHidden();
  await expect(page.locator("#findbar")).toBeVisible();
  await expect(page.locator("#viewbar")).toBeVisible();
  for (const id of ["search", "filter", "about", "year", "zoom-out", "zoom-in", "fit", "log"]) await expect(page.locator(`#${id}`)).toBeVisible();
  // The view bar is a line above the timeline; only an embed has it as a pill in the corner.
  await expect(page.locator("#stage #viewbar")).toHaveCount(0);
  await expect(page.locator("#legend")).toHaveCount(0);
  const at = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const stage = document.getElementById("stage")!;
    return { barsBottom: box("bars").bottom, stageTop: box("stage").top, stageRight: box("stage").right, inStage: [...stage.children].map((c) => c.className), width: window.innerWidth };
  });
  expect(at.barsBottom).toBeLessThanOrEqual(at.stageTop + 0.5);
  // With the details closed the timeline has the whole width, and holds nothing but its lanes (and the hover tip).
  expect(at.stageRight).toBe(at.width);
  expect(at.inStage.sort()).toEqual(["ft-scroll", "tip"]);

  // What is drawn and in sight: events as a dot with their title, periods as a bar with their name, in the same lane.
  const drawn = await page.evaluate(() => {
    const view = window.__ft!.view;
    const off = view.u0 * view.ppu;
    const seen = view.placed.filter((p) => p.xa - off >= 0 && p.xr - off <= view.w && view.rowY(p) > view.bodyTop && view.rowY(p) < view.h);
    const lanes = new Set(seen.filter((p) => p.period).map((p) => p.lane));
    return {
      events: seen.filter((p) => !p.period && p.label.length > 3).length,
      periods: seen.filter((p) => p.period && p.label.length > 3).length,
      dated: seen.filter((p) => p.period && p.dates).length,
      both: seen.some((p) => !p.period && lanes.has(p.lane)),
      fonts: [...new Set(seen.filter((p) => !p.period).map((p) => /(\d+)px/.exec(p.font)![1]))],
      headings: [...document.querySelectorAll(".ft-name")].map((el) => el.textContent),
      tracks: (window.__ft!.getDoc().tracks ?? []).map((t) => t.name),
    };
  });
  expect(drawn.events).toBeGreaterThanOrEqual(20);
  expect(drawn.periods).toBeGreaterThanOrEqual(5);
  expect(drawn.dated).toBeGreaterThanOrEqual(1);
  expect(drawn.both).toBe(true);
  expect(drawn.fonts).toEqual(["14"]);
  // Every track has its heading, in the timeline's order.
  expect(drawn.tracks.length).toBeGreaterThan(1);
  expect(drawn.headings).toEqual(drawn.tracks);
  expect(errors).toEqual([]);
});

test("the wheel scrolls the tracks, Ctrl and the wheel zoom, Shift and the wheel move through time", async ({ page }) => {
  const errors = await open(page);
  const box = await stageBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = await viewAt(page);
  expect(before.scrollY).toBe(0);

  await page.mouse.wheel(0, 240);
  await expect.poll(async () => (await viewAt(page)).scrollY).toBe(240);
  const scrolled = await viewAt(page);
  expect([scrolled.start, scrolled.end, scrolled.zoom]).toEqual([before.start, before.end, before.zoom]);
  // The date axis stays where it is while the tracks move under it.
  expect(await page.evaluate(() => window.__ft!.view.hitTest(200, window.__ft!.view.bodyTop - 4).type)).toBe("axis");

  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 300);
  await page.keyboard.up("Shift");
  await expect.poll(async () => (await viewAt(page)).start).toBeGreaterThan(before.start);
  const panned = await viewAt(page);
  expect(panned.zoom).toBeCloseTo(before.zoom, 6);
  expect(panned.scrollY).toBe(240);

  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -240);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await viewAt(page)).zoom).toBeGreaterThan(panned.zoom * 1.5);
  const zoomed = await viewAt(page);
  expect(zoomed.end - zoomed.start).toBeLessThan(panned.end - panned.start);
  // The page itself is never zoomed or scrolled by any of it.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY, Math.round(window.visualViewport!.scale * 100)])).toEqual([0, 0, 100]);
  expect(errors).toEqual([]);
});

test("the button over 904 PA lists Ilrakhan's events of those years; choosing one opens it and leaves the view where it was", async ({ page }) => {
  const errors = await open(page);
  const id = await idOf(page, ACADEMY);
  const g = await groupOf(page, id);
  expect(g.track).toBe("ilrakhan");

  // What the source says: Ilrakhan's events (not its periods) whose date falls in the years the button stands for.
  const source = await page.evaluate(({ start, end, id }) => {
    const view = window.__ft!.view;
    const doc = window.__ft!.getDoc();
    const inDoc = new Set(doc.events.filter((e) => e.track === "ilrakhan" && e.end === undefined && !e.ongoing).map((e) => e.id));
    const year = (day: number) => view.resolved.axisCal.yearOf(Math.floor(day));
    return {
      ids: view.resolved.events.filter((e) => inDoc.has(e.ev.id) && (e.start + e.end + 1) / 2 >= start && (e.start + e.end + 1) / 2 <= end + 1).map((e) => e.ev.id),
      in904: doc.events.filter((e) => e.track === "ilrakhan" && e.end === undefined && !e.ongoing && typeof e.start === "string" && /^904 ?PA$/.test(e.start)).map((e) => e.id),
      years: [year(start), year(end)],
      year904: year(view.resolved.events.find((e) => e.ev.id === id)!.start),
      category: doc.categories!.find((c) => c.id === doc.events.find((e) => e.id === id)!.category)!.name,
    };
  }, { start: g.start, end: g.end, id });
  expect(source.years[0]).toBeLessThanOrEqual(source.year904);
  expect(source.years[1]).toBeGreaterThanOrEqual(source.year904);
  expect(source.in904.length).toBeGreaterThan(1);
  expect(source.in904).toContain(id);
  expect([...g.hidden, ...g.labelled].sort()).toEqual([...source.ids].sort());
  // Everything the source dates to 904 PA in Ilrakhan is among them.
  expect([...g.hidden, ...g.labelled]).toEqual(expect.arrayContaining(source.in904));
  expect(g.hidden).toContain(id);

  // ---- by keyboard ----
  await expect(g.button).toBeVisible();
  await expect(g.button).toHaveText(`+${g.hidden.length} events`);
  await expect(g.button).toHaveAccessibleName(new RegExp(`^${g.hidden.length} more events in Ilrakhan, .*\\d PA$`));
  await expect(g.button).toHaveAttribute("aria-haspopup", "dialog");
  const before = await viewAt(page);
  await g.button.focus();
  await page.keyboard.press("Enter");
  await expect(list(page)).toBeVisible();
  await expect(page.locator("#list-title")).toHaveText(/^Ilrakhan · .*\d PA$/);
  await expect(list(page)).toContainText(`${source.ids.length} events start here`);
  await expect(list(page).locator("h3")).toHaveText([`Without a label on the track (${g.hidden.length})`, `Labelled on the track (${g.labelled.length})`]);
  // Every event of the source, once, in order of time within each half.
  expect(await rowIds(page)).toEqual([...g.hidden, ...g.labelled]);
  expect(new Set(await rowIds(page)).size).toBe(source.ids.length);
  await expect(list(page).locator(".lrow").first()).toBeFocused();
  for (let i = 0; i < g.hidden.indexOf(id); i++) await page.keyboard.press("ArrowDown");
  const row = list(page).locator(`.lrow[data-id="${id}"]`);
  await expect(row).toBeFocused();
  await expect(row.locator(".lname")).toHaveText(ACADEMY);
  await expect(row.locator(".lmeta")).toHaveText(`904 PA · ${source.category}`);
  await page.keyboard.press("Enter");

  expect(await selection(page)).toEqual({ type: "event", id });
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#panel")).toContainText(ACADEMY);
  // Beside a sidebar the list stays open, with the chosen row marked; the event now has its title on the track.
  await expect(list(page)).toBeVisible();
  await expect(list(page).locator('.lrow[aria-current="true"]')).toHaveAttribute("data-id", id);
  expect(await placement(page, id)).toBe("drawn");
  await settle(page);
  const after = await viewAt(page);
  expect(after.start).toBeCloseTo(before.start, 6);
  expect(after.zoom).toBeCloseTo(before.zoom, 6);
  expect(after.scrollY).toBe(before.scrollY);

  // Escape closes the list and gives the focus back to the button; again, it closes the details.
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeHidden();
  await expect(g.button).toBeFocused();
  await expect(page.locator("#dock")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#dock")).toBeHidden();
  expect(await selection(page)).toBeNull();
  await settle(page);
  expect((await viewAt(page)).start).toBeCloseTo(before.start, 6);

  // ---- by mouse ----
  await expect(g.button).toHaveText(`+${g.hidden.length} events`);
  await g.button.click();
  await expect(list(page)).toBeVisible();
  expect(await rowIds(page)).toEqual([...g.hidden, ...g.labelled]);
  await row.click();
  expect(await selection(page)).toEqual({ type: "event", id });
  await expect(page.locator("#panel")).toContainText(ACADEMY);
  await expect(row).toHaveAttribute("aria-current", "true");
  // Pressing the button again closes its list instead of opening it anew.
  await g.button.click();
  await expect(list(page)).toBeHidden();
  await settle(page);
  const again = await viewAt(page);
  expect(again.start).toBeCloseTo(before.start, 6);
  expect(again.zoom).toBeCloseTo(before.zoom, 6);
  // Close details puts the reader back on the timeline, where they were.
  await page.locator("#details-close").click();
  await expect(page.locator("#dock")).toBeHidden();
  await expect(page.locator("#stage canvas[role=application]")).toBeFocused();
  expect(errors).toEqual([]);
});

test("no event is lost by zooming, moving, filtering or asking for more rows", async ({ page }) => {
  const errors = await open(page);
  const total = await page.evaluate(() => window.__ft!.getDoc().events.length);
  const check = async (what: string, shown = total) => {
    await settle(page);
    await frames(page);
    const got = await unaccounted(page);
    expect(got.problems, what).toEqual([]);
    expect(got.shown, what).toBe(shown);
    expect(got.drawn + got.grouped + got.listed + got.collapsed, what).toBe(shown);
    return got;
  };
  const opened = await check("as the page opens");
  expect(opened.buttons).toBeGreaterThan(0);
  expect(opened.grouped).toBeGreaterThan(0);

  await page.locator("#zoom-in").click();
  await page.locator("#zoom-in").click();
  await check("zoomed in");
  await page.locator("#stage canvas[role=application]").focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await check("moved back in time and down the tracks");

  // More rows for the busiest track: more of it is written out, and the rest is still behind its buttons.
  const before = await page.evaluate(() => window.__ft!.view.placed.filter((p) => window.__ft!.view.lanes[p.lane].track === "ilrakhan").length);
  await lane(page, "Ilrakhan").locator(".ft-rows").click();
  await check("with more rows");
  expect(await page.evaluate(() => window.__ft!.view.placed.filter((p) => window.__ft!.view.lanes[p.lane].track === "ilrakhan").length)).toBeGreaterThan(before);

  // The filter: one track alone, then one category off as well.
  await page.locator("#filter").click();
  const panel = page.locator("#filter-panel");
  await panel.getByRole("button", { name: "Show only Ilrakhan" }).click();
  const ilrakhan = await page.evaluate(() => window.__ft!.getDoc().events.filter((e) => e.track === "ilrakhan").length);
  await check("showing Ilrakhan alone", ilrakhan);
  await panel.locator("fieldset").nth(1).locator("input[type=checkbox]").first().uncheck();
  const left = await page.evaluate(() => window.__ft!.view.shownEvents().length);
  expect(left).toBeLessThan(ilrakhan);
  await check("with a category hidden as well", left);
  await expect(page.locator("#filter .w")).toHaveText(`${left} of ${total}`);
  await page.keyboard.press("Escape");

  await page.locator("#log").click();
  await check("on the linear scale", left);
  await page.locator("#fit").click();
  await check("fitted", left);
  await page.locator("#filter").click();
  await panel.getByRole("button", { name: "Show all" }).click();
  await page.keyboard.press("Escape");
  await check("showing everything again, on the linear scale");
  await lane(page, "Behera").locator(".ft-toggle").click();
  const collapsed = await check("with a track collapsed");
  expect(collapsed.collapsed).toBe(await page.evaluate(() => window.__ft!.getDoc().events.filter((e) => e.track === "behera").length));
  expect(errors).toEqual([]);
});

test("a track's “+N periods…” lists the periods not drawn, by category; choosing one draws it and opens it", async ({ page }) => {
  const errors = await open(page);
  const chip = lane(page, "Ilrakhan").locator(".ft-chip");
  const want = await page.evaluate(() => {
    const info = window.__ft!.view.periodsInView("ilrakhan")!;
    return { ids: info.periods.map((r) => r.ev.id), categories: window.__ft!.getDoc().categories!.map((c) => c.name) };
  });
  expect(want.ids.length).toBeGreaterThan(0);
  await expect(chip).toHaveText(`+${want.ids.length} periods…`);
  await chip.click();
  await expect(list(page)).toBeVisible();
  await expect(page.locator("#list-title")).toHaveText("Ilrakhan · periods");
  await expect(list(page)).toContainText(new RegExp(`${want.ids.length} running through .+, not drawn at this zoom`));

  // One heading per category that has any, in the timeline's own order, each saying how many it holds.
  const heads = await list(page).locator("h3").allTextContents();
  const parsed = heads.map((t) => /^(.+) \((\d+)\)$/.exec(t)!);
  expect(parsed.every(Boolean)).toBe(true);
  const order = [...want.categories, "No category"];
  const at = parsed.map((m) => order.indexOf(m[1]));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(new Set(at).size).toBe(at.length);
  expect(parsed.reduce((n, m) => n + Number(m[2]), 0)).toBe(want.ids.length);
  const ids = await rowIds(page);
  expect([...ids].sort()).toEqual([...want.ids].sort());
  // A row says when, and its track is not repeated; the category is the heading it is under.
  await expect(list(page).locator(".lrow .lmeta").first()).toHaveText(/\d/);

  const id = ids[0];
  expect(await placement(page, id)).toBe("periods");
  const name = await list(page).locator(".lrow .lname").first().textContent();
  await list(page).locator(".lrow").first().click();
  expect(await selection(page)).toEqual({ type: "event", id });
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#panel")).toContainText(name!);
  await settle(page);
  // Selected, it is drawn on its track, and in sight.
  expect(await placement(page, id)).toBe("drawn");
  expect((await eventsOnScreen(page)).map((e) => e.id)).toContain(id);
  expect(errors).toEqual([]);
});

test("Search events finds an event that has no label on the track, says when nothing matches, and offers what the filter hides", async ({ page }) => {
  const errors = await open(page);
  const id = await idOf(page, ACADEMY);
  expect(await placement(page, id)).toBe("group");
  const search = page.locator("#search");
  const results = page.locator("#search-panel");
  await search.fill("academy of visdack");
  await expect(results).toBeVisible();
  await expect(results.locator(".lsum")).toHaveText("1 event");
  await expect(results.locator(".lrow .lname")).toHaveText([ACADEMY]);
  await expect(results.locator(".lrow .lmeta")).toHaveText([/^904 PA · Ilrakhan · \S/]);
  // Down goes into the results, Enter chooses.
  await search.press("ArrowDown");
  await expect(results.locator(".lrow").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(results).toBeHidden();
  expect(await selection(page)).toEqual({ type: "event", id });
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#panel")).toContainText(ACADEMY);
  await settle(page);
  expect(await placement(page, id)).toBe("drawn");
  expect((await eventsOnScreen(page)).map((e) => e.id)).toContain(id);

  // Nothing by that name.
  await search.fill("zzqqxx");
  await expect(results.locator(".lempty")).toContainText("No event has “zzqqxx” in its name.");
  await expect(results.locator(".lrow")).toHaveCount(0);
  await expect(results.getByRole("button", { name: "Show all" })).toHaveCount(0);
  // Escape closes the results and keeps what was typed.
  await search.press("Escape");
  await expect(results).toBeHidden();
  await expect(search).toHaveValue("zzqqxx");

  // With its track hidden the event is not found, and the results say why and offer the way out.
  await page.locator("#filter").click();
  await page.locator("#filter-panel label.check", { hasText: "Ilrakhan" }).locator("input").uncheck();
  await page.keyboard.press("Escape");
  await expect(page.locator("#filter")).toHaveAttribute("data-on", "");
  expect(await selection(page)).toBeNull();
  await search.fill("academy of visdack");
  await expect(results.locator(".lempty")).toContainText("1 match is hidden by the filter.");
  await results.getByRole("button", { name: "Show all" }).click();
  await expect(results.locator(".lrow .lname")).toHaveText([ACADEMY]);
  await expect(results.locator(".lrow").first()).toBeFocused();
  await expect(page.locator("#filter")).not.toHaveAttribute("data-on", "");
  await expect(page.locator("#filter .w")).toHaveText("Filter…");
  // Enter in the field takes the first result.
  await search.focus();
  await search.press("Enter");
  expect(await selection(page)).toEqual({ type: "event", id });
  expect(errors).toEqual([]);
});

test("Jump to year moves to a year it can read, and says so under the field when it cannot", async ({ page }) => {
  const errors = await open(page);
  const year = page.locator("#year");
  const error = page.locator("#year-error");
  const before = await viewAt(page);
  await expect(error).toBeHidden();

  await year.fill("the year of the plague");
  await year.press("Enter");
  await expect(error).toBeVisible();
  await expect(error).toHaveText(/^Enter a year, like \d+ PA\.$/);
  await expect(error).toHaveRole("alert");
  await expect(year).toHaveAttribute("aria-invalid", "true");
  await expect(year).toHaveAccessibleDescription(/^Enter a year/);
  await expect(year).toBeFocused();
  await settle(page);
  expect(await viewAt(page)).toEqual(before);
  // Typing clears it.
  await year.pressSequentially("9");
  await expect(error).toBeHidden();
  await expect(year).not.toHaveAttribute("aria-invalid", "true");

  // A year the timeline does not reach.
  await year.fill("5000 PA");
  await page.locator("#jump-go").click();
  await expect(error).toHaveText(/^This timeline runs from .+ to \d+ PA\.$/);
  await settle(page);
  expect(await viewAt(page)).toEqual(before);

  // A year it has: the zoom stays, and the year comes a quarter of the way in from the left.
  await year.fill("904");
  await year.press("Enter");
  await expect(error).toBeHidden();
  await settle(page);
  const after = await viewAt(page);
  expect(after.zoom).toBeCloseTo(before.zoom, 6);
  expect(after.start).not.toBe(before.start);
  const where = await page.evaluate((name) => {
    const view = window.__ft!.view;
    const ev = view.resolved.events.find((e) => e.ev.name === name)!;
    return view.dayToX(ev.start) / view.w;
  }, ACADEMY);
  expect(where).toBeCloseTo(0.25, 2);
  await expect(page.locator("#stage canvas[role=application]")).toBeFocused();
  // As it is written in the timeline, with the calendar's letters, works as well.
  await year.fill("910 PA");
  await year.press("Enter");
  await expect(error).toBeHidden();
  await settle(page);
  expect((await viewAt(page)).start).toBeGreaterThan(after.start);
  expect(errors).toEqual([]);
});

test("a track collapses to its heading and takes more rows, from the keyboard", async ({ page }) => {
  const errors = await open(page);
  const behera = lane(page, "Behera");
  const toggle = behera.locator(".ft-toggle");
  const count = behera.locator(".ft-count");
  await expect(behera).toHaveRole("group");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveAccessibleName("Collapse Behera");
  await expect(count).toBeHidden();
  const tall = await page.evaluate(() => window.__ft!.view.lanes.find((l) => l.track === "behera")!.h);

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveAccessibleName("Expand Behera");
  await expect(toggle).toBeFocused();
  await settle(page);
  const shut = await page.evaluate(() => {
    const view = window.__ft!.view;
    const l = view.lanes.find((q) => q.track === "behera")!;
    const { start, end } = view.visibleDays();
    return { collapsed: view.isCollapsed("behera"), h: l.h, head: l.head, inView: l.events.filter((r) => r.start < end && r.end + 1 > start).length, drawn: view.placed.filter((p) => view.lanes[p.lane].track === "behera").length };
  });
  expect(shut.collapsed).toBe(true);
  expect(shut.drawn).toBe(0);
  expect(shut.h).toBeLessThan(tall);
  expect(shut.h).toBe(shut.head + 2);
  // Collapsed, the heading says how much of the track is in view.
  await expect(count).toHaveText(`${shut.inView} events in view`);
  await expect(behera.locator(".ft-group")).toHaveCount(0);
  await expect(behera.locator(".ft-rows")).toBeHidden();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(count).toBeHidden();
  await settle(page);
  expect(await page.evaluate(() => window.__ft!.view.lanes.find((l) => l.track === "behera")!.h)).toBe(tall);

  // More rows: a toggle button on a track that has something it could show.
  const rows = lane(page, "Ilrakhan").locator(".ft-rows");
  const drawn = () => page.evaluate(() => window.__ft!.view.placed.filter((p) => window.__ft!.view.lanes[p.lane].track === "ilrakhan").length);
  await expect(rows).toHaveText("More rows");
  await expect(rows).toHaveAttribute("aria-pressed", "false");
  const few = await drawn();
  await rows.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toBeFocused();
  expect(await page.evaluate(() => window.__ft!.view.hasMoreRows("ilrakhan"))).toBe(true);
  expect(await drawn()).toBeGreaterThan(few);
  await page.keyboard.press("Space");
  await expect(rows).toHaveAttribute("aria-pressed", "false");
  expect(await drawn()).toBe(few);
  // A track with nothing more to show does not offer it.
  const quiet = await page.evaluate(() => window.__ft!.view.lanes.filter((l) => !l.crowded && !l.rowless.length).map((l) => l.name));
  for (const name of quiet) await expect(lane(page, name).locator(".ft-rows")).toBeHidden();
  expect(errors).toEqual([]);
});

test("a track's name shows that track alone, and again shows them all", async ({ page }) => {
  const errors = await open(page);
  const name = lane(page, "Behera").locator(".ft-name");
  await expect(name).toHaveAttribute("title", "Show only Behera");
  await name.click();
  await expect(page.locator(".ft-lane")).toHaveCount(1);
  await expect(page.locator("#filter")).toHaveAttribute("data-on", "");
  await expect(name).toHaveAttribute("title", "Show all tracks");
  await name.click();
  await expect(page.locator(".ft-lane")).toHaveCount(await page.evaluate(() => window.__ft!.getDoc().tracks!.length));
  await expect(page.locator("#filter")).not.toHaveAttribute("data-on", "");
  expect(errors).toEqual([]);
});

test("About says what the timeline is and how much is in it", async ({ page }) => {
  const errors = await open(page);
  const doc = await page.evaluate(() => {
    const d = window.__ft!.getDoc();
    return { title: d.title, description: d.description ?? "", events: d.events.length, eras: d.eras?.length ?? 0 };
  });
  expect(doc.description.length).toBeGreaterThan(20);
  const about = page.locator("#about");
  await expect(about).toHaveAccessibleName("About this timeline");
  await about.focus();
  await page.keyboard.press("Enter");
  const dialog = page.locator("dialog.about[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toHaveText(doc.title);
  await expect(dialog).toContainText(doc.description);
  await expect(dialog).toContainText(`${doc.events} events, ${doc.eras} eras.`);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.about")).toHaveCount(0);
  await expect(about).toBeFocused();
  // The details never held this: with nothing selected they stay closed.
  await expect(page.locator("#dock")).toBeHidden();
  await about.click();
  await dialog.locator("button[type=submit]", { hasText: "Close" }).click();
  await expect(page.locator("dialog.about")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a link to an event opens on it with its details, and a link to a window, a track or a scale opens on those", async ({ page }) => {
  const errors = await open(page, "./?event=the-academy-of-visdack-is-founded-in-weisch");
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator("#panel")).toContainText(ACADEMY);
  expect(await placement(page, "the-academy-of-visdack-is-founded-in-weisch")).toBe("drawn");

  await page.goto("./?from=910PA&to=919PA&tracks=ilrakhan&scale=linear");
  await settle(page);
  await expect(page.locator("#dock")).toBeHidden();
  await expect(page.locator(".ft-lane")).toHaveCount(1);
  await expect(page.locator("#log")).toHaveAttribute("aria-pressed", "false");
  const shown = await page.evaluate(() => {
    const view = window.__ft!.view;
    const cal = view.resolved.axisCal;
    const { start, end } = view.visibleDays();
    return { from: cal.yearOf(Math.ceil(start)), to: cal.yearOf(Math.floor(end) - 1), scale: view.scaleKind, tracks: view.lanes.map((l) => l.track) };
  });
  expect(shown.scale).toBe("linear");
  expect(shown.tracks).toEqual(["ilrakhan"]);
  expect(shown.to - shown.from).toBeLessThanOrEqual(11);
  expect(errors).toEqual([]);
});

test.describe("embedded", () => {
  const pill = (page: Page) => page.locator("#stage #viewbar");

  test("there is no find bar and no Jump to year: the view bar is a pill in the corner, and the details open on a selection", async ({ page }) => {
    const errors = await open(page, "./?embed=1");
    await expect(page.locator("#findbar")).toBeHidden();
    await expect(page.locator("#search")).toBeHidden();
    await expect(page.locator("#about")).toBeHidden();
    await expect(page.locator("#jump")).toBeHidden();
    await expect(page.locator(".topbar")).toBeHidden();
    await expect(pill(page)).toBeVisible();
    for (const id of ["filter", "zoom-out", "zoom-in", "fit", "log"]) await expect(pill(page).locator(`#${id}`)).toBeVisible();
    await expect(page.locator("#dock")).toBeHidden();

    const [ev] = await eventsOnScreen(page);
    await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
    expect(await selection(page)).toEqual({ type: "event", id: ev.id });
    await expect(page.locator("#dock")).toBeVisible();
    await page.locator("#details-close").click();
    await expect(page.locator("#dock")).toBeHidden();
    expect(await selection(page)).toBeNull();

    // The pill lies over the bottom of the timeline; scrolled all the way down, the last track is clear of it.
    await settle(page);
    const box = await stageBox(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => page.evaluate(() => Math.round(window.__ft!.view.scrollY) === window.__ft!.view.maxScroll && window.__ft!.view.maxScroll > 0)).toBe(true);
    const clear = await page.evaluate(() => {
      const view = window.__ft!.view;
      const last = view.lanes[view.lanes.length - 1];
      const canvas = view.canvas.getBoundingClientRect();
      return { laneBottom: canvas.top + last.y + last.h - Math.round(view.scrollY), pillTop: document.getElementById("viewbar")!.getBoundingClientRect().top };
    });
    expect(clear.laneBottom).toBeLessThanOrEqual(clear.pillTop);
    expect(errors).toEqual([]);
  });

  test("with infobox=0 the details never open", async ({ page }) => {
    const errors = await open(page, "./?embed=1&infobox=0");
    await expect(page.locator("#dock")).toBeHidden();
    const [ev] = await eventsOnScreen(page);
    await page.mouse.click((ev.xa + ev.xb) / 2, ev.y);
    expect(await selection(page)).toEqual({ type: "event", id: ev.id });
    await frames(page);
    await expect(page.locator("#dock")).toBeHidden();
    await page.locator("#stage canvas[role=application]").press("]");
    expect((await selection(page))?.id).not.toBe(ev.id);
    await frames(page);
    await expect(page.locator("#dock")).toBeHidden();
    expect(errors).toEqual([]);
  });
});
