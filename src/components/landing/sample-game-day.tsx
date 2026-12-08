/**
 * Homepage sample of the game-day email (2026-11-29).
 *
 * Mirrors Game Day option A as Isaiah approved it on 2026-12-05
 * (docs/design/approved/2026-12-05-game-day-option-a.html, PR #454):
 * the hero (move count with its deadline, the playoff game, the inactives
 * check); "This weekend" stacked games, biggest playoff swing first and tinted,
 * each with its stakes line and the last meeting (Revenge / Rematch); one
 * "Your moves" panel with Lineups, Waivers and Trades; then root for /
 * root against, one line per player with a dot per league; and the closing
 * "decision you're stuck on" card with Ask Coach. Pick watch is left out:
 * it was mocked as a new idea, never approved (#454).
 *
 * Every line that the email computes is printed by the email's own code:
 * odds through format-odds, the stakes line through `forecastStakes`, the
 * meeting tag through `meetingTag`, the lineup reason through `swapRowWhy`
 * (Sleeper's projection first, as the engine prints it since #468), the
 * closing card through `ASK` / `ASK_SUB`, the footnotes through `FORECAST_NOTE`,
 * `WAIVER_NOTE` and `rootFootnote` (evals/marketing-samples.test.tsx).
 * League and manager names are made up; players and numbers are
 * illustrative.
 */

import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";
import { FORECAST_NOTE, forecastStakes, meetingTag, rootFootnote } from "@/lib/email/game-day/games";
import { WAIVER_NOTE } from "@/lib/email/game-day/moves";
import type { LineupPlayer, MoneyballSwap, WeekGame } from "@/lib/email/game-day/lineup";
import { swapRowWhy } from "@/lib/email/game-day/panel";
import { ASK, ASK_SUB } from "@/lib/email/game-day/email";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823", gold: "#C08A1E" };
const F = { top: "#F2A93B", topBg: "#FBF3E2", live: "#3E6B57", out: "#B9B2A5", track: "#EEE9DF" };
const LEAGUE = { a: "#C2410C", b: "#1D4ED8", c: "#047857" };

const game = (g: Partial<WeekGame>) => ({ medianGame: false, h2h: [], ...g }) as WeekGame;

/** Biggest playoff swing first, as the email orders them (`gameLeagues`). */
const GAMES = [
  { league: "Couch GMs Dynasty", color: LEAGUE.a, big: true, g: game({ opponent: "Taco Tuesday", win_pct: 0.64, playoff_now: 0.6, playoff_if_win: 0.8, playoff_if_loss: 0.35, myRecord: "7-5", h2h: [{ week: 3, mine: 118.6, theirs: 141.2 }] }) },
  { league: "Bar League Dynasty", color: LEAGUE.b, big: false, g: game({ opponent: "Dad Bod Squad", win_pct: 0.51, playoff_now: 0.97, playoff_if_win: 0.99, playoff_if_loss: 0.9, myRecord: "8-4", h2h: [{ week: 6, mine: 131.4, theirs: 109.8 }] }) },
  { league: "Superflex Startup", color: LEAGUE.c, big: false, g: game({ opponent: "Gridiron Gurus", win_pct: 0.33, playoff_now: 0.01, playoff_if_win: 0.01, playoff_if_loss: 0, myRecord: "3-9" }) },
].map((r) => ({ ...r, pct: Math.round(printedPct(r.g.win_pct!) * 100), label: formatOdds(r.g.win_pct!, { style: "symbol" }), stakes: forecastStakes(r.g), meet: meetingTag(r.g) }));

const player = (name: string, proj: number, raw: number, games: number) =>
  ({ name, proj, ppg: { games, raw, shrunk: raw, var: 0 } }) as LineupPlayer;

/** The one lineup move: a projection-basis swap, printed by the email's own row reason. */
export const SAMPLE_SWAP = {
  slot: "FLEX",
  bench: player("Jaylen Warren", 13.1, 14.8, 11),
  starter: player("Rachaad White", 9.4, 9.6, 11),
  p_higher: 0.66,
  basis: "projection",
  lock: new Date(0),
} as MoneyballSwap;

/** The hero, in the shape of `heroHeadline` / `heroSubline` for this sample's moves. */
export const SAMPLE_HERO = {
  meta: "couchgm · Sunday's games",
  headline: "1 lineup move by 12:00 PM CT. Couch GMs Dynasty is your playoff game.",
  sub: "Then one 11:30 AM inactives check for 1 game-time call. Also open: 1 waiver claim.",
};

