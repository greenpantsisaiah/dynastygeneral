"use client";

/**
 * The live build map on /home (Isaiah, 2026-12-05): every roster in the
 * reader's leagues placed by core age and star share, the reader's teams in
 * their league colors. The brief's image is the same map (geometry.ts); a tap
 * on any dot shows that team's name line and room chips.
 */

import { useMemo, useState } from "react";
import type { TeamBuild, RoomLevel } from "@/lib/strategy/build/bands";
import { BUILD_POSITIONS, ROOM_WORD } from "@/lib/strategy/build/bands";
import { mapBandLines, mapPoint } from "@/lib/strategy/build/geometry";

export interface BuildMapLeague {
  leagueId: string;
  leagueName: string;
  oneSeason: boolean;
  dot: string;
  /** The league page (the plan card is #plan). */
  href: string;
  builds: TeamBuild[];
}

const W = 640;
const H = 420;
const PAD = { l: 64, r: 10, t: 10, b: 40 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

const CHIP: Record<RoomLevel, string> = {
  elite: "bg-emerald-700 text-white",
  strong: "bg-emerald-100 text-emerald-900",
  middle: "bg-stone-100 text-stone-600",
  light: "bg-red-100 text-red-800",
};

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

type Pick = { leagueId: string; rosterId: number };

export function BuildMap({ leagues }: { leagues: BuildMapLeague[] }) {
  const [only, setOnly] = useState<string | null>(null);
  const mineFirst = leagues.find((l) => l.builds.some((b) => b.isMe));
  const firstMine = mineFirst ? { leagueId: mineFirst.leagueId, rosterId: mineFirst.builds.find((b) => b.isMe)!.rosterId } : null;
  const [picked, setPicked] = useState<Pick | null>(firstMine);
  const lines = mapBandLines();
  const shown = only ? leagues.filter((l) => l.leagueId === only) : leagues;
  const dots = useMemo(
    () =>
      shown.flatMap((l) =>
        l.builds.map((b) => {
          const q = mapPoint(b.age, b.topShare);
          return { l, b, x: PAD.l + q.x * PW, y: PAD.t + q.y * PH };
        }),
      ),
    [shown],
  );
  if (!leagues.some((l) => l.builds.some((b) => b.isMe))) return null;
  const sel = picked ? leagues.find((l) => l.leagueId === picked.leagueId) : null;
  const selBuild = sel?.builds.find((b) => b.rosterId === picked!.rosterId) ?? null;
  const others = dots.filter((d) => !d.b.isMe);
  const mine = dots.filter((d) => d.b.isMe);

  return (
    <section id="builds" className="scroll-mt-4 flex flex-col gap-3 rounded-xl border border-border-soft bg-surface p-5">
      <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">How your teams are built</h2>
      <p className="text-sm text-muted">
        Each dot is a roster in your leagues. Left is younger, higher means more value in the top 3 players. Tap a dot.
      </p>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          onClick={() => setOnly(null)}
          className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${only === null ? "border-foreground bg-foreground text-background" : "border-border-strong text-muted"}`}
        >
          All leagues
        </button>
        {leagues
          .filter((l) => l.builds.some((b) => b.isMe))
          .map((l) => (
            <button
              key={l.leagueId}
              type="button"
              onClick={() => setOnly(only === l.leagueId ? null : l.leagueId)}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs ${only === l.leagueId ? "border-foreground bg-foreground text-background" : "border-border-strong text-muted"}`}
            >
              <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: l.dot }} />
              {l.leagueName}
            </button>
          ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-manipulation text-foreground" role="img" aria-label="Build map: core age across, star share up">
        <rect x={PAD.l} y={PAD.t} width={PW} height={PH} fill="currentColor" fillOpacity={0.04} stroke="currentColor" strokeOpacity={0.25} />
        {lines.ageX.map((x, i) => (
          <line key={`a${i}`} x1={PAD.l + x * PW} x2={PAD.l + x * PW} y1={PAD.t} y2={PAD.t + PH} stroke="currentColor" strokeOpacity={0.25} />
        ))}
        {lines.starY.map((y, i) => (
          <line key={`s${i}`} x1={PAD.l} x2={PAD.l + PW} y1={PAD.t + y * PH} y2={PAD.t + y * PH} stroke="currentColor" strokeOpacity={0.25} />
        ))}
        {[
          ["Young", lines.ageX[0] / 2],
          ["Prime", (lines.ageX[0] + lines.ageX[1]) / 2],
          ["Veteran", (lines.ageX[1] + 1) / 2],
        ].map(([t, x]) => (
          <text key={t as string} x={PAD.l + (x as number) * PW} y={H - 10} textAnchor="middle" fontSize="19" fill="currentColor" fillOpacity={0.6}>
            {t}
          </text>
        ))}
        {[
          ["Stars", lines.starY[0] / 2],
          ["Even", (lines.starY[0] + lines.starY[1]) / 2],
          ["Deep", (lines.starY[1] + 1) / 2],
        ].map(([t, y]) => (
          <text key={t as string} x={PAD.l - 8} y={PAD.t + (y as number) * PH + 6} textAnchor="end" fontSize="19" fill="currentColor" fillOpacity={0.6}>
            {t}
          </text>
        ))}
        {others.map((d) => {
          const on = picked?.leagueId === d.l.leagueId && picked.rosterId === d.b.rosterId;
          return (
            <g key={`${d.l.leagueId}:${d.b.rosterId}`} onClick={() => setPicked({ leagueId: d.l.leagueId, rosterId: d.b.rosterId })} className="cursor-pointer">
              <circle cx={d.x} cy={d.y} r={14} fill="transparent" />
              <circle cx={d.x} cy={d.y} r={on ? 7 : 5} fill={on ? "#9CA3AF" : "#A8A49B"} fillOpacity={on ? 1 : 0.7} stroke={on ? "currentColor" : "none"} strokeWidth={on ? 2 : 0} />
            </g>
          );
        })}
        {mine.map((d) => {
          const on = picked?.leagueId === d.l.leagueId && picked.rosterId === d.b.rosterId;
          return (
            <g key={`${d.l.leagueId}:${d.b.rosterId}`} onClick={() => setPicked({ leagueId: d.l.leagueId, rosterId: d.b.rosterId })} className="cursor-pointer">
              <circle cx={d.x} cy={d.y} r={16} fill="transparent" />
              <circle cx={d.x} cy={d.y} r={on ? 11 : 9} fill={d.l.dot} stroke={on ? "currentColor" : "#FFFFFF"} strokeWidth={on ? 3 : 1.5} />
            </g>
          );
        })}
      </svg>
      {sel && selBuild && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-border-strong p-3">
          <p className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-2">
            <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: selBuild.isMe ? sel.dot : "#C9C6BE" }} />
            {sel.leagueName} · {selBuild.isMe ? "your team" : selBuild.label}
          </p>
          <p className="font-serif text-lg leading-snug text-foreground">{selBuild.nameLine}</p>
          <p className="text-sm text-muted">
            Core age {selBuild.age.toFixed(1)}, top 3 hold {Math.round(selBuild.topShare * 100)}% of the top 15&apos;s value
            {sel.oneSeason ? " (one season, so age matters less)" : ""}.
          </p>
          <div className="flex flex-wrap gap-1">
            {BUILD_POSITIONS.map((pos) => {
              const r = selBuild.rooms[pos];
              return (
                <span key={pos} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP[r.level]}`}>
                  {pos} {ROOM_WORD[r.level]} · {ordinal(r.rank)}
                </span>
              );
            })}
          </div>
          {selBuild.top.length > 0 && (
            <p className="text-xs text-muted-2">
              Top 3: {selBuild.top.map((t) => `${t.name}${t.age != null ? ` (${t.age})` : ""}`).join(", ")}
            </p>
          )}
          {selBuild.isMe && (
            <a href={`${sel.href}#plan`} className="text-sm font-semibold text-accent">
              {sel.leagueName}: your plan &rarr;
            </a>
          )}
        </div>
      )}
      <p className="text-xs text-muted-2">
        Rooms are ranked against the league by the value of the starters plus one. Elite: top 3 with well above the league&apos;s share. Light: bottom 3 with well below it.
      </p>
    </section>
  );
}
