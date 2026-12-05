import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { Hero } from "@/components/landing/hero";
import {
  AnalystsSection,
  FinalCta,
  GameDaySection,
  HonestySection,
  LeaguesSection,
  TuesdaySection,
} from "@/components/landing/brief-sections";
import { Waitlist } from "@/components/landing/waitlist";
import { flagOn } from "@/lib/flags/server";

const DESCRIPTION =
  "What type of team did you actually build? Advice on picks, trades and lineups across every dynasty league you're in: how each opponent is building, what kind of team you built, and your title odds from 5,000 simulated seasons. Free during the beta.";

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
  url: "https://dynastygeneral.app",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    description: "Free during the beta.",
  },
};

// The samples compute their years from today (src/lib/landing/sample-time.ts).
// Re-render daily so a statically built page never shows last season.
export const revalidate = 86400;

/** Paid-ad campaigns whose visitors get the ad-matched hero (flag ad_landing_leagues_hero). */
const AD_LEAGUES_CAMPAIGNS = new Set(["launch-test-1"]);

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const campaign = (await searchParams).utm_campaign;
  const adLeagues =
    typeof campaign === "string" &&
    AD_LEAGUES_CAMPAIGNS.has(campaign.toLowerCase()) &&
    flagOn("ad_landing_leagues_hero", "homepage");
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav />
      <main className="flex-1">
        <Hero shortPhoneSub={flagOn("landing_hero_short_sub", "homepage")} adLeagues={adLeagues} />
        <GameDaySection />
        <TuesdaySection />
        <AnalystsSection />
        <LeaguesSection />
        <HonestySection />
        <FinalCta />
        <Waitlist />
      </main>
    </>
  );
}
