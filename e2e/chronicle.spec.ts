import { expect, test, type Page } from "@playwright/test";
import { frames, open, settle } from "./helpers";

// The Chronicle: the timeline's events as a list to read, a section a year, in place of the timeline. The switch in
// the find bar, what the two share (the filter, the selected event, the place in time), the row that opens with the
// details, the keyboard, Jump to year, search, "N periods under way…", and what a page opens as. The demo build; a
// 1440 x 900 window with a mouse and a keyboard, then a phone. Nothing here names an event: the demo timeline is
// rewritten from the wiki, so the tests find who they are about in the page.

const pane = (page: Page) => page.locator("#chronicle");
const stage = (page: Page) => page.locator("#stage");
const rows = (page: Page) => pane(page).locator(".fc-row");
const openItem = (page: Page) => pane(page).locator(".fc-item.open");
const selection = (page: Page) => page.evaluate(() => window.__ft!.view.selection);
const pressed = (page: Page, id: string) => page.locator(`#view-${id}`).getAttribute("aria-pressed");
/** Opens another address (or the same one again) and waits for the page to have started: before that, the markup alone would pass for the timeline. */
const go = async (page: Page, path?: string) => {
  if (path === undefined) await page.reload();
  else await page.goto(path);
  await settle(page);
};
const toChronicle = async (page: Page) => {
  await page.locator("#view-chronicle").click();
  await expect(pane(page)).toBeVisible();
};
const toTimeline = async (page: Page) => {
  await page.locator("#view-timeline").click();
  await expect(stage(page)).toBeVisible();
  await settle(page);
};

/** The year whose section is at the top of the list, as the page counts years, and what its heading says. */
const topYear = (page: Page) =>
  page.evaluate(() => {
    const list = document.getElementById("chronicle")!;
    const edge = list.getBoundingClientRect().top + 40;
    const at = [...list.querySelectorAll<HTMLElement>(".fc-year")].find((s) => s.getBoundingClientRect().bottom > edge);
    return at ? { year: Number(at.dataset.year), label: at.querySelector(".fc-yh")!.firstChild!.textContent!.trim() } : null;
  });

/** How much of an element is inside the list's own box, top to bottom. */
const inSight = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const list = document.getElementById("chronicle")!.getBoundingClientRect();
    const el = document.querySelector(sel)?.getBoundingClientRect();
    return !!el && el.top >= list.top - 1 && el.top < list.bottom;
  }, selector);

/** The rows wholly in sight, top to bottom: their ids and where they are. */
const rowsInSight = (page: Page) =>
  page.evaluate(() => {
    const list = document.getElementById("chronicle")!;
    const box = list.getBoundingClientRect();
    return [...list.querySelectorAll<HTMLElement>(".fc-item")]
      .map((li) => ({ id: li.dataset.id!, top: li.getBoundingClientRect().top, bottom: li.getBoundingClientRect().bottom }))
      .filter((r) => r.top >= box.top + 60 && r.bottom <= box.bottom - 8);
  });

