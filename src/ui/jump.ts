// Jump to year: reads a year as people write one ("904", "904 PA", "12 BA", "~904PA") and moves the timeline there.
// A year that cannot be read is said under the field, and the timeline stays where it is.

import { parseDate, spanOf, type CalendarRt, type CalendarSet } from "../core/calendar";

/**
 * The first day of the year (or month, or day) written in `text`, read in `cal` (the calendar of the axis) unless the
 * text names another with "@id". A bare number counts forward from the calendar's zero, as it does in a timeline's
 * dates. Null when it is not a date.
 */
export function parseYear(text: string, set: CalendarSet, cal: CalendarRt): number | null {
  let t = text.trim().replace(/\s+/g, " ").replace(/^~ /, "~").replace("−", "-");
  if (!t) return null;
  if (!t.includes("@")) t += `@${cal.id}`;
  try {
    return spanOf(parseDate(t, set)).start;
  } catch {
    return null;
  }
}

export interface JumpHost {
  /** The day to go to, or what to say under the field. */
  read(text: string): { day: number } | { error: string };
  go(day: number): void;
}

export function wireJump(form: HTMLFormElement, input: HTMLInputElement, error: HTMLElement, host: JumpHost): void {
  const clear = () => {
    error.hidden = true;
    error.textContent = "";
    input.removeAttribute("aria-invalid");
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const found = host.read(input.value);
    if ("error" in found) {
      error.textContent = found.error;
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    clear();
    host.go(found.day);
  });
  input.addEventListener("input", clear);
}
