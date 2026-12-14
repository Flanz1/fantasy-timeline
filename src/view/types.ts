// The types the timeline view shares with its helper files and with edit mode.

import type { REvent } from "../core/model";

export type Selection = { type: "event" | "era"; id: string } | null;

export interface Hit {
  type: "event" | "era" | "lane" | "strip" | "axis";
  id?: string;
  /** Set when the pointer is on the start or end handle of the selected item. */
  edge?: "start" | "end";
  /** Track id of the lane, or null for the lane of events without a track. */
  track?: string | null;
  band?: string;
}

export interface Gesture {
  move(x: number, y: number): void;
  up(x: number, y: number, moved: boolean): void;
  /** The drag is abandoned (a second finger came down, or the browser took the pointer): put back what it changed. */
  cancel(): void;
}

/** Edit mode hooks. Returning a gesture from `down` takes the drag away from panning. */
export interface Delegate {
  down(hit: Hit, x: number, y: number, e: PointerEvent): Gesture | null;
  dblclick(hit: Hit, x: number, y: number): boolean;
  key(e: KeyboardEvent): boolean;
}

/** The events one "+N events" button stands for: those with no room for a title at this zoom. */
export interface GroupInfo {
  /** Track id of the lane, or null for the lane of events without a track. */
  track: string | null;
  trackName: string;
  /** First and last day the group covers, inclusive. */
  start: number;
  end: number;
  /** The events that are not drawn, in order of time. */
  hidden: REvent[];
  /** The events of the same stretch of time that are drawn, in order of time. */
  labelled: REvent[];
}

/** The periods of a lane that are not drawn, among those that touch the visible window. */
export interface PeriodsInfo {
  track: string | null;
  trackName: string;
  /** The visible window, in days. */
  start: number;
  end: number;
  /** Most important first, then in order of time. */
  periods: REvent[];
}

/** Where a shown event is at this zoom. */
export type Placement =
  | { type: "drawn"; track: string | null }
  | { type: "group"; track: string | null; group: GroupInfo }
  /** A period with no row: it is in the list behind the lane's "+N periods" chip. */
  | { type: "periods"; track: string | null }
  /** Its lane is collapsed, so nothing of it is drawn. */
  | { type: "collapsed"; track: string | null };

/** A group as the view keeps it: what the page is told, plus where its button goes. */
export interface Group extends GroupInfo {
  /** Stable while the zoom is: the lane and the first stretch of time the group was made from. */
  key: string;
  lane: number;
  /** Left edge and width of the button, in zoom space (pixels from u = 0). */
  x: number;
  w: number;
  text: string;
  /** The stretches of time merged into this group. */
  buckets: Set<string>;
}

export interface Lane {
  track: string | null;
  name: string;
  /** Top edge and height in content space: the lane is on screen at `y - scrollY`. */
  y: number;
  h: number;
  /** Height of the heading. */
  head: number;
  collapsed: boolean;
  moreRows: boolean;
  /** Heights of the rows of periods, of events and of "+N events" buttons, as drawn now (they ease to what the view holds). */
  periodH: number;
  eventH: number;
  overH: number;
  /** Every shown event of the lane. */
  events: REvent[];
  /** The periods that are not drawn. */
  periods: REvent[];
  /** Those of them that found no row ("More rows" would give them one); the rest are wider than the view. */
  rowless: REvent[];
  groups: Group[];
  /** Something found no row that "More rows" could give it, at this zoom, anywhere in time. */
  crowded: boolean;
}

/** An event or period that is drawn. */
export interface Placed {
  r: REvent;
  lane: number;
  /** Row among the lane's periods, or among its events. */
  row: number;
  period: boolean;
  /** Extents of the dot or bar in zoom space (pixels from u = 0). */
  xa: number;
  xb: number;
  /** Right end of everything drawn for it, its text included. */
  xr: number;
  label: string;
  labelW: number;
  font: string;
  /** The dates written after a period's name; empty when there is no room for them. */
  dates: string;
  datesW: number;
  /** A period's name is inside its bar, after it, or inside and cut short. An event's title is always after its dot. */
  labelMode: "inside" | "right" | "cut";
  color: string;
  /** An event with no colour of its own and no category: a ring instead of a dot. */
  hollow: boolean;
}

export interface Theme {
  bg: string;
  on: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
  lane: string;
}
