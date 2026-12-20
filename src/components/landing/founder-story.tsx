import Image from "next/image";
import Link from "next/link";
import { Ticker } from "@/components/ui/ticker";
import { BriefSignupForm } from "@/components/landing/brief-signup-form";
import type { LandingSeason } from "@/lib/landing/season-lead";
import { SampleTradeCard } from "@/components/landing/sample-trade-card";
import { SampleGameDay } from "@/components/landing/sample-game-day";
import { SampleOffseason } from "@/components/landing/sample-offseason";
import { SampleTeamType } from "@/components/landing/sample-team-type";
import { priceShort } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { MESSAGE_TEST_BUTTON, type MessageArm } from "@/lib/landing/message-test";
import {
  AGE_CHART_CAPTION,
  FOUNDER_FINAL,
  FOUNDER_KICKER,
  founderAnswerFor,
  founderQuestionFor,
  founderQuestionsFor,
  FOUNDER_STORY,
  PLAN_CARD_CAPTION,
  TRUST_HEADLINE,
  trustLinesFor,
  type FounderQuestion,
} from "@/lib/landing/founder-story";
import { ageRetention } from "@/lib/players/age-curve";

/**
 * Homepage message test arm D: the founder-story page (Isaiah's bet,
 * 2026-12-09). Hero with the same form and button as every arm, a short
 * story, then the four questions Isaiah built the product to answer, each
 * beside the real product surface: the league page plan card (rendered from
 * the real-league snapshot by scripts/render-founder-story-shots.tsx, names
 * swapped), the engine's own age curve (ageRetention, drawn live), the
 * Tuesday trade card sample and the game-day sample (both real components
 * fed through the email's own code). Copy: src/lib/landing/founder-story.ts.
 */
