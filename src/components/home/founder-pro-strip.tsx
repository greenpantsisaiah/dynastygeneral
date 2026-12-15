import Link from "next/link";
import { FounderProCheckout } from "@/components/billing/founder-pro-checkout";
import { founderProPitch } from "@/lib/billing/founder-pro-pitch";

/**
 * The Founder Pro offer on /home, under the week's decisions. Renders only
 * while the offer is on sale (`founderProOpen()`) and the account is not
 * already Pro, and hides entirely once all seats are taken (/pricing and
 * /account carry the sold-out line); the parent decides. Copy is the shared
 * pitch (`founderProPitch`, the same one the welcome email closes with):
 * a straight question tied to the reader's own leagues, then the approved
 * claim rows (C-029, C-066, C-028's lock and cap). One button, the monthly trial the headline asks
 * about, straight to Stripe; the plan page link carries the annual price.
 */
export function FounderProStrip({ leagueCount }: { leagueCount: number }) {
  const pitch = founderProPitch(leagueCount);
  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 sm:px-6">
      <section className="max-w-2xl rounded-xl border border-border-soft bg-surface p-4">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">Founder Pro</div>
        <p className="mt-2 text-base font-semibold leading-snug text-foreground">{pitch.head}</p>
        <p className="mt-2 text-sm leading-relaxed text-foreground">{pitch.lines.join(" ")}</p>
        <div className="mt-4">
          <FounderProCheckout where="elsewhere" single={{ plan: pitch.plan, label: pitch.cta }} />
        </div>
        <Link
          href="/pricing"
          className="mt-2 inline-block font-mono text-xs uppercase tracking-[0.16em] text-muted-2 hover:text-accent"
        >
          See the plan page →
        </Link>
      </section>
    </div>
  );
}
