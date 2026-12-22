/**
 * The three analysts on a drop. ONE path for every add/drop surface (the
 * brief's claim card, /home, Coach), so the email shows the split in one
 * line and Coach continues the same argument instead of re-deciding.
 *
 * Decision (Isaiah, 2026-12-01): every decision runs all three analysts
 * through one engine; the display collapses to "all three agree" when
 * they do and names the dissent when they don't. No per-surface rule for
 * which items get voices.
 *
 * Each analyst is a POLICY over the same lineup-safe list from
 * `dropCandidates` (roster-room.ts). None builds its own list.
 * - Moneyballer: lose the least trade value now, nothing else.
 * - Strategist: lose the least value two seasons out. A veteran who has
 *   lost his job (`lost_role`) is worth nothing two seasons out whatever
 *   the market says, so he goes first; then value aged forward on the
 *   canonical `ageRetention` curve.
 * - Gambler: lose the fewest points the rest of this season. A healthy
 *   veteran who has lost his job scores nothing, so he goes first; then the
 *   lowest points per game (value when no points). A player out this week
 *   is NOT ranked first: a one-week Out tag says nothing about the rest of
 *   the season (design-qa on #319: "cut Jake Ferguson, Out one week").
 *
 * For a team whose season is decided the candidates carry `value_ahead`
 * (roster-horizon.ts) and no analyst argues from this season's points: the
 * Strategist cuts the least value ahead, and the Gambler, who bets on upside,
 * cuts a player past his rising years before one who can still climb.
 *
 * The call is the list's own order (`compareDrops`: lost job first, then
 * least value). It is the call the brief prints and the one Coach opens
 * with (Isaiah, 2026-12-03: the brief cut Jalen McMillan, on IR and about to
 * return, by value alone while Deshaun Watson sat healthy without a job).
 *
 * Pure. Numbers cited in lines come only from the inputs.
 */

import { ageRetention, isPrePeak } from "@/lib/players/age-curve";
import type { VoiceName } from "@/lib/strategy/verdict/voices";
import { ANALYST } from "@/lib/decisions/analysts";
import { HORIZON_YEARS } from "./roster-horizon";
import { wontScoreLine, type DropCandidate } from "./roster-room";

/** Seasons the Strategist looks ahead. */
export const STRATEGIST_HORIZON_YEARS = HORIZON_YEARS;

export interface DropVoiceInput extends DropCandidate {
  age?: number | null;
  /** This season's points per game, when known. */
  ppg?: number | null;
  /** Sleeper injury status, for the line ("Out", "IR"). */
  injury?: string | null;
}

export interface DropPick {
  id: string;
  name: string;
  age?: number | null;
  value?: number;
}

export interface DropVoiceRead {
  voice: VoiceName;
  drops: DropPick[];
  line: string;
  /** This analyst's whole cut order, first to go first: lets a later read re-pick around this week's lineup (lineupVoices). */
  order?: DropPick[];
}

