/**
 * Builds the weekly team read for one Sleeper username. Entry point of the
 * sealed copy: everything it imports is frozen into sealed/team-read.cjs.
 */
import { getNflState } from "@/lib/sleeper";
import { buildBriefLeagues } from "@/lib/email/build-brief";
import { loadLineupDesk } from "@/lib/decisions/week-decisions";
import { loadLeagueScout, type LeagueScout } from "@/lib/scout/league-scout";
import { shortAt } from "@/lib/scout/offseason";
import { tradeClockWeek } from "@/lib/strategy/verdict/trade-window";
import { isBuildPlan } from "@/lib/strategy/posture/plan";
import { planSells } from "@/lib/strategy/posture/plan-read";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import type { DeskLeague } from "@/lib/email/trade-desk/model";
import { buildWelcomeReads, PLAN_COLOR, tradesInSeason, type WelcomeRead } from "@/lib/email/welcome-read";
import { oneSeasonStanding, shortCall, weekCalls, welcomeTiles, type WeekCall } from "@/lib/email/welcome-brief";
import { countNoun, joinList } from "@/lib/voice/count-noun";
import { ordinal } from "@/lib/email/trade-desk/render";
import { fetchWeekProjections } from "@/lib/players/recent-production";
import { slotLabel } from "@/lib/players/future-picks";
import { renderTeamRead, type TeamReadCard, type TeamReadModel } from "./render";

export interface TeamReadArgs {
  username: string;
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  now: Date;
}
export type TeamReadResult =
  | { ok: true; subject: string; html: string; text: string; model: TeamReadModel; phase: "season" | "after" }
  | { ok: false; reason: string };

/** "My-Njigba (BradyH20)" prints as "My-Njigba": the approved card names the team only. */
const team = (label: string) => label.replace(/\s+\([^()]*\)$/, "") || label;
const person = (x: { name: string; age: number | null }) => (x.age != null ? `${x.name} (${x.age})` : x.name);

/** The approved card's move: one sale with who is short there, or the hold. Never a second paragraph. */
export function shortMove(l: DeskLeague, scout: LeagueScout | null, read: WelcomeRead, inSeason: boolean): TeamReadCard["move"] {
  const plan = l.plan;
  if (!plan) return null;
  const trade = scout?.trade;
  const when = trade && !trade.open && trade.reopens ? `Trades reopen ~${trade.reopens.replace(/^[A-Z][a-z]{2} /, "")}` : null;
  const st = l.playoff?.status.kind;
  // Still playing for this title: in the bracket, or a contender with a winning record before it starts.
  const [w, x] = (read.record ?? "").split("-").map((v) => parseInt(v, 10));
  const alive = st === "alive" || st === "bye" || (inSeason && plan.category === "contender" && st !== "eliminated" && st !== "consolation" && w > x);
  const lead = planSells(plan, { inSeason: tradesInSeason(l, scout) })[0];
  const keep = plan.keep.length ? joinList(plan.keep.map(person), { max: 3 }) : null;
  if (lead) {
    const pos = lead.position as "QB" | "RB" | "WR" | "TE" | null;
    const drop = scout?.offseason?.sells.find((d) => d.name === lead.name);
    const facts = lead.value == null ? "" : ` (${Math.round(lead.value)} value points${drop ? `, about ${Math.round(drop.lost)} gone by August` : ""})`;
    const buyers = pos && scout ? shortAt(pos, scout.teams.filter((t) => !t.isMe).map((t) => ({ rosterId: t.rosterId, label: t.label, plan: t.plan, build: t.build, roster: null })), plan.totalTeams).slice(0, 2) : [];
    const to = buyers.length ? ` to ${buyers.map((b, i) => `${team(b.label)} (${pos}${i === 0 ? " room" : ""} ${ordinal(b.rank)})`).join(" or ")}` : " for picks";
    return { when, text: `${alive ? "Win the title first. Then sell" : "Sell"} ${lead.name}${facts}${to}.${(plan.category === "tank" || plan.category === "teardown") && keep ? ` Keep ${keep}.` : ""}` };
  }
  if (/^Pick a direction\./.test(read.move?.text ?? "")) return { when, text: read.move!.text };
  if (!keep) return null;
  return { when, text: `Hold ${isBuildPlan(plan.category) || plan.category === "balanced" ? "the core" : "your veterans"}${alive ? " and win the title first" : ""}: ${keep}.` };
}

