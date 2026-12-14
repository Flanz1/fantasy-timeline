// Layout constants and the one colour helper the view files share.

import { onColour, parseColour } from "../shared/embed-theme";

export const ERA_ROW = 26;
export const AXIS_H = 44;

const FACE = 'system-ui, "Segoe UI", sans-serif';
/** Period names and era names. */
export const FONT = `13px ${FACE}`;
/** Dates on a period, the small axis labels. */
export const FONT_SMALL = `12px ${FACE}`;
/** Event titles. */
export const FONT_EVENT = `14px ${FACE}`;
/** The "+N events" buttons; src/css/app.css sets the same font on `.ft-group`. */
export const FONT_GROUP = `500 12px ${FACE}`;
export const bold = (font: string): string => `600 ${font}`;

/** Row and heading heights. Touch screens get taller rows, so a finger finds one. */
export interface RowMetrics {
  event: number;
  period: number;
  /** Height of a period's bar inside its row. */
  bar: number;
  /** The row of "+N events" buttons under a lane's events. */
  overflow: number;
  /** The heading of a lane: its name and controls. */
  head: number;
}
export const ROWS: RowMetrics = { event: 26, period: 26, bar: 22, overflow: 32, head: 36 };
export const ROWS_COARSE: RowMetrics = { event: 36, period: 34, bar: 30, overflow: 46, head: 46 };

/** Space under the last row of a lane. */
export const LANE_PAD = 8;
/** Space between a lane's periods and its events. */
export const PERIOD_GAP = 4;
/** The top of a lane with no name and nothing to put in a heading. */
export const HEAD_BARE = 10;

/** Diameter of an event's dot. */
export const DOT = 10;
/** Longest event title, in px; shorter on a narrow view. */
export const MAX_LABEL = 230;
export const MAX_LABEL_NARROW = 190;
/** A view this wide or narrower is a phone: shorter titles, one more row of events. */
export const NARROW = 700;
/** Longest period name, in px. */
export const MAX_PERIOD_LABEL = 280;
/** The narrowest bar that takes a cut-off name inside when there is no room for the name after it. */
export const MIN_CUT_BAR = 72;

export const EVENT_ROWS = 3;
export const EVENT_ROWS_NARROW = 4;
export const PERIOD_ROWS = 2;
/** Rows of a lane switched to "More rows". */
export const EVENT_ROWS_MORE = 8;
export const PERIOD_ROWS_MORE = 6;

/** The narrowest stretch of years one "+N events" button stands for. */
export const GROUP_MIN = 88;
/** Width of a group's column once a single year is wider than two buttons. */
export const GROUP_COL = 96;
/** Space kept between two "+N events" buttons. */
export const GROUP_GAP = 6;

/** How far past the edges of the view a row still counts as in use, so a lane does not change height right at the edge. */
export const VIEW_MARGIN = 60;
/** How long a lane takes to grow or shrink, in ms. */
export const LANE_EASE = 120;

export const MIN_SPAN_DAYS = 6;

/** The width a timeline's own range (`view.range`) is chosen for: about what a desktop window shows. */
export const OPENING_WIDTH = 1200;

/**
 * The window a view opens on, given the range the timeline asks for (in u coordinates). A narrow view cannot show a
 * range chosen for a wide one without folding most of it into "+N events" buttons, so it opens on the start of the
 * range at the zoom a wide view would have, never on more than the range.
 */
export function openingWindow(a: number, b: number, width: number): [number, number] {
  if (!(width > 0) || width > NARROW) return [a, b];
  return [a, a + (b - a) * Math.min(1, width / OPENING_WIDTH)];
}

/** Near-black or white, whichever reads better on a data colour. */
export function contrastOn(color: string): string {
  const hex = parseColour(color);
  return hex ? onColour(hex) : "#ffffff";
}
