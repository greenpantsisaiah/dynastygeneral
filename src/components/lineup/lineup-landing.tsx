import Link from "next/link";
import type { LineupLanding } from "@/lib/email/game-day/landing";

/** The per-league lineup page body (/lineup/{id}); see lib/email/game-day/links.ts. */
export function LineupLandingView({ v }: { v: LineupLanding }) {
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">
        {v.week ? `Week ${v.week} lineup` : "Lineup"} · {v.leagueName}
      </p>
      <h1 className="mt-2 font-serif text-2xl font-semibold leading-snug">{v.matchup ?? v.leagueName}</h1>
      {v.stakes && <p className="mt-2 text-sm text-muted">{v.stakes}</p>}
      <div className={`mt-4 rounded-lg px-4 py-3 text-base text-foreground ${v.verb === "Fix" ? "border-2 border-accent" : "bg-accent/10"}`}>
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">{v.verb === "Fix" ? "Change before kickoff" : "Lineup call"}</p>
        <p className="mt-1">{v.call}</p>
      </div>
      <a href={v.sleeperHref} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-semibold text-background">
        Open {v.leagueName} in Sleeper →
      </a>
      <p className="mt-2 text-sm text-muted">{v.handoff}</p>
      <p className="mt-6 text-xs text-muted-2">Dynasty General can&apos;t change Sleeper lineups for you. Injury status comes from Sleeper and can change before kickoff.</p>
      <Link href="/home#lineups" className="mt-4 inline-block text-sm font-semibold text-accent hover:underline">
        All your lineups →
      </Link>
    </div>
  );
}
