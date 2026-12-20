import Link from "next/link";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { priceLine } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { ANALYSTS } from "@/components/landing/analysts";
import { SampleBuilds } from "@/components/landing/sample-builds";
import { SampleGameDay } from "@/components/landing/sample-game-day";
import { SampleTradeCard } from "@/components/landing/sample-trade-card";
import type { LandingSeason } from "@/lib/landing/season-lead";

/**
 * Homepage sections after the hero (2026-11-26). Each describes a
 * shipped capability; anything not live yet is labeled "Coming".
 * Claims stay at register level 0 (what the product does). No accuracy
 * or "beats the market" claims: the prediction log is not live.
 */

/**
 * Builds map (2026-12-08, PR #441): the direct answer to the hero's question.
 * Copy is claim C-035; the sample is the real `BuildMap` (sample-builds.tsx).
 */
/** `leadWith` opens the map on another made-up league when the hero already shows the Couch GMs team. */
export function BuildsSection({ leadWith = 0 }: { leadWith?: number } = {}) {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto grid max-w-6xl items-start gap-10 px-6 py-16 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <Kicker>How your teams are built</Kicker>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Every roster in your leagues, on one map.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            See how every team in your leagues is built: how old its core is,
            how much of its value sits in its top 3 players, and where your
            QB, RB, WR and TE rooms rank in each league.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Each of your teams gets a one-line build, like &ldquo;Prime,
            WR-led, stars, light at TE&rdquo;, on your home page.
          </p>
        </div>
        <SampleBuilds leadWith={leadWith} />
      </div>
    </section>
  );
}

/** Game-day email (2026-11-29): lineup fixes, the big game, who to root for. */
export function GameDaySection() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto grid max-w-6xl items-start gap-10 px-6 py-16 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <Kicker>{GAME_DAY_WEEKDAY}, before the weekend&apos;s games</Kicker>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Every game you&apos;re in, in one email.
          </h2>
          <ul className="mt-6 space-y-4 text-sm leading-relaxed text-muted">
            <li>
              <span className="font-semibold text-foreground">Your weekend forecast.</span>{" "}
              Your chance to win each regular-season matchup, from 5,000
              simulated seasons of that league. In your playoffs, it says what
              each game decides.
            </li>
            <li>
              <span className="font-semibold text-foreground">The game that matters.</span>{" "}
              In the regular season, your playoff chance with a win and with
              a loss; in your playoffs, win and you advance, if you&apos;re still
              alive. Plus the score
              from last time if it&apos;s a rematch or a revenge game.
            </li>
            <li>
              <span className="font-semibold text-foreground">Lineup fixes.</span>{" "}
              Starters on bye or carrying an injury tag, and bench players who
              clearly beat a starter, by name.
            </li>
            <li>
              <span className="font-semibold text-foreground">Who to root for.</span>{" "}
              The players starting for you and against you in games still to
              kick off, across all your leagues, so you know which way to
              cheer.
            </li>
          </ul>
        </div>
        <SampleGameDay />
      </div>
    </section>
  );
}

/** Tuesday brief: the trade worth trying, argued by three analysts. */
export function TuesdaySection() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto grid max-w-6xl items-start gap-10 px-6 py-16 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <Kicker>Tuesday, after the games</Kicker>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            The trade worth trying, and who to call.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Up to 3 per week, one per league where a move is worth making.
            Each names the player, the manager to ask (one who is short at
            the position), what to ask for from their bench or picks, and,
            when another manager fits, who else to call. Plus last
            week&apos;s result and your playoff chance in each league, with
            the change since last Tuesday.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            It also looks back at how last week&apos;s trade calls played
            out. When a starting spot is empty or a starter is out, it
            checks the waiver wire: it names the free agent worth claiming
            and, when your roster is full, the player to drop.
          </p>
        </div>
        <SampleTradeCard />
      </div>
    </section>
  );
}

/**
 * The offseason brief (#808, shown in place of the game-day and Tuesday
 * sections once Sleeper's season type is post or off). Each line is a field
 * of `offseasonLeagueRead` / `composeOffseasonBrief` (src/lib/email/
 * offseason-brief.ts): final record and place, the champion, your next 1st by
 * final record and the 1sts you hold, the veterans to shop (`offseasonDrops`),
 * the plan's move or hold. Game Day does not send outside the regular season,
 * so nothing here names a weekday game email.
 */
