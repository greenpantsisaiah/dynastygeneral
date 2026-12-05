import Link from "next/link";
import { FounderProCheckout } from "@/components/billing/founder-pro-checkout";
import { FOUNDER_PRO_LINES } from "@/lib/landing/pricing-includes";

/**
 * The Founder Pro offer on /home, under the week's decisions. Renders only
 * while the offer is on sale (`founderProOpen()`) and the account is not
 * already Pro, and hides entirely once all seats are taken (/pricing and
 * /account carry the sold-out line); the parent decides. Copy is the approved claim rows
 * (C-028, C-029) word for word, so /home, /pricing and the welcome email
 * say the same thing. The buttons go straight to Stripe (one tap); the
 * link under them is for the full plan page.
 */
export function FounderProStrip() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-6">
      <section className="max-w-2xl rounded-xl border border-border-soft bg-surface p-4">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">Founder Pro</div>
        {FOUNDER_PRO_LINES.map((l) => (
          <p key={l.claim} className="mt-2 text-sm leading-relaxed text-foreground">
            {l.text}
          </p>
        ))}
        <div className="mt-4">
          <FounderProCheckout where="elsewhere" />
        </div>
        <Link
          href="/pricing"
          className="mt-2 inline-block font-mono text-xs uppercase tracking-[0.16em] text-muted-2 hover:text-accent"
        >
          What Founder Pro adds →
        </Link>
      </section>
    </div>
  );
}