const ROOT_FOR = [
  { name: "Ja'Marr Chase", meta: "CIN · 12:00 PM", n: 3 },
  { name: "Jalen Hurts", meta: "PHI · 3:25 PM", n: 2 },
];
const ROOT_AGAINST = [{ name: "Bijan Robinson", meta: "ATL · 12:00 PM", n: 2 }];

function Kicker({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: C.mute }}>
      <span>{children}</span>
      {right ? <span className="tracking-[0.06em]" style={{ color: C.ink2 }}>{right}</span> : null}
    </div>
  );
}

const Dot = ({ color, size = 8 }: { color: string; size?: number }) => (
  <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: color }} />
);

function PartHead({ n, title, summary }: { n: number; title: string; summary: string }) {
  return (
    <div className="mt-4 border-t pt-3" style={{ borderColor: C.rule }}>
      <span className="text-[15px] font-bold" style={{ color: C.ink }}>{["", "①", "②", "③"][n]}&nbsp; {title}</span>
      <span className="text-sm" style={{ color: C.ink2 }}> · {summary}</span>
    </div>
  );
}

function LeagueTag({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em]" style={{ color }}>
      <Dot color={color} size={7} />
      {name}
    </span>
  );
}

export function SampleGameDay() {
  const expected = GAMES.reduce((s, r) => s + r.g.win_pct!, 0);
  return (
    <div className="rounded-2xl p-3 shadow-2xl sm:p-4" style={{ background: "#F1ECE3" }}>
      <div className="flex items-center justify-between rounded-lg px-4 py-3" style={{ background: "#15181D" }}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em]">
          <span className="text-accent">Dynasty General</span> <span className="text-white/50">· Game day</span>
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">Sample</span>
      </div>

      {/* Hero (email.ts heroHeadline / heroSubline) */}
      <div className="mt-3 rounded-lg px-4 py-4" style={{ background: C.card }}>
        <div className="font-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: C.mute }}>{SAMPLE_HERO.meta}</div>
        <p className="mt-1.5 text-lg font-bold leading-snug" style={{ color: C.ink }}>{SAMPLE_HERO.headline}</p>
        <p className="mt-1 text-sm leading-snug" style={{ color: C.ink2 }}>{SAMPLE_HERO.sub}</p>
      </div>

      {/* This weekend (games.ts renderForecastHtml) */}
      <div className="mt-3 rounded-lg px-4 py-4" style={{ background: C.card }}>
        <Kicker right={`About ${expected.toFixed(1)} wins from ${GAMES.length} games`}>This weekend</Kicker>
        <ul className="mt-2.5">
          {GAMES.map((r) => {
            const bar = r.big ? F.top : r.stakes.out ? F.out : F.live;
            return (
              <li key={r.league} className="border-b px-2.5 py-2.5" style={{ borderColor: C.rule, background: r.big ? F.topBg : undefined }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-baseline gap-1.5 text-sm font-semibold" style={{ color: C.ink }}>
                    <span className="relative -top-px"><Dot color={r.color} /></span>
                    <span>
                      {r.league} <span className="font-normal" style={{ color: C.ink2 }}>vs {r.g.opponent}</span>
                    </span>
                  </span>
                  <span className="text-base font-bold tabular-nums" style={{ color: C.ink }}>{r.label}</span>
                </div>
                <div className="mt-1.5 h-2 rounded" style={{ background: F.track }}>
                  <div className="h-2 rounded" style={{ width: `${r.pct}%`, background: bar }} />
                </div>
                <p className="mt-1 text-[13px] leading-snug" style={{ color: C.ink2 }}>
                  {r.big ? <b>{r.stakes.line}</b> : r.stakes.line}
                  {r.meet ? <span style={{ color: C.mute }}> · {r.meet}</span> : null}
                </p>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs" style={{ color: C.mute }}>{FORECAST_NOTE}</p>
      </div>

      {/* Your moves (moves.ts renderMovesHtml) */}
      <div className="mt-3 rounded-lg px-4 py-4" style={{ background: C.card }}>
        <Kicker right="Analysts agree on the move">Your moves</Kicker>
        <p className="mt-1.5 text-sm" style={{ color: C.ink2 }}>Lineups, waivers and trades, in that order, every week.</p>

        <PartHead n={1} title="Lineups" summary="1 move now, 1 check at 11:30 AM" />
        <div className="mt-2 flex gap-2 border-b pb-2.5" style={{ borderColor: C.rule }}>
          <span className="text-sm font-bold" style={{ color: C.gold }}>1</span>
          <div className="min-w-0">
            <div>
              <LeagueTag name="Couch GMs Dynasty" color={LEAGUE.a} />{" "}
              <span className="font-mono text-[11px]" style={{ color: C.mute }}>· BY 12:00 PM CT</span>
            </div>
            <div className="mt-0.5 text-[15px] font-semibold" style={{ color: C.ink }}>Start Jaylen Warren over Rachaad White</div>
            <div className="mt-0.5 text-[13px]" style={{ color: C.ink2 }}>{swapRowWhy(SAMPLE_SWAP)}</div>
            <span className="mt-2 inline-block rounded-md px-3 py-1.5 text-[13px] font-semibold text-white" style={{ background: C.ink }}>Fix Couch GMs Dynasty &rarr;</span>
          </div>
        </div>
        <div className="mt-2.5 text-[13px] font-bold" style={{ color: C.ink }}>
          Inactives check, 11:30 AM CT <span className="font-normal" style={{ color: C.ink2 }}>· act only if a player is ruled out</span>
        </div>
        <div className="mt-1.5 grid grid-cols-[40%_minmax(0,1fr)] gap-2 font-mono text-[10px] tracking-[0.1em]" style={{ color: C.mute }}>
          <span>RULED OUT?</span>
          <span>DO THIS</span>
        </div>
        <div className="grid grid-cols-[40%_minmax(0,1fr)] gap-2 border-b py-1.5 text-sm" style={{ borderColor: C.rule, color: C.ink }}>
          <span className="font-semibold">&#9744; Mark Andrews</span>
          <span><LeagueTag name="Superflex" color={LEAGUE.c} /> start Brenton Strange</span>
        </div>
        <div className="mt-2.5 text-[13px]" style={{ color: C.mute }}>
          <span className="inline-block rounded-md border px-3 py-1.5 font-semibold" style={{ borderColor: C.rule, color: C.ink }}>&#128197; Add 11:30 AM check to Google Calendar</span>
          &nbsp;or <span className="underline">Apple / Outlook</span>
        </div>
        <p className="mt-2.5 text-[13px]" style={{ color: C.ink2 }}>
          <b style={{ color: C.ink }}>Already optimal:</b> Bar League Dynasty.
        </p>

        <PartHead n={2} title="Waivers" summary="1 claim from this week's brief is still open" />
        <div className="mt-2">
          <LeagueTag name="Bar League Dynasty" color={LEAGUE.b} />
          <div className="mt-0.5 text-[15px] font-semibold" style={{ color: C.ink }}>Add Tyler Allgeier, drop Kendre Miller</div>
          <div className="mt-0.5 text-[13px]" style={{ color: C.ink2 }}>Only 1 healthy RB for 2 starting spots: Chuba Hubbard is Out.</div>
        </div>
        <p className="mt-2 text-[13px]" style={{ color: C.ink2 }}>{WAIVER_NOTE}</p>

        <PartHead n={3} title="Trades" summary="closed in every league" />
        <p className="mt-1.5 text-[13px]" style={{ color: C.ink2 }}>Every league is past its trade deadline.</p>
      </div>

      {/* Root for / against (games.ts renderRootHtml) */}
      <div className="mt-3 rounded-lg px-4 py-4" style={{ background: C.card }}>
        <Kicker>Root for, root against</Kicker>
        {([["Root for", C.win, ROOT_FOR], ["Root against", C.loss, ROOT_AGAINST]] as const).map(([title, color, rows]) => (
          <div key={title}>
            <div className="mt-2.5 text-[13px] font-bold" style={{ color }}>{title}</div>
            <ul>
              {rows.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-2 border-b py-1.5" style={{ borderColor: C.rule }}>
                  <span className="text-sm font-semibold" style={{ color: C.ink }}>
                    {r.name} <span className="text-xs font-normal" style={{ color: C.mute }}>{r.meta}</span>
                  </span>
                  <span className="inline-flex gap-1">
                    {Array.from({ length: r.n }, (_, i) => <Dot key={i} color={color} size={9} />)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-1.5 text-xs" style={{ color: C.mute }}>{rootFootnote(0, 0)}</p>
      </div>

      {/* Closing ask (email.ts ASK / ASK_SUB) */}
      <div className="mt-3 rounded-lg border-l-4 px-4 py-4" style={{ background: C.card, borderColor: C.gold }}>
        <p className="text-base font-semibold leading-snug" style={{ color: C.ink }}>{ASK}</p>
        <p className="mt-1 text-sm" style={{ color: C.ink2 }}>{ASK_SUB}</p>
        <span className="mt-2.5 inline-block rounded-md px-3 py-1.5 text-[13px] font-bold text-white" style={{ background: C.ink }}>Ask Coach &rarr;</span>
        <p className="mt-2 text-[13px]" style={{ color: C.mute }}>Isaiah, founder</p>
      </div>
    </div>
  );
}
