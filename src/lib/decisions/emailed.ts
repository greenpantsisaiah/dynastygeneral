/**
 * Emailed trades stay as emailed (Isaiah, 2026-11-26/27: the email named
 * ladovina11, the app named Revolver420 four hours later). The weekly
 * brief saves each trade item it sends; the app shows that saved item, word
 * for word, until its trade-by time, in place of whatever the live rebuild
 * says for that league. After the deadline the live read takes over.
 *
 * Reads and writes are best-effort: a missing table or a failed query
 * leaves the live items untouched (never blocks the email or the page).
 */

import type { DecisionDigest, DecisionItem, TradeItem } from "./items";
import { nextBriefDayLabel } from "@/lib/email/brief-schedule";
import { MAP_TOKEN_PATTERN, mapTokenItemId, mapTokenMatches, type MapPayload } from "@/lib/strategy/build/map-image";

/** The rows to save at send time: trade items that carry a deadline. */
export function emailedTradeRows(args: {
  userId: string;
  items: DecisionItem[];
  templateVersion: string;
  sendMode: "broadcast" | "preview";
  sentAt: Date;
}) {
  return args.items
    .filter((i): i is TradeItem => i.kind === "trade" && i.delivery.emailed && !!i.deadline)
    .map((i): EmailedRow => ({
      user_id: args.userId,
      item_id: i.id,
      kind: i.kind,
      league_id: i.league_id,
      deadline: i.deadline,
      item: { ...i, emailed_at: args.sentAt.toISOString() },
      template_version: args.templateVersion,
      send_mode: args.sendMode,
      sent_at: args.sentAt.toISOString(),
    }));
}

/** One saved row of emailed_decision_items. Trades keep kind "trade"; every other call has its own kind (emailed-calls.ts). */
export interface EmailedRow {
  user_id: string;
  item_id: string;
  kind: string;
  league_id: string | null;
  deadline: string | null;
  item: unknown;
  template_version: string;
  send_mode: "broadcast" | "preview";
  sent_at: string;
}

type Db = {
  from: (t: string) => {
    upsert: (rows: unknown[], opts: { onConflict: string }) => PromiseLike<{ error: { message: string } | null }>;
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        gt: (c: string, v: string) => {
          order: (c: string, o: { ascending: boolean }) => PromiseLike<{ data: Array<{ item: unknown; sent_at: string; kind?: string }> | null; error: { message: string } | null }>;
        };
      };
    };
  };
};