export function OffseasonBriefSection() {
  return (
    <section className="border-b border-border-soft" data-section="offseason-brief">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <Kicker>Tuesday, in the offseason</Kicker>
        <h2 className="mt-2 max-w-2xl text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your dynasty and keeper leagues, one email a week.
        </h2>
        <ul className="mt-6 grid max-w-4xl gap-4 text-sm leading-relaxed text-muted md:grid-cols-2">
          <li>
            <span className="font-semibold text-foreground">How the season ended.</span>{" "}
            Your final record and place in each league, and who won it.
          </li>
          <li>
            <span className="font-semibold text-foreground">Your next 1st.</span>{" "}
            Where your own next rookie 1st projects by final standings, and the
            1sts you hold from other teams. Your league sets the real order.
          </li>
          <li>
            <span className="font-semibold text-foreground">Age watch.</span>{" "}
            The veterans on your roster the age curve hits hardest by August:
            the ones to shop this offseason.
          </li>
          <li>
            <span className="font-semibold text-foreground">The plan.</span>{" "}
            Your plan in each dynasty and keeper league, and the move or hold it
            calls for. If all your leagues are redraft or best ball, you get one
            wrap when the season ends.
          </li>
        </ul>
      </div>
    </section>
  );
}

/** Closing nudge back to the one form at the top. */
export function FinalCta() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto max-w-6xl px-6 py-16 text-center">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your Sleeper username is all it takes to look.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm text-muted">
          {priceLine(founderProOpen())} Dynasty, redraft, keeper and best ball.
        </p>
        <Link
          href="#start"
          className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110"
        >
          Show me what I built
        </Link>
      </div>
    </section>
  );
}

export function AnalystsSection() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <Kicker>Every keep-or-sell call</Kicker>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Keep him or sell him: 3 analysts each weigh in, on the same numbers.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              When all 3 agree, the call is easy. When they disagree, you read
              each case and make the call yourself.
            </p>
          </div>
          <ul className="grid gap-3">
            {ANALYSTS.map((a) => (
              <li
                key={a.key}
                className="flex items-start gap-3 rounded-lg border border-border-soft bg-surface px-4 py-4"
              >
                <span
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: a.color }}
                >
                  {a.initial}
                </span>
                <div>
                  <div className="font-semibold text-foreground">{a.name}</div>
                  <div className="mt-0.5 text-sm text-muted">{a.role}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** The format card's line. In the offseason no league has odds or lineups left, so it promises only the wrap (claims steward on #808, C-077). */
export const LEAGUES_FORMAT_LINE = {
  in_season: "Best ball and leagues past their trade deadline get the recap and playoff odds, never a trade you can't make.",
  offseason: "Redraft and best ball leagues get a season wrap, never a trade you can't make.",
} as const;

export function LeaguesSection({ season = "in_season" }: { season?: LandingSeason } = {}) {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <Kicker>Every league, read correctly</Kicker>
        <h2 className="mt-2 max-w-2xl text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your format, off Sleeper. Nothing to set up.
        </h2>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <Card
            title="Dynasty, redraft, keeper, best ball"
            body={LEAGUES_FORMAT_LINE[season]}
          />
          <Card
            title="Your league's rules"
            body="Superflex, TE premium, kickers and defenses where your league rosters them, read straight from Sleeper."
          />
          <Card
            title="Coach, with your real roster"
            body="Ask about any trade or pick. Coach sees every roster in your league by player name, not IDs."
          />
          <Card
            title="Draft day"
            body="During a draft, one call per pick with the reasoning and the odds the player is still there at your next turn."
          />
        </div>
      </div>
    </section>
  );
}

export function HonestySection() {
  return (
    <section className="border-b border-border-soft">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-8 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <Kicker>What we don&apos;t claim</Kicker>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Odds from simulations. No accuracy boasts.
            </h2>
          </div>
          <ul className="space-y-4 text-sm text-foreground">
            <li>
              <span className="font-semibold">No hit-rate claims yet.</span>{" "}
              Every playoff and title number is a simulation of your league,
              not a track record. A hit rate gets published only after the
              odds are logged and scored.
            </li>
            <li>
              <span className="font-semibold">No vibes-only verdicts.</span>{" "}
              Each analyst line cites the numbers behind it.
            </li>
            <li>
              <span className="font-semibold">No ads, no affiliate banners.</span>{" "}
              Replies to the brief go to the founder.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
      {children}
    </div>
  );
}

function Card({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-border-soft bg-surface px-5 py-5">
      <div className="font-semibold text-foreground">{title}</div>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
    </div>
  );
}
