/**
 * Hand-written historical comparators for the inflection cards (CANONICAL).
 *
 * Every row carries a public source (`source`) and, where the outcome names
 * an age, the player's birth year (`born`) so `evals/inflection.test.ts` can
 * check "at age N" against the season. Rookie comparators are keyed by
 * POSITION: a card never shows a comparator of another position, and a
 * position with no curated rows shows none (no fallback to the WR list).
 * Issue #650 (one WR-heavy list reused for every rookie) and issue #253
 * (a wrong Adrian Peterson line).
 *
 * A "Cliff" (story b) row is a production drop on the field, never a
 * retirement: Calvin Johnson retired after a 1,214-yard season, which is no
 * cliff (2026-12-15 Coach card check).
 *
 * Adding a row: cite a page that states the year and the outcome, keep the
 * outcome to facts that page states, and add `born` when the line names an
 * age. Source pages are the player's public pages on Wikipedia. nflverse is
 * the source of record for draft slots, season totals and games played: run
 * `npx tsx scripts/build-comparator-facts.ts` after editing a row, and
 * `evals/comparator-facts.test.ts` checks every number here against it (#1114).
 * "N games" means games he played in, not games with a stat. Never claim a
 * record: a later season can break it and nothing here would notice.
 */

import type { Position } from "../../strategy/archetypes/schema";
import type { InflectionComparator } from "./types";

export type SourcedComparator = InflectionComparator & {
  /** Public page that states the year and the outcome. */
  source: string;
  /** Birth year, for lines that name an age. */
  born?: number;
};

const wiki = (name: string) => `https://en.wikipedia.org/wiki/${name}`;

export const AGING_RB_SOURCED: SourcedComparator[] = [
  { player: "Adrian Peterson", year: 2015, outcome_summary: "Rushing title (1,485 yards) at age 30.", story: "a", born: 1985, source: wiki("Adrian_Peterson") },
  { player: "Frank Gore", year: 2016, outcome_summary: "1,025 rushing yards at age 33.", story: "a", born: 1983, source: wiki("Frank_Gore") },
  { player: "Curtis Martin", year: 2004, outcome_summary: "Rushing title (1,697 yards) at age 31.", story: "a", born: 1973, source: wiki("Curtis_Martin") },
  { player: "Chris Johnson", year: 2014, outcome_summary: "Cliff at 29: 663 yards for the Jets.", story: "b", born: 1985, source: wiki("Chris_Johnson_(running_back)") },
  { player: "Steven Jackson", year: 2013, outcome_summary: "Cliff at 30: 543 yards in an injury-hit year.", story: "b", born: 1983, source: wiki("Steven_Jackson_(running_back)") },
];

export const AGING_WR_SOURCED: SourcedComparator[] = [
  { player: "Larry Fitzgerald", year: 2015, outcome_summary: "1,215 yards at age 32.", story: "a", born: 1983, source: wiki("Larry_Fitzgerald") },
  { player: "Antonio Brown", year: 2018, outcome_summary: "1,297 yards at age 30, then one game played in 2019.", story: "a", born: 1988, source: wiki("Antonio_Brown") },
  { player: "Steve Smith Sr.", year: 2014, outcome_summary: "1,065 yards at age 35 with Baltimore.", story: "a", born: 1979, source: wiki("Steve_Smith_Sr.") },
  { player: "Julio Jones", year: 2021, outcome_summary: "Cliff at 32: 434 yards in 10 games with Tennessee.", story: "b", born: 1989, source: wiki("Julio_Jones") },
];

export const AGING_TE_SOURCED: SourcedComparator[] = [
  { player: "Travis Kelce", year: 2023, outcome_summary: "984 yards at age 34.", story: "a", born: 1989, source: wiki("Travis_Kelce") },
  { player: "Jason Witten", year: 2017, outcome_summary: "63 catches at age 35.", story: "a", born: 1982, source: wiki("Jason_Witten") },
  { player: "Greg Olsen", year: 2018, outcome_summary: "Foot injury limited him to 9 games at 33.", story: "b", born: 1985, source: wiki("Greg_Olsen") },
];