/**
 * What the site's call says after the moves: backups with their own deadline ("If X is ruled out ..., start Y."), checks,
 * the auto-sub setting (OR10) and what the engine cannot see (OR39). Kept whole, because a backup can be due before the
 * move. Cut: the matchup notes, and a close call with no blind spot, where the site itself changes nothing.
 */
export function callTail(rest: string): string {
  let t = rest.replace(/ ?Best matchup: .*$/, "").replace(/ ?Tough matchup: .*$/, "");
  if (!/Blind spot: /.test(t)) t = t.replace(/ ?Close call at .*$/, "");
  t = t
    .replace(/, dropping [^,(]+?(?: \([^)]*\))?(?=,? and start |, by |\.(?: (?:If|Check|Auto|Close|Blind|\d)|$))/g, ", if you have a roster spot to spare")
    .replace(/Auto-subs are on here, so Sleeper can swap in a bench player if he is ruled inactive\./, "Auto-subs are on here.")
    .trim();
  return /\bdropping\b/.test(t) ? "The full call is on your league page." : t;
}

/**
 * The site's own lineup call ("Make 2 changes: start A for B (out) by Thu 7:15 PM CT. Then ..."), as a short list.
 * It never names a player to drop: that is a call on a whole dynasty roster, and one lineup line cannot make it.
 */
export function lineupChanges(verdict: string): { count: string; text: string } | null {
  // Read up to each deadline, not to the first full stop: "Chris Rodriguez Jr. for ..." has one in the name.
  const m = /^Make (\d+ changes?): (.+? CT)\.(?: Then (.+? CT)\.)?/.exec(verdict);
  if (!m) return null;
  const moves = [m[2], m[3]]
    .filter(Boolean)
    .flatMap((x) => x.split(/(?<= CT)(?:,| and) (?=start |put |set |replace |add )/i))
    .map((x) => x.replace(/^start /, "").replace(/^./, (c) => c.toUpperCase()))
    .map((x) => (/, dropping /.test(x) ? `${x.replace(/, dropping .+?,?(?= by [A-Z][a-z]{2} )/, "")}, if you have a roster spot to spare` : x));
  // One deadline shared by several moves in a row is said once, after the last of them.
  const due = (x: string | undefined) => / by [A-Z][a-z]{2} [\d:]+ [AP]M CT$/.exec(x ?? "")?.[0] ?? null;
  const parts = moves.map((x, i) => (due(x) && due(x) === due(moves[i + 1]) ? `${x.slice(0, -due(x)!.length)}, ` : `${x}. `));
  return { count: m[1], text: `${parts.join("").trim()} ${callTail(verdict.slice(m[0].length))}`.trim() };
}

/** A call with no move to make: the check with its backup, or that the lineup stands (with any blind spot on it). */
function standingCall(c: WeekCall | undefined, l: DeskLeague | undefined): string {
  if (c?.verb === "Check") return callTail(c.verdict);
  if (!c && l?.playoff?.status.kind === "consolation") return "Consolation game. No lineup change to make.";
  const blind = c ? /(?:Close call at .*)?Blind spot: .*$/.exec(c.verdict)?.[0] : null;
  return `${shortCall(c, l)}${blind ? `. ${blind}` : ""}`;
}

/** Whether this week's game can still move your own next 1st (OR38): never "it does not count". */
function pickStakes(l: DeskLeague): string {
  const own = l.plan?.ownNextFirst;
  if (!own || own.holder) return "";
  return l.plan?.slotBasis === "max_points" ? ` The result does not move your ${own.season} 1st, which is set by max points.` : ` The result may still move your ${own.season} 1st.`;
}

