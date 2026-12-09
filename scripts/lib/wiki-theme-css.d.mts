/** Types for wiki-theme-css.mjs (the timeline's generated stylesheet of the embed's default colours). */
import type { Theme } from "./wiki-theme.mjs";

export function renderCss(theme: Theme, source: { repo: string; path: string; commit: string }): string;
export function parseCss(text: string): Theme | null;
