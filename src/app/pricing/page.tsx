import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { FOUNDER_PRO_LINES, PRICING_INCLUDES, priceLine } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";

export const metadata = {
  title: "Pricing",
  description: `${priceLine(founderProOpen())} Type your Sleeper username and see every league you're in on one page.`,
  alternates: { canonical: "/pricing" },
};

// Pricing page, rewritten 2026-12-03 (marketing lead weekly run). The
// prior copy ("Pricing lands when calibration ships", "82-roster
// calibration cohort", "KTC-anchored trade math", an unqualified
// "engine v1 Spearman 0.421" receipt) carried retired or unregistered
// claims (claims register R-004, C-003, C-005). Every line below is an
// approved row in docs/team/claims-register.md; the row id sits next to
// each one. A paid plan is not purchasable here: billing stays off until
// the checkout launch rebuilds this page with real tiers.
//
// The page stays at this URL because paywall fallback paths
// (lib/auth/paywall.ts, billing/paywall-modal.tsx) route 4xx responses
// here as the upgrade target.

export default function PricingPage() {
  // Founder Pro shows only once checkout is live (flag founder_pro_offer).
  // Until then the paid plan reads "Coming", so the page never offers a
  // plan nobody can buy. Static page: an override takes effect on the
  // next build.
  const founderPro = founderProOpen();
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <section>
          <div className="mx-auto max-w-3xl px-6 py-20 sm:py-28">
            <Ticker label={founderPro ? "Founder Pro · first 100 accounts" : "Beta · every feature open"} />
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              {priceLine(founderPro)}
            </h1>

            <div className="mt-10 rounded-lg border border-border-soft bg-surface px-6 py-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                What you get today
              </div>
              <ul className="mt-3 space-y-3 text-sm leading-relaxed text-foreground">
                {PRICING_INCLUDES.map((item) => (
                  <li key={item.claim}>{item.text}</li>
                ))}
              </ul>
            </div>

            {founderPro ? (
              <div className="mt-6 rounded-lg border border-accent/40 bg-surface px-6 py-6">
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                  Founder Pro
                </div>
                <ul className="mt-3 space-y-3 text-sm leading-relaxed text-foreground">
                  {FOUNDER_PRO_LINES.map((item) => (
                    <li key={item.claim}>{item.text}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-6 flex items-baseline justify-between gap-4 rounded-lg border border-border-soft px-6 py-4">
                <span className="text-sm text-foreground">Paid plan</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
                  Coming
                </span>
              </div>
            )}

            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
              <Link
                href="/"
                className="inline-flex h-11 items-center rounded-md bg-accent px-5 font-semibold text-black transition hover:brightness-110"
              >
                See your teams →
              </Link>
              <Link
                href="/how-it-works"
                className="font-mono text-xs uppercase tracking-[0.16em] text-muted-2 hover:text-accent"
              >
                How it works →
              </Link>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
