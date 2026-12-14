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
import { BUILD_POSITIONS, ROOM_CHIP_CLASS, ROOM_WORD } from "@/lib/strategy/build/bands";
import { ordinal, planName } from "@/lib/strategy/posture/plan";
import { formatOdds } from "@/lib/strategy/verdict/format-odds";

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
              <td className={`pr-2 leading-tight [overflow-wrap:anywhere] ${t.isMe ? "font-semibold text-foreground" : "text-muted"}`}>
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
