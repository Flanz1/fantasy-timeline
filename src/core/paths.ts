// Where the timeline site keeps its files in the repository, and what a timeline id may look like. Shared by the
// page and the timeline API (worker/). No DOM, like the rest of src/core.

export const ACCESS_PATH = "content/access.json";
export const TIMELINES_DIR = "content/timelines";

/** The same pattern as `slug` in schema/timeline.schema.json. */
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Where a timeline is kept in the repository. */
export const timelinePath = (id: string) => `${TIMELINES_DIR}/${id}.timeline.json`;

/** The timeline id a file in content/timelines/ holds, or null for any other file. */
export function timelineIdOf(fileName: string): string | null {
  const m = /^(.+)\.timeline\.json$/.exec(fileName);
  return m && SLUG.test(m[1]) ? m[1] : null;
}