export const AGING_QB_SOURCED: SourcedComparator[] = [
  { player: "Tom Brady", year: 2017, outcome_summary: "MVP at age 40.", story: "a", born: 1977, source: wiki("Tom_Brady") },
  { player: "Drew Brees", year: 2018, outcome_summary: "74.4% completions at age 39.", story: "a", born: 1979, source: wiki("Drew_Brees") },
  { player: "Peyton Manning", year: 2015, outcome_summary: "Benched mid-season at age 39.", story: "b", born: 1976, source: wiki("Peyton_Manning") },
  { player: "Aaron Rodgers", year: 2023, outcome_summary: "Torn Achilles on his fourth snap with the Jets at age 39.", story: "b", born: 1983, source: wiki("Aaron_Rodgers") },
];

export const POST_INJURY_SOURCED: SourcedComparator[] = [
  { player: "Saquon Barkley", year: 2024, outcome_summary: "2,005 rushing yards after a multi-year injury history.", story: "a", source: wiki("Saquon_Barkley") },
  { player: "Adrian Peterson", year: 2012, outcome_summary: "MVP and 2,097 rushing yards in the first season back from an ACL tear.", story: "a", source: wiki("Adrian_Peterson") },
  { player: "Jamaal Charles", year: 2012, outcome_summary: "1,509 rushing yards in the first season back from an ACL tear.", story: "a", source: wiki("Jamaal_Charles") },
  { player: "Cam Akers", year: 2022, outcome_summary: "Diminished after an Achilles tear; never held the lead role for a full season.", story: "b", source: wiki("Cam_Akers") },
  { player: "JK Dobbins", year: 2022, outcome_summary: "Returned from ACL and knee surgeries but never sustained a full season.", story: "b", source: wiki("J._K._Dobbins") },
  { player: "Brandon Aiyuk", year: 2024, outcome_summary: "ACL and MCL tears ended his season in week 7.", story: "b", source: wiki("Brandon_Aiyuk") },
];

/**
 * Rookie comparators by position and draft tier. A Day 3 pick is compared
 * with Day 3 picks, never only with first-rounders (2026-12-15 Coach card
 * check: every rookie example was a first-round pick). `pick` is the
 * overall NFL draft slot from nflverse draft_picks.csv; outcomes are
 * nflverse player_stats_season regular-season totals. A position and tier
 * with no curated rows shows none.
 */
export type RookieSourced = SourcedComparator & { pick: number };

/** The three draft tiers a rookie is compared within. */
export type DraftTier = "round1" | "day2" | "day3";

/** Round 1 is picks 1-32, Day 2 is rounds 2-3 (to pick 105), Day 3 the rest. Unknown or undrafted reads Day 3. */
export function draftTierOf(pick: number | null | undefined): DraftTier {
  if (pick == null) return "day3";
  if (pick <= 32) return "round1";
  if (pick <= 105) return "day2";
  return "day3";
}

/** Reader words for a tier's rookies at a position ("Day 2 rookie WRs"). */
export function rookieGroupLabel(position: string, pick: number | null | undefined): string {
  const tier = draftTierOf(pick);
  const words = tier === "round1" ? "1st-round" : tier === "day2" ? "Day 2" : "Day 3 and undrafted";
  return `${words} rookie ${position}s`;
}

