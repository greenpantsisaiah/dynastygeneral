import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { FOUNDER_PRO_LINES, PRICING_INCLUDES, priceLine, priceShort } from "@/lib/landing/pricing-includes";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { FOUNDER_PRO_ADDS } from "@/lib/billing/founder-pro";
import { founderProSoldOut } from "@/lib/billing/founder-pro-seats";
import { FounderProCheckout } from "@/components/billing/founder-pro-checkout";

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
// each one. While flag founder_pro_offer is on, the Founder Pro card
// carries the checkout buttons, so a tap from /home or the welcome email
// reaches Stripe in one step (design-qa on #394, 2026-12-05). The price
// prints once on this page: the card's C-028 line. C-029 already says free
// stays free, so the card adds only what Founder Pro adds.
//
// The page stays at this URL because paywall fallback paths
// (lib/auth/paywall.ts, billing/paywall-modal.tsx) route 4xx responses
// here as the upgrade target.

// Re-read the seat count every 5 minutes so the buttons come down once the
// 100 seats are taken (checkout refuses past 100 either way).
export const revalidate = 300;

export default async function PricingPage() {
  // Founder Pro shows only once checkout is live (flag founder_pro_offer).
  // Until then the paid plan reads "Coming", so the page never offers a
  // plan nobody can buy. Static page: an override takes effect on the
  // next build.
  const founderPro = founderProOpen();
  const soldOut = founderPro ? await founderProSoldOut() : false;
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <section>
          <div className="mx-auto max-w-3xl px-6 py-20 sm:py-28">
            <Ticker
              label={
                founderPro
                  ? soldOut
                    ? "Pricing · Founder Pro sold out"
                    : "Pricing · Founder Pro open"
                  : "Beta · every feature open"
              }
            />
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              {founderPro ? `${priceShort(true)}.` : priceLine(false)}
            </h1>

            {founderPro ? (
              <>
                <div className="mt-10 rounded-lg border border-accent/40 bg-surface px-6 py-6">
                  <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                    Founder Pro
                  </div>
                  {/* Sold out: no sales copy, only the sold-out line plus C-029
                      (nothing free moves behind Pro). design-qa on #435. */}
                  {soldOut ? (
                    <div className="mt-3">
                      <FounderProCheckout where="elsewhere" soldOut />
                    </div>
                  ) : null}
                  <ul className="mt-3 space-y-3 text-sm leading-relaxed text-foreground">
                    {FOUNDER_PRO_LINES.filter((item) => !soldOut || item.claim === "C-029").map((item) => (
                      <li key={item.claim}>{item.text}</li>
                    ))}
                    {soldOut ? null : <li>{FOUNDER_PRO_ADDS}</li>}
                  </ul>
                  {soldOut ? null : (
                    <div className="mt-5">
                      <FounderProCheckout where="elsewhere" />
                    </div>
                  )}
                </div>
              <div className="mt-6 rounded-lg border border-border-soft bg-surface px-6 py-6">
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                  What you get today
                </div>
                <ul className="mt-3 space-y-3 text-sm leading-relaxed text-foreground">
                  {PRICING_INCLUDES.map((item) => (
                    <li key={item.claim}>{item.text}</li>
                  ))}
                </ul>
              </div>

              </>
            ) : (
              <>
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

                <div className="mt-6 flex items-baseline justify-between gap-4 rounded-lg border border-border-soft px-6 py-4">
                  <span className="text-sm text-foreground">Paid plan</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
                    Coming
                  </span>
                </div>
              </>
            )}

            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
              <Link
                href="/"
                className={
                  founderPro
                    ? "inline-flex h-11 items-center rounded-md border border-border-strong px-5 font-medium text-foreground transition hover:border-accent/60"
                    : "inline-flex h-11 items-center rounded-md bg-accent px-5 font-semibold text-black transition hover:brightness-110"
                }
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
