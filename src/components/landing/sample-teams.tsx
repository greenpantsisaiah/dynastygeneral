import { YourTeams, type TeamTile } from "@/components/home/decision-feed";

/**
 * Homepage sample of the "Your teams" tiles on /home (2026-11-29).
 *
 * Rendered by the SAME `YourTeams` component the app uses, so the sample
 * cannot drift from the real tile. League and manager names are made up
 * (never a real league-mate's username); numbers are illustrative and use
 * the app's own formats: odds rounded to 5 points by `fmtPct`, posture
 * headlines from `classifyRosterPosture`, one dot per team in the group
 * strip.
 */
const SAMPLE_TILES: TeamTile[] = [
  {
    leagueId: "sample-1",
    leagueName: "Couch GMs Dynasty",
    chip: "Contender",
    note: "Your window is open now. Defend it.",
    playoff: { pct: 0.9, label: "90%" },
    title: { pct: 0.25, label: "25%" },
    best: { position: "WR", rank: 1, total: 12 },
    thinnest: { position: "TE", rank: 10, total: 12 },
    rival: {
      manager: "Taco Tuesday",
      record: "9-3",
      myRecord: "8-4",
      titleLabel: "30%",
      myTitleLabel: "25%",
      titlePct: 0.3,
      myTitlePct: 0.25,
      gamesBack: 1,
      favorite: false,
    },
    order: 0.25,
  },
  {
    leagueId: "sample-2",
    leagueName: "Bar League Dynasty",
    chip: "Win-now",
    note: "Close to contention. Peak projects 2027.",
    playoff: { pct: 0.55, label: "55%" },
    title: { pct: 0.15, label: "15%" },
    best: { position: "RB", rank: 3, total: 10 },
    thinnest: { position: "QB", rank: 8, total: 10 },
    rival: {
      manager: "Dad Bod Squad",
      record: "6-6",
      myRecord: "7-5",
      titleLabel: "10%",
      myTitleLabel: "15%",
      titlePct: 0.1,
      myTitlePct: 0.15,
      gamesBack: -1,
      favorite: true,
    },
    order: 0.15,
  },
  {
    leagueId: "sample-3",
    leagueName: "Superflex Startup",
    chip: "Rebuilder",
    note: "Patient build. War year projects 2028.",
    playoff: { pct: 0.05, label: "5%" },
    title: { pct: 0.01, label: "<2%" },
    best: { position: "QB", rank: 2, total: 12 },
    thinnest: { position: "RB", rank: 12, total: 12 },
    rival: null,
    order: 0.01,
  },
];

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
        <YourTeams teams={SAMPLE_TILES} leagueHref={() => "#start"} />
      </div>
    </div>
  );
}