export function FounderStoryPage({ arm, season = "in_season", offseasonCard = false }: { arm: MessageArm; season?: LandingSeason; offseasonCard?: boolean }) {
  return (
    <>
      <section className="relative overflow-hidden border-b border-border-soft" data-arm={arm.id}>
        <div className="absolute inset-0 bg-grid opacity-50" />
        <div className="absolute inset-0 bg-glow" />
        <div className="relative mx-auto max-w-3xl px-6 pt-6 pb-14 sm:pt-16 sm:pb-20">
          <Ticker label="Sleeper · every league you're in" />
          <h1 className="mt-4 text-[28px] font-semibold leading-[1.1] tracking-tight text-foreground sm:mt-8 sm:text-5xl">
            {arm.headline}
          </h1>
          <p className="mt-3 max-w-xl text-base leading-snug text-muted sm:text-lg">{arm.subhead}</p>
          <div className="max-w-xl">
            <BriefSignupForm priceTag={priceShort(founderProOpen())} submitLabel={MESSAGE_TEST_BUTTON} season={season} />
          </div>
        </div>
      </section>

      <section className="border-b border-border-soft">
        <div className="mx-auto max-w-3xl px-6 py-12">
          <Kicker>{FOUNDER_KICKER}</Kicker>
          <div className="mt-3 space-y-3 text-base leading-relaxed text-foreground">
            {FOUNDER_STORY.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">These are the {QUESTION_COUNT_WORD[founderQuestionsFor(season).length] ?? founderQuestionsFor(season).length} questions I kept asking, and what you get for each one.</p>
        </div>
      </section>

      {founderQuestionsFor(season).map((q, i) => (
        <QuestionSection key={q.id} q={q} n={i + 1} season={season} offseasonCard={offseasonCard} />
      ))}

      <section className="border-b border-border-soft">
        <div className="mx-auto max-w-3xl px-6 py-12">
          <Kicker>How it&apos;s built</Kicker>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{TRUST_HEADLINE}</h2>
          <ul className="mt-5 space-y-3 text-sm leading-relaxed text-muted">
            {trustLinesFor(season).map((t) => (
              <li key={t} className="flex gap-3">
                <span aria-hidden className="mt-2 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <Link href="/methodology" className="mt-5 inline-block text-xs text-muted-2 hover:text-foreground">
            Methodology →
          </Link>
        </div>
      </section>

      <section className="border-b border-border-soft">
        <div className="mx-auto max-w-3xl px-6 py-14 text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{FOUNDER_FINAL}</h2>
          <Link
            href="#start"
            className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110"
          >
            {MESSAGE_TEST_BUTTON}
          </Link>
        </div>
      </section>
    </>
  );
}

/** The intro counts the questions shown: four in season, three once the game-day one drops (#808). */
const QUESTION_COUNT_WORD: Record<number, string> = { 2: "two", 3: "three", 4: "four", 5: "five" };

function QuestionSection({ q, n, season, offseasonCard }: { q: FounderQuestion; n: number; season: LandingSeason; offseasonCard: boolean }) {
  const visual = visualFor(q.id, season, offseasonCard);
  return (
    <section className="border-b border-border-soft" data-question={q.id}>
      <div className={visual ? "mx-auto grid max-w-6xl items-start gap-8 px-6 py-12 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12" : "mx-auto max-w-3xl px-6 py-12"}>
        <div className="lg:pt-2">
          <Kicker>Question {n}</Kicker>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{founderQuestionFor(q, season, offseasonCard)}</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted sm:text-base">{founderAnswerFor(q, season, offseasonCard)}</p>
        </div>
        {visual && <div>{visual}</div>}
      </div>
    </section>
  );
}

function visualFor(id: FounderQuestion["id"], season: LandingSeason, offseasonCard: boolean) {
  if (id === "plan") {
    // The plan card image is a fixed in-season capture ("Trades closed after week 12 ... This
    // week: root for ..."), stale the whole offseason. The offseason shows the team-type sample
    // instead: a plan rendered by the real code, with no week, odds or trade clock (C-073 to
    // C-075, C-081; design-qa round 3 on #880, issue #905).
    if (season === "offseason") return <SampleTeamType />;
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
  if (id === "research") return <AgeChart />;
  // Offseason: the trade card's "Trade before" clock is an in-season promise;
  // the offseason card answers the same question (who is short, who is
  // selling) only while it renders on a reader's own league, the gate / uses
  // (offseasonShows, C-078). After the rollover the answer stands alone.
  if (id === "trades") {
    if (season !== "offseason") return <SampleTradeCard />;
    return offseasonCard ? <SampleOffseason tradesOpen /> : null;
  }
  return <SampleGameDay />;
}

/** The engine's own age curve (ageRetention), drawn live so it can never drift from the math. */
function AgeChart() {
  const ages = Array.from({ length: 14 }, (_, i) => 21 + i); // 21..34
  const W = 340;
  const H = 200;
  const pad = { l: 34, r: 14, t: 14, b: 28 };
  const x = (a: number) => pad.l + ((a - 21) / 13) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
  const path = (pos: string) => ages.map((a, i) => `${i ? "L" : "M"}${x(a).toFixed(1)},${y(ageRetention(pos, a)).toFixed(1)}`).join(" ");
  const rb28 = ageRetention("RB", 28);
  const rb29 = ageRetention("RB", 29);
  const RB = "#f59e0b";
  const WR = "#60a5fa";
  return (
    <figure className="mx-auto max-w-[420px] rounded-xl border border-border-soft bg-surface p-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Engine age curves: running backs keep ${Math.round(rb28 * 100)}% of peak at 28 and ${Math.round(rb29 * 100)}% at 29; receivers stay near peak until about 30.`}>
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-border-soft" strokeWidth={1} />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize={10} className="fill-muted-2">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        {[22, 25, 28, 31, 34].map((a) => (
          <text key={a} x={x(a)} y={H - 8} textAnchor="middle" fontSize={10} className="fill-muted-2">
            {a}
          </text>
        ))}
        <path d={path("WR")} fill="none" stroke={WR} strokeWidth={2.5} />
        <path d={path("RB")} fill="none" stroke={RB} strokeWidth={2.5} />
        <circle cx={x(28)} cy={y(rb28)} r={3.5} fill={RB} />
        <circle cx={x(29)} cy={y(rb29)} r={3.5} fill={RB} />
        <text x={pad.l + 6} y={y(0.22)} fontSize={10} fill={RB}>
          RB at 28: {Math.round(rb28 * 100)}% of peak. At 29: {Math.round(rb29 * 100)}%.
        </text>
        <text x={x(31.2)} y={y(ageRetention("WR", 31)) - 8} fontSize={11} fontWeight={600} fill={WR}>
          WR
        </text>
        <text x={x(27.2)} y={y(0.7)} fontSize={11} fontWeight={600} fill={RB} textAnchor="end">
          RB
        </text>
      </svg>
      <figcaption className="mt-2 text-xs text-muted-2">{AGE_CHART_CAPTION}</figcaption>
    </figure>
  );
}

function Kicker({ children }: { children: React.ReactNode }) {
  return <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">{children}</div>;
}
