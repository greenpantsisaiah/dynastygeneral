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
 * - Moneyballer: lose the least value now (the list's own order). This is
 *   the call the brief prints.
 * - Strategist: lose the least value two seasons out (value aged forward
 *   on the canonical `ageRetention` curve), so an aging veteran goes
 *   before a young bench piece of equal value.
 * - Gambler: lose the least this week. A player who is out this week goes
 *   first, then the lowest points per game (value when no points).
 *
 * Pure. Numbers cited in lines come only from the inputs.
 */

import { ageRetention } from "@/lib/players/age-curve";
import type { VoiceName } from "@/lib/strategy/verdict/voices";
import { ANALYST } from "@/lib/decisions/analysts";
import type { DropCandidate } from "./roster-room";

/** Seasons the Strategist looks ahead. */
export const STRATEGIST_HORIZON_YEARS = 2;

export interface DropVoiceInput extends DropCandidate {
  age?: number | null;
  /** This season's points per game, when known. */
  ppg?: number | null;
  /** Sleeper injury status, for the line ("Out", "IR"). */
  injury?: string | null;
}

export interface DropVoiceRead {
  voice: VoiceName;
  drops: { id: string; name: string }[];
  line: string;
}

export interface DropVoices {
  /** How many players must go (rosterRoom.drops_for_one_add). */
  count: number;
  /** The engine's call: the Moneyballer's drops, the same as the brief. */
  call: { id: string; name: string }[];
  voices: DropVoiceRead[];
  /** True when every analyst names the same set. */
  agree: boolean;
  /** One line for the email / home card. */
  summary: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function futureValue(c: DropVoiceInput): number {
  if (c.age == null) return c.value;
  const now = ageRetention(c.position, c.age);
  const later = ageRetention(c.position, c.age + STRATEGIST_HORIZON_YEARS);
  return c.value * (later / Math.max(now, 0.01));
}

const join = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function dropVoices(candidates: readonly DropVoiceInput[], count: number): DropVoices | null {
  if (count <= 0 || candidates.length === 0) return null;
  const n = Math.min(count, candidates.length);
  const pick = (sorted: DropVoiceInput[]) => sorted.slice(0, n);
  const tie = (a: DropVoiceInput, b: DropVoiceInput) => a.value - b.value || a.id.localeCompare(b.id);

  const money = pick([...candidates]);
  const strat = pick([...candidates].sort((a, b) => futureValue(a) - futureValue(b) || tie(a, b)));
  const gamb = pick(
    [...candidates].sort(
      (a, b) =>
        Number(b.out) - Number(a.out) ||
        (a.ppg ?? a.value) - (b.ppg ?? b.value) ||
        tie(a, b),
    ),
  );

  const status = (c: DropVoiceInput) => {
    const s = (c.injury ?? "").toUpperCase();
    if (s === "IR" || s === "PUP") return `on ${s}`;
    return s ? s.charAt(0) + s.slice(1).toLowerCase() : "Out";
  };
  const voices: DropVoiceRead[] = [
    {
      voice: "moneyball",
      drops: money.map(({ id, name }) => ({ id, name })),
      line: `Cut the least value: ${money.map((c) => `${c.name} (value ${r1(c.value)})`).join(", ")}.`,
    },
    {
      voice: "strategist",
      drops: strat.map(({ id, name }) => ({ id, name })),
      line: `Cut what is worth least in ${STRATEGIST_HORIZON_YEARS} seasons: ${strat
        .map((c) => `${c.name} (value ${r1(c.value)} now, ${r1(futureValue(c))} in ${STRATEGIST_HORIZON_YEARS} seasons${c.age != null ? `, age ${c.age}` : ""})`)
        .join(", ")}.`,
    },
    {
      voice: "gambler",
      drops: gamb.map(({ id, name }) => ({ id, name })),
      line: `Cut who helps least this week: ${gamb
        .map((c) => `${c.name} (${c.out ? status(c) + " this week" : c.ppg != null ? `${r1(c.ppg)} points a game` : `value ${r1(c.value)}`})`)
        .join(", ")}.`,
    },
  ];

  const key = (d: { id: string }[]) => d.map((x) => x.id).sort().join();
  const callKey = key(voices[0].drops);
  const agree = voices.every((v) => key(v.drops) === callKey);
  let summary: string;
  if (agree) {
    summary = "All three analysts agree.";
  } else {
    const callIds = new Set(voices[0].drops.map((d) => d.id));
    summary = voices
      .slice(1)
      .filter((v) => key(v.drops) !== callKey)
      .map((v) => {
        const ins = v.drops.filter((d) => !callIds.has(d.id)).map((d) => d.name);
        const vIds = new Set(v.drops.map((d) => d.id));
        const outs = voices[0].drops.filter((d) => !vIds.has(d.id)).map((d) => d.name);
        return `${ANALYST[v.voice].name} would cut ${join(ins)} instead of ${join(outs)}.`;
      })
      .join(" ");
  }
  return { count: n, call: voices[0].drops, voices, agree, summary };
}