export async function saveEmailedTrades(db: unknown, rows: EmailedRow[], tag = "[emailed-items:save]"): Promise<void> {
  if (rows.length === 0) return;
  try {
    const { error } = await (db as Db).from("emailed_decision_items").upsert(rows, { onConflict: "user_id,item_id" });
    if (error) console.error(tag, error.message, `${rows.length} row(s), first ${rows[0].item_id}`);
  } catch (err) {
    console.error(tag, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
}

/** The user's emailed trades whose deadline has not passed, newest send first. */
export async function loadEmailedTrades(db: unknown, userId: string, now: Date): Promise<TradeItem[]> {
  try {
    const { data, error } = await (db as Db)
      .from("emailed_decision_items")
      .select("item, sent_at, kind")
      .eq("user_id", userId)
      .gt("deadline", now.toISOString())
      .order("sent_at", { ascending: false });
    if (error) {
      console.error("[emailed-items:load]", error.message);
      return [];
    }
    // Only trade rows. Other kinds (brief_item, lineup_*, matchup_forecast) are the ledger of what other emails said.
    return (data ?? []).filter((r) => (r.kind ?? "trade") === "trade").map((r) => r.item).filter((i): i is TradeItem => !!i && (i as TradeItem).kind === "trade");
  } catch (err) {
    console.error("[emailed-items:load]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return [];
  }
}

/** How far back the brief's look-back reads the previous send (a weekly cadence plus slack). */
export const LOOK_BACK_DAYS = 9;

/**
 * The trades the PREVIOUS brief broadcast to this user, for the look-back
 * (last week's calls, checked). Broadcasts only, sent between LOOK_BACK_DAYS
 * and 12 hours ago, so this week's send never grades itself. One per item.
 */
export async function loadPreviousEmailedTrades(db: unknown, userId: string, now: Date): Promise<TradeItem[]> {
  try {
    const { data, error } = await (db as PrevDb)
      .from("emailed_decision_items")
      .select("item, sent_at")
      .eq("user_id", userId)
      .eq("send_mode", "broadcast")
      .gt("sent_at", new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000).toISOString())
      .lt("sent_at", new Date(now.getTime() - 12 * 3_600_000).toISOString())
      .order("sent_at", { ascending: false });
    if (error) {
      console.error("[emailed-items:previous]", error.message);
      return [];
    }
    const seen = new Set<string>();
    return (data ?? [])
      .map((r) => r.item)
      .filter((i): i is TradeItem => !!i && (i as TradeItem).kind === "trade" && !seen.has((i as TradeItem).id) && !!seen.add((i as TradeItem).id));
  } catch (err) {
    console.error("[emailed-items:previous]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return [];
  }
}

type PrevDb = {
  from: (t: string) => {
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        eq: (c: string, v: string) => {
          gt: (c: string, v: string) => {
            lt: (c: string, v: string) => {
              order: (c: string, o: { ascending: boolean }) => PromiseLike<{ data: Array<{ item: unknown; sent_at: string }> | null; error: { message: string } | null }>;
            };
          };
        };
      };
    };
  };
};

/**
 * Why an emailed trade can no longer be made, or null while it can (OR35,
 * #727): the player the user sends must still be his, and the player he
 * opens by asking for must still be on the named buyer's roster. Picks are
 * not checked (Sleeper's traded picks are not in the league's player lists).
 * Unknown rosters (no league, renamed buyer) read as still open.
 */
export function emailedTradeOff(
  t: TradeItem,
  league: { myPlayerIds?: string[]; playersByManager?: Record<string, string[]> } | undefined,
): string | null {
  if (!league?.myPlayerIds) return null;
  const leadId = t.id.split(":").pop() ?? "";
  const lead = t.offer?.send?.[0] ?? "that player";
  const off = (why: string) => `The emailed trade for ${lead} is off: ${why}`;
  if (leadId && !league.myPlayerIds.includes(leadId)) return off(`${lead} is no longer on your roster.`);
  const buyer = league.playersByManager?.[t.manager];
  if (!buyer) return null;
  const a = t.ask;
  const opening = a ? (a.fair ?? a.great ?? a.floor) : null;
  for (const p of [opening, opening?.plus]) {
    if (!p || p.kind === "pick" || p.player_id.startsWith("pick:")) continue;
    if (!buyer.includes(p.player_id)) return off(`${p.name} is no longer on ${t.manager}'s roster.`);
  }
  return null;
}

/**
 * Pure overlay. For each league with a live (unexpired) emailed trade, the
 * newest emailed trade replaces the live trade and league call for that
 * league. The hero headline is rewritten only when the trade count moved.
 * `offReason` re-checks each emailed trade against today's rosters: one that
 * fails leaves the live read for its league and puts one "is off" line in
 * the subline, logged `[emailed-trade:stale]`.
 */
export function overlayEmailedTrades(args: {
  items: DecisionItem[];
  digest: DecisionDigest;
  emailed: TradeItem[];
  now: Date;
  offReason?: (t: TradeItem) => string | null;
}): { items: DecisionItem[]; digest: DecisionDigest } {
  const byLeague = new Map<string, TradeItem>();
  const decided = new Set<string>();
  const offLines: string[] = [];
  for (const t of args.emailed) {
    if (!t.league_id || !t.deadline || new Date(t.deadline).getTime() <= args.now.getTime()) continue;
    // The newest send per league decides; an older one never stands in for an off trade.
    if (decided.has(t.league_id)) continue;
    decided.add(t.league_id);
    const off = args.offReason?.(t) ?? null;
    if (off) {
      console.warn("[emailed-trade:stale]", t.id, off);
      offLines.push(off);
      continue;
    }
    byLeague.set(t.league_id, t);
  }
  const withOff = (d: DecisionDigest): DecisionDigest => (offLines.length ? { ...d, subline: [...offLines, d.subline].filter(Boolean).join(" ") } : d);
  if (byLeague.size === 0) return { items: args.items, digest: withOff(args.digest) };
  const liveTrades = args.items.filter((i) => i.kind === "trade").length;
  const kept = args.items.filter((i) => !(i.league_id && byLeague.has(i.league_id) && (i.kind === "trade" || i.kind === "league_call")));
  const items = [...kept, ...byLeague.values()];
  const trades = items.filter((i): i is TradeItem => i.kind === "trade");
  if (trades.length === liveTrades) return { items, digest: withOff(args.digest) };
  const n = trades.length === 1 ? "1 trade" : `${trades.length} trades`;
  const first = [...trades].sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""))[0];
  const by = first?.deadline_label?.startsWith("Trade before ") ? first.deadline_label.slice("Trade before ".length) : null;
  return {
    items,
    digest: withOff({
      ...args.digest,
      headline: by ? `${n} worth trying before ${by}.` : `${n} worth trying.`,
      subline: "Trades from your email stay here as emailed until their trade-by time.",
    }),
  };
}