/** This week in one line: the changes by name, or that there is nothing to set. */
export function weekLine(l: DeskLeague, call: WeekCall | undefined, read: Pick<WelcomeRead, "weekNote">): TeamReadCard["week"] {
  const kind = l.playoff?.status.kind;
  if (kind === "eliminated" || kind === "bye") return read.weekNote ? { label: "This week", text: read.weekNote } : null;
  if (!call || call.verb === "Set") {
    const blind = call && /Blind spot: /.test(call.verdict) ? standingCall(call, l) : null;
    if (kind === "consolation") return { label: "This week", text: `consolation game. ${blind ?? "No lineup change to make."}${pickStakes(l)}` };
    return blind ? { label: "This week", text: blind } : null;
  }
  const aside = kind === "consolation" ? " (consolation game)" : "";
  const make = lineupChanges(call.verdict);
  if (make) return { label: `This week · ${make.count}${aside}`, text: make.text };
  return { label: `This week · ${call.verb === "Fix" ? "change" : "check"}${aside}`, text: standingCall(call, l) };
}

function firstsStrip(l: DeskLeague, read: WelcomeRead): TeamReadCard["firsts"] {
  // A pick that could land anywhere in a range would draw as several picks. Show the strip only once every slot is known.
  if (!read.firsts || !l.plan || read.firsts.cells.some((c) => c.mine === "maybe")) return null;
  const from = [...new Set(l.plan.nextFirsts.map((f) => f.from).filter((x): x is string => !!x).map(team))];
  const own = l.plan.ownNextFirst;
  const dark = `Dark: yours${from.length ? ` (from ${joinList(from, { max: 6 })})` : ""}.`;
  const light = own?.holder ? ` ${read.firsts.cells.some((c) => c.mine === "own") ? "Light: your own" : "Your own"}${own.slot ? ` ${slotLabel(own.slot)}` : " 1st"} belongs to ${team(own.holder)}.` : "";
  return { season: read.firsts.season, basis: read.firsts.basis, cells: read.firsts.cells, caption: dark + light };
}

const COUNT = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export function teamReadSubject(cards: Pick<TeamReadCard, "leagueName" | "plan" | "valueRank" | "teams">[]): string {
  if (cards.length === 1) return `${cards[0].leagueName.trim()}: ${cards[0].plan.name}, ${ordinal(cards[0].valueRank)} of ${cards[0].teams} in roster value`;
  const by = new Map<string, number>();
  for (const c of cards) by.set(c.plan.name, (by.get(c.plan.name) ?? 0) + 1);
  const noun = (n: string, k: number) => (n === "Middle" ? `Middle team${k > 1 ? "s" : ""}` : k === 1 ? n : /(sh|ch|s|x)$/.test(n) ? `${n}es` : `${n}s`);
  return `Your ${cards.length} dynasty teams: ${joinList([...by].map(([n, k]) => `${COUNT[k] ?? k} ${noun(n, k)}`))}`;
}

/** A reader with no dynasty team: the lineup calls lead. */
export function oneSeasonSubject(rows: Array<{ pill: string | null }>): string {
  const n = rows.filter((r) => r.pill === "Change").length;
  return `${rows.length === 1 ? "Your league" : `Your ${countNoun(rows.length, "league")}`} this week: ${n ? `${countNoun(n, "lineup")} to change` : "no lineup changes"}`;
}

