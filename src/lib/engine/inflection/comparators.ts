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
 * Adding a row: cite a page that states the year and the outcome, keep the
 * outcome to facts that page states, and add `born` when the line names an
 * age. Source pages are the player's public pages on Wikipedia, whose
 * season tables and honors lists carry every number below.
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
  { player: "Marshawn Lynch", year: 2015, outcome_summary: "Cliff at 29: five games, then retired after the season.", story: "b", born: 1986, source: wiki("Marshawn_Lynch") },
  { player: "Chris Johnson", year: 2014, outcome_summary: "Cliff at 29: 663 yards for the Jets.", story: "b", born: 1985, source: wiki("Chris_Johnson_(running_back)") },
  { player: "Steven Jackson", year: 2013, outcome_summary: "Cliff at 30: 543 yards in an injury-hit year.", story: "b", born: 1983, source: wiki("Steven_Jackson_(running_back)") },
];

export const AGING_WR_SOURCED: SourcedComparator[] = [
  { player: "Larry Fitzgerald", year: 2015, outcome_summary: "1,215 yards at age 32.", story: "a", born: 1983, source: wiki("Larry_Fitzgerald") },
  { player: "Antonio Brown", year: 2018, outcome_summary: "1,297 yards at age 30, then one game played in 2019.", story: "a", born: 1988, source: wiki("Antonio_Brown") },
  { player: "Steve Smith Sr.", year: 2014, outcome_summary: "1,065 yards at age 35 with Baltimore.", story: "a", born: 1979, source: wiki("Steve_Smith_Sr.") },
  { player: "Julio Jones", year: 2021, outcome_summary: "Cliff at 32: 434 yards in 10 games with Tennessee.", story: "b", born: 1989, source: wiki("Julio_Jones") },
  { player: "Calvin Johnson", year: 2015, outcome_summary: "Retired at 30 after a 1,214-yard season.", story: "b", born: 1985, source: wiki("Calvin_Johnson_(American_football)") },
];

export const AGING_TE_SOURCED: SourcedComparator[] = [
  { player: "Travis Kelce", year: 2023, outcome_summary: "984 yards at age 34.", story: "a", born: 1989, source: wiki("Travis_Kelce") },
  { player: "Jason Witten", year: 2017, outcome_summary: "63 catches at age 35.", story: "a", born: 1982, source: wiki("Jason_Witten") },
  { player: "Greg Olsen", year: 2018, outcome_summary: "Foot injury limited him to 9 games at 33.", story: "b", born: 1985, source: wiki("Greg_Olsen") },
  { player: "Rob Gronkowski", year: 2018, outcome_summary: "Retired at 29 after an injury-worn career.", story: "b", born: 1989, source: wiki("Rob_Gronkowski") },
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
 * Rookie comparators by position. A position with no curated rows is simply
 * absent from the map: the card shows no comparators for it.
 */
export const ROOKIE_SOURCED: Partial<Record<Position, SourcedComparator[]>> = {
  QB: [
    { player: "Justin Herbert", year: 2020, outcome_summary: "4,336 passing yards and 31 touchdowns as the No. 6 pick.", story: "a", source: wiki("Justin_Herbert") },
    { player: "C.J. Stroud", year: 2023, outcome_summary: "4,108 passing yards and 23 touchdowns as the No. 2 pick.", story: "a", source: wiki("C._J._Stroud") },
    { player: "Zach Wilson", year: 2021, outcome_summary: "9 touchdowns and 11 interceptions as the No. 2 pick.", story: "b", source: wiki("Zach_Wilson") },
    { player: "Anthony Richardson", year: 2023, outcome_summary: "A shoulder injury ended his rookie season after 4 games.", story: "b", source: wiki("Anthony_Richardson_(American_football)") },
  ],
  RB: [
    { player: "Saquon Barkley", year: 2018, outcome_summary: "2,028 yards from scrimmage as the No. 2 pick.", story: "a", source: wiki("Saquon_Barkley") },
    { player: "Jonathan Taylor", year: 2020, outcome_summary: "1,169 rushing yards as the No. 41 pick.", story: "a", source: wiki("Jonathan_Taylor_(American_football)") },
    { player: "Clyde Edwards-Helaire", year: 2020, outcome_summary: "803 rushing yards and 4 touchdowns as the No. 32 pick.", story: "b", source: wiki("Clyde_Edwards-Helaire") },
    { player: "Travis Etienne", year: 2021, outcome_summary: "Missed the whole rookie season with a foot injury.", story: "b", source: wiki("Travis_Etienne") },
  ],
  WR: [
    { player: "Justin Jefferson", year: 2020, outcome_summary: "1,400 receiving yards as the No. 22 pick.", story: "a", source: wiki("Justin_Jefferson") },
    { player: "Garrett Wilson", year: 2022, outcome_summary: "1,103 receiving yards and Offensive Rookie of the Year as the No. 10 pick.", story: "a", source: wiki("Garrett_Wilson") },
    { player: "Drake London", year: 2022, outcome_summary: "866 yards as the lead target despite a shaky QB room.", story: "a", source: wiki("Drake_London") },
    { player: "Treylon Burks", year: 2022, outcome_summary: "33 catches for 444 yards as the No. 18 pick.", story: "b", source: wiki("Treylon_Burks") },
    { player: "Quentin Johnston", year: 2023, outcome_summary: "38 catches for 431 yards as the No. 21 pick.", story: "b", source: wiki("Quentin_Johnston") },
  ],
  TE: [
    { player: "Kyle Pitts", year: 2021, outcome_summary: "1,026 receiving yards as the No. 4 pick.", story: "a", source: wiki("Kyle_Pitts") },
    { player: "Sam LaPorta", year: 2023, outcome_summary: "86 catches, a rookie tight end record, as the No. 34 pick.", story: "a", source: wiki("Sam_LaPorta") },
    { player: "Trey McBride", year: 2022, outcome_summary: "A slow rookie year behind a veteran: 39 catches as the No. 55 pick.", story: "b", source: wiki("Trey_McBride") },
    { player: "Michael Mayer", year: 2023, outcome_summary: "A slow rookie year: 27 catches as the No. 35 pick.", story: "b", source: wiki("Michael_Mayer_(American_football)") },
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

/** Comparators for a rookie at `position`; empty when none are curated. */
export function rookieComparatorsFor(position: Position): InflectionComparator[] {
  return stripSource(ROOKIE_SOURCED[position] ?? []);
}

export const ALL_SOURCED_COMPARATORS: SourcedComparator[] = [
  ...AGING_RB_SOURCED,
  ...AGING_WR_SOURCED,
  ...AGING_TE_SOURCED,
  ...AGING_QB_SOURCED,
  ...POST_INJURY_SOURCED,
  ...Object.values(ROOKIE_SOURCED).flatMap((r) => r ?? []),
];
