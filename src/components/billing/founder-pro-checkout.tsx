import {
  FOUNDER_PRO_PRICE_LOCK,
  FOUNDER_PRO_SOLD_OUT,
  founderProPrice,
  founderProRenewalTerms,
} from "@/lib/billing/founder-pro";

/**
 * The Founder Pro checkout buttons: annual and monthly, each one tap to
 * Stripe (POST /api/checkout), with the renewal terms under them. One
 * component for /pricing, /account and the /home strip, so the buttons,
 * prices and terms cannot drift between the places the offer is shown
 * (design-qa on #394, 2026-12-05). `priceLock` adds C-028's price-lock
 * sentence for surfaces that do not already print C-028.
 */
export function FounderProCheckout({
  priceLock = false,
  soldOut = false,
  single,
  where,
}: {
  /** One button for one plan, labelled by the surface's pitch (the /home strip: the monthly trial its headline asks about, design-qa on #749). */
  single?: { plan: "pro_monthly" | "pro_annual"; label: string };
  priceLock?: boolean;
  /** All seats taken (`founderProSoldOut()`): print that instead of buttons. */
  soldOut?: boolean;
  /** Where the buttons sit; /account says "on this page" for the cancel path. */
  where: "account" | "elsewhere";
}) {
  if (soldOut) {
    return <p className="text-sm leading-relaxed text-muted">{FOUNDER_PRO_SOLD_OUT}</p>;
  }
  const terms = (
    <p className="basis-full text-xs leading-relaxed text-muted">
      {priceLock ? `${FOUNDER_PRO_PRICE_LOCK} ` : ""}
      {founderProRenewalTerms(where)}
    </p>
  );
  if (single) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <form action="/api/checkout" method="POST" className="contents">
          <input type="hidden" name="plan" value={single.plan} />
          <button
            type="submit"
            className="inline-flex h-11 items-center rounded-md bg-accent px-5 text-sm font-semibold text-black transition hover:brightness-110"
          >
            {single.label}
          </button>
        </form>
        {terms}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <form action="/api/checkout" method="POST" className="contents">
        <input type="hidden" name="plan" value="pro_annual" />
        <button
          type="submit"
          className="inline-flex h-11 items-center rounded-md bg-accent px-5 text-sm font-semibold text-black transition hover:brightness-110"
        >
          Get Founder Pro · {founderProPrice("pro_annual")}/yr
        </button>
      </form>
      <form action="/api/checkout" method="POST" className="contents">
        <input type="hidden" name="plan" value="pro_monthly" />
        <button
          type="submit"
          className="inline-flex h-11 items-center rounded-md border border-border-strong bg-background px-4 text-sm font-medium text-muted transition hover:border-accent/60 hover:text-foreground"
        >
          Or monthly · {founderProPrice("pro_monthly")}
        </button>
      </form>
      {terms}
    </div>
  );
}
