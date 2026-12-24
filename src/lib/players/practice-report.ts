/**
 * Who missed practice this week, from the nflverse copy of the NFL injury report
 * (github.com/nflverse/nflverse-data, injuries release, CC-BY-4.0, rebuilt nightly).
 * Sleeper gives one tag per player and no practice status we have ever captured, so a
 * Questionable starter who sat out practice was counted like any other (#1130).
 *
 * One row per player per week, carrying his latest practice of the week and, once the team files its
 * final report, his game status. Only a row with that status counts: before it, many players who sat
 * out on Wednesday practice later, and the 43.7% rate was measured on final reports. No row, or no
 * status yet, means unknown, never "practiced".
 */

import { sleeperTeam } from "@/lib/email/game-day/schedule";
import { normalizeName } from "@/lib/engine/offer-values";
import { parseCsvLine } from "@/lib/signals/nflverse";

export const injuryReportUrl = (season: string) =>
  `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_${season}.csv`;

const COLUMNS = ["game_type", "team", "week", "position", "full_name", "report_status", "practice_primary_injury", "practice_status"] as const;

/** Players whose final report of the week says they sat out practice with an injury, keyed by `practiceKey`. */
export type MissedPractice = ReadonlySet<string>;

/** The two sources share no player id in Sleeper's feed, so name, position and Sleeper team code are the join. */
export const practiceKey = (name: string, pos: string, team: string) => `${normalizeName(name)}|${pos}|${team}`;

/** Parse the season file into one week. Null when the file is not the injury report. */
export function parseMissedPractice(csv: string, week: number): MissedPractice | null {
  const lines = csv.split(/\r?\n/);
  const head = parseCsvLine(lines[0] ?? "");
  const ix = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c)])) as Record<(typeof COLUMNS)[number], number>;
  if (COLUMNS.some((c) => ix[c] < 0)) return null;
  const out = new Set<string>();
  for (const line of lines.slice(1)) {
    const f = parseCsvLine(line);
    if (Number(f[ix.week]) !== week || f[ix.game_type] !== "REG") continue;
    if (!(f[ix.report_status] ?? "").trim()) continue;
    if (!/^did not participate/i.test((f[ix.practice_status] ?? "").trim())) continue;
    // A veteran's rest day or a personal day is no sign he will miss the game.
    if (/^not injury related/i.test(f[ix.practice_primary_injury] ?? "")) continue;
    out.add(practiceKey(f[ix.full_name] ?? "", f[ix.position] ?? "", sleeperTeam(f[ix.team] ?? "")));
  }
  return out;
}

/** This week's missed practices. Null when the source is down: callers fall back to the tag's average. */
export async function fetchMissedPractice(season: string, week: number): Promise<MissedPractice | null> {
  try {
    const res = await fetch(injuryReportUrl(season), { next: { revalidate: 3600 }, signal: AbortSignal.timeout(10_000) } as RequestInit);
    if (!res.ok) throw new Error(`nflverse injuries ${season}: ${res.status}`);
    const missed = parseMissedPractice(await res.text(), week);
    if (!missed) throw new Error(`nflverse injuries ${season}: columns changed`);
    return missed;
  } catch (err) {
    console.error("[game-day:practice-report]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}