export const ROOKIE_SOURCED: Partial<Record<Position, RookieSourced[]>> = {
  QB: [
    { player: "Justin Herbert", year: 2020, pick: 6, outcome_summary: "4,336 passing yards and 31 touchdowns as the No. 6 pick.", story: "a", source: wiki("Justin_Herbert") },
    { player: "C.J. Stroud", year: 2023, pick: 2, outcome_summary: "4,108 passing yards and 23 touchdowns as the No. 2 pick.", story: "a", source: wiki("C._J._Stroud") },
    { player: "Zach Wilson", year: 2021, pick: 2, outcome_summary: "9 touchdowns and 11 interceptions as the No. 2 pick.", story: "b", source: wiki("Zach_Wilson") },
    { player: "Anthony Richardson", year: 2023, pick: 4, outcome_summary: "A shoulder injury ended his rookie season after 4 games.", story: "b", source: wiki("Anthony_Richardson_(American_football)") },
    { player: "Russell Wilson", year: 2012, pick: 75, outcome_summary: "3,118 passing yards and 26 touchdowns as the No. 75 pick.", story: "a", source: wiki("Russell_Wilson") },
    { player: "Desmond Ridder", year: 2022, pick: 74, outcome_summary: "2 touchdown passes in 4 games as the No. 74 pick.", story: "b", source: wiki("Desmond_Ridder") },
    { player: "Malik Willis", year: 2022, pick: 86, outcome_summary: "276 passing yards, no touchdowns and 3 interceptions as the No. 86 pick.", story: "b", source: wiki("Malik_Willis") },
    { player: "Dak Prescott", year: 2016, pick: 135, outcome_summary: "3,667 passing yards, 23 touchdowns and 4 interceptions as the No. 135 pick.", story: "a", source: wiki("Dak_Prescott") },
    { player: "Brock Purdy", year: 2022, pick: 262, outcome_summary: "13 touchdowns and 4 interceptions in 9 games as the last pick, No. 262.", story: "a", source: wiki("Brock_Purdy") },
    { player: "Sam Howell", year: 2022, pick: 144, outcome_summary: "One game played as the No. 144 pick.", story: "b", source: wiki("Sam_Howell") },
  ],
  RB: [
    { player: "Saquon Barkley", year: 2018, pick: 2, outcome_summary: "2,028 yards from scrimmage as the No. 2 pick.", story: "a", source: wiki("Saquon_Barkley") },
    { player: "Clyde Edwards-Helaire", year: 2020, pick: 32, outcome_summary: "803 rushing yards and 4 rushing touchdowns as the No. 32 pick.", story: "b", source: wiki("Clyde_Edwards-Helaire") },
    { player: "Travis Etienne", year: 2021, pick: 25, outcome_summary: "Missed the whole rookie season with a foot injury.", story: "b", source: wiki("Travis_Etienne") },
    { player: "Jonathan Taylor", year: 2020, pick: 41, outcome_summary: "1,169 rushing yards as the No. 41 pick.", story: "a", source: wiki("Jonathan_Taylor_(American_football)") },
    { player: "De'Von Achane", year: 2023, pick: 84, outcome_summary: "800 rushing yards in 11 games as the No. 84 pick.", story: "a", source: wiki("De'Von_Achane") },
    { player: "Tank Bigsby", year: 2023, pick: 88, outcome_summary: "132 rushing yards on 50 carries as the No. 88 pick.", story: "b", source: wiki("Tank_Bigsby") },
    { player: "Kendre Miller", year: 2023, pick: 71, outcome_summary: "156 rushing yards in 8 games as the No. 71 pick.", story: "b", source: wiki("Kendre_Miller") },
    { player: "Bucky Irving", year: 2024, pick: 125, outcome_summary: "1,122 rushing yards as the No. 125 pick.", story: "a", source: wiki("Bucky_Irving") },
    { player: "Elijah Mitchell", year: 2021, pick: 194, outcome_summary: "963 rushing yards in 11 games as the No. 194 pick.", story: "a", source: wiki("Elijah_Mitchell") },
    { player: "Zamir White", year: 2022, pick: 122, outcome_summary: "70 rushing yards on 17 carries as the No. 122 pick.", story: "b", source: wiki("Zamir_White") },
    { player: "Kyren Williams", year: 2022, pick: 164, outcome_summary: "139 rushing yards in 10 games as the No. 164 pick.", story: "b", source: wiki("Kyren_Williams") },
  ],
  WR: [
    { player: "Justin Jefferson", year: 2020, pick: 22, outcome_summary: "1,400 receiving yards as the No. 22 pick.", story: "a", source: wiki("Justin_Jefferson") },
    { player: "Garrett Wilson", year: 2022, pick: 10, outcome_summary: "1,103 receiving yards and Offensive Rookie of the Year as the No. 10 pick.", story: "a", source: wiki("Garrett_Wilson") },
    { player: "Drake London", year: 2022, pick: 8, outcome_summary: "866 yards as the lead target despite a shaky QB room.", story: "a", source: wiki("Drake_London") },
    { player: "Treylon Burks", year: 2022, pick: 18, outcome_summary: "33 catches for 444 yards as the No. 18 pick.", story: "b", source: wiki("Treylon_Burks") },
    { player: "Quentin Johnston", year: 2023, pick: 21, outcome_summary: "38 catches for 431 yards as the No. 21 pick.", story: "b", source: wiki("Quentin_Johnston") },
    { player: "Ladd McConkey", year: 2024, pick: 34, outcome_summary: "82 catches for 1,149 yards as the No. 34 pick.", story: "a", source: wiki("Ladd_McConkey") },
    { player: "Rashee Rice", year: 2023, pick: 55, outcome_summary: "79 catches for 938 yards as the No. 55 pick.", story: "a", source: wiki("Rashee_Rice") },
    { player: "Skyy Moore", year: 2022, pick: 54, outcome_summary: "22 catches for 250 yards as the No. 54 pick.", story: "b", source: wiki("Skyy_Moore") },
    { player: "Jalen Tolbert", year: 2022, pick: 88, outcome_summary: "2 catches for 12 yards in 8 games as the No. 88 pick.", story: "b", source: wiki("Jalen_Tolbert") },
    { player: "Puka Nacua", year: 2023, pick: 177, outcome_summary: "105 catches for 1,486 yards as the No. 177 pick.", story: "a", source: wiki("Puka_Nacua") },
    { player: "Amon-Ra St. Brown", year: 2021, pick: 112, outcome_summary: "90 catches for 912 yards as the No. 112 pick.", story: "a", source: wiki("Amon-Ra_St._Brown") },
    { player: "Romeo Doubs", year: 2022, pick: 132, outcome_summary: "42 catches for 425 yards in 13 games as the No. 132 pick.", story: "b", source: wiki("Romeo_Doubs") },
  ],
  TE: [
    { player: "Kyle Pitts", year: 2021, pick: 4, outcome_summary: "1,026 receiving yards as the No. 4 pick.", story: "a", source: wiki("Kyle_Pitts") },
    { player: "T.J. Hockenson", year: 2019, pick: 8, outcome_summary: "32 catches for 367 yards in 12 games as the No. 8 pick.", story: "b", source: wiki("T._J._Hockenson") },
    { player: "Sam LaPorta", year: 2023, pick: 34, outcome_summary: "86 catches for 889 yards as the No. 34 pick.", story: "a", source: wiki("Sam_LaPorta") },
    { player: "Michael Mayer", year: 2023, pick: 35, outcome_summary: "A slow rookie year: 27 catches as the No. 35 pick.", story: "b", source: wiki("Michael_Mayer_(American_football)") },
    { player: "Trey McBride", year: 2022, pick: 55, outcome_summary: "29 catches for 265 yards as the No. 55 pick.", story: "b", source: wiki("Trey_McBride") },
    { player: "George Kittle", year: 2017, pick: 146, outcome_summary: "43 catches for 515 yards as the No. 146 pick.", story: "a", source: wiki("George_Kittle") },
    { player: "Jake Ferguson", year: 2022, pick: 129, outcome_summary: "19 catches for 174 yards as the No. 129 pick.", story: "b", source: wiki("Jake_Ferguson_(American_football)") },
  ],
};

export function stripSource(rows: SourcedComparator[]): InflectionComparator[] {
  return rows.map(({ player, year, outcome_summary, story }) => ({
    player,
    year,
    outcome_summary,
    story,
  }));
}

/** Comparators for a rookie at `position` drafted in `pick`'s tier; empty when none are curated. */
export function rookieComparatorsFor(position: Position, pick: number | null | undefined): InflectionComparator[] {
  const tier = draftTierOf(pick);
  return stripSource((ROOKIE_SOURCED[position] ?? []).filter((r) => draftTierOf(r.pick) === tier));
}

export const ALL_SOURCED_COMPARATORS: SourcedComparator[] = [
  ...AGING_RB_SOURCED,
  ...AGING_WR_SOURCED,
  ...AGING_TE_SOURCED,
  ...AGING_QB_SOURCED,
  ...POST_INJURY_SOURCED,
  ...Object.values(ROOKIE_SOURCED).flatMap((r) => r ?? []),
];
