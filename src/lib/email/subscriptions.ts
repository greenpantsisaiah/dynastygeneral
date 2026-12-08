/**
 * Per-list email subscriptions (issue #371, Isaiah 2026-12-03: "an
 * architecture around individual subscriptions ... more emails or less, or
 * texts"). One registry of lists and one helper every sender reads, so a
 * new email or channel is a registry entry, not a new opt-out scheme.
 *
 * Storage: `notifications` rows with league_id "*" (no migration), the same
 * table every sender already reads for its send marks:
 *   - `optout_<list>`: this list is off.
 *   - `weekly_brief_optout` (STOP_ALL_KIND): every marketing list is off.
 *     It is the legacy kind the single opt-out wrote before #371, so
 *     everyone who unsubscribed before keeps getting nothing.
 * Transactional mail (sign-in links, receipts) never reads list state.
 */

import { OPT_OUT, verifyUnsubscribeToken } from "@/lib/email/unsubscribe";

export type Channel = "email" | "text" | "push";
export type LegalClass = "marketing" | "transactional";

export interface ListDef {
  id: string;
  channel: Channel;
  legal: LegalClass;
  /** On for a new account unless they turn it off. */
  defaultOn: boolean;
  /** Shown as a toggle on /account. */
  accountToggle: boolean;
  /** Account page label and the unsubscribe confirm page title. */
  name: string;
  /** One line: what it is and when it comes. */
  blurb: string;
  /**
   * What this email's unsubscribe link stops. "list" for a recurring email
   * (the link stops that email only); "all" for a one-time email, where
   * stopping only itself would stop nothing the reader gets again.
   */
  linkStops: "list" | "all";
  /** The unsubscribe confirm page, in a sentence a person would say. */
  stop: { title: string; button: string; done: string };
}

export const LISTS = [
  { id: "weekly_brief", channel: "email", legal: "marketing", defaultOn: true, accountToggle: true, name: "Weekly brief", blurb: "Tuesdays in season: last week's results, trades, waiver claims and your plans.", linkStops: "list", stop: { title: "Stop the weekly brief?", button: "Stop the weekly brief", done: "No more weekly briefs." } },
  { id: "game_day", channel: "email", legal: "marketing", defaultOn: true, accountToggle: true, name: "Game Day", blurb: "Before kickoff in season: lineup calls and the weekend's forecast.", linkStops: "list", stop: { title: "Stop Game Day emails?", button: "Stop Game Day emails", done: "No more Game Day emails." } },
  { id: "welcome", channel: "email", legal: "marketing", defaultOn: true, accountToggle: false, name: "Welcome email", blurb: "Once, when you sign up: a read of each of your teams.", linkStops: "all", stop: { title: "Stop all Dynasty General emails?", button: "Stop all emails", done: "No more emails from Dynasty General." } },
] as const satisfies readonly ListDef[];

export type ListId = (typeof LISTS)[number]["id"];

export const LIST_IDS: readonly ListId[] = LISTS.map((l) => l.id);

/** The stop-everything row. Kept at the pre-#371 kind so old opt-outs carry over. */
export const STOP_ALL_KIND = OPT_OUT.kind("weekly_brief");

export function isListId(x: string): x is ListId {
  return (LIST_IDS as readonly string[]).includes(x);
}

export function listDef(id: ListId): ListDef {
  return LISTS.find((l) => l.id === id)!;
}

/** The row kind that turns one list off. */
export function listOptOutKind(id: ListId): string {
  return `optout_${id}`;
}

/** Every row kind that stops `list` (for a sender's `.in("kind", ...)` read). */
export function optOutKinds(list: ListId): string[] {
  return [STOP_ALL_KIND, listOptOutKind(list)];
}

/** True when the given opt-out row kinds leave `list` on. */
export function isSubscribed(kinds: Iterable<string>, list: ListId): boolean {
  const off = new Set(optOutKinds(list));
  for (const k of kinds) if (off.has(k)) return false;
  return listDef(list).defaultOn;
}

/** Users the rows turn off for `list`. Rows of other kinds (send marks) are ignored. */
export function optedOutUsers(rows: Iterable<{ user_id: string; kind: string }>, list: ListId): Set<string> {
  const off = new Set(optOutKinds(list));
  const out = new Set<string>();
  for (const r of rows) if (off.has(r.kind)) out.add(r.user_id);
  return out;
}

/** Per-list state for one user, from their opt-out rows. */
export function preferences(kinds: Iterable<string>): Record<ListId, boolean> {
  const ks = [...kinds];
  return Object.fromEntries(LIST_IDS.map((id) => [id, isSubscribed(ks, id)])) as Record<ListId, boolean>;
}

