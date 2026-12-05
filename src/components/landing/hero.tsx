import Link from "next/link";
import { Ticker } from "@/components/ui/ticker";
import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { SampleTeams } from "@/components/landing/sample-teams";

/**
 * Hero, rebuilt 2026-11-29 around the payoff (Isaiah: the page never
 * said it characterizes where your team stands, never showed the best
 * visuals, and gave nobody a reason to just type a username and see).
 *
 * One promise: type your Sleeper username, see every team you have. The
 * username field comes first; the signup lands straight on the /home
 * preview of those leagues. The right column is the real `YourTeams`
 * tile component with made-up leagues (sample-teams.tsx).
 */
export function Hero({
  shortPhoneSub = false,
  adLeagues = false,
}: {
  shortPhoneSub?: boolean;
  /** Paid-ad visitors (flag ad_landing_leagues_hero): the ad's own promise, form first. */
  adLeagues?: boolean;
}) {
  if (adLeagues) return <AdLeaguesHero />;
  return (
    <section className="relative overflow-hidden border-b border-border-soft">
      <div className="absolute inset-0 bg-grid opacity-50" />
      <div className="absolute inset-0 bg-glow" />
      <div className="relative mx-auto max-w-6xl px-6 pt-8 pb-16 sm:pt-16 sm:pb-24">
        <Ticker label="Sleeper · every league you're in" />

        <div className="mt-6 grid items-start gap-10 sm:mt-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div>
            <h1 className="text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">
              What type of team did you actually build?
            </h1>
            {/* EXP-M1 (flag landing_hero_short_sub): one line at phone width. */}
            {shortPhoneSub ? (
              <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:hidden">
                Type your Sleeper username to see yours.
              </p>
            ) : null}
            <p
              className={`mt-4 max-w-xl text-base leading-relaxed text-muted sm:text-lg ${shortPhoneSub ? "hidden sm:block" : ""}`}
            >
              Advice on picks, trades and lineups across every dynasty league
              you&apos;re in. See how each opponent is building, what kind of
              team you built, and your chances to win the title, so you can
              make sharp decisions. Type your Sleeper username to see yours.
            </p>

            <BriefSignupForm />

            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-2">
              <Link href="/how-it-works" className="hover:text-foreground">
                How it works →
              </Link>
              <Link href="/scout" className="hover:text-foreground">
                Scout any manager →
              </Link>
              <Link href="/methodology" className="hover:text-foreground">
                Methodology →
              </Link>
            </div>
          </div>

          <div className="lg:pl-2">
            <SampleTeams />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Hero for paid-ad traffic (launch-test-1, 2026-12-05). The ads promise
 * every league on one page with odds, best and thinnest group and the
 * rival (claim C-018) and odds from 5,000 simulated seasons (C-007); the
 * default hero asked a different question and put the form below the
 * fold at 390px. Here the headline repeats the ad, the form follows it
 * directly, and the detail sits under the form. Text is the approved
 * register wording, word for word where it is a claim.
 */
/** Ad hero lines. Headline C-031 and subhead C-032 in docs/team/claims-register.md. */
export const AD_HERO_HEADLINE = "Your title odds in every league you're in, on one page.";
export const AD_HERO_SUBHEAD = "Redraft or dynasty, any Sleeper league.";
/** The ads sell odds; the button names what the visitor gets next (/home odds tiles). */
export const AD_HERO_BUTTON = "Show my odds";

function AdLeaguesHero() {
  return (
    <section className="relative overflow-hidden border-b border-border-soft">
      <div className="absolute inset-0 bg-grid opacity-50" />
      <div className="absolute inset-0 bg-glow" />
      <div className="relative mx-auto max-w-6xl px-6 pt-6 pb-16 sm:pt-16 sm:pb-24">
        <Ticker label="Sleeper · every league you're in" />

        <div className="mt-4 grid items-start gap-10 sm:mt-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div>
            <h1 className="text-[28px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-5xl">
              {AD_HERO_HEADLINE}
            </h1>
            <p className="mt-2 max-w-xl whitespace-nowrap text-[15px] leading-snug text-muted sm:mt-3 sm:whitespace-normal sm:text-lg">
              {AD_HERO_SUBHEAD}
            </p>

            <BriefSignupForm submitLabel={AD_HERO_BUTTON} />

            <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
              Type your Sleeper username and see every league you&apos;re in
              on one page: playoff and title odds, your best and thinnest
              position group against the league, and the rival you&apos;re
              chasing. Playoff and title odds come from 5,000 simulated
              seasons of each league.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-2">
              <Link href="/scout" className="hover:text-foreground">
                Scout any manager →
              </Link>
              <Link href="/how-it-works" className="hover:text-foreground">
                How it works →
              </Link>
              <Link href="/methodology" className="hover:text-foreground">
                Methodology →
              </Link>
            </div>
          </div>

          <div className="lg:pl-2">
            <SampleTeams />
          </div>
        </div>
      </div>
    </section>
  );
}
