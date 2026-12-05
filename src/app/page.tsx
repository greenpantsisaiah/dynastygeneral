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

const DESCRIPTION =
  "Your title odds in every league you're in, on one page. Redraft or dynasty: type your Sleeper username and see playoff and title odds from 5,000 simulated seasons, your best and thinnest position group against the league, the rival you're chasing, and how each opponent is building. Free during the beta.";

export const metadata: Metadata = {
  title: "Dynasty General: your title odds in every league, on one page",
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

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteNav />
      <main className="flex-1">
        <Hero />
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
