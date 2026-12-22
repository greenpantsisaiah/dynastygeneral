/**
 * A league that never drafted, in the shape Sleeper returned on Dec 22 2026
 * for incident #1059: status `pre_draft`, 12 empty rosters, empty matchup
 * weeks and both playoff brackets posted. Seated in the committed snapshot,
 * alone or beside the real leagues.
 */
import type { RealLeagueEntry, RealLeagueSnapshot } from "./load";

export const UNDRAFTED_ID = "9999";
export const UNDRAFTED_NAME = "Never Drafted";
const SEEDS = { winners: [8, 6, 4, 9, 1, 2], losers: [10, 5, 11, 3, 12, 7] };
const bracket = ([a, b, c, d, e, f]: number[]) => [
  { r: 1, m: 1, t1: a, t2: b, w: null, l: null },
  { r: 1, m: 2, t1: c, t2: d, w: null, l: null },
  { r: 2, m: 3, t1: e, t2: null, w: null, l: null, t2_from: { w: 1 } },
  { r: 2, m: 4, t1: f, t2: null, w: null, l: null, t2_from: { w: 2 } },
  { r: 2, m: 5, p: 5, t1: null, t2: null, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
  { r: 3, m: 6, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 3 }, t2_from: { w: 4 } },
  { r: 3, m: 7, p: 3, t1: null, t2: null, w: null, l: null, t1_from: { l: 3 }, t2_from: { l: 4 } },
];

/** The snapshot with the undrafted league added (or alone), the user seated on `seat`. */
export function withUndrafted(snap: RealLeagueSnapshot, seat: number, type: 0 | 2, alone: boolean): RealLeagueSnapshot {
  const out = structuredClone(snap);
  const l = structuredClone(out.leagues.find((x) => x.rosters.length === 12)!) as RealLeagueEntry;
  Object.assign(l.league, { league_id: UNDRAFTED_ID, name: UNDRAFTED_NAME, status: "pre_draft", draft_id: `${UNDRAFTED_ID}0`, previous_league_id: null });
  l.league.settings = { ...l.league.settings, type, best_ball: 0, leg: 1, playoff_week_start: 15, playoff_teams: 6 };
  const owners = l.rosters.map((r) => r.owner_id);
  const mine = l.rosters.findIndex((r) => r.owner_id === out.user.user_id);
  const at = l.rosters.findIndex((r) => r.roster_id === seat);
  [owners[mine], owners[at]] = [owners[at], owners[mine]];
  l.rosters = l.rosters.map((r, i) => ({ roster_id: r.roster_id, league_id: UNDRAFTED_ID, owner_id: owners[i], players: [], starters: Array(10).fill("0"), reserve: [], taxi: [], metadata: null, settings: { wins: 0, losses: 0, ties: 0, fpts: 0, total_moves: 0, waiver_budget_used: 0, waiver_position: i + 1 } }));
  l.matchups = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [String(i + 1), []]));
  Object.assign(l, { traded_picks: [], draft_picks: {}, drafts: [{ ...l.drafts[0], draft_id: `${UNDRAFTED_ID}0`, league_id: UNDRAFTED_ID, status: "pre_draft" }], winners_bracket: bracket(SEEDS.winners), losers_bracket: bracket(SEEDS.losers) });
  out.leagues = alone ? [l] : [...out.leagues, l];
  return out;
}
