import { BUILD_POSITIONS, ROOM_CHIP_CLASS, ROOM_WORD } from "@/lib/strategy/build/bands";
import { ordinal, planJob, planMeans, planName } from "@/lib/strategy/posture/plan";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { BuildMeaning } from "@/components/scout/league-scout-view";
import { SAMPLE_BUILD_LEAGUES } from "@/components/landing/sample-builds";
import { TEAM_TYPE_SAMPLE_LABEL } from "@/lib/landing/team-type-copy";

/**
 * The sample "Your team" card on /team-type and in the "card" ad (2026-12-19).
 * A made-up team: the reader's team in "Couch GMs Dynasty", the same made-up
 * league the homepage tiles and builds map use, so the build line, the rooms
 * and the plan agree with those samples (sample-teams.tsx: a contender, WR
 * 1st of 12, TE 10th). The build line and the "What it means" lines come from
 * the app's own code (buildNameLine via sample-builds, buildMeans, planMeans),
 * so the sample cannot drift from what a real username gets.
 */
export const SAMPLE_TEAM_TYPE_LEAGUE = SAMPLE_BUILD_LEAGUES[0];
export const SAMPLE_TEAM_TYPE = SAMPLE_TEAM_TYPE_LEAGUE.builds[0];
export const SAMPLE_TEAM_TYPE_PLAN: PostureCategory = "contender";
/**
 * Made up for the sample: three players whose ages fit a prime, top-heavy, WR-led core.
 * They are real players, so each age is computed from the birth date at render
 * rather than typed: a typed age goes wrong on his birthday (Jayden Daniels read
 * 25 the day after he turned 26, QA 2026-12-19).
 */
const SAMPLE_TOP_BORN = [
  { name: "Ja'Marr Chase", born: "2000-03-01" },
  { name: "Puka Nacua", born: "2001-05-29" },
  { name: "Jayden Daniels", born: "2000-12-18" },
];

/** Whole years old on `on` (UTC dates). */
export function ageOn(born: string, on: Date): number {
  const [y, m, d] = born.split("-").map(Number);
  const month = on.getUTCMonth() + 1;
  const beforeBirthday = month < m || (month === m && on.getUTCDate() < d);
  return on.getUTCFullYear() - y - (beforeBirthday ? 1 : 0);
}

export function sampleTeamTypeTop(on: Date = new Date()) {
  return SAMPLE_TOP_BORN.map((p) => ({ name: p.name, age: ageOn(p.born, on) }));
}

/** `names: false` drops the "Top 3" line: the paid ad image names no NFL player (claims steward on #852). */
export function SampleTeamType({ names = true }: { names?: boolean } = {}) {
  const b = SAMPLE_TEAM_TYPE;
  const of = b.rooms.QB.of;
  return (
    <article data-testid="sample-team-type" className="flex flex-col gap-2.5 rounded-xl border border-accent/60 bg-accent/5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">{TEAM_TYPE_SAMPLE_LABEL}</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">Your team · {SAMPLE_TEAM_TYPE_LEAGUE.leagueName}</span>
      </div>
      <p className="font-serif text-2xl leading-snug text-foreground">{b.nameLine}</p>
      <div className="flex flex-wrap gap-1.5">
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs font-semibold text-foreground">{planName(SAMPLE_TEAM_TYPE_PLAN)}</span>
        <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-muted">1st in roster value</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {BUILD_POSITIONS.map((pos) => {
          const r = b.rooms[pos];
          return (
            <span key={pos} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROOM_CHIP_CLASS[r.level]}`}>
              {pos} {ROOM_WORD[r.level]} · {ordinal(r.rank)} of {of}
            </span>
          );
        })}
      </div>
      {names && <p className="text-xs text-muted-2">Top 3: {sampleTeamTypeTop().map((p) => `${p.name} (${p.age})`).join(", ")}</p>}
      <BuildMeaning build={b} planMeans={`${planMeans(SAMPLE_TEAM_TYPE_PLAN)} ${planJob(SAMPLE_TEAM_TYPE_PLAN)}`} />
    </article>
  );
}
