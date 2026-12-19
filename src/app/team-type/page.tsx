/**
 * "What kind of dynasty team do you have?" (Isaiah 2026-12-14, go 2026-12-19):
 * the landing for the team-type ad set. Same username-first flow as /my-league
 * (issue #591): the visitor types one thing and lands on their scouted league
 * at their own team's card, which prints the same "What it means" lines this
 * page shows. Under the form: a labeled made-up sample of that card, the nine
 * builds and the six plans in the engine's own words, and the builds map.
 * Design note: docs/design/2026-12-19-team-type.md.
 */

import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { ScoutUsernameForm } from "@/components/scout/scout-username-form";
import { SampleBuilds } from "@/components/landing/sample-builds";
import { SampleTeamType, SAMPLE_TEAM_TYPE } from "@/components/landing/sample-team-type";
import { AGE_BAND_RANGE, AGE_WORD, BUILD_AGE_ORDER, BUILD_MEANS, BUILD_ROSTERS_MEASURED, BUILD_STAR_ORDER, BUILD_TOP_N, STAR_BAND_RANGE, STAR_WORD, buildShortName } from "@/lib/strategy/build/bands";
import { PLAN_ORDER, planDefinition, planName } from "@/lib/strategy/posture/plan";
import {
  TEAM_TYPE_BOTTOM_LINK,
  TEAM_TYPE_BUILDS_HEADING,
  TEAM_TYPE_BUILDS_INTRO,
  TEAM_TYPE_BUTTON,
  TEAM_TYPE_CLOSE_HEADING,
  TEAM_TYPE_HEADLINE,
  TEAM_TYPE_MAP_HEADING,
  TEAM_TYPE_PATH,
  TEAM_TYPE_PLANS_HEADING,
  TEAM_TYPE_PLANS_INTRO,
  TEAM_TYPE_SUBHEAD,
  TEAM_TYPE_TICKER,
} from "@/lib/landing/team-type-copy";

export const metadata: Metadata = {
  title: "What kind of dynasty team do you have?",
  description: TEAM_TYPE_SUBHEAD,
  alternates: { canonical: TEAM_TYPE_PATH },
};

const cap = (s: string) => s.replace(/^./, (m) => m.toUpperCase());

export default function TeamTypePage() {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto max-w-2xl px-5 pt-8 pb-16 sm:px-6 sm:pt-16">
          <Ticker label={TEAM_TYPE_TICKER} />
          <h1 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">{TEAM_TYPE_HEADLINE}</h1>
          <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">{TEAM_TYPE_SUBHEAD}</p>
          <ScoutUsernameForm submitLabel={TEAM_TYPE_BUTTON} hash="you" />

          <div className="mt-10">
            <SampleTeamType />
          </div>

          <section id="start" className="mt-6 rounded-xl border border-border-strong bg-surface p-5">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">{TEAM_TYPE_CLOSE_HEADING}</h2>
            <ScoutUsernameForm submitLabel={TEAM_TYPE_BUTTON} hash="you" />
          </section>

          <section className="mt-12" data-testid="nine-builds">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_BUILDS_HEADING}</h2>
            <p className="mt-2 text-sm text-muted">{TEAM_TYPE_BUILDS_INTRO}</p>
            <div className="mt-4 grid grid-cols-[auto_1fr_1fr_1fr] gap-1.5 text-center">
              <span />
              {BUILD_STAR_ORDER.map((s) => (
                <div key={s} className="px-1 pb-1">
                  <p className="text-sm font-semibold capitalize text-foreground">{STAR_WORD[s]}</p>
                  <p className="font-mono text-[10px] leading-tight text-muted-2">top 3 hold {STAR_BAND_RANGE[s]}</p>
                </div>
              ))}
              {BUILD_AGE_ORDER.map((a) => (
                <div key={a} className="contents">
                  <div className="flex max-w-[5.5rem] flex-col justify-center pr-1 text-left">
                    <p className="text-sm font-semibold text-foreground">{AGE_WORD[a]}</p>
                    <p className="font-mono text-[10px] leading-tight text-muted-2">core age {AGE_BAND_RANGE[a]}</p>
                  </div>
                  {BUILD_STAR_ORDER.map((s) => {
                    const mine = a === SAMPLE_TEAM_TYPE.ageBand && s === SAMPLE_TEAM_TYPE.starBand;
                    return (
                      <div
                        key={s}
                        data-build={`${a}-${s}`}
                        title={BUILD_MEANS[a][s]}
                        className={`flex min-h-16 flex-col items-center justify-center rounded-lg border px-1 py-2 ${mine ? "border-accent/60 bg-accent/5" : "border-border-soft bg-surface"}`}
                      >
                        <p className="text-sm font-semibold leading-tight text-foreground">{buildShortName({ ageBand: a, starBand: s })}</p>
                        {mine && <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-accent">The sample</p>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-2">
              {`Core age is the value-weighted age of a roster's ${BUILD_TOP_N} most valuable players. The cutoffs are the thirds of the ${BUILD_ROSTERS_MEASURED} rosters we measured, not of your league. Your best and thinnest position groups are then named, like "WR-led, light at TE".`}
            </p>
          </section>

          <section className="mt-12" data-testid="six-plans">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_PLANS_HEADING}</h2>
            <p className="mt-2 text-sm text-muted">{TEAM_TYPE_PLANS_INTRO}</p>
            <ul className="mt-4 divide-y divide-border-soft rounded-xl border border-border-soft bg-surface">
              {PLAN_ORDER.map((c) => (
                <li key={c} className="px-4 py-2.5 text-sm leading-snug text-muted">
                  <span className="font-semibold text-foreground">{planName(c)}.</span> {cap(planDefinition(c))}.
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_MAP_HEADING}</h2>
            <div className="mt-4">
              <SampleBuilds />
            </div>
            <p className="mt-6 text-sm">
              <a href="#start" className="font-semibold text-accent underline underline-offset-4">
                {TEAM_TYPE_BOTTOM_LINK}
              </a>
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
