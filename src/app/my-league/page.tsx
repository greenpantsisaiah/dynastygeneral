/**
 * The league scout landing (/my-league): the "Scout every team" ad's
 * destination (Isaiah 2026-12-10). The ad promises "my league, scouted", so
 * the page asks for one thing, the Sleeper username, and pays the promise off
 * on the next screen before it asks for an email (issue #591, username first).
 */

import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { ScoutUsernameForm } from "@/components/scout/scout-username-form";
import { SampleScout } from "@/components/landing/sample-scout";
import { SCOUT_BUTTON, SCOUT_HEADLINE, SCOUT_SUBHEAD } from "@/lib/landing/league-scout-copy";

export const metadata: Metadata = {
  title: "Scout your league",
  description: SCOUT_SUBHEAD,
  alternates: { canonical: "/my-league" },
};

export default function MyLeaguePage() {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto max-w-2xl px-6 pt-8 pb-16 sm:pt-20">
          <Ticker label="Sleeper · every team in your league" />
          <h1 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">{SCOUT_HEADLINE}</h1>
          <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">{SCOUT_SUBHEAD}</p>
          <ScoutUsernameForm submitLabel={SCOUT_BUTTON} />
          <div className="mt-6">
            <SampleScout />
          </div>
          {/* Ask again after the sample: in an in-app browser the first form is far back up (design-qa #731). */}
          <ScoutUsernameForm submitLabel={SCOUT_BUTTON} />
        </div>
      </main>
    </>
  );
}