export async function buildTeamRead(a: TeamReadArgs): Promise<TeamReadResult> {
  const nfl = await getNflState();
  if (!nfl || !nfl.week) return { ok: false, reason: "nfl_state_unavailable" };
  const tag = "team-read";
  // Without this week's projections the lineup engine still answers, but not with the calls the site shows. Wait for the next run.
  if (nfl.season_type === "regular" && (await fetchWeekProjections(nfl.season, nfl.week, 1)).size === 0) return { ok: false, reason: "projections_missing" };
  const [{ leagues }, desk] = await Promise.all([
    buildBriefLeagues({ username: a.username, season: nfl.season, nflWeek: nfl.week, seasonType: nfl.season_type, logTag: tag, now: a.now, withCharacter: true }),
    nfl.season_type === "regular" ? loadLineupDesk({ username: a.username, season: nfl.season, week: nfl.week, logTag: tag, now: a.now }) : Promise.resolve(null),
  ]);
  const scouts = new Map<string, LeagueScout | null>();
  await Promise.all(
    leagues.filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan).map(async (l) => {
      const r = await loadLeagueScout({ username: a.username, leagueId: l.leagueId, season: nfl.season, nflWeek: tradeClockWeek(nfl), seasonType: nfl.season_type, seasonStartDate: nfl.season_start_date ?? null, now: a.now }).catch((err: unknown) => {
        console.error(`[${tag}:scout]`, l.leagueId, err instanceof Error ? err.message : err);
        return null;
      });
      scouts.set(l.leagueId, r?.ok ? r.scout : null);
    }),
  );
  const reads = buildWelcomeReads(leagues, scouts, null, { pendingResearch: true });
  const inSeason = nfl.season_type === "regular";
  const calls = weekCalls(desk);
  const app = a.appUrl.replace(/\/$/, "");
  const built: TeamReadCard[] = reads.map((r) => {
    const l = leagues.find((x) => x.leagueId === r.leagueId)!;
    const q = new URLSearchParams({ username: a.username });
    const ask = new URLSearchParams({ username: a.username, season: nfl.season, ask: `What kind of team am I building in ${r.leagueName.trim().replace(/\.+$/, "")}, and what should I do next?` });
    return {
      ...r,
      points: (l.builds ?? []).map((b) => ({ age: b.age, stars: b.topShare, mine: b.isMe })),
      firsts: firstsStrip(l, r),
      move: shortMove(l, scouts.get(r.leagueId) ?? null, r, inSeason),
      week: weekLine(l, calls.get(r.leagueId), r),
      coachUrl: `${app}/leagues/${encodeURIComponent(r.leagueId)}/coach?${ask}`,
      leagueUrl: `${app}/leagues/${encodeURIComponent(r.leagueId)}?${q}#plan`,
    };
  });
  // No rooms or no map means player values never loaded: ranks and sales built on zeros must not send.
  const cards = built.filter((c) => c.rooms && c.points.length > 0);
  if (built.length && !cards.length) return { ok: false, reason: "player_values_missing" };
  const ids = new Set(cards.map((r) => r.leagueId));
  const dynasty = (id: string) => leagues.some((l) => l.leagueId === id && (l.kind === "dynasty" || l.kind === "keeper"));
  const tiles = welcomeTiles(leagues).filter((t) => !ids.has(t.leagueId) && !dynasty(t.leagueId));
  const reopen = [...scouts.values()].map((s) => (s && !s.trade.open ? s.trade.reopens : null)).find(Boolean) ?? null;
  // Nothing true to say: no dynasty team, and one-season leagues that are over.
  if (!cards.length && (!inSeason || !tiles.length)) return { ok: false, reason: "nothing_to_say" };
  const model: TeamReadModel = {
    cards,
    oneSeason: (inSeason ? tiles : []).map((t) => {
      const l = leagues.find((x) => x.leagueId === t.leagueId);
      const c = calls.get(t.leagueId);
      return { name: t.leagueName, standing: oneSeasonStanding(t, l), pill: c?.verb === "Fix" ? "Change" : c?.verb === "Check" ? "Check" : null, text: (c && lineupChanges(c.verdict)?.text) || standingCall(c, l) };
    }),
    unread: leagues.filter((l) => !ids.has(l.leagueId) && (dynasty(l.leagueId) || (inSeason && !tiles.some((t) => t.leagueId === l.leagueId)))).map((l) => l.leagueName.trim().replace(/\.+$/, "")),
    homeUrl: `${app}/home`,
    unsubscribeUrl: a.unsubscribeUrl,
    mailingAddress: a.mailingAddress,
    tradesReopen: reopen?.replace(/^[A-Z][a-z]{2} (?=[A-Z])/, "") ?? null,
  };
  return { ok: true, subject: cards.length ? teamReadSubject(cards) : oneSeasonSubject(model.oneSeason), ...renderTeamRead(model, (c) => PLAN_COLOR[c as PostureCategory]), model, phase: inSeason ? "season" : "after" };
}
