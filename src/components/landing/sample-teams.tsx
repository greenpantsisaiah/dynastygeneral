import { YourTeams, type TeamTile } from "@/components/home/decision-feed";
import { planName } from "@/lib/strategy/posture/plan";
import { teamTile, type LeagueCharacter } from "@/lib/decisions/character";
import { sampleYears } from "@/lib/landing/sample-time";

/**
 * Homepage sample of the "Your teams" tiles on /home (2026-11-29).
 *
 * Rendered by the SAME `YourTeams` component the app uses, so the sample
 * cannot drift from the real tile. League and manager names are made up
 * (never a real league-mate's username); numbers are illustrative and use
 * the app's own formats: odds rounded to 5 points by `fmtPct`, posture
 * headlines from `classifyRosterPosture`, the fact sentence from
 * `characterSentence`, one dot per team in the group strip.
 */
type SampleCharacter = { id: string; name: string; c: LeagueCharacter; move?: string };

/** Years come from the current season (`sampleYears`), never literals, so the sample never ages. */
export function sampleCharacters(now: Date): SampleCharacter[] {
  const y = sampleYears(now);
  return [
  {
    id: "sample-1",
    name: "Couch GMs Dynasty",
    c: {
      kind: "dynasty",
      posture: { category: "contender", headline: `1st of 12 in roster value, 4th in future picks: a ${y.season} contender that keeps its picks.` },
      strongest: { position: "WR", rank: 1, total: 12 },
      weakest: { position: "TE", rank: 10, total: 12 },
      me: { wins: 8, losses: 4, ties: 0, playoff_pct: 0.9, title_pct: 0.25 },
      rival: { manager: "Taco Tuesday", wins: 9, losses: 3, ties: 0, title_pct: 0.3 },
    },
    // A contender's first move is a lineup call in the app's own shape
    // (`firstLineupMove`). Never a sell offer, and never to its own title
    // rival (reviewer, 2026-11-30: the sample offered Warren to Taco Tuesday).
    move: "Start Jaylen Warren over Rachaad White by 12:00 PM CT.",
  },
  {
    id: "sample-2",
    name: "Bar League Dynasty",
    c: {
      kind: "dynasty",
      posture: { category: "win_now", headline: `3rd of 10 in roster value but 9th in future picks: the title push is ${y.season}.` },
      strongest: { position: "RB", rank: 3, total: 10 },
      weakest: { position: "QB", rank: 10, total: 10 },
      me: { wins: 7, losses: 5, ties: 0, playoff_pct: 0.8, title_pct: 0.15 },
      rival: { manager: "Dad Bod Squad", wins: 6, losses: 6, ties: 0, title_pct: 0.1 },
    },
  },
  {
    id: "sample-3",
    name: "Superflex Startup",
    c: {
      kind: "dynasty",
      posture: { category: "rebuilder", headline: `${planName("rebuilder")}: 11th of 12 in roster value, 4 future firsts through ${y.fourthDraft}. Title window opens ${y.plus2}.` },
      strongest: { position: "QB", rank: 2, total: 12 },
      weakest: { position: "RB", rank: 12, total: 12 },
      me: { wins: 3, losses: 9, ties: 0, playoff_pct: 0.05, title_pct: 0.01 },
      rival: null,
    },
  },
  ];
}

/** Built by the app's own `teamTile`, so the sample copy follows the real tile rules. */
export function sampleTiles(now: Date): TeamTile[] {
  return sampleCharacters(now).flatMap(({ id, name, c, move }) => {
    const t = teamTile(id, name, c);
    return t ? [{ ...t, move: move ?? null }] : [];
  });
}

/** Today's sample, for tests and lints. Components call `sampleTiles(new Date())` at render. */
export const SAMPLE_CHARACTERS = sampleCharacters(new Date());
export const SAMPLE_TILES = sampleTiles(new Date());

export function SampleTeams() {
  return (
    <div className="min-w-0 sm:rounded-2xl sm:border sm:border-border-strong sm:bg-background/60 sm:p-4 sm:shadow-2xl">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          Sample · your teams page
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
          Made-up leagues
        </span>
      </div>
      {/* minmax(0,1fr) lets the tiles shrink to a phone column. */}
      <div className="[&_ul]:grid-cols-[minmax(0,1fr)]">
        <YourTeams teams={sampleTiles(new Date())} leagueHref={() => "#start"} />
      </div>
    </div>
  );
}