export interface DropVoices {
  /** How many players must go (rosterRoom.drops_for_one_add). */
  count: number;
  /** The engine's call: the list's own order (compareDrops), the same as the brief. */
  call: { id: string; name: string }[];
  voices: DropVoiceRead[];
  /** True when every analyst names the same set. */
  agree: boolean;
  /** One line for the email / home card. */
  summary: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function futureValue(c: DropVoiceInput): number {
  if (c.value_ahead != null) return c.value_ahead;
  if (c.age == null) return c.value;
  const now = ageRetention(c.position, c.age);
  const later = ageRetention(c.position, c.age + STRATEGIST_HORIZON_YEARS);
  return c.value * (later / Math.max(now, 0.01));
}

const join = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function dropVoices(all: readonly DropVoiceInput[], count: number, opts: { lineup?: ReadonlySet<string> } = {}): DropVoices | null {
  if (count <= 0 || all.length === 0) return null;
  const n = Math.min(count, all.length);
  const pick = (sorted: DropVoiceInput[]) => sorted.slice(0, n);
  const tie = (a: DropVoiceInput, b: DropVoiceInput) => a.value - b.value || a.id.localeCompare(b.id);

  const call = pick([...all]);
  // A dissent never names a player in this week's starting lineup (OR35, design-qa on #694: Imaginary
  // Football's card said "Gambler would cut Caleb Douglas" beside his inactives check). The call itself
  // is the list's order and is untouched; the analysts argue only over who is not starting, plus the call.
  const callIds = new Set(call.map((c) => c.id));
  const benchOnly = all.filter((c) => callIds.has(c.id) || !opts.lineup?.has(c.id));
  const candidates = benchOnly.length >= n ? benchOnly : [...all];
  const moneyAll = [...candidates].sort(tie);
  const money = pick(moneyAll);
  // Will not score: a lost job first, then a hurt veteran with no projected week.
  const gone = (c: DropVoiceInput) => (c.lost_role ? 2 : c.no_return ? 1 : 0);
  const lost = (a: DropVoiceInput, b: DropVoiceInput) => gone(b) - gone(a);
  const stratAll = [...candidates].sort((a, b) => lost(a, b) || futureValue(a) - futureValue(b) || tie(a, b));
  const strat = pick(stratAll);
  // Points per game in the games he played (recentProductionReader), when every
  // candidate has one; otherwise value, labelled as value. Never mixes the scales.
  const ppgOf = (c: DropVoiceInput) => c.ppg ?? c.recent?.perGame ?? null;
  const usePpg = candidates.every((c) => ppgOf(c) != null);
  const ahead = candidates.every((c) => c.value_ahead != null);
  const rising = (c: DropVoiceInput) => isPrePeak(c.position, c.age ?? null);
  const gambAll = [...candidates].sort(
    (a, b) => ahead ? Number(rising(a)) - Number(rising(b)) || futureValue(a) - futureValue(b) || tie(a, b) : lost(a, b) || (usePpg ? ppgOf(a)! - ppgOf(b)! : a.value - b.value) || tie(a, b),
  );
  const gamb = pick(gambAll);
  // A next-season read carries the fact its dissent prints; this season's stays name only.
  const ord = (xs: DropVoiceInput[]): DropPick[] => xs.map(({ id, name, age, value }) => (ahead ? { id, name, age, value } : { id, name }));

  const noJob = (c: DropVoiceInput) => wontScoreLine(c);
  const status = (c: DropVoiceInput) => {
    const s = (c.injury ?? "").toUpperCase();
    if (s === "IR" || s === "PUP") return `on ${s}`;
    return s ? s.charAt(0) + s.slice(1).toLowerCase() : "Out";
  };
  const voices: DropVoiceRead[] = [
    {
      voice: "moneyball",
      drops: ord(money),
      order: ord(moneyAll),
      line: `Cut the least trade value: ${money.map((c) => `${c.name} (value ${r1(c.value)}${c.out ? `, ${status(c)}` : ""})`).join(", ")}.`,
    },
    {
      voice: "strategist",
      drops: ord(strat),
      order: ord(stratAll),
      line: `Cut what is worth least in ${STRATEGIST_HORIZON_YEARS} seasons: ${strat
        .map((c) =>
          gone(c)
            ? `${c.name} (${noJob(c)}${c.age != null ? `, age ${c.age}` : ""})`
            : `${c.name} (value ${r1(c.value)} now, ${r1(futureValue(c))} in ${STRATEGIST_HORIZON_YEARS} seasons${c.age != null ? `, age ${c.age}` : ""})`,
        )
        .join(", ")}.`,
    },
    {
      voice: "gambler",
      drops: ord(gamb),
      order: ord(gambAll),
      line: ahead ? `Keep the young bets and cut who has the least room to climb: ${gamb.map((c) => `${c.name} (${c.age != null ? `age ${c.age}, ` : ""}value ${r1(c.value)})`).join(", ")}.` : `${
        gamb.some((c) => gone(c))
          ? `Cut who will not score first, then ${usePpg ? "who scores least a game" : "the least value"}`
          : usePpg
            ? "Cut who scores least a game"
            : "Cut the least value of the players who still have a job"
      }: ${gamb
        .map((c) => `${c.name} (${gone(c) ? noJob(c) : usePpg ? `${r1(ppgOf(c)!)} points a game` : `value ${r1(c.value)}`})`)
        .join(", ")}.`,
    },
  ];

  const callOut = call.map(({ id, name }) => ({ id, name }));
  return { count: n, call: callOut, voices, ...agreement(callOut, voices, ahead) };
}

const key = (d: { id: string }[]) => d.map((x) => x.id).sort().join();

/** Why each analyst dissents when the cut is for the seasons ahead (value_ahead), each with the player's own number. */
const AHEAD_WHY: Record<DropVoiceRead["voice"], (d: Pick<DropPick, "age" | "value">) => string> = {
  moneyball: (d) => `, for the least trade value today${d.value != null ? ` (${r1(d.value)})` : ""}`,
  strategist: (d) => `, for the least value in 2 seasons${d.age != null ? ` at ${d.age} now` : ""}`,
  gambler: (d) => `, for the least room to climb${d.age != null ? ` at ${d.age}` : ""}`,
};

/** Agreement and the one-line summary, from the call and each analyst's drops. */
function agreement(call: { id: string; name: string }[], voices: DropVoiceRead[], ahead = false): { agree: boolean; summary: string } {
  const callKey = key(call);
  const agree = voices.every((v) => key(v.drops) === callKey);
  if (agree) return { agree, summary: "All three analysts agree." };
  const callIds = new Set(call.map((d) => d.id));
  const summary = voices
    .filter((v) => key(v.drops) !== callKey)
    .map((v) => {
      const inPicks = v.drops.filter((d) => !callIds.has(d.id));
      const ins = inPicks.map((d) => d.name);
      const vIds = new Set(v.drops.map((d) => d.id));
      const outs = call.filter((d) => !vIds.has(d.id)).map((d) => d.name);
      return `${ANALYST[v.voice].name} would cut ${join(ins)} instead of ${join(outs)}${ahead ? AHEAD_WHY[v.voice](inPicks.length === 1 ? inPicks[0] : {}) : ""}.`;
    })
    .join(" ");
  return { agree, summary };
}

/**
 * The analysts re-read against this week's lineup (OR35, design-qa on #694): a
 * dissent never names a player the lineup plays this week (Sleeper's starters
 * after the lineup moves, plus the players those moves start). Each analyst
 * keeps his own order and skips players who play; the call is untouched. An
 * analyst who cannot re-pick (a read saved before `order` existed, or nobody
 * left who sits) is left out of the summary, and the summary says so: it never
 * names a player who plays and never turns a dropped dissent into "All three
 * analysts agree."
 */
export function lineupVoices(v: DropVoices | null | undefined, playing: ReadonlySet<string>): DropVoices | null {
  if (!v) return v ?? null;
  const callIds = new Set(v.call.map((d) => d.id));
  const names = (r: DropVoiceRead) => r.drops.some((d) => playing.has(d.id) && !callIds.has(d.id));
  let changed = false;
  const kept: DropVoiceRead[] = [];
  const benched: DropVoiceRead[] = [];
  for (const r of v.voices) {
    if (!names(r)) { kept.push(r); continue; }
    changed = true;
    const drops = (r.order ?? []).filter((d) => callIds.has(d.id) || !playing.has(d.id)).slice(0, v.count);
    if (drops.length < v.count) { benched.push(r); continue; }
    kept.push({ ...r, drops, line: `${ANALYST[r.voice].name} would cut ${join(drops.map((d) => d.name))}.` });
  }
  if (!changed) return v;
  const base = agreement(v.call, kept);
  if (!benched.length) return { ...v, voices: kept, ...base };
  // Phrased with no verb to agree in number (lint: count nouns go through countNoun).
  const out = `Set aside: the ${join(benched.map((r) => ANALYST[r.voice].name))} read, which names a player who starts this week.`;
  const rest = kept.length ? (base.agree ? `Same cut as the call: ${join(kept.map((r) => ANALYST[r.voice].name))}.` : base.summary) : "";
  return { ...v, voices: kept, agree: false, summary: [rest, out].filter(Boolean).join(" ") };
}
