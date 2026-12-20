/**
 * The email ask at the end of a scouted league (/my-league/{username}).
 * Isaiah 2026-12-10: show what the email brings, not only the other leagues:
 * the Tuesday week table and the game-day email, each with its sample, then
 * the email-only form (the username rides along). Copy: C-058 (heading, ask,
 * perk titles), C-011 and C-055 (perk lines). Shared by the page and
 * scripts/render-league-scout.tsx, so the screenshots are the page.
 *
 * In the offseason (Sleeper post or off, the homepage's `landingReadFor`, #881) Game Day
 * stops and only dynasty and keeper leagues get the Tuesday offseason brief (#264), so the
 * ask sells that brief alone, in the homepage's words (C-077), and the form's lines under the
 * field and after signup read the offseason ones.
 */

import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { SampleWeekResults } from "@/components/landing/sample-week-results";
import { SampleGameDay } from "@/components/landing/sample-game-day";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { OFFSEASON_BRIEF_HEADING, OFFSEASON_BRIEF_KICKER, OFFSEASON_BRIEF_LINES, type LandingSeason } from "@/lib/landing/season-lead";
import { SCOUT_EMAIL_BUTTON, SCOUT_EMAIL_HEADING, SCOUT_EMAIL_OPENS, scoutEmailAsk, scoutEmailPerks } from "@/lib/landing/league-scout-copy";

export function ScoutEmailAsk({ username, priceTag, season = "in_season" }: { username: string; priceTag: string; season?: LandingSeason }) {
  if (season === "offseason") {
    return (
      <section className="mt-2 rounded-xl border border-accent/40 bg-accent/5 p-4 sm:p-6" data-section="scout-email-offseason">
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">{OFFSEASON_BRIEF_KICKER}</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground">{OFFSEASON_BRIEF_HEADING}</h2>
        {/* The main promise first: the email opens every league (C-058). */}
        <p className="mt-1 text-sm text-muted">{SCOUT_EMAIL_OPENS}</p>
        <ul className="mt-4 grid gap-3 text-sm leading-relaxed text-muted lg:grid-cols-2">
          {OFFSEASON_BRIEF_LINES.map((l) => (
            <li key={l.title} style={{ textWrap: "pretty" }}>
              <span className="font-semibold text-foreground">{l.title}</span> {l.line}
            </li>
          ))}
        </ul>
        <div className="mt-5">
          <BriefSignupForm priceTag={priceTag} submitLabel={SCOUT_EMAIL_BUTTON} knownUsername={username} season="offseason" />
        </div>
      </section>
    );
  }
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
