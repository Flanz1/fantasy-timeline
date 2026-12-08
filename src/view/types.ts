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
  /** Set when the pointer is on the name of a lane: a click there shows that track alone. */
  label?: boolean;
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

export interface Lane {
  track: string | null;
  name: string;
  color?: string;
  y: number;
  h: number;
  rows: number;
}

export interface Placed {
  r: REvent;
  lane: number;
  /** -1: no room at this zoom; drawn as a faint tick at the foot of the lane. */
  row: number;
  /** Extents in zoom space (pixels from u = 0). */
  xa: number;
  xb: number;
  label: string;
  labelW: number;
  labelMode: "inside" | "right" | "none";
  color: string;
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