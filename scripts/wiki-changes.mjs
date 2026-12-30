// What changed on the wiki since the queued notes were written, next to the timeline's events on the same dates: the
// first thing every wiki sync needs, in one call instead of a dozen ad-hoc scripts (.claude/agents/schema.md).
//
//   node scripts/wiki-changes.mjs <inbox file>...     the queue's files, lines like "2026-12-23T2242 · Meadi"
//   node scripts/wiki-changes.mjs --since 2026-12-23T19:00:00Z [--until <time>]
//
// Edited notes: every sentence that changed. New notes: the sentences that say when, and how many don't.
// Read a note itself when its changes don't explain themselves.
//
// Reads LoopSimon/Garmeley (public, read only) in two API calls; GH_TOKEN raises the hourly limit but isn't needed.
// Needs no npm ci. It starts a few hours before the oldest queued note (their times carry no time zone), so changes an
// earlier sync has handled can show up again: compare with the events it lists.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WIKI = "LoopSimon/Garmeley";
const TIMELINE = new URL("../content/timelines/inara.timeline.json", import.meta.url);
/** Notes with no history of their own. */
const SKIP = new Set(["index", "Changelog", "Glossary"]);
/** The queue's times are the writer's local time, at most this far ahead of UTC. */
const ZONE_HOURS = 3;
/** GitHub's compare lists at most this many files. */
const MAX_FILES = 300;
const MAX_LINE = 400;

const noteOf = (file) => path.posix.basename(file, ".md");

/** The queue's lines as { since, notes }: a time safely before the oldest one, and each note once. */
export function readQueue(text) {
  const rows = [...text.matchAll(/^(\d{4}-\d\d-\d\d)T(\d\d):?(\d\d)\s*·\s*(.+?)\s*$/gm)];
  if (!rows.length) return null;
  const oldest = Math.min(...rows.map(([, day, h, m]) => Date.parse(`${day}T${h}:${m}:00Z`)));
  return { since: new Date(oldest - ZONE_HOURS * 3_600_000).toISOString(), notes: [...new Set(rows.map((r) => r[4]))].filter((n) => !SKIP.has(n)) };
}

const plain = (line) =>
  line
    .replace(/<br\s*\/?>/g, " / ")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** One line of a note as sentences. An item of the Complete Timeline is a list of entries on one date: each keeps it. */
function sentences(line) {
  const date = /data-date="([^"]*)"/.exec(line)?.[1];
  if (date) return line.split(/<br\s*\/?>/).map((entry) => `${date}: ${plain(entry).replace(/;$/, "")}`);
  return plain(line).split(/(?<=[.;!?]["”)]?) (?=["“(]?\p{Lu})| \/ /u);
}

/** The sentences a diff removed and added, as text. Those on both sides (moved, or only links or markup changed) are left out. */
export function textChanges(patch) {
  const side = (sign) =>
    patch
      .split("\n")
      .filter((l) => l[0] === sign)
      .flatMap((l) => sentences(l.slice(1)))
      .filter((s) => /[\p{L}\d]/u.test(s));
  const removed = side("-");
  const added = [];
  for (const s of side("+")) {
    const at = removed.indexOf(s);
    if (at < 0) added.push(s);
    else removed.splice(at, 1);
  }
  return { removed, added };
}

/** A date as the wiki or the file writes it, in one spelling: "~579 PA" and "579PA" are both "579PA". */
const sameDate = (s) => s.replace(/[~\s,]/g, "").toUpperCase();
export const datesIn = (text) => new Set((text.match(/\d[\d.,]*\s?[KMB]?\s?(?:PA|BA)\b/gi) ?? []).map(sameDate));

/** Whether a sentence says when, in any form: also "the 6th century PA", "the 600s", "in the year 612". */
export const saysWhen = (s) => /\b(?:PA|BA)\b|\d[KMB]?(?:PA|BA)\b|\bcentur|\byears?\b|\b\d{3,}s?\b/i.test(s);

/** The events that start or end on one of `dates`, one line each, in the file's order. */
export function eventsOn(events, dates) {
  return events
    .filter((e) => [e.start, e.end].some((d) => typeof d === "string" && dates.has(sameDate(d))))
    .map((e) => [`${e.start}${e.end ? ` – ${e.end}` : ""}`, e.id, e.name, `importance ${e.importance ?? "–"}`, ...(e.parent ? [`in ${e.parent}`] : []), ...(e.wiki ? [`wiki: ${path.posix.basename(e.wiki)}`] : [])].join(" | "));
}

async function get(rel) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const r = await fetch(`https://api.github.com/repos/${WIKI}/${rel}`, {
    headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${rel}`);
  return r.json();
}

async function main(args) {
  const iso = (flag) => (args.includes(flag) ? new Date(args[args.indexOf(flag) + 1]).toISOString() : null);
  const since = iso("--since");
  const until = iso("--until");
  const queue = since ? { since, notes: [] } : readQueue(args.map((f) => readFileSync(f, "utf8")).join("\n"));
  if (!queue) return console.log("No queued notes in those files.");
  const [base] = await get(`commits?sha=main&until=${queue.since}&per_page=1`);
  if (!base) throw new Error(`The wiki has no commit before ${queue.since}`);
  let head = "main";
  if (until) {
    const [tip] = await get(`commits?sha=main&until=${until}&per_page=1`);
    if (!tip) throw new Error(`The wiki has no commit before ${until}`);
    head = tip.sha;
  }
  const { files = [] } = await get(`compare/${base.sha}...${head}`);
  const notes = files.filter((f) => f.filename.endsWith(".md") && !SKIP.has(noteOf(f.filename)));

  console.log(`Wiki changes since ${base.commit.committer.date} (${base.sha.slice(0, 8)}): ${notes.length} notes`);
  if (files.length >= MAX_FILES) console.log(`WARNING: GitHub lists only the first ${MAX_FILES} files; read the queued notes missing below yourself.`);
  const dates = new Set();
  for (const f of notes) {
    const moved = f.previous_filename ? `, was ${f.previous_filename}` : "";
    if (!f.patch) {
      console.log(`\n## ${f.filename} (${f.status}${moved}): ${f.changes ? "too large for a diff, read the note" : "no change to the text"}`);
      continue;
    }
    const { removed, added: all } = textChanges(f.patch);
    const added = f.status === "added" ? all.filter(saysWhen) : all;
    const left = all.length - added.length;
    const note = !removed.length && !all.length ? ": only links or markup" : left ? `: ${left} more sentences that name no date` : "";
    console.log(`\n## ${f.filename} (${f.status}${moved})${note}`);
    for (const [sign, lines] of [["-", removed], ["+", added]]) {
      for (const l of lines) console.log(`${sign} ${l.length > MAX_LINE ? `${l.slice(0, MAX_LINE)}… (cut, ${l.length} characters)` : l}`);
    }
    for (const d of datesIn([...removed, ...added].join("\n"))) dates.add(d);
  }

  const seen = new Set(notes.map((f) => noteOf(f.filename)));
  const missing = queue.notes.filter((n) => !seen.has(n));
  if (missing.length) console.log(`\nQueued, but not in the diff (deleted, renamed or unchanged): ${missing.join(", ")}`);
  const events = eventsOn(JSON.parse(readFileSync(TIMELINE, "utf8")).events, dates);
  console.log(`\n# Events already on the ${dates.size} dates in these changes: ${events.length}`);
  for (const line of events) console.log(line);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length < 3) {
    console.error("Usage: node scripts/wiki-changes.mjs <inbox file>... | --since <ISO time>");
    process.exit(2);
  }
  await main(process.argv.slice(2));
}
