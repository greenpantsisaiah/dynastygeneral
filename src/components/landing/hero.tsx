import Link from "next/link";
import { Ticker } from "@/components/ui/ticker";
import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { SampleTeams } from "@/components/landing/sample-teams";
import { SampleOffseason } from "@/components/landing/sample-offseason";
import { SampleTeamType } from "@/components/landing/sample-team-type";
import type { LandingSeason } from "@/lib/landing/season-lead";
import { priceShort } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { MESSAGE_TEST_BUTTON, armHeadline, type MessageArm } from "@/lib/landing/message-test";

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
  arm = null,
  season = "in_season",
  offseasonCard = season === "offseason",
}: {
  shortPhoneSub?: boolean;
  /** Homepage message test arm (flag ad_message_test), from the ad's URL. */
  arm?: MessageArm | null;
  /** EXP-M4 (#808): in the offseason the email line and the lead sample are the offseason ones. */
  season?: LandingSeason;
  /** The offseason card leads only while it renders on a reader's own league (C-062). */
  offseasonCard?: boolean;
}) {
  if (arm) return <MessageArmHero arm={arm} season={season} offseasonCard={offseasonCard} />;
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
                Advice on picks, trades and lineups for every Sleeper
                league you&apos;re in. Type your username to see yours.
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

            <BriefSignupForm priceTag={priceShort(founderProOpen())} season={season} />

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
            <LeadSample card={offseasonCard} season={season} />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Hero for one arm of the homepage message test (bet 1, 2026-12-08). Paid
 * visitors see the arm's headline and the line under it, then the form
 * straight away (the default hero put the button below a 390px screen,
 * issue #487). Everything except those two lines is the same on all three
 * arms: the ticker, the form, the button, the links and the sample teams.
 */
function MessageArmHero({ arm, season, offseasonCard }: { arm: MessageArm; season: LandingSeason; offseasonCard: boolean }) {
  return (
    <section className="relative overflow-hidden border-b border-border-soft" data-arm={arm.id}>
      <div className="absolute inset-0 bg-grid opacity-50" />
      <div className="absolute inset-0 bg-glow" />
      <div className="relative mx-auto max-w-6xl px-6 pt-6 pb-16 sm:pt-16 sm:pb-24">
        <Ticker label="Sleeper · every league you're in" />

        <div className="mt-4 grid items-start gap-10 sm:mt-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div>
            <h1 className="text-[28px] font-semibold leading-[1.1] tracking-tight text-foreground sm:text-5xl">
              {armHeadline(arm, { season, offseasonCard })}
            </h1>
            <p className="mt-3 max-w-xl text-base leading-snug text-muted sm:text-lg">{arm.subhead}</p>

            <BriefSignupForm priceTag={priceShort(founderProOpen())} submitLabel={MESSAGE_TEST_BUTTON} season={season} />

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
            <LeadSample card={offseasonCard} season={season} />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The right column. In season: the team tiles. In the offseason: the
 * offseason card /offseason shows (C-062) while it renders on a reader's own
 * league; after Sleeper's rollover (about February to August) the team-type
 * card, which holds all offseason (no week, odds or lineup move; C-073 to
 * C-075). The in-season tiles never sit under the offseason email line
 * (design-qa round 2 on #808).
 */
function LeadSample({ card, season }: { card: boolean; season: LandingSeason }) {
  if (card) return <SampleOffseason />;
  return season === "offseason" ? <SampleTeamType /> : <SampleTeams />;
}
