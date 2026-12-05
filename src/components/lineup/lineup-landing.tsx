import Link from "next/link";
import type { LineupLanding } from "@/lib/email/game-day/landing";

/**
 * The per-league lineup page body (/lineup/{id}); see lib/email/game-day/links.ts.
 * The main button opens our own league page; Coach is second. Sleeper is a
 * plain secondary link that names no league, because Sleeper's phone app opens
 * whichever league was viewed last (Isaiah, 2026-12-04).
 */
export function LineupLandingView({ v }: { v: LineupLanding }) {
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-8 pb-32">
      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">
        {v.week ? `Week ${v.week} lineup` : "Lineup"} · {v.leagueName}
      </p>
      <h1 className="mt-2 font-serif text-2xl font-semibold leading-snug">
        {/* A long team name must not scroll the page sideways at 390px (Dynasty Disasters measured 435px). */}
        {(v.matchup ?? v.leagueName).split(" vs ").map((side, i) => (
          <span key={i}>
            {i > 0 && " vs "}
            {/* The team name wraps on its words; the record stays whole so it never breaks as "(2-" / "9)". */}
            {(() => {
              const m = side.match(/^(.*?)(\s\([^)]*\))$/);
              return m ? (
                <>
                  <span className="break-words">{m[1]}</span>
                  <span className="whitespace-nowrap">{m[2]}</span>
                </>
              ) : (
                <span className="break-words">{side}</span>
              );
            })()}
          </span>
        ))}
      </h1>
      {v.stakes && <p className="mt-2 text-sm text-muted">{v.stakes}</p>}
      <div className={`mt-4 rounded-lg px-4 py-3 text-base text-foreground ${v.verb === "Fix" ? "border-2 border-accent" : "bg-accent/10"}`}>
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">{v.verb === "Fix" ? "Change before kickoff" : "Lineup call"}</p>
        <p className="mt-1">{v.call}</p>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Link href={v.leagueHref} data-action="primary" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 text-center font-semibold text-background">
          {v.leagueLabel} →
        </Link>
        {v.coachHref && (
          <Link href={v.coachHref} data-action="coach" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong px-4 text-center font-semibold text-foreground">
            Ask Coach about this lineup →
          </Link>
        )}
      </div>
      <div className="mt-6 border-t border-border-soft pt-4">
        <a href={v.sleeperHref} data-action="sleeper" className="text-sm font-semibold text-foreground underline underline-offset-2">
          {v.sleeperLabel} ↗
        </a>
        <p className="mt-1 text-sm text-muted">{v.handoff}</p>
      </div>
      <p className="mt-6 text-xs text-muted-2">Dynasty General can&apos;t change Sleeper lineups for you. Injury status comes from Sleeper and can change before kickoff.</p>
      <Link href="/home#lineups" className="mt-4 inline-block text-sm font-semibold text-accent hover:underline">
        All your lineups →
      </Link>
    </div>
  );
}