/**
 * The last check before a send. A sender that reaches an address whose list
 * is off has a filtering bug: log it (opens an incident) and do not send.
 */
export function sendAllowed(args: { userId: string; list: ListId; optedOut: Set<string> }): boolean {
  if (!args.optedOut.has(args.userId)) return true;
  console.error("[subscriptions:sent-to-opted-out]", args.list, args.userId);
  return false;
}

/**
 * The rows to write when a user sets one list on or off. Turning a list on
 * while stop-everything is set clears stop-everything and keeps every other
 * list off, so one toggle never re-subscribes the rest.
 */
export function preferenceChange(current: Iterable<string>, list: ListId, on: boolean): { add: string[]; remove: string[] } {
  const kinds = new Set(current);
  if (!on) return { add: kinds.has(listOptOutKind(list)) ? [] : [listOptOutKind(list)], remove: [] };
  if (!kinds.has(STOP_ALL_KIND)) return { add: [], remove: kinds.has(listOptOutKind(list)) ? [listOptOutKind(list)] : [] };
  const others = LIST_IDS.filter((id) => id !== list && !kinds.has(listOptOutKind(id))).map(listOptOutKind);
  return { add: others, remove: [STOP_ALL_KIND, ...(kinds.has(listOptOutKind(list)) ? [listOptOutKind(list)] : [])] };
}

/** Every opt-out kind a user can hold (for reading their preferences). */
export const ALL_OPT_OUT_KINDS: string[] = [STOP_ALL_KIND, ...LIST_IDS.map(listOptOutKind)];

type Db = {
  from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** Read one user's opt-out row kinds. */
export async function readOptOutKinds(db: Db, userId: string): Promise<string[]> {
  const { data, error } = await db.from("notifications").select("kind").eq("user_id", userId).eq("league_id", OPT_OUT.league_id).in("kind", ALL_OPT_OUT_KINDS);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ kind: string }>).map((r) => r.kind);
}

async function writeRows(db: Db, userId: string, add: string[], remove: string[]): Promise<void> {
  const at = new Date().toISOString();
  if (add.length) {
    const { error } = await db.from("notifications").upsert(
      add.map((kind) => ({ user_id: userId, league_id: OPT_OUT.league_id, kind, status: "sent", error_message: null, sent_at: at })),
      { onConflict: "user_id,league_id,kind" },
    );
    if (error) throw new Error(error.message);
  }
  if (remove.length) {
    const { error } = await db.from("notifications").delete().eq("user_id", userId).eq("league_id", OPT_OUT.league_id).in("kind", remove);
    if (error) throw new Error(error.message);
  }
}

/** Turn one list on or off (the account page). */
export async function setListPreference(db: Db, userId: string, list: ListId, on: boolean): Promise<void> {
  const { add, remove } = preferenceChange(await readOptOutKinds(db, userId), list, on);
  await writeRows(db, userId, add, remove);
}

/** Unsubscribe: one list, or every marketing list. */
export async function recordOptOut(db: Db, userId: string, target: ListId | "all"): Promise<void> {
  await writeRows(db, userId, [target === "all" ? STOP_ALL_KIND : listOptOutKind(target)], []);
}

/**
 * Read an unsubscribe link. A link sent before #371 carries no `v=2` and
 * stops everything, as it promised. A one-time email's link (`linkStops:
 * "all"`, the welcome) stops everything too. Any other link stops its own
 * list unless the reader pressed "stop everything" (`scope=all`).
 * `stopsAll` is true when the link can only stop everything, so the confirm
 * page offers that one choice.
 */
export function parseUnsubscribeLink(url: URL): { u: string; l: ListId | null; legacy: boolean; stopsAll: boolean; scope: "list" | "all"; valid: boolean } {
  const u = url.searchParams.get("u") ?? "";
  const raw = url.searchParams.get("l") ?? "weekly_brief";
  const t = url.searchParams.get("t") ?? "";
  const legacy = url.searchParams.get("v") !== "2";
  const l = isListId(raw) ? raw : null;
  const valid = !!l && /^[0-9a-f-]{36}$/i.test(u) && verifyUnsubscribeToken(u, t, raw);
  const stopsAll = legacy || (!!l && listDef(l).linkStops === "all");
  const scope = stopsAll || url.searchParams.get("scope") === "all" ? "all" : "list";
  return { u, l, legacy, stopsAll, scope, valid };
}
