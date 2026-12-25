import { describe, expect, it } from "vitest";
import { datesIn, eventsOn, readQueue, saysWhen, textChanges } from "../scripts/wiki-changes.mjs";

describe("scripts/wiki-changes.mjs", () => {
  it("reads the queue: each note once, from a time before the oldest one in any European time zone", () => {
    const text = "2026-12-23T2242 · Meadi\n2026-12-23T2237 · Complete Timeline\n2026-12-23T2233 · Meadi\n2026-12-23T2230 · Changelog\n";
    expect(readQueue(text)).toEqual({ since: "2026-12-23T19:30:00.000Z", notes: ["Meadi", "Complete Timeline"] });
    expect(readQueue("")).toBeNull();
  });

  it("gives the sentences that changed, not the ones that only gained a link or moved", () => {
    const patch = [
      "@@ -1,3 +1,3 @@",
      " Unchanged in 500PA.",
      "-<p>Diedrik I, 589PA - 622PA</p>",
      "+<p><a href=\"Diedrik I\" class=\"internal-link\">Diedrik I</a>, 589PA - 622PA</p>",
      "-He was a king. He died in 660PA. See [[Path/Medlan|Medlan]].",
      "+He was a king. He died in 662PA. See Medlan.",
    ].join("\n");
    expect(textChanges(patch)).toEqual({ removed: ["He died in 660PA."], added: ["He died in 662PA."] });
  });

  it("splits the Complete Timeline's items into their entries, each with its date", () => {
    const item = (text: string) => `            <div class="timeline-item" data-date="579PA">${text}</div>`;
    const patch = `-${item("Ottar attempts the conquest")}\n+${item("Ottar attempts the conquest;<br>Death of Adalmar I")}`;
    expect(textChanges(patch)).toEqual({ removed: [], added: ["579PA: Death of Adalmar I"] });
  });

  it("keeps a new note's sentences that say when in any form", () => {
    for (const s of ["It fell in 612PA.", "Built c. 10k BA.", "Built c. 10kBA.", "The seas formed 2.8MBA.", "In the 6th century PA it grew.", "By the 600s it was gone.", "Ten years later he died.", "In early PA times."]) expect(saysWhen(s), s).toBe(true);
    expect(saysWhen("He was a cautious man with 3 dogs.")).toBe(false);
  });

  it("finds dates as the wiki and the file write them, and the events on them", () => {
    const dates = datesIn("Born c. 555PA, died 622 PA; the seas 2.8M BA; in 1999 nothing");
    expect([...dates]).toEqual(["555PA", "622PA", "2.8MBA"]);
    expect([...datesIn("about 10k BA")]).toEqual([...datesIn("~10K BA")]);
    const events = [
      { id: "a", name: "A", start: "~555PA", end: "622PA", importance: 1, wiki: "People/A" },
      { id: "b", name: "B", start: "~2.8M BA", parent: "a" },
      { id: "c", name: "C", start: "556PA" },
    ];
    expect(eventsOn(events, dates)).toEqual(["~555PA – 622PA | a | A | importance 1 | wiki: A", "~2.8M BA | b | B | importance – | in a"]);
  });
});
