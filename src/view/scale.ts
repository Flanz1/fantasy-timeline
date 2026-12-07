// Maps absolute days to a "u" coordinate the view pans and zooms in.
// linear: u is the day itself. log: the deep past is compressed, so distance
// on screen follows the logarithm of time before `now`.

export type ScaleKind = "linear" | "log";

export interface Scale {
  kind: ScaleKind;
  toU(day: number): number;
  toDay(u: number): number;
}

/** Days over which the log scale still behaves almost linearly (20 Common years). */
const KNEE = 8000;

export function makeScale(kind: ScaleKind, now: number): Scale {
  if (kind === "linear") return { kind, toU: (d) => d, toDay: (u) => u };
  return {
    kind,
    toU: (d) => (d >= now ? d - now : -KNEE * Math.log1p((now - d) / KNEE)),
    toDay: (u) => (u >= 0 ? now + u : now - KNEE * Math.expm1(-u / KNEE)),
  };
}
