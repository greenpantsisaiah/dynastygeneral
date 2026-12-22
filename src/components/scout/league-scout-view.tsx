/**
 * The league scout's result (/my-league/[username]): the room grid (every
 * team's four rooms in one chart) and a card per team with its plan, odds,
 * build and how to beat it. Server-safe: no hooks. The builds map itself is
 * the real /home BuildMap (client), rendered by the page.
 *
 * Every number and word comes from loadLeagueScout (lib/scout/league-scout.ts)
 * and its canonicals; this file only lays them out.
 */

import type { LeagueScout, ScoutTeam } from "@/lib/scout/league-scout";
import { BUILD_POSITIONS, ROOM_CHIP_CLASS, ROOM_WORD, buildRead, type TeamBuild } from "@/lib/strategy/build/bands";
import { ordinal, planName } from "@/lib/strategy/posture/plan";
import { formatOdds } from "@/lib/strategy/verdict/format-odds";
import { draftFirstLine, type OffseasonRead } from "@/lib/scout/offseason";
import { TEAM_TYPE_MEANS_TITLE } from "@/lib/landing/team-type-copy";
import { OFFSEASON_BUY_TITLE, OFFSEASON_DRAFT_TITLE, OFFSEASON_HEADING, OFFSEASON_SELL_TITLE, offseasonDraftNote } from "@/lib/landing/offseason-copy";

const ANGLE_TAG = { they_need: "They need", ask_them: "Ask them", plan: "Their plan" } as const;

