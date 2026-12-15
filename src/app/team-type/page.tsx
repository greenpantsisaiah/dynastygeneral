/**
 * PROTOTYPE (proposal only, not for merge): "What kind of dynasty team do you
 * have?" landing for the characterize-your-team ad set (Isaiah 2026-12-14).
 * Username first, same flow as /my-league. The sample card and map are one
 * real 12-team dynasty league from the committed snapshot with the league and
 * manager names removed.
 */
import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { ScoutUsernameForm } from "@/components/scout/scout-username-form";
import { BuildMap } from "@/components/home/build-map";
import { AGE_WORD, BUILD_POSITIONS, ROOM_CHIP_CLASS, ROOM_WORD, STAR_WORD, type AgeBand, type StarBand, type TeamBuild } from "@/lib/strategy/build/bands";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { PLAN_ORDER, ordinal, planDefinition, planJob, planName } from "@/lib/strategy/posture/plan";
import league from "./sample-league.json";

export const metadata: Metadata = { title: "What kind of dynasty team do you have?", robots: { index: false, follow: false } };

const BUILDS = league as unknown as TeamBuild[];
const ME = BUILDS.find((b) => b.isMe)!;

/** New copy this page needs (one line per build; would also print on the result card). */
const MEANS: Record<AgeBand, Record<StarBand, string>> = {
  young: {
    deep: "Lots of good young players, no centerpiece yet. Package two of them for one star before they all need a starting spot.",
    even: "A build in progress with time on its side. Hold your picks and let the values climb.",
    stars: "The core is already here. Add cheap veterans the year the stars are ready, not before.",
  },
  prime: {
    deep: "Good every week, rarely the best team on the field. A 2-for-1 up to a star is what wins in the playoffs.",
    even: "Value spread across the lineup in its best years. You can survive an injury. The question is whether your best player is good enough to win a title.",
    stars: "Your window is open right now. The risk is the bench behind your top 3: one injury swings the season.",
  },
  veteran: {
    deep: "A deep roster that loses value every month. Sell depth a year early, not a year late.",
    even: "Still in it, with the clock running. Push this season or sell while the names still carry weight.",
    stars: "All in, whether you chose it or not. Most of your value sits in three aging players, so win now.",
  },
};
const AGES: AgeBand[] = ["young", "prime", "veteran"];
const STARS: StarBand[] = ["stars", "even", "deep"];
const AGE_NOTE: Record<AgeBand, string> = { young: "core age 25.5 or under", prime: "core age 25.5 to 26.3", veteran: "core age over 26.3" };

function Label({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">{children}</p>;
}

function SampleCard() {
  return (
    <article className="flex flex-col gap-2.5 rounded-xl border border-accent/60 bg-accent/5 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <Label>Sample · your team</Label>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">Real roster, names removed</span>
      </div>
      <p className="font-serif text-2xl leading-snug text-foreground">{ME.nameLine}</p>
      <div className="flex flex-wrap gap-1.5">
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-semibold text-foreground">Plan: {planName("contender")}</span>
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-muted">12-team dynasty</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {BUILD_POSITIONS.map((pos) => {
          const r = ME.rooms[pos];
          return (
            <span key={pos} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROOM_CHIP_CLASS[r.level]}`}>
              {pos} {ROOM_WORD[r.level]} · {ordinal(r.rank)} of {r.of}
            </span>
          );
        })}
      </div>
      <p className="text-xs text-muted-2">Top 3: {ME.top.map((p) => `${p.name} (${p.age})`).join(", ")}</p>
      <div className="mt-1 flex flex-col gap-2 border-t border-border-soft pt-3">
        <Label>What it means</Label>
        <p className="text-sm leading-snug text-foreground">
          <span className="font-semibold">The build:</span> {MEANS[ME.ageBand][ME.starBand]}
        </p>
        <p className="text-sm leading-snug text-foreground">
          <span className="font-semibold">The plan:</span> {planName("contender")} means {planDefinition("contender")}. {planJob("contender")}
        </p>
      </div>
    </article>
  );
}

export default function TeamTypePage() {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto max-w-2xl px-5 pt-8 pb-16 sm:px-6 sm:pt-16">
          <Ticker label="Dynasty and keeper leagues on Sleeper" />
          <h1 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">What kind of dynasty team do you actually have?</h1>
          <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">
            Every roster is one of 9 builds. Every dynasty team is on one of 6 plans. Type your Sleeper username and see which ones are yours, next to every team in your league.
          </p>
          <ScoutUsernameForm submitLabel="Name my team" hash="you" />

          <div className="mt-10">
            <SampleCard />
          </div>

          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">The 9 builds</h2>
            <p className="mt-2 text-sm text-muted">Two questions sort every roster: how old is the core, and how much of the value sits in the top 3 players.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {AGES.map((a) => (
                <div key={a} className="rounded-xl border border-border-soft bg-surface p-4">
                  <p className="font-serif text-lg text-foreground">{AGE_WORD[a]}</p>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">{AGE_NOTE[a]}</p>
                  <ul className="mt-3 flex flex-col gap-3">
                    {STARS.map((s) => (
                      <li key={s} className={a === ME.ageBand && s === ME.starBand ? "rounded-md border border-accent/60 bg-accent/5 p-2 -m-2" : undefined}>
                        <p className="text-sm font-semibold text-foreground">
                          {AGE_WORD[a]}, {STAR_WORD[s]}
                        </p>
                        <p className="mt-0.5 text-sm leading-snug text-muted">{MEANS[a][s]}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-2">Stars: the top 3 hold over 43% of the core's value. Deep: 38% or less. Then your best and thinnest room get named, like "WR-led, light at RB".</p>
          </section>

          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">The 6 plans</h2>
            <p className="mt-2 text-sm text-muted">The build is what you have. The plan is what to do with it, read from where you rank in your own league in roster value and future picks.</p>
            <ul className="mt-4 divide-y divide-border-soft rounded-xl border border-border-soft bg-surface">
              {PLAN_ORDER.map((c) => (
                <li key={c} className="p-4">
                  <p className="text-sm font-semibold text-foreground">{planName(c)}</p>
                  <p className="mt-0.5 text-sm leading-snug text-muted">
                    {planDefinition(c).replace(/^./, (m) => m.toUpperCase())}. <span className="text-foreground">{planJob(c)}</span>
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">And where every team in your league lands</h2>
            <div className="mt-4 min-w-0 sm:rounded-2xl sm:border sm:border-border-strong sm:bg-background/60 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <Label>Sample · one real league</Label>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">Names removed</span>
              </div>
              <BuildMap
                leagues={[{ leagueId: "sample", leagueName: "Your league", oneSeason: false, dot: BUILD_DOTS[0], href: "#start", builds: BUILDS }]}
                othersTappable={false}
                planLink={false}
              />
            </div>
          </section>

          <section id="start" className="mt-12 rounded-xl border border-border-strong bg-surface p-5">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">Which one is yours?</h2>
            <p className="mt-1 text-sm text-muted">One field. No email to look.</p>
            <ScoutUsernameForm submitLabel="Name my team" hash="you" />
          </section>
        </div>
      </main>
    </>
  );
}
