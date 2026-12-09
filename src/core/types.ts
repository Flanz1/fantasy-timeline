// TypeScript mirror of schema/timeline.schema.json. Keep the two in step.

export type DateValue = string | DateObject;

export interface DateObject {
  calendar?: string;
  year: number;
  suffix?: string;
  month?: number | string;
  day?: number;
  circa?: boolean;
  label?: string;
}

export interface YearSuffix {
  suffix: string;
  name?: string;
}

export interface Month {
  id?: string;
  name?: string;
  days: number;
  repeat?: number;
  intercalary?: boolean;
}

export interface LeapRule {
  month: number | string;
  days: number;
  rule: string;
}

export interface Anchor {
  year: number;
  suffix?: string;
  at: DateValue;
  source?: string;
}

export type CalendarKind = "fixed" | "lunar" | "observed";

export interface Calendar {
  id: string;
  name: string;
  description?: string;
  kind: CalendarKind;
  epoch?: DateValue;
  yearCount?: { zeroYear?: boolean; after?: YearSuffix; before?: YearSuffix };
  monthTerm?: string;
  months?: Month[];
  leap?: LeapRule[];
  lunation?: number;
  monthsPerYear?: number;
  monthNames?: string[];
  nominalYearDays?: number;
  anchors?: Anchor[];
}

export interface Era {
  id: string;
  name: string;
  start: DateValue;
  end?: DateValue;
  band?: string;
  color?: string;
  summary?: string;
  wiki?: string;
}

export interface Track {
  id: string;
  name: string;
  color?: string;
  wiki?: string;
}

export interface Category {
  id: string;
  name: string;
  color?: string;
  /** Reserved: not used yet. */
  icon?: string;
}

export interface GlobeRef {
  region?: string;
  regions?: string[];
  pins?: string;
  routes?: string;
  lat?: number;
  lon?: number;
  zoom?: number;
  view?: "globe" | "flat";
  year?: number;
}

export interface TimelineEvent {
  id: string;
  name: string;
  start: DateValue;
  end?: DateValue;
  ongoing?: boolean;
  track?: string;
  category?: string;
  /** Reserved: not used yet. */
  tags?: string[];
  importance?: number;
  parent?: string;
  summary?: string;
  fields?: { label: string; value: string }[];
  /** Reserved: not used yet. */
  image?: string;
  color?: string;
  wiki?: string;
  globe?: GlobeRef;
}

export interface WikiIntegration {
  /** "quartz": a static Quartz site (pages at lower-cased slugs). "obsidian-publish": an Obsidian Publish site. */
  type: "quartz" | "obsidian-publish";
  baseUrl: string;
  /** Obsidian Publish only, with siteId: where the raw notes are served. */
  contentHost?: string;
  siteId?: string;
}

export interface GlobeIntegration {
  baseUrl: string;
  year?: { calendar?: string; before?: "negative" | "astronomical" };
  /** Reserved: not used yet. */
  followCursor?: boolean;
  params?: Record<string, string>;
}

export interface ViewConfig {
  range?: { start: DateValue; end: DateValue };
  scale?: "linear" | "log";
  axis?: { calendar?: string };
  eraStrip?: { show?: boolean; bands?: string[] };
  infoBox?: {
    show?: boolean;
    /** Reserved: not used yet. */
    position?: "bottom" | "side";
    calendars?: string[];
    wiki?: boolean;
    globe?: boolean;
  };
  /** Reserved: not used yet. */
  minImportance?: number;
}

export interface TimelineDoc {
  $schema?: string;
  version: 1;
  id: string;
  title: string;
  description?: string;
  calendars: Calendar[];
  defaultCalendar: string;
  now?: DateValue;
  eras?: Era[];
  tracks?: Track[];
  categories?: Category[];
  events: TimelineEvent[];
  integrations?: { wiki?: WikiIntegration; globe?: GlobeIntegration };
  view?: ViewConfig;
}