/** Every team's QB / RB / WR / TE room rank in one grid, your row first. */
export function RoomGrid({ scout }: { scout: LeagueScout }) {
  const rows = scout.teams.filter((t) => t.build);
  if (!rows.length) return null;
  return (
    <section id="rooms" className="flex flex-col gap-3 rounded-xl border border-border-soft bg-surface p-4 sm:p-5">
      <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">Every room in the league</h2>
      <p className="text-sm text-muted">
        Each room&apos;s rank among {scout.totalTeams} teams, by the value of its starters plus one backup. Green is a strength, red a hole.
      </p>
      <table className="w-full table-fixed border-separate border-spacing-y-1 text-sm">
        <thead>
          <tr className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-2">
            <th className="w-[44%] text-left font-normal">Team</th>
            {BUILD_POSITIONS.map((p) => (
              <th key={p} className="text-center font-normal">
                {p}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.rosterId}>
              <td className={`truncate pr-2 ${t.isMe ? "font-semibold text-foreground" : "text-muted"}`}>
                <a href={`#team-${t.rosterId}`} className="hover:underline">
                  {t.isMe ? "You" : t.label}
                </a>
              </td>
              {BUILD_POSITIONS.map((p) => {
                const r = t.build!.rooms[p];
                return (
                  <td key={p} className="px-0.5">
                    <span
                      title={`${p} ${ROOM_WORD[r.level]}, ${ordinal(r.rank)}`}
                      className={`flex h-8 items-center justify-center rounded-md text-xs font-semibold tabular-nums ${ROOM_CHIP_CLASS[r.level]} ${t.isMe ? "ring-2 ring-foreground/70" : ""}`}
                    >
                      {ordinal(r.rank)}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Chips({ t, thisSeason }: { t: ScoutTeam; thisSeason?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {t.plan && (
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-semibold text-foreground">{planName(t.plan)}</span>
      )}
      {t.titlePct != null && (
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-muted">Title odds {formatOdds(t.titlePct)}{thisSeason ? " this season" : ""}</span>
      )}
      {t.valueRank != null && (
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-muted">{ordinal(t.valueRank)} in roster value</span>
      )}
    </div>
  );
}

/**
 * "What it means" under your own build (the /team-type promise, 2026-12-19): the team's own two measurements
 * from `buildRead` (bands.ts) and, in dynasty and keeper leagues, the plan's meaning and job
 * (ScoutTeam.planMeans). With no plan (redraft, best ball) the age sentence is dropped: nothing carries over.
 */
export function BuildMeaning({ build, planMeans }: { build: Pick<TeamBuild, "age" | "topShare" | "ageBand" | "starBand">; planMeans: string | null }) {
  return (
    <div data-testid="build-meaning" className="mt-1 flex flex-col gap-2 border-t border-border-soft pt-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">{TEAM_TYPE_MEANS_TITLE}</p>
      <p className="text-sm leading-snug text-foreground">
        <span className="mr-1.5 font-semibold">The build:</span>
        {buildRead(build, { age: !!planMeans }).join(" ")}
      </p>
      {planMeans && (
        <p className="text-sm leading-snug text-foreground">
          <span className="mr-1.5 font-semibold">The plan:</span>
          {planMeans}
        </p>
      )}
    </div>
  );
}

/** One team: plan, odds, build, rooms, top 3, and (for an opponent) how to beat them. */
/**
 * `thisSeason`: trades are closed until after the season, so the odds chip
 * says the odds are this season's (design-qa on #592: the moves are for when
 * trades reopen, the odds are not).
 */
export function TeamScoutCard({ t, totalTeams, thisSeason }: { t: ScoutTeam; totalTeams: number; thisSeason?: boolean }) {
  return (
    <article id={`team-${t.rosterId}`} className={`scroll-mt-4 flex flex-col gap-2.5 rounded-xl border p-4 sm:p-5 ${t.isMe ? "border-accent/60 bg-accent/5" : "border-border-soft bg-surface"}`}>
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2">{t.isMe ? "Your team" : t.label}</p>
      {t.build ? (
        <p className="font-serif text-xl leading-snug text-foreground">{t.build.nameLine}</p>
      ) : (
        <p className="text-sm text-muted">Fewer than 8 valued players, so no build read yet.</p>
      )}
      <Chips t={t} thisSeason={thisSeason} />
      {!t.isMe && t.planSeason && <p data-testid="plan-season" className="text-xs leading-snug text-muted">{t.planSeason}</p>}
      {t.build && (
        <div className="flex flex-wrap gap-1">
          {BUILD_POSITIONS.map((pos) => {
            const r = t.build!.rooms[pos];
            return (
              <span key={pos} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROOM_CHIP_CLASS[r.level]}`}>
                {pos} {ROOM_WORD[r.level]} · {ordinal(r.rank)} of {totalTeams}
              </span>
            );
          })}
        </div>
      )}
      {t.build && t.build.top.length > 0 && (
        <p className="text-xs text-muted-2">
          Top 3: {t.build.top.map((p) => `${p.name}${p.age != null ? ` (${p.age})` : ""}`).join(", ")}
        </p>
      )}
      {t.isMe && <span id="you" className="sr-only scroll-mt-24" aria-hidden />}
      {t.isMe && t.build && <BuildMeaning build={t.build} planMeans={t.planMeans ?? null} />}
      {t.angles.length > 0 && (
        <div className="mt-1 flex flex-col gap-2 border-t border-border-soft pt-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">How to beat them</p>
          <ul className="flex flex-col gap-2">
            {t.angles.map((a) => (
              <li key={`${a.kind}-${a.pos ?? ""}`} className="text-sm leading-snug text-foreground">
                <span className="mr-1.5 font-semibold">{ANGLE_TAG[a.kind]}:</span>
                {a.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

/** The line above the opponent cards: when the trade advice can be used. */
export function tradeNote(trade: LeagueScout["trade"]): string | null {
  if (trade.open) return null;
  if (trade.reason === "best_ball") return "Best ball has no trades, so each card reads the build only.";
  if (trade.reason === "trades_off") return "This league has trades turned off, so each card reads the build only.";
  return trade.reopens
    ? `Trades are closed in this league until after ${trade.reopens}. These are the moves for when they reopen.`
    : "The trade deadline has passed in this league, so the cards read each build without trade moves.";
}

/**
 * Every opponent: when the advice can be used, the best angles in one line
 * (design-qa on #592: lead with the answer, not eleven cards of scrolling),
 * then one card per opponent. Shared by the page and the render script.
 */
export function ScoutOpponents({ scout }: { scout: LeagueScout }) {
  const note = tradeNote(scout.trade);
  const thisSeason = scout.trade.open === false;
  const opponents = scout.teams.filter((t) => !t.isMe);
  return (
    <>
      <h2 className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">Every opponent</h2>
      {note && <p className="text-sm text-muted">{note}</p>}
      {scout.best.length > 0 && (
        <div className="rounded-xl border border-accent/40 bg-accent/5 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">{scout.best.length > 1 ? "Best angles" : "Best angle"}</p>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {scout.best.map((b) => (
              <li key={b.rosterId} className="text-sm leading-snug text-foreground">
                <a href={`#team-${b.rosterId}`} className="hover:underline">{b.text}.</a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {opponents.map((t) => (
          <TeamScoutCard key={t.rosterId} t={t} totalTeams={scout.totalTeams} thisSeason={thisSeason} />
        ))}
      </div>
    </>
  );
}

/** A username that does not scout: what went wrong and the way back to the form. */
export function ScoutProblem({ text, back }: { text: string; back: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border-soft bg-surface p-5">
      <p className="text-base text-foreground">{text}</p>
      <a href={back} className="text-sm font-semibold text-accent">
        Try another username &rarr;
      </a>
    </div>
  );
}

/**
 * Your offseason (dynasty and keeper only; Isaiah 2026-12-14 "win your
 * offseason"): your plan's move, then the veterans the age curve hits hardest by August with the
 * teams most short where they play, then who is selling. Every line comes from
 * offseasonRead (lib/scout/offseason.ts). Shared by the page, the /offseason
 * landing sample and the render script.
 */
export function OffseasonCard({ read, id = "offseason" }: { read: OffseasonRead; id?: string }) {
  return (
    <section id={id} className="scroll-mt-4 flex flex-col gap-3 rounded-xl border border-accent/50 bg-surface p-4 sm:p-5">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent">{OFFSEASON_HEADING}</p>
      {read.move && (
        <p data-testid="offseason-move" className="text-base leading-snug text-foreground">
          <span className="mr-1.5 font-semibold">The move:</span>
          {read.move.text}
        </p>
      )}
      {read.draft && (
        <div className={`flex flex-col gap-2 ${read.move ? "border-t border-border-soft pt-3" : ""}`}>
          <h3 className="text-base font-semibold text-foreground">{OFFSEASON_DRAFT_TITLE}</h3>
          {read.draft.concentration && <p className="text-sm font-semibold leading-snug text-foreground">{read.draft.concentration}</p>}
          <ol className="flex flex-col gap-1">
            {read.draft.firsts.map((f) => (
              <li key={`${f.fromRosterId}`} className="flex items-baseline gap-2 text-sm leading-snug">
                <span className="w-16 shrink-0 font-mono text-[11px] leading-snug tabular-nums text-muted sm:w-24">{f.slot}</span>
                <span className={f.holderIsMe ? "font-semibold text-foreground" : "text-foreground"}>
                  {draftFirstLine(f)}
                  <span className="text-muted"> ({f.standing})</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-2">{offseasonDraftNote(read.draft.basis)}</p>
        </div>
      )}
      <div className={`flex flex-col gap-2 ${read.draft ? "border-t border-border-soft pt-3" : ""}`}>
        <h3 className="text-base font-semibold text-foreground">{OFFSEASON_SELL_TITLE}</h3>
        {read.hold && <p className="text-sm leading-snug text-muted">{read.hold}</p>}
        {read.sells.length > 0 && !(read.move && read.move.sells.length === 0) && <p className="text-sm leading-snug text-muted">Check their prices {read.when}.</p>}
        {read.sellGroups.map((g) => (
          <div key={g.pos ?? "other"} className="flex flex-col gap-1">
            <ul className="flex flex-col gap-1">
              {g.sells.map((s) => (
                <li key={s.name} className="text-sm leading-snug text-foreground">
                  <span className="font-semibold">
                    {s.name}
                    {s.pos || s.age != null ? ` (${[s.pos, s.age != null ? Math.floor(s.age) : null].filter((x) => x != null).join(", ")})` : ""}
                  </span>
                  : {s.line}.
                </li>
              ))}
            </ul>
            {g.short && <p className="text-xs leading-snug text-muted">{g.short}</p>}
          </div>
        ))}
      </div>
      {read.buyHalf && (
        <div className="flex flex-col gap-2 border-t border-border-soft pt-3">
          <h3 className="text-base font-semibold text-foreground">{OFFSEASON_BUY_TITLE}</h3>
          {read.buys.length === 0 ? (
            <p className="text-sm leading-snug text-muted">No team on a selling plan has a veteran in a room where you are Middle or Light.</p>
          ) : (
            <>
              {read.buyWhy && <p className="text-sm leading-snug text-muted">{read.buyWhy}</p>}
              {read.buyGroups.map((g) => (
                <div key={g.pos} className="flex flex-col gap-1">
                  <p className="text-sm font-semibold leading-snug text-foreground">{g.room}</p>
                  <ul className="flex flex-col gap-1">
                    {g.buys.map((b) => (
                      <li key={b.rosterId} className="text-sm leading-snug text-foreground">
                        {b.text}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
