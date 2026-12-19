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
import { AGE_WORD, BUILD_AGE_BANDS, BUILD_AGE_ORDER, BUILD_MEANS, BUILD_STAR_BANDS, BUILD_STAR_ORDER, buildShortName, type AgeBand } from "@/lib/strategy/build/bands";
import { PLAN_ORDER, planDefinition, planJob, planName } from "@/lib/strategy/posture/plan";
import {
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

/** The age cutoffs in words, from the classifier's own bands. */
const AGE_NOTE: Record<AgeBand, string> = {
  young: `Core age ${BUILD_AGE_BANDS[0]} or under`,
  prime: `Core age over ${BUILD_AGE_BANDS[0]}, up to ${BUILD_AGE_BANDS[1]}`,
  veteran: `Core age over ${BUILD_AGE_BANDS[1]}`,
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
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

          <section className="mt-12" data-testid="nine-builds">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_BUILDS_HEADING}</h2>
            <p className="mt-2 text-sm text-muted">{TEAM_TYPE_BUILDS_INTRO}</p>
            <div className="mt-4 flex flex-col gap-3">
              {BUILD_AGE_ORDER.map((a) => (
                <div key={a} className="rounded-xl border border-border-soft bg-surface p-4">
                  <p className="font-serif text-lg text-foreground">{AGE_WORD[a]}</p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">{AGE_NOTE[a]}</p>
                  <ul className="mt-3 flex flex-col gap-3">
                    {BUILD_STAR_ORDER.map((s) => {
                      const mine = a === SAMPLE_TEAM_TYPE.ageBand && s === SAMPLE_TEAM_TYPE.starBand;
                      return (
                        <li key={s} data-build={`${a}-${s}`} className={mine ? "-mx-2 rounded-md border border-accent/60 bg-accent/5 p-2" : undefined}>
                          <p className="text-sm font-semibold text-foreground">
                            {buildShortName({ ageBand: a, starBand: s })}
                            {mine && <span className="ml-2 font-mono text-[10px] font-normal uppercase tracking-[0.14em] text-accent">The sample team</span>}
                          </p>
                          <p className="mt-0.5 text-sm leading-snug text-muted">{BUILD_MEANS[a][s]}</p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-2">
              Core age is the value-weighted age of a roster&apos;s 15 most valuable players. Stars: the top 3 hold over {pct(BUILD_STAR_BANDS[1])} of that core&apos;s value. Deep: {pct(BUILD_STAR_BANDS[0])} or less. Your best and
              thinnest position groups are then named, like &quot;WR-led, light at TE&quot;.
            </p>
          </section>

          <section className="mt-12" data-testid="six-plans">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_PLANS_HEADING}</h2>
            <p className="mt-2 text-sm text-muted">{TEAM_TYPE_PLANS_INTRO}</p>
            <ul className="mt-4 divide-y divide-border-soft rounded-xl border border-border-soft bg-surface">
              {PLAN_ORDER.map((c) => (
                <li key={c} className="p-4">
                  <p className="text-sm font-semibold text-foreground">{planName(c)}</p>
                  <p className="mt-0.5 text-sm leading-snug text-muted">
                    {cap(planDefinition(c))}. <span className="text-foreground">{planJob(c)}</span>
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{TEAM_TYPE_MAP_HEADING}</h2>
            <div className="mt-4">
              <SampleBuilds />
            </div>
          </section>

          <section id="start" className="mt-12 rounded-xl border border-border-strong bg-surface p-5">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">{TEAM_TYPE_CLOSE_HEADING}</h2>
            <ScoutUsernameForm submitLabel={TEAM_TYPE_BUTTON} hash="you" />
          </section>
        </div>
      </main>
    </>
  );
}
