import Link from "next/link";
import { Ticker } from "@/components/ui/ticker";
import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import { SampleTeams } from "@/components/landing/sample-teams";

/**
 * Hero, rebuilt 2026-11-29 around the payoff (Isaiah: the page never
 * said it characterizes where your team stands, never showed the best
 * visuals, and gave nobody a reason to just type a username and see).
 *
 * Ad funnel audit (Dec 5): the headline now matches the three Meta
 * ads (odds, every league, one page) and names redraft as well as dynasty;
 * copy is register rows C-018 + C-007. Phones get a one-line subhead so the
 * form is above the fold at 390px.
 *
 * One promise: type your Sleeper username, see every team you have. The
 * username field comes first; the signup lands straight on the /home
 * preview of those leagues. The right column is the real `YourTeams`
 * tile component with made-up leagues (sample-teams.tsx).
 */
export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-border-soft">
      <div className="absolute inset-0 bg-grid opacity-50" />
      <div className="absolute inset-0 bg-glow" />
      <div className="relative mx-auto max-w-6xl px-6 pt-8 pb-16 sm:pt-16 sm:pb-24">
        <Ticker label="Sleeper · every league you're in" />

        <div className="mt-6 grid items-start gap-10 sm:mt-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div>
            <h1 className="text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">
              Your title odds in every league you&apos;re in, on one page.
            </h1>
            {/* Phones get one line so the signup form sits above the fold at
                390px (ad funnel audit; EXP-M1 retired into this). */}
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:hidden">
              Redraft or dynasty. Type your Sleeper username to see yours.
            </p>
            <p className="mt-4 hidden max-w-xl text-base leading-relaxed text-muted sm:block sm:text-lg">
              Redraft or dynasty. Type your Sleeper username and see every
              league you&apos;re in on one page: playoff and title odds from
              5,000 simulated seasons, your best and thinnest position group
              against the league, and the rival you&apos;re chasing. Then see
              how each opponent is building.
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
