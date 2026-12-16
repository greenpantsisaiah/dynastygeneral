"use client";

/**
 * What /my-league/{username} shows while the scout loads (issue #758). The
 * scout ad's visitors tap once and wait on Sleeper, the value pool and the
 * season sim; before this file the old page sat frozen for up to 4 seconds
 * in Meta's in-app browser. Loading UI gets no props in Next 16, so the
 * username comes from useParams. React escapes it.
 */

import { useParams } from "next/navigation";
import { DynastyGeneralLogo } from "@/components/dynasty-general-logo";
import { BUILD_POSITIONS } from "@/lib/strategy/build/bands";
import { SCOUTING_NOTE, scoutingLine } from "@/lib/landing/league-scout-copy";

export function cleanScoutUsername(raw: string | string[] | undefined): string {
  const one = Array.isArray(raw) ? raw[0] : raw;
  if (!one) return "";
  let decoded = one;
  try {
    decoded = decodeURIComponent(one);
  } catch {
    // A malformed escape still shows what was typed.
  }
  return decoded.trim().replace(/^@/, "").slice(0, 40);
}

const SKELETON_ROWS = 6;

export function ScoutLoading() {
  const params = useParams<{ username: string }>();
  const username = cleanScoutUsername(params?.username);
  return (
    <>
      {/* Same height as the site header, without its auth read, so the page does not jump when it arrives. */}
      <header className="sticky top-0 z-40 border-b border-border-soft bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-4 sm:px-6">
          <DynastyGeneralLogo size={28} className="h-6 w-6 text-accent sm:h-7 sm:w-7" aria-label="Dynasty General" />
          <span className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.06em] text-foreground sm:text-xs sm:tracking-[0.18em]">
            Dynasty General
          </span>
        </div>
      </header>
      <main className="flex-1 bg-grid" aria-busy="true">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 sm:pt-12">
          <h1 data-testid="scouting-line" className="text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">
            {scoutingLine(username)}
          </h1>
          <p className="flex items-start gap-2 text-sm text-muted" aria-live="polite">
            <span className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-accent" aria-hidden />
            {SCOUTING_NOTE}
          </p>
          <div className="h-28 animate-pulse rounded-xl border border-border-soft bg-surface" aria-hidden />
          <section className="flex flex-col gap-3 rounded-xl border border-border-soft bg-surface p-4 sm:p-5" aria-hidden>
            <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">Every room in the league</h2>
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
                {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <tr key={i}>
                    <td className="pr-2">
                      <span className="block h-4 w-3/4 animate-pulse rounded bg-border-soft" />
                    </td>
                    {BUILD_POSITIONS.map((p) => (
                      <td key={p} className="px-0.5">
                        <span className="block h-8 animate-pulse rounded-md bg-border-soft" />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </main>
    </>
  );
}
