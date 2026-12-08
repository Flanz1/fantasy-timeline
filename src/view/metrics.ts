// Layout constants and the one colour helper the view files share.

import { onColour, parseColour } from "../shared/embed-theme";

export const ERA_ROW = 26;
export const AXIS_H = 44;
export const ROW_H = 24;
export const BAR_H = 18;
/** Space at the top of a lane for its name, so the name never sits on an event. */
export const LANE_TOP = 20;
export const LANE_PAD = 3;
export const FOOT = 5;
export const FONT = '12px system-ui, "Segoe UI", sans-serif';
export const FONT_SMALL = '11px system-ui, "Segoe UI", sans-serif';
export const LANE_FONT = `600 ${FONT_SMALL}`;
export const MAX_LABEL = 230;
export const MIN_SPAN_DAYS = 6;

/** Near-black or white, whichever reads better on a data colour. */
export function contrastOn(color: string): string {
  const hex = parseColour(color);
  return hex ? onColour(hex) : "#ffffff";
}