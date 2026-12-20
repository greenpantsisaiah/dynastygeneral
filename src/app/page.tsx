import type { Metadata } from "next";
import { SiteNav } from "@/components/site-nav";
import { HomeBody } from "@/components/landing/home-body";
import { flagOn } from "@/lib/flags/server";
import { priceLine } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { messageArmFor } from "@/lib/landing/message-test";
import { SITE_ORIGIN } from "@/lib/site-url";
import { loadLandingSeason } from "@/lib/landing/season-lead-load";
import { PAGE_DESCRIPTION, type LandingSeason } from "@/lib/landing/season-lead";

/** The page description in this season (#903): the offseason one names only what the offseason carries. */
function descriptionFor(season: LandingSeason): string {
  return `${PAGE_DESCRIPTION[season]} ${priceLine(founderProOpen())}`;
}

export async function generateMetadata(): Promise<Metadata> {
  const description = descriptionFor((await loadLandingSeason()).season);
  return {
    title: "Dynasty General: what type of team did you actually build?",
    description,
    alternates: { canonical: "/" },
    openGraph: {
      title: "Dynasty General",
      description,
      url: "/",
      type: "website",
      siteName: "Dynasty General",
    },
  };
}

// Homepage rebuilt 2026-11-26 around the weekly brief (the product's
// front door) and one signup: email + Sleeper username. The 2026-05-12
// lane-cohort hero and proof charts described the retired Strategic
// Lanes surface; their components stay in components/landing/.
const jsonLdFor = (season: LandingSeason) => ({
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Dynasty General",
  applicationCategory: "SportsApplication",
  operatingSystem: "Web",
  description: descriptionFor(season),
  url: SITE_ORIGIN,
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    description: priceLine(founderProOpen()),
  },
});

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
  // EXP-M4 (#808): after the regular season the email line, the body and the lead sample are the offseason ones.
  const season = await loadLandingSeason();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdFor(season.season)) }}
      />
      <SiteNav />
      <HomeBody arm={arm} read={season} shortPhoneSub={flagOn("landing_hero_short_sub", "homepage")} />
    </>
  );
}
