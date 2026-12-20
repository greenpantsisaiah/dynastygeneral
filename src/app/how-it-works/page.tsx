import Image from "next/image";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { SampleTeams } from "@/components/landing/sample-teams";
import { SampleTradeCard } from "@/components/landing/sample-trade-card";
import { SampleGameDay } from "@/components/landing/sample-game-day";
import { priceLine } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { howItWorksFor, type HowStep } from "@/lib/landing/how-it-works";
import { SampleTeamType } from "@/components/landing/sample-team-type";
import { loadLandingSeason } from "@/lib/landing/season-lead-load";
import type { LandingSeason } from "@/lib/landing/season-lead";
import { PLAN_CARD_CAPTION } from "@/lib/landing/founder-story";

/**
 * /how-it-works, rewritten 2026-12-10 (issue #379, marketing lead Thursday
 * run). The old page described the May product (Decision Quadrant, Live
 * Strategy Board, "MyFantasyLeague next", "RB cliff at 27"). Every sentence
 * of copy now comes from an approved claims-register row
 * (src/lib/landing/how-it-works.ts, checked by evals/how-it-works.test.tsx),
 * and every visual is the same real component the homepage renders.
 * Season (issue #912): the homepage's own read (`loadLandingSeason`) picks the
 * copy, so in the offseason the page promises only what an offseason reader gets.
 */
export const revalidate = 86400;

export async function generateMetadata() {
  const { intro } = howItWorksFor((await loadLandingSeason()).season);
  return {
    title: "How It Works",
    description: intro,
    alternates: { canonical: "/how-it-works" },
  };
}

export default async function HowItWorksPage() {
  const season = (await loadLandingSeason()).season;
  const { intro, steps } = howItWorksFor(season);
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <section className="border-b border-border-soft">
          <div className="mx-auto max-w-5xl px-6 pt-10 pb-10 sm:pt-20 sm:pb-14">
            <Ticker label="How it works · what you get" />
            <h1 className="mt-6 max-w-3xl text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
              What you get from one Sleeper username.
            </h1>
            <p className="mt-5 max-w-3xl text-base leading-relaxed text-muted sm:text-lg">{intro}</p>
            <Link
              href="/#start"
              className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110"
            >
              See your teams
            </Link>
          </div>
        </section>

        {steps.map((s, i) => (
          <Step key={s.id} step={s} n={i + 1} season={season} />
        ))}

        <section className="border-b border-border-soft bg-surface/30">
          <div className="mx-auto max-w-4xl px-6 py-14 text-center">
            <h2 className="text-2xl font-semibold text-foreground sm:text-3xl">See it on your league</h2>
            <p className="mt-3 text-muted">{priceLine(founderProOpen())}</p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <Link
                href="/#start"
                className="inline-flex h-11 items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110"
              >
                See your teams
              </Link>
              <Link
                href="/built-by"
                className="inline-flex h-11 items-center justify-center rounded-md border border-border-strong bg-surface px-6 text-sm font-medium text-foreground transition hover:border-accent/60 hover:text-accent"
              >
                Who built this →
              </Link>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}

function Step({ step, n, season }: { step: HowStep; n: number; season: LandingSeason }) {
  const visual = visualFor(step.id, season);
  return (
    <section className="border-b border-border-soft" data-step={step.id}>
      <div
        className={`mx-auto grid max-w-6xl items-start gap-8 px-6 py-12 grid-cols-[minmax(0,1fr)] ${
          visual ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12" : ""
        }`}
      >
        <div className="lg:pt-2 max-w-xl">
          <div className="font-mono text-xs uppercase tracking-[0.18em] text-accent">Step {n}</div>
          <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">{step.kicker}</div>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{step.title}</h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted sm:text-base">
            {step.lines.map((l) => (
              <p key={l.text}>{l.text}</p>
            ))}
          </div>
          {step.id === "numbers" && (
            <Link href="/methodology" className="mt-4 inline-block text-sm text-accent hover:brightness-110">
              Methodology →
            </Link>
          )}
        </div>
        {visual && <div className="min-w-0">{visual}</div>}
      </div>
    </section>
  );
}

/** In the offseason the teams step shows the homepage's offseason sample, and the Tuesday trade card (an in-season email) is not shown. */
function visualFor(id: HowStep["id"], season: LandingSeason) {
  if (id === "teams") return season === "offseason" ? <SampleTeamType /> : <SampleTeams />;
  if (id === "plan") {
    // The plan-card image is an in-season capture ("Trades closed after week 12 ... This week: root for ...",
    // "Keep playing your best lineup every week"), so the offseason shows no visual here (#912; same class as #905).
    if (season === "offseason") return null;
    return (
      <figure className="mx-auto max-w-[420px]">
        <Image
          src="/landing/founder/plan-card.png"
          alt="A Patient build plan card: 9th of 12 in roster value and 3rd in future picks, 6 future 1sts, hold until trades reopen, and root against the team whose 1st it holds."
          width={792}
          height={1494}
          className="h-auto w-full rounded-xl"
        />
        <figcaption className="mt-2 text-xs text-muted-2">{PLAN_CARD_CAPTION}</figcaption>
      </figure>
    );
  }
  if (id === "tuesday") return season === "offseason" ? null : <SampleTradeCard />;
  if (id === "gameday") return <SampleGameDay />;
  return null;
}
