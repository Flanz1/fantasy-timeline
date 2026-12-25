import type { TimelineEvent } from "../src/core/types";

export function readQueue(text: string): { since: string; notes: string[] } | null;
export function textChanges(patch: string): { removed: string[]; added: string[] };
export function datesIn(text: string): Set<string>;
export function saysWhen(sentence: string): boolean;
export function eventsOn(events: readonly TimelineEvent[], dates: ReadonlySet<string>): string[];
