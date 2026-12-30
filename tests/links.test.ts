import { afterEach, describe, expect, it, vi } from "vitest";
import { frameOrigin, themeMessage } from "../src/shared/theme-forward";
import { GLOBE_MAX_YEAR, globeUrl, wikiExcerpt, wikiUrl } from "../src/view/links";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("wikiExcerpt content host", () => {
  const wiki = (contentHost: string) => ({ baseUrl: "https://wiki.example.com", contentHost, siteId: "abc" }) as never;
  it("accepts hosts with and without a port", async () => {
    const fetchMock = vi.fn(async () => new Response("---\n---\nA".padEnd(100, "a"), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    // The parse of the note is not under test (no DOM here).
    vi.stubGlobal("DOMParser", class { parseFromString() { return { querySelectorAll: () => [], body: { querySelectorAll: () => [], textContent: "" } }; } });
    // Distinct refs: the excerpt cache is keyed by address.
    await wikiExcerpt(wiki("publish.example.com"), "N1");
    await wikiExcerpt(wiki("localhost:8080"), "N2");
    await wikiExcerpt(wiki("a-b.example.com:443"), "N3");
    const urls = (fetchMock.mock.calls as unknown as [string][]).map((c) => c[0]);
    expect(urls).toEqual([
      "https://publish.example.com/access/abc/N1.md",
      "https://localhost:8080/access/abc/N2.md",
      "https://a-b.example.com/access/abc/N3.md",
    ]);
  });
  it("rejects anything that is not a bare host", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const h of ["a.com:x", "a.com:", "a.com/path", "a.com#f", "u@a.com", "a.com:80:80", "a b.com", ""]) {
      expect(await wikiExcerpt(wiki(h), "N")).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Quartz wiki", () => {
  const wiki = { type: "quartz", baseUrl: "https://wiki.example.com/" } as const;
  it("links to the lower-cased slug, '&' as '-and-' and spaces as '-'", () => {
    expect(wikiUrl(wiki, "Cities, Locations & Wonders/Cities/Bykmåli Cities/Alsebyn")).toBe(
      "https://wiki.example.com/cities%2C-locations--and--wonders/cities/bykm%C3%A5li-cities/alsebyn",
    );
    expect(wikiUrl(wiki, "Politics/Wars and Conflicts/Eight Years War#The War")).toBe(
      "https://wiki.example.com/politics/wars-and-conflicts/eight-years-war#the-war",
    );
  });
  it("links a folder note to the folder's index page", () => {
    expect(wikiUrl(wiki, "The World/Behera/Behera")).toBe("https://wiki.example.com/the-world/behera/");
    expect(wikiUrl(wiki, "The World/Behera/index")).toBe("https://wiki.example.com/the-world/behera/");
    expect(wikiUrl(wiki, "Behera")).toBe("https://wiki.example.com/behera");
  });
  it("drops '?' and writes '%' as '-percent'", () => {
    expect(wikiUrl(wiki, "A/Why? 100% Sure")).toBe("https://wiki.example.com/a/why-100-percent-sure");
  });
  it("leaves Obsidian Publish links as they were", () => {
    const pub = { type: "obsidian-publish", baseUrl: "https://wiki.example.com" } as const;
    expect(wikiUrl(pub, "Politics/Eight Years War#The War")).toBe("https://wiki.example.com/Politics/Eight+Years+War#The+War");
  });
  it("never links outside http(s)", () => {
    expect(wikiUrl({ type: "quartz", baseUrl: "javascript:alert(1)" }, "A")).toBeNull();
  });
  it("reads the excerpt from the page itself, without the heading", async () => {
    const fetchMock = vi.fn(async () => new Response("<html></html>", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("DOMParser", class { parseFromString() { return { querySelector: () => null }; } });
    expect(await wikiExcerpt(wiki, "Q/Some Note#Part")).toBeNull();
    expect((fetchMock.mock.calls as unknown as [string][])[0][0]).toBe("https://wiki.example.com/q/some-note");
  });
});

describe("globeUrl year", () => {
  const cal = { yearOf: () => 0, yearNumber: () => ({ n: 0, side: "after" }) };
  function make(year: number | undefined, computed = 5, side = "after", baseUrl = "https://globe.example.com/v/x/") {
    cal.yearNumber = () => ({ n: computed, side });
    const r = { doc: { integrations: { globe: { baseUrl, params: { a: "1" } } } }, set: { cals: new Map(), defaultCal: cal } };
    const e = { start: 0, ev: { globe: { region: "r1", ...(year === undefined ? {} : { year }) } } };
    return new URL(globeUrl(r as never, e as never)!);
  }
  it("sends the year inside the limit", () => {
    expect(make(undefined).searchParams.get("year")).toBe("5");
    expect(make(GLOBE_MAX_YEAR).searchParams.get("year")).toBe("1000000");
    expect(make(-GLOBE_MAX_YEAR).searchParams.get("year")).toBe("-1000000");
    expect(make(undefined, GLOBE_MAX_YEAR).searchParams.get("year")).toBe("1000000");
  });
  it("leaves the year out beyond the limit, computed or explicit", () => {
    expect(make(GLOBE_MAX_YEAR + 1).searchParams.has("year")).toBe(false);
    expect(make(-GLOBE_MAX_YEAR - 1).searchParams.has("year")).toBe(false);
    expect(make(undefined, GLOBE_MAX_YEAR + 1).searchParams.has("year")).toBe(false);
    const u = make(GLOBE_MAX_YEAR + 1);
    expect(u.searchParams.get("region")).toBe("r1");
    expect(u.searchParams.get("a")).toBe("1");
    expect(make(GLOBE_MAX_YEAR + 1, 5, "after", "https://globe.example.com/v/x/?year=7").searchParams.has("year")).toBe(false);
  });
  it("applies the limit to computed years before the epoch", () => {
    expect(make(undefined, GLOBE_MAX_YEAR, "before").searchParams.get("year")).toBe("-1000000");
    expect(make(undefined, GLOBE_MAX_YEAR + 1, "before").searchParams.has("year")).toBe(false);
  });
  it("uses astronomical numbering only when the calendar has no year zero", () => {
    const astro = (zeroYear: boolean) => {
      const c = { zeroYear, yearOf: () => -1, yearNumber: () => ({ n: 1, side: "before" as const }) };
      const r = { doc: { integrations: { globe: { baseUrl: "https://globe.example.com/v/x/", year: { before: "astronomical" } } } }, set: { cals: new Map(), defaultCal: c } };
      const e = { start: 0, ev: { globe: { region: "r1" } } };
      return new URL(globeUrl(r as never, e as never)!).searchParams.get("year");
    };
    expect(astro(false)).toBe("0");
    expect(astro(true)).toBe("-1");
  });
});

describe("theme forwarding", () => {
  it("builds a wge-theme message from valid parts only", () => {
    expect(themeMessage("dark", { bg: "#112233", on: "rgb(255, 0, 0)", accent: "red" })).toEqual({ type: "wge-theme", theme: "dark", panel: "#112233", text: "#ff0000" });
    expect(themeMessage("auto", {})).toEqual({ type: "wge-theme" });
    expect(themeMessage(undefined, { accent: "#abc" })).toEqual({ type: "wge-theme", accent: "#aabbcc" });
  });
  it("takes the origin from the frame's own address, never a wildcard", () => {
    expect(frameOrigin("https://editor.garmeley.com/v/slot/?year=5")).toBe("https://editor.garmeley.com");
    expect(frameOrigin("http://localhost:5173/x")).toBe("http://localhost:5173");
    expect(frameOrigin("javascript:alert(1)")).toBeNull();
    expect(frameOrigin("data:text/html,x")).toBeNull();
    expect(frameOrigin("not a url")).toBeNull();
    expect(frameOrigin("")).toBeNull();
    expect(frameOrigin("about:blank")).toBeNull();
  });
});