test("the switch shows the same events as a list, a section a year, and gives the timeline back as it was", async ({ page }) => {
  const errors = await open(page);
  // A wide page opens on the Timeline.
  expect(await pressed(page, "timeline")).toBe("true");
  expect(await pressed(page, "chronicle")).toBe("false");
  await expect(pane(page)).toBeHidden();
  const before = await page.evaluate(() => {
    const view = window.__ft!.view;
    const cal = view.resolved.axisCal;
    return { days: view.visibleDays(), left: cal.yearOf(view.visibleDays().start), w: view.w, shown: view.shownEvents().map((e) => e.ev.id) };
  });

  await toChronicle(page);
  expect(await pressed(page, "chronicle")).toBe("true");
  expect(await pressed(page, "timeline")).toBe("false");
  // The timeline is still there, unseen and out of reach; nothing of the view bar that zooms it is offered.
  await expect(stage(page)).toBeHidden();
  expect(await stage(page).evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  for (const id of ["zoom-out", "zoom-in", "fit", "log"]) await expect(page.locator(`#${id}`)).toBeHidden();
  await expect(page.locator("#year")).toBeVisible();
  await expect(page.locator("#under")).toBeVisible();
  await expect(page.locator("#dock")).toBeHidden();

  // Every event the timeline shows has one row, and the years run forward.
  const listed = await pane(page).locator(".fc-item").evaluateAll((items) => items.map((li) => (li as HTMLElement).dataset.id!));
  expect(listed.length).toBe(before.shown.length);
  expect([...listed].sort()).toEqual([...before.shown].sort());
  expect(new Set(listed).size).toBe(listed.length);
  const years = await pane(page).locator(".fc-year").evaluateAll((s) => s.map((el) => Number((el as HTMLElement).dataset.year)));
  expect(years.length).toBeGreaterThan(1);
  expect(years.every((y, i) => i === 0 || y > years[i - 1])).toBe(true);
  // What a section's heading counts is what it lists.
  const counted = await pane(page).locator(".fc-year").evaluateAll((s) =>
    s.slice(0, 200).every((el) => {
      const said = [...el.querySelectorAll(".fc-yh small")].reduce((n, small) => n + Number(/^[\d,]+/.exec(small.textContent!)![0].replace(/,/g, "")), 0);
      return said === el.querySelectorAll(".fc-item").length;
    }),
  );
  expect(counted).toBe(true);
  // It opens where the timeline was: at the first years in its window.
  const top = (await topYear(page))!;
  expect(top.year).toBeGreaterThanOrEqual(before.left);
  expect(top.year).toBeLessThanOrEqual(before.left + 3);
  // Nothing scrolls sideways.
  expect(await pane(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

  // Back, having gone nowhere: the timeline is exactly where it was.
  await toTimeline(page);
  await expect(pane(page)).toBeHidden();
  await expect(pane(page).locator(".fc-item")).toHaveCount(0);
  expect(await stage(page).evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(page.locator("#fit")).toBeVisible();
  await expect(page.locator("#under")).toBeHidden();
  const after = await page.evaluate(() => ({ days: window.__ft!.view.visibleDays(), w: window.__ft!.view.w }));
  expect(after.w).toBe(before.w);
  expect(after.days.start).toBeCloseTo(before.days.start, 3);
  expect(after.days.end).toBeCloseTo(before.days.end, 3);
  expect(errors).toEqual([]);
});

test("a row opens in place with the details, one at a time, and the timeline shows the same event", async ({ page }) => {
  const errors = await open(page);
  await toChronicle(page);
  const [first, , , second] = await rowsInSight(page);
  expect(second).toBeTruthy();
  const row = (id: string) => pane(page).locator(`.fc-item[data-id="${id}"] > .fc-row`);

  await row(first.id).click();
  await expect(row(first.id)).toHaveAttribute("aria-expanded", "true");
  await expect(openItem(page)).toHaveCount(1);
  await expect(openItem(page)).toHaveAttribute("data-id", first.id);
  expect(await selection(page)).toEqual({ type: "event", id: first.id });
  // The details are in the row: no sidebar beside a list.
  await expect(page.locator("#dock")).toBeHidden();
  await expect(openItem(page).locator(".fc-more .info-date")).toBeVisible();
  await expect(openItem(page).getByRole("button", { name: "Show on timeline" })).toBeVisible();
  // The name is said once, by the row.
  await expect(openItem(page).locator(".fc-more h2")).toHaveCount(0);

  // Another row: the first closes, and what was pressed stays under the pointer.
  const was = (await row(second.id).boundingBox())!;
  await row(second.id).click();
  await expect(openItem(page)).toHaveCount(1);
  await expect(openItem(page)).toHaveAttribute("data-id", second.id);
  await expect(row(first.id)).toHaveAttribute("aria-expanded", "false");
  await expect(pane(page).locator(".fc-more")).toHaveCount(1);
  expect(Math.abs((await row(second.id).boundingBox())!.y - was.y)).toBeLessThanOrEqual(1);
  // Pressed again, it closes.
  await row(second.id).click();
  await expect(openItem(page)).toHaveCount(0);
  expect(await selection(page)).toBeNull();

  // Show on timeline: the same event, selected and in sight, with the details beside it. The button goes with the
  // list, and the focus goes to the timeline.
  await row(second.id).click();
  await openItem(page).getByRole("button", { name: "Show on timeline" }).focus();
  await page.keyboard.press("Enter");
  await expect(stage(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  expect(await page.evaluate(() => document.activeElement === window.__ft!.view.canvas)).toBe(true);
  expect(await pressed(page, "timeline")).toBe("true");
  expect(await selection(page)).toEqual({ type: "event", id: second.id });
  await expect(page.locator("#dock")).toBeVisible();
  const name = await page.evaluate((id) => window.__ft!.getDoc().events.find((e) => e.id === id)!.name, second.id);
  await expect(page.locator("#panel h2")).toHaveText(name);
  await settle(page);
  const where = await page.evaluate((id) => {
    const view = window.__ft!.view;
    const e = view.resolved.events.find((r) => r.ev.id === id)!;
    return { a: view.dayToX(e.start), b: view.dayToX(e.end + 1), w: view.w };
  }, second.id);
  expect(where.b).toBeGreaterThan(0);
  expect(where.a).toBeLessThan(where.w);

  // And back: its row is open, and in sight.
  await toChronicle(page);
  await expect(openItem(page)).toHaveAttribute("data-id", second.id);
  expect(await inSight(page, `.fc-item[data-id="${second.id}"]`)).toBe(true);
  await expect(page.locator("#dock")).toBeHidden();
  expect(errors).toEqual([]);
});

test("the list is one Tab stop: the arrow keys move through its rows, Enter opens one, [ and ] step, Escape closes", async ({ page }) => {
  const errors = await open(page);
  await toChronicle(page);
  const focused = () => page.evaluate(() => (document.activeElement?.parentElement as HTMLElement | null)?.dataset.id ?? null);
  const stops = pane(page).locator('.fc-row[tabindex="0"]');
  await expect(stops).toHaveCount(1);
  // The stop is a row in sight, so Tab does not jump the list somewhere else.
  const start = await stops.evaluate((el) => (el.parentElement as HTMLElement).dataset.id!);
  expect(await inSight(page, `.fc-item[data-id="${start}"]`)).toBe(true);
  const ids = await pane(page).locator(".fc-item").evaluateAll((items) => items.map((li) => (li as HTMLElement).dataset.id!));
  const at = ids.indexOf(start);

  await stops.focus();
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toBe(ids[at + 1]);
  await expect(stops).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  expect(await focused()).toBe(ids[at + 1]);
  // Moving the focus opens nothing.
  await expect(openItem(page)).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(openItem(page)).toHaveAttribute("data-id", ids[at + 1]);
  await page.keyboard.press("]");
  await expect(openItem(page)).toHaveAttribute("data-id", ids[at + 2]);
  expect(await focused()).toBe(ids[at + 2]);
  await page.keyboard.press("[");
  await page.keyboard.press("[");
  await expect(openItem(page)).toHaveAttribute("data-id", ids[at]);
  expect(await selection(page)).toEqual({ type: "event", id: ids[at] });
  // AltGr (Ctrl+Alt) and Option (Alt) also type [ and ] on European keyboards.
  await page.locator(`.fc-item[data-id="${ids[at]}"] > .fc-row`).dispatchEvent("keydown", { key: "]", altKey: true, ctrlKey: true, bubbles: true });
  await expect(openItem(page)).toHaveAttribute("data-id", ids[at + 1]);
  await page.locator(`.fc-item[data-id="${ids[at + 1]}"] > .fc-row`).dispatchEvent("keydown", { key: "[", altKey: true, bubbles: true });
  await expect(openItem(page)).toHaveAttribute("data-id", ids[at]);

  // Escape closes the open row, from inside its details too, and the focus is on the row.
  await openItem(page).getByRole("button", { name: "Show on timeline" }).focus();
  await page.keyboard.press("Escape");
  await expect(openItem(page)).toHaveCount(0);
  expect(await selection(page)).toBeNull();
  expect(await focused()).toBe(ids[at]);
  await expect(pane(page)).toBeVisible();

  // The ends of the list.
  await page.keyboard.press("End");
  expect(await focused()).toBe(ids[ids.length - 1]);
  expect(await inSight(page, `.fc-item[data-id="${ids[ids.length - 1]}"]`)).toBe(true);
  await page.keyboard.press("Home");
  expect(await focused()).toBe(ids[0]);
  expect(await inSight(page, `.fc-item[data-id="${ids[0]}"]`)).toBe(true);
  expect(errors).toEqual([]);
});

test("Jump to year, Search events and the filter work on the list", async ({ page }) => {
  const errors = await open(page);
  await toChronicle(page);
  const sections = await pane(page).locator(".fc-year").evaluateAll((s) =>
    s.map((el) => ({ year: Number((el as HTMLElement).dataset.year), label: el.querySelector(".fc-yh")!.firstChild!.textContent!.trim() })),
  );
  const top = (await topYear(page))!;

  // Jump to year scrolls the list there, and the heading of the year has the focus.
  const far = sections[Math.floor(sections.length * 0.6)];
  expect(far.year).not.toBe(top.year);
  await page.locator("#year").fill(far.label);
  await page.locator("#year").press("Enter");
  await expect.poll(async () => (await topYear(page))?.year).toBe(far.year);
  expect(await page.evaluate(() => document.activeElement?.className)).toBe("fc-yh");
  await expect(page.locator("#year-error")).toBeHidden();
  // A year that cannot be read is said under the field, and the list stays.
  await page.locator("#year").fill("no such year");
  await page.locator("#year").press("Enter");
  await expect(page.locator("#year-error")).toBeVisible();
  expect((await topYear(page))?.year).toBe(far.year);

  // Search: choosing a result opens its row.
  const hit = await page.evaluate(() => {
    const names = window.__ft!.getDoc().events.map((e) => e.name.toLowerCase());
    const e = window.__ft!.getDoc().events.find((q) => q.name.length > 12 && names.filter((n) => n.includes(q.name.toLowerCase())).length === 1)!;
    return { id: e.id, name: e.name };
  });
  await page.locator("#search").fill(hit.name);
  await page.locator(`#search-panel .lrow[data-id="${hit.id}"]`).click();
  await expect(openItem(page)).toHaveAttribute("data-id", hit.id);
  expect(await inSight(page, `.fc-item[data-id="${hit.id}"]`)).toBe(true);
  expect(await selection(page)).toEqual({ type: "event", id: hit.id });
  // The focus is on that row, so Escape closes it.
  expect(await page.evaluate(() => (document.activeElement?.parentElement as HTMLElement | null)?.dataset.id ?? null)).toBe(hit.id);
  await page.keyboard.press("Escape");
  await expect(openItem(page)).toHaveCount(0);
  await page.locator("#search").fill("");

  // The filter: the list holds what the timeline would show, and says how much of it that is.
  const all = await rows(page).count();
  const track = await page.evaluate(() => {
    const doc = window.__ft!.getDoc();
    const n = (id: string) => doc.events.filter((e) => e.track === id).length;
    return [...(doc.tracks ?? [])].sort((a, b) => n(a.id) - n(b.id)).find((t) => n(t.id) > 0)!.id;
  });
  // With the focus in the list, part of the way down it: the list is built again there, and the focus is on a row
  // that is in sight, not back at the start.
  await pane(page).locator('.fc-row[tabindex="0"]').focus();
  const before = (await topYear(page))!.year;
  await page.evaluate((id) => window.__ft!.view.focusTrack(id), track);
  const left = await page.evaluate(() => window.__ft!.view.shownEvents().length);
  expect(left).toBeLessThan(all);
  await expect(rows(page)).toHaveCount(left);
  expect((await topYear(page))!.year).toBeGreaterThanOrEqual(before);
  const kept = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const list = document.getElementById("chronicle")!.getBoundingClientRect();
    return { row: el.classList.contains("fc-row"), stop: el.tabIndex, inSight: el.getBoundingClientRect().top >= list.top - 1 && el.getBoundingClientRect().top < list.bottom };
  });
  expect(kept).toEqual({ row: true, stop: 0, inSight: true });
  await expect(pane(page).locator(".fc-top")).toContainText(" of ");
  const tracks = await pane(page).locator(".fc-item").evaluateAll(
    (items, id) => items.every((li) => window.__ft!.getDoc().events.find((e) => e.id === (li as HTMLElement).dataset.id)!.track === id),
    track,
  );
  expect(tracks).toBe(true);
  // The same filter is on the timeline, and comes back off for both.
  await toTimeline(page);
  expect(await page.evaluate(() => window.__ft!.view.shownEvents().length)).toBe(left);
  await page.evaluate((id) => window.__ft!.view.focusTrack(id), track);
  await toChronicle(page);
  await expect(rows(page)).toHaveCount(all);
  // A filter that leaves nothing says so, and Show all brings the list back with the focus still in it.
  await page.evaluate(() => window.__ft!.view.setFilter({ tracks: new Set(window.__ft!.view.trackKeys), categories: new Set() }));
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("#under")).toBeHidden();
  await pane(page).getByRole("button", { name: "Show all" }).focus();
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(all);
  expect(await page.evaluate(() => document.activeElement?.classList.contains("fc-row"))).toBe(true);

  // Having read on to another year, with nothing selected: the timeline comes back with that year a quarter of the
  // way in, at the zoom it had.
  const span = await page.evaluate(() => window.__ft!.view.visibleDays());
  await page.locator("#year").fill(far.label);
  await page.locator("#year").press("Enter");
  await expect.poll(async () => (await topYear(page))?.year).toBe(far.year);
  await toTimeline(page);
  const at = await page.evaluate((year) => {
    const view = window.__ft!.view;
    return { x: view.dayToX(view.resolved.axisCal.yearStart(year)) / view.w, days: view.visibleDays() };
  }, far.year);
  expect(at.x).toBeCloseTo(0.25, 2);
  expect(at.days.start).not.toBeCloseTo(span.start, 0);
  expect(errors).toEqual([]);
});

test("the periods under way in the year at the top are a list of their own; choosing one goes to its row", async ({ page }) => {
  const errors = await open(page);
  await toChronicle(page);
  const chip = page.locator("#under");
  const list = page.locator("#list-panel");
  const top = (await topYear(page))!;
  await expect(chip).toHaveAccessibleName(new RegExp(`^[\\d,]+ periods? under way in ${top.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}…$`));
  const said = Number(/^[\d,]+/.exec((await chip.getAttribute("aria-label"))!)![0].replace(/,/g, ""));
  // Counted again from the timeline itself: what began before that year and has not ended before it.
  const counted = await page.evaluate((year) => {
    const view = window.__ft!.view;
    const cal = view.resolved.axisCal;
    return view.shownEvents().filter((e) => (!e.point || e.ev.ongoing) && cal.yearOf(e.start) < year && (e.ev.ongoing || cal.yearOf(e.end) >= year)).length;
  }, top.year);
  expect(said).toBe(counted);
  expect(said).toBeGreaterThan(0);

  await chip.click();
  await expect(list).toBeVisible();
  await expect(list.locator("#list-title")).toHaveText(`Under way in ${top.label}`);
  await expect(list.locator(".lrow")).toHaveCount(said);
  // Pressing the button again closes the list.
  await chip.click();
  await expect(list).toBeHidden();
  await chip.click();
  await expect(list).toBeVisible();

  // Choosing one: the list closes, and the row of that period is open, in the year it began.
  const id = (await list.locator(".lrow").last().getAttribute("data-id"))!;
  await list.locator(".lrow").last().click();
  await expect(list).toBeHidden();
  await expect(openItem(page)).toHaveAttribute("data-id", id);
  expect(await inSight(page, `.fc-item[data-id="${id}"]`)).toBe(true);
  expect(await openItem(page).evaluate((li) => Number((li.closest(".fc-year") as HTMLElement).dataset.year))).toBeLessThan(top.year);
  expect(await page.evaluate(() => (document.activeElement?.parentElement as HTMLElement | null)?.dataset.id ?? null)).toBe(id);
  // The button follows the year at the top.
  await expect(chip).not.toHaveAccessibleName(new RegExp(`in ${top.label}…$`));
  expect(errors).toEqual([]);
});

test("the choice is kept, a link can say which, and an embed and edit mode are always the timeline", async ({ page }) => {
  const errors = await open(page);
  await toChronicle(page);
  // Editing is the timeline's: the switch goes, and comes back with the Chronicle after Done.
  await page.locator("#edit").click();
  await expect(stage(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("#view-switch")).toBeHidden();
  await expect(page.locator("#dock")).toBeVisible();
  await page.locator("#edit").click();
  await expect(pane(page)).toBeVisible();
  await expect(page.locator("#view-switch")).toBeVisible();

  // Opened again, the page is as the reader left it; a link that says which wins, and changes nothing that is kept.
  await go(page);
  await expect(pane(page)).toBeVisible();
  expect(await pressed(page, "chronicle")).toBe("true");
  await go(page, "./?view=timeline");
  await expect(stage(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  await go(page, "./");
  await expect(pane(page)).toBeVisible();
  await toTimeline(page);
  await go(page);
  await expect(stage(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  await go(page, "./?view=chronicle");
  await expect(pane(page)).toBeVisible();

  // A link to a range of the timeline, for a reader who chose the Chronicle: the list opens on the start of the range.
  const from = await pane(page).locator(".fc-year").evaluateAll((s) => {
    const all = s.map((el) => ({ year: Number((el as HTMLElement).dataset.year), label: el.querySelector(".fc-yh")!.firstChild!.textContent!.trim() }));
    const last = all[all.length - 1];
    // A year the timeline writes as a plain number, well before the range the page opens on by itself.
    const plain = all.filter((y) => /^\d+ [A-Za-z]+$/.test(y.label) && y.label.split(" ")[1] === last.label.split(" ")[1] && y.year < last.year - 200);
    return plain[Math.floor(plain.length / 2)];
  });
  const [n, letters] = from.label.split(" ");
  await go(page, `./?view=chronicle&from=${n}${letters}&to=${Number(n) + 20}${letters}`);
  await expect(pane(page)).toBeVisible();
  expect((await topYear(page))?.year).toBe(from.year);
  // With a filter in the link too, the list still opens there, on what the filter leaves.
  const some = await page.evaluate(() => window.__ft!.getDoc().tracks![0].id);
  await go(page, `./?view=chronicle&tracks=${some}&from=${n}${letters}&to=${Number(n) + 20}${letters}`);
  expect(await rows(page).count()).toBe(await page.evaluate(() => window.__ft!.view.shownEvents().length));
  expect((await topYear(page))?.year).toBeGreaterThanOrEqual(from.year);
  expect((await topYear(page))?.year).toBeLessThan(from.year + 200);

  // A link to an event opens its row, wherever in the list it is: the very first row too, which is in sight before
  // the list has been taken anywhere.
  const ends = await pane(page).locator(".fc-item").evaluateAll((items) => [items[0], items[items.length - 1]].map((li) => (li as HTMLElement).dataset.id!));
  for (const id of ends) {
    await go(page, `./?view=chronicle&event=${id}`);
    await expect(openItem(page)).toHaveAttribute("data-id", id);
    await settle(page);
    await frames(page);
    expect(await inSight(page, `.fc-item[data-id="${id}"]`), id).toBe(true);
    expect(await selection(page)).toEqual({ type: "event", id });
  }

  // Embedded, there is no Chronicle, whatever the link says.
  await go(page, "./?embed=1&view=chronicle");
  await expect(stage(page)).toBeVisible();
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("#view-switch")).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("the page opens on the Chronicle, which fits the screen; a link to a place on the timeline opens the timeline", async ({ page }) => {
    const errors = await open(page);
    await expect(pane(page)).toBeVisible();
    await expect(stage(page)).toBeHidden();
    expect(await pressed(page, "chronicle")).toBe("true");
    // It opens on the range the timeline itself opens on.
    const own = await page.evaluate(() => window.__ft!.view.resolved.axisCal.yearOf(window.__ft!.view.visibleDays().start));
    const top = (await topYear(page))!;
    expect(top.year).toBeGreaterThanOrEqual(own);
    expect(top.year).toBeLessThanOrEqual(own + 3);

    // Nothing reaches past the edge: the page, the list, the bars and every control in them.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    expect(await pane(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("#findbar button, #findbar input, #viewbar button, #viewbar input")]
        .filter((el) => el.getClientRects().length > 0 && (el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > window.innerWidth + 0.5))
        .map((el) => el.id),
    );
    expect(cut).toEqual([]);
    // The switch and the rows are big enough for a finger.
    for (const id of ["view-timeline", "view-chronicle"]) {
      const box = (await page.locator(`#${id}`).boundingBox())!;
      expect(box.width, id).toBeGreaterThanOrEqual(44);
      expect(box.height, id).toBeGreaterThanOrEqual(42);
    }
    const small = await rows(page).evaluateAll((list) => list.slice(0, 60).filter((r) => r.getBoundingClientRect().height < 44).length);
    expect(small).toBe(0);
    // The year stays at the top while its rows scroll under it.
    const heading = await pane(page).evaluate((el) => {
      el.scrollTop += 90;
      const edge = el.getBoundingClientRect().top;
      const at = [...el.querySelectorAll<HTMLElement>(".fc-year")].find((s) => s.getBoundingClientRect().bottom > edge + 40)!;
      return Math.round(at.querySelector(".fc-yh")!.getBoundingClientRect().top - edge);
    });
    expect(heading).toBe(0);

    // A row opens under the finger, with no sheet.
    const [, target] = await rowsInSight(page);
    await pane(page).locator(`.fc-item[data-id="${target.id}"] > .fc-row`).tap();
    await expect(openItem(page)).toHaveAttribute("data-id", target.id);
    await expect(page.locator("#dock")).toBeHidden();
    // "N under way…" opens as a sheet along the bottom.
    await page.locator("#under").tap();
    await expect(page.locator("#list-panel")).toBeVisible();
    const sheet = (await page.locator("#list-panel").boundingBox())!;
    expect(Math.round(sheet.x)).toBe(0);
    expect(Math.round(sheet.width)).toBe(375);
    await page.keyboard.press("Escape");
    await expect(page.locator("#list-panel")).toBeHidden();

    // Links to a place on the timeline open the timeline, as they always have.
    await go(page, `./?event=${target.id}`);
    await expect(stage(page)).toBeVisible();
    await expect(pane(page)).toBeHidden();
    expect(await selection(page)).toEqual({ type: "event", id: target.id });
    await go(page, "./?scale=linear");
    await expect(stage(page)).toBeVisible();
    await go(page, "./?view=timeline");
    await expect(stage(page)).toBeVisible();
    await expect(pane(page)).toBeHidden();
    expect(errors).toEqual([]);
  });
});