/** One emailed trade, looked up by the id an email button carries. */
export interface EmailedTradeLookup {
  item: TradeItem;
  userId: string;
}

type LookupDb = {
  from: (t: string) => {
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        order: (c: string, o: { ascending: boolean }) => {
          limit: (n: number) => PromiseLike<{ data: Array<{ item: unknown; user_id: string }> | null; error: { message: string } | null }>;
        };
      };
    };
  };
};

/**
 * The newest saved copy of an emailed trade by its item id (deadline passed
 * or not), so an email link can still be answered after sign-out or after
 * the trade-by time. Best-effort: null on a missing row or a failed query.
 */
export async function loadEmailedTradeById(db: unknown, itemId: string): Promise<EmailedTradeLookup | null> {
  if (!itemId.startsWith("trade:")) return null;
  try {
    const { data, error } = await (db as LookupDb)
      .from("emailed_decision_items")
      .select("item, user_id")
      .eq("item_id", itemId)
      .order("sent_at", { ascending: false })
      .limit(1);
    if (error) {
      console.error("[emailed-items:lookup]", error.message);
      return null;
    }
    const row = data?.[0];
    const item = row?.item as TradeItem | undefined;
    return row && item && item.kind === "trade" ? { item, userId: row.user_id } : null;
  } catch (err) {
    console.error("[emailed-items:lookup]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

/** True while an emailed trade can still be acted on. */
export function emailedTradeIsOpen(item: TradeItem, now: Date): boolean {
  return !!item.deadline && new Date(item.deadline).getTime() > now.getTime();
}

/**
 * What /home says when an email link points at a trade that is no longer on
 * the page. Names the move, says it is off once, and gives the next step,
 * per the actionable intelligence rule (no bare "expired"). `liveTrades` is
 * the trade count the page shows right now, so the note never contradicts
 * the hero above it.
 */
export function closedTradeNote(item: TradeItem | null, now: Date, liveTrades: number | null): { headline: string; line: string } {
  const next = `The next brief, ${nextBriefDayLabel(now)}, reprices it.`;
  const nowLine = liveTrades === null
    ? ""
    : liveTrades === 0
    ? `Nothing${item ? " else" : ""} is worth trading this week; your league calls are below.`
    : `The ${liveTrades === 1 ? "1 trade" : `${liveTrades} trades`} worth trying this week ${liveTrades === 1 ? "is" : "are"} below.`;
  if (!item) {
    return {
      headline: "That trade from your email is not on this page.",
      line: `The link does not match a trade saved for this account, so there is nothing to send from it. ${nowLine}`.trim(),
    };
  }
  const league = item.league_name ?? "this league";
  const when = item.deadline_label?.replace(/^Trade before /, "") ?? null;
  const to = item.manager ? ` to ${item.manager}` : "";
  const passed = !emailedTradeIsOpen(item, now);
  return {
    headline: `The ${league} trade from your email is off.`,
    line: passed
      ? `Its safe trade-by time${when ? `, ${when},` : ""} has passed, so don't send the offer${to}. ${next} ${nowLine}`.trim()
      : `This week's read no longer recommends it, so don't send the offer${to}. ${next} ${nowLine}`.trim(),
  };
}

/**
 * Game-day calls emailed in the look-back window (lineup swaps, fallbacks,
 * verdicts; emailed-calls.ts), for the brief's "Week N, checked". Preview
 * sends count too (the founder's own lineups are graded from them), deduped
 * by item id. The grader filters to the results week.
 */
export async function loadPreviousGameDayCalls(db: unknown, userId: string, now: Date): Promise<Array<{ item_id: string; kind: string; item: Record<string, unknown> }>> {
  try {
    const { data, error } = await (db as GameDayDb)
      .from("emailed_decision_items")
      .select("item_id, kind, item, sent_at")
      .eq("user_id", userId)
      .in("kind", ["lineup_swap", "lineup_fallback", "lineup_verdict"])
      .gt("sent_at", new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000).toISOString())
      .order("sent_at", { ascending: false });
    if (error) {
      console.error("[emailed-items:game-day]", error.message);
      return [];
    }
    const seen = new Set<string>();
    return (data ?? []).filter((r) => r.item && !seen.has(r.item_id) && !!seen.add(r.item_id)).map((r) => ({ item_id: r.item_id, kind: r.kind, item: r.item as Record<string, unknown> }));
  } catch (err) {
    console.error("[emailed-items:game-day]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return [];
  }
}

type GameDayDb = {
  from: (t: string) => {
    select: (cols: string) => {
      eq: (c: string, v: string) => {
        in: (c: string, v: string[]) => {
          gt: (c: string, v: string) => {
            order: (c: string, o: { ascending: boolean }) => PromiseLike<{ data: Array<{ item_id: string; kind: string; item: unknown; sent_at: string }> | null; error: { message: string } | null }>;
          };
        };
      };
    };
  };
};

/**
 * The build map the brief's short link names (size fallback step 5, #534), as a row to save BEFORE the send.
 * Stored beside the emailed items (kind "build_map"; trades and brief items never read it). No deadline: the
 * map is the one the email drew, and the link must keep opening it.
 */
export function mapTokenRow(args: { userId: string; token: string; payload: MapPayload; templateVersion: string; sendMode: "broadcast" | "preview"; sentAt: Date }): EmailedRow {
  return {
    user_id: args.userId,
    item_id: mapTokenItemId(args.token),
    kind: "build_map",
    league_id: null,
    deadline: null,
    item: { kind: "build_map", token: args.token, payload: args.payload },
    template_version: args.templateVersion,
    send_mode: args.sendMode,
    sent_at: args.sentAt.toISOString(),
  };
}

/**
 * The saved map for a short token (service role: the reader may be signed out). The stored payload is checked
 * against its token before it is returned, so a row that was edited or a guessed token draws nothing.
 * Null and a `[build-map:token]` log (an incident) when the token is well formed but nothing valid is stored.
 */
export async function loadEmailedMapByToken(db: unknown, token: string): Promise<MapPayload | null> {
  if (!MAP_TOKEN_PATTERN.test(token)) return null;
  try {
    const { data, error } = await (db as LookupDb)
      .from("emailed_decision_items")
      .select("item, user_id")
      .eq("item_id", mapTokenItemId(token))
      .order("sent_at", { ascending: false })
      .limit(1);
    if (error) {
      console.error("[build-map:token]", error.message);
      return null;
    }
    const stored = (data?.[0]?.item as { kind?: string; payload?: MapPayload } | undefined) ?? null;
    if (!stored || stored.kind !== "build_map" || !stored.payload) {
      console.error("[build-map:token]", `no saved map for token ${token.slice(0, 6)}...`);
      return null;
    }
    if (!mapTokenMatches(token, stored.payload)) {
      console.error("[build-map:token]", `saved map does not match token ${token.slice(0, 6)}...`);
      return null;
    }
    return stored.payload;
  } catch (err) {
    console.error("[build-map:token]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}
