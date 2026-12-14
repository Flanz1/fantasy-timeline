// Page-wide constants several pieces of the app need: storage keys, the element lookup, the address's query, the API.
// Nothing here reads location.hash: the sign-in fragment is taken out of it first thing in main.ts.

export const THEME_STORE = "fantasy-timeline:theme";
/** The accent colour (src/page/accent.ts); index.html's inline script reads it too. */
export const ACCENT_STORE = "fantasy-timeline:accent";
export const INFO_STORE = "fantasy-timeline:infobox";
/** Timeline or Chronicle, as the reader last chose (src/page/chronicle.ts). */
export const VIEW_STORE = "fantasy-timeline:view";
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export const root = document.documentElement;
export const params = new URLSearchParams(location.search);
export const embedded = window.parent !== window || params.get("embed") === "1";

/** The timeline API (worker/). Set with VITE_API at build time; empty means there is none and the page is the demo. */
export const API_URL = ((import.meta.env.VITE_API as string | undefined) ?? "").trim().replace(/\/+$/, "");
/** With an API, timelines are saved to the repository and editing needs a sign-in. Never inside a frame: the page acts for the person signed in. */
export const online = !!API_URL && !embedded;
