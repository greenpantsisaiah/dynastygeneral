"use client";

/**
 * The top bar's two small controls: What's new (only while a release is
 * unseen) and Feedback. Rendered by SiteNav, so both sit in the page's
 * own header, in flow, and can never cover content (issue #260: as
 * floating pills they sat on the first decision on phones in four
 * council runs). The header is sticky, so both stay one tap away at any
 * scroll position. Guarded by evals/floating-pills.test.ts and the
 * journeys' no-floating-over-content check.
 */

import { FeedbackWidget } from "@/components/feedback/feedback-widget";
import { WhatsNewRibbon } from "@/components/whats-new-ribbon";

export function HeaderExtras({ signedInEmail }: { signedInEmail: string | null }) {
  return (
    <>
      <WhatsNewRibbon />
      <FeedbackWidget signedInEmail={signedInEmail} />
    </>
  );
}
