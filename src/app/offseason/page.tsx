/**
 * "Win your offseason" (Isaiah 2026-12-14): the landing for the offseason ad
 * set. Same username-first flow as /my-league (issue #591), so the visitor
 * types one thing and lands on their scouted league at the "Your offseason"
 * card. A labeled sample of that card sits under the form, so the payoff is
 * visible before the ask. Dynasty and keeper leagues only (the ticker says
 * so); no email is promised for the offseason (issue #264).
 */

import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { ScoutUsernameForm } from "@/components/scout/scout-username-form";
import { SampleOffseason } from "@/components/landing/sample-offseason";
import { OFFSEASON_BUTTON, OFFSEASON_HEADLINE, OFFSEASON_PATH, OFFSEASON_SUBHEAD, OFFSEASON_TICKER } from "@/lib/landing/offseason-copy";

export const metadata: Metadata = {
  title: "Win your offseason",
  description: OFFSEASON_SUBHEAD,
  alternates: { canonical: OFFSEASON_PATH },
};

export default function OffseasonPage() {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-grid">
        <div className="mx-auto max-w-2xl px-6 pt-8 pb-16 sm:pt-20">
          <Ticker label={OFFSEASON_TICKER} />
          <h1 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-tight text-foreground sm:text-5xl">{OFFSEASON_HEADLINE}</h1>
          <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">{OFFSEASON_SUBHEAD}</p>
          <ScoutUsernameForm submitLabel={OFFSEASON_BUTTON} hash="offseason" />
          <div className="mt-10">
            <SampleOffseason />
          </div>
        </div>
      </main>
    </>
  );
}
