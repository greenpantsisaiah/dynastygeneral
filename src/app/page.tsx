import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Hero } from "@/components/landing/hero";
import {
  AnalystsSection,
  BuildsSection,
  FinalCta,
  GameDaySection,
  HonestySection,
  LeaguesSection,
  TuesdaySection,
} from "@/components/landing/brief-sections";
import { Waitlist } from "@/components/landing/waitlist";
import { flagOn } from "@/lib/flags/server";
import { priceLine } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { messageArmFor } from "@/lib/landing/message-test";
import { FounderStoryPage } from "@/components/landing/founder-story";
import { SITE_ORIGIN } from "@/lib/site-url";
import { loadLandingSeason } from "@/lib/landing/season-lead-load";

const DESCRIPTION =
  `What type of team did you actually build? Advice on picks, trades and lineups across every dynasty league you're in: how each opponent is building, what kind of team you built, and your title odds from 5,000 simulated seasons. ${priceLine(founderProOpen())}`;

export const metadata: Metadata = {
  title: "Dynasty General: what type of team did you actually build?",
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: "Dynasty General",
    description: DESCRIPTION,
    url: "/",
    type: "website",
    siteName: "Dynasty General",
  },
};

// Homepage rebuilt 2026-11-26 around the weekly brief (the product's
// front door) and one signup: email + Sleeper username. The 2026-05-12
// lane-cohort hero and proof charts described the retired Strategic
// Lanes surface; their components stay in components/landing/.
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Dynasty General",
  applicationCategory: "SportsApplication",
  operatingSystem: "Web",
  description: DESCRIPTION,
  url: SITE_ORIGIN,
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    description: priceLine(founderProOpen()),
  },
};

// The samples compute their years from today (src/lib/landing/sample-time.ts).
// Re-render daily so a statically built page never shows last season.
export const revalidate = 86400;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Homepage message test (bet 1): only a visit from one of the test's ads
  // (utm_campaign msg-test-1 plus an arm in utm_content) changes the hero.
  const arm = flagOn("ad_message_test", "homepage") ? messageArmFor(await searchParams) : null;
  // EXP-M4 (#808): after the regular season the email line and lead sample are the offseason ones.
  const season = await loadLandingSeason();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav />
      {arm?.kind === "founder" ? (
        // Arm D (Isaiah's bet, 2026-12-09): the founder-story page, same form and button.
        <main className="flex-1">
          <FounderStoryPage arm={arm} season={season} />
        </main>
      ) : (
      <main className="flex-1">
        <Hero shortPhoneSub={flagOn("landing_hero_short_sub", "homepage")} arm={arm} season={season} />
        <BuildsSection />
        <GameDaySection />
        <TuesdaySection />
        <AnalystsSection />
        <LeaguesSection />
        <HonestySection />
        <FinalCta />
        <Waitlist />
      </main>
      )}
    </>
  );
}
