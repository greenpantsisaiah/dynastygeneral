/**
 * The email ask at the end of a scouted league (/my-league/{username}).
 * Isaiah 2026-12-10: show what the email brings, not only the other leagues:
 * the Tuesday week table and the game-day email, each with its sample, then
 * the email-only form (the username rides along). Copy: C-058 (heading, ask,
 * perk titles), C-011 and C-055 (perk lines). Shared by the page and
 * scripts/render-league-scout.tsx, so the screenshots are the page.
 */

import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { SampleWeekResults } from "@/components/landing/sample-week-results";
import { SampleGameDay } from "@/components/landing/sample-game-day";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { SCOUT_EMAIL_BUTTON, SCOUT_EMAIL_HEADING, scoutEmailAsk, scoutEmailPerks } from "@/lib/landing/league-scout-copy";

export function ScoutEmailAsk({ username, priceTag }: { username: string; priceTag: string }) {
  return (
    <section className="mt-2 rounded-xl border border-accent/40 bg-accent/5 p-4 sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">{SCOUT_EMAIL_HEADING}</h2>
      <p className="mt-1 text-sm text-muted">{scoutEmailAsk(GAME_DAY_WEEKDAY)}</p>
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-2">
        {scoutEmailPerks(GAME_DAY_WEEKDAY).map((perk, i) => (
          <div key={perk.title} className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">{perk.when}</div>
            <h3 className="mt-1 text-base font-semibold text-foreground">{perk.title}</h3>
            <p className="mt-1 text-sm text-muted">{perk.line}</p>
            <div className="mt-3">{i === 0 ? <SampleWeekResults /> : <SampleGameDay />}</div>
          </div>
        ))}
      </div>
      <div className="mt-5">
        <BriefSignupForm priceTag={priceTag} submitLabel={SCOUT_EMAIL_BUTTON} knownUsername={username} />
      </div>
    </section>
  );
}
