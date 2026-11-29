import Link from "next/link";
import type { LineupLanding } from "@/lib/email/game-day/landing";

/** The per-league lineup page body (/lineup/{id}); see lib/email/game-day/links.ts. */
/** The Sleeper button sits above the call so it is on the first phone screen, clear of the fixed What's new ribbon. */
export function LineupLandingView({ v }: { v: LineupLanding }) {
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-8 pb-32">
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">
        {v.week ? `Week ${v.week} lineup` : "Lineup"} · {v.leagueName}
      </p>
      <h1 className="mt-2 font-serif text-2xl font-semibold leading-snug">
        {/* Keep each side together so a record never breaks as "(2-" / "9)". */}
        {(v.matchup ?? v.leagueName).split(" vs ").map((side, i) => (
          <span key={i}>
            {i > 0 && " vs "}
            <span className="whitespace-nowrap">{side}</span>
          </span>
        ))}
      </h1>
      {v.stakes && <p className="mt-2 text-sm text-muted">{v.stakes}</p>}
      <a href={v.sleeperHref} className={`mt-4 inline-flex min-h-11 items-center rounded-lg px-4 font-semibold ${v.primary ? "bg-accent text-background" : "border border-border-strong text-foreground"}`}>
        Open {v.leagueName} in Sleeper →
      </a>
      <p className="mt-2 text-sm text-muted">{v.handoff}</p>
      <div className={`mt-5 rounded-lg px-4 py-3 text-base text-foreground ${v.verb === "Fix" ? "border-2 border-accent" : "bg-accent/10"}`}>
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">{v.verb === "Fix" ? "Change before kickoff" : "Lineup call"}</p>
        <p className="mt-1">{v.call}</p>
      </div>
      <p className="mt-6 text-xs text-muted-2">Dynasty General can&apos;t change Sleeper lineups for you. Injury status comes from Sleeper and can change before kickoff.</p>
      <Link href="/home#lineups" className="mt-4 inline-block text-sm font-semibold text-accent hover:underline">
        All your lineups →
      </Link>
    </div>
  );
}
