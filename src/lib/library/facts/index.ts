/**
 * Facts registry: slug to the facts module that produces every number an
 * analyst post may print (`src/lib/library/post-lint.ts`). Every post with
 * an `author` must be registered here; `evals/library-posts.test.ts` fails
 * one that is not.
 */

import type { PostFacts } from "../post-lint";
import { facts as sell27 } from "./sell-27-year-old-running-back";
import { facts as sell30Te } from "./sell-30-year-old-tight-end";
import { facts as stopPushing } from "./when-to-stop-pushing-dynasty";
import { facts as rookieSlot } from "./where-your-rookie-pick-lands";
import { facts as whichPlan } from "./which-dynasty-plan-is-your-team-on";

export const POST_FACTS: Record<string, () => PostFacts> = {
  "sell-27-year-old-running-back": sell27 as () => PostFacts,
  "which-dynasty-plan-is-your-team-on": whichPlan as () => PostFacts,
  "when-to-stop-pushing-dynasty": stopPushing as () => PostFacts,
  "sell-30-year-old-tight-end": sell30Te as () => PostFacts,
  "where-your-rookie-pick-lands": rookieSlot as () => PostFacts,
};
