/**
 * Checks a comparator line ("2 catches for 12 yards in 8 games as the No. 88
 * pick.") against nflverse. Shared by evals/comparator-facts.test.ts and
 * scripts/build-comparator-facts.ts, which writes the facts (#1114).
 */
export type ComparatorFact = {
  position: string | null;
  pick: number | null;
  /** Regular-season games with a snap; null before 2012, when nflverse has no snap counts. */
  games: number | null;
  completions: number;
  attempts: number;
  passing_yards: number;
  passing_tds: number;
  interceptions: number;
  carries: number;
  rushing_yards: number;
  rushing_tds: number;
  receptions: number;
  receiving_yards: number;
  receiving_tds: number;
  led_rushing: boolean;
};
export type ComparatorFacts = Record<string, ComparatorFact>;
type Line = { player: string; year?: number | null; outcome_summary: string; pick?: number };

/** "Sam LaPorta", 2023 -> "samlaporta:2023"; drops punctuation and Jr./Sr./II/III, which sources spell differently. */
export function playerKey(player: string, season: number): string {
  return `${player.toLowerCase().replace(/\b(sr|jr|ii|iii)\b/g, "").replace(/[^a-z]/g, "")}:${season}`;
}

/** The line's own season plus any other season it names ("one game played in 2019"). */
export function comparatorSeasons(c: Line): number[] {
  const named = [...c.outcome_summary.matchAll(/\bin (20\d\d)\b/g)].map((m) => Number(m[1]));
  return [...new Set([...(c.year == null ? [] : [c.year]), ...named])];
}

const num = (s: string) => (/^(one|no)$/i.test(s) ? (s.toLowerCase() === "one" ? 1 : 0) : Number(s.replace(/,/g, "")));
const N = "(\\d[\\d,]*(?:\\.\\d+)?|one|no)";

/** Everything the line says that nflverse does not. Empty means every number checks out. */
export function comparatorFaults(c: Line, facts: ComparatorFacts): string[] {
  const text = c.outcome_summary;
  const faults: string[] = [];
  if (/\brecords?\b|all-time|most ever|\bfirst ever\b/i.test(text)) {
    faults.push("claims a record, which a later season can break");
  }
  const f = c.year == null ? undefined : facts[playerKey(c.player, c.year)];
  if (!f) return [...faults, "no nflverse facts: run scripts/build-comparator-facts.ts"];

  // Each number is claimed by exactly one rule; one no rule reads is a fault,
  // so new wording cannot slip past unchecked.
  let rest = text;
  const claim = (pattern: string, label: string, ok: (n: number, m: RegExpMatchArray) => boolean) => {
    rest = rest.replace(new RegExp(pattern, "gi"), (...args) => {
      const m = args as unknown as RegExpMatchArray;
      if (!ok(num(m[1]), m)) faults.push(`"${m[0]}" is wrong (${label})`);
      return " ";
    });
  };
  const qb = f.position === "QB";
  claim(`${N} games? played in (20\\d\\d)`, "games", (n, m) => facts[playerKey(c.player, Number(m[2]))]?.games === n);
  claim("No\\. (\\d+)", "draft pick", (n) => n === f.pick && n === c.pick);
  claim(`${N}% completions`, "completion rate", (n) => n === Math.round((1000 * f.completions) / f.attempts) / 10);
  claim(`${N} yards from scrimmage`, "scrimmage yards", (n) => n === f.rushing_yards + f.receiving_yards);
  claim(`${N} passing yards`, "passing yards", (n) => n === f.passing_yards);
  claim(`${N} rushing yards`, "rushing yards", (n) => n === f.rushing_yards);
  claim(`${N} receiving yards`, "receiving yards", (n) => n === f.receiving_yards);
  claim(`${N} yards`, "yards", (n) => n === (f.position === "RB" ? f.rushing_yards : f.receiving_yards));
  claim(`${N} carries`, "carries", (n) => n === f.carries);
  claim(`${N} catches`, "catches", (n) => n === f.receptions);
  claim(`${N} interceptions`, "interceptions", (n) => n === f.interceptions);
  claim(`${N} rushing touchdowns`, "rushing touchdowns", (n) => n === f.rushing_tds);
  // A quarterback's bare "touchdowns" are passing; anyone else's are all of them.
  claim(`${N} (?:touchdown passes|touchdowns)`, "touchdowns", (n) => n === (qb ? f.passing_tds : f.rushing_tds + f.receiving_tds));
  claim(`${N} games?\\b`, "games played", (n) => n === f.games);
  // Ages are checked against birth years in evals/inflection.test.ts.
  rest = rest.replace(/\b(?:age|at) \d{2}\b/g, " ").replace(/\bweek \d+\b/g, " ");
  if (/rushing title/i.test(text) && !f.led_rushing) faults.push("did not lead the league in rushing");
  if (/\d/.test(rest)) faults.push(`no rule checks a number in "${text}"`);
  return faults;
}
